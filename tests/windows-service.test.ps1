# Run manually on Windows. All state and tasks belong to an isolated fixture.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$id = [Guid]::NewGuid().ToString('N')
$fixture = Join-Path $root "outputs\windows-service-test-$id"
$taskName = "Notifier-Test-$id"
$ps = Join-Path $PSHOME 'powershell.exe'
$node = (Get-Command node.exe).Source
$portReservation = [Net.Sockets.TcpListener]::new([Net.IPAddress]::IPv6Loopback, 0)
$portReservation.Start()
$port = $portReservation.LocalEndpoint.Port
$portReservation.Stop()
New-Item -ItemType Directory -Force -Path $fixture | Out-Null
foreach ($name in @('package.json', 'package-lock.json', 'tsconfig.json', 'src', 'tools')) {
    Copy-Item -LiteralPath (Join-Path $root $name) -Destination $fixture -Recurse
}
$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText((Join-Path $fixture '.env'),
    "HOST=::1`nPORT=$port`nFEISHU_WEBHOOK_URL=http://[::1]:$port/never-called`n", $utf8)
$installer = Join-Path $fixture 'tools\install-service.ps1'
$launch = Join-Path $fixture 'tools\run-service.ps1'
$logDir = Join-Path $fixture 'outputs\service_logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$oldLog = New-Item -ItemType File -Path (Join-Path $logDir 'old.stdout.log')
$oldLog.LastWriteTime = (Get-Date).AddDays(-31)
$recentLog = New-Item -ItemType File -Path (Join-Path $logDir 'recent.stdout.log')

function Install-Fixture {
    & $ps -NoProfile -ExecutionPolicy Bypass -File $installer -TaskName $taskName `
        *> (Join-Path $fixture 'install.log')
    if ($LASTEXITCODE -ne 0) { throw "Fixture installation failed; inspect $fixture\install.log" }
}
function Listener {
    $listeners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '::1') { throw 'Expected one IPv6-only listener' }
    return $listeners[0]
}

try {
    Install-Fixture
    $first = Listener
    $task = Get-ScheduledTask -TaskName $taskName
    if ($task.Settings.RestartCount -ne 5 -or $task.Settings.RestartInterval -ne 'PT1M' -or
        $task.Settings.MultipleInstances -ne 'IgnoreNew' -or $task.Settings.ExecutionTimeLimit -ne 'PT0S') {
        throw 'Unexpected scheduler restart or instance settings'
    }
    if ((Test-Path -LiteralPath $oldLog.FullName) -or !(Test-Path -LiteralPath $recentLog.FullName)) {
        throw 'Log retention did not preserve recent logs and remove expired logs'
    }
    $v4 = New-Object Net.Sockets.TcpClient
    try {
        $v4.Connect('127.0.0.1', $port)
        throw 'IPv4 unexpectedly connected'
    } catch [Net.Sockets.SocketException] { } finally { $v4.Dispose() }
    Start-ScheduledTask -TaskName $taskName
    Start-ScheduledTask -TaskName $taskName
    Start-Sleep -Seconds 1
    if ((Listener).OwningProcess -ne $first.OwningProcess) { throw 'Duplicate start replaced the running instance' }

    # Simulate changed sources after a pull. The same installer must replace its process.
    $serverSource = Join-Path $fixture 'src\server.ts'
    $source = [IO.File]::ReadAllText($serverSource).Replace('notifier_listening', 'notifier_redeployed')
    [IO.File]::WriteAllText($serverSource, $source, $utf8)
    Install-Fixture
    $second = Listener
    if ($second.OwningProcess -eq $first.OwningProcess) { throw 'Update did not replace the server' }
    if (!(Get-ChildItem $logDir -Filter '*.stdout.log' | Select-String -SimpleMatch 'notifier_redeployed')) {
        throw 'Updated sources were not running'
    }
    & $ps -NoProfile -ExecutionPolicy Bypass -File $installer -TaskName $taskName -Action Stop
    if ($LASTEXITCODE -ne 0) { throw 'Stop failed' }
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw 'Stop left the port occupied' }

    # No real channels: prove that a crashing child propagates its exit code.
    [IO.File]::WriteAllText((Join-Path $fixture 'dist\server.js'), 'process.exit(42);', $utf8)
    & $ps -NoProfile -ExecutionPolicy Bypass -File $launch -NodePath $node
    if ($LASTEXITCODE -ne 42) { throw "Node exit code lost: $LASTEXITCODE" }

    # A matching task name must not authorize replacing someone else's task.
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    $foreignAction = New-ScheduledTaskAction -Execute $env:ComSpec -Argument '/d /c exit 0'
    Register-ScheduledTask -TaskName $taskName -Action $foreignAction -Force | Out-Null
    $reject = Start-Process -FilePath $ps -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' +
        $installer + '" -TaskName ' + $taskName + ' -Action Stop') -PassThru -NoNewWindow `
        -RedirectStandardOutput (Join-Path $fixture 'foreign-task.stdout.log') `
        -RedirectStandardError (Join-Path $fixture 'foreign-task.stderr.log')
    $null = $reject.Handle
    $reject.WaitForExit()
    if ($reject.ExitCode -ne 1) { throw 'Foreign task rejection did not return exit code 1' }
    $reject.Dispose()
    if ((Get-ScheduledTask -TaskName $taskName).Actions.Execute -ne $env:ComSpec) { throw 'Foreign task was modified' }
    Write-Output "PASS: IPv6, task ownership, duplicate start, update, stop, exit code, log retention ($fixture)"
} finally {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($task) {
        if ($task.Actions.Execute -eq $ps) {
            & $ps -NoProfile -ExecutionPolicy Bypass -File $installer -TaskName $taskName -Action Stop
        }
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
    }
}
