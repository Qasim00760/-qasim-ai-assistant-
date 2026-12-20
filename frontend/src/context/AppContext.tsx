import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../services/api";
import type { Conversation, Health, ModelsResponse, VoiceStatus } from "../types";

type Theme = "light" | "dark";
export type Toast = { id: number; kind: "success" | "error" | "info"; text: string };

interface AppState {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (t: Theme) => void;
  health: Health | null;
  backendUp: boolean | null;
  /** true on the live site (Groq), false on the laptop (Ollama) */
  cloud: boolean;
  models: ModelsResponse | null;
  refreshModels: (hard?: boolean) => Promise<void>;
  modelsLoading: boolean;
  conversations: Conversation[];
  refreshConversations: () => Promise<void>;
  voice: VoiceStatus | null;
  refreshVoice: () => Promise<VoiceStatus | null>;
  toasts: Toast[];
  notify: (text: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => (document.documentElement.classList.contains("dark") ? "dark" : "light"));
  const [health, setHealth] = useState<Health | null>(null);
  const [backendUp, setBackendUp] = useState<boolean | null>(null);
  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [voice, setVoice] = useState<VoiceStatus | null>(null);

  const refreshVoice = useCallback(async () => {
    try {
      const v = await api.voiceStatus();
      setVoice(v);
      return v;
    } catch {
      return null;
    }
  }, []);
  const toastId = useRef(0);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    document.documentElement.classList.toggle("dark", t === "dark");
    localStorage.setItem("qasim-theme", t);
  }, []);
  const toggleTheme = useCallback(() => setTheme(theme === "dark" ? "light" : "dark"), [theme, setTheme]);

  const notify = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const refreshModels = useCallback(async (hard = false) => {
    setModelsLoading(true);
    try {
      setModels(await api.models(hard));
      setBackendUp(true);
    } catch {
      setBackendUp(false);
    } finally {
      setModelsLoading(false);
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await api.conversations());
    } catch {
      /* backend down: the status banner explains it */
    }
  }, []);

  const checkHealth = useCallback(async () => {
    try {
      const h = await api.health();
      setHealth((prev) => {
        // When Ollama comes back online, reload the model list
        if (prev && !prev.ollama.connected && h.ollama.connected) void refreshModels(true);
        return h;
      });
      setBackendUp(true);
    } catch {
      setBackendUp(false);
      setHealth(null);
    }
  }, [refreshModels]);

  useEffect(() => {
    void checkHealth();
    void refreshModels();
    void refreshConversations();
    void refreshVoice();
    const timer = setInterval(checkHealth, 15000);
    return () => clearInterval(timer);
  }, [checkHealth, refreshModels, refreshConversations, refreshVoice]);

  const value = useMemo<AppState>(
    () => ({
      theme,
      toggleTheme,
      setTheme,
      health,
      backendUp,
      cloud: health?.provider === "groq",
      models,
      refreshModels,
      modelsLoading,
      conversations,
      refreshConversations,
      voice,
      refreshVoice,
      toasts,
      notify,
      dismissToast,
    }),
    [theme, toggleTheme, setTheme, health, backendUp, models, refreshModels, modelsLoading, conversations, refreshConversations, voice, refreshVoice, toasts, notify, dismissToast],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
