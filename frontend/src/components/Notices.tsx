import { AlertTriangle, PlugZap, RefreshCw, WifiOff } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { ApiError } from "../services/api";
import { Button, CopyCommand } from "./ui";

/** Shown at the top of every page when the backend or Ollama is not reachable. */
export function ConnectionBanner() {
  const { backendUp, health, refreshModels, cloud } = useApp();
  if (backendUp === false && !isLocalPage()) {
    return (
      <div className="flex items-start gap-3 border-b border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
        <WifiOff className="mt-0.5 size-4 shrink-0" />
        <span>The server is not answering right now. The page reconnects by itself.</span>
      </div>
    );
  }
  if (backendUp === false) {
    return (
      <div className="flex items-start gap-3 border-b border-red-200 bg-red-50 px-4 py-2.5 text-[13px] text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
        <WifiOff className="mt-0.5 size-4 shrink-0" />
        <span>
          The backend is not running. Open PowerShell in the project folder and run <CopyCommand command=".\scripts\start.ps1" />
        </span>
      </div>
    );
  }
  if (health && cloud && !health.ollama.connected) {
    return (
      <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
        <PlugZap className="size-4 shrink-0" />
        <span className="flex-1">Groq is not reachable: {health.ollama.error || "unknown error"}</span>
        <Button size="sm" variant="secondary" onClick={() => refreshModels(true)}>
          <RefreshCw className="size-3.5" /> Check again
        </Button>
      </div>
    );
  }
  if (health?.warnings?.length) {
    return (
      <div className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <div className="space-y-1">
          {health.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      </div>
    );
  }
  if (health && !health.ollama.connected) {
    return (
      <div className="flex flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
        <PlugZap className="size-4 shrink-0" />
        <span className="flex-1">
          Ollama is not running at {health.ollama.url}. Open the Ollama app from the Start menu (or run <CopyCommand command="ollama serve" />). The page reconnects by itself.
        </span>
        <Button size="sm" variant="secondary" onClick={() => refreshModels(true)}>
          <RefreshCw className="size-3.5" /> Check again
        </Button>
      </div>
    );
  }
  return null;
}

function isLocalPage(): boolean {
  return ["localhost", "127.0.0.1"].includes(window.location.hostname);
}

/** Turns a backend error into a helpful message with the right next step. */
export function ErrorNotice({
  error,
  onUseModel,
  onDismiss,
}: {
  error: ApiError;
  onUseModel?: (model: string) => void;
  onDismiss?: () => void;
}) {
  const { cloud } = useApp();
  const install = error.details?.install_command;
  const alt = error.details?.alternative;
  return (
    <div className="animate-fade-in rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-medium">{titleFor(error.code, cloud)}</p>
          <p className="text-amber-900/90 dark:text-amber-200/90">{error.message}</p>
          {install && (
            <p>
              Install it: open PowerShell and run <CopyCommand command={install} />, then press Refresh models in Settings.
            </p>
          )}
          {error.details?.alternative_command && (
            <p>
              Better quality but slower: <CopyCommand command={error.details.alternative_command} />
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {alt && onUseModel && (
              <Button size="sm" variant="primary" onClick={() => onUseModel(alt)}>
                Use {alt} for this chat
              </Button>
            )}
            {onDismiss && (
              <Button size="sm" variant="ghost" onClick={onDismiss}>
                Dismiss
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function titleFor(code: string, cloud: boolean): string {
  switch (code) {
    case "model_missing":
      return cloud ? "Model not available" : "Model not installed";
    case "rate_limited":
      return "Free limit reached for now";
    case "provider_auth":
    case "provider_not_configured":
      return "Groq is not set up";
    case "provider_unavailable":
    case "provider_timeout":
      return "Groq is not answering";
    case "too_long":
      return "Too long for the model";
    case "file_too_large":
      return "File too large";
    case "vision_unavailable":
      return "Image analysis needs a vision model";
    case "ollama_unavailable":
      return "Ollama is not running";
    case "backend_unavailable":
      return "Backend not reachable";
    case "out_of_memory":
      return "Not enough memory";
    case "ollama_timeout":
      return "The model took too long";
    case "voice_model_missing":
      return "Voice model not downloaded";
    case "voice_unavailable":
      return "Voice input is not available";
    case "microphone":
      return "Microphone problem";
    case "too_short":
      return "Recording too short";
    case "no_documents":
      return "No documents to search";
    case "no_dataset":
      return "No dataset selected";
    default:
      return "Something went wrong";
  }
}
