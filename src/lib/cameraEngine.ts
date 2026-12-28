export type FocusModeOption = 'continuous' | 'single-shot' | 'macro' | 'infinity' | 'manual';

export type FlashMode = 'off' | 'flash' | 'torch';

export type CameraLensRole =
  | 'back_main'
  | 'back_ultrawide'
  | 'back_aux'
  | 'front_main'
  | 'front_aux';

export interface CameraHardwareCapabilities {
  supportsContinuousAf: boolean;
  supportsSingleShotAf: boolean;
  supportsManualFocus: boolean;
  focusDistanceMin: number;
  focusDistanceMax: number;
  focusDistanceStep: number;
  supportsHardwareZoom: boolean;
  zoomMin: number;
  zoomMax: number;
  zoomStep: number;
  supportsExposureComp: boolean;
  exposureMin: number;
  exposureMax: number;
  exposureStep: number;
  supportsTorch: boolean;
  supportsPointsOfInterest: boolean;
  isNativeAndroidBridge: boolean;
}

export interface CameraDeviceOption {
  deviceId: string;
  label: string;
  shortLabel: string;
  facing: 'back' | 'front' | 'unknown';
  role: CameraLensRole;
  cameraIndex: number;
}

interface ExtendedCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  focusDistance?: {min: number; max: number; step?: number};
  zoom?: {min: number; max: number; step?: number};
  exposureCompensation?: {min: number; max: number; step?: number};
  exposureMode?: string[];
  whiteBalanceMode?: string[];
  torch?: boolean;
  pointsOfInterest?: boolean;
}

interface NativeGeoCamCameraBridge {
  setFocusMode?: (opts: {mode: string}) => Promise<{ok: boolean}>;
  tapToFocus?: (opts: {x: number; y: number}) => Promise<{focused: boolean}>;
  setZoomRatio?: (opts: {ratio: number}) => Promise<{ratio: number}>;
  setExposureCompensation?: (opts: {ev: number}) => Promise<{ev: number}>;
  setTorch?: (opts: {enabled: boolean}) => Promise<{enabled: boolean}>;
}

function getNativeCameraPlugin(): NativeGeoCamCameraBridge | null {
  const cap = (
    window as unknown as {
      Capacitor?: {
        isNativePlatform?: () => boolean;
        Plugins?: {GeoCamFastCamera?: NativeGeoCamCameraBridge};
      };
    }
  ).Capacitor;
  if (cap?.isNativePlatform?.() && cap.Plugins?.GeoCamFastCamera) {
    return cap.Plugins.GeoCamFastCamera;
  }
  return null;
}

export function detectHardwareCapabilities(track: MediaStreamTrack | null): CameraHardwareCapabilities {
  const nativeBridge = getNativeCameraPlugin();
  const base: CameraHardwareCapabilities = {
    supportsContinuousAf: Boolean(nativeBridge),
    supportsSingleShotAf: Boolean(nativeBridge),
    supportsManualFocus: false,
    focusDistanceMin: 0,
    focusDistanceMax: 1,
    focusDistanceStep: 0.02,
    supportsHardwareZoom: Boolean(nativeBridge),
    zoomMin: 0.6,
    zoomMax: 4,
    zoomStep: 0.1,
    supportsExposureComp: Boolean(nativeBridge),
    exposureMin: -2,
    exposureMax: 2,
    exposureStep: 0.25,
    supportsTorch: Boolean(nativeBridge),
    supportsPointsOfInterest: Boolean(nativeBridge),
    isNativeAndroidBridge: Boolean(nativeBridge),
  };

  if (!track || typeof track.getCapabilities !== 'function') {
    return base;
  }

  try {
    const caps = track.getCapabilities() as ExtendedCapabilities;
    const focusModes = Array.isArray(caps.focusMode) ? caps.focusMode : [];
    const supportsContinuousAf = focusModes.includes('continuous') || base.supportsContinuousAf;
    const supportsSingleShotAf = focusModes.includes('single-shot') || base.supportsSingleShotAf;
    const supportsManualFocus =
      focusModes.includes('manual') && Boolean(caps.focusDistance);

    return {
      supportsContinuousAf,
      supportsSingleShotAf,
      supportsManualFocus,
      focusDistanceMin: caps.focusDistance?.min ?? 0,
      focusDistanceMax: caps.focusDistance?.max ?? 1,
      focusDistanceStep: caps.focusDistance?.step ?? 0.02,
      supportsHardwareZoom: Boolean(caps.zoom) || base.supportsHardwareZoom,
      zoomMin: caps.zoom?.min ?? 1,
      zoomMax: caps.zoom?.max ?? 4,
      zoomStep: caps.zoom?.step ?? 0.1,
      supportsExposureComp: Boolean(caps.exposureCompensation) || base.supportsExposureComp,
      exposureMin: caps.exposureCompensation?.min ?? -2,
      exposureMax: caps.exposureCompensation?.max ?? 2,
      exposureStep: caps.exposureCompensation?.step ?? 0.25,
      supportsTorch: Boolean(caps.torch) || base.supportsTorch,
      supportsPointsOfInterest:
        Boolean(caps.pointsOfInterest) || supportsSingleShotAf || base.supportsPointsOfInterest,
      isNativeAndroidBridge: base.isNativeAndroidBridge,
    };
  } catch {
    return base;
  }
}

