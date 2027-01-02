import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import JSZip from 'jszip';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  LocateFixed,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Plus,
  Presentation,
  RotateCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  SunMedium,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AlbumEmissionRecord,
  AlbumEstadoFoto,
  AlbumMarca,
  AlbumPdvLeader,
  AlbumPdvRecord,
  AlbumPhotoRecord,
  AlbumSlotDefinition,
  AlbumTeamConfig,
  AppProfileMode,
  FieldCapture,
  TeamMember,
  TeamRole,
  Teamspace,
  TelemetrySnapshot,
} from '../types/geocam';
import {triggerBrowserDownload} from '../lib/exporters';
import {getUiTheme, pushGeoCamBackGuard, type UiThemePreset} from '../lib/uiTheme';
import {
  batchImportAlbumPdvsToFirestore,
  compressAlbumPhotoForCloud,
  COSTA_SUR_STARTER_PDVS,
  createAlbumPhotoDoc,
  createDefaultAlbumConfig,
  dataUrlToBlob,
  DEFAULT_ALBUM_SLOTS,
  deleteAlbumPdvDoc,
  deleteAlbumPhotoDoc,
  downloadSimplePdvExcelTemplate,
  formatAlbumPeriodoEs,
  generateNativeAlbumPptx,
  getAlbumBrandMeta,
  getCurrentAlbumPeriodoYm,
  getPdvAssignedLeaders,
  hashAlbumPin,
  loadLocalNativeAlbumState,
  loadTeamAlbumConfig,
  loadTeamAlbumEmissions,
  makeAlbumSafeId,
  normalizeAlbumLeadersList,
  parsePdvExcelFile,
  reviewAlbumPhotoDoc,
  saveAlbumEmissionDoc,
  saveAlbumPdvDoc,
  saveLocalNativeAlbumState,
  saveTeamAlbumConfig,
  seedCostaSurStarterPdvsToFirestore,
  SELECTABLE_ALBUM_MARCAS,
  subscribeTeamAlbumPdvs,
  subscribeTeamAlbumPhotos,
  updateAlbumPdvPinDoc,
  uploadAlbumPhotoToGoogleDrive,
  uploadAlbumPptxToGoogleDrive,
  uploadPdvExcelTemplateToGoogleDrive,
  attachDriveBackupToAlbumPhotoDoc,
  verifyAlbumPin,
  type ParsedPdvImportRow,
} from '../lib/nativeAlbumEngine';
import {IosSelect, IosSwitch} from './IosSelect';

export interface AlbumCameraBinding {
  pdvId: string;
  codigoPdv: string;
  nombrePdv: string;
  marca: AlbumMarca;
  ranura: string;
}

export interface PendingAlbumCapture {
  binding: AlbumCameraBinding;
  capture: FieldCapture;
  dataUrl: string;
  plusCode?: string;
}

interface PhotoAlbumViewProps {
  uiThemePreset?: UiThemePreset;
  profileMode?: AppProfileMode;
  user: User | null;
  activeTeam: Teamspace | null;
  members: TeamMember[];
  currentUserId: string;
  currentUserName: string;
  currentUserEmail: string;
  currentUserRole: TeamRole;
  captures: FieldCapture[];
  telemetry: TelemetrySnapshot;
  driveToken?: string | null;
  onRequestDriveAuth?: () => Promise<string | null>;
  onSignInGoogle?: () => Promise<void>;
  pendingAlbumCapture: PendingAlbumCapture | null;
  onConsumePendingAlbumCapture: () => void;
  onLaunchCameraForSlot: (binding: AlbumCameraBinding) => void;
  onOpenTeamHub?: () => void;
  onBackToCamera: () => void;
  onNotify: (msg: string) => void;
  initialPdvId?: string | null;
  onClearInitialPdvId?: () => void;
}

type AdminTab = 'stores' | 'review' | 'export' | 'templates';

interface ReviewPhotoDraft {
  pdv: AlbumPdvRecord;
  ranura: string;
  sourceDataUrl: string;
  rotationDeg: number;
  boostBrightness: boolean;
  observacion: string;
  codigoVerificacion: string;
  gps: string;
  plusCode: string;
  precisionGpsM?: number;
  origenApp: 'GEOCAM' | 'ARCHIVO';
}

interface DriveConfirmRequest {
  title: string;
  folderLabel: string;
  itemsSummary: string[];
  onConfirm: (token: string) => Promise<void>;
}

const PIN_UNLOCK_SESSION_KEY = 'geocam_album_unlocked_pdvs_v1';

