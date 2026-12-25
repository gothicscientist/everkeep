<#
.SYNOPSIS
Removes Everkeep from this computer. Saved clips stay where they are.
#>
[CmdletBinding()]
param(
  [string]$Id = 'Everkeep',
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [string]$ConfigDir = (Join-Path $env:USERPROFILE '.everkeep'),
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
Set-Location -LiteralPath $env:TEMP # Windows cannot delete the folder a program works in

$failed = $false
try {
  # A mistyped folder must never be emptied.
  if (-not (Test-Path -LiteralPath (Join-Path $InstallDir 'everkeep.json'))) {
    throw "Everkeep is not installed in $InstallDir."
  }
  $node = Join-Path $InstallDir 'node.exe'
  $entry = Join-Path $InstallDir 'dist\companion\main.js'

  & (Join-Path $PSScriptRoot 'uninstall-task.ps1') `
    -TaskName "$Id Companion" -AppRoot $InstallDir -NodePath $node -ConfigDir $ConfigDir | Out-Null
  $null = Invoke-Everkeep $node $entry @('unpair', '--config', $ConfigDir)

  foreach ($name in @('companion.json', 'companion-state.json', 'companion.log', 'companion.log.1')) {
    Remove-Item -LiteralPath (Join-Path $ConfigDir $name) -Force -ErrorAction SilentlyContinue
  }
  if ((Test-Path -LiteralPath $ConfigDir) -and -not (Get-ChildItem -LiteralPath $ConfigDir -Force)) {
    Remove-Item -LiteralPath $ConfigDir -Force
  }

  $menu = Join-Path ([Environment]::GetFolderPath('Programs')) $Id
  foreach ($title in @('Everkeep status', 'Set up Everkeep', 'Remove Everkeep')) {
    Remove-Item -LiteralPath (Join-Path $menu "$title.lnk") -Force -ErrorAction SilentlyContinue
  }
  if ((Test-Path -LiteralPath $menu) -and -not (Get-ChildItem -LiteralPath $menu -Force)) {
    Remove-Item -LiteralPath $menu -Force
  }

  # Windows holds a program's file for a moment after it ends.
  for ($try = 1; Test-Path -LiteralPath $InstallDir; $try++) {
    try {
      Remove-Item -LiteralPath $InstallDir -Recurse -Force
    } catch {
      if ($try -ge 10) { throw "Could not delete $InstallDir. Restart Windows and delete it." }
      Start-Sleep -Milliseconds 500
    }
  }
  # Last, so that Everkeep stays in the list of apps until it is really gone.
  Remove-Item -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$Id" -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host 'Everkeep is removed. Your saved clips are still in their folder.'
} catch {
  $failed = $true
  Write-Host $_.Exception.Message -ForegroundColor Yellow
}
if (-not $Quiet) { Read-Host 'Press Enter to close' | Out-Null }
if ($failed) { exit 1 }
