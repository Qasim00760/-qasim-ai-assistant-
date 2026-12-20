import { BarChart3, Check, Copy, Database, Sparkles, Table2, Trash2, Wand2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ChartView } from "../components/ChartView";
import { ChatWorkspace } from "../components/ChatWorkspace";
import { Dropzone } from "../components/Dropzone";
import { useCopy } from "../components/Markdown";
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, IconButton, inputClass, Spinner } from "../components/ui";
import { useApp } from "../context/AppContext";
import { ApiError, api } from "../services/api";
import type { ChartData, DataAnalysis, DatasetItem } from "../types";
import { cx, formatBytes, formatNumber } from "../utils/format";

type Tab = "overview" | "preview" | "charts" | "cleaning" | "ask";
const TABS: { id: Tab; label: string; icon: typeof Table2 }[] = [
  { id: "overview", label: "Overview", icon: Database },
  { id: "preview", label: "Preview", icon: Table2 },
  { id: "charts", label: "Charts", icon: BarChart3 },
  { id: "cleaning", label: "Cleaning", icon: Wand2 },
  { id: "ask", label: "Ask AI", icon: Sparkles },
];

export function DataPage() {
  const { id: conversationId } = useParams();
  const navigate = useNavigate();
  const { notify, cloud } = useApp();
  const [datasets, setDatasets] = useState<DatasetItem[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DataAnalysis | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tab, setTab] = useState<Tab>(conversationId ? "ask" : "overview");
  const [deleting, setDeleting] = useState<DatasetItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      const list = await api.datasets();
      setDatasets(list);
      return list;
    } catch {
      setDatasets([]);
      return [];
    }
  }, []);

  useEffect(() => {
    void loadList().then((list) => {
      if (!conversationId && list.length) setCurrent((c) => c ?? list[0].id);
    });
  }, [loadList, conversationId]);

  useEffect(() => {
    if (conversationId) setTab("ask");
  }, [conversationId]);

  useEffect(() => {
    if (!current) {
      setAnalysis(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .analyze(current)
      .then(setAnalysis)
      .catch((e) => setError((e as ApiError).message))
      .finally(() => setLoading(false));
  }, [current]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const ds = await api.upload<DatasetItem>(file, "dataset");
      await loadList();
      setCurrent(ds.id);
      setTab("overview");
      if (conversationId) navigate("/data");
    } catch (e) {
      notify((e as ApiError).message, "error");
    } finally {
      setUploading(false);
    }
  };

  const changeSheet = async (sheet: string) => {
    if (!current) return;
    setLoading(true);
    try {
      setAnalysis(await api.analyze(current, sheet));
      void loadList();
    } catch (e) {
      notify((e as ApiError).message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <BarChart3 className="size-4 text-zinc-400" />
        <h1 className="text-sm font-medium">Data Analyst</h1>
        <div className="ml-auto flex items-center gap-2">
          {datasets && datasets.length > 0 && (
            <select
              value={current ?? ""}
              onChange={(e) => {
                setCurrent(e.target.value);
                if (conversationId) navigate("/data");
              }}
              className="h-8 max-w-[14rem] rounded-lg border border-zinc-200 bg-white px-2 text-[13px] dark:border-zinc-800 dark:bg-zinc-900"
              aria-label="Dataset"
            >
              {!current && <option value="">Choose a dataset</option>}
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.filename}
                </option>
              ))}
            </select>
          )}
          {analysis && (
            <IconButton label="Delete dataset" onClick={() => setDeleting(analysis.dataset)}>
              <Trash2 className="size-4" />
            </IconButton>
          )}
        </div>
      </header>

      {datasets && datasets.length === 0 && !conversationId ? (
        <div className="mx-auto w-full max-w-xl px-4 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">Hello Qasim, how can I help you today?</h2>
          <p className="mb-6 mt-2 text-[15px] text-zinc-500">Upload a CSV or Excel file. pandas analyzes it on your computer, and the AI explains the results in simple language.</p>
          <Dropzone accept=".csv,.xlsx,.xls" label="Upload a dataset" hint={cloud ? "CSV, XLSX or XLS, up to 4 MB" : "CSV, XLSX or XLS, up to 25 MB"} onFile={upload} busy={uploading} />
        </div>
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-zinc-100 px-3 dark:border-zinc-900">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cx(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-[13px] transition",
                  tab === t.id ? "border-zinc-900 font-medium text-zinc-900 dark:border-zinc-100 dark:text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200",
                )}
              >
                <t.icon className="size-3.5" /> {t.label}
              </button>
            ))}
            <div className="ml-auto w-48 shrink-0 py-1.5">
              <label className="flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-200 text-xs text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900">
                {uploading ? <Spinner className="size-3.5" /> : null} Upload another file
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === "ask" ? (
              <ChatWorkspace
                mode="data"
                conversationId={conversationId}
                title={analysis ? `Ask about ${analysis.dataset.filename}` : "Ask about your data"}
                subtitle="Questions are answered from statistics computed with pandas. The AI also writes pandas and SQL code for you."
                icon={Sparkles}
                context={current ? { dataset_id: current } : undefined}
                blockedReason={!current ? "Choose or upload a dataset first." : null}
                onConversationLoaded={(c) => c.context?.dataset_id && setCurrent(c.context.dataset_id)}
                suggestions={[
                  { title: "Explain this dataset", prompt: "Explain what this dataset contains, column by column, in simple language." },
                  { title: "Key insights", prompt: "What are the most important insights and patterns in this data?" },
                  { title: "Cleaning plan with pandas", prompt: "Write pandas code to clean this dataset step by step, with a comment for each step." },
                  { title: "SQL queries", prompt: "Write 5 useful SQL queries for this dataset and explain what each one answers." },
                ]}
              />
            ) : loading || (!analysis && !error) ? (
              <div className="flex h-full items-center justify-center">
                <Spinner className="size-5" />
              </div>
            ) : error ? (
              <EmptyState icon={<Database className="size-5" />} title="Could not analyze this dataset" text={error} />
            ) : analysis ? (
              <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
                {tab === "overview" && <Overview a={analysis} onSheet={changeSheet} />}
                {tab === "preview" && <Preview datasetId={analysis.dataset.id} total={analysis.profile.rows} />}
                {tab === "charts" && <Charts a={analysis} />}
                {tab === "cleaning" && <Cleaning a={analysis} />}
              </div>
            ) : null}
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!deleting}
        title="Delete this dataset?"
        message={<>"{deleting?.filename}" will be deleted{cloud ? "" : " from this computer"}.</>}
        confirmLabel="Delete"
        danger
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api.deleteDataset(deleting.id);
          setDeleting(null);
          const list = await loadList();
          setCurrent(list[0]?.id ?? null);
        }}
      />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "amber" }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={cx("mt-1 text-xl font-semibold tabular-nums", tone === "amber" && "text-amber-600 dark:text-amber-400")}>{value}</div>
    </Card>
  );
}