/**
 * Parses Android/WebRTC numeric camera index (e.g. "camera2 0, facing back" -> 0).
 */
function parseCameraIndex(label: string, fallbackIdx: number): number {
  const m = label.match(/camera2?\s*(\d+)/i) || label.match(/\b(\d+)\b/);
  if (m) {
    const parsed = Number.parseInt(m[1], 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 100 + fallbackIdx;
}

/**
 * Enumerates available video input lenses and classifies them so GeoCam:
 * 1) Always defaults to the flat, distortion-free main rear sensor (camera 0 -> back_main).
 * 2) Maps the physical ultra-wide rear sensor (fisheye/wide -> back_ultrawide) to the 0.6x button.
 * 3) Maps Front <-> Rear flipping strictly to main sensors instead of cycling mystery lenses.
 */
export async function enumerateCameraLenses(): Promise<CameraDeviceOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videos = devices.filter((d) => d.kind === 'videoinput');
    if (videos.length === 0) return [];

    const raw = videos.map((d, idx) => {
      const label = d.label || `Cámara ${idx + 1}`;
      const lower = label.toLowerCase();
      const isFront =
        lower.includes('front') ||
        lower.includes('user') ||
        lower.includes('frontal') ||
        lower.includes('selfie');
      const isBack =
        lower.includes('back') ||
        lower.includes('rear') ||
        lower.includes('environment') ||
        lower.includes('trasera') ||
        lower.includes('wide') ||
        lower.includes('tele') ||
        lower.includes('macro');
      const facing: 'back' | 'front' | 'unknown' = isFront
        ? 'front'
        : isBack
        ? 'back'
        : 'unknown';
      const cameraIndex = parseCameraIndex(label, idx);
      return {deviceId: d.deviceId, label, lower, facing, cameraIndex};
    });

    const backGroup = raw
      .filter((r) => r.facing === 'back' || r.facing === 'unknown')
      .sort((a, b) => a.cameraIndex - b.cameraIndex);
    const frontGroup = raw
      .filter((r) => r.facing === 'front')
      .sort((a, b) => a.cameraIndex - b.cameraIndex);

    const result: CameraDeviceOption[] = [];

    // Classify rear lenses: lowest index (typically camera2 0) is ALWAYS flat normal 1x main lens
    let assignedBackMain = false;
    let assignedBackUltraWide = false;
    let auxBackCount = 0;

    // First pass: identify explicit main (camera 0) vs explicit ultra-wide vs tele/macro
    const backExplicitUltraIdx = backGroup.findIndex((c, i) => {
      if (i === 0 && c.cameraIndex === 0) return false;
      return /ultra|0\.5|0\.6|fisheye|gran\s*angular|super\s*wide/i.test(c.lower);
    });

    backGroup.forEach((c, idx) => {
      const isTeleOrMacro = /tele|zoom|macro|depth|bokeh|tof/i.test(c.lower);
      let role: CameraLensRole;
      let shortLabel: string;

      if (!assignedBackMain && idx !== backExplicitUltraIdx && !isTeleOrMacro) {
        assignedBackMain = true;
        role = 'back_main';
        shortLabel = 'Trasera Normal (1x)';
      } else if (
        !assignedBackUltraWide &&
        (idx === backExplicitUltraIdx || (!isTeleOrMacro && backGroup.length >= 2))
      ) {
        assignedBackUltraWide = true;
        role = 'back_ultrawide';
        shortLabel = 'Gran Angular / Ojo de Pez (0.5x)';
      } else {
        auxBackCount += 1;
        role = 'back_aux';
        shortLabel = /tele/i.test(c.lower)
          ? 'Trasera Telefoto'
          : /macro/i.test(c.lower)
          ? 'Trasera Macro'
          : `Trasera Aux ${auxBackCount}`;
      }

      result.push({
        deviceId: c.deviceId,
        label: c.label,
        shortLabel,
        facing: c.facing === 'unknown' ? 'back' : c.facing,
        role,
        cameraIndex: c.cameraIndex,
      });
    });

    // Classify front lenses: lowest index is main front camera
    frontGroup.forEach((c, idx) => {
      const role: CameraLensRole = idx === 0 ? 'front_main' : 'front_aux';
      const shortLabel = idx === 0 ? 'Frontal Principal' : `Frontal ${idx + 1}`;
      result.push({
        deviceId: c.deviceId,
        label: c.label,
        shortLabel,
        facing: 'front',
        role,
        cameraIndex: c.cameraIndex,
      });
    });

    return result;
  } catch {
    return [];
  }
}

