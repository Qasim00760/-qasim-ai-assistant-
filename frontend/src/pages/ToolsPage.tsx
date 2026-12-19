import { Check, Copy, FileCode2, Languages, Mail, MessageCircleReply, Repeat2, ScrollText, Square, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Markdown, useCopy } from "../components/Markdown";
import { ErrorNotice } from "../components/Notices";
import { Button, Card, Field, inputClass, Spinner } from "../components/ui";
import { ApiError, api, postStream } from "../services/api";
import type { ToolSpec } from "../types";
import { cx } from "../utils/format";

const META: Record<string, { icon: typeof Mail; description: string; placeholder: string }> = {
  email: { icon: Mail, description: "Turn rough notes into a complete email.", placeholder: "Example: tell Ali the website is ready, ask him to review by Monday, invoice attached" },
  summarize: { icon: ScrollText, description: "Shorten long text and keep the key facts.", placeholder: "Paste the text to summarize" },
  paraphrase: { icon: Repeat2, description: "Rewrite text in your own words.", placeholder: "Paste the text to rewrite" },
  translate: { icon: Languages, description: "Translate between English, Roman Urdu and Urdu.", placeholder: "Paste the text to translate" },
  reply: { icon: MessageCircleReply, description: "Draft a reply to a message you received.", placeholder: "Paste the message you received, then add what you want to say" },
  explain_code: { icon: FileCode2, description: "Understand what a piece of code does.", placeholder: "Paste the code" },
};

export function ToolsPage() {
  const [tools, setTools] = useState<ToolSpec[] | null>(null);
  const [active, setActive] = useState<string>("email");
  const [input, setInput] = useState("");
  const [options, setOptions] = useState<Record<string, string>>({});
  const [output, setOutput] = useState("");
  const [model, setModel] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const { copied, copy } = useCopy();

  useEffect(() => {
    api.tools().then(setTools).catch((e) => setError(e as ApiError));
  }, []);

  const tool = tools?.find((t) => t.id === active);

  const run = async () => {
    if (!tool || !input.trim()) return;
    setOutput("");
    setError(null);
    setModel(null);
    setRunning(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const opts = Object.fromEntries(Object.entries(tool.options).map(([k, v]) => [k, options[k] ?? v[0]]));
      await postStream(
        "/tools/run",
        { tool: tool.id, input, options: opts },
        {
          onEvent: (event, data) => {
            if (event === "meta") setModel(data.model);
            if (event === "token") setOutput((o) => o + data.content);
            if (event === "error") setError(new ApiError(data, 0));
          },
        },
        controller.signal,
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(e as ApiError);
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <Wrench className="size-4 text-zinc-400" />
        <h1 className="text-sm font-medium">AI Tools</h1>
        <span className="ml-2 hidden text-xs text-zinc-400 sm:inline">Quick one-off tasks. Results are not saved to chat history.</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-6xl gap-6 p-4 sm:p-6 lg:grid-cols-[18rem_1fr]">
          <div className="grid content-start gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {!tools && <Spinner className="mx-auto mt-6 size-5" />}
            {tools?.map((t) => {
              const meta = META[t.id];
              const Icon = meta?.icon ?? Wrench;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActive(t.id);
                    setOutput("");
                    setError(null);
                  }}
                  className={cx(
                    "flex items-start gap-3 rounded-xl border p-3 text-left transition",
                    active === t.id ? "border-zinc-900 bg-zinc-50 dark:border-zinc-300 dark:bg-zinc-900" : "border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900",
                  )}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    <Icon className="size-4" />
                  </span>
                  <span>
                    <span className="block text-sm font-medium">{t.title}</span>
                    <span className="block text-xs text-zinc-500">{meta?.description}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {tool && (
            <div className="min-w-0 space-y-4">
              <Card className="space-y-4 p-4">
                <div className="flex flex-wrap gap-3">
                  {Object.entries(tool.options).map(([key, values]) => (
                    <div key={key} className="w-48">
                      <Field label={key.charAt(0).toUpperCase() + key.slice(1)}>
                        <select className={inputClass} value={options[key] ?? values[0]} onChange={(e) => setOptions((o) => ({ ...o, [key]: e.target.value }))}>
                          {values.map((v) => (
                            <option key={v} value={v}>
                              {v.charAt(0).toUpperCase() + v.slice(1)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  ))}
                </div>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={META[tool.id]?.placeholder}
                  rows={8}
                  className={cx(inputClass, "h-auto resize-y py-2.5 leading-6", tool.id === "explain_code" && "font-mono text-[13px]")}
                />
                <div className="flex items-center gap-2">
                  {running ? (
                    <Button variant="secondary" onClick={() => abortRef.current?.abort()}>
                      <Square className="size-3 fill-current" /> Stop
                    </Button>
                  ) : (
                    <Button variant="primary" onClick={run} disabled={!input.trim()}>
                      Generate
                    </Button>
                  )}
                  <span className="text-xs text-zinc-400">{input.length.toLocaleString()} characters</span>
                </div>
              </Card>
              {error && <ErrorNotice error={error} onDismiss={() => setError(null)} />}
              {(output || running) && (
                <Card className="p-5">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs text-zinc-400">{model ? `Written by ${model}` : "Starting the model"}</span>
                    {output && !running && (
                      <Button size="sm" variant="ghost" onClick={() => copy(output)}>
                        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}
                      </Button>
                    )}
                  </div>
                  {output ? (
                    <div className={cx(running && "streaming-caret")}>
                      <Markdown content={output} />
                    </div>
                  ) : (
                    <Spinner />
                  )}
                </Card>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
