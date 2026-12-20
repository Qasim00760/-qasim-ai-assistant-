"""Real dataset analysis with pandas. Every number shown in the app comes from here, never from the AI model."""

from __future__ import annotations

import csv
import io
import json
import math
import re
from collections import OrderedDict
from pathlib import Path

import numpy as np
import pandas as pd

from app.core.errors import AppError

MAX_PREVIEW_ROWS = 200
_cache: "OrderedDict[str, pd.DataFrame]" = OrderedDict()
CACHE_SIZE = 3


# ------------------------------------------------------------------ loading

def _sniff_sep(sample: str) -> str:
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
    except csv.Error:
        return ","


def _raw(source: bytes | Path) -> bytes:
    return source if isinstance(source, (bytes, bytearray)) else Path(source).read_bytes()


def read_table(source: bytes | Path, ext: str, sheet: str | None = None) -> tuple[pd.DataFrame, str | None]:
    try:
        if ext == "csv":
            raw = _raw(source)
            for enc in ("utf-8-sig", "cp1252", "latin-1"):
                try:
                    text = raw.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
            sep = _sniff_sep(text[:65536])
            df = pd.read_csv(io.StringIO(text), sep=sep, low_memory=False)
            return df, None
        if ext in ("xlsx", "xls"):
            engine = "openpyxl" if ext == "xlsx" else "xlrd"
            with pd.ExcelFile(io.BytesIO(_raw(source)), engine=engine) as xl:
                name = sheet if sheet in xl.sheet_names else xl.sheet_names[0]
                df = xl.parse(name)
            return df, str(name)
    except AppError:
        raise
    except Exception as exc:
        raise AppError(f"Could not read this file as a table: {exc}", code="invalid_file") from exc
    raise AppError(f"Unsupported dataset type .{ext}", code="unsupported_file", status_code=415)


def sheet_names(source: bytes | Path, ext: str) -> list[str]:
    if ext not in ("xlsx", "xls"):
        return []
    engine = "openpyxl" if ext == "xlsx" else "xlrd"
    with pd.ExcelFile(io.BytesIO(_raw(source)), engine=engine) as xl:
        return [str(s) for s in xl.sheet_names]


def get_frame(key: str, source, ext: str, sheet: str | None = None) -> pd.DataFrame:
    """source: bytes, a Path, or a function that returns the bytes (only called when not cached)."""
    cache_key = f"{key}:{sheet or ''}"
    if cache_key in _cache:
        _cache.move_to_end(cache_key)
        return _cache[cache_key]
    if callable(source):
        source = source()
    df, _ = read_table(source, ext, sheet)
    df.columns = _unique_columns([str(c) for c in df.columns])
    _cache[cache_key] = df
    while len(_cache) > CACHE_SIZE:
        _cache.popitem(last=False)
    return df


def forget(key: str) -> None:
    for k in [k for k in _cache if k.startswith(f"{key}:")]:
        _cache.pop(k, None)


def _unique_columns(cols: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    out = []
    for c in cols:
        c = c.strip() or "column"
        if c in seen:
            seen[c] += 1
            out.append(f"{c}_{seen[c]}")
        else:
            seen[c] = 0
            out.append(c)
    return out


# ------------------------------------------------------------------ JSON helpers

def _py(v):
    if v is None:
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating, float)):
        f = float(v)
        return None if math.isnan(f) or math.isinf(f) else round(f, 6)
    if isinstance(v, (np.bool_,)):
        return bool(v)
    if isinstance(v, (pd.Timestamp,)):
        if pd.isna(v):
            return None
        return v.date().isoformat() if v == v.normalize() else v.isoformat()
    if isinstance(v, (pd.Timedelta,)):
        return str(v)
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, (str, int, bool)):
        return v
    return str(v)


def rows_to_json(df: pd.DataFrame) -> list[list]:
    return [[_py(v) for v in row] for row in df.itertuples(index=False, name=None)]


