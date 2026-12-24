param([switch]$KeepOlder)
$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$root=Join-Path (Resolve-Path '../..') 'releases'
$folder=Join-Path $root ('ThreadMind-win-x64-'+(Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $folder|Out-Null
Get-ChildItem -LiteralPath 'node_modules/electron/dist' | Where-Object Name -ne 'resources' | Copy-Item -Destination $folder -Recurse
Rename-Item -LiteralPath "$folder/electron.exe" -NewName 'ThreadMind.exe'
$app=Join-Path $folder 'resources/app'
New-Item -ItemType Directory -Path "$app/desktop","$app/server","$app/dist-web" | Out-Null
Copy-Item desktop/*.cjs "$app/desktop"
Copy-Item server/ai-middleware.mjs,server/organize.mjs,server/deep.mjs,server/mcp-server.mjs "$app/server"
Copy-Item dist-web/assets "$app/dist-web" -Recurse
Copy-Item dist-web/index.html "$app/dist-web"
Copy-Item desktop/README.zh.txt "$folder/使用说明.txt"
Set-Content "$app/package.json" -Encoding ascii -Value '{"name":"threadmind","version":"1.0.0-rc.3","main":"desktop/main.cjs"}'
Set-Content "$folder/离线恢复.cmd" -Encoding ascii -Value '@echo off','start "" "%~dp0ThreadMind.exe" --recover'
Set-Content "$folder/示例 A.txt" -Encoding utf8 -Value "用户：展签必须使用简体中文。`nAI：建议增加英文语音导览。"
Set-Content "$folder/示例 B.txt" -Encoding utf8 -Value "用户：展签必须使用简体中文。`n用户：英文导览先暂缓。`n用户：还要核实展馆面积。"
node scripts/verify-desktop.cjs "$folder/ThreadMind.exe"
if($LASTEXITCODE -ne 0){throw "自测未通过 $LASTEXITCODE"}
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($folder,"$folder.zip",[IO.Compression.CompressionLevel]::Fastest,$true,[Text.Encoding]::UTF8)
$zip=[IO.Compression.ZipFile]::OpenRead("$folder.zip")
try {
  foreach($required in '使用说明.txt','示例 A.txt','示例 B.txt','ThreadMind.exe','离线恢复.cmd','recovery.cjs','backup.cjs'){
    if($zip.Entries.Name -notcontains $required){throw "压缩包缺少 $required"}
  }
  if($zip.Entries.Name -match '\.(db|env|tmbackup|sqlite|bak|jsonl)$' -or $zip.Entries.FullName -match 'semantic-cache'){throw '包含非发布文件'}
} finally {$zip.Dispose()}
Get-Item "$folder.zip"|Select-Object FullName,Length
if(-not $KeepOlder){& (Join-Path $PSScriptRoot 'prune-releases.ps1')}
