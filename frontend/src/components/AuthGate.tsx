import { Lock } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, AUTH_EVENT } from "../services/api";
import { BrandMark } from "./Brand";
import { Button, Spinner } from "./ui";

type State = "checking" | "login" | "ready" | "offline";

/** On the live site, asks for the site password before anything else loads. On a laptop it shows the app at once. */
export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");

  const check = useCallback(async () => {
    try {
      const s = await api.authStatus();
      setState(s.required && !s.authenticated ? "login" : "ready");
    } catch {
      setState("offline");
    }
  }, []);

  useEffect(() => {
    check();
    const onExpired = () => setState("login");
    window.addEventListener(AUTH_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EVENT, onExpired);
  }, [check]);

  if (state === "ready") return <>{children}</>;
  if (state === "checking")
    return (
      <div className="flex h-dvh items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  if (state === "offline")
    return (
      <Centered>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Cannot reach the server right now.</p>
        <Button className="mt-4 w-full" onClick={() => { setState("checking"); check(); }}>
          Try again
        </Button>
      </Centered>
    );
  return <LoginForm onDone={() => setState("ready")} />;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-50 px-4 dark:bg-zinc-950">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-7 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-6 flex items-center gap-3">
          <BrandMark className="size-9" />
          <div className="leading-tight">
            <div className="text-sm font-bold tracking-[0.14em]">QASIM AI</div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Personal workspace</div>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function LoginForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not log in.");
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Centered>
      <form onSubmit={submit}>
        <label htmlFor="site-password" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
          <Lock className="size-3.5" /> Password
        </label>
        <input
          id="site-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="h-10 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-950 dark:focus:border-zinc-500"
        />
        {error && <p className="mt-2 text-[13px] text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <Button type="submit" variant="primary" className="mt-4 w-full" loading={busy} disabled={!password}>
          Log in
        </Button>
      </form>
    </Centered>
  );
}
