# backend/tests/test_import_cycles.py
"""Importing the chat modules first, in a fresh interpreter, never hits an import cycle.

app.services.chat imports app.api.schemas, which runs app/api/__init__.py. If that package
init imported the chat router, importing app.services.chat first would fail on a partially
initialized module (plan 03-01 import-cycle rule).
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _run(code: str, tmp_path: Path) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "FINALLY_DB_PATH": str(tmp_path / "x.db")}
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


@pytest.mark.parametrize(
    "code",
    [
        "import app.services.chat\nimport app.main\n",
        "import app.api.chat\nimport app.main\n",
        "import app.llm\nimport app.services.chat\n",
    ],
    ids=["services-chat-first", "api-chat-first", "llm-first"],
)
def test_chat_modules_import_first_without_a_cycle(code, tmp_path):
    result = _run(code, tmp_path)
    assert result.returncode == 0, result.stderr


def test_llm_package_imports_nothing_from_services_or_api(tmp_path):
    code = (
        "import sys\n"
        "import app.llm\n"
        "bad = sorted(m for m in sys.modules if m.startswith(('app.services', 'app.api')))\n"
        "assert not bad, bad\n"
    )
    result = _run(code, tmp_path)
    assert result.returncode == 0, result.stderr
