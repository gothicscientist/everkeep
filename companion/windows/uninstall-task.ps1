<#
.SYNOPSIS
Stops and removes the per-user Everkeep Companion Windows Scheduled Task.
Saved clips and your folder stay untouched.
#>
[CmdletBinding()]
param(
  [string]$TaskName = 'Everkeep Companion'
)

$ErrorActionPreference = 'Stop'

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not $existing) {
  Write-Output "Scheduled task '$TaskName' is not installed."
  exit 0
}

try {
  Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
} catch {
  # Task may already be stopped.
}

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
Write-Output "Removed scheduled task '$TaskName'. Your saved clips were not touched."
