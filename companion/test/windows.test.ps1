# Builds the Windows download, then installs, updates and removes it as a customer would,
# against a stand-in for Everkeep. Uses its own names, so an installed Everkeep is not touched.
# Run after `npm ci` and `npm run build`.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$id = 'Everkeep Test ' + [guid]::NewGuid().ToString('N').Substring(0, 6)
$task = "$id Companion"
# In full: Windows can give a short form such as RUNNER~1, and programs report the long one.
$tmp = [System.IO.Path]::GetFullPath((Join-Path $env:TEMP $id))
$clips = Join-Path $tmp "Ring Clips & more"
$config = Join-Path $tmp 'settings'
$install = Join-Path $tmp 'installed app'
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) $id
$key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$id"
$node = Join-Path $install 'node.exe'
$server = $null
$clock = [Diagnostics.Stopwatch]::StartNew()

function Assert([bool]$Ok, [string]$What) {
  if (-not $Ok) { throw "FAILED: $What" }
  Write-Host ("ok  {0}  [{1:n0}s]" -f $What, $clock.Elapsed.TotalSeconds)
}
function Wait-For([scriptblock]$Check, [int]$Seconds = 30) {
  for ($i = 0; $i -lt $Seconds * 4; $i++) {
    if (& $Check) { return $true }
    Start-Sleep -Milliseconds 250
  }
  $false
}
function Get-Saver { Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.ExecutablePath -eq $node } }
function Get-Requests([string]$Path) { @(Get-Content (Join-Path $tmp 'requests.txt') -ErrorAction SilentlyContinue | Where-Object { $_ -like "*$Path" }).Count }
function Invoke-Script([string]$Script, [string[]]$More) {
  $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $Script -Id $id -InstallDir $install -ConfigDir $config -Quiet @More
  $code = $LASTEXITCODE
  $out | ForEach-Object { Write-Host "    $_" }
  $code
}