function loadUnlockedPdvIds(): string[] {
  try {
    const raw = sessionStorage.getItem(PIN_UNLOCK_SESSION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rememberUnlockedPdvId(pdvId: string): string[] {
  const next = Array.from(new Set([...loadUnlockedPdvIds(), pdvId]));
  try {
    sessionStorage.setItem(PIN_UNLOCK_SESSION_KEY, JSON.stringify(next));
  } catch {
    // ignore storage limits
  }
  return next;
}

export const PhotoAlbumView: React.FC<PhotoAlbumViewProps> = ({
  uiThemePreset,
  profileMode = 'manager',
  user,
  activeTeam,
  members,
  currentUserId,
  currentUserName,
  currentUserEmail,
  currentUserRole,
  telemetry,
  driveToken,
  onRequestDriveAuth,
  onSignInGoogle,
  pendingAlbumCapture,
  onConsumePendingAlbumCapture,
  onLaunchCameraForSlot,
  onOpenTeamHub,
  onNotify,
  initialPdvId,
  onClearInitialPdvId,
}) => {
  const uiTheme = getUiTheme(uiThemePreset);
  const isCloudTeam = Boolean(user && activeTeam && activeTeam.id !== 'local_team');
  const isManagerMode = profileMode !== 'leader';
  const isSupervisorOrAbove =
    isManagerMode &&
    (!isCloudTeam ||
      currentUserRole === 'owner' ||
      currentUserRole === 'admin' ||
      currentUserRole === 'supervisor' ||
      activeTeam?.ownerId === currentUserId ||
      currentUserEmail.toLowerCase() === 'faver1393@gmail.com');

  // Core data state
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AlbumTeamConfig>(() =>
    createDefaultAlbumConfig(activeTeam?.id || 'local_team', activeTeam?.name),
  );
  const [periodo, setPeriodo] = useState<string>(getCurrentAlbumPeriodoYm());
  const [pdvs, setPdvs] = useState<AlbumPdvRecord[]>([]);
  const [photos, setPhotos] = useState<AlbumPhotoRecord[]>([]);
  const [emissions, setEmissions] = useState<AlbumEmissionRecord[]>([]);

  // Navigation & filter state
  const [adminTab, setAdminTab] = useState<AdminTab>('stores');
  const [selectedPdvId, setSelectedPdvId] = useState<string | null>(null);
  const [brandFilter, setBrandFilter] = useState<'ALL' | AlbumMarca>('ALL');
  const [storeSearch, setStoreSearch] = useState('');
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'ALL' | AlbumEstadoFoto>('ALL');
  const [reviewPdvId, setReviewPdvId] = useState<string | null>(null);
  const [reviewStoreSearch, setReviewStoreSearch] = useState('');
  const [reviewStoreQueueFilter, setReviewStoreQueueFilter] = useState<
    'ALL' | 'PENDING' | 'APPROVED' | 'RETURNED'
  >('ALL');
  const [approvingAllStoreBusy, setApprovingAllStoreBusy] = useState(false);
  const [showTeamPhotoGuide, setShowTeamPhotoGuide] = useState(true);

  // Optional PIN lock state
  const [unlockedPdvIds, setUnlockedPdvIds] = useState<string[]>(loadUnlockedPdvIds);
  const [pinEntry, setPinEntry] = useState('');
  const [pinEntryError, setPinEntryError] = useState('');
  const [pinConfigModalPdv, setPinConfigModalPdv] = useState<AlbumPdvRecord | null>(null);
  const [newPinDraft, setNewPinDraft] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  // Store CRUD modal
  const [pdvModalOpen, setPdvModalOpen] = useState(false);
  const [editingPdv, setEditingPdv] = useState<AlbumPdvRecord | null>(null);
  const [pdvFormMarca, setPdvFormMarca] = useState<AlbumMarca>('POPSY');
  const [pdvFormCode, setPdvFormCode] = useState('');
  const [pdvFormName, setPdvFormName] = useState('');
  const [pdvFormCity, setPdvFormCity] = useState('');
  const [pdvFormAddress, setPdvFormAddress] = useState('');
  const [pdvFormLat, setPdvFormLat] = useState<number | undefined>(undefined);
  const [pdvFormLng, setPdvFormLng] = useState<number | undefined>(undefined);
  const [pdvFormParque, setPdvFormParque] = useState(false);
  const [pdvFormLeaders, setPdvFormLeaders] = useState<AlbumPdvLeader[]>([]);
  const [pdvFormEmailInput, setPdvFormEmailInput] = useState('');
  const [pdvFormPin, setPdvFormPin] = useState('');
  const [pdvFormClearPin, setPdvFormClearPin] = useState(false);
  const [savingPdv, setSavingPdv] = useState(false);

  // Excel import modal
  const excelInputRef = useRef<HTMLInputElement>(null);
  const autoSeedTriggeredRef = useRef<string>('');
  const [excelPreviewRows, setExcelPreviewRows] = useState<ParsedPdvImportRow[] | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [seedingCostaSur, setSeedingCostaSur] = useState(false);

  // Photo upload / camera review modal
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingFileSlotRef = useRef<{pdv: AlbumPdvRecord; ranura: string} | null>(null);
  const [reviewDraft, setReviewDraft] = useState<ReviewPhotoDraft | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  // Photo lightbox & admin review note
  const [inspectPhoto, setInspectPhoto] = useState<AlbumPhotoRecord | null>(null);
  const [returnNoteDraft, setReturnNoteDraft] = useState('');
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  // Editable slots state
  const [slotsDraft, setSlotsDraft] = useState<AlbumSlotDefinition[]>(DEFAULT_ALBUM_SLOTS);
  const [newSlotName, setNewSlotName] = useState('');
  const [newSlotHint, setNewSlotHint] = useState('');
  const [newSlotRequired, setNewSlotRequired] = useState(false);
  const [savingSlots, setSavingSlots] = useState(false);

  // Export & Drive state
  const [coverTitleDraft, setCoverTitleDraft] = useState('CIERRE DE MES · ÁLBUM DE FOTOS');
  const [onlyApprovedExport, setOnlyApprovedExport] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [driveConfirm, setDriveConfirm] = useState<DriveConfirmRequest | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);

  // Centered delete confirmation modals
  const [deletePdvConfirm, setDeletePdvConfirm] = useState<AlbumPdvRecord | null>(null);
  const [deletePhotoConfirm, setDeletePhotoConfirm] = useState<AlbumPhotoRecord | null>(null);

  // Hydrate initial PDV if navigated from Team Hub
  useEffect(() => {
    if (initialPdvId) {
      setSelectedPdvId(initialPdvId);
      onClearInitialPdvId?.();
    }
  }, [initialPdvId, onClearInitialPdvId]);

  // Sync Local Mode or Cloud Firestore real-time streams
  useEffect(() => {
    if (!isCloudTeam || !activeTeam || !user) {
      const local = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
      setConfig(local.config);
      setSlotsDraft(local.config.slots);
      setCoverTitleDraft(local.config.tituloPortadaDefault);
      setPdvs(local.pdvs);
      setPhotos(local.photos.filter((p) => p.periodo === periodo));
      setEmissions(local.emissions);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    loadTeamAlbumConfig(activeTeam.id, activeTeam.name)
      .then((cfg) => {
        if (cancelled) return;
        setConfig(cfg);
        setSlotsDraft(cfg.slots);
        setCoverTitleDraft(cfg.tituloPortadaDefault);
      })
      .catch(() => {});

    loadTeamAlbumEmissions(activeTeam.id)
      .then((list) => {
        if (!cancelled) setEmissions(list);
      })
      .catch(() => {});

    const unsubPdvs = subscribeTeamAlbumPdvs(
      activeTeam.id,
      user,
      isSupervisorOrAbove,
      (list) => {
        if (!cancelled) {
          setPdvs(list);
          setLoading(false);
        }
      },
      () => {
        if (!cancelled) setLoading(false);
      },
    );

    const unsubPhotos = subscribeTeamAlbumPhotos(
      activeTeam.id,
      periodo,
      user,
      isSupervisorOrAbove,
      (list) => {
        if (!cancelled) setPhotos(list);
      },
    );

    return () => {
      cancelled = true;
      unsubPdvs();
      unsubPhotos();
    };
  }, [isCloudTeam, activeTeam?.id, activeTeam?.name, user, isSupervisorOrAbove, periodo]);

  // Persist local mode updates
  const persistLocal = useCallback(
    (patch: {
      config?: AlbumTeamConfig;
      pdvs?: AlbumPdvRecord[];
      photos?: AlbumPhotoRecord[];
      emissions?: AlbumEmissionRecord[];
    }) => {
      if (isCloudTeam) return;
      const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
      const next = {
        config: patch.config ?? current.config,
        pdvs: patch.pdvs ?? current.pdvs,
        photos: patch.photos ?? current.photos,
        emissions: patch.emissions ?? current.emissions,
      };
      saveLocalNativeAlbumState(next);
      if (patch.config) setConfig(patch.config);
      if (patch.pdvs) setPdvs(patch.pdvs);
      if (patch.photos) setPhotos(patch.photos.filter((p) => p.periodo === periodo));
      if (patch.emissions) setEmissions(patch.emissions);
    },
    [isCloudTeam, activeTeam?.id, periodo],
  );

  // Auto-select single assigned store for field leaders (zero friction!)
  useEffect(() => {
    if (!isSupervisorOrAbove && pdvs.length === 1 && !selectedPdvId) {
      setSelectedPdvId(pdvs[0].id);
    }
  }, [isSupervisorOrAbove, pdvs, selectedPdvId]);

  // Consume capture returning from GeoCam camera
  useEffect(() => {
    if (!pendingAlbumCapture) return;
    const {binding, capture, dataUrl, plusCode} = pendingAlbumCapture;
    const matchedPdv =
      pdvs.find((p) => p.id === binding.pdvId || p.codigoPdv === binding.codigoPdv) || null;
    if (matchedPdv) {
      setSelectedPdvId(matchedPdv.id);
      setReviewDraft({
        pdv: matchedPdv,
        ranura: binding.ranura,
        sourceDataUrl: dataUrl,
        rotationDeg: 0,
        boostBrightness: false,
        observacion: '',
        codigoVerificacion: capture.photoCode || '',
        gps:
          typeof capture.lat === 'number' && typeof capture.lng === 'number'
            ? `${capture.lat.toFixed(6)}, ${capture.lng.toFixed(6)}`
            : '',
        plusCode: plusCode || telemetry.plusCode || '',
        precisionGpsM: capture.accuracyM,
        origenApp: 'GEOCAM',
      });
    }
    onConsumePendingAlbumCapture();
  }, [pendingAlbumCapture, pdvs, telemetry.plusCode, onConsumePendingAlbumCapture]);

  // Android Back button cascade inside PhotoAlbumView
  useEffect(() => {
    if (
      reviewDraft ||
      inspectPhoto ||
      pdvModalOpen ||
      excelPreviewRows ||
      pinConfigModalPdv ||
      driveConfirm ||
      deletePdvConfirm ||
      deletePhotoConfirm ||
      (isSupervisorOrAbove && selectedPdvId) ||
      (isSupervisorOrAbove && adminTab === 'review' && Boolean(reviewPdvId))
    ) {
      pushGeoCamBackGuard();
    }
  }, [
    reviewDraft,
    inspectPhoto,
    pdvModalOpen,
    excelPreviewRows,
    pinConfigModalPdv,
    driveConfirm,
    deletePdvConfirm,
    deletePhotoConfirm,
    isSupervisorOrAbove,
    selectedPdvId,
    adminTab,
    reviewPdvId,
  ]);

  useEffect(() => {
    const onBack = (e: Event) => {
      if (driveConfirm) {
        e.preventDefault();
        setDriveConfirm(null);
      } else if (deletePhotoConfirm) {
        e.preventDefault();
        setDeletePhotoConfirm(null);
      } else if (deletePdvConfirm) {
        e.preventDefault();
        setDeletePdvConfirm(null);
      } else if (pinConfigModalPdv) {
        e.preventDefault();
        setPinConfigModalPdv(null);
      } else if (reviewDraft) {
        e.preventDefault();
        setReviewDraft(null);
      } else if (inspectPhoto) {
        e.preventDefault();
        setInspectPhoto(null);
      } else if (excelPreviewRows) {
        e.preventDefault();
        setExcelPreviewRows(null);
      } else if (pdvModalOpen) {
        e.preventDefault();
        setPdvModalOpen(false);
      } else if (isSupervisorOrAbove && adminTab === 'review' && reviewPdvId) {
        e.preventDefault();
        setReviewPdvId(null);
      } else if (isSupervisorOrAbove && selectedPdvId) {
        e.preventDefault();
        setSelectedPdvId(null);
      }
    };
    window.addEventListener('geocam-back', onBack);
    return () => window.removeEventListener('geocam-back', onBack);
  }, [
    driveConfirm,
    deletePhotoConfirm,
    deletePdvConfirm,
    pinConfigModalPdv,
    reviewDraft,
    inspectPhoto,
    excelPreviewRows,
    pdvModalOpen,
    isSupervisorOrAbove,
    adminTab,
    reviewPdvId,
    selectedPdvId,
  ]);

  const selectedPdv = useMemo(
    () => pdvs.find((p) => p.id === selectedPdvId) || null,
    [pdvs, selectedPdvId],
  );

  const matchesBrandFilter = useCallback(
    (marca: AlbumMarca) => {
      if (brandFilter === 'ALL') return true;
      if (brandFilter === 'POPSY_KOKORIKO') {
        return marca === 'POPSY_KOKORIKO' || marca === 'COOKIE_JAAR';
      }
      return marca === brandFilter;
    },
    [brandFilter],
  );

  const filteredPdvs = useMemo(() => {
    return pdvs.filter((p) => {
      if (!matchesBrandFilter(p.marca)) return false;
      if (storeSearch.trim()) {
        const q = storeSearch.toLowerCase();
        const leaderText = getPdvAssignedLeaders(p, members)
          .map((l) => `${l.name} ${l.email}`)
          .join(' ');
        const hay = `${p.nombrePdv} ${p.codigoPdv} ${p.ciudad} ${p.direccionOficial || ''} ${leaderText}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [pdvs, matchesBrandFilter, storeSearch, members]);

  const stats = useMemo(() => {
    const approved = photos.filter((p) => p.estado === 'APROBADA').length;
    const pending = photos.filter((p) => p.estado === 'PENDIENTE').length;
    const returned = photos.filter((p) => p.estado === 'DEVUELTA').length;
    const backedUp = photos.filter((p) => Boolean(p.driveUrl)).length;
    return {total: photos.length, approved, pending, returned, backedUp};
  }, [photos]);

  const getStorePhotos = useCallback(
    (pdv: AlbumPdvRecord) =>
      photos.filter((p) => p.pdvId === pdv.id || p.codigoPdv === pdv.codigoPdv),
    [photos],
  );

  const reviewStoreSummaries = useMemo(() => {
    const slotOrderMap = new Map<string, number>();
    config.slots.forEach((s, idx) => slotOrderMap.set(s.ranura, idx));

    const sortStorePhotos = (list: AlbumPhotoRecord[]) =>
      [...list].sort((a, b) => {
        const idxA = slotOrderMap.has(a.ranura) ? slotOrderMap.get(a.ranura)! : 999;
        const idxB = slotOrderMap.has(b.ranura) ? slotOrderMap.get(b.ranura)! : 999;
        if (idxA !== idxB) return idxA - idxB;
        return b.fechaSubidaIso.localeCompare(a.fechaSubidaIso);
      });

    const matchedPhotoIds = new Set<string>();
    const entries = pdvs.map((pdv) => {
      const storePhotos = sortStorePhotos(
        photos.filter((p) => {
          const hit = p.pdvId === pdv.id || p.codigoPdv === pdv.codigoPdv;
          if (hit) matchedPhotoIds.add(p.id);
          return hit;
        }),
      );
      const pending = storePhotos.filter((p) => p.estado === 'PENDIENTE').length;
      const approved = storePhotos.filter((p) => p.estado === 'APROBADA').length;
      const returned = storePhotos.filter((p) => p.estado === 'DEVUELTA').length;
      const leaders = getPdvAssignedLeaders(pdv, members);
      return {
        id: pdv.id,
        pdv: pdv as AlbumPdvRecord | null,
        codigoPdv: pdv.codigoPdv,
        nombrePdv: pdv.nombrePdv,
        marca: pdv.marca,
        ciudad: pdv.ciudad || '',
        leadersLabel: leaders.map((l) => l.name || l.email).join(', '),
        storePhotos,
        total: storePhotos.length,
        pending,
        approved,
        returned,
      };
    });

    // Include any orphan photos (e.g. from a removed PDV) so nothing is ever lost in review
    const orphanMap = new Map<string, AlbumPhotoRecord[]>();
    photos.forEach((p) => {
      if (matchedPhotoIds.has(p.id)) return;
      const key = p.pdvId || p.codigoPdv || p.nombrePdv;
      const arr = orphanMap.get(key) || [];
      arr.push(p);
      orphanMap.set(key, arr);
    });
    orphanMap.forEach((list, key) => {
      const first = list[0];
      const sorted = sortStorePhotos(list);
      entries.push({
        id: `orphan_${key}`,
        pdv: null,
        codigoPdv: first.codigoPdv,
        nombrePdv: first.nombrePdv,
        marca: first.marca,
        ciudad: '',
        leadersLabel: first.authorName || '',
        storePhotos: sorted,
        total: sorted.length,
        pending: sorted.filter((p) => p.estado === 'PENDIENTE').length,
        approved: sorted.filter((p) => p.estado === 'APROBADA').length,
        returned: sorted.filter((p) => p.estado === 'DEVUELTA').length,
      });
    });

    return entries.sort((a, b) => {
      if (a.pending !== b.pending) return b.pending - a.pending;
      if (a.returned !== b.returned) return b.returned - a.returned;
      if (a.total !== b.total) return b.total - a.total;
      return a.nombrePdv.localeCompare(b.nombrePdv, 'es');
    });
  }, [pdvs, photos, config.slots, members]);

  const brandScopedReviewStores = useMemo(
    () => reviewStoreSummaries.filter((s) => matchesBrandFilter(s.marca)),
    [reviewStoreSummaries, matchesBrandFilter],
  );

  const reviewStoreQueueCounts = useMemo(() => {
    const withPending = brandScopedReviewStores.filter((s) => s.pending > 0).length;
    const fullyApproved = brandScopedReviewStores.filter(
      (s) => s.total > 0 && s.pending === 0 && s.returned === 0,
    ).length;
    const withReturned = brandScopedReviewStores.filter((s) => s.returned > 0).length;
    return {
      all: brandScopedReviewStores.length,
      withPending,
      fullyApproved,
      withReturned,
    };
  }, [brandScopedReviewStores]);

  const filteredReviewStores = useMemo(() => {
    const q = reviewStoreSearch.trim().toLowerCase();
    return brandScopedReviewStores.filter((s) => {
      if (reviewStoreQueueFilter === 'PENDING' && s.pending === 0) return false;
      if (
        reviewStoreQueueFilter === 'APPROVED' &&
        !(s.total > 0 && s.pending === 0 && s.returned === 0)
      ) {
        return false;
      }
      if (reviewStoreQueueFilter === 'RETURNED' && s.returned === 0) return false;
      if (q) {
        const hay = `${s.nombrePdv} ${s.codigoPdv} ${s.ciudad} ${s.leadersLabel}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [brandScopedReviewStores, reviewStoreQueueFilter, reviewStoreSearch]);

  const activeReviewStore = useMemo(
    () => reviewStoreSummaries.find((s) => s.id === reviewPdvId) || null,
    [reviewStoreSummaries, reviewPdvId],
  );

  const activeReviewStorePhotos = useMemo(() => {
    if (!activeReviewStore) return [];
    if (reviewStatusFilter === 'ALL') return activeReviewStore.storePhotos;
    return activeReviewStore.storePhotos.filter((p) => p.estado === reviewStatusFilter);
  }, [activeReviewStore, reviewStatusFilter]);

  // --- Store Modal Handlers ---
  const openCreatePdvModal = () => {
    setEditingPdv(null);
    setPdvFormMarca('POPSY');
    setPdvFormCode('');
    setPdvFormName('');
    setPdvFormCity(telemetry.city || '');
    setPdvFormAddress(
      telemetry.address && !/buscando|obteniendo|permiso|no se pudo/i.test(telemetry.address)
        ? telemetry.address
        : '',
    );
    setPdvFormLat(typeof telemetry.lat === 'number' ? telemetry.lat : undefined);
    setPdvFormLng(typeof telemetry.lng === 'number' ? telemetry.lng : undefined);
    setPdvFormParque(false);
    setPdvFormLeaders(
      !isSupervisorOrAbove && currentUserEmail
        ? [
            {
              uid: currentUserId || undefined,
              email: currentUserEmail.trim().toLowerCase(),
              name: currentUserName || currentUserEmail.split('@')[0],
            },
          ]
        : [],
    );
    setPdvFormEmailInput('');
    setPdvFormPin('');
    setPdvFormClearPin(false);
    setPdvModalOpen(true);
  };

  const openEditPdvModal = (pdv: AlbumPdvRecord) => {
    setEditingPdv(pdv);
    setPdvFormMarca(pdv.marca === 'COOKIE_JAAR' ? 'POPSY_KOKORIKO' : pdv.marca);
    setPdvFormCode(pdv.codigoPdv);
    setPdvFormName(pdv.nombrePdv);
    setPdvFormCity(pdv.ciudad || '');
    setPdvFormAddress(pdv.direccionOficial || '');
    setPdvFormLat(pdv.lat);
    setPdvFormLng(pdv.lng);
    setPdvFormParque(pdv.tieneParque);
    setPdvFormLeaders(getPdvAssignedLeaders(pdv, members));
    setPdvFormEmailInput('');
    setPdvFormPin('');
    setPdvFormClearPin(false);
    setPdvModalOpen(true);
  };

  const handleAddMemberLeaderToForm = (memberUid: string) => {
    if (!memberUid) return;
    const member = members.find((m) => m.uid === memberUid);
    if (!member) return;
    const next = normalizeAlbumLeadersList(
      [
        ...pdvFormLeaders,
        {
          uid: member.uid,
          email: (member.email || '').trim().toLowerCase(),
          name: member.displayName || member.email || 'Líder',
        },
      ],
      members,
    ).leaders;
    setPdvFormLeaders(next);
  };

  const handleAddManualEmailLeaderToForm = () => {
    const tokens = pdvFormEmailInput
      .split(/[,;\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;
    const valid = tokens.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (valid.length === 0) {
      onNotify('Escribe un correo Google válido para agregar al encargado.');
      return;
    }
    const next = normalizeAlbumLeadersList(
      [...pdvFormLeaders, ...valid.map((email) => ({email, name: ''}))],
      members,
    ).leaders;
    setPdvFormLeaders(next);
    setPdvFormEmailInput('');
  };

  const handleRemoveLeaderFromForm = (target: AlbumPdvLeader) => {
    setPdvFormLeaders((prev) =>
      prev.filter(
        (l) =>
          !(
            (target.email && l.email.toLowerCase() === target.email.toLowerCase()) ||
            (target.uid && l.uid === target.uid)
          ),
      ),
    );
  };

  const handleCaptureCurrentGpsForPdv = () => {
    if (typeof telemetry.lat !== 'number' || typeof telemetry.lng !== 'number') {
      onNotify('Aún no hay señal GPS activa. Espera unos segundos e inténtalo de nuevo.');
      return;
    }
    setPdvFormLat(telemetry.lat);
    setPdvFormLng(telemetry.lng);
    if (!pdvFormCity.trim() && telemetry.city) {
      setPdvFormCity(telemetry.city);
    }
    if (
      !pdvFormAddress.trim() &&
      telemetry.address &&
      !/buscando|obteniendo|permiso|no se pudo/i.test(telemetry.address)
    ) {
      setPdvFormAddress(telemetry.address);
    }
    onNotify('Ubicación GPS guardada para este punto de venta.');
  };

  const handleSavePdvForm = async () => {
    if (!pdvFormName.trim()) {
      onNotify('Escribe el nombre del punto de venta.');
      return;
    }
    setSavingPdv(true);
    try {
      const pendingTypedEmails = pdvFormEmailInput
        .split(/[,;\s]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

      const rawLeaders: AlbumPdvLeader[] = !isSupervisorOrAbove
        ? [
            {
              uid: currentUserId || undefined,
              email: (currentUserEmail || '').trim().toLowerCase(),
              name: currentUserName || '',
            },
          ]
        : [
            ...pdvFormLeaders,
            ...pendingTypedEmails.map((email) => ({email, name: ''})),
          ];

      const normalizedLeaders = normalizeAlbumLeadersList(rawLeaders, members);

      let pinHash = editingPdv?.pinHash || '';
      if (pdvFormClearPin) {
        pinHash = '';
      } else if (pdvFormPin.trim()) {
        pinHash = await hashAlbumPin(pdvFormPin.trim());
      }

      const prefix =
        pdvFormMarca === 'JUAN_VALDEZ'
          ? 'JV'
          : pdvFormMarca === 'POPSY_KOKORIKO' || pdvFormMarca === 'COOKIE_JAAR'
          ? 'PCJ'
          : 'PY';
      const code =
        pdvFormCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') ||
        `${prefix}-${String(pdvs.length + 1).padStart(2, '0')}`;

      let createdLocalId: string | null = null;
      if (isCloudTeam && activeTeam) {
        await saveAlbumPdvDoc(
          activeTeam.id,
          {
            id: editingPdv?.id,
            codigoPdv: code,
            nombrePdv: pdvFormName.trim(),
            marca: pdvFormMarca,
            ciudad: pdvFormCity.trim(),
            direccionOficial: pdvFormAddress.trim(),
            lat: typeof pdvFormLat === 'number' ? pdvFormLat : undefined,
            lng: typeof pdvFormLng === 'number' ? pdvFormLng : undefined,
            tieneParque: pdvFormParque,
            assignedUserId: normalizedLeaders.assignedUserId,
            assignedEmail: normalizedLeaders.assignedEmail,
            assignedName: normalizedLeaders.assignedName,
            assignedUserIds: normalizedLeaders.assignedUserIds,
            assignedEmails: normalizedLeaders.assignedEmails,
            assignedNames: normalizedLeaders.assignedNames,
            pinHash,
            hasPin: Boolean(pinHash),
            active: true,
          },
          currentUserId,
          !editingPdv,
        );
      } else {
        createdLocalId = editingPdv?.id || makeAlbumSafeId('pdv');
        const nextRec: AlbumPdvRecord = {
          id: createdLocalId,
          teamId: activeTeam?.id || 'local_team',
          codigoPdv: code,
          nombrePdv: pdvFormName.trim(),
          marca: pdvFormMarca,
          ciudad: pdvFormCity.trim(),
          direccionOficial: pdvFormAddress.trim(),
          lat: typeof pdvFormLat === 'number' ? pdvFormLat : undefined,
          lng: typeof pdvFormLng === 'number' ? pdvFormLng : undefined,
          tieneParque: pdvFormParque,
          assignedUserId: normalizedLeaders.assignedUserId,
          assignedEmail: normalizedLeaders.assignedEmail,
          assignedName: normalizedLeaders.assignedName,
          assignedUserIds: normalizedLeaders.assignedUserIds,
          assignedEmails: normalizedLeaders.assignedEmails,
          assignedNames: normalizedLeaders.assignedNames,
          pinHash,
          hasPin: Boolean(pinHash),
          active: true,
          createdBy: currentUserId,
        };
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        const nextPdvs = editingPdv
          ? current.pdvs.map((p) => (p.id === editingPdv.id ? nextRec : p))
          : [...current.pdvs, nextRec];
        persistLocal({pdvs: nextPdvs});
      }

      setPdvModalOpen(false);
      if (!isSupervisorOrAbove && createdLocalId) {
        setSelectedPdvId(createdLocalId);
      }
      onNotify(editingPdv ? 'Punto de venta actualizado.' : 'Punto de venta registrado.');
    } catch {
      onNotify('No se pudo guardar el punto de venta.');
    } finally {
      setSavingPdv(false);
    }
  };

  const handleConfirmDeletePdv = async () => {
    if (!deletePdvConfirm) return;
    try {
      if (isCloudTeam && activeTeam) {
        await deleteAlbumPdvDoc(activeTeam.id, deletePdvConfirm.id);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        persistLocal({pdvs: current.pdvs.filter((p) => p.id !== deletePdvConfirm.id)});
      }
      if (selectedPdvId === deletePdvConfirm.id) setSelectedPdvId(null);
      setDeletePdvConfirm(null);
      onNotify('Punto de venta eliminado.');
    } catch {
      onNotify('No se pudo eliminar el punto de venta.');
    }
  };

  // --- Excel Import & Costa Sur Seed ---
  const handleSelectExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parsePdvExcelFile(file);
      if (parsed.length === 0) {
        onNotify('No se encontraron filas válidas en el archivo. Usa la plantilla Excel.');
        return;
      }
      setExcelPreviewRows(parsed);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo leer el archivo Excel.');
    }
  };

  const handleDownloadTemplateAction = async (exportCurrentStores = false) => {
    try {
      const res = await downloadSimplePdvExcelTemplate(
        exportCurrentStores && pdvs.length > 0 ? pdvs : undefined,
      );
      onNotify(
        res.method === 'share'
          ? `Plantilla lista para guardar o abrir: ${res.fileName}`
          : `Archivo Excel descargado: ${res.fileName}`,
      );
    } catch {
      onNotify('No se pudo generar el archivo Excel. Intenta el enlace directo de descarga.');
    }
  };

  const handleSaveTemplateToDrive = (exportCurrentStores = false) => {
    const useCurrent = exportCurrentStores && pdvs.length > 0;
    const fileLabel = useCurrent
      ? 'Tiendas_GeoCam_Actuales.xlsx'
      : 'Plantilla_Tiendas_GeoCam.xlsx';
    setDriveConfirm({
      title: useCurrent
        ? 'Guardar listado actual de tiendas en Google Drive'
        : 'Guardar plantilla Excel en Google Drive',
      folderLabel: 'GeoCam / Plantillas Excel',
      itemsSummary: [
        `${fileLabel} (compatible con Excel y Google Sheets)`,
        useCurrent
          ? `Incluye tus ${pdvs.length} tiendas actuales listas para editar correos y volver a subir.`
          : 'Incluye hoja Tiendas + hoja Instrucciones lista para llenar 15+ puntos.',
      ],
      onConfirm: async (token) => {
        const res = await uploadPdvExcelTemplateToGoogleDrive(
          token,
          useCurrent ? pdvs : undefined,
        );
        onNotify(`Archivo ${res.fileName} guardado en Google Drive (GeoCam / Plantillas Excel).`);
      },
    });
  };

  const handleConfirmExcelImport = async () => {
    if (!excelPreviewRows || excelPreviewRows.length === 0) return;
    setImportingExcel(true);
    try {
      if (isCloudTeam && activeTeam) {
        const count = await batchImportAlbumPdvsToFirestore(
          activeTeam.id,
          excelPreviewRows,
          currentUserId,
          members,
          pdvs,
        );
        onNotify(`${count} puntos de venta importados/actualizados en el equipo.`);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        const nextMap = new Map<string, AlbumPdvRecord>();
        for (const existing of current.pdvs) {
          nextMap.set(existing.codigoPdv.trim().toUpperCase(), existing);
        }
        for (const r of excelPreviewRows) {
          const cleanCode = r.codigoPdv.trim().toUpperCase();
          const prev = nextMap.get(cleanCode);
          const pinHash = r.rawPin ? await hashAlbumPin(r.rawPin) : prev?.pinHash || '';
          const rowEmails =
            Array.isArray(r.assignedEmails) && r.assignedEmails.length > 0
              ? r.assignedEmails
              : r.assignedEmail
              ? [r.assignedEmail]
              : [];
          const normalized = normalizeAlbumLeadersList(
            rowEmails.length > 0
              ? rowEmails.map((em) => ({email: em, name: ''}))
              : prev
              ? getPdvAssignedLeaders(prev, members)
              : [],
            members,
          );
          nextMap.set(cleanCode, {
            id: prev?.id || makeAlbumSafeId('pdv'),
            teamId: activeTeam?.id || 'local_team',
            codigoPdv: cleanCode,
            nombrePdv: r.nombrePdv,
            marca: r.marca,
            ciudad: r.ciudad,
            direccionOficial: r.direccionOficial,
            tieneParque: r.tieneParque,
            assignedUserId: normalized.assignedUserId,
            assignedEmail: normalized.assignedEmail,
            assignedName: normalized.assignedName,
            assignedUserIds: normalized.assignedUserIds,
            assignedEmails: normalized.assignedEmails,
            assignedNames: normalized.assignedNames,
            pinHash,
            hasPin: Boolean(pinHash),
            active: true,
            createdBy: prev?.createdBy || currentUserId,
          });
        }
        persistLocal({pdvs: Array.from(nextMap.values())});
        onNotify(`${excelPreviewRows.length} puntos importados/actualizados en Modo Local.`);
      }
      setExcelPreviewRows(null);
    } catch {
      onNotify('Error al importar los puntos de venta.');
    } finally {
      setImportingExcel(false);
    }
  };

  const handleSeedCostaSur = useCallback(
    async (silentIfDone = false) => {
      setSeedingCostaSur(true);
      try {
        if (isCloudTeam && activeTeam) {
          const count = await seedCostaSurStarterPdvsToFirestore(activeTeam.id, currentUserId);
          onNotify(
            silentIfDone
              ? `Tus ${count} tiendas de Costa Sur (Popsy, Juan Valdez y Popsy + Cookie Jaar) se cargaron automáticamente.`
              : `Base Costa Sur cargada (${count} tiendas Popsy, Juan Valdez y Popsy + Cookie Jaar).`,
          );
        } else {
          const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
          const created: AlbumPdvRecord[] = COSTA_SUR_STARTER_PDVS.map((s) => ({
            id: makeAlbumSafeId('pdv'),
            teamId: activeTeam?.id || 'local_team',
            codigoPdv: s.codigoPdv,
            nombrePdv: s.nombrePdv,
            marca: s.marca,
            ciudad: s.ciudad,
            direccionOficial: s.direccionOficial,
            codigoPostal: s.codigoPostal,
            tieneParque: s.tieneParque,
            palabrasClaveOcr: s.palabrasClaveOcr,
            hasPin: false,
            pinHash: '',
            active: true,
            createdBy: currentUserId,
          }));
          persistLocal({pdvs: [...current.pdvs, ...created]});
          onNotify(
            silentIfDone
              ? `Tus ${created.length} tiendas de Costa Sur se cargaron automáticamente.`
              : `Base Costa Sur cargada (${created.length} tiendas).`,
          );
        }
      } catch {
        onNotify('No se pudo cargar la base inicial de tiendas.');
      } finally {
        setSeedingCostaSur(false);
      }
    },
    [isCloudTeam, activeTeam, currentUserId, persistLocal, onNotify],
  );

  // Auto-load all 12 Costa Sur stores immediately for the main administrator (faver1393@gmail.com)
  useEffect(() => {
    const isMainAdmin =
      isSupervisorOrAbove && currentUserEmail.trim().toLowerCase() === 'faver1393@gmail.com';
    const teamKey = activeTeam?.id || 'local_team';
    if (!isMainAdmin || loading || seedingCostaSur || pdvs.length > 0) return;
    if (autoSeedTriggeredRef.current === teamKey) return;
    const storageKey = `geocam_admin_costa_sur_seeded_v1_${teamKey}`;
    try {
      if (localStorage.getItem(storageKey) === '1') return;
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
    autoSeedTriggeredRef.current = teamKey;
    handleSeedCostaSur(true);
  }, [
    isSupervisorOrAbove,
    currentUserEmail,
    activeTeam?.id,
    loading,
    seedingCostaSur,
    pdvs.length,
    handleSeedCostaSur,
  ]);

  // --- Optional PIN Unlock & Self-Config ---
  const handleUnlockPdvWithPin = async (pdv: AlbumPdvRecord) => {
    setPinEntryError('');
    const ok = await verifyAlbumPin(pinEntry, pdv.pinHash);
    if (!ok) {
      setPinEntryError('PIN incorrecto. Verifica e intenta de nuevo.');
      return;
    }
    setUnlockedPdvIds(rememberUnlockedPdvId(pdv.id));
    setPinEntry('');
  };

  const handleSaveOptionalPin = async (clearPin: boolean) => {
    if (!pinConfigModalPdv) return;
    if (!clearPin && newPinDraft.trim().length < 4) {
      onNotify('El PIN opcional debe tener al menos 4 caracteres.');
      return;
    }
    setSavingPin(true);
    try {
      const targetPin = clearPin ? '' : newPinDraft.trim();
      if (isCloudTeam && activeTeam) {
        await updateAlbumPdvPinDoc(activeTeam.id, pinConfigModalPdv.id, targetPin);
      } else {
        const pinHash = await hashAlbumPin(targetPin);
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        persistLocal({
          pdvs: current.pdvs.map((p) =>
            p.id === pinConfigModalPdv.id ? {...p, pinHash, hasPin: Boolean(pinHash)} : p,
          ),
        });
      }
      setUnlockedPdvIds(rememberUnlockedPdvId(pinConfigModalPdv.id));
      setPinConfigModalPdv(null);
      setNewPinDraft('');
      onNotify(clearPin ? 'PIN eliminado. Acceso directo activado.' : 'PIN opcional guardado.');
    } catch {
      onNotify('No se pudo actualizar el PIN.');
    } finally {
      setSavingPin(false);
    }
  };

  // --- Photo Upload, Save, Mark N/A, Review, Delete ---
  const handlePickFileForSlot = (pdv: AlbumPdvRecord, ranura: string) => {
    pendingFileSlotRef.current = {pdv, ranura};
    fileInputRef.current?.click();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const ctx = pendingFileSlotRef.current;
    if (!file || !ctx) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      setReviewDraft({
        pdv: ctx.pdv,
        ranura: ctx.ranura,
        sourceDataUrl: reader.result,
        rotationDeg: 0,
        boostBrightness: false,
        observacion: '',
        codigoVerificacion: '',
        gps:
          typeof telemetry.lat === 'number' && typeof telemetry.lng === 'number'
            ? `${telemetry.lat.toFixed(6)}, ${telemetry.lng.toFixed(6)}`
            : '',
        plusCode: telemetry.plusCode || '',
        precisionGpsM: telemetry.accuracyM ?? undefined,
        origenApp: 'ARCHIVO',
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSaveDraftPhoto = async () => {
    if (!reviewDraft) return;
    setSavingPhoto(true);
    try {
      const processed = await compressAlbumPhotoForCloud(
        reviewDraft.sourceDataUrl,
        reviewDraft.rotationDeg,
        reviewDraft.boostBrightness,
      );
      const baseRecord: Omit<AlbumPhotoRecord, 'id' | 'teamId'> = {
        pdvId: reviewDraft.pdv.id,
        codigoPdv: reviewDraft.pdv.codigoPdv,
        nombrePdv: reviewDraft.pdv.nombrePdv,
        marca: reviewDraft.pdv.marca,
        periodo,
        ranura: reviewDraft.ranura,
        estado: 'PENDIENTE',
        observacion: reviewDraft.observacion.trim(),
        observacionAdmin: '',
        thumbnailDataUrl: processed.dataUrl,
        rotacionDeg: reviewDraft.rotationDeg,
        codigoVerificacion: reviewDraft.codigoVerificacion,
        gps: reviewDraft.gps,
        plusCode: reviewDraft.plusCode,
        precisionGpsM: reviewDraft.precisionGpsM,
        origenApp: reviewDraft.origenApp,
        anchoPx: processed.width,
        altoPx: processed.height,
        authorId: currentUserId,
        authorName: currentUserName || 'Líder de Punto',
        assignedEmail: reviewDraft.pdv.assignedEmail || currentUserEmail.toLowerCase(),
        assignedUserId: reviewDraft.pdv.assignedUserId || currentUserId,
        assignedEmails: Array.from(
          new Set(
            [
              ...(reviewDraft.pdv.assignedEmails || []),
              reviewDraft.pdv.assignedEmail || '',
              currentUserEmail.toLowerCase(),
            ]
              .map((v) => v.trim().toLowerCase())
              .filter(Boolean),
          ),
        ),
        assignedUserIds: Array.from(
          new Set(
            [
              ...(reviewDraft.pdv.assignedUserIds || []),
              reviewDraft.pdv.assignedUserId || '',
              currentUserId,
            ]
              .map((v) => v.trim())
              .filter(Boolean),
          ),
        ),
        fechaSubidaIso: new Date().toISOString(),
      };

      if (isCloudTeam && activeTeam) {
        await createAlbumPhotoDoc(activeTeam.id, baseRecord);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        const nextRec: AlbumPhotoRecord = {
          id: makeAlbumSafeId('aph'),
          teamId: activeTeam?.id || 'local_team',
          ...baseRecord,
        };
        persistLocal({photos: [nextRec, ...current.photos]});
      }

      setReviewDraft(null);
      onNotify(`Evidencia guardada en "${reviewDraft.ranura}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo guardar la evidencia.');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleMarkSlotNotApplicable = async (pdv: AlbumPdvRecord, ranura: string) => {
    try {
      const baseRecord: Omit<AlbumPhotoRecord, 'id' | 'teamId'> = {
        pdvId: pdv.id,
        codigoPdv: pdv.codigoPdv,
        nombrePdv: pdv.nombrePdv,
        marca: pdv.marca,
        periodo,
        ranura,
        estado: 'NO_APLICA',
        observacion: 'No aplica para este punto de venta.',
        observacionAdmin: '',
        authorId: currentUserId,
        authorName: currentUserName || 'Líder de Punto',
        assignedEmail: pdv.assignedEmail || currentUserEmail.toLowerCase(),
        assignedUserId: pdv.assignedUserId || currentUserId,
        assignedEmails: Array.from(
          new Set(
            [...(pdv.assignedEmails || []), pdv.assignedEmail || '', currentUserEmail.toLowerCase()]
              .map((v) => v.trim().toLowerCase())
              .filter(Boolean),
          ),
        ),
        assignedUserIds: Array.from(
          new Set(
            [...(pdv.assignedUserIds || []), pdv.assignedUserId || '', currentUserId]
              .map((v) => v.trim())
              .filter(Boolean),
          ),
        ),
        fechaSubidaIso: new Date().toISOString(),
      };

      if (isCloudTeam && activeTeam) {
        await createAlbumPhotoDoc(activeTeam.id, baseRecord);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        const nextRec: AlbumPhotoRecord = {
          id: makeAlbumSafeId('aph'),
          teamId: activeTeam?.id || 'local_team',
          ...baseRecord,
        };
        persistLocal({photos: [nextRec, ...current.photos]});
      }
      onNotify(`"${ranura}" marcada como No aplica.`);
    } catch {
      onNotify('No se pudo actualizar la ranura.');
    }
  };

  const handleReviewPhoto = async (
    photo: AlbumPhotoRecord,
    nextEstado: AlbumEstadoFoto,
    adminNote = '',
  ) => {
    setReviewBusyId(photo.id);
    try {
      if (isCloudTeam && activeTeam) {
        await reviewAlbumPhotoDoc(activeTeam.id, photo.id, nextEstado, adminNote);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        persistLocal({
          photos: current.photos.map((p) =>
            p.id === photo.id ? {...p, estado: nextEstado, observacionAdmin: adminNote} : p,
          ),
        });
      }
      if (inspectPhoto?.id === photo.id) {
        setInspectPhoto({...photo, estado: nextEstado, observacionAdmin: adminNote});
      }
      setReturnNoteDraft('');
      onNotify(
        nextEstado === 'APROBADA'
          ? 'Foto aprobada.'
          : nextEstado === 'DEVUELTA'
          ? 'Foto devuelta con observación.'
          : 'Estado actualizado.',
      );
    } catch {
      onNotify('No se pudo actualizar el estado de la foto.');
    } finally {
      setReviewBusyId(null);
    }
  };

  const handleApproveAllPendingForStore = async (
    storeName: string,
    pendingList: AlbumPhotoRecord[],
  ) => {
    if (pendingList.length === 0) return;
    setApprovingAllStoreBusy(true);
    try {
      if (isCloudTeam && activeTeam) {
        await Promise.all(
          pendingList.map((ph) => reviewAlbumPhotoDoc(activeTeam.id, ph.id, 'APROBADA', '')),
        );
      } else {
        const pendingIds = new Set(pendingList.map((p) => p.id));
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        persistLocal({
          photos: current.photos.map((p) =>
            pendingIds.has(p.id) ? {...p, estado: 'APROBADA', observacionAdmin: ''} : p,
          ),
        });
      }
      onNotify(
        `${pendingList.length} foto${pendingList.length === 1 ? '' : 's'} aprobada${pendingList.length === 1 ? '' : 's'} en ${storeName}.`,
      );
    } catch {
      onNotify('No se pudieron aprobar todas las fotos pendientes.');
    } finally {
      setApprovingAllStoreBusy(false);
    }
  };

  const handleConfirmDeletePhoto = async () => {
    if (!deletePhotoConfirm) return;
    try {
      if (isCloudTeam && activeTeam) {
        await deleteAlbumPhotoDoc(activeTeam.id, deletePhotoConfirm.id);
      } else {
        const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
        persistLocal({photos: current.photos.filter((p) => p.id !== deletePhotoConfirm.id)});
      }
      if (inspectPhoto?.id === deletePhotoConfirm.id) setInspectPhoto(null);
      setDeletePhotoConfirm(null);
      onNotify('Registro de foto eliminado.');
    } catch {
      onNotify('No se pudo eliminar el registro.');
    }
  };

  // --- Editable Slots Management ---
  const handleAddCustomSlot = () => {
    const label = newSlotName.trim();
    if (!label) return;
    if (slotsDraft.length >= 20) {
      onNotify('Máximo 20 ranuras de fotos por equipo.');
      return;
    }
    const nextSlot: AlbumSlotDefinition = {
      id: makeAlbumSafeId('slot'),
      ranura: label.slice(0, 100),
      shortLabel: label.slice(0, 60),
      required: newSlotRequired,
      hint: newSlotHint.trim().slice(0, 240) || 'Toma la foto clara con geolocalización.',
      recommendedOrientation: 'any',
    };
    setSlotsDraft((prev) => [...prev, nextSlot]);
    setNewSlotName('');
    setNewSlotHint('');
    setNewSlotRequired(false);
  };

  const handleMoveSlot = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= slotsDraft.length) return;
    setSlotsDraft((prev) => {
      const copy = [...prev];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
  };

  const handleSaveSlotsConfig = async () => {
    if (slotsDraft.length === 0) {
      onNotify('Debe existir al menos 1 ranura de foto.');
      return;
    }
    setSavingSlots(true);
    try {
      const nextCfg: AlbumTeamConfig = {
        ...config,
        tituloPortadaDefault: coverTitleDraft.trim() || config.tituloPortadaDefault,
        periodoActivo: periodo,
        slots: slotsDraft,
      };
      if (isCloudTeam && activeTeam) {
        await saveTeamAlbumConfig(activeTeam.id, nextCfg, currentUserId);
        setConfig(nextCfg);
      } else {
        persistLocal({config: nextCfg});
      }
      onNotify('Configuración de ranuras guardada para todo el equipo.');
    } catch {
      onNotify('No se pudo guardar la configuración de ranuras.');
    } finally {
      setSavingSlots(false);
    }
  };

  // --- Google Drive Helpers (Always Explicit Confirmation!) ---
  const resolveValidDriveToken = async (): Promise<string | null> => {
    if (driveToken) return driveToken;
    if (onRequestDriveAuth) {
      return await onRequestDriveAuth();
    }
    return null;
  };

  const requestDriveBackupSinglePhoto = (photo: AlbumPhotoRecord) => {
    if (!photo.thumbnailDataUrl) {
      onNotify('Esta entrada no tiene imagen adjunta.');
      return;
    }
    setDriveConfirm({
      title: 'Confirmar respaldo de foto en Google Drive',
      folderLabel: `GeoCam / Álbum de Fotos - ${photo.periodo} - ${photo.nombrePdv}`,
      itemsSummary: [`${photo.nombrePdv} · ${photo.ranura}`],
      onConfirm: async (token) => {
        const uploaded = await uploadAlbumPhotoToGoogleDrive(
          token,
          photo.periodo,
          photo.nombrePdv,
          photo.ranura,
          photo.thumbnailDataUrl!,
        );
        if (isCloudTeam && activeTeam) {
          await attachDriveBackupToAlbumPhotoDoc(
            activeTeam.id,
            photo.id,
            uploaded.fileId,
            uploaded.webViewLink,
          );
        } else {
          const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
          persistLocal({
            photos: current.photos.map((p) =>
              p.id === photo.id
                ? {...p, driveFileId: uploaded.fileId, driveUrl: uploaded.webViewLink}
                : p,
            ),
          });
        }
        onNotify('Foto respaldada en tu Google Drive.');
      },
    });
  };

  const requestDriveBackupAllPeriodPhotos = () => {
    const candidates = photos.filter((p) => p.thumbnailDataUrl && !p.driveUrl);
    if (candidates.length === 0) {
      onNotify('Todas las fotos de este periodo ya están respaldadas en Google Drive.');
      return;
    }
    setDriveConfirm({
      title: 'Confirmar respaldo masivo en Google Drive',
      folderLabel: `GeoCam / Álbum de Fotos - ${periodo} / [Cada Tienda]`,
      itemsSummary: candidates
        .slice(0, 12)
        .map((c) => `${c.nombrePdv} · ${c.ranura}`)
        .concat(
          candidates.length > 12 ? [`... y ${candidates.length - 12} fotos adicionales`] : [],
        ),
      onConfirm: async (token) => {
        let okCount = 0;
        for (const ph of candidates) {
          if (!ph.thumbnailDataUrl) continue;
          const uploaded = await uploadAlbumPhotoToGoogleDrive(
            token,
            ph.periodo,
            ph.nombrePdv,
            ph.ranura,
            ph.thumbnailDataUrl,
          );
          if (isCloudTeam && activeTeam) {
            await attachDriveBackupToAlbumPhotoDoc(
              activeTeam.id,
              ph.id,
              uploaded.fileId,
              uploaded.webViewLink,
            );
          } else {
            const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
            persistLocal({
              photos: current.photos.map((p) =>
                p.id === ph.id
                  ? {...p, driveFileId: uploaded.fileId, driveUrl: uploaded.webViewLink}
                  : p,
              ),
            });
          }
          okCount++;
        }
        onNotify(`${okCount} fotos respaldadas en Google Drive.`);
      },
    });
  };

  const handleDownloadPptx = async (alsoUploadToDrive: boolean) => {
    const validPhotos = photos.filter((p) => {
      if (p.estado === 'NO_APLICA' || !p.thumbnailDataUrl) return false;
      return onlyApprovedExport ? p.estado === 'APROBADA' : true;
    });
    if (validPhotos.length === 0) {
      onNotify('No hay fotos disponibles para generar la presentación en este periodo.');
      return;
    }

    if (alsoUploadToDrive) {
      setDriveConfirm({
        title: 'Emitir y respaldar presentación PowerPoint en Drive',
        folderLabel: `GeoCam / Álbum de Fotos - ${periodo}`,
        itemsSummary: [
          `Presentación .pptx (${validPhotos.length} fotos de ${pdvs.length} tiendas)`,
          'También se descargará una copia en tu dispositivo.',
        ],
        onConfirm: async (token) => {
          const result = await generateNativeAlbumPptx({
            titulo: coverTitleDraft.trim() || config.tituloPortadaDefault,
            periodo,
            teamName: activeTeam?.name || 'GeoCam',
            pdvs,
            photos: validPhotos,
            onlyApproved: onlyApprovedExport,
          });
          triggerBrowserDownload(result.blob, result.fileName);
          const uploaded = await uploadAlbumPptxToGoogleDrive(
            token,
            periodo,
            result.fileName,
            result.blob,
          );
          const emissionBase: Omit<AlbumEmissionRecord, 'id' | 'teamId'> = {
            periodo,
            titulo: coverTitleDraft.trim() || config.tituloPortadaDefault,
            nombreArchivo: result.fileName,
            driveUrl: uploaded.webViewLink,
            totalDiapositivas: result.totalSlides,
            emitidaPorUid: currentUserId,
            emitidaPorNombre: currentUserName || 'Administrador',
            fechaEmisionIso: new Date().toISOString(),
          };
          if (isCloudTeam && activeTeam) {
            const saved = await saveAlbumEmissionDoc(activeTeam.id, emissionBase);
            setEmissions((prev) => [saved, ...prev]);
          } else {
            const current = loadLocalNativeAlbumState(activeTeam?.id || 'local_team');
            const saved: AlbumEmissionRecord = {
              id: makeAlbumSafeId('emi'),
              teamId: activeTeam?.id || 'local_team',
              ...emissionBase,
            };
            persistLocal({emissions: [saved, ...current.emissions]});
          }
          onNotify(`Presentación emitida (${result.totalSlides} diapositivas) y guardada en Drive.`);
        },
      });
      return;
    }

    setExportBusy(true);
    try {
      const result = await generateNativeAlbumPptx({
        titulo: coverTitleDraft.trim() || config.tituloPortadaDefault,
        periodo,
        teamName: activeTeam?.name || 'GeoCam',
        pdvs,
        photos: validPhotos,
        onlyApproved: onlyApprovedExport,
      });
      triggerBrowserDownload(result.blob, result.fileName);
      onNotify(`PowerPoint descargado (${result.totalSlides} diapositivas).`);
    } catch {
      onNotify('No se pudo generar la presentación PowerPoint.');
    } finally {
      setExportBusy(false);
    }
  };

  const handleDownloadPhotosZip = async () => {
    const validPhotos = photos.filter((p) => p.thumbnailDataUrl);
    if (validPhotos.length === 0) {
      onNotify('No hay fotos cargadas en este periodo.');
      return;
    }
    setExportBusy(true);
    try {
      const zip = new JSZip();
      for (let i = 0; i < validPhotos.length; i++) {
        const ph = validPhotos[i];
        if (!ph.thumbnailDataUrl) continue;
        const blob = await dataUrlToBlob(ph.thumbnailDataUrl);
        const folder = ph.nombrePdv.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '').trim() || ph.codigoPdv;
        const safeSlot = ph.ranura.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '').trim() || `foto_${i + 1}`;
        zip.file(`${folder}/${safeSlot}_${i + 1}.jpg`, blob);
      }
      const out = await zip.generateAsync({type: 'blob'});
      triggerBrowserDownload(out, `Album_Fotos_${periodo}.zip`);
      onNotify(`Archivo ZIP descargado (${validPhotos.length} fotos).`);
    } catch {
      onNotify('No se pudo generar el archivo ZIP.');
    } finally {
      setExportBusy(false);
    }
  };

  const executeConfirmedDriveAction = async () => {
    if (!driveConfirm) return;
    setDriveBusy(true);
    try {
      const token = await resolveValidDriveToken();
      if (!token) {
        onNotify('Conecta tu cuenta de Google con permiso de Drive para continuar.');
        return;
      }
      await driveConfirm.onConfirm(token);
      setDriveConfirm(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_UNAUTHORIZED') {
        onNotify('Sesión de Google Drive expirada. Vuelve a autorizar tu cuenta.');
      } else {
        onNotify('No se pudo completar el respaldo en Google Drive.');
      }
    } finally {
      setDriveBusy(false);
    }
  };

  // --- Helper: Status text styling (No candy pills — clean semantic text + crisp icon) ---
  const renderStatusLabel = (estado: AlbumEstadoFoto) => {
    if (estado === 'APROBADA') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Aprobada
        </span>
      );
    }
    if (estado === 'DEVUELTA') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
          <XCircle className="w-3.5 h-3.5" />
          Devuelta
        </span>
      );
    }
    if (estado === 'NO_APLICA') {
      return <span className="text-xs font-semibold text-slate-500">No aplica</span>;
    }
    return <span className="text-xs font-semibold text-amber-700">Pendiente</span>;
  };

  // ============================================================================
  // RENDER: LOADING STATE
  // ============================================================================
  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-[#F2F2F7] p-6">
        <div className="text-center space-y-2.5">
          <Loader2
            className="w-8 h-8 animate-spin mx-auto"
            style={{color: uiTheme.primary}}
          />
          <p className="text-sm font-semibold text-slate-700">
            Sincronizando Álbum de Fotos del equipo...
          </p>
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER: STORE DETAIL WORKSPACE (FOR STORE LEADERS OR ADMIN INSPECTING A STORE)
  // ============================================================================
  const renderStoreWorkspace = (pdv: AlbumPdvRecord) => {
    const needsPinUnlock =
      !isSupervisorOrAbove && pdv.hasPin && Boolean(pdv.pinHash) && !unlockedPdvIds.includes(pdv.id);

    if (needsPinUnlock) {
      return (
        <div className="max-w-md mx-auto mt-6 ios-grouped-card p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
              style={{backgroundColor: uiTheme.softBg, color: uiTheme.textOnLight}}
            >
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-500">
                {getAlbumBrandMeta(pdv.marca).label} · {pdv.codigoPdv}
              </p>
              <h2 className="text-base font-bold text-slate-900 truncate">{pdv.nombrePdv}</h2>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            Esta tienda tiene activado un PIN opcional de privacidad. Ingrésalo para abrir tus
            evidencias del mes.
          </p>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">PIN de la tienda</label>
            <input
              type="password"
              inputMode="numeric"
              value={pinEntry}
              onChange={(e) => {
                setPinEntry(e.target.value);
                setPinEntryError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleUnlockPdvWithPin(pdv);
              }}
              placeholder="••••"
              className="w-full h-12 rounded-xl border border-slate-300 px-4 text-center text-lg font-mono-tabular tracking-[0.35em] focus:outline-none focus:border-slate-900"
            />
            {pinEntryError && (
              <p className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                {pinEntryError}
              </p>
            )}
          </div>

          <div className="flex gap-2">
            {pdvs.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPdvId(null);
                  setPinEntry('');
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Cambiar tienda
              </button>
            )}
            <button
              type="button"
              onClick={() => handleUnlockPdvWithPin(pdv)}
              style={{background: uiTheme.activeBg}}
              className="flex-1 min-h-[44px] rounded-xl text-white text-sm font-bold cursor-pointer"
            >
              Desbloquear tienda
            </button>
          </div>
        </div>
      );
    }

    const storePhotos = getStorePhotos(pdv);
    const activeSlots = config.slots.length > 0 ? config.slots : DEFAULT_ALBUM_SLOTS;
    const completedSlots = activeSlots.filter((slot) =>
      storePhotos.some((p) => p.ranura === slot.ranura && p.estado !== 'DEVUELTA'),
    ).length;
    const approvedCount = storePhotos.filter((p) => p.estado === 'APROBADA').length;
    const brand = getAlbumBrandMeta(pdv.marca);

    return (
      <div className="space-y-4">
        {/* Store Header Bar */}
        <div className="ios-grouped-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              {(isSupervisorOrAbove || pdvs.length > 1) && (
                <button
                  type="button"
                  onClick={() => setSelectedPdvId(null)}
                  aria-label="Volver al listado"
                  className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-bold" style={{color: brand.textHex}}>
                    {brand.label}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{pdv.codigoPdv}</span>
                  {pdv.ciudad && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{pdv.ciudad}</span>
                    </>
                  )}
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate mt-0.5">
                  {pdv.nombrePdv}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {(() => {
                    const leaders = getPdvAssignedLeaders(pdv, members);
                    const leadersLabel = leaders.map((l) => l.name || l.email).join(', ');
                    if (pdv.direccionOficial && leadersLabel) {
                      return `${pdv.direccionOficial} · ${leadersLabel}`;
                    }
                    if (pdv.direccionOficial) return pdv.direccionOficial;
                    if (leadersLabel) {
                      return `${leaders.length > 1 ? 'Encargados' : 'Responsable'}: ${leadersLabel}`;
                    }
                    return 'Punto de venta activo';
                  })()}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(isSupervisorOrAbove || config.permitirPinLider) && (
                <button
                  type="button"
                  onClick={() => {
                    setPinConfigModalPdv(pdv);
                    setNewPinDraft('');
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  {pdv.hasPin ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  <span>{pdv.hasPin ? 'PIN activo' : 'PIN opcional'}</span>
                </button>
              )}
              {(isSupervisorOrAbove || !isCloudTeam) && (
                <button
                  type="button"
                  onClick={() => openEditPdvModal(pdv)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Editar punto</span>
                </button>
              )}
            </div>
          </div>

          {/* Progress Strip */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono-tabular">
              <span>
                Avance:{' '}
                <strong className="text-slate-900">
                  {completedSlots}/{activeSlots.length}
                </strong>{' '}
                ranuras
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Aprobadas: <strong className="text-emerald-700">{approvedCount}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>Solo marca de geolocalización</span>
            </div>
            <div className="w-full sm:w-44 h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.round((completedSlots / Math.max(1, activeSlots.length)) * 100)}%`,
                  background: uiTheme.activeBg,
                }}
              />
            </div>
          </div>
        </div>

        {/* Team Photo-Taking Instructions Card (Clean, collapsible) */}
        <div
          className="rounded-2xl border bg-white overflow-hidden"
          style={{borderColor: uiTheme.softBorder}}
        >
          <button
            type="button"
            onClick={() => setShowTeamPhotoGuide((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
            style={{backgroundColor: uiTheme.softBg}}
          >
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="w-4 h-4 shrink-0" style={{color: uiTheme.primary}} />
              <span className="text-xs font-bold truncate" style={{color: uiTheme.textOnLight}}>
                Instrucciones de toma de fotos para el equipo
              </span>
            </div>
            {showTeamPhotoGuide ? (
              <ChevronUp className="w-4 h-4 shrink-0" style={{color: uiTheme.primary}} />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" style={{color: uiTheme.primary}} />
            )}
          </button>
          {showTeamPhotoGuide && (
            <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs text-slate-600 bg-white">
              <div className="flex items-start gap-2">
                <span
                  className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 text-white"
                  style={{background: uiTheme.activeBg}}
                >
                  1
                </span>
                <p className="leading-relaxed">
                  <strong>Aviso iluminado de noche:</strong> toma las fotos del aviso exterior con
                  las luces encendidas y el celular en posición horizontal.
                </p>
              </div>
              <div className="flex items-start gap-2">
                <span
                  className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 text-white"
                  style={{background: uiTheme.activeBg}}
                >
                  2
                </span>
                <p className="leading-relaxed">
                  <strong>Solo geolocalización:</strong> al usar <em>Tomar con GeoCam</em> la foto
                  sale limpia únicamente con su marca de ubicación y fecha (sin tarjeta).
                </p>
              </div>
              <div className="flex items-start gap-2">
                <span
                  className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 text-white"
                  style={{background: uiTheme.activeBg}}
                >
                  3
                </span>
                <p className="leading-relaxed">
                  <strong>Zonas opcionales:</strong> si tu punto no tiene parque infantil o alguna
                  ranura opcional, pulsa <strong>No aplica</strong> para completar tu avance.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Editable Photo Slots Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeSlots.map((slot) => {
            const slotPhotos = storePhotos.filter((p) => p.ranura === slot.ranura);
            const latest = slotPhotos[0] || null;
            const isApproved = latest?.estado === 'APROBADA';

            return (
              <div
                key={slot.id}
                className="ios-grouped-card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 leading-snug">
                        {slot.ranura}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {slot.required ? 'Obligatoria' : 'Opcional'}
                        {slot.recommendedOrientation === 'horizontal' ? ' · Horizontal' : ''}
                      </p>
                    </div>
                    {latest ? (
                      renderStatusLabel(latest.estado)
                    ) : (
                      <span className="text-xs font-medium text-slate-400">Sin foto</span>
                    )}
                  </div>

                  {slot.hint && (
                    <p className="text-xs text-slate-500 leading-relaxed">{slot.hint}</p>
                  )}

                  {/* Admin Return Note Callout */}
                  {latest?.estado === 'DEVUELTA' && latest.observacionAdmin && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs text-red-800">
                      <strong>Observación del administrador:</strong> {latest.observacionAdmin}
                    </div>
                  )}

                  {/* Photo Thumbnail */}
                  {latest?.thumbnailDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setInspectPhoto(latest);
                        setReturnNoteDraft(latest.observacionAdmin || '');
                      }}
                      className="block w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-950 relative group cursor-pointer"
                    >
                      <img
                        src={latest.thumbnailDataUrl}
                        alt={slot.ranura}
                        referrerPolicy="no-referrer"
                        className="w-full h-44 object-cover group-hover:opacity-95 transition-opacity"
                      />
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-white bg-black/60 backdrop-blur-xs rounded-lg px-2.5 py-1">
                        <span className="truncate font-mono-tabular">
                          {latest.codigoVerificacion || latest.origenApp || 'Foto'}
                        </span>
                        <span>{latest.driveUrl ? 'En Drive' : 'Ver detalle'}</span>
                      </div>
                    </button>
                  )}
                </div>

                {/* Slot Actions */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                  {(!isApproved || isSupervisorOrAbove) && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchCameraForSlot({
                            pdvId: pdv.id,
                            codigoPdv: pdv.codigoPdv,
                            nombrePdv: pdv.nombrePdv,
                            marca: pdv.marca,
                            ranura: slot.ranura,
                          })
                        }
                        style={{background: uiTheme.activeBg}}
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{latest ? 'Repetir con GeoCam' : 'Tomar con GeoCam'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePickFileForSlot(pdv, slot.ranura)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Archivo</span>
                      </button>

                      {!slot.required && latest?.estado !== 'NO_APLICA' && (
                        <button
                          type="button"
                          onClick={() => handleMarkSlotNotApplicable(pdv, slot.ranura)}
                          className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
                        >
                          No aplica
                        </button>
                      )}
                    </>
                  )}

                  {latest?.thumbnailDataUrl && !latest.driveUrl && (
                    <button
                      type="button"
                      onClick={() => requestDriveBackupSinglePhoto(latest)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      <span>Drive</span>
                    </button>
                  )}

                  {latest && (isSupervisorOrAbove || (config.permitirEliminarLider && !isApproved)) && (
                    <button
                      type="button"
                      onClick={() => setDeletePhotoConfirm(latest)}
                      aria-label="Eliminar foto"
                      className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ============================================================================
  // MAIN RENDER
  // ============================================================================
  return (
    <div className="h-full overflow-y-auto bg-[#F2F2F7] p-4 sm:p-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleSelectExcelFile}
      />

      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Module Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight truncate">
              Álbum de Fotos · {activeTeam?.name || 'Espacio Local'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{formatAlbumPeriodoEs(periodo)}</span>
              <span aria-hidden="true">·</span>
              <span>{isCloudTeam ? 'Sincronizado en tiempo real' : 'Modo Local'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {pdvs.length} tienda{pdvs.length === 1 ? '' : 's'} · {stats.total} foto
                {stats.total === 1 ? '' : 's'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value || getCurrentAlbumPeriodoYm())}
              aria-label="Seleccionar mes"
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 font-mono-tabular focus:outline-none focus:border-slate-900"
            />
            {isSupervisorOrAbove && onOpenTeamHub && (
              <button
                type="button"
                onClick={onOpenTeamHub}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
              >
                <Users className="w-4 h-4" />
                <span>Equipo</span>
              </button>
            )}
          </div>
        </div>

        {/* CASE A: STORE LEADER (NON-SUPERVISOR OR LEADER PROFILE MODE) */}
        {!isSupervisorOrAbove ? (
          pdvs.length === 0 ? (
            <div className="ios-grouped-card p-6 sm:p-8 max-w-lg mx-auto text-center space-y-4">
              <div
                className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
                style={{backgroundColor: uiTheme.softBg, color: uiTheme.textOnLight}}
              >
                <Store className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-extrabold text-slate-900">
                  Registra tu punto de venta
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Registra tu tienda con su ubicación para tomar las fotos del mes y que la cámara
                  detecte automáticamente tu punto al instante.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreatePdvModal}
                style={{background: uiTheme.activeBg}}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl text-white text-sm font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Registrar mi punto de venta</span>
              </button>
              {currentUserEmail && (
                <div className="pt-2 border-t border-slate-100 space-y-2 text-left">
                  <p className="text-[11px] text-slate-500">
                    Si tu gerente ya creó las tiendas del equipo, compártele tu correo para que te
                    asigne:
                  </p>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono-tabular text-slate-700 truncate">
                      {currentUserEmail}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(currentUserEmail).catch(() => {});
                        onNotify('Tu correo fue copiado para compartirlo con tu gerente.');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : selectedPdv ? (
            renderStoreWorkspace(selectedPdv)
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold text-slate-800">
                  Tus puntos de venta ({pdvs.length})
                </p>
                <button
                  type="button"
                  onClick={openCreatePdvModal}
                  style={{background: uiTheme.activeBg}}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Registrar punto</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {pdvs.map((pdv) => {
                  const brand = getAlbumBrandMeta(pdv.marca);
                  const count = getStorePhotos(pdv).length;
                  return (
                    <button
                      key={pdv.id}
                      type="button"
                      onClick={() => setSelectedPdvId(pdv.id)}
                      className="ios-grouped-card p-4 text-left hover:border-slate-300 transition-colors cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-bold" style={{color: brand.textHex}}>
                          {brand.label}
                        </span>
                        <span className="font-mono-tabular">{pdv.codigoPdv}</span>
                      </div>
                      <p className="text-base font-bold text-slate-900 truncate">{pdv.nombrePdv}</p>
                      <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                        <span className="truncate">{pdv.ciudad || 'Sin ciudad'}</span>
                        <span className="font-mono-tabular font-semibold text-slate-700 shrink-0">
                          {count} foto{count === 1 ? '' : 's'}
                          {pdv.hasPin ? ' · PIN' : ''}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )
        ) : /* CASE B: ADMINISTRATOR / GERENTE DE DISTRITO */ selectedPdv ? (
          renderStoreWorkspace(selectedPdv)
        ) : (
          <div className="space-y-5">
            {/* Admin Apple iOS UISegmentedControl Navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex ios-segmented-light overflow-x-auto max-w-full">
                {(
                  [
                    {id: 'stores', label: `Tiendas (${pdvs.length})`, icon: Store},
                    {id: 'review', label: `Revisión (${stats.pending})`, icon: ShieldCheck},
                    {id: 'export', label: 'Cierre y Drive', icon: Presentation},
                    {id: 'templates', label: 'Generar Plantillas', icon: SlidersHorizontal},
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = adminTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAdminTab(t.id)}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        active
                          ? 'ios-segmented-thumb-light'
                          : 'text-slate-600 hover:text-slate-900 rounded-[10px]'
                      }`}
                    >
                      <Icon
                        className="w-3.5 h-3.5"
                        style={active ? {color: uiTheme.primary} : undefined}
                      />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {adminTab === 'stores' && (
                <button
                  type="button"
                  onClick={openCreatePdvModal}
                  style={{background: uiTheme.activeBg}}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nueva tienda</span>
                </button>
              )}
            </div>

            {/* ADMIN TAB 1: STORES ROSTER (PRIMARY FOCUS — NO EXCEL CLUTTER AT TOP) */}
            {adminTab === 'stores' && (
              <>
                {pdvs.length === 0 ? (
                  <div className="ios-grouped-card p-6 sm:p-8 space-y-6">
                    <div className="max-w-xl space-y-1.5">
                      <h2 className="text-lg font-extrabold text-slate-900">
                        Activa los puntos de venta de tu equipo
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Unidades de negocio disponibles: <strong>Popsy</strong>,{' '}
                        <strong>Juan Valdez</strong> y <strong>Popsy + Cookie Jaar</strong>. Comienza
                        creando tus tiendas o precargando la base Costa Sur:
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <Plus className="w-6 h-6" style={{color: uiTheme.primary}} />
                          <h3 className="text-sm font-bold text-slate-900">
                            1. Crear tienda manual
                          </h3>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Agrega cada punto eligiendo marca, ciudad, GPS y asignando uno o varios
                            líderes del equipo.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={openCreatePdvModal}
                          style={{background: uiTheme.activeBg}}
                          className="w-full min-h-[42px] rounded-xl text-white text-xs font-bold cursor-pointer"
                        >
                          Agregar primera tienda
                        </button>
                      </div>

                      <div className="rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <Sparkles className="w-6 h-6" style={{color: uiTheme.primary}} />
                          <h3 className="text-sm font-bold text-slate-900">
                            2. Cargar base Costa Sur
                          </h3>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Precarga 12 puntos base de Popsy, Juan Valdez y Popsy + Cookie Jaar listos
                            para asignar encargados.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={seedingCostaSur}
                          onClick={() => handleSeedCostaSur(false)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-900 disabled:opacity-50 cursor-pointer"
                        >
                          {seedingCostaSur ? 'Cargando puntos...' : 'Cargar base Costa Sur'}
                        </button>
                      </div>

                      <div className="rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <FileSpreadsheet
                            className="w-6 h-6"
                            style={{color: uiTheme.primary}}
                          />
                          <h3 className="text-sm font-bold text-slate-900">
                            3. Carga masiva Excel
                          </h3>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Descarga o sube tu plantilla Excel con 15+ tiendas desde el módulo de
                            plantillas.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAdminTab('templates')}
                          className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-900 cursor-pointer"
                        >
                          Ir a Generar Plantillas
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* KPI Summary Bar */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="ios-grouped-card p-4">
                        <p className="text-xs text-slate-500">Tiendas activas</p>
                        <p className="text-2xl font-extrabold text-slate-900 font-mono-tabular mt-1">
                          {pdvs.length}
                        </p>
                      </div>
                      <div className="ios-grouped-card p-4">
                        <p className="text-xs text-slate-500">Fotos del mes</p>
                        <p className="text-2xl font-extrabold text-slate-900 font-mono-tabular mt-1">
                          {stats.total}
                        </p>
                      </div>
                      <div className="ios-grouped-card p-4">
                        <p className="text-xs text-slate-500">Aprobadas</p>
                        <p className="text-2xl font-extrabold text-emerald-700 font-mono-tabular mt-1">
                          {stats.approved}
                        </p>
                      </div>
                      <div className="ios-grouped-card p-4">
                        <p className="text-xs text-slate-500">Por revisar</p>
                        <p className="text-2xl font-extrabold text-amber-700 font-mono-tabular mt-1">
                          {stats.pending}
                        </p>
                      </div>
                    </div>

                    {/* Brand Filter (3 business units) + Search */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 overflow-x-auto max-w-full">
                        {(
                          [
                            {id: 'ALL', label: 'Todas'},
                            {id: 'POPSY', label: 'Popsy'},
                            {id: 'JUAN_VALDEZ', label: 'Juan Valdez'},
                            {id: 'POPSY_KOKORIKO', label: 'Popsy + Cookie Jaar'},
                          ] as const
                        ).map((b) => {
                          const active = brandFilter === b.id;
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setBrandFilter(b.id)}
                              style={active ? {background: uiTheme.activeBg} : undefined}
                              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {b.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="relative flex-1 min-w-[200px] max-w-sm">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={storeSearch}
                          onChange={(e) => setStoreSearch(e.target.value)}
                          placeholder="Buscar tienda, ciudad o encargado..."
                          className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-800 focus:outline-none focus:border-slate-900"
                        />
                      </div>
                    </div>

                    {/* Stores Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredPdvs.map((pdv) => {
                        const brand = getAlbumBrandMeta(pdv.marca);
                        const pdvPhotos = getStorePhotos(pdv);
                        const approved = pdvPhotos.filter((p) => p.estado === 'APROBADA').length;
                        const pending = pdvPhotos.filter((p) => p.estado === 'PENDIENTE').length;
                        const totalSlots = Math.max(1, config.slots.length);
                        const hasCoords = typeof pdv.lat === 'number' && typeof pdv.lng === 'number';
                        const pdvLeaders = getPdvAssignedLeaders(pdv, members);

                        return (
                          <div
                            key={pdv.id}
                            className="ios-grouped-card p-4 flex flex-col justify-between gap-3 hover:border-slate-300 transition-colors"
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                                <span className="font-bold" style={{color: brand.textHex}}>
                                  {brand.label}
                                </span>
                                <span className="font-mono-tabular flex items-center gap-1">
                                  {hasCoords && (
                                    <MapPin
                                      className="w-3 h-3"
                                      style={{color: uiTheme.primary}}
                                    />
                                  )}
                                  {pdv.codigoPdv}
                                  {pdv.hasPin ? ' · PIN' : ''}
                                </span>
                              </div>

                              <div>
                                <h3 className="text-sm font-bold text-slate-900 truncate">
                                  {pdv.nombrePdv}
                                </h3>
                                <p className="text-xs text-slate-500 truncate mt-0.5">
                                  {pdv.ciudad || 'Sin ciudad'}
                                  {pdvLeaders.length > 0
                                    ? ` · ${pdvLeaders.map((l) => l.name || l.email).join(', ')}`
                                    : ' · Sin asignar'}
                                </p>
                              </div>

                              <div className="flex items-center justify-between text-xs text-slate-600 font-mono-tabular pt-1">
                                <span>
                                  {pdvPhotos.length}/{totalSlots} fotos
                                </span>
                                <span>
                                  {approved} ok · {pending} pend.
                                </span>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedPdvId(pdv.id)}
                                style={{background: uiTheme.activeBg}}
                                className="flex-1 min-h-[40px] rounded-xl text-white text-xs font-bold cursor-pointer"
                              >
                                Abrir álbum
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditPdvModal(pdv)}
                                aria-label="Editar tienda"
                                className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletePdvConfirm(pdv)}
                                aria-label="Eliminar tienda"
                                className="min-h-[40px] min-w-[40px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 flex items-center justify-center text-red-700 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Discreet footer link to Generar Plantillas at the BOTTOM */}
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200 px-4 py-3">
                      <p className="text-xs text-slate-500">
                        ¿Necesitas descargar o subir plantillas Excel masivas o editar ranuras de
                        fotos?
                      </p>
                      <button
                        type="button"
                        onClick={() => setAdminTab('templates')}
                        style={{
                          borderColor: uiTheme.softBorder,
                          backgroundColor: uiTheme.softBg,
                          color: uiTheme.textOnLight,
                        }}
                        className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Ir a Generar Plantillas</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {/* ADMIN TAB 2: PER-STORE REVIEW & APPROVAL QUEUE */}
            {adminTab === 'review' && (
              <div className="space-y-4">
                {!activeReviewStore ? (
                  <>
                    {/* Compact iOS overview strip */}
                    <div className="ios-grouped-card grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-black/[0.06]">
                      <div className="px-4 py-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Tiendas por revisar
                        </p>
                        <p className="text-xl font-bold text-amber-600 font-mono-tabular mt-0.5">
                          {reviewStoreQueueCounts.withPending}
                        </p>
                      </div>
                      <div className="px-4 py-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Fotos pendientes
                        </p>
                        <p className="text-xl font-bold text-slate-900 font-mono-tabular mt-0.5">
                          {stats.pending}
                        </p>
                      </div>
                      <div className="px-4 py-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Aprobadas
                        </p>
                        <p className="text-xl font-bold text-emerald-600 font-mono-tabular mt-0.5">
                          {stats.approved}
                        </p>
                      </div>
                      <div className="px-4 py-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          Devueltas
                        </p>
                        <p className="text-xl font-bold text-rose-600 font-mono-tabular mt-0.5">
                          {stats.returned}
                        </p>
                      </div>
                    </div>

                    {/* Search + iOS Segmented Controls */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative flex-1 min-w-[210px]">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={reviewStoreSearch}
                            onChange={(e) => setReviewStoreSearch(e.target.value)}
                            placeholder="Buscar tienda, código, ciudad o líder..."
                            className="w-full pl-9 pr-8 py-2.5 text-sm ios-input"
                          />
                          {reviewStoreSearch && (
                            <button
                              type="button"
                              onClick={() => setReviewStoreSearch('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-600 cursor-pointer"
                              aria-label="Limpiar búsqueda"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="inline-flex ios-segmented-light overflow-x-auto max-w-full">
                          {(
                            [
                              {id: 'ALL', label: `Todas (${reviewStoreQueueCounts.all})`},
                              {
                                id: 'PENDING',
                                label: `Por revisar (${reviewStoreQueueCounts.withPending})`,
                              },
                              {
                                id: 'APPROVED',
                                label: `Aprobadas (${reviewStoreQueueCounts.fullyApproved})`,
                              },
                              {
                                id: 'RETURNED',
                                label: `Devueltas (${reviewStoreQueueCounts.withReturned})`,
                              },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setReviewStoreQueueFilter(f.id)}
                              className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                                reviewStoreQueueFilter === f.id
                                  ? 'ios-segmented-thumb-light'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[12px] font-medium text-slate-500 px-1">
                          Toca una tienda para revisar y aprobar su listado de fotos ·{' '}
                          {formatAlbumPeriodoEs(periodo)}
                        </p>
                        <div className="inline-flex ios-segmented-light overflow-x-auto max-w-full">
                          {(
                            [
                              {id: 'ALL', label: 'Todas'},
                              {id: 'POPSY', label: 'Popsy'},
                              {id: 'JUAN_VALDEZ', label: 'Juan Valdez'},
                              {id: 'POPSY_KOKORIKO', label: 'Popsy + Cookie Jaar'},
                            ] as const
                          ).map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setBrandFilter(b.id)}
                              className={`min-h-[32px] px-3 py-1 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                                brandFilter === b.id
                                  ? 'ios-segmented-thumb-light'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Apple iOS Inset-Grouped Store List */}
                    {filteredReviewStores.length === 0 ? (
                      <div className="ios-grouped-card p-8 text-center space-y-2">
                        <p className="text-sm font-semibold text-slate-700">
                          No hay tiendas en este filtro para {formatAlbumPeriodoEs(periodo)}.
                        </p>
                        {(reviewStoreQueueFilter !== 'ALL' || reviewStoreSearch.trim()) && (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewStoreQueueFilter('ALL');
                              setReviewStoreSearch('');
                            }}
                            style={{color: uiTheme.textOnLight}}
                            className="text-xs font-semibold cursor-pointer hover:underline"
                          >
                            Ver todas las tiendas
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="ios-grouped-card overflow-hidden divide-y divide-black/[0.06]">
                        {filteredReviewStores.map((store) => {
                          const brand = getAlbumBrandMeta(store.marca);
                          const isComplete =
                            store.total > 0 && store.pending === 0 && store.returned === 0;
                          return (
                            <button
                              key={store.id}
                              type="button"
                              onClick={() => {
                                setReviewPdvId(store.id);
                                setReviewStatusFilter(
                                  reviewStoreQueueFilter === 'PENDING'
                                    ? 'PENDIENTE'
                                    : reviewStoreQueueFilter === 'RETURNED'
                                    ? 'DEVUELTA'
                                    : 'ALL',
                                );
                              }}
                              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.025] active:bg-black/[0.05] transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <span
                                  className="w-2.5 h-10 rounded-full shrink-0"
                                  style={{backgroundColor: brand.colorHex}}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[15px] font-semibold text-slate-900 truncate">
                                      {store.nombrePdv}
                                    </span>
                                    <span
                                      className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                                      style={{
                                        backgroundColor: brand.softBg,
                                        color: brand.textHex,
                                      }}
                                    >
                                      {brand.label}
                                    </span>
                                  </div>
                                  <p className="text-[12px] text-slate-500 truncate mt-0.5">
                                    <span className="font-mono-tabular">{store.codigoPdv}</span>
                                    {store.ciudad ? ` · ${store.ciudad}` : ''}
                                    {store.leadersLabel ? ` · ${store.leadersLabel}` : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5">
                                  {store.total === 0 ? (
                                    <span className="text-[11px] font-medium text-slate-400 px-2.5 py-1 rounded-full bg-slate-100">
                                      Sin fotos
                                    </span>
                                  ) : (
                                    <>
                                      {store.pending > 0 && (
                                        <span className="text-[11px] font-bold text-amber-700 bg-amber-100/80 px-2.5 py-1 rounded-full font-mono-tabular whitespace-nowrap">
                                          {store.pending} por revisar
                                        </span>
                                      )}
                                      {store.returned > 0 && (
                                        <span className="text-[11px] font-bold text-rose-700 bg-rose-100/80 px-2.5 py-1 rounded-full font-mono-tabular whitespace-nowrap">
                                          {store.returned} dev.
                                        </span>
                                      )}
                                      {isComplete ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/80 px-2.5 py-1 rounded-full font-mono-tabular whitespace-nowrap">
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          {store.approved}/{store.total}
                                        </span>
                                      ) : (
                                        store.approved > 0 && (
                                          <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-full font-mono-tabular whitespace-nowrap">
                                            {store.approved} aprob.
                                          </span>
                                        )
                                      )}
                                    </>
                                  )}
                                </div>
                                <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  /* LEVEL 2: PER-STORE CHECKLIST APPROVAL VIEW */
                  (() => {
                    const storeBrand = getAlbumBrandMeta(activeReviewStore.marca);
                    const pendingStorePhotos = activeReviewStore.storePhotos.filter(
                      (p) => p.estado === 'PENDIENTE',
                    );
                    const navList =
                      filteredReviewStores.length > 0 ? filteredReviewStores : reviewStoreSummaries;
                    const currentIdx = navList.findIndex((s) => s.id === activeReviewStore.id);
                    const nextPendingStore =
                      navList.find(
                        (s, idx) => idx > currentIdx && s.pending > 0 && s.id !== activeReviewStore.id,
                      ) ||
                      navList.find((s) => s.pending > 0 && s.id !== activeReviewStore.id) ||
                      (navList.length > 1
                        ? navList[(currentIdx + 1) % navList.length]
                        : null);

                    return (
                      <div className="space-y-4">
                        {/* Store Navigation + Header Card */}
                        <div className="ios-grouped-card p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setReviewPdvId(null)}
                              className="ios-bar-btn-light min-h-[36px] inline-flex items-center gap-1 pl-2.5 pr-3.5 text-xs font-semibold cursor-pointer"
                            >
                              <ChevronLeft className="w-4 h-4" />
                              <span>Tiendas</span>
                            </button>

                            <div className="flex items-center gap-2">
                              {pendingStorePhotos.length > 0 && (
                                <button
                                  type="button"
                                  disabled={approvingAllStoreBusy}
                                  onClick={() =>
                                    handleApproveAllPendingForStore(
                                      activeReviewStore.nombrePdv,
                                      pendingStorePhotos,
                                    )
                                  }
                                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer shadow-sm"
                                >
                                  {approvingAllStoreBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <CheckCheck className="w-4 h-4" />
                                  )}
                                  <span>Aprobar pendientes ({pendingStorePhotos.length})</span>
                                </button>
                              )}

                              {nextPendingStore && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewPdvId(nextPendingStore.id);
                                    setReviewStatusFilter('ALL');
                                  }}
                                  style={{color: uiTheme.textOnLight}}
                                  className="ios-bar-btn-light min-h-[36px] inline-flex items-center gap-1 pl-3.5 pr-2.5 text-xs font-semibold cursor-pointer"
                                  title={`Ir a ${nextPendingStore.nombrePdv}`}
                                >
                                  <span>Siguiente tienda</span>
                                  <ChevronRight className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-start justify-between gap-3 pt-1 border-t border-black/[0.06]">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-lg font-bold text-slate-900 tracking-tight">
                                  {activeReviewStore.nombrePdv}
                                </h3>
                                <span
                                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-full"
                                  style={{
                                    backgroundColor: storeBrand.softBg,
                                    color: storeBrand.textHex,
                                  }}
                                >
                                  {storeBrand.label}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5">
                                <span className="font-mono-tabular">
                                  {activeReviewStore.codigoPdv}
                                </span>
                                {activeReviewStore.ciudad ? ` · ${activeReviewStore.ciudad}` : ''}
                                {activeReviewStore.leadersLabel
                                  ? ` · Líder: ${activeReviewStore.leadersLabel}`
                                  : ''}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full font-mono-tabular">
                                {activeReviewStore.total} fotos
                              </span>
                              <span className="text-[11px] font-semibold text-amber-700 bg-amber-100/80 px-2.5 py-1 rounded-full font-mono-tabular">
                                {activeReviewStore.pending} pend.
                              </span>
                              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-100/80 px-2.5 py-1 rounded-full font-mono-tabular">
                                {activeReviewStore.approved} aprob.
                              </span>
                              {activeReviewStore.returned > 0 && (
                                <span className="text-[11px] font-semibold text-rose-700 bg-rose-100/80 px-2.5 py-1 rounded-full font-mono-tabular">
                                  {activeReviewStore.returned} dev.
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Status Segmented Control for this store */}
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="inline-flex ios-segmented-light overflow-x-auto max-w-full">
                            {(
                              [
                                {id: 'ALL', label: `Todas (${activeReviewStore.total})`},
                                {
                                  id: 'PENDIENTE',
                                  label: `Pendientes (${activeReviewStore.pending})`,
                                },
                                {
                                  id: 'APROBADA',
                                  label: `Aprobadas (${activeReviewStore.approved})`,
                                },
                                {
                                  id: 'DEVUELTA',
                                  label: `Devueltas (${activeReviewStore.returned})`,
                                },
                              ] as const
                            ).map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setReviewStatusFilter(f.id)}
                                className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                                  reviewStatusFilter === f.id
                                    ? 'ios-segmented-thumb-light'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                          <span className="text-[11px] text-slate-400 px-1">
                            Toca cualquier miniatura para verla en grande
                          </span>
                        </div>

                        {/* Per-Store Compact Approval Checklist */}
                        {activeReviewStorePhotos.length === 0 ? (
                          <div className="ios-grouped-card p-8 text-center space-y-2">
                            <p className="text-sm font-semibold text-slate-700">
                              {activeReviewStore.total === 0
                                ? `Esta tienda aún no tiene fotos cargadas en ${formatAlbumPeriodoEs(periodo)}.`
                                : 'No hay fotos en este estado para esta tienda.'}
                            </p>
                            {reviewStatusFilter !== 'ALL' && activeReviewStore.total > 0 && (
                              <button
                                type="button"
                                onClick={() => setReviewStatusFilter('ALL')}
                                style={{color: uiTheme.textOnLight}}
                                className="text-xs font-semibold cursor-pointer hover:underline"
                              >
                                Ver todas las fotos de esta tienda
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="ios-grouped-card overflow-hidden divide-y divide-black/[0.06]">
                            {activeReviewStorePhotos.map((ph, idx) => {
                              const busy = reviewBusyId === ph.id || approvingAllStoreBusy;
                              const isApproved = ph.estado === 'APROBADA';
                              return (
                                <div
                                  key={ph.id}
                                  className="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-black/[0.015] transition-colors"
                                >
                                  <div className="flex items-center gap-3 min-w-0 flex-1">
                                    {ph.thumbnailDataUrl ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setInspectPhoto(ph);
                                          setReturnNoteDraft(ph.observacionAdmin || '');
                                        }}
                                        className="w-16 h-16 rounded-[12px] overflow-hidden bg-slate-950 shrink-0 cursor-pointer ring-1 ring-black/10 hover:opacity-90 transition-opacity"
                                        title="Ampliar foto"
                                      >
                                        <img
                                          src={ph.thumbnailDataUrl}
                                          alt={ph.ranura}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      </button>
                                    ) : (
                                      <div className="w-16 h-16 rounded-[12px] bg-slate-100 border border-slate-200/80 flex items-center justify-center text-[10px] font-semibold text-slate-400 text-center px-1 shrink-0">
                                        No aplica
                                      </div>
                                    )}

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-[11px] font-mono-tabular font-semibold text-slate-400">
                                          {String(idx + 1).padStart(2, '0')}
                                        </span>
                                        <p className="text-[14px] font-semibold text-slate-900 truncate">
                                          {ph.ranura}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-2 flex-wrap">
                                        {renderStatusLabel(ph.estado)}
                                        <span className="text-[11px] text-slate-400 font-mono-tabular">
                                          {ph.authorName} ·{' '}
                                          {new Date(ph.fechaSubidaIso).toLocaleDateString('es-CO')}
                                        </span>
                                      </div>
                                      {ph.observacionAdmin && (
                                        <p className="text-[11px] text-rose-700 bg-rose-50 rounded-lg px-2 py-1 leading-snug">
                                          Obs: {ph.observacionAdmin}
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 sm:shrink-0 pl-[76px] sm:pl-0">
                                    <button
                                      type="button"
                                      disabled={busy || isApproved}
                                      onClick={() => handleReviewPhoto(ph, 'APROBADA', '')}
                                      className={`flex-1 sm:flex-none min-h-[36px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                                        isApproved
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 cursor-default'
                                          : 'bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                      <span>{isApproved ? 'Aprobada' : 'Aprobar'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setInspectPhoto(ph);
                                        setReturnNoteDraft(ph.observacionAdmin || '');
                                      }}
                                      className="flex-1 sm:flex-none min-h-[36px] px-3.5 rounded-full border border-black/[0.08] bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-40 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                                    >
                                      Devolver
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* ADMIN TAB 3: CLOSING PPTX, ZIP & GOOGLE DRIVE BACKUP */}
            {adminTab === 'export' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div className="ios-grouped-card p-5 space-y-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Presentación de Cierre y Respaldo en Drive
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Genera el PowerPoint mensual con todas las tiendas y respalda fotos y
                        presentación directamente en tu Google Drive.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Título de la portada
                        </label>
                        <input
                          type="text"
                          value={coverTitleDraft}
                          onChange={(e) => setCoverTitleDraft(e.target.value)}
                          className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm focus:outline-none focus:border-slate-900"
                        />
                      </div>

                      <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={onlyApprovedExport}
                          onChange={(e) => setOnlyApprovedExport(e.target.checked)}
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>Incluir solo fotos aprobadas ({stats.approved})</span>
                      </label>
                    </div>

                    <div className="space-y-2.5 pt-2">
                      <button
                        type="button"
                        disabled={exportBusy}
                        onClick={() => handleDownloadPptx(true)}
                        style={{background: uiTheme.activeBg}}
                        className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
                      >
                        <CloudUpload className="w-4 h-4" />
                        <span>Emitir PowerPoint y guardar en Google Drive</span>
                      </button>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={exportBusy}
                          onClick={() => handleDownloadPptx(false)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          <Presentation className="w-4 h-4" />
                          <span>Solo descargar .PPTX</span>
                        </button>

                        <button
                          type="button"
                          disabled={exportBusy}
                          onClick={handleDownloadPhotosZip}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          <FileArchive className="w-4 h-4" />
                          <span>Descargar fotos (.ZIP)</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={requestDriveBackupAllPeriodPhotos}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        <CloudUpload className="w-4 h-4" />
                        <span>
                          Respaldar fotos pendientes en Drive ({stats.backedUp}/{stats.total} en
                          Drive)
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Emission Audit History */}
                  <div className="ios-grouped-card p-5 space-y-4">
                    <h2 className="text-base font-bold text-slate-900">
                      Historial de Cierres Emitidos ({emissions.length})
                    </h2>
                    {emissions.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Cuando emitas una presentación mensual a Google Drive aparecerá aquí con su
                        enlace directo.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {emissions.map((em) => (
                          <div
                            key={em.id}
                            className="py-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {formatAlbumPeriodoEs(em.periodo)} · {em.totalDiapositivas} slides
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {em.nombreArchivo} · {em.emitidaPorNombre}
                              </p>
                            </div>
                            {em.driveUrl && (
                              <a
                                href={em.driveUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Drive</span>
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Closing / Download notes cleanly at the bottom */}
                <div className="ios-grouped-card p-4 text-xs text-slate-500 space-y-1">
                  <p className="font-bold text-slate-700">Notas de descarga y respaldo</p>
                  <p>
                    Las presentaciones PowerPoint (.pptx) y las fotos se organizan automáticamente
                    en tu Google Drive dentro de{' '}
                    <span className="font-mono-tabular text-slate-700">
                      GeoCam / Álbum de Fotos - {periodo}
                    </span>
                    .
                  </p>
                </div>
              </div>
            )}

            {/* ADMIN TAB 4: GENERAR PLANTILLAS (EXCEL GENERATOR + EDITABLE SLOTS + BOTTOM INSTRUCTIONS) */}
            {adminTab === 'templates' && (
              <div className="space-y-5">
                {/* Section 1: Excel Store Template Generator & Bulk Importer */}
                <div className="ios-grouped-card p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <FileSpreadsheet className="w-5 h-5" style={{color: uiTheme.primary}} />
                        <span>Generar Plantilla Excel de Tiendas</span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Genera la plantilla lista para Popsy, Juan Valdez y Popsy + Cookie Jaar,
                        exporta tu directorio actual o sube un Excel para actualizar hasta 150
                        puntos.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <button
                      type="button"
                      onClick={() => excelInputRef.current?.click()}
                      style={{background: uiTheme.activeBg}}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-white text-xs font-bold cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Subir Excel lleno (.xlsx)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadTemplateAction(false)}
                      style={{
                        borderColor: uiTheme.softBorder,
                        backgroundColor: uiTheme.softBg,
                        color: uiTheme.textOnLight,
                      }}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar plantilla vacía</span>
                    </button>

                    <button
                      type="button"
                      disabled={pdvs.length === 0}
                      onClick={() => handleDownloadTemplateAction(true)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Exportar mis {pdvs.length} tiendas</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveTemplateToDrive(pdvs.length > 0)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>Guardar plantilla en Drive</span>
                    </button>
                  </div>

                  {pdvs.length === 0 && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        ¿Quieres arrancar rápido con los 12 puntos de referencia de Costa Sur?
                      </p>
                      <button
                        type="button"
                        disabled={seedingCostaSur}
                        onClick={() => handleSeedCostaSur(false)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                        <span>{seedingCostaSur ? 'Cargando...' : 'Cargar base Costa Sur'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Section 2: Editable Photo Slots Template */}
                <div className="ios-grouped-card p-5 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Plantilla de Ranuras de Fotos ({slotsDraft.length}/20)
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Personaliza qué fotos debe tomar cada tienda cada mes. Los cambios se
                        aplican al instante para todo tu equipo.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingSlots}
                      onClick={handleSaveSlotsConfig}
                      style={{background: uiTheme.activeBg}}
                      className="min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {savingSlots ? 'Guardando...' : 'Guardar ranuras'}
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {slotsDraft.map((slot, idx) => (
                      <div
                        key={slot.id}
                        className="py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex-1 min-w-[200px] space-y-1.5">
                          <input
                            type="text"
                            value={slot.ranura}
                            onChange={(e) =>
                              setSlotsDraft((prev) =>
                                prev.map((s, i) =>
                                  i === idx
                                    ? {...s, ranura: e.target.value, shortLabel: e.target.value}
                                    : s,
                                ),
                              )
                            }
                            className="w-full h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-slate-900"
                          />
                          <input
                            type="text"
                            value={slot.hint}
                            onChange={(e) =>
                              setSlotsDraft((prev) =>
                                prev.map((s, i) => (i === idx ? {...s, hint: e.target.value} : s)),
                              )
                            }
                            placeholder="Indicación breve para el líder de punto..."
                            className="w-full h-8 rounded-lg border border-slate-200 px-3 text-xs text-slate-600 focus:outline-none focus:border-slate-900"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.required}
                              onChange={(e) =>
                                setSlotsDraft((prev) =>
                                  prev.map((s, i) =>
                                    i === idx ? {...s, required: e.target.checked} : s,
                                  ),
                                )
                              }
                              className="w-4 h-4 accent-teal-700"
                            />
                            <span>Obligatoria</span>
                          </label>

                          <button
                            type="button"
                            onClick={() => handleMoveSlot(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Subir ranura"
                            className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveSlot(idx, 1)}
                            disabled={idx === slotsDraft.length - 1}
                            aria-label="Bajar ranura"
                            className="w-8 h-8 rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={slotsDraft.length <= 1}
                            onClick={() =>
                              setSlotsDraft((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Quitar ranura"
                            className="w-8 h-8 rounded-lg border border-red-200 bg-red-50 flex items-center justify-center text-red-700 disabled:opacity-30 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add new slot */}
                  <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-4">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Nueva ranura
                      </label>
                      <input
                        type="text"
                        value={newSlotName}
                        onChange={(e) => setNewSlotName(e.target.value)}
                        placeholder="Ej. Vitrina principal iluminada"
                        className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Indicación
                      </label>
                      <input
                        type="text"
                        value={newSlotHint}
                        onChange={(e) => setNewSlotHint(e.target.value)}
                        placeholder="Descripción opcional..."
                        className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-3 flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newSlotRequired}
                          onChange={(e) => setNewSlotRequired(e.target.checked)}
                          className="w-4 h-4 accent-teal-700"
                        />
                        <span>Oblig.</span>
                      </label>
                      <button
                        type="button"
                        onClick={handleAddCustomSlot}
                        className="flex-1 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                      >
                        + Agregar
                      </button>
                    </div>
                  </div>
                </div>

                {/* Section 3 (AT THE VERY BOTTOM): Download & Filling Instructions */}
                <div className="ios-grouped-card p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Instrucciones de descarga y llenado de la plantilla Excel
                    </h3>
                    <a
                      href="/Plantilla_Tiendas_GeoCam.xlsx"
                      download="Plantilla_Tiendas_GeoCam.xlsx"
                      onClick={() => onNotify('Descargando Plantilla_Tiendas_GeoCam.xlsx...')}
                      className="inline-flex items-center gap-1 text-xs font-semibold underline"
                      style={{color: uiTheme.primary}}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Descarga directa (.xlsx)</span>
                    </a>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 leading-relaxed">
                    <li>
                      Descarga la plantilla y llena una fila por punto de venta en la hoja{' '}
                      <strong>Tiendas</strong>.
                    </li>
                    <li>
                      En la columna <strong>Marca</strong> usa{' '}
                      <span className="font-mono-tabular text-slate-800">POPSY</span>,{' '}
                      <span className="font-mono-tabular text-slate-800">JUAN_VALDEZ</span> o{' '}
                      <span className="font-mono-tabular text-slate-800">POPSY_COOKIE_JAAR</span>{' '}
                      (Popsy + Cookie Jaar es una sola unidad de negocio).
                    </li>
                    <li>
                      Asigna uno o varios <strong>Correo_Lider</strong> de Google separados por coma
                      para que cada encargado vea únicamente su tienda asignada. El campo{' '}
                      <strong>PIN_Opcional</strong> puede quedar en blanco para acceso directo.
                    </li>
                    <li>
                      Opcionalmente agrega <strong>Latitud</strong> y <strong>Longitud</strong>{' '}
                      para que la cámara apunte al punto de venta más cercano de forma automática.
                    </li>
                  </ol>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Local Mode Gentle Sync Prompt — Placed cleanly at the bottom so stores & photos lead */}
        {!isCloudTeam && (
          <div className="ios-grouped-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-800">
                Guardado local en este dispositivo
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Inicia sesión con Google si deseas sincronizar tus tiendas en la nube con tu equipo
                y respaldar en Google Drive.
              </p>
            </div>
            {onSignInGoogle && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer whitespace-nowrap"
              >
                Conectar con Google
              </button>
            )}
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* MODAL: CREATE / EDIT STORE (PDV)                                      */}
      {/* ===================================================================== */}
      {pdvModalOpen && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">
                {editingPdv ? 'Editar Punto de Venta' : 'Nuevo Punto de Venta'}
              </h3>
              <button
                type="button"
                onClick={() => setPdvModalOpen(false)}
                className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Unidad de negocio
                </label>
                <div className="ios-segmented-light grid grid-cols-3 gap-1">
                  {SELECTABLE_ALBUM_MARCAS.map((m) => {
                    const meta = getAlbumBrandMeta(m);
                    const active = pdvFormMarca === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPdvFormMarca(m)}
                        style={
                          active
                            ? {backgroundColor: meta.colorHex, color: '#ffffff'}
                            : undefined
                        }
                        className={`min-h-[38px] px-2 rounded-[10px] text-xs font-semibold cursor-pointer leading-tight ${
                          active
                            ? 'shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Código</label>
                  <input
                    type="text"
                    value={pdvFormCode}
                    onChange={(e) => setPdvFormCode(e.target.value.toUpperCase())}
                    placeholder={
                      pdvFormMarca === 'JUAN_VALDEZ'
                        ? 'JV-01'
                        : pdvFormMarca === 'POPSY_KOKORIKO'
                        ? 'PCJ-01'
                        : 'PY-01'
                    }
                    className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm font-mono-tabular focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Nombre de la tienda *
                  </label>
                  <input
                    type="text"
                    value={pdvFormName}
                    onChange={(e) => setPdvFormName(e.target.value)}
                    placeholder="Ej. Popsy Alamedas del Sinú"
                    className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ciudad</label>
                  <input
                    type="text"
                    value={pdvFormCity}
                    onChange={(e) => setPdvFormCity(e.target.value)}
                    placeholder="Ej. Montería"
                    className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dirección completa
                  </label>
                  <input
                    type="text"
                    value={pdvFormAddress}
                    onChange={(e) => setPdvFormAddress(e.target.value)}
                    placeholder="Ej. Carrera 4W #32-18"
                    className="w-full h-11 rounded-xl border border-slate-200 px-3 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              {/* GPS capture for Camera automatic nearest PDV detection */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" style={{color: uiTheme.primary}} />
                    <span>Ubicación para detección en cámara</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {typeof pdvFormLat === 'number' && typeof pdvFormLng === 'number'
                      ? 'Ubicación GPS vinculada: la cámara apuntará a esta tienda al estar cerca.'
                      : 'Toca el botón cuando estés en la tienda para vincular su ubicación.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCaptureCurrentGpsForPdv}
                  style={{
                    borderColor: uiTheme.softBorder,
                    backgroundColor: uiTheme.softBg,
                    color: uiTheme.textOnLight,
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer shrink-0"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>
                    {typeof pdvFormLat === 'number' ? 'Actualizar GPS' : 'Usar mi GPS actual'}
                  </span>
                </button>
              </div>

              {/* Assign Multiple Store Leaders / Encargados from Active Team or Google Email (Admin only) */}
              {isSupervisorOrAbove && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-bold text-slate-800">
                      Líderes o encargados asignados ({pdvFormLeaders.length})
                    </label>
                    {activeTeam && (
                      <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[180px]">
                        Equipo: {activeTeam.name}
                      </span>
                    )}
                  </div>

                  {/* Assigned leaders list */}
                  {pdvFormLeaders.length > 0 ? (
                    <div className="space-y-1.5">
                      {pdvFormLeaders.map((leader) => (
                        <div
                          key={leader.email || leader.uid}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {leader.name || leader.email}
                            </p>
                            {leader.email && leader.name !== leader.email && (
                              <p className="text-[11px] text-slate-500 truncate">{leader.email}</p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveLeaderFromForm(leader)}
                            aria-label="Quitar encargado"
                            className="w-7 h-7 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Aún no hay encargados asignados a este punto de venta.
                    </p>
                  )}

                  {/* Add from active team members */}
                  {members.length > 0 && (
                    <IosSelect
                      value=""
                      searchable={members.length > 5}
                      menuTitle="Integrantes del equipo activo"
                      placeholder="+ Agregar integrante del equipo activo..."
                      options={members
                        .filter(
                          (m) =>
                            !pdvFormLeaders.some(
                              (l) =>
                                l.uid === m.uid ||
                                (m.email &&
                                  l.email &&
                                  l.email.toLowerCase() === m.email.toLowerCase()),
                            ),
                        )
                        .map((m) => ({
                          value: m.uid,
                          label: m.displayName,
                          subtitle: m.email || undefined,
                        }))}
                      onChange={(uid) => {
                        if (uid) handleAddMemberLeaderToForm(uid);
                      }}
                      className="w-full"
                    />
                  )}

                  {/* Or add another Google email directly */}
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        value={pdvFormEmailInput}
                        onChange={(e) => setPdvFormEmailInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddManualEmailLeaderToForm();
                          }
                        }}
                        placeholder="Agregar otro correo Google..."
                        className="w-full h-10 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleAddManualEmailLeaderToForm}
                      style={{
                        borderColor: uiTheme.softBorder,
                        backgroundColor: uiTheme.softBg,
                        color: uiTheme.textOnLight,
                      }}
                      className="h-10 px-3 rounded-xl border text-xs font-bold shrink-0 cursor-pointer"
                    >
                      + Agregar
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Todos los líderes y encargados agregados aquí podrán ingresar y subir fotos
                    únicamente a esta tienda (según el equipo activo).
                  </p>
                </div>
              )}

              {/* Optional PIN */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    PIN opcional (4-6 dígitos)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pdvFormPin}
                    onChange={(e) => {
                      setPdvFormPin(e.target.value);
                      setPdvFormClearPin(false);
                    }}
                    placeholder={editingPdv?.hasPin ? 'Dejar vacío para conservar PIN' : 'Sin clave'}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm font-mono-tabular focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700">Tiene parque infantil</span>
                    <IosSwitch
                      checked={pdvFormParque}
                      onChange={setPdvFormParque}
                      ariaLabel="Tiene parque infantil"
                    />
                  </div>
                  {editingPdv?.hasPin && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#FF3B30]">
                        Quitar PIN (acceso directo)
                      </span>
                      <IosSwitch
                        checked={pdvFormClearPin}
                        onChange={(checked) => {
                          setPdvFormClearPin(checked);
                          if (checked) setPdvFormPin('');
                        }}
                        ariaLabel="Quitar PIN"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPdvModalOpen(false)}
                className="flex-1 min-h-[44px] rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingPdv || !pdvFormName.trim()}
                onClick={handleSavePdvForm}
                className="flex-1 min-h-[44px] rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingPdv ? 'Guardando...' : 'Guardar tienda'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: EXCEL IMPORT PREVIEW                                           */}
      {/* ===================================================================== */}
      {excelPreviewRows && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-3xl w-full max-h-[88dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between">
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">
                  Vista previa de importación ({excelPreviewRows.length} tiendas)
                </h3>
                <p className="text-xs text-slate-500">
                  Verifica marcas, códigos y correos antes de guardarlas en tu equipo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExcelPreviewRows(null)}
                className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 px-2">Marca</th>
                    <th className="py-2 px-2">Código</th>
                    <th className="py-2 px-2">Nombre PDV</th>
                    <th className="py-2 px-2">Ciudad</th>
                    <th className="py-2 px-2">Correo Líder</th>
                    <th className="py-2 px-2">PIN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {excelPreviewRows.map((r, idx) => (
                    <tr key={`${r.codigoPdv}_${idx}`}>
                      <td
                        className="py-2 px-2 font-bold whitespace-nowrap"
                        style={{color: getAlbumBrandMeta(r.marca).textHex}}
                      >
                        {getAlbumBrandMeta(r.marca).label}
                      </td>
                      <td className="py-2 px-2 font-mono-tabular">{r.codigoPdv}</td>
                      <td className="py-2 px-2 font-semibold text-slate-900">{r.nombrePdv}</td>
                      <td className="py-2 px-2 text-slate-600">{r.ciudad || '--'}</td>
                      <td className="py-2 px-2 font-mono-tabular text-slate-600">
                        {r.assignedEmails && r.assignedEmails.length > 0
                          ? r.assignedEmails.join(', ')
                          : r.assignedEmail || 'Sin asignar'}
                      </td>
                      <td className="py-2 px-2 text-slate-600">
                        {r.rawPin ? 'Con PIN' : 'Libre'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-4 border-t border-black/[0.06] flex gap-2 justify-end">
              <button
                type="button"
                disabled={importingExcel}
                onClick={() => setExcelPreviewRows(null)}
                className="min-h-[40px] px-4 rounded-full ios-bar-btn-light text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={importingExcel}
                onClick={handleConfirmExcelImport}
                className="min-h-[40px] px-5 rounded-full gc-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {importingExcel
                  ? 'Importando...'
                  : `Importar ${excelPreviewRows.length} tiendas`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: REVIEW PHOTO BEFORE SAVING (ROTATE / BRIGHTNESS / NOTE)        */}
      {/* ===================================================================== */}
      {reviewDraft && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-lg w-full max-h-[92dvh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500 truncate">
                  {reviewDraft.pdv.nombrePdv}
                </p>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight truncate">
                  {reviewDraft.ranura}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReviewDraft(null)}
                className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl overflow-hidden bg-slate-950 flex items-center justify-center max-h-72">
              <img
                src={reviewDraft.sourceDataUrl}
                alt="Vista previa"
                referrerPolicy="no-referrer"
                style={{
                  transform: `rotate(${reviewDraft.rotationDeg}deg)`,
                  filter: reviewDraft.boostBrightness
                    ? 'brightness(1.16) contrast(1.06)'
                    : undefined,
                }}
                className="max-h-72 object-contain transition-transform"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setReviewDraft((prev) =>
                    prev ? {...prev, rotationDeg: (prev.rotationDeg + 90) % 360} : null,
                  )
                }
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Girar 90°</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setReviewDraft((prev) =>
                    prev ? {...prev, boostBrightness: !prev.boostBrightness} : null,
                  )
                }
                className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                  reviewDraft.boostBrightness
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SunMedium className="w-3.5 h-3.5" />
                <span>{reviewDraft.boostBrightness ? 'Brillo noche ON' : 'Aclarar noche'}</span>
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nota o comentario (opcional)
              </label>
              <input
                type="text"
                value={reviewDraft.observacion}
                onChange={(e) =>
                  setReviewDraft((prev) =>
                    prev ? {...prev, observacion: e.target.value} : null,
                  )
                }
                placeholder="Ej. Aviso recién limpiado e iluminado..."
                className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs focus:outline-none focus:border-slate-900"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={savingPhoto}
                onClick={() => setReviewDraft(null)}
                className="flex-1 min-h-[44px] rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingPhoto}
                onClick={handleSaveDraftPhoto}
                className="flex-1 min-h-[44px] rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingPhoto ? 'Guardando...' : 'Guardar evidencia'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: INSPECT PHOTO + ADMIN APPROVE / RETURN                         */}
      {/* ===================================================================== */}
      {inspectPhoto && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-xl w-full max-h-[92dvh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">
                  {inspectPhoto.nombrePdv} · {inspectPhoto.ranura}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  {renderStatusLabel(inspectPhoto.estado)}
                  {inspectPhoto.codigoVerificacion && (
                    <span className="text-xs font-mono-tabular text-slate-500">
                      · {inspectPhoto.codigoVerificacion}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectPhoto(null)}
                className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectPhoto.thumbnailDataUrl && (
              <div className="rounded-xl overflow-hidden bg-slate-950">
                <img
                  src={inspectPhoto.thumbnailDataUrl}
                  alt={inspectPhoto.ranura}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[52dvh] object-contain"
                />
              </div>
            )}

            <div className="text-xs text-slate-600 space-y-1">
              <p>
                <strong>Subida por:</strong> {inspectPhoto.authorName} ·{' '}
                {new Date(inspectPhoto.fechaSubidaIso).toLocaleString('es-CO')}
              </p>
              {inspectPhoto.gps && (
                <p className="font-mono-tabular">
                  <strong>GPS:</strong> {inspectPhoto.gps}
                  {inspectPhoto.plusCode ? ` · ${inspectPhoto.plusCode}` : ''}
                </p>
              )}
              {inspectPhoto.observacion && (
                <p>
                  <strong>Nota líder:</strong> {inspectPhoto.observacion}
                </p>
              )}
            </div>

            {isSupervisorOrAbove && (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <input
                  type="text"
                  value={returnNoteDraft}
                  onChange={(e) => setReturnNoteDraft(e.target.value)}
                  placeholder="Motivo si vas a devolver la foto (ej. Foto borrosa o de día)..."
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-xs focus:outline-none focus:border-slate-900"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleReviewPhoto(inspectPhoto, 'APROBADA', '')}
                    className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span>Aprobar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleReviewPhoto(
                        inspectPhoto,
                        'DEVUELTA',
                        returnNoteDraft.trim() || 'Por favor repetir la toma.',
                      )
                    }
                    className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Devolver</span>
                  </button>
                  {!inspectPhoto.driveUrl ? (
                    <button
                      type="button"
                      onClick={() => requestDriveBackupSinglePhoto(inspectPhoto)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <CloudUpload className="w-4 h-4" />
                      <span>Drive</span>
                    </button>
                  ) : (
                    <a
                      href={inspectPhoto.driveUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Ver en Drive</span>
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: OPTIONAL PIN CONFIG (FOR STORE LEADER OR ADMIN)                */}
      {/* ===================================================================== */}
      {pinConfigModalPdv && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 text-white"
                style={{background: uiTheme.activeBg}}
              >
                <KeyRound className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-slate-900 truncate">
                  PIN opcional · {pinConfigModalPdv.nombrePdv}
                </h3>
                <p className="text-xs text-slate-500">
                  {pinConfigModalPdv.hasPin
                    ? 'PIN activo actualmente.'
                    : 'Sin PIN (acceso directo con tu correo).'}
                </p>
              </div>
            </div>

            <input
              type="password"
              inputMode="numeric"
              value={newPinDraft}
              onChange={(e) => setNewPinDraft(e.target.value)}
              placeholder="Nuevo PIN (4 a 6 dígitos)"
              className="w-full h-11 ios-input px-3.5 text-center font-mono-tabular tracking-[0.3em]"
            />

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={savingPin || newPinDraft.trim().length < 4}
                onClick={() => handleSaveOptionalPin(false)}
                className="w-full min-h-[42px] rounded-full gc-btn-primary text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                {savingPin ? 'Guardando...' : 'Guardar PIN opcional'}
              </button>
              {pinConfigModalPdv.hasPin && (
                <button
                  type="button"
                  disabled={savingPin}
                  onClick={() => handleSaveOptionalPin(true)}
                  className="w-full min-h-[40px] rounded-full bg-[#FF3B30]/[0.1] hover:bg-[#FF3B30]/[0.16] text-[#FF3B30] text-xs font-semibold cursor-pointer"
                >
                  Quitar PIN (dejar libre con mi correo)
                </button>
              )}
              <button
                type="button"
                onClick={() => setPinConfigModalPdv(null)}
                className="w-full min-h-[40px] rounded-full ios-bar-btn-light text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: MANDATORY GOOGLE DRIVE WRITE CONFIRMATION                      */}
      {/* ===================================================================== */}
      {driveConfirm && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 text-white"
                style={{background: uiTheme.activeBg}}
              >
                <CloudUpload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">{driveConfirm.title}</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Carpeta destino en tu Google Drive:{' '}
                  <strong>{driveConfirm.folderLabel}</strong>
                </p>
              </div>
            </div>

            <ul className="max-h-36 overflow-y-auto rounded-[14px] bg-[#F2F2F7] border border-black/[0.06] p-3 text-xs text-slate-700 space-y-1">
              {driveConfirm.itemsSummary.map((line, i) => (
                <li key={i} className="truncate">
                  • {line}
                </li>
              ))}
            </ul>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={driveBusy}
                onClick={() => setDriveConfirm(null)}
                className="flex-1 min-h-[44px] rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={executeConfirmedDriveAction}
                className="flex-1 min-h-[44px] rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {driveBusy ? 'Subiendo...' : 'Confirmar y subir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CENTERED DELETE CONFIRMATION MODALS                                   */}
      {/* ===================================================================== */}
      {deletePdvConfirm && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-sm w-full p-6 space-y-4 text-center">
            <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">¿Eliminar punto de venta?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Se eliminará <strong>{deletePdvConfirm.nombrePdv}</strong> ({deletePdvConfirm.codigoPdv}
              ) del directorio del equipo. Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletePdvConfirm(null)}
                className="flex-1 min-h-[42px] rounded-full ios-bar-btn-light text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePdv}
                className="flex-1 min-h-[42px] rounded-full bg-[#FF3B30] hover:bg-[#e03228] text-white text-xs font-semibold cursor-pointer"
              >
                Eliminar tienda
              </button>
            </div>
          </div>
        </div>
      )}

      {deletePhotoConfirm && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-sm w-full p-6 space-y-4 text-center">
            <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">¿Eliminar esta evidencia?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Se borrará la foto de <strong>{deletePhotoConfirm.ranura}</strong> (
              {deletePhotoConfirm.nombrePdv}).
            </p>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDeletePhotoConfirm(null)}
                className="flex-1 min-h-[42px] rounded-full ios-bar-btn-light text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDeletePhoto}
                className="flex-1 min-h-[42px] rounded-full bg-[#FF3B30] hover:bg-[#e03228] text-white text-xs font-semibold cursor-pointer"
              >
                Eliminar foto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
