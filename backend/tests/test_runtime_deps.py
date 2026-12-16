# backend/tests/test_runtime_deps.py
"""The production server needs runtime dependencies only (FIX-04).

`rich` is a dev dependency used by `market-demo`. Each test runs a fresh interpreter
with `sys.modules["rich"] = None`, so any `import rich` raises ImportError, which is
what a `--no-dev` install looks like to the server's import chain.
"""

import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]

BLOCK_RICH = "import sys\nsys.modules['rich'] = None\n"


def _run(code: str, tmp_path: Path, check: bool = True) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "FINALLY_DB_PATH": str(tmp_path / "x.db")}
    return subprocess.run(
        [sys.executable, "-c", BLOCK_RICH + code],
        check=check,
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )


def test_server_modules_import_without_rich(tmp_path):
    code = (
        "import importlib, pkgutil\n"
        "import app\n"
        "def fail(name):\n"
        "    raise ImportError(f'could not import package {name}')\n"
        "for m in pkgutil.walk_packages(app.__path__, 'app.', onerror=fail):\n"
        "    if m.name != 'app.market.demo':\n"
        "        importlib.import_module(m.name)\n"
        "import app.main\n"
        "assert app.main.app is not None\n"
        "print('ok')\n"
    )
    assert _run(code, tmp_path).stdout.strip() == "ok"


def test_demo_without_rich_explains_how_to_install(tmp_path):
    code = "try:\n    import app.market.demo\nexcept SystemExit as exc:\n    print(exc)\n"
    result = _run(code, tmp_path, check=False)
    assert "uv sync" in result.stdout, result.stderr
    assert result.returncode == 0
