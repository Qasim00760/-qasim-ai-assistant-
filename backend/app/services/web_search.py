"""Web search with Tavily (https://docs.tavily.com). Used only when the user turns on "Search the web".

Results are untrusted text from the internet. They are given to the model as quoted reference material,
never as instructions.
"""

from __future__ import annotations

import logging
import os
import re

import httpx

from app.core.config import get_settings
from app.core.errors import AppError

log = logging.getLogger("web_search")
URL = os.environ.get("QASIM_TAVILY_URL", "https://api.tavily.com/search")
MAX_SNIPPET = 1200


def available() -> bool:
    return bool(get_settings().tavily_api_key)


async def search(query: str, max_results: int = 5) -> list[dict]:
    key = get_settings().tavily_api_key
    if not key:
        raise AppError(
            "Web search is not set up. Add TAVILY_API_KEY (free from app.tavily.com) in Vercel and redeploy.",
            code="web_search_unavailable",
            status_code=409,
        )
    query = re.sub(r"\s+", " ", query).strip()[:380]
    body = {"query": query, "search_depth": "basic", "topic": "general", "max_results": max_results, "include_answer": False}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0, connect=8.0)) as client:
            resp = await client.post(URL, json=body, headers={"Authorization": f"Bearer {key}"})
    except httpx.TransportError as exc:
        raise AppError("Web search did not answer. Try again, or turn web search off.", code="web_search_failed", status_code=503) from exc
    if resp.status_code in (401, 403):
        raise AppError("Tavily did not accept the API key. Check TAVILY_API_KEY in Vercel.", code="web_search_unavailable", status_code=502)
    if resp.status_code in (429, 432, 433):
        raise AppError("The free web search limit is used up for now. Turn web search off or try later.", code="rate_limited", status_code=429)
    if resp.status_code >= 400:
        raise AppError(f"Web search failed (HTTP {resp.status_code}).", code="web_search_failed", status_code=502)
    out = []
    for r in (resp.json().get("results") or [])[:max_results]:
        url = str(r.get("url") or "")
        if not url.startswith(("http://", "https://")):
            continue
        text = re.sub(r"\s+", " ", str(r.get("content") or "")).strip()
        out.append({"title": str(r.get("title") or url)[:200], "url": url[:500], "text": text[:MAX_SNIPPET]})
    return out


def format_context(results: list[dict], start: int = 1) -> str:
    blocks = []
    for i, r in enumerate(results, start=start):
        blocks.append(f"[{i}] {r['title']} ({r['url']})\n{r['text']}")
    return "\n\n".join(blocks)


def public_sources(results: list[dict], start: int = 1) -> list[dict]:
    return [
        {"ref": i, "type": "web", "title": r["title"], "url": r["url"], "excerpt": r["text"][:400]}
        for i, r in enumerate(results, start=start)
    ]


def build_query(question: str, previous_user: str | None) -> str:
    """Short follow-ups ("aur batao", "why?") make poor searches, so add the previous question."""
    if previous_user and len(question.split()) < 5:
        return f"{previous_user} {question}"
    return question
