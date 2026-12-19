import { ChevronDown, Cpu } from "lucide-react";
import { useApp } from "../context/AppContext";
import type { Mode } from "../types";

const ROLE: Record<Mode, "general" | "coding" | "vision"> = {
  general: "general",
  coding: "coding",
  data: "general",
  documents: "general",
  image: "vision",
  english: "general",
};

export function ModelSelector({ mode, value, onChange }: { mode: Mode; value: string | null; onChange: (model: string | null) => void }) {
  const { models } = useApp();
  const role = ROLE[mode];
  const assigned = models?.assignments?.[role];
  const options = (models?.models || []).filter((m) => (role === "vision" ? m.capabilities.vision : m.capabilities.chat));
  const defaultLabel = assigned?.model ? `Default: ${assigned.model}${assigned.installed ? "" : " (not installed)"}` : "Default model";

  return (
    <label className="relative inline-flex items-center" title="Model used for this chat">
      <Cpu className="pointer-events-none absolute left-2.5 size-3.5 text-zinc-400" />
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="h-8 max-w-[15rem] appearance-none truncate rounded-lg border border-zinc-200 bg-white pl-7 pr-7 text-[13px] text-zinc-700 outline-none transition hover:border-zinc-300 focus:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
      >
        <option value="">{defaultLabel}</option>
        {options.map((m) => (
          <option key={m.name} value={m.name}>
            {m.name}
            {m.parameter_size ? ` (${m.parameter_size})` : ""}
          </option>
        ))}
        {value && !options.some((o) => o.name === value) && <option value={value}>{value} (not installed)</option>}
      </select>
      <ChevronDown className="pointer-events-none absolute right-2 size-3.5 text-zinc-400" />
    </label>
  );
}
