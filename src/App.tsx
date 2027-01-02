import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ClipboardCheck,
  Clock,
  CloudUpload,
  Copy,
  FileText,
  Images,
  LayoutDashboard,
  RefreshCw,
  ScanLine,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  DEFAULT_CAMERA_SETTINGS,
  DEFAULT_WATERMARK_SECTION_ORDER,
  TEMPLATE_PRESETS,
  type AlbumPdvRecord,
  type AppProfileMode,
  type AppSection,
  type AttendanceEventType,
  type AttendanceLog,
  type CameraMode,
  type CameraSettings,
  type ChecklistDraftState,
  type ChecklistPhotoPhase,
  type ChecklistRun,
  type CorporateProfile,
  type FieldCapture,
  type KmlOverlayLayer,
  type Project,
  type TeamMember,
  type TeamNotificationItem,
  type TeamRole,
  type Teamspace,
  type TelemetrySnapshot,
  type WatermarkTemplate,
} from './types/geocam';
import {
  addTeamMemberManually,
  createNewTeamspace,
  createProjectDoc,
  deleteCaptureDoc,
  ensureUserProfileAndTeam,
  getDriveAccessToken,
  initGeoCamAuth,
  joinTeamByInviteCode,
  loadTeamWorkspaceData,
  loadUserTeams,
  removeTeamMember,
  saveAttendanceLogDoc,
  saveCaptureAndLedger,
  saveChecklistRunDoc,
  signInWithGoogleWorkspace,
  signOutGeoCam,
  subscribeTeamChecklists,
  subscribeTeamMembers,
  switchActiveTeam,
  testFirestoreConnection,
  updateCaptureDoc,
  updateMemberRole,
  updateProjectDoc,
  updateTeamSettings,
} from './lib/firebase';
import {compressDataUrlThumbnail} from './lib/watermarkRenderer';
import {
  buildGeoCamAppShareMessage,
  renderGeoCamPromoCardBlob,
  savePhotoToDeviceGallery,
  shareAppPromoNatively,
} from './lib/deviceMedia';
import geocamShareBgUrl from './assets/images/geocam_share_card_1798477989112.jpg';
import {
  calibrateNetworkClock,
  computeBlobSha256,
  fetchLiveWeather,
  fetchNearbyPdvServer,
  formatSpanishDateParts,
  generatePhotoCode14,
  getClockDriftSeconds,
  getEstimatedNetworkDate,
  haversineDistanceMeters,
  matchRegisteredPdvsToLocation,
  resolveSmartPdvName,
  reverseGeocodeServer,
} from './lib/telemetry';
import {loadLocalNativeAlbumState, subscribeTeamAlbumPdvs} from './lib/nativeAlbumEngine';
import {
  deleteLocalMedia,
  enqueueOfflineCapture,
  getLocalMedia,
  getOfflineQueue,
  removeFromOfflineQueue,
  saveLocalMedia,
} from './lib/offlineDb';
import {uploadBlobToGoogleDrive} from './lib/exporters';
import {AuthLanding} from './components/AuthLanding';
import {CameraView} from './components/CameraView';
import {LeftDrawer} from './components/LeftDrawer';
import {TemplateSheets} from './components/TemplateSheets';
import {AnnotateModal} from './components/AnnotateModal';
import {TeamspaceView} from './components/TeamspaceView';
import {ChecklistMode} from './components/ChecklistMode';
import {AttendanceMode} from './components/AttendanceMode';
import {VerificationCenter} from './components/VerificationCenter';
import {ReportsExportView} from './components/ReportsExportView';
import {SettingsView} from './components/SettingsView';
import {
  PhotoAlbumView,
  type AlbumCameraBinding,
  type PendingAlbumCapture,
} from './components/PhotoAlbumView';
import {DocumentScannerView} from './components/DocumentScannerView';
import {
  LocalCardSetupModal,
  ONBOARDING_RESUME_WORKSPACE_KEY,
} from './components/LocalCardSetupModal';
import {ProfileModeGate} from './components/ProfileModeGate';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {
  CURRENT_APP_VERSION,
  CURRENT_RELEASE_CHANGES,
  CURRENT_RELEASE_NOTES,
  applyOtaUpdate,
  checkForOtaUpdate,
  detectJustUpdatedFromVersion,
  getPublicApkDownloadUrl,
  getPublicAppUrl,
  markCurrentVersionSeen,
  type OtaCheckResult,
} from './lib/otaUpdater';
import {
  applyAppIconChoice,
  applyUiThemeCssVars,
  getAppIconOption,
  getUiTheme,
  pushGeoCamBackGuard,
} from './lib/uiTheme';

import {getDefaultBrandLogo, isCorporateBrandTemplate} from './components/LiveWatermarkHud';

const SETTINGS_STORAGE_KEY = 'geocam_camera_settings_v1';
const TEMPLATE_STORAGE_KEY = 'geocam_active_template_v1';
const SAVED_TEMPLATES_STORAGE_KEY = 'geocam_saved_templates_v1';
const CORPORATE_PROFILE_KEY = 'geocam_corporate_profile_v1';
const CHECKLIST_DRAFT_STORAGE_KEY = 'geocam_checklist_draft_v1';
const SEEN_NOTIF_KEYS_STORAGE_KEY = 'geocam_seen_notif_keys_v1';
const LOCAL_MODE_STORAGE_KEY = 'geocam_local_mode_v1';
const LOCAL_WORKSPACE_STORAGE_KEY = 'geocam_local_workspace_v1';
const LOCAL_TEAM_MEMBERS_STORAGE_KEY = 'geocam_local_team_members_v1';
const LOCAL_CARD_ONBOARDED_KEY = 'geocam_local_card_onboarded_v1';

function loadLocalTeamMembers(teamId: string, ownerName: string, ownerEmail = ''): TeamMember[] {
  const owner: TeamMember = {
    uid: 'local_device_user',
    teamId,
    displayName: ownerName.trim() || 'Usuario Local',
    email: ownerEmail.trim() || undefined,
    role: 'owner',
  };
  try {
    const raw = localStorage.getItem(LOCAL_TEAM_MEMBERS_STORAGE_KEY);
    if (!raw) return [owner];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [owner];
    const others = (parsed as TeamMember[]).filter(
      (m) => m && m.uid && m.uid !== 'local_device_user',
    );
    return [owner, ...others];
  } catch {
    return [owner];
  }
}

interface LocalWorkspaceSnapshot {
  team: Teamspace;
  projects: Project[];
  captures: FieldCapture[];
  attendance: AttendanceLog[];
  checklists: ChecklistRun[];
}

function createDefaultLocalWorkspace(): LocalWorkspaceSnapshot {
  const localTeam: Teamspace = {
    id: 'local_team',
    name: 'Espacio Local',
    ownerId: 'local_device_user',
    inviteCode: 'LOCAL',
    cameraOnlyStrict: false,
    companyName: 'Dispositivo Local',
  };
  const localProject: Project = {
    id: 'local_proj',
    teamId: 'local_team',
    name: 'Proyecto General',
    codePrefix: 'LOC',
    clientName: 'Trabajo Local',
    status: 'active',
    cameraOnlyStrict: false,
    createdBy: 'local_device_user',
  };
  return {
    team: localTeam,
    projects: [localProject],
    captures: [],
    attendance: [],
    checklists: [],
  };
}

function loadLocalWorkspace(): LocalWorkspaceSnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_WORKSPACE_STORAGE_KEY);
    if (!raw) return createDefaultLocalWorkspace();
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceSnapshot>;
    const fallback = createDefaultLocalWorkspace();
    return {
      team: parsed.team || fallback.team,
      projects:
        Array.isArray(parsed.projects) && parsed.projects.length > 0
          ? parsed.projects
          : fallback.projects,
      captures: Array.isArray(parsed.captures) ? parsed.captures : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      checklists: Array.isArray(parsed.checklists) ? parsed.checklists : [],
    };
  } catch {
    return createDefaultLocalWorkspace();
  }
}

const EMPTY_CHECKLIST_DRAFT: ChecklistDraftState = {
  open: false,
  locationName: '',
  title: '',
  assigneeId: '',
  description: '',
  gpsAddress: '',
  postalCode: '',
  plusCode: '',
  items: [],
};

function loadChecklistDraft(): ChecklistDraftState {
  try {
    const raw = sessionStorage.getItem(CHECKLIST_DRAFT_STORAGE_KEY);
    if (!raw) return {...EMPTY_CHECKLIST_DRAFT};
    const parsed = JSON.parse(raw) as Partial<ChecklistDraftState>;
    return {
      ...EMPTY_CHECKLIST_DRAFT,
      ...parsed,
      items: Array.isArray(parsed.items) ? parsed.items : [],
    };
  } catch {
    return {...EMPTY_CHECKLIST_DRAFT};
  }
}

function loadSeenNotifKeys(): string[] {
  try {
    const raw = localStorage.getItem(SEEN_NOTIF_KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-200) : [];
  } catch {
    return [];
  }
}

