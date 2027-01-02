import type {
  CameraFilterOption,
  CameraSettings,
  MonoOpticalFilter,
  ToneStrengthOption,
  ToneTintOption,
} from '../types/geocam';

export type CanonicalCameraStyleId =
  | 'standard'
  | 'vivid'
  | 'natural'
  | 'portrait'
  | 'neutral'
  | 'bw'
  | 'sepia';

export interface CameraStyleProfile {
  id: CanonicalCameraStyleId;
  label: string;
  shortLabel: string;
  description: string;
  swatch: string;
}

export const CAMERA_STYLE_PROFILES: CameraStyleProfile[] = [
  {
    id: 'standard',
    label: 'Estándar',
    shortLabel: 'Estándar',
    description: 'Contraste marcado y color equilibrado para todo uso.',
    swatch: 'linear-gradient(135deg, #0ea5e9 0%, #22c55e 52%, #f59e0b 100%)',
  },
  {
    id: 'vivid',
    label: 'Vívido / Paisaje',
    shortLabel: 'Vívido',
    description: 'Sube la fuerza de verdes y azules para cielos, fachadas y atardeceres.',
    swatch: 'linear-gradient(135deg, #0284c7 0%, #10b981 50%, #f97316 100%)',
  },
  {
    id: 'natural',
    label: 'Fiel / Natural',
    shortLabel: 'Natural',
    description: 'Reproduce tonos fieles a la luz del día (5.200 K) sin saturación extra.',
    swatch: 'linear-gradient(135deg, #64748b 0%, #94a3b8 50%, #cbd5e1 100%)',
  },
  {
    id: 'portrait',
    label: 'Retrato',
    shortLabel: 'Retrato',
    description: 'Suaviza la piel hacia matices rosados y cálidos luminosos.',
    swatch: 'linear-gradient(135deg, #fda4af 0%, #fdba74 52%, #fef08a 100%)',
  },
  {
    id: 'neutral',
    label: 'Neutro / Plano',
    shortLabel: 'Neutro',
    description: 'Baja el contraste y la saturación para dejar amplio margen de edición.',
    swatch: 'linear-gradient(135deg, #94a3b8 0%, #cbd5e1 50%, #e2e8f0 100%)',
  },
  {
    id: 'bw',
    label: 'Blanco y negro',
    shortLabel: 'B&N',
    description: 'Monocromo con filtros ópticos (amarillo, naranja, rojo o verde).',
    swatch: 'linear-gradient(135deg, #0f172a 0%, #64748b 50%, #f8fafc 100%)',
  },
  {
    id: 'sepia',
    label: 'Sepia y virados',
    shortLabel: 'Sepia',
    description: 'Parte del blanco y negro y añade un tinte cálido sepia o virado de color.',
    swatch: 'linear-gradient(135deg, #78350f 0%, #b45309 50%, #fde68a 100%)',
  },
];

export const MONO_OPTICAL_FILTER_OPTIONS: Array<{
  id: MonoOpticalFilter;
  label: string;
  dotColor: string;
  hint: string;
}> = [
  {id: 'none', label: 'Sin filtro', dotColor: '#94A3B8', hint: 'Monocromo equilibrado'},
  {id: 'yellow', label: 'Amarillo', dotColor: '#FACC15', hint: 'Aclara cálidos, cielo suave'},
  {id: 'orange', label: 'Naranja', dotColor: '#F97316', hint: 'Realza nubes y texturas'},
  {id: 'red', label: 'Rojo', dotColor: '#EF4444', hint: 'Cielos dramáticos oscuros'},
  {id: 'green', label: 'Verde', dotColor: '#22C55E', hint: 'Aclara follaje y piel'},
];

export const TONE_TINT_OPTIONS: Array<{
  id: ToneTintOption;
  label: string;
  dotColor: string;
}> = [
  {id: 'sepia', label: 'Sepia', dotColor: '#B45309'},
  {id: 'blue', label: 'Azul frío', dotColor: '#2563EB'},
  {id: 'purple', label: 'Púrpura', dotColor: '#7C3AED'},
  {id: 'green', label: 'Verde', dotColor: '#059669'},
];

export const TONE_STRENGTH_OPTIONS: Array<{id: ToneStrengthOption; label: string}> = [
  {id: 'soft', label: 'Suave'},
  {id: 'strong', label: 'Marcado'},
];

