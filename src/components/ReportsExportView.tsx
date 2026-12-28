import React, {useMemo, useRef, useState} from 'react';
import {
  Check,
  CloudUpload,
  FileArchive,
  FileSpreadsheet,
  FileText,
  Globe,
  ImagePlus,
  LayoutGrid,
  Link2,
  Lock,
  Share2,
} from 'lucide-react';
import type {
  AttendanceLog,
  FieldCapture,
  KmlOverlayLayer,
  Project,
  Teamspace,
} from '../types/geocam';
import {
  exportCollageImage,
  exportExcelWorkbook,
  exportKmzArchive,
  exportPdfReport,
  exportZipArchive,
  triggerBrowserDownload,
} from '../lib/exporters';
import {getPublicAppUrl} from '../lib/otaUpdater';

interface ReportsExportViewProps {
  captures: FieldCapture[];
  attendance: AttendanceLog[];
  kmlLayers: KmlOverlayLayer[];
  activeTeam: Teamspace | null;
  activeProject: Project | null;
  onImportFromAlbum: (files: FileList) => Promise<void>;
  onUploadBatchToDrive: (selectedCaptures: FieldCapture[]) => void;
  onCopyLiveShareLink: (photoCode: string) => void;
  onNotify: (msg: string) => void;
}

export const ReportsExportView: React.FC<ReportsExportViewProps> = ({
  captures,
  attendance,
  kmlLayers,
  activeTeam,
  activeProject,
  onImportFromAlbum,
  onUploadBatchToDrive,
  onCopyLiveShareLink,
  onNotify,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    captures.slice(0, 6).map((c) => c.id),
  );
  const [busyAction, setBusyAction] = useState<string>('');
  const [reportTitle, setReportTitle] = useState(
    `Informe ${activeProject?.name || 'de Campo'}`,
  );
  const albumInputRef = useRef<HTMLInputElement>(null);

  const strictCameraOnly = Boolean(
    activeTeam?.cameraOnlyStrict || activeProject?.cameraOnlyStrict,
  );

  // Group captures by date (matching Screenshot 13: "Seleccionar elementos" grouped by day)
  const groupedByDate = useMemo(() => {
    const map = new Map<string, FieldCapture[]>();
    for (const c of captures) {
      const dateStr = new Date(c.networkTimeIso || c.capturedAtIso).toLocaleDateString(
        'es-CO',
        {day: '2-digit', month: 'short', year: 'numeric'},
      );
      const list = map.get(dateStr) || [];
      list.push(c);
      map.set(dateStr, list);
    }
    return Array.from(map.entries());
  }, [captures]);

  const selectedCaptures = useMemo(
    () => captures.filter((c) => selectedIds.includes(c.id)),
    [captures, selectedIds],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === captures.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(captures.map((c) => c.id));
    }
  };

  const runExport = async (kind: 'share' | 'pdf' | 'excel' | 'collage' | 'zip' | 'kmz' | 'link' | 'drive') => {
    const target = selectedCaptures.length > 0 ? selectedCaptures : captures;
    if (target.length === 0) {
      onNotify('Selecciona al menos una captura para exportar.');
      return;
    }

    const stamp = new Date().toISOString().slice(0, 10);
    setBusyAction(kind);
    try {
      if (kind === 'pdf') {
        const blob = await exportPdfReport(target, reportTitle, activeTeam?.name || 'GeoCam');
        triggerBrowserDownload(blob, `GeoCam_Informe_${stamp}.pdf`);
        onNotify(`PDF generado con ${target.length} evidencias.`);
      } else if (kind === 'excel') {
        exportExcelWorkbook(target, attendance, `GeoCam_Reporte_${stamp}.xlsx`);
        onNotify(`Hoja Excel exportada (${target.length} filas).`);
      } else if (kind === 'collage') {
        const blob = await exportCollageImage(target, reportTitle);
        triggerBrowserDownload(blob, `GeoCam_Collage_${stamp}.jpg`);
        onNotify('Collage listo para compartir por WhatsApp.');
      } else if (kind === 'zip') {
        const blob = await exportZipArchive(target);
        triggerBrowserDownload(blob, `GeoCam_Evidencias_${stamp}.zip`);
        onNotify(`Archivo ZIP descargado con ${target.length} archivos + índice CSV.`);
      } else if (kind === 'kmz') {
        const blob = await exportKmzArchive(target, reportTitle, kmlLayers);
        triggerBrowserDownload(blob, `GeoCam_GoogleEarth_${stamp}.kmz`);
        onNotify('Paquete KMZ para Google Earth generado.');
      } else if (kind === 'link') {
        onCopyLiveShareLink(target[0].photoCode);
      } else if (kind === 'share') {
        const lines = target
          .slice(0, 5)
          .map(
            (c, i) =>
              `${i + 1}. ${c.projectName} · ${c.photoCode} · ${c.address || 'Sin dirección'}`,
          );
        const summary = `${reportTitle}\n${lines.join('\n')}\nVerificar: ${getPublicAppUrl()}/?verify=${target[0].photoCode}`;
        if (navigator.share) {
          await navigator.share({title: reportTitle, text: summary}).catch(() => {});
        } else {
          await navigator.clipboard?.writeText(summary).catch(() => {});
          onNotify('Resumen listo para pegar en WhatsApp copiado al portapapeles.');
        }
      } else if (kind === 'drive') {
        onUploadBatchToDrive(target);
      }
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#F4F6F9]">
      {/* Header matching Screenshot 13 */}
      <div className="px-4 sm:px-6 py-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Informes y Exportación ({selectedCaptures.length} seleccionadas)
          </h1>
          <p className="text-xs text-slate-500">
            Genera reportes PDF, Excel, Collage, ZIP, KMZ para Google Earth o sincroniza con Google Drive.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={reportTitle}
            onChange={(e) => setReportTitle(e.target.value)}
            placeholder="Título del informe..."
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 w-44 sm:w-56"
          />
          <button
            type="button"
            onClick={toggleSelectAll}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer"
          >
            {selectedIds.length === captures.length && captures.length > 0
              ? 'Deseleccionar'
              : 'Seleccionar todo'}
          </button>
        </div>
      </div>

      {/* Main Scrollable Selection Grid */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* "Añadir desde álbum" bar (Screenshot 13) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              ref={albumInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onImportFromAlbum(e.target.files);
                }
                e.target.value = '';
              }}
            />

            {strictCameraOnly ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span>
                  Importar desde álbum deshabilitado: la política <strong>Solo cámara GeoCam</strong> está activa.
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => albumInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-blue-500 text-xs font-semibold text-slate-800 shadow-2xs cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-blue-700" />
                <span>Añadir desde álbum</span>
              </button>
            )}
          </div>

          {groupedByDate.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Aún no hay evidencias capturadas para armar informes.
            </div>
          ) : (
            groupedByDate.map(([dateLabel, items]) => (
              <section key={dateLabel} className="space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {dateLabel} ({items.length})
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                  {items.map((cap) => {
                    const checked = selectedIds.includes(cap.id);
                    return (
                      <div
                        key={cap.id}
                        onClick={() => toggleSelect(cap.id)}
                        className={`relative aspect-[3/4] rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                          checked ? 'border-blue-600 ring-2 ring-blue-600/20' : 'border-transparent'
                        }`}
                      >
                        {cap.thumbnailDataUrl ? (
                          <img
                            src={cap.thumbnailDataUrl}
                            alt={cap.fileName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-slate-800" />
                        )}
                        <div
                          className={`absolute top-2 right-2 w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-black/40 border-white/80 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </div>
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2">
                          <p className="text-[10px] font-mono-tabular text-white truncate">
                            {cap.photoCode}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>

      {/* 8-Action Bottom Export Bar (Faithful to Screenshot 13) */}
      <footer className="bg-white border-t border-slate-200 px-3 py-3 shrink-0">
        <div className="max-w-4xl mx-auto grid grid-cols-4 sm:grid-cols-8 gap-2">
          {(
            [
              {id: 'share', label: 'Compartir', icon: Share2, tone: 'text-emerald-700'},
              {id: 'pdf', label: 'PDF', icon: FileText, tone: 'text-red-600'},
              {id: 'excel', label: 'Excel', icon: FileSpreadsheet, tone: 'text-emerald-600'},
              {id: 'collage', label: 'Collage', icon: LayoutGrid, tone: 'text-amber-600'},
              {id: 'zip', label: 'ZIP', icon: FileArchive, tone: 'text-slate-700'},
              {id: 'kmz', label: 'KMZ', icon: Globe, tone: 'text-blue-700'},
              {id: 'link', label: 'Enlace', icon: Link2, tone: 'text-indigo-700'},
              {id: 'drive', label: 'Drive', icon: CloudUpload, tone: 'text-blue-600'},
            ] as const
          ).map((action) => {
            const Icon = action.icon;
            const isBusy = busyAction === action.id;
            return (
              <button
                key={action.id}
                type="button"
                disabled={busyAction !== ''}
                onClick={() => runExport(action.id)}
                className="flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl hover:bg-slate-100 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Icon className={`w-5 h-5 ${action.tone}`} />
                <span className="text-[11px] font-semibold text-slate-700">
                  {isBusy ? '...' : action.label}
                </span>
              </button>
            );
          })}
        </div>
      </footer>
    </div>
  );
};
