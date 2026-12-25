<#
.SYNOPSIS
Makes the Windows download: a zip with everything Everkeep needs, Node.js included.

.DESCRIPTION
Run after `npm ci` and `npm run build`. Node.js comes from nodejs.org and must match the
checksum below and carry its publisher's signature. The package itself is not signed, so
Windows SmartScreen may warn about it.
To move to another Node.js version, copy its checksum from
https://nodejs.org/dist/<version>/SHASUMS256.txt
#>
[CmdletBinding()]
param(
  # The live address, so that customers never have to type it.
  [string]$Server,
  [string]$OutDir
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes downloads very slow
. (Join-Path $PSScriptRoot 'common.ps1')

$nodeVersion = 'v24.24.0'
$nodeSha256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'

if ($Server) { Assert-ServerAddress $Server }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $OutDir) { $OutDir = Join-Path $root 'out' }
$companion = Join-Path $root 'dist\companion'
if (-not (Test-Path -LiteralPath (Join-Path $companion 'main.js'))) { throw 'Run npm run build first.' }
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version

New-Item -ItemType Directory -Path $OutDir -Force | Out-Null
$work = Join-Path $OutDir "work-$([guid]::NewGuid().ToString('N'))"
$top = Join-Path $work 'Everkeep'
$app = Join-Path $top 'app'
New-Item -ItemType Directory -Path (Join-Path $app 'dist\companion'), (Join-Path $app 'windows') -Force | Out-Null

try {
  $nodeName = "node-$nodeVersion-win-x64"
  $nodeZip = Join-Path $work 'node.zip'
  for ($try = 1; ; $try++) {
    try {
      Invoke-WebRequest -UseBasicParsing -Uri "https://nodejs.org/dist/$nodeVersion/$nodeName.zip" -OutFile $nodeZip
      break
    } catch {
      if ($try -eq 3) { throw }
      Start-Sleep -Seconds (5 * $try)
    }
  }
  $actual = (Get-FileHash -LiteralPath $nodeZip -Algorithm SHA256).Hash
  if ($actual -ne $nodeSha256) { throw "Node.js download has checksum $actual, expected $nodeSha256" }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [System.IO.Compression.ZipFile]::OpenRead($nodeZip)
  try {
    foreach ($pair in @(@('node.exe', 'node.exe'), @('LICENSE', 'LICENSE-node.txt'))) {
      $found = $archive.GetEntry("$nodeName/$($pair[0])")
      if (-not $found) { throw "Node.js download has no $($pair[0])" }
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($found, (Join-Path $app $pair[1]))
    }
  } finally {
    $archive.Dispose()
  }
  $signature = Get-AuthenticodeSignature -LiteralPath (Join-Path $app 'node.exe')
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'OpenJS Foundation') {
    throw "node.exe is not signed by the OpenJS Foundation ($($signature.Status))"
  }

  Copy-Item -Path (Join-Path $companion '*.js') -Destination (Join-Path $app 'dist\companion')
  foreach ($name in @('common', 'setup', 'status', 'uninstall', 'install-task', 'uninstall-task')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot "$name.ps1") -Destination (Join-Path $app 'windows')
  }
  $utf8 = New-Object System.Text.UTF8Encoding $false
  # Node reads the first to run the program's files as modules, setup reads the second.
  [System.IO.File]::WriteAllText((Join-Path $app 'package.json'), '{"type":"module"}', $utf8)
  $about = [ordered]@{ version = $version; server = $Server; node = $nodeVersion } | ConvertTo-Json -Compress
  [System.IO.File]::WriteAllText((Join-Path $app 'everkeep.json'), $about, $utf8)
  # Old line endings: cmd.exe can misread anything else.
  foreach ($name in @('Set up Everkeep.cmd', 'Read me first.txt')) {
    $text = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot $name)) -replace "`r?`n", "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $top $name), $text, [System.Text.Encoding]::ASCII)
  }

  $zip = Join-Path $OutDir "Everkeep-$version-windows-x64.zip"
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
  Compress-Archive -Path $top -DestinationPath $zip -CompressionLevel Optimal
  $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  [System.IO.File]::WriteAllText("$zip.sha256", "$hash  $(Split-Path -Leaf $zip)`n", $utf8)
  Write-Output $zip
} finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