export function normalizeCameraStyleId(filter?: CameraFilterOption): CanonicalCameraStyleId {
  switch (filter) {
    case 'vivid':
      return 'vivid';
    case 'natural':
    case 'none':
      return 'natural';
    case 'portrait':
    case 'warm':
      return 'portrait';
    case 'neutral':
    case 'cool':
      return 'neutral';
    case 'bw':
    case 'document':
      return 'bw';
    case 'sepia':
      return 'sepia';
    case 'standard':
    case 'contrast':
    default:
      return 'standard';
  }
}

export function getCameraStyleProfile(filter?: CameraFilterOption): CameraStyleProfile {
  const id = normalizeCameraStyleId(filter);
  return CAMERA_STYLE_PROFILES.find((p) => p.id === id) || CAMERA_STYLE_PROFILES[0];
}

/**
 * Returns a 20-number SVG feColorMatrix (4x5 row-major) when the active style
 * requires exact optical channel weighting (B&W optical filters) or monochrome
 * duotone toning (Sepia & Virados). Returns null for pure CSS styles.
 */
export function getCameraStyleColorMatrix(
  filter?: CameraFilterOption,
  monoFilter: MonoOpticalFilter = 'none',
  toneTint: ToneTintOption = 'sepia',
  toneStrength: ToneStrengthOption = 'strong',
): number[] | null {
  const styleId = normalizeCameraStyleId(filter);

  if (styleId === 'bw') {
    let rw = 0.299;
    let gw = 0.587;
    let bw = 0.114;
    let contrast = 1.18;
    switch (monoFilter) {
      case 'yellow':
        rw = 0.44;
        gw = 0.5;
        bw = 0.06;
        contrast = 1.2;
        break;
      case 'orange':
        rw = 0.62;
        gw = 0.35;
        bw = 0.03;
        contrast = 1.26;
        break;
      case 'red':
        rw = 0.82;
        gw = 0.16;
        bw = 0.02;
        contrast = 1.32;
        break;
      case 'green':
        rw = 0.14;
        gw = 0.78;
        bw = 0.08;
        contrast = 1.18;
        break;
      default:
        break;
    }
    const offset = 0.5 * (1 - contrast);
    const r = rw * contrast;
    const g = gw * contrast;
    const b = bw * contrast;
    return [
      r, g, b, 0, offset,
      r, g, b, 0, offset,
      r, g, b, 0, offset,
      0, 0, 0, 1, 0,
    ];
  }

  if (styleId === 'sepia') {
    // Base monochrome luminance (Rec.709) tinted toward chosen tone
    const lr = 0.299;
    const lg = 0.587;
    const lb = 0.114;
    const amount = toneStrength === 'soft' ? 0.48 : 0.92;

    // Target RGB tint multipliers + subtle shadow lift for authentic darkroom toning
    let tr = 1.16;
    let tg = 0.98;
    let tb = 0.72;
    let or = 0.05;
    let og = 0.02;
    let ob = -0.02;

    switch (toneTint) {
      case 'blue':
        tr = 0.78;
        tg = 0.96;
        tb = 1.24;
        or = -0.02;
        og = 0.01;
        ob = 0.07;
        break;
      case 'purple':
        tr = 1.1;
        tg = 0.84;
        tb = 1.18;
        or = 0.04;
        og = -0.01;
        ob = 0.06;
        break;
      case 'green':
        tr = 0.82;
        tg = 1.14;
        tb = 0.88;
        or = -0.01;
        og = 0.04;
        ob = 0.0;
        break;
      case 'sepia':
      default:
        break;
    }

    const mr = 1 + (tr - 1) * amount;
    const mg = 1 + (tg - 1) * amount;
    const mb = 1 + (tb - 1) * amount;
    const cr = 1.06; // subtle print contrast
    const baseOff = 0.5 * (1 - cr);

    return [
      lr * mr * cr, lg * mr * cr, lb * mr * cr, 0, baseOff + or * amount,
      lr * mg * cr, lg * mg * cr, lb * mg * cr, 0, baseOff + og * amount,
      lr * mb * cr, lg * mb * cr, lb * mb * cr, 0, baseOff + ob * amount,
      0, 0, 0, 1, 0,
    ];
  }

  return null;
}