export function pickPreferredLens(
  lenses: CameraDeviceOption[],
  facing: 'environment' | 'user',
  preferRole?: CameraLensRole,
): CameraDeviceOption | null {
  if (preferRole) {
    const exact = lenses.find((l) => l.role === preferRole);
    if (exact) return exact;
  }
  if (facing === 'user') {
    return (
      lenses.find((l) => l.role === 'front_main') ||
      lenses.find((l) => l.facing === 'front') ||
      null
    );
  }
  return (
    lenses.find((l) => l.role === 'back_main') ||
    lenses.find((l) => l.facing === 'back') ||
    lenses[0] ||
    null
  );
}

/**
 * Turns the real hardware camera LED flash/torch ON or OFF using every strategy supported
 * by Android Chrome / WebView / Capacitor (native bridge, WebRTC advanced torch, direct torch,
 * and ImageCapture fillLightMode).
 */
export async function setCameraTorch(
  track: MediaStreamTrack | null,
  enabled: boolean,
): Promise<boolean> {
  // 1. Optional native Capacitor plugin bridge
  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.setTorch) {
    try {
      const res = await nativeBridge.setTorch({enabled});
      if (res?.enabled === enabled) return true;
    } catch {
      // fall through to WebRTC track constraints
    }
  }

  // 2. WebRTC MediaStreamTrack hardware torch constraint (standard Chrome/Android WebView path)
  if (track && track.readyState === 'live' && typeof track.applyConstraints === 'function') {
    // Strategy A: W3C advanced constraint set
    try {
      await track.applyConstraints({
        advanced: [{torch: enabled} as unknown as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      // Strategy B: Top-level constraint object (some Android WebView builds)
      try {
        await track.applyConstraints({
          torch: enabled,
        } as unknown as MediaTrackConstraints);
        return true;
      } catch {
        // Strategy C: ImageCapture setOptions fillLightMode
        try {
          const ImageCaptureCtor = (
            window as unknown as {
              ImageCapture?: new (t: MediaStreamTrack) => {
                setOptions?: (opts: {fillLightMode?: string}) => Promise<void>;
              };
            }
          ).ImageCapture;
          if (ImageCaptureCtor) {
            const ic = new ImageCaptureCtor(track);
            if (typeof ic.setOptions === 'function') {
              await ic.setOptions({fillLightMode: enabled ? 'flash' : 'off'});
              return true;
            }
          }
        } catch {
          // Hardware lens does not expose torch (e.g. front camera or ultra-wide secondary lens)
        }
      }
    }
  }

  // 3. Last-resort Android WebView native JavaScript interface (MainActivity CameraManager)
  const webViewHardware = (
    window as unknown as {GeoCamHardware?: {setTorch?: (on: boolean) => boolean}}
  ).GeoCamHardware;
  if (webViewHardware?.setTorch) {
    try {
      return Boolean(webViewHardware.setTorch(enabled));
    } catch {
      // ignore
    }
  }

  return false;
}

/**
 * Applies Open Camera's fast-focus startup strategy:
 * Immediately configures continuous autofocus (AF-C), continuous auto-exposure,
 * and continuous auto-white-balance so the lens stays pre-focused with zero lag.
 */
export async function configureFastContinuousFocus(track: MediaStreamTrack | null): Promise<void> {
  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.setFocusMode) {
    await nativeBridge.setFocusMode({mode: 'continuous'}).catch(() => {});
  }
  if (!track || typeof track.applyConstraints !== 'function') return;

  try {
    const caps = (track.getCapabilities?.() || {}) as ExtendedCapabilities;
    const adv: Record<string, unknown> = {};
    if (caps.focusMode?.includes('continuous')) adv.focusMode = 'continuous';
    if (caps.exposureMode?.includes('continuous')) adv.exposureMode = 'continuous';
    if (caps.whiteBalanceMode?.includes('continuous')) adv.whiteBalanceMode = 'continuous';
    if (Object.keys(adv).length > 0) {
      await track.applyConstraints({
        advanced: [adv as MediaTrackConstraintSet],
      });
    }
  } catch {
    // Graceful no-op on drivers that lock AF internally
  }
}

/**
 * Applies a chosen focus mode (Continuous AF-C, Single-Shot AF-S, Macro, Infinity, or Manual distance).
 */
export async function applyFocusMode(
  track: MediaStreamTrack | null,
  mode: FocusModeOption,
  manualDistance?: number,
): Promise<boolean> {
  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.setFocusMode) {
    await nativeBridge.setFocusMode({mode}).catch(() => {});
  }
  if (!track || typeof track.applyConstraints !== 'function') return Boolean(nativeBridge);

  try {
    const caps = (track.getCapabilities?.() || {}) as ExtendedCapabilities;
    const adv: Record<string, unknown> = {};

    if (mode === 'continuous' && caps.focusMode?.includes('continuous')) {
      adv.focusMode = 'continuous';
    } else if (mode === 'single-shot' && caps.focusMode?.includes('single-shot')) {
      adv.focusMode = 'single-shot';
    } else if (mode === 'macro' && caps.focusMode?.includes('manual') && caps.focusDistance) {
      adv.focusMode = 'manual';
      adv.focusDistance = caps.focusDistance.min;
    } else if (mode === 'infinity' && caps.focusMode?.includes('manual') && caps.focusDistance) {
      adv.focusMode = 'manual';
      adv.focusDistance = caps.focusDistance.max;
    } else if (
      mode === 'manual' &&
      caps.focusMode?.includes('manual') &&
      caps.focusDistance &&
      typeof manualDistance === 'number'
    ) {
      adv.focusMode = 'manual';
      adv.focusDistance = Math.min(
        caps.focusDistance.max,
        Math.max(caps.focusDistance.min, manualDistance),
      );
    }

    if (Object.keys(adv).length === 0) return false;
    await track.applyConstraints({
      advanced: [adv as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Open Camera style Tap-to-Focus & Metering Point (AE/AF Point of Interest):
 * Sends normalized [0..1, 0..1] focus coordinates to hardware and locks cleanly.
 */
export async function triggerTapToFocus(
  track: MediaStreamTrack | null,
  normX: number,
  normY: number,
  lockFocus: boolean,
): Promise<{hardwareApplied: boolean}> {
  const x = Math.min(1, Math.max(0, normX));
  const y = Math.min(1, Math.max(0, normY));

  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.tapToFocus) {
    try {
      const res = await nativeBridge.tapToFocus({x, y});
      if (res?.focused) return {hardwareApplied: true};
    } catch {
      // fall through to Web constraints
    }
  }

  if (!track || typeof track.applyConstraints !== 'function') {
    return {hardwareApplied: false};
  }

  try {
    const caps = (track.getCapabilities?.() || {}) as ExtendedCapabilities;
    const adv: Record<string, unknown> = {};

    // Set Point of Interest for both AF & AE metering
    adv.pointsOfInterest = [{x, y}];
    if (caps.focusMode?.includes('single-shot')) {
      adv.focusMode = 'single-shot';
    } else if (caps.focusMode?.includes('continuous') && !lockFocus) {
      adv.focusMode = 'continuous';
    }
    if (caps.exposureMode?.includes('single-shot')) {
      adv.exposureMode = 'single-shot';
    }

    await track.applyConstraints({
      advanced: [adv as MediaTrackConstraintSet],
    });
    return {hardwareApplied: true};
  } catch {
    // Fallback: some Android WebViews reject pointsOfInterest + single-shot together; retry AF-S alone
    try {
      const caps = (track.getCapabilities?.() || {}) as ExtendedCapabilities;
      if (caps.focusMode?.includes('single-shot')) {
        await track.applyConstraints({
          advanced: [{focusMode: 'single-shot'} as unknown as MediaTrackConstraintSet],
        });
        return {hardwareApplied: true};
      }
    } catch {
      // ignore
    }
    return {hardwareApplied: false};
  }
}

/**
 * Applies true hardware optical/sensor zoom when supported by the camera driver,
 * returning the remaining digital zoom factor (>= 1 ONLY — never shrinks the image < 1x!).
 */
export async function applyOpticalZoom(
  track: MediaStreamTrack | null,
  desiredZoom: number,
): Promise<{hardwareZoom: number; digitalFallbackZoom: number; usedHardwareWide: boolean}> {
  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.setZoomRatio) {
    try {
      await nativeBridge.setZoomRatio({ratio: desiredZoom});
      return {
        hardwareZoom: desiredZoom,
        digitalFallbackZoom: 1,
        usedHardwareWide: desiredZoom < 1,
      };
    } catch {
      // fall back to MediaTrack zoom
    }
  }

  if (track && typeof track.getCapabilities === 'function') {
    try {
      const caps = track.getCapabilities() as ExtendedCapabilities;
      if (caps.zoom) {
        const minZ = caps.zoom.min ?? 1;
        const maxZ = caps.zoom.max ?? 1;

        // Wide-angle request (< 1x): ONLY apply if sensor truly supports optical < 1x
        if (desiredZoom < 1) {
          if (minZ <= desiredZoom + 0.25) {
            const clampedWide = Math.max(minZ, desiredZoom);
            await track.applyConstraints({
              advanced: [{zoom: clampedWide} as unknown as MediaTrackConstraintSet],
            });
            return {
              hardwareZoom: clampedWide,
              digitalFallbackZoom: 1,
              usedHardwareWide: true,
            };
          }
          // Sensor cannot optically zoom out < 1x; reset hardware zoom to 1x and NEVER shrink CSS
          await track.applyConstraints({
            advanced: [{zoom: Math.max(minZ, 1)} as unknown as MediaTrackConstraintSet],
          });
          return {hardwareZoom: 1, digitalFallbackZoom: 1, usedHardwareWide: false};
        }

        // Standard / Tele zoom (>= 1x): combine hardware optical zoom + clean >=1x digital crop
        const clamped = Math.min(maxZ, Math.max(minZ, desiredZoom));
        await track.applyConstraints({
          advanced: [{zoom: clamped} as unknown as MediaTrackConstraintSet],
        });
        const remainingDigital = desiredZoom > clamped ? desiredZoom / clamped : 1;
        return {
          hardwareZoom: clamped,
          digitalFallbackZoom: Math.max(1, remainingDigital),
          usedHardwareWide: false,
        };
      }
    } catch {
      // ignore driver error
    }
  }

  // Fallback when track has no hardware zoom capability:
  // For >= 1x, use clean digital crop zoom (2x / 4x). For < 1x, NEVER shrink below 1.0!
  return {
    hardwareZoom: 1,
    digitalFallbackZoom: desiredZoom >= 1 ? desiredZoom : 1,
    usedHardwareWide: false,
  };
}

/**
 * Applies hardware Exposure Compensation (EV) when supported by the camera sensor.
 */
export async function applyExposureCompensation(
  track: MediaStreamTrack | null,
  evValue: number,
): Promise<boolean> {
  const nativeBridge = getNativeCameraPlugin();
  if (nativeBridge?.setExposureCompensation) {
    await nativeBridge.setExposureCompensation({ev: evValue}).catch(() => {});
  }
  if (!track || typeof track.getCapabilities !== 'function') return Boolean(nativeBridge);

  try {
    const caps = track.getCapabilities() as ExtendedCapabilities;
    if (!caps.exposureCompensation) return false;
    const clamped = Math.min(
      caps.exposureCompensation.max,
      Math.max(caps.exposureCompensation.min, evValue),
    );
    await track.applyConstraints({
      advanced: [{exposureCompensation: clamped} as unknown as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Fast, high-sharpness still frame acquisition:
 * Uses ImageCapture.grabFrame() when available for zero-latency hardware sharpness
 * (avoiding slow AF re-scan), with instant HTMLVideoElement fallback.
 */
export async function grabZeroLagFrame(
  track: MediaStreamTrack | null,
  videoEl: HTMLVideoElement | null,
): Promise<ImageBitmap | HTMLVideoElement | null> {
  const ImageCaptureCtor = (
    window as unknown as {
      ImageCapture?: new (t: MediaStreamTrack) => {grabFrame: () => Promise<ImageBitmap>};
    }
  ).ImageCapture;

  if (track && ImageCaptureCtor) {
    try {
      const ic = new ImageCaptureCtor(track);
      const bitmap = await ic.grabFrame();
      if (bitmap && bitmap.width > 0) return bitmap;
    } catch {
      // Fallback directly to live video frame (zero delay)
    }
  }
  if (videoEl && videoEl.videoWidth > 0) return videoEl;
  return null;
}
