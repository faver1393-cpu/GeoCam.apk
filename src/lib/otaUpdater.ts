export const CURRENT_APP_VERSION = '2.6.9';
export const CURRENT_BUILD_ID = '20270101.06';
export const DEFAULT_VERCEL_OTA_URL = 'https://geocam-android-studio.vercel.app';
export const VERCEL_PROJECT_SLUG = 'geocam-android-studio';
export const PUBLIC_APK_DOWNLOAD_URL =
  'https://github.com/faver1393-cpu/GeoCam.apk/releases/latest/download/GeoCam.apk';

export const CURRENT_RELEASE_NOTES =
  'Álbum de Fotos 100% nativo en GeoCam (cero errores de conexión con Excel externo): carga tus tiendas con plantilla Excel sencilla, creación manual o base Costa Sur, acceso directo por correo asignado con PIN opcional por tienda, marcas Popsy, Juan Valdez y Cookie Jaar con ranuras editables, respaldo a Google Drive y nuevo panel unificado de Equipo junto a Checklists y Mapa.';

export const CURRENT_RELEASE_CHANGES: string[] = [
  'Se corrigió definitivamente el error "Failed to fetch": el Álbum de Fotos ahora funciona 100% dentro de GeoCam con sincronización en la nube y respaldo directo en Google Drive.',
  'Se agregó: carga masiva de tiendas (15+ puntos por líder) mediante plantilla Excel descargable (.xlsx/.csv), creación manual de puntos de venta o carga rápida de la base Costa Sur.',
  'Se agregó: acceso privado por correo de Google asignado a cada tienda con PIN opcional que el líder puede activar, cambiar o quitar; cada encargado solo ve sus propios puntos.',
  'Se agregó: soporte para Popsy, Juan Valdez y Cookie Jaar con ranuras de fotos editables por el administrador y exportación a PowerPoint (.pptx), ZIP y Google Drive.',
  'Se mejoró: sección Equipo renovada junto a Checklists, Mapa y Álbum de Fotos mostrando al líder del equipo con su correo, integrantes y sus puntos asignados en un solo lugar.',
];

const OTA_URL_STORAGE_KEY = 'geocam_ota_vercel_url_v1';
const OTA_LAST_CHECK_KEY = 'geocam_ota_last_check_v1';
const OTA_LAST_SEEN_VERSION_KEY = 'geocam_last_seen_version_v1';

export interface OtaManifest {
  app?: string;
  version: string;
  build: string;
  channel?: string;
  releasedAt?: string;
  vercelUrl?: string;
  mandatory?: boolean;
  notes?: string;
  changes?: string[];
}

export interface OtaCheckResult {
  status: 'update_available' | 'up_to_date' | 'offline' | 'error';
  checkedAtIso: string;
  otaUrl: string;
  currentVersion: string;
  currentBuild: string;
  remote?: OtaManifest;
  hasWaitingSw?: boolean;
  message: string;
}

