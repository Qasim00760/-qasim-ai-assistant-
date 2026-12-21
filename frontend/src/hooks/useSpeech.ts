import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

/**
 * Reads answers aloud with the voices installed in Windows (speechSynthesis).
 * Only voices that run on this computer are offered: "online" voices would send the text to a cloud service.
 */

export interface SpeechPrefs {
  autoRead: boolean;
  voiceName: string;
  rate: number;
}

const KEY = "qasim-speech";
const defaults: SpeechPrefs = { autoRead: false, voiceName: "", rate: 1 };
let prefs: SpeechPrefs = (() => {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return defaults;
  }
})();
const listeners = new Set<() => void>();

export function setSpeechPrefs(patch: Partial<SpeechPrefs>) {
  prefs = { ...prefs, ...patch };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  listeners.forEach((l) => l());
}

export function useSpeechPrefs(): SpeechPrefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => prefs,
  );
}

export const speechSupported = typeof window !== "undefined" && "speechSynthesis" in window;

export function useLocalVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!speechSupported) return;
    const load = () => setVoices(window.speechSynthesis.getVoices().filter((v) => v.localService));
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  return voices;
}

/** Turn Markdown into plain sentences that sound natural when read aloud. */
export function speakableText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " (code block) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/[*_~>]+/g, "")
    .replace(/\[(\d+)\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

let currentId: string | null = null;
const speakingListeners = new Set<() => void>();
const setCurrent = (id: string | null) => {
  currentId = id;
  speakingListeners.forEach((l) => l());
};

export function useSpeakingId(): string | null {
  return useSyncExternalStore(
    (l) => {
      speakingListeners.add(l);
      return () => speakingListeners.delete(l);
    },
    () => currentId,
  );
}

export function stopSpeaking() {
  if (!speechSupported) return;
  window.speechSynthesis.cancel();
  setCurrent(null);
}

export function speak(id: string, markdown: string) {
  if (!speechSupported) return;
  window.speechSynthesis.cancel();
  const text = speakableText(markdown);
  if (!text) return;
  const voices = window.speechSynthesis.getVoices().filter((v) => v.localService);
  const voice = voices.find((v) => v.name === prefs.voiceName) || voices.find((v) => v.lang.startsWith("en")) || voices[0];
  // Long answers are split into sentences; Chrome stops very long single utterances.
  const parts = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const chunks: string[] = [];
  let buf = "";
  for (const p of parts) {
    if ((buf + p).length > 220 && buf) {
      chunks.push(buf);
      buf = "";
    }
    buf += p;
  }
  if (buf.trim()) chunks.push(buf);
  setCurrent(id);
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    u.rate = prefs.rate;
    if (i === chunks.length - 1) u.onend = () => currentId === id && setCurrent(null);
    u.onerror = () => currentId === id && setCurrent(null);
    window.speechSynthesis.speak(u);
  });
}

/** Speak and resolve when finished (or stopped). Used by hands-free voice chat. */
export function speakAndWait(id: string, markdown: string): Promise<void> {
  if (!speechSupported || !speakableText(markdown)) return Promise.resolve();
  speak(id, markdown);
  return new Promise((resolve) => {
    // Safety net: some browsers do not always fire "end"
    const limit = window.setTimeout(done, 8000 + speakableText(markdown).length * 120);
    function done() {
      window.clearTimeout(limit);
      speakingListeners.delete(check);
      resolve();
    }
    function check() {
      if (currentId !== id) done();
    }
    speakingListeners.add(check);
    check();
  });
}

export function useSpeech() {
  const speakingId = useSpeakingId();
  const toggle = useCallback((id: string, text: string) => {
    if (currentId === id) stopSpeaking();
    else speak(id, text);
  }, []);
  return { speakingId, toggle, stop: stopSpeaking };
}
