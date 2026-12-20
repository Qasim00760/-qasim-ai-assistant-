import { AlertCircle, CheckSquare, FileText, Library, RefreshCw, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { ChatWorkspace } from "../components/ChatWorkspace";
import { Dropzone } from "../components/Dropzone";
import { Badge, Button, ConfirmDialog, IconButton, Spinner } from "../components/ui";
import { useApp } from "../context/AppContext";
import { ApiError, api } from "../services/api";
import type { DocumentItem } from "../types";
import { cx, formatBytes } from "../utils/format";

export function DocumentsPage() {
  const { id } = useParams();
  const { notify, models, cloud } = useApp();
  const [docs, setDocs] = useState<DocumentItem[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState<DocumentItem | null>(null);
  const [showLibrary, setShowLibrary] = useState(false);

  const load = useCallback(async () => {
    try {
      setDocs(await api.documents());
    } catch {
      setDocs([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!docs?.some((d) => d.status === "processing")) return;
    const t = setInterval(load, 1500);
    return () => clearInterval(t);
  }, [docs, load]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const doc = await api.upload<DocumentItem>(file, "document");
      setDocs((cur) => [doc, ...(cur || [])]);
      setSelected((cur) => [...cur, doc.id]);
    } catch (e) {
      notify((e as ApiError).message, "error");
    } finally {
      setUploading(false);
    }
  };

  const toggle = (docId: string) => setSelected((cur) => (cur.includes(docId) ? cur.filter((x) => x !== docId) : [...cur, docId]));
  const ready = (docs || []).filter((d) => d.status === "ready");
  const selectedReady = ready.filter((d) => selected.includes(d.id));
  const embeddingInstalled = models?.assignments?.embedding?.installed;

  const library = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-zinc-100 px-4 dark:border-zinc-900">
        <Library className="size-4 text-zinc-400" />
        <h2 className="text-sm font-medium">Document library</h2>
        <span className="ml-auto text-xs text-zinc-400">{docs?.length ?? 0} files</span>
      </div>
      <div className="p-3">
        <Dropzone accept=".pdf,.docx,.txt,.csv,.xlsx" label="Upload a document" hint={cloud ? "PDF, Word, TXT, CSV or Excel, up to 4 MB." : "PDF, Word, TXT, CSV or Excel. Stays on this computer."} onFile={upload} busy={uploading} compact />
        {models?.connected && !embeddingInstalled && !cloud && (
          <p className="mt-2 rounded-lg bg-zinc-100 p-2.5 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
            Search uses keywords only. For better meaning-based search run <code className="font-mono">ollama pull nomic-embed-text</code> (about 270 MB), then press Re-index on each file.
          </p>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {docs === null && <Spinner className="mx-auto mt-6 size-5" />}
        {docs?.length === 0 && <p className="px-1 py-4 text-center text-[13px] text-zinc-400">No documents yet.</p>}
        {docs?.map((d) => {
          const isSel = selected.includes(d.id);
          return (
            <div key={d.id} className={cx("rounded-xl border p-2.5 transition", isSel ? "border-zinc-400 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900" : "border-zinc-200 dark:border-zinc-800")}>
              <div className="flex items-start gap-2">
                <button type="button" disabled={d.status !== "ready"} onClick={() => toggle(d.id)} className="mt-0.5 text-zinc-500 disabled:opacity-30" aria-label={isSel ? "Unselect" : "Select"}>
                  {isSel ? <CheckSquare className="size-4 text-zinc-900 dark:text-zinc-100" /> : <Square className="size-4" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium" title={d.filename}>
                    {d.filename}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                    <span className="uppercase">{d.file_type}</span>
                    <span>{formatBytes(d.size_bytes)}</span>
                    {d.pages > 0 && <span>{d.pages} pages</span>}
                    {d.status === "ready" && <span>{d.chunk_count} sections</span>}
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {d.status === "processing" && (
                      <Badge tone="blue">
                        <Spinner className="size-3 text-sky-600" /> Reading
                      </Badge>
                    )}
                    {d.status === "ready" && <Badge tone={d.index_type === "vector" ? "green" : "neutral"}>{d.index_type === "vector" ? "Meaning + keyword search" : "Keyword search"}</Badge>}
                    {d.status === "failed" && (
                      <Badge tone="red">
                        <AlertCircle className="size-3" /> Failed
                      </Badge>
                    )}
                  </div>
                  {d.error && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{d.error}</p>}
                </div>
                <div className="flex flex-col">
                  <IconButton label="Remove document" onClick={() => setRemoving(d)}>
                    <Trash2 className="size-3.5" />
                  </IconButton>
                  {d.status !== "processing" && (
                    <IconButton
                      label="Re-index (read the file again)"
                      onClick={async () => {
                        await api.reindexDocument(d.id);
                        void load();
                      }}
                    >
                      <RefreshCw className="size-3.5" />
                    </IconButton>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      <div className="hidden w-80 shrink-0 border-r border-zinc-100 lg:block dark:border-zinc-900">{library}</div>
      {showLibrary && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-zinc-950/40" onClick={() => setShowLibrary(false)} />
          <div className="absolute inset-y-0 right-0 w-80 max-w-[90vw] bg-white shadow-xl dark:bg-zinc-950">{library}</div>
        </div>
      )}
      <div className="min-w-0 flex-1">
        <ChatWorkspace
          mode="documents"
          conversationId={id}
          title="PDF Assistant"
          subtitle="Upload documents, select them, and ask questions. Answers come only from your files and show the page they came from."
          icon={FileText}
          context={{ document_ids: selectedReady.map((d) => d.id) }}
          blockedReason={docs && ready.length === 0 ? "Upload a document to start asking questions." : selectedReady.length === 0 && docs ? "Select at least one document in the library." : null}
          onConversationLoaded={(c) => c.context?.document_ids && setSelected(c.context.document_ids)}
          headerExtra={
            <Button size="sm" variant="ghost" className="lg:hidden" onClick={() => setShowLibrary(true)}>
              <Library className="size-4" /> Library
            </Button>
          }
          placeholder="Ask a question about the selected documents"
          suggestions={
            selectedReady.length
              ? [
                  { title: "Key points", prompt: "What are the key points of these documents?" },
                  { title: "Important dates and numbers", prompt: "List the important dates, deadlines and numbers mentioned, with the page for each." },
                ]
              : []
          }
          toolbar={({ send, streaming }) =>
            selectedReady.length ? (
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <span className="truncate">Asking {selectedReady.length === 1 ? selectedReady[0].filename : `${selectedReady.length} documents`}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="ml-auto"
                  disabled={streaming}
                  onClick={() => void send(`Summarize ${selectedReady.length === 1 ? `the document "${selectedReady[0].filename}"` : "the selected documents"}: main topic, key points and conclusions.`, { action: "summarize" })}
                >
                  Summarize
                </Button>
              </div>
            ) : null
          }
        />
      </div>
      <ConfirmDialog
        open={!!removing}
        title="Remove this document?"
        message={<>"{removing?.filename}" and its search index will be deleted{cloud ? "" : " from this computer"}.</>}
        confirmLabel="Remove"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await api.deleteDocument(removing.id);
          setSelected((cur) => cur.filter((x) => x !== removing.id));
          setRemoving(null);
          void load();
        }}
      />
    </div>
  );
}
