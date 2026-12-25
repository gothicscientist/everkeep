<#
.SYNOPSIS
Registers a per-user Windows Scheduled Task so Everkeep Companion starts automatically
at sign-in without administrator rights.

.DESCRIPTION
Runs under the current Windows user account so Windows DPAPI (CurrentUser) protects the
pairing token. Has no window that someone could close by accident, no time limit (Windows
would stop it after 72 hours), and is started again within 15 minutes if it ever ends.
Pair the computer first: a program without a window cannot show a code.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Server,

  [Parameter(Mandatory = $true)]
  [string]$Folder,

  [string]$Name = $env:COMPUTERNAME,
  [string]$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [string]$NodePath,
  [string]$TaskName = 'Everkeep Companion',
  [string]$ConfigDir = (Join-Path $env:USERPROFILE '.everkeep'),
  [switch]$StartNow
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Assert-ServerAddress $Server

$entry = Join-Path $AppRoot 'dist\companion\main.js'
if (-not (Test-Path -LiteralPath $entry)) {
  throw "Could not find $entry. Run 'npm run build' in $AppRoot first."
}

if (-not $NodePath) {
  $NodePath = (Get-Command node -ErrorAction Stop).Source
}
if (-not (Test-Path -LiteralPath $NodePath)) {
  throw "Could not find node.exe at $NodePath."
}

$resolvedFolder = [System.IO.Path]::GetFullPath($Folder)
$quoted = @(
  $NodePath, $entry, 'start', '--background',
  '--server', $Server, '--folder', $resolvedFolder, '--name', $Name, '--config', $ConfigDir
) | ForEach-Object { ConvertTo-Argument $_ }

# conhost --headless gives a console program no window.
$action = New-ScheduledTaskAction `
  -Execute (Join-Path $env:SystemRoot 'System32\conhost.exe') `
  -Argument ('--headless ' + ($quoted -join ' '))

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
# The second one starts the saver again if it ever ends. IgnoreNew makes it do nothing otherwise.
$triggers = @(
  (New-ScheduledTaskTrigger -AtLogOn -User $user),
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 15))
)
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable

$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $triggers `
  -Settings $settings `
  -Principal $principal `
  -Description 'Saves Ring clips automatically to your chosen folder via Everkeep.' `
  -Force | Out-Null

Write-Output 'Everkeep starts by itself when you sign in to Windows.'

if ($StartNow) {
  Start-ScheduledTask -TaskName $TaskName
}
