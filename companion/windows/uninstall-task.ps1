<#
.SYNOPSIS
Stops and removes the per-user Everkeep Companion Windows Scheduled Task.
Saved clips and your folder stay untouched.
#>
[CmdletBinding()]
param(
  [string]$TaskName = 'Everkeep Companion',
  [string]$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [string]$NodePath,
  [string]$ConfigDir = (Join-Path $env:USERPROFILE '.everkeep')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

# First the task, so that it cannot start the saver again.
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Output 'Everkeep no longer starts by itself. Your saved clips were not touched.'
}

if (-not $NodePath) {
  $NodePath = (Get-Command node -ErrorAction SilentlyContinue).Source
}
if ($NodePath) {
  Stop-Everkeep $NodePath (Join-Path $AppRoot 'dist\companion\main.js') $ConfigDir $AppRoot
}
