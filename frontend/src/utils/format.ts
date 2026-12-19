export function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatNumber(v: unknown): string {
  if (v === null || v === undefined) return "-";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return v.toLocaleString();
    return Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : v.toLocaleString(undefined, { maximumFractionDigits: 4 });
  }
  return String(v);
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = (Date.now() - then) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}

export function groupByDate<T extends { updated_at: string }>(items: T[]): { label: string; items: T[] }[] {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups: Record<string, T[]> = { Today: [], Yesterday: [], "Previous 7 days": [], Older: [] };
  for (const item of items) {
    const t = new Date(item.updated_at).getTime();
    if (t >= startToday) groups.Today.push(item);
    else if (t >= startToday - 86400000) groups.Yesterday.push(item);
    else if (t >= startToday - 7 * 86400000) groups["Previous 7 days"].push(item);
    else groups.Older.push(item);
  }
  return Object.entries(groups)
    .filter(([, v]) => v.length)
    .map(([label, items]) => ({ label, items }));
}

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

export const MODE_LABELS: Record<string, string> = {
  general: "General Assistant",
  coding: "Coding Assistant",
  data: "Data Analyst",
  documents: "PDF Assistant",
  image: "Image Assistant",
  english: "English Learning",
};

export const MODE_PATHS: Record<string, string> = {
  general: "/chat",
  coding: "/coding",
  data: "/data",
  documents: "/documents",
  image: "/image",
  english: "/english",
};