const KIND_LABEL: Record<string, string> = {
  numeric: "Number",
  categorical: "Category",
  datetime: "Date",
  datetime_text: "Date (as text)",
  numeric_text: "Number (as text)",
  text: "Text",
  identifier: "ID",
  boolean: "Yes / No",
  empty: "Empty",
};

function Overview({ a, onSheet }: { a: DataAnalysis; onSheet: (s: string) => void }) {
  const p = a.profile;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-zinc-500">
        <span className="font-medium text-zinc-800 dark:text-zinc-200">{a.dataset.filename}</span>
        <span>{formatBytes(a.dataset.size_bytes)}</span>
        {a.sheets.length > 1 && (
          <select value={a.dataset.sheet_name ?? ""} onChange={(e) => onSheet(e.target.value)} className="h-7 rounded-md border border-zinc-200 bg-white px-2 text-xs dark:border-zinc-800 dark:bg-zinc-900">
            {a.sheets.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Rows" value={formatNumber(p.rows)} />
        <Stat label="Columns" value={formatNumber(p.columns)} />
        <Stat label="Missing cells" value={formatNumber(p.total_missing)} tone={p.total_missing ? "amber" : undefined} />
        <Stat label="Duplicate rows" value={formatNumber(p.duplicate_rows)} tone={p.duplicate_rows ? "amber" : undefined} />
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/60">
              <tr>
                <th className="px-4 py-2.5 font-medium">Column</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="px-4 py-2.5 font-medium">Missing</th>
                <th className="px-4 py-2.5 font-medium">Unique</th>
                <th className="px-4 py-2.5 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {p.column_profiles.map((c) => (
                <tr key={c.name} className="align-top">
                  <td className="px-4 py-2.5 font-medium">{c.name}</td>
                  <td className="px-4 py-2.5">
                    <Badge tone={c.kind.endsWith("_text") ? "amber" : "neutral"}>{KIND_LABEL[c.kind] ?? c.kind}</Badge>
                    <div className="mt-1 font-mono text-[11px] text-zinc-400">{c.dtype}</div>
                  </td>
                  <td className={cx("px-4 py-2.5 tabular-nums", c.missing > 0 && "text-amber-600 dark:text-amber-400")}>
                    {formatNumber(c.missing)} <span className="text-xs text-zinc-400">({c.missing_pct}%)</span>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{formatNumber(c.unique)}</td>
                  <td className="px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
                    {c.stats ? (
                      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 sm:grid-cols-4">
                        <span>mean {formatNumber(c.stats.mean)}</span>
                        <span>median {formatNumber(c.stats.median)}</span>
                        <span>min {formatNumber(c.stats.min)}</span>
                        <span>max {formatNumber(c.stats.max)}</span>
                      </div>
                    ) : c.top_values ? (
                      <span>{c.top_values.slice(0, 3).map((t) => `${t.value} (${t.count})`).join(", ")}</span>
                    ) : null}
                    {c.date_range && (
                      <div>
                        {c.date_range.min} to {c.date_range.max}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {p.strong_correlations.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Strong correlations</h3>
          <ul className="space-y-1 text-[13px] text-zinc-600 dark:text-zinc-400">
            {p.strong_correlations.map((c) => (
              <li key={`${c.a}-${c.b}`}>
                {c.a} and {c.b}: <span className="font-mono">r = {c.r}</span> ({c.r > 0 ? "move together" : "move in opposite directions"})
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Preview({ datasetId, total }: { datasetId: string; total: number }) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<{ columns: string[]; rows: unknown[][] } | null>(null);
  const limit = 50;
  useEffect(() => {
    api.rows(datasetId, offset, limit).then(setPage);
  }, [datasetId, offset]);
  if (!page) return <Spinner className="mx-auto mt-10 size-5" />;
  return (
    <div>
      <Card className="overflow-hidden">
        <div className="max-h-[65vh] overflow-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 font-medium text-zinc-400">#</th>
                {page.columns.map((c) => (
                  <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {page.rows.map((r, i) => (
                <tr key={i}>
                  <td className="px-3 py-1.5 text-xs text-zinc-400 tabular-nums">{offset + i + 1}</td>
                  {r.map((v, j) => (
                    <td key={j} className={cx("max-w-[16rem] truncate whitespace-nowrap px-3 py-1.5", v === null && "text-zinc-300 italic dark:text-zinc-600")}>
                      {v === null ? "empty" : String(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="mt-3 flex items-center justify-between text-[13px] text-zinc-500">
        <span>
          Rows {formatNumber(offset + 1)} to {formatNumber(Math.min(offset + limit, total))} of {formatNumber(total)}
        </span>
        <div className="flex gap-2">
          <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>
            Previous
          </Button>
          <Button size="sm" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}

function Charts({ a }: { a: DataAnalysis }) {
  const cols = a.profile.column_profiles;
  const numeric = cols.filter((c) => c.kind === "numeric").map((c) => c.name);
  const all = cols.map((c) => c.name);
  const [kind, setKind] = useState<"histogram" | "bar" | "line" | "scatter">(numeric.length ? "histogram" : "bar");
  const [x, setX] = useState(numeric[0] ?? all[0] ?? "");
  const [y, setY] = useState<string>("");
  const [agg, setAgg] = useState("mean");
  const [chart, setChart] = useState<ChartData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const needsY = kind === "line" || kind === "scatter";
  const xOptions = kind === "histogram" || kind === "scatter" ? numeric : all;

  const draw = useCallback(async () => {
    if (!x || (needsY && !y)) return;
    setBusy(true);
    setErr(null);
    try {
      setChart(await api.chart({ dataset_id: a.dataset.id, kind, x, y: y || null, agg }));
    } catch (e) {
      setErr((e as ApiError).message);
      setChart(null);
    } finally {
      setBusy(false);
    }
  }, [a.dataset.id, kind, x, y, agg, needsY]);

  useEffect(() => {
    void draw();
  }, [draw]);

  return (
    <div className="space-y-4">
      <Card className="grid gap-3 p-4 sm:grid-cols-4">
        <Field label="Chart type">
          <select
            className={inputClass}
            value={kind}
            onChange={(e) => {
              const k = e.target.value as typeof kind;
              setKind(k);
              if ((k === "histogram" || k === "scatter") && !numeric.includes(x)) setX(numeric[0] ?? "");
              if (k === "histogram") setY("");
            }}
          >
            <option value="histogram">Histogram (distribution)</option>
            <option value="bar">Bar (counts or totals by group)</option>
            <option value="line">Line (trend)</option>
            <option value="scatter">Scatter (relationship)</option>
          </select>
        </Field>
        <Field label={kind === "histogram" ? "Column" : "X axis"}>
          <select className={inputClass} value={x} onChange={(e) => setX(e.target.value)}>
            {xOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        {kind !== "histogram" && (
          <Field label={kind === "bar" ? "Value (optional)" : "Y axis"}>
            <select className={inputClass} value={y} onChange={(e) => setY(e.target.value)}>
              <option value="">{kind === "bar" ? "Count rows" : "Choose a column"}</option>
              {numeric.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        )}
        {(kind === "bar" || kind === "line") && y && (
          <Field label="Combine values with">
            <select className={inputClass} value={agg} onChange={(e) => setAgg(e.target.value)}>
              {["mean", "sum", "count", "median", "min", "max"].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
        )}
      </Card>
      <Card className="p-4">
        {busy ? (
          <div className="flex h-80 items-center justify-center">
            <Spinner className="size-5" />
          </div>
        ) : err ? (
          <p className="py-16 text-center text-[13px] text-zinc-500">{err}</p>
        ) : needsY && !y ? (
          <p className="py-16 text-center text-[13px] text-zinc-500">Choose a Y axis column to draw this chart.</p>
        ) : chart && chart.data.length ? (
          <>
            <p className="mb-2 text-xs text-zinc-500">
              {chart.y_label} by {chart.x_label}
            </p>
            <ChartView chart={chart} />
          </>
        ) : (
          <p className="py-16 text-center text-[13px] text-zinc-500">No data to show for this selection.</p>
        )}
      </Card>
    </div>
  );
}

function CodeRow({ code }: { code: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="relative mt-2 rounded-lg bg-zinc-50 dark:bg-zinc-950">
      <pre className="overflow-x-auto p-3 pr-10 font-mono text-xs leading-5">{code}</pre>
      <IconButton label={copied ? "Copied" : "Copy code"} className="absolute right-1 top-1" onClick={() => copy(code)}>
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </IconButton>
    </div>
  );
}

function Cleaning({ a }: { a: DataAnalysis }) {
  if (!a.suggestions.length) {
    return <EmptyState icon={<Check className="size-5" />} title="This dataset looks clean" text="No missing values, duplicates, text-stored numbers or other common problems were found." />;
  }
  const loadCode =
    a.dataset.file_type === "csv" ? `import pandas as pd\n\ndf = pd.read_csv(${JSON.stringify(a.dataset.filename)})` : `import pandas as pd\n\ndf = pd.read_excel(${JSON.stringify(a.dataset.filename)})`;
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-zinc-500">These suggestions come from checks run with pandas. Nothing is changed in your file; copy the code to apply a step in your own notebook or script.</p>
      <Card className="p-4">
        <div className="text-sm font-medium">Load the file</div>
        <CodeRow code={loadCode} />
      </Card>
      {a.suggestions.map((s, i) => (
        <Card key={i} className="p-4">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-medium">{s.issue}</span>
            <span className="text-[13px] text-zinc-500">{s.action}</span>
          </div>
          <CodeRow code={s.code} />
        </Card>
      ))}
    </div>
  );
}
