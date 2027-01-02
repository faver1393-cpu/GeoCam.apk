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
  AlertCircle,
  BookOpen,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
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
  MessageSquare,
  MoreVertical,
  Pencil,
  Play,
  PlusCircle,
  RotateCcw,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Store,
  Table2,
  Trash2,
  Upload,
  UserMinus,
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
  TeamMessage,
  TeamRole,
  TeamTask,
  TeamTaskPriority,
  TeamTaskStatus,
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
import {IosSelect, IosSwitch} from './IosSelect';
import {
  ALBUM_BRAND_META,
  getPdvAssignedLeaders,
  isMemberAssignedToPdv,
  loadLocalNativeAlbumState,
  normalizeAlbumLeadersList,
  saveLocalNativeAlbumState,
  subscribeTeamAlbumPdvs,
  updateAlbumPdvLeadersDoc,
} from '../lib/nativeAlbumEngine';
import {
  createTeamTask,
  deleteTeamMessage,
  deleteTeamTask,
  sendTeamMessage,
  subscribeTeamMessages,
  subscribeTeamTasks,
  updateTeamTaskStatus,
} from '../lib/firebase';

interface TeamspaceViewProps {
  uiThemePreset?: UiThemePreset;
  initialTab?: 'gallery' | 'map' | 'sheet' | 'team';
  user?: User | null;
  activeTeam: Teamspace | null;
  members: TeamMember[];
  projects: Project[];
  captures: FieldCapture[];
  attendance: AttendanceLog[];
  currentUserId: string;
  currentUserName?: string;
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
  onAddMember: (input: {
    displayName: string;
    email?: string;
    role: Exclude<TeamRole, 'owner'>;
  }) => Promise<TeamMember | null>;
  onRemoveMember: (memberId: string) => Promise<void>;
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
  initialTab,
  user = null,
  activeTeam,
  members,
  projects,
  captures,
  attendance,
  currentUserId,
  currentUserName = '',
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
  onAddMember,
  onRemoveMember,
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
  const [tab, setTab] = useState<'gallery' | 'map' | 'sheet' | 'team'>(initialTab || 'gallery');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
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

  // Team Hub sub-navigation: Equipo y Puntos | Tareas y Funciones | Chat del Equipo
  const [teamSubTab, setTeamSubTab] = useState<'members' | 'tasks' | 'chat'>('members');

  // Direct Member Management (Add / Remove)
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<Exclude<TeamRole, 'owner'>>('field_tech');
  const [newMemberPdvId, setNewMemberPdvId] = useState('');
  const [addingMemberBusy, setAddingMemberBusy] = useState(false);
  const [memberToDelete, setMemberToDelete] = useState<TeamMember | null>(null);
  const [removingMemberBusy, setRemovingMemberBusy] = useState(false);

  // Team Tasks / Functions per Store
  const [teamTasks, setTeamTasks] = useState<TeamTask[]>([]);
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | TeamTaskStatus>('all');
  const [taskMemberFilter, setTaskMemberFilter] = useState<string>('all');
  const [taskTitleDraft, setTaskTitleDraft] = useState('');
  const [taskDescDraft, setTaskDescDraft] = useState('');
  const [taskAssigneeDraft, setTaskAssigneeDraft] = useState('');
  const [taskPdvDraft, setTaskPdvDraft] = useState('');
  const [taskPriorityDraft, setTaskPriorityDraft] = useState<TeamTaskPriority>('normal');
  const [taskDueDateDraft, setTaskDueDateDraft] = useState('');
  const [creatingTaskBusy, setCreatingTaskBusy] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<TeamTask | null>(null);

  // Team Real-Time Chat & Direct Messages
  const [teamMessages, setTeamMessages] = useState<TeamMessage[]>([]);
  const [chatRecipientId, setChatRecipientId] = useState<string>('ALL');
  const [chatInput, setChatInput] = useState('');
  const [chatPdvTag, setChatPdvTag] = useState('');
  const [sendingMsgBusy, setSendingMsgBusy] = useState(false);
  const chatScrollEndRef = useRef<HTMLDivElement>(null);

  const kmlInputRef = useRef<HTMLInputElement>(null);

  const currentMember = members.find((m) => m.uid === currentUserId);
  const currentUserRoleResolved: TeamRole =
    currentMember?.role ||
    (activeTeam?.ownerId === currentUserId ? 'owner' : 'field_tech');
  const resolvedCurrentUserName =
    currentUserName.trim() ||
    currentMember?.displayName ||
    user?.displayName ||
    currentUserEmail.split('@')[0] ||
    'Integrante';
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

  // Subscribe to Team Tasks (Cloud Firestore real-time or Local Mode storage)
  useEffect(() => {
    if (!activeTeam) {
      setTeamTasks([]);
      return;
    }
    if (isCloudTeam) {
      const unsub = subscribeTeamTasks(activeTeam.id, (list) => setTeamTasks(list));
      return () => unsub();
    }
    try {
      const raw = localStorage.getItem(`geocam_local_tasks_${activeTeam.id}`);
      setTeamTasks(raw ? (JSON.parse(raw) as TeamTask[]) : []);
    } catch {
      setTeamTasks([]);
    }
    return undefined;
  }, [activeTeam, isCloudTeam]);

  // Subscribe to Team Messages (Cloud Firestore real-time or Local Mode storage)
  useEffect(() => {
    if (!activeTeam) {
      setTeamMessages([]);
      return;
    }
    if (isCloudTeam) {
      const unsub = subscribeTeamMessages(activeTeam.id, (list) => setTeamMessages(list));
      return () => unsub();
    }
    try {
      const raw = localStorage.getItem(`geocam_local_messages_${activeTeam.id}`);
      setTeamMessages(raw ? (JSON.parse(raw) as TeamMessage[]) : []);
    } catch {
      setTeamMessages([]);
    }
    return undefined;
  }, [activeTeam, isCloudTeam]);

