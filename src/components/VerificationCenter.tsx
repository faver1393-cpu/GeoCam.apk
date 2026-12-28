import React, {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSearch,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AiForensicVerdict,
  FieldCapture,
  VerificationLedgerEntry,
} from '../types/geocam';
import {lookupVerificationCode} from '../lib/firebase';
import {computeBlobSha256} from '../lib/telemetry';

interface VerificationCenterProps {
  initialCode?: string;
  initialCapture?: FieldCapture | null;
  captures: FieldCapture[];
  onSaveAiResult?: (captureId: string, verdict: string, summary: string) => Promise<void>;
}

export const VerificationCenter: React.FC<VerificationCenterProps> = ({
  initialCode = '',
  initialCapture = null,
  captures,
  onSaveAiResult,
}) => {
  const [codeInput, setCodeInput] = useState(initialCode || initialCapture?.photoCode || '');
  const [searching, setSearching] = useState(false);
  const [ledgerEntry, setLedgerEntry] = useState<VerificationLedgerEntry | null>(null);
  const [notFound, setNotFound] = useState(false);

  const [uploadedPreview, setUploadedPreview] = useState<string>(
    initialCapture?.thumbnailDataUrl || '',
  );
  const [uploadedSha256, setUploadedSha256] = useState<string>('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiForensicVerdict | null>(null);
  const [aiError, setAiError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runLookup = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 14) {
      setNotFound(true);
      setLedgerEntry(null);
      return;
    }
    setSearching(true);
    setNotFound(false);
    try {
      const entry = await lookupVerificationCode(clean);
      if (entry) {
        setLedgerEntry(entry);
      } else {
        // Fallback to current local captures list (e.g. offline pending capture)
        const localCap = captures.find((c) => c.photoCode === clean);
        if (localCap) {
          setLedgerEntry({
            photoCode: localCap.photoCode,
            authorId: localCap.authorId,
            sha256: localCap.sha256,
            source: localCap.source,
            mediaType: localCap.mediaType,
            networkTimeIso: localCap.networkTimeIso || localCap.capturedAtIso,
            clockDriftSec: localCap.clockDriftSec,
            lat: localCap.lat,
            lng: localCap.lng,
            address: localCap.address,
            projectName: localCap.projectName,
          });
        } else {
          setLedgerEntry(null);
          setNotFound(true);
        }
      }
    } catch {
      setLedgerEntry(null);
      setNotFound(true);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    const target = initialCode || initialCapture?.photoCode;
    if (target) {
      setCodeInput(target);
      runLookup(target);
    }
    if (initialCapture?.thumbnailDataUrl) {
      setUploadedPreview(initialCapture.thumbnailDataUrl);
      setUploadedSha256(initialCapture.sha256 || '');
    }
  }, [initialCode, initialCapture]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sha = await computeBlobSha256(file);
    setUploadedSha256(sha);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPreview(reader.result);
        setAiResult(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRunAiForensics = async () => {
    if (!uploadedPreview) return;
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/verify', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageBase64: uploadedPreview,
          metadata: {
            photoCode: ledgerEntry?.photoCode || codeInput,
            networkTimeIso: ledgerEntry?.networkTimeIso,
            clockDriftSec: ledgerEntry?.clockDriftSec,
            address: ledgerEntry?.address,
            source: ledgerEntry?.source,
          },
        }),
      });
      if (!res.ok) throw new Error('Error de análisis forense');
      const data = (await res.json()) as AiForensicVerdict;
      setAiResult(data);

      const matchedCapture = captures.find(
        (c) => c.photoCode === (ledgerEntry?.photoCode || codeInput.trim().toUpperCase()),
      );
      if (matchedCapture && onSaveAiResult) {
        await onSaveAiResult(matchedCapture.id, data.verdict, data.summary);
      }
    } catch {
      setAiError('No se pudo completar el análisis forense con IA. Intenta nuevamente.');
    } finally {
      setAiLoading(false);
    }
  };

  const hashMatches =
    Boolean(ledgerEntry?.sha256 && uploadedSha256) &&
    ledgerEntry?.sha256 === uploadedSha256;

  return (
    <div className="h-full overflow-y-auto bg-[#F4F6F9] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Centro de Verificación Antifraude
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Comprueba el Código de Foto de 14 caracteres, hora de red, integridad SHA-256 y señales de edición o IA.
          </p>
        </div>

        {/* 14-Char Code Lookup Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
            Consultar Código de Foto (14 caracteres alfanuméricos)
          </label>
          <div className="flex flex-wrap gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                maxLength={14}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === 'Enter' && runLookup(codeInput)}
                placeholder="Ej. ERKA3GUB3K1XWD"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 font-mono-tabular text-sm tracking-widest uppercase focus:outline-none focus:border-blue-600"
              />
            </div>
            <button
              type="button"
              disabled={searching || codeInput.trim().length < 14}
              onClick={() => runLookup(codeInput)}
              className="px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-45 cursor-pointer"
            >
              {searching ? 'Consultando...' : 'Verificar código'}
            </button>
          </div>

          {captures.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] text-slate-400">Recientes:</span>
              {captures.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCodeInput(c.photoCode);
                    setUploadedPreview(c.thumbnailDataUrl || '');
                    setUploadedSha256(c.sha256 || '');
                    setAiResult(null);
                    runLookup(c.photoCode);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-mono-tabular font-semibold text-slate-700 cursor-pointer"
                >
                  {c.photoCode}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Ledger Verification Result */}
        {notFound && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-5 flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-red-600 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-red-900">Código no encontrado en el registro oficial</h3>
              <p className="text-xs text-red-700 mt-1">
                Verifica que los 14 caracteres coincidan exactamente con el código estampado en la foto o video.
              </p>
            </div>
          </div>
        )}

        {ledgerEntry && (
          <div className="bg-white rounded-2xl border border-emerald-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Registro criptográfico autenticado
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Código <span className="font-mono-tabular font-bold text-blue-700">{ledgerEntry.photoCode}</span> ·{' '}
                    {ledgerEntry.source === 'live_camera'
                      ? 'Captura directa de cámara GeoCam'
                      : 'Importada desde galería'}
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                Verificado
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Hora oficial de red
                </p>
                <p className="font-mono-tabular font-bold text-slate-900 mt-1">
                  {new Date(ledgerEntry.networkTimeIso).toLocaleString('es-CO')}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Desfase del reloj: {ledgerEntry.clockDriftSec ?? 0} s
                </p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> Geolocalización
                </p>
                <p className="font-semibold text-slate-900 mt-1 line-clamp-2">
                  {ledgerEntry.address || 'Sin dirección'}
                </p>
                {typeof ledgerEntry.lat === 'number' && typeof ledgerEntry.lng === 'number' && (
                  <p className="text-[11px] font-mono-tabular text-slate-500 mt-0.5">
                    {ledgerEntry.lat.toFixed(6)}, {ledgerEntry.lng.toFixed(6)}
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-slate-500 flex items-center gap-1">
                  <FileSearch className="w-3.5 h-3.5" /> Firma SHA-256
                </p>
                <p className="font-mono-tabular text-[11px] text-slate-800 break-all mt-1">
                  {ledgerEntry.sha256.slice(0, 28)}...
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Proyecto: {ledgerEntry.projectName || 'General'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* File Hash Comparison + Gemini AI Forensic Inspector */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Inspección de archivo y análisis forense con IA
              </h2>
              <p className="text-xs text-slate-500">
                Compara el hash criptográfico del archivo original y detecta posibles ediciones, fotos de pantalla o imágenes generadas por IA.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Cargar foto a auditar</span>
            </button>
          </div>

          {uploadedPreview && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-5">
                <img
                  src={uploadedPreview}
                  alt="Foto en auditoría"
                  className="w-full max-h-72 object-contain rounded-xl bg-slate-950 border border-slate-200"
                />
              </div>

              <div className="md:col-span-7 space-y-3">
                {ledgerEntry && uploadedSha256 && (
                  <div
                    className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                      hashMatches
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    {hashMatches ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <span>
                      {hashMatches
                        ? 'El archivo coincide bit a bit (SHA-256) con la captura original.'
                        : 'El hash difiere (puede haber sido recomprimido por WhatsApp o editado).'}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={handleRunAiForensics}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>{aiLoading ? 'Analizando imagen con IA...' : 'Ejecutar análisis forense con IA'}</span>
                </button>

                {aiError && <p className="text-xs text-red-600">{aiError}</p>}

                {aiResult && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 uppercase">
                        Veredicto: {aiResult.verdict.replace('_', ' ')}
                      </span>
                      <span className="font-mono-tabular font-bold text-blue-700">
                        Confianza: {aiResult.confidenceScore}%
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">{aiResult.summary}</p>
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <span className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-700">
                        Escena: {aiResult.detectedScene}
                      </span>
                      <span className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-700">
                        Sospecha IA: {aiResult.aiGeneratedSuspected ? 'Sí' : 'No'}
                      </span>
                      <span className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-700">
                        Foto de pantalla: {aiResult.screenPhotoSuspected ? 'Sí' : 'No'}
                      </span>
                    </div>
                    {aiResult.findings?.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1 text-slate-600">
                        {aiResult.findings.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
