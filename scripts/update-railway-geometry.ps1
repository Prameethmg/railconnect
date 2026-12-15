[CmdletBinding()]
param(
  [string]$DataDirectory = 'server/data/osm-source',
  [string]$Output = 'server/data/railway-geometry.json'
)

$ErrorActionPreference = 'Stop'
$centralUrl = 'https://download.geofabrik.de/asia/india/central-zone-latest.osm.pbf'
$northernUrl = 'https://download.geofabrik.de/asia/india/northern-zone-latest.osm.pbf'
$central = Join-Path $DataDirectory 'central-zone-latest.osm.pbf'
$northern = Join-Path $DataDirectory 'northern-zone-latest.osm.pbf'

New-Item -ItemType Directory -Force -Path $DataDirectory | Out-Null
Write-Host 'Downloading the authorized Geofabrik Central Zone extract (Nagpur coverage source)...'
& curl.exe --fail --location --retry 3 --continue-at - --output $central $centralUrl
if ($LASTEXITCODE -ne 0) { throw 'Central Zone download failed. No geometry file was written.' }
Write-Host 'Downloading the authorized Geofabrik Northern Zone extract (IIT Delhi coverage source)...'
& curl.exe --fail --location --retry 3 --continue-at - --output $northern $northernUrl
if ($LASTEXITCODE -ne 0) { throw 'Northern Zone download failed. No geometry file was written.' }

npm.cmd run rail:prepare -- --central $central --northern $northern --output $Output
if ($LASTEXITCODE -ne 0) { throw 'Geometry preparation failed. Existing geometry was not replaced.' }
Write-Host "Local railway geometry is ready at $Output"