export function getCameraStyleCssFilter(
  filter?: CameraFilterOption,
  monoFilter: MonoOpticalFilter = 'none',
  toneTint: ToneTintOption = 'sepia',
  toneStrength: ToneStrengthOption = 'strong',
): string {
  const styleId = normalizeCameraStyleId(filter);
  switch (styleId) {
    case 'standard':
      return 'contrast(1.09) saturate(1.07)';
    case 'vivid':
      return 'saturate(1.42) contrast(1.12) brightness(1.02)';
    case 'natural':
      return 'none';
    case 'portrait':
      return 'brightness(1.05) contrast(0.96) saturate(1.12) sepia(0.11) hue-rotate(-5deg)';
    case 'neutral':
      return 'contrast(0.86) saturate(0.84) brightness(1.02)';
    case 'bw':
      return monoFilter === 'none' ? 'grayscale(1) contrast(1.18)' : 'grayscale(1) contrast(1.24)';
    case 'sepia':
      if (toneTint === 'sepia') {
        return toneStrength === 'soft'
          ? 'grayscale(0.75) sepia(0.45) contrast(1.05)'
          : 'sepia(0.9) contrast(1.08) brightness(0.98)';
      }
      return 'grayscale(1) contrast(1.06)';
    default:
      return 'none';
  }
}

export function getLiveVideoStyleFilter(
  settings: Pick<CameraSettings, 'filter' | 'monoFilter' | 'toneTint' | 'toneStrength'>,
  svgFilterId = 'geocam-live-style-filter',
): {cssFilter: string; matrixString: string | null} {
  const matrix = getCameraStyleColorMatrix(
    settings.filter,
    settings.monoFilter || 'none',
    settings.toneTint || 'sepia',
    settings.toneStrength || 'strong',
  );
  if (matrix) {
    return {
      cssFilter: `url(#${svgFilterId})`,
      matrixString: matrix.map((n) => n.toFixed(4)).join(' '),
    };
  }
  return {
    cssFilter: getCameraStyleCssFilter(
      settings.filter,
      settings.monoFilter,
      settings.toneTint,
      settings.toneStrength,
    ),
    matrixString: null,
  };
}

/**
 * Applies the exact 4x5 RGB color matrix directly to the canvas pixel buffer
 * so optical B&W filters (yellow/orange/red/green) and virados (sepia/blue/purple/green)
 * bake identically into captured JPEGs and recorded video frames on every browser/WebView.
 */
export function applyCameraStyleMatrixToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: Pick<CameraSettings, 'filter' | 'monoFilter' | 'toneTint' | 'toneStrength'>,
): void {
  const matrix = getCameraStyleColorMatrix(
    settings.filter,
    settings.monoFilter || 'none',
    settings.toneTint || 'sepia',
    settings.toneStrength || 'strong',
  );
  if (!matrix) return;

  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const m0 = matrix[0], m1 = matrix[1], m2 = matrix[2], m4 = matrix[4] * 255;
    const m5 = matrix[5], m6 = matrix[6], m7 = matrix[7], m9 = matrix[9] * 255;
    const m10 = matrix[10], m11 = matrix[11], m12 = matrix[12], m14 = matrix[14] * 255;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const nr = r * m0 + g * m1 + b * m2 + m4;
      const ng = r * m5 + g * m6 + b * m7 + m9;
      const nb = r * m10 + g * m11 + b * m12 + m14;
      data[i] = nr < 0 ? 0 : nr > 255 ? 255 : nr;
      data[i + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
      data[i + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore tainted canvas errors if any
  }
}

export function getActiveCameraStyleSummary(
  settings: Pick<CameraSettings, 'filter' | 'monoFilter' | 'toneTint' | 'toneStrength'>,
): string {
  const profile = getCameraStyleProfile(settings.filter);
  if (profile.id === 'bw') {
    const opt = MONO_OPTICAL_FILTER_OPTIONS.find((o) => o.id === (settings.monoFilter || 'none'));
    return opt && opt.id !== 'none' ? `B&N · ${opt.label}` : 'B&N';
  }
  if (profile.id === 'sepia') {
    const tint = TONE_TINT_OPTIONS.find((o) => o.id === (settings.toneTint || 'sepia'));
    const str = settings.toneStrength === 'soft' ? 'Suave' : 'Marcado';
    return `${tint?.label || 'Sepia'} · ${str}`;
  }
  return profile.shortLabel;
}
