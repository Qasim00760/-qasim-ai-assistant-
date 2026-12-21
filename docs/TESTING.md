# Testing report

Date: 19 December 2026. Version 1.0.0.

## Where it was tested

The app was built and tested on a Linux cloud machine (4 CPU cores, 16 GB RAM, no GPU), not on the Windows laptop, because the laptop was not connected to the build session.

**Important limitation:** that build machine was not allowed to download from ollama.com, so no real Ollama model could run there. All AI answers in the tests come from `backend/tests/fake_ollama.py`, a small server that speaks the exact Ollama HTTP API (`/api/tags`, `/api/show`, `/api/chat` streaming, `/api/embed`, `/api/pull`) and returns simple echo text. This proves the whole app works end to end (streaming, stop, history, model detection, missing-model handling, RAG plumbing, data analysis, image routing, settings), but **answer quality and speed of qwen2.5:3b on your laptop have not been measured**. Do the checklist at the end on the laptop.

Software used: Python 3.13, Node.js 22, FastAPI 0.168, SQLAlchemy 2.1, pandas 2.3, PyMuPDF 1.28, React 19, Vite 6, Tailwind CSS 4, Chromium 138 (headless) for the browser tests.

## 1. Automated backend tests (pytest): 36 passed

Run: `cd backend; .\.venv\Scripts\python.exe -m pytest`

