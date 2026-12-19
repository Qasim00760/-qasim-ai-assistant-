"""Checks which installed Python packages Windows allows to load.

Run from the project folder:
    .\\backend\\.venv\\Scripts\\python.exe .\\backend\\check_imports.py
"""

import importlib

MODULES = [
    ("sqlalchemy", "database"),
    ("pydantic_core", "data validation (FastAPI)"),
    ("numpy", "numbers"),
    ("pandas", "data analysis"),
    ("pymupdf", "PDF reading"),
    ("PIL.Image", "images"),
    ("docx", "Word files"),
    ("openpyxl", "Excel files"),
    ("httptools", "fast web server (optional)"),
    ("watchfiles", "file watching (optional)"),
    ("yaml", "YAML (optional)"),
    ("websockets", "websockets (optional)"),
    ("fastapi", "web API"),
    ("uvicorn", "web server"),
    ("ctranslate2", "voice input engine (optional)"),
    ("av", "audio files (optional, voice)"),
    ("tokenizers", "voice input text (optional)"),
    ("faster_whisper", "voice input (optional)"),
]

blocked = []
for name, purpose in MODULES:
    try:
        importlib.import_module(name)
        print(f"OK       {name:15} {purpose}")
    except Exception as exc:  # noqa: BLE001
        blocked.append(name)
        print(f"BLOCKED  {name:15} {purpose}  ->  {type(exc).__name__}: {str(exc)[:90]}")

print()
print("All packages load." if not blocked else f"Blocked: {', '.join(blocked)}")
