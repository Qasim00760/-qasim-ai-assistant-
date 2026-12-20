import {
  BarChart3,
  Code2,
  FileText,
  History,
  ImageIcon,
  Languages,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { api } from "../services/api";
import type { Conversation } from "../types";
import { cx, groupByDate, MODE_PATHS } from "../utils/format";
import { Brand } from "./Brand";
import { ConfirmDialog, IconButton } from "./ui";

export const NAV = [
  { to: "/chat", label: "General Assistant", icon: MessageSquare, mode: "general" },
  { to: "/coding", label: "Coding Assistant", icon: Code2, mode: "coding" },
  { to: "/data", label: "Data Analyst", icon: BarChart3, mode: "data" },
  { to: "/documents", label: "PDF Assistant", icon: FileText, mode: "documents" },
  { to: "/image", label: "Image Assistant", icon: ImageIcon, mode: "image" },
  { to: "/english", label: "English Learning", icon: Languages, mode: "english" },
  { to: "/tools", label: "AI Tools", icon: Wrench },
] as const;

export const MODE_ICONS: Record<string, typeof MessageSquare> = Object.fromEntries(NAV.filter((n) => "mode" in n).map((n) => [(n as { mode: string }).mode, n.icon]));

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { conversations, refreshConversations, theme, toggleTheme, health, backendUp, notify, cloud } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [filter, setFilter] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [deleting, setDeleting] = useState<Conversation | null>(null);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? conversations.filter((c) => c.title.toLowerCase().includes(f)) : conversations;
  }, [conversations, filter]);
  const groups = groupByDate(shown);

  const currentBase = NAV.find((n) => location.pathname.startsWith(n.to) && "mode" in n);
  const newChat = () => {
    navigate(currentBase ? currentBase.to : "/chat");
    onNavigate?.();
  };

  const saveRename = async (id: string) => {
    const title = renameText.trim();
    setRenaming(null);
    if (!title) return;
    try {
      await api.renameConversation(id, title);
      await refreshConversations();
    } catch {
      notify("Could not rename the chat.", "error");
    }
  };

  const ollamaOk = health?.ollama.connected;
  return (
    <aside className="flex h-full w-72 flex-col border-r border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/40">
      <div className="flex h-14 items-center justify-between px-4">
        <Brand />
      </div>
      <div className="px-3">
        <button
          type="button"
          onClick={newChat}
          className="flex h-9 w-full items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm font-medium shadow-xs transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
        >
          <Plus className="size-4" /> New Chat
          <kbd className="ml-auto hidden font-sans text-[11px] text-zinc-400 sm:inline">Ctrl Shift O</kbd>
        </button>
      </div>

      <nav className="mt-3 space-y-0.5 px-3">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cx(
                "flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition",
                isActive ? "bg-zinc-200/70 font-medium text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" : "text-zinc-600 hover:bg-zinc-200/40 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100",
              )
            }
          >
            <item.icon className="size-4" />
            {item.label}
          </NavLink>
        ))}
      </nav>

      <div className="mt-4 flex items-center justify-between px-5">
        <NavLink to="/history" onClick={onNavigate} className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
          <History className="size-3.5" /> Chat History
        </NavLink>
      </div>
      <div className="relative mx-3 mt-2">
        <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-zinc-400" />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter chats"
          className="h-7.5 w-full rounded-lg bg-zinc-200/50 pl-8 pr-2 text-[13px] outline-none placeholder:text-zinc-400 focus:bg-white focus:ring-1 focus:ring-zinc-300 dark:bg-zinc-800/60 dark:focus:bg-zinc-900 dark:focus:ring-zinc-700"
        />
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {conversations.length === 0 && <p className="px-2 py-4 text-[13px] text-zinc-400">Your chats will appear here.</p>}
        {groups.map((g) => (
          <div key={g.label} className="mt-3 first:mt-1">
            <div className="px-2 pb-1 text-[11px] font-medium text-zinc-400">{g.label}</div>
            {g.items.map((c) => {
              const href = `${MODE_PATHS[c.mode] ?? "/chat"}/${c.id}`;
              const active = location.pathname === href;
              const Icon = MODE_ICONS[c.mode] ?? MessageSquare;
              return (
                <div key={c.id} className="group relative">
                  {renaming === c.id ? (
                    <input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={() => saveRename(c.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void saveRename(c.id);
                        if (e.key === "Escape") setRenaming(null);
                      }}
                      className="h-8 w-full rounded-lg border border-zinc-300 bg-white px-2 text-[13px] outline-none dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  ) : (
                    <NavLink
                      to={href}
                      onClick={onNavigate}
                      className={cx(
                        "flex h-8 items-center gap-2 rounded-lg pl-2 pr-8 text-[13px] transition",
                        active ? "bg-zinc-200/70 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100" : "text-zinc-600 hover:bg-zinc-200/40 dark:text-zinc-400 dark:hover:bg-zinc-800/60",
                      )}
                      title={c.title}
                    >
                      <Icon className="size-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate">{c.title}</span>
                    </NavLink>
                  )}
                  {renaming !== c.id && (
                    <button
                      type="button"
                      onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}
                      className={cx(
                        "absolute right-1 top-1 inline-flex size-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-300/50 hover:text-zinc-800 dark:hover:bg-zinc-700 dark:hover:text-zinc-100",
                        menuFor === c.id ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                      )}
                      aria-label="Chat options"
                    >
                      <MoreHorizontal className="size-4" />
                    </button>
                  )}
                  {menuFor === c.id && (
                    <RowMenu
                      onClose={() => setMenuFor(null)}
                      onRename={() => {
                        setRenameText(c.title);
                        setRenaming(c.id);
                        setMenuFor(null);
                      }}
                      onDelete={() => {
                        setDeleting(c);
                        setMenuFor(null);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="border-t border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
        <div className="flex items-center gap-1">
          <NavLink
            to="/settings"
            onClick={onNavigate}
            className={({ isActive }) =>
              cx("flex h-8 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition", isActive ? "bg-zinc-200/70 font-medium dark:bg-zinc-800" : "text-zinc-600 hover:bg-zinc-200/40 dark:text-zinc-400 dark:hover:bg-zinc-800/60")
            }
          >
            <Settings className="size-4" /> Settings
          </NavLink>
          <IconButton label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={toggleTheme}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </IconButton>
        </div>
        <div className="mt-1.5 flex items-center gap-2 px-2.5 text-[11px] text-zinc-500">
          <span className={cx("size-1.5 rounded-full", backendUp === false ? "bg-red-500" : ollamaOk ? "bg-emerald-500" : health ? "bg-amber-500" : "bg-zinc-400")} />
          {backendUp === false ? (cloud ? "Server offline" : "Backend offline") : cloud ? (ollamaOk ? "Groq connected" : "Groq not reachable") : ollamaOk ? `Ollama connected${health?.ollama.version ? ` (v${health.ollama.version})` : ""}` : health ? "Ollama not running" : "Connecting"}
        </div>
      </div>

      <ConfirmDialog
        open={!!deleting}
        title="Delete this chat?"
        message={<>The chat "{deleting?.title}" and all its messages will be deleted{cloud ? "" : " from this computer"}. This cannot be undone.</>}
        confirmLabel="Delete"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          const id = deleting.id;
          setDeleting(null);
          try {
            await api.deleteConversation(id);
            await refreshConversations();
            if (location.pathname.endsWith(id)) navigate(MODE_PATHS[deleting.mode] ?? "/chat");
          } catch {
            notify("Could not delete the chat.", "error");
          }
        }}
      />
    </aside>
  );
}

function RowMenu({ onClose, onRename, onDelete }: { onClose: () => void; onRename: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);
  return (
    <div ref={ref} className="absolute right-1 top-8 z-20 w-36 animate-fade-in rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
      <button type="button" onClick={onRename} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] hover:bg-zinc-100 dark:hover:bg-zinc-800">
        <Pencil className="size-3.5" /> Rename
      </button>
      <button type="button" onClick={onDelete} className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">
        <Trash2 className="size-3.5" /> Delete
      </button>
    </div>
  );
}
