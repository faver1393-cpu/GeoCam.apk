import {jsPDF} from 'jspdf';
import JSZip from 'jszip';
import type {
  ScanFilterId,
  ScannedDocumentRecord,
  ScanQuadPoints,
  ScanSignatureOverlay,
} from './offlineDb';
import {uploadBlobToGoogleDrive} from './exporters';

export interface ScanFilterOption {
  id: ScanFilterId;
  label: string;
  shortDesc: string;
}

export const SCAN_FILTER_OPTIONS: ScanFilterOption[] = [
  {id: 'magic_color', label: 'Color Mágico', shortDesc: 'Quita sombras y realza tinta'},
  {id: 'magic_pro', label: 'Magia Pro', shortDesc: 'Acabado escáner blanco puro'},
  {id: 'bw', label: 'Blanco y Negro', shortDesc: 'Texto nítido alto contraste'},
  {id: 'grayscale', label: 'Grises', shortDesc: 'Escala de grises limpia'},
  {id: 'sepia', label: 'Sepia', shortDesc: 'Tono cálido de archivo'},
  {id: 'lighten', label: 'Aclarar', shortDesc: 'Ilumina fotos oscuras'},
  {id: 'original', label: 'Original', shortDesc: 'Sin filtro de color'},
];

export const FULL_FRAME_QUAD: ScanQuadPoints = {
  tl: {x: 0.02, y: 0.02},
  tr: {x: 0.98, y: 0.02},
  br: {x: 0.98, y: 0.98},
  bl: {x: 0.02, y: 0.98},
};

export const DEFAULT_DOCUMENT_QUAD: ScanQuadPoints = {
  tl: {x: 0.08, y: 0.08},
  tr: {x: 0.92, y: 0.08},
  br: {x: 0.92, y: 0.92},
  bl: {x: 0.08, y: 0.92},
};

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
    img.src = src;
  });
}

/**
 * Automatic document edge detector using downscaled luminance + edge energy
 * analysis to locate a bright sheet of paper against a background surface.
 * Returns normalized 0..1 quad corners {tl, tr, br, bl}.
 */
