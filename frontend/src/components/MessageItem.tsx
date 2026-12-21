import { Check, ChevronDown, Copy, ExternalLink, FileText, Globe, RotateCcw, Square, Volume2 } from "lucide-react";
import { speechSupported, useSpeech } from "../hooks/useSpeech";
import { memo, useState } from "react";
import type { Message } from "../types";
import { cx } from "../utils/format";
import { BrandMark } from "./Brand";
import { Markdown, useCopy } from "./Markdown";
import { Badge, IconButton } from "./ui";

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Sources({ sources }: { sources: Message["sources"] }) {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
      >
        <FileText className="size-3.5" />
        {sources.length} source{sources.length > 1 ? "s" : ""}
        <ChevronDown className={cx("size-3.5 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-2 grid gap-2">
          {sources.map((s) => (
            <div key={s.type === "web" ? `web-${s.ref}` : `${s.document_id}-${s.chunk_index}`} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-1 flex items-center gap-2 font-medium text-zinc-700 dark:text-zinc-300">
                <span className="rounded bg-zinc-200 px-1.5 font-mono text-[10px] dark:bg-zinc-800">[{s.ref}]</span>
                {s.type === "web" && s.url ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-w-0 items-center gap-1 hover:underline">
                    <Globe className="size-3 shrink-0 text-zinc-400" />
                    <span className="truncate">{s.title || hostOf(s.url)}</span>
                    <span className="shrink-0 font-normal text-zinc-400">{hostOf(s.url)}</span>
                    <ExternalLink className="size-3 shrink-0 text-zinc-400" />
                  </a>
                ) : (
                  <>
                    <span className="truncate">{s.filename}</span>
                    {s.page ? <span className="text-zinc-500">page {s.page}</span> : null}
                  </>
                )}
              </div>
              <p className="line-clamp-4 leading-5 text-zinc-600 dark:text-zinc-400">{s.excerpt}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageItemBase({ message, isLast, canRegenerate, onRegenerate }: { message: Message; isLast: boolean; canRegenerate: boolean; onRegenerate: () => void }) {
  const { copied, copy } = useCopy();
  const { speakingId, toggle } = useSpeech();
  const speaking = speakingId === message.id;

  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] space-y-2">
          {message.image_ids?.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {message.image_ids.map((id) => (
                <img key={id} src={`/api/images/${id}/file`} alt="Uploaded" className="max-h-56 rounded-xl border border-zinc-200 object-cover dark:border-zinc-800" />
              ))}
            </div>
          )}
          <div className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-zinc-100 px-4 py-2.5 text-[15px] leading-7 dark:bg-zinc-800">{message.content}</div>
        </div>
      </div>
    );
  }

  const streaming = message.status === "streaming";
  return (
    <div className="group flex gap-3">
      <BrandMark className="mt-1 size-6 shrink-0" />
      <div className="min-w-0 flex-1">
        {streaming && !message.content ? (
          <div className="flex h-7 items-center gap-1" aria-label="Thinking">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-1.5 animate-bounce rounded-full bg-zinc-400" style={{ animationDelay: `${i * 120}ms` }} />
            ))}
            <span className="ml-2 text-xs text-zinc-500">Thinking. The first answer can take a while on CPU while the model loads.</span>
          </div>
        ) : (
          <div className={cx(streaming && "streaming-caret")}>
            <Markdown content={message.content} />
          </div>
        )}
        <Sources sources={message.sources} />
        {!streaming && (
          <div className={cx("mt-2 flex items-center gap-1", !isLast && "opacity-0 transition group-hover:opacity-100")}>
            <IconButton label={copied ? "Copied" : "Copy answer"} onClick={() => copy(message.content)}>
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            </IconButton>
            {speechSupported && (
              <IconButton label={speaking ? "Stop reading" : "Read aloud"} onClick={() => toggle(message.id, message.content)}>
                {speaking ? <Square className="size-3.5 fill-current" /> : <Volume2 className="size-4" />}
              </IconButton>
            )}
            {isLast && canRegenerate && (
              <IconButton label="Regenerate answer" onClick={onRegenerate}>
                <RotateCcw className="size-4" />
              </IconButton>
            )}
            {message.model && <span className="ml-1 text-[11px] text-zinc-400">{message.model}</span>}
            {message.status === "stopped" && (
              <span className="ml-1">
                <Badge tone="amber">Stopped</Badge>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const MessageItem = memo(MessageItemBase);