function loadCorporateProfile(): CorporateProfile {
  try {
    const raw = localStorage.getItem(CORPORATE_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CorporateProfile>;
      return {
        title: parsed.title ?? '',
        fullName: parsed.fullName ?? '',
        phone: parsed.phone ?? '',
        email: parsed.email ?? '',
        avatarDataUrl: parsed.avatarDataUrl ?? '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {title: '', fullName: '', phone: '', email: '', avatarDataUrl: ''};
}

function hydrateTemplate(parsed: Partial<WatermarkTemplate>): WatermarkTemplate {
  const base = TEMPLATE_PRESETS[parsed.id || 'time_location'] || TEMPLATE_PRESETS.time_location;
  const isBrand = isCorporateBrandTemplate(base.id);
  const needsBrandCardUpgrade = isBrand && parsed.businessCard?.showPhone === undefined;
  const customCardLogo = parsed.businessCard?.logoDataUrl || '';
  const isNone = base.id === 'none';

  const rawOrder = Array.isArray(parsed.sectionOrder) ? parsed.sectionOrder : [];
  const hydratedOrder = [...rawOrder];
  for (const key of DEFAULT_WATERMARK_SECTION_ORDER) {
    if (!hydratedOrder.includes(key)) hydratedOrder.push(key);
  }

  return {
    ...base,
    ...parsed,
    ...(needsBrandCardUpgrade
      ? {
          bgStyle: 'scrim' as const,
          opacity: 0.66,
          showPersonName: false,
        }
      : {}),
    // Mandatory evidence fields are always enabled on active templates
    ...(isNone
      ? {}
      : {
          showTime: true,
          showLocation: true,
          showWeather: true,
          showPhotoCode: true,
        }),
    sectionOrder: hydratedOrder,
    photoCodePosition: parsed.photoCodePosition || 'right',
    customFields: Array.isArray(parsed.customFields)
      ? parsed.customFields
      : base.customFields.map((f) => ({...f})),
    businessCard: {
      ...base.businessCard,
      ...(parsed.businessCard || {}),
      ...(needsBrandCardUpgrade ? {enabled: true, showPhone: true, showEmail: true} : {}),
      ...(isBrand && !customCardLogo.startsWith('data:image/')
        ? {logoDataUrl: getDefaultBrandLogo(base.id)}
        : {}),
    },
  };
}

const THEME_COOKIE_MINT_MIGRATION_KEY = 'geocam_theme_v2_cookie_mint_migrated';

function loadStoredSettings(): CameraSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CAMERA_SETTINGS;
    const merged: CameraSettings = {...DEFAULT_CAMERA_SETTINGS, ...JSON.parse(raw)};
    if (localStorage.getItem(THEME_COOKIE_MINT_MIGRATION_KEY) !== '1') {
      localStorage.setItem(THEME_COOKIE_MINT_MIGRATION_KEY, '1');
      if (!merged.uiTheme || merged.uiTheme === 'popsy_magenta') {
        merged.uiTheme = 'cookie_mint';
      }
      if (!merged.appIconColor || merged.appIconColor === 'magenta') {
        merged.appIconColor = 'verde';
      }
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return DEFAULT_CAMERA_SETTINGS;
  }
}

function loadStoredTemplate(): WatermarkTemplate {
  try {
    const raw = localStorage.getItem(TEMPLATE_STORAGE_KEY);
    if (!raw) return hydrateTemplate(TEMPLATE_PRESETS.time_location);
    return hydrateTemplate(JSON.parse(raw) as Partial<WatermarkTemplate>);
  } catch {
    return hydrateTemplate(TEMPLATE_PRESETS.time_location);
  }
}

function loadSavedTemplates(): WatermarkTemplate[] {
  try {
    const raw = localStorage.getItem(SAVED_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => hydrateTemplate(item as Partial<WatermarkTemplate>));
  } catch {
    return [];
  }
}

export default function App() {
  // Public ?verify=CODE & ?join=INVITECODE deep link support
  const urlVerifyCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('verify')?.trim().toUpperCase() || ''
      : '';

  const [pendingJoinCode, setPendingJoinCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const fromUrl = new URLSearchParams(window.location.search)
      .get('join')
      ?.trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '');
    if (fromUrl && fromUrl.length >= 6) {
      try {
        sessionStorage.setItem('geocam_pending_join', fromUrl);
        localStorage.setItem('geocam_pending_join_v1', fromUrl);
      } catch {
        // ignore
      }
      return fromUrl;
    }
    try {
      return (
        sessionStorage.getItem('geocam_pending_join') ||
        localStorage.getItem('geocam_pending_join_v1') ||
        ''
      );
    } catch {
      return '';
    }
  });

  // Auth & Workspace State — Opens directly into Camera (local-first; Google Sign-In available inside the app)
  const initialLocalWs = useRef<LocalWorkspaceSnapshot | null>(null);
  if (!initialLocalWs.current) {
    initialLocalWs.current = loadLocalWorkspace();
  }
  const [authReady, setAuthReady] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [localModeEnabled, setLocalModeEnabled] = useState<boolean>(true);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');

  const [teams, setTeams] = useState<Teamspace[]>(() => [initialLocalWs.current!.team]);
  const [activeTeam, setActiveTeam] = useState<Teamspace | null>(() => initialLocalWs.current!.team);
  const [members, setMembers] = useState<TeamMember[]>(() => {
    const prof = loadCorporateProfile();
    return loadLocalTeamMembers(
      initialLocalWs.current!.team.id,
      prof.fullName.trim() || 'Usuario Local',
      prof.email.trim(),
    );
  });
  const [projects, setProjects] = useState<Project[]>(() => initialLocalWs.current!.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => initialLocalWs.current!.projects[0]?.id || 'local_proj',
  );
  const [captures, setCaptures] = useState<FieldCapture[]>(() => initialLocalWs.current!.captures);
  const [attendance, setAttendance] = useState<AttendanceLog[]>(() => initialLocalWs.current!.attendance);
  const [checklists, setChecklists] = useState<ChecklistRun[]>(() => initialLocalWs.current!.checklists);
  const [kmlLayers, setKmlLayers] = useState<KmlOverlayLayer[]>([]);
  const [albumPdvs, setAlbumPdvs] = useState<AlbumPdvRecord[]>(
    () => loadLocalNativeAlbumState(initialLocalWs.current!.team.id).pdvs,
  );

  // Navigation & UI Modals
  const [section, setSection] = useState<AppSection>(urlVerifyCode ? 'verify' : 'camera');
  const [cameraMode, setCameraMode] = useState<CameraMode>('photo');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [templateSheetMode, setTemplateSheetMode] = useState<
    'closed' | 'catalog' | 'editor' | 'business_card'
  >('closed');

  const [settings, setSettings] = useState<CameraSettings>(loadStoredSettings);
  const [corporateProfile, setCorporateProfile] = useState<CorporateProfile>(loadCorporateProfile);
  const corporateProfileRef = useRef<CorporateProfile>(corporateProfile);
  corporateProfileRef.current = corporateProfile;
  const [onboardingInitialStep, setOnboardingInitialStep] = useState<'card' | 'workspace'>(() => {
    try {
      return localStorage.getItem(ONBOARDING_RESUME_WORKSPACE_KEY) === '1' ? 'workspace' : 'card';
    } catch {
      return 'card';
    }
  });
  const [showLocalCardSetup, setShowLocalCardSetup] = useState<boolean>(() => {
    try {
      if (localStorage.getItem(ONBOARDING_RESUME_WORKSPACE_KEY) === '1') return true;
      if (
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('join')?.trim()
      ) {
        return true;
      }
      if (localStorage.getItem(LOCAL_CARD_ONBOARDED_KEY) === '1') return false;
      const prof = loadCorporateProfile();
      return !prof.fullName.trim() && !prof.phone.trim() && !prof.email.trim();
    } catch {
      return false;
    }
  });
  const [template, setTemplate] = useState<WatermarkTemplate>(loadStoredTemplate);
  const [savedTemplates, setSavedTemplates] = useState<WatermarkTemplate[]>(loadSavedTemplates);
  const [previewCode, setPreviewCode] = useState<string>(() => generatePhotoCode14());

  // Cross-mode bindings
  const [checklistBinding, setChecklistBinding] = useState<{
    checklistId: string;
    checklistTitle: string;
    stepId: string;
    stepLabel: string;
    phase: ChecklistPhotoPhase;
  } | null>(null);
  const [checklistDraft, setChecklistDraft] = useState<ChecklistDraftState>(loadChecklistDraft);
  const [selectedChecklistFromNotif, setSelectedChecklistFromNotif] = useState<string | null>(null);
  const [seenNotifKeys, setSeenNotifKeys] = useState<string[]>(loadSeenNotifKeys);
  const prevChecklistsMapRef = useRef<Map<string, ChecklistRun>>(new Map());
  const checklistSubSeededTeamRef = useRef<string>('');
  const [attendanceBinding, setAttendanceBinding] = useState<{
    eventType: AttendanceEventType;
    label: string;
  } | null>(null);
  const [albumBinding, setAlbumBinding] = useState<AlbumCameraBinding | null>(null);
  const [pendingAlbumCapture, setPendingAlbumCapture] = useState<PendingAlbumCapture | null>(null);
  const [albumFocusPdvId, setAlbumFocusPdvId] = useState<string | null>(null);
  const [teamspaceInitialTab, setTeamspaceInitialTab] = useState<
    'gallery' | 'map' | 'sheet' | 'team'
  >('gallery');
  const [verifyTargetCapture, setVerifyTargetCapture] = useState<FieldCapture | null>(null);
  const [annotateTarget, setAnnotateTarget] = useState<{
    capture: FieldCapture;
    imageUrl: string;
  } | null>(null);

  // Google Drive Mandatory Confirmation Modal
  const [driveConfirmQueue, setDriveConfirmQueue] = useState<FieldCapture[] | null>(null);
  const [driveUploading, setDriveUploading] = useState(false);

  // Network, Offline Queue, Quota Banner & Toasts
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [otaUpdate, setOtaUpdate] = useState<OtaCheckResult | null>(null);
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [otaApplying, setOtaApplying] = useState(false);
  const [otaAutoCountdown, setOtaAutoCountdown] = useState<number | null>(null);
  const [otaCountdownPaused, setOtaCountdownPaused] = useState(false);
  const [justUpdatedFrom, setJustUpdatedFrom] = useState<string | null>(() =>
    detectJustUpdatedFromVersion(),
  );
  const [shareAppModalOpen, setShareAppModalOpen] = useState(false);
  const [shareAppBusy, setShareAppBusy] = useState(false);
  const [sharePromoPreviewUrl, setSharePromoPreviewUrl] = useState<string>('');
  const sharePromoBlobRef = useRef<Blob | null>(null);
  const lastOtaPollAtRef = useRef<number>(0);

  // Live Telemetry
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    deviceTimeIso: new Date().toISOString(),
    networkTimeIso: new Date().toISOString(),
    clockDriftSec: 0,
    lat: null,
    lng: null,
    accuracyM: null,
    altitudeM: null,
    azimuthDeg: null,
    address: 'Buscando ubicación GPS...',
    streetAddress: '',
    city: '',
    state: '',
    postalCode: '',
    plusCode: '',
    detectedPlaceName: '',
    detectedMallName: '',
    nearbyPlaces: [],
    weather: '',
    gpsStatus: 'searching',
  });
  const lastGeoLookupRef = useRef<{lat: number; lng: number; at: number} | null>(null);
  const latestCoordsRef = useRef<{lat: number; lng: number} | null>(null);
  const manualPdvOverrideRef = useRef<string | null>(null);
  const lastAutoPdvRef = useRef<string>('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(''), 3600);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Sync global CSS custom properties with active UI theme color
  useEffect(() => {
    applyUiThemeCssVars(settings.uiTheme);
  }, [settings.uiTheme]);

  // Listen for Google Maps Demo Key Quota Exceeded events
  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Android Physical Back Button & Browser History In-App Navigation Cascade
  const sectionHistoryRef = useRef<AppSection[]>([]);
  const prevSectionRef = useRef<AppSection>(section);
  const lastRootBackAtRef = useRef<number>(0);
  const backStateRef = useRef({
    section,
    cameraMode,
    drawerOpen,
    templateSheetMode,
    hasAnnotate: Boolean(annotateTarget),
    hasDriveConfirm: Boolean(driveConfirmQueue),
    showLocalCardSetup,
    shareAppModalOpen,
  });

  useEffect(() => {
    backStateRef.current = {
      section,
      cameraMode,
      drawerOpen,
      templateSheetMode,
      hasAnnotate: Boolean(annotateTarget),
      hasDriveConfirm: Boolean(driveConfirmQueue),
      showLocalCardSetup,
      shareAppModalOpen,
    };
  }, [
    section,
    cameraMode,
    drawerOpen,
    templateSheetMode,
    annotateTarget,
    driveConfirmQueue,
    showLocalCardSetup,
    shareAppModalOpen,
  ]);

  useEffect(() => {
    const prev = prevSectionRef.current;
    if (prev !== section) {
      if (section !== 'camera') {
        sectionHistoryRef.current = [...sectionHistoryRef.current.slice(-10), prev];
      } else {
        sectionHistoryRef.current = [];
      }
      prevSectionRef.current = section;
      pushGeoCamBackGuard();
    }
  }, [section]);

  useEffect(() => {
    if (
      drawerOpen ||
      templateSheetMode !== 'closed' ||
      Boolean(annotateTarget) ||
      Boolean(driveConfirmQueue) ||
      showLocalCardSetup ||
      shareAppModalOpen
    ) {
      pushGeoCamBackGuard();
    }
  }, [
    drawerOpen,
    templateSheetMode,
    annotateTarget,
    driveConfirmQueue,
    showLocalCardSetup,
    shareAppModalOpen,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.history.replaceState({geocamRoot: true}, '');
      window.history.pushState({geocamGuard: true}, '');
    } catch {
      // ignore history restrictions
    }

    const handleHardwareBack = (e?: Event) => {
      // 1. Let active child modals (Gallery Lightbox, Camera PDV/Note/Pro modals) handle Back first
      const childEvt = new CustomEvent('geocam-back', {cancelable: true});
      window.dispatchEvent(childEvt);
      if (childEvt.defaultPrevented) {
        pushGeoCamBackGuard();
        return;
      }

      const st = backStateRef.current;

      // 2. Top-level App overlays & sheets
      if (st.shareAppModalOpen) {
        setShareAppModalOpen(false);
        pushGeoCamBackGuard();
        return;
      }
      if (st.hasDriveConfirm) {
        setDriveConfirmQueue(null);
        pushGeoCamBackGuard();
        return;
      }
      if (st.hasAnnotate) {
        setAnnotateTarget(null);
        pushGeoCamBackGuard();
        return;
      }
      if (st.showLocalCardSetup) {
        try {
          localStorage.setItem(LOCAL_CARD_ONBOARDED_KEY, '1');
          localStorage.removeItem(ONBOARDING_RESUME_WORKSPACE_KEY);
        } catch {
          // ignore
        }
        setShowLocalCardSetup(false);
        pushGeoCamBackGuard();
        return;
      }
      if (st.templateSheetMode !== 'closed') {
        setTemplateSheetMode((cur) =>
          cur === 'business_card' ? 'editor' : cur === 'editor' ? 'catalog' : 'closed',
        );
        pushGeoCamBackGuard();
        return;
      }
      if (st.drawerOpen) {
        setDrawerOpen(false);
        pushGeoCamBackGuard();
        return;
      }

      // 3. Navigate back across app sections (e.g., Ajustes -> Cámara, Galería -> Cámara)
      if (st.section !== 'camera') {
        const previous = sectionHistoryRef.current.pop() || 'camera';
        prevSectionRef.current = previous;
        setSection(previous);
        if (previous === 'camera') setCameraMode('photo');
        pushGeoCamBackGuard();
        return;
      }

      // 4. Return to Photo mode from Video / Attendance / etc.
      if (st.cameraMode !== 'photo') {
        setCameraMode('photo');
        pushGeoCamBackGuard();
        return;
      }

      // 5. Already at root Camera: require double-back within 2.2s to exit cleanly
      const now = Date.now();
      if (now - lastRootBackAtRef.current < 2200) {
        if (e && e.type === 'backbutton') {
          try {
            window.history.back();
          } catch {
            // allow native exit
          }
        }
        return;
      }
      lastRootBackAtRef.current = now;
      showToast('Presiona atrás otra vez para salir de GeoCam.');
      pushGeoCamBackGuard();
    };

    const onPopState = () => handleHardwareBack();
    const onCapacitorBack = (ev: Event) => {
      ev.preventDefault();
      handleHardwareBack(ev);
    };

    window.addEventListener('popstate', onPopState);
    document.addEventListener('backbutton', onCapacitorBack);
    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('backbutton', onCapacitorBack);
    };
  }, [showToast]);

  // Persist camera preferences & active template locally (debounced so typing never blocks Android WebView UI thread)
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // ignore storage limits
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [settings]);

  // Keep browser favicon & theme-color synchronized with chosen GeoCam app icon color
  useEffect(() => {
    applyAppIconChoice(settings.appIconColor || 'magenta', false);
  }, [settings.appIconColor]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(template));
      } catch {
        // ignore storage limits
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [template]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(SAVED_TEMPLATES_STORAGE_KEY, JSON.stringify(savedTemplates));
      } catch {
        // ignore storage limits
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [savedTemplates]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(CORPORATE_PROFILE_KEY, JSON.stringify(corporateProfile));
      } catch {
        // ignore storage limits
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [corporateProfile]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        sessionStorage.setItem(CHECKLIST_DRAFT_STORAGE_KEY, JSON.stringify(checklistDraft));
      } catch {
        // ignore storage limits
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [checklistDraft]);

  useEffect(() => {
    try {
      localStorage.setItem(SEEN_NOTIF_KEYS_STORAGE_KEY, JSON.stringify(seenNotifKeys.slice(-200)));
    } catch {
      // ignore storage limits
    }
  }, [seenNotifKeys]);

  // Auto-seed corporate profile fields from Google Auth on first sign-in without overwriting user edits
  useEffect(() => {
    if (!user) return;
    const defaultName = user.displayName || user.email?.split('@')[0] || '';
    const defaultEmail = user.email || '';
    const defaultAvatar = user.photoURL || '';
    setCorporateProfile((prev) => {
      const next: CorporateProfile = {
        title: prev.title || 'GD / Operaciones',
        fullName: prev.fullName || defaultName,
        phone: prev.phone || '',
        email: prev.email || defaultEmail,
        avatarDataUrl: prev.avatarDataUrl || defaultAvatar,
      };
      if (
        next.title === prev.title &&
        next.fullName === prev.fullName &&
        next.phone === prev.phone &&
        next.email === prev.email &&
        next.avatarDataUrl === prev.avatarDataUrl
      ) {
        return prev;
      }
      return next;
    });
  }, [user]);

  // Keep active template's businessCard user fields synchronized with CorporateProfile
  useEffect(() => {
    setTemplate((prev) => {
      const bc = prev.businessCard;
      const nextTitle = corporateProfile.title;
      const nextSubtitle = corporateProfile.fullName;
      const nextPhone = corporateProfile.phone;
      const nextEmail = corporateProfile.email;
      const nextAvatar = corporateProfile.avatarDataUrl;
      if (
        bc.title === nextTitle &&
        bc.subtitle === nextSubtitle &&
        (bc.phone || '') === nextPhone &&
        (bc.email || '') === nextEmail &&
        bc.avatarDataUrl === nextAvatar
      ) {
        return prev;
      }
      return {
        ...prev,
        businessCard: {
          ...bc,
          title: nextTitle,
          subtitle: nextSubtitle,
          phone: nextPhone,
          email: nextEmail,
          avatarDataUrl: nextAvatar,
        },
      };
    });
  }, [corporateProfile]);

  const handleUpdateCorporateProfile = useCallback((patch: Partial<CorporateProfile>) => {
    setCorporateProfile((prev) => ({...prev, ...patch}));
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<CameraSettings>) => {
    setSettings((prev) => ({...prev, ...patch}));
  }, []);

  const handleChangeTemplate = useCallback((rawNext: WatermarkTemplate) => {
    const next: WatermarkTemplate =
      rawNext.id === 'none'
        ? rawNext
        : {
            ...rawNext,
            showTime: true,
            showLocation: true,
            showWeather: true,
            showPhotoCode: true,
            sectionOrder:
              Array.isArray(rawNext.sectionOrder) && rawNext.sectionOrder.length > 0
                ? rawNext.sectionOrder
                : [...DEFAULT_WATERMARK_SECTION_ORDER],
            photoCodePosition: rawNext.photoCodePosition || 'right',
          };
    setTemplate(next);
    // Mirror Tarjeta de Visita contact edits back into CorporateProfile so all 3 brand templates stay in sync
    if (next.businessCard) {
      setCorporateProfile((prev) => {
        const updated: CorporateProfile = {
          title: next.businessCard.title ?? prev.title,
          fullName: next.businessCard.subtitle ?? prev.fullName,
          phone: next.businessCard.phone ?? prev.phone,
          email: next.businessCard.email ?? prev.email,
          avatarDataUrl: next.businessCard.avatarDataUrl || prev.avatarDataUrl,
        };
        if (
          updated.title === prev.title &&
          updated.fullName === prev.fullName &&
          updated.phone === prev.phone &&
          updated.email === prev.email &&
          updated.avatarDataUrl === prev.avatarDataUrl
        ) {
          return prev;
        }
        return updated;
      });
    }
    if (next.customTemplateId) {
      setSavedTemplates((prev) =>
        prev.map((item) => (item.customTemplateId === next.customTemplateId ? next : item)),
      );
    }
  }, []);

  const handleSaveAsNewTemplate = useCallback(
    (tpl: WatermarkTemplate, customName: string) => {
      const cleanName = customName.trim() || `${tpl.name} (Personalizada)`;
      const newEntry: WatermarkTemplate = {
        ...tpl,
        name: cleanName,
        customTemplateId: `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        customFields: (tpl.customFields || []).map((f) => ({...f})),
        businessCard: {...tpl.businessCard},
      };
      setSavedTemplates((prev) => [newEntry, ...prev]);
      setTemplate(newEntry);
      showToast(`Plantilla "${cleanName}" guardada en Mis Plantillas.`);
    },
    [showToast],
  );

  const handleDeleteSavedTemplate = useCallback(
    (customTemplateId: string) => {
      setSavedTemplates((prev) => prev.filter((t) => t.customTemplateId !== customTemplateId));
      setTemplate((prev) =>
        prev.customTemplateId === customTemplateId ? {...prev, customTemplateId: undefined} : prev,
      );
      showToast('Plantilla eliminada de Mis Plantillas.');
    },
    [showToast],
  );

  // Calibrate server network clock + test Firestore connection on boot
  useEffect(() => {
    calibrateNetworkClock().then(({networkIso}) => {
      setTelemetry((prev) => ({
        ...prev,
        networkTimeIso: networkIso,
        clockDriftSec: getClockDriftSeconds(),
      }));
    });
    testFirestoreConnection();

    // Automatic Vercel OTA live update check on boot, app resume, and interval
    const runOtaPoll = (force = false) => {
      const now = Date.now();
      if (!force && now - lastOtaPollAtRef.current < 45_000) return;
      lastOtaPollAtRef.current = now;
      checkForOtaUpdate()
        .then((res) => {
          if (res.status === 'update_available') {
            setOtaUpdate(res);
            setOtaDismissed(false);
          }
        })
        .catch(() => {});
    };

    const otaBootTimer = window.setTimeout(() => runOtaPoll(true), 1200);
    const otaInterval = window.setInterval(() => runOtaPoll(false), 180_000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        runOtaPoll(false);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearTimeout(otaBootTimer);
      window.clearInterval(otaInterval);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  // Auto-install countdown whenever a mandatory OTA update is detected
  useEffect(() => {
    const isMandatory = otaUpdate?.status === 'update_available' && otaUpdate.remote?.mandatory !== false;
    if (!isMandatory || otaApplying || otaCountdownPaused) {
      return;
    }
    if (otaAutoCountdown === null) {
      setOtaAutoCountdown(8);
      return;
    }
    if (otaAutoCountdown <= 0) {
      setOtaApplying(true);
      void applyOtaUpdate(otaUpdate.otaUrl);
      return;
    }
    const timer = window.setTimeout(() => {
      setOtaAutoCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [otaUpdate, otaApplying, otaCountdownPaused, otaAutoCountdown]);

  const resolveLocationMetadata = useCallback(
    async (latitude: number, longitude: number, force = false) => {
      const last = lastGeoLookupRef.current;
      // Real-time 5–10 meter movement threshold (7m triggers immediate GPS address & nearby place refresh)
      const distMeters = last
        ? haversineDistanceMeters(last.lat, last.lng, latitude, longitude)
        : 9999;
      if (!force && last && distMeters < 7 && Date.now() - last.at <= 25_000) {
        return;
      }
      lastGeoLookupRef.current = {lat: latitude, lng: longitude, at: Date.now()};
      const [geo, weather, nearby] = await Promise.all([
        reverseGeocodeServer(latitude, longitude),
        fetchLiveWeather(latitude, longitude),
        fetchNearbyPdvServer(latitude, longitude, force),
      ]);
      const detectedPlace = nearby.detectedPlaceName || geo.premiseName || 'No aplica';
      const detectedMall = nearby.detectedMallName || '';
      const mergedNearby =
        nearby.nearbyPlaces.length > 0
          ? nearby.nearbyPlaces
          : geo.premiseName
          ? [
              {
                name: geo.premiseName,
                subtitle: geo.city || geo.formattedAddress,
                isMall: /centro comercial|mall|unicentro|plaza/i.test(geo.premiseName),
                isBrand: /juan valdez|popsy|cookie\s*jaar|kokoriko/i.test(geo.premiseName),
              },
            ]
          : [];
      setTelemetry((prev) => ({
        ...prev,
        address: geo.formattedAddress,
        streetAddress: geo.streetAddress || '',
        city: geo.city || prev.city,
        state: geo.state || prev.state || '',
        postalCode: geo.postalCode || prev.postalCode || '',
        plusCode: geo.plusCode || prev.plusCode || '',
        detectedPlaceName: manualPdvOverrideRef.current || detectedPlace,
        detectedMallName: detectedMall,
        nearbyPlaces: mergedNearby,
        weather: weather || prev.weather,
      }));
    },
    [],
  );

  // Live GPS + Reverse Geocoding + Weather + Compass Azimuth
  const refreshTelemetry = useCallback(
    (force = true) => {
      if (force) {
        manualPdvOverrideRef.current = null;
        // Immediately refresh nearby places & address using already-known GPS coordinates
        // so indoor users don't wait 8-12s for a cold high-accuracy satellite lock.
        if (latestCoordsRef.current) {
          void resolveLocationMetadata(
            latestCoordsRef.current.lat,
            latestCoordsRef.current.lng,
            true,
          );
        }
      }

      if (!navigator.geolocation) {
        setTelemetry((prev) => ({
          ...prev,
          gpsStatus: 'unavailable',
          address: 'GPS no soportado en este navegador',
        }));
        return;
      }

      const applyPosition = async (pos: GeolocationPosition) => {
        const {latitude, longitude, accuracy, altitude} = pos.coords;
        latestCoordsRef.current = {lat: latitude, lng: longitude};
        setTelemetry((prev) => ({
          ...prev,
          lat: latitude,
          lng: longitude,
          accuracyM: accuracy,
          altitudeM: altitude,
          gpsStatus: 'locked',
        }));
        await resolveLocationMetadata(latitude, longitude, force);
      };

      navigator.geolocation.getCurrentPosition(
        applyPosition,
        (err) => {
          // If permission was explicitly denied, report it; otherwise retry with indoor Wi-Fi/network location
          if (err && err.code === 1) {
            setTelemetry((prev) => ({
              ...prev,
              gpsStatus: 'denied',
              address: 'Permiso GPS desactivado (activa ubicación para detección automática)',
            }));
            return;
          }
          navigator.geolocation.getCurrentPosition(
            applyPosition,
            () => {
              if (!latestCoordsRef.current) {
                setTelemetry((prev) => ({
                  ...prev,
                  gpsStatus: 'denied',
                  address: 'No se pudo obtener señal GPS (revisa permisos de ubicación)',
                }));
              }
            },
            {enableHighAccuracy: false, timeout: 8000, maximumAge: 60000},
          );
        },
        {enableHighAccuracy: true, timeout: 7000, maximumAge: force ? 2000 : 10000},
      );
    },
    [resolveLocationMetadata],
  );

  // Keep registered Album PDVs synchronized (Firestore when online in a team, or local album storage)
  // so the Camera always points to the closest registered store automatically.
  useEffect(() => {
    const isCloudTeam = Boolean(user && activeTeam && activeTeam.id !== 'local_team');
    if (isCloudTeam && activeTeam && user) {
      const myMember = members.find((m) => m.uid === user.uid);
      const isAlbumSupervisor =
        settings.profileMode === 'manager' &&
        (myMember?.role === 'owner' ||
          myMember?.role === 'admin' ||
          myMember?.role === 'supervisor' ||
          activeTeam.ownerId === user.uid ||
          (user.email || '').toLowerCase() === 'faver1393@gmail.com');
      const unsub = subscribeTeamAlbumPdvs(activeTeam.id, user, isAlbumSupervisor, (pdvs) => {
        setAlbumPdvs(pdvs);
      });
      return () => unsub();
    }
    setAlbumPdvs(loadLocalNativeAlbumState(activeTeam?.id || 'local_team').pdvs);
    return undefined;
  }, [user, activeTeam, members, settings.profileMode, section]);

  // Automatically sync closest genuine registered PDV (<=350m) OR closest live GPS place
  // (e.g. Rappi, Bomba de Esso, store, or "No aplica") into active template's PDV field
  useEffect(() => {
    if (manualPdvOverrideRef.current) return;
    if (telemetry.gpsStatus !== 'locked' && !telemetry.detectedPlaceName) return;

    const registeredClosest = matchRegisteredPdvsToLocation(
      albumPdvs,
      telemetry.lat,
      telemetry.lng,
      telemetry.city,
      telemetry.address,
    )[0];

    // Only auto-select a registered Album PDV when genuinely nearby (<=350m or strong address match)
    const nearbyRegistered = registeredClosest?.isNearbyMatch ? registeredClosest : null;
    const smartPdv =
      nearbyRegistered?.name ||
      resolveSmartPdvName(
        template.id,
        telemetry.detectedPlaceName,
        telemetry.detectedMallName,
      ) ||
      'No aplica';

    // Keep detectedPlaceName synced when a genuinely nearby registered PDV overrides it
    if (nearbyRegistered?.name && telemetry.detectedPlaceName !== nearbyRegistered.name) {
      setTelemetry((prev) =>
        manualPdvOverrideRef.current ? prev : {...prev, detectedPlaceName: nearbyRegistered.name},
      );
    }

    setTemplate((prev) => {
      const idx = (prev.customFields || []).findIndex((f) =>
        /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
      );
      if (idx === -1) return prev;
      const currentVal = prev.customFields[idx].value.trim();
      if (currentVal === smartPdv) return prev;
      lastAutoPdvRef.current = smartPdv;
      const nextFields = prev.customFields.map((f, i) =>
        i === idx ? {...f, value: smartPdv} : f,
      );
      return {...prev, customFields: nextFields};
    });
  }, [
    albumPdvs,
    telemetry.gpsStatus,
    telemetry.lat,
    telemetry.lng,
    telemetry.city,
    telemetry.address,
    telemetry.detectedPlaceName,
    telemetry.detectedMallName,
    template.id,
  ]);

  const handleSetCurrentPdv = useCallback(
    (pdvName: string) => {
      const clean = pdvName.trim();
      manualPdvOverrideRef.current = clean || null;
      setTelemetry((prev) => ({
        ...prev,
        detectedPlaceName: clean,
      }));
      if (clean) {
        setTemplate((prev) => {
          const idx = (prev.customFields || []).findIndex((f) =>
            /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
          );
          if (idx === -1) return prev;
          const nextFields = prev.customFields.map((f, i) =>
            i === idx ? {...f, value: clean, enabled: true} : f,
          );
          return {...prev, customFields: nextFields};
        });
        showToast(`Punto establecido: ${clean}`);
      }
    },
    [showToast],
  );

  // Automatic continuous GPS tracking + immediate refresh on launch and app resume
  useEffect(() => {
    refreshTelemetry(true);
    const watchId = navigator.geolocation?.watchPosition(
      (pos) => {
        const {latitude, longitude, accuracy, altitude} = pos.coords;
        latestCoordsRef.current = {lat: latitude, lng: longitude};
        setTelemetry((prev) => ({
          ...prev,
          lat: latitude,
          lng: longitude,
          accuracyM: accuracy,
          altitudeM: altitude,
          gpsStatus: 'locked',
        }));
        void resolveLocationMetadata(latitude, longitude, false);
      },
      () => {},
      {enableHighAccuracy: true, maximumAge: 3000, timeout: 8000},
    );

    const handleResumeLocation = () => {
      if (document.visibilityState === 'visible') {
        refreshTelemetry(false);
      }
    };
    window.addEventListener('focus', handleResumeLocation);
    document.addEventListener('visibilitychange', handleResumeLocation);

    const handleOrientation = (ev: DeviceOrientationEvent) => {
      const compass =
        (ev as DeviceOrientationEvent & {webkitCompassHeading?: number}).webkitCompassHeading ??
        (typeof ev.alpha === 'number' ? (360 - ev.alpha) % 360 : null);
      if (typeof compass === 'number' && Number.isFinite(compass)) {
        setTelemetry((prev) => ({...prev, azimuthDeg: compass}));
      }
    };
    window.addEventListener('deviceorientation', handleOrientation);

    return () => {
      if (typeof watchId === 'number') navigator.geolocation?.clearWatch(watchId);
      window.removeEventListener('focus', handleResumeLocation);
      document.removeEventListener('visibilitychange', handleResumeLocation);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [refreshTelemetry, resolveLocationMetadata]);

  // Auth Subscription & Initial Teamspace Loader
  const hydrateTeamWorkspace = useCallback(async (team: Teamspace) => {
    setActiveTeam(team);
    try {
      const data = await loadTeamWorkspaceData(team.id);
      setMembers(data.members);
      setProjects(data.projects);
      setActiveProjectId((prev) =>
        data.projects.some((p) => p.id === prev) ? prev : data.projects[0]?.id || '',
      );
      setAttendance(data.attendance);
      setChecklists(data.checklists);

      // Merge any pending offline captures from IndexedDB
      const queue = await getOfflineQueue();
      const pendingForTeam = queue
        .filter((q) => q.capture.teamId === team.id)
        .map((q) => ({...q.capture, syncStatus: 'pending' as const}));
      setPendingSyncCount(queue.length);

      const merged = [
        ...pendingForTeam,
        ...data.captures.filter((c) => !pendingForTeam.some((p) => p.id === c.id)),
      ];
      setCaptures(merged);
    } catch (err) {
      console.error('Failed loading team workspace:', err);
      showToast('Error al sincronizar el espacio del equipo.');
    }
  }, [showToast]);

  useEffect(() => {
    const unsub = initGeoCamAuth(
      async (u, token) => {
        setUser(u);
        setDriveToken(token);
        setAuthReady(true);
        if (!u) {
          const localWs = loadLocalWorkspace();
          setLocalModeEnabled(true);
          setTeams([localWs.team]);
          setActiveTeam(localWs.team);
          setProjects(localWs.projects);
          setActiveProjectId((prev) =>
            localWs.projects.some((p) => p.id === prev) ? prev : localWs.projects[0]?.id || '',
          );
          setCaptures(localWs.captures);
          setAttendance(localWs.attendance);
          setChecklists(localWs.checklists);
          setMembers(
            loadLocalTeamMembers(
              localWs.team.id,
              corporateProfileRef.current.fullName.trim() || 'Usuario Local',
              corporateProfileRef.current.email.trim(),
            ),
          );
          return;
        }

        try {
          const {team, teamIds} = await ensureUserProfileAndTeam(u);
        let activeLoadedTeam = team;
        const allTeams = await loadUserTeams(teamIds);
        const mergedTeams = allTeams.length > 0 ? [...allTeams] : [team];

        // Auto-join invited team if user opened /?join=CODE link
        const pendingCode =
          pendingJoinCode ||
          (typeof sessionStorage !== 'undefined'
            ? sessionStorage.getItem('geocam_pending_join') || ''
            : '') ||
          (typeof localStorage !== 'undefined'
            ? localStorage.getItem('geocam_pending_join_v1') || ''
            : '');
        if (pendingCode) {
          try {
            const joined = await joinTeamByInviteCode(u, pendingCode);
            if (joined) {
              if (!mergedTeams.some((t) => t.id === joined.id)) {
                mergedTeams.unshift(joined);
              }
              activeLoadedTeam = joined;
              showToast(`¡Te uniste al equipo "${joined.name}"!`);
            } else {
              showToast(`Código de invitación "${pendingCode}" no encontrado.`);
            }
          } catch {
            // Non-blocking
          } finally {
            setPendingJoinCode('');
            try {
              sessionStorage.removeItem('geocam_pending_join');
              localStorage.removeItem('geocam_pending_join_v1');
            } catch {
              // ignore
            }
            if (typeof window !== 'undefined' && window.location.search.includes('join=')) {
              const cleanUrl = `${window.location.pathname}${window.location.hash}`;
              window.history.replaceState({}, '', cleanUrl);
            }
          }
        }

        setTeams(mergedTeams);
        await hydrateTeamWorkspace(activeLoadedTeam);
      } catch (err) {
        console.error('Bootstrap profile error:', err);
        showToast('No se pudo inicializar el perfil en la nube.');
      }
      },
      (errMsg) => {
        setAuthError(errMsg);
        setSigningIn(false);
        showToast(errMsg);
      },
    );
    return () => unsub();
  }, [hydrateTeamWorkspace, pendingJoinCode, showToast]);

  // Online/Offline Sync Queue Flush
  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || !user) return;
    const items = await getOfflineQueue();
    setPendingSyncCount(items.length);
    if (items.length === 0) return;

    let synced = 0;
    for (const item of items) {
      try {
        await saveCaptureAndLedger({...item.capture, syncStatus: 'synced'});
        await removeFromOfflineQueue(item.id);
        synced++;
      } catch {
        // Keep in queue for next retry
      }
    }
    const remaining = await getOfflineQueue();
    setPendingSyncCount(remaining.length);
    if (synced > 0) {
      setCaptures((prev) =>
        prev.map((c) =>
          remaining.some((r) => r.id === c.id) ? c : {...c, syncStatus: 'synced'},
        ),
      );
      showToast(`${synced} capturas offline sincronizadas con Teamspace.`);
    }
  }, [user, showToast]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      flushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  useEffect(() => {
    if (user && isOnline) {
      flushOfflineQueue();
    }
  }, [user, isOnline, flushOfflineQueue]);

  // Real-time Firestore listener for team checklists -> instant two-way alerts inside Camera
  const currentUserRole: TeamRole =
    members.find((m) => m.uid === user?.uid)?.role ||
    (activeTeam?.ownerId === user?.uid ? 'owner' : 'field_tech');
  const isSupervisorOrAbove =
    currentUserRole === 'owner' ||
    currentUserRole === 'admin' ||
    currentUserRole === 'supervisor';

  useEffect(() => {
    if (!user || !activeTeam?.id) return;
    const teamId = activeTeam.id;
    checklistSubSeededTeamRef.current = '';
    prevChecklistsMapRef.current = new Map();

    const triggerSystemNotification = (title: string, body: string) => {
      showToast(`${title}: ${body}`);
      try {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          new Notification(title, {body});
        }
      } catch {
        // ignore browser notification restrictions
      }
    };

    const unsub = subscribeTeamChecklists(teamId, (liveRuns) => {
      setChecklists(liveRuns);

      if (checklistSubSeededTeamRef.current !== teamId) {
        checklistSubSeededTeamRef.current = teamId;
        prevChecklistsMapRef.current = new Map(liveRuns.map((r) => [r.id, r]));
        return;
      }

      const prevMap = prevChecklistsMapRef.current;
      for (const run of liveRuns) {
        const prev = prevMap.get(run.id);
        const placeLabel = run.locationName || run.title;

        // 1. New checklist assigned to me (or reassigned to me)
        if (
          run.status === 'in_progress' &&
          run.assigneeId === user.uid &&
          run.authorId !== user.uid &&
          (!prev || prev.assigneeId !== user.uid)
        ) {
          triggerSystemNotification(
            'Nuevo checklist asignado',
            `${placeLabel} (${run.totalSteps} ${run.totalSteps === 1 ? 'tarea' : 'tareas'}) por ${run.authorName}`,
          );
        }

        // 2. Checklist returned for correction to me
        if (
          run.status === 'in_progress' &&
          run.assigneeId === user.uid &&
          run.reviewNote &&
          prev &&
          prev.status === 'pending_review'
        ) {
          triggerSystemNotification(
            'Corrección solicitada en checklist',
            `${placeLabel}: ${run.reviewNote}`,
          );
        }

        // 3. Teammate finalized checklist -> ready for creator/supervisor review
        if (
          run.status === 'pending_review' &&
          (run.authorId === user.uid || isSupervisorOrAbove) &&
          (!prev || prev.status !== 'pending_review') &&
          run.submittedByName !== (user.displayName || user.email?.split('@')[0])
        ) {
          triggerSystemNotification(
            'Checklist listo para revisión',
            `${run.submittedByName || run.assigneeName || 'Un integrante'} finalizó ${placeLabel} (${run.completedSteps}/${run.totalSteps})`,
          );
        }
      }

      prevChecklistsMapRef.current = new Map(liveRuns.map((r) => [r.id, r]));
    });

    return () => unsub();
  }, [activeTeam?.id, user, isSupervisorOrAbove, showToast]);

  // Real-time Firestore listener for team members in Cloud mode + persistence in Local Mode
  useEffect(() => {
    if (!user || !activeTeam || activeTeam.id === 'local_team') return;
    const unsub = subscribeTeamMembers(activeTeam.id, (liveMembers) => {
      if (liveMembers.length > 0) {
        setMembers(liveMembers);
      }
    });
    return () => unsub();
  }, [activeTeam, user]);

  useEffect(() => {
    if (user && activeTeam && activeTeam.id !== 'local_team') return;
    try {
      localStorage.setItem(LOCAL_TEAM_MEMBERS_STORAGE_KEY, JSON.stringify(members));
    } catch {
      // ignore storage quota errors
    }
  }, [members, user, activeTeam]);

  const handleAddTeamMember = useCallback(
    async (input: {
      displayName: string;
      email?: string;
      role: Exclude<TeamRole, 'owner'>;
    }): Promise<TeamMember | null> => {
      if (!activeTeam) return null;
      const cleanName = input.displayName.trim();
      if (!cleanName) return null;
      const cleanEmail = (input.email || '').trim().toLowerCase();

      if (user && activeTeam.id !== 'local_team') {
        const created = await addTeamMemberManually(activeTeam.id, {
          displayName: cleanName,
          email: cleanEmail || undefined,
          role: input.role,
        });
        setMembers((prev) =>
          prev.some((m) => m.uid === created.uid) ? prev : [...prev, created],
        );
        showToast(`${created.displayName} agregado al equipo.`);
        return created;
      }

      const localCreated: TeamMember = {
        uid: `mbr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        teamId: activeTeam.id,
        displayName: cleanName,
        email: cleanEmail || undefined,
        role: input.role,
        joinedAtIso: new Date().toISOString(),
      };
      setMembers((prev) => [...prev, localCreated]);
      showToast(`${localCreated.displayName} agregado al equipo local.`);
      return localCreated;
    },
    [activeTeam, user, showToast],
  );

  const handleRemoveTeamMember = useCallback(
    async (memberId: string): Promise<void> => {
      if (!activeTeam) return;
      const target = members.find((m) => m.uid === memberId);
      if (!target || target.role === 'owner' || target.uid === activeTeam.ownerId) {
        showToast('No puedes eliminar al líder propietario del equipo.');
        return;
      }
      if (user && activeTeam.id !== 'local_team') {
        await removeTeamMember(activeTeam.id, memberId);
      }
      setMembers((prev) => prev.filter((m) => m.uid !== memberId));
      showToast(`${target.displayName} eliminado del equipo.`);
    },
    [activeTeam, members, user, showToast],
  );

  // Derive live actionable notifications list for the signed-in user
  const teamNotifications = useMemo<TeamNotificationItem[]>(() => {
    if (!user) return [];
    const seenSet = new Set(seenNotifKeys);
    const items: TeamNotificationItem[] = [];

    for (const run of checklists) {
      if (run.status === 'in_progress' && run.assigneeId === user.uid) {
        const isReturned = Boolean(run.reviewNote);
        const eventKey = isReturned
          ? `ret_${run.id}_${run.updatedAtIso || run.reviewNote}`
          : `asg_${run.id}_${run.createdAtIso || run.totalSteps}`;
        items.push({
          id: `${run.id}_${isReturned ? 'ret' : 'asg'}`,
          eventKey,
          checklistId: run.id,
          kind: isReturned ? 'returned' : 'assigned',
          title: run.title,
          locationName: run.locationName || '',
          actorName: run.authorName,
          totalSteps: run.steps.length || run.totalSteps,
          completedSteps: run.steps.filter((s) => Boolean(s.afterThumbnail || s.completed)).length,
          timestampIso: run.updatedAtIso || run.createdAtIso || '',
          unread: !seenSet.has(eventKey),
        });
      } else if (
        run.status === 'pending_review' &&
        (run.authorId === user.uid || isSupervisorOrAbove)
      ) {
        const eventKey = `rev_${run.id}_${run.submittedAtIso || run.updatedAtIso || ''}`;
        items.push({
          id: `${run.id}_rev`,
          eventKey,
          checklistId: run.id,
          kind: 'pending_review',
          title: run.title,
          locationName: run.locationName || '',
          actorName: run.submittedByName || run.assigneeName || 'Responsable',
          totalSteps: run.steps.length || run.totalSteps,
          completedSteps: run.steps.filter((s) => Boolean(s.afterThumbnail || s.completed)).length,
          timestampIso: run.submittedAtIso || run.updatedAtIso || run.createdAtIso || '',
          unread: !seenSet.has(eventKey),
        });
      }
    }

    return items.sort(
      (a, b) => new Date(b.timestampIso || 0).getTime() - new Date(a.timestampIso || 0).getTime(),
    );
  }, [checklists, user, isSupervisorOrAbove, seenNotifKeys]);

  const unreadNotificationCount = useMemo(
    () => teamNotifications.filter((n) => n.unread).length,
    [teamNotifications],
  );

  const handleMarkNotificationsRead = useCallback(() => {
    const keys = teamNotifications.map((n) => n.eventKey);
    if (keys.length === 0) return;
    setSeenNotifKeys((prev) => Array.from(new Set([...prev, ...keys])).slice(-200));
  }, [teamNotifications]);

  const handleOpenChecklistNotification = useCallback((notif: TeamNotificationItem) => {
    setSeenNotifKeys((prev) =>
      prev.includes(notif.eventKey) ? prev : [...prev, notif.eventKey].slice(-200),
    );
    setSelectedChecklistFromNotif(notif.checklistId);
    setChecklistDraft((prev) => (prev.open ? {...prev, open: false} : prev));
    setSection('checklists');
  }, []);

  const isLocalMode = !user && localModeEnabled;
  const effectiveUserId = user?.uid || 'local_device_user';
  const effectiveUserName =
    user?.displayName ||
    corporateProfile.fullName.trim() ||
    user?.email?.split('@')[0] ||
    'Usuario Local';
  const effectiveUserEmail = user?.email || corporateProfile.email || '';
  const effectiveUserPhoto = user?.photoURL || corporateProfile.avatarDataUrl || '';

  // Persist local workspace data automatically when working in Local Mode
  useEffect(() => {
    if (!isLocalMode || !activeTeam || activeTeam.id !== 'local_team') return;
    try {
      const snapshot: LocalWorkspaceSnapshot = {
        team: activeTeam,
        projects,
        captures: captures.slice(0, 60),
        attendance: attendance.slice(0, 80),
        checklists: checklists.slice(0, 40),
      };
      localStorage.setItem(LOCAL_WORKSPACE_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore localStorage quota limits (full-res files live in IndexedDB)
    }
  }, [isLocalMode, activeTeam, projects, captures, attendance, checklists]);

  const handleEnterLocalMode = useCallback(() => {
    try {
      localStorage.setItem(LOCAL_MODE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    const localWs = loadLocalWorkspace();
    setLocalModeEnabled(true);
    setTeams([localWs.team]);
    setActiveTeam(localWs.team);
    setProjects(localWs.projects);
    setActiveProjectId(localWs.projects[0]?.id || 'local_proj');
    setCaptures(localWs.captures);
    setAttendance(localWs.attendance);
    setChecklists(localWs.checklists);
    setMembers([
      {
        uid: 'local_device_user',
        teamId: localWs.team.id,
        displayName: corporateProfileRef.current.fullName.trim() || 'Usuario Local',
        role: 'owner',
      },
    ]);
    setSection('camera');
    showToast('Modo Local activado. Puedes conectar Google en cualquier momento.');
  }, [showToast]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  // Handle Google Sign-In / Optional Drive Reconnect
  const handleGoogleSignIn = async (includeDriveScope = false) => {
    setSigningIn(true);
    setAuthError('');
    try {
      const {user: signedUser, accessToken, redirecting} =
        await signInWithGoogleWorkspace(includeDriveScope);
      if (redirecting || !signedUser) {
        return;
      }
      setUser(signedUser);
      setDriveToken(accessToken);
      const {team, teamIds} = await ensureUserProfileAndTeam(signedUser);
      let activeLoadedTeam = team;
      const allTeams = await loadUserTeams(teamIds);
      const mergedTeams = allTeams.length > 0 ? [...allTeams] : [team];

      const pendingCode =
        pendingJoinCode ||
        (typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem('geocam_pending_join') || ''
          : '');
      if (pendingCode) {
        try {
          const joined = await joinTeamByInviteCode(signedUser, pendingCode);
          if (joined) {
            if (!mergedTeams.some((t) => t.id === joined.id)) {
              mergedTeams.unshift(joined);
            }
            activeLoadedTeam = joined;
            showToast(`Sesión iniciada y unido a "${joined.name}".`);
          } else {
            showToast('Sesión iniciada. El código de invitación no fue encontrado.');
          }
        } finally {
          setPendingJoinCode('');
          try {
            sessionStorage.removeItem('geocam_pending_join');
          } catch {
            // ignore
          }
          if (typeof window !== 'undefined' && window.location.search.includes('join=')) {
            const cleanUrl = `${window.location.pathname}${window.location.hash}`;
            window.history.replaceState({}, '', cleanUrl);
          }
        }
      } else {
        showToast('Sesión iniciada correctamente.');
      }

      setTeams(mergedTeams);
      await hydrateTeamWorkspace(activeLoadedTeam);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.',
      );
    } finally {
      setSigningIn(false);
    }
  };

  // Handle New Capture from CameraView (Photo or Video)
  const handleCaptureComplete = async (capture: FieldCapture, stampedBlob?: Blob) => {
    setPreviewCode(generatePhotoCode14());
    setCaptures((prev) => [capture, ...prev]);

    // 0. Automatically save to Android device Gallery folder (Pictures/GeoCam) when native bridge is active
    if (stampedBlob && capture.mediaType === 'photo') {
      savePhotoToDeviceGallery(stampedBlob, capture.fileName, 'image/jpeg', {
        allowBrowserDownloadFallback: false,
      }).catch(() => {});
    }

    // 1. Sync to Firestore or Keep Local
    if (user && navigator.onLine && activeTeam && activeTeam.id !== 'local_team') {
      try {
        await saveCaptureAndLedger(capture);
        setCaptures((prev) =>
          prev.map((c) => (c.id === capture.id ? {...c, syncStatus: 'synced'} : c)),
        );
      } catch {
        await enqueueOfflineCapture(capture);
        const q = await getOfflineQueue();
        setPendingSyncCount(q.length);
        setCaptures((prev) =>
          prev.map((c) => (c.id === capture.id ? {...c, syncStatus: 'pending'} : c)),
        );
      }
    } else if (!user) {
      setCaptures((prev) =>
        prev.map((c) => (c.id === capture.id ? {...c, syncStatus: 'synced'} : c)),
      );
    } else {
      await enqueueOfflineCapture(capture);
      const q = await getOfflineQueue();
      setPendingSyncCount(q.length);
      showToast('Guardado sin conexión. Se sincronizará automáticamente al reconectar.');
    }

    // 2. If bound to an Attendance punch, persist AttendanceLog
    if (attendanceBinding && activeTeam) {
      const log: AttendanceLog = {
        id: `att_${Date.now().toString(36)}`,
        teamId: activeTeam.id,
        userId: effectiveUserId,
        userName: effectiveUserName,
        dateKey: formatSpanishDateParts(new Date(capture.networkTimeIso || capture.capturedAtIso)).dateKey,
        eventType: attendanceBinding.eventType,
        photoCode: capture.photoCode,
        captureId: capture.id,
        lat: capture.lat,
        lng: capture.lng,
        address: capture.address,
        timestampIso: capture.networkTimeIso || capture.capturedAtIso,
        thumbnailDataUrl: capture.thumbnailDataUrl,
      };
      setAttendance((prev) => [log, ...prev]);
      if (user && activeTeam.id !== 'local_team') {
        try {
          await saveAttendanceLogDoc(log);
        } catch {
          // non-blocking
        }
      }
      showToast(`Asistencia registrada (${attendanceBinding.label}) · ${capture.photoCode}`);
      setAttendanceBinding(null);
      setSection('attendance');
    } else if (checklistBinding) {
      const capturedIso = capture.networkTimeIso || capture.capturedAtIso;
      const compactThumb = await compressDataUrlThumbnail(capture.thumbnailDataUrl, 240, 0.56);

      // 3A. Single-block multi-photo draft builder: append new BEFORE item & return to open draft
      if (checklistBinding.checklistId === '__DRAFT_ADD__') {
        const newItemId = `dr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
        setChecklistDraft((prev) => ({
          ...prev,
          open: true,
          gpsAddress: prev.gpsAddress || capture.address || telemetry.address || '',
          postalCode: prev.postalCode || telemetry.postalCode || '',
          plusCode: prev.plusCode || telemetry.plusCode || '',
          lat: prev.lat ?? (capture.lat ?? telemetry.lat ?? undefined),
          lng: prev.lng ?? (capture.lng ?? telemetry.lng ?? undefined),
          items: [
            ...prev.items,
            {
              id: newItemId,
              label: '',
              beforePhotoId: capture.id,
              beforeThumbnail: compactThumb || capture.thumbnailDataUrl || '',
              beforeCapturedAtIso: capturedIso,
            },
          ],
          lastCapturedItemId: newItemId,
        }));
        showToast('Foto ANTES agregada al checklist. Escribe la tarea o toma la siguiente foto.');
        setChecklistBinding(null);
        setSection('checklists');
      } else if (checklistBinding.checklistId === '__DRAFT_RETAKE__') {
        // 3B. Retake or attach BEFORE photo to an existing item in the open draft
        const targetItemId = checklistBinding.stepId;
        setChecklistDraft((prev) => ({
          ...prev,
          open: true,
          items: prev.items.map((it) =>
            it.id === targetItemId
              ? {
                  ...it,
                  beforePhotoId: capture.id,
                  beforeThumbnail: compactThumb || capture.thumbnailDataUrl || '',
                  beforeCapturedAtIso: capturedIso,
                }
              : it,
          ),
          lastCapturedItemId: targetItemId,
        }));
        showToast('Foto ANTES actualizada en el borrador.');
        setChecklistBinding(null);
        setSection('checklists');
      } else {
        // 3C. Bound to an existing saved Checklist step: attach BEFORE / AFTER / general photo
        const targetRun = checklists.find((c) => c.id === checklistBinding.checklistId);
        if (targetRun) {
          const nextSteps = targetRun.steps.map((st) => {
            if (st.id !== checklistBinding.stepId) return st;
            if (checklistBinding.phase === 'before') {
              return {
                ...st,
                beforePhotoId: capture.id,
                beforeThumbnail: compactThumb || capture.thumbnailDataUrl || st.beforeThumbnail,
                beforeCapturedAtIso: capturedIso,
                photoIds: [...st.photoIds, capture.id],
                completed: st.completed || Boolean(st.afterThumbnail),
              };
            }
            if (checklistBinding.phase === 'after') {
              return {
                ...st,
                afterPhotoId: capture.id,
                afterThumbnail: compactThumb || capture.thumbnailDataUrl || st.afterThumbnail,
                afterCapturedAtIso: capturedIso,
                photoIds: [...st.photoIds, capture.id],
                executionStatus: 'done' as const,
                completed: true,
              };
            }
            return {
              ...st,
              executionStatus: 'done' as const,
              completed: true,
              photoIds: [...st.photoIds, capture.id],
              photoThumbnails: compactThumb
                ? [...st.photoThumbnails, compactThumb].slice(-4)
                : st.photoThumbnails,
            };
          });
          const updatedRun: ChecklistRun = {
            ...targetRun,
            steps: nextSteps,
            completedSteps: nextSteps.filter((s) => s.completed).length,
            updatedAtIso: new Date().toISOString(),
          };
          setChecklists((prev) => prev.map((r) => (r.id === updatedRun.id ? updatedRun : r)));
          if (user && activeTeam && activeTeam.id !== 'local_team') {
            try {
              await saveChecklistRunDoc(updatedRun, false);
            } catch {
              // non-blocking
            }
          }
          setSelectedChecklistFromNotif(updatedRun.id);
        }
        const phaseLabel =
          checklistBinding.phase === 'before'
            ? 'Foto ANTES'
            : checklistBinding.phase === 'after'
            ? 'Foto DESPUÉS'
            : 'Foto';
        showToast(`${phaseLabel} vinculada a "${checklistBinding.stepLabel}".`);
        setChecklistBinding(null);
        setSection('checklists');
      }
    } else if (albumBinding && capture.mediaType === 'photo') {
      let fullDataUrl = capture.thumbnailDataUrl || '';
      if (stampedBlob) {
        try {
          fullDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('read_err'));
            reader.readAsDataURL(stampedBlob);
          });
        } catch {
          // fallback to thumbnailDataUrl
        }
      }
      setPendingAlbumCapture({
        binding: albumBinding,
        capture,
        dataUrl: fullDataUrl,
        plusCode: telemetry.plusCode || '',
      });
      showToast(`Foto lista para "${albumBinding.ranura}" en Álbum de Fotos.`);
      setAlbumBinding(null);
      setSection('photo_album');
    } else {
      showToast(
        `${capture.mediaType === 'video' ? 'Video' : 'Foto'} guardada · Código ${capture.photoCode}`,
      );
    }

    // 4. Optional Project Outbound Webhook
    if (activeProject?.webhookUrl && navigator.onLine) {
      fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          webhookUrl: activeProject.webhookUrl,
          payload: {
            event: 'geocam.capture.created',
            photoCode: capture.photoCode,
            fileName: capture.fileName,
            projectName: capture.projectName,
            authorName: capture.authorName,
            networkTimeIso: capture.networkTimeIso,
            lat: capture.lat,
            lng: capture.lng,
            address: capture.address,
          },
        }),
      }).catch(() => {});
    }
  };

  // Import from album (Reports view) when strict camera-only is OFF
  const handleImportFromAlbum = async (files: FileList) => {
    if (!activeTeam) return;
    if (activeTeam.cameraOnlyStrict || activeProject?.cameraOnlyStrict) {
      showToast('Bloqueado: política Solo cámara GeoCam activa.');
      return;
    }

    let imported = 0;
    for (const file of Array.from(files).slice(0, 10)) {
      const sha256 = await computeBlobSha256(file);
      const thumb = await new Promise<string>((resolve) => {
        const r = new FileReader();
        r.onload = () => {
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            const scale = Math.min(1, 540 / img.width);
            c.width = Math.round(img.width * scale);
            c.height = Math.round(img.height * scale);
            c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
            resolve(c.toDataURL('image/jpeg', 0.72));
          };
          img.onerror = () => resolve('');
          img.src = String(r.result || '');
        };
        r.readAsDataURL(file);
      });

      const captureId = `alb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const photoCode = generatePhotoCode14();
      const nowIso = getEstimatedNetworkDate().toISOString();
      const cap: FieldCapture = {
        id: captureId,
        teamId: activeTeam.id,
        projectId: activeProject?.id || 'default',
        projectName: activeProject?.name || 'Proyecto General',
        authorId: effectiveUserId,
        authorName: effectiveUserName,
        mediaType: 'photo',
        source: 'gallery',
        fileName: file.name,
        photoCode,
        sha256,
        capturedAtIso: nowIso,
        networkTimeIso: nowIso,
        clockDriftSec: 0,
        lat: telemetry.lat ?? undefined,
        lng: telemetry.lng ?? undefined,
        address: telemetry.address,
        notes: 'Importada desde álbum',
        thumbnailDataUrl: thumb,
        syncStatus: 'synced',
      };

      await saveLocalMedia({
        id: captureId,
        stampedBlob: file,
        mimeType: file.type || 'image/jpeg',
        savedAt: Date.now(),
      });
      setCaptures((prev) => [cap, ...prev]);
      if (user && activeTeam.id !== 'local_team') {
        try {
          await saveCaptureAndLedger(cap);
        } catch {
          await enqueueOfflineCapture(cap);
        }
      }
      imported++;
    }
    showToast(`${imported} foto(s) añadidas desde el álbum.`);
  };

  // Execute Google Drive Upload AFTER explicit user confirmation dialog
  const executeConfirmedDriveUpload = async () => {
    if (!driveConfirmQueue || !activeTeam) return;
    let token = driveToken || getDriveAccessToken();
    if (!token) {
      try {
        const res = await signInWithGoogleWorkspace(true);
        token = res.accessToken;
        setDriveToken(token);
      } catch {
        showToast('Se requiere autorizar Google Drive para subir archivos.');
        setDriveConfirmQueue(null);
        return;
      }
    }
    if (!token) {
      showToast('Token de Google Drive no disponible. Intenta reconectar en Configuración.');
      setDriveConfirmQueue(null);
      return;
    }

    setDriveUploading(true);
    let uploaded = 0;
    try {
      for (const cap of driveConfirmQueue) {
        const local = await getLocalMedia(cap.id);
        let blob: Blob | null = local?.stampedBlob || null;
        if (!blob && cap.thumbnailDataUrl) {
          blob = await (await fetch(cap.thumbnailDataUrl)).blob();
        }
        if (!blob) continue;

        const {webViewLink} = await uploadBlobToGoogleDrive(
          token,
          cap.projectName,
          cap.fileName,
          blob,
        );
        if (user && activeTeam.id !== 'local_team') {
          await updateCaptureDoc(activeTeam.id, cap.id, {driveFileUrl: webViewLink});
        }
        setCaptures((prev) =>
          prev.map((c) => (c.id === cap.id ? {...c, driveFileUrl: webViewLink} : c)),
        );
        uploaded++;
      }
      showToast(`${uploaded} archivo(s) subidos a Google Drive / GeoCam.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'DRIVE_UNAUTHORIZED') {
        setDriveToken(null);
        showToast('Sesión de Drive expirada. Vuelve a conectar tu cuenta Google.');
      } else {
        showToast('No se pudo completar la subida a Google Drive.');
      }
    } finally {
      setDriveUploading(false);
      setDriveConfirmQueue(null);
    }
  };

  // Handle Camera 3-mode dock switch (Video / Foto / Escáner) + legacy routes
  const handleSelectCameraMode = (m: CameraMode) => {
    setCameraMode(m);
    if (m === 'scanner') {
      setSection('scanner');
    } else if (m === 'reports') {
      setSection('reports');
    } else if (m === 'checklist') {
      setSection('checklists');
    } else if (m === 'attendance') {
      setSection('attendance');
    } else {
      setSection('camera');
    }
  };

  const handleCopyVerifyLink = (photoCode: string) => {
    const url = `${getPublicAppUrl()}/?verify=${photoCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showToast(`Enlace en vivo de verificación copiado: ${photoCode}`);
  };

  const handleRenameTeam = async (name: string, companyName: string) => {
    if (!activeTeam) return;
    if (user && activeTeam.id !== 'local_team') {
      await updateTeamSettings(activeTeam.id, {
        name,
        companyName,
        inviteCode: activeTeam.inviteCode,
      });
    }
    const updated: Teamspace = {...activeTeam, name, companyName};
    setActiveTeam(updated);
    setTeams((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    showToast(`Equipo renombrado a "${name}".`);
  };

  const handleShareTeamInvite = () => {
    if (!activeTeam) return;
    const joinUrl = `${getPublicAppUrl()}/?join=${activeTeam.inviteCode}`;
    const text = `Únete a mi equipo "${activeTeam.name}" en GeoCam.\n1. Descarga o abre la app aquí: ${joinUrl}\n2. Código de invitación: ${activeTeam.inviteCode}`;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    if (nav && typeof nav.share === 'function') {
      nav
        .share({
          title: `Únete a ${activeTeam.name} en GeoCam`,
          text,
          url: joinUrl,
        })
        .catch(() => {
          nav.clipboard?.writeText(joinUrl).catch(() => {});
          showToast(`Enlace de invitación copiado (Código: ${activeTeam.inviteCode}).`);
        });
    } else {
      nav?.clipboard?.writeText(joinUrl).catch(() => {});
      showToast(`Enlace de invitación copiado (Código: ${activeTeam.inviteCode}).`);
    }
  };

  const handleShareAppApk = () => {
    setShareAppModalOpen(true);
    if (!sharePromoBlobRef.current) {
      void renderGeoCamPromoCardBlob(geocamShareBgUrl).then((blob) => {
        if (!blob) return;
        sharePromoBlobRef.current = blob;
        const url = URL.createObjectURL(blob);
        setSharePromoPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
      });
    }
  };

  const handleLaunchNativeAppShare = async () => {
    setShareAppBusy(true);
    try {
      const apkUrl = getPublicApkDownloadUrl();
      const webUrl = getPublicAppUrl();
      await shareAppPromoNatively(
        geocamShareBgUrl,
        apkUrl,
        webUrl,
        showToast,
        sharePromoBlobRef.current,
      );
    } finally {
      setShareAppBusy(false);
    }
  };

  const handleCreateTeamAndSwitch = async (
    name: string,
    company: string,
  ): Promise<Teamspace | null> => {
    if (!user) return null;
    const created = await createNewTeamspace(user, name, company);
    setTeams((prev) => [...prev, created]);
    await hydrateTeamWorkspace(created);
    showToast(`Equipo "${created.name}" creado.`);
    return created;
  };

  const handleJoinTeamAndSwitch = async (code: string): Promise<boolean> => {
    if (!user) return false;
    const joined = await joinTeamByInviteCode(user, code);
    if (!joined) return false;
    setTeams((prev) => (prev.some((t) => t.id === joined.id) ? prev : [...prev, joined]));
    await hydrateTeamWorkspace(joined);
    showToast(`Te uniste al equipo "${joined.name}".`);
    return true;
  };

  const handleShareCompanyTemplate = () => {
    const summary = `Plantilla GeoCam "${template.name}" · Empresa: ${
      template.companyName || activeTeam?.companyName || 'Equipo'
    } · Código equipo: ${activeTeam?.inviteCode || '--'}`;
    navigator.clipboard?.writeText(summary).catch(() => {});
    showToast('Configuración de plantilla copiada para compartir con tu equipo.');
  };

  // Public Read-Only Verification View if opened via ?verify=CODE while signed out
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F2F2F7] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-10 h-10 border-4 gc-border-accent border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">Iniciando GeoCam...</p>
        </div>
      </div>
    );
  }

  if (!user && urlVerifyCode) {
    return (
      <div className="h-[100dvh] bg-[#F2F2F7] safe-area-shell flex flex-col overflow-hidden">
        <header className="h-14 px-4 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-extrabold text-slate-900">
            <ShieldCheck className="w-5 h-5 gc-icon-accent" />
            <span>GeoCam · Verificación Pública</span>
          </div>
          <button
            type="button"
            onClick={() => handleGoogleSignIn(false)}
            className="px-3.5 py-1.5 rounded-xl gc-btn-primary text-xs font-semibold cursor-pointer shadow-xs"
          >
            Iniciar sesión
          </button>
        </header>
        <div className="flex-1 min-h-0 overflow-hidden">
          <VerificationCenter initialCode={urlVerifyCode} captures={[]} />
        </div>
      </div>
    );
  }

  const uiTheme = getUiTheme(settings.uiTheme);
  const activeProfileMode: AppProfileMode = settings.profileMode || 'manager';
  const isManagerProfile = activeProfileMode === 'manager';

  const ALL_NAV_ITEMS: Array<{
    key: string;
    id: AppSection;
    targetTab?: 'gallery' | 'team';
    label: string;
    icon: React.ComponentType<{className?: string}>;
    managerOnly?: boolean;
  }> = [
    {key: 'camera', id: 'camera', label: 'Cámara', icon: Camera},
    {key: 'scanner', id: 'scanner', label: 'Escáner PDF', icon: ScanLine},
    {key: 'photo_album', id: 'photo_album', label: 'Álbum de Fotos', icon: Images},
    {key: 'checklists', id: 'checklists', label: 'Checklists', icon: ClipboardCheck},
    {key: 'team_hub', id: 'teamspace', targetTab: 'team', label: 'Equipo', icon: Users},
    {key: 'gallery', id: 'teamspace', targetTab: 'gallery', label: 'Galería', icon: LayoutDashboard},
    {key: 'attendance', id: 'attendance', label: 'Checador / Asistencia', icon: Clock},
    {key: 'reports', id: 'reports', label: 'Informes y Descargas', icon: FileText, managerOnly: true},
    {key: 'verify', id: 'verify', label: 'Verificar', icon: ShieldCheck, managerOnly: true},
    {key: 'settings', id: 'settings', label: 'Ajustes', icon: Settings},
  ];
  const NAV_ITEMS = isManagerProfile
    ? ALL_NAV_ITEMS
    : ALL_NAV_ITEMS.filter((item) => !item.managerOnly);

  return (
    <div className="h-[100dvh] w-screen overflow-hidden flex flex-col bg-[#090D16] safe-area-shell">
      {/* Google Maps Platform Demo Key Quota Banner (Case A — Mandatory) */}
      {mapsQuotaExceeded && (
        <div className="sticky top-0 z-50 w-full bg-amber-100 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex items-center justify-between gap-3">
          <span>
            Map limit reached for this demo key. To continue using live Google Maps, connect your
            own Google Maps Platform API key in project settings.
          </span>
          <button
            type="button"
            onClick={() => setMapsQuotaExceeded(false)}
            className="p-1 rounded hover:bg-amber-200 cursor-pointer shrink-0"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden bg-[#F2F2F7]">
        {/* Desktop Apple iPadOS/macOS Frosted Translucent Sidebar */}
        <aside className="hidden lg:flex w-64 shrink-0 ios-sidebar flex-col justify-between">
          <div className="p-4 space-y-5 overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2.5">
                <img
                  src={getAppIconOption(settings.appIconColor).src192}
                  alt="GeoCam"
                  referrerPolicy="no-referrer"
                  style={{backgroundColor: getAppIconOption(settings.appIconColor).bgHex}}
                  className="w-10 h-10 rounded-[12px] object-cover shadow-sm border border-black/10 shrink-0"
                />
                <div className="min-w-0">
                  <span className="text-[16px] font-bold text-slate-900 tracking-tight block leading-tight">
                    GeoCam
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 truncate block">
                    {activeTeam?.name || 'Teamspace'}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <p className="px-3 mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                Navegación
              </p>
              <nav className="space-y-0.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active =
                    item.id === 'teamspace'
                      ? section === 'teamspace' &&
                        (item.targetTab === 'team'
                          ? teamspaceInitialTab === 'team'
                          : teamspaceInitialTab !== 'team')
                      : section === item.id;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        if (item.targetTab) setTeamspaceInitialTab(item.targetTab);
                        setSection(item.id);
                        if (item.id === 'camera') setCameraMode('photo');
                      }}
                      style={
                        active
                          ? {
                              backgroundColor: uiTheme.softBg,
                              color: uiTheme.textOnLight,
                            }
                          : undefined
                      }
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[11px] text-[13.5px] font-semibold cursor-pointer ${
                        active
                          ? 'shadow-[inset_0_0.5px_0_rgba(255,255,255,0.45)]'
                          : 'text-slate-700 hover:bg-black/[0.045] hover:text-slate-900'
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0"
                        style={
                          active
                            ? {background: uiTheme.activeBg, color: '#ffffff'}
                            : {backgroundColor: 'rgba(118,118,128,0.1)', color: uiTheme.primary}
                        }
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="flex-1 text-left truncate">{item.label}</span>
                      {item.id === 'checklists' && unreadNotificationCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold leading-none">
                          {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>

          <div className="p-3.5 border-t border-black/[0.07] space-y-2.5">
            <PWAInstallButton />
            {isLocalMode && (
              <button
                type="button"
                onClick={() => handleGoogleSignIn(false)}
                className="w-full py-2.5 px-3 rounded-full gc-btn-primary text-xs font-semibold cursor-pointer"
              >
                Iniciar sesión con Google
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="w-full flex items-center gap-2.5 p-2 rounded-[14px] hover:bg-black/[0.045] text-left cursor-pointer"
            >
              {effectiveUserPhoto ? (
                <img
                  src={effectiveUserPhoto}
                  alt={effectiveUserName || 'Perfil'}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-black/10"
                />
              ) : (
                <div
                  style={{background: uiTheme.activeBg}}
                  className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center"
                >
                  {(effectiveUserName || 'U')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {effectiveUserName || 'Usuario GeoCam'}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {isLocalMode ? 'Modo Local (Sin nube)' : effectiveUserEmail}
                </p>
              </div>
            </button>
          </div>
        </aside>

        {/* Main Content Stage */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {/* Apple iOS Frosted Mobile Navigation Bar when outside CameraView */}
          {section !== 'camera' && (
            <header className="lg:hidden h-13 px-3 ios-glass-light flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCameraMode('photo');
                  setSection('camera');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full gc-btn-soft text-xs font-semibold cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 -ml-0.5" />
                <span>Cámara</span>
              </button>
              <span className="text-[15px] font-semibold text-slate-900 tracking-tight truncate">
                {section === 'teamspace'
                  ? teamspaceInitialTab === 'team'
                    ? 'Equipo'
                    : 'Galería'
                  : NAV_ITEMS.find((n) => n.id === section)?.label}
              </span>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="px-3 py-1.5 ios-bar-btn-light text-xs font-semibold cursor-pointer"
              >
                Menú
              </button>
            </header>
          )}

          {/* Active Workspace Module */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {section === 'camera' && (
              <CameraView
                mode={cameraMode}
                onSelectMode={handleSelectCameraMode}
                template={template}
                onUpdateTemplate={handleChangeTemplate}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                telemetry={telemetry}
                onRefreshTelemetry={() => refreshTelemetry(true)}
                onOverrideAddress={(addr) =>
                  setTelemetry((prev) => ({...prev, address: addr || prev.address}))
                }
                onSetCurrentPdv={handleSetCurrentPdv}
                activeTeam={activeTeam}
                projects={projects}
                activeProject={activeProject}
                onSelectProject={setActiveProjectId}
                authorId={effectiveUserId}
                authorName={effectiveUserName}
                userPhotoUrl={effectiveUserPhoto}
                latestCapture={captures[0] || null}
                pendingSyncCount={pendingSyncCount}
                isOnline={isOnline}
                previewCode={previewCode}
                checklistBinding={checklistBinding}
                onClearChecklistBinding={() => setChecklistBinding(null)}
                albumBinding={albumBinding}
                onClearAlbumBinding={() => setAlbumBinding(null)}
                registeredPdvs={albumPdvs}
                attendanceNextLabel={attendanceBinding?.label}
                onCaptureComplete={handleCaptureComplete}
                onOpenDrawer={() => setDrawerOpen(true)}
                onOpenTemplates={() => setTemplateSheetMode('catalog')}
                onOpenTemplateEditor={() => setTemplateSheetMode('editor')}
                onOpenVerify={() => {
                  setVerifyTargetCapture(captures[0] || null);
                  setSection('verify');
                }}
                onOpenGallery={() => {
                  setTeamspaceInitialTab('gallery');
                  setSection('teamspace');
                }}
                onOpenTeamspace={() => {
                  setTeamspaceInitialTab('gallery');
                  setSection('teamspace');
                }}
                notifications={teamNotifications}
                unreadNotificationCount={unreadNotificationCount}
                onOpenChecklistNotification={handleOpenChecklistNotification}
                onMarkNotificationsRead={handleMarkNotificationsRead}
              />
            )}

            {section === 'scanner' && (
              <DocumentScannerView
                uiThemePreset={settings.uiTheme}
                isSignedIn={Boolean(user)}
                driveToken={driveToken || getDriveAccessToken()}
                onRequestDriveAuth={async () => {
                  const res = await signInWithGoogleWorkspace(true);
                  if (res.accessToken) {
                    setDriveToken(res.accessToken);
                    return res.accessToken;
                  }
                  return getDriveAccessToken();
                }}
                onBackToCamera={() => {
                  setCameraMode('photo');
                  setSection('camera');
                }}
                onNotify={showToast}
              />
            )}

            {section === 'photo_album' && (
              <PhotoAlbumView
                uiThemePreset={settings.uiTheme}
                profileMode={activeProfileMode}
                user={user}
                activeTeam={activeTeam}
                members={members}
                currentUserId={effectiveUserId}
                currentUserName={effectiveUserName}
                currentUserEmail={effectiveUserEmail}
                currentUserRole={currentUserRole}
                captures={captures}
                telemetry={telemetry}
                driveToken={driveToken || getDriveAccessToken()}
                onRequestDriveAuth={async () => {
                  const res = await signInWithGoogleWorkspace(true);
                  if (res.accessToken) {
                    setDriveToken(res.accessToken);
                    return res.accessToken;
                  }
                  return getDriveAccessToken();
                }}
                onSignInGoogle={async () => {
                  await handleGoogleSignIn(false);
                }}
                pendingAlbumCapture={pendingAlbumCapture}
                onConsumePendingAlbumCapture={() => setPendingAlbumCapture(null)}
                onLaunchCameraForSlot={(binding) => {
                  // Auto-select matching corporate brand watermark (Popsy, Juan Valdez or Popsy + Kokoriko) & PDV label
                  // Photo Album captures include ONLY geolocation watermark (NO business card footer)
                  const presetId =
                    binding.marca === 'JUAN_VALDEZ'
                      ? 'juan_valdez'
                      : binding.marca === 'POPSY_KOKORIKO' || binding.marca === 'COOKIE_JAAR'
                      ? 'popsy_cookie_jaar'
                      : 'popsy';
                  const presetBase = hydrateTemplate(TEMPLATE_PRESETS[presetId]);
                  const nextTemplate: WatermarkTemplate = {
                    ...presetBase,
                    businessCard: {
                      ...presetBase.businessCard,
                      enabled: false,
                      title: corporateProfile.title || presetBase.businessCard.title,
                      subtitle: corporateProfile.fullName || presetBase.businessCard.subtitle,
                      phone: corporateProfile.phone || presetBase.businessCard.phone,
                      email: corporateProfile.email || presetBase.businessCard.email,
                      avatarDataUrl:
                        corporateProfile.avatarDataUrl || presetBase.businessCard.avatarDataUrl,
                    },
                    customFields: (presetBase.customFields || []).map((f) =>
                      /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label)
                        ? {...f, value: binding.nombrePdv, enabled: true}
                        : f,
                    ),
                  };
                  setTemplate(nextTemplate);
                  handleSetCurrentPdv(binding.nombrePdv);
                  setChecklistBinding(null);
                  setAttendanceBinding(null);
                  setAlbumBinding(binding);
                  setCameraMode('photo');
                  setSection('camera');
                  refreshTelemetry(true);
                  showToast(
                    `Cámara lista (solo geolocalización) · ${binding.nombrePdv} · ${binding.ranura}`,
                  );
                }}
                onOpenTeamHub={() => {
                  setTeamspaceInitialTab('team');
                  setSection('teamspace');
                }}
                onBackToCamera={() => {
                  setCameraMode('photo');
                  setSection('camera');
                }}
                onNotify={showToast}
                initialPdvId={albumFocusPdvId}
                onClearInitialPdvId={() => setAlbumFocusPdvId(null)}
              />
            )}

            {section === 'teamspace' && (
              <TeamspaceView
                uiThemePreset={settings.uiTheme}
                initialTab={teamspaceInitialTab}
                user={user}
                activeTeam={activeTeam}
                members={members}
                projects={projects}
                captures={captures}
                attendance={attendance}
                currentUserId={effectiveUserId}
                currentUserName={effectiveUserName}
                currentUserEmail={effectiveUserEmail}
                checklistsCount={checklists.length}
                kmlLayers={kmlLayers}
                onAddKmlLayer={(layer) => setKmlLayers((prev) => [...prev, layer])}
                onToggleKmlLayer={(id) =>
                  setKmlLayers((prev) =>
                    prev.map((l) => (l.id === id ? {...l, visible: !l.visible} : l)),
                  )
                }
                onRemoveKmlLayer={(id) =>
                  setKmlLayers((prev) => prev.filter((l) => l.id !== id))
                }
                onCreateProject={async (input) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    const created = await createProjectDoc(activeTeam.id, user.uid, input);
                    setProjects((prev) => [...prev, created]);
                    setActiveProjectId(created.id);
                    showToast(`Proyecto "${created.name}" creado.`);
                  } else {
                    const localCreated: Project = {
                      id: `proj_${Date.now().toString(36)}`,
                      teamId: activeTeam.id,
                      name: input.name.trim() || 'Nuevo Proyecto',
                      codePrefix: input.codePrefix.toUpperCase() || 'PRJ',
                      clientName: input.clientName || '',
                      status: 'active',
                      cameraOnlyStrict: Boolean(input.cameraOnlyStrict),
                      webhookUrl: input.webhookUrl || '',
                      kmlLayersCount: 0,
                      createdBy: effectiveUserId,
                    };
                    setProjects((prev) => [...prev, localCreated]);
                    setActiveProjectId(localCreated.id);
                    showToast(`Proyecto local "${localCreated.name}" creado.`);
                  }
                }}
                onUpdateProject={async (projectId, updates) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await updateProjectDoc(activeTeam.id, projectId, updates);
                  }
                  setProjects((prev) =>
                    prev.map((p) => (p.id === projectId ? {...p, ...updates} : p)),
                  );
                  showToast('Configuración de proyecto actualizada.');
                }}
                onToggleTeamStrict={async (strict) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await updateTeamSettings(activeTeam.id, {cameraOnlyStrict: strict});
                  }
                  setActiveTeam({...activeTeam, cameraOnlyStrict: strict});
                  showToast(
                    strict
                      ? 'Política Solo cámara GeoCam activada.'
                      : 'Política Solo cámara desactivada.',
                  );
                }}
                onRenameTeam={handleRenameTeam}
                onCreateTeam={async (name, company) => {
                  await handleCreateTeamAndSwitch(name, company);
                }}
                onJoinTeam={handleJoinTeamAndSwitch}
                onUpdateMemberRole={async (memberId, role: TeamRole) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await updateMemberRole(activeTeam.id, memberId, role);
                  }
                  setMembers((prev) =>
                    prev.map((m) => (m.uid === memberId ? {...m, role} : m)),
                  );
                  showToast('Rol del integrante actualizado.');
                }}
                onAddMember={handleAddTeamMember}
                onRemoveMember={handleRemoveTeamMember}
                onAnnotateCapture={(capture, imageUrl) =>
                  setAnnotateTarget({capture, imageUrl})
                }
                onVerifyCapture={(capture) => {
                  setVerifyTargetCapture(capture);
                  setSection('verify');
                }}
                onUploadCaptureToDrive={(capture) => setDriveConfirmQueue([capture])}
                onUpdateCaptureNotes={async (captureId, notes) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await updateCaptureDoc(activeTeam.id, captureId, {notes});
                  }
                  setCaptures((prev) =>
                    prev.map((c) => (c.id === captureId ? {...c, notes} : c)),
                  );
                  showToast('Nota actualizada.');
                }}
                onDeleteCapture={async (captureId) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await deleteCaptureDoc(activeTeam.id, captureId);
                  }
                  await deleteLocalMedia(captureId);
                  setCaptures((prev) => prev.filter((c) => c.id !== captureId));
                  showToast('Captura eliminada.');
                }}
                onCopyVerifyLink={handleCopyVerifyLink}
                onOpenCamera={() => {
                  setCameraMode('photo');
                  setSection('camera');
                }}
                onOpenChecklists={() => setSection('checklists')}
                onOpenPhotoAlbum={(pdvId) => {
                  if (pdvId) setAlbumFocusPdvId(pdvId);
                  setSection('photo_album');
                }}
                onNotify={showToast}
              />
            )}

            {section === 'attendance' && (
              <AttendanceMode
                logs={attendance}
                captures={captures}
                members={members}
                currentUserId={effectiveUserId}
                isTeamAdmin={
                  isLocalMode ||
                  members.find((m) => m.uid === effectiveUserId)?.role === 'owner' ||
                  members.find((m) => m.uid === effectiveUserId)?.role === 'admin' ||
                  activeTeam?.ownerId === effectiveUserId ||
                  effectiveUserEmail.toLowerCase() === 'faver1393@gmail.com'
                }
                telemetry={telemetry}
                onStartAttendancePhoto={(eventType, label) => {
                  setAttendanceBinding({eventType, label});
                  setCameraMode('attendance');
                  setSection('camera');
                  showToast(`Toma la foto para registrar: ${label}`);
                }}
              />
            )}

            {section === 'checklists' && (
              <ChecklistMode
                checklists={checklists}
                captures={captures}
                projects={projects}
                members={members}
                activeProject={activeProject}
                activeTemplateId={template.id}
                teamId={activeTeam?.id || 'local_team'}
                authorId={effectiveUserId}
                authorName={effectiveUserName}
                currentUserRole={currentUserRole}
                telemetry={telemetry}
                onRefreshTelemetry={() => refreshTelemetry(true)}
                draft={checklistDraft}
                onUpdateDraft={setChecklistDraft}
                onResetDraft={() => setChecklistDraft({...EMPTY_CHECKLIST_DRAFT})}
                initialSelectedId={selectedChecklistFromNotif}
                onClearInitialSelected={() => setSelectedChecklistFromNotif(null)}
                onSaveChecklist={async (run, isNew, updateMeta = false) => {
                  setChecklists((prev) =>
                    isNew ? [run, ...prev] : prev.map((c) => (c.id === run.id ? run : c)),
                  );
                  if (!user || !activeTeam || activeTeam.id === 'local_team') {
                    showToast(
                      isNew
                        ? `Checklist guardado en Modo Local (${run.totalSteps} tareas).`
                        : 'Checklist actualizado localmente.',
                    );
                    return;
                  }
                  try {
                    await saveChecklistRunDoc(run, isNew, updateMeta);
                    if (isNew) {
                      showToast(
                        run.assigneeName
                          ? `Checklist enviado a ${run.assigneeName} (${run.totalSteps} tareas).`
                          : `Checklist enviado al equipo (${run.totalSteps} tareas).`,
                      );
                    } else if (run.status === 'pending_review') {
                      showToast(
                        `Checklist finalizado y enviado para revisión de ${run.authorName}.`,
                      );
                    } else if (run.status === 'completed') {
                      showToast('Checklist aprobado y cerrado definitivamente.');
                    } else if (run.reviewNote && updateMeta) {
                      showToast('Checklist devuelto al responsable para corrección.');
                    } else if (updateMeta) {
                      showToast(
                        run.assigneeName
                          ? `Checklist reasignado a ${run.assigneeName}.`
                          : 'Checklist asignado a todo el equipo.',
                      );
                    }
                  } catch {
                    showToast('Checklist guardado localmente (error al sincronizar).');
                  }
                }}
                onLaunchCameraForDraftItem={({mode: draftMode, itemId, itemNumber, locationName, title}) => {
                  refreshTelemetry();
                  setChecklistBinding({
                    checklistId: draftMode === 'retake' ? '__DRAFT_RETAKE__' : '__DRAFT_ADD__',
                    checklistTitle: locationName || title || 'Nuevo Checklist',
                    stepId: itemId || `draft_item_${itemNumber}`,
                    stepLabel: `Hallazgo #${itemNumber}${locationName ? ` · ${locationName}` : ''}`,
                    phase: 'before',
                  });
                  setCameraMode('photo');
                  setSection('camera');
                  showToast(`Toma la foto ANTES #${itemNumber} para agregarla al checklist.`);
                }}
                onLaunchCameraForStep={(binding) => {
                  setChecklistBinding(binding);
                  setCameraMode('photo');
                  setSection('camera');
                }}
              />
            )}

            {section === 'reports' && (
              <ReportsExportView
                captures={captures}
                attendance={attendance}
                kmlLayers={kmlLayers}
                activeTeam={activeTeam}
                activeProject={activeProject}
                onImportFromAlbum={handleImportFromAlbum}
                onUploadBatchToDrive={(list) => setDriveConfirmQueue(list)}
                onCopyLiveShareLink={handleCopyVerifyLink}
                onNotify={showToast}
              />
            )}

            {section === 'verify' && (
              <VerificationCenter
                initialCode={urlVerifyCode || verifyTargetCapture?.photoCode || ''}
                initialCapture={verifyTargetCapture}
                captures={captures}
                onSaveAiResult={async (captureId, verdict, summary) => {
                  if (!activeTeam) return;
                  if (user && activeTeam.id !== 'local_team') {
                    await updateCaptureDoc(activeTeam.id, captureId, {
                      aiVerdict: verdict,
                      aiSummary: summary,
                    });
                  }
                  setCaptures((prev) =>
                    prev.map((c) =>
                      c.id === captureId ? {...c, aiVerdict: verdict, aiSummary: summary} : c,
                    ),
                  );
                }}
              />
            )}

            {section === 'settings' && (
              <SettingsView
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                corporateProfile={corporateProfile}
                onUpdateCorporateProfile={handleUpdateCorporateProfile}
                userPhotoUrl={effectiveUserPhoto}
                hasDriveToken={Boolean(driveToken || getDriveAccessToken())}
                onReconnectDrive={() => handleGoogleSignIn(true)}
                onShareCompanyTemplate={handleShareCompanyTemplate}
                userEmail={effectiveUserEmail}
                isLocalMode={isLocalMode}
                onSignInGoogle={() => handleGoogleSignIn(false)}
                onNotify={showToast}
              />
            )}
          </div>
        </main>
      </div>

      {/* Left Slide-Over Drawer (Android Screenshot 3) */}
      <LeftDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        user={user}
        localDisplayName={effectiveUserName}
        localAvatarUrl={effectiveUserPhoto}
        isLocalMode={isLocalMode}
        onSignInGoogle={() => handleGoogleSignIn(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        activeTeam={activeTeam}
        teams={teams}
        onSwitchTeam={async (teamId) => {
          const next = teams.find((t) => t.id === teamId);
          if (!next || !user) return;
          await switchActiveTeam(user.uid, teamId);
          await hydrateTeamWorkspace(next);
          showToast(`Cambiado al equipo "${next.name}".`);
        }}
        onCreateTeam={async (name, company) => {
          await handleCreateTeamAndSwitch(name, company);
        }}
        onRenameTeam={handleRenameTeam}
        onShareTeamInvite={handleShareTeamInvite}
        onShareApp={handleShareAppApk}
        onJoinTeam={handleJoinTeamAndSwitch}
        onOpenSettings={() => setSection('settings')}
        onOpenTemplates={() => setTemplateSheetMode('catalog')}
        onOpenTeamspace={() => {
          setTeamspaceInitialTab('gallery');
          setSection('teamspace');
        }}
        onOpenTeamHub={() => {
          setTeamspaceInitialTab('team');
          setSection('teamspace');
        }}
        onOpenScanner={() => setSection('scanner')}
        onOpenPhotoAlbum={() => setSection('photo_album')}
        onOpenChecklists={() => setSection('checklists')}
        onOpenAttendance={() => setSection('attendance')}
        onOpenReports={() => setSection('reports')}
        profileMode={activeProfileMode}
        unreadChecklistsCount={unreadNotificationCount}
        onSignOut={async () => {
          setDrawerOpen(false);
          if (user) {
            await signOutGeoCam();
            showToast('Sesión cerrada. Sigues trabajando en Modo Local.');
          }
        }}
      />

      {/* Template Catalog (17 presets + Mis Plantillas), Editor & Tarjeta de Visita Sub-Editor */}
      <TemplateSheets
        mode={templateSheetMode}
        onChangeMode={setTemplateSheetMode}
        template={template}
        onChangeTemplate={handleChangeTemplate}
        savedTemplates={savedTemplates}
        onSaveAsNewTemplate={handleSaveAsNewTemplate}
        onDeleteSavedTemplate={handleDeleteSavedTemplate}
        telemetry={telemetry}
        authorName={effectiveUserName}
        projectName={activeProject?.name || 'Proyecto General'}
        previewCode={previewCode}
        corporateProfile={corporateProfile}
        userPhotoUrl={effectiveUserPhoto}
        onShareTemplate={handleShareCompanyTemplate}
      />

      {/* Photo Annotation Editor ("Marcar fotos") */}
      <AnnotateModal
        open={Boolean(annotateTarget)}
        captureId={annotateTarget?.capture.id || ''}
        fallbackImageUrl={annotateTarget?.capture.thumbnailDataUrl || annotateTarget?.imageUrl || ''}
        title={annotateTarget?.capture.fileName || ''}
        onClose={() => setAnnotateTarget(null)}
        onSaveAnnotated={async (annotatedDataUrl, blob, saveMode) => {
          if (!annotateTarget || !activeTeam) return;
          const cap = annotateTarget.capture;

          // Compress thumbnail for gallery / Firestore
          const img = new Image();
          img.src = annotatedDataUrl;
          await new Promise((r) => {
            img.onload = r;
            img.onerror = r;
          });
          const c = document.createElement('canvas');
          const ratio = Math.min(1, 560 / Math.max(1, img.width));
          c.width = Math.max(1, Math.round(img.width * ratio));
          c.height = Math.max(1, Math.round(img.height * ratio));
          c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
          const thumb = c.toDataURL('image/jpeg', 0.74);

          if (saveMode === 'copy') {
            const newId = `cap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
            const newPhotoCode = generatePhotoCode14();
            const newSha = await computeBlobSha256(blob);
            const copyFileName = cap.fileName.replace(/(\.[^.]+)?$/, '_MARCADA.jpg');

            const copyCapture: FieldCapture = {
              ...cap,
              id: newId,
              fileName: copyFileName,
              photoCode: newPhotoCode,
              sha256: newSha,
              capturedAtIso: new Date().toISOString(),
              thumbnailDataUrl: thumb,
              notes: cap.notes ? `${cap.notes} (Marcada)` : 'Copia marcada',
              syncStatus: user && navigator.onLine && activeTeam.id !== 'local_team' ? 'synced' : 'synced',
            };

            await saveLocalMedia({
              id: newId,
              stampedBlob: blob,
              mimeType: 'image/jpeg',
              savedAt: Date.now(),
            });

            savePhotoToDeviceGallery(blob, copyFileName, 'image/jpeg', {
              allowBrowserDownloadFallback: false,
            }).catch(() => {});

            if (user && navigator.onLine && activeTeam.id !== 'local_team') {
              await saveCaptureAndLedger(copyCapture).catch(() => {});
            }

            setCaptures((prev) => [copyCapture, ...prev]);
            showToast('Copia marcada guardada. La foto original se conservó intacta.');
          } else {
            const local = await getLocalMedia(cap.id);
            await saveLocalMedia({
              id: cap.id,
              stampedBlob: blob,
              originalBlob: local?.originalBlob,
              mimeType: 'image/jpeg',
              savedAt: Date.now(),
            });

            savePhotoToDeviceGallery(blob, cap.fileName, 'image/jpeg', {
              allowBrowserDownloadFallback: false,
            }).catch(() => {});

            if (user && activeTeam.id !== 'local_team') {
              await updateCaptureDoc(activeTeam.id, cap.id, {thumbnailDataUrl: thumb}).catch(() => {});
            }
            setCaptures((prev) =>
              prev.map((item) => (item.id === cap.id ? {...item, thumbnailDataUrl: thumb} : item)),
            );
            showToast('Foto original actualizada con tus marcas.');
          }
        }}
      />

      {/* Mandatory Google Drive Write Confirmation Modal (workspace-integration rule) */}
      {driveConfirmQueue && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop flex items-center justify-center p-4">
          <div className="ios-modal-card max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-[12px] gc-icon-tile-solid flex items-center justify-center shrink-0">
                <CloudUpload className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-[17px] font-bold text-slate-900 tracking-tight">
                  Confirmar subida a Google Drive
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Se crearán/usarán las carpetas <strong>GeoCam / Proyecto</strong> en tu Google
                  Drive y se subirán <strong>{driveConfirmQueue.length} archivo(s)</strong>:
                </p>
              </div>
            </div>

            <ul className="max-h-36 overflow-y-auto rounded-[14px] bg-[#F2F2F7] border border-black/[0.06] p-3 text-xs font-mono-tabular text-slate-700 space-y-1">
              {driveConfirmQueue.map((c) => (
                <li key={c.id} className="truncate">
                  • {c.projectName}/{c.fileName}
                </li>
              ))}
            </ul>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={driveUploading}
                onClick={() => setDriveConfirmQueue(null)}
                className="flex-1 py-2.5 rounded-full ios-bar-btn-light text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={driveUploading}
                onClick={executeConfirmedDriveUpload}
                className="flex-1 py-2.5 rounded-full gc-btn-primary text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                {driveUploading ? 'Subiendo...' : 'Confirmar y subir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory First-Launch Profile Mode Selector (Gerente vs Líder de Punto) */}
      <ProfileModeGate
        open={!settings.profileModeSelected && section !== 'verify'}
        uiThemePreset={settings.uiTheme}
        appIconColor={settings.appIconColor}
        onSelectMode={(chosenMode) => {
          handleUpdateSettings({
            profileMode: chosenMode,
            profileModeSelected: true,
          });
          showToast(
            chosenMode === 'manager'
              ? 'Perfil Gerente / Administrador activado.'
              : 'Perfil Líder de Punto activado (interfaz limpia).',
          );
        }}
      />

      {/* First-Launch Setup Wizard: Business Card -> Optional Google/Drive + Team -> App & Icon Colors */}
      <LocalCardSetupModal
        open={Boolean(settings.profileModeSelected) && showLocalCardSetup && section !== 'verify'}
        initialStep={onboardingInitialStep}
        initialProfile={corporateProfile}
        pendingJoinCode={pendingJoinCode}
        user={user}
        hasDriveToken={Boolean(driveToken)}
        signingIn={signingIn}
        activeTeam={activeTeam}
        uiThemePreset={settings.uiTheme || 'cookie_mint'}
        appIconColor={settings.appIconColor || 'verde'}
        onSelectUiTheme={(preset) => {
          setSettings((prev) => ({...prev, uiTheme: preset}));
        }}
        onSelectAppIconColor={(color) => {
          setSettings((prev) => ({...prev, appIconColor: color}));
          const res = applyAppIconChoice(color, true);
          if (res.nativeApplied) {
            showToast('Ícono del celular actualizado.');
          }
        }}
        onSaveProfile={(profile) => {
          handleUpdateCorporateProfile(profile);
          showToast('Tarjeta de visita guardada en este dispositivo.');
        }}
        onSignInGoogle={async (includeDrive) => {
          setOnboardingInitialStep('workspace');
          await handleGoogleSignIn(includeDrive);
        }}
        onCreateTeam={handleCreateTeamAndSwitch}
        onJoinTeam={handleJoinTeamAndSwitch}
        onFinish={() => {
          try {
            localStorage.setItem(LOCAL_CARD_ONBOARDED_KEY, '1');
            localStorage.removeItem(ONBOARDING_RESUME_WORKSPACE_KEY);
          } catch {
            // ignore storage limits
          }
          setShowLocalCardSetup(false);
        }}
        onNotify={showToast}
      />

      {/* Offline Network Banner */}
      <OfflineIndicator pendingCount={pendingSyncCount} />

      {/* Automatic / Mandatory Vercel OTA Live Update Modal */}
      {otaUpdate?.status === 'update_available' &&
        (otaUpdate.remote?.mandatory !== false || !otaDismissed) && (() => {
          const isMandatory = otaUpdate.remote?.mandatory !== false;
          const changeItems =
            otaUpdate.remote?.changes && otaUpdate.remote.changes.length > 0
              ? otaUpdate.remote.changes
              : [
                  otaUpdate.remote?.notes ||
                    'Mejoras de rendimiento y correcciones importantes listas para instalar.',
                ];

          return (
            <div className="fixed inset-0 z-[80] bg-slate-950/85 backdrop-blur-md safe-area-shell flex items-center justify-center p-4">
              <div className="w-full max-w-md rounded-3xl bg-slate-900 text-white border border-emerald-400/35 shadow-2xl overflow-hidden">
                <div className="px-5 pt-5 pb-4 bg-gradient-to-br from-emerald-600/25 via-slate-900 to-slate-900 border-b border-white/10">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                        <RefreshCw className={`w-5 h-5 ${otaApplying ? 'animate-spin' : ''}`} />
                      </div>
                      <div>
                        <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                          {isMandatory ? 'Actualización obligatoria' : 'Nueva versión disponible'}
                        </span>
                        <h3 className="text-base font-extrabold text-white mt-1">
                          GeoCam v{otaUpdate.remote?.version}
                        </h3>
                        <p className="text-[11px] text-slate-400 font-mono-tabular">
                          Versión actual v{otaUpdate.currentVersion} → Nueva v{otaUpdate.remote?.version}
                        </p>
                      </div>
                    </div>
                    {!isMandatory && (
                      <button
                        type="button"
                        onClick={() => setOtaDismissed(true)}
                        aria-label="Cerrar aviso OTA"
                        className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {otaUpdate.remote?.notes && (
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {otaUpdate.remote.notes}
                    </p>
                  )}

                  <div className="rounded-2xl bg-slate-950/70 border border-white/10 p-3.5 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>¿Qué cambió en esta versión?</span>
                    </p>
                    <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {changeItems.map((item, idx) => {
                        const isRemoved = /^se quitó|^eliminado/i.test(item.trim());
                        const isAdded = /^se agregó|^nuevo/i.test(item.trim());
                        return (
                          <li key={idx} className="flex items-start gap-2 text-xs text-slate-200 leading-snug">
                            <span
                              className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                                isRemoved
                                  ? 'bg-rose-400'
                                  : isAdded
                                  ? 'bg-emerald-400'
                                  : 'gc-bg-accent'
                              }`}
                            />
                            <span>{item}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={otaApplying}
                      onClick={() => {
                        setOtaApplying(true);
                        void applyOtaUpdate(otaUpdate.otaUrl);
                      }}
                      className="w-full py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:opacity-70"
                    >
                      <RefreshCw className={`w-4 h-4 ${otaApplying ? 'animate-spin' : ''}`} />
                      <span>
                        {otaApplying
                          ? 'Instalando actualización...'
                          : isMandatory && !otaCountdownPaused && otaAutoCountdown !== null
                          ? `Instalar ahora (automático en ${otaAutoCountdown}s)`
                          : 'Instalar actualización ahora'}
                      </span>
                    </button>

                    {isMandatory && !otaApplying && (
                      <button
                        type="button"
                        onClick={() => setOtaCountdownPaused((prev) => !prev)}
                        className="w-full py-1.5 text-[11px] font-semibold text-slate-400 hover:text-white cursor-pointer"
                      >
                        {otaCountdownPaused
                          ? 'Reanudar instalación automática'
                          : 'Pausar cuenta regresiva para leer los cambios'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Post-Update "Qué cambió" Confirmation Modal (shown once right after a version upgrade) */}
      {justUpdatedFrom &&
        !showLocalCardSetup &&
        otaUpdate?.status !== 'update_available' && (
          <div className="fixed inset-0 z-[75] ios-modal-backdrop safe-area-shell flex items-center justify-center p-4">
            <div className="w-full max-w-md ios-modal-card text-slate-900 overflow-hidden">
              <div className="px-5 pt-5 pb-4 bg-gradient-to-br from-emerald-50/80 via-white to-white border-b border-black/[0.06] flex items-center gap-3">
                <div className="w-11 h-11 rounded-[13px] gc-icon-tile-solid flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full gc-surface-soft gc-text-accent">
                    Actualización completada
                  </span>
                  <h3 className="text-[16px] font-bold text-slate-900 tracking-tight mt-0.5">
                    GeoCam se actualizó a la v{CURRENT_APP_VERSION}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono-tabular">
                    Desde v{justUpdatedFrom} → v{CURRENT_APP_VERSION}
                  </p>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <p className="text-xs text-slate-600 leading-relaxed">{CURRENT_RELEASE_NOTES}</p>

                <div className="rounded-[16px] bg-[#F2F2F7] border border-black/[0.06] p-3.5 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 gc-icon-accent" />
                    <span>Novedades de esta versión</span>
                  </p>
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {CURRENT_RELEASE_CHANGES.map((item, idx) => {
                      const isRemoved = /^se quitó|^eliminado/i.test(item.trim());
                      return (
                        <li key={idx} className="flex items-start gap-2 text-xs text-slate-700 leading-snug">
                          <span
                            className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                              isRemoved ? 'bg-[#FF3B30]' : 'gc-bg-accent'
                            }`}
                          />
                          <span>{item}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    markCurrentVersionSeen();
                    setJustUpdatedFrom(null);
                  }}
                  className="w-full py-3 rounded-full gc-btn-primary text-sm font-semibold cursor-pointer"
                >
                  Entendido, continuar
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Share GeoCam App (Promo Card + Native Android Share Sheet) */}
      {shareAppModalOpen && (
        <div
          className="fixed inset-0 z-[78] ios-modal-backdrop safe-area-shell flex items-center justify-center p-4"
          onClick={() => setShareAppModalOpen(false)}
        >
          <div
            className="w-full max-w-md ios-modal-card text-slate-900 overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-[11px] gc-icon-tile-solid flex items-center justify-center shrink-0">
                  <Share2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[15px] font-bold text-slate-900 tracking-tight">Compartir GeoCam</h3>
                  <p className="text-[11px] text-slate-500">
                    Envía la tarjeta promocional y el enlace del APK
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareAppModalOpen(false)}
                aria-label="Cerrar compartir app"
                className="w-8 h-8 rounded-full ios-bar-btn-light text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto">
              {/* Visual Promo Card Preview */}
              <div className="rounded-[18px] overflow-hidden border border-black/[0.08] bg-slate-950 aspect-[4/3] shadow-sm">
                <img
                  src={sharePromoPreviewUrl || geocamShareBgUrl}
                  alt="Tarjeta promocional de GeoCam"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="rounded-[16px] bg-[#F2F2F7] border border-black/[0.06] p-3 space-y-1.5">
                <p className="text-xs font-bold text-slate-800">
                  ¿Qué recibe la persona al compartir?
                </p>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Recibe esta imagen de presentación junto con una breve explicación de GeoCam y el
                  enlace directo para descargar el APK. Al abrirla en su celular, se actualizará
                  automáticamente a la versión más reciente.
                </p>
              </div>

              <div className="space-y-2 pt-0.5">
                <button
                  type="button"
                  disabled={shareAppBusy}
                  onClick={() => {
                    void handleLaunchNativeAppShare();
                  }}
                  className="w-full py-3 rounded-full gc-btn-primary text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Share2 className="w-4 h-4" />
                  <span>
                    {shareAppBusy
                      ? 'Abriendo opciones de compartir...'
                      : 'Compartir por WhatsApp y otras apps'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const msg = buildGeoCamAppShareMessage(
                      getPublicApkDownloadUrl(),
                      getPublicAppUrl(),
                    );
                    navigator.clipboard?.writeText(msg).catch(() => {});
                    showToast('Mensaje con descripción y enlace del APK copiado.');
                  }}
                  className="w-full py-2.5 rounded-full ios-bar-btn-light text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar mensaje y enlace del APK</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {toastMsg && (
        <div className="fixed top-4 right-4 z-50 max-w-sm rounded-xl bg-slate-900 text-white px-4 py-3 text-xs font-medium shadow-xl border border-white/10">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
