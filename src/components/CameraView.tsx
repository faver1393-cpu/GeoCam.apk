import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  ClipboardCheck,
  CloudUpload,
  Crosshair,
  Edit3,
  Flashlight,
  Focus,
  Grid3X3,
  Image as ImageIcon,
  Lock,
  MapPin,
  Menu,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Store,
  SunMedium,
  SwitchCamera,
  Unlock,
  Upload,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import type {
  AlbumMarca,
  AlbumPdvRecord,
  AspectRatioOption,
  CameraMode,
  CameraSettings,
  ChecklistPhotoPhase,
  FieldCapture,
  Project,
  TeamNotificationItem,
  Teamspace,
  TelemetrySnapshot,
  WatermarkTemplate,
} from '../types/geocam';
import {
  buildAutoFileName,
  computeBlobSha256,
  formatCoordinates,
  generatePhotoCode14,
  getClockDriftSeconds,
  getEstimatedNetworkDate,
  loadStaticMiniMapImage,
  matchRegisteredPdvsToLocation,
  resolveSmartPdvName,
  splitStructuredAddress,
} from '../lib/telemetry';
import {
  createThumbnailDataUrl,
  drawWatermarkOverlay,
  loadImageFromDataUrl,
} from '../lib/watermarkRenderer';
import {
  CAMERA_STYLE_PROFILES,
  MONO_OPTICAL_FILTER_OPTIONS,
  TONE_STRENGTH_OPTIONS,
  TONE_TINT_OPTIONS,
  applyCameraStyleMatrixToCanvas,
  getActiveCameraStyleSummary,
  getCameraStyleColorMatrix,
  getCameraStyleCssFilter,
  getCameraStyleProfile,
  getLiveVideoStyleFilter,
} from '../lib/cameraStyles';
import {
  BusinessCardFooterBar,
  isCorporateBrandTemplate,
  LiveWatermarkHud,
  resolveBusinessCardLogo,
} from './LiveWatermarkHud';
import {VoiceDictationButton} from './VoiceDictationButton';
import {saveLocalMedia} from '../lib/offlineDb';
import {getUiTheme, pushGeoCamBackGuard} from '../lib/uiTheme';
import {AndroidSafeTextarea} from './AndroidSafeInput';
import {IosSelect} from './IosSelect';
import {
  applyExposureCompensation,
  applyFocusMode,
  applyOpticalZoom,
  configureFastContinuousFocus,
  detectHardwareCapabilities,
  enumerateCameraLenses,
  grabZeroLagFrame,
  pickPreferredLens,
  setCameraTorch,
  triggerTapToFocus,
  type CameraDeviceOption,
  type CameraHardwareCapabilities,
  type FlashMode,
  type FocusModeOption,
} from '../lib/cameraEngine';

interface CameraViewProps {
  mode: CameraMode;
  onSelectMode: (mode: CameraMode) => void;
  template: WatermarkTemplate;
  onUpdateTemplate: (next: WatermarkTemplate) => void;
  settings: CameraSettings;
  onUpdateSettings: (patch: Partial<CameraSettings>) => void;
  telemetry: TelemetrySnapshot;
  onRefreshTelemetry: () => void;
  onOverrideAddress: (address: string) => void;
  onSetCurrentPdv?: (pdvName: string) => void;
  activeTeam: Teamspace | null;
  projects: Project[];
  activeProject: Project | null;
  onSelectProject: (projectId: string) => void;
  authorId: string;
  authorName: string;
  userPhotoUrl?: string;
  latestCapture: FieldCapture | null;
  pendingSyncCount: number;
  isOnline: boolean;
  previewCode: string;
  checklistBinding?: {
    checklistId: string;
    checklistTitle: string;
    stepId: string;
    stepLabel: string;
    phase?: ChecklistPhotoPhase;
  } | null;
  onClearChecklistBinding?: () => void;
  albumBinding?: {
    pdvId?: string;
    codigoPdv: string;
    nombrePdv: string;
    marca: AlbumMarca;
    ranura: string;
  } | null;
  onClearAlbumBinding?: () => void;
  registeredPdvs?: AlbumPdvRecord[];
  attendanceNextLabel?: string;
  onCaptureComplete: (capture: FieldCapture, stampedBlob: Blob) => Promise<void>;
  onOpenDrawer: () => void;
  onOpenTemplates: () => void;
  onOpenTemplateEditor: () => void;
  onOpenVerify: () => void;
  onOpenGallery: () => void;
  onOpenTeamspace: () => void;
  notifications?: TeamNotificationItem[];
  unreadNotificationCount?: number;
  onOpenChecklistNotification?: (notification: TeamNotificationItem) => void;
  onMarkNotificationsRead?: () => void;
}

const STANDARD_ZOOM_LEVELS = [4, 2, 1];
const ULTRAWIDE_ZOOM_LEVELS = [4, 2, 1, 0.5];

const ASPECT_RATIO_CYCLE: AspectRatioOption[] = ['full', '3:4', '9:16', '1:1'];

const FOCUS_LABELS: Record<FocusModeOption, string> = {
  continuous: 'AF-C',
  'single-shot': 'AF-S',
  macro: 'Macro',
  infinity: '∞ Inf',
  manual: 'Manual',
};

function playShutterBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(340, ctx.currentTime + 0.06);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // ignore audio restrictions
  }
}

