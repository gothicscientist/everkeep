<#
.SYNOPSIS
Installs Everkeep for this Windows user, connects this computer, and starts saving clips.
Needs no administrator rights and no other programs. Run it again to update Everkeep,
choose another folder, or connect this computer again.
#>
[CmdletBinding()]
param(
  # Built into the package. Only needed for a package made without one.
  [string]$Server,
  [string]$Folder,
  [string]$Name = $env:COMPUTERNAME,
  # Another name installs a separate copy beside the first. Used by the tests.
  [string]$Id = 'Everkeep',
  [string]$InstallDir,
  [string]$ConfigDir = (Join-Path $env:USERPROFILE '.everkeep'),
  # Asks nothing and opens nothing.
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

if ($Id -notmatch '^[A-Za-z0-9 ]{1,40}$') { throw 'The name can only have letters, numbers and spaces.' }
if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Programs\$Id" }
$InstallDir = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd('\')
$ConfigDir = [System.IO.Path]::GetFullPath($ConfigDir).TrimEnd('\')
$package = Split-Path -Parent $PSScriptRoot
$about = Get-Content -LiteralPath (Join-Path $package 'everkeep.json') -Raw | ConvertFrom-Json

$taskName = "$Id Companion"
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) $Id
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$Id"
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$node = Join-Path $InstallDir 'node.exe'
$entry = Join-Path $InstallDir 'dist\companion\main.js'

function Get-SavedSetting([string]$Setting) {
  try {
    (Get-Content -LiteralPath (Join-Path $ConfigDir 'companion.json') -Raw -ErrorAction Stop | ConvertFrom-Json).$Setting
  } catch { $null }
}

# Says what is wrong with a folder, or nothing.
function Get-FolderProblem([string]$Path) {
  # An update or removal deletes these.
  if ((Test-Inside $Path $InstallDir) -or (Test-Inside $Path $ConfigDir)) {
    return 'Everkeep keeps its own files there. Choose another folder.'
  }
  try {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
    $probe = Join-Path $Path ".everkeep-test-$([guid]::NewGuid().ToString('N'))"
    [System.IO.File]::WriteAllText($probe, 'test')
    [System.IO.File]::Delete($probe)
  } catch {
    return 'Everkeep cannot save there. Is the drive connected, and are you allowed to save in it?'
  }
}

function Read-Folder([string]$Suggested) {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'Where should Everkeep save your clips?'
  $dialog.SelectedPath = $Suggested
  # Without an owner in front, the dialog can open behind other windows.
  $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
  try {
    if ($dialog.ShowDialog($owner) -ne [System.Windows.Forms.DialogResult]::OK) {
      throw 'No folder chosen. Nothing was changed.'
    }
    $dialog.SelectedPath
  } finally {
    $owner.Dispose()
    $dialog.Dispose()
  }
}

# Puts the new version in place whole, or leaves the old one as it was.
function Copy-App {
  $new = "$InstallDir.new"
  $old = "$InstallDir.old"
  foreach ($path in @($InstallDir, $new, $old)) {
    if ((Test-Path -LiteralPath $path) -and -not (Test-Path -LiteralPath (Join-Path $path 'everkeep.json')) -and
        (Get-ChildItem -LiteralPath $path -Force | Select-Object -First 1)) {
      throw "$path holds files that are not Everkeep's. Move them first."
    }
  }
  if ((Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath $InstallDir)) {
    Move-Item -LiteralPath $old -Destination $InstallDir # an update that was cut off
  }
  foreach ($path in @($new, $old)) {
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Recurse -Force }
  }
  New-Item -ItemType Directory -Path $new -Force | Out-Null
  # First, so that a copy that was cut off is known as ours.
  Copy-Item -LiteralPath (Join-Path $package 'everkeep.json') -Destination $new
  Get-ChildItem -LiteralPath $package -Force |
    Copy-Item -Destination $new -Recurse -Force

  Stop-Everkeep $node $entry $ConfigDir $InstallDir
  if (Test-Path -LiteralPath $InstallDir) { Move-Item -LiteralPath $InstallDir -Destination $old }
  try {
    Move-Item -LiteralPath $new -Destination $InstallDir
  } catch {
    if (Test-Path -LiteralPath $old) { Move-Item -LiteralPath $old -Destination $InstallDir }
    throw
  }
  if (Test-Path -LiteralPath $old) {
    Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Add-MenuItem([string]$Title, [string]$Script) {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $menu "$Title.lnk"))
  $shortcut.TargetPath = $powershell
  $shortcut.Arguments = Get-ScriptArguments $Script
  $shortcut.WorkingDirectory = $env:USERPROFILE # not the app folder: removal deletes that
  $shortcut.Save()
}

function Get-ScriptArguments([string]$Script) {
  $parts = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (ConvertTo-Argument (Join-Path $InstallDir "windows\$Script")))
  $parts += @('-Id', (ConvertTo-Argument $Id), '-InstallDir', (ConvertTo-Argument $InstallDir), '-ConfigDir', (ConvertTo-Argument $ConfigDir))
  $parts -join ' '
}

