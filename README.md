# Qasim AI Assistant

A personal AI workspace for Muhammad Qasim. It runs in two ways from the same code:

- **Laptop (offline):** every model, chat, file and number stays on your own Windows computer, with Ollama. No API keys, no cloud.
- **Live site (fast, free):** the same app on Vercel, using the free Groq API for chat, images and voice. It opens on any phone or computer, behind your own password. See [Live site](#live-site-vercel--groq).

| Module | What it does |
| --- | --- |
| General Assistant | Questions, explanations, emails, summaries. Understands English and Roman Urdu. You can attach a document to a chat. |
| Coding Assistant | Writes, explains and debugs Python, JavaScript, TypeScript, HTML, CSS, React, SQL, FastAPI and Node.js. Uses `qwen2.5-coder:3b`. Never runs code. |
| Data Analyst | Upload CSV / XLSX / XLS. pandas computes rows, columns, types, missing values, statistics, duplicates, outliers and charts. The AI explains them and writes pandas and SQL code. |
| PDF Assistant | Document library (PDF, DOCX, TXT, CSV, XLSX) with local search (RAG). Answers cite `[1]`, `[2]` and show file name and page number. |
| Image Assistant | Describe photos, read screenshots, explain charts and diagrams. Turns on only when a vision model is installed. |
| English Learning | Grammar correction, Roman Urdu to English translation, vocabulary, daily practice and role-play. |
| AI Tools | Email writer, summarizer, paraphraser, translator, message reply and code explainer. |
| Voice | Microphone button in every chat box: speak in English or Urdu and it is turned into text (Whisper: offline on the laptop, Groq on the live site). A speaker button on every answer reads it aloud with a Windows voice, or turn on auto-read. |
| Settings | Ollama status, installed models, which model each assistant uses, temperature, answer length, voice, theme, clear history. |

---

## Quick start in Roman Urdu

1. **Python 3.12**, **Node.js 22 LTS** aur **Ollama** install karein (links neeche hain).
2. Project folder mein PowerShell kholein aur setup chalayein:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
   ```
3. Main model download karein (sirf ek dafa, takreeban 1.9 GB):
   ```powershell
   ollama pull qwen2.5:3b
   ```
4. App start karein (ya `start.bat` par double-click karein):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
   ```
   Browser mein http://localhost:5173 khul jayega.
5. Band karna ho to `stop.bat` ya:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
   ```

---

## Live site (Vercel + Groq)

Laptop par 3B model CPU par chalta hai, is liye slow hai, aur Windows Smart App Control offline voice ko block kar deta hai. Live site in dono masail ka hal hai: Groq ke free models bohut tez hain aur Whisper bhi wahi chalata hai.

**Kya badalta hai:** aap ke sawal, jo files aap AI se poochte hain, aur voice recordings Groq ko jaati hain. Chats aur files aap ke apne database (Supabase) mein save hoti hain. Site par password laga hota hai.

### 1. Groq API key (free)

1. https://console.groq.com kholein aur Google se sign in karein.
2. Left side mein **API Keys** > **Create API Key** > naam likhein (jaise `qasim-ai`) > **Submit**.
3. Key copy kar ke Notepad mein rakh lein. Ye dobara nahi dikhegi. Ise kisi chat mein paste na karein.

### 2. Database (Supabase, free)

Purana Supabase project bhi chalega. App apni tables `qa_` naam se banati hai, is liye doosri tables ko kuch nahi hota.

1. https://supabase.com/dashboard kholein aur project select karein (ya **New project** banayein).
2. Upar **Connect** button dabayein.
3. **Transaction pooler** wala connection string copy karein. Ye kuch aisa hoga:
   `postgresql://postgres.abcd1234:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`
4. `[YOUR-PASSWORD]` ki jagah apna database password likhein (brackets ke baghair). Password yaad na ho to **Project Settings** > **Database** > **Reset database password**. Sirf letters aur numbers wala password rakhein.

Tables app khud bana leti hai, koi SQL chalane ki zaroorat nahi.

### 3. Vercel par deploy

1. https://vercel.com kholein aur GitHub se sign in karein.
2. **Add New...** > **Project**.
3. List mein `-qasim-ai-assistant-` ke saamne **Import** dabayein. Repo na dikhe to **Adjust GitHub App Permissions** se Vercel ko is repo ki ijazat dein.
4. **Project Name** mein `qasim-ai` likhein. **Framework Preset** ko **Other** rehne dein; baaqi build settings `vercel.json` se khud aa jaati hain.
5. **Environment Variables** kholein aur ye teen add karein:

   | Name | Value |
   | --- | --- |
   | `GROQ_API_KEY` | Groq wali key |
   | `DATABASE_URL` | Supabase wala connection string (password ke saath) |
   | `APP_PASSWORD` | Site ka password jo aap login par likhenge |
| `TAVILY_API_KEY` | Optional: web search ke liye (free, app.tavily.com) |

6. **Deploy** dabayein. 2 se 4 minute lagte hain. Phir **Visit** dabayein, password likhein aur app chalayein.

Baad mein code update ho to Vercel khud naya deploy kar deta hai. Koi variable badlein to **Settings** > **Environment Variables** mein badal kar **Deployments** > aakhri deploy ke **...** > **Redeploy** dabayein.

### Web search, phone app and voice chat

- **Web search:** chat box mein **Web** button dabayein. Jawab internet ke taaza results se aata hai, aur neeche sources ke links hote hain. Iske liye https://app.tavily.com par free account banayein, **API Keys** se key copy karein, aur Vercel mein `TAVILY_API_KEY` naam se add kar ke **Redeploy** karein. Aap ka sawal search ke liye Tavily ko jaata hai.
- **Phone app:** Android par site Chrome mein kholein > upar right teen dots > **Install app** (ya **Add to Home screen**). iPhone par Safari > **Share** > **Add to Home Screen**. Settings mein **Phone app** section bhi yahi batata hai.
- **Hands-free voice chat:** chat box mein headphones button dabayein. App sunti hai, aap ke chup hone par sawal bhej deti hai, jawab bol kar sunati hai, aur phir dobara sunne lagti hai. **End** se band karein, **Skip** se jawab ka bolna rok dein.

### Live site limits

- Files: 4 MB tak (Vercel ki had). Voice: 2 minute tak ek recording.
- Free Groq plan mein har minute aur har din ki had hai. Had poori ho to app batati hai; ek minute baad dobara try karein.
- Documents mein keyword search hota hai (Groq embeddings nahi deta). Jawab phir bhi page number ke saath aate hain.
- Free Supabase project ko ek hafta use na karein to wo pause ho jata hai. Phir Supabase dashboard mein project kholein aur **Restore** dabayein.
- Groq kabhi kabhi purane models band kar deta hai. App khud chalta hua model use kar leti hai, aur Settings mein naya model chun sakte hain.

| Setting | Default on the live site |
| --- | --- |
| General and Coding model | `openai/gpt-oss-120b` |
| Vision model | `qwen/qwen3.8-27b` |
| Voice | `whisper-large-v3-turbo` |

Optional variables: `SECRET_KEY` (signs the login cookie; by default it comes from the password, so changing `APP_PASSWORD` logs every device out), `QASIM_GROQ_GENERAL_MODEL`, `QASIM_GROQ_CODING_MODEL`, `QASIM_GROQ_VISION_MODEL`.

---

## 1. What you need

Designed for: Windows 10/11, Intel Core i5-8265U (4 cores / 8 threads), 16 GB RAM, Intel UHD 620 (no NVIDIA GPU), 20 to 50 GB free disk.

| Program | Version | Download |
| --- | --- | --- |
| Python | 3.12 recommended (3.10 to 3.14 supported) | https://www.python.org/downloads/windows/ (tick "Add python.exe to PATH") |
| Node.js | 20 or newer (22 LTS recommended) | https://nodejs.org |
| Ollama | latest | https://ollama.com/download/windows |
| Git (to clone) | any | https://git-scm.com/download/win |

After installing, **close and reopen PowerShell** so Windows finds the new programs.

## 2. Get the code

```powershell
cd $HOME\Documents
git clone https://github.com/Qasim00760/-qasim-ai-assistant-.git qasim-ai-assistant
cd qasim-ai-assistant
```

## 3. Setup (one time)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1
```

`-ExecutionPolicy Bypass` lets Windows run this one script without changing your system settings.

The setup script:
- checks Python, Node.js and Ollama and tells you exactly what is missing,
- creates a Python virtual environment in `backend\.venv` (a private copy of Python packages for this project, so nothing else on your laptop changes),
- installs the backend packages (`backend\requirements.txt`) and frontend packages (`frontend\package.json`),
- creates `.env` from `.env.example` (only if `.env` does not exist yet; it never overwrites your files),
- shows which AI models are installed and the command for each missing one.

It **never downloads models by itself**. To download the missing ones with a yes/no question before each:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup.ps1 -PullModels
```

## 4. AI models

| Model | Size (about) | Used for | Needed? |
| --- | --- | --- | --- |
| `qwen2.5:3b` | 1.9 GB | General, Data, PDF, English, AI Tools | Yes |
| `qwen2.5-coder:3b` | 1.9 GB | Coding Assistant | Recommended |
| `nomic-embed-text` | 0.3 GB | Meaning-based document search | Recommended |
| `moondream` | 1.7 GB | Image Assistant (fastest on CPU) | Optional |
| `qwen2.5vl:3b` | 3.2 GB | Image Assistant (reads screenshot text better, slower) | Optional, instead of moondream |

Install with `ollama pull <name>`, or press **Download** on the Settings page (it asks for confirmation and checks free disk space first). After installing, press **Refresh models** in Settings.

Why these models: 3B-parameter models in 4-bit form need about 2 to 3 GB of RAM and run on a laptop CPU without a GPU. 7B models are smarter but about twice as slow on an i5-8265U. You can switch any time in Settings, for example to `qwen2.5:7b` if speed is fine for you.

**Speed to expect on your laptop (estimate):** the first answer after starting takes 10 to 30 seconds while the model loads into memory; after that roughly 5 to 10 tokens per second (a few words per second). Each answer shows its real speed below it.

**Memory tip:** `start.ps1` starts Ollama with `OLLAMA_MAX_LOADED_MODELS=1` when Ollama is not already running, so only one model sits in RAM at a time. If you opened Ollama from the Start menu before, switching assistants simply swaps models.

### Voice

- **Voice input (speech to text):** uses [faster-whisper](https://github.com/SYSTRAN/faster-whisper), installed by `setup.ps1`. Open **Settings > Voice**, choose **Whisper base** (about 145 MB, fast) or **Whisper small** (about 485 MB, better for Urdu, slower) and press **Download** once. Then press the microphone button in any chat box, speak, and press **Done**. The text appears in the message box so you can check it before sending. Recordings are turned into text on your laptop and are not saved.
- **Read aloud:** press the speaker button under an answer, or tick "Read every new answer aloud automatically" in Settings > Voice. It uses the voices installed in Windows. Only offline voices are listed, so the text never leaves your laptop. Windows voices speak English; Roman Urdu answers will sound English-accented.
- The first time you press the microphone, the browser asks for permission: click **Allow**.
- If Windows Smart App Control blocks the speech package, Settings > Voice says so; the rest of the app keeps working.

## 5. Start and stop

```powershell
# start (opens the browser)
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1

# start without opening the browser
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1 -NoBrowser

# stop
powershell -ExecutionPolicy Bypass -File .\scripts\stop.ps1
```

Or double-click `start.bat` and `stop.bat` in the project folder.

| What | Address |
| --- | --- |
| App | http://localhost:5173 |
| Backend | http://localhost:8000 |
| API documentation (try every endpoint) | http://localhost:8000/docs |

Both servers listen on `127.0.0.1` only, so other computers on your Wi-Fi cannot open them. `stop.ps1` stops the backend and frontend; Ollama keeps running as its own app (quit it from the system tray to free memory).

## 6. How it works

```
Browser (React, port 5173)
   |  /api requests (Vite forwards them)
FastAPI backend (port 8000) ---- SQLite database  data\qasim_ai.db
   |                         ---- uploaded files   data\uploads\
   |                         ---- logs             data\logs\
Ollama (port 11434) ---- local models (qwen2.5:3b, ...)
```

- **Streaming:** answers arrive word by word through Server-Sent Events. **Stop** really stops: the backend closes the connection to Ollama, so your CPU stops working, and the partial answer is saved with a "Stopped" label.
- **History:** every chat is saved in SQLite. Rename, delete and search (titles and message text) from the sidebar or the Chat History page. Chats survive restarts.
- **Model choice:** each assistant has a default model (Settings). You can pick another model per chat from the menu at the top right. If a model is missing, the app says so and shows the install command; it never pretends. In the Coding Assistant it offers "Use qwen2.5:3b for this chat" when the coder model is not installed.
- **Documents (RAG):** text is extracted (PyMuPDF for PDF with page numbers, python-docx, pandas for tables), split into sections of about 1000 characters, and indexed two ways:
  1. meaning search with vectors from `nomic-embed-text` (stored in the same SQLite file and compared with numpy),
  2. keyword search (BM25), which needs no model.
  The two rankings are combined. If no embedding model is installed, keyword search still works. Scanned PDFs without selectable text are reported clearly (OCR is not included).
  *Why not ChromaDB?* For a personal library of hundreds of documents, vectors inside SQLite are fast enough, add no extra database to install, and avoid ChromaDB's large dependencies and Windows build problems.
- **Data:** pandas does all calculations. The AI only receives the computed profile, so it cannot invent statistics. Charts (histogram, bar, line, scatter) are computed by pandas and drawn in the browser.
- **Images:** uploaded images are checked, shrunk to at most 1280 px (much faster on CPU) and sent only to a model that Ollama reports as vision-capable.

## 7. Privacy and security

On the laptop:

- All AI runs in Ollama on your laptop. No analytics, no telemetry, no API keys.
- Fonts are bundled in the app, so pages load nothing from the internet.
- The backend only accepts requests from the local frontend (CORS limited to `localhost:5173`) and refuses an Ollama address that is not on this computer (unless you set `QASIM_ALLOW_REMOTE_OLLAMA=true`).
- Uploads: only allowed file types, checked by content as well as extension, size limits (documents and datasets 25 MB, images 10 MB), saved under random names inside `data\uploads`. File names from the browser are never used as paths, so path tricks like `..\..\` do nothing. There is no endpoint that reads arbitrary files.
- AI-generated code is shown with a Copy button and is never executed.
- Model downloads always need your confirmation.

Your personal data lives in the `data` folder. Back it up by copying that folder. It is excluded from Git.

On the live site:

- Every `/api` request needs a login. The password is checked in constant time, wrong passwords slow down and lock for 15 minutes after 10 tries, and the session cookie is signed, `HttpOnly`, `Secure` and `SameSite=Lax` (30 days).
- Questions, files you ask about and voice recordings go to Groq. Chats and uploaded files are stored in your Postgres database, not on Vercel's disk.
- API documentation pages (`/docs`) are switched off when a password is set.
- Keys live only in Vercel's Environment Variables, never in the code.

## 8. Settings file (.env)

Optional. Copy `.env.example` to `.env` and change values such as default models or upload limits. Restart the app after editing. Most settings can also be changed on the Settings page.

## 9. Project structure

```
qasim-ai-assistant/
  backend/
    app/
      api/         HTTP endpoints (chat, conversations, files, data, settings, models)
      core/        configuration, logging, error types
      database/    SQLAlchemy engine and session
      models/      database tables
      schemas/     request and response models (Pydantic)
      services/    Ollama client, chat, documents (RAG), data analysis, prompts, uploads
    tests/         automated tests and a fake Ollama server used by the tests
    main.py        python main.py also starts the backend
    requirements.txt
  frontend/
    src/
      components/  chat workspace, messages, markdown, composer, sidebar, charts
      pages/       one page per module, settings, history
      layouts/     app layout with sidebar
      hooks/       useChat (streaming, stop, regenerate)
      services/    API client and stream reader
      context/     theme, connection status, models, chat list
      types/  utils/  styles/
  scripts/         setup.ps1, start.ps1, stop.ps1
  data/            your database, uploads and logs (created on first start)
  docs/            API.md, TESTING.md
  start.bat  stop.bat  .env.example
```

## 10. Troubleshooting

| Problem | Fix |
| --- | --- |
| "running scripts is disabled on this system" | Use the full command with `-ExecutionPolicy Bypass`, or double-click `start.bat`. |
| Yellow bar "Ollama is not running" | Open **Ollama** from the Start menu. The app reconnects by itself within 15 seconds. |
| "Model not installed" | Run the command shown, for example `ollama pull qwen2.5:3b`, then Settings > Refresh models. |
| "Port 8000 is already used" | Run `stop.ps1`, or close the program using that port. |
| Answers are very slow | Normal for the first answer. Keep other heavy programs closed, lower "Maximum answer length" or "Context length" in Settings, and use 3B models. |
| "Not enough memory" | Close Chrome tabs and other apps, or set "Keep model in memory" to `0` in Settings. |
| Backend does not start | Read `data\logs\backend.err.log`. Run `setup.ps1` again if packages are missing. |
| "An Application Control policy has blocked this file" | Windows Smart App Control blocked a Python file. Run `.\backend\.venv\Scripts\python.exe .\backend\check_imports.py` to see which package. For SQLAlchemy run `.\backend\.venv\Scripts\python.exe .\backend\fix_blocked.py` (setup does this automatically). |
| Microphone does not work | Click the icon left of the address bar, set Microphone to Allow, and check Windows Settings > Privacy & security > Microphone. |
| `pip install` fails on a package | Make sure you use Python 3.12 (`py -3.12 --version`). Delete `backend\.venv` and run setup again. |

## 11. For developers

```powershell
# backend tests (uses a fake Ollama server, no models needed)
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest

# frontend type check and production build
cd ..\frontend
npm run build
```

Run the parts by hand:

```powershell
cd backend;  .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
cd frontend; npm run dev
```

See `docs/API.md` for the endpoint list and `docs/TESTING.md` for the test report.