export function normalizeOtaUrl(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_VERCEL_OTA_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getOtaBaseUrl(): string {
  try {
    const stored = localStorage.getItem(OTA_URL_STORAGE_KEY);
    if (stored && stored.trim()) return normalizeOtaUrl(stored);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_VERCEL_OTA_URL;
}

/**
 * Always resolves to the public Vercel production URL (never localhost or an Android WebView origin)
 * for team invitation links, verification links, and APK distribution.
 */
export function getPublicAppUrl(): string {
  return normalizeOtaUrl(getOtaBaseUrl());
}

/**
 * Direct HTTPS download URL for the hosted Android APK on GitHub Releases (supports APKs up to 2 GB).
 */
export function getPublicApkDownloadUrl(): string {
  return PUBLIC_APK_DOWNLOAD_URL;
}

export function setOtaBaseUrl(url: string): string {
  const normalized = normalizeOtaUrl(url);
  try {
    localStorage.setItem(OTA_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function resetOtaBaseUrl(): string {
  try {
    localStorage.removeItem(OTA_URL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_VERCEL_OTA_URL;
}

export function getLastOtaCheckIso(): string {
  try {
    return localStorage.getItem(OTA_LAST_CHECK_KEY) || '';
  } catch {
    return '';
  }
}

/**
 * Checks if this device upgraded from a previous GeoCam version so we can show
 * the brief "Qué cambió en esta versión" summary once after updating.
 * Returns the previous version string if upgraded, or null for fresh installs / same version.
 */
export function detectJustUpdatedFromVersion(): string | null {
  try {
    const prev = localStorage.getItem(OTA_LAST_SEEN_VERSION_KEY);
    if (!prev) {
      localStorage.setItem(OTA_LAST_SEEN_VERSION_KEY, CURRENT_APP_VERSION);
      return null;
    }
    if (prev !== CURRENT_APP_VERSION) {
      return prev;
    }
    return null;
  } catch {
    return null;
  }
}

export function markCurrentVersionSeen(): void {
  try {
    localStorage.setItem(OTA_LAST_SEEN_VERSION_KEY, CURRENT_APP_VERSION);
  } catch {
    // ignore storage errors
  }
}

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {Capacitor?: {isNativePlatform?: () => boolean}}).Capacitor;
  if (typeof cap?.isNativePlatform === 'function') {
    try {
      return cap.isNativePlatform();
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Returns true ONLY when running inside the AI Studio development/preview
 * platform or localhost, and ALWAYS false inside the compiled Android APK
 * (Capacitor) or public Vercel deployment. Used to keep developer build guides
 * and Capacitor commands completely hidden from end-user APK installs.
 */
export function isStudioBuildHost(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeCapacitorApp()) return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    host.includes('aistudio')
  );
}

function compareSemver(remote: string, local: string): number {
  const r = remote.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const l = local.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(r.length, l.length);
  for (let i = 0; i < maxLen; i++) {
    const rv = r[i] ?? 0;
    const lv = l[i] ?? 0;
    if (rv > lv) return 1;
    if (rv < lv) return -1;
  }
  return 0;
}

async function fetchManifestFrom(baseUrl: string): Promise<OtaManifest> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${baseUrl}/version.json?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {Accept: 'application/json'},
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as Partial<OtaManifest>;
    if (!data || typeof data.version !== 'string') {
      throw new Error('Manifiesto OTA inválido');
    }
    return {
      app: data.app || 'GeoCam',
      version: data.version,
      build: String(data.build || data.version),
      channel: data.channel || 'production',
      releasedAt: data.releasedAt,
      vercelUrl: data.vercelUrl || baseUrl,
      mandatory: data.mandatory !== false,
      notes: data.notes,
      changes: Array.isArray(data.changes)
        ? data.changes.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        : undefined,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function checkForOtaUpdate(customUrl?: string): Promise<OtaCheckResult> {
  const checkedAtIso = new Date().toISOString();
  const otaUrl = normalizeOtaUrl(customUrl || getOtaBaseUrl());

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'offline',
      checkedAtIso,
      otaUrl,
      currentVersion: CURRENT_APP_VERSION,
      currentBuild: CURRENT_BUILD_ID,
      message: 'Sin conexión a internet. Se verificará automáticamente al reconectar.',
    };
  }

  let hasWaitingSw = false;
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update().catch(() => {});
        hasWaitingSw = Boolean(reg.waiting);
      }
    }
  } catch {
    // non-blocking
  }

  try {
    let remote: OtaManifest;
    try {
      remote = await fetchManifestFrom(otaUrl);
    } catch {
      // Fallback to same-origin /version.json if remote CORS hasn't been deployed to Vercel yet
      if (typeof window !== 'undefined' && window.location.origin !== otaUrl) {
        remote = await fetchManifestFrom(window.location.origin);
      } else {
        throw new Error('No se pudo conectar con Vercel');
      }
    }

    try {
      localStorage.setItem(OTA_LAST_CHECK_KEY, checkedAtIso);
    } catch {
      // ignore
    }

    const semverDiff = compareSemver(remote.version, CURRENT_APP_VERSION);
    const buildChanged =
      Boolean(remote.build) &&
      remote.build !== CURRENT_BUILD_ID &&
      remote.build > CURRENT_BUILD_ID;

    if (semverDiff > 0 || buildChanged || hasWaitingSw) {
      return {
        status: 'update_available',
        checkedAtIso,
        otaUrl,
        currentVersion: CURRENT_APP_VERSION,
        currentBuild: CURRENT_BUILD_ID,
        remote,
        hasWaitingSw,
        message: `Nueva versión OTA disponible en Vercel: v${remote.version} (build ${remote.build}).`,
      };
    }

    return {
      status: 'up_to_date',
      checkedAtIso,
      otaUrl,
      currentVersion: CURRENT_APP_VERSION,
      currentBuild: CURRENT_BUILD_ID,
      remote,
      hasWaitingSw: false,
      message: `GeoCam está al día (v${CURRENT_APP_VERSION} · build ${CURRENT_BUILD_ID}).`,
    };
  } catch (err) {
    return {
      status: 'error',
      checkedAtIso,
      otaUrl,
      currentVersion: CURRENT_APP_VERSION,
      currentBuild: CURRENT_BUILD_ID,
      hasWaitingSw,
      message:
        err instanceof Error
          ? `Aún no se detecta /version.json en Vercel (${err.message}). Sube este build a Vercel para activar OTA.`
          : 'No se pudo consultar el servidor OTA de Vercel.',
    };
  }
}

export async function applyOtaUpdate(targetUrl?: string): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if (reg.waiting) {
          reg.waiting.postMessage({type: 'SKIP_WAITING'});
        }
        await reg.update().catch(() => {});
      }
    }
  } catch {
    // ignore SW errors
  }

  try {
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.map((name) => caches.delete(name)));
    }
  } catch {
    // ignore cache clear errors
  }

  if (typeof window !== 'undefined') {
    const otaUrl = normalizeOtaUrl(targetUrl || getOtaBaseUrl());
    const runningOnVercel = window.location.origin === otaUrl;
    const isCapacitorLocal =
      window.location.protocol === 'capacitor:' ||
      (isNativeCapacitorApp() && window.location.hostname === 'localhost');

    if (isCapacitorLocal && otaUrl.startsWith('https://')) {
      window.location.replace(`${otaUrl}/?ota=${Date.now()}`);
      return;
    }

    if (runningOnVercel) {
      const url = new URL(window.location.href);
      url.searchParams.set('ota', String(Date.now()));
      window.location.replace(url.toString());
      return;
    }

    window.location.reload();
  }
}
