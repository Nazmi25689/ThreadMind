param(
  [string]$AntigravityProject,
  [switch]$Package
)
$ErrorActionPreference='Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
  $passes=0
  $skipped=@()
  npm.cmd run build:web
  if($LASTEXITCODE -ne 0){throw 'Web build failed'}
  foreach($test in (Get-ChildItem -LiteralPath $PSScriptRoot -Filter 'verify-*.mjs' -File | Sort-Object Name)){
    $params=@()
    if($test.Name -eq 'verify-antigravity.mjs'){
      if(!$AntigravityProject){$skipped+=$test.Name;continue}
      $params=@($AntigravityProject)
    }
    $output=node $test.FullName @params
    if($LASTEXITCODE -ne 0){throw "$($test.Name) failed"}
    Write-Output "Passed $($test.Name)"
    $passes++
  }
  node scripts/benchmark-sync-cycles.mjs
  if($LASTEXITCODE -ne 0){throw 'Sync cycle benchmark failed'}
  $passes++
  node "scripts/verify-desktop.cjs"
  if($LASTEXITCODE -ne 0){throw "desktop verification failed"}
  $passes++
  Write-Output "Passed $passes scripts. Skipped $($skipped.Count) $($skipped -join ', ')"
  if($Package){
    if($skipped.Count){throw 'Packaging requires the local model and import tests'}
    & (Join-Path $PSScriptRoot 'package-windows.ps1') -KeepOlder
  }
} finally { Pop-Location }
