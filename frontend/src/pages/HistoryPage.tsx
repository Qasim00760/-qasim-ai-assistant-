import { History, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { MODE_ICONS } from "../components/Sidebar";
import { Badge, ConfirmDialog, EmptyState, IconButton, Spinner } from "../components/ui";
import { useApp } from "../context/AppContext";
import { api } from "../services/api";
import type { Conversation } from "../types";
import { MODE_LABELS, MODE_PATHS, relativeTime } from "../utils/format";

export function HistoryPage() {
  const { refreshConversations } = useApp();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [deleting, setDeleting] = useState<Conversation | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api.conversations(q.trim() || undefined).then(setItems).catch(() => setItems([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <History className="size-4 text-zinc-400" />
        <h1 className="text-sm font-medium">Chat History</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-zinc-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search titles and messages"
              className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900"
            />
          </div>
          <div className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-900">
            {items === null && <Spinner className="mx-auto mt-8 size-5" />}
            {items?.length === 0 && <EmptyState icon={<History className="size-5" />} title={q ? "No matches" : "No chats yet"} text={q ? "Try other words." : "Your conversations are saved here automatically."} />}
            {items?.map((c) => {
              const Icon = MODE_ICONS[c.mode];
              return (
                <div key={c.id} className="group flex items-start gap-3 py-3">
                  <Link to={`${MODE_PATHS[c.mode] ?? "/chat"}/${c.id}`} className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500 dark:bg-zinc-800">{Icon && <Icon className="size-4" />}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium group-hover:underline">{c.title}</span>
                      {c.snippet && <span className="mt-0.5 block line-clamp-2 text-[13px] text-zinc-500">{c.snippet}</span>}
                      <span className="mt-1 flex items-center gap-2 text-xs text-zinc-400">
                        <Badge>{MODE_LABELS[c.mode] ?? c.mode}</Badge>
                        {relativeTime(c.updated_at)}
                      </span>
                    </span>
                  </Link>
                  <IconButton label="Delete chat" onClick={() => setDeleting(c)} className="opacity-0 group-hover:opacity-100">
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={!!deleting}
        title="Delete this chat?"
        message={<>"{deleting?.title}" and all its messages will be deleted.</>}
        confirmLabel="Delete"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api.deleteConversation(deleting.id);
          setItems((cur) => cur?.filter((x) => x.id !== deleting.id) ?? null);
          setDeleting(null);
          void refreshConversations();
        }}
      />
    </div>
  );
}
