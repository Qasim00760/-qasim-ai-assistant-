import { ArrowUp, ImagePlus, Loader2, Paperclip, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../utils/format";
import { IconButton } from "./ui";

export interface Attachment {
  id: string;
  name: string;
  kind: "image" | "document";
  previewUrl?: string;
}

export function Composer({
  onSend,
  onStop,
  streaming,
  disabled,
  placeholder,
  attachments = [],
  onRemoveAttachment,
  onPickFile,
  onPickImage,
  uploading,
  fileAccept,
  footer,
  initialText,
}: {
  onSend: (text: string) => Promise<boolean | void> | void;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  attachments?: Attachment[];
  onRemoveAttachment?: (id: string) => void;
  onPickFile?: (file: File) => void;
  onPickImage?: (file: File) => void;
  uploading?: boolean;
  fileAccept?: string;
  footer?: ReactNode;
  initialText?: { text: string; nonce: number };
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialText) {
      setText(initialText.text);
      ref.current?.focus();
    }
  }, [initialText]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const canSend = !streaming && !disabled && !uploading && (text.trim().length > 0 || attachments.some((a) => a.kind === "image"));

  const submit = async () => {
    if (!canSend) return;
    const value = text;
    setText("");
    const notSent = await onSend(value.trim());
    if (notSent) setText(value); // keep the text if the message could not be sent
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm transition focus-within:border-zinc-300 focus-within:shadow-md dark:border-zinc-800 dark:bg-zinc-900 dark:focus-within:border-zinc-700">
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {attachments.map((a) => (
              <div key={a.id} className="group relative flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 py-1 pl-1 pr-2 text-xs dark:border-zinc-700 dark:bg-zinc-800">
                {a.previewUrl ? (
                  <img src={a.previewUrl} alt="" className="size-8 rounded-md object-cover" />
                ) : (
                  <span className="flex size-8 items-center justify-center rounded-md bg-white text-[10px] font-semibold uppercase text-zinc-500 dark:bg-zinc-900">
                    {a.name.split(".").pop()}
                  </span>
                )}
                <span className="max-w-[10rem] truncate">{a.name}</span>
                {onRemoveAttachment && (
                  <button type="button" onClick={() => onRemoveAttachment(a.id)} className="rounded p-0.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100" aria-label={`Remove ${a.name}`}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={placeholder || "Message Qasim AI"}
          disabled={disabled}
          className="block max-h-60 w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-6 outline-none placeholder:text-zinc-400 disabled:opacity-60"
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          {onPickFile && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept={fileAccept}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onPickFile(f);
                  e.target.value = "";
                }}
              />
              <IconButton label="Attach a file" onClick={() => fileRef.current?.click()} disabled={uploading || streaming}>
                <Paperclip className="size-4" />
              </IconButton>
            </>
          )}
          {onPickImage && (
            <>
              <input
                ref={imageRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onPickImage(f);
                  e.target.value = "";
                }}
              />
              <IconButton label="Attach an image" onClick={() => imageRef.current?.click()} disabled={uploading || streaming}>
                <ImagePlus className="size-4" />
              </IconButton>
            </>
          )}
          {uploading && (
            <span className="ml-1 inline-flex items-center gap-1.5 text-xs text-zinc-500">
              <Loader2 className="size-3.5 animate-spin" /> Uploading
            </span>
          )}
          <div className="flex-1" />
          {streaming ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex size-8 items-center justify-center rounded-full bg-zinc-900 text-white transition hover:bg-zinc-700 dark:bg-white dark:text-zinc-900"
              aria-label="Stop generating"
              title="Stop generating"
            >
              <Square className="size-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!canSend}
              className={cx(
                "inline-flex size-8 items-center justify-center rounded-full transition",
                canSend ? "bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900" : "bg-zinc-200 text-zinc-400 dark:bg-zinc-800 dark:text-zinc-600",
              )}
              aria-label="Send message"
              title="Send (Enter)"
            >
              <ArrowUp className="size-4" />
            </button>
          )}
        </div>
      </div>
      {footer ?? (
        <p className="mt-2 text-center text-[11px] text-zinc-400">Runs locally with Ollama. Answers can be wrong, so check important facts.</p>
      )}
    </div>
  );
}
