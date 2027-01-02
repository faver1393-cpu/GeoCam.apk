import {
  DEFAULT_WATERMARK_SECTION_ORDER,
  type CameraFilterOption,
  type CameraSettings,
  type PhotoCodePositionOption,
  type TelemetrySnapshot,
  type WatermarkSectionKey,
  type WatermarkTemplate,
} from '../types/geocam';
import {
  formatCompassDirection,
  formatCoordinates,
  formatSpanishDateParts,
  splitStructuredAddress,
} from './telemetry';

export interface RenderWatermarkInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  template: WatermarkTemplate;
  settings: CameraSettings;
  telemetry: TelemetrySnapshot;
  photoCode: string;
  projectName: string;
  authorName: string;
  miniMapImg?: HTMLImageElement | null;
  logoImg?: HTMLImageElement | null;
  avatarImg?: HTMLImageElement | null;
  businessLogoImg?: HTMLImageElement | null;
}

export function getCanvasFilterCss(filter: CameraFilterOption): string {
  switch (filter) {
    case 'vivid':
      return 'saturate(1.38) contrast(1.09) brightness(1.02)';
    case 'warm':
      return 'sepia(0.24) saturate(1.22) brightness(1.04) contrast(1.04)';
    case 'cool':
      return 'hue-rotate(-10deg) saturate(1.12) contrast(1.06) brightness(1.02)';
    case 'sepia':
      return 'sepia(0.88) contrast(1.08) brightness(0.98)';
    case 'bw':
      return 'grayscale(1) contrast(1.22) brightness(1.02)';
    case 'contrast':
      return 'contrast(1.28) saturate(1.06) brightness(1.02)';
    case 'document':
      return 'grayscale(1) contrast(1.48) brightness(1.08)';
    default:
      return 'none';
  }
}

function drawRoundedRect(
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#0F172A').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(15, 23, 42, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0.05, Math.min(1, alpha)).toFixed(2)})`;
}

interface PhotoHarmonySample {
  r: number;
  g: number;
  b: number;
  luminance: number;
}

/**
 * Samples the actual captured photo corner behind the watermark so translucent
 * cards harmonize their tint & alpha with the underlying image without clashing.
 */
function samplePhotoHarmony(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  canvasW: number,
  canvasH: number,
): PhotoHarmonySample {
  const fallback: PhotoHarmonySample = {r: 15, g: 23, b: 42, luminance: 90};
  try {
    const sx = Math.max(0, Math.min(canvasW - 1, Math.floor(x)));
    const sy = Math.max(0, Math.min(canvasH - 1, Math.floor(y)));
    const sw = Math.max(1, Math.min(canvasW - sx, Math.floor(w)));
    const sh = Math.max(1, Math.min(canvasH - sy, Math.floor(h)));
    const imgData = ctx.getImageData(sx, sy, sw, sh).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const stepX = Math.max(1, Math.floor(sw / 8));
    const stepY = Math.max(1, Math.floor(sh / 8));
    for (let py = 0; py < sh; py += stepY) {
      for (let px = 0; px < sw; px += stepX) {
        const idx = (py * sw + px) * 4;
        rSum += imgData[idx];
        gSum += imgData[idx + 1];
        bSum += imgData[idx + 2];
        count++;
      }
    }
    if (!count) return fallback;
    const r = Math.round(rSum / count);
    const g = Math.round(gSum / count);
    const b = Math.round(bSum / count);
    const luminance = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    return {r, g, b, luminance};
  } catch {
    return fallback;
  }
}

function buildHarmonizedCardFill(
  harmony: PhotoHarmonySample,
  isLight: boolean,
  baseAlpha: number,
  adaptiveSync: boolean,
): string {
  // Slightly increase backing on very bright scenes so white text stays crisp without becoming opaque
  const lumBoost = adaptiveSync && !isLight && harmony.luminance > 175 ? 0.12 : 0;
  const alpha = Math.max(0.14, Math.min(0.92, baseAlpha + lumBoost));
  if (!adaptiveSync) {
    return isLight ? `rgba(255, 255, 255, ${alpha.toFixed(2)})` : `rgba(10, 15, 28, ${alpha.toFixed(2)})`;
  }
  if (isLight) {
    // Soft warm/cool frosted tint synchronized with the photo
    const r = Math.round(244 + (harmony.r - 128) * 0.08);
    const g = Math.round(247 + (harmony.g - 128) * 0.08);
    const b = Math.round(250 + (harmony.b - 128) * 0.08);
    return `rgba(${Math.min(255, Math.max(220, r))}, ${Math.min(255, Math.max(225, g))}, ${Math.min(255, Math.max(230, b))}, ${alpha.toFixed(2)})`;
  }
  // Dark glass harmonized with 26% of the photo's ambient corner hue
  const r = Math.round(10 * 0.74 + harmony.r * 0.26);
  const g = Math.round(15 * 0.74 + harmony.g * 0.26);
  const b = Math.round(28 * 0.74 + harmony.b * 0.26);
  return `rgba(${Math.min(72, r)}, ${Math.min(78, g)}, ${Math.min(92, b)}, ${alpha.toFixed(2)})`;
}

function makeAccentFill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  primary: string,
  secondary?: string,
  direction: 'horizontal' | 'vertical' | 'split_horizontal' = 'horizontal',
  alpha = 1,
): string | CanvasGradient {
  const c1 = alpha < 0.99 ? hexToRgba(primary, alpha) : primary;
  const c2 = secondary ? (alpha < 0.99 ? hexToRgba(secondary, alpha) : secondary) : '';
  if (!c2) return c1;
  if (direction === 'vertical') {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
    return g;
  }
  const g = ctx.createLinearGradient(x, y, x + w, y);
  if (direction === 'split_horizontal') {
    g.addColorStop(0, c1);
    g.addColorStop(0.52, c1);
    g.addColorStop(0.521, c2);
    g.addColorStop(1, c2);
  } else {
    g.addColorStop(0, c1);
    g.addColorStop(1, c2);
  }
  return g;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

const PIN_LINE_TOKEN = '__PIN__ ';

/**
 * Draws a crisp Lucide-style vector MapPin (teardrop outline + inner circle) in the
 * active brand/template color, matching LiveWatermarkHud instead of the system pushpin emoji.
 */
function drawVectorMapPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  const cx = x + size * 0.5;
  const r = size * 0.34;
  const cy = y + r + size * 0.1;
  const tipY = y + size * 0.96;

  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.8, size * 0.125);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const startAngle = Math.PI * 0.82;
  const endAngle = Math.PI * 2.18;
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle, endAngle, false);
  ctx.quadraticCurveTo(cx + r * 0.72, cy + r * 1.18, cx, tipY);
  ctx.quadraticCurveTo(
    cx - r * 0.72,
    cy + r * 1.18,
    cx + r * Math.cos(startAngle),
    cy + r * Math.sin(startAngle),
  );
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a crisp vector Security Shield with inner checkmark in the active brand/accent color
 * (matching the live Lucide ShieldCheck icon on saved photos).
 */
function drawVectorShieldCheck(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  const cx = x + size * 0.5;
  const topY = y + size * 0.08;
  const shoulderY = y + size * 0.22;
  const midY = y + size * 0.56;
  const bottomY = y + size * 0.94;
  const leftX = x + size * 0.14;
  const rightX = x + size * 0.86;

  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(rightX, shoulderY);
  ctx.lineTo(rightX, midY);
  ctx.bezierCurveTo(rightX, y + size * 0.78, cx + size * 0.18, y + size * 0.89, cx, bottomY);
  ctx.bezierCurveTo(cx - size * 0.18, y + size * 0.89, leftX, y + size * 0.78, leftX, midY);
  ctx.lineTo(leftX, shoulderY);
  ctx.closePath();

  ctx.fillStyle = hexToRgba(color, 0.24);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.8, size * 0.115);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x + size * 0.33, y + size * 0.52);
  ctx.lineTo(x + size * 0.45, y + size * 0.64);
  ctx.lineTo(x + size * 0.68, y + size * 0.38);
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a crisp Lucide-style telephone handset outline icon for the business card footer.
 */
function drawVectorPhoneIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(22, 16.92);
  ctx.lineTo(22, 19.92);
  ctx.bezierCurveTo(22, 21.02, 21.1, 21.94, 19.99, 21.92);
  ctx.bezierCurveTo(16.77, 21.57, 13.68, 20.47, 10.97, 18.7);
  ctx.bezierCurveTo(8.46, 17.1, 6.33, 14.97, 4.73, 12.46);
  ctx.bezierCurveTo(2.96, 9.74, 1.86, 6.64, 1.52, 3.4);
  ctx.bezierCurveTo(1.5, 2.3, 2.41, 1.4, 3.51, 1.4);
  ctx.lineTo(6.51, 1.4);
  ctx.bezierCurveTo(7.49, 1.4, 8.33, 2.11, 8.48, 3.08);
  ctx.bezierCurveTo(8.61, 4.04, 8.85, 4.98, 9.19, 5.89);
  ctx.bezierCurveTo(9.46, 6.62, 9.29, 7.45, 8.74, 8.0);
  ctx.lineTo(7.47, 9.27);
  ctx.bezierCurveTo(8.89, 11.77, 10.96, 13.84, 13.46, 15.26);
  ctx.lineTo(14.73, 13.99);
  ctx.bezierCurveTo(15.28, 13.44, 16.11, 13.27, 16.84, 13.54);
  ctx.bezierCurveTo(17.75, 13.88, 18.69, 14.12, 19.65, 14.25);
  ctx.bezierCurveTo(20.63, 14.4, 21.35, 15.25, 21.35, 16.25);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws a crisp Lucide-style envelope outline icon for the business card footer.
 */
function drawVectorMailIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  const s = size / 24;
  ctx.scale(s, s);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Rounded envelope outer rectangle
  drawRoundedRect(ctx, 2, 4, 20, 16, 2.5);
  ctx.stroke();

  // Inner envelope flap V
  ctx.beginPath();
  ctx.moveTo(2.5, 6.5);
  ctx.lineTo(12, 13);
  ctx.lineTo(21.5, 6.5);
  ctx.stroke();
  ctx.restore();
}

function drawMiniMapBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  unit: number,
  miniMapImg: HTMLImageElement | null | undefined,
  cityLabel: string,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, 18 * unit);
  ctx.clip();
  if (miniMapImg) {
    ctx.drawImage(miniMapImg, x, y, size, size);
  } else {
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = Math.max(1.5, 2 * unit);
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(x + (size / 5) * i, y);
      ctx.lineTo(x + (size / 5) * i, y + size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y + (size / 5) * i);
      ctx.lineTo(x + size, y + (size / 5) * i);
      ctx.stroke();
    }
    // Pin marker
    ctx.fillStyle = '#2563EB';
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size * 0.44, 15 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size * 0.44, 6 * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  if (cityLabel) {
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(x, y + size - 34 * unit, size, 34 * unit);
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${Math.round(18 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(cityLabel.slice(0, 14), x + size / 2, y + size - 11 * unit);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = Math.max(2, 3.5 * unit);
  drawRoundedRect(ctx, x, y, size, size, 18 * unit);
  ctx.stroke();
}

/**
 * Renders all 14 customizable GeoCam / Timemark watermark templates directly onto HTML5 Canvas
 * for both high-res still photos AND live 30fps watermarked video.
 */
export function drawWatermarkOverlay(input: RenderWatermarkInput): void {
  const {
    ctx,
    width,
    height,
    template,
    settings,
    telemetry,
    photoCode,
    projectName,
    authorName,
    miniMapImg,
    logoImg,
    avatarImg,
    businessLogoImg,
  } = input;

  if (template.id === 'none') {
    if (settings.showGeoCamLogo) drawCornerGeoCamBadge(ctx, width, height);
    return;
  }

  const opacity = Math.max(0.28, Math.min(1, template.opacity ?? 0.74));
  const compactScale = template.compactScale || 'sm';
  const compactMult = compactScale === 'xs' ? 0.74 : compactScale === 'sm' ? 0.86 : 1;
  const adaptiveSync = template.adaptiveSync !== false;
  const isTranslucent = template.bgStyle === 'translucent';
  const isTransparent = template.bgStyle === 'transparent';

  const fontScaleMult =
    (template.fontScale === 'sm' ? 0.88 : template.fontScale === 'lg' ? 1.12 : 1) * compactMult;
  const unit = (Math.min(width, height) / 1000) * fontScaleMult;
  const rawUnit = (Math.min(width, height) / 1000) * (compactScale === 'xs' ? 0.82 : compactScale === 'sm' ? 0.92 : 1);
  const pad = Math.round(28 * rawUnit);
  const dateObj = new Date(telemetry.networkTimeIso || telemetry.deviceTimeIso || Date.now());
  const {timeStr, dateStr, dayShort} = formatSpanishDateParts(dateObj, template.timeFormat24h);
  const hasBizContact = Boolean(
    (template.businessCard.showPhone !== false && template.businessCard.phone?.trim()) ||
      (template.businessCard.showEmail !== false && template.businessCard.email?.trim()),
  );
  const businessFooterH = template.businessCard.enabled
    ? Math.round((hasBizContact ? 118 : 102) * rawUnit)
    : 0;
  const bottomLimit = height - businessFooterH;
  const isTop = template.position === 'top_left' || template.position === 'top_right';
  const isRight = template.position === 'bottom_right' || template.position === 'top_right';

  ctx.save();

  // 1. Contrast scrim behind stamp area (gentle translucent gradient for scrim & open brand overlays)
  const isBrandPreset =
    template.id === 'juan_valdez' ||
    template.id === 'popsy' ||
    template.id === 'popsy_cookie_jaar';

  const isCardPreset =
    template.id === 'work_record' ||
    template.id === 'work_report' ||
    template.id === 'pro_telemetry' ||
    template.id === 'security_patrol' ||
    template.id === 'maintenance' ||
    template.bgStyle === 'translucent' ||
    template.bgStyle === 'dark_card' ||
    template.bgStyle === 'light_card';

  if ((template.bgStyle === 'scrim' || isBrandPreset) && !isCardPreset) {
    const scrimH = Math.round((isBrandPreset ? 410 : 370) * rawUnit);
    const maxScrimA = isBrandPreset
      ? Math.min(0.68, Math.max(0.38, opacity * 0.85))
      : Math.min(0.84, opacity * 0.92);
    if (isTop) {
      const grad = ctx.createLinearGradient(0, 0, 0, scrimH);
      grad.addColorStop(0, `rgba(9, 13, 22, ${maxScrimA.toFixed(2)})`);
      grad.addColorStop(0.55, `rgba(9, 13, 22, ${(maxScrimA * 0.42).toFixed(2)})`);
      grad.addColorStop(1, 'rgba(9, 13, 22, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, scrimH);
    } else {
      const grad = ctx.createLinearGradient(0, bottomLimit - scrimH, 0, bottomLimit);
      grad.addColorStop(0, 'rgba(9, 13, 22, 0)');
      grad.addColorStop(0.42, `rgba(9, 13, 22, ${(maxScrimA * 0.45).toFixed(2)})`);
      grad.addColorStop(1, `rgba(9, 13, 22, ${maxScrimA.toFixed(2)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, bottomLimit - scrimH, width, scrimH);
    }
  }

  // 2. Build universal detail lines + active custom key-value fields
  const activeCustomFields = (template.customFields || []).filter(
    (f) => f.enabled && (f.label.trim() || f.value.trim()),
  );

  const detailLines: string[] = [];
  if (template.showLocation && (telemetry.detectedPlaceName || telemetry.address)) {
    if (telemetry.detectedPlaceName) {
      detailLines.push(`${PIN_LINE_TOKEN}${telemetry.detectedPlaceName}`);
    }
    if (telemetry.address) {
      const {zoneLine, streetLine} = splitStructuredAddress(
        telemetry.address,
        telemetry.city,
        telemetry.state,
        telemetry.streetAddress,
      );
      if (zoneLine) detailLines.push(zoneLine);
      detailLines.push(streetLine || telemetry.address);
    }
    const codeParts = [
      telemetry.postalCode ? `CP: ${telemetry.postalCode}` : '',
      telemetry.plusCode ? `Plus: ${telemetry.plusCode}` : '',
    ].filter(Boolean);
    if (codeParts.length > 0) {
      detailLines.push(codeParts.join(' · '));
    }
  }
  if (template.showCompany && template.companyName) {
    detailLines.push(template.companyName);
  }
  if (template.showPersonName && (template.personName || authorName)) {
    detailLines.push(`Operador: ${template.personName || authorName}`);
  }
  if (template.showCoordinates) {
    detailLines.push(formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat));
  }
  const sensorPartsNoWeather: string[] = [];
  if (template.showAltitude && telemetry.altitudeM !== null) {
    sensorPartsNoWeather.push(`Altitud: ${Math.round(telemetry.altitudeM)} m`);
  }
  if (template.showCompass) {
    sensorPartsNoWeather.push(`Brújula: ${formatCompassDirection(telemetry.azimuthDeg)}`);
  }
  const sensorParts: string[] = [...sensorPartsNoWeather];
  if (template.showWeather && telemetry.weather) {
    sensorParts.push(telemetry.weather);
  }
  if (sensorPartsNoWeather.length > 0) {
    detailLines.push(sensorPartsNoWeather.join('  ·  '));
  }
  if (template.showTags && template.tags.length > 0) {
    detailLines.push(`Etiquetas: ${template.tags.join(' · ')}`);
  }
  if (template.showNote && template.noteText.trim()) {
    detailLines.push(`Nota: ${template.noteText.trim()}`);
  }
  if (template.showWeather) {
    detailLines.push(`☀ ${telemetry.weather || 'Clima GPS activo'}`);
  }

  const photoCodePos: PhotoCodePositionOption =
    template.photoCodePosition || (settings.photoCodeLateral === false ? 'bottom' : 'right');
  const isLateralCode = template.showPhotoCode && Boolean(photoCode) && photoCodePos !== 'bottom';
  const leftEdgePad = pad + (isLateralCode && photoCodePos === 'left' ? Math.round(40 * rawUnit) : 0);
  const rightEdgeReserve = isLateralCode && photoCodePos === 'right' ? Math.round(44 * rawUnit) : 0;

  const miniMapSize = template.showMiniMap ? Math.round(175 * rawUnit) : 0;
  const reserveRightMap = template.showMiniMap && !isRight ? miniMapSize + 20 * rawUnit : 0;
  const maxWidthTarget = compactScale === 'xs' ? 490 : compactScale === 'sm' ? 580 : 690;
  const maxBlockW = Math.min(
    width - leftEdgePad - pad - rightEdgeReserve - reserveRightMap,
    Math.round(maxWidthTarget * rawUnit),
  );

  const bodyFontSize = Math.round(26 * unit);
  const lineH = Math.round(35 * unit);
  ctx.font = `500 ${bodyFontSize}px "DM Sans", sans-serif`;

  const wrappedDetails: string[] = [];
  for (const rawLine of detailLines) {
    wrappedDetails.push(...wrapTextLines(ctx, rawLine, maxBlockW - 28 * rawUnit, 2));
  }

  // Optional Mini-Map placement (Screenshot 1: right side next to stamp when bottom/top-left; or opposite corner)
  if (template.showMiniMap) {
    const mx = isRight ? leftEdgePad : width - pad - rightEdgeReserve - miniMapSize;
    const my = isTop ? pad : bottomLimit - pad - miniMapSize;
    drawMiniMapBox(ctx, mx, my, miniMapSize, rawUnit, miniMapImg, telemetry.city || 'GPS');
  }

  // Compute block origin (supports bottom_left, bottom_right, top_left, top_right)
  const blockX = isRight
    ? Math.max(leftEdgePad, width - pad - rightEdgeReserve - maxBlockW)
    : leftEdgePad;

  const codeRowH = template.showPhotoCode && !isLateralCode ? Math.round(38 * unit) : 0;
  const stylizedH = template.showStylizedNote && template.stylizedNoteTitle ? Math.round(46 * unit) : 0;
  const secondaryColor = template.secondaryAccentColor || '';

  // --- CORPORATE BRAND OVERLAYS (Juan Valdez / Popsy / Popsy + Cookie Jaar) ---
  // Customizable section order + structured 2-line location (Zone top / Street bottom)
  // + dedicated bottom weather badge + lateral left/right photo code so watermark sits lower!
  if (isBrandPreset) {
    const isSplitBrand = template.id === 'popsy_cookie_jaar';
    const primaryBrandColor =
      template.accentColor || (template.id === 'juan_valdez' ? '#D61F26' : '#C2185B');
    const secondaryBrandColor =
      template.secondaryAccentColor || (isSplitBrand ? '#4DB6AC' : '');
    const fullBrandAvailW =
      width - leftEdgePad - pad - rightEdgeReserve - reserveRightMap;
    const colW = Math.max(Math.round(320 * rawUnit), fullBrandAvailW);
    const brandBlockX = isRight
      ? Math.max(leftEdgePad, width - pad - rightEdgeReserve - colW)
      : leftEdgePad;

    const orderedSections: WatermarkSectionKey[] = (() => {
      const raw = Array.isArray(template.sectionOrder) ? template.sectionOrder : [];
      const list: WatermarkSectionKey[] = [...raw];
      for (const k of DEFAULT_WATERMARK_SECTION_ORDER) {
        if (!list.includes(k)) list.push(k);
      }
      return list;
    })();

    // Promote PDV custom field into the 'place' section
    const pdvField = activeCustomFields.find((f) =>
      /pdv|tienda|helader|punto de venta|local|sede/i.test(f.label),
    );
    const secondaryFields =
      template.showLocation && pdvField
        ? activeCustomFields.filter((f) => f.id !== pdvField.id)
        : activeCustomFields;
    const primaryPlaceLabel =
      (pdvField?.value?.trim() && pdvField.value.trim()) ||
      telemetry.detectedPlaceName ||
      '';

    interface BrandLine {
      text: string;
      size: number;
      lineH: number;
      bold?: boolean;
      mono?: boolean;
      color: string;
    }

    const placeRow: BrandLine | null =
      template.showLocation && primaryPlaceLabel
        ? {
            text: primaryPlaceLabel,
            size: Math.round(27 * unit),
            lineH: Math.round(34 * unit),
            bold: true,
            color: '#FFFFFF',
          }
        : null;

    // 2-line structured location: Zone/City/Department on top, exact Street below
    const {zoneLine, streetLine} = splitStructuredAddress(
      telemetry.address,
      telemetry.city,
      telemetry.state,
      telemetry.streetAddress,
    );
    const locationLines: BrandLine[] = [];
    if (template.showLocation) {
      const fitSingleLine = (
        rawText: string,
        startSize: number,
        minSize: number,
        bold: boolean,
        color: string,
      ) => {
        const clean = rawText.trim().replace(/[\s,]+$/, '');
        if (!clean) return;
        let sz = startSize;
        ctx.font = `${bold ? 700 : 500} ${sz}px "DM Sans", sans-serif`;
        while (sz > minSize && ctx.measureText(clean).width > colW) {
          sz -= 1;
          ctx.font = `${bold ? 700 : 500} ${sz}px "DM Sans", sans-serif`;
        }
        const lines =
          ctx.measureText(clean).width <= colW ? [clean] : wrapTextLines(ctx, clean, colW, 2);
        const lh = Math.round(sz * 1.28);
        for (const l of lines) {
          locationLines.push({
            text: l.replace(/[\s,]+$/, ''),
            size: sz,
            lineH: lh,
            bold,
            color,
          });
        }
      };

      if (zoneLine) {
        fitSingleLine(zoneLine, Math.round(24 * unit), Math.round(16 * unit), true, '#FFFFFF');
      }
      const bottomStreet = streetLine || telemetry.address || 'Obteniendo dirección GPS...';
      fitSingleLine(bottomStreet, Math.round(22 * unit), Math.round(15 * unit), false, '#F1F5F9');
    }

    const postalText = [
      telemetry.postalCode ? `CP: ${telemetry.postalCode}` : '',
      telemetry.plusCode ? `Plus: ${telemetry.plusCode}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const postalLine: BrandLine | null =
      template.showLocation && postalText
        ? {
            text: postalText,
            size: Math.round(19 * unit),
            lineH: Math.round(26 * unit),
            mono: true,
            color: 'rgba(241, 245, 249, 0.9)',
          }
        : null;

    // Translucent frosted strip lines (Empresa + extra toggleable fields, WITHOUT weather)
    const frostedLines: BrandLine[] = [];
    if (template.showCompany && template.companyName) {
      frostedLines.push({
        text: `Empresa: ${template.companyName}`,
        size: Math.round(23 * unit),
        lineH: Math.round(31 * unit),
        bold: true,
        color: '#FFFFFF',
      });
    }
    for (const f of secondaryFields) {
      frostedLines.push({
        text: `${f.label}: ${f.value}`,
        size: Math.round(20 * unit),
        lineH: Math.round(28 * unit),
        color: '#F8FAFC',
      });
    }
    if (template.showPersonName && (template.personName || authorName)) {
      frostedLines.push({
        text: `Responsable: ${template.personName || authorName}`,
        size: Math.round(19 * unit),
        lineH: Math.round(26 * unit),
        color: '#E2E8F0',
      });
    }
    if (template.showCoordinates) {
      frostedLines.push({
        text: formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat),
        size: Math.round(18 * unit),
        lineH: Math.round(25 * unit),
        mono: true,
        color: '#E2E8F0',
      });
    }
    if (sensorPartsNoWeather.length > 0) {
      frostedLines.push({
        text: sensorPartsNoWeather.join('  ·  '),
        size: Math.round(18 * unit),
        lineH: Math.round(25 * unit),
        mono: true,
        color: '#E2E8F0',
      });
    }
    if (template.showTags && template.tags.length > 0) {
      frostedLines.push({
        text: `Etiquetas: ${template.tags.join(' · ')}`,
        size: Math.round(18 * unit),
        lineH: Math.round(25 * unit),
        color: '#E2E8F0',
      });
    }
    if (template.showNote && template.noteText.trim()) {
      frostedLines.push({
        text: `Nota: ${template.noteText.trim()}`,
        size: Math.round(20 * unit),
        lineH: Math.round(28 * unit),
        bold: true,
        color: '#FDE68A',
      });
    }

    const weatherText = telemetry.weather?.trim() || 'Clima GPS activo';
    const weatherPillH = Math.round(34 * unit);
    const frostedPadY = Math.round(9 * rawUnit);
    const frostedPadX = Math.round(14 * rawUnit);

    const getSectionHeight = (key: WatermarkSectionKey): number => {
      switch (key) {
        case 'place':
          return placeRow ? placeRow.lineH + Math.round(4 * unit) : 0;
        case 'time':
          return template.showTime ? Math.round(80 * unit) : 0;
        case 'location':
          return locationLines.length > 0
            ? locationLines.reduce((acc, r) => acc + r.lineH, 0) + Math.round(5 * unit)
            : 0;
        case 'postal':
          return postalLine ? postalLine.lineH + Math.round(4 * unit) : 0;
        case 'company':
          return frostedLines.length > 0
            ? frostedLines.reduce((acc, r) => acc + r.lineH, 0) +
                frostedPadY * 2 +
                Math.round(8 * unit)
            : 0;
        case 'weather':
          return template.showWeather ? weatherPillH + Math.round(6 * unit) : 0;
        default:
          return 0;
      }
    };

    const sectionsTotalH = orderedSections.reduce((acc, key) => acc + getSectionHeight(key), 0);
    const brandCodeH =
      template.showPhotoCode && !isLateralCode && photoCode ? Math.round(34 * unit) : 0;
    const totalH = stylizedH + sectionsTotalH + brandCodeH;

    // Lower bottom margin (12 * rawUnit) so the watermark rests cleanly near the bottom of the photo
    let by = isTop ? pad : bottomLimit - Math.round(12 * rawUnit) - totalH;

    // Optional ANTES / DESPUÉS or Stylized Ribbon
    if (template.showStylizedNote && template.stylizedNoteTitle) {
      ctx.font = `700 ${Math.round(21 * unit)}px "Plus Jakarta Sans", sans-serif`;
      const rw = Math.min(colW, ctx.measureText(template.stylizedNoteTitle).width + 26 * rawUnit);
      ctx.fillStyle = primaryBrandColor;
      drawRoundedRect(ctx, brandBlockX, by, rw, Math.round(34 * unit), 8 * rawUnit);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(template.stylizedNoteTitle, brandBlockX + 13 * rawUnit, by + Math.round(24 * unit));
      by += stylizedH;
    }

    // Draw all sections strictly in user-configured order
    for (const sectionKey of orderedSections) {
      if (sectionKey === 'place' && placeRow) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = Math.round(8 * rawUnit);
        ctx.shadowOffsetY = Math.round(1.5 * rawUnit);
        const pinSize = Math.round(placeRow.size * 0.96);
        const pinGap = Math.round(8 * rawUnit);
        drawVectorMapPin(
          ctx,
          brandBlockX,
          by + placeRow.lineH * 0.78 - pinSize * 0.86,
          pinSize,
          primaryBrandColor,
        );
        ctx.fillStyle = placeRow.color;
        ctx.font = `700 ${placeRow.size}px "DM Sans", sans-serif`;
        const clippedPlace = wrapTextLines(ctx, placeRow.text, colW - pinSize - pinGap, 1)[0] || '';
        ctx.fillText(clippedPlace, brandBlockX + pinSize + pinGap, by + placeRow.lineH * 0.78);
        ctx.restore();
        by += getSectionHeight('place');
      } else if (sectionKey === 'time' && template.showTime) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
        ctx.shadowBlur = Math.round(9 * rawUnit);
        ctx.shadowOffsetY = Math.round(2 * rawUnit);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `700 ${Math.round(66 * unit)}px "JetBrains Mono", monospace`;
        ctx.fillText(timeStr, brandBlockX, by + Math.round(60 * unit));
        const tw = ctx.measureText(timeStr).width;

        const barX = brandBlockX + tw + Math.round(15 * rawUnit);
        const barY = by + Math.round(9 * unit);
        const barW = Math.max(4, Math.round(6 * rawUnit));
        const barH = Math.round(56 * unit);

        ctx.shadowBlur = Math.round(4 * rawUnit);
        if (isSplitBrand && secondaryBrandColor) {
          const halfH = barH / 2;
          ctx.fillStyle = primaryBrandColor;
          ctx.fillRect(barX, barY, barW, halfH);
          ctx.fillStyle = secondaryBrandColor;
          ctx.fillRect(barX, barY + halfH, barW, halfH);
        } else {
          ctx.fillStyle = makeAccentFill(
            ctx,
            barX,
            barY,
            barW,
            barH,
            primaryBrandColor,
            secondaryBrandColor,
            'vertical',
            1,
          );
          drawRoundedRect(ctx, barX, barY, barW, barH, 3 * rawUnit);
          ctx.fill();
        }

        const dateX = barX + barW + Math.round(13 * rawUnit);
        ctx.shadowBlur = Math.round(8 * rawUnit);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `600 ${Math.round(25 * unit)}px "DM Sans", sans-serif`;
        ctx.fillText(dateStr, dateX, by + Math.round(32 * unit));
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = `500 ${Math.round(22 * unit)}px "DM Sans", sans-serif`;
        ctx.fillText(dayShort, dateX, by + Math.round(61 * unit));
        ctx.restore();
        by += getSectionHeight('time');
      } else if (sectionKey === 'location' && locationLines.length > 0) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
        ctx.shadowBlur = Math.round(8 * rawUnit);
        ctx.shadowOffsetY = Math.round(1.5 * rawUnit);
        for (const row of locationLines) {
          ctx.fillStyle = row.color;
          ctx.font = `${row.bold ? 700 : 500} ${row.size}px "DM Sans", sans-serif`;
          const clipped = wrapTextLines(ctx, row.text, colW, 1)[0] || '';
          ctx.fillText(clipped, brandBlockX, by + row.lineH * 0.78);
          by += row.lineH;
        }
        ctx.restore();
        by += Math.round(5 * unit);
      } else if (sectionKey === 'postal' && postalLine) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = Math.round(7 * rawUnit);
        ctx.shadowOffsetY = Math.round(1.5 * rawUnit);
        ctx.fillStyle = postalLine.color;
        ctx.font = `600 ${postalLine.size}px "JetBrains Mono", monospace`;
        const clipped = wrapTextLines(ctx, postalLine.text, colW, 1)[0] || '';
        ctx.fillText(clipped, brandBlockX, by + postalLine.lineH * 0.78);
        ctx.restore();
        by += getSectionHeight('postal');
      } else if (sectionKey === 'company' && frostedLines.length > 0) {
        let maxTextW = 0;
        for (const row of frostedLines) {
          ctx.font = row.mono
            ? `600 ${row.size}px "JetBrains Mono", monospace`
            : `${row.bold ? 700 : 500} ${row.size}px "DM Sans", sans-serif`;
          maxTextW = Math.max(maxTextW, ctx.measureText(row.text).width);
        }
        const boxW = Math.min(colW, Math.max(Math.round(280 * rawUnit), maxTextW + frostedPadX * 2));
        const boxH = frostedLines.reduce((acc, r) => acc + r.lineH, 0) + frostedPadY * 2;
        const harmony = samplePhotoHarmony(ctx, brandBlockX, by, boxW, boxH, width, height);
        const pillAlpha = isTransparent
          ? Math.max(0.2, opacity * 0.36)
          : Math.min(0.56, Math.max(0.3, opacity * 0.62));

        ctx.save();
        ctx.fillStyle = buildHarmonizedCardFill(harmony, false, pillAlpha, adaptiveSync);
        drawRoundedRect(ctx, brandBlockX, by, boxW, boxH, 10 * rawUnit);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = Math.max(1, 1.2 * rawUnit);
        drawRoundedRect(ctx, brandBlockX, by, boxW, boxH, 10 * rawUnit);
        ctx.stroke();

        let fy = by + frostedPadY;
        for (const row of frostedLines) {
          ctx.fillStyle = row.color;
          ctx.font = row.mono
            ? `600 ${row.size}px "JetBrains Mono", monospace`
            : `${row.bold ? 600 : 500} ${row.size}px "DM Sans", sans-serif`;
          const clipped = wrapTextLines(ctx, row.text, boxW - frostedPadX * 2, 1)[0] || '';
          ctx.fillText(clipped, brandBlockX + frostedPadX, fy + row.lineH * 0.75);
          fy += row.lineH;
        }
        ctx.restore();
        by += boxH + Math.round(8 * unit);
      } else if (sectionKey === 'weather' && template.showWeather) {
        ctx.save();
        const wFontSize = Math.round(19 * unit);
        ctx.font = `600 ${wFontSize}px "JetBrains Mono", monospace`;
        const weatherLabel = `☀ ${weatherText}`;
        const wPadX = Math.round(13 * rawUnit);
        const wBoxW = Math.min(colW, ctx.measureText(weatherLabel).width + wPadX * 2);
        const harmony = samplePhotoHarmony(ctx, brandBlockX, by, wBoxW, weatherPillH, width, height);
        const wAlpha = isTransparent
          ? Math.max(0.18, opacity * 0.32)
          : Math.min(0.5, Math.max(0.28, opacity * 0.56));
        ctx.fillStyle = buildHarmonizedCardFill(harmony, false, wAlpha, adaptiveSync);
        drawRoundedRect(ctx, brandBlockX, by, wBoxW, weatherPillH, 8 * rawUnit);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = Math.max(1, 1.1 * rawUnit);
        drawRoundedRect(ctx, brandBlockX, by, wBoxW, weatherPillH, 8 * rawUnit);
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
        const clippedW = wrapTextLines(ctx, weatherLabel, wBoxW - wPadX * 2, 1)[0] || '';
        ctx.fillText(clippedW, brandBlockX + wPadX, by + Math.round(weatherPillH * 0.7));
        ctx.restore();
        by += getSectionHeight('weather');
      }
    }

    // Inline bottom Verification Photo Code ONLY when user chose 'bottom'
    if (template.showPhotoCode && !isLateralCode && photoCode) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = Math.round(6 * rawUnit);
      const shieldSize = Math.round(23 * unit);
      const shieldGap = Math.round(8 * rawUnit);
      drawVectorShieldCheck(
        ctx,
        brandBlockX,
        by + Math.round(23 * unit) - shieldSize * 0.82,
        shieldSize,
        primaryBrandColor,
      );
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.font = `600 ${Math.round(20 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(
        `Código de Foto: ${photoCode}`,
        brandBlockX + shieldSize + shieldGap,
        by + Math.round(23 * unit),
      );
      ctx.restore();
    }

    drawGlobalOverlays(
      ctx,
      width,
      height,
      bottomLimit,
      pad,
      rawUnit,
      unit,
      template,
      settings,
      photoCode,
      projectName,
      authorName,
      avatarImg,
      businessLogoImg || logoImg,
    );
    ctx.restore();
    return;
  }

  // --- SPECIALIZED STRUCTURED CARD TEMPLATES (Timemark Screenshot 2) ---
  if (template.id === 'work_record') {
    // Green-bordered structured table ("Registro de Trabajo")
    const rows: Array<{k: string; v: string}> = [];
    if (template.showTime) rows.push({k: 'Hora', v: `${dateStr} ${timeStr}`});
    if (template.showLocation) rows.push({k: 'Dirección', v: telemetry.address || 'GPS activo'});
    for (const f of activeCustomFields) rows.push({k: f.label, v: f.value});
    if (template.showCoordinates) {
      rows.push({k: 'GPS', v: formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat)});
    }
    if (template.showNote && template.noteText.trim()) rows.push({k: 'Nota', v: template.noteText.trim()});

    const cardW = Math.min(maxBlockW, Math.round(640 * rawUnit));
    const headH = Math.round(52 * unit);
    const rowH = Math.round(44 * unit);
    const totalH = headH + rows.length * rowH + codeRowH + 14 * unit;
    const cardY = isTop ? pad : bottomLimit - pad - totalH;

    const wrHarmony = samplePhotoHarmony(ctx, blockX, cardY, cardW, totalH, width, height);
    const wrAlpha = isTransparent ? opacity * 0.24 : isTranslucent ? opacity * 0.56 : opacity * 0.85;
    ctx.fillStyle = buildHarmonizedCardFill(wrHarmony, false, wrAlpha, adaptiveSync);
    drawRoundedRect(ctx, blockX, cardY, cardW, totalH, 10 * rawUnit);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(template.accentColor, Math.min(1, opacity + 0.14));
    ctx.lineWidth = Math.max(1.8, 2.5 * rawUnit);
    drawRoundedRect(ctx, blockX, cardY, cardW, totalH, 10 * rawUnit);
    ctx.stroke();

    // Top accent bar + title
    ctx.fillStyle = template.accentColor;
    ctx.fillRect(blockX, cardY, cardW, Math.round(8 * rawUnit));
    ctx.font = `700 ${Math.round(28 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(template.customTitle || 'Registro de Trabajo', blockX + 18 * rawUnit, cardY + 40 * unit);

    let ry = cardY + headH;
    const colSplit = Math.round(cardW * 0.3);
    for (const r of rows) {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(blockX, ry);
      ctx.lineTo(blockX + cardW, ry);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(blockX + colSplit, ry);
      ctx.lineTo(blockX + colSplit, ry + rowH);
      ctx.stroke();

      ctx.fillStyle = '#CBD5E1';
      ctx.font = `600 ${Math.round(21 * unit)}px "DM Sans", sans-serif`;
      ctx.fillText(r.k.slice(0, 14), blockX + 14 * rawUnit, ry + 30 * unit);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `500 ${Math.round(21 * unit)}px "DM Sans", sans-serif`;
      const valLine = wrapTextLines(ctx, r.v, cardW - colSplit - 26 * rawUnit, 1)[0] || '';
      ctx.fillText(valLine, blockX + colSplit + 12 * rawUnit, ry + 30 * unit);
      ry += rowH;
    }

    if (template.showPhotoCode && !isLateralCode && photoCode) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = `600 ${Math.round(19 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(`✓ Código: ${photoCode}`, blockX + 14 * rawUnit, ry + 28 * unit);
    }

    drawGlobalOverlays(ctx, width, height, bottomLimit, pad, rawUnit, unit, template, settings, photoCode, projectName, authorName, avatarImg, businessLogoImg);
    ctx.restore();
    return;
  }

  if (template.id === 'work_report') {
    // Solid Amber Header Banner + Light Translucent Table ("Reporte de Obra")
    const rows: Array<{k: string; v: string}> = [];
    for (const f of activeCustomFields) rows.push({k: f.label, v: f.value});
    if (template.showTime) rows.push({k: 'Hora', v: `${dateStr} · ${timeStr}`});
    if (template.showLocation) rows.push({k: 'Ubicación', v: telemetry.address || 'GPS activo'});
    if (template.showNote && template.noteText.trim()) rows.push({k: 'Nota', v: template.noteText.trim()});

    const cardW = Math.min(maxBlockW, Math.round(640 * rawUnit));
    const headH = Math.round(56 * unit);
    const rowH = Math.round(42 * unit);
    const totalH = headH + rows.length * rowH + codeRowH + 18 * unit;
    const cardY = isTop ? pad : bottomLimit - pad - totalH;

    // Light translucent harmonized body
    const repHarmony = samplePhotoHarmony(ctx, blockX, cardY, cardW, totalH, width, height);
    const repAlpha = isTransparent ? opacity * 0.48 : isTranslucent ? opacity * 0.72 : Math.min(0.94, opacity + 0.12);
    ctx.fillStyle = buildHarmonizedCardFill(repHarmony, true, repAlpha, adaptiveSync);
    drawRoundedRect(ctx, blockX, cardY, cardW, totalH, 10 * rawUnit);
    ctx.fill();

    // Colored top header (supports dual/mixed palette + translucency)
    ctx.fillStyle = makeAccentFill(
      ctx,
      blockX,
      cardY,
      cardW,
      headH,
      template.accentColor,
      secondaryColor,
      'horizontal',
      isTransparent ? opacity * 0.6 : isTranslucent ? opacity * 0.82 : Math.min(0.96, opacity + 0.15),
    );
    drawRoundedRect(ctx, blockX, cardY, cardW, headH, 10 * rawUnit);
    ctx.fill();
    ctx.fillRect(blockX, cardY + headH - 12 * rawUnit, cardW, 12 * rawUnit);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(28 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(template.customTitle || 'Reporte de Obra', blockX + 18 * rawUnit, cardY + 38 * unit);

    let ry = cardY + headH + 10 * unit;
    const colSplit = Math.round(cardW * 0.28);
    for (const r of rows) {
      ctx.fillStyle = '#475569';
      ctx.font = `700 ${Math.round(21 * unit)}px "DM Sans", sans-serif`;
      ctx.fillText(r.k.slice(0, 14), blockX + 16 * rawUnit, ry + 26 * unit);

      ctx.fillStyle = '#0F172A';
      ctx.font = `600 ${Math.round(21 * unit)}px "DM Sans", sans-serif`;
      const valLine = wrapTextLines(ctx, r.v, cardW - colSplit - 26 * rawUnit, 1)[0] || '';
      ctx.fillText(valLine, blockX + colSplit + 8 * rawUnit, ry + 26 * unit);
      ry += rowH;
    }

    if (template.showPhotoCode && !isLateralCode && photoCode) {
      ctx.fillStyle = '#334155';
      ctx.font = `700 ${Math.round(19 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(`✓ Código de Foto: ${photoCode}`, blockX + 16 * rawUnit, ry + 24 * unit);
    }

    drawGlobalOverlays(ctx, width, height, bottomLimit, pad, rawUnit, unit, template, settings, photoCode, projectName, authorName, avatarImg, businessLogoImg);
    ctx.restore();
    return;
  }

  if (template.id === 'pro_telemetry') {
    // Dark Card with Bold Address Headline + Compass + Weather + Bottom Accent Rule
    const cardW = Math.min(maxBlockW, Math.round(640 * rawUnit));
    const cardH = Math.round((215 + activeCustomFields.length * 34 + (codeRowH ? 34 : 0)) * unit);
    const cardY = isTop ? pad : bottomLimit - pad - cardH;

    const ptHarmony = samplePhotoHarmony(ctx, blockX, cardY, cardW, cardH, width, height);
    const ptAlpha = isTransparent ? opacity * 0.26 : isTranslucent ? opacity * 0.58 : opacity * 0.86;
    ctx.fillStyle = buildHarmonizedCardFill(ptHarmony, false, ptAlpha, adaptiveSync);
    drawRoundedRect(ctx, blockX, cardY, cardW, cardH, 10 * rawUnit);
    ctx.fill();
    // Bottom accent line (supports dual/mixed palette)
    ctx.fillStyle = makeAccentFill(
      ctx,
      blockX,
      cardY + cardH - Math.round(8 * rawUnit),
      cardW,
      Math.round(8 * rawUnit),
      template.accentColor,
      secondaryColor,
    );
    ctx.fillRect(blockX, cardY + cardH - Math.round(8 * rawUnit), cardW, Math.round(8 * rawUnit));

    let cy = cardY + 42 * unit;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(30 * unit)}px "Plus Jakarta Sans", sans-serif`;
    const mainAddr = wrapTextLines(ctx, telemetry.address || template.customTitle, cardW - 36 * rawUnit, 1)[0] || 'Ubicación GPS';
    ctx.fillText(mainAddr, blockX + 20 * rawUnit, cy);
    cy += 34 * unit;

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 ${Math.round(22 * unit)}px "DM Sans", sans-serif`;
    ctx.fillText(telemetry.city || projectName, blockX + 20 * rawUnit, cy);
    cy += 36 * unit;

    // Left column: Coords + Time; Right column: Compass + Weather
    ctx.fillStyle = '#F8FAFC';
    ctx.font = `500 ${Math.round(21 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(
      formatCoordinates(telemetry.lat, telemetry.lng, template.coordFormat),
      blockX + 20 * rawUnit,
      cy,
    );
    if (template.showCompass) {
      ctx.fillStyle = template.accentColor;
      ctx.fillText(
        `◉ ${formatCompassDirection(telemetry.azimuthDeg)}`,
        blockX + cardW * 0.65,
        cy,
      );
    }
    cy += 34 * unit;

    ctx.fillStyle = '#E2E8F0';
    ctx.font = `500 ${Math.round(21 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`${dateStr}  ${timeStr}`, blockX + 20 * rawUnit, cy);
    if (template.showWeather && telemetry.weather) {
      ctx.fillStyle = '#FDE047';
      ctx.fillText(`☀ ${telemetry.weather}`, blockX + cardW * 0.65, cy);
    }
    cy += 34 * unit;

    for (const f of activeCustomFields) {
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 ${Math.round(21 * unit)}px "DM Sans", sans-serif`;
      ctx.fillText(`${f.label}: ${f.value}`, blockX + 20 * rawUnit, cy);
      cy += 34 * unit;
    }

    if (template.showPhotoCode && !isLateralCode && photoCode) {
      ctx.fillStyle = '#94A3B8';
      ctx.font = `600 ${Math.round(19 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(`✓ Código de Foto: ${photoCode}`, blockX + 20 * rawUnit, cy + 4 * unit);
    }

    drawGlobalOverlays(ctx, width, height, bottomLimit, pad, rawUnit, unit, template, settings, photoCode, projectName, authorName, avatarImg, businessLogoImg);
    ctx.restore();
    return;
  }

  // --- FLEXIBLE FLOW TEMPLATES (all remaining 11 presets + custom fields) ---
  // Location & address lines come first (immediately under Time & Date), followed by custom fields
  const customFieldLines = activeCustomFields.map((f) => `${f.label}: ${f.value}`);
  const allDetailLines = [...wrappedDetails, ...customFieldLines];

  const headerH =
    template.id === 'transport'
      ? Math.round(146 * unit)
      : template.id === 'clock_in' || template.id === 'cleaned_service' || template.id === 'inspection_rating'
      ? Math.round(118 * unit)
      : template.id === 'security_patrol' || template.id === 'maintenance'
      ? Math.round(108 * unit)
      : template.id === 'mini_map'
      ? Math.round(86 * unit)
      : Math.round(98 * unit);

  const blockTotalH =
    stylizedH +
    headerH +
    allDetailLines.length * lineH +
    codeRowH +
    (template.bgStyle === 'translucent' || template.bgStyle === 'dark_card' || template.bgStyle === 'light_card'
      ? 26 * rawUnit
      : 0);

  let cursorY = isTop ? pad : bottomLimit - pad - blockTotalH;

  // Harmonized translucent / card backdrop if selected on any preset
  const isLightText = template.bgStyle !== 'light_card';
  if (
    template.bgStyle === 'translucent' ||
    template.bgStyle === 'dark_card' ||
    template.bgStyle === 'light_card'
  ) {
    const bgX = blockX - 12 * rawUnit;
    const bgY = cursorY - 12 * rawUnit;
    const bgW = maxBlockW + 24 * rawUnit;
    const bgH = blockTotalH + 12 * rawUnit;
    const harmony = samplePhotoHarmony(ctx, bgX, bgY, bgW, bgH, width, height);
    const cardAlpha =
      template.bgStyle === 'translucent'
        ? opacity * 0.54
        : template.bgStyle === 'light_card'
        ? Math.min(0.94, opacity + 0.12)
        : Math.min(0.88, opacity + 0.08);
    ctx.fillStyle = buildHarmonizedCardFill(
      harmony,
      template.bgStyle === 'light_card',
      cardAlpha,
      adaptiveSync,
    );
    drawRoundedRect(ctx, bgX, bgY, bgW, bgH, 14 * rawUnit);
    ctx.fill();
    ctx.strokeStyle =
      template.bgStyle === 'light_card' ? 'rgba(15, 23, 42, 0.12)' : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = Math.max(1, 1.5 * rawUnit);
    drawRoundedRect(ctx, bgX, bgY, bgW, bgH, 14 * rawUnit);
    ctx.stroke();
  }

  // Optional custom logo above watermark (compact & translucent so it never dominates the photo)
  if (template.showLogo && (logoImg || template.id === 'mini_map')) {
    const lh = Math.round(40 * rawUnit);
    if (logoImg) {
      const lw = Math.min(Math.round(135 * rawUnit), (logoImg.width / Math.max(1, logoImg.height)) * lh);
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0.58, opacity + 0.1));
      ctx.drawImage(logoImg, blockX, Math.max(pad, cursorY - lh - 10 * rawUnit), lw, lh);
      ctx.restore();
    } else if (template.id === 'mini_map') {
      const badgeW = Math.round(145 * rawUnit);
      const by = Math.max(pad, cursorY - lh - 10 * rawUnit);
      ctx.fillStyle = `rgba(255,255,255,${Math.min(0.9, Math.max(0.62, opacity + 0.1)).toFixed(2)})`;
      drawRoundedRect(ctx, blockX, by, badgeW, lh, 9 * rawUnit);
      ctx.fill();
      ctx.fillStyle = '#0F172A';
      ctx.font = `800 ${Math.round(21 * rawUnit)}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(
        (template.companyName || 'GEOCAM').slice(0, 10).toUpperCase(),
        blockX + 14 * rawUnit,
        by + 28 * rawUnit,
      );
    }
  }

  // Stylized Note Ribbon
  if (template.showStylizedNote && template.stylizedNoteTitle) {
    ctx.font = `700 ${Math.round(23 * unit)}px "Plus Jakarta Sans", sans-serif`;
    const ribbonW = Math.min(maxBlockW, ctx.measureText(template.stylizedNoteTitle).width + 36 * rawUnit);
    ctx.fillStyle = template.accentColor;
    drawRoundedRect(ctx, blockX, cursorY, ribbonW, 38 * unit, 8 * rawUnit);
    ctx.fill();
    ctx.fillStyle = '#090D16';
    ctx.fillText(template.stylizedNoteTitle, blockX + 18 * rawUnit, cursorY + 26 * unit);
    cursorY += stylizedH;
  }

  ctx.shadowColor = isLightText ? 'rgba(0,0,0,0.55)' : 'transparent';
  ctx.shadowBlur = isLightText ? 7 * rawUnit : 0;

  // Render Preset-Specific Headers
  if (template.id === 'transport') {
    const cardW = Math.min(maxBlockW, Math.round(620 * rawUnit));
    const cardH = Math.round(134 * unit);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    drawRoundedRect(ctx, blockX, cursorY, cardW, cardH, 14 * rawUnit);
    ctx.fill();

    ctx.fillStyle = template.accentColor;
    ctx.font = `800 ${Math.round(28 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText((template.customTitle || 'TRANSPORTE').toUpperCase(), blockX + 20 * rawUnit, cursorY + 36 * unit);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = `500 ${Math.round(22 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`${timeStr} · ${dayShort}, ${dateStr}`, blockX + 20 * rawUnit, cursorY + 64 * unit);

    const plateY = cursorY + 78 * unit;
    const plateW = (cardW - 56 * rawUnit) / 2;
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, blockX + 20 * rawUnit, plateY, plateW, 42 * unit, 8 * rawUnit);
    ctx.fill();
    drawRoundedRect(ctx, blockX + 36 * rawUnit + plateW, plateY, plateW, 42 * unit, 8 * rawUnit);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 ${Math.round(22 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`CAMIÓN: ${template.truckPlate || 'ABC 123'}`, blockX + 30 * rawUnit, plateY + 29 * unit);
    ctx.fillText(`REM: ${template.trailerPlate || 'R 56789'}`, blockX + 46 * rawUnit + plateW, plateY + 29 * unit);
    cursorY += headerH;
  } else if (template.id === 'clock_in') {
    const badgeText = template.attendanceBadge || 'ENTRADA';
    ctx.font = `800 ${Math.round(27 * unit)}px "Plus Jakarta Sans", sans-serif`;
    const badgeW = ctx.measureText(badgeText).width + 32 * rawUnit;
    ctx.font = `800 ${Math.round(32 * unit)}px "JetBrains Mono", monospace`;
    const timeW = ctx.measureText(timeStr).width + 30 * rawUnit;

    ctx.shadowBlur = 0;
    ctx.fillStyle = template.accentColor;
    drawRoundedRect(ctx, blockX, cursorY, badgeW, 52 * unit, 8 * rawUnit);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, blockX + badgeW - 6 * rawUnit, cursorY, timeW, 52 * unit, 8 * rawUnit);
    ctx.fill();

    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${Math.round(25 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(badgeText, blockX + 16 * rawUnit, cursorY + 35 * unit);
    ctx.fillStyle = '#1D4ED8';
    ctx.font = `800 ${Math.round(30 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(timeStr, blockX + badgeW + 8 * rawUnit, cursorY + 36 * unit);

    // Vertical left accent line below badge (like Screenshot 2)
    ctx.fillStyle = template.accentColor;
    ctx.fillRect(blockX, cursorY + 64 * unit, Math.max(3, 5 * rawUnit), 42 * unit);
    ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
    ctx.font = `600 ${Math.round(25 * unit)}px "DM Sans", sans-serif`;
    ctx.fillText(`${dateStr} · ${dayShort}`, blockX + 16 * rawUnit, cursorY + 86 * unit);
    if (template.shiftRange) {
      ctx.fillStyle = isLightText ? '#CBD5E1' : '#475569';
      ctx.font = `500 ${Math.round(19 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(`Turno: ${template.shiftRange}`, blockX + 16 * rawUnit, cursorY + 110 * unit);
    }
    cursorY += headerH;
  } else if (template.id === 'cleaned_service') {
    // 5 stars + Blue split badge ("Limpiado | 09:35" — Screenshot 2)
    ctx.shadowBlur = 0;
    const stars = '★'.repeat(Math.max(1, Math.min(5, template.serviceRating || 5)));
    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${Math.round(26 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(stars, blockX, cursorY + 22 * unit);

    const badgeText = template.badgeText || template.customTitle || 'Limpiado';
    ctx.font = `700 ${Math.round(28 * unit)}px "Plus Jakarta Sans", sans-serif`;
    const bw = ctx.measureText(badgeText).width + 34 * rawUnit;
    ctx.font = `700 ${Math.round(30 * unit)}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(timeStr).width + 28 * rawUnit;

    ctx.fillStyle = '#1D4ED8';
    drawRoundedRect(ctx, blockX, cursorY + 32 * unit, bw, 50 * unit, 6 * rawUnit);
    ctx.fill();
    ctx.fillStyle = template.accentColor;
    drawRoundedRect(ctx, blockX + bw - 4 * rawUnit, cursorY + 32 * unit, tw, 50 * unit, 6 * rawUnit);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(26 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(badgeText, blockX + 16 * rawUnit, cursorY + 66 * unit);
    ctx.font = `700 ${Math.round(28 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(timeStr, blockX + bw + 10 * rawUnit, cursorY + 67 * unit);

    ctx.fillStyle = isLightText ? '#E2E8F0' : '#334155';
    ctx.font = `500 ${Math.round(22 * unit)}px "DM Sans", sans-serif`;
    ctx.fillText(`${dateStr} · ${dayShort}`, blockX, cursorY + 108 * unit);
    cursorY += headerH;
  } else if (template.id === 'delivery_package') {
    // Dark capsule with Time + Package Check Icon (Screenshot 2)
    ctx.shadowBlur = 0;
    const capW = Math.round(280 * rawUnit);
    ctx.fillStyle = 'rgba(42, 24, 16, 0.88)';
    drawRoundedRect(ctx, blockX, cursorY, capW, 56 * unit, 10 * rawUnit);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(34 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(timeStr, blockX + 18 * rawUnit, cursorY + 40 * unit);

    // Amber package check badge
    ctx.fillStyle = template.accentColor;
    drawRoundedRect(ctx, blockX + capW - 62 * rawUnit, cursorY + 10 * unit, 44 * rawUnit, 36 * unit, 6 * rawUnit);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${Math.round(24 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('✓', blockX + capW - 49 * rawUnit, cursorY + 36 * unit);

    ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
    ctx.font = `700 ${Math.round(24 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(`${template.badgeText || 'Entregado'} · ${dateStr}`, blockX, cursorY + 86 * unit);
    cursorY += headerH;
  } else if (template.id === 'inspection_rating') {
    // ★★★★★ 5.0 + Service details + Reference ID strip (Screenshot 2 bottom-left)
    ctx.shadowBlur = 0;
    const ratingVal = Math.max(1, Math.min(5, template.serviceRating || 5));
    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${Math.round(28 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(`${'★'.repeat(ratingVal)} ${ratingVal.toFixed(1)}`, blockX, cursorY + 28 * unit);

    ctx.fillStyle = isLightText ? '#E2E8F0' : '#334155';
    ctx.font = `500 ${Math.round(22 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`${dateStr}  ${timeStr}`, blockX, cursorY + 60 * unit);

    if (template.referenceCode) {
      const refText = `ID: ${template.referenceCode}`;
      ctx.font = `700 ${Math.round(21 * unit)}px "JetBrains Mono", monospace`;
      const rw = ctx.measureText(refText).width + 26 * rawUnit;
      ctx.fillStyle = template.accentColor;
      drawRoundedRect(ctx, blockX, cursorY + 72 * unit, rw, 34 * unit, 6 * rawUnit);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(refText, blockX + 13 * rawUnit, cursorY + 96 * unit);
    }
    cursorY += headerH;
  } else if (template.id === 'security_patrol' || template.id === 'maintenance') {
    ctx.shadowBlur = 0;
    const tagText = template.badgeText || (template.id === 'security_patrol' ? 'SIN NOVEDAD' : 'OPERATIVO');
    ctx.fillStyle = template.accentColor;
    ctx.font = `800 ${Math.round(24 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText((template.customTitle || 'CONTROL').toUpperCase(), blockX, cursorY + 28 * unit);

    ctx.font = `700 ${Math.round(18 * unit)}px "Plus Jakarta Sans", sans-serif`;
    const bw = ctx.measureText(tagText).width + 24 * rawUnit;
    ctx.fillStyle = template.accentColor;
    drawRoundedRect(ctx, blockX, cursorY + 42 * unit, bw, 32 * unit, 6 * rawUnit);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(tagText, blockX + 12 * rawUnit, cursorY + 64 * unit);

    ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
    ctx.font = `600 ${Math.round(24 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`${timeStr} · ${dateStr}`, blockX + bw + 14 * rawUnit, cursorY + 66 * unit);
    cursorY += headerH;
  } else if (template.id === 'completed') {
    ctx.shadowBlur = 0;
    const capW = Math.round(290 * rawUnit);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    drawRoundedRect(ctx, blockX, cursorY, capW, 56 * unit, 12 * rawUnit);
    ctx.fill();

    ctx.fillStyle = template.accentColor;
    ctx.font = `700 ${Math.round(24 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('✓', blockX + 18 * rawUnit, cursorY + 37 * unit);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(34 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(timeStr, blockX + 52 * rawUnit, cursorY + 40 * unit);

    ctx.fillStyle = isLightText ? '#E2E8F0' : '#0F172A';
    ctx.font = `600 ${Math.round(24 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(`${template.customTitle || 'Completado'} · ${dateStr}`, blockX, cursorY + 86 * unit);
    cursorY += headerH;
  } else if (template.id === 'custom') {
    // Bold Custom Title + Vertical Left Accent Bar (Screenshot 2 top-right)
    ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
    ctx.font = `800 ${Math.round(36 * unit)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(template.customTitle || projectName || 'Evidencia de Campo', blockX, cursorY + 36 * unit);
    ctx.fillStyle = template.accentColor;
    ctx.fillRect(blockX, cursorY + 48 * unit, Math.max(3, 5 * rawUnit), 36 * unit);
    if (template.showTime) {
      ctx.fillStyle = isLightText ? '#E2E8F0' : '#334155';
      ctx.font = `600 ${Math.round(25 * unit)}px "JetBrains Mono", monospace`;
      ctx.fillText(`${dateStr} · ${timeStr}`, blockX + 16 * rawUnit, cursorY + 76 * unit);
    }
    cursorY += headerH;
  } else if (template.id === 'mini_map') {
    // Left Accent Bar + Compact Date/Time (Screenshot 1: Logo + Left Bar + Right Mini-Map)
    ctx.fillStyle = template.accentColor;
    ctx.fillRect(blockX, cursorY + 6 * unit, Math.max(3, 6 * rawUnit), 72 * unit);
    ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
    ctx.font = `700 ${Math.round(34 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(timeStr, blockX + 20 * rawUnit, cursorY + 38 * unit);
    ctx.fillStyle = isLightText ? '#E2E8F0' : '#334155';
    ctx.font = `600 ${Math.round(24 * unit)}px "DM Sans", sans-serif`;
    ctx.fillText(`${dayShort}, ${dateStr}`, blockX + 20 * rawUnit, cursorY + 70 * unit);
    cursorY += headerH;
  } else {
    // Classic Timemark "Hora y Ubicación"
    if (template.showTime) {
      ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
      const bigTimeSize = Math.round(80 * unit);
      ctx.font = `600 ${bigTimeSize}px "JetBrains Mono", monospace`;
      ctx.fillText(timeStr, blockX, cursorY + 70 * unit);
      const measuredTimeW = ctx.measureText(timeStr).width;

      const barX = blockX + measuredTimeW + 18 * rawUnit;
      ctx.fillStyle = makeAccentFill(
        ctx,
        barX,
        cursorY + 12 * unit,
        Math.max(3, 6 * rawUnit),
        62 * unit,
        template.accentColor,
        secondaryColor,
        'vertical',
      );
      ctx.fillRect(barX, cursorY + 12 * unit, Math.max(3, 6 * rawUnit), 62 * unit);

      ctx.fillStyle = isLightText ? '#FFFFFF' : '#0F172A';
      ctx.font = `600 ${Math.round(27 * unit)}px "DM Sans", sans-serif`;
      ctx.fillText(dateStr, barX + 18 * rawUnit, cursorY + 38 * unit);
      ctx.fillStyle = isLightText ? '#E2E8F0' : '#475569';
      ctx.font = `500 ${Math.round(25 * unit)}px "DM Sans", sans-serif`;
      ctx.fillText(dayShort, barX + 18 * rawUnit, cursorY + 70 * unit);
    }
    cursorY += headerH;
  }

  // Render Wrapped Custom Fields + Telemetry Detail Lines
  ctx.fillStyle = isLightText ? '#F8FAFC' : '#0F172A';
  ctx.font = `500 ${bodyFontSize}px "DM Sans", sans-serif`;
  for (const line of allDetailLines) {
    if (line.startsWith(PIN_LINE_TOKEN)) {
      const cleanLine = line.slice(PIN_LINE_TOKEN.length);
      const pinSize = Math.round(bodyFontSize * 0.96);
      const pinGap = Math.round(8 * rawUnit);
      drawVectorMapPin(
        ctx,
        blockX,
        cursorY + 24 * unit - pinSize * 0.86,
        pinSize,
        template.accentColor || '#D81B60',
      );
      ctx.fillText(cleanLine, blockX + pinSize + pinGap, cursorY + 24 * unit);
    } else {
      ctx.fillText(line, blockX, cursorY + 24 * unit);
    }
    cursorY += lineH;
  }

  // Photo Code inline (unless rotated lateral)
  if (template.showPhotoCode && photoCode && !isLateralCode) {
    ctx.strokeStyle = isLightText ? 'rgba(255, 255, 255, 0.25)' : 'rgba(15, 23, 42, 0.18)';
    ctx.lineWidth = Math.max(1, 1.5 * rawUnit);
    ctx.beginPath();
    ctx.moveTo(blockX, cursorY + 6 * unit);
    ctx.lineTo(blockX + Math.min(maxBlockW, 480 * rawUnit), cursorY + 6 * unit);
    ctx.stroke();

    const shieldSize = Math.round(23 * unit);
    const shieldGap = Math.round(7 * rawUnit);
    drawVectorShieldCheck(
      ctx,
      blockX,
      cursorY + 32 * unit - shieldSize * 0.82,
      shieldSize,
      template.accentColor || '#10B981',
    );
    ctx.fillStyle = isLightText ? 'rgba(226, 232, 240, 0.94)' : '#334155';
    ctx.font = `600 ${Math.round(21 * unit)}px "JetBrains Mono", monospace`;
    ctx.fillText(`Código de Foto: ${photoCode}`, blockX + shieldSize + shieldGap, cursorY + 32 * unit);
  }

  drawGlobalOverlays(
    ctx,
    width,
    height,
    bottomLimit,
    pad,
    rawUnit,
    unit,
    template,
    settings,
    photoCode,
    projectName,
    authorName,
    avatarImg,
    businessLogoImg,
  );

  ctx.restore();
}

function drawGlobalOverlays(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  bottomLimit: number,
  pad: number,
  rawUnit: number,
  unit: number,
  template: WatermarkTemplate,
  settings: CameraSettings,
  photoCode: string,
  projectName: string,
  authorName: string,
  avatarImg?: HTMLImageElement | null,
  businessLogoImg?: HTMLImageElement | null,
) {
  // Lateral rotated Photo Verification Code (Left or Right edge)
  const effectiveCodePos: PhotoCodePositionOption =
    template.photoCodePosition || (settings.photoCodeLateral === false ? 'bottom' : 'right');
  if (template.showPhotoCode && photoCode && effectiveCodePos !== 'bottom') {
    const shieldColor =
      template.accentColor ||
      (template.id === 'juan_valdez'
        ? '#D61F26'
        : template.id === 'popsy' || template.id === 'popsy_cookie_jaar'
        ? '#C2185B'
        : '#10B981');
    const shieldSize = Math.round(21 * rawUnit);
    const codeFontSize = Math.round(19 * rawUnit);
    const xPos =
      effectiveCodePos === 'left'
        ? Math.round(26 * rawUnit)
        : width - Math.round(16 * rawUnit);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = Math.round(6 * rawUnit);
    ctx.translate(xPos, bottomLimit - Math.round(16 * rawUnit));
    ctx.rotate(-Math.PI / 2);
    drawVectorShieldCheck(ctx, 0, -shieldSize * 0.82, shieldSize, shieldColor);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = `600 ${codeFontSize}px "JetBrains Mono", monospace`;
    ctx.fillText(`Código de Foto: ${photoCode}`, shieldSize + Math.round(7 * rawUnit), 0);
    ctx.restore();
  }

  // Official Stamp or GeoCam Logo
  if (settings.showOfficialStamp) {
    ctx.shadowBlur = 4 * rawUnit;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.font = `700 ${Math.round(20 * rawUnit)}px "Plus Jakarta Sans", sans-serif`;
    const txt = settings.officialStampText || 'Sello Oficial GeoCam';
    const tw = ctx.measureText(txt).width;
    ctx.fillText(txt, width - pad - tw, bottomLimit - pad);
  } else if (settings.showGeoCamLogo) {
    drawCornerGeoCamBadge(ctx, width, bottomLimit);
  }

  // White Business Card Footer ("Tarjeta de Visita") — Timemark style with corporate contact, diagonal divider, auto logo & vivid brand underline
  if (template.businessCard.enabled) {
    const card = template.businessCard;
    const phoneText = card.showPhone !== false ? (card.phone || '').trim() : '';
    const emailText = card.showEmail !== false ? (card.email || '').trim() : '';
    const hasContact = Boolean(phoneText || emailText);
    const businessFooterH = Math.round((hasContact ? 118 : 102) * rawUnit);

    ctx.save();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    const fy = height - businessFooterH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, fy, width, businessFooterH);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(0, fy, width, Math.max(1, 2 * rawUnit));

    const isSplitBrand = template.id === 'popsy_cookie_jaar';
    const primaryBrandColor =
      template.accentColor || (template.id === 'juan_valdez' ? '#D61F26' : '#C2185B');
    const secondaryBrandColor =
      template.secondaryAccentColor || (isSplitBrand ? '#4DB6AC' : '');

    const rightAreaW = card.showLogo ? Math.round(Math.min(width * 0.34, 330 * rawUnit)) : 0;
    const dividerBottomX = width - rightAreaW;
    const dividerTopX = dividerBottomX + Math.round(18 * rawUnit);

    let leftX = Math.round(18 * rawUnit);
    if (card.showAvatar) {
      const avR = Math.round(31 * rawUnit);
      const cx = leftX + avR;
      const cy = fy + businessFooterH / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, avR, 0, Math.PI * 2);
      ctx.clip();
      if (avatarImg) {
        // Cover-crop avatar cleanly so portrait photos never distort
        const scale = Math.max((avR * 2) / avatarImg.width, (avR * 2) / avatarImg.height);
        const dw = avatarImg.width * scale;
        const dh = avatarImg.height * scale;
        ctx.drawImage(avatarImg, cx - dw / 2, cy - dh / 2, dw, dh);
      } else {
        ctx.fillStyle = '#E2E8F0';
        ctx.fillRect(cx - avR, cy - avR, avR * 2, avR * 2);
        ctx.fillStyle = '#64748B';
        ctx.font = `800 ${Math.round(25 * rawUnit)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        const init = (card.subtitle || card.title || authorName || 'G')[0].toUpperCase();
        ctx.fillText(init, cx, cy + 9 * rawUnit);
        ctx.textAlign = 'left';
      }
      ctx.restore();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.2, 1.8 * rawUnit);
      ctx.beginPath();
      ctx.arc(cx, cy, avR, 0, Math.PI * 2);
      ctx.stroke();

      leftX += avR * 2 + Math.round(14 * rawUnit);
    }

    const leftMaxW = Math.max(
      Math.round(150 * rawUnit),
      (card.showLogo ? dividerBottomX : width - pad) - leftX - Math.round(8 * rawUnit),
    );

    type CardLineSpec =
      | {
          kind: 'text';
          text: string;
          size: number;
          minSize: number;
          weight: number;
          color: string;
          mono?: boolean;
          gap: number;
        }
      | {
          kind: 'contact';
          phone?: string;
          email?: string;
          size: number;
          minSize: number;
          weight: number;
          color: string;
          gap: number;
        };

    const measureContactWidth = (
      sz: number,
      weight: number,
      p?: string,
      em?: string,
    ): number => {
      const iconSz = sz * 0.92;
      const iconGap = sz * 0.34;
      const pairGap = sz * 0.85;
      let w = 0;
      if (p) {
        ctx.font = `${weight} ${sz}px "Plus Jakarta Sans", sans-serif`;
        w += iconSz + iconGap + ctx.measureText(p).width;
      }
      if (em) {
        if (p) w += pairGap;
        ctx.font = `${weight} ${sz}px "Plus Jakarta Sans", sans-serif`;
        w += iconSz + iconGap + ctx.measureText(em).width;
      }
      return w;
    };

    const cardLines: CardLineSpec[] = [];
    if (card.showTitle) {
      cardLines.push({
        kind: 'text',
        text: card.title?.trim() || 'GD / Operaciones',
        size: Math.round((hasContact ? 21 : 25) * unit),
        minSize: Math.round(14 * unit),
        weight: 800,
        color: '#0F172A',
        gap: Math.round(4 * unit),
      });
    }
    if (card.showSubtitle) {
      cardLines.push({
        kind: 'text',
        text: card.subtitle?.trim() || authorName || projectName || 'Colaborador',
        size: Math.round((hasContact ? 18 : 21) * unit),
        minSize: Math.round(13 * unit),
        weight: 600,
        color: '#334155',
        gap: Math.round(4 * unit),
      });
    }
    if (phoneText && emailText) {
      // Combine [PhoneIcon] phone  [MailIcon] email on one line if it fits down to 13*unit; otherwise stack cleanly
      const baseContactSz = Math.round(15.5 * unit);
      const minSingleRowSz = Math.round(12.5 * unit);
      if (measureContactWidth(minSingleRowSz, 500, phoneText, emailText) <= leftMaxW) {
        cardLines.push({
          kind: 'contact',
          phone: phoneText,
          email: emailText,
          size: baseContactSz,
          minSize: minSingleRowSz,
          weight: 500,
          color: '#475569',
          gap: Math.round(4 * unit),
        });
      } else {
        cardLines.push({
          kind: 'contact',
          phone: phoneText,
          size: Math.round(15 * unit),
          minSize: Math.round(11.5 * unit),
          weight: 500,
          color: '#475569',
          gap: Math.round(3.5 * unit),
        });
        cardLines.push({
          kind: 'contact',
          email: emailText,
          size: Math.round(15 * unit),
          minSize: Math.round(11 * unit),
          weight: 500,
          color: '#475569',
          gap: Math.round(3 * unit),
        });
      }
    } else if (phoneText || emailText) {
      cardLines.push({
        kind: 'contact',
        phone: phoneText || undefined,
        email: emailText || undefined,
        size: Math.round(15.5 * unit),
        minSize: Math.round(11.5 * unit),
        weight: 500,
        color: '#475569',
        gap: Math.round(4 * unit),
      });
    }

    // Auto-fit each line's font size so full text + colored icons stay crisp without clipping
    const fittedLines = cardLines.map((l) => {
      let sz = l.size;
      if (l.kind === 'contact') {
        while (sz > l.minSize) {
          if (measureContactWidth(sz, l.weight, l.phone, l.email) <= leftMaxW) break;
          sz -= 1;
        }
        return {...l, fittedSize: sz, fontFamily: '"Plus Jakarta Sans", sans-serif'};
      }
      const fontFamily = l.mono ? '"JetBrains Mono", monospace' : '"Plus Jakarta Sans", sans-serif';
      while (sz > l.minSize) {
        ctx.font = `${l.weight} ${sz}px ${fontFamily}`;
        if (ctx.measureText(l.text).width <= leftMaxW) break;
        sz -= 1;
      }
      return {...l, fittedSize: sz, fontFamily};
    });

    const totalTextH = fittedLines.reduce(
      (acc, l, idx) => acc + l.fittedSize + (idx > 0 ? l.gap : 0),
      0,
    );
    let ty = fy + (businessFooterH - totalTextH) / 2;
    for (let i = 0; i < fittedLines.length; i++) {
      const l = fittedLines[i];
      if (i > 0) ty += l.gap;
      if (l.kind === 'contact') {
        const sz = l.fittedSize;
        const iconSz = sz * 0.92;
        const iconGap = sz * 0.34;
        const pairGap = sz * 0.85;
        const iconY = ty + (sz - iconSz) * 0.5 + sz * 0.04;
        const textBaselineY = ty + sz * 0.84;
        let cxCursor = leftX;
        ctx.font = `${l.weight} ${sz}px ${l.fontFamily}`;

        if (l.phone) {
          drawVectorPhoneIcon(ctx, cxCursor, iconY, iconSz, primaryBrandColor);
          cxCursor += iconSz + iconGap;
          ctx.fillStyle = l.color;
          ctx.fillText(l.phone, cxCursor, textBaselineY);
          cxCursor += ctx.measureText(l.phone).width + pairGap;
        }
        if (l.email) {
          const remainingW = Math.max(40, leftX + leftMaxW - cxCursor - iconSz - iconGap);
          drawVectorMailIcon(ctx, cxCursor, iconY, iconSz, primaryBrandColor);
          cxCursor += iconSz + iconGap;
          ctx.fillStyle = l.color;
          ctx.fillText(l.email, cxCursor, textBaselineY, remainingW);
        }
      } else {
        ctx.fillStyle = l.color;
        ctx.font = `${l.weight} ${l.fittedSize}px ${l.fontFamily}`;
        ctx.fillText(l.text, leftX, ty + l.fittedSize * 0.84, leftMaxW);
      }
      ty += l.fittedSize;
    }

    if (card.showLogo) {
      // Angled "/" light-gray divider
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = Math.max(1.5, 2 * rawUnit);
      ctx.beginPath();
      ctx.moveTo(dividerTopX, fy);
      ctx.lineTo(dividerBottomX, height);
      ctx.stroke();

      const logoRegionX = dividerTopX + Math.round(5 * rawUnit);
      const logoRegionW = Math.max(Math.round(80 * rawUnit), width - Math.round(12 * rawUnit) - logoRegionX);
      const underlineH = Math.max(4, Math.round(5 * rawUnit));
      const underlineW = Math.min(logoRegionW * 0.94, Math.round(280 * rawUnit));
      const underlineX = logoRegionX + (logoRegionW - underlineW) / 2;
      const underlineY = fy + businessFooterH - Math.round(12 * rawUnit);

      if (businessLogoImg) {
        const availableH = Math.max(24, underlineY - fy - Math.round(14 * rawUnit));
        const maxLogoH = Math.round(availableH * 0.88);
        const maxLogoW = logoRegionW * 0.95;
        const ratio = businessLogoImg.width / Math.max(1, businessLogoImg.height);
        let lw = maxLogoH * ratio;
        let lh = maxLogoH;
        if (lw > maxLogoW) {
          lw = maxLogoW;
          lh = lw / ratio;
        }
        const lx = logoRegionX + (logoRegionW - lw) / 2;
        const ly = fy + (underlineY - fy - lh) / 2 + Math.round(1 * rawUnit);
        ctx.drawImage(businessLogoImg, lx, ly, lw, lh);
      } else {
        ctx.fillStyle = primaryBrandColor;
        ctx.font = `800 ${Math.round(25 * rawUnit)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(
          (template.name || 'GEOCAM').slice(0, 14),
          logoRegionX + logoRegionW / 2,
          fy + businessFooterH * 0.5,
        );
        ctx.textAlign = 'left';
      }

      // Vivid Brand Underline Bar directly underneath the brand logo
      if (isSplitBrand && secondaryBrandColor) {
        const halfW = underlineW / 2;
        ctx.fillStyle = primaryBrandColor;
        ctx.fillRect(underlineX, underlineY, halfW, underlineH);
        ctx.fillStyle = secondaryBrandColor;
        ctx.fillRect(underlineX + halfW, underlineY, halfW, underlineH);
      } else {
        ctx.fillStyle = makeAccentFill(
          ctx,
          underlineX,
          underlineY,
          underlineW,
          underlineH,
          primaryBrandColor,
          secondaryBrandColor,
          'horizontal',
          1,
        );
        drawRoundedRect(ctx, underlineX, underlineY, underlineW, underlineH, underlineH / 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}

function drawCornerGeoCamBadge(ctx: CanvasRenderingContext2D, width: number, bottomY: number) {
  const unit = Math.min(width, bottomY) / 1000;
  const pad = Math.round(26 * unit);
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = `700 ${Math.round(22 * unit)}px "Plus Jakarta Sans", sans-serif`;
  const txt = 'GeoCam';
  const tw = ctx.measureText(txt).width;
  ctx.fillText(txt, width - pad - tw, bottomY - pad);
  ctx.restore();
}

export function loadImageFromDataUrl(dataUrl?: string): Promise<HTMLImageElement | null> {
  if (!dataUrl) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!dataUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function createThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxWidth = 540,
  quality = 0.72,
): string {
  const ratio = Math.min(1, maxWidth / sourceCanvas.width);
  const w = Math.max(1, Math.round(sourceCanvas.width * ratio));
  const h = Math.max(1, Math.round(sourceCanvas.height * ratio));
  const thumb = document.createElement('canvas');
  thumb.width = w;
  thumb.height = h;
  const tctx = thumb.getContext('2d');
  if (!tctx) return '';
  tctx.drawImage(sourceCanvas, 0, 0, w, h);
  return thumb.toDataURL('image/jpeg', quality);
}

/**
 * Produces a lightweight JPEG preview (typically 4-8 KB) suitable for embedding
 * 20+ BEFORE/AFTER pairs inside a single Firestore checklist document while the
 * higher-resolution capture remains stored in `captures` and IndexedDB.
 */
export async function compressDataUrlThumbnail(
  dataUrl?: string,
  maxWidth = 240,
  quality = 0.56,
): Promise<string> {
  if (!dataUrl) return '';
  if (dataUrl.length <= 9500) return dataUrl;
  const img = await loadImageFromDataUrl(dataUrl);
  if (!img) return dataUrl.slice(0, 9500);
  const ratio = Math.min(1, maxWidth / Math.max(1, img.width));
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}
