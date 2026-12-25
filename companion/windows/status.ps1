<#
.SYNOPSIS
Shows whether Everkeep is saving clips on this computer.
#>
[CmdletBinding()]
param(
  [string]$Id = 'Everkeep',
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [string]$ConfigDir = (Join-Path $env:USERPROFILE '.everkeep'),
  [switch]$Quiet
)

$status = & (Join-Path $InstallDir 'node.exe') (Join-Path $InstallDir 'dist\companion\main.js') status --config $ConfigDir
$code = $LASTEXITCODE # 0 while it is saving
$status | ForEach-Object { Write-Host $_ }
Write-Host ''
if (-not $Quiet) { Read-Host 'Press Enter to close' | Out-Null }
exit $code
