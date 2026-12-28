import React, {useEffect, useRef, useState} from 'react';
import {Loader2, Mic, Square} from 'lucide-react';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: {transcript: string};
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: {error?: string}) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceDictationButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
  className?: string;
}

function getBrowserSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const VoiceDictationButton: React.FC<VoiceDictationButtonProps> = ({
  onTranscript,
  disabled = false,
  label = 'Dictar',
  compact = true,
  className = '',
}) => {
  const [status, setStatus] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const finalBufferRef = useRef<string>('');

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopRecordingFallback = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const startGeminiAudioFallback = async () => {
    setErrorMsg('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = mimeType ? new MediaRecorder(stream, {mimeType}) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, {type: recorder.mimeType || 'audio/webm'});
        if (blob.size < 200) {
          setStatus('idle');
          return;
        }
        setStatus('transcribing');
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('No se pudo leer el audio.'));
            reader.readAsDataURL(blob);
          });
          const res = await fetch('/api/ai/transcribe', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              audioBase64: dataUrl,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const data = (await res.json()) as {text?: string; error?: string};
          if (!res.ok) {
            setErrorMsg(data.error || 'No se pudo transcribir.');
          } else if (data.text?.trim()) {
            onTranscript(data.text.trim());
          }
        } catch {
          setErrorMsg('Sin conexión para transcribir audio.');
        } finally {
          setStatus('idle');
        }
      };

      recorder.start();
      setStatus('listening');
    } catch {
      setErrorMsg('Permite el micrófono para dictar por voz.');
      setStatus('idle');
    }
  };

  const handleToggle = () => {
    if (disabled || status === 'transcribing') return;

    if (status === 'listening') {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setStatus('idle');
      } else {
        stopRecordingFallback();
      }
      return;
    }

    setErrorMsg('');
    const SpeechRec = getBrowserSpeechRecognition();
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'es-CO';
        rec.continuous = false;
        rec.interimResults = false;
        finalBufferRef.current = '';

        rec.onresult = (ev) => {
          let collected = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r && r[0]?.transcript) {
              collected += r[0].transcript;
            }
          }
          if (collected.trim()) {
            finalBufferRef.current = collected.trim();
          }
        };

        rec.onerror = (ev) => {
          recognitionRef.current = null;
          if (ev.error === 'service-not-allowed' || ev.error === 'network') {
            startGeminiAudioFallback();
          } else if (ev.error === 'not-allowed') {
            setErrorMsg('Micrófono bloqueado en el navegador.');
            setStatus('idle');
          } else {
            setStatus('idle');
          }
        };

        rec.onend = () => {
          recognitionRef.current = null;
          if (finalBufferRef.current) {
            onTranscript(finalBufferRef.current);
            finalBufferRef.current = '';
          }
          setStatus('idle');
        };

        recognitionRef.current = rec;
        rec.start();
        setStatus('listening');
        return;
      } catch {
        // Fall through to Gemini audio recording fallback
      }
    }

    startGeminiAudioFallback();
  };

  return (
    <div className="inline-flex flex-col items-end shrink-0">
      <button
        type="button"
        disabled={disabled || status === 'transcribing'}
        onClick={handleToggle}
        title={
          status === 'listening'
            ? 'Detener dictado'
            : status === 'transcribing'
            ? 'Transcribiendo voz...'
            : 'Dictar por voz (Español)'
        }
        aria-label={status === 'listening' ? 'Detener dictado por voz' : 'Dictar por voz'}
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
          compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-xs'
        } ${
          status === 'listening'
            ? 'bg-red-600 border-red-600 text-white animate-pulse'
            : status === 'transcribing'
            ? 'bg-amber-50 border-amber-300 text-amber-800'
            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700'
        } ${className}`}
      >
        {status === 'transcribing' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : status === 'listening' ? (
          <Square className="w-3.5 h-3.5 fill-current" />
        ) : (
          <Mic className="w-3.5 h-3.5" />
        )}
        {!compact && (
          <span>
            {status === 'listening'
              ? 'Escuchando...'
              : status === 'transcribing'
              ? 'Transcribiendo...'
              : label}
          </span>
        )}
      </button>
      {errorMsg && (
        <span className="text-[10px] text-red-600 mt-0.5 max-w-[160px] text-right leading-tight">
          {errorMsg}
        </span>
      )}
    </div>
  );
};