# ------------------------------------------------------------------ profiling

def _kind(series: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(series):
        return "boolean"
    if pd.api.types.is_numeric_dtype(series):
        return "numeric"
    if pd.api.types.is_datetime64_any_dtype(series):
        return "datetime"
    non_null = series.dropna()
    if non_null.empty:
        return "empty"
    sample = non_null.astype(str).head(200)
    if sample.str.fullmatch(r"\s*-?[\d,]*\.?\d+\s*").mean() > 0.95:
        return "numeric_text"
    looks_date = sample.str.contains(r"\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}|\d{4}-\d{2}", regex=True).mean() > 0.8
    if looks_date:
        parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
        if parsed.notna().mean() > 0.9:
            return "datetime_text"
    unique_ratio = non_null.nunique() / max(len(non_null), 1)
    avg_len = sample.str.len().mean()
    if avg_len > 60:
        return "text"
    if unique_ratio > 0.9 and len(non_null) > 50:
        return "identifier"
    return "categorical"


def profile(df: pd.DataFrame) -> dict:
    n = len(df)
    columns = []
    for col in df.columns:
        s = df[col]
        kind = _kind(s)
        missing = int(s.isna().sum())
        info = {
            "name": str(col),
            "dtype": str(s.dtype),
            "kind": kind,
            "missing": missing,
            "missing_pct": round(missing / n * 100, 2) if n else 0.0,
            "unique": int(s.nunique(dropna=True)),
            "sample_values": [_py(v) for v in s.dropna().unique()[:5]],
        }
        if kind == "numeric" and s.notna().any():
            desc = s.describe()
            q1, q3 = s.quantile(0.25), s.quantile(0.75)
            iqr = q3 - q1
            outliers = int(((s < q1 - 1.5 * iqr) | (s > q3 + 1.5 * iqr)).sum()) if iqr > 0 else 0
            info["stats"] = {
                "mean": _py(desc.get("mean")),
                "std": _py(desc.get("std")),
                "min": _py(desc.get("min")),
                "p25": _py(desc.get("25%")),
                "median": _py(desc.get("50%")),
                "p75": _py(desc.get("75%")),
                "max": _py(desc.get("max")),
                "sum": _py(s.sum()),
                "outliers_iqr": outliers,
            }
        elif kind in ("categorical", "boolean", "identifier", "text", "numeric_text", "datetime_text"):
            top = s.astype("string").value_counts(dropna=True).head(5)
            info["top_values"] = [{"value": str(k), "count": int(v)} for k, v in top.items()]
        if kind in ("datetime", "datetime_text"):
            parsed = s if kind == "datetime" else pd.to_datetime(s, errors="coerce", format="mixed")
            if parsed.notna().any():
                info["date_range"] = {"min": _py(parsed.min()), "max": _py(parsed.max())}
        columns.append(info)

    numeric = df.select_dtypes(include="number")
    correlations = []
    if 1 < numeric.shape[1] <= 30 and n > 2:
        corr = numeric.corr(numeric_only=True)
        cols = list(corr.columns)
        for i in range(len(cols)):
            for j in range(i + 1, len(cols)):
                val = corr.iloc[i, j]
                if pd.notna(val) and abs(val) >= 0.5:
                    correlations.append({"a": cols[i], "b": cols[j], "r": round(float(val), 3)})
        correlations.sort(key=lambda x: abs(x["r"]), reverse=True)

    return {
        "rows": int(n),
        "columns": int(df.shape[1]),
        "duplicate_rows": int(df.duplicated().sum()) if n else 0,
        "total_missing": int(df.isna().sum().sum()),
        "memory_kb": round(df.memory_usage(deep=True).sum() / 1024, 1),
        "column_profiles": columns,
        "strong_correlations": correlations[:10],
    }


def cleaning_suggestions(df: pd.DataFrame, prof: dict) -> list[dict]:
    tips = []
    if prof["duplicate_rows"]:
        tips.append({"issue": f"{prof['duplicate_rows']} duplicate rows", "action": "Remove duplicate rows", "code": "df = df.drop_duplicates()"})
    for c in prof["column_profiles"]:
        name, pct = c["name"], c["missing_pct"]
        q = json.dumps(name)
        if c["kind"] == "empty":
            tips.append({"issue": f"Column {name} is completely empty", "action": "Drop the column", "code": f"df = df.drop(columns=[{q}])"})
            continue
        if pct > 50:
            tips.append({"issue": f"{name} is {pct}% missing", "action": "Consider dropping this column", "code": f"df = df.drop(columns=[{q}])"})
        elif pct > 0:
            if c["kind"] == "numeric":
                tips.append({"issue": f"{name} has {c['missing']} missing values ({pct}%)", "action": "Fill with the median", "code": f"df[{q}] = df[{q}].fillna(df[{q}].median())"})
            else:
                tips.append({"issue": f"{name} has {c['missing']} missing values ({pct}%)", "action": "Fill with the most common value or 'Unknown'", "code": f"df[{q}] = df[{q}].fillna('Unknown')"})
        if c["unique"] == 1 and prof["rows"] > 1:
            tips.append({"issue": f"{name} has only one value", "action": "Drop it, it carries no information", "code": f"df = df.drop(columns=[{q}])"})
        if c["kind"] == "numeric_text":
            tips.append({"issue": f"{name} holds numbers stored as text", "action": "Convert to a number", "code": f"df[{q}] = pd.to_numeric(df[{q}].astype(str).str.replace(',', ''), errors='coerce')"})
        if c["kind"] == "datetime_text":
            tips.append({"issue": f"{name} holds dates stored as text", "action": "Convert to datetime", "code": f"df[{q}] = pd.to_datetime(df[{q}], errors='coerce')"})
        outliers = (c.get("stats") or {}).get("outliers_iqr") or 0
        if outliers:
            tips.append({"issue": f"{name} has {outliers} outliers (IQR rule)", "action": "Check them before analysis; cap or remove if they are errors", "code": f"q1, q3 = df[{q}].quantile([0.25, 0.75])\niqr = q3 - q1\ndf = df[df[{q}].between(q1 - 1.5 * iqr, q3 + 1.5 * iqr)]"})
        if c["kind"] in ("categorical",) and isinstance(c.get("sample_values"), list):
            vals = [str(v) for v in c["sample_values"] if isinstance(v, str)]
            if any(v != v.strip() for v in vals):
                tips.append({"issue": f"{name} has extra spaces in text", "action": "Strip spaces", "code": f"df[{q}] = df[{q}].str.strip()"})
    return tips


# ------------------------------------------------------------------ charts

def chart(df: pd.DataFrame, kind: str, x: str, y: str | None = None, agg: str = "mean", bins: int = 20) -> dict:
    if x not in df.columns:
        raise AppError(f"Column '{x}' not found", code="bad_column", status_code=422)
    if y and y not in df.columns:
        raise AppError(f"Column '{y}' not found", code="bad_column", status_code=422)
    if agg not in ("mean", "sum", "count", "median", "min", "max"):
        raise AppError("Invalid aggregation", code="bad_request", status_code=422)

    if kind == "histogram":
        s = pd.to_numeric(df[x], errors="coerce").dropna()
        if s.empty:
            raise AppError(f"'{x}' has no numeric values for a histogram.", code="bad_column", status_code=422)
        counts, edges = np.histogram(s, bins=max(5, min(bins, 50)))
        data = [{"label": f"{_fmt(edges[i])} to {_fmt(edges[i + 1])}", "value": int(counts[i])} for i in range(len(counts))]
        return {"kind": "bar", "x_label": x, "y_label": "count", "data": data}

    if kind == "bar":
        if y:
            yv = pd.to_numeric(df[y], errors="coerce")
            grouped = yv.groupby(df[x].astype("string").fillna("(missing)")).agg(agg).dropna()
            grouped = grouped.sort_values(ascending=False).head(20)
            data = [{"label": str(k), "value": _py(v)} for k, v in grouped.items()]
            return {"kind": "bar", "x_label": x, "y_label": f"{agg} of {y}", "data": data}
        counts = df[x].astype("string").fillna("(missing)").value_counts().head(20)
        return {"kind": "bar", "x_label": x, "y_label": "count", "data": [{"label": str(k), "value": int(v)} for k, v in counts.items()]}

    if kind == "line":
        if not y:
            raise AppError("A line chart needs a Y column.", code="bad_request", status_code=422)
        xs = df[x]
        if not pd.api.types.is_numeric_dtype(xs):
            parsed = pd.to_datetime(xs, errors="coerce", format="mixed")
            if parsed.notna().mean() > 0.8:
                xs = parsed
        yv = pd.to_numeric(df[y], errors="coerce")
        grouped = yv.groupby(xs).agg(agg).dropna().sort_index()
        if len(grouped) > 300:
            step = math.ceil(len(grouped) / 300)
            grouped = grouped.iloc[::step]
        data = [{"label": str(_py(k)), "value": _py(v)} for k, v in grouped.items()]
        return {"kind": "line", "x_label": x, "y_label": f"{agg} of {y}", "data": data}

    if kind == "scatter":
        if not y:
            raise AppError("A scatter chart needs a Y column.", code="bad_request", status_code=422)
        pair = pd.DataFrame({"x": pd.to_numeric(df[x], errors="coerce"), "y": pd.to_numeric(df[y], errors="coerce")}).dropna()
        if len(pair) > 1000:
            pair = pair.sample(1000, random_state=0)
        data = [{"x": _py(a), "y": _py(b)} for a, b in pair.itertuples(index=False, name=None)]
        return {"kind": "scatter", "x_label": x, "y_label": y, "data": data}

    raise AppError("Chart type must be histogram, bar, line or scatter.", code="bad_request", status_code=422)


def _fmt(v: float) -> str:
    return f"{v:.4g}"


# ------------------------------------------------------------------ AI context

def llm_context(filename: str, df: pd.DataFrame, prof: dict, max_chars: int = 6000) -> str:
    table = re.sub(r"\W+", "_", Path(filename).stem).strip("_").lower() or "data"
    lines = [
        f"Dataset file name: {filename}",
        f"SQL table name to use: {table}",
        f"Rows: {prof['rows']}, Columns: {prof['columns']}, Duplicate rows: {prof['duplicate_rows']}, Missing cells: {prof['total_missing']}",
        "Columns (name | pandas dtype | detected kind | missing | unique | statistics or top values):",
    ]
    for c in prof["column_profiles"]:
        extra = ""
        if c.get("stats"):
            st = c["stats"]
            extra = f"mean={st['mean']}, median={st['median']}, min={st['min']}, max={st['max']}, std={st['std']}, sum={st['sum']}"
        elif c.get("top_values"):
            extra = "top: " + ", ".join(f"{t['value']} ({t['count']})" for t in c["top_values"][:5])
        if c.get("date_range"):
            extra += f" range {c['date_range']['min']} to {c['date_range']['max']}"
        lines.append(f"- {c['name']} | {c['dtype']} | {c['kind']} | {c['missing']} ({c['missing_pct']}%) | {c['unique']} | {extra}")
    if prof["strong_correlations"]:
        lines.append("Strong correlations: " + ", ".join(f"{p['a']} & {p['b']} r={p['r']}" for p in prof["strong_correlations"]))
    head = df.head(5).to_csv(index=False)
    lines.append("First 5 rows (CSV):\n" + head)
    text = "\n".join(lines)
    return text[:max_chars]
