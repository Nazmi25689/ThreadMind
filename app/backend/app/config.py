import os
from pathlib import Path

APP_ROOT = Path(__file__).resolve().parents[2]
BACKEND_ROOT = APP_ROOT / "backend"
DEFAULT_DB = BACKEND_ROOT / "threadmind.db"
FIXTURES_PATH = APP_ROOT / "fixtures" / "scenarios.json"
EVIDENCE_DIR = APP_ROOT.parent / "evidence"


def get_settings() -> dict:
    mock = os.getenv("THREADMIND_MOCK", "0").strip().lower() in {"1", "true", "yes", "on"}
    return {
        "base_url": os.getenv("OPENCSG_BASE_URL", "https://opencsg.com/aigateway/v1").rstrip("/"),
        "api_key": os.getenv("OPENCSG_API_KEY", "").strip(),
        "model": os.getenv("THREADMIND_MODEL", "deepseek-v4.1-flash-1017").strip(),
        "mock": mock,
        "db_path": os.getenv("THREADMIND_DB", str(DEFAULT_DB)),
        "prompt_version": "tm-v1",
        "timeout": float(os.getenv("THREADMIND_TIMEOUT", "60")),
        "review_max_tokens": int(os.getenv("THREADMIND_REVIEW_MAX_TOKENS", "4096")),
    }