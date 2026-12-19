import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { cx } from "../utils/format";
import { Spinner } from "./ui";

export function Dropzone({ accept, label, hint, onFile, busy, compact }: { accept: string; label: string; hint: string; onFile: (f: File) => void; busy?: boolean; compact?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => !busy && ref.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && ref.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !busy) onFile(f);
      }}
      className={cx(
        "flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed text-center transition",
        compact ? "px-3 py-4" : "px-4 py-8",
        over ? "border-zinc-500 bg-zinc-50 dark:bg-zinc-900" : "border-zinc-300 hover:border-zinc-400 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900",
      )}
    >
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      {busy ? <Spinner className="size-5" /> : <Upload className="size-5 text-zinc-400" />}
      <p className="mt-2 text-[13px] font-medium">{busy ? "Uploading" : label}</p>
      <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>
    </div>
  );
}
