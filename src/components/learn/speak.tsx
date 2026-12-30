"use client";
import { useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { Button } from "@/components/ui";

/** Reads a text aloud with the voices that the device itself has. When it has none for this language, it says so instead of staying silent. */
export function Speak({ text, lang, label = "شنیدن", showWhenMissing = false }: { text: string; lang: "en" | "ar"; label?: string; showWhenMissing?: boolean }) {
  const [state, setState] = useState<"unknown" | "ready" | "missing">("unknown"), [playing, setPlaying] = useState(false), voice = useRef<SpeechSynthesisVoice | null>(null);
  useEffect(() => {
    if (!("speechSynthesis" in window)) { queueMicrotask(() => setState("missing")); return; }
    const look = () => { const v = speechSynthesis.getVoices(); voice.current = v.find((x) => x.lang.toLowerCase().startsWith(lang)) ?? null; if (v.length) setState(voice.current ? "ready" : "missing"); };
    look();
    speechSynthesis.addEventListener("voiceschanged", look);
    const t = setTimeout(() => setState((s) => (s === "unknown" ? "missing" : s)), 3000);
    return () => { speechSynthesis.removeEventListener("voiceschanged", look); clearTimeout(t); speechSynthesis.cancel(); };
  }, [lang]);
  if (state === "missing") return showWhenMissing ? <p className="rounded-lg bg-warn-soft p-3 text-sm text-warn">دستگاه تو صدای {lang === "en" ? "انگلیسی" : "عربی"} ندارد و این متن پخش نمی‌شود. متن را ببین و از حفظ بنویس: <span lang={lang} dir={lang === "en" ? "ltr" : "rtl"} className="font-bold">{text}</span></p> : null;
  const play = (rate: number) => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice.current; u.lang = voice.current?.lang ?? lang; u.rate = rate; u.onend = u.onerror = () => setPlaying(false);
    setPlaying(true); speechSynthesis.speak(u);
  };
  return <span className="inline-flex gap-1.5"><Button variant="soft" size="sm" disabled={state !== "ready"} onClick={() => play(0.9)} aria-pressed={playing}><Volume2 aria-hidden />{label}</Button><Button variant="ghost" size="sm" disabled={state !== "ready"} onClick={() => play(0.6)}>آهسته</Button></span>;
}
