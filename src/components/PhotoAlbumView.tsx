import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  Cloud,
  CloudOff,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileSpreadsheet,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Presentation,
  RefreshCw,
  RotateCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Store,
  SunMedium,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {FieldCapture, TelemetrySnapshot} from '../types/geocam';
import {getLocalMedia} from '../lib/offlineDb';
import {pushGeoCamBackGuard} from '../lib/uiTheme';
import {
  COSTA_SUR_ALL_SLOT_NAMES,
  COSTA_SUR_SLOTS,
  DEFAULT_COSTA_SUR_SCRIPT_URL,
  DEFAULT_LOCAL_PDVS,
  buildDriveImageThumbUrl,
  callAppsScriptAction,
  classifyBatchPhoto,
  deleteLocalAlbumPhoto,
  fetchPublicPdvCatalog,
  formatPeriodoLabelEs,
  generateCostaSurPptx,
  getCostaSurScriptUrl,
  getCurrentPeriodoYm,
  getLocalAlbumPhotos,
  getLocalEmissionStatus,
  isValidCostaSurScriptUrl,
  normalizeEmissionStatus,
  normalizePhotoRecord,
  pingCostaSurBackend,
  processImageForCostaSur,
  resetToDefaultCostaSurUrl,
  saveLocalAlbumPhoto,
  saveLocalEmissionStatus,
  setCostaSurScriptUrl,
  updateLocalAlbumPhotoStatus,
  type CostaSurEmissionStatus,
  type CostaSurMarca,
  type CostaSurPdv,
  type CostaSurPhotoRecord,
  type CostaSurRol,
  type CostaSurSessionData,
} from '../lib/costaSurApi';
import {
  createPersonalAlbumWorkspaceInDrive,
  downloadOfflineAlbumTemplateXlsx,
  fetchAppsScriptBackendSource,
  getSavedProvisionedDoc,
  type NewUserAlbumWorkspaceInput,
  type ProvisionedDriveAlbumResult,
} from '../lib/costaSurProvisioner';

export interface AlbumCameraBinding {
  codigoPdv: string;
  nombrePdv: string;
  marca: CostaSurMarca;
  ranura: string;
}

export interface PendingAlbumCapture {
  binding: AlbumCameraBinding;
  capture: FieldCapture;
  dataUrl: string;
  plusCode?: string;
}

interface PhotoAlbumViewProps {
  captures: FieldCapture[];
  telemetry: TelemetrySnapshot;
  driveToken?: string | null;
  onRequestDriveAuth?: () => Promise<string | null>;
  pendingAlbumCapture: PendingAlbumCapture | null;
  onConsumePendingAlbumCapture: () => void;
  onLaunchCameraForSlot: (binding: AlbumCameraBinding) => void;
  onBackToCamera: () => void;
  onNotify: (msg: string) => void;
}

interface StoredAlbumSession {
  rol: CostaSurRol;
  codigoPdv: string;
  pin: string;
  isLocalDemo: boolean;
  sessionData: CostaSurSessionData;
}

interface ReviewDraft {
  sourceDataUrl: string;
  marca: CostaSurMarca;
  ranura: string;
  rotationDeg: number;
  boostBrightness: boolean;
  codigoVerificacion: string;
  gps: string;
  plusCode: string;
  precisionGpsM: number | null;
  origenApp: 'GEOCAM' | 'ARCHIVO';
  fileName?: string;
}

interface BatchItem {
  id: string;
  fileName: string;
  dataUrl: string;
  codigo_pdv: string;
  ranura: string;
  rotacion_deg: number;
  confianza: string;
  marca_agua: string;
  source: 'gemini' | 'heuristic';
  selected: boolean;
  status: 'ready' | 'uploading' | 'done' | 'error';
  errorMsg?: string;
}

const SESSION_STORAGE_KEY = 'geocam_costa_sur_active_session_v1';

function loadStoredSession(): StoredAlbumSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAlbumSession;
    if (!parsed?.rol || !parsed?.sessionData) return null;
    return parsed;
  } catch {
    return null;
  }
}

function persistStoredSession(session: StoredAlbumSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage limits
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    r.readAsDataURL(blob);
  });
}

const PHOTO_RULES = [
  {
    num: '01',
    title: 'Formato horizontal (paisaje)',
    desc: 'Para los 3 avisos nocturnos (Frente, Lateral 1 y Lateral 2), gira el celular horizontalmente para encuadrar todo el aviso iluminado.',
  },
  {
    num: '02',
    title: 'Horario nocturno encendido',
    desc: 'Toma las fotos de avisos cuando ya haya oscurecido y las luces del aviso estén encendidas. Usa "Aclarar brillo nocturno" en revisión si quedó oscura.',
  },
  {
    num: '03',
    title: 'Marca de agua GeoCam verificada',
    desc: 'Al pulsar "Tomar con GeoCam" se activa automáticamente la plantilla oficial de Popsy o Juan Valdez con hora, ubicación GPS, clima y código único.',
  },
  {
    num: '04',
    title: 'Zonas opcionales ("No aplica")',
    desc: 'Si tu punto de venta no cuenta con Zona experiencia (sillas unicolor) o Parque infantil, presiona "No aplica" para completar el progreso.',
  },
  {
    num: '05',
    title: 'Revisión y corrección',
    desc: 'Si el administrador devuelve una foto con observación, corrígela desde el mismo paso para que entre en la presentación mensual (.pptx).',
  },
];

