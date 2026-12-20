import type {
  ApiErrorBody,
  AppSettings,
  ChartData,
  Conversation,
  ConversationDetail,
  DataAnalysis,
  DatasetItem,
  DocumentItem,
  Health,
  ImageItem,
  ModelsResponse,
  ToolSpec,
  VoiceStatus,
} from "../types";

const LOCAL = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const BACKEND_DOWN = LOCAL
  ? "The backend is not answering. Make sure it is running (scripts\\start.ps1)."
  : "The server is not answering right now. Wait a moment and try again.";
const CANNOT_REACH = LOCAL
  ? "Cannot reach the backend at http://localhost:8000. Start it with scripts\\start.ps1."
  : "Cannot reach the server. Check your internet connection and try again.";

/** Error thrown for any non-2xx answer from the backend. Keeps the backend's error code. */
export class ApiError extends Error {
  code: string;
  status: number;
  details: ApiErrorBody["details"];
  constructor(body: ApiErrorBody, status: number) {
    super(body.message);
    this.code = body.code;
    this.status = status;
    this.details = body.details;
  }
}

/** Fired when the live site asks for the password again (expired or missing login). */
export const AUTH_EVENT = "qasim:auth-required";

async function parseError(res: Response): Promise<ApiError> {
  try {
    const data = await res.json();
    if (data?.error?.code === "auth_required") window.dispatchEvent(new Event(AUTH_EVENT));
    if (data?.error) return new ApiError(data.error, res.status);
    if (data?.detail) return new ApiError({ code: "error", message: String(data.detail) }, res.status);
  } catch {
    /* not JSON */
  }
  if (res.status === 502 || res.status === 504 || res.status === 500) {
    return new ApiError({ code: "backend_unavailable", message: BACKEND_DOWN }, res.status);
  }
  return new ApiError({ code: "http_error", message: `Request failed (${res.status})` }, res.status);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init.body instanceof FormData ? init.headers : { "Content-Type": "application/json", ...(init.headers || {}) },
    });
  } catch {
    throw new ApiError({ code: "backend_unavailable", message: CANNOT_REACH }, 0);
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const json = (body: unknown) => JSON.stringify(body);

export interface AuthStatus {
  required: boolean;
  authenticated: boolean;
}

export const api = {
  authStatus: () => request<AuthStatus>("/auth/status"),
  login: (password: string) => request<AuthStatus>("/auth/login", { method: "POST", body: json({ password }) }),
  logout: () => request<AuthStatus>("/auth/logout", { method: "POST" }),
  health: () => request<Health>("/health"),
  models: (refresh = false) => request<ModelsResponse>(`/models${refresh ? "?refresh=true" : ""}`),

  settings: () => request<AppSettings>("/settings"),
  saveSettings: (s: Partial<AppSettings>) => request<AppSettings>("/settings", { method: "POST", body: json(s) }),
  resetSettings: () => request<AppSettings>("/settings/reset", { method: "POST" }),
  clearHistory: () => request<{ deleted_conversations: number }>("/history", { method: "DELETE" }),
  about: () => request<{ name: string; version: string; provider?: string; data_folder: string; database: string; privacy: string }>("/about"),

  conversations: (q?: string) => request<Conversation[]>(`/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  conversation: (id: string) => request<ConversationDetail>(`/conversations/${id}`),
  renameConversation: (id: string, title: string) => request<Conversation>(`/conversations/${id}`, { method: "PATCH", body: json({ title }) }),
  updateConversation: (id: string, body: Partial<Pick<Conversation, "model" | "context">>) =>
    request<Conversation>(`/conversations/${id}`, { method: "PATCH", body: json(body) }),
  deleteConversation: (id: string) => request<void>(`/conversations/${id}`, { method: "DELETE" }),
  clearConversation: (id: string) => request<void>(`/conversations/${id}/messages`, { method: "DELETE" }),

  upload: async <T>(file: File, purpose: "document" | "dataset" | "image") => {
    const form = new FormData();
    form.append("file", file);
    form.append("purpose", purpose);
    const res = await request<{ purpose: string; item: T }>("/upload", { method: "POST", body: form });
    return res.item;
  },
  documents: () => request<DocumentItem[]>("/documents"),
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, { method: "DELETE" }),
  reindexDocument: (id: string) => request<DocumentItem>(`/documents/${id}/reindex`, { method: "POST" }),

  datasets: () => request<DatasetItem[]>("/datasets"),
  deleteDataset: (id: string) => request<void>(`/datasets/${id}`, { method: "DELETE" }),
  analyze: (dataset_id: string, sheet?: string) => request<DataAnalysis>("/data/analyze", { method: "POST", body: json({ dataset_id, sheet }) }),
  rows: (id: string, offset: number, limit: number) =>
    request<{ total: number; offset: number; columns: string[]; rows: unknown[][] }>(`/data/${id}/rows?offset=${offset}&limit=${limit}`),
  chart: (body: { dataset_id: string; kind: string; x: string; y?: string | null; agg?: string }) =>
    request<ChartData>("/data/chart", { method: "POST", body: json(body) }),

  images: () => request<ImageItem[]>("/images"),
  tools: () => request<ToolSpec[]>("/tools"),

  voiceStatus: () => request<VoiceStatus>("/voice/status"),
  voiceDownload: (model: string) => request<VoiceStatus["download"]>("/voice/download", { method: "POST", body: json({ model, confirm: true }) }),
  transcribe: async (wav: Blob) => {
    const form = new FormData();
    form.append("file", wav, "recording.wav");
    return request<{ text: string; language: string | null; duration: number }>("/voice/transcribe", { method: "POST", body: form });
  },
};

// ------------------------------------------------------------ streaming (Server-Sent Events over fetch)

export type StreamHandlers = {
  onEvent: (event: string, data: any) => void;
};

/**
 * POST a JSON body and read the Server-Sent Events answer.
 * EventSource cannot send POST bodies, so the stream is parsed by hand.
 */
export async function postStream(path: string, body: unknown, handlers: StreamHandlers, signal: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: json(body), signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError({ code: "backend_unavailable", message: CANNOT_REACH }, 0);
  }
  if (!res.ok) throw await parseError(res);
  if (!res.body) throw new ApiError({ code: "stream_error", message: "No response stream." }, 0);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let event = "message";
      const dataLines: string[] = [];
      for (const line of raw.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
      }
      if (!dataLines.length) continue;
      try {
        handlers.onEvent(event, JSON.parse(dataLines.join("\n")));
      } catch {
        /* ignore a malformed event */
      }
    }
  }
}
