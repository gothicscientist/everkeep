<#
.SYNOPSIS
Makes the Windows download: a zip with everything Everkeep needs, Node.js included.

.DESCRIPTION
Run after `npm ci` and `npm run build`. Node.js comes from nodejs.org and must match the
checksum in companion/build-all.mjs and carry its publisher's signature. The package itself is not signed, so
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
if (-not $OutDir) { $OutDir = Join-Path $PSScriptRoot '..\..\out' }
$builder = Join-Path $PSScriptRoot 'build-package.mjs'
$arguments = @($builder, '--out', $OutDir)
if ($Server) { $arguments += @('--server', $Server) }
& node @arguments
if ($LASTEXITCODE -ne 0) { throw 'Windows package build failed' }
