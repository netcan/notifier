param([Parameter(Mandatory = $true)][string]$NodePath)
$ErrorActionPreference = 'Stop'
try {
    $root = Split-Path -Parent $PSScriptRoot
    Set-Location -LiteralPath $root
    $logDir = Join-Path $root 'outputs\service_logs'
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $cutoff = (Get-Date).AddDays(-30)
    Get-ChildItem -LiteralPath $logDir -File -Filter '*.log' |
        Where-Object { $_.LastWriteTime -lt $cutoff } | Remove-Item
    $stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmss.fffffffZ')
    $entry = Join-Path $root 'dist\server.js'
    $child = Start-Process -FilePath $NodePath -ArgumentList ('"' + $entry + '"') `
        -WorkingDirectory $root -NoNewWindow -PassThru `
        -RedirectStandardOutput (Join-Path $logDir "$stamp.stdout.log") `
        -RedirectStandardError (Join-Path $logDir "$stamp.stderr.log")
    # Keep the handle so Windows PowerShell retains the exit code after termination.
    $null = $child.Handle
    $child.WaitForExit()
    $code = $child.ExitCode
    $child.Dispose()
    if ($null -eq $code) { throw 'Node exit code unavailable' }
    exit $code
} catch {
    [Console]::Error.WriteLine('Notifier launcher failed: ' + $_.Exception.Message)
    exit 1
}
