import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  CloudUpload,
  Copy,
  Crop,
  CreditCard,
  Download,
  ExternalLink,
  FileArchive,
  FileDown,
  FileText,
  Flashlight,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  PenTool,
  Plus,
  Printer,
  RefreshCw,
  RotateCw,
  ScanLine,
  Search,
  Share2,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  deleteScannedDocumentLocal,
  listScannedDocumentsLocal,
  saveScannedDocumentLocal,
  type ScanFilterId,
  type ScannedDocumentRecord,
  type ScannedPageEntry,
  type ScannerFolderCategory,
  type ScanQuadPoints,
} from '../lib/offlineDb';
import {
  buildCleanScannedPdfBlob,
  buildScannedImagesZipBlob,
  composeDualIdCardPage,
  DEFAULT_DOCUMENT_QUAD,
  detectDocumentQuadFromSource,
  extractScannerOcrText,
  FULL_FRAME_QUAD,
  hashScannerPin,
  loadImageElement,
  renderScannedPageDataUrl,
  sanitizePdfFilename,
  SCAN_FILTER_OPTIONS,
  uploadScannedPdfToGoogleDrive,
} from '../lib/documentScannerEngine';
import {triggerBrowserDownload} from '../lib/exporters';
import {getUiTheme, pushGeoCamBackGuard, type UiThemePreset} from '../lib/uiTheme';
import {
  configureFastContinuousFocus,
  grabZeroLagFrame,
  setCameraTorch,
} from '../lib/cameraEngine';

interface DocumentScannerViewProps {
  uiThemePreset?: UiThemePreset;
  isSignedIn: boolean;
  driveToken: string | null;
  onRequestDriveAuth: () => Promise<string | null>;
  onBackToCamera: () => void;
  onNotify: (msg: string) => void;
}

type ScannerSubView = 'library' | 'camera' | 'crop' | 'editor';
type CaptureFlowMode = 'single' | 'batch' | 'id_card';
type EditorToolTab = 'filters' | 'ocr' | 'signature' | 'export';

const FOLDERS: Array<'Todos' | ScannerFolderCategory> = [
  'Todos',
  'General',
  'Facturas',
  'Contratos',
  'Cédulas / ID',
  'Apuntes',
];

