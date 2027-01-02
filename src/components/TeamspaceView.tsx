import React, {useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  BookOpen,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderPlus,
  Grid,
  Info,
  KeyRound,
  Layers,
  Link2,
  Lock,
  Mail,
  Map as MapIcon,
  MoreVertical,
  Pencil,
  PlusCircle,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Store,
  Table2,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  AlbumPdvRecord,
  AttendanceLog,
  FieldCapture,
  KmlOverlayLayer,
  Project,
  TeamMember,
  TeamRole,
  Teamspace,
} from '../types/geocam';
import {exportExcelWorkbook, parseKmlText} from '../lib/exporters';
import {getLocalMedia} from '../lib/offlineDb';
import {
  resolveCaptureBlob,
  savePhotoToDeviceGallery,
  shareCapturesNatively,
} from '../lib/deviceMedia';
import {getPublicAppUrl} from '../lib/otaUpdater';
import {getUiTheme, pushGeoCamBackGuard, type UiThemePreset} from '../lib/uiTheme';
import {
  ALBUM_BRAND_META,
  assignAlbumPdvLeaderDoc,
  loadLocalNativeAlbumState,
  saveLocalNativeAlbumState,
  subscribeTeamAlbumPdvs,
} from '../lib/nativeAlbumEngine';

interface TeamspaceViewProps {
  uiThemePreset?: UiThemePreset;
  user?: User | null;
  activeTeam: Teamspace | null;
  members: TeamMember[];
  projects: Project[];
  captures: FieldCapture[];
  attendance: AttendanceLog[];
  currentUserId: string;
  currentUserEmail?: string;
  checklistsCount?: number;
  kmlLayers: KmlOverlayLayer[];
  onAddKmlLayer: (layer: KmlOverlayLayer) => void;
  onToggleKmlLayer: (layerId: string) => void;
  onRemoveKmlLayer: (layerId: string) => void;
  onCreateProject: (input: {
    name: string;
    codePrefix: string;
    clientName: string;
    cameraOnlyStrict: boolean;
    webhookUrl: string;
  }) => Promise<void>;
  onUpdateProject: (
    projectId: string,
    updates: Partial<Pick<Project, 'cameraOnlyStrict' | 'webhookUrl' | 'status'>>,
  ) => Promise<void>;
  onToggleTeamStrict: (strict: boolean) => Promise<void>;
  onRenameTeam: (name: string, companyName: string) => Promise<void>;
  onCreateTeam: (name: string, companyName: string) => Promise<void>;
  onJoinTeam: (code: string) => Promise<boolean>;
  onUpdateMemberRole: (memberId: string, role: TeamRole) => Promise<void>;
  onAnnotateCapture: (capture: FieldCapture, imageUrl: string) => void;
  onVerifyCapture: (capture: FieldCapture) => void;
  onUploadCaptureToDrive: (capture: FieldCapture) => void;
  onUpdateCaptureNotes: (captureId: string, notes: string) => Promise<void>;
  onDeleteCapture: (captureId: string) => Promise<void>;
  onCopyVerifyLink: (photoCode: string) => void;
  onOpenCamera: () => void;
  onOpenChecklists?: () => void;
  onOpenPhotoAlbum?: (pdvId?: string) => void;
  onNotify: (msg: string) => void;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const DEFAULT_CENTER = {lat: 4.6533, lng: -74.0836};

interface GmpOverlayHandle {
  setMap: (map: unknown) => void;
}

interface GmpMapsRuntime {
  LatLngBounds: new () => {extend: (pt: {lat: number; lng: number}) => void};
  Polyline: new (opts: Record<string, unknown>) => GmpOverlayHandle;
  Polygon: new (opts: Record<string, unknown>) => GmpOverlayHandle;
}

// Imperative KML Polylines & Polygons renderer using useRef (zero state mutation loops)
const KmlVectorOverlays: React.FC<{layers: KmlOverlayLayer[]}> = ({layers}) => {
  const map = useMap();
  const overlaysRef = useRef<GmpOverlayHandle[]>([]);

  useEffect(() => {
    // Cleanup previous vectors
    overlaysRef.current.forEach((ov) => ov.setMap(null));
    overlaysRef.current = [];

    const gmaps = (window as unknown as {google?: {maps?: GmpMapsRuntime}}).google?.maps;
    if (!map || !gmaps) return;

    const bounds = new gmaps.LatLngBounds();
    let hasPoints = false;

    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const line of layer.lines) {
        const poly = new gmaps.Polyline({
          path: line.path,
          strokeColor: layer.color,
          strokeOpacity: 0.9,
          strokeWeight: 3,
          map,
        });
        overlaysRef.current.push(poly);
        line.path.forEach((pt) => {
          bounds.extend(pt);
          hasPoints = true;
        });
      }
      for (const p of layer.polygons) {
        const polygon = new gmaps.Polygon({
          paths: p.paths,
          strokeColor: layer.color,
          strokeOpacity: 0.9,
          strokeWeight: 2,
          fillColor: layer.color,
          fillOpacity: 0.2,
          map,
        });
        overlaysRef.current.push(polygon);
        p.paths.forEach((pt) => {
          bounds.extend(pt);
          hasPoints = true;
        });
      }
    }

    if (hasPoints) {
      (map as unknown as {fitBounds?: (b: unknown, pad?: number) => void}).fitBounds?.(bounds, 48);
    }

    return () => {
      overlaysRef.current.forEach((ov) => ov.setMap(null));
      overlaysRef.current = [];
    };
  }, [map, layers]);

  return null;
};

