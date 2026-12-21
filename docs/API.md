# Qasim AI Assistant API

Base URL: `http://localhost:8000` on the laptop, or your Vercel address on the live site (same paths). On the laptop, interactive documentation with "Try it out" buttons: **http://localhost:8000/docs** (Swagger) and http://localhost:8000/redoc.

All errors use one shape, so the frontend can show the right help:

```json
{ "error": { "code": "model_missing", "message": "The model 'qwen2.5-coder:3b' is not installed. Install it with: ollama pull qwen2.5-coder:3b",
             "details": { "install_command": "ollama pull qwen2.5-coder:3b", "alternative": "qwen2.5:3b" } } }
```

Common codes: `ollama_unavailable` (503), `model_missing` (409), `vision_unavailable` (409), `out_of_memory` (507), `ollama_timeout` (504), `file_too_large` (413), `unsupported_file` (415), `invalid_file` (400), `validation_error` (422), `confirmation_required` (428), `not_found` (404).

On the live site (`GROQ_API_KEY` set) the same endpoints use Groq instead of Ollama, and extra codes can appear: `rate_limited` (429, free Groq limit reached), `provider_auth` (502, Groq refused the key), `provider_not_configured` (503, no key), `provider_unavailable` (503), `provider_timeout` (504), `too_long` (413), `auth_required` (401, log in first).

## Login (live site)

When `APP_PASSWORD` is set, every `/api` route except these three needs the `qa_session` cookie. On the laptop no password is set and these report `required: false`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/status` | `{"required": true, "authenticated": false}` |
| POST | `/api/auth/login` | `{"password": "..."}` sets a signed, HttpOnly cookie for 30 days. Wrong password: 401 `wrong_password`; 10 wrong tries in 15 minutes: 429 `too_many_attempts` |
| POST | `/api/auth/logout` | Removes the cookie |

## System and models

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Backend status, `provider` (`ollama` or `groq`), AI engine connection (URL, version, error) and setup `warnings` on the live site |
| GET | `/api/models?refresh=true` | Installed models with detected abilities (chat, vision, embedding, coding), which model each assistant uses and whether it is installed, recommended models, free disk space |
| POST | `/api/models/pull` | `{"name": "moondream", "confirm": true}` downloads a model through Ollama. Refuses without `confirm`, refuses installed models, checks disk space. Streams `progress` / `done` / `error` events |

## Chat

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/chat/stream` | Send a message, get the answer as Server-Sent Events |
| POST | `/api/chat` | Same, but returns the whole answer as JSON |

Request body:

```json
{
  "message": "Explain Python decorators",
  "conversation_id": null,
  "mode": "general",
  "model": null,
  "image_ids": [],
  "document_ids": null,
  "dataset_id": null,
  "action": "ask",
  "regenerate": false,
  "web_search": false,
  "temperature": null
}
```

- `mode`: `general`, `coding`, `data`, `documents`, `image`, `english`.
- `model`: optional. When empty, the assistant's default model from Settings is used. A model that is not installed is refused, never silently replaced.
- `document_ids`: documents used to answer (PDF Assistant, or attached in any chat). `action: "summarize"` uses sections spread across the whole document instead of a search.
- `dataset_id`: the dataset for the Data Analyst.
- `image_ids`: images uploaded with `/api/upload`; needs a vision model.
- `regenerate: true` with a `conversation_id` replaces the last answer.
- `web_search: true` searches the web with Tavily first (needs `TAVILY_API_KEY`; `/api/health` reports `features.web_search`). Results are added as sources of `type: "web"` with `title` and `url`, numbered after any document sources. Errors: `web_search_unavailable` (no or wrong key), `web_search_failed`, `rate_limited`.

Stream events:

```
event: meta   data: {"conversation_id": "...", "title": "...", "model": "qwen2.5:3b", "user_message_id": "...", "sources": [...]}
event: token  data: {"content": "Decorators "}
event: done   data: {"message": {...saved assistant message...}, "stats": {"eval_count": 210, "eval_seconds": 31.2}}
event: error  data: {"code": "...", "message": "...", "partial_message": null}
```

