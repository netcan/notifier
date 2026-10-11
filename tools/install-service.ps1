param(
    [ValidateSet('Install', 'Stop')][string]$Action = 'Install',
    [ValidatePattern('^Notifier-[A-Za-z0-9-]+$')][string]$TaskName = 'Notifier-Service'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -ErrorAction Stop).Source
$powershell = Join-Path $PSHOME 'powershell.exe'
$launcher = Join-Path $PSScriptRoot 'run-service.ps1'
$entry = Join-Path $root 'dist\server.js'
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $launcher + '" -NodePath "' + $node + '"'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()

function Get-OwnedNode {
    $pattern = '^\s*"?' + [regex]::Escape($node) + '"?\s+"' + [regex]::Escape($entry) + '"\s*$'
    @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
        $_.ExecutablePath -eq $node -and $_.CommandLine -match $pattern
    })
}

function Stop-OwnedTask {
    $task = Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue
    if ($task) {
        $actions = @($task.Actions)
        $taskSid = (New-Object Security.Principal.NTAccount($task.Principal.UserId)).Translate(
            [Security.Principal.SecurityIdentifier]).Value
        if ($actions.Count -ne 1 -or $actions[0].Execute -ne $powershell -or
            $actions[0].Arguments -ne $arguments -or $actions[0].WorkingDirectory -ne $root -or
            $taskSid -ne $identity.User.Value) {
            throw "Task $TaskName is not owned by this deployment; refusing to replace it"
        }
        Stop-ScheduledTask -TaskName $TaskName -TaskPath '\'
    }
    # The scheduler can leave its Node child alive. Match the full executable and
    # absolute entrypoint, then recheck creation time to avoid a reused PID.
    foreach ($process in (Get-OwnedNode)) {
        $current = Get-CimInstance Win32_Process -Filter "ProcessId=$($process.ProcessId)"
        if ($current -and $current.CreationDate -eq $process.CreationDate -and
            $current.CommandLine -eq $process.CommandLine) {
            Stop-Process -Id $process.ProcessId -ErrorAction Stop
        }
    }
    $deadline = (Get-Date).AddSeconds(15)
    do {
        $runningTask = Get-ScheduledTask -TaskName $TaskName -TaskPath '\' -ErrorAction SilentlyContinue
        if (@(Get-OwnedNode).Count -eq 0 -and (!$runningTask -or $runningTask.State -ne 'Running')) { return }
        Start-Sleep -Milliseconds 250
    } while ((Get-Date) -lt $deadline)
    throw "Task $TaskName did not stop"
}

function Test-OwnedListener($address) {
    $owned = @(Get-OwnedNode)
    $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $address.port -ErrorAction SilentlyContinue)
    if ($owned.Count -ne 1 -or $listeners.Count -ne 1 -or
        $listeners[0].OwningProcess -ne $owned[0].ProcessId -or
        ($address.host -and $listeners[0].LocalAddress -ne $address.host)) { return $false }
    $request = [Net.WebRequest]::Create($address.healthUrl)
    $request.Proxy = $null
    $request.Timeout = 1000
    $response = $null
    try {
        $response = $request.GetResponse()
        $reader = New-Object IO.StreamReader($response.GetResponseStream())
        try { return ($response.StatusCode -eq 200 -and ($reader.ReadToEnd() | ConvertFrom-Json).status -eq 'ok') }
        finally { $reader.Dispose() }
    } catch { return $false }
    finally { if ($response) { $response.Dispose() } }
}

Push-Location -LiteralPath $root
try {
    Stop-OwnedTask
    if ($Action -eq 'Stop') { Write-Output "$TaskName stopped"; exit 0 }
    # Merge native stderr before PowerShell sees it: npm warnings are not failures.
    & $env:ComSpec /d /c 'npm.cmd ci --no-audit --no-fund 2>&1'
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed; service remains stopped' }
    & $env:ComSpec /d /c 'npm.cmd run build 2>&1'
    if ($LASTEXITCODE -ne 0) { throw 'build failed; service remains stopped' }
    $rawAddress = & $node (Join-Path $PSScriptRoot 'service-address.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Invalid listener configuration; service remains stopped' }
    $address = $rawAddress | ConvertFrom-Json
    if (Get-NetTCPConnection -State Listen -LocalPort $address.port -ErrorAction SilentlyContinue) {
        throw "Port $($address.port) is still occupied; refusing to start"
    }
    $taskAction = New-ScheduledTaskAction -Execute $powershell -Argument $arguments -WorkingDirectory $root
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity.Name
    $principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -RestartInterval (New-TimeSpan -Minutes 1) -RestartCount 5 -StartWhenAvailable `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $TaskName -TaskPath '\' -Action $taskAction -Trigger $trigger `
        -Principal $principal -Settings $settings -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName -TaskPath '\'
    $deadline = (Get-Date).AddSeconds(30)
    do {
        if (Test-OwnedListener $address) {
            Write-Output "$TaskName ready: $($address.healthUrl)"
            exit 0
        }
        Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    Stop-OwnedTask
    throw "Service did not become ready; inspect outputs\service_logs"
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally { Pop-Location }
