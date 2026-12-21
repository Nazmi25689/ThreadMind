[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root=Get-Item -LiteralPath (Join-Path $PSScriptRoot '../../../releases')
if($root.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected releases link'}
$versions=@(Get-ChildItem -LiteralPath $root.FullName -Directory | Where-Object {
  $_.Name -cmatch '^ThreadMind-win-x64-\d{8}-\d{6}$' -and
  (Test-Path -LiteralPath ($_.FullName+'.zip') -PathType Leaf) -and
  (Test-Path -LiteralPath (Join-Path $_.FullName 'ThreadMind.exe') -PathType Leaf)
} | Sort-Object Name -Descending)

# Retain any folder containing edits or extra files, even when it has a matching ZIP.
function Test-UnchangedRelease($dir,$archive){
  if(($dir.Attributes -bor $archive.Attributes) -band [IO.FileAttributes]::ReparsePoint){return $false}
  $items=Get-ChildItem -LiteralPath $dir.FullName -Recurse -Force
  if($items | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}){return $false}
  $files=@($items | Where-Object {!$_.PSIsContainer})
  # The first Windows build used GBK file names without a UTF-8 flag.
  $encoding=if($dir.Name -eq 'ThreadMind-win-x64-20261219-190639'){[Text.Encoding]::GetEncoding(936)}else{[Text.Encoding]::UTF8}
  $zip=[IO.Compression.ZipFile]::Open($archive.FullName,[IO.Compression.ZipArchiveMode]::Read,$encoding)
  try {
    $entries=@{}
    foreach($entry in $zip.Entries){
      if($entry.Name){$entries.Add($entry.FullName.Replace('\','/'),$entry)}
    }
    if($files.Count -ne $entries.Count){return $false}
    foreach($file in $files){
      $name=$file.FullName.Substring($dir.Parent.FullName.Length+1).Replace('\','/')
      $entry=$entries[$name]
      if(!$entry -or $entry.Length -ne $file.Length -or $name -match '\.(db|env|sqlite|sqlite3)$'){return $false}
      $stream=$entry.Open()
      try {$hash=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash}
      finally {$stream.Dispose()}
      if($hash -ne (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash){return $false}
    }
    return $true
  } finally {$zip.Dispose()}
}
$active=@(Get-Process -Name ThreadMind -ErrorAction SilentlyContinue | ForEach-Object {$_.Path})
foreach($dir in ($versions | Select-Object -Skip 2)){
  $archive=Get-Item -LiteralPath ($dir.FullName+'.zip')
  if($dir.Parent.FullName -ne $root.FullName -or $archive.DirectoryName -ne $root.FullName){throw 'Unexpected release location'}
  if($active -contains (Join-Path $dir.FullName 'ThreadMind.exe')){continue}
  if(!(Test-UnchangedRelease $dir $archive)){
    Write-Warning "Preserving modified release $($dir.Name)"
    continue
  }
  if($PSCmdlet.ShouldProcess($dir.FullName,'Remove old build and matching ZIP')){
    Remove-Item -LiteralPath $dir.FullName -Recurse -Force
    Remove-Item -LiteralPath $archive.FullName -Force
    Write-Output "Removed $($dir.Name)"
  }
}