export function detectDocumentQuadFromSource(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
): ScanQuadPoints {
  const srcW =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
      ? source.naturalWidth || source.width
      : source.width;
  const srcH =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
      ? source.naturalHeight || source.height
      : source.height;

  if (!srcW || !srcH) return {...DEFAULT_DOCUMENT_QUAD};

  const targetW = 200;
  const targetH = Math.max(120, Math.round((srcH / srcW) * targetW));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return {...DEFAULT_DOCUMENT_QUAD};

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const {data} = ctx.getImageData(0, 0, targetW, targetH);

  // Build luminance & saturation map (paper tends to be brighter & lower saturation than desk/table)
  const total = targetW * targetH;
  const lum = new Float32Array(total);
  const score = new Float32Array(total);

  let borderSum = 0;
  let borderCount = 0;
  let centerSum = 0;
  let centerCount = 0;

  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const idx = y * targetW + x;
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const yVal = 0.299 * r + 0.587 * g + 0.114 * b;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      lum[idx] = yVal;
      // Paper score rewards higher luminance and lower color saturation
      score[idx] = yVal * (1 - sat * 0.45);

      const isBorder = x < 8 || x >= targetW - 8 || y < 8 || y >= targetH - 8;
      if (isBorder) {
        borderSum += score[idx];
        borderCount++;
      } else if (
        x > targetW * 0.25 &&
        x < targetW * 0.75 &&
        y > targetH * 0.25 &&
        y < targetH * 0.75
      ) {
        centerSum += score[idx];
        centerCount++;
      }
    }
  }

  const borderMean = borderCount > 0 ? borderSum / borderCount : 90;
  const centerMean = centerCount > 0 ? centerSum / centerCount : 170;

  // If contrast between center paper and border background is clear, segment bright paper quad
  const contrastDelta = centerMean - borderMean;
  if (contrastDelta < 18) {
    return {...DEFAULT_DOCUMENT_QUAD};
  }

  const threshold = borderMean + contrastDelta * 0.46;

  // Find extreme points of foreground paper pixels (ignoring 2px outer noise margin)
  let bestTl = {x: targetW * 0.08, y: targetH * 0.08, v: Infinity};
  let bestTr = {x: targetW * 0.92, y: targetH * 0.08, v: -Infinity};
  let bestBr = {x: targetW * 0.92, y: targetH * 0.92, v: -Infinity};
  let bestBl = {x: targetW * 0.08, y: targetH * 0.92, v: -Infinity};

  let fgCount = 0;

  for (let y = 3; y < targetH - 3; y++) {
    for (let x = 3; x < targetW - 3; x++) {
      const idx = y * targetW + x;
      if (score[idx] < threshold) continue;
      // 3x3 local support check to reject isolated specular highlights
      let neighbors = 0;
      if (score[idx - 1] >= threshold) neighbors++;
      if (score[idx + 1] >= threshold) neighbors++;
      if (score[idx - targetW] >= threshold) neighbors++;
      if (score[idx + targetW] >= threshold) neighbors++;
      if (neighbors < 3) continue;

      fgCount++;
      const sum = x + y;
      const diff = x - y;
      if (sum < bestTl.v) bestTl = {x, y, v: sum};
      if (diff > bestTr.v) bestTr = {x, y, v: diff};
      if (sum > bestBr.v) bestBr = {x, y, v: sum};
      if (y - x > bestBl.v) bestBl = {x, y, v: y - x};
    }
  }

  const areaRatio = fgCount / total;
  if (areaRatio < 0.14 || areaRatio > 0.94) {
    return {...DEFAULT_DOCUMENT_QUAD};
  }

  const clamp01 = (v: number) => Math.max(0.015, Math.min(0.985, v));
  const tl = {x: clamp01(bestTl.x / targetW), y: clamp01(bestTl.y / targetH)};
  const tr = {x: clamp01(bestTr.x / targetW), y: clamp01(bestTr.y / targetH)};
  const br = {x: clamp01(bestBr.x / targetW), y: clamp01(bestBr.y / targetH)};
  const bl = {x: clamp01(bestBl.x / targetW), y: clamp01(bestBl.y / targetH)};

  // Sanity-check quad ordering and minimum dimensions
  const topW = tr.x - tl.x;
  const botW = br.x - bl.x;
  const leftH = bl.y - tl.y;
  const rightH = br.y - tr.y;
  if (topW < 0.25 || botW < 0.25 || leftH < 0.25 || rightH < 0.25) {
    return {...DEFAULT_DOCUMENT_QUAD};
  }

  return {tl, tr, br, bl};
}

/**
 * Solves 8x8 linear system Ax = b via Gaussian elimination with partial pivoting
 * to compute the exact 3x3 projective homography from destination rect -> source quad.
 */
