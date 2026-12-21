import { AudioLines, Eraser, Mic, SkipForward, Square, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { useChat, type SendExtras } from "../hooks/useChat";
import { useRecorder } from "../hooks/useRecorder";
import { speak, speakAndWait, speechSupported, stopSpeaking, useSpeechPrefs } from "../hooks/useSpeech";
import { ApiError, api } from "../services/api";
import type { ConversationDetail, DocumentItem, ImageItem, Mode } from "../types";
import { cx, MODE_PATHS } from "../utils/format";
import { Composer, type Attachment } from "./Composer";
import { MessageItem } from "./MessageItem";
import { ModelSelector } from "./ModelSelector";
import { ErrorNotice } from "./Notices";
import { ConfirmDialog, IconButton, Spinner } from "./ui";

export interface Suggestion {
  title: string;
  prompt: string;
  /** Put the prompt in the message box for the user to finish instead of sending it */
  prefill?: boolean;
}

export interface WorkspaceControls {
  send: (text: string, extras?: SendExtras) => Promise<boolean>;
  streaming: boolean;
  hasMessages: boolean;
  /** Put text into the message box for the user to finish */
  prefill: (text: string) => void;
}

interface Props {
  mode: Mode;
  conversationId?: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  suggestions: Suggestion[];
  placeholder?: string;
  /** Extra data sent with every message, e.g. selected documents or the dataset */
  context?: SendExtras;
  /** Let the user attach documents to this chat from the composer */
  allowDocuments?: boolean;
  allowImages?: boolean;
  /** Block sending and explain why (e.g. no dataset chosen) */
  blockedReason?: string | null;
  onConversationLoaded?: (c: ConversationDetail) => void;
  headerExtra?: ReactNode;
  toolbar?: (controls: WorkspaceControls) => ReactNode;
  welcomeExtra?: ReactNode;
}

const DOC_ACCEPT = ".pdf,.docx,.txt,.csv,.xlsx";

export function ChatWorkspace(props: Props) {
  const { mode, conversationId, context } = props;
  const navigate = useNavigate();
  const { refreshConversations, models, notify, voice, refreshVoice, cloud, health } = useApp();
  const webAvailable = !!health?.features?.web_search && mode !== "image";
  const [webOn, setWebOn] = useState(() => localStorage.getItem("qasim-web-search") === "1");
  const toggleWeb = () =>
    setWebOn((v) => {
      localStorage.setItem("qasim-web-search", v ? "0" : "1");
      return !v;
    });
  const [model, setModel] = useState<string | null>(null);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [docs, setDocs] = useState<Pick<DocumentItem, "id" | "filename" | "status" | "error">[]>([]);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<ApiError | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [restore, setRestore] = useState<{ text: string; nonce: number } | undefined>();
  const [appendText, setAppendText] = useState<{ text: string; nonce: number } | undefined>();
  const [transcribing, setTranscribing] = useState(false);
  const recorder = useRecorder(voice?.max_seconds);
  const speechPrefs = useSpeechPrefs();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const onSaved = useCallback(
    (id: string, isNew: boolean) => {
      void refreshConversations();
      if (isNew) navigate(`${MODE_PATHS[mode]}/${id}`, { replace: true });
    },
    [mode, navigate, refreshConversations],
  );

  const chat = useChat({ mode, conversationId, onSaved });
  const { messages, streaming, error, setError } = chat;

  // Sync per-chat state when a saved conversation loads
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!chat.conversation || loadedFor.current === chat.conversation.id) return;
    loadedFor.current = chat.conversation.id;
    setModel(chat.conversation.model);
    props.onConversationLoaded?.(chat.conversation);
    const ids = chat.conversation.context?.document_ids || [];
    if (props.allowDocuments && ids.length) {
      api.documents().then((all) => setDocs(all.filter((d) => ids.includes(d.id))));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.conversation]);

  // New chat: reset local state
  useEffect(() => {
    if (!conversationId && !streaming) {
      loadedFor.current = null;
      setImages([]);
      setDocs([]);
      setModel(null);
      setLocalError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Poll documents that are still being processed
  useEffect(() => {
    if (!docs.some((d) => d.status === "processing")) return;
    const t = setInterval(async () => {
      const all = await api.documents().catch(() => null);
      if (!all) return;
      setDocs((cur) => cur.map((d) => all.find((x) => x.id === d.id) ?? d));
    }, 1500);
    return () => clearInterval(t);
  }, [docs]);

  // Hands-free voice chat: listen, send, read the answer aloud, listen again
  type VoicePhase = "off" | "listening" | "thinking" | "speaking";
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("off");
  const voiceChatOn = useRef(false);
  const latest = useRef({ messages, send: null as null | ((t: string) => Promise<boolean>) });
  latest.current.messages = messages;

  // Read the new answer aloud when auto-read is on
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (wasStreaming.current && !streaming && speechPrefs.autoRead && speechSupported && !voiceChatOn.current) {
      const last = messages[messages.length - 1];
      if (last?.role === "assistant" && last.status === "complete" && last.content) speak(last.id, last.content);
    }
    if (streaming) stopSpeaking();
    wasStreaming.current = streaming;
  }, [streaming, messages, speechPrefs.autoRead]);

  // Auto-scroll while streaming unless the user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  const hasVision = !!models?.assignments?.vision?.installed;

  const pickImage = async (file: File) => {
    setLocalError(null);
    if (!hasVision) {
      setLocalError(
        new ApiError(
          {
            code: "vision_unavailable",
            message: cloud
              ? "No image-reading model is available right now. Choose a vision model in Settings."
              : "No vision model is installed, so images cannot be analyzed yet. A text model cannot see images.",
            details: cloud ? undefined : { install_command: "ollama pull moondream", alternative_command: "ollama pull qwen2.5vl:3b" },
          },
          409,
        ),
      );
      return;
    }
    setUploading(true);
    try {
      const img = await api.upload<ImageItem>(file, "image");
      setImages((cur) => [...cur.slice(-3), img]);
    } catch (e) {
      setLocalError(e as ApiError);
    } finally {
      setUploading(false);
    }
  };

  const pickDocument = async (file: File) => {
    setLocalError(null);
    setUploading(true);
    try {
      const doc = await api.upload<DocumentItem>(file, "document");
      setDocs((cur) => [...cur, doc]);
      notify(`${doc.filename} added. It will be used to answer questions in this chat.`, "success");
    } catch (e) {
      setLocalError(e as ApiError);
    } finally {
      setUploading(false);
    }
  };

  const docsProcessing = docs.some((d) => d.status === "processing");

  const startVoice = async () => {
    setLocalError(null);
    stopSpeaking();
    const status = voice ?? (await refreshVoice());
    if (!status?.available) {
      setLocalError(new ApiError({ code: "voice_unavailable", message: status?.error || "Voice input is not available." }, 409));
      return;
    }
    if (!status.model_downloaded) {
      setLocalError(
        new ApiError({ code: "voice_model_missing", message: `The voice model (${status.model}) is not downloaded yet. Open Settings, go to Voice and press Download. It is needed only once.` }, 409),
      );
      return;
    }
    let wav: Blob | null;
    try {
      wav = await recorder.start();
    } catch (e) {
      const name = (e as Error).name;
      setLocalError(
        new ApiError(
          {
            code: "microphone",
            message:
              name === "NotAllowedError"
                ? "Microphone permission was denied. Click the icon on the left of the address bar, set Microphone to Allow, then try again."
                : name === "NotFoundError"
                  ? "No microphone was found. Plug in a microphone or headset and try again."
                  : `The microphone could not start (${name}).`,
          },
          0,
        ),
      );
      return;
    }
    if (!wav) return;
    setTranscribing(true);
    try {
      const res = await api.transcribe(wav);
      if (res.text) setAppendText({ text: res.text, nonce: Date.now() });
      else notify("No speech was heard. Try again a little closer to the microphone.", "info");
    } catch (e) {
      setLocalError(e as ApiError);
    } finally {
      setTranscribing(false);
    }
  };

  const send = useCallback(
    async (text: string, extras: SendExtras = {}): Promise<boolean> => {
      setLocalError(null);
      stickToBottom.current = true;
      const merged: SendExtras = { ...context, ...extras, model: extras.model ?? model, web_search: webAvailable && webOn };
      if (props.allowDocuments && docs.length) merged.document_ids = docs.map((d) => d.id);
      if (images.length) merged.image_ids = images.map((i) => i.id);
      const notSent = await chat.send(text, merged);
      if (!notSent) setImages([]);
      return notSent;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chat.send, context, model, docs, images, props.allowDocuments, webAvailable, webOn],
  );

  latest.current.send = (t: string) => send(t);

  const stopVoiceChat = useCallback(() => {
    voiceChatOn.current = false;
    setVoicePhase("off");
    recorder.cancel();
    stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    voiceChatOn.current = false;
    stopSpeaking();
  }, []);

  const startVoiceChat = async () => {
    setLocalError(null);
    stopSpeaking();
    // Phones only allow speech that starts from a tap, so "unlock" it now with a silent utterance
    if (speechSupported) {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
    const status = voice ?? (await refreshVoice());
    if (!status?.available || !status.model_downloaded) {
      setLocalError(new ApiError({ code: "voice_unavailable", message: status?.error || "Voice input is not ready. Check Settings > Voice." }, 409));
      return;
    }
    voiceChatOn.current = true;
    let empty = 0;
    while (voiceChatOn.current) {
      setVoicePhase("listening");
      let wav: Blob | null;
      try {
        wav = await recorder.start(true);
      } catch {
        setLocalError(new ApiError({ code: "microphone", message: "The microphone could not start. Allow microphone access for this site and try again." }, 0));
        break;
      }
      if (!voiceChatOn.current) break;
      if (!wav) {
        empty += 1;
        if (empty >= 2) {
          notify("Voice chat stopped because nothing was said.", "info");
          break;
        }
        continue;
      }
      empty = 0;
      setVoicePhase("thinking");
      let text = "";
      try {
        text = (await api.transcribe(wav)).text;
      } catch (e) {
        setLocalError(e as ApiError);
        break;
      }
      if (!voiceChatOn.current) break;
      if (!text) continue;
      const notSent = await latest.current.send?.(text);
      if (!voiceChatOn.current) break;
      if (notSent) break;
      // Let React finish showing the answer before reading it
      let last = latest.current.messages[latest.current.messages.length - 1];
      for (let i = 0; i < 20 && (!last || last.role !== "assistant" || last.status === "streaming"); i++) {
        await new Promise((r) => setTimeout(r, 50));
        last = latest.current.messages[latest.current.messages.length - 1];
      }
      if (!last || last.role !== "assistant" || last.status === "error" || !last.content) break;
      setVoicePhase("speaking");
      await speakAndWait(last.id, last.content);
    }
    voiceChatOn.current = false;
    setVoicePhase("off");
  };

  const handleSend = async (text: string) => {
    const notSent = await send(text);
    if (notSent) setRestore({ text, nonce: Date.now() });
    return false;
  };

  const useAltModel = async (alt: string) => {
    setModel(alt);
    if (chat.convId) await api.updateConversation(chat.convId, { model: alt }).catch(() => undefined);
    setError(null);
    await chat.retry(alt);
  };

  const changeModel = async (m: string | null) => {
    setModel(m);
    if (chat.convId) await api.updateConversation(chat.convId, { model: m ?? "" }).catch(() => undefined);
  };

  const attachments: Attachment[] = useMemo(
    () => [
      ...docs.map((d) => ({ id: d.id, name: d.status === "processing" ? `${d.filename} (reading...)` : d.status === "failed" ? `${d.filename} (failed)` : d.filename, kind: "document" as const })),
      ...images.map((i) => ({ id: i.id, name: i.filename, kind: "image" as const, previewUrl: i.url.startsWith("/api") ? i.url : undefined })),
    ],
    [docs, images],
  );

  const removeAttachment = async (id: string) => {
    if (images.some((i) => i.id === id)) {
      setImages((cur) => cur.filter((i) => i.id !== id));
      return;
    }
    const next = docs.filter((d) => d.id !== id);
    setDocs(next);
    if (chat.convId) {
      await api.updateConversation(chat.convId, { context: { ...(chat.conversation?.context || {}), document_ids: next.map((d) => d.id) } }).catch(() => undefined);
    }
  };

  const shownError = localError || error;
  const lastAssistantIndex = messages.map((m) => m.role).lastIndexOf("assistant");
  const Icon = props.icon;
  const controls: WorkspaceControls = { send, streaming, hasMessages: messages.length > 0, prefill: (text) => setRestore({ text, nonce: Date.now() }) };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Icon className="size-4 shrink-0 text-zinc-400" />
          <h1 className="truncate text-sm font-medium">{chat.title ?? props.title}</h1>
        </div>
        {props.headerExtra}
        <ModelSelector mode={mode} value={model} onChange={changeModel} />
        {messages.length > 0 && (
          <IconButton label="Clear conversation" onClick={() => setConfirmClear(true)} disabled={streaming}>
            <Eraser className="size-4" />
          </IconButton>
        )}
      </header>

      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {chat.loading ? (
          <div className="flex h-full items-center justify-center">
            <Spinner className="size-5" />
          </div>
        ) : messages.length === 0 ? (
          <Welcome {...props} onPick={(sg) => (sg.prefill ? setRestore({ text: sg.prompt, nonce: Date.now() }) : void send(sg.prompt))} disabled={streaming || !!props.blockedReason} />
        ) : (
          <div className="mx-auto w-full max-w-3xl space-y-8 px-4 py-8">
            {messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                isLast={i === lastAssistantIndex && i === messages.length - 1}
                canRegenerate={!streaming && !!chat.convId}
                onRegenerate={() => void chat.regenerate(model)}
              />
            ))}
            {chat.lastStats?.eval_count && chat.lastStats.eval_seconds ? (
              <p className="text-right text-[11px] text-zinc-400">
                {chat.lastStats.eval_count} tokens in {chat.lastStats.eval_seconds}s ({(chat.lastStats.eval_count / chat.lastStats.eval_seconds).toFixed(1)} tokens/s)
              </p>
            ) : null}
          </div>
        )}
      </div>

      <div className="shrink-0">
        {shownError && (
          <div className="mx-auto w-full max-w-3xl px-4 pb-3">
            <ErrorNotice
              error={shownError}
              onUseModel={shownError.code === "model_missing" ? useAltModel : undefined}
              onDismiss={() => {
                setLocalError(null);
                setError(null);
              }}
            />
          </div>
        )}
        {props.blockedReason && <p className="mx-auto mb-2 w-full max-w-3xl px-4 text-center text-xs text-zinc-500">{props.blockedReason}</p>}
        {props.toolbar && <div className="mx-auto w-full max-w-3xl px-4 pb-2">{props.toolbar(controls)}</div>}
        {voicePhase !== "off" && (
          <div className="mx-auto mb-2 w-full max-w-3xl px-4">
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/40" role="status" aria-live="polite">
              <span className={cx("flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white", voicePhase === "listening" && "animate-pulse")}>
                {voicePhase === "speaking" ? <AudioLines className="size-4" /> : voicePhase === "thinking" ? <Spinner className="size-4 text-white" /> : <Mic className="size-4" />}
              </span>
              <div className="min-w-0 flex-1 text-[13px]">
                <p className="font-medium text-emerald-900 dark:text-emerald-100">
                  {voicePhase === "listening" ? "Listening. Speak now" : voicePhase === "thinking" ? "Thinking" : "Speaking the answer"}
                </p>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-200/70">
                  {voicePhase === "listening" ? "Stop talking for a moment and it sends by itself." : "Voice chat continues after the answer."}
                </p>
              </div>
              {voicePhase === "listening" && (
                <span className="hidden h-6 w-16 items-end gap-0.5 sm:flex" aria-hidden="true">
                  {[0.5, 1, 0.7, 0.9, 0.6].map((f, i) => (
                    <span key={i} className="w-2 rounded-sm bg-emerald-500 transition-all" style={{ height: `${Math.max(12, Math.min(100, recorder.level * 100 * f))}%` }} />
                  ))}
                </span>
              )}
              {voicePhase === "speaking" && (
                <button type="button" onClick={stopSpeaking} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-emerald-900 hover:bg-emerald-100 dark:text-emerald-100 dark:hover:bg-emerald-900">
                  <SkipForward className="size-3.5" /> Skip
                </button>
              )}
              <button type="button" onClick={stopVoiceChat} className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800">
                <Square className="size-3" /> End
              </button>
            </div>
          </div>
        )}
        <Composer
          onSend={handleSend}
          onStop={chat.stop}
          streaming={streaming}
          disabled={!!props.blockedReason}
          placeholder={props.placeholder}
          attachments={attachments}
          onRemoveAttachment={removeAttachment}
          onPickFile={props.allowDocuments ? pickDocument : undefined}
          onPickImage={props.allowImages ? pickImage : undefined}
          uploading={uploading || docsProcessing}
          fileAccept={DOC_ACCEPT}
          initialText={restore}
          appendText={appendText}
          webSearch={webAvailable ? { on: webOn, onToggle: toggleWeb } : undefined}
          onVoiceChat={voice?.available && speechSupported && voicePhase === "off" ? () => void startVoiceChat() : undefined}
          voice={voicePhase !== "off" ? undefined : {
            recording: recorder.recording,
            transcribing,
            seconds: recorder.seconds,
            level: recorder.level,
            onStart: () => void startVoice(),
            onStop: () => void recorder.stop(),
            onCancel: recorder.cancel,
          }}
        />
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="Clear this conversation?"
        message="All messages in this chat will be deleted. The chat stays in your history with no messages."
        confirmLabel="Clear messages"
        danger
        onClose={() => setConfirmClear(false)}
        onConfirm={async () => {
          await chat.clear();
          setConfirmClear(false);
          void refreshConversations();
        }}
      />
    </div>
  );
}

function Welcome({ title, subtitle, icon: Icon, suggestions, onPick, disabled, welcomeExtra }: Props & { onPick: (s: Suggestion) => void; disabled: boolean }) {
  return (
    <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-10">
      <div className="mb-8">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-zinc-200 px-3 py-1 text-xs text-zinc-500 dark:border-zinc-800">
          <Icon className="size-3.5" /> {title}
        </div>
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hello Qasim, how can I help you today?</h2>
        <p className="mt-2 text-[15px] text-zinc-500 dark:text-zinc-400">{subtitle}</p>
      </div>
      {welcomeExtra}
      {suggestions.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {suggestions.map((s) => (
            <button
              key={s.title}
              type="button"
              disabled={disabled}
              onClick={() => onPick(s)}
              className="rounded-xl border border-zinc-200 p-3.5 text-left transition hover:border-zinc-300 hover:bg-zinc-50 disabled:pointer-events-none disabled:opacity-50 dark:border-zinc-800 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
            >
              <div className="text-sm font-medium">{s.title}</div>
              <div className="mt-0.5 line-clamp-2 text-[13px] text-zinc-500 dark:text-zinc-400">{s.prompt}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
