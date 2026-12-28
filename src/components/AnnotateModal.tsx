import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowUpRight,
  Circle,
  CopyPlus,
  Highlighter,
  Loader2,
  Pencil,
  Replace,
  RotateCcw,
  Save,
  Square,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {getLocalMedia} from '../lib/offlineDb';

type ToolKind = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'circle' | 'text';

export type AnnotateSaveMode = 'copy' | 'overwrite';

interface StrokeShape {
  tool: ToolKind;
  color: string;
  points: Array<{x: number; y: number}>;
  text?: string;
}

interface AnnotateModalProps {
  open: boolean;
  captureId: string;
  fallbackImageUrl: string;
  title: string;
  onClose: () => void;
  onSaveAnnotated: (
    annotatedDataUrl: string,
    blob: Blob,
    mode: AnnotateSaveMode,
  ) => Promise<void>;
}

const COLORS = ['#EF4444', '#F59E0B', '#22C55E', '#3B82F6', '#EC4899', '#FFFFFF'];

export const AnnotateModal: React.FC<AnnotateModalProps> = ({
  open,
  captureId,
  fallbackImageUrl,
  title,
  onClose,
  onSaveAnnotated,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const [tool, setTool] = useState<ToolKind>('pen');
  const [color, setColor] = useState('#EF4444');
  const [shapes, setShapes] = useState<StrokeShape[]>([]);
  const [drawing, setDrawing] = useState<StrokeShape | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [imageReady, setImageReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const drawShape = useCallback((ctx: CanvasRenderingContext2D, s: StrokeShape, lw: number) => {
    if (s.points.length === 0) return;
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.tool === 'highlighter' ? lw * 3.4 : lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (s.tool === 'highlighter') {
      ctx.globalAlpha = 0.42;
    }

    const p0 = s.points[0];
    const p1 = s.points[s.points.length - 1];

    if (s.tool === 'pen' || s.tool === 'highlighter') {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      if (s.points.length === 1) {
        ctx.lineTo(p0.x + 0.5, p0.y + 0.5);
      } else {
        for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    } else if (s.tool === 'rect') {
      ctx.strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    } else if (s.tool === 'circle') {
      const rx = Math.abs(p1.x - p0.x) / 2;
      const ry = Math.abs(p1.y - p0.y) / 2;
      ctx.beginPath();
      ctx.ellipse((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.tool === 'arrow') {
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const headLen = lw * 4.2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(
        p1.x - headLen * Math.cos(angle - Math.PI / 6),
        p1.y - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(
        p1.x - headLen * Math.cos(angle + Math.PI / 6),
        p1.y - headLen * Math.sin(angle + Math.PI / 6),
      );
      ctx.stroke();
    } else if (s.tool === 'text' && s.text) {
      const fs = Math.round(lw * 5.2);
      ctx.font = `700 ${fs}px "Plus Jakarta Sans", sans-serif`;
      const tw = ctx.measureText(s.text).width;
      ctx.fillStyle = 'rgba(15,23,42,0.82)';
      ctx.fillRect(p0.x - 10, p0.y - fs, tw + 20, fs + 14);
      ctx.fillStyle = s.color;
      ctx.fillText(s.text, p0.x, p0.y);
    }
    ctx.restore();
  }, []);

  const redrawCanvas = useCallback(
    (list: StrokeShape[], active: StrokeShape | null) => {
      const canvas = canvasRef.current;
      const img = bgImageRef.current;
      if (!canvas || !img) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const lw = Math.max(5, Math.round(canvas.width / 150));
      for (const s of list) drawShape(ctx, s, lw);
      if (active) drawShape(ctx, active, lw);
    },
    [drawShape],
  );

  // Load fresh high-resolution image directly from IndexedDB (never relies on an external revoked blob URL!)
  useEffect(() => {
    if (!open) return;
    let active = true;
    let ownObjectUrl = '';

    setShapes([]);
    setDrawing(null);
    setSavePromptOpen(false);
    setImageReady(false);
    setLoadError('');
    bgImageRef.current = null;

    const paintLoadedImage = (img: HTMLImageElement) => {
      if (!active) return;
      bgImageRef.current = img;
      const canvas = canvasRef.current;
      if (canvas) {
        const maxDim = 1440;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height, 1));
        canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
        redrawCanvas([], null);
      }
      setImageReady(true);
    };

    const loadImageSrc = (src: string): Promise<HTMLImageElement | null> =>
      new Promise((resolve) => {
        if (!src) {
          resolve(null);
          return;
        }
        const img = new Image();
        if (!src.startsWith('data:') && !src.startsWith('blob:')) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });

    (async () => {
      let loaded: HTMLImageElement | null = null;

      // 1. High-res full photo directly from IndexedDB
      if (captureId) {
        try {
          const local = await getLocalMedia(captureId);
          if (local?.stampedBlob && local.stampedBlob.size > 0 && active) {
            ownObjectUrl = URL.createObjectURL(local.stampedBlob);
            loaded = await loadImageSrc(ownObjectUrl);
          }
        } catch {
          // fall through to thumbnail
        }
      }

      // 2. Clean fallback to thumbnailDataUrl
      if (!loaded && fallbackImageUrl && active) {
        loaded = await loadImageSrc(fallbackImageUrl);
      }

      if (!active) return;
      if (loaded) {
        paintLoadedImage(loaded);
      } else {
        setLoadError('No se pudo cargar la imagen para editar.');
      }
    })();

    return () => {
      active = false;
      if (ownObjectUrl) URL.revokeObjectURL(ownObjectUrl);
    };
  }, [open, captureId, fallbackImageUrl, redrawCanvas]);

  useEffect(() => {
    if (open && imageReady) redrawCanvas(shapes, drawing);
  }, [shapes, drawing, open, imageReady, redrawCanvas]);

  if (!open) return null;

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!imageReady) return;
    e.preventDefault();
    const pt = getCoords(e);
    if (tool === 'text') {
      const label = textDraft.trim() || 'Revisar aquí';
      setShapes((prev) => [...prev, {tool: 'text', color, points: [pt], text: label}]);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawing({tool, color, points: [pt, pt]});
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    e.preventDefault();
    const pt = getCoords(e);
    setDrawing((prev) =>
      prev
        ? {
            ...prev,
            points:
              prev.tool === 'pen' || prev.tool === 'highlighter'
                ? [...prev.points, pt]
                : [prev.points[0], pt],
          }
        : null,
    );
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    setShapes((prev) => [...prev, drawing]);
    setDrawing(null);
  };

  const executeSave = async (mode: AnnotateSaveMode) => {
    const canvas = canvasRef.current;
    if (!canvas || !imageReady) return;
    setSaving(true);
    try {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.91);
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b || new Blob()), 'image/jpeg', 0.91),
      );
      await onSaveAnnotated(dataUrl, blob, mode);
      setSavePromptOpen(false);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 safe-area-shell flex flex-col">
      <header className="h-14 px-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-white shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar editor"
          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
        <h3 className="text-sm font-bold truncate px-2">Marcar foto · {title}</h3>
        <button
          type="button"
          disabled={saving || !imageReady}
          onClick={() => setSavePromptOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Guardando...' : 'Guardar'}</span>
        </button>
      </header>

      <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-hidden relative bg-slate-950">
        {!imageReady && !loadError && (
          <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
            <span>Cargando fotografía en alta resolución...</span>
          </div>
        )}
        {loadError && (
          <div className="text-center text-red-400 text-xs px-6 space-y-2">
            <p>{loadError}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 text-white font-semibold cursor-pointer"
            >
              Volver
            </button>
          </div>
        )}
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`max-w-full max-h-full object-contain touch-none rounded-lg border border-slate-800 cursor-crosshair shadow-xl ${
            imageReady ? 'block' : 'hidden'
          }`}
        />
      </div>

      <footer className="bg-slate-900 border-t border-slate-800 px-3 py-3 space-y-2.5 shrink-0">
        {tool === 'text' && (
          <input
            type="text"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="Escribe el texto y toca sobre la imagen..."
            className="w-full max-w-md mx-auto block rounded-lg bg-slate-800 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
          />
        )}
        <div className="max-w-xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 flex-wrap">
            {(
              [
                {id: 'pen', icon: Pencil, label: 'Lápiz'},
                {id: 'highlighter', icon: Highlighter, label: 'Subrayar'},
                {id: 'arrow', icon: ArrowUpRight, label: 'Flecha'},
                {id: 'rect', icon: Square, label: 'Cuadro'},
                {id: 'circle', icon: Circle, label: 'Círculo'},
                {id: 'text', icon: Type, label: 'Texto'},
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  title={t.label}
                  className={`min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                    tool === t.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShapes((prev) => prev.slice(0, -1))}
              disabled={shapes.length === 0}
              title="Deshacer último trazo"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShapes([])}
              disabled={shapes.length === 0}
              title="Borrar todos los trazos"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg bg-slate-800 text-red-300 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                  color === c ? 'border-white scale-115' : 'border-slate-600'
                }`}
                style={{backgroundColor: c}}
                aria-label={`Color ${c}`}
              />
            ))}
          </div>
        </div>
      </footer>

      {/* Save Mode Choice Dialog: Save Copy vs Overwrite Original */}
      {savePromptOpen && (
        <div className="fixed inset-0 z-60 bg-slate-950/80 safe-area-shell flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white text-slate-900 p-5 shadow-2xl space-y-3.5">
            <h4 className="text-base font-extrabold text-slate-900">
              ¿Cómo deseas guardar la foto marcada?
            </h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Puedes crear una copia nueva manteniendo la foto original intacta, o reemplazar la
              original con tus marcas.
            </p>
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => executeSave('copy')}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <CopyPlus className="w-4 h-4" />
                <span>Guardar copia y conservar original</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => executeSave('overwrite')}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <Replace className="w-4 h-4" />
                <span>Modificar foto original</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => setSavePromptOpen(false)}
                className="w-full py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