function solveHomographyRectToQuad(
  dstW: number,
  dstH: number,
  srcPts: Array<{x: number; y: number}>,
): number[] | null {
  const dstPts = [
    {x: 0, y: 0},
    {x: dstW, y: 0},
    {x: dstW, y: dstH},
    {x: 0, y: dstH},
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcPts[i].x;
    const y = srcPts[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(A[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }
    if (maxVal < 1e-10) return null;
    if (maxRow !== col) {
      [A[col], A[maxRow]] = [A[maxRow], A[col]];
      [b[col], b[maxRow]] = [b[maxRow], b[col]];
    }

    const pivot = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= pivot;
    b[col] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j++) {
        A[row][j] -= factor * A[col][j];
      }
      b[row] -= factor * b[col];
    }
  }

  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

/**
 * Unwarps an angled photograph of a document into a flat rectangular canvas
 * using projective homography + bilinear interpolation.
 */
function warpImagePerspective(
  img: HTMLImageElement,
  quad: ScanQuadPoints,
  maxEdge = 1550,
): HTMLCanvasElement {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;

  // Draw source image onto working canvas (downscale giant 12MP camera captures to ~1800px max for speed)
  const srcScale = Math.min(1, 1850 / Math.max(sw, sh));
  const workW = Math.max(1, Math.round(sw * srcScale));
  const workH = Math.max(1, Math.round(sh * srcScale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = workW;
  srcCanvas.height = workH;
  const srcCtx = srcCanvas.getContext('2d', {willReadFrequently: true})!;
  srcCtx.drawImage(img, 0, 0, workW, workH);

  const pTl = {x: quad.tl.x * workW, y: quad.tl.y * workH};
  const pTr = {x: quad.tr.x * workW, y: quad.tr.y * workH};
  const pBr = {x: quad.br.x * workW, y: quad.br.y * workH};
  const pBl = {x: quad.bl.x * workW, y: quad.bl.y * workH};

  const dist = (a: {x: number; y: number}, b: {x: number; y: number}) =>
    Math.hypot(a.x - b.x, a.y - b.y);

  const rawOutW = Math.max(dist(pTl, pTr), dist(pBl, pBr));
  const rawOutH = Math.max(dist(pTl, pBl), dist(pTr, pBr));
  const outScale = Math.min(1, maxEdge / Math.max(1, rawOutW, rawOutH));

  const dstW = Math.max(120, Math.round(rawOutW * outScale));
  const dstH = Math.max(120, Math.round(rawOutH * outScale));

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dstCtx = dstCanvas.getContext('2d', {willReadFrequently: true})!;

  const H = solveHomographyRectToQuad(dstW, dstH, [pTl, pTr, pBr, pBl]);
  if (!H) {
    dstCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
    return dstCanvas;
  }

  const srcPixels = srcCtx.getImageData(0, 0, workW, workH).data;
  const dstImageData = dstCtx.createImageData(dstW, dstH);
  const dstPixels = dstImageData.data;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  const maxX = workW - 2;
  const maxY = workH - 2;

  for (let y = 0; y < dstH; y++) {
    const rowOff = y * dstW;
    const h1y2 = h1 * y + h2;
    const h4y5 = h4 * y + h5;
    const h7y8 = h7 * y + h8;

    for (let x = 0; x < dstW; x++) {
      const denom = h6 * x + h7y8;
      const sx = (h0 * x + h1y2) / denom;
      const sy = (h3 * x + h4y5) / denom;

      const dIdx = (rowOff + x) * 4;
      if (sx < 0 || sy < 0 || sx > maxX || sy > maxY) {
        dstPixels[dIdx] = 255;
        dstPixels[dIdx + 1] = 255;
        dstPixels[dIdx + 2] = 255;
        dstPixels[dIdx + 3] = 255;
        continue;
      }

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const fx1 = 1 - fx;
      const fy1 = 1 - fy;

      const w00 = fx1 * fy1;
      const w10 = fx * fy1;
      const w01 = fx1 * fy;
      const w11 = fx * fy;

      const i00 = (y0 * workW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + workW * 4;
      const i11 = i01 + 4;

      dstPixels[dIdx] =
        srcPixels[i00] * w00 +
        srcPixels[i10] * w10 +
        srcPixels[i01] * w01 +
        srcPixels[i11] * w11;
      dstPixels[dIdx + 1] =
        srcPixels[i00 + 1] * w00 +
        srcPixels[i10 + 1] * w10 +
        srcPixels[i01 + 1] * w01 +
        srcPixels[i11 + 1] * w11;
      dstPixels[dIdx + 2] =
        srcPixels[i00 + 2] * w00 +
        srcPixels[i10 + 2] * w10 +
        srcPixels[i01 + 2] * w01 +
        srcPixels[i11 + 2] * w11;
      dstPixels[dIdx + 3] = 255;
    }
  }

  dstCtx.putImageData(dstImageData, 0, 0);
  return dstCanvas;
}

function rotateCanvas(src: HTMLCanvasElement, rotation: 0 | 90 | 180 | 270): HTMLCanvasElement {
  if (rotation === 0) return src;
  const out = document.createElement('canvas');
  const swap = rotation === 90 || rotation === 270;
  out.width = swap ? src.height : src.width;
  out.height = swap ? src.width : src.height;
  const ctx = out.getContext('2d')!;
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

/**
 * Builds an integral image (summed-area table) over a single-channel luminance buffer
 * for O(1) local shadow/illumination estimation per pixel.
 */
function buildIntegralImage(gray: Uint8Array, w: number, h: number): Float64Array {
  const stride = w + 1;
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const gRow = (y - 1) * w;
    const sRow = y * stride;
    const sPrev = (y - 1) * stride;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[gRow + (x - 1)];
      sat[sRow + x] = sat[sPrev + x] + rowSum;
    }
  }
  return sat;
}

function boxMean(sat: Float64Array, w: number, h: number, cx: number, cy: number, radius: number): number {
  const x0 = Math.max(0, cx - radius);
  const y0 = Math.max(0, cy - radius);
  const x1 = Math.min(w, cx + radius + 1);
  const y1 = Math.min(h, cy + radius + 1);
  const stride = w + 1;
  const sum =
    sat[y1 * stride + x1] -
    sat[y0 * stride + x1] -
    sat[y1 * stride + x0] +
    sat[y0 * stride + x0];
  const count = Math.max(1, (x1 - x0) * (y1 - y0));
  return sum / count;
}

/**
 * Applies CamScanner-style document enhancement filters pixel-by-pixel:
 * - magic_color: illumination shadow flattening + vibrant color ink + white paper lift
 * - magic_pro: aggressive shadow & crease removal + crisp white paper + deep ink
 * - bw: adaptive local Sauvola-style thresholding (sharp black text on pure white)
 * - grayscale: shadow-leveled crisp grayscale
 * - sepia: archival warm sepia
 * - lighten: brightens dark scans cleanly
 * - original: untouched color with user brightness/contrast
 */
function applyScannerFilterToCanvas(
  canvas: HTMLCanvasElement,
  filter: ScanFilterId,
  brightness = 0, // -50..50
  contrast = 0, // -50..50
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;

  const needsIntegral =
    filter === 'magic_color' ||
    filter === 'magic_pro' ||
    filter === 'bw' ||
    filter === 'grayscale';

  let sat: Float64Array | null = null;
  let gray: Uint8Array | null = null;

  if (needsIntegral) {
    gray = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      const p = i * 4;
      gray[i] = (0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]) | 0;
    }
    sat = buildIntegralImage(gray, w, h);
  }

  const radius = Math.max(14, Math.min(48, Math.round(Math.min(w, h) * 0.036)));
  const bShift = brightness * 1.8;
  const cFactor = (259 * (contrast * 2.1 + 255)) / (255 * (259 - contrast * 2.1));

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const idx = rowOff + x;
      const p = idx * 4;
      let r = d[p];
      let g = d[p + 1];
      let b = d[p + 2];

      if (filter === 'bw' && sat && gray) {
        const local = boxMean(sat, w, h, x, y, radius);
        const lum = gray[idx];
        // Adaptive threshold: suppresses shadows while keeping crisp fine text
        const thresh = local * 0.88 - 5 - brightness * 0.35;
        const val = lum < thresh ? 12 : 255;
        r = val;
        g = val;
        b = val;
      } else if (filter === 'magic_pro' && sat && gray) {
        const local = Math.max(68, boxMean(sat, w, h, x, y, radius));
        const gain = 252 / local;
        // Flat-field normalize RGB
        r = r * gain;
        g = g * gain;
        b = b * gain;
        const lNorm = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lNorm > 205) {
          // Lift paper background softly toward pure white
          const t = Math.min(1, (lNorm - 205) / 36);
          r = r + (255 - r) * t;
          g = g + (255 - g) * t;
          b = b + (255 - b) * t;
        } else {
          // Deepen ink & boost saturation for stamps/logos
          const mean = (r + g + b) / 3;
          r = mean + (r - mean) * 1.28;
          g = mean + (g - mean) * 1.28;
          b = mean + (b - mean) * 1.28;
          r = (r - 128) * 1.28 + 116;
          g = (g - 128) * 1.28 + 116;
          b = (b - 128) * 1.28 + 116;
        }
      } else if (filter === 'magic_color' && sat && gray) {
        const local = Math.max(72, boxMean(sat, w, h, x, y, radius));
        const gain = Math.min(2.6, 246 / local);
        r = r * gain;
        g = g * gain;
        b = b * gain;
        const lNorm = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lNorm > 218) {
          const t = Math.min(1, (lNorm - 218) / 32);
          r = r + (255 - r) * t;
          g = g + (255 - g) * t;
          b = b + (255 - b) * t;
        } else {
          const mean = (r + g + b) / 3;
          r = mean + (r - mean) * 1.22;
          g = mean + (g - mean) * 1.22;
          b = mean + (b - mean) * 1.22;
          r = (r - 128) * 1.16 + 124;
          g = (g - 128) * 1.16 + 124;
          b = (b - 128) * 1.16 + 124;
        }
      } else if (filter === 'grayscale' && sat && gray) {
        const local = Math.max(75, boxMean(sat, w, h, x, y, radius));
        const norm = (gray[idx] * 242) / local;
        const stretched = (norm - 128) * 1.22 + 128;
        r = stretched;
        g = stretched;
        b = stretched;
      } else if (filter === 'sepia') {
        const tr = 0.393 * r + 0.769 * g + 0.189 * b;
        const tg = 0.349 * r + 0.686 * g + 0.168 * b;
        const tb = 0.272 * r + 0.534 * g + 0.131 * b;
        r = (tr - 128) * 1.12 + 132;
        g = (tg - 128) * 1.12 + 130;
        b = (tb - 128) * 1.12 + 124;
      } else if (filter === 'lighten') {
        r = Math.pow(r / 255, 0.72) * 255 * 1.05;
        g = Math.pow(g / 255, 0.72) * 255 * 1.05;
        b = Math.pow(b / 255, 0.72) * 255 * 1.05;
      }

      // User fine brightness & contrast adjustments (skip for binary B&W which already folds brightness)
      if (filter !== 'bw' && (brightness !== 0 || contrast !== 0)) {
        r = cFactor * (r + bShift - 128) + 128;
        g = cFactor * (g + bShift - 128) + 128;
        b = cFactor * (b + bShift - 128) + 128;
      }

      d[p] = clampByte(r);
      d[p + 1] = clampByte(g);
      d[p + 2] = clampByte(b);
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Full pipeline: perspective unwarp -> rotation -> filter -> optional electronic signature
 * Returns clean JPEG data URL with ZERO watermark.
 */