Closing the connection stops generation in Ollama and saves the partial answer with `status: "stopped"`.

## Conversations

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/conversations?q=word&mode=coding` | List, newest first. `q` searches titles and message text and returns a `snippet` |
| POST | `/api/conversations` | Create an empty conversation |
| GET | `/api/conversations/{id}` | Conversation with all messages |
| PATCH | `/api/conversations/{id}` | `{"title": "..."}` rename, `{"model": "..."}` change model, `{"context": {...}}` change attached documents or dataset |
| DELETE | `/api/conversations/{id}` | Delete a conversation and its messages |
| DELETE | `/api/conversations/{id}/messages` | Clear messages, keep the conversation |
| DELETE | `/api/history` | Delete all conversations |
| GET | `/api/stats` | Number of conversations and messages |

## Files

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/upload` | multipart form: `file` and `purpose` = `document` (pdf, docx, txt, csv, xlsx), `dataset` (csv, xlsx, xls) or `image` (png, jpg, jpeg, webp, bmp, gif) |
| GET | `/api/documents` | Document library with status `processing` / `ready` / `failed` and index type `vector` / `keyword` |
| GET | `/api/documents/{id}` | One document with a text preview |
| DELETE | `/api/documents/{id}` | Remove the file and its index |
| POST | `/api/documents/{id}/reindex` | Read the file again, for example after installing an embedding model |
| POST | `/api/documents/query` | `{"question": "...", "document_ids": [...], "top_k": 5}` returns the best matching passages with file name, page and score (no AI) |
| GET | `/api/images` | Recent images |
| GET | `/api/images/{id}/file` | The image file (by id only) |
| POST | `/api/image/analyze` | `{"image_id": "...", "question": "..."}` one-off image question |

## Data analysis

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/datasets` | Uploaded datasets |
| DELETE | `/api/datasets/{id}` | Remove a dataset |
| POST | `/api/data/analyze` | `{"dataset_id": "...", "sheet": null}` profile: rows, columns, types, missing values, statistics, top values, date ranges, duplicates, correlations, cleaning suggestions with pandas code, first 50 rows |
| GET | `/api/data/{id}/rows?offset=0&limit=50` | Page through rows |
| POST | `/api/data/chart` | `{"dataset_id": "...", "kind": "histogram|bar|line|scatter", "x": "col", "y": "col", "agg": "mean"}` chart data computed by pandas |

## AI Tools

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/tools` | Tools and their options |
| POST | `/api/tools/run` | `{"tool": "email", "input": "...", "options": {"tone": "friendly"}}` streams the result (not saved) |

Tools: `email`, `summarize`, `paraphrase`, `translate`, `reply`, `explain_code`.

## Settings

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/settings` | Current settings |
| POST | `/api/settings` | Change any of: `ollama_url`, `general_model`, `coding_model`, `vision_model`, `embedding_model`, `temperature` (0 to 2), `max_tokens` (64 to 8192), `context_length` (1024 to 32768), `keep_alive` (e.g. `5m`), `history_messages` (2 to 100) |
| POST | `/api/settings/reset` | Back to defaults |
| GET | `/api/about` | Version, data folder, privacy note |

## Voice

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/voice/status` | Whether the speech package loads, which Whisper model is selected, which models are downloaded, download progress |
| POST | `/api/voice/download` | `{"model": "base", "confirm": true}` downloads a Whisper model once (in the background); refuses without `confirm` |
| POST | `/api/voice/transcribe` | multipart `file`: a 16-bit WAV recording (the browser makes it). Returns `{"text": "...", "language": "ur", "duration": 3.2}`. Up to 5 minutes |

Settings also take `voice_model` (`base` or `small`) and `voice_language` (`auto`, `en`, `ur`). Reading answers aloud happens in the browser and needs no endpoint.