| Area | What is checked |
| --- | --- |
| Health | Ollama connected / not connected; clear `ollama_unavailable` error when Ollama is down |
| Model detection | Chat, vision and embedding models are told apart from Ollama's capabilities; assignments show installed / not installed |
| Chat streaming | `meta`, `token`, `done` events; answer saved; title made from the first message |
| Context | Second message sends the earlier messages to the model |
| Non-streaming chat | `/api/chat` returns the whole answer |
| Regenerate | Last answer replaced, no duplicate messages |
| Missing coding model | 409 `model_missing` with install command and the general model as alternative; nothing saved; works after choosing the general model explicitly |
| Unknown model | Refused, never silently replaced |
| Conversations | Rename, search in titles and messages with snippet, delete, clear all |
| Upload security | Fake PDF rejected by content check, `.exe` rejected, empty file rejected, `..\..\` file name cannot escape the uploads folder, size limit returns 413, image ids cannot read other files |
| PDF RAG | 3-page PDF indexed with vectors; the right page (2) found for the question; sources carry file name and page; the page text reaches the model; "Summarize" uses all 3 pages |
| No embedding model | Word file still indexed and searchable with keyword search |
| Scanned PDF | Reported as failed with a clear "OCR is not included" message |
| Documents in General chat | Attached document is searched and cited |
| Data analysis | CSV and XLSX profiles match pandas exactly (rows, duplicates, missing values, mean); cleaning tips found; histogram and bar totals correct; bad column gives 422; broken Excel file rejected |
| Data chat | The model receives the real pandas profile (row count) |
| Images | Large image resized to 1280 px; refused with `vision_unavailable` when no vision model; a text model chosen for an image is refused; works with a vision model; `/api/image/analyze` works |
| Settings | Remote Ollama URL refused; invalid temperature refused; temperature, answer length and context length really reach Ollama |
| Model download | Needs `confirm: true`; already installed model refused; download streams progress and the model appears afterwards; unsafe model name refused |
| AI Tools | Tool list; email tool streams; code explainer falls back to the general model when the coder is missing; invalid options and unknown tools refused |
| CORS | Only the local frontend origin is allowed |
| Voice | Status reports the package and models; model download needs confirmation; clear error when the Whisper model is not downloaded; a stereo 44.1 kHz WAV is converted to mono 16 kHz and transcribed (with a fake Whisper model); language setting reaches Whisper; invalid and too-short recordings are refused |

## 2. Browser test of the real UI (Chromium, headless): passed

Backend, frontend (Vite dev server with the `/api` proxy) and the fake Ollama were started like `start.ps1` does, then a script used the app like a person:

1. General chat: typed a Roman Urdu question, answer streamed, URL changed to the saved chat, chat appeared in the sidebar.
2. Follow-up question kept the context.
3. **Stop** during streaming: answer marked "Stopped", the backend cancelled the Ollama request (checked on the fake server), partial answer saved.
4. **Regenerate** produced a new answer.
5. Page reload: all messages still there (SQLite persistence).
6. Dark mode and light mode.
7. Coding Assistant without the coder model: warning on the welcome screen, error card with the install command after sending, the typed message was kept, "Use qwen2.5:3b for this chat" answered the same question.
8. PDF Assistant: uploaded a PDF, status went to "Meaning + keyword search", answer with 3 sources (file and page), Summarize button.
9. Data Analyst: uploaded CSV, Overview (rows, columns, missing, duplicates, per-column types and statistics), Preview with paging, Charts (histogram drawn), Cleaning suggestions with pandas code, Ask AI answered from the real profile (122 rows).
10. Image Assistant without a vision model: input disabled with install instructions.
11. English Learning: "Correct my grammar" put a prompt in the box, answer streamed.
12. AI Tools: Email Writer streamed a result with a Copy button.
13. Settings: installed models, recommended models, Download confirmation dialog, progress, model installed.
14. Image Assistant after installing the vision model: image attached with preview, answered by the vision model.
15. Chat History page search found the chat by a word inside a message.
16. Mobile size (390 x 844): layout and slide-in menu.

No JavaScript errors were reported. The only console message was the expected 409 response from step 7.

### Voice (added 19 December 2026, after the first run on the laptop)

Chromium with a fake microphone: pressed the microphone button, "Listening" with a timer appeared, pressed Done, the recording (2.4 s) was sent as WAV and the text appeared in the message box, then it was sent as a normal message. The speaker button under the answer worked without errors (the build machine has no Windows voices, so no sound could be checked). The real Whisper model could not be downloaded on the build machine, so a fake model returned the text (`backend/tests/run_with_fake_voice.py`).

## Live site mode (added 20 December 2026)

The laptop blocked offline Whisper (Windows Smart App Control blocks `ctranslate2`) and the 3B model was slow on the CPU, so the app gained a live-site mode: Groq for chat, images and voice, Postgres for chats and files, and a password login. Groq itself could not be called from the build machine (no API key), so `backend/tests_cloud/fake_groq.py` stands in for it, speaking Groq's OpenAI-compatible API (`/models`, streaming `/chat/completions`, `/audio/transcriptions`). A real PostgreSQL 16 server was used for the database.

**`backend/tests_cloud`: 15 passed.** Run: `python -m pytest tests_cloud` (needs a Postgres server; set `TEST_PG_URL`).

1. Every `/api` route answers 401 before login; a wrong password and a forged cookie are refused.
2. Login sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; logout removes access.
3. Health reports Groq; the model list hides speech and safety models; default models are assigned.
4. Tables are created in Postgres with the `qa_` prefix.
5. Streaming chat through Groq, saved in Postgres, history sent with a follow-up.
6. A model that rejects the speed option is retried without it.
7. A retired model in Settings falls back to a working one; an unknown model asked for directly gives a clear error.
8. Images go to the vision model as data URLs, and hidden "thinking" text never reaches the answer.
9. A PDF is indexed right away (no background job on serverless), searched, re-indexed and deleted, with the file kept in Postgres.
10. A CSV dataset is read back from Postgres for analysis and data chat.
11. Voice: status says Groq Whisper, no download offered, language passed to Groq, recordings over 2 minutes refused.

**Browser test (Chromium):** login page, wrong password message, login, chat answer from the Groq model, voice with a fake microphone (text appeared in the box), Image Assistant shows the Groq vision model, Settings shows "AI engine: Connected to Groq" and no Ollama controls, login kept after reload, Log out returns to the login page, phone size login and chat. The laptop-mode browser test was run again afterwards and still passes.

**Not tested here:** the real Groq API (answer quality, speed, current free limits) and a real Vercel deployment. Check both after deploying, using the README steps.

## New features (added 21 December 2026): web search, phone app, hands-free voice chat

- **tests_cloud: 17 passed** (2 new): web search adds numbered sources with links, drops non-web links, tells the model to treat page text as data, saves sources with the answer, joins a short follow-up with the previous question, does not search unless asked, and reports a wrong key clearly. Tavily was replaced by a fake endpoint (no internet to Tavily from the build machine).
- **Browser test:** Web button on, answer shows "2 sources" with working links (`rel="noopener noreferrer nofollow"`). Hands-free voice chat with a recorded test sound as the microphone: it listened, sent the question by itself after the pause, showed the answer, then listened again; End stopped it. No page errors.
- **Phone app:** Chrome reports no installability errors and no manifest errors for the built site; the service worker registers and activates. Real install on a phone not tested here.
- Not tested here: real Tavily results, real speech recognition quality, and how phone browsers handle reading aloud.

## 3. Build checks

- `npm run build` (TypeScript strict type check + production build): passed.
- Python imports and OpenAPI schema generation: passed (33 endpoints at `/docs`).

## 4. Not tested here (please check on the laptop)

| Item | Why not tested | How to check |
| --- | --- | --- |
| `setup.ps1`, `start.ps1`, `stop.ps1` | No Windows machine in the build session. Scripts were written for Windows PowerShell 5.1 and 7 and reviewed by hand, but not run. | Run them as in the README. If any step fails, send the red text. |
| Real Ollama models | ollama.com downloads blocked on the build machine | `ollama pull qwen2.5:3b`, then chat. The speed shows under each answer. |
| Answer quality in Roman Urdu | Needs the real model | Ask a few Roman Urdu questions in General and English Learning. |
| Real embeddings (nomic-embed-text) | Needs the real model | Install it, press Re-index on a document, ask a question. |
| Real vision model | Needs the real model | `ollama pull moondream`, refresh models, ask about a screenshot. |
| Real Whisper transcription and Windows voices | Model download blocked; no Windows | Settings > Voice > Download, then speak a sentence in English and one in Urdu. Press Test voice. |
| Python package installation on Windows | Not on Windows | `setup.ps1` installs them; all packages have ready-made Windows wheels for Python 3.11 to 3.13. |

## 5. Quick checklist after the first start on the laptop

1. Sidebar bottom shows "Ollama connected".
2. General Assistant: "Python kya hai? Roman Urdu mein batao" answers in Roman Urdu.
3. Stop button stops the answer and CPU use drops (Task Manager).
4. Restart the app: the chat is still in Chat History.
5. Upload a PDF in PDF Assistant and ask about it: sources show page numbers.
6. Upload a CSV in Data Analyst: Overview numbers match Excel.
7. Settings > Refresh models shows your installed models.