export async function renderScannedPageDataUrl(options: {
  rawDataUrl: string;
  quad: ScanQuadPoints;
  filter: ScanFilterId;
  rotation: 0 | 90 | 180 | 270;
  brightness?: number;
  contrast?: number;
  signature?: ScanSignatureOverlay | null;
  maxEdge?: number;
}): Promise<string> {
  const img = await loadImageElement(options.rawDataUrl);
  let canvas = warpImagePerspective(img, options.quad, options.maxEdge ?? 1550);
  canvas = rotateCanvas(canvas, options.rotation);
  applyScannerFilterToCanvas(
    canvas,
    options.filter,
    options.brightness ?? 0,
    options.contrast ?? 0,
  );

  if (options.signature?.dataUrl) {
    try {
      const sigImg = await loadImageElement(options.signature.dataUrl);
      const ctx = canvas.getContext('2d')!;
      const sigW = canvas.width * (options.signature.widthPct / 100);
      const aspect = (sigImg.naturalHeight || 1) / Math.max(1, sigImg.naturalWidth || 1);
      const sigH = sigW * aspect;
      const sigX = (options.signature.xPct / 100) * canvas.width - sigW / 2;
      const sigY = (options.signature.yPct / 100) * canvas.height - sigH / 2;
      ctx.drawImage(sigImg, sigX, sigY, sigW, sigH);
    } catch {
      // ignore signature load errors
    }
  }

  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * Composes front + back sides of an ID card / Cédula cleanly centered onto one A4 page.
 */
export async function composeDualIdCardPage(
  frontDataUrl: string,
  backDataUrl: string,
): Promise<string> {
  const [frontImg, backImg] = await Promise.all([
    loadImageElement(frontDataUrl),
    loadImageElement(backDataUrl),
  ]);

  const pageW = 1240;
  const pageH = 1754; // A4 proportion @ ~150 DPI
  const canvas = document.createElement('canvas');
  canvas.width = pageW;
  canvas.height = pageH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pageW, pageH);

  const drawCard = (img: HTMLImageElement, centerY: number) => {
    const maxW = pageW * 0.72;
    const maxH = pageH * 0.34;
    const scale = Math.min(maxW / img.width, maxH / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const x = (pageW - dw) / 2;
    const y = centerY - dh / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.10)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, dw, dh);
    ctx.restore();

    ctx.drawImage(img, x, y, dw, dh);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, dw, dh);
  };

  drawCard(frontImg, pageH * 0.29);
  drawCard(backImg, pageH * 0.71);

  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Generates a 100% clean, watermark-free multi-page PDF from a scanned document.
 */