export const CameraView: React.FC<CameraViewProps> = ({
  mode,
  onSelectMode,
  template,
  onUpdateTemplate,
  settings,
  onUpdateSettings,
  telemetry,
  onRefreshTelemetry,
  onOverrideAddress,
  onSetCurrentPdv,
  activeTeam,
  projects,
  activeProject,
  onSelectProject,
  authorId,
  authorName,
  userPhotoUrl,
  latestCapture,
  pendingSyncCount,
  isOnline,
  previewCode,
  checklistBinding,
  onClearChecklistBinding,
  albumBinding,
  onClearAlbumBinding,
  registeredPdvs = [],
  attendanceNextLabel,
  onCaptureComplete,
  onOpenDrawer,
  onOpenTemplates: _onOpenTemplates,
  onOpenTemplateEditor,
  onOpenVerify,
  onOpenGallery,
  onOpenTeamspace,
  notifications = [],
  unreadNotificationCount = 0,
  onOpenChecklistNotification,
  onMarkNotificationsRead,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [dismissedBannerKey, setDismissedBannerKey] = useState('');
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [nearbyDropdownOpen, setNearbyDropdownOpen] = useState(false);
  const [nearbySearchQuery, setNearbySearchQuery] = useState('');
  const [showGpsTechDetails, setShowGpsTechDetails] = useState(false);

  const registeredMatches = useMemo(
    () =>
      matchRegisteredPdvsToLocation(
        registeredPdvs,
        telemetry.lat,
        telemetry.lng,
        telemetry.city,
        telemetry.address,
      ),
    [registeredPdvs, telemetry.lat, telemetry.lng, telemetry.city, telemetry.address],
  );
  const closestRegisteredPdv = registeredMatches[0] || null;
  const activeStyleProfile = useMemo(
    () => getCameraStyleProfile(settings.filter),
    [settings.filter],
  );
  const activeStyleSummary = useMemo(
    () => getActiveCameraStyleSummary(settings),
    [settings.filter, settings.monoFilter, settings.toneTint, settings.toneStrength],
  );
  const liveStyle = useMemo(
    () => getLiveVideoStyleFilter(settings, 'geocam-live-style-filter'),
    [settings.filter, settings.monoFilter, settings.toneTint, settings.toneStrength],
  );
  const handleCycleAspectRatio = () => {
    const idx = ASPECT_RATIO_CYCLE.indexOf(settings.aspectRatio);
    const next = ASPECT_RATIO_CYCLE[(idx + 1) % ASPECT_RATIO_CYCLE.length];
    onUpdateSettings({aspectRatio: next});
  };
  const viewfinderRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordRafRef = useRef<number | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const fallbackFileInputRef = useRef<HTMLInputElement>(null);
  const autoResetAfTimerRef = useRef<number | null>(null);
  const hideReticleTimerRef = useRef<number | null>(null);

  // Pre-cached watermark assets for ZERO-SHUTTER-LAG capture
  const cachedMiniMapRef = useRef<{key: string; img: HTMLImageElement | null}>({key: '', img: null});
  const cachedLogoRef = useRef<HTMLImageElement | null>(null);
  const cachedAvatarRef = useRef<HTMLImageElement | null>(null);
  const cachedBizLogoRef = useRef<HTMLImageElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [availableLenses, setAvailableLenses] = useState<CameraDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [activeLensId, setActiveLensId] = useState<string>('');
  const [hwCaps, setHwCaps] = useState<CameraHardwareCapabilities>(() =>
    detectHardwareCapabilities(null),
  );
  const activeStreamDeviceIdRef = useRef<string>('');
  const pendingZoomRef = useRef<number | null>(null);
  const flashModeRef = useRef<FlashMode>('off');
  const cameraHintTimerRef = useRef<number | null>(null);
  const cameraStartSeqRef = useRef<number>(0);
  const autoLensLockedOnceRef = useRef<boolean>(false);
  const cameraStateRef = useRef<'starting' | 'ready' | 'fallback'>('starting');

  // Fast-Focus Optical Controls (Open Camera-inspired)
  const [focusMode, setFocusMode] = useState<FocusModeOption>('continuous');
  const [afLocked, setAfLocked] = useState(false);
  const [manualFocusDist, setManualFocusDist] = useState<number>(0.5);
  const [exposureEv, setExposureEv] = useState<number>(0);
  const [proPanelOpen, setProPanelOpen] = useState(false);
  const [focusReticle, setFocusReticle] = useState<{
    xPct: number;
    yPct: number;
    status: 'focusing' | 'locked' | 'fallback';
  } | null>(null);

  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [selfieFlashActive, setSelfieFlashActive] = useState(false);
  const [cameraStatusHint, setCameraStatusHint] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [digitalZoom, setDigitalZoom] = useState<number>(1);
  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'fallback'>('starting');
  const [cameraErrorMsg, setCameraErrorMsg] = useState('');
  const [shutterFlash, setShutterFlash] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [refreshingNearby, setRefreshingNearby] = useState(false);
  const [addressDraft, setAddressDraft] = useState(telemetry.address);
  const [pdvDraft, setPdvDraft] = useState('');
  const [liveClockNow, setLiveClockNow] = useState<Date>(() => getEstimatedNetworkDate());
  const uiTheme = getUiTheme(settings.uiTheme);

  useEffect(() => {
    flashModeRef.current = flashMode;
  }, [flashMode]);

  useEffect(() => {
    cameraStateRef.current = cameraState;
  }, [cameraState]);

  // Push Android Back guard whenever an internal camera overlay/modal opens
  useEffect(() => {
    if (locationModalOpen || quickNoteOpen || notifOpen || proPanelOpen) {
      pushGeoCamBackGuard();
    }
  }, [locationModalOpen, quickNoteOpen, notifOpen, proPanelOpen]);

  // Handle Android physical Back button inside CameraView modals before navigating away
  useEffect(() => {
    const onBack = (e: Event) => {
      if (locationModalOpen) {
        e.preventDefault();
        setLocationModalOpen(false);
      } else if (quickNoteOpen) {
        e.preventDefault();
        setQuickNoteOpen(false);
      } else if (notifOpen) {
        e.preventDefault();
        setNotifOpen(false);
      } else if (proPanelOpen) {
        e.preventDefault();
        setProPanelOpen(false);
      }
    };
    window.addEventListener('geocam-back', onBack);
    return () => window.removeEventListener('geocam-back', onBack);
  }, [locationModalOpen, quickNoteOpen, notifOpen, proPanelOpen]);

  const showCameraHint = useCallback((msg: string) => {
    setCameraStatusHint(msg);
    if (cameraHintTimerRef.current) window.clearTimeout(cameraHintTimerRef.current);
    cameraHintTimerRef.current = window.setTimeout(() => {
      setCameraStatusHint('');
    }, 2200);
  }, []);

  // Tick live HUD clock every second
  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveClockNow(getEstimatedNetworkDate());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Keep location modal inputs synced whenever live GPS resolves a real address or nearest place
  useEffect(() => {
    if (!locationModalOpen) return;
    if (telemetry.address) {
      setAddressDraft(telemetry.address);
    }
    const nearbyRegistered = closestRegisteredPdv?.isNearbyMatch ? closestRegisteredPdv : null;
    const smart =
      nearbyRegistered?.name ||
      resolveSmartPdvName(
        template.id,
        telemetry.detectedPlaceName,
        telemetry.detectedMallName,
      ) ||
      (telemetry.gpsStatus === 'locked' ? 'No aplica' : '');
    if (smart) {
      setPdvDraft((prev) => {
        const trimmed = prev.trim();
        const isPlaceholder =
          !trimmed ||
          trimmed === 'Tienda / PDV Principal' ||
          trimmed === 'Heladería Principal' ||
          trimmed === 'PDV Popsy + Cookie Jaar';
        return isPlaceholder ? smart : prev;
      });
    }
  }, [
    locationModalOpen,
    closestRegisteredPdv,
    telemetry.address,
    telemetry.detectedPlaceName,
    telemetry.detectedMallName,
    telemetry.gpsStatus,
    template.id,
  ]);

  // Automatically refresh live GPS & nearby places whenever user opens "¿Dónde estoy?"
  useEffect(() => {
    if (!locationModalOpen) {
      setRefreshingNearby(false);
      return;
    }
    setRefreshingNearby(true);
    onRefreshTelemetry();
    const t = window.setTimeout(() => setRefreshingNearby(false), 3200);
    return () => window.clearTimeout(t);
  }, [locationModalOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (telemetry.nearbyPlaces && telemetry.nearbyPlaces.length > 0) {
      setRefreshingNearby(false);
    }
  }, [telemetry.nearbyPlaces]);

  const handleManualNearbyRefresh = useCallback(() => {
    setRefreshingNearby(true);
    onRefreshTelemetry();
    window.setTimeout(() => setRefreshingNearby(false), 3800);
  }, [onRefreshTelemetry]);

  // Pre-cache static mini-map in background whenever GPS coordinates update (eliminates shutter wait)
  useEffect(() => {
    if (!template.showMiniMap || telemetry.lat === null || telemetry.lng === null) return;
    const key = `${telemetry.lat.toFixed(4)},${telemetry.lng.toFixed(4)}`;
    if (cachedMiniMapRef.current.key === key && cachedMiniMapRef.current.img) return;
    let active = true;
    loadStaticMiniMapImage(telemetry.lat, telemetry.lng).then((img) => {
      if (active && img) cachedMiniMapRef.current = {key, img};
    });
    return () => {
      active = false;
    };
  }, [template.showMiniMap, telemetry.lat, telemetry.lng]);

  // Pre-decode custom logo & business card assets in background
  useEffect(() => {
    loadImageFromDataUrl(template.logoDataUrl).then((img) => {
      cachedLogoRef.current = img;
    });
  }, [template.logoDataUrl]);

  useEffect(() => {
    const avatarSource = template.businessCard.avatarDataUrl || userPhotoUrl || '';
    loadImageFromDataUrl(avatarSource).then((img) => {
      cachedAvatarRef.current = img;
    });
  }, [template.businessCard.avatarDataUrl, userPhotoUrl]);

  useEffect(() => {
    const resolvedLogo = resolveBusinessCardLogo(template);
    loadImageFromDataUrl(resolvedLogo).then((img) => {
      cachedBizLogoRef.current = img;
    });
  }, [template.id, template.businessCard.logoDataUrl, template.logoDataUrl]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const getActiveTrack = () => streamRef.current?.getVideoTracks()[0] || null;

  const sleepMs = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  // Start / restart camera stream with Android Camera2 release pause, race-condition guard & progressive retry
  const startCamera = useCallback(async (forceResetDevice = false) => {
    const mySeq = ++cameraStartSeqRef.current;

    const hadPreviousStream = Boolean(streamRef.current);
    if (streamRef.current) {
      const prevTrack = streamRef.current.getVideoTracks()[0] || null;
      if (prevTrack) {
        await setCameraTorch(prevTrack, false).catch(() => {});
      }
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    setCameraState('starting');
    setCameraErrorMsg('');

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('fallback');
      setCameraErrorMsg('Cámara web no disponible en este navegador. Usa la captura simulada o sube una foto.');
      return;
    }

    // Give Android Camera2 HAL clean time to release the previous sensor lock before re-opening
    if (hadPreviousStream) {
      await sleepMs(200);
      if (mySeq !== cameraStartSeqRef.current) return;
    }

    const effectiveDeviceId = forceResetDevice ? '' : selectedDeviceId;
    const targetW =
      settings.resolution === 'high' ? 1920 : settings.resolution === 'compact' ? 1024 : 1440;
    const targetH =
      settings.resolution === 'high' ? 1440 : settings.resolution === 'compact' ? 768 : 1080;

    const acquireStream = async (): Promise<MediaStream> => {
      const primaryConstraints: MediaTrackConstraints = {
        ...(effectiveDeviceId
          ? {deviceId: {exact: effectiveDeviceId}}
          : {facingMode: {ideal: facingMode}}),
        width: {ideal: targetW},
        height: {ideal: targetH},
        frameRate: {ideal: 30},
      };

      try {
        return await navigator.mediaDevices.getUserMedia({
          video: primaryConstraints,
          audio: mode === 'video',
        });
      } catch {
        if (mySeq !== cameraStartSeqRef.current) {
          throw new Error('SUPERSEDED');
        }
        // Retry 2: Wait briefly for Android Camera2 release and drop exact deviceId/resolution constraints
        await sleepMs(260);
        if (mySeq !== cameraStartSeqRef.current) {
          throw new Error('SUPERSEDED');
        }
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: {facingMode: {ideal: facingMode}},
            audio: mode === 'video',
          });
        } catch {
          if (mySeq !== cameraStartSeqRef.current) {
            throw new Error('SUPERSEDED');
          }
          // Retry 3: Bare minimum video-only stream
          await sleepMs(320);
          if (mySeq !== cameraStartSeqRef.current) {
            throw new Error('SUPERSEDED');
          }
          return await navigator.mediaDevices.getUserMedia({video: true, audio: false});
        }
      }
    };

    try {
      const stream = await acquireStream();
      if (mySeq !== cameraStartSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;

      const track = stream.getVideoTracks()[0] || null;
      const trackSettings = track?.getSettings?.();
      const runningDeviceId = trackSettings?.deviceId || effectiveDeviceId || '';
      activeStreamDeviceIdRef.current = runningDeviceId;
      setActiveLensId(runningDeviceId);

      // Auto-recover if Android briefly reclaims the camera track (e.g. after share sheet, lock screen, or call)
      if (track) {
        track.addEventListener(
          'ended',
          () => {
            if (mySeq !== cameraStartSeqRef.current) return;
            if (document.visibilityState === 'visible') {
              window.setTimeout(() => {
                if (mySeq === cameraStartSeqRef.current) {
                  void startCamera(false);
                }
              }, 350);
            }
          },
          {once: true},
        );
      }

      const caps = detectHardwareCapabilities(track);
      setHwCaps(caps);

      // Immediately engage Fast Continuous Autofocus + Continuous AE/AWB
      await configureFastContinuousFocus(track);
      if (mySeq !== cameraStartSeqRef.current) return;
      setFocusMode('continuous');
      setAfLocked(false);

      // Enumerate lenses once permission is granted
      const lenses = await enumerateCameraLenses();
      if (mySeq !== cameraStartSeqRef.current) return;
      setAvailableLenses(lenses);

      // On Android multi-camera devices, facingMode:'environment' sometimes boots into the
      // ultra-wide fisheye lens instead of camera 0 (flat normal 1x lens). Auto-lock onto back_main once.
      if (
        !effectiveDeviceId &&
        !autoLensLockedOnceRef.current &&
        facingMode === 'environment' &&
        lenses.length > 1
      ) {
        autoLensLockedOnceRef.current = true;
        const preferredMain = pickPreferredLens(lenses, 'environment', 'back_main');
        if (preferredMain && runningDeviceId && preferredMain.deviceId !== runningDeviceId) {
          setSelectedDeviceId(preferredMain.deviceId);
          return;
        }
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      if (mySeq !== cameraStartSeqRef.current) return;

      // Apply pending optical/digital zoom after switching back from ultra-wide lens
      if (pendingZoomRef.current !== null) {
        const targetZ = pendingZoomRef.current;
        pendingZoomRef.current = null;
        const {digitalFallbackZoom} = await applyOpticalZoom(track, targetZ);
        if (mySeq !== cameraStartSeqRef.current) return;
        setZoom(targetZ);
        setDigitalZoom(Math.max(1, digitalFallbackZoom));
      } else {
        setDigitalZoom(1);
      }

      // Re-engage continuous rear LED torch if user kept Linterna active
      if (flashModeRef.current === 'torch' && facingMode === 'environment') {
        await setCameraTorch(track, true);
      }

      setCameraState('ready');
    } catch (err: unknown) {
      if (mySeq !== cameraStartSeqRef.current) return;
      if (err instanceof Error && err.message === 'SUPERSEDED') return;
      setCameraState('fallback');
      setCameraErrorMsg(
        'La cámara se pausó o requiere permiso. Toca "Reintentar cámara" para reactivarla al instante.',
      );
    }
  }, [facingMode, selectedDeviceId, mode, settings.resolution]);

  useEffect(() => {
    void startCamera(false);
    return () => {
      cameraStartSeqRef.current += 1;
      if (recordRafRef.current) cancelAnimationFrame(recordRafRef.current);
      if (autoResetAfTimerRef.current) window.clearTimeout(autoResetAfTimerRef.current);
      if (hideReticleTimerRef.current) window.clearTimeout(hideReticleTimerRef.current);
      if (cameraHintTimerRef.current) window.clearTimeout(cameraHintTimerRef.current);
      if (streamRef.current) {
        const activeT = streamRef.current.getVideoTracks()[0] || null;
        if (activeT) setCameraTorch(activeT, false).catch(() => {});
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [startCamera]);

  // Automatically restore camera when returning from background, screen unlock, WhatsApp, or share sheet
  useEffect(() => {
    let resumeTimer: number | null = null;
    const handleResumeCheck = () => {
      if (document.visibilityState !== 'visible') return;
      const track = streamRef.current?.getVideoTracks()[0] || null;
      const isLive = Boolean(track && track.readyState === 'live');
      if (!isLive || cameraStateRef.current === 'fallback') {
        if (resumeTimer) window.clearTimeout(resumeTimer);
        resumeTimer = window.setTimeout(() => {
          void startCamera(false);
        }, 280);
      } else if (videoRef.current && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleResumeCheck);
    window.addEventListener('focus', handleResumeCheck);
    return () => {
      if (resumeTimer) window.clearTimeout(resumeTimer);
      document.removeEventListener('visibilitychange', handleResumeCheck);
      window.removeEventListener('focus', handleResumeCheck);
    };
  }, [startCamera]);

  // Tap-to-Focus & AE Metering directly on viewfinder (with 3.5s auto-return to AF-C)
  const handleViewfinderTap = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (cameraState !== 'ready' || !viewfinderRef.current) return;
    const rect = viewfinderRef.current.getBoundingClientRect();
    const xPct = ((e.clientX - rect.left) / rect.width) * 100;
    const yPct = ((e.clientY - rect.top) / rect.height) * 100;
    const normX = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const normY = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    if (autoResetAfTimerRef.current) window.clearTimeout(autoResetAfTimerRef.current);
    if (hideReticleTimerRef.current) window.clearTimeout(hideReticleTimerRef.current);

    setFocusReticle({xPct, yPct, status: 'focusing'});

    const track = getActiveTrack();
    const {hardwareApplied} = await triggerTapToFocus(track, normX, normY, afLocked);

    setFocusReticle({
      xPct,
      yPct,
      status: hardwareApplied ? 'locked' : 'fallback',
    });

    // Keep reticle briefly visible so user sees lock confirmation
    hideReticleTimerRef.current = window.setTimeout(() => {
      if (!afLocked) setFocusReticle(null);
    }, 1800);

    // Open Camera pattern: auto-cancel tap-to-focus back to Continuous AF after 3.5s
    // so the lens never gets stuck blurry when moving to the next shot!
    if (!afLocked && focusMode === 'continuous') {
      autoResetAfTimerRef.current = window.setTimeout(() => {
        configureFastContinuousFocus(getActiveTrack());
      }, 3500);
    }
  };

  // Toggle AF/AE Lock (for fast repeated shots at the same distance)
  const handleToggleAfLock = async () => {
    const nextLocked = !afLocked;
    setAfLocked(nextLocked);
    const track = getActiveTrack();
    if (nextLocked) {
      await applyFocusMode(track, 'single-shot');
    } else {
      setFocusReticle(null);
      await configureFastContinuousFocus(track);
      setFocusMode('continuous');
    }
  };

  const activeLens =
    availableLenses.find((l) => l.deviceId === (activeLensId || selectedDeviceId)) || null;
  const ultraWideLens = availableLenses.find((l) => l.role === 'back_ultrawide') || null;
  const backMainLens = pickPreferredLens(availableLenses, 'environment', 'back_main');
  const frontMainLens = pickPreferredLens(availableLenses, 'user', 'front_main');

  const supportsRealUltraWide =
    facingMode === 'environment' &&
    (Boolean(ultraWideLens) || (hwCaps.supportsHardwareZoom && hwCaps.zoomMin <= 0.75));
  const zoomButtons = supportsRealUltraWide ? ULTRAWIDE_ZOOM_LEVELS : STANDARD_ZOOM_LEVELS;

  // Apply REAL Zoom:
  // - 0.5x switches to the physical ultra-wide / ojo de pez lens (wider field of view, 100% frame) or optical <1x.
  // - 1x switches back to the normal flat main rear camera (camera 0).
  // - 2x / 4x uses real optical zoom + clean >=1x crop magnification.
  const handleZoomSelect = async (desired: number) => {
    const track = getActiveTrack();

    if (desired < 1) {
      // Try native optical < 1x on current sensor first
      if (hwCaps.supportsHardwareZoom && hwCaps.zoomMin <= 0.75) {
        const res = await applyOpticalZoom(track, desired);
        if (res.usedHardwareWide) {
          setZoom(0.5);
          setDigitalZoom(1);
          showCameraHint('Gran Angular / Ojo de Pez (0.5x)');
          return;
        }
      }
      // Switch to physical ultra-wide rear lens so the view actually gets WIDER (never shrink video!)
      if (ultraWideLens) {
        setZoom(0.5);
        setDigitalZoom(1);
        pendingZoomRef.current = null;
        if (activeStreamDeviceIdRef.current !== ultraWideLens.deviceId) {
          setFacingMode('environment');
          setSelectedDeviceId(ultraWideLens.deviceId);
        }
        showCameraHint('Gran Angular / Ojo de Pez (0.5x)');
        return;
      }
      // Fallback: never shrink below 1x
      setZoom(1);
      setDigitalZoom(1);
      return;
    }

    // Desired >= 1 (1x, 2x, 4x): if currently on ultra-wide fisheye lens, return to flat camera 0!
    if (
      facingMode === 'environment' &&
      activeLens?.role === 'back_ultrawide' &&
      backMainLens &&
      activeStreamDeviceIdRef.current !== backMainLens.deviceId
    ) {
      pendingZoomRef.current = desired;
      setZoom(desired);
      setDigitalZoom(1);
      setSelectedDeviceId(backMainLens.deviceId);
      showCameraHint(desired === 1 ? 'Cámara Normal 1x' : `Zoom ${desired}x`);
      return;
    }

    setZoom(desired);
    const {digitalFallbackZoom} = await applyOpticalZoom(track, desired);
    setDigitalZoom(Math.max(1, digitalFallbackZoom));
    if (desired !== 1) showCameraHint(`Zoom ${desired}x`);
  };

  // Switch Focus Mode (AF-C, AF-S, Macro, Infinity, Manual)
  const handleChangeFocusMode = async (nextMode: FocusModeOption) => {
    setFocusMode(nextMode);
    if (nextMode === 'continuous') {
      setAfLocked(false);
      await configureFastContinuousFocus(getActiveTrack());
    } else {
      await applyFocusMode(getActiveTrack(), nextMode, manualFocusDist);
    }
  };

  // Cleanly toggle Rear Main (flat camera 0) <-> Front Main without cycling into fisheye lenses
  const handleFlipFrontBack = async () => {
    const track = getActiveTrack();
    if (track && flashMode === 'torch') {
      await setCameraTorch(track, false).catch(() => {});
    }

    const nextFacing: 'environment' | 'user' = facingMode === 'environment' ? 'user' : 'environment';
    pendingZoomRef.current = null;
    setZoom(1);
    setDigitalZoom(1);

    if (nextFacing === 'user') {
      if (flashMode === 'torch') setFlashMode('off');
      setFacingMode('user');
      setSelectedDeviceId(frontMainLens?.deviceId || '');
      showCameraHint('Cámara Frontal');
    } else {
      setFacingMode('environment');
      setSelectedDeviceId(backMainLens?.deviceId || '');
      showCameraHint('Cámara Trasera Normal (1x)');
    }
  };

  // Real 3-state Hardware Flash / Torch button:
  // Rear: Apagado -> Flash LED al disparar -> Linterna fija ON -> Apagado
  // Front: Apagado -> Flash de pantalla selfie -> Apagado
  const handleCycleFlashMode = async () => {
    const track = getActiveTrack();

    if (facingMode === 'user') {
      const next: FlashMode = flashMode === 'off' ? 'flash' : 'off';
      setFlashMode(next);
      showCameraHint(next === 'flash' ? 'Flash frontal de pantalla ON' : 'Flash apagado');
      return;
    }

    if (flashMode === 'off') {
      setFlashMode('flash');
      await setCameraTorch(track, false).catch(() => {});
      showCameraHint('Flash LED al disparar');
      return;
    }

    if (flashMode === 'flash') {
      const ok = await setCameraTorch(track, true);
      if (ok) {
        setFlashMode('torch');
        showCameraHint('Linterna LED encendida');
        return;
      }
      // On many Android phones, the LED flash is bound ONLY to camera 0 (back_main), not ultra-wide
      if (activeLens?.role !== 'back_main' && backMainLens) {
        setFlashMode('torch');
        setZoom(1);
        setDigitalZoom(1);
        setSelectedDeviceId(backMainLens.deviceId);
        showCameraHint('Cambiando a cámara 1x para activar LED');
        return;
      }
      // If hardware driver refuses continuous torch, turn off cleanly and inform user
      setFlashMode('off');
      showCameraHint('Este navegador solo permite Flash al disparar');
      return;
    }

    // Currently 'torch' -> turn LED OFF
    setFlashMode('off');
    await setCameraTorch(track, false).catch(() => {});
    showCameraHint('Flash apagado');
  };

  const getTargetDimensions = () => {
    const base =
      settings.resolution === 'high' ? 1920 : settings.resolution === 'compact' ? 1080 : 1440;
    switch (settings.aspectRatio) {
      case '1:1':
        return {w: base, h: base};
      case '9:16':
        return {w: Math.round((base * 9) / 16), h: base};
      case 'full':
        return {w: Math.round((base * 3) / 4), h: base};
      case '3:4':
      default:
        return {w: Math.round((base * 3) / 4), h: base};
    }
  };

  const paintCameraFrameToCanvas = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    customSource?: HTMLImageElement | ImageBitmap | HTMLVideoElement | null,
  ) => {
    ctx.save();
    const styleMatrix = getCameraStyleColorMatrix(
      settings.filter,
      settings.monoFilter || 'none',
      settings.toneTint || 'sepia',
      settings.toneStrength || 'strong',
    );
    ctx.filter = styleMatrix
      ? 'none'
      : getCameraStyleCssFilter(
          settings.filter,
          settings.monoFilter,
          settings.toneTint,
          settings.toneStrength,
        );

    const drawMediaSource = (
      src: HTMLImageElement | ImageBitmap | HTMLVideoElement,
      sw: number,
      sh: number,
      applyZoomAndMirror: boolean,
    ) => {
      const effZoom = applyZoomAndMirror ? Math.max(1, digitalZoom) : 1;
      const cropW = sw / effZoom;
      const cropH = sh / effZoom;
      const sx = (sw - cropW) / 2;
      const sy = (sh - cropH) / 2;
      const scale = Math.max(w / cropW, h / cropH);
      const dw = cropW * scale;
      const dh = cropH * scale;

      if (applyZoomAndMirror && facingMode === 'user' && settings.mirrorFrontCamera) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(src, sx, sy, cropW, cropH, (w - dw) / 2, (h - dh) / 2, dw, dh);
    };

    if (customSource instanceof HTMLImageElement) {
      drawMediaSource(customSource, customSource.width, customSource.height, false);
    } else if (typeof ImageBitmap !== 'undefined' && customSource instanceof ImageBitmap) {
      drawMediaSource(customSource, customSource.width, customSource.height, true);
    } else if (cameraState === 'ready' && videoRef.current && videoRef.current.videoWidth > 0) {
      const v = videoRef.current;
      drawMediaSource(v, v.videoWidth, v.videoHeight, true);
    } else {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#1E293B');
      grad.addColorStop(0.55, '#0F172A');
      grad.addColorStop(1, '#1E3A5F');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 2;
      const step = Math.round(w / 10);
      for (let x = step; x < w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = step; y < h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
      ctx.font = `700 ${Math.round(w * 0.045)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('MODO PRUEBA DE CAMPO · GEOCAM', w / 2, h * 0.42);
      ctx.font = `500 ${Math.round(w * 0.025)}px "JetBrains Mono", monospace`;
      ctx.fillText(activeProject?.name || 'Proyecto General', w / 2, h * 0.47);
      ctx.textAlign = 'left';
    }

    ctx.restore();
    if (styleMatrix) {
      applyCameraStyleMatrixToCanvas(ctx, w, h, settings);
    }
  };

  // ZERO-SHUTTER-LAG Photo Capture with real Hardware LED Flash / Selfie Screen Flash
  const handleTakePhoto = async (
    importedImg?: HTMLImageElement,
    source: 'live_camera' | 'gallery' = 'live_camera',
  ) => {
    if (capturing) return;
    setCapturing(true);

    const activeTrack = getActiveTrack();
    let firedTemporaryRearLed = false;
    let firedSelfieScreenFlash = false;

    try {
      // Engage real hardware flash BEFORE grabbing the frame when Flash mode is active
      if (!importedImg && source === 'live_camera' && cameraState === 'ready') {
        if (flashMode === 'flash' && facingMode === 'environment') {
          firedTemporaryRearLed = await setCameraTorch(activeTrack, true);
          if (firedTemporaryRearLed) {
            // Brief settle time (~340ms) so the LED lights the scene and Auto-Exposure stabilizes
            await new Promise((r) => window.setTimeout(r, 340));
          }
        } else if (flashMode === 'flash' && facingMode === 'user') {
          firedSelfieScreenFlash = true;
          setSelfieFlashActive(true);
          await new Promise((r) => window.setTimeout(r, 280));
        } else if (flashMode === 'torch' && facingMode === 'environment') {
          await setCameraTorch(activeTrack, true).catch(() => {});
        }
      }

      if (settings.shutterSound) playShutterBeep();
      setShutterFlash(true);
      setTimeout(() => setShutterFlash(false), 140);

      // 1. Snap crisp frame immediately
      const grabbedFrame =
        importedImg ||
        (cameraState === 'ready'
          ? await grabZeroLagFrame(activeTrack, videoRef.current)
          : null);

      // Turn off temporary flash immediately after frame grab
      if (firedTemporaryRearLed) {
        firedTemporaryRearLed = false;
        await setCameraTorch(activeTrack, false).catch(() => {});
      }
      if (firedSelfieScreenFlash) {
        firedSelfieScreenFlash = false;
        setSelfieFlashActive(false);
      }

      const {w, h} = getTargetDimensions();
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;

      paintCameraFrameToCanvas(ctx, w, h, grabbedFrame);

      if (typeof ImageBitmap !== 'undefined' && grabbedFrame instanceof ImageBitmap) {
        grabbedFrame.close();
      }

      // 2. Save optional unstamped original blob
      let originalBlob: Blob | undefined;
      if (settings.autoSaveOriginal) {
        originalBlob = await new Promise<Blob>((resolve) =>
          canvas.toBlob((b) => resolve(b || new Blob()), 'image/jpeg', 0.92),
        );
      }

      // 3. Use pre-cached mini-map & logos (zero network wait!)
      // Photo Album captures must ONLY include the geolocation watermark (no bottom business card)
      const suppressBusinessCard = Boolean(albumBinding);
      const miniMapImg = template.showMiniMap ? cachedMiniMapRef.current.img : null;
      const logoImg = template.showLogo ? cachedLogoRef.current : null;
      const avatarImg =
        !suppressBusinessCard && template.businessCard.enabled && template.businessCard.showAvatar
          ? cachedAvatarRef.current
          : null;
      const businessLogoImg =
        !suppressBusinessCard && template.businessCard.enabled && template.businessCard.showLogo
          ? cachedBizLogoRef.current
          : null;

      const networkDate = getEstimatedNetworkDate();
      const photoCode = generatePhotoCode14();
      const phaseTag =
        checklistBinding?.phase === 'before'
          ? 'ANTES'
          : checklistBinding?.phase === 'after'
          ? 'DESPUÉS'
          : '';
      const baseEffectiveTemplate: WatermarkTemplate =
        mode === 'attendance'
          ? {
              ...template,
              id: 'clock_in',
              attendanceBadge: attendanceNextLabel || template.attendanceBadge || 'Entrada',
            }
          : phaseTag
          ? {
              ...template,
              showStylizedNote: true,
              stylizedNoteTitle: `${phaseTag} · ${checklistBinding?.stepLabel || ''}`.slice(0, 48),
              ...(template.category === 'brands'
                ? {}
                : {accentColor: checklistBinding?.phase === 'after' ? '#10B981' : '#F59E0B'}),
            }
          : template;

      const effectiveTemplate: WatermarkTemplate = suppressBusinessCard
        ? {
            ...baseEffectiveTemplate,
            businessCard: {
              ...baseEffectiveTemplate.businessCard,
              enabled: false,
            },
          }
        : baseEffectiveTemplate;

      const snapshotTelemetry: TelemetrySnapshot = {
        ...telemetry,
        deviceTimeIso: new Date().toISOString(),
        networkTimeIso: networkDate.toISOString(),
        clockDriftSec: getClockDriftSeconds(),
      };

      drawWatermarkOverlay({
        ctx,
        width: w,
        height: h,
        template: effectiveTemplate,
        settings,
        telemetry: snapshotTelemetry,
        photoCode,
        projectName: activeProject?.name || 'Proyecto General',
        authorName,
        miniMapImg,
        logoImg,
        avatarImg,
        businessLogoImg,
      });

      const stampedBlob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b || new Blob()), 'image/jpeg', 0.91),
      );
      const sha256 = await computeBlobSha256(stampedBlob);
      const thumbnailDataUrl = createThumbnailDataUrl(canvas, 560, 0.72);

      const stepTagForFile = checklistBinding
        ? phaseTag
          ? `${phaseTag}_${checklistBinding.stepLabel}`
          : checklistBinding.stepLabel
        : undefined;
      const fileName = buildAutoFileName(
        settings.fileNamePattern,
        activeProject?.codePrefix || 'GEOCAM',
        networkDate,
        'jpg',
        stepTagForFile,
      );

      const captureId = `cap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const capture: FieldCapture = {
        id: captureId,
        teamId: activeTeam?.id || 'local',
        projectId: activeProject?.id || 'default',
        projectName: activeProject?.name || 'Proyecto General',
        authorId,
        authorName,
        mediaType: 'photo',
        source,
        fileName,
        photoCode,
        sha256,
        capturedAtIso: snapshotTelemetry.deviceTimeIso,
        networkTimeIso: snapshotTelemetry.networkTimeIso,
        clockDriftSec: snapshotTelemetry.clockDriftSec,
        lat: snapshotTelemetry.lat ?? undefined,
        lng: snapshotTelemetry.lng ?? undefined,
        accuracyM: snapshotTelemetry.accuracyM ?? undefined,
        altitudeM: snapshotTelemetry.altitudeM ?? undefined,
        azimuthDeg: snapshotTelemetry.azimuthDeg ?? undefined,
        address: snapshotTelemetry.address,
        weather: snapshotTelemetry.weather,
        notes: effectiveTemplate.noteText,
        tags: effectiveTemplate.tags,
        templateId: effectiveTemplate.id,
        templateName: effectiveTemplate.name,
        checklistTitle: checklistBinding?.checklistTitle || '',
        checklistStep: checklistBinding
          ? phaseTag
            ? `[${phaseTag}] ${checklistBinding.stepLabel}`
            : checklistBinding.stepLabel
          : '',
        thumbnailDataUrl,
        syncStatus: isOnline ? 'synced' : 'pending',
      };

      await saveLocalMedia({
        id: captureId,
        stampedBlob,
        originalBlob,
        mimeType: 'image/jpeg',
        savedAt: Date.now(),
      });

      await onCaptureComplete(capture, stampedBlob);
    } finally {
      if (firedTemporaryRearLed) {
        await setCameraTorch(activeTrack, false).catch(() => {});
      }
      if (firedSelfieScreenFlash) {
        setSelfieFlashActive(false);
      }
      setCapturing(false);
    }
  };

  // Start / Stop Live Watermarked Video Recording (30fps Canvas + MediaRecorder)
  const handleToggleVideoRecord = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      if (recordRafRef.current) cancelAnimationFrame(recordRafRef.current);
      setIsRecording(false);
      return;
    }

    // Ensure continuous AF during video recording (Open Camera CONTINUOUS_VIDEO pattern)
    await configureFastContinuousFocus(getActiveTrack());

    const w = 720;
    const h = 960;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    recordCanvasRef.current = canvas;
    const ctx = canvas.getContext('2d')!;

    const photoCode = generatePhotoCode14();
    const miniMapImg = template.showMiniMap ? cachedMiniMapRef.current.img : null;
    const logoImg = template.showLogo ? cachedLogoRef.current : null;
    const avatarImg =
      template.businessCard.enabled && template.businessCard.showAvatar
        ? cachedAvatarRef.current
        : null;
    const businessLogoImg =
      template.businessCard.enabled && template.businessCard.showLogo
        ? cachedBizLogoRef.current
        : null;

    const renderLoop = () => {
      paintCameraFrameToCanvas(ctx, w, h);
      const nowNet = getEstimatedNetworkDate();
      drawWatermarkOverlay({
        ctx,
        width: w,
        height: h,
        template,
        settings,
        telemetry: {
          ...telemetry,
          deviceTimeIso: new Date().toISOString(),
          networkTimeIso: nowNet.toISOString(),
          clockDriftSec: getClockDriftSeconds(),
        },
        photoCode,
        projectName: activeProject?.name || 'Proyecto General',
        authorName,
        miniMapImg,
        logoImg,
        avatarImg,
        businessLogoImg,
      });
      recordRafRef.current = requestAnimationFrame(renderLoop);
    };

    renderLoop();

    const canvasStream = canvas.captureStream(30);
    const audioTracks = streamRef.current?.getAudioTracks() || [];
    audioTracks.forEach((track) => canvasStream.addTrack(track));

    const mimeCandidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
    recordChunksRef.current = [];

    const recorder = new MediaRecorder(canvasStream, {mimeType: selectedMime});
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
    };

    recorder.onstop = async () => {
      const videoBlob = new Blob(recordChunksRef.current, {type: selectedMime});
      const sha256 = await computeBlobSha256(videoBlob);
      const thumbnailDataUrl = createThumbnailDataUrl(canvas, 540, 0.72);
      const networkDate = getEstimatedNetworkDate();
      const fileName = buildAutoFileName(
        settings.fileNamePattern,
        activeProject?.codePrefix || 'GEOCAM',
        networkDate,
        'webm',
        checklistBinding?.stepLabel,
      );
      const captureId = `vid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      const capture: FieldCapture = {
        id: captureId,
        teamId: activeTeam?.id || 'local',
        projectId: activeProject?.id || 'default',
        projectName: activeProject?.name || 'Proyecto General',
        authorId,
        authorName,
        mediaType: 'video',
        source: 'live_camera',
        fileName,
        photoCode,
        sha256,
        capturedAtIso: new Date().toISOString(),
        networkTimeIso: networkDate.toISOString(),
        clockDriftSec: getClockDriftSeconds(),
        lat: telemetry.lat ?? undefined,
        lng: telemetry.lng ?? undefined,
        accuracyM: telemetry.accuracyM ?? undefined,
        altitudeM: telemetry.altitudeM ?? undefined,
        azimuthDeg: telemetry.azimuthDeg ?? undefined,
        address: telemetry.address,
        weather: telemetry.weather,
        notes: template.noteText,
        tags: template.tags,
        templateId: template.id,
        templateName: template.name,
        checklistTitle: checklistBinding?.checklistTitle || '',
        checklistStep: checklistBinding?.stepLabel || '',
        thumbnailDataUrl,
        syncStatus: isOnline ? 'synced' : 'pending',
      };

      await saveLocalMedia({
        id: captureId,
        stampedBlob: videoBlob,
        mimeType: selectedMime,
        savedAt: Date.now(),
      });

      await onCaptureComplete(capture, videoBlob);
    };

    recorder.start(500);
    setIsRecording(true);
  };

  const handleUploadPhotoAsFallback = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        handleTakePhoto(img, 'gallery');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const formattedRecTime = `${String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:${String(
    recordSeconds % 60,
  ).padStart(2, '0')}`;

  const strictCameraOnly = Boolean(activeTeam?.cameraOnlyStrict || activeProject?.cameraOnlyStrict);

  const MODE_TABS: Array<{
    id: CameraMode;
    label: string;
    icon: React.ComponentType<{className?: string}>;
  }> = [
    {id: 'video', label: 'Video', icon: Video},
    {id: 'photo', label: 'Foto', icon: Camera},
    {id: 'scanner', label: 'Escáner', icon: ScanLine},
  ];

  return (
    <div className="h-full w-full bg-[#070A12] text-white flex flex-col select-none overflow-hidden">
      {/* Top Optical Control Bar (Modern Android Frosted-Glass Dock) */}
      <header className="h-14 px-2 sm:px-3 bg-gradient-to-b from-[#0C1220] to-[#070A12] border-b border-white/[0.06] flex items-center justify-between gap-1.5 shrink-0 z-20">
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="Abrir menú lateral"
            className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full ios-glass-dark cursor-pointer"
          >
            <Menu className="w-[18px] h-[18px] text-white" />
          </button>
          <button
            type="button"
            onClick={handleCycleFlashMode}
            aria-label="Flash / Linterna"
            title={
              flashMode === 'torch'
                ? 'Linterna LED encendida (toca para apagar)'
                : flashMode === 'flash'
                ? 'Flash activado al tomar foto (toca para linterna fija)'
                : 'Flash apagado (toca para activar Flash)'
            }
            style={
              flashMode === 'torch'
                ? {background: uiTheme.activeBg, boxShadow: `0 4px 14px ${uiTheme.glow}`}
                : flashMode === 'flash'
                ? {backgroundColor: uiTheme.softBg, borderColor: uiTheme.softBorder, color: uiTheme.textOnDark}
                : undefined
            }
            className={`inline-flex items-center justify-center gap-1 px-2.5 h-9 min-w-[36px] rounded-full text-[11px] font-semibold cursor-pointer border ${
              flashMode === 'torch'
                ? 'text-white border-transparent'
                : flashMode === 'flash'
                ? 'backdrop-blur-xl'
                : 'ios-glass-dark text-white/90'
            }`}
          >
            {flashMode === 'torch' ? (
              <>
                <Flashlight className="w-4 h-4 shrink-0" />
                <span>ON</span>
              </>
            ) : flashMode === 'flash' ? (
              <>
                <Zap className="w-4 h-4 shrink-0" />
                <span>FLASH</span>
              </>
            ) : (
              <ZapOff className="w-4 h-4 shrink-0" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setProPanelOpen((v) => !v)}
            aria-label="Enfoque rápido y lentes"
            title="Controles de enfoque rápido (AF), exposición y lentes"
            style={
              proPanelOpen || afLocked
                ? {backgroundColor: uiTheme.softBg, borderColor: uiTheme.softBorder, color: uiTheme.textOnDark}
                : undefined
            }
            className={`inline-flex items-center gap-1 px-2.5 h-9 rounded-full text-[11px] font-mono-tabular font-semibold cursor-pointer border ${
              proPanelOpen || afLocked
                ? 'backdrop-blur-xl'
                : 'ios-glass-dark text-white/90'
            }`}
          >
            <Focus className="w-3.5 h-3.5 shrink-0" />
            <span>{afLocked ? 'AF-L' : FOCUS_LABELS[focusMode]}</span>
          </button>
        </div>

        {/* Center Antifraud Verify Action */}
        <button
          type="button"
          onClick={onOpenVerify}
          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 h-9 rounded-full ios-glass-dark text-[11px] sm:text-xs font-semibold text-white cursor-pointer shrink-0"
        >
          <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" style={{color: uiTheme.secondary}} />
          <span className="hidden sm:inline whitespace-nowrap">Verificar fotos</span>
          <span className="sm:hidden whitespace-nowrap">Verificar</span>
        </button>

        <div className="flex items-center gap-1.5 relative shrink-0">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label="Notificaciones del equipo"
            title="Notificaciones de checklists del equipo"
            style={
              notifOpen || unreadNotificationCount > 0
                ? {backgroundColor: uiTheme.softBg, borderColor: uiTheme.softBorder, color: uiTheme.textOnDark}
                : undefined
            }
            className={`relative w-9 h-9 flex items-center justify-center rounded-full border cursor-pointer ${
              notifOpen || unreadNotificationCount > 0
                ? 'backdrop-blur-xl'
                : 'ios-glass-dark text-white/90'
            }`}
          >
            <Bell className="w-4 h-4" />
            {unreadNotificationCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#FF3B30] text-white text-[9px] font-bold flex items-center justify-center leading-none shadow-sm">
                {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({showGrid: !settings.showGrid})}
            aria-label="Cuadrículas"
            style={
              settings.showGrid
                ? {backgroundColor: uiTheme.softBg, borderColor: uiTheme.softBorder, color: uiTheme.textOnDark}
                : undefined
            }
            className={`w-9 h-9 flex items-center justify-center rounded-full border cursor-pointer ${
              settings.showGrid
                ? 'backdrop-blur-xl'
                : 'ios-glass-dark text-white/85'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleFlipFrontBack}
            aria-label="Cambiar entre cámara trasera y frontal"
            title={
              facingMode === 'environment'
                ? 'Cámara trasera activa (toca para cambiar a frontal)'
                : 'Cámara frontal activa (toca para cambiar a trasera normal)'
            }
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full ios-glass-dark text-white text-[11px] font-semibold cursor-pointer shrink-0"
          >
            <SwitchCamera className="w-4 h-4 shrink-0" style={{color: uiTheme.textOnDark}} />
            <span className="hidden min-[390px]:inline whitespace-nowrap">
              {facingMode === 'user' ? 'Frontal' : 'Trasera'}
            </span>
          </button>
        </div>
      </header>

      {/* Live Team Checklist Notifications Drawer inside Camera */}
      {notifOpen && (
        <div className="px-3 py-3 bg-[#0F172A] border-b border-white/15 z-30 shrink-0">
          <div className="max-w-lg mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-extrabold text-white">
                  Notificaciones de Checklists ({notifications.length})
                </span>
              </div>
              <div className="flex items-center gap-2">
                {unreadNotificationCount > 0 && onMarkNotificationsRead && (
                  <button
                    type="button"
                    onClick={onMarkNotificationsRead}
                    className="text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                  >
                    Marcar leídas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {notifications.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                No tienes checklists pendientes ni revisiones por atender.
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-2 pr-0.5">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      onOpenChecklistNotification?.(n);
                    }}
                    className={`w-full text-left rounded-xl p-2.5 border transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                      n.kind === 'pending_review'
                        ? 'bg-emerald-950/60 border-emerald-500/40 hover:bg-emerald-950/85'
                        : n.kind === 'returned'
                        ? 'bg-orange-950/60 border-orange-500/40 hover:bg-orange-950/85'
                        : 'bg-white/10 border-white/20 hover:bg-white/15'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        {n.unread && (
                          <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                        )}
                        <span className="text-[11px] font-extrabold text-white truncate">
                          {n.kind === 'pending_review'
                            ? 'Listo para tu revisión'
                            : n.kind === 'returned'
                            ? 'Devuelto para corrección'
                            : 'Nuevo checklist asignado'}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-amber-200 truncate">
                        {n.locationName ? `${n.locationName} · ` : ''}
                        {n.title}
                      </p>
                      <p className="text-[11px] text-slate-300 truncate">
                        {n.kind === 'pending_review'
                          ? `${n.actorName} envió ${n.completedSteps}/${n.totalSteps} evidencias DESPUÉS`
                          : `${n.actorName} te dejó ${n.totalSteps} ${
                              n.totalSteps === 1 ? 'tarea' : 'tareas'
                            } con evidencia`}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-lg bg-white/15 text-white text-[11px] font-bold self-center">
                      Abrir
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Live Actionable Alert Banner directly inside Camera when an unread checklist arrives */}
      {!checklistBinding &&
        !notifOpen &&
        notifications.length > 0 &&
        notifications[0].unread &&
        dismissedBannerKey !== notifications[0].eventKey && (
          <div
            className={`px-3.5 py-2 flex items-center justify-between gap-2 text-xs shrink-0 z-20 ${
              notifications[0].kind === 'pending_review'
                ? 'bg-emerald-600 text-white'
                : notifications[0].kind === 'returned'
                ? 'bg-orange-600 text-white'
                : 'gc-bg-accent text-white'
            }`}
          >
            <button
              type="button"
              onClick={() => onOpenChecklistNotification?.(notifications[0])}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <Bell className="w-4 h-4 shrink-0 text-amber-300 animate-pulse" />
              <span className="truncate font-semibold">
                {notifications[0].kind === 'pending_review'
                  ? `Revisar checklist: ${notifications[0].locationName || notifications[0].title} (${notifications[0].completedSteps}/${notifications[0].totalSteps})`
                  : notifications[0].kind === 'returned'
                  ? `Corrección solicitada: ${notifications[0].locationName || notifications[0].title}`
                  : `Nuevo checklist asignado: ${notifications[0].locationName || notifications[0].title} (${notifications[0].totalSteps} tareas)`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenChecklistNotification?.(notifications[0])}
              className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-extrabold shrink-0 cursor-pointer"
            >
              Ver
            </button>
            <button
              type="button"
              onClick={() => setDismissedBannerKey(notifications[0].eventKey)}
              className="p-1 rounded hover:bg-black/20 cursor-pointer shrink-0"
              aria-label="Ocultar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      {/* Fast-Focus & Exposure Pro Bar (Apple iOS Camera Pro frosted controls) */}
      {proPanelOpen && (
        <div className="px-3 py-2.5 bg-[#161618]/92 backdrop-blur-2xl border-b border-white/[0.1] space-y-2.5 z-20 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 max-w-xl mx-auto">
            <div className="flex items-center gap-1 flex-wrap bg-white/[0.08] p-1 rounded-full border border-white/[0.08]">
              {(
                [
                  {id: 'continuous', label: 'AF-C Rápido'},
                  {id: 'single-shot', label: 'AF-S Toque'},
                  {id: 'macro', label: 'Macro'},
                  {id: 'infinity', label: 'Infinito'},
                  ...(hwCaps.supportsManualFocus ? [{id: 'manual' as const, label: 'Manual'}] : []),
                ] as Array<{id: FocusModeOption; label: string}>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleChangeFocusMode(m.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                    focusMode === m.id
                      ? 'bg-[#FFD60A] text-slate-950 shadow-sm'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleToggleAfLock}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                afLocked
                  ? 'bg-[#34C759] text-slate-950 shadow-sm'
                  : 'ios-glass-dark text-white/90'
              }`}
            >
              {afLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>{afLocked ? 'AF Bloqueado' : 'Bloquear AF'}</span>
            </button>
          </div>

          {/* Manual Focus Distance & Exposure EV Sliders (only shown when hardware supports them) */}
          <div className="max-w-xl mx-auto flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
            {focusMode === 'manual' && hwCaps.supportsManualFocus && (
              <label className="flex items-center gap-2 flex-1 min-w-[160px]">
                <Crosshair className="w-3.5 h-3.5 text-[#FFD60A] shrink-0" />
                <span className="shrink-0">Foco</span>
                <input
                  type="range"
                  min={hwCaps.focusDistanceMin}
                  max={hwCaps.focusDistanceMax}
                  step={hwCaps.focusDistanceStep}
                  value={manualFocusDist}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setManualFocusDist(v);
                    applyFocusMode(getActiveTrack(), 'manual', v);
                  }}
                  className="flex-1 accent-[#FFD60A]"
                />
              </label>
            )}

            {hwCaps.supportsExposureComp && (
              <label className="flex items-center gap-2 flex-1 min-w-[160px]">
                <SunMedium className="w-3.5 h-3.5 text-[#FFD60A] shrink-0" />
                <span className="font-mono-tabular shrink-0">
                  EV {exposureEv > 0 ? `+${exposureEv.toFixed(1)}` : exposureEv.toFixed(1)}
                </span>
                <input
                  type="range"
                  min={hwCaps.exposureMin}
                  max={hwCaps.exposureMax}
                  step={hwCaps.exposureStep}
                  value={exposureEv}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setExposureEv(v);
                    applyExposureCompensation(getActiveTrack(), v);
                  }}
                  className="flex-1 accent-[#FFD60A]"
                />
              </label>
            )}

            {availableLenses.length > 1 && (
              <IosSelect
                variant="dark"
                ariaLabel="Seleccionar lente de cámara"
                menuTitle="Lente de cámara"
                leadingIcon={<SlidersHorizontal className="w-3.5 h-3.5 text-white/75" />}
                value={activeLensId || selectedDeviceId}
                options={availableLenses.map((lens) => ({
                  value: lens.deviceId,
                  label: lens.shortLabel,
                }))}
                onChange={(nextId) => {
                  const chosen = availableLenses.find((l) => l.deviceId === nextId);
                  pendingZoomRef.current = null;
                  setDigitalZoom(1);
                  setZoom(chosen?.role === 'back_ultrawide' ? 0.5 : 1);
                  if (chosen) {
                    setFacingMode(chosen.facing === 'front' ? 'user' : 'environment');
                    showCameraHint(chosen.shortLabel);
                  }
                  setSelectedDeviceId(nextId);
                }}
                className="max-w-[210px]"
              />
            )}
          </div>
        </div>
      )}

      {/* Optional Checklist Step Binding Banner (ANTES / DESPUÉS indicator) */}
      {checklistBinding && (
        <div
          className={`px-4 py-2 flex items-center justify-between gap-2 text-xs shrink-0 ${
            checklistBinding.phase === 'before'
              ? 'bg-amber-500 text-slate-950'
              : checklistBinding.phase === 'after'
              ? 'bg-emerald-600 text-white'
              : 'gc-bg-accent text-white'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate font-semibold">
              {checklistBinding.phase === 'before'
                ? 'FOTO ANTES · '
                : checklistBinding.phase === 'after'
                ? 'FOTO DESPUÉS · '
                : 'Checklist · '}
              <strong>{checklistBinding.stepLabel}</strong>
            </span>
          </div>
          {onClearChecklistBinding && (
            <button
              type="button"
              onClick={onClearChecklistBinding}
              className="p-1 rounded hover:bg-black/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Optional Costa Sur Photo Album Slot Binding Banner (Geolocation watermark only, no business card) */}
      {albumBinding && (
        <div
          className={`px-4 py-2 flex items-center justify-between gap-2 text-xs text-white shrink-0 ${
            albumBinding.marca === 'JUAN_VALDEZ' ? 'bg-[#B30838]' : 'bg-[#C8105E]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-4 h-4 shrink-0" />
            <span className="truncate font-semibold">
              ÁLBUM · <strong>{albumBinding.nombrePdv}</strong> · {albumBinding.ranura} · Solo geolocalización
            </span>
          </div>
          {onClearAlbumBinding && (
            <button
              type="button"
              onClick={onClearAlbumBinding}
              aria-label="Cancelar vinculación con Álbum de Fotos"
              className="p-1 rounded hover:bg-black/20 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Main Optical Viewfinder + Optional Live White Business Card Footer */}
      <div className="flex-1 min-h-0 flex flex-col bg-black overflow-hidden">
        <div
          ref={viewfinderRef}
          onClick={handleViewfinderTap}
          className="relative flex-1 min-h-0 bg-black overflow-hidden flex items-center justify-center cursor-crosshair"
        >
          {liveStyle.matrixString && (
            <svg className="sr-only" aria-hidden="true" width="0" height="0">
              <defs>
                <filter id="geocam-live-style-filter" colorInterpolationFilters="sRGB">
                  <feColorMatrix type="matrix" values={liveStyle.matrixString} />
                </filter>
              </defs>
            </svg>
          )}
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full h-full object-cover transition-transform duration-150 ${
              cameraState === 'ready' ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              filter: liveStyle.cssFilter,
              transform: `scale(${Math.max(1, digitalZoom)}) ${
                facingMode === 'user' && settings.mirrorFrontCamera ? 'scaleX(-1)' : ''
              }`,
            }}
          />

          {/* Animated Tap-to-Focus Reticle (Open Camera precision reticle) */}
          {focusReticle && (
            <div
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-all duration-150"
              style={{left: `${focusReticle.xPct}%`, top: `${focusReticle.yPct}%`}}
            >
              <div
                className={`w-16 h-16 rounded-xl border-2 flex items-center justify-center ${
                  focusReticle.status === 'locked'
                    ? 'border-emerald-400 scale-95'
                    : focusReticle.status === 'focusing'
                    ? 'border-amber-400 scale-110'
                    : 'border-white/80 scale-95'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    focusReticle.status === 'locked' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </div>
              <span className="block text-center mt-1 text-[10px] font-mono-tabular font-bold drop-shadow text-white">
                {afLocked
                  ? 'AF-L'
                  : focusReticle.status === 'locked'
                  ? 'ENFOCADO'
                  : focusReticle.status === 'focusing'
                  ? 'AF...'
                  : 'AF-C'}
              </span>
            </div>
          )}

          {/* Fallback overlay positioned ABOVE watermark (z-30) so buttons are always 100% tappable */}
          {cameraState === 'fallback' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-0 z-30 bg-gradient-to-br from-slate-900/95 via-[#0F172A]/95 to-slate-800/95 flex flex-col items-center justify-start pt-16 sm:justify-center sm:pt-6 p-6 text-center cursor-default"
            >
              <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center mb-3.5 shadow-lg">
                <Camera className="w-8 h-8" style={{color: uiTheme.textOnDark}} />
              </div>
              <p className="text-sm font-bold text-white max-w-xs">Cámara en pausa</p>
              <p className="text-xs text-slate-300 mt-1 max-w-sm leading-relaxed">{cameraErrorMsg}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDeviceId('');
                    void startCamera(true);
                  }}
                  style={{background: uiTheme.activeBg, boxShadow: `0 6px 18px ${uiTheme.glow}`}}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-extrabold text-white active:scale-95 transition-transform cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Reintentar cámara</span>
                </button>
                {!strictCameraOnly && (
                  <button
                    type="button"
                    onClick={() => fallbackFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/20 border border-white/20 text-xs font-bold text-white active:scale-95 transition-transform cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Estampar foto desde archivo</span>
                  </button>
                )}
              </div>
              <input
                ref={fallbackFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleUploadPhotoAsFallback}
              />
            </div>
          )}

          {/* Rule-of-Thirds Grid Overlay */}
          {settings.showGrid && (
            <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
              {Array.from({length: 9}).map((_, i) => (
                <div key={i} className="border border-white/20" />
              ))}
            </div>
          )}

          {/* Selfie Full-Screen White Flash */}
          {selfieFlashActive && <div className="pointer-events-none fixed inset-0 bg-white z-50" />}

          {/* Shutter Flash Feedback */}
          {shutterFlash && <div className="pointer-events-none absolute inset-0 bg-white/75 z-30" />}

          {/* Ephemeral Camera Optical Feedback Pill (Flash / Lens / Zoom confirmation) */}
          {cameraStatusHint && (
            <div className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-slate-950/85 border border-white/20 text-[11px] font-bold text-amber-300 shadow-lg whitespace-nowrap">
              {cameraStatusHint}
            </div>
          )}

          {/* Live Recording Badge */}
          {isRecording && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-red-600 text-white text-xs font-mono-tabular font-bold shadow-lg">
              <span className="w-2 h-2 rounded-full bg-white" />
              <span>REC {formattedRecTime}</span>
            </div>
          )}

          {/* Top-Left Mini-Map Preview (only for full-card presets that don't embed mini-map inline) */}
          {template.showMiniMap &&
            (template.id === 'work_record' ||
              template.id === 'work_report' ||
              template.id === 'pro_telemetry') && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute top-3 left-3 z-10 w-24 h-24 rounded-xl overflow-hidden border-2 border-white/70 bg-slate-900/90 shadow-lg"
              >
                {telemetry.lat !== null && telemetry.lng !== null ? (
                  <img
                    src={`/api/maps/static?lat=${telemetry.lat}&lng=${telemetry.lng}&zoom=16`}
                    alt="Mini mapa GPS"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-[10px] text-slate-300">
                    <MapPin className="w-4 h-4 mb-1" style={{color: uiTheme.textOnDark}} />
                    <span>GPS...</span>
                  </div>
                )}
              </div>
            )}

          {/* Top Floating "¿Dónde estoy?" / Auto-Detected PDV Picker Pill */}
          {!isRecording && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const pdvField = (template.customFields || []).find((f) =>
                  /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
                );
                const val = pdvField?.value?.trim() || '';
                const isPlaceholder =
                  !val ||
                  val === 'Tienda / PDV Principal' ||
                  val === 'Heladería Principal' ||
                  val === 'PDV Popsy + Cookie Jaar';
                const smartAuto = resolveSmartPdvName(
                  template.id,
                  telemetry.detectedPlaceName,
                  telemetry.detectedMallName,
                );
                setPdvDraft(
                  (!isPlaceholder ? val : '') ||
                    closestRegisteredPdv?.name ||
                    smartAuto ||
                    telemetry.detectedPlaceName ||
                    '',
                );
                setAddressDraft(telemetry.address);
                setNearbyDropdownOpen(false);
                setNearbySearchQuery('');
                setShowGpsTechDetails(false);
                setLocationModalOpen(true);
              }}
              className={`absolute ${
                template.showMiniMap &&
                (template.id === 'work_record' ||
                  template.id === 'work_report' ||
                  template.id === 'pro_telemetry')
                  ? 'top-28 left-3'
                  : template.position === 'top_left'
                  ? 'top-3 right-3'
                  : 'top-3 left-3'
              } z-20 max-w-[240px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full ios-glass-dark text-[11.5px] font-semibold text-white cursor-pointer`}
              title="Confirmar o cambiar el punto de venta (PDV) actual"
            >
              <Store className="w-3.5 h-3.5 shrink-0" style={{color: uiTheme.secondary}} />
              <span className="truncate">
                {(() => {
                  const pdvField = (template.customFields || []).find((f) =>
                    /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
                  );
                  const val = pdvField?.value?.trim();
                  const isPlaceholder =
                    !val ||
                    val === 'Tienda / PDV Principal' ||
                    val === 'Heladería Principal' ||
                    val === 'PDV Popsy + Cookie Jaar';
                  if (!isPlaceholder) return val;
                  if (closestRegisteredPdv?.name) return closestRegisteredPdv.name;
                  const smart = resolveSmartPdvName(
                    template.id,
                    telemetry.detectedPlaceName,
                    telemetry.detectedMallName,
                  );
                  return smart || telemetry.detectedPlaceName || '¿Dónde estoy? (PDV)';
                })()}
              </span>
              <ChevronsUpDown className="w-3 h-3 text-white/60 shrink-0" />
            </button>
          )}

          {/* Right-Side Apple iOS Frosted Optical Rail (Aspect Ratio, Circular Zoom Pill, Quick Note, GPS Pin) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-2.5"
          >
            <button
              type="button"
              onClick={handleCycleAspectRatio}
              aria-label="Cambiar proporción de captura"
              title="Cambiar proporción (Full, 3:4, 9:16, 1:1)"
              style={
                settings.aspectRatio !== 'full'
                  ? {
                      background: uiTheme.activeBg,
                      boxShadow: `0 4px 14px ${uiTheme.glow}`,
                    }
                  : undefined
              }
              className={`w-10 h-10 rounded-full flex items-center justify-center text-[10px] font-mono-tabular font-bold cursor-pointer ${
                settings.aspectRatio !== 'full'
                  ? 'border border-white/25 text-white'
                  : 'ios-glass-dark text-white'
              }`}
            >
              {settings.aspectRatio === 'full' ? 'FULL' : settings.aspectRatio}
            </button>

            <div className="ios-glass-dark rounded-full p-1 flex flex-col gap-1">
              {zoomButtons.map((z) => {
                const active = zoom === z;
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => handleZoomSelect(z)}
                    style={
                      active
                        ? {
                            background: uiTheme.activeBg,
                            boxShadow: `0 3px 10px ${uiTheme.glow}`,
                          }
                        : undefined
                    }
                    className={`w-8 h-8 rounded-full text-[11px] font-mono-tabular font-bold cursor-pointer flex items-center justify-center ${
                      active ? 'text-white scale-105' : 'text-white/80 hover:bg-white/15'
                    }`}
                  >
                    {z === 1 ? '1×' : z === 0.5 ? '.5' : `${z}×`}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setQuickNoteOpen(true)}
              aria-label="Editar nota rápida"
              className="w-10 h-10 rounded-full ios-glass-dark flex items-center justify-center text-white cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                const pdvField = (template.customFields || []).find((f) =>
                  /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
                );
                const val = pdvField?.value?.trim() || '';
                const isPlaceholder =
                  !val ||
                  val === 'Tienda / PDV Principal' ||
                  val === 'Heladería Principal' ||
                  val === 'PDV Popsy + Cookie Jaar';
                const smartAuto = resolveSmartPdvName(
                  template.id,
                  telemetry.detectedPlaceName,
                  telemetry.detectedMallName,
                );
                setPdvDraft(
                  (!isPlaceholder ? val : '') ||
                    closestRegisteredPdv?.name ||
                    smartAuto ||
                    telemetry.detectedPlaceName ||
                    '',
                );
                setAddressDraft(telemetry.address);
                setNearbyDropdownOpen(false);
                setNearbySearchQuery('');
                setShowGpsTechDetails(false);
                setLocationModalOpen(true);
              }}
              aria-label="¿Dónde estoy? Ajustar PDV y ubicación GPS"
              className="w-10 h-10 rounded-full ios-glass-dark flex items-center justify-center text-white cursor-pointer"
            >
              <MapPin
                className="w-4 h-4"
                style={{
                  color: telemetry.gpsStatus === 'locked' ? uiTheme.secondary : '#FFD60A',
                }}
              />
            </button>
          </div>

          {/* Live Watermark HUD Preview (clean viewfinder: photo code is burned on capture, hidden on live preview) */}
          {template.id !== 'none' &&
            (() => {
              const effectivePhotoCodePos =
                template.photoCodePosition || (settings.photoCodeLateral === false ? 'bottom' : 'right');

              return (
                <div
                  onClick={(e) => {
                    if (cameraState === 'fallback') return;
                    e.stopPropagation();
                    onOpenTemplateEditor();
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) =>
                    e.key === 'Enter' && cameraState !== 'fallback' && onOpenTemplateEditor()
                  }
                  className={`absolute left-0 right-0 z-10 flex transition-opacity px-3.5 ${
                    cameraState === 'fallback'
                      ? 'pointer-events-none opacity-20'
                      : 'cursor-pointer opacity-100'
                  } ${
                    template.position === 'top_left' || template.position === 'top_right'
                      ? template.bgStyle === 'transparent'
                        ? 'top-0 pt-2 pb-4'
                        : template.bgStyle === 'translucent'
                        ? 'top-0 pt-2 pb-6 bg-gradient-to-b from-black/35 via-black/10 to-transparent'
                        : 'top-0 pt-2.5 pb-10 bg-gradient-to-b from-black/65 via-black/30 to-transparent'
                      : template.bgStyle === 'transparent'
                      ? 'bottom-0 pt-3 pb-1.5'
                      : template.bgStyle === 'translucent'
                      ? 'bottom-0 pt-5 pb-1.5 bg-gradient-to-t from-black/40 via-black/12 to-transparent'
                      : 'bottom-0 pt-10 pb-2 bg-gradient-to-t from-black/70 via-black/30 to-transparent'
                  } ${
                    isCorporateBrandTemplate(template.id)
                      ? 'justify-start'
                      : template.position === 'bottom_right' || template.position === 'top_right'
                      ? 'justify-end'
                      : 'justify-start'
                  }`}
                >
                  <div
                    className={`${
                      isCorporateBrandTemplate(template.id) ? 'w-full' : 'max-w-md w-full'
                    } flex`}
                  >
                    <LiveWatermarkHud
                      template={mode === 'attendance' ? {...template, id: 'clock_in'} : template}
                      telemetry={{
                        ...telemetry,
                        networkTimeIso: liveClockNow.toISOString(),
                      }}
                      authorName={authorName}
                      projectName={activeProject?.name || 'Proyecto General'}
                      previewCode={previewCode}
                      photoCodePosition={effectivePhotoCodePos}
                      hidePhotoCode={true}
                      attendanceBadgeOverride={
                        mode === 'attendance' ? attendanceNextLabel : undefined
                      }
                    />
                  </div>
                </div>
              );
            })()}
        </div>

        {/* Live White Bottom Business Card Footer ("Tarjeta de Visita") — hidden for Photo Album captures */}
        {template.id !== 'none' && template.businessCard.enabled && !albumBinding && (
          <BusinessCardFooterBar
            template={template}
            authorName={authorName}
            projectName={activeProject?.name || 'Proyecto General'}
            userPhotoUrl={userPhotoUrl}
            onClick={onOpenTemplateEditor}
          />
        )}
      </div>

      {/* Bottom Thumb Zone: Apple iOS Photographic Styles Tray + Camera Dock */}
      <div className="bg-black/95 border-t border-white/[0.08] shrink-0">
        {filterBarOpen && (
          <div className="px-3 pt-2.5 pb-2.5 border-b border-white/[0.08] bg-[#161618]/92 backdrop-blur-2xl">
            <div className="max-w-md mx-auto space-y-2">
              <div className="flex items-start justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <p className="text-[11.5px] font-semibold text-white tracking-tight flex items-center gap-1.5">
                    <span>Estilos fotográficos</span>
                    <span className="text-[10.5px] font-normal text-white/55">
                      · {activeStyleProfile.label}
                    </span>
                  </p>
                  <p className="text-[10.5px] text-white/65 leading-snug line-clamp-1">
                    {activeStyleProfile.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFilterBarOpen(false)}
                  aria-label="Cerrar panel de estilos"
                  className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {CAMERA_STYLE_PROFILES.map((profile) => {
                  const active = activeStyleProfile.id === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => {
                        if (profile.id === 'bw') {
                          onUpdateSettings({
                            filter: 'bw',
                            monoFilter: settings.monoFilter || 'none',
                          });
                        } else if (profile.id === 'sepia') {
                          onUpdateSettings({
                            filter: 'sepia',
                            toneTint: settings.toneTint || 'sepia',
                            toneStrength: settings.toneStrength || 'strong',
                          });
                        } else {
                          onUpdateSettings({filter: profile.id});
                        }
                      }}
                      style={
                        active
                          ? {
                              background: uiTheme.activeBg,
                              boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 4px 12px ${uiTheme.glow}`,
                            }
                          : undefined
                      }
                      className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-semibold cursor-pointer ${
                        active
                          ? 'border-white/25 text-white'
                          : 'bg-white/[0.08] border-white/[0.1] text-white/85 hover:bg-white/[0.15]'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-white/45 shrink-0"
                        style={{background: profile.swatch}}
                      />
                      <span>{profile.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeStyleProfile.id === 'bw' && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  <span className="text-[10.5px] font-medium text-white/55 shrink-0 pr-0.5">
                    Filtro óptico:
                  </span>
                  {MONO_OPTICAL_FILTER_OPTIONS.map((opt) => {
                    const selected = (settings.monoFilter || 'none') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({filter: 'bw', monoFilter: opt.id})}
                        title={opt.hint}
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-semibold cursor-pointer ${
                          selected
                            ? 'bg-white text-slate-950 border-white shadow-sm'
                            : 'bg-white/[0.07] border-white/[0.12] text-white/80 hover:bg-white/[0.14]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{backgroundColor: opt.dotColor}}
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeStyleProfile.id === 'sepia' && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  <span className="text-[10.5px] font-medium text-white/55 shrink-0 pr-0.5">
                    Virado:
                  </span>
                  {TONE_TINT_OPTIONS.map((opt) => {
                    const selected = (settings.toneTint || 'sepia') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            filter: 'sepia',
                            toneTint: opt.id,
                            toneStrength: settings.toneStrength || 'strong',
                          })
                        }
                        className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10.5px] font-semibold cursor-pointer ${
                          selected
                            ? 'bg-white text-slate-950 border-white shadow-sm'
                            : 'bg-white/[0.07] border-white/[0.12] text-white/80 hover:bg-white/[0.14]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{backgroundColor: opt.dotColor}}
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                  <span className="w-px h-4 bg-white/15 shrink-0 mx-0.5" />
                  {TONE_STRENGTH_OPTIONS.map((opt) => {
                    const selected = (settings.toneStrength || 'strong') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            filter: 'sepia',
                            toneTint: settings.toneTint || 'sepia',
                            toneStrength: opt.id,
                          })
                        }
                        className={`shrink-0 px-2.5 py-1 rounded-full border text-[10.5px] font-semibold cursor-pointer ${
                          selected
                            ? 'bg-white text-slate-950 border-white shadow-sm'
                            : 'bg-white/[0.07] border-white/[0.12] text-white/80 hover:bg-white/[0.14]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="px-6 pt-3 pb-2 flex items-center justify-between max-w-md w-full mx-auto">
          <button
            type="button"
            onClick={onOpenGallery}
            className="flex flex-col items-center gap-1.5 min-w-[68px] cursor-pointer"
          >
            <div className="w-12 h-12 rounded-[15px] overflow-hidden ring-1 ring-white/25 bg-white/[0.1] flex items-center justify-center shadow-lg">
              {latestCapture?.thumbnailDataUrl ? (
                <img
                  src={latestCapture.thumbnailDataUrl}
                  alt="Última captura"
                  className="w-full h-full object-cover"
                />
              ) : (
                <ImageIcon className="w-5 h-5 text-white/80" />
              )}
            </div>
            <span className="text-[11px] text-white/85 font-medium tracking-tight">Imágenes</span>
          </button>

          {mode === 'video' ? (
            <button
              type="button"
              onClick={handleToggleVideoRecord}
              aria-label={isRecording ? 'Detener grabación' : 'Iniciar grabación de video'}
              className="w-[74px] h-[74px] rounded-full p-[4px] border-[3.5px] border-white/95 bg-black/40 flex items-center justify-center cursor-pointer shadow-xl"
            >
              {isRecording ? (
                <span className="w-7 h-7 rounded-[7px] bg-[#FF3B30] flex items-center justify-center shadow-inner transition-all" />
              ) : (
                <span className="w-full h-full rounded-full bg-[#FF3B30] flex items-center justify-center shadow-inner" />
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={capturing}
              onClick={() => handleTakePhoto()}
              aria-label="Tomar foto con sello"
              className="w-[74px] h-[74px] rounded-full p-[4px] border-[3.5px] border-white/95 bg-black/35 flex items-center justify-center disabled:opacity-60 cursor-pointer shadow-xl"
            >
              <span className="w-full h-full rounded-full bg-white hover:bg-white/90 block shadow-inner" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setFilterBarOpen((v) => !v)}
            className="flex flex-col items-center gap-1 min-w-[68px] cursor-pointer"
            title="Estilos fotográficos (Estándar, Vívido, Natural, Retrato, Neutro, B&N, Sepia)"
          >
            <div
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
                filterBarOpen || activeStyleProfile.id !== 'standard'
                  ? 'border border-white/25'
                  : 'ios-glass-dark'
              }`}
              style={
                filterBarOpen || activeStyleProfile.id !== 'standard'
                  ? {
                      background: uiTheme.activeBg,
                      boxShadow: `0 4px 16px ${uiTheme.glow}`,
                    }
                  : undefined
              }
            >
              <Sparkles
                className="w-5 h-5"
                style={{
                  color:
                    filterBarOpen || activeStyleProfile.id !== 'standard'
                      ? '#FFFFFF'
                      : uiTheme.textOnDark,
                }}
              />
            </div>
            <div className="flex flex-col items-center leading-tight">
              <span className="text-[11px] text-white/90 font-medium tracking-tight">
                Estilos
              </span>
              <span className="text-[9.5px] text-white/55 font-medium max-w-[78px] truncate">
                {activeStyleSummary}
              </span>
            </div>
          </button>
        </div>

        {/* Apple iOS Liquid Glass 3-Mode Capsule Switcher (Video | Foto | Escáner) */}
        <div className="px-4 pb-3 pt-1 max-w-md w-full mx-auto">
          <nav className="grid grid-cols-3 gap-1 ios-segmented-dark">
            {MODE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectMode(tab.id)}
                  style={
                    active
                      ? {
                          background: uiTheme.activeBg,
                          boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), 0 4px 14px ${uiTheme.glow}`,
                        }
                      : undefined
                  }
                  className={`min-h-[40px] px-3 py-2 rounded-full text-xs font-semibold relative flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    active ? 'text-white' : 'text-white/70 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Quick Note Modal */}
      {quickNoteOpen && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop safe-area-shell flex items-center justify-center p-4">
          <div className="w-full max-w-sm ios-modal-card text-slate-900 p-5">
            <h3 className="text-[17px] font-bold tracking-tight">Nota rápida en sello</h3>
            <p className="text-xs text-slate-500 mt-1">
              Escribe o dicta por voz el texto que se estampará en la foto.
            </p>
            <AndroidSafeTextarea
              rows={3}
              value={template.noteText}
              onValueChange={(val) =>
                onUpdateTemplate({...template, noteText: val, showNote: true})
              }
              placeholder="Ej. Entrega de transformador sector norte sin novedad..."
              className="mt-3 w-full ios-input p-3 text-sm"
            />
            <div className="mt-4 flex items-center justify-between gap-2">
              <VoiceDictationButton
                compact={false}
                label="Dictar nota"
                onTranscript={(spoken) => {
                  const next = template.noteText.trim()
                    ? `${template.noteText.trim()} ${spoken}`
                    : spoken;
                  onUpdateTemplate({...template, noteText: next, showNote: true});
                }}
              />
              <button
                type="button"
                onClick={() => setQuickNoteOpen(false)}
                className="px-5 py-2 rounded-full gc-btn-primary text-sm font-semibold cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* "¿Dónde estoy?" — Modern Nearby PDV Picker (Prioritizing Registered Leader Stores & Clean UI) */}
      {locationModalOpen && (
        <div className="fixed inset-0 z-50 ios-modal-backdrop safe-area-shell flex items-center justify-center p-4">
          <div className="w-full max-w-md ios-modal-card text-slate-900 p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-[11px] gc-icon-tile-solid flex items-center justify-center shrink-0">
                  <Store className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[17px] font-bold text-slate-900 leading-tight tracking-tight truncate">
                    ¿Dónde estoy?
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    Punto de venta destacado en la foto
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleManualNearbyRefresh}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full gc-btn-soft text-xs font-semibold cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingNearby ? 'animate-spin' : ''}`} />
                <span>{refreshingNearby ? 'Buscando...' : 'Actualizar'}</span>
              </button>
            </div>

            {/* Modern Custom Animated Dropdown Combobox for Nearby Places & Registered Leader PDVs */}
            {(() => {
              const smartSuggestion = resolveSmartPdvName(
                template.id,
                telemetry.detectedPlaceName,
                telemetry.detectedMallName,
              );

              interface DropdownPlaceOption {
                value: string;
                subtitle: string;
                distanceText?: string;
                isRegistered?: boolean;
                isBrand?: boolean;
                isMall?: boolean;
                brandLabel?: string;
              }

              const options: DropdownPlaceOption[] = [];
              const seen = new Set<string>();
              const pushOption = (opt: DropdownPlaceOption) => {
                const key = opt.value.trim().toLowerCase();
                if (!key || seen.has(key)) return;
                seen.add(key);
                options.push({...opt, value: opt.value.trim()});
              };

              const formatDist = (m?: number) => {
                if (typeof m !== 'number' || !Number.isFinite(m)) return undefined;
                return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `~${m} m`;
              };

              // 1. Genuinely nearby registered PDVs (<=350m or strong address match) ALWAYS come first
              const nearbyRegisteredMatches = registeredMatches.filter((r) => r.isNearbyMatch);
              const otherRegisteredMatches = registeredMatches.filter((r) => !r.isNearbyMatch);

              for (const reg of nearbyRegisteredMatches) {
                pushOption({
                  value: reg.name,
                  subtitle: reg.subtitle || 'Tienda registrada en tu Álbum',
                  distanceText: formatDist(reg.distanceM),
                  isRegistered: true,
                  isBrand: true,
                  brandLabel: reg.brandLabel,
                });
              }

              // 2. Live GPS places strictly by proximity (e.g. Rappi, Bomba de Esso, stores, malls)
              for (const place of telemetry.nearbyPlaces || []) {
                if (!place.name) continue;
                pushOption({
                  value: place.name,
                  subtitle: place.subtitle || (place.isMall ? 'Centro Comercial' : 'Lugar cercano GPS'),
                  distanceText: formatDist(place.distanceM),
                  isBrand: place.isBrand,
                  isMall: place.isMall,
                });
              }

              if (smartSuggestion && smartSuggestion !== 'No aplica') {
                pushOption({
                  value: smartSuggestion,
                  subtitle: 'Sugerencia automática según tu ubicación',
                  isBrand: true,
                });
              }

              // 3. Priority brand + mall suggestions (ONLY Popsy, Juan Valdez, Popsy + Cookie Jaar)
              if (telemetry.detectedMallName) {
                const cleanMall = telemetry.detectedMallName
                  .replace(/^(centro comercial|c\.?c\.?|mall|plaza comercial)\s+/i, '')
                  .trim();
                if (cleanMall) {
                  for (const prefix of ['Popsy', 'Juan Valdez', 'Popsy + Cookie Jaar']) {
                    pushOption({
                      value: `${prefix} ${cleanMall}`,
                      subtitle: `Sede en ${cleanMall}`,
                      isBrand: true,
                    });
                  }
                }
              }

              // 4. Other registered PDVs from Album (for manual pick if needed)
              for (const reg of otherRegisteredMatches) {
                pushOption({
                  value: reg.name,
                  subtitle: reg.subtitle || 'Tienda registrada en tu Álbum',
                  distanceText: formatDist(reg.distanceM),
                  isRegistered: true,
                  isBrand: true,
                  brandLabel: reg.brandLabel,
                });
              }

              // 5. Explicit "No aplica" option when no specific business applies
              pushOption({
                value: 'No aplica',
                subtitle: 'Sin establecimiento comercial específico',
              });

              const recommendedOpt = options[0] || null;
              const q = nearbySearchQuery.trim().toLowerCase();
              const filteredOptions = q
                ? options.filter(
                    (o) =>
                      o.value.toLowerCase().includes(q) || o.subtitle.toLowerCase().includes(q),
                  )
                : options;

              const selectedOption = options.find(
                (o) => o.value.toLowerCase() === pdvDraft.trim().toLowerCase(),
              );

              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700">
                      Lugares cercanos y tiendas registradas
                    </span>
                    <span className="text-[11px] font-semibold text-slate-400">
                      {options.length} disponibles
                    </span>
                  </div>

                  {options.length > 0 ? (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setNearbyDropdownOpen((open) => !open)}
                        className="w-full flex items-center justify-between gap-3 rounded-[16px] border border-black/[0.08] bg-[#F2F2F7] hover:bg-[#E8E8ED] px-3.5 py-3 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="w-8 h-8 rounded-[10px] gc-icon-tile flex items-center justify-center shrink-0">
                            <MapPin className="w-4 h-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold text-slate-900 truncate">
                              {selectedOption?.value ||
                                recommendedOpt?.value ||
                                'Seleccionar punto de venta'}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {selectedOption?.subtitle ||
                                recommendedOpt?.subtitle ||
                                'Toca para abrir la lista desplegable'}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {(selectedOption?.distanceText || recommendedOpt?.distanceText) && (
                            <span className="text-[11px] font-mono-tabular font-semibold gc-text-accent">
                              {selectedOption?.distanceText || recommendedOpt?.distanceText}
                            </span>
                          )}
                          <ChevronsUpDown className="w-4 h-4 text-slate-400 shrink-0" />
                        </div>
                      </button>

                      {nearbyDropdownOpen && (
                        <div className="mt-2 ios-menu-surface overflow-hidden">
                          {options.length > 5 && (
                            <div className="p-2 border-b border-black/[0.06]">
                              <div className="relative">
                                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type="text"
                                  value={nearbySearchQuery}
                                  onChange={(e) => setNearbySearchQuery(e.target.value)}
                                  placeholder="Buscar tienda o lugar cercano..."
                                  className="w-full pl-8 pr-3 py-1.5 rounded-[10px] bg-[#767680]/[0.12] text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none"
                                />
                              </div>
                            </div>
                          )}

                          <div className="max-h-60 overflow-y-auto overscroll-contain">
                            {filteredOptions.length === 0 ? (
                              <p className="px-3.5 py-4 text-xs text-slate-400 text-center">
                                No hay coincidencias con "{nearbySearchQuery}".
                              </p>
                            ) : (
                              filteredOptions.slice(0, 22).map((opt, idx) => {
                                const isSelected =
                                  opt.value.toLowerCase() === pdvDraft.trim().toLowerCase();
                                const isLast = idx === Math.min(filteredOptions.length, 22) - 1;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => {
                                      setPdvDraft(opt.value);
                                      setNearbyDropdownOpen(false);
                                    }}
                                    style={
                                      !isLast
                                        ? {borderBottom: '0.5px solid rgba(60,60,67,0.09)'}
                                        : undefined
                                    }
                                    className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-black/[0.04]'
                                        : 'hover:bg-black/[0.03] active:bg-black/[0.06]'
                                    }`}
                                  >
                                    <span className="w-4 h-4 flex items-center justify-center shrink-0">
                                      {isSelected && (
                                        <Check className="w-4 h-4 stroke-[2.5] gc-icon-accent" />
                                      )}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span
                                          className={`text-[13px] truncate ${
                                            isSelected
                                              ? 'font-semibold text-slate-950'
                                              : 'font-medium text-slate-800'
                                          }`}
                                        >
                                          {opt.value}
                                        </span>
                                        {idx === 0 && !q && opt.value !== 'No aplica' && (
                                          <span className="text-[10px] font-semibold gc-text-accent shrink-0">
                                            · Más cercano
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                        {opt.isRegistered ? 'Mi PDV · ' : ''}
                                        {opt.subtitle}
                                      </p>
                                    </div>
                                    {opt.distanceText && (
                                      <span className="text-[11px] font-mono-tabular font-medium text-slate-400 shrink-0">
                                        {opt.distanceText}
                                      </span>
                                    )}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-3 text-xs text-slate-500">
                      {refreshingNearby
                        ? 'Detectando automáticamente tu ubicación y lugares cercanos...'
                        : 'Sin establecimientos cercanos detectados (se usará "No aplica").'}
                    </div>
                  )}
                </div>
              );
            })()}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Nombre del Punto o Lugar (aparece destacado en la foto)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={pdvDraft}
                  onChange={(e) => setPdvDraft(e.target.value)}
                  placeholder="Ej. Rappi · Bomba de Esso · Popsy Alamedas · No aplica"
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:outline-none focus:bg-white gc-focus"
                />
                <VoiceDictationButton
                  onTranscript={(spoken) =>
                    setPdvDraft((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken))
                  }
                />
              </div>
            </div>

            {/* Read-only verified full GPS address nomenclature + Postal Code */}
            {(() => {
              const {zoneLine, streetLine} = splitStructuredAddress(
                telemetry.address || addressDraft,
                telemetry.city,
                telemetry.state,
                telemetry.streetAddress,
              );
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">
                      Dirección exacta y código postal
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500">
                      <Lock className="w-2.5 h-2.5" />
                      Automática GPS
                    </span>
                  </div>
                  <div className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-1 select-none">
                    <p className="font-bold text-slate-900 leading-snug">
                      {streetLine || telemetry.address || 'Obteniendo nomenclatura exacta...'}
                    </p>
                    {zoneLine && (
                      <p className="text-slate-600 leading-snug">{zoneLine}</p>
                    )}
                    <div className="pt-1 border-t border-slate-200/80 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono-tabular text-slate-600">
                      <span>
                        <strong className="text-slate-800">Código Postal:</strong>{' '}
                        {telemetry.postalCode || 'Detectando...'}
                      </span>
                      {telemetry.plusCode && (
                        <span className="text-slate-500">Plus: {telemetry.plusCode}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Technical GPS coordinates/accuracy collapsed by default to keep modal clean */}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => setShowGpsTechDetails((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-400 hover:text-slate-600 py-1 cursor-pointer"
              >
                <span>Detalles técnicos GPS (opcional)</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    showGpsTechDetails ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {showGpsTechDetails && (
                <div className="mt-1.5 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] font-mono-tabular text-slate-500 space-y-0.5">
                  <div>Coords: {formatCoordinates(telemetry.lat, telemetry.lng, 'decimal')}</div>
                  <div>
                    Precisión:{' '}
                    {telemetry.accuracyM !== null ? `±${Math.round(telemetry.accuracyM)} m` : '--'}{' '}
                    · Alt:{' '}
                    {telemetry.altitudeM !== null ? `${Math.round(telemetry.altitudeM)} m` : '--'}
                  </div>
                  {telemetry.weather && <div>Clima: {telemetry.weather}</div>}
                </div>
              )}
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onSetCurrentPdv && pdvDraft.trim()) {
                    onSetCurrentPdv(pdvDraft.trim());
                  }
                  setLocationModalOpen(false);
                }}
                className="flex-1 py-2.5 rounded-xl gc-btn-primary text-sm font-bold cursor-pointer"
              >
                Confirmar lugar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
