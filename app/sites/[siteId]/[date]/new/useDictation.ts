"use client";

import { useEffect, useRef, useState } from "react";

// Minimal typing for the Web Speech API (not in lib.dom for every browser).
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};
type RecognitionCtor = new () => Recognition;

// Browser dictation in Thai. Final phrases are handed to onText; the browser's
// own speech service does the recognition, so availability varies by device.
export function useDictation(onText: (text: string) => void, lang = "th-TH") {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const handler = useRef(onText);
  useEffect(() => {
    handler.current = onText;
  });

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal) handler.current(e.results[i][0].transcript.trim());
    };
    r.onend = r.onerror = () => setListening(false);
    rec.current = r;
    setSupported(true);
    return () => r.stop();
  }, [lang]);

  return {
    supported,
    listening,
    start: () => {
      try {
        rec.current?.start();
        setListening(true);
      } catch {
        setListening(false);
      }
    },
    stop: () => {
      rec.current?.stop();
      setListening(false);
    },
  };
}
