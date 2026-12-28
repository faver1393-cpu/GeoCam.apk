import type {FieldCapture} from '../types/geocam';
import {getLocalMedia} from './offlineDb';

interface GeoCamNativeHardwareBridge {
  setTorch?: (enabled: boolean) => boolean;
  savePhotoToGallery?: (base64Data: string, fileName: string, mimeType: string) => boolean;
  sharePhotos?: (jsonFiles: string, text: string) => boolean;
}

function getGeoCamHardware(): GeoCamNativeHardwareBridge | null {
  const hw = (window as unknown as {GeoCamHardware?: GeoCamNativeHardwareBridge}).GeoCamHardware;
  return hw || null;
}

export function hasNativeAndroidMediaBridge(): boolean {
  return Boolean(getGeoCamHardware()?.savePhotoToGallery);
}

export function blobToBase64Payload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob | null> {
  if (!dataUrl) return null;
  try {
    const res = await fetch(dataUrl);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/**
 * Resolves the highest-resolution Blob available for a capture (local IndexedDB full-res first,
 * falling back cleanly to thumbnailDataUrl if local media was cleared).
 */
export async function resolveCaptureBlob(
  capture: FieldCapture,
): Promise<{blob: Blob; mimeType: string; fileName: string} | null> {
  try {
    const local = await getLocalMedia(capture.id);
    if (local?.stampedBlob && local.stampedBlob.size > 0) {
      return {
        blob: local.stampedBlob,
        mimeType: local.mimeType || (capture.mediaType === 'video' ? 'video/webm' : 'image/jpeg'),
        fileName:
          capture.fileName ||
          `GeoCam_${capture.photoCode}.${capture.mediaType === 'video' ? 'webm' : 'jpg'}`,
      };
    }
  } catch {
    // fallback to thumbnail
  }

  if (capture.thumbnailDataUrl) {
    const fallbackBlob = await dataUrlToBlob(capture.thumbnailDataUrl);
    if (fallbackBlob && fallbackBlob.size > 0) {
      return {
        blob: fallbackBlob,
        mimeType: 'image/jpeg',
        fileName: capture.fileName?.replace(/\.\w+$/, '.jpg') || `GeoCam_${capture.photoCode}.jpg`,
      };
    }
  }

  return null;
}

/**
 * Saves a photo/video into the real Android phone Gallery folder (`Pictures/GeoCam`) via the
 * native MediaStore bridge so Gmail, Google Meet, WhatsApp, and the system Gallery immediately
 * see it when attaching files. Optionally falls back to browser download when explicitly requested.
 */
export async function savePhotoToDeviceGallery(
  blob: Blob,
  fileName: string,
  mimeType = 'image/jpeg',
  options?: {allowBrowserDownloadFallback?: boolean},
): Promise<{savedToAndroidFolder: boolean; downloaded: boolean}> {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || `GeoCam_${Date.now()}.jpg`;
  const hw = getGeoCamHardware();

  // 1. Native Android APK MediaStore (creates & indexes Pictures/GeoCam/)
  if (hw?.savePhotoToGallery && mimeType.startsWith('image/')) {
    try {
      const b64 = await blobToBase64Payload(blob);
      const ok = Boolean(hw.savePhotoToGallery(b64, safeName, mimeType));
      if (ok) {
        return {savedToAndroidFolder: true, downloaded: false};
      }
    } catch {
      // fall through
    }
  }

  // 2. Explicit browser/PWA download to Descargas/Downloads folder
  if (options?.allowBrowserDownloadFallback) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      return {savedToAndroidFolder: false, downloaded: true};
    } catch {
      return {savedToAndroidFolder: false, downloaded: false};
    }
  }

  return {savedToAndroidFolder: false, downloaded: false};
}

/**
 * Shares 1 or MULTIPLE captured photos natively via the Android Share Sheet (WhatsApp, Gmail,
 * Google Meet, Telegram, Drive, etc.) using:
 *   1) Native Android Intent.createChooser (ACTION_SEND / ACTION_SEND_MULTIPLE) when inside APK
 *   2) Web Share API Level 2 (navigator.share({ files })) in Android Chrome / PWA
 *   3) Graceful local download + clipboard summary fallback on desktop browsers.
 */
export async function shareCapturesNatively(
  capturesToShare: FieldCapture[],
  onNotify?: (msg: string) => void,
): Promise<boolean> {
  if (capturesToShare.length === 0) return false;

  const resolvedItems: Array<{
    capture: FieldCapture;
    blob: Blob;
    mimeType: string;
    fileName: string;
  }> = [];

  for (const cap of capturesToShare) {
    const resolved = await resolveCaptureBlob(cap);
    if (resolved) {
      resolvedItems.push({capture: cap, ...resolved});
    }
  }

  if (resolvedItems.length === 0) {
    onNotify?.('No se encontraron los archivos de imagen para compartir.');
    return false;
  }

  // Tier 1: Native Android Capacitor WebView Share Sheet (clean photo files only, no summary text)
  const hw = getGeoCamHardware();
  if (hw?.sharePhotos) {
    try {
      const payload = await Promise.all(
        resolvedItems.map(async (item) => ({
          fileName: item.fileName,
          mimeType: item.mimeType,
          base64: await blobToBase64Payload(item.blob),
        })),
      );
      const launched = Boolean(hw.sharePhotos(JSON.stringify(payload), ''));
      if (launched) return true;
    } catch {
      // fall through to Web Share API
    }
  }

  // Tier 2: Web Share API Level 2 (clean photo files only, no caption/text summary)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const files = resolvedItems.map(
      (item) => new File([item.blob], item.fileName, {type: item.mimeType}),
    );

    try {
      const canShareFiles =
        typeof navigator.canShare === 'function' ? navigator.canShare({files}) : true;
      if (canShareFiles) {
        await navigator.share({files});
        return true;
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') {
        return false; // User dismissed share sheet cleanly
      }
      // Fall through if WebView blocked file sharing
    }
  }

  // Tier 3: Fallback — save/download locally to phone (clean file only)
  for (const item of resolvedItems) {
    await savePhotoToDeviceGallery(item.blob, item.fileName, item.mimeType, {
      allowBrowserDownloadFallback: true,
    });
  }
  onNotify?.(
    resolvedItems.length === 1
      ? 'Foto guardada en tu dispositivo para adjuntar o compartir.'
      : `${resolvedItems.length} fotos guardadas en tu dispositivo para adjuntar o compartir.`,
  );
  return true;
}
