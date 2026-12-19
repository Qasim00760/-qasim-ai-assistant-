import { CheckCircle2, Info, Menu, X, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { BrandMark } from "../components/Brand";
import { ConnectionBanner } from "../components/Notices";
import { Sidebar } from "../components/Sidebar";
import { IconButton } from "../components/ui";
import { useApp } from "../context/AppContext";
import { cx } from "../utils/format";

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { toasts, dismissToast } = useApp();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  // Ctrl+Shift+O starts a new general chat
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        navigate("/chat");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <div className="flex h-full">
      <div className="hidden md:block">
        <Sidebar />
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-zinc-950/40" onClick={() => setMobileOpen(false)} />
          <div className="absolute inset-y-0 left-0 animate-fade-in bg-white shadow-xl dark:bg-zinc-950">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </div>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 items-center gap-2 border-b border-zinc-100 px-3 md:hidden dark:border-zinc-900">
          <IconButton label="Open menu" onClick={() => setMobileOpen(true)}>
            <Menu className="size-5" />
          </IconButton>
          <BrandMark className="size-6" />
          <span className="text-[13px] font-bold tracking-[0.14em]">QASIM AI</span>
        </div>
        <ConnectionBanner />
        <div className="min-h-0 flex-1">
          <Outlet />
        </div>
      </main>

      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pointer-events-auto flex animate-fade-in items-start gap-2.5 rounded-xl border bg-white p-3 text-[13px] shadow-lg dark:bg-zinc-900",
              t.kind === "error" ? "border-red-200 dark:border-red-900" : "border-zinc-200 dark:border-zinc-800",
            )}
          >
            {t.kind === "success" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" /> : t.kind === "error" ? <XCircle className="mt-0.5 size-4 shrink-0 text-red-500" /> : <Info className="mt-0.5 size-4 shrink-0 text-zinc-400" />}
            <span className="flex-1">{t.text}</span>
            <button type="button" onClick={() => dismissToast(t.id)} className="text-zinc-400 hover:text-zinc-700" aria-label="Dismiss">
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
