$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'chrome-extension'
$downloadDirectory = Join-Path $root 'public\downloads'
$destination = Join-Path $downloadDirectory 'gpt-watermark-chrome-extension.zip'

if (-not (Test-Path -LiteralPath $source -PathType Container)) {
  throw "Chrome extension source folder was not found: $source"
}

New-Item -ItemType Directory -Path $downloadDirectory -Force | Out-Null
Compress-Archive -Path (Join-Path $source '*') -DestinationPath $destination -Force
Write-Output "Packaged Chrome extension: $destination"