function createDocTitle(prefix = 'Escaneo'): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${prefix}_${y}${m}${d}_${hh}${mm}`;
}

export const DocumentScannerView: React.FC<DocumentScannerViewProps> = ({
  uiThemePreset,
  isSignedIn,
  driveToken,
  onRequestDriveAuth,
  onBackToCamera,
  onNotify,
}) => {
  const uiTheme = getUiTheme(uiThemePreset);

  const [docs, setDocs] = useState<ScannedDocumentRecord[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [subView, setSubView] = useState<ScannerSubView>('library');

  // Library state
  const [activeFolder, setActiveFolder] = useState<'Todos' | ScannerFolderCategory>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteConfirmDoc, setDeleteConfirmDoc] = useState<ScannedDocumentRecord | null>(null);
  const [pinUnlockDoc, setPinUnlockDoc] = useState<ScannedDocumentRecord | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  // Active document editor state
  const [activeDoc, setActiveDoc] = useState<ScannedDocumentRecord | null>(null);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [editorTab, setEditorTab] = useState<EditorToolTab>('filters');
  const [processingPage, setProcessingPage] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  // Google Drive confirmation modal (required before Drive write)
  const [driveConfirmDoc, setDriveConfirmDoc] = useState<ScannedDocumentRecord | null>(null);
  const [driveUploading, setDriveUploading] = useState(false);

  // PIN setup modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newPinDraft, setNewPinDraft] = useState('');
  const [confirmPinDraft, setConfirmPinDraft] = useState('');

  // Camera Scanner state
  const [captureMode, setCaptureMode] = useState<CaptureFlowMode>('single');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [torchOn, setTorchOn] = useState(false);
  const [liveQuad, setLiveQuad] = useState<ScanQuadPoints>(DEFAULT_DOCUMENT_QUAD);
  const [batchPages, setBatchPages] = useState<ScannedPageEntry[]>([]);
  const [idCardFrontDataUrl, setIdCardFrontDataUrl] = useState<string | null>(null);
  const [capturingFrame, setCapturingFrame] = useState(false);
  const [appendToCurrentDoc, setAppendToCurrentDoc] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addPageFileInputRef = useRef<HTMLInputElement>(null);

  // 4-Corner Perspective Crop state
  const [cropRawDataUrl, setCropRawDataUrl] = useState<string>('');
  const [cropQuad, setCropQuad] = useState<ScanQuadPoints>(DEFAULT_DOCUMENT_QUAD);
  const [cropTargetPageId, setCropTargetPageId] = useState<string | null>(null);
  const [cropFilter, setCropFilter] = useState<ScanFilterId>('magic_color');
  const [cropRotation, setCropRotation] = useState<0 | 90 | 180 | 270>(0);
  const [draggingCorner, setDraggingCorner] = useState<keyof ScanQuadPoints | null>(null);
  const cropBoxRef = useRef<HTMLDivElement>(null);

  // Electronic Signature Pad state
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigDrawingRef = useRef(false);
  const [sigHasInk, setSigHasInk] = useState(false);
  const [sigInkColor, setSigInkColor] = useState<'#0F172A' | '#1D4ED8' | '#334155'>('#0F172A');
  const [sigPosition, setSigPosition] = useState<'br' | 'bc' | 'bl'>('br');
  const [sigSizePct, setSigSizePct] = useState<number>(30);

  // Load saved local documents on mount
  const refreshDocs = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const list = await listScannedDocumentsLocal();
      setDocs(list);
    } finally {
      setLoadingDocs(false);
    }
  }, []);

  useEffect(() => {
    void refreshDocs();
  }, [refreshDocs]);

  // Android back guard for sub-views & modals
  useEffect(() => {
    if (subView !== 'library' || deleteConfirmDoc || driveConfirmDoc || pinUnlockDoc || pinModalOpen) {
      pushGeoCamBackGuard();
    }
  }, [subView, deleteConfirmDoc, driveConfirmDoc, pinUnlockDoc, pinModalOpen]);

  useEffect(() => {
    const onBack = (e: Event) => {
      if (deleteConfirmDoc) {
        e.preventDefault();
        setDeleteConfirmDoc(null);
      } else if (driveConfirmDoc) {
        e.preventDefault();
        setDriveConfirmDoc(null);
      } else if (pinUnlockDoc) {
        e.preventDefault();
        setPinUnlockDoc(null);
      } else if (pinModalOpen) {
        e.preventDefault();
        setPinModalOpen(false);
      } else if (subView === 'crop') {
        e.preventDefault();
        setSubView(activeDoc ? 'editor' : 'library');
      } else if (subView === 'camera') {
        e.preventDefault();
        setSubView(activeDoc && appendToCurrentDoc ? 'editor' : 'library');
      } else if (subView === 'editor') {
        e.preventDefault();
        setSubView('library');
      }
    };
    window.addEventListener('geocam-back', onBack);
    return () => window.removeEventListener('geocam-back', onBack);
  }, [subView, deleteConfirmDoc, driveConfirmDoc, pinUnlockDoc, pinModalOpen, activeDoc, appendToCurrentDoc]);

  // Persist a document to local IndexedDB and update React list
  const persistDocument = useCallback(async (doc: ScannedDocumentRecord) => {
    const stamped: ScannedDocumentRecord = {
      ...doc,
      updatedAtIso: new Date().toISOString(),
    };
    await saveScannedDocumentLocal(stamped);
    setActiveDoc(stamped);
    setDocs((prev) => {
      const exists = prev.some((d) => d.id === stamped.id);
      const next = exists ? prev.map((d) => (d.id === stamped.id ? stamped : d)) : [stamped, ...prev];
      return next.sort(
        (a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime(),
      );
    });
    return stamped;
  }, []);

  // --- Camera Lifecycle for Scanner Sub-View ---
  const stopScannerCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setTorchOn(false);
  }, []);

  const startScannerCamera = useCallback(async () => {
    stopScannerCamera();
    setCameraError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Este navegador no permite acceso directo a la cámara. Puedes importar imágenes.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {ideal: 'environment'},
          width: {ideal: 1920},
          height: {ideal: 1440},
        },
        audio: false,
      });
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0] || null;
      if (track) {
        await configureFastContinuousFocus(track).catch(() => {});
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraReady(true);
    } catch {
      setCameraError(
        'No se pudo abrir la cámara trasera. Verifica permisos o importa una foto desde tu dispositivo.',
      );
    }
  }, [stopScannerCamera]);

  useEffect(() => {
    if (subView === 'camera') {
      void startScannerCamera();
      return () => stopScannerCamera();
    }
    stopScannerCamera();
    return undefined;
  }, [subView, startScannerCamera, stopScannerCamera]);

  // Live automatic edge detection overlay loop (runs smoothly at ~3fps while camera is open)
  useEffect(() => {
    if (subView !== 'camera' || !cameraReady) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.videoWidth < 60 || video.readyState < 2) return;
      try {
        const detected = detectDocumentQuadFromSource(video);
        setLiveQuad((prev) => ({
          tl: {x: prev.tl.x * 0.45 + detected.tl.x * 0.55, y: prev.tl.y * 0.45 + detected.tl.y * 0.55},
          tr: {x: prev.tr.x * 0.45 + detected.tr.x * 0.55, y: prev.tr.y * 0.45 + detected.tr.y * 0.55},
          br: {x: prev.br.x * 0.45 + detected.br.x * 0.55, y: prev.br.y * 0.45 + detected.br.y * 0.55},
          bl: {x: prev.bl.x * 0.45 + detected.bl.x * 0.55, y: prev.bl.y * 0.45 + detected.bl.y * 0.55},
        }));
      } catch {
        // ignore transient frame error
      }
    }, 340);
    return () => window.clearInterval(timer);
  }, [subView, cameraReady]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0] || null;
    if (!track) return;
    const next = !torchOn;
    const ok = await setCameraTorch(track, next);
    if (ok) {
      setTorchOn(next);
    } else {
      onNotify('La linterna LED no está disponible en esta cámara.');
    }
  };

  // Helper: convert grabbed video/bitmap to clean JPEG data URL (ZERO watermark)
  const grabCleanCameraDataUrl = async (): Promise<string | null> => {
    const video = videoRef.current;
    const track = streamRef.current?.getVideoTracks()[0] || null;
    if (!video || video.videoWidth === 0) return null;
    const frame = await grabZeroLagFrame(track, video);
    const canvas = document.createElement('canvas');
    if (frame && 'width' in frame && frame.width > 0) {
      const scale = Math.min(1, 2048 / Math.max(frame.width, frame.height));
      canvas.width = Math.round(frame.width * scale);
      canvas.height = Math.round(frame.height * scale);
      canvas.getContext('2d')!.drawImage(frame, 0, 0, canvas.width, canvas.height);
      if (typeof ImageBitmap !== 'undefined' && frame instanceof ImageBitmap) {
        frame.close();
      }
    } else {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    return canvas.toDataURL('image/jpeg', 0.92);
  };

  // Start a new scan flow
  const openCameraScanner = (mode: CaptureFlowMode, append = false) => {
    setCaptureMode(mode);
    setAppendToCurrentDoc(append);
    setBatchPages([]);
    setIdCardFrontDataUrl(null);
    setLiveQuad(DEFAULT_DOCUMENT_QUAD);
    setSubView('camera');
  };

  // Capture shutter in Scanner Camera
  const handleScannerShutter = async () => {
    if (capturingFrame || !cameraReady) return;
    setCapturingFrame(true);
    try {
      const rawDataUrl = await grabCleanCameraDataUrl();
      if (!rawDataUrl) {
        onNotify('Espera un momento a que la cámara enfoque.');
        return;
      }

      const img = await loadImageElement(rawDataUrl);
      const autoQuad = detectDocumentQuadFromSource(img);

      if (captureMode === 'id_card') {
        // 2-sided ID card flow
        const enhancedSide = await renderScannedPageDataUrl({
          rawDataUrl,
          quad: autoQuad,
          filter: 'magic_color',
          rotation: 0,
        });
        if (!idCardFrontDataUrl) {
          setIdCardFrontDataUrl(enhancedSide);
          onNotify('Frente capturado. Ahora escanea el reverso de la cédula o documento.');
          return;
        }
        // Compose front + back onto single A4 page
        const composed = await composeDualIdCardPage(idCardFrontDataUrl, enhancedSide);
        const page: ScannedPageEntry = {
          id: `pg_${Date.now().toString(36)}`,
          rawDataUrl: composed,
          processedDataUrl: composed,
          quad: {...FULL_FRAME_QUAD},
          filter: 'original',
          rotation: 0,
          brightness: 0,
          contrast: 0,
          createdAtIso: new Date().toISOString(),
        };
        setIdCardFrontDataUrl(null);
        await commitNewPages([page], 'Cédulas / ID', 'Cedula_ID');
        return;
      }

      if (captureMode === 'batch') {
        // Auto-crop and queue in batch without leaving camera
        const processed = await renderScannedPageDataUrl({
          rawDataUrl,
          quad: autoQuad,
          filter: 'magic_color',
          rotation: 0,
        });
        const newPage: ScannedPageEntry = {
          id: `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
          rawDataUrl,
          processedDataUrl: processed,
          quad: autoQuad,
          filter: 'magic_color',
          rotation: 0,
          brightness: 0,
          contrast: 0,
          createdAtIso: new Date().toISOString(),
        };
        setBatchPages((prev) => [...prev, newPage]);
        onNotify(`Página ${batchPages.length + 1} agregada al lote.`);
        return;
      }

      // Single page mode -> go straight to 4-corner interactive crop editor
      setCropRawDataUrl(rawDataUrl);
      setCropQuad(autoQuad);
      setCropTargetPageId(null);
      setCropFilter('magic_color');
      setCropRotation(0);
      setSubView('crop');
    } catch {
      onNotify('No se pudo procesar la captura del escáner.');
    } finally {
      setCapturingFrame(false);
    }
  };

  // Commit 1 or more newly scanned pages into either activeDoc (if appending) or a brand new document
  const commitNewPages = async (
    newPages: ScannedPageEntry[],
    defaultFolder: ScannerFolderCategory = 'General',
    titlePrefix = 'Documento',
  ) => {
    if (newPages.length === 0) return;

    if (appendToCurrentDoc && activeDoc) {
      const updated: ScannedDocumentRecord = {
        ...activeDoc,
        pages: [...activeDoc.pages, ...newPages],
      };
      await persistDocument(updated);
      setActivePageIndex(updated.pages.length - 1);
      setAppendToCurrentDoc(false);
      setEditorTab('filters');
      setSubView('editor');
      onNotify(`${newPages.length} página(s) agregada(s) al documento.`);
      return;
    }

    const nowIso = new Date().toISOString();
    const created: ScannedDocumentRecord = {
      id: `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: createDocTitle(titlePrefix),
      folder: defaultFolder,
      pages: newPages,
      pageSize: 'a4',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    await persistDocument(created);
    setActivePageIndex(0);
    setEditorTab('filters');
    setSubView('editor');
    onNotify('Documento escaneado y guardado localmente (sin marca de agua).');
  };

  // Import images from device storage (supports single or multi-page import)
  const handleImportImageFiles = async (
    files: FileList | null,
    append = false,
  ) => {
    if (!files || files.length === 0) return;
    setProcessingPage(true);
    try {
      const list = Array.from(files).slice(0, 20);
      const readAsDataUrl = (file: File) =>
        new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.onerror = () => reject(new Error('read_err'));
          r.readAsDataURL(file);
        });

      if (list.length === 1) {
        const rawDataUrl = await readAsDataUrl(list[0]);
        const img = await loadImageElement(rawDataUrl);
        const autoQuad = detectDocumentQuadFromSource(img);
        setAppendToCurrentDoc(append);
        setCropRawDataUrl(rawDataUrl);
        setCropQuad(autoQuad);
        setCropTargetPageId(null);
        setCropFilter('magic_color');
        setCropRotation(0);
        setSubView('crop');
        return;
      }

      // Multi-file batch import -> auto-detect borders & enhance with Magic Color
      const pages: ScannedPageEntry[] = [];
      for (const file of list) {
        const rawDataUrl = await readAsDataUrl(file);
        const img = await loadImageElement(rawDataUrl);
        const autoQuad = detectDocumentQuadFromSource(img);
        const processedDataUrl = await renderScannedPageDataUrl({
          rawDataUrl,
          quad: autoQuad,
          filter: 'magic_color',
          rotation: 0,
        });
        pages.push({
          id: `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          rawDataUrl,
          processedDataUrl,
          quad: autoQuad,
          filter: 'magic_color',
          rotation: 0,
          brightness: 0,
          contrast: 0,
          createdAtIso: new Date().toISOString(),
        });
      }
      setAppendToCurrentDoc(append);
      await commitNewPages(pages, 'General', 'Lote');
    } catch {
      onNotify('No se pudieron importar las imágenes seleccionadas.');
    } finally {
      setProcessingPage(false);
    }
  };

  // --- 4-Corner Perspective Crop Drag Handlers ---
  const updateCornerFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      if (!draggingCorner || !cropBoxRef.current) return;
      const rect = cropBoxRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
      const y = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
      setCropQuad((prev) => ({
        ...prev,
        [draggingCorner]: {x, y},
      }));
    },
    [draggingCorner],
  );

  useEffect(() => {
    if (!draggingCorner) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      updateCornerFromPointer(e.clientX, e.clientY);
    };
    const onUp = () => setDraggingCorner(null);
    window.addEventListener('pointermove', onMove, {passive: false});
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingCorner, updateCornerFromPointer]);

  const handleApplyCrop = async () => {
    if (!cropRawDataUrl || processingPage) return;
    setProcessingPage(true);
    try {
      const targetExisting =
        cropTargetPageId && activeDoc
          ? activeDoc.pages.find((p) => p.id === cropTargetPageId) || null
          : null;

      const processedDataUrl = await renderScannedPageDataUrl({
        rawDataUrl: cropRawDataUrl,
        quad: cropQuad,
        filter: targetExisting ? targetExisting.filter : cropFilter,
        rotation: cropRotation,
        brightness: targetExisting?.brightness ?? 0,
        contrast: targetExisting?.contrast ?? 0,
        signature: targetExisting?.signature ?? null,
      });

      if (targetExisting && activeDoc) {
        const updatedPages = activeDoc.pages.map((p) =>
          p.id === targetExisting.id
            ? {...p, quad: cropQuad, rotation: cropRotation, processedDataUrl}
            : p,
        );
        await persistDocument({...activeDoc, pages: updatedPages});
        setSubView('editor');
        onNotify('Recorte de perspectiva actualizado.');
        return;
      }

      const newPage: ScannedPageEntry = {
        id: `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        rawDataUrl: cropRawDataUrl,
        processedDataUrl,
        quad: cropQuad,
        filter: cropFilter,
        rotation: cropRotation,
        brightness: 0,
        contrast: 0,
        createdAtIso: new Date().toISOString(),
      };
      await commitNewPages([newPage], 'General', 'Escaneo');
    } catch {
      onNotify('Error al enderezar la perspectiva del documento.');
    } finally {
      setProcessingPage(false);
    }
  };

  // --- Editor Operations (Filters, Rotate, Brightness/Contrast, Reorder, Signature, OCR) ---
  const currentPage = activeDoc?.pages[activePageIndex] || null;

  const updateCurrentPageRender = async (patch: Partial<ScannedPageEntry>) => {
    if (!activeDoc || !currentPage || processingPage) return;
    setProcessingPage(true);
    try {
      const nextPage: ScannedPageEntry = {...currentPage, ...patch};
      const processedDataUrl = await renderScannedPageDataUrl({
        rawDataUrl: nextPage.rawDataUrl,
        quad: nextPage.quad,
        filter: nextPage.filter,
        rotation: nextPage.rotation,
        brightness: nextPage.brightness,
        contrast: nextPage.contrast,
        signature: nextPage.signature ?? null,
      });
      const finalPage = {...nextPage, processedDataUrl};
      const nextPages = activeDoc.pages.map((p, idx) => (idx === activePageIndex ? finalPage : p));
      await persistDocument({...activeDoc, pages: nextPages});
    } catch {
      onNotify('No se pudo aplicar el filtro a esta página.');
    } finally {
      setProcessingPage(false);
    }
  };

  const handleApplyFilterToAllPages = async (filter: ScanFilterId) => {
    if (!activeDoc || processingPage) return;
    setProcessingPage(true);
    try {
      const nextPages: ScannedPageEntry[] = [];
      for (const p of activeDoc.pages) {
        const processedDataUrl = await renderScannedPageDataUrl({
          rawDataUrl: p.rawDataUrl,
          quad: p.quad,
          filter,
          rotation: p.rotation,
          brightness: p.brightness,
          contrast: p.contrast,
          signature: p.signature ?? null,
        });
        nextPages.push({...p, filter, processedDataUrl});
      }
      await persistDocument({...activeDoc, pages: nextPages});
      onNotify('Filtro aplicado a todas las páginas.');
    } finally {
      setProcessingPage(false);
    }
  };

  const handleMovePage = async (direction: -1 | 1) => {
    if (!activeDoc) return;
    const targetIdx = activePageIndex + direction;
    if (targetIdx < 0 || targetIdx >= activeDoc.pages.length) return;
    const nextPages = [...activeDoc.pages];
    const [moved] = nextPages.splice(activePageIndex, 1);
    nextPages.splice(targetIdx, 0, moved);
    await persistDocument({...activeDoc, pages: nextPages});
    setActivePageIndex(targetIdx);
  };

  const handleDeleteCurrentPage = async () => {
    if (!activeDoc || activeDoc.pages.length <= 1) {
      onNotify('Un documento debe tener al menos 1 página. Puedes eliminar el documento desde la biblioteca.');
      return;
    }
    const nextPages = activeDoc.pages.filter((_, idx) => idx !== activePageIndex);
    await persistDocument({...activeDoc, pages: nextPages});
    setActivePageIndex(Math.max(0, activePageIndex - 1));
    onNotify('Página eliminada.');
  };

  // --- OCR Extraction via Server-Side Gemini ---
  const handleRunOcr = async (allPages = false) => {
    if (!activeDoc || !currentPage || ocrBusy) return;
    setOcrBusy(true);
    try {
      if (!allPages) {
        const res = await extractScannerOcrText(currentPage.processedDataUrl);
        const nextPages = activeDoc.pages.map((p, idx) =>
          idx === activePageIndex ? {...p, ocrText: res.text} : p,
        );
        const combined = nextPages
          .map((p, i) => (p.ocrText ? `--- Página ${i + 1} ---\n${p.ocrText}` : ''))
          .filter(Boolean)
          .join('\n\n');
        await persistDocument({...activeDoc, pages: nextPages, ocrCombinedText: combined});
        onNotify(`Texto extraído (${res.documentType || 'Documento'}).`);
      } else {
        const nextPages = [...activeDoc.pages];
        for (let i = 0; i < nextPages.length; i++) {
          const res = await extractScannerOcrText(nextPages[i].processedDataUrl);
          nextPages[i] = {...nextPages[i], ocrText: res.text};
        }
        const combined = nextPages
          .map((p, i) => (p.ocrText ? `--- Página ${i + 1} ---\n${p.ocrText}` : ''))
          .filter(Boolean)
          .join('\n\n');
        await persistDocument({...activeDoc, pages: nextPages, ocrCombinedText: combined});
        onNotify(`OCR completado en ${nextPages.length} página(s).`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'No se pudo ejecutar el OCR.';
      onNotify(msg);
    } finally {
      setOcrBusy(false);
    }
  };

  // --- Signature Pad Drawing ---
  const getSigPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    sigDrawingRef.current = true;
    const ctx = canvas.getContext('2d')!;
    const pt = getSigPoint(e);
    ctx.strokeStyle = sigInkColor;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    setSigHasInk(true);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!sigDrawingRef.current || !sigCanvasRef.current) return;
    const ctx = sigCanvasRef.current.getContext('2d')!;
    const pt = getSigPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleSigPointerUp = () => {
    sigDrawingRef.current = false;
  };

  const handleClearSignaturePad = () => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setSigHasInk(false);
  };

  const handleStampSignatureOnPage = async () => {
    const canvas = sigCanvasRef.current;
    if (!canvas || !sigHasInk) {
      onNotify('Dibuja tu firma primero en el recuadro.');
      return;
    }
    const sigDataUrl = canvas.toDataURL('image/png');
    const xPct = sigPosition === 'bl' ? 24 : sigPosition === 'bc' ? 50 : 76;
    await updateCurrentPageRender({
      signature: {
        dataUrl: sigDataUrl,
        xPct,
        yPct: 86,
        widthPct: sigSizePct,
      },
    });
    onNotify('Firma electrónica aplicada sobre la página.');
  };

  // --- Exports (Clean PDF, Native Share, JPG/ZIP, Print, Google Drive) ---
  const handleDownloadPdf = async (doc: ScannedDocumentRecord) => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const pdfBlob = await buildCleanScannedPdfBlob(doc);
      triggerBrowserDownload(pdfBlob, `${sanitizePdfFilename(doc.title)}.pdf`);
      onNotify('PDF limpio descargado (sin marca de agua).');
    } catch {
      onNotify('No se pudo generar el PDF.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleSharePdf = async (doc: ScannedDocumentRecord) => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const pdfBlob = await buildCleanScannedPdfBlob(doc);
      const fileName = `${sanitizePdfFilename(doc.title)}.pdf`;
      const file = new File([pdfBlob], fileName, {type: 'application/pdf'});
      const nav = navigator as Navigator & {canShare?: (d: {files?: File[]}) => boolean};
      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({files: [file]}))) {
        await nav.share({
          title: doc.title,
          text: `Documento escaneado: ${doc.title}`,
          files: [file],
        });
      } else {
        triggerBrowserDownload(pdfBlob, fileName);
        onNotify('PDF descargado para compartir desde tu dispositivo.');
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      onNotify('No se pudo abrir el menú compartir.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadImages = async (doc: ScannedDocumentRecord) => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      if (doc.pages.length === 1) {
        const res = await fetch(doc.pages[0].processedDataUrl);
        const blob = await res.blob();
        triggerBrowserDownload(blob, `${sanitizePdfFilename(doc.title)}.jpg`);
        onNotify('Imagen JPG limpia descargada.');
      } else {
        const zipBlob = await buildScannedImagesZipBlob(doc);
        triggerBrowserDownload(zipBlob, `${sanitizePdfFilename(doc.title)}_imagenes.zip`);
        onNotify(`Paquete ZIP con ${doc.pages.length} imágenes descargado.`);
      }
    } catch {
      onNotify('No se pudieron descargar las imágenes.');
    } finally {
      setExportBusy(false);
    }
  };

  const handlePrintPdf = async (doc: ScannedDocumentRecord) => {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const pdfBlob = await buildCleanScannedPdfBlob(doc);
      const url = URL.createObjectURL(pdfBlob);
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.src = url;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          triggerBrowserDownload(pdfBlob, `${sanitizePdfFilename(doc.title)}.pdf`);
        }
        window.setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      };
      document.body.appendChild(iframe);
    } catch {
      onNotify('No se pudo preparar la impresión.');
    } finally {
      setExportBusy(false);
    }
  };

  const executeConfirmedDriveUpload = async () => {
    if (!driveConfirmDoc || driveUploading) return;
    setDriveUploading(true);
    try {
      let token = driveToken;
      if (!token) {
        token = await onRequestDriveAuth();
      }
      if (!token) {
        onNotify(
          'Tu documento sigue guardado localmente en este dispositivo. Inicia sesión con Google para respaldarlo en Drive.',
        );
        setDriveConfirmDoc(null);
        return;
      }

      const pdfBlob = await buildCleanScannedPdfBlob(driveConfirmDoc);
      const uploaded = await uploadScannedPdfToGoogleDrive(token, driveConfirmDoc, pdfBlob);
      const updated: ScannedDocumentRecord = {
        ...driveConfirmDoc,
        driveFileId: uploaded.fileId,
        driveWebViewLink: uploaded.webViewLink,
        driveSyncedAtIso: new Date().toISOString(),
      };
      await persistDocument(updated);
      onNotify(`PDF guardado en Google Drive (GeoCam / Escáner PDF).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_UNAUTHORIZED') {
        onNotify('Sesión de Google Drive expirada. Vuelve a conectar tu cuenta Google.');
      } else {
        onNotify('No se pudo subir a Google Drive. El documento permanece guardado localmente.');
      }
    } finally {
      setDriveUploading(false);
      setDriveConfirmDoc(null);
    }
  };

  // --- PIN Security Handlers ---
  const handleSavePinLock = async () => {
    if (!activeDoc) return;
    if (newPinDraft.trim().length < 4) {
      onNotify('El PIN debe tener al menos 4 dígitos.');
      return;
    }
    if (newPinDraft !== confirmPinDraft) {
      onNotify('Los códigos PIN no coinciden.');
      return;
    }
    const hash = await hashScannerPin(newPinDraft);
    await persistDocument({...activeDoc, pinHash: hash});
    setNewPinDraft('');
    setConfirmPinDraft('');
    setPinModalOpen(false);
    onNotify('Documento protegido con código PIN.');
  };

  const handleRemovePinLock = async () => {
    if (!activeDoc) return;
    await persistDocument({...activeDoc, pinHash: undefined});
    setPinModalOpen(false);
    onNotify('Protección PIN removida.');
  };

  const handleTryOpenDocument = (doc: ScannedDocumentRecord) => {
    if (doc.pinHash) {
      setPinUnlockDoc(doc);
      setPinInput('');
      setPinError('');
      return;
    }
    setActiveDoc(doc);
    setActivePageIndex(0);
    setEditorTab('filters');
    setSubView('editor');
  };

  const handleVerifyUnlockPin = async () => {
    if (!pinUnlockDoc?.pinHash) return;
    const hash = await hashScannerPin(pinInput);
    if (hash !== pinUnlockDoc.pinHash) {
      setPinError('Código PIN incorrecto.');
      return;
    }
    const unlocked = pinUnlockDoc;
    setPinUnlockDoc(null);
    setPinInput('');
    setPinError('');
    setActiveDoc(unlocked);
    setActivePageIndex(0);
    setEditorTab('filters');
    setSubView('editor');
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter((d) => {
      if (activeFolder !== 'Todos' && d.folder !== activeFolder) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.folder.toLowerCase().includes(q) ||
        (d.ocrCombinedText || '').toLowerCase().includes(q)
      );
    });
  }, [docs, activeFolder, searchQuery]);

  // ============================================================================
  // SUBVIEW 1: LIVE SCANNER CAMERA (Auto Edge Detection + Batch + ID Card Mode)
  // ============================================================================
  if (subView === 'camera') {
    const polyPoints = `${liveQuad.tl.x * 100},${liveQuad.tl.y * 100} ${liveQuad.tr.x * 100},${
      liveQuad.tr.y * 100
    } ${liveQuad.br.x * 100},${liveQuad.br.y * 100} ${liveQuad.bl.x * 100},${liveQuad.bl.y * 100}`;

    return (
      <div className="h-full w-full bg-[#070B12] text-white flex flex-col overflow-hidden select-none">
        {/* Scanner Top Bar */}
        <header className="h-14 px-3 bg-[#0B101B] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSubView(activeDoc && appendToCurrentDoc ? 'editor' : 'library')}
            className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Volver</span>
          </button>

          <div className="text-center min-w-0">
            <p className="text-xs font-extrabold tracking-tight truncate">
              {captureMode === 'id_card'
                ? idCardFrontDataUrl
                  ? 'Cédula · Paso 2: Reverso'
                  : 'Cédula · Paso 1: Frente'
                : captureMode === 'batch'
                ? `Escaneo en Lote (${batchPages.length})`
                : 'Escáner de Documentos'}
            </p>
            <p className="text-[10px] text-slate-400">Sin marca de agua · Detección automática</p>
          </div>

          <button
            type="button"
            onClick={handleToggleTorch}
            aria-label="Linterna"
            style={torchOn ? {background: uiTheme.activeBg} : undefined}
            className={`w-10 h-10 rounded-xl flex items-center justify-center border cursor-pointer ${
              torchOn ? 'border-transparent text-white' : 'bg-white/10 border-white/10 text-slate-200'
            }`}
          >
            <Flashlight className="w-4 h-4" />
          </button>
        </header>

        {/* Live Optical Viewfinder with Real-Time Document Edge Polygon */}
        <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover ${cameraReady ? 'opacity-100' : 'opacity-0'}`}
          />

          {/* Detected Paper Edges SVG Overlay */}
          {cameraReady && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <polygon
                points={polyPoints}
                fill={uiTheme.softBg}
                stroke={uiTheme.secondary}
                strokeWidth="0.65"
                vectorEffect="non-scaling-stroke"
              />
              {(['tl', 'tr', 'br', 'bl'] as const).map((k) => (
                <circle
                  key={k}
                  cx={liveQuad[k].x * 100}
                  cy={liveQuad[k].y * 100}
                  r="1.3"
                  fill="#FFFFFF"
                  stroke={uiTheme.primary}
                  strokeWidth="0.5"
                />
              ))}
            </svg>
          )}

          {/* ID Card Framing Guide */}
          {cameraReady && captureMode === 'id_card' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="w-full max-w-sm aspect-[1.58/1] rounded-2xl border-2 border-dashed border-white/80 bg-black/15 flex items-end justify-center pb-3">
                <span className="px-3 py-1 rounded-lg bg-slate-950/75 text-[11px] font-bold text-white">
                  {idCardFrontDataUrl
                    ? 'Alinea el REVERSO de la cédula aquí'
                    : 'Alinea el FRENTE de la cédula aquí'}
                </span>
              </div>
            </div>
          )}

          {cameraError && (
            <div className="absolute inset-0 bg-slate-950/92 flex flex-col items-center justify-center p-6 text-center gap-3">
              <ScanLine className="w-10 h-10" style={{color: uiTheme.secondary}} />
              <p className="text-sm font-bold text-white max-w-xs">{cameraError}</p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{background: uiTheme.activeBg}}
                className="px-5 py-2.5 rounded-xl text-xs font-extrabold text-white cursor-pointer"
              >
                Importar imagen desde galería
              </button>
            </div>
          )}
        </div>

        {/* Scanner Bottom Dock */}
        <div className="bg-[#0B101B] border-t border-white/10 px-4 pt-3 pb-4 shrink-0 space-y-3">
          {/* Capture Mode Segmented Control */}
          <div className="max-w-md mx-auto grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.07]">
            {[
              {id: 'single' as const, label: 'Hoja única'},
              {id: 'batch' as const, label: 'Lote multipágina'},
              {id: 'id_card' as const, label: 'Cédula (2 caras)'},
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setCaptureMode(m.id);
                  setIdCardFrontDataUrl(null);
                }}
                style={captureMode === m.id ? {background: uiTheme.activeBg} : undefined}
                className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  captureMode === m.id ? 'text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Shutter Row */}
          <div className="max-w-md mx-auto flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center gap-1 min-w-[68px] cursor-pointer"
            >
              <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center">
                <Upload className="w-5 h-5 text-slate-200" />
              </div>
              <span className="text-[11px] font-semibold text-slate-300">Importar</span>
            </button>

            <button
              type="button"
              disabled={!cameraReady || capturingFrame}
              onClick={() => void handleScannerShutter()}
              aria-label="Capturar página"
              style={{
                background: uiTheme.activeBg,
                boxShadow: `0 6px 24px ${uiTheme.glow}`,
              }}
              className="w-[74px] h-[74px] rounded-full p-[3px] flex items-center justify-center active:scale-92 transition-transform disabled:opacity-50 cursor-pointer"
            >
              <span className="w-full h-full rounded-full bg-[#0B101B] p-1 flex items-center justify-center">
                <span className="w-full h-full rounded-full bg-white flex items-center justify-center">
                  {capturingFrame ? (
                    <Loader2 className="w-6 h-6 animate-spin text-slate-900" />
                  ) : (
                    <ScanLine className="w-6 h-6 text-slate-900" />
                  )}
                </span>
              </span>
            </button>

            {captureMode === 'batch' && batchPages.length > 0 ? (
              <button
                type="button"
                onClick={() => void commitNewPages(batchPages, 'General', 'Lote')}
                style={{background: uiTheme.activeBg}}
                className="min-w-[68px] px-3 py-2.5 rounded-2xl text-xs font-extrabold text-white flex items-center justify-center gap-1.5 shadow-lg cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Listo ({batchPages.length})</span>
              </button>
            ) : (
              <div className="min-w-[68px] flex flex-col items-center gap-1 opacity-75">
                <div className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-xs font-mono-tabular font-bold">
                  {captureMode === 'id_card' ? (idCardFrontDataUrl ? '1/2' : '0/2') : 'PDF'}
                </div>
                <span className="text-[11px] font-semibold text-slate-400">Limpio</span>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleImportImageFiles(e.target.files, appendToCurrentDoc);
              e.target.value = '';
            }}
          />
        </div>
      </div>
    );
  }

  // ============================================================================
  // SUBVIEW 2: 4-CORNER PERSPECTIVE CROPPER
  // ============================================================================
  if (subView === 'crop') {
    const polyPts = `${cropQuad.tl.x * 100},${cropQuad.tl.y * 100} ${cropQuad.tr.x * 100},${
      cropQuad.tr.y * 100
    } ${cropQuad.br.x * 100},${cropQuad.br.y * 100} ${cropQuad.bl.x * 100},${cropQuad.bl.y * 100}`;

    return (
      <div className="h-full w-full bg-[#090D16] text-white flex flex-col overflow-hidden select-none">
        <header className="h-14 px-3 bg-[#0E1422] border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSubView(activeDoc ? 'editor' : 'library')}
            className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Cancelar</span>
          </button>
          <p className="text-sm font-extrabold tracking-tight">Ajustar Bordes</p>
          <button
            type="button"
            disabled={processingPage}
            onClick={() => void handleApplyCrop()}
            style={{background: uiTheme.activeBg}}
            className="min-h-[40px] px-4 rounded-xl text-xs font-extrabold text-white flex items-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer"
          >
            {processingPage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            <span>Aplicar</span>
          </button>
        </header>

        {/* Interactive Image + Draggable 4-Corner Quad */}
        <div className="flex-1 min-h-0 p-4 flex items-center justify-center overflow-hidden">
          <div
            ref={cropBoxRef}
            className="relative max-h-full max-w-full inline-block touch-none"
          >
            <img
              src={cropRawDataUrl}
              alt="Recorte de documento"
              draggable={false}
              className="max-h-[68vh] max-w-full rounded-xl block select-none"
            />

            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
            >
              <polygon
                points={polyPts}
                fill={uiTheme.softBg}
                stroke={uiTheme.secondary}
                strokeWidth="0.7"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {(['tl', 'tr', 'br', 'bl'] as const).map((corner) => (
              <button
                key={corner}
                type="button"
                aria-label={`Mover esquina ${corner}`}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDraggingCorner(corner);
                }}
                style={{
                  left: `${cropQuad[corner].x * 100}%`,
                  top: `${cropQuad[corner].y * 100}%`,
                  borderColor: uiTheme.primary,
                  boxShadow: `0 0 0 4px rgba(255,255,255,0.28), 0 4px 12px rgba(0,0,0,0.45)`,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 border-[3px] flex items-center justify-center cursor-grab active:cursor-grabbing active:scale-115 transition-transform touch-none"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full"
                  style={{backgroundColor: uiTheme.primary}}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Crop Toolbar */}
        <div className="bg-[#0E1422] border-t border-white/10 px-4 py-3 shrink-0">
          <div className="max-w-lg mx-auto flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={async () => {
                const img = await loadImageElement(cropRawDataUrl);
                setCropQuad(detectDocumentQuadFromSource(img));
                onNotify('Bordes detectados automáticamente.');
              }}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-4 h-4" style={{color: uiTheme.secondary}} />
              <span>Auto-bordes</span>
            </button>
            <button
              type="button"
              onClick={() => setCropQuad({...FULL_FRAME_QUAD})}
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="w-4 h-4" />
              <span>Hoja completa</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setCropRotation((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270))
              }
              className="flex-1 min-h-[42px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCw className="w-4 h-4" />
              <span>Rotar {cropRotation}°</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // SUBVIEW 3: MULTI-PAGE DOCUMENT STUDIO (Filters, OCR, Signature, Export & Drive)
  // ============================================================================
  if (subView === 'editor' && activeDoc && currentPage) {
    return (
      <div className="h-full w-full bg-[#F4F6F9] text-slate-900 flex flex-col overflow-hidden">
        {/* Clean Editor Top Bar */}
        <header className="h-14 px-3 sm:px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSubView('library')}
              className="min-h-[40px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Documentos</span>
            </button>
            <input
              type="text"
              value={activeDoc.title}
              onChange={(e) => {
                const nextTitle = e.target.value;
                setActiveDoc((prev) => (prev ? {...prev, title: nextTitle} : prev));
              }}
              onBlur={() => {
                if (activeDoc) void persistDocument(activeDoc);
              }}
              aria-label="Nombre del documento"
              className="min-w-0 flex-1 max-w-xs text-sm font-extrabold text-slate-900 bg-transparent border-b border-transparent focus:border-slate-400 focus:outline-none px-1 py-1 truncate"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDriveConfirmDoc(activeDoc)}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <CloudUpload className="w-4 h-4" style={{color: uiTheme.primary}} />
              <span className="hidden sm:inline">Drive</span>
            </button>
            <button
              type="button"
              disabled={exportBusy}
              onClick={() => void handleDownloadPdf(activeDoc)}
              style={{background: uiTheme.activeBg}}
              className="min-h-[38px] px-3.5 rounded-xl text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {exportBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
              <span>PDF</span>
            </button>
          </div>
        </header>

        {/* Responsive Workspace: Preview Stage + Right Tools Panel */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left / Main Document Page Canvas + Page Rail */}
          <div className="flex-1 min-h-0 flex flex-col bg-[#E8ECF2] overflow-hidden">
            {/* Active Page Preview */}
            <div className="flex-1 min-h-0 p-3 sm:p-5 flex items-center justify-center relative overflow-hidden">
              <div className="relative max-h-full max-w-full flex items-center justify-center">
                <img
                  src={currentPage.processedDataUrl}
                  alt={`Página ${activePageIndex + 1}`}
                  className="max-h-[44vh] lg:max-h-[68vh] max-w-full rounded-lg shadow-xl border border-slate-300/80 bg-white object-contain"
                />
                {processingPage && (
                  <div className="absolute inset-0 bg-slate-950/45 backdrop-blur-[1px] rounded-lg flex flex-col items-center justify-center gap-2 text-white">
                    <Loader2 className="w-7 h-7 animate-spin" />
                    <span className="text-xs font-bold">Mejorando documento...</span>
                  </div>
                )}
              </div>

              {/* Quick Floating Page Controls */}
              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                <button
                  type="button"
                  title="Recortar 4 esquinas"
                  onClick={() => {
                    setCropRawDataUrl(currentPage.rawDataUrl);
                    setCropQuad(currentPage.quad);
                    setCropTargetPageId(currentPage.id);
                    setCropFilter(currentPage.filter);
                    setCropRotation(currentPage.rotation);
                    setSubView('crop');
                  }}
                  className="w-9 h-9 rounded-xl bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-sm flex items-center justify-center cursor-pointer"
                >
                  <Crop className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Rotar 90°"
                  onClick={() =>
                    void updateCurrentPageRender({
                      rotation: (((currentPage.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                    })
                  }
                  className="w-9 h-9 rounded-xl bg-white/95 hover:bg-white text-slate-800 border border-slate-200 shadow-sm flex items-center justify-center cursor-pointer"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Eliminar página"
                  onClick={() => void handleDeleteCurrentPage()}
                  className="w-9 h-9 rounded-xl bg-white/95 hover:bg-rose-50 text-rose-600 border border-slate-200 shadow-sm flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Bottom Multi-Page Thumbnail Strip */}
            <div className="px-3 py-2.5 bg-white border-t border-slate-200 flex items-center gap-2 overflow-x-auto shrink-0">
              {activeDoc.pages.map((p, idx) => {
                const selected = idx === activePageIndex;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivePageIndex(idx)}
                    style={selected ? {borderColor: uiTheme.primary} : undefined}
                    className={`relative w-12 h-16 rounded-lg overflow-hidden border-2 shrink-0 transition-transform cursor-pointer ${
                      selected ? 'scale-105 shadow-md' : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={p.processedDataUrl}
                      alt={`Miniatura ${idx + 1}`}
                      className="w-full h-full object-cover bg-white"
                    />
                    <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-slate-900/80 text-white text-[9px] font-mono-tabular font-bold">
                      {idx + 1}
                    </span>
                  </button>
                );
              })}

              {/* Add Page via Camera */}
              <button
                type="button"
                onClick={() => openCameraScanner('single', true)}
                style={{borderColor: uiTheme.softBorder, color: uiTheme.textOnLight}}
                className="w-12 h-16 rounded-lg border-2 border-dashed bg-slate-50 hover:bg-slate-100 flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                title="Escanear nueva página con cámara"
              >
                <Camera className="w-4 h-4" />
                <span className="text-[9px] font-bold">+ Hoja</span>
              </button>

              {/* Add Page via Image File */}
              <button
                type="button"
                onClick={() => addPageFileInputRef.current?.click()}
                className="w-12 h-16 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-600 flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                title="Importar página desde archivo"
              >
                <Plus className="w-4 h-4" />
                <span className="text-[9px] font-bold">Galería</span>
              </button>

              {/* Reorder Arrows when multi-page */}
              {activeDoc.pages.length > 1 && (
                <div className="ml-auto flex items-center gap-1 pl-2 border-l border-slate-200 shrink-0">
                  <button
                    type="button"
                    disabled={activePageIndex === 0}
                    onClick={() => void handleMovePage(-1)}
                    aria-label="Mover página a la izquierda"
                    className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activePageIndex >= activeDoc.pages.length - 1}
                    onClick={() => void handleMovePage(1)}
                    aria-label="Mover página a la derecha"
                    className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <input
                ref={addPageFileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleImportImageFiles(e.target.files, true);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* Right / Bottom Tools Drawer */}
          <div className="lg:w-[390px] xl:w-[420px] shrink-0 bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col max-h-[46vh] lg:max-h-none">
            {/* Tool Tabs */}
            <div className="grid grid-cols-4 gap-1 p-2 border-b border-slate-100 bg-slate-50/70 shrink-0">
              {[
                {id: 'filters' as const, label: 'Filtros', icon: Sliders},
                {id: 'ocr' as const, label: 'OCR Texto', icon: Sparkles},
                {id: 'signature' as const, label: 'Firma', icon: PenTool},
                {id: 'export' as const, label: 'Guardar', icon: Download},
              ].map((t) => {
                const Icon = t.icon;
                const active = editorTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEditorTab(t.id)}
                    style={
                      active
                        ? {background: uiTheme.activeBg, color: '#FFFFFF'}
                        : undefined
                    }
                    className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      active ? 'shadow-xs' : 'text-slate-600 hover:bg-slate-200/60'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Tool Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {editorTab === 'filters' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {SCAN_FILTER_OPTIONS.map((opt) => {
                      const active = currentPage.filter === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={processingPage}
                          onClick={() => void updateCurrentPageRender({filter: opt.id})}
                          style={
                            active
                              ? {
                                  borderColor: uiTheme.primary,
                                  backgroundColor: uiTheme.surfaceTint,
                                }
                              : undefined
                          }
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            active ? 'ring-1 ring-black/5' : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <p
                            className="text-xs font-bold truncate"
                            style={active ? {color: uiTheme.textOnLight} : undefined}
                          >
                            {opt.label}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            {opt.shortDesc}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Fine Brightness & Contrast Sliders */}
                  <div className="rounded-xl border border-slate-200 p-3 space-y-3 bg-slate-50/60">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-700">Brillo</span>
                        <span className="font-mono-tabular text-slate-500">
                          {currentPage.brightness > 0 ? `+${currentPage.brightness}` : currentPage.brightness}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-35}
                        max={35}
                        step={5}
                        value={currentPage.brightness}
                        onChange={(e) =>
                          void updateCurrentPageRender({brightness: Number(e.target.value)})
                        }
                        style={{accentColor: uiTheme.primary}}
                        className="w-full cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-semibold text-slate-700">Contraste</span>
                        <span className="font-mono-tabular text-slate-500">
                          {currentPage.contrast > 0 ? `+${currentPage.contrast}` : currentPage.contrast}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-35}
                        max={35}
                        step={5}
                        value={currentPage.contrast}
                        onChange={(e) =>
                          void updateCurrentPageRender({contrast: Number(e.target.value)})
                        }
                        style={{accentColor: uiTheme.primary}}
                        className="w-full cursor-pointer"
                      />
                    </div>
                  </div>

                  {activeDoc.pages.length > 1 && (
                    <button
                      type="button"
                      disabled={processingPage}
                      onClick={() => void handleApplyFilterToAllPages(currentPage.filter)}
                      className="w-full py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      Aplicar "{SCAN_FILTER_OPTIONS.find((f) => f.id === currentPage.filter)?.label}" a todas las páginas ({activeDoc.pages.length})
                    </button>
                  )}
                </>
              )}

              {editorTab === 'ocr' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Extrae el texto editable de facturas, contratos, cédulas o apuntes con
                    reconocimiento óptico inteligente (OCR).
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={ocrBusy}
                      onClick={() => void handleRunOcr(false)}
                      style={{background: uiTheme.activeBg}}
                      className="flex-1 py-2.5 px-3 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {ocrBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      <span>OCR Página {activePageIndex + 1}</span>
                    </button>
                    {activeDoc.pages.length > 1 && (
                      <button
                        type="button"
                        disabled={ocrBusy}
                        onClick={() => void handleRunOcr(true)}
                        className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        Todas ({activeDoc.pages.length})
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={8}
                    value={currentPage.ocrText || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const nextPages = activeDoc.pages.map((p, idx) =>
                        idx === activePageIndex ? {...p, ocrText: val} : p,
                      );
                      const combined = nextPages
                        .map((p, i) => (p.ocrText ? `--- Página ${i + 1} ---\n${p.ocrText}` : ''))
                        .filter(Boolean)
                        .join('\n\n');
                      setActiveDoc({...activeDoc, pages: nextPages, ocrCombinedText: combined});
                    }}
                    onBlur={() => void persistDocument(activeDoc)}
                    placeholder="El texto extraído aparecerá aquí. También puedes editarlo, copiarlo o descargarlo como .TXT..."
                    className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed text-slate-800 focus:outline-none focus:border-slate-500"
                  />

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={!currentPage.ocrText?.trim()}
                      onClick={() => {
                        navigator.clipboard?.writeText(currentPage.ocrText || '').catch(() => {});
                        onNotify('Texto OCR copiado al portapapeles.');
                      }}
                      className="flex-1 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar texto</span>
                    </button>
                    <button
                      type="button"
                      disabled={!(activeDoc.ocrCombinedText || currentPage.ocrText)?.trim()}
                      onClick={() => {
                        const content = activeDoc.ocrCombinedText || currentPage.ocrText || '';
                        const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
                        triggerBrowserDownload(blob, `${sanitizePdfFilename(activeDoc.title)}_OCR.txt`);
                        onNotify('Archivo .TXT descargado.');
                      }}
                      className="flex-1 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Exportar .TXT</span>
                    </button>
                  </div>
                </div>
              )}

              {editorTab === 'signature' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-800">Firma electrónica</p>
                    <div className="flex items-center gap-1.5">
                      {(['#0F172A', '#1D4ED8', '#334155'] as const).map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setSigInkColor(col)}
                          style={{backgroundColor: col}}
                          className={`w-5 h-5 rounded-full cursor-pointer ${
                            sigInkColor === col ? 'ring-2 ring-offset-1 ring-slate-900' : 'opacity-65'
                          }`}
                          aria-label="Color de tinta"
                        />
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 overflow-hidden">
                    <canvas
                      ref={sigCanvasRef}
                      width={540}
                      height={190}
                      onPointerDown={handleSigPointerDown}
                      onPointerMove={handleSigPointerMove}
                      onPointerUp={handleSigPointerUp}
                      onPointerLeave={handleSigPointerUp}
                      className="w-full h-36 touch-none cursor-crosshair block bg-white"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      {id: 'bl' as const, label: 'Izquierda'},
                      {id: 'bc' as const, label: 'Centro'},
                      {id: 'br' as const, label: 'Derecha'},
                    ].map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => setSigPosition(pos.id)}
                        style={
                          sigPosition === pos.id
                            ? {borderColor: uiTheme.primary, backgroundColor: uiTheme.surfaceTint, color: uiTheme.textOnLight}
                            : undefined
                        }
                        className="py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-slate-600 mb-1">
                      <span>Tamaño de firma</span>
                      <span className="font-mono-tabular">{sigSizePct}%</span>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={50}
                      step={2}
                      value={sigSizePct}
                      onChange={(e) => setSigSizePct(Number(e.target.value))}
                      style={{accentColor: uiTheme.primary}}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleClearSignaturePad}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Limpiar
                    </button>
                    <button
                      type="button"
                      disabled={processingPage}
                      onClick={() => void handleStampSignatureOnPage()}
                      style={{background: uiTheme.activeBg}}
                      className="flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold cursor-pointer"
                    >
                      Estampar en página {activePageIndex + 1}
                    </button>
                  </div>

                  {currentPage.signature && (
                    <button
                      type="button"
                      onClick={() => void updateCurrentPageRender({signature: null})}
                      className="w-full py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-bold cursor-pointer"
                    >
                      Quitar firma de esta página
                    </button>
                  )}
                </div>
              )}

              {editorTab === 'export' && (
                <div className="space-y-3.5">
                  {/* Document Organization: Folder + Page Size */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Carpeta
                      </label>
                      <select
                        value={activeDoc.folder}
                        onChange={(e) =>
                          void persistDocument({
                            ...activeDoc,
                            folder: e.target.value as ScannerFolderCategory,
                          })
                        }
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-800 bg-white"
                      >
                        {FOLDERS.filter((f) => f !== 'Todos').map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 block mb-1">
                        Tamaño PDF
                      </label>
                      <select
                        value={activeDoc.pageSize}
                        onChange={(e) =>
                          void persistDocument({
                            ...activeDoc,
                            pageSize: e.target.value as 'a4' | 'letter' | 'fit',
                          })
                        }
                        className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value="a4">A4 Estándar</option>
                        <option value="letter">Carta (Letter)</option>
                        <option value="fit">Ajustar a imagen</option>
                      </select>
                    </div>
                  </div>

                  {/* Cloud / Local Storage Status */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Almacenamiento y Respaldo
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        {activeDoc.driveWebViewLink
                          ? 'En Drive + Local'
                          : isSignedIn
                          ? 'Guardado local'
                          : 'Modo Local'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Guardado automáticamente en tu dispositivo sin conexión. Puedes subir el PDF
                      limpio a tu Google Drive (<strong>GeoCam / Escáner PDF</strong>).
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setDriveConfirmDoc(activeDoc)}
                        style={{background: uiTheme.activeBg}}
                        className="flex-1 py-2.5 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CloudUpload className="w-4 h-4" />
                        <span>{activeDoc.driveWebViewLink ? 'Actualizar en Drive' : 'Guardar en Google Drive'}</span>
                      </button>
                      {activeDoc.driveWebViewLink && (
                        <a
                          href={activeDoc.driveWebViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ver</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Export Actions Grid */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={exportBusy}
                      onClick={() => void handleDownloadPdf(activeDoc)}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FileDown className="w-4 h-4" style={{color: uiTheme.primary}} />
                      <span>Descargar PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportBusy}
                      onClick={() => void handleSharePdf(activeDoc)}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" style={{color: uiTheme.primary}} />
                      <span>Compartir PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportBusy}
                      onClick={() => void handleDownloadImages(activeDoc)}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {activeDoc.pages.length > 1 ? (
                        <FileArchive className="w-4 h-4 text-slate-600" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-slate-600" />
                      )}
                      <span>{activeDoc.pages.length > 1 ? 'Imágenes .ZIP' : 'Descargar JPG'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={exportBusy}
                      onClick={() => void handlePrintPdf(activeDoc)}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-4 h-4 text-slate-600" />
                      <span>Imprimir</span>
                    </button>
                  </div>

                  {/* PIN Security */}
                  <button
                    type="button"
                    onClick={() => {
                      setNewPinDraft('');
                      setConfirmPinDraft('');
                      setPinModalOpen(true);
                    }}
                    className="w-full py-2.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      {activeDoc.pinHash ? (
                        <Lock className="w-4 h-4 text-amber-600" />
                      ) : (
                        <Unlock className="w-4 h-4 text-slate-400" />
                      )}
                      <span>
                        {activeDoc.pinHash
                          ? 'Protegido con código PIN'
                          : 'Proteger documento con PIN'}
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold" style={{color: uiTheme.textOnLight}}>
                      {activeDoc.pinHash ? 'Gestionar' : 'Activar'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Google Drive Upload Confirmation Modal */}
        {driveConfirmDoc && (
          <div className="fixed inset-0 z-60 bg-slate-950/65 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
              <div className="flex items-start gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
                >
                  <CloudUpload className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Guardar PDF en Google Drive
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Se subirá <strong>{sanitizePdfFilename(driveConfirmDoc.title)}.pdf</strong> (
                    {driveConfirmDoc.pages.length} pág.) a la carpeta{' '}
                    <strong>GeoCam / Escáner PDF</strong> en tu Google Drive.
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={driveUploading}
                  onClick={() => setDriveConfirmDoc(null)}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={driveUploading}
                  onClick={() => void executeConfirmedDriveUpload()}
                  style={{background: uiTheme.activeBg}}
                  className="flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                >
                  {driveUploading ? 'Subiendo...' : 'Confirmar y subir'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PIN Lock Setup Modal */}
        {pinModalOpen && (
          <div className="fixed inset-0 z-60 bg-slate-950/65 flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Seguridad con PIN</h3>
                <button
                  type="button"
                  onClick={() => setPinModalOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600">
                Protege cédulas, contratos o facturas sensibles con un código PIN de 4 o más dígitos.
              </p>
              <input
                type="password"
                inputMode="numeric"
                placeholder="Nuevo PIN (mín. 4 dígitos)"
                value={newPinDraft}
                onChange={(e) => setNewPinDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular"
              />
              <input
                type="password"
                inputMode="numeric"
                placeholder="Confirmar PIN"
                value={confirmPinDraft}
                onChange={(e) => setConfirmPinDraft(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular"
              />
              <div className="flex gap-2 pt-1">
                {activeDoc.pinHash && (
                  <button
                    type="button"
                    onClick={() => void handleRemovePinLock()}
                    className="px-3 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer"
                  >
                    Quitar PIN
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSavePinLock()}
                  style={{background: uiTheme.activeBg}}
                  className="flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold cursor-pointer"
                >
                  Guardar PIN
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // SUBVIEW 4 (DEFAULT): DOCUMENT SCANNER LIBRARY
  // ============================================================================
  return (
    <div className="h-full w-full bg-[#F5F7F9] text-slate-900 flex flex-col overflow-hidden">
      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
          {/* Clean Header + Primary Scan CTA */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                Escáner PDF
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Escanea documentos limpios sin marca de agua · Detección de bordes, filtros, OCR,
                firma y respaldo en Google Drive o local.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBackToCamera}
                className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                <span>Cámara GPS</span>
              </button>
              <button
                type="button"
                onClick={() => openCameraScanner('single', false)}
                style={{background: uiTheme.activeBg, boxShadow: `0 6px 18px ${uiTheme.glow}`}}
                className="min-h-[42px] px-4 rounded-xl text-white text-xs font-extrabold flex items-center gap-2 active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
              >
                <ScanLine className="w-4 h-4" />
                <span>Escanear documento</span>
              </button>
            </div>
          </div>

          {/* 4 Quick Scanner Entry Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => openCameraScanner('single', false)}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 text-left transition-all active:scale-[0.98] cursor-pointer space-y-2"
            >
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center text-white"
                style={{background: uiTheme.activeBg}}
              >
                <ScanLine className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Escaneo rápido</p>
                <p className="text-[11px] text-slate-500">Auto-bordes y Color Mágico</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openCameraScanner('batch', false)}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 text-left transition-all active:scale-[0.98] cursor-pointer space-y-2"
            >
              <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Lote multipágina</p>
                <p className="text-[11px] text-slate-500">Une varias hojas en 1 PDF</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openCameraScanner('id_card', false)}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 text-left transition-all active:scale-[0.98] cursor-pointer space-y-2"
            >
              <div className="w-10 h-10 rounded-xl bg-[#C8105E] text-white flex items-center justify-center">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Cédula / ID</p>
                <p className="text-[11px] text-slate-500">Frente y reverso en 1 hoja</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-slate-300 text-left transition-all active:scale-[0.98] cursor-pointer space-y-2"
            >
              <div className="w-10 h-10 rounded-xl bg-[#C8102E] text-white flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900">Importar fotos</p>
                <p className="text-[11px] text-slate-500">Convierte imágenes a PDF</p>
              </div>
            </button>
          </div>

          {/* Search & Folder Filter Row */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white border border-slate-200 overflow-x-auto no-scrollbar">
              {FOLDERS.map((folder) => {
                const active = activeFolder === folder;
                return (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => setActiveFolder(folder)}
                    style={
                      active
                        ? {background: uiTheme.activeBg, color: '#FFFFFF'}
                        : undefined
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? '' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {folder}
                  </button>
                );
              })}
            </div>

            <div className="relative md:w-72 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por nombre o texto OCR..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-slate-400"
              />
            </div>
          </div>

          {/* Saved Documents Grid */}
          {loadingDocs ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin" />
              <span className="text-xs font-semibold">Cargando documentos locales...</span>
            </div>
          ) : filteredDocs.length === 0 ? (
            <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center space-y-3">
              <div
                className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <FolderOpen className="w-7 h-7" />
              </div>
              <h2 className="text-base font-extrabold text-slate-900">
                {docs.length === 0
                  ? 'Aún no tienes documentos escaneados'
                  : 'No hay documentos en esta búsqueda'}
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Escanea facturas, contratos, cédulas o apuntes con recorte automático de bordes y
                filtros profesionales. Todo se guarda localmente en tu dispositivo y puedes
                respaldarlo en Google Drive cuando quieras.
              </p>
              <button
                type="button"
                onClick={() => openCameraScanner('single', false)}
                style={{background: uiTheme.activeBg}}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-extrabold cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>Escanear mi primer documento</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDocs.map((doc) => {
                const cover = doc.pages[0]?.processedDataUrl;
                const dateLabel = new Date(doc.updatedAtIso).toLocaleDateString('es-CO', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                });
                return (
                  <div
                    key={doc.id}
                    className="rounded-2xl bg-white border border-slate-200/90 overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => handleTryOpenDocument(doc)}
                      className="flex gap-3.5 p-3.5 text-left cursor-pointer flex-1"
                    >
                      <div className="w-16 h-22 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center relative">
                        {doc.pinHash ? (
                          <div className="flex flex-col items-center justify-center text-amber-600 gap-1">
                            <Lock className="w-5 h-5" />
                            <span className="text-[9px] font-bold">PIN</span>
                          </div>
                        ) : cover ? (
                          <img
                            src={cover}
                            alt={doc.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileText className="w-6 h-6 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-sm font-bold text-slate-900 truncate">{doc.title}</h3>
                        <p className="text-xs text-slate-500">
                          {doc.folder} · {doc.pages.length}{' '}
                          {doc.pages.length === 1 ? 'página' : 'páginas'} · {dateLabel}
                        </p>
                        <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                          {doc.driveWebViewLink ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>Respaldado en Google Drive</span>
                            </>
                          ) : (
                            <span>Guardado localmente</span>
                          )}
                        </p>
                      </div>
                    </button>

                    <div className="px-3 py-2 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          doc.pinHash ? handleTryOpenDocument(doc) : void handleDownloadPdf(doc)
                        }
                        className="px-2.5 py-1.5 rounded-lg hover:bg-white text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                        <span>PDF</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          doc.pinHash ? handleTryOpenDocument(doc) : void handleSharePdf(doc)
                        }
                        className="px-2.5 py-1.5 rounded-lg hover:bg-white text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5 text-slate-600" />
                        <span>Enviar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          doc.pinHash ? handleTryOpenDocument(doc) : setDriveConfirmDoc(doc)
                        }
                        className="px-2.5 py-1.5 rounded-lg hover:bg-white text-xs font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                      >
                        <CloudUpload className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                        <span>Drive</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmDoc(doc)}
                        aria-label={`Eliminar ${doc.title}`}
                        className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Hidden File Input for Library Import */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleImportImageFiles(e.target.files, false);
          e.target.value = '';
        }}
      />

      {/* Centered Delete Confirmation Modal */}
      {deleteConfirmDoc && (
        <div className="fixed inset-0 z-60 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-bold text-slate-900">¿Eliminar documento?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Se eliminará <strong>{deleteConfirmDoc.title}</strong> ({deleteConfirmDoc.pages.length}{' '}
              pág.) del almacenamiento local de este dispositivo.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmDoc(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteScannedDocumentLocal(deleteConfirmDoc.id);
                  setDocs((prev) => prev.filter((d) => d.id !== deleteConfirmDoc.id));
                  setDeleteConfirmDoc(null);
                  onNotify('Documento eliminado.');
                }}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered PIN Unlock Modal */}
      {pinUnlockDoc && (
        <div className="fixed inset-0 z-60 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-3.5">
            <div className="flex items-center gap-2">
              <Lock className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold text-slate-900">Documento protegido</h3>
            </div>
            <p className="text-xs text-slate-600">
              Ingresa el código PIN para abrir <strong>{pinUnlockDoc.title}</strong>.
            </p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleVerifyUnlockPin();
              }}
              placeholder="Código PIN"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular"
            />
            {pinError && <p className="text-xs font-semibold text-rose-600">{pinError}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPinUnlockDoc(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleVerifyUnlockPin()}
                style={{background: uiTheme.activeBg}}
                className="flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold cursor-pointer"
              >
                Desbloquear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Google Drive Upload Confirmation Modal (Library Trigger) */}
      {driveConfirmDoc && (
        <div className="fixed inset-0 z-60 bg-slate-950/65 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.primary}}
              >
                <CloudUpload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Guardar PDF en Google Drive
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Se subirá <strong>{sanitizePdfFilename(driveConfirmDoc.title)}.pdf</strong> (
                  {driveConfirmDoc.pages.length} pág.) a la carpeta{' '}
                  <strong>GeoCam / Escáner PDF</strong> en tu Google Drive.
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={driveUploading}
                onClick={() => setDriveConfirmDoc(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={driveUploading}
                onClick={() => void executeConfirmedDriveUpload()}
                style={{background: uiTheme.activeBg}}
                className="flex-1 py-2.5 rounded-xl text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {driveUploading ? 'Subiendo...' : 'Confirmar y subir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
