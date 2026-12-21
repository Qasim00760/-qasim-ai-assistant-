import { useCallback, useEffect, useRef, useState } from "react";

const TARGET_RATE = 16000;
const DEFAULT_MAX_SECONDS = 300;

/** Encode mono float samples as a 16-bit PCM WAV file. */
function encodeWav(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function downsample(input: Float32Array, fromRate: number): Float32Array {
  if (fromRate === TARGET_RATE) return input;
  const ratio = fromRate / TARGET_RATE;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    // average the samples that fall into this output slot (simple low-pass)
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

/** Records the microphone in the browser and returns a 16 kHz WAV for the backend (local Whisper on a laptop, Groq on the live site). */
export function useRecorder(maxSeconds: number = DEFAULT_MAX_SECONDS) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nodeRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const timerRef = useRef<number | null>(null);
  const resolveRef = useRef<((b: Blob | null) => void) | null>(null);
  // Hands-free mode: stop by itself after the speaker goes quiet
  const autoRef = useRef<{ on: boolean; started: number; noise: number[]; heard: boolean; quietSince: number | null }>({
    on: false,
    started: 0,
    noise: [],
    heard: false,
    quietSince: null,
  });
  const stopRef = useRef<() => void>(() => undefined);
  const cancelRef = useRef<() => void>(() => undefined);

  const cleanup = useCallback(() => {
    autoRef.current.on = false;
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    nodeRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    void ctxRef.current?.close();
    nodeRef.current = null;
    streamRef.current = null;
    ctxRef.current = null;
    setRecording(false);
    setLevel(0);
  }, []);

  const stop = useCallback((): Promise<Blob | null> => {
    const ctx = ctxRef.current;
    if (!ctx) return Promise.resolve(null);
    const rate = ctx.sampleRate;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    cleanup();
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const merged = new Float32Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.length;
    }
    const blob = total ? encodeWav(downsample(merged, rate), TARGET_RATE) : null;
    resolveRef.current?.(blob);
    resolveRef.current = null;
    return Promise.resolve(blob);
  }, [cleanup]);

  /**
   * Starts recording. Resolves with the WAV when recording stops (by stop() or the time limit).
   * With autoStop, it also stops about 1.4 s after the speaker goes quiet, and gives null if nobody speaks for 12 s.
   */
  const start = useCallback(async (autoStop = false): Promise<Blob | null> => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    chunksRef.current = [];
    node.onaudioprocess = (e) => {
      const data = e.inputBuffer.getChannelData(0);
      chunksRef.current.push(new Float32Array(data));
      let peak = 0;
      for (let i = 0; i < data.length; i += 16) peak = Math.max(peak, Math.abs(data[i]));
      setLevel(Math.min(1, peak * 2));
      const a = autoRef.current;
      if (a.on) {
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        const now = performance.now();
        if (now - a.started < 400) {
          a.noise.push(rms); // learn the room's background noise first
          return;
        }
        const floor = a.noise.length ? a.noise.reduce((x, y) => x + y, 0) / a.noise.length : 0.005;
        const threshold = Math.max(0.015, floor * 3);
        if (rms > threshold) {
          a.heard = true;
          a.quietSince = null;
        } else if (a.heard) {
          if (a.quietSince === null) a.quietSince = now;
          else if (now - a.quietSince > 1400) {
            a.on = false;
            stopRef.current();
          }
        } else if (now - a.started > 12000) {
          a.on = false;
          cancelRef.current();
        }
      }
    };
    source.connect(node);
    node.connect(ctx.destination);
    ctxRef.current = ctx;
    streamRef.current = stream;
    nodeRef.current = node;
    autoRef.current = { on: autoStop, started: performance.now(), noise: [], heard: false, quietSince: null };
    setSeconds(0);
    setRecording(true);
    const started = Date.now();
    timerRef.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setSeconds(s);
      if (s >= maxSeconds) void stop();
    }, 250);
    return new Promise((resolve) => {
      resolveRef.current = resolve;
    });
  }, [stop, maxSeconds]);

  const cancel = useCallback(() => {
    chunksRef.current = [];
    resolveRef.current?.(null);
    resolveRef.current = null;
    cleanup();
  }, [cleanup]);

  stopRef.current = () => void stop();
  cancelRef.current = cancel;

  useEffect(() => cancel, [cancel]);

  return { recording, seconds, level, start, stop, cancel };
}
