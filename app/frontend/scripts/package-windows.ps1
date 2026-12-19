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
Copy-Item server/ai-middleware.mjs,server/organize.mjs,server/mcp-server.mjs "$app/server"
Copy-Item dist-web/assets "$app/dist-web" -Recurse
Copy-Item dist-web/index.html "$app/dist-web"
Copy-Item desktop/README.zh.txt "$folder/使用说明.txt"
Set-Content "$app/package.json" -Encoding ascii -Value '{"name":"threadmind","version":"0.5.0","main":"desktop/main.cjs"}'
Set-Content "$folder/示例 A.txt" -Encoding utf8 -Value "用户：展签必须使用简体中文。`nAI：建议增加英文语音导览。"
Set-Content "$folder/示例 B.txt" -Encoding utf8 -Value "用户：展签必须使用简体中文。`n用户：英文导览先暂缓。`n用户：还要核实展馆面积。"
$log=Join-Path $env:TEMP ('tm-test-'+[guid]::NewGuid()+'.log')
$proc=Start-Process -FilePath "$folder/ThreadMind.exe" -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.err"
Get-Content $log
if($proc.ExitCode -ne 0 -or !(Select-String -Path $log -Pattern 'Desktop SQLite reopen' -Quiet)){Get-Content "$log.err" -Tail 15;throw "自测未通过 $($proc.ExitCode)"}
Add-Type -AssemblyName System.IO.Compression.FileSystem
[IO.Compression.ZipFile]::CreateFromDirectory($folder,"$folder.zip",[IO.Compression.CompressionLevel]::Fastest,$true,[Text.Encoding]::UTF8)
$zip=[IO.Compression.ZipFile]::OpenRead("$folder.zip")
try {
  foreach($required in '使用说明.txt','示例 A.txt','示例 B.txt','ThreadMind.exe'){
    if($zip.Entries.Name -notcontains $required){throw "压缩包缺少 $required"}
  }
  if($zip.Entries.Name -match '\.(db|env)$'){throw '包含非发布文件'}
} finally {$zip.Dispose()}
Get-Item "$folder.zip"|Select-Object FullName,Length
