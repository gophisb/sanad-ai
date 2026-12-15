"use client";

import { Mic, MicOff } from "lucide-react";
import { useRef, useState } from "react";

type RecognitionEventLike = {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
};

type RecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

type RecognitionConstructor = new () => RecognitionLike;

type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};

type Props = {
  onTranscript: (text: string) => void;
  disabled?: boolean;
};

export default function VoiceInputButton({ onTranscript, disabled = false }: Props) {
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleListening() {
    if (disabled) return;

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const speechWindow = window as SpeechWindow;
    const Recognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setError("التعرف الصوتي غير مدعوم في هذا المتصفح. استخدم Chrome أو تطبيق Android.");
      return;
    }

    const recognition = new Recognition();
    recognition.lang = "ar-SA";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (transcript) onTranscript(transcript);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => {
      setError("تعذّر الوصول إلى الميكروفون أو فهم الكلام.");
      setListening(false);
    };

    setError(null);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  return (
    <div className="mt-2 flex items-center gap-2">
      <button
        type="button"
        onClick={toggleListening}
        disabled={disabled}
        aria-label={listening ? "إيقاف الاستماع" : "إملاء الأمر صوتيًا"}
        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
          listening
            ? "border-rose-400/40 bg-rose-500/10 text-rose-200"
            : "border-cyan-400/30 bg-cyan-400/5 text-cyan-200 hover:border-cyan-300/60"
        }`}
      >
        {listening ? <MicOff size={15} /> : <Mic size={15} />}
        {listening ? "إيقاف الاستماع" : "تحدث بالعربية"}
      </button>
      {listening && <span className="text-[11px] text-cyan-300">أستمع الآن…</span>}
      {error && <span className="text-[11px] text-amber-300">{error}</span>}
    </div>
  );
}
