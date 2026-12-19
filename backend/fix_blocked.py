"""Works around Windows Smart App Control / Application Control blocking SQLAlchemy.

SQLAlchemy ships optional compiled speed-ups (.pyd files) next to plain Python versions
of the same code. Windows can block those unsigned .pyd files. When that happens,
this script removes only SQLAlchemy's compiled files so the plain Python versions are used.
Everything works the same; database calls are only slightly slower (not noticeable here).

Run from the project folder:
    .\\backend\\.venv\\Scripts\\python.exe .\\backend\\fix_blocked.py
"""

import importlib.util
import subprocess
import sys
from pathlib import Path


def sqlalchemy_loads() -> tuple[bool, str]:
    # Test in a fresh Python process so a failed import does not stay cached here
    result = subprocess.run([sys.executable, "-c", "import sqlalchemy.sql.cache_key, sqlalchemy.orm"], capture_output=True, text=True)
    return result.returncode == 0, (result.stderr.strip().splitlines() or [""])[-1]


def main() -> int:
    ok, error = sqlalchemy_loads()
    if ok:
        print("[OK]   SQLAlchemy loads normally. Nothing to fix.")
        return 0
    print(f"[INFO] SQLAlchemy is blocked: {error}")

    spec = importlib.util.find_spec("sqlalchemy")
    if not spec or not spec.submodule_search_locations:
        print("[FAIL] SQLAlchemy is not installed. Run setup.ps1 first.")
        return 1
    package_dir = Path(list(spec.submodule_search_locations)[0])
    compiled = [p for p in package_dir.rglob("*") if p.suffix in (".pyd", ".so")]
    for path in compiled:
        # Each compiled file has a plain Python twin with the same name
        if path.with_name(path.name.split(".")[0] + ".py").exists():
            path.unlink()
            print(f"       removed {path.relative_to(package_dir.parent)}")

    ok, error = sqlalchemy_loads()
    if ok:
        print("[OK]   SQLAlchemy now runs in plain Python mode.")
        return 0
    print(f"[FAIL] SQLAlchemy still does not load: {error}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
