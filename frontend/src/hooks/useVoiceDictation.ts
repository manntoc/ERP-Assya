import { useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechCtor(): SpeechCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, SpeechCtor | undefined>;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useVoiceDictation() {
  const [listeningKey, setListeningKey] = useState<string | null>(null);
  const [interimText, setInterimText] = useState('');
  const [dictationError, setDictationError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const supported = getSpeechCtor() !== null;

  const stop = () => {
    try {
      recRef.current?.stop();
    } catch {
      // Ignore already-stopped recognition errors
    }
    recRef.current = null;
    setListeningKey(null);
    setInterimText('');
  };

  useEffect(() => () => stop(), []);

  const toggle = (fieldKey: string, onFinalText: (chunk: string) => void) => {
    setDictationError(null);
    if (listeningKey === fieldKey) {
      stop();
      return;
    }
    if (listeningKey) {
      stop();
    }
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setDictationError('Browser Anda tidak mendukung Web Speech API Dictation.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'id-ID';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let interim = '';
        let finalChunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          const text = res[0]?.transcript ?? '';
          if (res.isFinal) {
            finalChunk += `${text.trim()} `;
          } else {
            interim += text;
          }
        }
        setInterimText(interim);
        if (finalChunk.trim()) {
          onFinalText(finalChunk.trim());
        }
      };
      rec.onerror = (ev) => {
        setDictationError(ev.error === 'not-allowed' ? 'Izin mikrofon ditolak browser.' : `Dictation: ${ev.error || 'error'}`);
        stop();
      };
      rec.onend = () => {
        setListeningKey(null);
        setInterimText('');
      };
      recRef.current = rec;
      setListeningKey(fieldKey);
      rec.start();
    } catch (err) {
      setDictationError(err instanceof Error ? err.message : 'Gagal memulai mikrofon');
      stop();
    }
  };

  return { listeningKey, interimText, dictationError, supported, toggle, stop };
}
