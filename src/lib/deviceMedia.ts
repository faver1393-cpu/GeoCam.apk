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

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Generates a crisp 1200x900 promotional JPEG card showcasing GeoCam's features
 * so sharing the app via WhatsApp / Android Share Sheet sends a polished visual invite.
 */
export async function renderGeoCamPromoCardBlob(bgImageUrl: string): Promise<Blob | null> {
  try {
    const width = 1200;
    const height = 900;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Fallback dark gradient background
    const baseGrad = ctx.createLinearGradient(0, 0, width, height);
    baseGrad.addColorStop(0, '#040b18');
    baseGrad.addColorStop(0.55, '#071b26');
    baseGrad.addColorStop(1, '#062c2b');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    // Draw generated showcase visual
    const bgImg = await loadImageElement(bgImageUrl);
    if (bgImg) {
      const scale = Math.max(width / bgImg.naturalWidth, height / bgImg.naturalHeight);
      const drawW = bgImg.naturalWidth * scale;
      const drawH = bgImg.naturalHeight * scale;
      const dx = (width - drawW) / 2;
      const dy = (height - drawH) / 2;
      ctx.drawImage(bgImg, dx, dy, drawW, drawH);
    }

    // Left readability scrim so Spanish typography pops cleanly over the dark left area
    const scrim = ctx.createLinearGradient(0, 0, width * 0.72, 0);
    scrim.addColorStop(0, 'rgba(4, 11, 24, 0.92)');
    scrim.addColorStop(0.65, 'rgba(4, 11, 24, 0.72)');
    scrim.addColorStop(1, 'rgba(4, 11, 24, 0)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);

    const padX = 72;

    // Top badge
    drawRoundedRectPath(ctx, padX, 74, 340, 42, 21);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.20)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = '800 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('APP OFICIAL ANDROID · GRATIS', padX + 24, 101);

    // Brand headline
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 84px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('GeoCam', padX, 212);

    // Tagline
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('Cámara GPS Verificada para', padX, 266);
    ctx.fillText('Evidencias y Visitas en Campo', padX, 304);

    // Feature list
    const features = [
      'Fotos con fecha, hora oficial y dirección GPS exacta',
      'Detecta tu punto de venta y lugares cercanos',
      'Tarjeta de visita personal, marca de agua y reportes',
      'Actualizaciones automáticas sin volver a instalar',
    ];

    let y = 392;
    for (const line of features) {
      // Emerald checkmark circle
      ctx.beginPath();
      ctx.arc(padX + 14, y - 8, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(padX + 8, y - 8);
      ctx.lineTo(padX + 12.5, y - 3.5);
      ctx.lineTo(padX + 20.5, y - 12.5);
      ctx.strokeStyle = '#a7f3d0';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 23px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
      ctx.fillText(line, padX + 40, y);
      y += 66;
    }

    // Bottom CTA pill
    drawRoundedRectPath(ctx, padX, 710, 560, 72, 20);
    const ctaGrad = ctx.createLinearGradient(padX, 710, padX + 560, 782);
    ctaGrad.addColorStop(0, '#10b981');
    ctaGrad.addColorStop(1, '#059669');
    ctx.fillStyle = ctaGrad;
    ctx.fill();

    ctx.fillStyle = '#022c22';
    ctx.font = '800 24px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('Descarga el APK en el enlace adjunto  →', padX + 32, 755);

    // Subtle footer caption
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 18px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
    ctx.fillText('Compatible con Android · Funciona con o sin internet', padX, 822);

    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92),
    );
  } catch {
    return null;
  }
}

export function buildGeoCamAppShareMessage(apkUrl: string, webUrl: string): string {
  return (
    `📸 *GeoCam — Cámara GPS Verificada*\n\n` +
    `Captura fotos y evidencias de campo con fecha y hora oficial, ubicación GPS exacta, detección de puntos de venta cercanos, tarjeta de visita corporativa y reportes para tu equipo.\n\n` +
    `📲 *Descarga e instala el APK para Android aquí:*\n${apkUrl}\n\n` +
    `✨ Una vez instalada, la app recibirá automáticamente las últimas actualizaciones sin tener que reinstalar.\n` +
    `🌐 Versión web: ${webUrl}`
  );
}

/**
 * Shares the GeoCam promo image + description + direct APK link using:
 *   1) Native Android Intent.createChooser (GeoCamHardware.sharePhotos) inside the compiled APK
 *   2) Web Share API Level 2 (navigator.share with image file + text) on Chrome/PWA
 *   3) Web Share API text-only fallback
 *   4) Clipboard fallback on desktop browsers
 */
export async function shareAppPromoNatively(
  bgImageUrl: string,
  apkUrl: string,
  webUrl: string,
  onNotify?: (msg: string) => void,
  preRenderedBlob?: Blob | null,
): Promise<boolean> {
  const shareText = buildGeoCamAppShareMessage(apkUrl, webUrl);
  const promoBlob = preRenderedBlob ?? (await renderGeoCamPromoCardBlob(bgImageUrl));

  // Tier 1: Native Android APK Share Chooser (WhatsApp, Telegram, Gmail, SMS, etc.)
  const hw = getGeoCamHardware();
  if (hw?.sharePhotos && promoBlob) {
    try {
      const base64 = await blobToBase64Payload(promoBlob);
      const payload = [
        {
          fileName: 'GeoCam_App_Android.jpg',
          mimeType: 'image/jpeg',
          base64,
        },
      ];
      const launched = Boolean(hw.sharePhotos(JSON.stringify(payload), shareText));
      if (launched) return true;
    } catch {
      // fall through to Web Share API
    }
  }

  // Tier 2: Web Share API Level 2 (image + description + APK link)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    if (promoBlob) {
      try {
        const promoFile = new File([promoBlob], 'GeoCam_App_Android.jpg', {type: 'image/jpeg'});
        const canShareFiles =
          typeof navigator.canShare === 'function' ? navigator.canShare({files: [promoFile]}) : true;
        if (canShareFiles) {
          await navigator.share({
            title: 'Descargar GeoCam — Cámara GPS Verificada',
            text: shareText,
            files: [promoFile],
          });
          return true;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return false;
        // fall through to text share
      }
    }

    try {
      await navigator.share({
        title: 'Descargar GeoCam — Cámara GPS Verificada',
        text: shareText,
      });
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return false;
    }
  }

  // Tier 3: Clipboard fallback on desktop browsers
  try {
    await navigator.clipboard?.writeText(shareText);
    onNotify?.('Mensaje con descripción y enlace del APK copiado al portapapeles.');
  } catch {
    onNotify?.('No se pudo abrir el menú de compartir. Copia el enlace manualmente.');
  }
  return false;
}
