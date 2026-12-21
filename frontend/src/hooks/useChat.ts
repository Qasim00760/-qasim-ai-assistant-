import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, postStream } from "../services/api";
import type { ConversationDetail, Message, Mode } from "../types";

export interface SendExtras {
  image_ids?: string[];
  document_ids?: string[];
  dataset_id?: string;
  action?: "ask" | "summarize";
  model?: string | null;
  web_search?: boolean;
}

interface Options {
  mode: Mode;
  conversationId?: string;
  onSaved?: (conversationId: string, isNew: boolean) => void;
}

let tempCounter = 0;
const tempId = () => `temp-${Date.now()}-${++tempCounter}`;

export function useChat({ mode, conversationId, onSaved }: Options) {
  const [convId, setConvIdState] = useState<string | undefined>(undefined);
  // The conversation currently shown (set when one loads or when the server creates one)
  const activeId = useRef<string | undefined>(undefined);
  const setConvId = (id: string | undefined) => {
    activeId.current = id;
    setConvIdState(id);
  };
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [title, setTitle] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [lastStats, setLastStats] = useState<{ eval_count?: number; eval_seconds?: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const lastSend = useRef<{ text: string; extras: SendExtras } | null>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  // Load a conversation when the route changes (but not for the chat we are already showing)
  useEffect(() => {
    if (!conversationId) {
      if (!abortRef.current) {
        setConvId(undefined);
        setConversation(null);
        setTitle(null);
        setMessages([]);
        setError(null);
      }
      return;
    }
    if (conversationId === activeId.current) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .conversation(conversationId)
      .then((c) => {
        if (cancelled) return;
        setConvId(c.id);
        setConversation(c);
        setTitle(c.title);
        setMessages(c.messages);
      })
      .catch((e) => !cancelled && setError(e as ApiError))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  const run = useCallback(
    async (body: Record<string, unknown>, userText: string | null, imageIds: string[]) => {
      setError(null);
      setLastStats(null);
      const controller = new AbortController();
      abortRef.current = controller;
      setStreaming(true);
      const assistantTemp = tempId();
      const now = new Date().toISOString();
      setMessages((prev) => {
        const next = [...prev];
        if (userText !== null) {
          next.push({ id: tempId(), role: "user", content: userText, model: null, status: "complete", image_ids: imageIds, sources: [], created_at: now });
        }
        next.push({ id: assistantTemp, role: "assistant", content: "", model: null, status: "streaming", image_ids: [], sources: [], created_at: now });
        return next;
      });

      let newId: string | undefined;
      const wasNew = !body.conversation_id;
      const patchAssistant = (fn: (m: Message) => Message) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantTemp ? fn(m) : m)));

      try {
        await postStream(
          "/chat/stream",
          body,
          {
            onEvent: (event, data) => {
              if (event === "meta") {
                newId = data.conversation_id;
                setConvId(data.conversation_id);
                setTitle(data.title);
                patchAssistant((m) => ({ ...m, model: data.model, sources: data.sources || [] }));
                setMessages((prev) => prev.map((m) => (m.role === "user" && m.id.startsWith("temp-") ? { ...m, id: data.user_message_id } : m)));
              } else if (event === "token") {
                patchAssistant((m) => ({ ...m, content: m.content + data.content }));
              } else if (event === "done") {
                if (data.message) patchAssistant((m) => ({ ...m, ...data.message, sources: data.message.sources || m.sources }));
                else patchAssistant((m) => ({ ...m, status: "complete" }));
                setLastStats(data.stats || null);
              } else if (event === "error") {
                setError(new ApiError({ code: data.code, message: data.message, details: data.details }, 0));
                if (data.partial_message) patchAssistant((m) => ({ ...m, ...data.partial_message }));
                else setMessages((prev) => prev.filter((m) => m.id !== assistantTemp));
              }
            },
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          patchAssistant((m) => ({ ...m, status: "stopped" }));
        } else {
          setError(err as ApiError);
          // Nothing was generated: remove the placeholder and the unsent user message
          setMessages((prev) => {
            const withoutPlaceholder = prev.filter((m) => m.id !== assistantTemp);
            if (!newId && userText !== null) return withoutPlaceholder.filter((m) => !m.id.startsWith("temp-"));
            return withoutPlaceholder;
          });
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setMessages((prev) => prev.map((m) => (m.id === assistantTemp && m.status === "streaming" ? { ...m, status: "complete" } : m)));
        if (newId) onSavedRef.current?.(newId, wasNew);
      }
      return !newId && userText !== null; // true when nothing was sent (caller may restore the input)
    },
    [],
  );

  const send = useCallback(
    async (text: string, extras: SendExtras = {}) => {
      if (abortRef.current) return false;
      lastSend.current = { text, extras };
      const body = {
        message: text,
        conversation_id: convId,
        mode,
        model: extras.model || undefined,
        image_ids: extras.image_ids || [],
        document_ids: extras.document_ids,
        dataset_id: extras.dataset_id,
        action: extras.action || "ask",
        web_search: !!extras.web_search,
      };
      return run(body, text, extras.image_ids || []);
    },
    [convId, mode, run],
  );

  const regenerate = useCallback(
    async (model?: string | null) => {
      if (abortRef.current || !convId) return;
      // Drop the last assistant answer locally; the server replaces it
      setMessages((prev) => {
        const lastUser = [...prev].reverse().findIndex((m) => m.role === "user");
        if (lastUser === -1) return prev;
        return prev.slice(0, prev.length - lastUser);
      });
      await run({ conversation_id: convId, mode, regenerate: true, model: model || undefined, message: "" }, null, []);
    },
    [convId, mode, run],
  );

  /** Send the last message again, e.g. after switching to another model. */
  const retry = useCallback(
    async (model?: string | null) => {
      const last = lastSend.current;
      if (!last) return;
      if (convId && messages.some((m) => m.role === "user")) {
        const lastMsg = messages[messages.length - 1];
        if (lastMsg?.role === "user") {
          // The question was saved but got no answer: regenerate an answer for it
          await regenerate(model);
          return;
        }
      }
      await send(last.text, { ...last.extras, model: model ?? last.extras.model });
    },
    [convId, messages, regenerate, send],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const clear = useCallback(async () => {
    if (convId) await api.clearConversation(convId);
    setMessages([]);
    setError(null);
  }, [convId]);

  return { convId, conversation, title, setConversation, messages, streaming, loading, error, setError, lastStats, send, regenerate, retry, stop, clear };
}
