# ThreadMind（思绪）

ThreadMind 是盐城 OPC 先锋挑战赛的本地优先原型，面向一人公司与独立开发者，用于把两路并行讨论中的共同约束、原始证据、人工裁决和有效决定整理成可直接交给新会话的执行稿。

当前版本已经打通核心链路：共同约束与双栏材料、原句定位、本地规则与平台语义复核、逐项冲突裁决、确认采纳与重检、上下文交接、快照保存、调用用量查看，并附带跨项目关键词找回、只读关系画布和响应式窄屏界面。

## 技术架构

- 后端：Python 3、FastAPI、SQLite、httpx
- 前端：React、TypeScript、Vite、Lucide
- 托管方式：Vite 构建为 `frontend/dist`，由 FastAPI 在同一个本地端口托管，同时提供 `/api/*`
- 模型接入：盐城平台 OpenAI 兼容接口，密钥只从服务端环境变量读取
- 测试：Pytest 覆盖规则、完整原型流程、持久化、受保护基线变更和旧库迁移

## 目录结构

```text
ThreadMind/
├─ app/
│  ├─ backend/              FastAPI、SQLite、规则、平台客户端与测试
│  ├─ frontend/             React/Vite 六页面工作台
│  ├─ fixtures/             三个合成演示场景
│  ├─ scripts/
│  │  ├─ dev.ps1            构建并启动本地服务
│  │  └─ verify_platform.py 真实平台端到端取证
│  ├─ .env.example
│  └─ README.md
├─ docs/                    设计资料
└─ evidence/                脱敏验证报告
```

## 快速开始

在 Windows PowerShell 中执行。

### 1. 安装依赖

```powershell
Set-Location 'ThreadMind\app'
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm ci --prefix frontend
```

### 2. 配置环境变量

`.env.example` 仅作变量说明，本工程不会自动加载 `.env`。请在当前终端设置环境变量，或写入系统环境。不要把真实密钥写入代码、数据库或证据文件。

真实平台模式至少需要：

```powershell
$env:OPENCSG_API_KEY = 'your_key_here'
$env:THREADMIND_MOCK = '0'
```

可选变量如下。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `THREADMIND_MOCK` | `0` | `1/true` 启用模拟回放，不调用真实平台 |
| `OPENCSG_BASE_URL` | `https://opencsg.com/aigateway/v1` | 平台接口地址 |
| `OPENCSG_API_KEY` | 空 | 平台密钥，只在后端进程内读取 |
| `THREADMIND_MODEL` | `deepseek-v4.1-flash-1017` | 请求模型名 |
| `THREADMIND_DB` | `backend/threadmind.db` | SQLite 路径，建议使用绝对路径 |
| `THREADMIND_TIMEOUT` | `60` | 单次请求超时秒数 |
| `THREADMIND_REVIEW_MAX_TOKENS` | `4096` | 首轮语义复核输出上限 |

### 3. 构建并启动

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

默认会先构建前端，再在 `http://127.0.0.1:8000` 启动由 FastAPI 托管的完整应用。浏览器地址仅作本地访问提示，脚本不会自动打开浏览器。

常用参数：

| 参数 | 作用 |
| --- | --- |
| `-Port 8010` | 修改本地监听端口 |
| `-Mock` | 本次启动使用模拟模式，不消耗平台 tokens |
| `-NoBuild` | 跳过前端构建，直接使用已有 `frontend/dist` |
| `-BuildOnly` | 只构建前端，不启动服务 |
| `-Reload` | 为后端开启 Uvicorn 自动重载 |

例如使用独立临时数据库启动模拟服务：

```powershell
$env:THREADMIND_DB = "$env:TEMP\threadmind-mock.db"
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Mock -Port 8010 -NoBuild
```

## 运行模式

| 条件 | 模式 | 行为 |
| --- | --- | --- |
| `THREADMIND_MOCK=1` | `mock` | 使用本地规则回放，调用日志记为模拟且总 token 为 0，不可作为平台凭证 |
| 关闭模拟且配置了 `OPENCSG_API_KEY` | `platform` | 调用盐城平台做语义复核，与确定性规则合并；输出无法解析或为空时最多重试一次 |
| 关闭模拟且未配置密钥 | `local` | 只运行本地确定性规则，不发起外部请求 |

平台调用失败并完成受控重试后仍无法得到可用结果时，复核会回退到本地规则，并在页面和接口中明确标记为 `rule_fallback`。模型引文必须能在原文中逐字定位，无法定位的引文会降级为人工核实。

## 测试与构建

在工作区根目录执行：

```powershell
Push-Location 'ThreadMind\app\backend'
try {
  .\.venv\Scripts\python.exe -m pytest -q tests
}
finally {
  Pop-Location
}

npm run build --prefix 'ThreadMind\app\frontend'
```

本次开发核验结果：

- 后端测试：`12 passed`，仅有 Starlette/httpx 弃用警告
- 前端构建：通过，`1590 modules transformed`
- 真实平台端到端：三个合成场景全部以 `platform` 模式通过，首轮引文定位失效数为 0，预览、下载与快照正文一致，重载后持久化正常
- 真实平台用量：三个场景首轮复核共 8969 tokens，另有一次 79 tokens 连通性检查；预约场景首次输出截断后执行一次受控重试，全流程总计 8745 tokens
- 六页面 UI 自动化：58 项通过，覆盖 390px 窄屏、跨项目找回和模拟模式完整写入链路

脱敏证据位于 `ThreadMind/evidence/2026-12-17-real-platform-verification.json`。

## 真实平台复验

`scripts/verify_platform.py` 会真实调用盐城平台并消耗 tokens。除非确需重新取证，不要重复运行。复验时使用独立临时数据库和独立端口，避免改动日常演示库。

终端 A 启动真实平台服务：

```powershell
Set-Location ThreadMind\app
$env:OPENCSG_API_KEY = 'your_key_here'
$env:THREADMIND_MOCK = '0'
$env:THREADMIND_DB = "$env:TEMP\threadmind-platform-verify.db"
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -Port 8001 -NoBuild
```

终端 B 执行端到端验证：

```powershell
Set-Location ThreadMind\app
$env:OPENCSG_API_KEY = 'your_key_here'
$env:THREADMIND_MOCK = '0'
backend\.venv\Scripts\python.exe scripts\verify_platform.py --base-url http://127.0.0.1:8001
```

默认输出会覆盖 `ThreadMind/evidence/2026-12-17-real-platform-verification.json`。需要保留旧报告时，使用 `--output` 指定新文件。报告只记录合成样例、模型、请求 ID、用量、延迟和验证结果，不包含 API key、Authorization 请求头或真实客户材料。

## 安全边界

- API key 只由后端从环境变量读取，不写入 SQLite、前端包或证据报告
- 默认数据库为本地 SQLite，导入的讨论材料和用户裁决会保存在数据库内，请不要直接录入真实敏感材料
- 演示文件和测试样例均为合成内容
- 真实平台调用失败时会保留错误调用日志，再按规则回退并明确标记

## 已知限制

- 首版支持两路讨论和一次合并，不提供任意 DAG 编辑或实时多模型并发续聊
- 思维画布为只读关系视图，不能拖拽改写来源记录
- 跨会话找回是前端加载项目后的本地关键词过滤，不是语义检索
- 盐城平台当前未返回单价，界面中的成本显示为“未知”
- 核心语义复核依赖盐城平台模型，离线或平台异常时由确定性规则兜底并明确标记 `rule_fallback`
- 参赛账号绑定与报名状态仍待人工核实
