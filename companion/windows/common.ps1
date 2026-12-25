# Shared by the Everkeep scripts in this folder. Windows PowerShell 5.1, so ASCII only.

# One argument for a Windows command line. A path such as D:\ ends in a backslash, which
# would otherwise swallow the closing quote and everything after it.
function ConvertTo-Argument([string]$Value) {
  if ($Value -match '["\r\n\0]') { throw 'Settings cannot contain quotes or line breaks.' }
  '"' + ($Value -replace '(\\+)$', '$1$1') + '"'
}

function Assert-ServerAddress([string]$Server) {
  if ($Server -notmatch '^https://' -and $Server -notmatch '^http://(localhost|127\.0\.0\.1)(:|/|$)') {
    throw 'Server address must start with https://'
  }
}

function Test-Inside([string]$Path, [string]$Parent) {
  $inner = [System.IO.Path]::GetFullPath($Path).TrimEnd('\') + '\'
  $outer = [System.IO.Path]::GetFullPath($Parent).TrimEnd('\') + '\'
  $inner.StartsWith($outer, [System.StringComparison]::OrdinalIgnoreCase)
}

# Runs the program in this window and returns its exit code. Its lines go to the screen.
function Invoke-Everkeep([string]$NodePath, [string]$Entry, [string[]]$Arguments) {
  $line = (@($Entry) + $Arguments | ForEach-Object { ConvertTo-Argument $_ }) -join ' '
  $process = Start-Process -FilePath $NodePath -ArgumentList $line -NoNewWindow -PassThru
  $null = $process.Handle # without this, Windows PowerShell loses the exit code
  $process.WaitForExit()
  $process.ExitCode
}

# Ends the saver. Ending its task is not enough: the hidden program would live on.
function Stop-Everkeep([string]$NodePath, [string]$Entry, [string]$ConfigDir, [string]$AppRoot) {
  if ((Test-Path -LiteralPath $NodePath) -and (Test-Path -LiteralPath $Entry)) {
    $code = Invoke-Everkeep $NodePath $Entry @('stop', '--config', $ConfigDir)
    if ($code -ne 0) { Write-Warning 'Everkeep did not end by itself.' }
  }
  if (-not $AppRoot) { return }
  # Only the copy of node.exe that belongs to Everkeep. In full, because Windows can give a
  # short form such as USERNA~1, and lists programs by the long one.
  $own = [System.IO.Path]::GetFullPath((Join-Path $AppRoot 'node.exe'))
  Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.ExecutablePath -eq $own } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