export const TeamspaceView: React.FC<TeamspaceViewProps> = ({
  uiThemePreset,
  user = null,
  activeTeam,
  members,
  projects,
  captures,
  attendance,
  currentUserId,
  currentUserEmail = '',
  checklistsCount = 0,
  kmlLayers,
  onAddKmlLayer,
  onToggleKmlLayer,
  onRemoveKmlLayer,
  onCreateProject,
  onUpdateProject,
  onToggleTeamStrict,
  onRenameTeam,
  onCreateTeam,
  onJoinTeam,
  onUpdateMemberRole,
  onAnnotateCapture,
  onVerifyCapture,
  onUploadCaptureToDrive,
  onUpdateCaptureNotes,
  onDeleteCapture,
  onCopyVerifyLink,
  onOpenCamera,
  onOpenChecklists,
  onOpenPhotoAlbum,
  onNotify,
}) => {
  const uiTheme = getUiTheme(uiThemePreset);
  const [tab, setTab] = useState<'gallery' | 'map' | 'sheet' | 'team'>('gallery');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);
  const [aiReason, setAiReason] = useState('');
  const [aiSearching, setAiSearching] = useState(false);

  const [inspectedCapture, setInspectedCapture] = useState<FieldCapture | null>(null);
  const [inspectedFullUrl, setInspectedFullUrl] = useState<string>('');
  const [notesDraft, setNotesDraft] = useState('');
  const [activeMarker, setActiveMarker] = useState<FieldCapture | null>(null);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [infoSheetOpen, setInfoSheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Gallery multi-select, search drawer & long-press state
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sharingBusy, setSharingBusy] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{x: number; y: number} | null>(null);
  const longPressTriggeredRef = useRef(false);

  // Lightbox horizontal swipe navigation state
  const swipeStartRef = useRef<{x: number; y: number; time: number} | null>(null);
  const swipeLockedAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const swipeLastDxRef = useRef(0);
  const didSwipeRef = useRef(false);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [swipeDragging, setSwipeDragging] = useState(false);

  // New project form
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [projName, setProjName] = useState('');
  const [projCode, setProjCode] = useState('');
  const [projClient, setProjClient] = useState('');
  const [projWebhook, setProjWebhook] = useState('');
  const [projStrict, setProjStrict] = useState(false);
  const [creatingProj, setCreatingProj] = useState(false);

  // Team rename / create / join state
  const [editingTeam, setEditingTeam] = useState(false);
  const [teamNameDraft, setTeamNameDraft] = useState('');
  const [teamCompanyDraft, setTeamCompanyDraft] = useState('');
  const [savingTeamName, setSavingTeamName] = useState(false);
  const [teamModal, setTeamModal] = useState<'none' | 'create' | 'join'>('none');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamCompany, setNewTeamCompany] = useState('');
  const [joinCodeDraft, setJoinCodeDraft] = useState('');
  const [teamModalBusy, setTeamModalBusy] = useState(false);
  const [teamModalError, setTeamModalError] = useState('');

  // Unified Team PDV Store Assignments (live sync with Photo Album)
  const [albumPdvs, setAlbumPdvs] = useState<AlbumPdvRecord[]>([]);
  const [assigningPdvId, setAssigningPdvId] = useState<string | null>(null);
  const [storeSearchQuery, setStoreSearchQuery] = useState('');

  const kmlInputRef = useRef<HTMLInputElement>(null);

  const currentMember = members.find((m) => m.uid === currentUserId);
  const isAdmin =
    currentMember?.role === 'owner' ||
    currentMember?.role === 'admin' ||
    activeTeam?.ownerId === currentUserId ||
    currentUserEmail.trim().toLowerCase() === 'faver1393@gmail.com';
  const isCloudTeam = Boolean(user && activeTeam && activeTeam.id !== 'local_team');
  const teamLeaderMember = useMemo(
    () =>
      members.find((m) => m.uid === activeTeam?.ownerId) ||
      members.find((m) => m.role === 'owner') ||
      members.find((m) => m.role === 'admin') ||
      null,
    [members, activeTeam?.ownerId],
  );

  // Subscribe to team's Photo Album PDVs so Equipo shows exact stores per leader in real time
  useEffect(() => {
    if (!activeTeam) {
      setAlbumPdvs([]);
      return;
    }
    if (!isCloudTeam || !user) {
      const localState = loadLocalNativeAlbumState();
      setAlbumPdvs(localState.pdvs || []);
      return;
    }
    const unsub = subscribeTeamAlbumPdvs(
      activeTeam.id,
      user,
      isAdmin || currentMember?.role === 'supervisor',
      (list) => setAlbumPdvs(list),
      () => {
        // Silent fallback if team has no PDVs yet
      },
    );
    return () => unsub();
  }, [
    activeTeam,
    user,
    isCloudTeam,
    isAdmin,
    currentMember?.role,
  ]);

  const handleAssignStoreLeader = async (pdv: AlbumPdvRecord, targetMemberUid: string) => {
    if (!activeTeam || !isAdmin) return;
    const member = members.find((m) => m.uid === targetMemberUid) || null;
    const nextEmail = member?.email?.trim().toLowerCase() || '';
    const nextName = member?.displayName || '';
    setAssigningPdvId(pdv.id);
    try {
      if (isCloudTeam) {
        await assignAlbumPdvLeaderDoc(activeTeam.id, pdv.id, {
          assignedUserId: member?.uid || '',
          assignedEmail: nextEmail,
          assignedName: nextName,
        });
      } else {
        const localState = loadLocalNativeAlbumState();
        const updatedPdvs = localState.pdvs.map((item) =>
          item.id === pdv.id
            ? {
                ...item,
                assignedUserId: member?.uid || '',
                assignedEmail: nextEmail,
                assignedName: nextName,
                updatedAt: new Date().toISOString(),
              }
            : item,
        );
        saveLocalNativeAlbumState({...localState, pdvs: updatedPdvs});
        setAlbumPdvs(updatedPdvs);
      }
      onNotify(
        member
          ? `"${pdv.nombrePdv}" asignado a ${member.displayName}.`
          : `Se quitó la asignación de "${pdv.nombrePdv}".`,
      );
    } catch (err) {
      console.error(err);
      onNotify('No se pudo actualizar la asignación de la tienda.');
    } finally {
      setAssigningPdvId(null);
    }
  };

  const getStoresForMember = (member: TeamMember): AlbumPdvRecord[] => {
    const emailLower = (member.email || '').trim().toLowerCase();
    return albumPdvs.filter(
      (p) =>
        (p.assignedUserId && p.assignedUserId === member.uid) ||
        (emailLower && p.assignedEmail && p.assignedEmail.toLowerCase() === emailLower),
    );
  };

  const filteredDistrictStores = useMemo(() => {
    const q = storeSearchQuery.trim().toLowerCase();
    if (!q) return albumPdvs;
    return albumPdvs.filter((p) => {
      const hay = `${p.nombrePdv} ${p.codigoPdv} ${p.ciudad} ${p.marca} ${p.assignedName || ''} ${p.assignedEmail || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [albumPdvs, storeSearchQuery]);

  // Load high-res local media when inspecting a capture
  useEffect(() => {
    let revokeUrl = '';
    setConfirmDeleteOpen(false);
    if (!inspectedCapture) {
      setInspectedFullUrl('');
      setShareSheetOpen(false);
      setInfoSheetOpen(false);
      return;
    }
    setNotesDraft(inspectedCapture.notes || '');
    (async () => {
      const local = await getLocalMedia(inspectedCapture.id);
      if (local?.stampedBlob) {
        revokeUrl = URL.createObjectURL(local.stampedBlob);
        setInspectedFullUrl(revokeUrl);
      } else {
        setInspectedFullUrl(inspectedCapture.thumbnailDataUrl || '');
      }
    })();
    return () => {
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [inspectedCapture]);

  const filteredCaptures = useMemo(() => {
    return captures.filter((c) => {
      if (projectFilter !== 'all' && c.projectId !== projectFilter) return false;
      if (mediaFilter !== 'all' && c.mediaType !== mediaFilter) return false;
      if (aiMatchedIds !== null) {
        return aiMatchedIds.includes(c.id);
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${c.fileName} ${c.projectName} ${c.authorName} ${c.address || ''} ${
          c.notes || ''
        } ${c.photoCode} ${(c.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [captures, projectFilter, mediaFilter, searchQuery, aiMatchedIds]);

  // Keyboard arrow / Escape support when photo lightbox is open
  useEffect(() => {
    if (!inspectedCapture) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const idx = filteredCaptures.findIndex((c) => c.id === inspectedCapture.id);
      if (e.key === 'ArrowRight' && idx >= 0 && idx < filteredCaptures.length - 1) {
        setInspectedCapture(filteredCaptures[idx + 1]);
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        setInspectedCapture(filteredCaptures[idx - 1]);
      } else if (e.key === 'Escape') {
        if (confirmDeleteOpen) {
          setConfirmDeleteOpen(false);
        } else {
          setInspectedCapture(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inspectedCapture, filteredCaptures, confirmDeleteOpen]);

  // Push Android Back guard whenever gallery viewer / sheets / multi-select open
  useEffect(() => {
    if (
      inspectedCapture ||
      confirmDeleteOpen ||
      shareSheetOpen ||
      infoSheetOpen ||
      selectionMode ||
      searchPanelOpen
    ) {
      pushGeoCamBackGuard();
    }
  }, [
    inspectedCapture,
    confirmDeleteOpen,
    shareSheetOpen,
    infoSheetOpen,
    selectionMode,
    searchPanelOpen,
  ]);

  // Handle Android physical Back button cleanly inside Gallery
  useEffect(() => {
    const onBack = (e: Event) => {
      if (confirmDeleteOpen) {
        e.preventDefault();
        setConfirmDeleteOpen(false);
      } else if (shareSheetOpen) {
        e.preventDefault();
        setShareSheetOpen(false);
      } else if (infoSheetOpen) {
        e.preventDefault();
        setInfoSheetOpen(false);
      } else if (inspectedCapture) {
        e.preventDefault();
        setInspectedCapture(null);
      } else if (selectionMode) {
        e.preventDefault();
        setSelectionMode(false);
        setSelectedIds([]);
      } else if (searchPanelOpen) {
        e.preventDefault();
        setSearchPanelOpen(false);
      }
    };
    window.addEventListener('geocam-back', onBack);
    return () => window.removeEventListener('geocam-back', onBack);
  }, [confirmDeleteOpen, shareSheetOpen, infoSheetOpen, inspectedCapture, selectionMode, searchPanelOpen]);

  const geoCaptures = useMemo(
    () =>
      filteredCaptures.filter(
        (c) => typeof c.lat === 'number' && typeof c.lng === 'number',
      ),
    [filteredCaptures],
  );

  const mapCenter = useMemo(() => {
    if (geoCaptures.length > 0) {
      return {lat: geoCaptures[0].lat!, lng: geoCaptures[0].lng!};
    }
    return DEFAULT_CENTER;
  }, [geoCaptures]);

  const handleAiSmartSearch = async () => {
    if (!searchQuery.trim() || captures.length === 0) return;
    setAiSearching(true);
    try {
      const res = await fetch('/api/ai/search', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          query: searchQuery.trim(),
          captures: captures.slice(0, 60).map((c) => ({
            id: c.id,
            projectName: c.projectName,
            authorName: c.authorName,
            address: c.address,
            notes: c.notes,
            tags: c.tags,
            capturedAtIso: c.networkTimeIso || c.capturedAtIso,
            photoCode: c.photoCode,
            checklistStep: c.checklistStep,
          })),
        }),
      });
      const data = (await res.json()) as {matchedIds?: string[]; reason?: string};
      setAiMatchedIds(Array.isArray(data.matchedIds) ? data.matchedIds : []);
      setAiReason(data.reason || '');
    } catch {
      onNotify('No se pudo ejecutar la búsqueda inteligente con IA.');
    } finally {
      setAiSearching(false);
    }
  };

  const handleUploadKml = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const layer = parseKmlText(reader.result, file.name);
      const totalGeom = layer.points.length + layer.lines.length + layer.polygons.length;
      if (totalGeom === 0) {
        onNotify('El archivo KML no contiene puntos, rutas ni polígonos válidos.');
        return;
      }
      onAddKmlLayer(layer);
      onNotify(`Plano KML "${layer.name}" superpuesto (${totalGeom} elementos).`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleSelectCapture = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const handleCardPointerDown = (capId: string, e: React.PointerEvent<HTMLDivElement>) => {
    if (selectionMode) return;
    cancelLongPress();
    longPressTriggeredRef.current = false;
    longPressOriginRef.current = {x: e.clientX, y: e.clientY};
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
      setSelectionMode(true);
      setSelectedIds([capId]);
      cancelLongPress();
    }, 420);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = longPressOriginRef.current;
    if (!origin) return;
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
      cancelLongPress();
    }
  };

  const handleNativeShareCaptures = async (targets: FieldCapture[]) => {
    if (targets.length === 0 || sharingBusy) return;
    setSharingBusy(true);
    try {
      await shareCapturesNatively(targets, onNotify);
    } finally {
      setSharingBusy(false);
    }
  };

  const handleSaveCapturesToPhone = async (targets: FieldCapture[]) => {
    if (targets.length === 0 || sharingBusy) return;
    setSharingBusy(true);
    try {
      let savedNativeCount = 0;
      let downloadedCount = 0;
      for (const cap of targets) {
        const resolved = await resolveCaptureBlob(cap);
        if (!resolved) continue;
        const res = await savePhotoToDeviceGallery(
          resolved.blob,
          resolved.fileName,
          resolved.mimeType,
          {allowBrowserDownloadFallback: true},
        );
        if (res.savedToAndroidFolder) savedNativeCount += 1;
        else if (res.downloaded) downloadedCount += 1;
      }
      if (savedNativeCount > 0) {
        onNotify(
          savedNativeCount === 1
            ? 'Foto guardada en la carpeta Pictures/GeoCam de tu celular.'
            : `${savedNativeCount} fotos guardadas en la carpeta Pictures/GeoCam de tu celular.`,
        );
      } else if (downloadedCount > 0) {
        onNotify(
          downloadedCount === 1
            ? 'Foto guardada en Descargas de tu celular.'
            : `${downloadedCount} fotos guardadas en Descargas de tu celular.`,
        );
      } else {
        onNotify('No se pudo guardar el archivo en el celular.');
      }
    } finally {
      setSharingBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#F4F6F9] p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Bar: Unified Workspace Hub (Galería · Mapa · Hoja · Equipo + Checklists & Álbum) */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight truncate">
                {tab === 'gallery'
                  ? 'Galería'
                  : tab === 'team'
                  ? activeTeam?.name || 'Equipo y Tiendas'
                  : activeTeam?.name || 'Teamspace'}
              </h1>
              <span className="text-xs font-semibold text-slate-500 shrink-0">
                {tab === 'team'
                  ? `(${members.length} · ${albumPdvs.length} PDV)`
                  : `(${filteredCaptures.length})`}
              </span>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-0.5">
              {tab !== 'team' && (
                <button
                  type="button"
                  onClick={() => setSearchPanelOpen((v) => !v)}
                  aria-label="Buscar y filtrar galería"
                  title="Buscar y filtrar"
                  style={
                    searchPanelOpen ||
                    searchQuery.trim() ||
                    projectFilter !== 'all' ||
                    mediaFilter !== 'all'
                      ? {background: uiTheme.activeBg, borderColor: uiTheme.primary}
                      : undefined
                  }
                  className={`relative w-10 h-10 rounded-full border flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 ${
                    searchPanelOpen ||
                    searchQuery.trim() ||
                    projectFilter !== 'all' ||
                    mediaFilter !== 'all'
                      ? 'text-white shadow-xs'
                      : 'bg-white border-slate-200/90 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Search className="w-4 h-4" />
                  {(searchQuery.trim() || projectFilter !== 'all' || mediaFilter !== 'all') &&
                    !searchPanelOpen && (
                      <span className="w-2 h-2 rounded-full bg-white ring-2 ring-black/20 absolute top-1.5 right-1.5" />
                    )}
                </button>
              )}

              <div className="inline-flex items-center bg-white p-1 rounded-full border border-slate-200/90 shadow-2xs shrink-0">
                {(
                  [
                    {id: 'gallery', label: 'Galería', icon: Grid},
                    {id: 'map', label: 'Mapa', icon: MapIcon},
                    {id: 'sheet', label: 'Hoja', icon: Table2},
                    {id: 'team', label: 'Equipo', icon: Users},
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const activeTab = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      style={activeTab ? {background: uiTheme.activeBg} : undefined}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all active:scale-95 whitespace-nowrap cursor-pointer ${
                        activeTab
                          ? 'text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}

                {onOpenChecklists && (
                  <>
                    <span className="w-px h-4 bg-slate-200 mx-1 shrink-0" />
                    <button
                      type="button"
                      onClick={onOpenChecklists}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                      <span>Checklists</span>
                      {checklistsCount > 0 && (
                        <span className="text-[10px] font-bold text-slate-500">
                          ({checklistsCount})
                        </span>
                      )}
                    </button>
                  </>
                )}

                {onOpenPhotoAlbum && (
                  <button
                    type="button"
                    onClick={() => onOpenPhotoAlbum()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                    <span>Álbum</span>
                    {albumPdvs.length > 0 && (
                      <span className="text-[10px] font-bold text-slate-500">
                        ({albumPdvs.length})
                      </span>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Search & Filter Panel (opens only when tapping the magnifying glass icon) */}
        {tab !== 'team' && searchPanelOpen && (
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-2.5 shadow-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (aiMatchedIds !== null) {
                    setAiMatchedIds(null);
                    setAiReason('');
                  }
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleAiSmartSearch()}
                placeholder="Buscar por código, dirección, nota o pregunta..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-600"
              />
            </div>

            <button
              type="button"
              disabled={aiSearching || !searchQuery.trim()}
              onClick={handleAiSmartSearch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>{aiSearching ? 'Buscando...' : 'Búsqueda IA'}</span>
            </button>

            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="all">Todos los proyectos</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={mediaFilter}
              onChange={(e) => setMediaFilter(e.target.value as 'all' | 'photo' | 'video')}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="all">Fotos y videos</option>
              <option value="photo">Solo fotos</option>
              <option value="video">Solo videos</option>
            </select>

            <button
              type="button"
              onClick={() => setSearchPanelOpen(false)}
              aria-label="Cerrar búsqueda"
              className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {aiMatchedIds !== null && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-blue-900">
            <span>
              <strong>Búsqueda IA:</strong> {aiReason || `${aiMatchedIds.length} resultados`}
            </span>
            <button
              type="button"
              onClick={() => {
                setAiMatchedIds(null);
                setAiReason('');
              }}
              className="font-semibold underline cursor-pointer"
            >
              Limpiar
            </button>
          </div>
        )}

        {/* TAB 1: GALERÍA */}
        {tab === 'gallery' && (
          <>
            {filteredCaptures.length > 0 && selectionMode && (
              <div className="bg-white rounded-2xl border border-slate-200/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 shadow-sm">
                <div className="flex items-center gap-2.5">
                  <span
                    className="text-xs font-bold font-mono-tabular"
                    style={{color: uiTheme.textOnLight}}
                  >
                    {selectedIds.length} seleccionadas
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedIds.length === filteredCaptures.length) {
                        setSelectedIds([]);
                      } else {
                        setSelectedIds(filteredCaptures.map((c) => c.id));
                      }
                    }}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer"
                  >
                    {selectedIds.length === filteredCaptures.length ? 'Ninguna' : 'Todas'}
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || sharingBusy}
                    onClick={() =>
                      handleNativeShareCaptures(
                        filteredCaptures.filter((c) => selectedIds.includes(c.id)),
                      )
                    }
                    style={{background: uiTheme.activeBg}}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-white text-xs font-semibold disabled:opacity-45 cursor-pointer shadow-xs active:scale-95 transition-transform"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>
                      {sharingBusy ? 'Preparando...' : `Compartir (${selectedIds.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedIds.length === 0 || sharingBusy}
                    onClick={() =>
                      handleSaveCapturesToPhone(
                        filteredCaptures.filter((c) => selectedIds.includes(c.id)),
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Guardar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectionMode(false);
                      setSelectedIds([]);
                    }}
                    className="px-3 py-1.5 rounded-full border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                  >
                    Listo
                  </button>
                </div>
              </div>
            )}

            {filteredCaptures.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
                <Camera className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <p className="text-base font-bold text-slate-800">Sin capturas en esta vista</p>
                <p className="text-xs text-slate-500 mt-1">
                  Toma una foto o graba un video con la cámara para registrar tu primera evidencia verificada.
                </p>
                <button
                  type="button"
                  onClick={onOpenCamera}
                  style={{background: uiTheme.activeBg}}
                  className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-white text-sm font-semibold shadow-sm cursor-pointer active:scale-95 transition-transform"
                >
                  <Camera className="w-4 h-4" />
                  <span>Ir a Cámara</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5 select-none">
                {filteredCaptures.map((cap) => {
                  const isSelected = selectedIds.includes(cap.id);
                  const dateShort = new Date(
                    cap.networkTimeIso || cap.capturedAtIso,
                  ).toLocaleString('es-CO', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  });
                  return (
                    <div
                      key={cap.id}
                      onPointerDown={(e) => handleCardPointerDown(cap.id, e)}
                      onPointerMove={handleCardPointerMove}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (!selectionMode) {
                          setSelectionMode(true);
                          setSelectedIds([cap.id]);
                        }
                      }}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        if (selectionMode) {
                          toggleSelectCapture(cap.id);
                        } else {
                          setInspectedCapture(cap);
                        }
                      }}
                      style={isSelected ? {borderColor: uiTheme.primary} : undefined}
                      className={`group bg-slate-900 rounded-2xl border overflow-hidden shadow-xs transition-all cursor-pointer ${
                        isSelected
                          ? 'ring-2 ring-slate-900/20 scale-[0.98]'
                          : 'border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="aspect-[3/4] bg-slate-950 relative overflow-hidden">
                        {cap.thumbnailDataUrl ? (
                          <img
                            src={cap.thumbnailDataUrl}
                            alt={cap.fileName}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-500">
                            <Camera className="w-8 h-8" />
                          </div>
                        )}
                        {selectionMode ? (
                          <span
                            style={isSelected ? {background: uiTheme.activeBg} : undefined}
                            className={`absolute top-2 left-2 w-7 h-7 rounded-full flex items-center justify-center border-2 shadow-md transition-colors ${
                              isSelected
                                ? 'border-white text-white'
                                : 'bg-slate-950/60 border-white/80 text-transparent'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNativeShareCaptures([cap]);
                            }}
                            aria-label="Compartir foto"
                            title="Compartir en WhatsApp u otra app"
                            className="absolute top-2 right-2 w-8 h-8 rounded-full bg-[#0B0D12]/75 hover:bg-[#0B0D12] text-white flex items-center justify-center border border-white/20 shadow-md cursor-pointer transition-colors"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {cap.mediaType === 'video' && (
                          <span className="absolute top-2 left-2 bg-black/75 text-white text-[10px] font-semibold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                            <Video className="w-3 h-3" />
                            Video
                          </span>
                        )}
                        {cap.syncStatus === 'pending' && (
                          <span className="absolute bottom-8 right-2 bg-amber-500 text-slate-950 text-[10px] font-bold px-1.5 py-0.5 rounded-md">
                            Pendiente
                          </span>
                        )}
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-2.5 pt-5 pb-2">
                          <p className="text-[10px] font-mono-tabular font-semibold text-white/95 truncate">
                            {dateShort}
                          </p>
                          {cap.address && (
                            <p className="text-[10px] text-slate-300 truncate">{cap.address}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 2: MAPA DE FOTOS + SUPERPOSICIÓN KML */}
        {tab === 'map' && (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <Layers className="w-4 h-4 text-blue-700" />
                <span className="font-semibold">
                  Superposición de planos KML ({kmlLayers.length})
                </span>
                <span className="text-slate-400">·</span>
                <span>{geoCaptures.length} capturas geolocalizadas</span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={kmlInputRef}
                  type="file"
                  accept=".kml,application/vnd.google-earth.kml+xml"
                  className="hidden"
                  onChange={handleUploadKml}
                />
                <button
                  type="button"
                  onClick={() => kmlInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Cargar archivo KML</span>
                </button>
              </div>
            </div>

            {kmlLayers.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {kmlLayers.map((layer) => (
                  <div
                    key={layer.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{backgroundColor: layer.color}}
                    />
                    <button
                      type="button"
                      onClick={() => onToggleKmlLayer(layer.id)}
                      className={`font-semibold cursor-pointer ${
                        layer.visible ? 'text-slate-900' : 'text-slate-400 line-through'
                      }`}
                    >
                      {layer.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveKmlLayer(layer.id)}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Explicit container height for Google Maps (CF2 prevention) */}
            <div className="w-full h-[520px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 shadow-xs">
              {MAPS_API_KEY ? (
                <APIProvider apiKey={MAPS_API_KEY}>
                  <GoogleMap
                    defaultCenter={mapCenter}
                    defaultZoom={geoCaptures.length > 0 ? 14 : 6}
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    gestureHandling="greedy"
                    style={{width: '100%', height: '100%'}}
                  >
                    <KmlVectorOverlays layers={kmlLayers} />

                    {geoCaptures.map((cap) => (
                      <AdvancedMarker
                        key={cap.id}
                        position={{lat: cap.lat!, lng: cap.lng!}}
                        onClick={() => setActiveMarker(cap)}
                      >
                        <div className="w-10 h-10 rounded-xl overflow-hidden border-2 border-white shadow-lg bg-blue-700 cursor-pointer">
                          {cap.thumbnailDataUrl ? (
                            <img
                              src={cap.thumbnailDataUrl}
                              alt={cap.fileName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white text-xs font-bold">
                              G
                            </div>
                          )}
                        </div>
                      </AdvancedMarker>
                    ))}

                    {kmlLayers.flatMap((layer) =>
                      layer.visible
                        ? layer.points.map((pt, idx) => (
                            <AdvancedMarker
                              key={`${layer.id}_pt_${idx}`}
                              position={{lat: pt.lat, lng: pt.lng}}
                            >
                              <div
                                className="px-2 py-0.5 rounded-md text-[10px] font-bold text-white shadow"
                                style={{backgroundColor: layer.color}}
                              >
                                {pt.name}
                              </div>
                            </AdvancedMarker>
                          ))
                        : [],
                    )}

                    {activeMarker && typeof activeMarker.lat === 'number' && typeof activeMarker.lng === 'number' && (
                      <InfoWindow
                        position={{lat: activeMarker.lat, lng: activeMarker.lng}}
                        onCloseClick={() => setActiveMarker(null)}
                      >
                        <div className="max-w-[220px] text-slate-900 space-y-1.5">
                          {activeMarker.thumbnailDataUrl && (
                            <img
                              src={activeMarker.thumbnailDataUrl}
                              alt={activeMarker.fileName}
                              className="w-full h-28 object-cover rounded-lg"
                            />
                          )}
                          <p className="text-xs font-bold truncate">{activeMarker.projectName}</p>
                          <p className="text-[11px] font-mono-tabular text-slate-600">
                            {activeMarker.photoCode}
                          </p>
                          <p className="text-[11px] text-slate-600 line-clamp-2">
                            {activeMarker.address}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedCapture(activeMarker);
                              setActiveMarker(null);
                            }}
                            className="w-full py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Ver detalle completo
                          </button>
                        </div>
                      </InfoWindow>
                    )}
                  </GoogleMap>
                </APIProvider>
              ) : (
                <div className="w-full h-full flex items-center justify-center p-6 text-center text-sm text-slate-500">
                  Configura la clave de Google Maps Platform para visualizar el mapa interactivo.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: HOJA DE FOTOS (Tabular Data View + Excel Export) */}
        {tab === 'sheet' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900">
                Hoja de fotos ({filteredCaptures.length})
              </p>
              <button
                type="button"
                onClick={() =>
                  exportExcelWorkbook(
                    filteredCaptures,
                    attendance,
                    `GeoCam_Hoja_${new Date().toISOString().slice(0, 10)}.xlsx`,
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Exportar Excel</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                    <th className="py-2.5 px-3">Miniatura</th>
                    <th className="py-2.5 px-3">Proyecto</th>
                    <th className="py-2.5 px-3">Autor</th>
                    <th className="py-2.5 px-3">Fecha / Hora</th>
                    <th className="py-2.5 px-3">Código (14)</th>
                    <th className="py-2.5 px-3">Coordenadas</th>
                    <th className="py-2.5 px-3">Dirección</th>
                    <th className="py-2.5 px-3">Notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCaptures.map((cap) => (
                    <tr
                      key={cap.id}
                      onClick={() => setInspectedCapture(cap)}
                      className="hover:bg-blue-50/40 cursor-pointer"
                    >
                      <td className="py-2 px-3">
                        {cap.thumbnailDataUrl && (
                          <img
                            src={cap.thumbnailDataUrl}
                            alt={cap.fileName}
                            className="w-10 h-12 rounded-md object-cover border border-slate-200"
                          />
                        )}
                      </td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{cap.projectName}</td>
                      <td className="py-2 px-3 text-slate-700">{cap.authorName}</td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {new Date(cap.networkTimeIso || cap.capturedAtIso).toLocaleString('es-CO')}
                      </td>
                      <td className="py-2 px-3 font-mono-tabular font-semibold text-blue-700">
                        {cap.photoCode}
                      </td>
                      <td className="py-2 px-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {typeof cap.lat === 'number' && typeof cap.lng === 'number'
                          ? `${cap.lat.toFixed(5)}, ${cap.lng.toFixed(5)}`
                          : '--'}
                      </td>
                      <td className="py-2 px-3 text-slate-600 max-w-[200px] truncate">
                        {cap.address || '--'}
                      </td>
                      <td className="py-2 px-3 text-slate-600 max-w-[180px] truncate">
                        {cap.notes || '--'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: EQUIPO, LÍDER, TIENDAS ASIGNADAS Y PROYECTOS */}
        {tab === 'team' && (
          <div className="space-y-5">
            {/* Unified Team Leader & District Control Card */}
            {activeTeam && (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="h-1.5 w-full" style={{background: uiTheme.activeBg}} />
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 truncate">
                          {activeTeam.name}
                        </h2>
                        {isAdmin && !editingTeam && (
                          <button
                            type="button"
                            onClick={() => {
                              setTeamNameDraft(activeTeam.name);
                              setTeamCompanyDraft(activeTeam.companyName || '');
                              setEditingTeam(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {activeTeam.companyName
                          ? `Distrito / Empresa: ${activeTeam.companyName}`
                          : 'Espacio centralizado de equipo, puntos de venta, mapas y checklists.'}
                      </p>

                      {/* Leader / Administrator Email Highlight */}
                      <div
                        className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 px-3 py-1.5 rounded-xl border text-xs"
                        style={{
                          backgroundColor: uiTheme.softBg,
                          borderColor: uiTheme.softBorder,
                          color: uiTheme.primaryDeep,
                        }}
                      >
                        <span className="inline-flex items-center gap-1.5 font-bold">
                          <ShieldCheck className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                          <span>
                            Líder:{' '}
                            {teamLeaderMember?.displayName ||
                              (activeTeam.ownerId === currentUserId ? 'Tú (Administrador)' : 'Administrador')}
                          </span>
                        </span>
                        {(teamLeaderMember?.email ||
                          (activeTeam.ownerId === currentUserId ? currentUserEmail : '')) && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium opacity-90">
                            <Mail className="w-3.5 h-3.5" />
                            <span>
                              {teamLeaderMember?.email ||
                                (activeTeam.ownerId === currentUserId ? currentUserEmail : '')}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTeamModalError('');
                          setTeamModal('create');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                      >
                        <PlusCircle className="w-4 h-4" style={{color: uiTheme.primary}} />
                        <span>Crear equipo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTeamModalError('');
                          setTeamModal('join');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" style={{color: uiTheme.primary}} />
                        <span>Unirse con código</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Connected Hub Shortcuts (Álbum, Checklists, Mapa) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {onOpenPhotoAlbum && (
                      <button
                        type="button"
                        onClick={() => onOpenPhotoAlbum()}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white"
                            style={{background: uiTheme.activeBg}}
                          >
                            <BookOpen className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              Álbum de Fotos
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {albumPdvs.length}{' '}
                              {albumPdvs.length === 1 ? 'tienda activa' : 'tiendas activas'}
                            </p>
                          </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    )}

                    {onOpenChecklists && (
                      <button
                        type="button"
                        onClick={onOpenChecklists}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-emerald-600 text-white">
                            <ClipboardCheck className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">Checklists</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {checklistsCount} auditorías del equipo
                            </p>
                          </div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setTab('map')}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100/80 transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-slate-800 text-white">
                          <MapIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">Mapa GPS</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {captures.length} evidencias geolocalizadas
                          </p>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  </div>

                  {/* Inline Team Rename Form */}
                  {editingTeam && (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Nombre del equipo
                        </label>
                        <input
                          type="text"
                          value={teamNameDraft}
                          onChange={(e) => setTeamNameDraft(e.target.value)}
                          placeholder="Ej. Distrito Costa Sur"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:border-slate-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Empresa / Organización
                        </label>
                        <input
                          type="text"
                          value={teamCompanyDraft}
                          onChange={(e) => setTeamCompanyDraft(e.target.value)}
                          placeholder="Ej. Operación Popsy / Juan Valdez / Cookie Jaar"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:border-slate-500"
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingTeam(false)}
                          className="flex-1 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={savingTeamName || !teamNameDraft.trim()}
                          onClick={async () => {
                            setSavingTeamName(true);
                            try {
                              await onRenameTeam(teamNameDraft.trim(), teamCompanyDraft.trim());
                              setEditingTeam(false);
                            } finally {
                              setSavingTeamName(false);
                            }
                          }}
                          style={{background: uiTheme.activeBg}}
                          className="flex-1 py-2 rounded-xl text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {savingTeamName ? 'Guardando...' : 'Guardar'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Shareable Invite Link + Code Box */}
                  {(() => {
                    const joinUrl = `${getPublicAppUrl()}/?join=${activeTeam.inviteCode}`;
                    const inviteMessage = `Únete a mi equipo "${activeTeam.name}" en GeoCam.\n\n1. Abre este enlace e inicia sesión con tu cuenta de Google:\n${joinUrl}\n\n2. Código del equipo: ${activeTeam.inviteCode}`;
                    return (
                      <div
                        className="rounded-xl border p-4 space-y-3"
                        style={{
                          backgroundColor: uiTheme.softBg,
                          borderColor: uiTheme.softBorder,
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p
                              className="text-xs font-bold"
                              style={{color: uiTheme.primaryDeep}}
                            >
                              Invitar líderes de tienda con su cuenta de Google
                            </p>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              Al entrar con su correo Google aparecerán aquí abajo y podrás asignarles
                              su punto de venta con 1 toque.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(activeTeam.inviteCode).catch(() => {});
                              onNotify(`Código ${activeTeam.inviteCode} copiado.`);
                            }}
                            style={{borderColor: uiTheme.softBorder, color: uiTheme.primaryDeep}}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border text-xs font-mono-tabular font-extrabold hover:bg-slate-50 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Código: {activeTeam.inviteCode}</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={joinUrl}
                            style={{borderColor: uiTheme.softBorder}}
                            className="flex-1 min-w-[200px] rounded-xl border bg-white px-3 py-2 text-xs font-mono-tabular text-slate-700"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(joinUrl).catch(() => {});
                              onNotify('Enlace de invitación copiado.');
                            }}
                            style={{background: uiTheme.activeBg}}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Copiar enlace</span>
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(inviteMessage)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                          {typeof navigator !== 'undefined' && 'share' in navigator && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator
                                  .share({
                                    title: `Únete a ${activeTeam.name} en GeoCam`,
                                    text: inviteMessage,
                                    url: joinUrl,
                                  })
                                  .catch(() => {});
                              }}
                              style={{borderColor: uiTheme.softBorder, color: uiTheme.primaryDeep}}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Compartir</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Members & Their Assigned Stores + District PDV Overview */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Integrantes, Correos y Tiendas Asignadas */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Integrantes y Puntos Asignados ({members.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Cada encargado solo ve y gestiona la tienda que le asignes.
                    </p>
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {members.map((m) => {
                    const memberStores = getStoresForMember(m);
                    const unassignedOrOtherStores = albumPdvs.filter(
                      (p) => !memberStores.some((ms) => ms.id === p.id),
                    );
                    return (
                      <div key={m.uid} className="py-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {m.displayName}{' '}
                              {m.uid === currentUserId && (
                                <span className="text-xs font-semibold text-slate-400">(Tú)</span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500 truncate flex items-center gap-1 mt-0.5">
                              <Mail className="w-3 h-3 shrink-0 text-slate-400" />
                              <span className="truncate">
                                {m.email ||
                                  (m.uid === currentUserId && currentUserEmail
                                    ? currentUserEmail
                                    : 'Sin correo sincronizado aún')}
                              </span>
                            </p>
                          </div>

                          {isAdmin && m.role !== 'owner' ? (
                            <select
                              value={m.role}
                              onChange={(e) => onUpdateMemberRole(m.uid, e.target.value as TeamRole)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white font-semibold text-slate-700 shrink-0"
                            >
                              <option value="admin">Admin</option>
                              <option value="supervisor">Supervisor</option>
                              <option value="field_tech">Líder de tienda</option>
                            </select>
                          ) : (
                            <span
                              className="text-xs font-bold shrink-0 px-2.5 py-1 rounded-lg border"
                              style={{
                                backgroundColor: uiTheme.softBg,
                                borderColor: uiTheme.softBorder,
                                color: uiTheme.primaryDeep,
                              }}
                            >
                              {m.role === 'owner'
                                ? 'Líder / Dueño'
                                : m.role === 'admin'
                                ? 'Admin'
                                : m.role === 'supervisor'
                                ? 'Supervisor'
                                : 'Líder de tienda'}
                            </span>
                          )}
                        </div>

                        {/* Stores assigned to this member */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {memberStores.length > 0 ? (
                            memberStores.map((store) => {
                              const brand = ALBUM_BRAND_META[store.marca] || ALBUM_BRAND_META.POPSY;
                              return (
                                <button
                                  key={store.id}
                                  type="button"
                                  onClick={() => onOpenPhotoAlbum?.(store.id)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-800 cursor-pointer"
                                >
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{backgroundColor: brand.colorHex}}
                                  />
                                  <span className="truncate max-w-[175px]">{store.nombrePdv}</span>
                                  {store.hasPin && (
                                    <KeyRound className="w-3 h-3 text-slate-400 shrink-0" />
                                  )}
                                </button>
                              );
                            })
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {m.role === 'owner' || m.role === 'admin'
                                ? 'Acceso total a todas las tiendas del distrito'
                                : 'Sin punto de venta asignado'}
                            </span>
                          )}

                          {isAdmin && unassignedOrOtherStores.length > 0 && (
                            <select
                              value=""
                              disabled={assigningPdvId !== null}
                              onChange={(e) => {
                                const targetPdv = albumPdvs.find((p) => p.id === e.target.value);
                                if (targetPdv) handleAssignStoreLeader(targetPdv, m.uid);
                              }}
                              className="rounded-lg border border-dashed border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 cursor-pointer"
                            >
                              <option value="">+ Asignar tienda...</option>
                              {unassignedOrOtherStores.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.nombrePdv} ({p.codigoPdv})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tiendas del Distrito (conectadas directo al Álbum de Fotos) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Tiendas del Distrito ({albumPdvs.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Control directo del Álbum de Fotos y responsables por punto.
                    </p>
                  </div>
                  {onOpenPhotoAlbum && (
                    <button
                      type="button"
                      onClick={() => onOpenPhotoAlbum()}
                      style={{background: uiTheme.activeBg}}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-semibold cursor-pointer"
                    >
                      <Store className="w-3.5 h-3.5" />
                      <span>Gestionar en Álbum</span>
                    </button>
                  )}
                </div>

                {albumPdvs.length > 4 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={storeSearchQuery}
                      onChange={(e) => setStoreSearchQuery(e.target.value)}
                      placeholder="Buscar tienda, marca, ciudad o correo..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-2 text-xs focus:outline-none focus:bg-white focus:border-slate-400"
                    />
                  </div>
                )}

                {albumPdvs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-5 text-center space-y-2.5">
                    <Store className="w-7 h-7 mx-auto text-slate-400" />
                    <p className="text-sm font-bold text-slate-800">
                      Aún no hay tiendas cargadas en este equipo
                    </p>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      Desde Álbum de Fotos puedes subir tu Excel con 15+ tiendas, crearlas manual o
                      cargar la base Costa Sur.
                    </p>
                    {onOpenPhotoAlbum && (
                      <button
                        type="button"
                        onClick={() => onOpenPhotoAlbum()}
                        style={{background: uiTheme.activeBg}}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-semibold cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Configurar tiendas ahora</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto pr-1">
                    {filteredDistrictStores.map((pdv) => {
                      const brand = ALBUM_BRAND_META[pdv.marca] || ALBUM_BRAND_META.POPSY;
                      const assignedMember = members.find(
                        (m) =>
                          (pdv.assignedUserId && m.uid === pdv.assignedUserId) ||
                          (pdv.assignedEmail &&
                            m.email &&
                            m.email.toLowerCase() === pdv.assignedEmail.toLowerCase()),
                      );
                      return (
                        <div
                          key={pdv.id}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{backgroundColor: brand.colorHex}}
                              />
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {pdv.nombrePdv}
                              </p>
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {brand.label} · {pdv.codigoPdv} · {pdv.ciudad || 'Sin ciudad'} ·{' '}
                              {pdv.hasPin ? 'PIN activo' : 'Acceso directo'}
                            </p>
                            {!isAdmin && (pdv.assignedName || pdv.assignedEmail) && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                Encargado: {pdv.assignedName || pdv.assignedEmail}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isAdmin && (
                              <select
                                value={assignedMember?.uid || ''}
                                disabled={assigningPdvId === pdv.id}
                                onChange={(e) => handleAssignStoreLeader(pdv, e.target.value)}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 max-w-[165px]"
                              >
                                <option value="">Sin asignar</option>
                                {members.map((m) => (
                                  <option key={m.uid} value={m.uid}>
                                    {m.displayName}
                                  </option>
                                ))}
                              </select>
                            )}
                            {onOpenPhotoAlbum && (
                              <button
                                type="button"
                                onClick={() => onOpenPhotoAlbum(pdv.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-800 cursor-pointer"
                              >
                                <span>Álbum</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Projects + Strict Mode + Webhooks */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">Proyectos y Políticas</h2>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setShowProjectModal(true)}
                    style={{background: uiTheme.activeBg}}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-white text-xs font-semibold cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>Nuevo proyecto</span>
                  </button>
                )}
              </div>

              {/* Team-wide Antifraud Strict Mode */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                    <Lock className="w-4 h-4" style={{color: uiTheme.primary}} />
                    <span>Restringir a capturas directas de GeoCam</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Bloquea la importación de fotos desde el álbum para garantizar evidencia en vivo.
                  </p>
                </div>
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={Boolean(activeTeam?.cameraOnlyStrict)}
                  onChange={(e) => onToggleTeamStrict(e.target.checked)}
                  style={{accentColor: uiTheme.primary}}
                  className="w-5 h-5 cursor-pointer disabled:opacity-50"
                />
              </div>

              <div className="divide-y divide-slate-100">
                {projects.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{p.name}</p>
                      <p className="text-xs text-slate-500 font-mono-tabular">
                        Prefijo: {p.codePrefix}
                        {p.webhookUrl ? ' · Webhook activo' : ''}
                      </p>
                    </div>
                    {isAdmin && (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-600 shrink-0 cursor-pointer">
                        <span>Solo cámara</span>
                        <input
                          type="checkbox"
                          checked={p.cameraOnlyStrict}
                          onChange={(e) =>
                            onUpdateProject(p.id, {cameraOnlyStrict: e.target.checked})
                          }
                          style={{accentColor: uiTheme.primary}}
                          className="w-4 h-4"
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Create / Join Team Sub-modal inside Teamspace */}
            {teamModal !== 'none' && (
              <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
                <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
                  {teamModal === 'create' ? (
                    <>
                      <h3 className="text-base font-bold text-slate-900">Crear Equipo Nuevo</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Crea un espacio compartido con su propio código de invitación y checklists.
                      </p>
                      <div className="mt-4 space-y-3">
                        <input
                          type="text"
                          placeholder="Nombre del equipo (ej. Visitas PDV Centro)"
                          value={newTeamName}
                          onChange={(e) => setNewTeamName(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
                        />
                        <input
                          type="text"
                          placeholder="Empresa (opcional)"
                          value={newTeamCompany}
                          onChange={(e) => setNewTeamCompany(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      {teamModalError && (
                        <p className="mt-2 text-xs text-red-600">{teamModalError}</p>
                      )}
                      <div className="mt-5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setTeamModal('none')}
                          className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={teamModalBusy || !newTeamName.trim()}
                          onClick={async () => {
                            setTeamModalBusy(true);
                            setTeamModalError('');
                            try {
                              await onCreateTeam(newTeamName.trim(), newTeamCompany.trim());
                              setNewTeamName('');
                              setNewTeamCompany('');
                              setTeamModal('none');
                            } catch {
                              setTeamModalError('No se pudo crear el equipo.');
                            } finally {
                              setTeamModalBusy(false);
                            }
                          }}
                          className="flex-1 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {teamModalBusy ? 'Creando...' : 'Crear'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h3 className="text-base font-bold text-slate-900">Unirse a un equipo</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Pega el código de invitación compartido por el administrador del equipo.
                      </p>
                      <input
                        type="text"
                        placeholder="Ej. A7K9P2QX"
                        value={joinCodeDraft}
                        onChange={(e) => setJoinCodeDraft(e.target.value.toUpperCase())}
                        className="mt-4 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider focus:outline-none focus:border-blue-600"
                      />
                      {teamModalError && (
                        <p className="mt-2 text-xs text-red-600">{teamModalError}</p>
                      )}
                      <div className="mt-5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setTeamModal('none')}
                          className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={teamModalBusy || joinCodeDraft.trim().length < 6}
                          onClick={async () => {
                            setTeamModalBusy(true);
                            setTeamModalError('');
                            try {
                              const ok = await onJoinTeam(joinCodeDraft.trim());
                              if (ok) {
                                setJoinCodeDraft('');
                                setTeamModal('none');
                              } else {
                                setTeamModalError('Código no encontrado. Verifica con tu admin.');
                              }
                            } catch {
                              setTeamModalError('No se pudo unir al equipo.');
                            } finally {
                              setTeamModalBusy(false);
                            }
                          }}
                          className="flex-1 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {teamModalBusy ? 'Buscando...' : 'Unirse'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen Photo-First Lightbox Viewer (Zero Clutter, Unified Share & Options Sheet) */}
      {inspectedCapture && (() => {
        const currentIdx = filteredCaptures.findIndex((c) => c.id === inspectedCapture.id);
        const hasPrev = currentIdx > 0;
        const hasNext = currentIdx >= 0 && currentIdx < filteredCaptures.length - 1;
        const netDateFormatted = new Date(
          inspectedCapture.networkTimeIso || inspectedCapture.capturedAtIso,
        ).toLocaleString('es-CO', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });

        return (
          <div className="fixed inset-0 z-50 bg-[#050608] safe-area-shell flex flex-col">
            {/* Refined Matte Obsidian Top Action Bar (Close + Counter | Marcar · Eliminar · Compartir) */}
            <header className="h-14 px-2.5 sm:px-4 bg-[#0A0C12]/95 backdrop-blur-xl border-b border-white/[0.08] text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0">
                <button
                  type="button"
                  onClick={() => setInspectedCapture(null)}
                  aria-label="Cerrar visor"
                  className="w-9 h-9 rounded-full hover:bg-white/[0.1] active:scale-95 text-zinc-200 flex items-center justify-center cursor-pointer transition-all shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
                {currentIdx >= 0 && (
                  <span className="text-[12px] font-mono-tabular text-zinc-400 font-medium tracking-wide whitespace-nowrap">
                    {currentIdx + 1}/{filteredCaptures.length}
                  </span>
                )}
              </div>

              {/* 3 Primary Quick Actions (Marcar · Eliminar · Compartir 1-toque) + Más opciones */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                {inspectedCapture.mediaType === 'photo' && (
                  <button
                    type="button"
                    onClick={() => {
                      const cap = inspectedCapture;
                      setShareSheetOpen(false);
                      setInfoSheetOpen(false);
                      setInspectedCapture(null);
                      onAnnotateCapture(cap, inspectedFullUrl || cap.thumbnailDataUrl || '');
                    }}
                    className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-zinc-100 text-[11px] sm:text-[12.5px] font-semibold cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                    <span>Marcar</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShareSheetOpen(false);
                    setInfoSheetOpen(false);
                    setConfirmDeleteOpen(true);
                  }}
                  className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-3.5 rounded-full bg-white/[0.06] hover:bg-rose-500/20 border border-white/[0.09] hover:border-rose-400/35 text-rose-300 hover:text-rose-200 text-[11px] sm:text-[12.5px] font-semibold cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Eliminar</span>
                </button>

                <button
                  type="button"
                  disabled={sharingBusy}
                  onClick={async () => {
                    setInfoSheetOpen(false);
                    setShareSheetOpen(false);
                    await handleNativeShareCaptures([inspectedCapture]);
                  }}
                  style={{
                    background: uiTheme.activeBg,
                    boxShadow: `0 2px 12px ${uiTheme.glow}`,
                  }}
                  className="inline-flex items-center gap-1 sm:gap-1.5 h-9 px-2.5 sm:px-4 rounded-full text-white text-[11px] sm:text-[12.5px] font-semibold disabled:opacity-60 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{sharingBusy ? 'Abriendo...' : 'Compartir'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setInfoSheetOpen(false);
                    setShareSheetOpen((v) => !v);
                  }}
                  aria-label="Más opciones"
                  title="Más opciones (Guardar, Drive, Verificar, Enlace)"
                  className={`w-8 sm:w-9 h-9 rounded-full border flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0 ${
                    shareSheetOpen
                      ? 'bg-white/20 border-white/25 text-white'
                      : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/[0.09] text-zinc-200'
                  }`}
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Full-Size Unobstructed Photo & Watermark Stage (~85% of screen) with Left/Right Swipe */}
            <div
              onTouchStart={(e) => {
                if (shareSheetOpen || infoSheetOpen || confirmDeleteOpen) return;
                if (e.touches.length !== 1) {
                  swipeStartRef.current = null;
                  setSwipeDragging(false);
                  setSwipeOffsetX(0);
                  return;
                }
                const touch = e.touches[0];
                swipeStartRef.current = {x: touch.clientX, y: touch.clientY, time: Date.now()};
                swipeLockedAxisRef.current = 'none';
                swipeLastDxRef.current = 0;
                didSwipeRef.current = false;
                setSwipeDragging(true);
              }}
              onTouchMove={(e) => {
                if (!swipeStartRef.current || e.touches.length !== 1) return;
                const touch = e.touches[0];
                const dx = touch.clientX - swipeStartRef.current.x;
                const dy = touch.clientY - swipeStartRef.current.y;

                if (swipeLockedAxisRef.current === 'none') {
                  if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                    swipeLockedAxisRef.current = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
                  }
                }
                if (swipeLockedAxisRef.current === 'x') {
                  didSwipeRef.current = true;
                  swipeLastDxRef.current = dx;
                  // Apply gentle elastic resistance at the first/last photo
                  const blocked = (dx > 0 && !hasPrev) || (dx < 0 && !hasNext);
                  setSwipeOffsetX(blocked ? dx * 0.25 : dx);
                }
              }}
              onTouchEnd={() => {
                const start = swipeStartRef.current;
                const axis = swipeLockedAxisRef.current;
                const finalDx = swipeLastDxRef.current;
                swipeStartRef.current = null;
                swipeLockedAxisRef.current = 'none';
                swipeLastDxRef.current = 0;
                setSwipeDragging(false);
                setSwipeOffsetX(0);

                if (!start || axis !== 'x') return;
                const elapsed = Math.max(1, Date.now() - start.time);
                const velocity = Math.abs(finalDx) / elapsed;
                const shouldNavigate = Math.abs(finalDx) > 52 || (Math.abs(finalDx) > 26 && velocity > 0.32);

                if (shouldNavigate) {
                  if (finalDx < 0 && hasNext) {
                    setInspectedCapture(filteredCaptures[currentIdx + 1]);
                  } else if (finalDx > 0 && hasPrev) {
                    setInspectedCapture(filteredCaptures[currentIdx - 1]);
                  }
                }
              }}
              onTouchCancel={() => {
                swipeStartRef.current = null;
                swipeLockedAxisRef.current = 'none';
                swipeLastDxRef.current = 0;
                setSwipeDragging(false);
                setSwipeOffsetX(0);
              }}
              onClick={() => {
                if (didSwipeRef.current) {
                  didSwipeRef.current = false;
                  return;
                }
                if (shareSheetOpen) setShareSheetOpen(false);
                if (infoSheetOpen) setInfoSheetOpen(false);
              }}
              className="flex-1 min-h-0 relative bg-black flex items-center justify-center p-1.5 sm:p-4 overflow-hidden touch-pan-y select-none"
            >
              <div
                style={{
                  transform: `translate3d(${swipeOffsetX}px, 0, 0)`,
                  transition: swipeDragging ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="w-full h-full flex items-center justify-center"
              >
                {inspectedCapture.mediaType === 'video' && inspectedFullUrl.startsWith('blob:') ? (
                  <video
                    src={inspectedFullUrl}
                    controls
                    className="max-w-full max-h-full rounded-lg"
                  />
                ) : (
                  <img
                    src={inspectedFullUrl || inspectedCapture.thumbnailDataUrl}
                    alt={inspectedCapture.fileName}
                    draggable={false}
                    className="max-w-full max-h-full w-auto h-auto object-contain select-none"
                  />
                )}
              </div>

              {hasPrev && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectedCapture(filteredCaptures[currentIdx - 1]);
                  }}
                  aria-label="Foto anterior"
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              {hasNext && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectedCapture(filteredCaptures[currentIdx + 1]);
                  }}
                  aria-label="Foto siguiente"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Minimal Unboxed Metadata Footer (tap to view full details & notes) */}
            <button
              type="button"
              onClick={() => {
                setShareSheetOpen(false);
                setConfirmDeleteOpen(false);
                setInfoSheetOpen((v) => !v);
              }}
              className="px-3.5 py-2.5 bg-[#0A0C12]/95 border-t border-white/[0.08] text-left flex items-center justify-between gap-3 shrink-0 cursor-pointer hover:bg-white/[0.04] transition-colors"
            >
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-mono-tabular text-zinc-300 truncate">
                  <span className="font-semibold" style={{color: uiTheme.textOnDark}}>
                    {inspectedCapture.photoCode}
                  </span>
                  <span className="text-zinc-600"> · </span>
                  <span>{netDateFormatted}</span>
                  <span className="text-zinc-600"> · </span>
                  <span className="text-zinc-400">
                    {inspectedCapture.source === 'live_camera' ? 'Cámara GeoCam' : 'Álbum'}
                  </span>
                </p>
                {inspectedCapture.address && (
                  <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                    {inspectedCapture.address}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-zinc-300 hover:text-white shrink-0">
                <Info className="w-3.5 h-3.5 text-zinc-400" />
                <span>{infoSheetOpen ? 'Ocultar' : 'Detalles'}</span>
              </span>
            </button>

            {/* Secondary "Más opciones" Bottom Sheet (Guardar, Drive, Verificar, Enlace) */}
            {shareSheetOpen && (
              <div
                onClick={() => setShareSheetOpen(false)}
                className="fixed inset-0 z-60 bg-black/65 backdrop-blur-[2px] flex items-end justify-center"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-t-3xl bg-[#11141C] border-t border-white/[0.1] text-white px-4 pt-2.5 pb-6 space-y-3.5 shadow-2xl"
                >
                  {/* Grab Handle */}
                  <div className="w-10 h-1 rounded-full bg-white/20 mx-auto" />

                  <div className="flex items-center justify-between px-1">
                    <h4 className="text-[15px] font-bold tracking-tight text-white">
                      Más opciones
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShareSheetOpen(false)}
                      aria-label="Cerrar opciones"
                      className="w-8 h-8 rounded-full text-zinc-400 hover:bg-white/10 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Clean Divided Tap List Rows */}
                  <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] divide-y divide-white/[0.07] overflow-hidden">
                    <button
                      type="button"
                      disabled={sharingBusy}
                      onClick={async () => {
                        setShareSheetOpen(false);
                        await handleSaveCapturesToPhone([inspectedCapture]);
                      }}
                      className="w-full min-h-[48px] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/[0.09] text-left cursor-pointer transition-colors"
                    >
                      <Download className="w-4.5 h-4.5 text-zinc-300 shrink-0" />
                      <span className="text-[13.5px] font-medium text-zinc-100 flex-1">
                        Guardar en galería del celular
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShareSheetOpen(false);
                        onUploadCaptureToDrive(inspectedCapture);
                      }}
                      className="w-full min-h-[48px] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/[0.09] text-left cursor-pointer transition-colors"
                    >
                      <CloudUpload className="w-4.5 h-4.5 text-zinc-300 shrink-0" />
                      <span className="text-[13.5px] font-medium text-zinc-100 flex-1">
                        Subir a Google Drive
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const cap = inspectedCapture;
                        setShareSheetOpen(false);
                        setInspectedCapture(null);
                        onVerifyCapture(cap);
                      }}
                      className="w-full min-h-[48px] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/[0.09] text-left cursor-pointer transition-colors"
                    >
                      <ShieldCheck
                        className="w-4.5 h-4.5 shrink-0"
                        style={{color: uiTheme.textOnDark}}
                      />
                      <span className="text-[13.5px] font-medium text-zinc-100 flex-1">
                        Verificar autenticidad
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShareSheetOpen(false);
                        onCopyVerifyLink(inspectedCapture.photoCode);
                      }}
                      className="w-full min-h-[48px] px-4 py-3 flex items-center gap-3 hover:bg-white/[0.06] active:bg-white/[0.09] text-left cursor-pointer transition-colors"
                    >
                      <Link2 className="w-4.5 h-4.5 text-zinc-300 shrink-0" />
                      <span className="text-[13.5px] font-medium text-zinc-100 flex-1">
                        Copiar enlace de verificación
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Centered Delete Confirmation Dialog */}
            {confirmDeleteOpen && (
              <div
                onClick={() => setConfirmDeleteOpen(false)}
                className="fixed inset-0 z-60 bg-black/75 backdrop-blur-xs flex items-center justify-center p-5"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-xs rounded-2xl bg-[#111521] border border-white/[0.14] text-white p-5 shadow-2xl space-y-4 text-center"
                >
                  <div className="w-12 h-12 rounded-full bg-rose-500/15 border border-rose-400/30 text-rose-400 flex items-center justify-center mx-auto">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-base font-bold text-white">
                      {inspectedCapture.mediaType === 'video'
                        ? '¿Eliminar este video?'
                        : '¿Eliminar esta foto?'}
                    </h4>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      Esta acción eliminará la evidencia de la galería de forma permanente.
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="flex-1 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-sm font-semibold text-zinc-200 cursor-pointer active:scale-95 transition-all"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const id = inspectedCapture.id;
                        const nextCap =
                          filteredCaptures[currentIdx + 1] ||
                          filteredCaptures[currentIdx - 1] ||
                          null;
                        setConfirmDeleteOpen(false);
                        await onDeleteCapture(id);
                        setInspectedCapture(nextCap);
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-bold text-white cursor-pointer active:scale-95 transition-all shadow-lg shadow-rose-950/50"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Collapsible Compact Metadata & Notes Sheet */}
            {infoSheetOpen && (
              <div
                onClick={() => setInfoSheetOpen(false)}
                className="fixed inset-0 z-60 bg-black/60 flex items-end justify-center"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-t-3xl bg-white text-slate-900 p-4 pb-6 space-y-3 shadow-2xl max-h-[75vh] overflow-y-auto"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs font-extrabold text-slate-900 truncate">
                        {inspectedCapture.fileName}
                      </h4>
                      <p className="text-[11px] text-slate-500 truncate">
                        {inspectedCapture.authorName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInfoSheetOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Código:</span>
                      <span className="font-mono-tabular font-bold text-blue-700">
                        {inspectedCapture.photoCode}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Hora de red:</span>
                      <span className="font-mono-tabular text-slate-800">{netDateFormatted}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Origen:</span>
                      <span className="font-semibold text-emerald-700">
                        {inspectedCapture.source === 'live_camera'
                          ? 'Cámara directa GeoCam'
                          : 'Álbum'}
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-slate-200 text-slate-700 leading-snug">
                      {inspectedCapture.address || 'Sin dirección'}
                    </div>
                    {inspectedCapture.aiSummary && (
                      <div className="pt-1.5 border-t border-slate-200 text-blue-800">
                        <strong>IA ({inspectedCapture.aiVerdict}):</strong> {inspectedCapture.aiSummary}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Notas de evidencia
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={notesDraft}
                        onChange={(e) => setNotesDraft(e.target.value)}
                        placeholder="Agregar nota..."
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onUpdateCaptureNotes(inspectedCapture.id, notesDraft);
                          setInspectedCapture({...inspectedCapture, notes: notesDraft});
                        }}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                      >
                        Guardar
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Create Project Modal */}
      {showProjectModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-3.5">
            <h3 className="text-base font-bold text-slate-900">Nuevo Proyecto</h3>
            <input
              type="text"
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="Nombre del proyecto (ej. Subestación Norte)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={projCode}
                onChange={(e) => setProjCode(e.target.value.toUpperCase())}
                placeholder="Prefijo (ej. SUBN)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono-tabular"
              />
              <input
                type="text"
                value={projClient}
                onChange={(e) => setProjClient(e.target.value)}
                placeholder="Cliente (opcional)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <input
              type="url"
              value={projWebhook}
              onChange={(e) => setProjWebhook(e.target.value)}
              placeholder="Webhook HTTPS de salida (opcional)"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={projStrict}
                onChange={(e) => setProjStrict(e.target.checked)}
                className="w-4 h-4 accent-blue-700"
              />
              <span>Restringir solo a capturas directas de cámara en este proyecto</span>
            </label>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={creatingProj || !projName.trim()}
                onClick={async () => {
                  setCreatingProj(true);
                  try {
                    await onCreateProject({
                      name: projName,
                      codePrefix: projCode || 'PRJ',
                      clientName: projClient,
                      cameraOnlyStrict: projStrict,
                      webhookUrl: projWebhook,
                    });
                    setProjName('');
                    setProjCode('');
                    setProjClient('');
                    setProjWebhook('');
                    setProjStrict(false);
                    setShowProjectModal(false);
                  } finally {
                    setCreatingProj(false);
                  }
                }}
                className="flex-1 py-2.5 rounded-xl bg-blue-700 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {creatingProj ? 'Creando...' : 'Crear proyecto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