export const PhotoAlbumView: React.FC<PhotoAlbumViewProps> = ({
  captures,
  telemetry,
  driveToken,
  onRequestDriveAuth,
  pendingAlbumCapture,
  onConsumePendingAlbumCapture,
  onLaunchCameraForSlot,
  onBackToCamera,
  onNotify,
}) => {
  // Connection & catalog state (preconfigured to Costa Sur default URL — no URL prompt needed!)
  const [scriptUrl, setScriptUrl] = useState<string>(() => getCostaSurScriptUrl());
  const [urlDraft, setUrlDraft] = useState<string>(() => getCostaSurScriptUrl());
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [configTab, setConfigTab] = useState<'create' | 'server'>('create');
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [testingUrl, setTestingUrl] = useState(false);
  const [connectionInfo, setConnectionInfo] = useState<string>('');
  const [connectionError, setConnectionError] = useState<string>('');

  // New-user personal Google Drive document creator state
  const [newDocForm, setNewDocForm] = useState<NewUserAlbumWorkspaceInput>({
    districtName: '',
    adminPin: '',
    cityName: telemetry.city || '',
    firstPdvName: '',
    firstPdvBrand: 'POPSY',
    firstPdvPin: '',
    leaderName: '',
  });
  const [confirmDriveCreateOpen, setConfirmDriveCreateOpen] = useState(false);
  const [provisioningDrive, setProvisioningDrive] = useState(false);
  const [provisionError, setProvisionError] = useState('');
  const [provisionedDoc, setProvisionedDoc] = useState<ProvisionedDriveAlbumResult | null>(() =>
    getSavedProvisionedDoc(),
  );
  const [copyingScript, setCopyingScript] = useState(false);

  const [pdvCatalog, setPdvCatalog] = useState<CostaSurPdv[]>(DEFAULT_LOCAL_PDVS);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  // Login form state
  const [loginRole, setLoginRole] = useState<CostaSurRol>('LIDER');
  const [brandFilter, setBrandFilter] = useState<'ALL' | CostaSurMarca>('ALL');
  const [selectedPdvCode, setSelectedPdvCode] = useState<string>('');
  const [pinInput, setPinInput] = useState<string>('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string>('');

  // Active session (persisted in sessionStorage across Camera round-trips)
  const [activeSession, setActiveSession] = useState<StoredAlbumSession | null>(() =>
    loadStoredSession(),
  );
  const [syncingData, setSyncingData] = useState(false);

  // Leader modals & actions
  const [reviewDraft, setReviewDraft] = useState<ReviewDraft | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [galleryPickerSlot, setGalleryPickerSlot] = useState<string | null>(null);
  const [fullscreenImage, setFullscreenImage] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CostaSurPhotoRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [returnTarget, setReturnTarget] = useState<CostaSurPhotoRecord | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [statusBusyId, setStatusBusyId] = useState<string>('');

  // Hidden file input for Lider manual upload
  const slotFileInputRef = useRef<HTMLInputElement>(null);
  const pendingUploadSlotRef = useRef<string>('Aviso noche - Frente');

  // Admin state
  const [adminCoverTitle, setAdminCoverTitle] = useState('DISTRITO COSTA SUR');
  const [emissionStatus, setEmissionStatus] = useState<CostaSurEmissionStatus | null>(null);
  const [allowReemit, setAllowReemit] = useState(false);
  const [selectedPdvCodes, setSelectedPdvCodes] = useState<Set<string>>(new Set());
  const [excludedPhotoIds, setExcludedPhotoIds] = useState<Set<string>>(new Set());
  const [adminFilterPdv, setAdminFilterPdv] = useState<string>('ALL');
  const [adminFilterStatus, setAdminFilterStatus] = useState<string>('ALL');
  const [generatingPptx, setGeneratingPptx] = useState(false);
  const [pptxProgressMsg, setPptxProgressMsg] = useState('');

  // Admin batch ZIP / photo AI classifier
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchAnalyzing, setBatchAnalyzing] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState('');
  const [batchUploading, setBatchUploading] = useState(false);
  const batchFileInputRef = useRef<HTMLInputElement>(null);

  const isConnectedMode = Boolean(scriptUrl && isValidCostaSurScriptUrl(scriptUrl));
  const isOfficialCostaSur = scriptUrl === DEFAULT_COSTA_SUR_SCRIPT_URL;

  // Push Android Back guard whenever any internal modal opens
  const hasAnyModal =
    configModalOpen ||
    confirmDriveCreateOpen ||
    guideModalOpen ||
    Boolean(reviewDraft) ||
    Boolean(galleryPickerSlot) ||
    Boolean(fullscreenImage) ||
    Boolean(deleteTarget) ||
    Boolean(returnTarget);

  useEffect(() => {
    if (hasAnyModal) pushGeoCamBackGuard();
  }, [hasAnyModal]);

  useEffect(() => {
    const onBack = (e: Event) => {
      if (fullscreenImage) {
        e.preventDefault();
        setFullscreenImage(null);
      } else if (deleteTarget) {
        e.preventDefault();
        setDeleteTarget(null);
      } else if (returnTarget) {
        e.preventDefault();
        setReturnTarget(null);
      } else if (galleryPickerSlot) {
        e.preventDefault();
        setGalleryPickerSlot(null);
      } else if (reviewDraft) {
        e.preventDefault();
        setReviewDraft(null);
      } else if (guideModalOpen) {
        e.preventDefault();
        setGuideModalOpen(false);
      } else if (confirmDriveCreateOpen) {
        e.preventDefault();
        setConfirmDriveCreateOpen(false);
      } else if (configModalOpen) {
        e.preventDefault();
        setConfigModalOpen(false);
      }
    };
    window.addEventListener('geocam-back', onBack);
    return () => window.removeEventListener('geocam-back', onBack);
  }, [
    fullscreenImage,
    deleteTarget,
    returnTarget,
    galleryPickerSlot,
    reviewDraft,
    guideModalOpen,
    confirmDriveCreateOpen,
    configModalOpen,
  ]);

  // Load PDV catalog on boot or when scriptUrl changes
  const refreshPdvCatalog = useCallback(async (urlToUse?: string) => {
    const targetUrl = (urlToUse ?? scriptUrl).trim();
    if (!targetUrl) {
      setPdvCatalog(DEFAULT_LOCAL_PDVS);
      return;
    }
    setLoadingCatalog(true);
    try {
      const list = await fetchPublicPdvCatalog(targetUrl);
      if (list.length > 0) {
        setPdvCatalog(list);
      }
    } catch {
      // Keep local fallback catalog visible while showing status in Connection modal
    } finally {
      setLoadingCatalog(false);
    }
  }, [scriptUrl]);

  useEffect(() => {
    void refreshPdvCatalog();
  }, [refreshPdvCatalog]);

  // Sync admin default PDV selection & cover title when Admin logs in
  useEffect(() => {
    if (!activeSession || activeSession.rol !== 'ADMIN') return;
    const pdvs = activeSession.sessionData.pdvs || pdvCatalog;
    setSelectedPdvCodes(new Set(pdvs.map((p) => p.codigo_pdv)));
    if (activeSession.sessionData.config?.tituloPortadaDefault) {
      setAdminCoverTitle(activeSession.sessionData.config.tituloPortadaDefault);
    }
    if (activeSession.isLocalDemo) {
      setEmissionStatus(getLocalEmissionStatus());
    } else if (scriptUrl) {
      void callAppsScriptAction<unknown>(
        'estadoEmisionMensual',
        {adminPin: activeSession.pin},
        scriptUrl,
      )
        .then((st) =>
          setEmissionStatus(normalizeEmissionStatus(st, activeSession.sessionData.periodo)),
        )
        .catch(() => {});
    }
  }, [activeSession?.rol, activeSession?.isLocalDemo, activeSession?.pin, scriptUrl]);

  // Automatically open Revisión Previa when returning from GeoCam's live camera!
  useEffect(() => {
    if (!pendingAlbumCapture) return;
    const {binding, capture, dataUrl, plusCode} = pendingAlbumCapture;
    const gpsString =
      typeof capture.lat === 'number' && typeof capture.lng === 'number'
        ? `${capture.lat.toFixed(6)}, ${capture.lng.toFixed(6)}`
        : '';

    setReviewDraft({
      sourceDataUrl: dataUrl,
      marca: binding.marca,
      ranura: binding.ranura,
      rotationDeg: 0,
      boostBrightness: false,
      codigoVerificacion: capture.photoCode,
      gps: gpsString,
      plusCode: plusCode || telemetry.plusCode || '',
      precisionGpsM: typeof capture.accuracyM === 'number' ? Math.round(capture.accuracyM) : null,
      origenApp: 'GEOCAM',
      fileName: capture.fileName,
    });
    onConsumePendingAlbumCapture();
  }, [pendingAlbumCapture, onConsumePendingAlbumCapture, telemetry.plusCode]);

  // Filtered PDVs for Lider login dropdown
  const filteredLoginPdvs = useMemo(() => {
    if (brandFilter === 'ALL') return pdvCatalog;
    return pdvCatalog.filter((p) => p.marca === brandFilter);
  }, [pdvCatalog, brandFilter]);

  useEffect(() => {
    if (filteredLoginPdvs.length === 0) return;
    if (!filteredLoginPdvs.some((p) => p.codigo_pdv === selectedPdvCode)) {
      setSelectedPdvCode(filteredLoginPdvs[0].codigo_pdv);
    }
  }, [filteredLoginPdvs, selectedPdvCode]);

  // Connection modal handlers
  const handleTestAndSaveConnection = async () => {
    const trimmed = urlDraft.trim();
    setConnectionError('');
    setConnectionInfo('');

    if (!trimmed) {
      setCostaSurScriptUrl('');
      setScriptUrl('');
      setPdvCatalog(DEFAULT_LOCAL_PDVS);
      setConnectionInfo('Modo Local activado (sin conexión externa a Google Apps Script).');
      onNotify('Álbum configurado en Modo Local.');
      return;
    }

    if (!isValidCostaSurScriptUrl(trimmed)) {
      setConnectionError(
        'URL inválida. Debe comenzar con https://script.google.com/macros/s/... y terminar en /exec.',
      );
      return;
    }

    setTestingUrl(true);
    try {
      const ping = await pingCostaSurBackend(trimmed);
      setCostaSurScriptUrl(trimmed);
      setScriptUrl(trimmed);
      const pdvs = await fetchPublicPdvCatalog(trimmed);
      if (pdvs.length > 0) setPdvCatalog(pdvs);
      setConnectionInfo(
        `Conexión exitosa · Backend v${ping.version || '2.0'} · Periodo ${ping.periodo || getCurrentPeriodoYm()} · ${pdvs.length} PDVs cargados.`,
      );
      onNotify(`Conectado a Costa Sur (${pdvs.length} PDVs).`);
    } catch (err) {
      setConnectionError(
        err instanceof Error ? err.message : 'No se pudo conectar con la URL indicada.',
      );
    } finally {
      setTestingUrl(false);
    }
  };

  // Login handler (Connected Apps Script OR Local Mode)
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const pin = pinInput.trim();
    if (!pin) {
      setLoginError('Ingresa el PIN para continuar.');
      return;
    }
    if (loginRole === 'LIDER' && !selectedPdvCode) {
      setLoginError('Selecciona un punto de venta.');
      return;
    }

    setLoginBusy(true);
    try {
      if (isConnectedMode) {
        const data = await callAppsScriptAction<CostaSurSessionData>(
          'iniciarSesion',
          {
            rol: loginRole,
            codigo_pdv: loginRole === 'LIDER' ? selectedPdvCode : '',
            pin,
          },
          scriptUrl,
        );
        const sessionObj: StoredAlbumSession = {
          rol: loginRole,
          codigoPdv: loginRole === 'LIDER' ? selectedPdvCode : 'ADMIN',
          pin,
          isLocalDemo: false,
          sessionData: {
            ...data,
            fotos: Array.isArray(data.fotos) ? data.fotos.map(normalizePhotoRecord) : [],
            pdvs: Array.isArray(data.pdvs) ? data.pdvs : pdvCatalog,
          },
        };
        persistStoredSession(sessionObj);
        setActiveSession(sessionObj);
        setPinInput('');
        onNotify(
          loginRole === 'ADMIN'
            ? 'Sesión de Administrador iniciada.'
            : `Sesión iniciada · ${data.pdv?.nombre_pdv || selectedPdvCode}`,
        );
      } else {
        // Local offline mode: works immediately with GeoCam captures & localStorage
        const localPhotos = getLocalAlbumPhotos();
        const periodo = getCurrentPeriodoYm();
        const pdvObj = pdvCatalog.find((p) => p.codigo_pdv === selectedPdvCode) || pdvCatalog[0];
        const sessionData: CostaSurSessionData = {
          rol: loginRole,
          periodo,
          ventanaAbierta: true,
          config: {
            tituloPortadaDefault: 'DISTRITO COSTA SUR',
            modoEstrictoHorizontal: false,
            permitirEliminarLider: true,
          },
          pdv: loginRole === 'LIDER' ? pdvObj : undefined,
          pdvs: pdvCatalog,
          fotos:
            loginRole === 'LIDER'
              ? localPhotos.filter((f) => f.codigo_pdv === pdvObj.codigo_pdv)
              : localPhotos,
        };
        const sessionObj: StoredAlbumSession = {
          rol: loginRole,
          codigoPdv: loginRole === 'LIDER' ? pdvObj.codigo_pdv : 'ADMIN',
          pin,
          isLocalDemo: true,
          sessionData,
        };
        persistStoredSession(sessionObj);
        setActiveSession(sessionObj);
        setPinInput('');
        onNotify(
          loginRole === 'ADMIN'
            ? 'Panel Administrador abierto en Modo Local.'
            : `Modo Local · ${pdvObj.nombre_pdv}`,
        );
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'PIN o credenciales incorrectas.');
    } finally {
      setLoginBusy(false);
    }
  };

  // Refresh active session data
  const refreshActiveSession = useCallback(async () => {
    if (!activeSession) return;
    if (activeSession.isLocalDemo) {
      const all = getLocalAlbumPhotos();
      const nextData: CostaSurSessionData = {
        ...activeSession.sessionData,
        fotos:
          activeSession.rol === 'LIDER'
            ? all.filter((f) => f.codigo_pdv === activeSession.codigoPdv)
            : all,
      };
      const updated = {...activeSession, sessionData: nextData};
      persistStoredSession(updated);
      setActiveSession(updated);
      return;
    }

    setSyncingData(true);
    try {
      const data = await callAppsScriptAction<CostaSurSessionData>(
        'iniciarSesion',
        {
          rol: activeSession.rol,
          codigo_pdv: activeSession.rol === 'LIDER' ? activeSession.codigoPdv : '',
          pin: activeSession.pin,
        },
        scriptUrl,
      );
      const updated: StoredAlbumSession = {
        ...activeSession,
        sessionData: {
          ...data,
          fotos: Array.isArray(data.fotos) ? data.fotos.map(normalizePhotoRecord) : [],
          pdvs: Array.isArray(data.pdvs) ? data.pdvs : activeSession.sessionData.pdvs || pdvCatalog,
        },
      };
      persistStoredSession(updated);
      setActiveSession(updated);
      onNotify('Álbum sincronizado con Google Drive y Sheets.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar.');
    } finally {
      setSyncingData(false);
    }
  }, [activeSession, pdvCatalog, scriptUrl, onNotify]);

  const handleSignOutSession = () => {
    persistStoredSession(null);
    setActiveSession(null);
    setBatchItems([]);
    setReviewDraft(null);
    onNotify('Sesión del Álbum cerrada.');
  };

  // Provision brand-new Google Drive folder + native 4-tab Google Sheet for new users (after explicit confirmation)
  const handleExecuteCreateDriveStructure = async () => {
    setProvisionError('');
    setProvisioningDrive(true);
    try {
      let token = driveToken || null;
      if (!token && onRequestDriveAuth) {
        token = await onRequestDriveAuth();
      }
      if (!token) {
        throw new Error(
          'Se requiere autorizar Google Drive para crear la carpeta y tu hoja de cálculo automáticamente.',
        );
      }
      const created = await createPersonalAlbumWorkspaceInDrive(token, newDocForm);
      setProvisionedDoc(created);
      setConfirmDriveCreateOpen(false);
      onNotify(`¡Documento "${created.sheetName}" creado en tu Google Drive!`);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg === 'DRIVE_UNAUTHORIZED') {
        setProvisionError('Tu sesión de Google Drive expiró. Vuelve a pulsar Confirmar para reconectar.');
      } else {
        setProvisionError(rawMsg || 'No se pudo crear la estructura en Google Drive.');
      }
    } finally {
      setProvisioningDrive(false);
    }
  };

  const handleCopyAppsScriptCode = async () => {
    setCopyingScript(true);
    try {
      const source = await fetchAppsScriptBackendSource();
      await navigator.clipboard.writeText(source);
      onNotify('Código Apps Script (Codigo.gs) copiado al portapapeles.');
    } catch {
      onNotify('No se pudo copiar el código automáticamente.');
    } finally {
      setCopyingScript(false);
    }
  };

  // Start GeoCam live camera for a specific slot
  const handleStartGeoCamSlotCapture = (ranura: string) => {
    if (!activeSession?.sessionData.pdv) return;
    const pdv = activeSession.sessionData.pdv;
    onLaunchCameraForSlot({
      codigoPdv: pdv.codigo_pdv,
      nombrePdv: pdv.nombre_pdv,
      marca: pdv.marca,
      ranura,
    });
  };

  // Open device file picker for a specific slot
  const handleTriggerSlotFileUpload = (ranura: string) => {
    pendingUploadSlotRef.current = ranura;
    slotFileInputRef.current?.click();
  };

  const handleSlotFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeSession?.sessionData.pdv) return;
    try {
      const dataUrl = await readBlobAsDataUrl(file);
      const gpsStr =
        typeof telemetry.lat === 'number' && typeof telemetry.lng === 'number'
          ? `${telemetry.lat.toFixed(6)}, ${telemetry.lng.toFixed(6)}`
          : '';
      setReviewDraft({
        sourceDataUrl: dataUrl,
        marca: activeSession.sessionData.pdv.marca,
        ranura: pendingUploadSlotRef.current,
        rotationDeg: 0,
        boostBrightness: false,
        codigoVerificacion: '',
        gps: gpsStr,
        plusCode: telemetry.plusCode || '',
        precisionGpsM:
          typeof telemetry.accuracyM === 'number' ? Math.round(telemetry.accuracyM) : null,
        origenApp: 'ARCHIVO',
        fileName: file.name,
      });
    } catch {
      onNotify('No se pudo cargar la imagen seleccionada.');
    }
  };

  // Pick existing capture from GeoCam's gallery
  const handlePickGeoCamCapture = async (cap: FieldCapture) => {
    if (!activeSession?.sessionData.pdv || !galleryPickerSlot) return;
    try {
      const localMedia = await getLocalMedia(cap.id);
      let dataUrl = cap.thumbnailDataUrl || '';
      if (localMedia?.stampedBlob) {
        dataUrl = await readBlobAsDataUrl(localMedia.stampedBlob);
      }
      if (!dataUrl) {
        onNotify('Esta captura no tiene imagen disponible en el dispositivo.');
        return;
      }
      const gpsStr =
        typeof cap.lat === 'number' && typeof cap.lng === 'number'
          ? `${cap.lat.toFixed(6)}, ${cap.lng.toFixed(6)}`
          : '';
      setGalleryPickerSlot(null);
      setReviewDraft({
        sourceDataUrl: dataUrl,
        marca: activeSession.sessionData.pdv.marca,
        ranura: galleryPickerSlot,
        rotationDeg: 0,
        boostBrightness: false,
        codigoVerificacion: cap.photoCode || '',
        gps: gpsStr,
        plusCode: telemetry.plusCode || '',
        precisionGpsM: typeof cap.accuracyM === 'number' ? Math.round(cap.accuracyM) : null,
        origenApp: 'GEOCAM',
        fileName: cap.fileName,
      });
    } catch {
      onNotify('Error al abrir la captura de GeoCam.');
    }
  };

  // Confirm upload from Review Modal
  const handleConfirmReviewUpload = async () => {
    if (!reviewDraft || !activeSession?.sessionData.pdv) return;
    const pdv = activeSession.sessionData.pdv;
    setUploadingPhoto(true);
    try {
      const processed = await processImageForCostaSur(
        reviewDraft.sourceDataUrl,
        reviewDraft.rotationDeg,
        reviewDraft.boostBrightness,
        1600,
      );

      // Strict horizontal check for night signs if configured
      const isNightSign = reviewDraft.ranura.startsWith('Aviso noche');
      if (
        activeSession.sessionData.config?.modoEstrictoHorizontal &&
        isNightSign &&
        processed.height > processed.width
      ) {
        onNotify('Esta ranura requiere foto horizontal. Rótala 90° o tómala en paisaje.');
        setUploadingPhoto(false);
        return;
      }

      if (activeSession.isLocalDemo) {
        const record: CostaSurPhotoRecord = {
          id_registro: `loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          periodo: activeSession.sessionData.periodo,
          codigo_pdv: pdv.codigo_pdv,
          nombre_pdv: pdv.nombre_pdv,
          ranura: reviewDraft.ranura,
          marca: reviewDraft.marca,
          estado: 'PENDIENTE',
          local_data_url: processed.dataUrl,
          rotacion_deg: 0,
          codigo_verificacion: reviewDraft.codigoVerificacion,
          gps: reviewDraft.gps,
          plus_code: reviewDraft.plusCode,
          precision_gps_m: reviewDraft.precisionGpsM,
          origen_app: reviewDraft.origenApp,
          ancho_px: processed.width,
          alto_px: processed.height,
          fecha_subida: new Date().toISOString(),
        };
        saveLocalAlbumPhoto(record);
        await refreshActiveSession();
        setReviewDraft(null);
        onNotify(`Foto guardada en "${reviewDraft.ranura}" (Modo Local).`);
      } else {
        await callAppsScriptAction(
          'subirFoto',
          {
            rol: activeSession.rol,
            codigo_pdv: pdv.codigo_pdv,
            pin: activeSession.pin,
            ranura: reviewDraft.ranura,
            marca: reviewDraft.marca,
            rotacion_deg: 0, // already baked into processed canvas
            codigo_verificacion: reviewDraft.codigoVerificacion,
            gps: reviewDraft.gps,
            plus_code: reviewDraft.plusCode,
            precision_gps_m: reviewDraft.precisionGpsM,
            origen_app: reviewDraft.origenApp,
            base64: processed.base64,
            mimeType: processed.mimeType,
            ancho_px: processed.width,
            alto_px: processed.height,
          },
          scriptUrl,
        );
        await refreshActiveSession();
        setReviewDraft(null);
        onNotify(`Foto subida a Drive y registrada en "${reviewDraft.ranura}".`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo subir la foto.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  // Mark optional slot as "No aplica"
  const handleMarkNoAplica = async (ranura: string) => {
    if (!activeSession?.sessionData.pdv) return;
    const pdv = activeSession.sessionData.pdv;
    setStatusBusyId(ranura);
    try {
      if (activeSession.isLocalDemo) {
        const record: CostaSurPhotoRecord = {
          id_registro: `na_${Date.now().toString(36)}`,
          periodo: activeSession.sessionData.periodo,
          codigo_pdv: pdv.codigo_pdv,
          nombre_pdv: pdv.nombre_pdv,
          ranura,
          marca: pdv.marca,
          estado: 'NO_APLICA',
          origen_app: 'GEOCAM',
          fecha_subida: new Date().toISOString(),
        };
        saveLocalAlbumPhoto(record);
        await refreshActiveSession();
      } else {
        await callAppsScriptAction(
          'marcarNoAplica',
          {
            rol: activeSession.rol,
            codigo_pdv: pdv.codigo_pdv,
            pin: activeSession.pin,
            ranura,
            marca: pdv.marca,
            origen_app: 'GEOCAM',
          },
          scriptUrl,
        );
        await refreshActiveSession();
      }
      onNotify(`"${ranura}" marcada como No aplica.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo marcar No aplica.');
    } finally {
      setStatusBusyId('');
    }
  };

  // Confirm delete photo (Centered Modal — Lider or Admin)
  const handleExecuteDelete = async () => {
    if (!deleteTarget || !activeSession) return;
    setDeleteBusy(true);
    try {
      if (activeSession.isLocalDemo) {
        deleteLocalAlbumPhoto(deleteTarget.id_registro);
        await refreshActiveSession();
      } else {
        await callAppsScriptAction(
          'eliminarFoto',
          {
            rol: activeSession.rol,
            codigo_pdv: deleteTarget.codigo_pdv,
            pin: activeSession.pin,
            id_registro: deleteTarget.id_registro,
          },
          scriptUrl,
        );
        await refreshActiveSession();
      }
      onNotify('Registro fotográfico eliminado.');
      setDeleteTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo eliminar el registro.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // Admin: Approve or Return photo
  const handleUpdatePhotoStatus = async (
    record: CostaSurPhotoRecord,
    nuevoEstado: 'APROBADA' | 'DEVUELTA',
    observacion = '',
  ) => {
    if (!activeSession || activeSession.rol !== 'ADMIN') return;
    setStatusBusyId(record.id_registro);
    try {
      if (activeSession.isLocalDemo) {
        updateLocalAlbumPhotoStatus(record.id_registro, nuevoEstado, observacion);
        await refreshActiveSession();
      } else {
        await callAppsScriptAction(
          'actualizarEstadoFoto',
          {
            adminPin: activeSession.pin,
            idRegistro: record.id_registro,
            nuevoEstado,
            observacion,
          },
          scriptUrl,
        );
        await refreshActiveSession();
      }
      onNotify(
        nuevoEstado === 'APROBADA'
          ? 'Foto aprobada para el informe mensual.'
          : 'Foto devuelta al líder con observación.',
      );
      setReturnTarget(null);
      setReturnReason('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar el estado.');
    } finally {
      setStatusBusyId('');
    }
  };

  // Admin: Batch ZIP / Photos loader + AI classification
  const handleBatchFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeSession) return;
    const pdvs = activeSession.sessionData.pdvs || pdvCatalog;
    setBatchAnalyzing(true);
    setBatchProgressText('Extrayendo archivos...');

    const extracted: Array<{fileName: string; dataUrl: string}> = [];

    try {
      for (const file of Array.from(files)) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.zip')) {
          const zip = await JSZip.loadAsync(file);
          const entries = Object.values(zip.files).filter(
            (entry) =>
              !entry.dir &&
              !entry.name.startsWith('__MACOSX') &&
              /\.(jpe?g|png|webp)$/i.test(entry.name),
          );
          for (const entry of entries.slice(0, 40)) {
            const blob = await entry.async('blob');
            const mime = /\.png$/i.test(entry.name)
              ? 'image/png'
              : /\.webp$/i.test(entry.name)
              ? 'image/webp'
              : 'image/jpeg';
            const typedBlob = new Blob([blob], {type: mime});
            const dataUrl = await readBlobAsDataUrl(typedBlob);
            extracted.push({
              fileName: entry.name.split('/').pop() || entry.name,
              dataUrl,
            });
          }
        } else if (file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(lower)) {
          const dataUrl = await readBlobAsDataUrl(file);
          extracted.push({fileName: file.name, dataUrl});
        }
      }

      if (extracted.length === 0) {
        onNotify('No se encontraron imágenes (.jpg, .png, .webp) en la selección.');
        setBatchAnalyzing(false);
        setBatchProgressText('');
        return;
      }

      const classified: BatchItem[] = [];
      for (let i = 0; i < extracted.length; i++) {
        const item = extracted[i];
        setBatchProgressText(`Clasificando foto ${i + 1} de ${extracted.length} con IA...`);
        const ai = await classifyBatchPhoto(item.dataUrl, item.fileName, pdvs);
        classified.push({
          id: `bat_${Date.now().toString(36)}_${i}`,
          fileName: item.fileName,
          dataUrl: item.dataUrl,
          codigo_pdv: ai.codigo_pdv,
          ranura: ai.ranura,
          rotacion_deg: ai.rotacion_deg,
          confianza: ai.confianza,
          marca_agua: ai.marca_agua,
          source: ai.source,
          selected: ai.codigo_pdv !== 'DESCONOCIDO',
          status: 'ready',
        });
      }

      setBatchItems((prev) => [...classified, ...prev]);
      onNotify(`${classified.length} foto(s) clasificadas. Revisa y aprueba el lote.`);
    } catch {
      onNotify('Error al leer el paquete de fotos o archivo .ZIP.');
    } finally {
      setBatchAnalyzing(false);
      setBatchProgressText('');
    }
  };

  const handleAutoPickOnePerSlot = () => {
    const seen = new Set<string>();
    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.codigo_pdv === 'DESCONOCIDO') return {...item, selected: false};
        const key = `${item.codigo_pdv}__${item.ranura}`;
        if (seen.has(key)) return {...item, selected: false};
        seen.add(key);
        return {...item, selected: true};
      }),
    );
    onNotify('Se seleccionó 1 foto única por PDV y ranura.');
  };

  const handleProcessAndApproveBatch = async () => {
    if (!activeSession || activeSession.rol !== 'ADMIN') return;
    const toProcess = batchItems.filter(
      (it) => it.selected && it.codigo_pdv !== 'DESCONOCIDO' && it.status !== 'done',
    );
    if (toProcess.length === 0) {
      onNotify('Selecciona al menos una foto con PDV asignado para procesar.');
      return;
    }

    const pdvs = activeSession.sessionData.pdvs || pdvCatalog;
    setBatchUploading(true);
    let okCount = 0;

    for (const item of toProcess) {
      setBatchItems((prev) =>
        prev.map((b) => (b.id === item.id ? {...b, status: 'uploading'} : b)),
      );
      try {
        const pdv = pdvs.find((p) => p.codigo_pdv === item.codigo_pdv);
        const processed = await processImageForCostaSur(item.dataUrl, item.rotacion_deg, false, 1600);

        if (activeSession.isLocalDemo) {
          saveLocalAlbumPhoto({
            id_registro: `bat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
            periodo: activeSession.sessionData.periodo,
            codigo_pdv: item.codigo_pdv,
            nombre_pdv: pdv?.nombre_pdv || item.codigo_pdv,
            ranura: item.ranura,
            marca: pdv?.marca || 'POPSY',
            estado: 'APROBADA',
            local_data_url: processed.dataUrl,
            rotacion_deg: 0,
            origen_app: 'GEOCAM',
            ancho_px: processed.width,
            alto_px: processed.height,
            fecha_subida: new Date().toISOString(),
          });
        } else {
          const uploadRes = await callAppsScriptAction<{id_registro?: string}>(
            'subirFoto',
            {
              rol: 'ADMIN',
              codigo_pdv: item.codigo_pdv,
              pin: activeSession.pin,
              ranura: item.ranura,
              marca: pdv?.marca || 'POPSY',
              rotacion_deg: 0,
              origen_app: 'GEOCAM',
              base64: processed.base64,
              mimeType: processed.mimeType,
              ancho_px: processed.width,
              alto_px: processed.height,
            },
            scriptUrl,
          );
          if (uploadRes?.id_registro) {
            await callAppsScriptAction(
              'actualizarEstadoFoto',
              {
                adminPin: activeSession.pin,
                idRegistro: uploadRes.id_registro,
                nuevoEstado: 'APROBADA',
                observacion: 'Aprobada en carga masiva GeoCam',
              },
              scriptUrl,
            );
          }
        }
        okCount += 1;
        setBatchItems((prev) =>
          prev.map((b) => (b.id === item.id ? {...b, status: 'done'} : b)),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error al subir';
        setBatchItems((prev) =>
          prev.map((b) => (b.id === item.id ? {...b, status: 'error', errorMsg: msg} : b)),
        );
      }
    }

    setBatchUploading(false);
    await refreshActiveSession();
    onNotify(`${okCount} foto(s) del lote subidas y aprobadas.`);
  };

  // Admin: Generate Monthly PowerPoint (.pptx) + archive to Drive
  const adminPhotos = activeSession?.sessionData.fotos || [];
  const adminPdvs = activeSession?.sessionData.pdvs || pdvCatalog;

  const selectedPhotosForPptx = useMemo(() => {
    return adminPhotos.filter(
      (f) =>
        f.estado === 'APROBADA' &&
        selectedPdvCodes.has(f.codigo_pdv) &&
        !excludedPhotoIds.has(f.id_registro),
    );
  }, [adminPhotos, selectedPdvCodes, excludedPhotoIds]);

  const estimatedSlidesCount = useMemo(() => {
    const byPdv = new Map<string, number>();
    for (const f of selectedPhotosForPptx) {
      byPdv.set(f.codigo_pdv, (byPdv.get(f.codigo_pdv) || 0) + 1);
    }
    let slides = 1; // Cover
    byPdv.forEach((count) => {
      slides += Math.ceil(count / 4);
    });
    return slides;
  }, [selectedPhotosForPptx]);

  const handleEmitMonthlyPptx = async () => {
    if (!activeSession || activeSession.rol !== 'ADMIN') return;
    if (emissionStatus?.emitida && !allowReemit) {
      onNotify('La presentación del mes ya fue emitida. Activa "Permitir reemitir" para reemplazarla.');
      return;
    }
    if (selectedPhotosForPptx.length === 0) {
      onNotify('No hay fotos aprobadas seleccionadas para incluir en el PowerPoint.');
      return;
    }

    setGeneratingPptx(true);
    setPptxProgressMsg('Descargando imágenes en alta resolución...');
    try {
      const imageBase64Map: Record<string, string> = {};

      if (activeSession.isLocalDemo) {
        for (const f of selectedPhotosForPptx) {
          if (f.local_data_url) imageBase64Map[f.id_registro] = f.local_data_url;
        }
      } else {
        const driveIds = selectedPhotosForPptx
          .map((f) => f.drive_file_id)
          .filter((id): id is string => Boolean(id));

        // Fetch in batches of 8 to avoid Apps Script response size spikes
        for (let i = 0; i < driveIds.length; i += 8) {
          const chunkIds = driveIds.slice(i, i + 8);
          setPptxProgressMsg(
            `Descargando fotos (${Math.min(i + chunkIds.length, driveIds.length)}/${driveIds.length})...`,
          );
          const batchData = await callAppsScriptAction<Record<string, string>>(
            'obtenerImagenesBase64',
            {
              adminPin: activeSession.pin,
              driveFileIds: chunkIds,
            },
            scriptUrl,
          );
          if (batchData && typeof batchData === 'object') {
            Object.entries(batchData).forEach(([fid, b64]) => {
              if (typeof b64 === 'string' && b64) imageBase64Map[fid] = b64;
            });
          }
        }
      }

      setPptxProgressMsg('Construyendo diapositivas PowerPoint 16:9...');
      const result = await generateCostaSurPptx({
        coverTitle: adminCoverTitle.trim() || 'DISTRITO COSTA SUR',
        periodo: activeSession.sessionData.periodo,
        pdvs: adminPdvs,
        selectedPhotos: selectedPhotosForPptx,
        imageBase64Map,
      });

      if (activeSession.isLocalDemo) {
        const nextStatus: CostaSurEmissionStatus = {
          emitida: true,
          periodo: activeSession.sessionData.periodo,
          nombreArchivo: result.fileName,
          fechaEmision: new Date().toISOString(),
          totalDiapositivas: result.totalSlides,
        };
        saveLocalEmissionStatus(nextStatus);
        setEmissionStatus(nextStatus);
        onNotify(`PowerPoint descargado (${result.totalSlides} diapositivas).`);
      } else {
        setPptxProgressMsg('Archivando .pptx en Google Drive...');
        try {
          const saved = await callAppsScriptAction<unknown>(
            'guardarPresentacionMensualDrive',
            {
              adminPin: activeSession.pin,
              base64Pptx: result.base64Pptx,
              forzarReemision: allowReemit,
              tituloPersonalizado: adminCoverTitle.trim() || 'DISTRITO COSTA SUR',
              totalDiapositivas: result.totalSlides,
              pdvsIncluidos: result.pdvsIncluidos,
            },
            scriptUrl,
          );
          if (saved) {
            setEmissionStatus({
              ...normalizeEmissionStatus(saved, activeSession.sessionData.periodo),
              emitida: true,
            });
          }
          onNotify(`Presentación descargada y guardada en Drive (${result.totalSlides} diapositivas).`);
        } catch (driveErr) {
          onNotify(
            `PowerPoint descargado localmente. Aviso Drive: ${
              driveErr instanceof Error ? driveErr.message : 'no se pudo archivar'
            }`,
          );
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo generar la presentación .pptx.');
    } finally {
      setGeneratingPptx(false);
      setPptxProgressMsg('');
    }
  };

  // Filtered Admin Gallery
  const filteredAdminGallery = useMemo(() => {
    return adminPhotos.filter((f) => {
      if (adminFilterPdv !== 'ALL' && f.codigo_pdv !== adminFilterPdv) return false;
      if (adminFilterStatus !== 'ALL' && f.estado !== adminFilterStatus) return false;
      return true;
    });
  }, [adminPhotos, adminFilterPdv, adminFilterStatus]);

  // Leader 5-step progress metrics
  const leaderPhotos = activeSession?.rol === 'LIDER' ? activeSession.sessionData.fotos : [];
  const leaderCompletedSteps = useMemo(() => {
    return COSTA_SUR_SLOTS.filter((slot) =>
      leaderPhotos.some(
        (f) => f.ranura === slot.ranura && f.estado !== 'DEVUELTA',
      ),
    ).length;
  }, [leaderPhotos]);

  const leaderExtraPhotos = useMemo(
    () => leaderPhotos.filter((f) => !COSTA_SUR_SLOTS.some((s) => s.ranura === f.ranura)),
    [leaderPhotos],
  );

  const photoCapturesOnly = useMemo(
    () => captures.filter((c) => c.mediaType === 'photo'),
    [captures],
  );

  return (
    <div className="h-full flex flex-col bg-[#F6F7FB] overflow-hidden">
      {/* 4-Color Corporate Brand Stripe (Popsy Magenta · Café Crema · Cookie Jaar Mint · Juan Valdez Rojo) */}
      <div className="h-1.5 w-full grid grid-cols-4 shrink-0">
        <div className="bg-[#A80054]" />
        <div className="bg-[#ECD5B0]" />
        <div className="bg-[#95D5CE]" />
        <div className="bg-[#B30838]" />
      </div>

      {/* Top Module Bar */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToCamera}
            aria-label="Volver a Cámara"
            className="hidden lg:inline-flex min-h-[40px] px-3 items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Cámara</span>
          </button>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate leading-tight">
              Álbum de Fotos · Costa Sur
            </h1>
            <p className="text-[11px] text-slate-500 truncate">
              {isOfficialCostaSur
                ? `Costa Sur conectado · ${formatPeriodoLabelEs(activeSession?.sessionData.periodo || getCurrentPeriodoYm())}`
                : isConnectedMode
                ? `Documento propio conectado · ${formatPeriodoLabelEs(activeSession?.sessionData.periodo || getCurrentPeriodoYm())}`
                : `Modo Local GeoCam · ${formatPeriodoLabelEs(getCurrentPeriodoYm())}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setGuideModalOpen(true)}
            className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#C8105E]" />
            <span className="hidden sm:inline">Guía</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setUrlDraft(scriptUrl);
              setConnectionError('');
              setConnectionInfo('');
              setProvisionError('');
              setConfigTab('create');
              setConfigModalOpen(true);
            }}
            className={`min-h-[40px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              isConnectedMode
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
            }`}
          >
            {isConnectedMode ? (
              <FolderPlus className="w-4 h-4 text-emerald-600" />
            ) : (
              <Link2 className="w-4 h-4 text-amber-700" />
            )}
            <span>{isOfficialCostaSur ? 'Mi Documento' : isConnectedMode ? 'Mi Servidor' : 'Conectar'}</span>
          </button>

          {activeSession && (
            <button
              type="button"
              onClick={handleSignOutSession}
              aria-label="Cerrar sesión del álbum"
              className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:text-red-700 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Scrollable Stage */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6">
        <div className="max-w-6xl mx-auto space-y-5 pb-10">
          {/* ==========================================================
              1. LOGIN SCREEN (No active session yet)
             ========================================================== */}
          {!activeSession && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Brand Context & Integration Summary */}
              <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#C8105E] text-white flex items-center justify-center shrink-0">
                    <Store className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8105E]">
                      Popsy & Juan Valdez
                    </p>
                    <h2 className="text-lg font-extrabold text-slate-900 leading-tight">
                      Distrito Costa Sur
                    </h2>
                  </div>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Captura los 5 ángulos oficiales directamente con la cámara verificada de{' '}
                  <strong className="text-slate-900">GeoCam</strong> (marca de agua, GPS y código
                  único) y genera el informe mensual en PowerPoint{' '}
                  <span className="font-mono font-semibold text-slate-800">.pptx</span>.
                </p>

                <div className="divide-y divide-slate-100 border-t border-b border-slate-100 text-xs">
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-500">Servidor activo</span>
                    <span
                      className={`font-bold ${
                        isConnectedMode ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isOfficialCostaSur
                        ? 'Costa Sur (Preconfigurado)'
                        : isConnectedMode
                        ? 'Documento propio vinculado'
                        : 'Modo Local'}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-500">Puntos de venta cargados</span>
                    <span className="font-bold text-slate-900 font-mono">
                      {loadingCatalog ? 'Cargando...' : pdvCatalog.length}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-500">Cámara vinculada</span>
                    <span className="font-bold text-[#C8105E]">GeoCam + Marca de Agua</span>
                  </div>
                </div>

                {/* New Users: Create their own Drive Folder + Google Sheet with exact 4-tab structure */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <FileSpreadsheet className="w-4 h-4 text-[#00897B] shrink-0 mt-0.5" />
                    <p className="text-xs text-slate-700 leading-relaxed">
                      <strong className="text-slate-900">¿Eres un usuario o distrito nuevo?</strong>{' '}
                      Crea automáticamente en tu propio Google Drive el documento de Google Sheets y
                      carpetas (<span className="font-mono">Config, PDVs, Fotos, Emisiones</span>)
                      para manejar tus propios puntos de venta.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUrlDraft(scriptUrl);
                      setProvisionError('');
                      setConfigTab('create');
                      setConfigModalOpen(true);
                    }}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#00897B] hover:opacity-95 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" />
                    <span>Crear mi propio documento en Drive</span>
                  </button>
                </div>
              </div>

              {/* Right: Role Login Card */}
              <div className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs">
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginRole('LIDER');
                      setLoginError('');
                    }}
                    className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                      loginRole === 'LIDER'
                        ? 'bg-[#C8105E] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Líder de Punto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginRole('ADMIN');
                      setLoginError('');
                    }}
                    className={`min-h-[44px] rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                      loginRole === 'ADMIN'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Administrador
                  </button>
                </div>

                <form onSubmit={handleLogin} className="mt-5 space-y-4">
                  {loginRole === 'LIDER' && (
                    <>
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700">
                          Filtrar marca
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          {(
                            [
                              {id: 'ALL', label: 'Todas'},
                              {id: 'POPSY', label: 'Solo Popsy'},
                              {id: 'JUAN_VALDEZ', label: 'Juan Valdez'},
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setBrandFilter(opt.id)}
                              className={`min-h-[42px] px-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                                brandFilter === opt.id
                                  ? opt.id === 'POPSY'
                                    ? 'bg-[#C8105E] border-[#C8105E] text-white'
                                    : opt.id === 'JUAN_VALDEZ'
                                    ? 'bg-[#B30838] border-[#B30838] text-white'
                                    : 'bg-slate-900 border-slate-900 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="costa-sur-pdv-select"
                          className="text-xs font-bold text-slate-700"
                        >
                          Punto de Venta (PDV)
                        </label>
                        <select
                          id="costa-sur-pdv-select"
                          value={selectedPdvCode}
                          onChange={(e) => setSelectedPdvCode(e.target.value)}
                          className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#C8105E]"
                        >
                          {filteredLoginPdvs.map((p) => (
                            <option key={p.codigo_pdv} value={p.codigo_pdv}>
                              {p.marca === 'JUAN_VALDEZ' ? '[JV] ' : '[POPSY] '}
                              {p.nombre_pdv} ({p.ciudad})
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="costa-sur-pin-input"
                      className="text-xs font-bold text-slate-700 flex items-center justify-between"
                    >
                      <span>
                        {loginRole === 'ADMIN' ? 'PIN Maestro de Administrador' : 'PIN del Punto de Venta'}
                      </span>
                      {!isConnectedMode && (
                        <span className="text-[11px] font-medium text-amber-700">
                          Modo local: usa cualquier PIN
                        </span>
                      )}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="costa-sur-pin-input"
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        placeholder={
                          loginRole === 'ADMIN'
                            ? 'Ingresa el PIN maestro'
                            : 'Ingresa el PIN de tu PDV'
                        }
                        className="w-full min-h-[46px] rounded-xl border border-slate-300 pl-10 pr-4 text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#C8105E]"
                      />
                    </div>
                  </div>

                  {loginError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-800 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{loginError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loginBusy}
                    className={`w-full min-h-[48px] rounded-xl text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-opacity hover:opacity-95 disabled:opacity-50 cursor-pointer ${
                      loginRole === 'ADMIN' ? 'bg-slate-900' : 'bg-[#C8105E]'
                    }`}
                  >
                    {loginBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Validando acceso...</span>
                      </>
                    ) : (
                      <span>
                        {loginRole === 'ADMIN'
                          ? 'Ingresar al Panel Administrador'
                          : 'Ingresar al Álbum del Punto'}
                      </span>
                    )}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ==========================================================
              2. LÍDER VIEW (5 Official Steps + Direct GeoCam Capture)
             ========================================================== */}
          {activeSession && activeSession.rol === 'LIDER' && activeSession.sessionData.pdv && (
            <>
              {/* PDV Banner + Progress */}
              <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider">
                      <span
                        className={
                          activeSession.sessionData.pdv.marca === 'JUAN_VALDEZ'
                            ? 'text-[#B30838]'
                            : 'text-[#C8105E]'
                        }
                      >
                        {activeSession.sessionData.pdv.marca === 'JUAN_VALDEZ'
                          ? 'Juan Valdez'
                          : 'Popsy'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-mono text-slate-600">
                        {activeSession.sessionData.pdv.codigo_pdv}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">
                        {activeSession.sessionData.pdv.ciudad}
                      </span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                      {activeSession.sessionData.pdv.nombre_pdv}
                    </h2>
                    {activeSession.sessionData.pdv.direccion_oficial && (
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {activeSession.sessionData.pdv.direccion_oficial}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-bold ${
                        activeSession.sessionData.ventanaAbierta
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      {activeSession.sessionData.ventanaAbierta
                        ? 'Ventana ABIERTA'
                        : 'Ventana CERRADA'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshActiveSession()}
                      disabled={syncingData}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
                      <span>Actualizar</span>
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-slate-600">Avance del mes ({formatPeriodoLabelEs(activeSession.sessionData.periodo)})</span>
                    <span className="font-mono text-slate-900">
                      {leaderCompletedSteps} / {COSTA_SUR_SLOTS.length} completadas
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.round((leaderCompletedSteps / COSTA_SUR_SLOTS.length) * 100)}%`,
                        background:
                          activeSession.sessionData.pdv.marca === 'JUAN_VALDEZ'
                            ? '#B30838'
                            : 'linear-gradient(90deg, #C8105E 0%, #4DB6AC 100%)',
                      }}
                    />
                  </div>
                </div>
              </section>

              {/* 5 Official Slots Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {COSTA_SUR_SLOTS.map((slot, index) => {
                  const slotPhotos = leaderPhotos.filter((f) => f.ranura === slot.ranura);
                  const latest = slotPhotos[0] || null;
                  const isNoAplica = latest?.estado === 'NO_APLICA';
                  const isApproved = latest?.estado === 'APROBADA';
                  const isReturned = latest?.estado === 'DEVUELTA';
                  const thumbUrl = latest ? buildDriveImageThumbUrl(latest) : '';

                  return (
                    <article
                      key={slot.ranura}
                      className={`bg-white rounded-3xl border p-4 flex flex-col justify-between gap-3.5 shadow-xs ${
                        isReturned
                          ? 'border-red-300 ring-1 ring-red-200'
                          : isApproved
                          ? 'border-emerald-300'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                              Paso 0{index + 1} · {slot.required ? 'Obligatoria' : 'Opcional'}
                            </p>
                            <h3 className="text-sm font-extrabold text-slate-900 mt-0.5">
                              {slot.ranura}
                            </h3>
                          </div>
                          <span
                            className={`text-[11px] font-extrabold shrink-0 ${
                              isApproved
                                ? 'text-emerald-700'
                                : isReturned
                                ? 'text-red-700'
                                : isNoAplica
                                ? 'text-slate-500'
                                : latest
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {isApproved
                              ? 'Aprobada'
                              : isReturned
                              ? 'Devuelta'
                              : isNoAplica
                              ? 'No aplica'
                              : latest
                              ? 'Pendiente'
                              : 'Sin foto'}
                          </span>
                        </div>

                        {/* Preview or Hint */}
                        {latest && !isNoAplica ? (
                          <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-video border border-slate-200">
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={slot.ranura}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-400 text-xs">
                                Imagen en Google Drive
                              </div>
                            )}
                            <div className="absolute top-2 right-2 flex items-center gap-1.5">
                              {thumbUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFullscreenImage({
                                      url: thumbUrl,
                                      title: slot.ranura,
                                      subtitle: latest.codigo_verificacion
                                        ? `Código GeoCam: ${latest.codigo_verificacion}`
                                        : activeSession.sessionData.pdv?.nombre_pdv,
                                    })
                                  }
                                  aria-label="Ver foto ampliada"
                                  className="min-w-[36px] min-h-[36px] rounded-xl bg-black/65 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              )}
                              {activeSession.sessionData.config?.permitirEliminarLider !== false &&
                                !isApproved && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(latest)}
                                    aria-label="Eliminar foto"
                                    className="min-w-[36px] min-h-[36px] rounded-xl bg-red-600/85 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                            </div>
                            {latest.codigo_verificacion && (
                              <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/70 text-white text-[10px] font-mono font-semibold">
                                GeoCam · {latest.codigo_verificacion}
                              </div>
                            )}
                          </div>
                        ) : isNoAplica ? (
                          <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-4 flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-600">
                              Marcada como No aplica en este punto.
                            </span>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(latest!)}
                              className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                            >
                              Deshacer
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500 leading-relaxed bg-slate-50 rounded-2xl p-3 border border-slate-100">
                            {slot.hint}
                          </p>
                        )}

                        {isReturned && latest?.observacion && (
                          <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-900">
                            <strong>Observación Admin:</strong> {latest.observacion}
                          </div>
                        )}
                      </div>

                      {/* Slot Action Buttons */}
                      <div className="space-y-2 pt-1">
                        <button
                          type="button"
                          disabled={!activeSession.sessionData.ventanaAbierta}
                          onClick={() => handleStartGeoCamSlotCapture(slot.ranura)}
                          className="w-full min-h-[44px] rounded-xl bg-[#C8105E] hover:opacity-95 disabled:opacity-45 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>{latest && !isNoAplica ? 'Retomar con GeoCam' : 'Tomar con GeoCam'}</span>
                        </button>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            disabled={!activeSession.sessionData.ventanaAbierta}
                            onClick={() => setGalleryPickerSlot(slot.ranura)}
                            className="min-h-[40px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5 text-[#4DB6AC]" />
                            <span>Galería GeoCam</span>
                          </button>

                          <button
                            type="button"
                            disabled={!activeSession.sessionData.ventanaAbierta}
                            onClick={() => handleTriggerSlotFileUpload(slot.ranura)}
                            className="min-h-[40px] px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5 text-slate-600" />
                            <span>Subir archivo</span>
                          </button>
                        </div>

                        {!slot.required && !isNoAplica && !isApproved && (
                          <button
                            type="button"
                            disabled={
                              !activeSession.sessionData.ventanaAbierta ||
                              statusBusyId === slot.ranura
                            }
                            onClick={() => void handleMarkNoAplica(slot.ranura)}
                            className="w-full min-h-[38px] rounded-xl text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            {statusBusyId === slot.ranura
                              ? 'Marcando...'
                              : 'No aplica en este punto'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}

                {/* Additional Evidence Card */}
                <article className="bg-white rounded-3xl border border-dashed border-slate-300 p-4 flex flex-col justify-between gap-3.5">
                  <div className="space-y-2">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                      Complementario
                    </p>
                    <h3 className="text-sm font-extrabold text-slate-900">Evidencia adicional</h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Agrega fotos extra del punto (iluminación, fachada complementaria o detalle de
                      mantenimiento).
                    </p>
                    {leaderExtraPhotos.length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5 pt-1">
                        {leaderExtraPhotos.slice(0, 6).map((ex) => {
                          const u = buildDriveImageThumbUrl(ex);
                          return (
                            <button
                              key={ex.id_registro}
                              type="button"
                              onClick={() =>
                                u &&
                                setFullscreenImage({
                                  url: u,
                                  title: ex.ranura,
                                  subtitle: ex.codigo_verificacion || ex.nombre_pdv,
                                })
                              }
                              className="aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200 cursor-pointer"
                            >
                              {u ? (
                                <img
                                  src={u}
                                  alt={ex.ranura}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="w-4 h-4 m-auto text-slate-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={!activeSession.sessionData.ventanaAbierta}
                      onClick={() => handleStartGeoCamSlotCapture('Evidencia adicional')}
                      className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Tomar adicional con GeoCam</span>
                    </button>
                    <button
                      type="button"
                      disabled={!activeSession.sessionData.ventanaAbierta}
                      onClick={() => setGalleryPickerSlot('Evidencia adicional')}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-[#4DB6AC]" />
                      <span>Elegir de Galería GeoCam</span>
                    </button>
                  </div>
                </article>
              </div>

              <input
                ref={slotFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleSlotFileChosen}
              />
            </>
          )}

          {/* ==========================================================
              3. ADMIN VIEW (KPIs · .ZIP AI Batch · PDV Table · Gallery · .PPTX)
             ========================================================== */}
          {activeSession && activeSession.rol === 'ADMIN' && (
            <>
              {/* 4 KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    PDVs Activos
                  </p>
                  <p className="text-2xl font-extrabold text-slate-900 font-mono mt-1">
                    {adminPdvs.length}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Aprobadas
                  </p>
                  <p className="text-2xl font-extrabold text-emerald-700 font-mono mt-1">
                    {adminPhotos.filter((f) => f.estado === 'APROBADA').length}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                    Pendientes
                  </p>
                  <p className="text-2xl font-extrabold text-amber-700 font-mono mt-1">
                    {adminPhotos.filter((f) => f.estado === 'PENDIENTE').length}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C8105E]">
                    Diapositivas .pptx
                  </p>
                  <p className="text-2xl font-extrabold text-[#C8105E] font-mono mt-1">
                    {selectedPhotosForPptx.length > 0 ? estimatedSlidesCount : 0}
                  </p>
                </div>
              </div>

              {/* Monthly PowerPoint Generator Card */}
              <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-[#C8105E] text-white flex items-center justify-center shrink-0">
                      <Presentation className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">
                        Presentación Mensual PowerPoint (.pptx)
                      </h2>
                      <p className="text-xs text-slate-500">
                        Portada blanca + barra 4 colores corporativa · {selectedPhotosForPptx.length}{' '}
                        foto(s) aprobada(s) en {selectedPdvCodes.size} PDV(s)
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void refreshActiveSession()}
                    disabled={syncingData}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
                    <span>Sincronizar</span>
                  </button>
                </div>

                {emissionStatus?.emitida && (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-emerald-950">
                      <strong>Presentación del mes ya emitida:</strong>{' '}
                      {emissionStatus.nombreArchivo || formatPeriodoLabelEs(emissionStatus.periodo)}
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowReemit}
                        onChange={(e) => setAllowReemit(e.target.checked)}
                        className="w-4 h-4 accent-[#C8105E]"
                      />
                      <span>Permitir reemitir (excepción)</span>
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-7 space-y-1">
                    <label
                      htmlFor="costa-sur-cover-title"
                      className="text-xs font-bold text-slate-700"
                    >
                      Título de la portada (.pptx)
                    </label>
                    <input
                      id="costa-sur-cover-title"
                      type="text"
                      value={adminCoverTitle}
                      onChange={(e) => setAdminCoverTitle(e.target.value)}
                      placeholder="DISTRITO COSTA SUR"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-sm font-bold text-slate-900 focus:outline-none focus:border-[#C8105E]"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <button
                      type="button"
                      disabled={generatingPptx || selectedPhotosForPptx.length === 0}
                      onClick={() => void handleEmitMonthlyPptx()}
                      className="w-full min-h-[44px] rounded-xl bg-[#C8105E] hover:opacity-95 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {generatingPptx ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span className="truncate">{pptxProgressMsg || 'Generando .pptx...'}</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          <span>Emitir PowerPoint ({estimatedSlidesCount} diapos)</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </section>

              {/* Batch .ZIP / Photos Loader with AI */}
              <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="w-5 h-5 text-[#C8105E]" />
                    <div>
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                        Carga en Lote (.ZIP o Fotos) con Clasificación IA
                      </h3>
                      <p className="text-xs text-slate-500">
                        Detecta automáticamente el PDV, la ranura y la rotación usando Gemini Vision.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={batchAnalyzing}
                    onClick={() => batchFileInputRef.current?.click()}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {batchAnalyzing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{batchProgressText || 'Analizando...'}</span>
                      </>
                    ) : (
                      <>
                        <FileArchive className="w-4 h-4" />
                        <span>Cargar .ZIP o Fotos</span>
                      </>
                    )}
                  </button>
                  <input
                    ref={batchFileInputRef}
                    type="file"
                    multiple
                    accept=".zip,image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleBatchFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>

                {batchItems.length > 0 && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-600">
                        {batchItems.filter((b) => b.selected).length} de {batchItems.length}{' '}
                        seleccionadas
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAutoPickOnePerSlot}
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                        >
                          Escoger 1 foto por ángulo/ranura
                        </button>
                        <button
                          type="button"
                          onClick={() => setBatchItems([])}
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Limpiar lote
                        </button>
                        <button
                          type="button"
                          disabled={batchUploading}
                          onClick={() => void handleProcessAndApproveBatch()}
                          className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {batchUploading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Procesar y Aprobar Lote</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {batchItems.map((item) => (
                        <div
                          key={item.id}
                          className={`rounded-2xl border p-3 space-y-2.5 ${
                            item.status === 'done'
                              ? 'border-emerald-300 bg-emerald-50/40'
                              : item.status === 'error'
                              ? 'border-red-300 bg-red-50/40'
                              : 'border-slate-200 bg-slate-50/40'
                          }`}
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              disabled={item.status === 'done'}
                              onChange={(e) =>
                                setBatchItems((prev) =>
                                  prev.map((b) =>
                                    b.id === item.id ? {...b, selected: e.target.checked} : b,
                                  ),
                                )
                              }
                              className="w-4 h-4 mt-1 accent-[#C8105E] cursor-pointer"
                            />
                            <img
                              src={item.dataUrl}
                              alt={item.fileName}
                              style={{transform: `rotate(${item.rotacion_deg}deg)`}}
                              className="w-16 h-16 rounded-xl object-cover bg-slate-900 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {item.fileName}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {item.source === 'gemini' ? 'IA Gemini' : 'Nombre'} · Confianza{' '}
                                <strong>{item.confianza}</strong>
                              </p>
                              {item.status === 'done' && (
                                <p className="text-[11px] font-bold text-emerald-700 mt-0.5">
                                  Subida y aprobada
                                </p>
                              )}
                              {item.errorMsg && (
                                <p className="text-[11px] font-bold text-red-700 mt-0.5">
                                  {item.errorMsg}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <select
                              value={item.codigo_pdv}
                              disabled={item.status === 'done'}
                              onChange={(e) =>
                                setBatchItems((prev) =>
                                  prev.map((b) =>
                                    b.id === item.id
                                      ? {
                                          ...b,
                                          codigo_pdv: e.target.value,
                                          selected: e.target.value !== 'DESCONOCIDO',
                                        }
                                      : b,
                                  ),
                                )
                              }
                              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                            >
                              <option value="DESCONOCIDO">-- Asignar PDV --</option>
                              {adminPdvs.map((p) => (
                                <option key={p.codigo_pdv} value={p.codigo_pdv}>
                                  {p.nombre_pdv} ({p.ciudad})
                                </option>
                              ))}
                            </select>

                            <div className="flex gap-1.5">
                              <select
                                value={item.ranura}
                                disabled={item.status === 'done'}
                                onChange={(e) =>
                                  setBatchItems((prev) =>
                                    prev.map((b) =>
                                      b.id === item.id ? {...b, ranura: e.target.value} : b,
                                    ),
                                  )
                                }
                                className="flex-1 min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
                              >
                                {COSTA_SUR_ALL_SLOT_NAMES.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={item.status === 'done'}
                                onClick={() =>
                                  setBatchItems((prev) =>
                                    prev.map((b) =>
                                      b.id === item.id
                                        ? {...b, rotacion_deg: (b.rotacion_deg + 90) % 360}
                                        : b,
                                    ),
                                  )
                                }
                                aria-label="Rotar 90 grados"
                                className="min-w-[38px] min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* PDV Selection Table */}
              <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Puntos de Venta incluidos en .pptx
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedPdvCodes(new Set(adminPdvs.map((p) => p.codigo_pdv)))}
                      className="min-h-[36px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      Marcar todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPdvCodes(new Set())}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-600 cursor-pointer"
                    >
                      Limpiar puntos
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                        <th className="py-2.5 pr-2 w-9">Inc.</th>
                        <th className="py-2.5 px-2">Punto de Venta</th>
                        <th className="py-2.5 px-2">Marca</th>
                        <th className="py-2.5 px-2 text-right">Aprob.</th>
                        <th className="py-2.5 px-2 text-right">Pend.</th>
                        <th className="py-2.5 pl-2 text-right">N/A</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {adminPdvs.map((pdv) => {
                        const ofPdv = adminPhotos.filter((f) => f.codigo_pdv === pdv.codigo_pdv);
                        const aprob = ofPdv.filter((f) => f.estado === 'APROBADA').length;
                        const pend = ofPdv.filter((f) => f.estado === 'PENDIENTE').length;
                        const na = ofPdv.filter((f) => f.estado === 'NO_APLICA').length;
                        const checked = selectedPdvCodes.has(pdv.codigo_pdv);

                        return (
                          <tr key={pdv.codigo_pdv} className="hover:bg-slate-50/70">
                            <td className="py-2.5 pr-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setSelectedPdvCodes((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(pdv.codigo_pdv);
                                    else next.delete(pdv.codigo_pdv);
                                    return next;
                                  });
                                }}
                                className="w-4 h-4 accent-[#C8105E] cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-2">
                              <p className="font-bold text-slate-900">{pdv.nombre_pdv}</p>
                              <p className="text-[11px] text-slate-500">
                                {pdv.codigo_pdv} · {pdv.ciudad}
                              </p>
                            </td>
                            <td className="py-2.5 px-2 font-bold">
                              <span
                                className={
                                  pdv.marca === 'JUAN_VALDEZ' ? 'text-[#B30838]' : 'text-[#C8105E]'
                                }
                              >
                                {pdv.marca === 'JUAN_VALDEZ' ? 'Juan Valdez' : 'Popsy'}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold text-emerald-700">
                              {aprob}
                            </td>
                            <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-700">
                              {pend}
                            </td>
                            <td className="py-2.5 pl-2 text-right font-mono text-slate-500">
                              {na}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Admin Photo Review Gallery */}
              <section className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    Galería de Revisión ({filteredAdminGallery.length})
                  </h3>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={adminFilterPdv}
                      onChange={(e) => setAdminFilterPdv(e.target.value)}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                    >
                      <option value="ALL">Todos los PDVs</option>
                      {adminPdvs.map((p) => (
                        <option key={p.codigo_pdv} value={p.codigo_pdv}>
                          {p.nombre_pdv}
                        </option>
                      ))}
                    </select>

                    <select
                      value={adminFilterStatus}
                      onChange={(e) => setAdminFilterStatus(e.target.value)}
                      className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800"
                    >
                      <option value="ALL">Todos los estados</option>
                      <option value="PENDIENTE">Pendientes</option>
                      <option value="APROBADA">Aprobadas</option>
                      <option value="DEVUELTA">Devueltas</option>
                      <option value="NO_APLICA">No aplica</option>
                    </select>
                  </div>
                </div>

                {filteredAdminGallery.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
                    No hay registros fotográficos con los filtros seleccionados.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredAdminGallery.map((rec) => {
                      const thumbUrl = buildDriveImageThumbUrl(rec);
                      const included = !excludedPhotoIds.has(rec.id_registro);
                      const busy = statusBusyId === rec.id_registro;

                      return (
                        <article
                          key={rec.id_registro}
                          className="rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between bg-white"
                        >
                          <div>
                            {rec.estado !== 'NO_APLICA' ? (
                              <div className="relative aspect-video bg-slate-950">
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={rec.ranura}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                                    Vista previa Drive
                                  </div>
                                )}
                                {thumbUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFullscreenImage({
                                        url: thumbUrl,
                                        title: `${rec.nombre_pdv} · ${rec.ranura}`,
                                        subtitle: rec.codigo_verificacion
                                          ? `GeoCam: ${rec.codigo_verificacion}`
                                          : rec.estado,
                                      })
                                    }
                                    aria-label="Ampliar imagen"
                                    className="absolute top-2 right-2 min-w-[36px] min-h-[36px] rounded-xl bg-black/65 hover:bg-black/80 text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="h-24 bg-slate-50 flex items-center justify-center text-xs font-bold text-slate-500 border-b border-slate-100">
                                Marcada como NO APLICA
                              </div>
                            )}

                            <div className="p-3.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-extrabold text-[#C8105E] truncate">
                                  {rec.nombre_pdv}
                                </span>
                                <span
                                  className={`text-[11px] font-extrabold shrink-0 ${
                                    rec.estado === 'APROBADA'
                                      ? 'text-emerald-700'
                                      : rec.estado === 'DEVUELTA'
                                      ? 'text-red-700'
                                      : rec.estado === 'NO_APLICA'
                                      ? 'text-slate-500'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {rec.estado}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-slate-900">{rec.ranura}</p>
                              {rec.codigo_verificacion && (
                                <p className="text-[11px] font-mono text-slate-500">
                                  GeoCam: {rec.codigo_verificacion}
                                </p>
                              )}
                              {rec.observacion && (
                                <p className="text-[11px] text-red-700 bg-red-50 rounded-lg px-2 py-1">
                                  Obs: {rec.observacion}
                                </p>
                              )}
                              {rec.estado === 'APROBADA' && (
                                <label className="inline-flex items-center gap-2 pt-1 text-xs font-semibold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={included}
                                    onChange={(e) => {
                                      setExcludedPhotoIds((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.delete(rec.id_registro);
                                        else next.add(rec.id_registro);
                                        return next;
                                      });
                                    }}
                                    className="w-4 h-4 accent-[#C8105E]"
                                  />
                                  <span>Incluir en .pptx</span>
                                </label>
                              )}
                            </div>
                          </div>

                          <div className="px-3.5 pb-3.5 flex items-center gap-1.5">
                            {rec.estado !== 'NO_APLICA' && rec.estado !== 'APROBADA' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleUpdatePhotoStatus(rec, 'APROBADA', '')}
                                className="flex-1 min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aprobar</span>
                              </button>
                            )}
                            {rec.estado !== 'NO_APLICA' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setReturnTarget(rec);
                                  setReturnReason(rec.observacion || '');
                                }}
                                className="flex-1 min-h-[38px] rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Devolver</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setDeleteTarget(rec)}
                              aria-label="Eliminar registro"
                              className="min-w-[38px] min-h-[38px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* ==========================================================
          MODAL: REVISIÓN PREVIA ANTES DE SUBIR (Líder)
         ========================================================== */}
      {reviewDraft && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-lg max-h-[92dvh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Revisión Previa</h3>
                <p className="text-xs text-slate-500">
                  {reviewDraft.origenApp === 'GEOCAM'
                    ? 'Evidencia verificada desde cámara GeoCam'
                    : 'Archivo cargado desde el dispositivo'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDraft(null)}
                aria-label="Cerrar revisión"
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Live Rotated / Brightened Preview */}
              <div className="rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center border border-slate-200">
                <img
                  src={reviewDraft.sourceDataUrl}
                  alt="Vista previa"
                  style={{
                    transform: `rotate(${reviewDraft.rotationDeg}deg)`,
                    filter: reviewDraft.boostBrightness
                      ? 'brightness(1.22) contrast(1.08) saturate(1.06)'
                      : 'none',
                  }}
                  className="max-w-full max-h-full object-contain transition-transform duration-200"
                />
              </div>

              {/* Rotate + Night Brightness */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setReviewDraft((prev) =>
                      prev ? {...prev, rotationDeg: (prev.rotationDeg + 90) % 360} : prev,
                    )
                  }
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-4 h-4 text-[#C8105E]" />
                  <span>Rotar 90° ({reviewDraft.rotationDeg}°)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setReviewDraft((prev) =>
                      prev ? {...prev, boostBrightness: !prev.boostBrightness} : prev,
                    )
                  }
                  className={`min-h-[44px] rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    reviewDraft.boostBrightness
                      ? 'border-amber-400 bg-amber-50 text-amber-950'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <SunMedium className="w-4 h-4 text-amber-600" />
                  <span>Brillo nocturno {reviewDraft.boostBrightness ? 'ON' : 'OFF'}</span>
                </button>
              </div>

              {/* Brand & Slot Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Marca</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setReviewDraft((prev) => (prev ? {...prev, marca: 'POPSY'} : prev))
                      }
                      className={`min-h-[42px] rounded-xl text-xs font-extrabold border cursor-pointer ${
                        reviewDraft.marca === 'POPSY'
                          ? 'bg-[#C8105E] border-[#C8105E] text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      Popsy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReviewDraft((prev) => (prev ? {...prev, marca: 'JUAN_VALDEZ'} : prev))
                      }
                      className={`min-h-[42px] rounded-xl text-xs font-extrabold border cursor-pointer ${
                        reviewDraft.marca === 'JUAN_VALDEZ'
                          ? 'bg-[#B30838] border-[#B30838] text-white'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      Juan Valdez
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">Ranura del álbum</label>
                  <select
                    value={reviewDraft.ranura}
                    onChange={(e) =>
                      setReviewDraft((prev) => (prev ? {...prev, ranura: e.target.value} : prev))
                    }
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-900"
                  >
                    {COSTA_SUR_ALL_SLOT_NAMES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* GeoCam Verified Metadata Summary */}
              {(reviewDraft.codigoVerificacion || reviewDraft.gps) && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-700 space-y-1">
                  <p className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Telemetría GeoCam vinculada</span>
                  </p>
                  {reviewDraft.codigoVerificacion && (
                    <p className="font-mono">Código: {reviewDraft.codigoVerificacion}</p>
                  )}
                  {reviewDraft.gps && (
                    <p className="font-mono">
                      GPS: {reviewDraft.gps}
                      {reviewDraft.precisionGpsM ? ` (±${reviewDraft.precisionGpsM}m)` : ''}
                    </p>
                  )}
                  {reviewDraft.plusCode && <p className="font-mono">Plus Code: {reviewDraft.plusCode}</p>}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2.5">
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => {
                  const slot = reviewDraft.ranura;
                  setReviewDraft(null);
                  handleStartGeoCamSlotCapture(slot);
                }}
                className="min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
              >
                Retomar
              </button>
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => void handleConfirmReviewUpload()}
                className="flex-1 min-h-[46px] rounded-xl bg-[#C8105E] hover:opacity-95 disabled:opacity-50 text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
              >
                {uploadingPhoto ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Subiendo evidencia...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Confirmar y Subir</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL: ELEGIR FOTO DESDE GALERÍA GEOCAM
         ========================================================== */}
      {galleryPickerSlot && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-xl max-h-[88dvh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Elegir de Galería GeoCam
                </h3>
                <p className="text-xs text-slate-500">Ranura: {galleryPickerSlot}</p>
              </div>
              <button
                type="button"
                onClick={() => setGalleryPickerSlot(null)}
                aria-label="Cerrar selector"
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto">
              {photoCapturesOnly.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-xs text-slate-500">
                    Todavía no tienes fotos guardadas en GeoCam.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const target = galleryPickerSlot;
                      setGalleryPickerSlot(null);
                      handleStartGeoCamSlotCapture(target);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-[#C8105E] text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Tomar foto ahora con GeoCam</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {photoCapturesOnly.slice(0, 36).map((cap) => (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => void handlePickGeoCamCapture(cap)}
                      className="group rounded-2xl overflow-hidden border border-slate-200 hover:border-[#C8105E] bg-slate-950 text-left cursor-pointer"
                    >
                      <div className="aspect-4/3 overflow-hidden bg-slate-900">
                        {cap.thumbnailDataUrl ? (
                          <img
                            src={cap.thumbnailDataUrl}
                            alt={cap.fileName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400">
                            <ImageIcon className="w-5 h-5" />
                          </div>
                        )}
                      </div>
                      <div className="p-2 bg-white">
                        <p className="text-[10px] font-mono font-bold text-slate-800 truncate">
                          {cap.photoCode}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {cap.address || cap.projectName}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL: MI DOCUMENTO (NUEVO USUARIO) & SERVIDOR APPS SCRIPT
         ========================================================== */}
      {configModalOpen && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-lg max-h-[92dvh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Documento y Conexión del Álbum
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Costa Sur ya viene preconfigurado. Si eres usuario nuevo, crea tu propio documento.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigModalOpen(false)}
                aria-label="Cerrar configuración"
                className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 2-Tab Switcher */}
            <div className="px-5 pt-3 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => setConfigTab('create')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                    configTab === 'create'
                      ? 'bg-[#00897B] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Crear mi documento
                </button>
                <button
                  type="button"
                  onClick={() => setConfigTab('server')}
                  className={`min-h-[40px] rounded-xl text-xs font-extrabold transition-colors cursor-pointer ${
                    configTab === 'server'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Servidor / URL
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {configTab === 'create' ? (
                <>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    GeoCam creará automáticamente en tu <strong>Google Drive</strong> la carpeta raíz
                    (<span className="font-mono">Fotos</span> y{' '}
                    <span className="font-mono">Presentaciones</span>) y tu propia hoja de cálculo de{' '}
                    <strong>Google Sheets</strong> con las 4 pestañas exactas (
                    <span className="font-mono">Config, PDVs, Fotos, Emisiones</span>) y el ID de tu
                    carpeta ya diligenciado.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">
                        Nombre de tu Distrito / Empresa *
                      </label>
                      <input
                        type="text"
                        value={newDocForm.districtName}
                        onChange={(e) =>
                          setNewDocForm((p) => ({...p, districtName: e.target.value}))
                        }
                        placeholder="Ej. Distrito Caribe"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#00897B]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">
                        Tu PIN Maestro de Admin *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={newDocForm.adminPin}
                        onChange={(e) => setNewDocForm((p) => ({...p, adminPin: e.target.value}))}
                        placeholder="Ej. 2580"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#00897B]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">Ciudad principal</label>
                      <input
                        type="text"
                        value={newDocForm.cityName}
                        onChange={(e) => setNewDocForm((p) => ({...p, cityName: e.target.value}))}
                        placeholder="Ej. Barranquilla"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#00897B]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">
                        Primer Punto de Venta (PDV)
                      </label>
                      <input
                        type="text"
                        value={newDocForm.firstPdvName}
                        onChange={(e) =>
                          setNewDocForm((p) => ({...p, firstPdvName: e.target.value}))
                        }
                        placeholder="Ej. Popsy Buenavista"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#00897B]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">Marca inicial</label>
                      <select
                        value={newDocForm.firstPdvBrand}
                        onChange={(e) =>
                          setNewDocForm((p) => ({
                            ...p,
                            firstPdvBrand: e.target.value as 'POPSY' | 'JUAN_VALDEZ',
                          }))
                        }
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-900"
                      >
                        <option value="POPSY">Popsy</option>
                        <option value="JUAN_VALDEZ">Juan Valdez</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700">PIN del primer PDV</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={newDocForm.firstPdvPin}
                        onChange={(e) =>
                          setNewDocForm((p) => ({...p, firstPdvPin: e.target.value}))
                        }
                        placeholder="Ej. 1001"
                        className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#00897B]"
                      />
                    </div>
                  </div>

                  {provisionError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-800">
                      {provisionError}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={provisioningDrive}
                      onClick={() => {
                        if (!newDocForm.districtName.trim() || !newDocForm.adminPin.trim()) {
                          setProvisionError(
                            'Escribe el nombre de tu distrito/empresa y tu PIN maestro de administrador.',
                          );
                          return;
                        }
                        setProvisionError('');
                        setConfirmDriveCreateOpen(true);
                      }}
                      className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#00897B] hover:opacity-95 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Crear documento en mi Google Drive</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        downloadOfflineAlbumTemplateXlsx(newDocForm);
                        onNotify('Plantilla Excel (.xlsx) con las 4 hojas descargada.');
                      }}
                      className="min-h-[46px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar .xlsx</span>
                    </button>
                  </div>

                  {/* Provisioned Result + 1-Click Copy Codigo.gs */}
                  {provisionedDoc && (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-extrabold text-emerald-950">
                            Tu documento propio está listo en Drive
                          </p>
                          <p className="text-[11px] text-emerald-800 mt-0.5">
                            {provisionedDoc.sheetName} · Carpeta ID preconfigurada en Config
                          </p>
                        </div>
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <a
                          href={provisionedDoc.sheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Abrir mi Google Sheet</span>
                        </a>
                        <button
                          type="button"
                          disabled={copyingScript}
                          onClick={() => void handleCopyAppsScriptCode()}
                          className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copyingScript ? 'Copiando...' : 'Copiar Codigo.gs'}</span>
                        </button>
                      </div>

                      <ol className="text-[11px] text-emerald-950 space-y-1 list-decimal pl-4">
                        <li>
                          Abre tu Google Sheet → <strong>Extensiones → Apps Script</strong> y pega{' '}
                          <strong>Codigo.gs</strong>.
                        </li>
                        <li>
                          Pulsa <strong>Implementar → Nueva implementación → Aplicación web</strong>{' '}
                          (acceso: <strong>Cualquier persona</strong>).
                        </li>
                        <li>
                          Pega tu nueva URL <span className="font-mono">/exec</span> en la pestaña{' '}
                          <button
                            type="button"
                            onClick={() => setConfigTab('server')}
                            className="underline font-bold cursor-pointer"
                          >
                            Servidor / URL
                          </button>
                          .
                        </li>
                      </ol>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-extrabold text-slate-900">
                        {isOfficialCostaSur
                          ? 'Conectado a Distrito Costa Sur (Oficial)'
                          : isConnectedMode
                          ? 'Conectado a documento personalizado'
                          : 'Trabajando en Modo Local'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isOfficialCostaSur
                          ? 'URL preconfigurada lista para usar sin configuraciones.'
                          : 'Puedes volver al servidor oficial Costa Sur cuando quieras.'}
                      </p>
                    </div>
                    {!isOfficialCostaSur && (
                      <button
                        type="button"
                        onClick={() => {
                          const def = resetToDefaultCostaSurUrl();
                          setScriptUrl(def);
                          setUrlDraft(def);
                          setConnectionError('');
                          setConnectionInfo('Restaurado a Distrito Costa Sur Oficial.');
                          void refreshPdvCatalog(def);
                          onNotify('Reconectado a Costa Sur Oficial.');
                        }}
                        className="min-h-[38px] px-3 rounded-xl bg-[#C8105E] text-white text-xs font-bold cursor-pointer"
                      >
                        Usar Costa Sur Oficial
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="costa-sur-script-url"
                      className="text-xs font-bold text-slate-700"
                    >
                      URL de Aplicación Web Apps Script (/exec)
                    </label>
                    <input
                      id="costa-sur-script-url"
                      type="url"
                      value={urlDraft}
                      onChange={(e) => setUrlDraft(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 text-xs font-mono text-slate-900 focus:outline-none focus:border-[#C8105E]"
                    />
                  </div>

                  {connectionError && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-800">
                      {connectionError}
                    </div>
                  )}
                  {connectionInfo && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs font-semibold text-emerald-900">
                      {connectionInfo}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setUrlDraft('');
                        setCostaSurScriptUrl('');
                        setScriptUrl('');
                        setPdvCatalog(DEFAULT_LOCAL_PDVS);
                        setConnectionError('');
                        setConnectionInfo('Modo Local activado.');
                      }}
                      className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Modo Local
                    </button>
                    <button
                      type="button"
                      disabled={testingUrl}
                      onClick={() => void handleTestAndSaveConnection()}
                      className="flex-1 min-h-[44px] rounded-xl bg-[#C8105E] hover:opacity-95 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {testingUrl ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Probando conexión...</span>
                        </>
                      ) : (
                        <span>Probar y Guardar URL</span>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL CENTRADO: CONFIRMACIÓN EXPLÍCITA CREACIÓN EN GOOGLE DRIVE
         ========================================================== */}
      {confirmDriveCreateOpen && (
        <div className="fixed inset-0 z-60 safe-area-shell bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-base font-extrabold text-slate-900">
                ¿Crear estructura en tu Google Drive?
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Se crearán en tu cuenta de Google Drive la carpeta{' '}
                <strong>GeoCam - Álbum Fotográfico ({newDocForm.districtName.trim()})</strong>,
                las subcarpetas <strong>Fotos</strong> y <strong>Presentaciones</strong>, y la hoja
                de Google Sheets con las pestañas <strong>Config, PDVs, Fotos y Emisiones</strong>.
              </p>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={provisioningDrive}
                onClick={() => setConfirmDriveCreateOpen(false)}
                className="flex-1 min-h-[46px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={provisioningDrive}
                onClick={() => void handleExecuteCreateDriveStructure()}
                className="flex-1 min-h-[46px] rounded-xl bg-[#00897B] hover:opacity-95 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {provisioningDrive ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creando...</span>
                  </>
                ) : (
                  <span>Sí, crear en Drive</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL: GUÍA OFICIAL DE FOTOS (5 Reglas)
         ========================================================== */}
      {guideModalOpen && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[88dvh] bg-white rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                Guía Oficial de Fotografías
              </h3>
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                aria-label="Cerrar guía"
                className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {PHOTO_RULES.map((rule) => (
                <div
                  key={rule.num}
                  className="flex gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100"
                >
                  <span className="font-mono text-xs font-extrabold text-[#C8105E] shrink-0 pt-0.5">
                    {rule.num}
                  </span>
                  <div>
                    <p className="text-xs font-extrabold text-slate-900">{rule.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{rule.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setGuideModalOpen(false)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-xs font-extrabold cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL: DEVOLVER FOTO CON OBSERVACIÓN (Admin — no window.prompt)
         ========================================================== */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Devolver fotografía</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {returnTarget.nombre_pdv} · {returnTarget.ranura}
              </p>
            </div>
            <textarea
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Ej: Aviso borroso o foto tomada en vertical, favor retomar en horario nocturno."
              className="w-full rounded-xl border border-slate-300 p-3 text-xs text-slate-900 focus:outline-none focus:border-[#C8105E]"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReturnTarget(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={statusBusyId === returnTarget.id_registro}
                onClick={() =>
                  void handleUpdatePhotoStatus(
                    returnTarget,
                    'DEVUELTA',
                    returnReason.trim() || 'Requiere retoma según guía fotográfica.',
                  )
                }
                className="flex-1 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
              >
                Confirmar devolución
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL CENTRADO: CONFIRMAR ELIMINACIÓN (Nunca en esquina)
         ========================================================== */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 safe-area-shell bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-slate-900">
                ¿Eliminar este registro?
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Se eliminará <strong>{deleteTarget.ranura}</strong> ({deleteTarget.nombre_pdv}) del
                álbum mensual. Esta acción no se puede deshacer.
              </p>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 min-h-[46px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleExecuteDelete()}
                className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
              >
                {deleteBusy ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================
          MODAL: VISTA AMPLIADA DE IMAGEN
         ========================================================== */}
      {fullscreenImage && (
        <div
          className="fixed inset-0 z-50 safe-area-shell bg-black/92 flex flex-col items-center justify-center p-4"
          onClick={() => setFullscreenImage(null)}
        >
          <div
            className="w-full max-w-4xl flex items-center justify-between gap-3 mb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-extrabold truncate">{fullscreenImage.title}</p>
              {fullscreenImage.subtitle && (
                <p className="text-xs text-slate-300 truncate">{fullscreenImage.subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setFullscreenImage(null)}
              aria-label="Cerrar imagen"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={fullscreenImage.url}
            alt={fullscreenImage.title}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[80dvh] rounded-2xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
};