New-Item -ItemType Directory -Path $tmp -Force | Out-Null
try {
  $server = Start-Process node -ArgumentList "`"$PSScriptRoot\fake-server.mjs`" `"$tmp`"" -WindowStyle Hidden -PassThru
  Assert (Wait-For { Test-Path "$tmp\port.txt" }) 'stand-in server runs'
  $address = "http://127.0.0.1:$(Get-Content "$tmp\port.txt")"

  Write-Host '--- Package'
  $zip = & (Join-Path $root 'companion\windows\build-package.ps1') -Server $address -OutDir (Join-Path $tmp 'out')
  $hash = (Get-FileHash $zip -Algorithm SHA256).Hash
  Assert ((Get-Content "$zip.sha256") -like "$hash  *") 'checksum file matches the package'
  Expand-Archive $zip -DestinationPath "$tmp\Downloads (1)"
  $package = "$tmp\Downloads (1)\Everkeep"
  Assert (Test-Path "$package\Set up Everkeep.cmd") 'package has its start file'
  Assert (-not (Test-Path "$package\app\node_modules")) 'package has no third-party code'
  $setup = "$package\app\windows\setup.ps1"

  Write-Host '--- Folders that are hard to pass on'
  . "$package\app\windows\common.ps1"
  Set-Content "$tmp\echo.cjs" 'require("fs").writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)))'
  $hard = @('D:\', '\\nas\my clips\', 'C:\100% & (mine)', "C:\O'Brien")
  Assert ((Invoke-Everkeep "$package\app\node.exe" "$tmp\echo.cjs" (@("$tmp\echo.json") + $hard)) -eq 0) 'the program gets them'
  $got = Get-Content "$tmp\echo.json" -Raw | ConvertFrom-Json
  Assert (($got -join '|') -ceq ($hard -join '|')) 'a drive root, a NAS path and odd characters arrive whole'

  Write-Host '--- Folders that cannot work'
  Assert ((Invoke-Script $setup @('-Folder', "$install\clips")) -eq 1) 'refuses the folder that updates delete'
  Assert (-not (Get-ScheduledTask $task -ErrorAction SilentlyContinue)) 'nothing starts by itself after a refusal'
  New-Item -ItemType Directory $install | Out-Null
  Set-Content "$install\holiday.txt" 'mine'
  Assert ((Invoke-Script $setup @('-Folder', $clips)) -eq 1) 'refuses an app folder with other files'
  Assert (Test-Path "$install\holiday.txt") 'leaves those files alone'
  Remove-Item $install -Recurse

  Write-Host '--- Install'
  Assert ((Invoke-Script $setup @('-Folder', $clips)) -eq 0) 'setup succeeds'
  $clip = Join-Path $clips 'Front Door\2026-12-25\13-59-35 Motion.mp4'
  Assert (Wait-For { Test-Path -LiteralPath $clip }) 'the clip is in the chosen folder'
  $saver = @(Get-Saver)
  Assert ($saver.Count -eq 1) 'one saver runs'
  Assert ((Get-Process -Id $saver[0].ProcessId).MainWindowHandle -eq 0) 'without a window'
  $triggers = (Get-ScheduledTask $task).Triggers
  Assert (@($triggers | Where-Object { $_.Repetition.Interval -eq 'PT15M' }).Count -eq 1) 'starts again if it ever ends'
  Assert (@($triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' }).Count -eq 1) 'starts at sign-in'
  $stored = Get-Content "$config\companion.json" -Raw
  Assert ($stored -like '*protectedToken*' -and $stored -notlike '*token-1*') 'Windows protects the token'
  Assert ((Get-Content "$config\companion.log" -Raw) -like '*Saved Front Door*') 'writes a log'
  Assert ((Get-ItemProperty $key).DisplayName -eq $id) 'is in the list of apps'
  Assert (@(Get-ChildItem $menu -Filter *.lnk).Count -eq 3) 'is in the Start menu'

  Assert ((Invoke-Script "$install\windows\status.ps1" @()) -eq 0) 'the status item says it is saving'

  Write-Host '--- Starts again after a crash'
  Stop-Process -Id $saver[0].ProcessId -Force
  Assert (Wait-For { (Get-ScheduledTask $task).State -eq 'Ready' }) 'the task notices'
  Start-ScheduledTask $task # what the 15-minute trigger does
  Assert (Wait-For { @(Get-Saver).Count -eq 1 }) 'the saver is back'

  Write-Host '--- Update, with the saver running'
  $before = @(Get-Saver)[0].ProcessId
  Assert ((Invoke-Script $setup @('-Folder', $clips)) -eq 0) 'setup succeeds again'
  Assert (@(Get-Saver).Count -eq 1 -and @(Get-Saver)[0].ProcessId -ne $before) 'the new version runs'
  Assert ((Get-Requests '/pair/start') -eq 1) 'no new code was needed'
  Assert (-not (Test-Path "$install.old") -and -not (Test-Path "$install.new")) 'no old version is left'

  Write-Host '--- Another folder, from the Start menu copy'
  $second = Join-Path $tmp 'Second'
  Assert ((Invoke-Script "$install\windows\setup.ps1" @('-Folder', $second)) -eq 0) 'setup succeeds from the installed copy'
  Assert ((Get-Content "$config\companion.json" -Raw | ConvertFrom-Json).folder -eq $second) 'the folder changed'
  Assert ((Get-Requests '/pair/start') -eq 1) 'no new code was needed'

  Write-Host '--- Remove'
  Assert ((Invoke-Script "$install\windows\uninstall.ps1" @()) -eq 0) 'removal succeeds'
  Assert (@(Get-Saver).Count -eq 0) 'nothing runs'
  Assert (-not (Get-ScheduledTask $task -ErrorAction SilentlyContinue)) 'nothing starts by itself'
  Assert (-not (Test-Path $install) -and -not (Test-Path $config) -and -not (Test-Path $menu) -and -not (Test-Path $key)) 'nothing of Everkeep is left'
  Assert (Test-Path -LiteralPath $clip) 'the clips are still there'
  Assert ((Get-Requests '/unpair') -eq 1) 'the computer is off the Everkeep page'
  Write-Host 'All Windows checks passed'
} catch {
  Write-Host $_ -ForegroundColor Red
  Get-Content "$config\companion.log" -Tail 20 -ErrorAction SilentlyContinue | Write-Host
  Get-ScheduledTaskInfo $task -ErrorAction SilentlyContinue | Format-List LastRunTime, LastTaskResult | Out-String | Write-Host
  exit 1
} finally {
  Unregister-ScheduledTask $task -Confirm:$false -ErrorAction SilentlyContinue
  Get-Saver | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  Remove-Item $key -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item $menu -Recurse -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
