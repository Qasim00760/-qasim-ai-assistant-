import { Download, Eye, FileSearch, Info, LogOut, Mic, Moon, RefreshCw, Settings, Smartphone, Sun, Trash2, Volume2 } from "lucide-react";
import { useInstall } from "../hooks/useInstall";
import { setSpeechPrefs, speak, speechSupported, stopSpeaking, useLocalVoices, useSpeechPrefs } from "../hooks/useSpeech";
import { useEffect, useState, type ReactNode } from "react";
import { Badge, Button, Card, ConfirmDialog, CopyCommand, Field, inputClass, Modal, Spinner } from "../components/ui";
import { useApp } from "../context/AppContext";
import { ApiError, api, postStream } from "../services/api";
import type { AppSettings, RecommendedModel } from "../types";
import { cx, formatBytes } from "../utils/format";

function Section({ title, description, children, action }: { title: string; description?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-zinc-100 py-8 first:pt-0 last:border-0 md:grid-cols-[16rem_1fr] dark:border-zinc-900">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">{description}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SettingsPage() {
  const { health, models, refreshModels, modelsLoading, theme, setTheme, notify, refreshConversations, cloud } = useApp();
  const [loginRequired, setLoginRequired] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [about, setAbout] = useState<{ version: string; data_folder: string; database: string; privacy: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pullTarget, setPullTarget] = useState<RecommendedModel | null>(null);

  useEffect(() => {
    api.settings().then((s) => {
      setSettings(s);
      setDraft(s);
    });
    api.about().then(setAbout).catch(() => undefined);
    api.authStatus().then((a) => setLoginRequired(a.required)).catch(() => undefined);
  }, []);

  const dirty = JSON.stringify(settings) !== JSON.stringify(draft);
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const s = await api.saveSettings(draft);
      setSettings(s);
      setDraft(s);
      notify("Settings saved.", "success");
      await refreshModels(true);
    } catch (e) {
      notify((e as ApiError).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const chatModels = (models?.models || []).filter((m) => m.capabilities.chat);
  const visionModels = (models?.models || []).filter((m) => m.capabilities.vision);
  const embedModels = (models?.models || []).filter((m) => m.capabilities.embedding);

  const modelSelect = (key: "general_model" | "coding_model" | "vision_model" | "embedding_model", list: typeof chatModels, allowAuto?: string) => {
    const raw = draft?.[key] ?? "";
    const match = list.find((m) => m.name === raw || m.name === `${raw}:latest`);
    const value = match ? match.name : raw;
    const known = !!match;
    return (
      <select className={inputClass} value={value} onChange={(e) => set(key, e.target.value)}>
        {allowAuto !== undefined && <option value="">{allowAuto}</option>}
        {value && !known && <option value={value}>{value} ({cloud ? "not available" : "not installed"})</option>}
        {list.map((m) => (
          <option key={m.name} value={m.name}>
            {m.name}
          </option>
        ))}
      </select>
    );
  };

  if (!draft) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-5" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <Settings className="size-4 text-zinc-400" />
        <h1 className="text-sm font-medium">Settings</h1>
        <div className="ml-auto flex items-center gap-2">
          {dirty && (
            <Button size="sm" variant="ghost" onClick={() => setDraft(settings)}>
              Discard
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={save} disabled={!dirty} loading={saving}>
            Save changes
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-5xl p-4 sm:p-8">
          {cloud ? (
            <Section title="AI engine" description="The live site uses free cloud models from Groq, so answers are fast on any device.">
              <Card className="p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className={cx("size-2.5 rounded-full", health?.ollama.connected ? "bg-emerald-500" : "bg-red-500")} />
                  <span className="text-sm font-medium">{health?.ollama.connected ? "Connected to Groq" : "Groq not reachable"}</span>
                  <Button size="sm" className="ml-auto" onClick={() => refreshModels(true)} loading={modelsLoading}>
                    <RefreshCw className="size-3.5" /> Refresh models
                  </Button>
                </div>
                {!health?.ollama.connected && health?.ollama.error && <p className="mt-2 text-[13px] text-zinc-500">{health.ollama.error}</p>}
                <p className="mt-3 text-xs text-zinc-500">Your questions, the files you ask about and voice recordings are sent to Groq to get answers. Chats are saved in your own database.</p>
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3 text-[13px] dark:border-zinc-800">
                  <span className={cx("size-2 rounded-full", health?.features?.web_search ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600")} />
                  <span className="font-medium">Web search</span>
                  <span className="text-zinc-500">
                    {health?.features?.web_search
                      ? "Ready. Turn it on with the Web button in the chat box. Your question is sent to Tavily to search."
                      : "Off. Add TAVILY_API_KEY (free from app.tavily.com) in Vercel and redeploy."}
                  </span>
                </div>
              </Card>
            </Section>
          ) : (
          <Section title="Ollama connection" description="Ollama runs the AI models on this laptop. The app only connects to Ollama on this computer.">
            <Card className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className={cx("size-2.5 rounded-full", health?.ollama.connected ? "bg-emerald-500" : "bg-red-500")} />
                <span className="text-sm font-medium">{health?.ollama.connected ? `Connected, Ollama v${health.ollama.version}` : "Not connected"}</span>
                <Button size="sm" className="ml-auto" onClick={() => refreshModels(true)} loading={modelsLoading}>
                  <RefreshCw className="size-3.5" /> Refresh models
                </Button>
              </div>
              {!health?.ollama.connected && health?.ollama.error && <p className="mt-2 text-[13px] text-zinc-500">{health.ollama.error}</p>}
              <div className="mt-4 max-w-md">
                <Field label="Ollama server URL" hint="Default: http://localhost:11434">
                  <input className={inputClass} value={draft.ollama_url} onChange={(e) => set("ollama_url", e.target.value)} />
                </Field>
              </div>
            </Card>
          </Section>
          )}

          <Section title="Models" description={cloud ? "Choose which Groq model each assistant uses. If Groq retires a model, the app switches to a working one." : "Choose which installed model each assistant uses. Nothing is downloaded without your confirmation."}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="General model" hint="General, Data, PDF, English and AI Tools">
                {modelSelect("general_model", chatModels)}
              </Field>
              <Field label="Coding model" hint="Coding Assistant">
                {modelSelect("coding_model", chatModels)}
              </Field>
              <Field label="Vision model" hint="Image Assistant. Only models that can see images are listed.">
                {modelSelect("vision_model", visionModels, "Automatic (first installed vision model)")}
              </Field>
              {!cloud && (
                <Field label="Embedding model" hint="Meaning-based search in documents">
                  {modelSelect("embedding_model", embedModels)}
                </Field>
              )}
            </div>

            <Card className="mt-6 overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
                <h3 className="text-[13px] font-semibold">{cloud ? "Available models" : "Installed models"}</h3>
                <span className="text-xs text-zinc-500">{models ? `${models.models.length} ${cloud ? "available" : "installed"}` : ""}{models && models.free_disk_gb >= 0 ? `, ${models.free_disk_gb} GB free disk` : ""}</span>
              </div>
              {!models?.connected ? (
                <p className="p-4 text-[13px] text-zinc-500">{cloud ? "Groq is not reachable right now." : "Connect to Ollama to see installed models."}</p>
              ) : models.models.length === 0 ? (
                <p className="p-4 text-[13px] text-zinc-500">
                  No models installed yet. Start with <CopyCommand command="ollama pull qwen2.5:3b" />
                </p>
              ) : (
                <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {models.models.map((m) => (
                    <li key={m.name} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[13px]">
                      <span className="font-mono font-medium">{m.name}</span>
                      <span className="text-xs text-zinc-400">
                        {[m.parameter_size, m.quantization, m.size_bytes ? formatBytes(m.size_bytes) : null].filter(Boolean).join(" · ")}
                      </span>
                      <span className="ml-auto flex gap-1">
                        {m.capabilities.chat && <Badge>Chat</Badge>}
                        {m.capabilities.coding && <Badge tone="blue">Code</Badge>}
                        {m.capabilities.vision && (
                          <Badge tone="green">
                            <Eye className="size-3" /> Vision
                          </Badge>
                        )}
                        {m.capabilities.embedding && (
                          <Badge tone="amber">
                            <FileSearch className="size-3" /> Embedding
                          </Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {!cloud && (
            <Card className="mt-4 overflow-hidden">
              <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
                <h3 className="text-[13px] font-semibold">Recommended for your laptop (CPU only, 16 GB RAM)</h3>
                <p className="mt-0.5 text-xs text-zinc-500">Download here, or run the command in PowerShell. Sizes are approximate.</p>
              </div>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {(models?.recommended || []).map((r) => (
                  <li key={r.name} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-medium">{r.name}</span>
                        <span className="text-xs text-zinc-400">about {r.size_gb} GB</span>
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-500">{r.description}</p>
                    </div>
                    {r.installed ? (
                      <Badge tone="green">Installed</Badge>
                    ) : (
                      <Button size="sm" onClick={() => setPullTarget(r)} disabled={!models?.connected}>
                        <Download className="size-3.5" /> Download
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            )}
          </Section>

          <Section title="Answer settings" description={cloud ? "The free Groq plan limits words per minute, so very long answers or contexts can hit the limit sooner." : "Smaller values are faster on a laptop CPU."}>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={`Temperature: ${draft.temperature.toFixed(1)}`} hint="Low = focused and consistent. High = more creative.">
                <input type="range" min={0} max={1.5} step={0.1} value={draft.temperature} onChange={(e) => set("temperature", Number(e.target.value))} className="w-full accent-zinc-900 dark:accent-white" />
              </Field>
              <Field label="Maximum answer length (tokens)" hint="About 750 English words per 1000 tokens. 64 to 8192.">
                <input type="number" min={64} max={8192} step={64} className={inputClass} value={draft.max_tokens} onChange={(e) => set("max_tokens", Number(e.target.value))} />
              </Field>
              <Field label="Context length (tokens)" hint={cloud ? "How much text the model reads at once, including documents. 8192 fits the free plan well." : "How much text the model reads at once. 4096 is a good balance for 16 GB RAM; 8192 uses more memory."}>
                <select className={inputClass} value={draft.context_length} onChange={(e) => set("context_length", Number(e.target.value))}>
                  {(cloud ? [4096, 8192, 16384, 32768] : [2048, 4096, 8192, 16384]).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Earlier messages to remember" hint="How many previous messages are sent with each question.">
                <input type="number" min={2} max={100} className={inputClass} value={draft.history_messages} onChange={(e) => set("history_messages", Number(e.target.value))} />
              </Field>
              {!cloud && (
                <Field label="Keep model in memory" hint="After an answer, Ollama keeps the model loaded this long (for example 5m). Use 0 to free memory at once.">
                  <input className={inputClass} value={draft.keep_alive} onChange={(e) => set("keep_alive", e.target.value)} />
                </Field>
              )}
            </div>
            <Button size="sm" variant="ghost" className="mt-4" onClick={async () => {
              const s = await api.resetSettings();
              setSettings(s);
              setDraft(s);
              notify("Settings reset to defaults.", "success");
            }}>
              Reset all settings to defaults
            </Button>
          </Section>

          <VoiceSection draft={draft} set={set} cloud={cloud} />

          {cloud && <InstallSection />}

          <Section title="Appearance">
            <div className="inline-flex rounded-lg border border-zinc-200 p-1 dark:border-zinc-800">
              {(["light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={cx("inline-flex h-8 items-center gap-2 rounded-md px-3 text-[13px] capitalize transition", theme === t ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900" : "text-zinc-600 dark:text-zinc-400")}
                >
                  {t === "light" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />} {t}
                </button>
              ))}
            </div>
          </Section>

          <Section title="Chat history" description={cloud ? "Chats are stored in your own online database." : "Chats are stored in a SQLite database on this computer."}>
            <Button variant="danger" onClick={() => setConfirmClear(true)}>
              <Trash2 className="size-4" /> Clear all chat history
            </Button>
          </Section>

          <Section title="About">
            <Card className="space-y-2 p-4 text-[13px]">
              <div className="flex items-center gap-2 font-medium">
                <Info className="size-4 text-zinc-400" /> Qasim AI Assistant {about?.version && `v${about.version}`}
              </div>
              <p className="text-zinc-500">{about?.privacy}</p>
              {about && !cloud && (
                <p className="text-zinc-500">
                  Data folder: <span className="font-mono text-xs">{about.data_folder}</span>
                </p>
              )}
              {!cloud && (
                <p className="text-zinc-500">
                  API documentation:{" "}
                  <a className="underline" href="http://localhost:8000/docs" target="_blank" rel="noreferrer">
                    http://localhost:8000/docs
                  </a>
                </p>
              )}
            </Card>
          </Section>

          {loginRequired && (
            <Section title="Account" description="Log out on a shared or borrowed device.">
              <Button
                onClick={async () => {
                  await api.logout().catch(() => undefined);
                  window.location.reload();
                }}
              >
                <LogOut className="size-4" /> Log out
              </Button>
            </Section>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Delete all chat history?"
        message={`Every conversation and message will be deleted from ${cloud ? "your database" : "this computer"}. Documents and datasets are kept. This cannot be undone.`}
        confirmLabel="Delete everything"
        danger
        onClose={() => setConfirmClear(false)}
        onConfirm={async () => {
          const r = await api.clearHistory();
          setConfirmClear(false);
          notify(`Deleted ${r.deleted_conversations} conversations.`, "success");
          void refreshConversations();
        }}
      />
      <PullDialog
        target={pullTarget}
        freeGb={models?.free_disk_gb ?? -1}
        onClose={() => setPullTarget(null)}
        onDone={() => {
          void refreshModels(true);
          notify(`${pullTarget?.name} is installed.`, "success");
        }}
      />
    </div>
  );
}

function PullDialog({ target, freeGb, onClose, onDone }: { target: RecommendedModel | null; freeGb: number; onClose: () => void; onDone: () => void }) {
  const [state, setState] = useState<"confirm" | "running" | "done" | "error">("confirm");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [controller, setController] = useState<AbortController | null>(null);

  useEffect(() => {
    if (target) {
      setState("confirm");
      setStatus("");
      setProgress(null);
      setError("");
    }
  }, [target]);

  if (!target) return null;
  const lowDisk = freeGb >= 0 && freeGb < target.size_gb + 2;

  const start = async () => {
    const c = new AbortController();
    setController(c);
    setState("running");
    try {
      await postStream(
        "/models/pull",
        { name: target.name, confirm: true },
        {
          onEvent: (event, data) => {
            if (event === "progress") {
              setStatus(data.status || "");
              setProgress(data.total ? Math.round((data.completed / data.total) * 100) : null);
            } else if (event === "error") {
              setError(data.message);
              setState("error");
            } else if (event === "done") {
              setState("done");
              onDone();
            }
          },
        },
        c.signal,
      );
    } catch (e) {
      if ((e as Error).name === "AbortError") {
        setError("Download cancelled. Ollama keeps the downloaded part and continues next time.");
      } else setError((e as ApiError).message);
      setState("error");
    }
  };

  return (
    <Modal
      open={!!target}
      title={`Download ${target.name}?`}
      onClose={() => {
        if (state === "running") controller?.abort();
        onClose();
      }}
      footer={
        state === "confirm" ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={start} disabled={lowDisk}>
              Download about {target.size_gb} GB
            </Button>
          </>
        ) : state === "running" ? (
          <Button variant="secondary" onClick={() => controller?.abort()}>
            Cancel download
          </Button>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {state === "confirm" && (
        <div className="space-y-2">
          <p>{target.description}</p>
          <p>
            Download size: about {target.size_gb} GB. Free disk space: {freeGb >= 0 ? `${freeGb} GB` : "unknown"}.
          </p>
          {lowDisk && <p className="text-red-600">There is not enough free disk space. Free up space first.</p>}
          <p className="text-xs text-zinc-500">This uses your internet connection. The model is stored by Ollama on this laptop.</p>
        </div>
      )}
      {state === "running" && (
        <div className="space-y-3">
          <p className="capitalize">{status || "Starting"}</p>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
            <div className={cx("h-full rounded-full bg-zinc-900 transition-all dark:bg-white", progress === null && "w-1/3 animate-pulse")} style={progress !== null ? { width: `${progress}%` } : undefined} />
          </div>
          {progress !== null && <p className="text-xs text-zinc-500">{progress}%</p>}
        </div>
      )}
      {state === "done" && <p>{target.name} is installed and ready to use.</p>}
      {state === "error" && <p className="text-red-600 dark:text-red-400">{error}</p>}
    </Modal>
  );
}

function VoiceSection({ draft, set, cloud }: { draft: AppSettings; set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void; cloud: boolean }) {
  const { voice, refreshVoice, notify } = useApp();
  const prefs = useSpeechPrefs();
  const voices = useLocalVoices();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // While a download runs, check its progress every 2 seconds
  useEffect(() => {
    if (voice?.download.state !== "downloading") return;
    const t = setInterval(async () => {
      const v = await refreshVoice();
      if (v?.download.state === "done") notify("Voice model downloaded. The microphone button is ready.", "success");
      if (v?.download.state === "error") notify(v.download.error || "Voice model download failed.", "error");
    }, 2000);
    return () => clearInterval(t);
  }, [voice?.download.state, refreshVoice, notify]);

  const selected = voice?.models?.[draft.voice_model];
  const downloading = voice?.download.state === "downloading";

  return (
    <Section title="Voice" description={cloud ? "Speak instead of typing, and hear answers read aloud. Speech is turned into text by Groq Whisper." : "Speak instead of typing, and hear answers read aloud. Everything stays on this laptop."}>
      <Card className="p-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Mic className="size-4 text-zinc-400" /> Voice input (speech to text with Whisper)
        </div>
        {!voice ? (
          <p className="mt-2 text-[13px] text-zinc-500">Checking...</p>
        ) : !voice.available ? (
          <p className="mt-2 text-[13px] text-red-600 dark:text-red-400">{voice.error}</p>
        ) : voice.cloud ? (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Speech model" hint="Runs on Groq, nothing to download.">
                <input className={inputClass} value={voice.engine || "Whisper"} readOnly />
              </Field>
              <Field label="Language you speak" hint="Urdu speech is written in Urdu script; the assistant understands it.">
                <select className={inputClass} value={draft.voice_language} onChange={(e) => set("voice_language", e.target.value as AppSettings["voice_language"])}>
                  <option value="auto">Detect automatically</option>
                  <option value="en">English</option>
                  <option value="ur">Urdu</option>
                </select>
              </Field>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              Recordings can be up to {Math.round((voice.max_seconds || 120) / 60)} minutes. Changed the language? Press Save changes at the top. The microphone button is in every chat box.
            </p>
          </>
        ) : (
          <>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Speech model" hint={selected?.description}>
                <select className={inputClass} value={draft.voice_model} onChange={(e) => set("voice_model", e.target.value as AppSettings["voice_model"])}>
                  {Object.entries(voice.models).map(([k, m]) => (
                    <option key={k} value={k}>
                      Whisper {k} (about {m.size_mb} MB){m.downloaded ? ", downloaded" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Language you speak" hint="Urdu speech is written in Urdu script; the assistant understands it.">
                <select className={inputClass} value={draft.voice_language} onChange={(e) => set("voice_language", e.target.value as AppSettings["voice_language"])}>
                  <option value="auto">Detect automatically</option>
                  <option value="en">English</option>
                  <option value="ur">Urdu</option>
                </select>
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {selected?.downloaded ? (
                <Badge tone="green">Whisper {draft.voice_model} is downloaded</Badge>
              ) : downloading ? (
                <span className="inline-flex items-center gap-2 text-[13px] text-zinc-600 dark:text-zinc-300">
                  <Spinner /> Downloading Whisper {voice.download.model}. This can take a few minutes.
                </span>
              ) : (
                <Button size="sm" onClick={() => setConfirm(draft.voice_model)}>
                  <Download className="size-3.5" /> Download Whisper {draft.voice_model}
                </Button>
              )}
              {voice.download.state === "error" && <span className="text-xs text-red-600">{voice.download.error}</span>}
            </div>
            <p className="mt-3 text-xs text-zinc-500">Changed the model? Press Save changes at the top. The microphone button is in every chat box.</p>
          </>
        )}
      </Card>

      <Card className="mt-4 p-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Volume2 className="size-4 text-zinc-400" /> Read answers aloud ({cloud ? "voices on this device" : "Windows voices"})
        </div>
        {!speechSupported ? (
          <p className="mt-2 text-[13px] text-zinc-500">This browser cannot read text aloud. Use Microsoft Edge or Google Chrome.</p>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="flex items-center gap-2.5 text-[13px] sm:col-span-2">
              <input type="checkbox" className="size-4 accent-zinc-900 dark:accent-white" checked={prefs.autoRead} onChange={(e) => setSpeechPrefs({ autoRead: e.target.checked })} />
              Read every new answer aloud automatically
            </label>
            <Field label="Voice" hint={voices.length ? (cloud ? "Only voices installed on this device are listed." : "Only voices installed on this laptop are listed, so no text leaves your computer.") : (cloud ? "No voices found on this device, so the browser's default voice is used." : "No offline voices found. Add one in Windows Settings > Time & language > Speech.")}>
              <select className={inputClass} value={prefs.voiceName} onChange={(e) => setSpeechPrefs({ voiceName: e.target.value })}>
                <option value="">Default English voice</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Speed: ${prefs.rate.toFixed(1)}x`}>
              <input type="range" min={0.6} max={1.6} step={0.1} value={prefs.rate} onChange={(e) => setSpeechPrefs({ rate: Number(e.target.value) })} className="w-full accent-zinc-900 dark:accent-white" />
            </Field>
            <div className="flex gap-2 sm:col-span-2">
              <Button size="sm" onClick={() => speak("voice-test", "Hello Qasim. This is how your assistant sounds. Aap ka assistant aise bolta hai.")}>
                <Volume2 className="size-3.5" /> Test voice
              </Button>
              <Button size="sm" variant="ghost" onClick={stopSpeaking}>
                Stop
              </Button>
            </div>
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={!!confirm}
        title={`Download Whisper ${confirm}?`}
        message={
          <div className="space-y-2">
            <p>
              The speech model is about {confirm ? voice?.models?.[confirm]?.size_mb : ""} MB and is downloaded once from Hugging Face into the app's data folder.
              After that, voice input works without internet.
            </p>
            <p className="text-xs text-zinc-500">Your recordings are never uploaded; they are turned into text on this laptop.</p>
          </div>
        }
        confirmLabel="Download"
        busy={starting}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          setStarting(true);
          try {
            await api.voiceDownload(confirm);
            await refreshVoice();
          } catch (e) {
            notify((e as ApiError).message, "error");
          } finally {
            setStarting(false);
            setConfirm(null);
          }
        }}
      />
    </Section>
  );
}


function InstallSection() {
  const { canPrompt, installed, install, ios } = useInstall();
  const { notify } = useApp();
  return (
    <Section title="Phone app" description="Install the site on your phone or computer. It opens like an app, with its own icon and no browser bar.">
      <Card className="p-4 text-[13px]">
        <div className="flex items-start gap-3">
          <Smartphone className="mt-0.5 size-4 shrink-0 text-zinc-400" />
          {installed ? (
            <span className="flex-1 font-medium">Installed. You are using the app now.</span>
          ) : canPrompt ? (
            <>
              <span className="flex-1 font-medium">Ready to install on this device.</span>
              <Button
                size="sm"
                variant="primary"
                className="ml-auto"
                onClick={async () => {
                  if (await install()) notify("Installed. Open Qasim AI from your home screen or app list.", "success");
                }}
              >
                <Download className="size-3.5" /> Install app
              </Button>
            </>
          ) : ios ? (
            <span className="flex-1">
              On iPhone: open this site in <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b> and <b>Add</b>.
            </span>
          ) : (
            <span className="flex-1">
              On Android: open this site in <b>Chrome</b>, tap the <b>three dots</b> at the top right, then <b>Install app</b> (or <b>Add to Home screen</b>). On a computer: the install icon at the right end of the address bar.
            </span>
          )}
        </div>
      </Card>
    </Section>
  );
}
