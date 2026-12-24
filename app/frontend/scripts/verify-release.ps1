param(
  [string]$AntigravityProject,
  [int]$OllamaPort,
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
    if($test.Name -match 'verify-(local-model|holdout)\.mjs'){
      if(!$OllamaPort){$skipped+=$test.Name;continue}
      $params=@($OllamaPort)
    }
    if($test.Name -eq 'verify-antigravity.mjs'){
      if(!$AntigravityProject){$skipped+=$test.Name;continue}
      $params=@($AntigravityProject)
    }
    $output=node $test.FullName @params
    if($LASTEXITCODE -ne 0){throw "$($test.Name) failed"}
    if($test.Name -eq 'verify-holdout.mjs' -and ($output -join ' ') -notmatch 'Matched evidence, subject and status: 4 / 4'){
      throw 'Holdout did not meet 4/4'
    }
    Write-Output "Passed $($test.Name)"
    $passes++
  }
  node scripts/benchmark-sync-cycles.mjs
  if($LASTEXITCODE -ne 0){throw 'Sync cycle benchmark failed'}
  $passes++
  foreach($target in 'web','desktop'){
    node "scripts/verify-$target.cjs"
    if($LASTEXITCODE -ne 0){throw "$target verification failed"}
    $passes++
  }
  Write-Output "Passed $passes scripts. Skipped $($skipped.Count) $($skipped -join ', ')"
  if($Package){
    if($skipped.Count){throw 'Packaging requires the local model and import tests'}
    & (Join-Path $PSScriptRoot 'package-windows.ps1') -KeepOlder
  }
} finally { Pop-Location }
