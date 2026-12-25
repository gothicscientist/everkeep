<#
.SYNOPSIS
Registers a per-user Windows Scheduled Task so Everkeep Companion starts automatically
at sign-in without administrator rights.

.DESCRIPTION
Runs under the current Windows user account so Windows DPAPI (CurrentUser) protects the
pairing token. Uses an unlimited execution time limit so Windows does not stop the saver
after 72 hours, and restarts automatically after brief failures.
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
  [switch]$NewFolder,
  [switch]$StartNow
)

$ErrorActionPreference = 'Stop'

if ($Server -notmatch '^https://' -and $Server -notmatch '^http://(localhost|127\.0\.0\.1)(:|/|$)') {
  throw 'Server address must start with https://'
}
foreach ($value in @($Server, $Folder, $Name, $TaskName)) {
  if ($value -match '[\r\n\0"]') {
    throw 'Settings cannot contain quotes or line breaks.'
  }
}

$entry = Join-Path $AppRoot 'dist\companion\main.js'
if (-not (Test-Path -LiteralPath $entry)) {
  throw "Could not find $entry. Run 'npm run build' in $AppRoot first."
}

if (-not $NodePath) {
  $cmd = Get-Command node -ErrorAction Stop
  $NodePath = $cmd.Source
}
if (-not (Test-Path -LiteralPath $NodePath)) {
  throw "Could not find node.exe at $NodePath."
}

$resolvedFolder = [System.IO.Path]::GetFullPath($Folder)
$argsList = @(
  "`"$entry`""
  'start'
  '--server'
  "`"$Server`""
  '--folder'
  "`"$resolvedFolder`""
  '--name'
  "`"$Name`""
)
if ($NewFolder) {
  $argsList += '--new-folder'
}
$argumentString = $argsList -join ' '

$action = New-ScheduledTaskAction -Execute $NodePath -Argument $argumentString -WorkingDirectory $AppRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -MultipleInstances IgnoreNew `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description 'Saves Ring clips automatically to your chosen folder via Everkeep.' `
  -Force | Out-Null

Write-Output "Installed scheduled task '$TaskName' for $env:USERNAME."
Write-Output "Clips folder: $resolvedFolder"
Write-Output "Check status anytime with: npm run companion -- status"

if ($StartNow) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Output "Started '$TaskName'."
}