export async function buildCleanScannedPdfBlob(doc: ScannedDocumentRecord): Promise<Blob> {
  if (!doc.pages || doc.pages.length === 0) {
    throw new Error('El documento no tiene páginas para exportar.');
  }

  let pdf: jsPDF | null = null;

  for (let i = 0; i < doc.pages.length; i++) {
    const page = doc.pages[i];
    const img = await loadImageElement(page.processedDataUrl);
    const iw = img.naturalWidth || img.width || 1000;
    const ih = img.naturalHeight || img.height || 1400;
    const isLandscape = iw > ih * 1.05;

    if (doc.pageSize === 'fit') {
      // Exact aspect fit in mm (based on 150 DPI equivalent)
      const mmW = Math.max(60, Math.round((iw / 150) * 25.4));
      const mmH = Math.max(60, Math.round((ih / 150) * 25.4));
      if (!pdf) {
        pdf = new jsPDF({
          orientation: mmW > mmH ? 'landscape' : 'portrait',
          unit: 'mm',
          format: [mmW, mmH],
        });
      } else {
        pdf.addPage([mmW, mmH], mmW > mmH ? 'landscape' : 'portrait');
      }
      pdf.addImage(page.processedDataUrl, 'JPEG', 0, 0, mmW, mmH, undefined, 'FAST');
    } else {
      const format = doc.pageSize === 'letter' ? 'letter' : 'a4';
      const orient = isLandscape ? 'landscape' : 'portrait';
      if (!pdf) {
        pdf = new jsPDF({orientation: orient, unit: 'mm', format});
      } else {
        pdf.addPage(format, orient);
      }

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 4; // Crisp subtle 4mm print margin
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const scale = Math.min(availW / iw, availH / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const x = (pageW - dw) / 2;
      const y = (pageH - dh) / 2;

      pdf.addImage(page.processedDataUrl, 'JPEG', x, y, dw, dh, undefined, 'FAST');
    }
  }

  return pdf!.output('blob');
}

export async function buildScannedImagesZipBlob(doc: ScannedDocumentRecord): Promise<Blob> {
  const zip = new JSZip();
  const safeBase = sanitizePdfFilename(doc.title || 'Documento');
  for (let i = 0; i < doc.pages.length; i++) {
    const res = await fetch(doc.pages[i].processedDataUrl);
    const blob = await res.blob();
    zip.file(`${safeBase}_pag_${String(i + 1).padStart(2, '0')}.jpg`, blob);
  }
  if (doc.ocrCombinedText?.trim()) {
    zip.file(`${safeBase}_OCR.txt`, doc.ocrCombinedText.trim());
  }
  return await zip.generateAsync({type: 'blob'});
}

export function sanitizePdfFilename(title: string): string {
  const clean = (title || 'Documento_Escaneado')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return clean || 'Documento_Escaneado';
}

export async function uploadScannedPdfToGoogleDrive(
  accessToken: string,
  doc: ScannedDocumentRecord,
  pdfBlob: Blob,
): Promise<{fileId: string; webViewLink: string}> {
  const fileName = `${sanitizePdfFilename(doc.title)}.pdf`;
  return await uploadBlobToGoogleDrive(accessToken, 'Escáner PDF', fileName, pdfBlob);
}

/**
 * Calls server-side Gemini OCR endpoint (/api/scanner/ocr) to extract clean text.
 */
export async function extractScannerOcrText(
  imageDataUrl: string,
): Promise<{text: string; detectedLanguage?: string; documentType?: string}> {
  const response = await fetch('/api/scanner/ocr', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      imageBase64: imageDataUrl,
      mimeType: 'image/jpeg',
    }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    text?: string;
    detectedLanguage?: string;
    documentType?: string;
    error?: string;
  };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'No se pudo extraer texto (OCR).');
  }
  return {
    text: data.text || '',
    detectedLanguage: data.detectedLanguage,
    documentType: data.documentType,
  };
}

/**
 * Hashes a 4+ digit PIN locally using Web Crypto SHA-256 (never stored in plaintext).
 */
export async function hashScannerPin(pin: string): Promise<string> {
  const payload = `geocam-scanner-pin-v1:${pin.trim()}`;
  const bytes = new TextEncoder().encode(payload);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
