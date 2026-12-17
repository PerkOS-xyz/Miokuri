"use client";
// Aun's ears and voice, behind two small interfaces so another voice service can take their place without touching the
// chat. These are the browser's own (the same as in Tadashi): free, no key. Miokuri gets the words, never the sound.

export interface Ears { supported: boolean; listen(lang: string, onText: (text: string, final: boolean) => void, onEnd: () => void): () => void }
export interface Voice { supported: boolean; speak(text: string, lang: string, onStart: () => void, onEnd: () => void): () => void }

type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start(): void; stop(): void;
};
type RecognitionCtor = new () => Recognition;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const browserEars = (): Ears => ({
  supported: Boolean(ctor()),
  listen(lang, onText, onEnd) {
    const C = ctor();
    if (!C) { onEnd(); return () => {}; }
    const r = new C();
    r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    r.onresult = (e) => {
      let text = "", final = false;
      for (let i = e.resultIndex; i < e.results.length; i++) { text += e.results[i][0].transcript; final = final || e.results[i].isFinal; }
      onText(text, final);
    };
    r.onend = onEnd;
    r.onerror = () => {};
    try { r.start(); } catch { onEnd(); }
    return () => { try { r.stop(); } catch { /* already stopped */ } };
  },
});

/** The voice that best fits the language: an exact locale first, then the language, preferring natural-sounding ones. */
function pickVoice(lang: string): SpeechSynthesisVoice | null {
  const voices = typeof speechSynthesis !== "undefined" ? speechSynthesis.getVoices() : [];
  const base = lang.slice(0, 2).toLowerCase();
  const same = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const good = (v: SpeechSynthesisVoice) => /natural|neural|premium|enhanced|google|siri/i.test(v.name);
  return same.find((v) => v.lang.toLowerCase() === lang.toLowerCase() && good(v)) ?? same.find(good) ?? same.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ?? same[0] ?? null;
}

export const browserVoice = (): Voice => ({
  supported: typeof window !== "undefined" && "speechSynthesis" in window,
  speak(text, lang, onStart, onEnd) {
    if (typeof speechSynthesis === "undefined") { onEnd(); return () => {}; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = 1.02;
    u.pitch = 0.9; // a little lower: Aun is a stone guardian
    u.onstart = onStart;
    u.onend = onEnd;
    u.onerror = onEnd;
    speechSynthesis.speak(u);
    return () => speechSynthesis.cancel();
  },
});