function Install-Everkeep {
  $address = @($Server, $about.server, (Get-SavedSetting 'server')) | Where-Object { $_ } | Select-Object -First 1
  if (-not $address) { throw 'This package has no Everkeep address. Download it again from your Everkeep page.' }
  Assert-ServerAddress $address

  $chosen = $Folder
  $suggested = Get-SavedSetting 'folder'
  if (-not $suggested) { $suggested = Join-Path ([Environment]::GetFolderPath('MyVideos')) 'Ring Clips' }
  while ($true) {
    if (-not $chosen) {
      if ($Quiet) { throw 'Say where to save clips with -Folder.' }
      Write-Host 'Choose where to save your clips.'
      $chosen = Read-Folder $suggested
    }
    $problem = Get-FolderProblem $chosen
    if (-not $problem) { break }
    if ($Quiet) { throw $problem }
    Write-Host $problem -ForegroundColor Yellow
    $chosen = $null
  }
  $chosen = [System.IO.Path]::GetFullPath($chosen)

  Write-Host 'Installing Everkeep...'
  # From the Start menu, this script is already the installed one.
  if ($package.TrimEnd('\') -ne $InstallDir) { Copy-App }
  else { Stop-Everkeep $node $entry $ConfigDir $InstallDir }

  New-Item -ItemType Directory -Path $menu -Force | Out-Null
  Add-MenuItem 'Everkeep status' 'status.ps1'
  Add-MenuItem 'Set up Everkeep' 'setup.ps1'
  Add-MenuItem 'Remove Everkeep' 'uninstall.ps1'
  New-Item -Path $uninstallKey -Force | Out-Null
  $values = @{
    DisplayName     = $Id
    DisplayVersion  = [string]$about.version
    Publisher       = 'Everkeep'
    InstallLocation = $InstallDir
    UninstallString = "`"$powershell`" $(Get-ScriptArguments 'uninstall.ps1')"
  }
  foreach ($key in $values.Keys) { Set-ItemProperty -Path $uninstallKey -Name $key -Value $values[$key] }
  foreach ($key in @('NoModify', 'NoRepair')) { Set-ItemProperty -Path $uninstallKey -Name $key -Value 1 -Type DWord }

  # In this window, where the customer can read the code.
  $arguments = @('pair', '--server', $address, '--folder', $chosen, '--name', $Name, '--config', $ConfigDir, '--new-folder')
  if (-not $Quiet) { $arguments += '--open' }
  if ((Invoke-Everkeep $node $entry $arguments) -ne 0) {
    throw 'This computer is not connected yet. Open "Set up Everkeep" from the Start menu to try again.'
  }

  & (Join-Path $InstallDir 'windows\install-task.ps1') `
    -Server $address -Folder $chosen -Name $Name -AppRoot $InstallDir -NodePath $node `
    -TaskName $taskName -ConfigDir $ConfigDir -StartNow | Out-Null

  for ($try = 0; $try -lt 30; $try++) {
    Start-Sleep -Seconds 1
    $status = & $node $entry status --json --config $ConfigDir | ConvertFrom-Json
    if ($status.phase -notin @('stopped', 'starting')) { break }
  }
  Write-Host ''
  Write-Host $status.message
  if ($status.phase -eq 'saving') {
    Write-Host 'You can close this window. Everkeep keeps running, also after a restart.' -ForegroundColor Green
  } else {
    throw 'Everkeep is installed but not saving yet. Open "Everkeep status" from the Start menu.'
  }
}

$failed = $false
try {
  Install-Everkeep
} catch {
  $failed = $true
  Write-Host ''
  Write-Host $_.Exception.Message -ForegroundColor Yellow
}
if (-not $Quiet) { Read-Host 'Press Enter to close' | Out-Null }
if ($failed) { exit 1 }