  const persistLocalTasks = (next: TeamTask[]) => {
    if (!activeTeam || isCloudTeam) return;
    try {
      localStorage.setItem(`geocam_local_tasks_${activeTeam.id}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const persistLocalMessages = (next: TeamMessage[]) => {
    if (!activeTeam || isCloudTeam) return;
    try {
      localStorage.setItem(`geocam_local_messages_${activeTeam.id}`, JSON.stringify(next));
    } catch {
      // ignore quota errors
    }
  };

  const handleCreateTeamTask = async () => {
    if (!activeTeam || !isAdmin || creatingTaskBusy) return;
    const cleanTitle = taskTitleDraft.trim();
    if (!cleanTitle) {
      onNotify('Escribe el título de la tarea o función.');
      return;
    }
    const targetMember =
      members.find((m) => m.uid === taskAssigneeDraft) ||
      members.find((m) => m.uid !== currentUserId) ||
      members[0];
    if (!targetMember) {
      onNotify('Agrega al menos un integrante al equipo primero.');
      return;
    }
    const targetPdv = albumPdvs.find((p) => p.id === taskPdvDraft) || null;
    setCreatingTaskBusy(true);
    try {
      if (isCloudTeam) {
        await createTeamTask(activeTeam.id, {
          title: cleanTitle,
          description: taskDescDraft.trim(),
          pdvId: targetPdv?.id || '',
          pdvName: targetPdv?.nombrePdv || '',
          assigneeId: targetMember.uid,
          assigneeName: targetMember.displayName,
          assigneeEmail: targetMember.email || '',
          priority: taskPriorityDraft,
          dueDate: taskDueDateDraft,
          createdBy: currentUserId,
          createdByName: resolvedCurrentUserName,
        });
      } else {
        const nowIso = new Date().toISOString();
        const created: TeamTask = {
          id: `tsk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          teamId: activeTeam.id,
          title: cleanTitle,
          description: taskDescDraft.trim(),
          pdvId: targetPdv?.id || '',
          pdvName: targetPdv?.nombrePdv || '',
          assigneeId: targetMember.uid,
          assigneeName: targetMember.displayName,
          assigneeEmail: (targetMember.email || '').toLowerCase(),
          priority: taskPriorityDraft,
          status: 'pending',
          dueDate: taskDueDateDraft,
          createdBy: currentUserId,
          createdByName: resolvedCurrentUserName,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };
        setTeamTasks((prev) => {
          const next = [created, ...prev];
          persistLocalTasks(next);
          return next;
        });
      }
      setTaskTitleDraft('');
      setTaskDescDraft('');
      setTaskDueDateDraft('');
      setTaskPriorityDraft('normal');
      onNotify(
        `Función asignada a ${targetMember.displayName}${targetPdv ? ` (${targetPdv.nombrePdv})` : ''}.`,
      );
    } catch (err) {
      console.error(err);
      onNotify('No se pudo asignar la tarea.');
    } finally {
      setCreatingTaskBusy(false);
    }
  };

  const handleUpdateTaskStatus = async (task: TeamTask, nextStatus: TeamTaskStatus) => {
    if (!activeTeam) return;
    try {
      if (isCloudTeam) {
        await updateTeamTaskStatus(activeTeam.id, task.id, nextStatus);
      } else {
        setTeamTasks((prev) => {
          const next = prev.map((t) =>
            t.id === task.id ? {...t, status: nextStatus, updatedAtIso: new Date().toISOString()} : t,
          );
          persistLocalTasks(next);
          return next;
        });
      }
      onNotify(
        nextStatus === 'completed'
          ? `Tarea "${task.title}" marcada como completada.`
          : nextStatus === 'in_progress'
          ? `Tarea "${task.title}" en curso.`
          : `Tarea "${task.title}" reabierta.`,
      );
    } catch (err) {
      console.error(err);
      onNotify('No se pudo actualizar el estado de la tarea.');
    }
  };

  const handleConfirmDeleteTask = async () => {
    if (!activeTeam || !taskToDelete) return;
    const target = taskToDelete;
    setTaskToDelete(null);
    try {
      if (isCloudTeam) {
        await deleteTeamTask(activeTeam.id, target.id);
      } else {
        setTeamTasks((prev) => {
          const next = prev.filter((t) => t.id !== target.id);
          persistLocalTasks(next);
          return next;
        });
      }
      onNotify('Tarea eliminada.');
    } catch (err) {
      console.error(err);
      onNotify('No se pudo eliminar la tarea.');
    }
  };

  const handleSendChatMessage = async () => {
    if (!activeTeam || sendingMsgBusy) return;
    const cleanText = chatInput.trim();
    if (!cleanText) return;
    const targetMember =
      chatRecipientId === 'ALL' ? null : members.find((m) => m.uid === chatRecipientId) || null;
    setSendingMsgBusy(true);
    try {
      if (isCloudTeam) {
        await sendTeamMessage(activeTeam.id, {
          senderId: currentUserId,
          senderName: resolvedCurrentUserName,
          senderRole: currentUserRoleResolved,
          recipientId: targetMember ? targetMember.uid : 'ALL',
          recipientName: targetMember?.displayName || 'Todo el equipo',
          recipientEmail: targetMember?.email || '',
          text: cleanText,
          relatedPdvName: chatPdvTag,
        });
      } else {
        const localMsg: TeamMessage = {
          id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          teamId: activeTeam.id,
          senderId: currentUserId,
          senderName: resolvedCurrentUserName,
          senderRole: currentUserRoleResolved,
          recipientId: targetMember ? targetMember.uid : 'ALL',
          recipientName: targetMember?.displayName || 'Todo el equipo',
          recipientEmail: (targetMember?.email || '').toLowerCase(),
          text: cleanText,
          relatedPdvName: chatPdvTag,
          createdAtIso: new Date().toISOString(),
        };
        setTeamMessages((prev) => {
          const next = [...prev, localMsg];
          persistLocalMessages(next);
          return next;
        });
      }
      setChatInput('');
    } catch (err) {
      console.error(err);
      onNotify('No se pudo enviar el mensaje.');
    } finally {
      setSendingMsgBusy(false);
    }
  };

  const handleDeleteChatMessage = async (msg: TeamMessage) => {
    if (!activeTeam) return;
    try {
      if (isCloudTeam) {
        await deleteTeamMessage(activeTeam.id, msg.id);
      } else {
        setTeamMessages((prev) => {
          const next = prev.filter((m) => m.id !== msg.id);
          persistLocalMessages(next);
          return next;
        });
      }
    } catch (err) {
      console.error(err);
      onNotify('No se pudo eliminar el mensaje.');
    }
  };

  const activeChatMember = useMemo(
    () => (chatRecipientId === 'ALL' ? null : members.find((m) => m.uid === chatRecipientId) || null),
    [chatRecipientId, members],
  );

  const visibleChatMessages = useMemo(() => {
    if (chatRecipientId === 'ALL') {
      return teamMessages.filter((m) => !m.recipientId || m.recipientId === 'ALL');
    }
    const targetEmail = (activeChatMember?.email || '').trim().toLowerCase();
    const myEmail = currentUserEmail.trim().toLowerCase();
    return teamMessages.filter((m) => {
      if (!m.recipientId || m.recipientId === 'ALL') return false;
      const sentByMeToTarget =
        m.senderId === currentUserId &&
        (m.recipientId === chatRecipientId ||
          (targetEmail && (m.recipientEmail || '').toLowerCase() === targetEmail));
      const sentByTargetToMe =
        m.senderId === chatRecipientId &&
        (m.recipientId === currentUserId ||
          (myEmail && (m.recipientEmail || '').toLowerCase() === myEmail));
      // Admins inspecting a conversation with a pre-added member also see messages addressed to them
      const adminSentToTarget =
        isAdmin &&
        (m.recipientId === chatRecipientId ||
          (targetEmail && (m.recipientEmail || '').toLowerCase() === targetEmail));
      return sentByMeToTarget || sentByTargetToMe || adminSentToTarget;
    });
  }, [teamMessages, chatRecipientId, activeChatMember, currentUserId, currentUserEmail, isAdmin]);

  useEffect(() => {
    if (tab === 'team' && teamSubTab === 'chat') {
      chatScrollEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [visibleChatMessages.length, tab, teamSubTab, chatRecipientId]);

  const filteredTasks = useMemo(() => {
    const myEmail = currentUserEmail.trim().toLowerCase();
    return teamTasks.filter((t) => {
      // Non-admin field techs see tasks assigned to them or created by them
      if (!isAdmin) {
        const assignedToMe =
          t.assigneeId === currentUserId ||
          (myEmail && t.assigneeEmail && t.assigneeEmail.toLowerCase() === myEmail) ||
          t.createdBy === currentUserId;
        if (!assignedToMe) return false;
      }
      if (taskStatusFilter !== 'all' && t.status !== taskStatusFilter) return false;
      if (taskMemberFilter !== 'all' && t.assigneeId !== taskMemberFilter) return false;
      return true;
    });
  }, [teamTasks, isAdmin, currentUserId, currentUserEmail, taskStatusFilter, taskMemberFilter]);

  const pendingTasksCount = useMemo(
    () => teamTasks.filter((t) => t.status !== 'completed').length,
    [teamTasks],
  );

  const handleAddStoreLeader = async (pdv: AlbumPdvRecord, targetMemberUid: string) => {
    if (!activeTeam || !isAdmin || !targetMemberUid) return;
    const member = members.find((m) => m.uid === targetMemberUid);
    if (!member) return;
    const currentLeaders = getPdvAssignedLeaders(pdv, members);
    const nextNormalized = normalizeAlbumLeadersList(
      [
        ...currentLeaders,
        {
          uid: member.uid,
          email: (member.email || '').trim().toLowerCase(),
          name: member.displayName || member.email || 'Líder',
        },
      ],
      members,
    );
    setAssigningPdvId(pdv.id);
    try {
      if (isCloudTeam) {
        await updateAlbumPdvLeadersDoc(activeTeam.id, pdv.id, nextNormalized.leaders, members);
      } else {
        const localState = loadLocalNativeAlbumState();
        const updatedPdvs = localState.pdvs.map((item) =>
          item.id === pdv.id
            ? {
                ...item,
                assignedUserId: nextNormalized.assignedUserId,
                assignedEmail: nextNormalized.assignedEmail,
                assignedName: nextNormalized.assignedName,
                assignedUserIds: nextNormalized.assignedUserIds,
                assignedEmails: nextNormalized.assignedEmails,
                assignedNames: nextNormalized.assignedNames,
                updatedAtIso: new Date().toISOString(),
              }
            : item,
        );
        saveLocalNativeAlbumState({...localState, pdvs: updatedPdvs});
        setAlbumPdvs(updatedPdvs);
      }
      onNotify(`${member.displayName} agregado como encargado de "${pdv.nombrePdv}".`);
    } catch (err) {
      console.error(err);
      onNotify('No se pudo agregar el encargado a la tienda.');
    } finally {
      setAssigningPdvId(null);
    }
  };

  const handleRemoveStoreLeader = async (
    pdv: AlbumPdvRecord,
    target: {uid?: string; email?: string; name?: string},
  ) => {
    if (!activeTeam || !isAdmin) return;
    const currentLeaders = getPdvAssignedLeaders(pdv, members);
    const remaining = currentLeaders.filter(
      (l) =>
        !(
          (target.uid && l.uid === target.uid) ||
          (target.email && l.email && l.email.toLowerCase() === target.email.toLowerCase())
        ),
    );
    const nextNormalized = normalizeAlbumLeadersList(remaining, members);
    setAssigningPdvId(pdv.id);
    try {
      if (isCloudTeam) {
        await updateAlbumPdvLeadersDoc(activeTeam.id, pdv.id, nextNormalized.leaders, members);
      } else {
        const localState = loadLocalNativeAlbumState();
        const updatedPdvs = localState.pdvs.map((item) =>
          item.id === pdv.id
            ? {
                ...item,
                assignedUserId: nextNormalized.assignedUserId,
                assignedEmail: nextNormalized.assignedEmail,
                assignedName: nextNormalized.assignedName,
                assignedUserIds: nextNormalized.assignedUserIds,
                assignedEmails: nextNormalized.assignedEmails,
                assignedNames: nextNormalized.assignedNames,
                updatedAtIso: new Date().toISOString(),
              }
            : item,
        );
        saveLocalNativeAlbumState({...localState, pdvs: updatedPdvs});
        setAlbumPdvs(updatedPdvs);
      }
      onNotify(`Se quitó a ${target.name || target.email || 'el encargado'} de "${pdv.nombrePdv}".`);
    } catch (err) {
      console.error(err);
      onNotify('No se pudo quitar el encargado de la tienda.');
    } finally {
      setAssigningPdvId(null);
    }
  };

  const getStoresForMember = (member: TeamMember): AlbumPdvRecord[] => {
    return albumPdvs.filter((p) => isMemberAssignedToPdv(p, member));
  };

  const filteredDistrictStores = useMemo(() => {
    const q = storeSearchQuery.trim().toLowerCase();
    if (!q) return albumPdvs;
    return albumPdvs.filter((p) => {
      const leadersStr = getPdvAssignedLeaders(p, members)
        .map((l) => `${l.name} ${l.email}`)
        .join(' ');
      const hay = `${p.nombrePdv} ${p.codigoPdv} ${p.ciudad} ${p.marca} ${leadersStr}`.toLowerCase();
      return hay.includes(q);
    });
  }, [albumPdvs, storeSearchQuery, members]);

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

  // Push Android Back guard whenever gallery viewer / sheets / multi-select / team modals open
  useEffect(() => {
    if (
      inspectedCapture ||
      confirmDeleteOpen ||
      shareSheetOpen ||
      infoSheetOpen ||
      selectionMode ||
      searchPanelOpen ||
      addMemberOpen ||
      Boolean(memberToDelete) ||
      Boolean(taskToDelete) ||
      teamModal !== 'none'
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
    addMemberOpen,
    memberToDelete,
    taskToDelete,
    teamModal,
  ]);

  // Handle Android physical Back button cleanly inside Gallery & Team Hub
  useEffect(() => {
    const onBack = (e: Event) => {
      if (memberToDelete) {
        e.preventDefault();
        setMemberToDelete(null);
      } else if (taskToDelete) {
        e.preventDefault();
        setTaskToDelete(null);
      } else if (addMemberOpen) {
        e.preventDefault();
        setAddMemberOpen(false);
      } else if (teamModal !== 'none') {
        e.preventDefault();
        setTeamModal('none');
      } else if (confirmDeleteOpen) {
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
  }, [
    memberToDelete,
    taskToDelete,
    addMemberOpen,
    teamModal,
    confirmDeleteOpen,
    shareSheetOpen,
    infoSheetOpen,
    inspectedCapture,
    selectionMode,
    searchPanelOpen,
  ]);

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
    <div className="h-full overflow-y-auto bg-[#F2F2F7] p-4 sm:p-6">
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

              <div className="inline-flex items-center ios-segmented-light shrink-0">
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
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        activeTab
                          ? 'ios-segmented-thumb-light'
                          : 'text-slate-600 hover:text-slate-900 rounded-[10px]'
                      }`}
                    >
                      <Icon
                        className="w-3.5 h-3.5"
                        style={activeTab ? {color: uiTheme.primary} : undefined}
                      />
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
          <div className="ios-grouped-card p-3 flex flex-wrap items-center gap-2.5 shadow-xs">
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
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm gc-focus"
              />
            </div>

            <button
              type="button"
              disabled={aiSearching || !searchQuery.trim()}
              onClick={handleAiSmartSearch}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl gc-btn-primary text-xs font-semibold disabled:opacity-45 cursor-pointer shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{aiSearching ? 'Buscando...' : 'Búsqueda IA'}</span>
            </button>

            <IosSelect
              variant="compact"
              ariaLabel="Filtrar por proyecto"
              menuTitle="Proyecto"
              value={projectFilter}
              onChange={(val) => setProjectFilter(val)}
              options={[
                {value: 'all', label: 'Todos los proyectos'},
                ...projects.map((p) => ({value: p.id, label: p.name})),
              ]}
            />

            <IosSelect
              variant="compact"
              ariaLabel="Filtrar tipo de archivo"
              menuTitle="Tipo de evidencia"
              value={mediaFilter}
              onChange={(val) => setMediaFilter(val as 'all' | 'photo' | 'video')}
              options={[
                {value: 'all', label: 'Fotos y videos'},
                {value: 'photo', label: 'Solo fotos'},
                {value: 'video', label: 'Solo videos'},
              ]}
            />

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
          <div className="gc-surface-soft rounded-xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-900">
            <span>
              <strong className="gc-text-accent">Búsqueda IA:</strong> {aiReason || `${aiMatchedIds.length} resultados`}
            </span>
            <button
              type="button"
              onClick={() => {
                setAiMatchedIds(null);
                setAiReason('');
              }}
              className="font-semibold underline gc-text-accent cursor-pointer"
            >
              Limpiar
            </button>
          </div>
        )}

        {/* TAB 1: GALERÍA */}
        {tab === 'gallery' && (
          <>
            {filteredCaptures.length > 0 && selectionMode && (
              <div className="ios-grouped-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 shadow-sm">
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
              <div className="ios-grouped-card p-10 text-center">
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
            <div className="ios-grouped-card p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <Layers className="w-4 h-4 gc-icon-accent" />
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl gc-btn-primary text-xs font-semibold cursor-pointer shadow-xs"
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
                        <div className="w-10 h-10 rounded-xl overflow-hidden border-2 border-white shadow-lg gc-bg-accent cursor-pointer">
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
                            className="w-full py-1.5 rounded-lg gc-btn-primary text-xs font-semibold cursor-pointer"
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
          <div className="ios-grouped-card overflow-hidden">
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl gc-btn-primary text-xs font-semibold cursor-pointer shadow-xs"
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
                      className="hover:bg-slate-50 cursor-pointer"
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
                      <td className="py-2 px-3 font-mono-tabular font-semibold gc-text-accent">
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
              <div className="ios-grouped-card overflow-hidden shadow-2xs">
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

                  {/* Quick Connected Hub Shortcuts (Álbum, Checklists, Mapa) — Symmetric Tonal Icons */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {onOpenPhotoAlbum && (
                      <button
                        type="button"
                        onClick={() => onOpenPhotoAlbum()}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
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
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white transition-colors text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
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
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white transition-colors text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl gc-icon-tile flex items-center justify-center shrink-0">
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

            {/* Team Sub-Navigation Bar: Apple iOS UISegmentedControl */}
            <div className="ios-segmented-light grid grid-cols-3 gap-1">
              {(
                [
                  {
                    id: 'members',
                    label: 'Equipo y Puntos',
                    count: members.length,
                    icon: Users,
                  },
                  {
                    id: 'tasks',
                    label: 'Tareas y Funciones',
                    count: pendingTasksCount,
                    icon: ClipboardList,
                  },
                  {
                    id: 'chat',
                    label: 'Chat del Equipo',
                    count: teamMessages.length,
                    icon: MessageSquare,
                  },
                ] as const
              ).map((sub) => {
                const SubIcon = sub.icon;
                const active = teamSubTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setTeamSubTab(sub.id)}
                    className={`min-h-[40px] px-2.5 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      active
                        ? 'ios-segmented-thumb-light'
                        : 'text-slate-600 hover:text-slate-900 rounded-[10px]'
                    }`}
                  >
                    <SubIcon
                      className="w-3.5 h-3.5 shrink-0"
                      style={active ? {color: uiTheme.primary} : undefined}
                    />
                    <span className="truncate">{sub.label}</span>
                    {sub.count > 0 && (
                      <span
                        className={`text-[10px] font-semibold font-mono-tabular shrink-0 ${
                          active ? 'text-slate-500' : 'text-slate-400'
                        }`}
                      >
                        {sub.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* SUB-TAB A: INTEGRANTES, TIENDAS Y PROYECTOS */}
            {teamSubTab === 'members' && (
              <>
            {/* Members & Their Assigned Stores + District PDV Overview */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Integrantes, Correos y Tiendas Asignadas */}
              <div className="ios-grouped-card p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Integrantes y Puntos Asignados ({members.length})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Agrega, gestiona o elimina personas y asigna sus puntos de venta.
                    </p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setNewMemberName('');
                        setNewMemberEmail('');
                        setNewMemberRole('field_tech');
                        setNewMemberPdvId('');
                        setAddMemberOpen(true);
                      }}
                      style={{background: uiTheme.activeBg}}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-white text-xs font-bold shadow-xs cursor-pointer active:scale-95 transition-transform"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Agregar persona</span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-100">
                  {members.map((m) => {
                    const memberStores = getStoresForMember(m);
                    const unassignedOrOtherStores = albumPdvs.filter(
                      (p) => !memberStores.some((ms) => ms.id === p.id),
                    );
                    const memberOpenTasks = teamTasks.filter(
                      (t) => t.assigneeId === m.uid && t.status !== 'completed',
                    ).length;
                    const canDeleteMember =
                      isAdmin && m.role !== 'owner' && m.uid !== activeTeam?.ownerId && m.uid !== currentUserId;
                    return (
                      <div key={m.uid} className="py-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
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
                                    : 'Sin correo registrado')}
                              </span>
                            </p>
                            {memberOpenTasks > 0 && (
                              <p className="text-[11px] font-semibold mt-1" style={{color: uiTheme.textOnLight}}>
                                {memberOpenTasks}{' '}
                                {memberOpenTasks === 1 ? 'tarea activa asignada' : 'tareas activas asignadas'}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isAdmin && m.role !== 'owner' ? (
                              <IosSelect
                                variant="compact"
                                menuAlign="right"
                                ariaLabel={`Rol de ${m.displayName}`}
                                menuTitle="Rol del integrante"
                                value={m.role}
                                onChange={(val) => onUpdateMemberRole(m.uid, val as TeamRole)}
                                options={[
                                  {value: 'admin', label: 'Admin'},
                                  {value: 'supervisor', label: 'Supervisor'},
                                  {value: 'field_tech', label: 'Líder de tienda'},
                                ]}
                              />
                            ) : (
                              <span
                                className="text-xs font-bold px-2.5 py-1 rounded-lg border"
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
                            {canDeleteMember && (
                              <button
                                type="button"
                                onClick={() => setMemberToDelete(m)}
                                title={`Eliminar a ${m.displayName}`}
                                aria-label={`Eliminar a ${m.displayName}`}
                                className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Quick Action Row per Member: Mensaje directo + Asignar tarea */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {m.uid !== currentUserId && (
                            <button
                              type="button"
                              onClick={() => {
                                setChatRecipientId(m.uid);
                                setTeamSubTab('chat');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              <MessageSquare className="w-3 h-3" style={{color: uiTheme.primary}} />
                              <span>Mensaje</span>
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setTaskAssigneeDraft(m.uid);
                                if (memberStores[0]) setTaskPdvDraft(memberStores[0].id);
                                setTeamSubTab('tasks');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              <ClipboardList className="w-3 h-3" style={{color: uiTheme.primary}} />
                              <span>Asignar función</span>
                            </button>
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
                            <IosSelect
                              variant="tinted"
                              searchable={unassignedOrOtherStores.length > 5}
                              disabled={assigningPdvId !== null}
                              menuTitle="Asignar punto de venta"
                              placeholder="+ Asignar tienda"
                              value=""
                              onChange={(pdvId) => {
                                const targetPdv = albumPdvs.find((p) => p.id === pdvId);
                                if (targetPdv) handleAddStoreLeader(targetPdv, m.uid);
                              }}
                              options={unassignedOrOtherStores.map((p) => ({
                                value: p.id,
                                label: p.nombrePdv,
                                subtitle: p.codigoPdv,
                              }))}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tiendas del Distrito (conectadas directo al Álbum de Fotos) */}
              <div className="ios-grouped-card p-5 space-y-4">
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
                      const pdvLeaders = getPdvAssignedLeaders(pdv, members);
                      const availableToAdd = members.filter(
                        (m) =>
                          !pdvLeaders.some(
                            (l) =>
                              l.uid === m.uid ||
                              (m.email && l.email && l.email.toLowerCase() === m.email.toLowerCase()),
                          ),
                      );
                      return (
                        <div
                          key={pdv.id}
                          className="py-3 flex flex-col gap-2.5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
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
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isAdmin && availableToAdd.length > 0 && (
                                <IosSelect
                                  variant="tinted"
                                  menuAlign="right"
                                  searchable={availableToAdd.length > 5}
                                  disabled={assigningPdvId === pdv.id}
                                  menuTitle="Agregar encargado"
                                  placeholder="+ Encargado"
                                  value=""
                                  onChange={(uid) => {
                                    if (uid) handleAddStoreLeader(pdv, uid);
                                  }}
                                  options={availableToAdd.map((m) => ({
                                    value: m.uid,
                                    label: m.displayName,
                                    subtitle: m.email || undefined,
                                  }))}
                                  className="max-w-[175px]"
                                />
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

                          {/* Assigned Leaders / Encargados row */}
                          <div className="flex flex-wrap items-center gap-1.5 pl-4">
                            {pdvLeaders.length > 0 ? (
                              pdvLeaders.map((leader) => (
                                <span
                                  key={leader.email || leader.uid}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                                >
                                  <span className="truncate max-w-[180px]">
                                    {leader.name || leader.email}
                                  </span>
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      disabled={assigningPdvId === pdv.id}
                                      onClick={() => handleRemoveStoreLeader(pdv, leader)}
                                      aria-label={`Quitar a ${leader.name || leader.email}`}
                                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  )}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-slate-400">Sin encargados asignados</span>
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
            <div className="ios-grouped-card p-5 space-y-4">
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
              </>
            )}

            {/* SUB-TAB B: TAREAS Y FUNCIONES POR PUNTO */}
            {teamSubTab === 'tasks' && (
              <div className="space-y-4">
                {isAdmin && (
                  <div className="ios-grouped-card p-5 space-y-4 shadow-2xs">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        Asignar función o tarea por punto
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Asigna tareas operativas, visitas o responsabilidades específicas a cada
                        integrante por punto de venta.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Título de la tarea o función *
                        </label>
                        <input
                          type="text"
                          value={taskTitleDraft}
                          onChange={(e) => setTaskTitleDraft(e.target.value)}
                          placeholder="Ej. Revisar exhibición vitrina y enviar álbum"
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3 py-2 text-sm gc-focus"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Responsable *
                        </label>
                        <IosSelect
                          searchable={members.length > 5}
                          menuTitle="Responsable de tarea"
                          placeholder="Seleccionar integrante..."
                          value={taskAssigneeDraft}
                          onChange={(val) => setTaskAssigneeDraft(val)}
                          options={members.map((m) => ({
                            value: m.uid,
                            label: `${m.displayName}${m.role === 'owner' ? ' (Líder)' : ''}`,
                            subtitle: m.email || undefined,
                          }))}
                          className="w-full"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Punto de Venta (PDV)
                        </label>
                        <IosSelect
                          searchable={albumPdvs.length > 5}
                          menuTitle="Punto de Venta"
                          value={taskPdvDraft}
                          onChange={(val) => setTaskPdvDraft(val)}
                          options={[
                            {value: '', label: 'General / Sin punto específico'},
                            ...albumPdvs.map((p) => ({
                              value: p.id,
                              label: p.nombrePdv,
                              subtitle: p.codigoPdv,
                            })),
                          ]}
                          className="w-full"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Instrucciones / Detalle de la función
                        </label>
                        <textarea
                          rows={2}
                          value={taskDescDraft}
                          onChange={(e) => setTaskDescDraft(e.target.value)}
                          placeholder="Detalla qué debe revisar, entregar o reportar en el punto..."
                          className="w-full rounded-[13px] border border-black/[0.1] bg-[#F2F2F7]/70 focus:bg-white px-3.5 py-2.5 text-sm resize-none gc-focus"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Prioridad
                        </label>
                        <IosSelect
                          menuTitle="Prioridad"
                          value={taskPriorityDraft}
                          onChange={(val) => setTaskPriorityDraft(val as TeamTaskPriority)}
                          options={[
                            {value: 'normal', label: 'Normal', dotColor: '#34C759'},
                            {value: 'high', label: 'Alta', dotColor: '#FF9500'},
                            {value: 'urgent', label: 'Urgente', dotColor: '#FF3B30'},
                          ]}
                          className="w-full"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          Fecha límite (opcional)
                        </label>
                        <input
                          type="date"
                          value={taskDueDateDraft}
                          onChange={(e) => setTaskDueDateDraft(e.target.value)}
                          className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 gc-focus"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={creatingTaskBusy || !taskTitleDraft.trim()}
                        onClick={handleCreateTeamTask}
                        style={{background: uiTheme.activeBg}}
                        className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-bold shadow-xs disabled:opacity-45 cursor-pointer active:scale-95 transition-transform"
                      >
                        <ClipboardList className="w-4 h-4" />
                        <span>{creatingTaskBusy ? 'Asignando...' : 'Asignar tarea al equipo'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Filter bar + Tasks List */}
                <div className="ios-grouped-card p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="inline-flex ios-segmented-light flex-wrap">
                      {(
                        [
                          {id: 'all', label: 'Todas'},
                          {id: 'pending', label: 'Pendientes'},
                          {id: 'in_progress', label: 'En curso'},
                          {id: 'completed', label: 'Completadas'},
                        ] as const
                      ).map((f) => {
                        const active = taskStatusFilter === f.id;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setTaskStatusFilter(f.id)}
                            className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                              active
                                ? 'ios-segmented-thumb-light'
                                : 'text-slate-600 hover:text-slate-900 rounded-[10px]'
                            }`}
                          >
                            {f.label}
                          </button>
                        );
                      })}
                    </div>

                    {isAdmin && members.length > 1 && (
                      <IosSelect
                        variant="compact"
                        menuAlign="right"
                        menuTitle="Filtrar por integrante"
                        value={taskMemberFilter}
                        onChange={(val) => setTaskMemberFilter(val)}
                        options={[
                          {value: 'all', label: 'Todos los integrantes'},
                          ...members.map((m) => ({value: m.uid, label: m.displayName})),
                        ]}
                      />
                    )}
                  </div>

                  {filteredTasks.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center space-y-2">
                      <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="text-sm font-bold text-slate-700">
                        Sin tareas registradas en esta vista
                      </p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {isAdmin
                          ? 'Crea la primera función o tarea arriba para asignarla a cualquier integrante y punto de venta.'
                          : 'Cuando el administrador te asigne funciones o tareas para tu punto aparecerán aquí.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredTasks.map((task) => {
                        const myEmail = currentUserEmail.trim().toLowerCase();
                        const canChangeStatus =
                          isAdmin ||
                          task.assigneeId === currentUserId ||
                          (myEmail &&
                            task.assigneeEmail &&
                            task.assigneeEmail.toLowerCase() === myEmail);
                        const isDone = task.status === 'completed';
                        return (
                          <div
                            key={task.id}
                            className={`rounded-xl border p-4 transition-colors ${
                              isDone
                                ? 'bg-slate-50/70 border-slate-200/80'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p
                                    className={`text-sm font-bold ${
                                      isDone ? 'line-through text-slate-500' : 'text-slate-900'
                                    }`}
                                  >
                                    {task.title}
                                  </p>
                                  {task.priority === 'urgent' && !isDone && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-[10px] font-extrabold uppercase">
                                      <AlertCircle className="w-3 h-3" />
                                      Urgente
                                    </span>
                                  )}
                                  {task.priority === 'high' && !isDone && (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-extrabold uppercase">
                                      Alta
                                    </span>
                                  )}
                                </div>

                                {task.description && (
                                  <p className="text-xs text-slate-600 whitespace-pre-line">
                                    {task.description}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-500 font-medium">
                                  <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                    <Users className="w-3.5 h-3.5 text-slate-400" />
                                    {task.assigneeName}
                                  </span>
                                  {task.pdvName && (
                                    <span className="inline-flex items-center gap-1">
                                      <Store className="w-3.5 h-3.5 text-slate-400" />
                                      {task.pdvName}
                                    </span>
                                  )}
                                  {task.dueDate && (
                                    <span className="inline-flex items-center gap-1 font-mono-tabular">
                                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                      Límite: {task.dueDate}
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    {task.status === 'completed'
                                      ? 'Completada'
                                      : task.status === 'in_progress'
                                      ? 'En curso'
                                      : 'Pendiente'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {canChangeStatus && task.status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateTaskStatus(task, 'in_progress')}
                                    className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                                  >
                                    <Play className="w-3.5 h-3.5" style={{color: uiTheme.primary}} />
                                    <span>Iniciar</span>
                                  </button>
                                )}
                                {canChangeStatus && !isDone && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateTaskStatus(task, 'completed')}
                                    style={{background: uiTheme.activeBg}}
                                    className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-white text-xs font-bold cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Completar</span>
                                  </button>
                                )}
                                {canChangeStatus && isDone && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateTaskStatus(task, 'pending')}
                                    className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>Reabrir</span>
                                  </button>
                                )}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => setTaskToDelete(task)}
                                    title="Eliminar tarea"
                                    aria-label="Eliminar tarea"
                                    className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-400 hover:text-red-600 flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* SUB-TAB C: CHAT Y MENSAJES DEL EQUIPO */}
            {teamSubTab === 'chat' && (
              <div className="ios-grouped-card overflow-hidden shadow-2xs grid grid-cols-1 lg:grid-cols-12 min-h-[520px]">
                {/* Left Channel & Member Picker */}
                <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/60 p-3.5 space-y-2.5">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 px-1">
                    Canales y Mensajes Directos
                  </p>

                  <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-x-visible pb-1 lg:pb-0">
                    {/* General Team Channel */}
                    {(() => {
                      const active = chatRecipientId === 'ALL';
                      const generalCount = teamMessages.filter(
                        (m) => !m.recipientId || m.recipientId === 'ALL',
                      ).length;
                      return (
                        <button
                          type="button"
                          onClick={() => setChatRecipientId('ALL')}
                          style={
                            active
                              ? {
                                  backgroundColor: uiTheme.softBg,
                                  borderColor: uiTheme.softBorder,
                                  color: uiTheme.primaryDeep,
                                }
                              : undefined
                          }
                          className={`min-h-[44px] shrink-0 lg:w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'font-bold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              style={active ? {background: uiTheme.activeBg} : undefined}
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                active ? 'text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              <Users className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate">Canal General</p>
                              <p className="text-[10px] opacity-75 truncate">Todo el equipo</p>
                            </div>
                          </div>
                          {generalCount > 0 && (
                            <span className="text-[10px] font-mono-tabular font-bold px-1.5 py-0.5 rounded-md bg-white/80 text-slate-600 shrink-0">
                              {generalCount}
                            </span>
                          )}
                        </button>
                      );
                    })()}

                    {/* Direct Messages per Member */}
                    {members
                      .filter((m) => m.uid !== currentUserId)
                      .map((m) => {
                        const active = chatRecipientId === m.uid;
                        const targetEmail = (m.email || '').trim().toLowerCase();
                        const dmCount = teamMessages.filter(
                          (msg) =>
                            msg.recipientId &&
                            msg.recipientId !== 'ALL' &&
                            (msg.senderId === m.uid ||
                              msg.recipientId === m.uid ||
                              (targetEmail &&
                                (msg.recipientEmail || '').toLowerCase() === targetEmail)),
                        ).length;
                        return (
                          <button
                            key={m.uid}
                            type="button"
                            onClick={() => setChatRecipientId(m.uid)}
                            style={
                              active
                                ? {
                                    backgroundColor: uiTheme.softBg,
                                    borderColor: uiTheme.softBorder,
                                    color: uiTheme.primaryDeep,
                                  }
                                : undefined
                            }
                            className={`min-h-[44px] shrink-0 lg:w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                              active
                                ? 'font-bold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                style={active ? {background: uiTheme.activeBg} : undefined}
                                className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-extrabold shrink-0 ${
                                  active ? 'text-white' : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {(m.displayName || 'I')[0].toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold truncate max-w-[140px]">
                                  {m.displayName}
                                </p>
                                <p className="text-[10px] opacity-75 truncate">
                                  {m.role === 'owner'
                                    ? 'Líder'
                                    : m.role === 'admin'
                                    ? 'Admin'
                                    : m.role === 'supervisor'
                                    ? 'Supervisor'
                                    : 'Líder de tienda'}
                                </p>
                              </div>
                            </div>
                            {dmCount > 0 && (
                              <span className="text-[10px] font-mono-tabular font-bold px-1.5 py-0.5 rounded-md bg-white/80 text-slate-600 shrink-0">
                                {dmCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>

                {/* Right Conversation Stage */}
                <div className="lg:col-span-8 flex flex-col h-[520px]">
                  {/* Conversation Header */}
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-white shrink-0">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-slate-900 truncate">
                        {activeChatMember
                          ? `Mensaje directo · ${activeChatMember.displayName}`
                          : `Canal General · ${activeTeam?.name || 'Equipo'}`}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {activeChatMember
                          ? activeChatMember.email || 'Comunicación directa con este integrante'
                          : `${members.length} integrantes conectados en tiempo real`}
                      </p>
                    </div>
                  </div>

                  {/* Messages Feed */}
                  <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F7F9FC]">
                    {visibleChatMessages.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2">
                        <MessageSquare className="w-9 h-9 text-slate-300" />
                        <p className="text-sm font-bold text-slate-700">
                          {activeChatMember
                            ? `Inicia una conversación con ${activeChatMember.displayName}`
                            : 'Sin mensajes en el Canal General'}
                        </p>
                        <p className="text-xs text-slate-500 max-w-xs">
                          Envía avisos, novedades de tiendas o instrucciones operativas al instante.
                        </p>
                      </div>
                    ) : (
                      visibleChatMessages.map((msg) => {
                        const isMine = msg.senderId === currentUserId;
                        const canDeleteMsg = isMine || isAdmin;
                        const timeLabel = new Date(msg.createdAtIso).toLocaleTimeString('es-CO', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        });
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                          >
                            <div
                              style={isMine ? {background: uiTheme.activeBg} : undefined}
                              className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-2xs ${
                                isMine
                                  ? 'text-white rounded-br-md'
                                  : 'bg-white border border-slate-200 text-slate-800 rounded-bl-md'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-3 mb-1">
                                <span
                                  className={`text-[11px] font-bold ${
                                    isMine ? 'text-white/90' : 'text-slate-900'
                                  }`}
                                >
                                  {isMine ? 'Tú' : msg.senderName}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-[10px] font-mono-tabular ${
                                      isMine ? 'text-white/75' : 'text-slate-400'
                                    }`}
                                  >
                                    {timeLabel}
                                  </span>
                                  {canDeleteMsg && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteChatMessage(msg)}
                                      aria-label="Eliminar mensaje"
                                      className={`opacity-70 hover:opacity-100 cursor-pointer ${
                                        isMine ? 'text-white' : 'text-slate-400 hover:text-red-500'
                                      }`}
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {msg.relatedPdvName && (
                                <p
                                  className={`text-[10px] font-bold mb-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${
                                    isMine
                                      ? 'bg-white/15 text-white'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  <Store className="w-3 h-3" />
                                  {msg.relatedPdvName}
                                </p>
                              )}

                              <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                                {msg.text}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={chatScrollEndRef} />
                  </div>

                  {/* Composer */}
                  <div className="p-3 border-t border-slate-200 bg-white space-y-2 shrink-0">
                    {albumPdvs.length > 0 && (
                      <IosSelect
                        variant="compact"
                        searchable={albumPdvs.length > 5}
                        leadingIcon={<Store className="w-3.5 h-3.5 text-slate-500" />}
                        menuTitle="Etiquetar punto de venta"
                        value={chatPdvTag}
                        onChange={(val) => setChatPdvTag(val)}
                        options={[
                          {value: '', label: 'Etiquetar punto de venta (opcional)'},
                          ...albumPdvs.map((p) => ({
                            value: p.nombrePdv,
                            label: p.nombrePdv,
                            subtitle: p.codigoPdv,
                          })),
                        ]}
                        className="w-full sm:w-auto sm:max-w-[280px]"
                      />
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendChatMessage();
                          }
                        }}
                        placeholder={
                          activeChatMember
                            ? `Escribe un mensaje para ${activeChatMember.displayName}...`
                            : 'Escribe un mensaje para todo el equipo...'
                        }
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 focus:bg-white px-3.5 py-2.5 text-sm gc-focus"
                      />
                      <button
                        type="button"
                        disabled={sendingMsgBusy || !chatInput.trim()}
                        onClick={handleSendChatMessage}
                        style={{background: uiTheme.activeBg}}
                        className="min-h-[44px] px-4 rounded-xl text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer active:scale-95 transition-transform shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">Enviar</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Add Member Modal (Administrator direct member creation) */}
            {addMemberOpen && (
              <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
                <div className="ios-modal-card max-w-md w-full p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">
                        Agregar integrante al equipo
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Registra a la persona y asígnale su rol y punto de venta de una vez.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddMemberOpen(false)}
                      className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Nombre completo *
                      </label>
                      <input
                        type="text"
                        value={newMemberName}
                        onChange={(e) => setNewMemberName(e.target.value)}
                        placeholder="Ej. María Fernanda López"
                        className="w-full min-h-[42px] ios-input px-3.5 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Correo Google (opcional, recomendado)
                      </label>
                      <input
                        type="email"
                        value={newMemberEmail}
                        onChange={(e) => setNewMemberEmail(e.target.value)}
                        placeholder="Ej. maria.lopez@gmail.com"
                        className="w-full min-h-[42px] ios-input px-3.5 py-2 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Rol</label>
                        <IosSelect
                          menuTitle="Rol del integrante"
                          value={newMemberRole}
                          onChange={(val) =>
                            setNewMemberRole(val as Exclude<TeamRole, 'owner'>)
                          }
                          options={[
                            {value: 'field_tech', label: 'Líder de tienda'},
                            {value: 'supervisor', label: 'Supervisor'},
                            {value: 'admin', label: 'Administrador'},
                          ]}
                          className="w-full"
                        />
                      </div>
                      {albumPdvs.length > 0 && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Tienda inicial (opcional)
                          </label>
                          <IosSelect
                            searchable={albumPdvs.length > 5}
                            menuTitle="Tienda inicial"
                            value={newMemberPdvId}
                            onChange={(val) => setNewMemberPdvId(val)}
                            options={[
                              {value: '', label: 'Sin asignar aún'},
                              ...albumPdvs.map((p) => ({
                                value: p.id,
                                label: p.nombrePdv,
                                subtitle: p.codigoPdv,
                              })),
                            ]}
                            className="w-full"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setAddMemberOpen(false)}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={addingMemberBusy || !newMemberName.trim()}
                      onClick={async () => {
                        setAddingMemberBusy(true);
                        try {
                          const created = await onAddMember({
                            displayName: newMemberName.trim(),
                            email: newMemberEmail.trim() || undefined,
                            role: newMemberRole,
                          });
                          if (created && newMemberPdvId) {
                            const targetPdv = albumPdvs.find((p) => p.id === newMemberPdvId);
                            if (targetPdv && activeTeam) {
                              const currentLeaders = getPdvAssignedLeaders(targetPdv, members);
                              const nextNormalized = normalizeAlbumLeadersList(
                                [
                                  ...currentLeaders,
                                  {
                                    uid: created.uid,
                                    email: (created.email || '').toLowerCase(),
                                    name: created.displayName,
                                  },
                                ],
                                [...members, created],
                              );
                              if (isCloudTeam) {
                                await updateAlbumPdvLeadersDoc(
                                  activeTeam.id,
                                  targetPdv.id,
                                  nextNormalized.leaders,
                                  [...members, created],
                                );
                              } else {
                                const localState = loadLocalNativeAlbumState();
                                const updatedPdvs = localState.pdvs.map((item) =>
                                  item.id === targetPdv.id
                                    ? {
                                        ...item,
                                        assignedUserId: nextNormalized.assignedUserId,
                                        assignedEmail: nextNormalized.assignedEmail,
                                        assignedName: nextNormalized.assignedName,
                                        assignedUserIds: nextNormalized.assignedUserIds,
                                        assignedEmails: nextNormalized.assignedEmails,
                                        assignedNames: nextNormalized.assignedNames,
                                        updatedAtIso: new Date().toISOString(),
                                      }
                                    : item,
                                );
                                saveLocalNativeAlbumState({...localState, pdvs: updatedPdvs});
                                setAlbumPdvs(updatedPdvs);
                              }
                            }
                          }
                          setAddMemberOpen(false);
                        } finally {
                          setAddingMemberBusy(false);
                        }
                      }}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      {addingMemberBusy ? 'Guardando...' : 'Agregar'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Confirm Delete Member Modal */}
            {memberToDelete && (
              <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
                <div className="ios-modal-card max-w-sm w-full p-6 space-y-4 text-center">
                  <div className="space-y-1.5">
                    <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">
                      ¿Eliminar a {memberToDelete.displayName}?
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Esta persona dejará de formar parte del equipo activo. Podrás volver a
                      invitarla o agregarla en cualquier momento.
                    </p>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setMemberToDelete(null)}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={removingMemberBusy}
                      onClick={async () => {
                        setRemovingMemberBusy(true);
                        try {
                          await onRemoveMember(memberToDelete.uid);
                          setMemberToDelete(null);
                        } finally {
                          setRemovingMemberBusy(false);
                        }
                      }}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full bg-[#FF3B30] hover:bg-[#e03228] text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {removingMemberBusy ? 'Eliminando...' : 'Eliminar'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Confirm Delete Task Modal */}
            {taskToDelete && (
              <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
                <div className="ios-modal-card max-w-sm w-full p-6 space-y-4 text-center">
                  <div className="space-y-1.5">
                    <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">¿Eliminar esta tarea?</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Se eliminará &ldquo;{taskToDelete.title}&rdquo; del tablero de funciones del
                      equipo.
                    </p>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setTaskToDelete(null)}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteTask}
                      className="flex-1 min-h-[44px] py-2.5 rounded-full bg-[#FF3B30] hover:bg-[#e03228] text-white text-sm font-semibold cursor-pointer"
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Create / Join Team Sub-modal inside Teamspace */}
            {teamModal !== 'none' && (
              <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
                <div className="ios-modal-card max-w-sm w-full p-6">
                  {teamModal === 'create' ? (
                    <>
                      <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Crear Equipo Nuevo</h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Crea un espacio compartido con su propio código de invitación y checklists.
                      </p>
                      <div className="mt-4 space-y-2.5">
                        <input
                          type="text"
                          placeholder="Nombre del equipo (ej. Visitas PDV Centro)"
                          value={newTeamName}
                          onChange={(e) => setNewTeamName(e.target.value)}
                          className="w-full ios-input px-3.5 py-2.5 text-sm"
                        />
                        <input
                          type="text"
                          placeholder="Empresa (opcional)"
                          value={newTeamCompany}
                          onChange={(e) => setNewTeamCompany(e.target.value)}
                          className="w-full ios-input px-3.5 py-2.5 text-sm"
                        />
                      </div>
                      {teamModalError && (
                        <p className="mt-2 text-xs text-[#FF3B30]">{teamModalError}</p>
                      )}
                      <div className="mt-5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setTeamModal('none')}
                          className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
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
                          className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          {teamModalBusy ? 'Creando...' : 'Crear'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Unirse a un equipo</h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Pega el código de invitación compartido por el administrador del equipo.
                      </p>
                      <input
                        type="text"
                        placeholder="Ej. A7K9P2QX"
                        value={joinCodeDraft}
                        onChange={(e) => setJoinCodeDraft(e.target.value.toUpperCase())}
                        className="mt-4 w-full ios-input px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider"
                      />
                      {teamModalError && (
                        <p className="mt-2 text-xs text-[#FF3B30]">{teamModalError}</p>
                      )}
                      <div className="mt-5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setTeamModal('none')}
                          className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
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
                          className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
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
                className="fixed inset-0 z-60 ios-modal-backdrop flex items-end justify-center"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-t-[28px] ios-sheet-card text-slate-900 px-4 pt-2.5 pb-6 space-y-3 max-h-[75vh] overflow-y-auto"
                >
                  <div className="ios-grabber" />
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">
                        {inspectedCapture.fileName}
                      </h4>
                      <p className="text-[11px] text-slate-500 truncate">
                        {inspectedCapture.authorName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInfoSheetOpen(false)}
                      className="w-8 h-8 rounded-full ios-bar-btn-light flex items-center justify-center text-slate-600 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-[11px] space-y-1.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Código:</span>
                      <span className="font-mono-tabular font-bold gc-text-accent">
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
                      <div className="pt-1.5 border-t border-slate-200 gc-text-accent">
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
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs gc-focus"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await onUpdateCaptureNotes(inspectedCapture.id, notesDraft);
                          setInspectedCapture({...inspectedCapture, notes: notesDraft});
                        }}
                        className="px-3.5 py-2 rounded-xl gc-btn-primary text-xs font-semibold cursor-pointer"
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
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-md w-full p-6 space-y-3.5">
            <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">Nuevo Proyecto</h3>
            <input
              type="text"
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="Nombre del proyecto (ej. Subestación Norte)"
              className="w-full ios-input px-3.5 py-2.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                value={projCode}
                onChange={(e) => setProjCode(e.target.value.toUpperCase())}
                placeholder="Prefijo (ej. SUBN)"
                className="ios-input px-3 py-2 text-sm font-mono-tabular"
              />
              <input
                type="text"
                value={projClient}
                onChange={(e) => setProjClient(e.target.value)}
                placeholder="Cliente (opcional)"
                className="ios-input px-3 py-2 text-sm"
              />
            </div>
            <input
              type="url"
              value={projWebhook}
              onChange={(e) => setProjWebhook(e.target.value)}
              placeholder="Webhook HTTPS de salida (opcional)"
              className="w-full ios-input px-3.5 py-2.5 text-sm"
            />
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs font-medium text-slate-700 leading-snug">
                Restringir solo a capturas directas de cámara en este proyecto
              </span>
              <IosSwitch
                checked={projStrict}
                onChange={setProjStrict}
                ariaLabel="Restringir solo a capturas directas de cámara"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
                className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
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
                className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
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
