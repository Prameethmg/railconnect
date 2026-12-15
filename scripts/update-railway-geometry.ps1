$ErrorActionPreference = 'Stop'
npm.cmd run rail:prepare
if ($LASTEXITCODE -ne 0) { throw 'Delhi track refresh failed. Existing map retained.' }
