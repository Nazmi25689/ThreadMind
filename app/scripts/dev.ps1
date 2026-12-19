param(
  [ValidateRange(1, 65535)]
  [int]$Port = 8000,

  [switch]$Mock,
  [switch]$NoBuild,
  [switch]$BuildOnly,
  [switch]$Reload
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if ($BuildOnly -and $NoBuild) {
  throw 'BuildOnly 与 NoBuild 不能同时使用。'
}

$appRoot = Split-Path -Parent $PSScriptRoot
$frontendRoot = Join-Path $appRoot 'frontend'
$backendRoot = Join-Path $appRoot 'backend'
$python = Join-Path $backendRoot '.venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $python)) {
  throw "未找到后端虚拟环境：$python。请先创建 backend\.venv 并安装 requirements.txt。"
}

$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCommand) {
  $npmCommand = Get-Command npm -ErrorAction SilentlyContinue
}

if (-not $NoBuild) {
  if (-not $npmCommand) {
    throw '未找到 npm，请先安装 Node.js。'
  }
  if (-not (Test-Path -LiteralPath (Join-Path $frontendRoot 'node_modules'))) {
    throw '未找到 frontend\node_modules，请先在 frontend 目录执行 npm ci。'
  }

  Push-Location $frontendRoot
  try {
    & $npmCommand.Source run build
    if ($LASTEXITCODE -ne 0) {
      throw "前端构建失败，退出码 $LASTEXITCODE。"
    }
  }
  finally {
    Pop-Location
  }
}

if ($BuildOnly) {
  Write-Host '前端构建完成，未启动服务。'
  return
}

$distIndex = Join-Path $frontendRoot 'dist\index.html'
if ($NoBuild -and -not (Test-Path -LiteralPath $distIndex)) {
  Write-Warning '未找到 frontend\dist\index.html，当前仅提供 API 服务。请先构建前端。'
}

$previousMock = [Environment]::GetEnvironmentVariable('THREADMIND_MOCK', 'Process')
try {
  if ($Mock) {
    [Environment]::SetEnvironmentVariable('THREADMIND_MOCK', '1', 'Process')
  }

  $effectiveMock = [Environment]::GetEnvironmentVariable('THREADMIND_MOCK', 'Process')
  $modeText = if ($effectiveMock -match '^(1|true|yes|on)$') { 'mock/模拟' } else { '按 OPENCSG_API_KEY 决定 platform 或 local' }

  Write-Host "ThreadMind 将监听 http://127.0.0.1:$Port"
  Write-Host "运行模式：$modeText"
  Write-Host '按 Ctrl+C 停止服务。'

  $uvicornArgs = @('-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', "$Port")
  if ($Reload) {
    $uvicornArgs += '--reload'
  }

  Push-Location $backendRoot
  try {
    & $python @uvicornArgs
    if ($LASTEXITCODE -ne 0) {
      throw "后端服务异常退出，退出码 $LASTEXITCODE。"
    }
  }
  finally {
    Pop-Location
  }
}
finally {
  [Environment]::SetEnvironmentVariable('THREADMIND_MOCK', $previousMock, 'Process')
}
