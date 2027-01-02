import PptxGenJS from 'pptxgenjs';

export type CostaSurMarca = 'POPSY' | 'JUAN_VALDEZ';
export type CostaSurRol = 'LIDER' | 'ADMIN';
export type CostaSurEstadoFoto = 'PENDIENTE' | 'APROBADA' | 'DEVUELTA' | 'NO_APLICA';

export interface CostaSurPdv {
  codigo_pdv: string;
  nombre_pdv: string;
  ciudad: string;
  tiene_parque: boolean;
  palabras_clave_ocr?: string;
  marca: CostaSurMarca;
  nombre_marca_agua?: string;
  direccion_oficial?: string;
  codigo_postal?: string;
}

export interface CostaSurPhotoRecord {
  id_registro: string;
  periodo: string;
  codigo_pdv: string;
  nombre_pdv: string;
  ranura: string;
  marca: CostaSurMarca;
  estado: CostaSurEstadoFoto;
  observacion?: string;
  observacion_admin?: string;
  drive_file_id?: string;
  drive_url?: string;
  thumbnail_url?: string;
  local_data_url?: string;
  rotacion_deg?: number;
  codigo_verificacion?: string;
  gps?: string;
  plus_code?: string;
  precision_gps_m?: number | string | null;
  origen_app?: string;
  ancho_px?: number;
  alto_px?: number;
  fecha_subida?: string;
}

export interface CostaSurSessionConfig {
  tituloPortadaDefault: string;
  modoEstrictoHorizontal: boolean;
  permitirEliminarLider: boolean;
}

export interface CostaSurSessionData {
  rol: CostaSurRol;
  periodo: string;
  ventanaAbierta: boolean;
  config: CostaSurSessionConfig;
  pdv?: CostaSurPdv;
  pdvs?: CostaSurPdv[];
  fotos: CostaSurPhotoRecord[];
}

export interface CostaSurEmissionStatus {
  emitida: boolean;
  periodo: string;
  nombreArchivo?: string;
  driveUrl?: string;
  fechaEmision?: string;
  totalDiapositivas?: number;
}

export interface CostaSurSlotDefinition {
  ranura: string;
  shortLabel: string;
  required: boolean;
  hint: string;
  recommendedOrientation: 'horizontal' | 'any';
}

export const COSTA_SUR_SLOTS: CostaSurSlotDefinition[] = [
  {
    ranura: 'Aviso noche - Frente',
    shortLabel: 'Aviso Frente (Noche)',
    required: true,
    hint: 'Foto horizontal nocturna de frente al aviso iluminado del punto de venta.',
    recommendedOrientation: 'horizontal',
  },
  {
    ranura: 'Aviso noche - Lateral 1',
    shortLabel: 'Aviso Lateral 1 (Noche)',
    required: true,
    hint: 'Foto horizontal nocturna del costado izquierdo del aviso iluminado.',
    recommendedOrientation: 'horizontal',
  },
  {
    ranura: 'Aviso noche - Lateral 2',
    shortLabel: 'Aviso Lateral 2 (Noche)',
    required: true,
    hint: 'Foto horizontal nocturna del costado derecho del aviso iluminado.',
    recommendedOrientation: 'horizontal',
  },
  {
    ranura: 'Zona experiencia (sillas unicolor)',
    shortLabel: 'Zona Experiencia',
    required: false,
    hint: 'Sillas unicolor y zona de mesas limpias. Si el punto no cuenta con zona, marca "No aplica".',
    recommendedOrientation: 'any',
  },
  {
    ranura: 'Parque infantil',
    shortLabel: 'Parque Infantil',
    required: false,
    hint: 'Evidencia del parque infantil (si el punto cuenta con él). De lo contrario marca "No aplica".',
    recommendedOrientation: 'any',
  },
];

export const COSTA_SUR_ALL_SLOT_NAMES: string[] = [
  ...COSTA_SUR_SLOTS.map((s) => s.ranura),
  'Evidencia adicional',
];

export const DEFAULT_COSTA_SUR_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbyGcOPfQP09EIymtrATCUZjOe65q6J8sAtf32p36j-D38l0mXHu3RAai-ugYOAWjXb1/exec';

const SCRIPT_URL_STORAGE_KEY = 'geocam_costa_sur_script_url_v1';
const LOCAL_MODE_SENTINEL = '__LOCAL__';
const LOCAL_ALBUM_STORAGE_KEY = 'geocam_costa_sur_local_album_v1';

export const DEFAULT_LOCAL_PDVS: CostaSurPdv[] = [
  {
    codigo_pdv: 'PY-MON-01',
    nombre_pdv: 'Popsy Alamedas del Sinú',
    ciudad: 'Montería',
    tiene_parque: true,
    palabras_clave_ocr: 'popsy, alamedas, sinu, monteria, calle 44',
    marca: 'POPSY',
    nombre_marca_agua: 'Popsy Alamedas Del Sinu',
    direccion_oficial: 'C.C. Alamedas del Sinú, Montería',
    codigo_postal: '230002',
  },
  {
    codigo_pdv: 'PY-MON-02',
    nombre_pdv: 'Popsy Buenavista Montería',
    ciudad: 'Montería',
    tiene_parque: false,
    palabras_clave_ocr: 'popsy, buenavista, monteria',
    marca: 'POPSY',
    nombre_marca_agua: 'Popsy Buenavista Monteria',
    direccion_oficial: 'C.C. Buenavista, Montería',
    codigo_postal: '230001',
  },
  {
    codigo_pdv: 'PY-SIN-01',
    nombre_pdv: 'Popsy Guacarí Sincelejo',
    ciudad: 'Sincelejo',
    tiene_parque: true,
    palabras_clave_ocr: 'popsy, guacari, sincelejo',
    marca: 'POPSY',
    nombre_marca_agua: 'Popsy Guacari Sincelejo',
    direccion_oficial: 'C.C. Guacarí, Sincelejo',
    codigo_postal: '700001',
  },
  {
    codigo_pdv: 'JV-MON-01',
    nombre_pdv: 'Juan Valdez Alamedas Montería',
    ciudad: 'Montería',
    tiene_parque: false,
    palabras_clave_ocr: 'juan valdez, alamedas, monteria',
    marca: 'JUAN_VALDEZ',
    nombre_marca_agua: 'Juan Valdez Alamedas',
    direccion_oficial: 'C.C. Alamedas del Sinú, Montería',
    codigo_postal: '230002',
  },
  {
    codigo_pdv: 'JV-MON-02',
    nombre_pdv: 'Juan Valdez Buenavista Montería',
    ciudad: 'Montería',
    tiene_parque: false,
    palabras_clave_ocr: 'juan valdez, buenavista, monteria',
    marca: 'JUAN_VALDEZ',
    nombre_marca_agua: 'Juan Valdez Buenavista',
    direccion_oficial: 'C.C. Buenavista, Montería',
    codigo_postal: '230001',
  },
  {
    codigo_pdv: 'JV-SIN-01',
    nombre_pdv: 'Juan Valdez Guacarí Sincelejo',
    ciudad: 'Sincelejo',
    tiene_parque: false,
    palabras_clave_ocr: 'juan valdez, guacari, sincelejo',
    marca: 'JUAN_VALDEZ',
    nombre_marca_agua: 'Juan Valdez Guacari',
    direccion_oficial: 'C.C. Guacarí, Sincelejo',
    codigo_postal: '700001',
  },
];

export function getCurrentPeriodoYm(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatPeriodoLabelEs(periodo: string): string {
  const [yStr, mStr] = (periodo || getCurrentPeriodoYm()).split('-');
  const months = [
    'ENERO',
    'FEBRERO',
    'MARZO',
    'ABRIL',
    'MAYO',
    'JUNIO',
    'JULIO',
    'AGOSTO',
    'SEPTIEMBRE',
    'OCTUBRE',
    'NOVIEMBRE',
    'DICIEMBRE',
  ];
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  return `${months[mIdx] || 'MES'} ${yStr || new Date().getFullYear()}`;
}

export function getCostaSurScriptUrl(): string {
  try {
    const raw = localStorage.getItem(SCRIPT_URL_STORAGE_KEY);
    if (raw === null) return DEFAULT_COSTA_SUR_SCRIPT_URL;
    const trimmed = raw.trim();
    if (trimmed === LOCAL_MODE_SENTINEL) return '';
    return trimmed || DEFAULT_COSTA_SUR_SCRIPT_URL;
  } catch {
    return DEFAULT_COSTA_SUR_SCRIPT_URL;
  }
}

export function isUsingDefaultCostaSurUrl(): boolean {
  return getCostaSurScriptUrl() === DEFAULT_COSTA_SUR_SCRIPT_URL;
}

export function setCostaSurScriptUrl(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) {
      localStorage.setItem(SCRIPT_URL_STORAGE_KEY, LOCAL_MODE_SENTINEL);
    } else if (clean === DEFAULT_COSTA_SUR_SCRIPT_URL) {
      localStorage.removeItem(SCRIPT_URL_STORAGE_KEY);
    } else {
      localStorage.setItem(SCRIPT_URL_STORAGE_KEY, clean);
    }
  } catch {
    // ignore storage errors
  }
}

export function resetToDefaultCostaSurUrl(): string {
  try {
    localStorage.removeItem(SCRIPT_URL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_COSTA_SUR_SCRIPT_URL;
}

export function isValidCostaSurScriptUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host !== 'script.google.com' && host !== 'script.googleusercontent.com') return false;
    return u.pathname.startsWith('/macros/') || u.pathname.startsWith('/a/');
  } catch {
    return false;
  }
}

interface LocalAlbumStore {
  fotos: CostaSurPhotoRecord[];
  emission?: CostaSurEmissionStatus | null;
}

function readLocalStore(): LocalAlbumStore {
  try {
    const raw = localStorage.getItem(LOCAL_ALBUM_STORAGE_KEY);
    if (!raw) return {fotos: [], emission: null};
    const parsed = JSON.parse(raw) as Partial<LocalAlbumStore>;
    return {
      fotos: Array.isArray(parsed.fotos) ? parsed.fotos : [],
      emission: parsed.emission || null,
    };
  } catch {
    return {fotos: [], emission: null};
  }
}

function writeLocalStore(store: LocalAlbumStore): void {
  try {
    localStorage.setItem(LOCAL_ALBUM_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // If localStorage quota is tight, drop oldest local_data_url thumbnails beyond 18 entries
    try {
      const trimmed: LocalAlbumStore = {
        ...store,
        fotos: store.fotos.slice(0, 18),
      };
      localStorage.setItem(LOCAL_ALBUM_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore
    }
  }
}

export function getLocalAlbumPhotos(): CostaSurPhotoRecord[] {
  return readLocalStore().fotos;
}

export function saveLocalAlbumPhoto(record: CostaSurPhotoRecord): CostaSurPhotoRecord[] {
  const store = readLocalStore();
  const next = [record, ...store.fotos.filter((f) => f.id_registro !== record.id_registro)];
  writeLocalStore({...store, fotos: next});
  return next;
}

export function deleteLocalAlbumPhoto(idRegistro: string): CostaSurPhotoRecord[] {
  const store = readLocalStore();
  const next = store.fotos.filter((f) => f.id_registro !== idRegistro);
  writeLocalStore({...store, fotos: next});
  return next;
}

export function updateLocalAlbumPhotoStatus(
  idRegistro: string,
  nuevoEstado: 'APROBADA' | 'DEVUELTA',
  observacion: string,
): CostaSurPhotoRecord[] {
  const store = readLocalStore();
  const next = store.fotos.map((f) =>
    f.id_registro === idRegistro ? {...f, estado: nuevoEstado, observacion} : f,
  );
  writeLocalStore({...store, fotos: next});
  return next;
}

export function getLocalEmissionStatus(): CostaSurEmissionStatus {
  const store = readLocalStore();
  const periodo = getCurrentPeriodoYm();
  if (store.emission && store.emission.periodo === periodo) {
    return store.emission;
  }
  return {emitida: false, periodo};
}

export function saveLocalEmissionStatus(status: CostaSurEmissionStatus): void {
  const store = readLocalStore();
  writeLocalStore({...store, emission: status});
}

// Unified Apps Script caller: uses server proxy first (bypasses CORS reliably in dev/server)
// and falls back to direct text/plain POST when running on static Vercel / Android APK.
export async function callAppsScriptAction<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  explicitScriptUrl?: string,
): Promise<T> {
  const scriptUrl = (explicitScriptUrl ?? getCostaSurScriptUrl()).trim();
  if (!scriptUrl) {
    throw new Error('No hay una URL de Google Apps Script configurada.');
  }
  if (!isValidCostaSurScriptUrl(scriptUrl)) {
    throw new Error(
      'La URL debe ser una implementación oficial de Google Apps Script (https://script.google.com/macros/s/.../exec).',
    );
  }

  // 1. Try GeoCam server proxy (/api/costa-sur/proxy)
  try {
    const proxyRes = await fetch('/api/costa-sur/proxy', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({scriptUrl, action, payload}),
    });

    if (proxyRes.status !== 404 && proxyRes.status !== 405) {
      const contentType = proxyRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = (await proxyRes.json()) as {ok?: boolean; data?: T; error?: string};
        if (!json.ok) {
          throw new Error(json.error || `Error en Apps Script (${action}).`);
        }
        return (json.data !== undefined ? json.data : json) as T;
      }
    }
  } catch (err) {
    // Only fall through to direct fetch if the proxy route itself is unreachable/static 404
    const msg = err instanceof Error ? err.message : '';
    if (
      msg &&
      !msg.includes('Failed to fetch') &&
      !msg.includes('NetworkError') &&
      !msg.includes('Unexpected token')
    ) {
      throw err;
    }
  }

  // 2. Fallback: Direct POST with text/plain (avoids CORS preflight on Google Apps Script)
  const directRes = await fetch(scriptUrl, {
    method: 'POST',
    headers: {'Content-Type': 'text/plain;charset=utf-8'},
    body: JSON.stringify({action, payload}),
    redirect: 'follow',
  });

  const text = await directRes.text();
  let parsed: {ok?: boolean; data?: T; error?: string};
  try {
    parsed = JSON.parse(text) as {ok?: boolean; data?: T; error?: string};
  } catch {
    throw new Error(
      'No se recibió JSON válido de Google Apps Script. Asegúrate de publicarlo como Aplicación web con acceso "Cualquier persona".',
    );
  }

  if (!parsed.ok) {
    throw new Error(parsed.error || `Error en Apps Script (${action}).`);
  }
  return (parsed.data !== undefined ? parsed.data : parsed) as T;
}

export async function pingCostaSurBackend(scriptUrl: string): Promise<{
  ok: boolean;
  version?: string;
  periodo?: string;
}> {
  return callAppsScriptAction<{ok: boolean; version?: string; periodo?: string}>(
    'ping',
    {},
    scriptUrl,
  );
}

export function normalizePhotoRecord(raw: CostaSurPhotoRecord): CostaSurPhotoRecord {
  const obs = (raw.observacion || raw.observacion_admin || '').trim();
  return {
    ...raw,
    marca: (String(raw.marca || 'POPSY').toUpperCase().includes('JUAN')
      ? 'JUAN_VALDEZ'
      : 'POPSY') as CostaSurMarca,
    observacion: obs,
    observacion_admin: obs,
  };
}

export function normalizeEmissionStatus(raw: unknown, fallbackPeriodo: string): CostaSurEmissionStatus {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as {
    emitida?: boolean;
    yaEmitida?: boolean;
    periodo?: string;
    titulo?: string;
    nombreArchivo?: string;
    archivo?: string;
    driveUrl?: string;
    url?: string;
    fechaEmision?: string;
    fecha_emision?: string;
    totalDiapositivas?: number;
    detalle?: {
      titulo?: string;
      archivo?: string;
      periodo?: string;
      fecha_emision?: string;
      url?: string;
    } | null;
  };
  const detalle = obj.detalle || null;
  return {
    emitida: Boolean(obj.yaEmitida ?? obj.emitida ?? detalle),
    periodo: obj.periodo || detalle?.periodo || fallbackPeriodo,
    nombreArchivo: detalle?.archivo || obj.nombreArchivo || obj.archivo || obj.titulo || '',
    driveUrl: detalle?.url || obj.driveUrl || obj.url || '',
    fechaEmision: detalle?.fecha_emision || obj.fechaEmision || obj.fecha_emision || '',
    totalDiapositivas: obj.totalDiapositivas,
  };
}

export async function fetchPublicPdvCatalog(scriptUrl?: string): Promise<CostaSurPdv[]> {
  const url = (scriptUrl ?? getCostaSurScriptUrl()).trim();
  if (!url) return DEFAULT_LOCAL_PDVS;
  const raw = await callAppsScriptAction<CostaSurPdv[] | {pdvs?: CostaSurPdv[]}>(
    'obtenerListaPdvsPublica',
    {},
    url,
  );
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.pdvs) ? raw.pdvs : [];
  return list.map((p) => ({
    ...p,
    marca: (String(p.marca || 'POPSY').toUpperCase().includes('JUAN')
      ? 'JUAN_VALDEZ'
      : 'POPSY') as CostaSurMarca,
    tiene_parque:
      p.tiene_parque === true || String(p.tiene_parque || '').trim().toUpperCase() === 'SI',
  }));
}

export function buildDriveImageThumbUrl(record: CostaSurPhotoRecord): string {
  if (record.local_data_url) return record.local_data_url;
  if (record.thumbnail_url) return record.thumbnail_url;
  if (record.drive_url && /^https?:\/\//i.test(record.drive_url)) return record.drive_url;
  if (record.drive_file_id) {
    return `https://drive.google.com/thumbnail?id=${encodeURIComponent(record.drive_file_id)}&sz=w800`;
  }
  return '';
}

export interface ProcessedUploadImage {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
}

export async function processImageForCostaSur(
  sourceDataUrl: string,
  rotationDeg = 0,
  boostNightBrightness = false,
  maxDimension = 1600,
): Promise<ProcessedUploadImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const normRot = ((rotationDeg % 360) + 360) % 360;
      const swapAxes = normRot === 90 || normRot === 270;
      const srcW = img.naturalWidth || img.width || 1280;
      const srcH = img.naturalHeight || img.height || 720;
      const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
      const scaledW = Math.max(1, Math.round(srcW * scale));
      const scaledH = Math.max(1, Math.round(srcH * scale));

      const outW = swapAxes ? scaledH : scaledW;
      const outH = swapAxes ? scaledW : scaledH;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('No se pudo inicializar el lienzo de imagen.'));
        return;
      }

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, outW, outH);

      if (boostNightBrightness) {
        ctx.filter = 'brightness(1.22) contrast(1.08) saturate(1.06)';
      }

      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((normRot * Math.PI) / 180);
      ctx.drawImage(img, -scaledW / 2, -scaledH / 2, scaledW, scaledH);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
      resolve({
        dataUrl,
        base64,
        mimeType: 'image/jpeg',
        width: outW,
        height: outH,
      });
    };
    img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    img.src = sourceDataUrl;
  });
}

export interface BatchPhotoClassification {
  codigo_pdv: string;
  ranura: string;
  rotacion_deg: number;
  confianza: string;
  marca_agua: string;
  source: 'gemini' | 'heuristic';
}

function classifyByFileNameHeuristic(
  fileName: string,
  pdvs: CostaSurPdv[],
): BatchPhotoClassification {
  const norm = fileName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  let matchedPdv = 'DESCONOCIDO';
  for (const pdv of pdvs) {
    const keys = [
      pdv.codigo_pdv,
      pdv.nombre_pdv,
      pdv.ciudad,
      ...(pdv.palabras_clave_ocr || '').split(','),
    ]
      .map((k) =>
        k
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, ''),
      )
      .filter((k) => k.length >= 3);

    if (keys.some((k) => norm.includes(k))) {
      matchedPdv = pdv.codigo_pdv;
      break;
    }
  }

  let ranura = 'Evidencia adicional';
  if (/frente|frontal|front/.test(norm)) ranura = 'Aviso noche - Frente';
  else if (/lateral[\s_-]*1|lat1|izquierd/.test(norm)) ranura = 'Aviso noche - Lateral 1';
  else if (/lateral[\s_-]*2|lat2|derech/.test(norm)) ranura = 'Aviso noche - Lateral 2';
  else if (/silla|experiencia|salon|mesa/.test(norm)) ranura = 'Zona experiencia (sillas unicolor)';
  else if (/parque|infantil|juego/.test(norm)) ranura = 'Parque infantil';
  else if (/aviso|noche|fachada/.test(norm)) ranura = 'Aviso noche - Frente';

  return {
    codigo_pdv: matchedPdv,
    ranura,
    rotacion_deg: 0,
    confianza: matchedPdv === 'DESCONOCIDO' ? 'BAJA' : 'MEDIA',
    marca_agua: '',
    source: 'heuristic',
  };
}

export async function classifyBatchPhoto(
  imageDataUrl: string,
  fileName: string,
  pdvs: CostaSurPdv[],
): Promise<BatchPhotoClassification> {
  try {
    // Downscale thumbnail slightly before sending to Gemini Vision for speed
    const compact = await processImageForCostaSur(imageDataUrl, 0, false, 960);
    const res = await fetch('/api/costa-sur/analyze', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        imageBase64: compact.base64,
        mimeType: compact.mimeType,
        fileName,
        pdvs: pdvs.map((p) => ({
          codigo_pdv: p.codigo_pdv,
          nombre_pdv: p.nombre_pdv,
          ciudad: p.ciudad,
          marca: p.marca,
          palabras_clave_ocr: p.palabras_clave_ocr || '',
        })),
      }),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          codigo_pdv?: string;
          ranura?: string;
          rotacion_deg?: number;
          confianza?: string;
          marca_agua?: string;
        };
      };
      if (json.ok && json.data) {
        return {
          codigo_pdv: json.data.codigo_pdv || 'DESCONOCIDO',
          ranura: json.data.ranura || 'Evidencia adicional',
          rotacion_deg: Number(json.data.rotacion_deg) || 0,
          confianza: json.data.confianza || 'MEDIA',
          marca_agua: json.data.marca_agua || '',
          source: 'gemini',
        };
      }
    }
  } catch {
    // Fallback cleanly to filename/OCR keyword matching when offline or on static build
  }

  return classifyByFileNameHeuristic(fileName, pdvs);
}

export interface GenerateCostaSurPptxInput {
  coverTitle: string;
  periodo: string;
  pdvs: CostaSurPdv[];
  selectedPhotos: CostaSurPhotoRecord[];
  imageBase64Map: Record<string, string>; // key: id_registro or drive_file_id -> data:image/...
}

export interface GenerateCostaSurPptxResult {
  fileName: string;
  base64Pptx: string;
  totalSlides: number;
  pdvsIncluidos: string[];
}

const BRAND_BAR_COLORS = ['A80054', 'ECD5B0', '95D5CE', 'B30838'];

export async function generateCostaSurPptx(
  input: GenerateCostaSurPptxInput,
): Promise<GenerateCostaSurPptxResult> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.author = 'GeoCam · Distrito Costa Sur';
  pptx.subject = `Álbum Fotográfico ${input.periodo}`;
  pptx.title = input.coverTitle || 'DISTRITO COSTA SUR';

  const periodoEs = formatPeriodoLabelEs(input.periodo);
  const pdvMap = new Map(input.pdvs.map((p) => [p.codigo_pdv, p]));

  // Group photos by PDV preserving catalog order
  const grouped = new Map<string, CostaSurPhotoRecord[]>();
  for (const photo of input.selectedPhotos) {
    if (photo.estado === 'NO_APLICA') continue;
    const key = photo.codigo_pdv;
    const arr = grouped.get(key) || [];
    arr.push(photo);
    grouped.set(key, arr);
  }

  const orderedPdvCodes = Array.from(grouped.keys()).sort((a, b) => {
    const idxA = input.pdvs.findIndex((p) => p.codigo_pdv === a);
    const idxB = input.pdvs.findIndex((p) => p.codigo_pdv === b);
    if (idxA === -1 && idxB === -1) return a.localeCompare(b);
    if (idxA === -1) return 1;
    if (idxB === -1) return -1;
    return idxA - idxB;
  });

  // Slide 1: Cover Slide (White background + 4-color corporate top bar)
  const cover = pptx.addSlide();
  cover.background = {color: 'FFFFFF'};
  const segW = 13.333 / 4;
  BRAND_BAR_COLORS.forEach((hex, idx) => {
    cover.addShape('rect', {
      x: idx * segW,
      y: 0,
      w: segW + 0.02,
      h: 0.36,
      fill: {color: hex},
      line: {color: hex, pt: 0},
    });
  });

  cover.addText('INFORME FOTOGRÁFICO MENSUAL · POPSY & JUAN VALDEZ', {
    x: 0.85,
    y: 1.85,
    w: 11.6,
    h: 0.45,
    fontSize: 13,
    bold: true,
    color: 'A80054',
    fontFace: 'Calibri',
    charSpacing: 3,
  });

  cover.addText((input.coverTitle || 'DISTRITO COSTA SUR').toUpperCase(), {
    x: 0.85,
    y: 2.45,
    w: 11.6,
    h: 1.25,
    fontSize: 42,
    bold: true,
    color: '0F172A',
    fontFace: 'Calibri',
  });

  cover.addText(`PERIODO: ${periodoEs}`, {
    x: 0.85,
    y: 3.8,
    w: 11.6,
    h: 0.55,
    fontSize: 20,
    bold: true,
    color: '475569',
    fontFace: 'Calibri',
  });

  cover.addText(
    `${orderedPdvCodes.length} Punto(s) de Venta  ·  ${input.selectedPhotos.length} Evidencia(s) Verificada(s)  ·  Generado con GeoCam`,
    {
      x: 0.85,
      y: 6.45,
      w: 11.6,
      h: 0.4,
      fontSize: 11,
      color: '64748B',
      fontFace: 'Calibri',
    },
  );

  // Subtle bottom accent stripe
  BRAND_BAR_COLORS.forEach((hex, idx) => {
    cover.addShape('rect', {
      x: idx * segW,
      y: 7.36,
      w: segW + 0.02,
      h: 0.14,
      fill: {color: hex},
      line: {color: hex, pt: 0},
    });
  });

  let totalSlides = 1;

  // Content Slides (up to 4 photos per slide per PDV)
  for (const pdvCode of orderedPdvCodes) {
    const photos = grouped.get(pdvCode) || [];
    if (photos.length === 0) continue;
    const pdvInfo = pdvMap.get(pdvCode);
    const pdvName = pdvInfo?.nombre_pdv || photos[0]?.nombre_pdv || pdvCode;
    const pdvCity = pdvInfo?.ciudad || '';
    const isJv = (pdvInfo?.marca || photos[0]?.marca) === 'JUAN_VALDEZ';
    const brandHex = isJv ? 'B30838' : 'A80054';
    const brandLabel = isJv ? 'JUAN VALDEZ' : 'POPSY';

    // Chunk into groups of 4 photos per slide
    for (let offset = 0; offset < photos.length; offset += 4) {
      const chunk = photos.slice(offset, offset + 4);
      const slide = pptx.addSlide();
      slide.background = {color: 'FFFFFF'};
      totalSlides += 1;

      // 4-color vertical left bar
      const segH = 7.5 / 4;
      BRAND_BAR_COLORS.forEach((hex, idx) => {
        slide.addShape('rect', {
          x: 0,
          y: idx * segH,
          w: 0.24,
          h: segH + 0.02,
          fill: {color: hex},
          line: {color: hex, pt: 0},
        });
      });

      // Header
      slide.addText(`${brandLabel} · ${pdvCode}${pdvCity ? ` · ${pdvCity.toUpperCase()}` : ''}`, {
        x: 0.55,
        y: 0.24,
        w: 9.2,
        h: 0.3,
        fontSize: 10.5,
        bold: true,
        color: brandHex,
        fontFace: 'Calibri',
      });

      slide.addText(pdvName, {
        x: 0.55,
        y: 0.52,
        w: 9.8,
        h: 0.48,
        fontSize: 22,
        bold: true,
        color: '0F172A',
        fontFace: 'Calibri',
      });

      slide.addText(periodoEs, {
        x: 10.4,
        y: 0.38,
        w: 2.55,
        h: 0.4,
        fontSize: 11,
        bold: true,
        color: '64748B',
        align: 'right',
        fontFace: 'Calibri',
      });

      slide.addShape('rect', {
        x: 0.55,
        y: 1.06,
        w: 12.4,
        h: 0.02,
        fill: {color: 'E2E8F0'},
        line: {color: 'E2E8F0', pt: 0},
      });

      // Grid geometry for 1, 2, 3, or 4 images
      const slotsLayout =
        chunk.length === 1
          ? [{x: 1.65, y: 1.25, w: 10.2, h: 5.5}]
          : chunk.length === 2
          ? [
              {x: 0.55, y: 1.5, w: 6.05, h: 4.9},
              {x: 6.9, y: 1.5, w: 6.05, h: 4.9},
            ]
          : [
              {x: 0.55, y: 1.22, w: 6.05, h: 2.72},
              {x: 6.9, y: 1.22, w: 6.05, h: 2.72},
              {x: 0.55, y: 4.3, w: 6.05, h: 2.72},
              {x: 6.9, y: 4.3, w: 6.05, h: 2.72},
            ];

      for (let i = 0; i < chunk.length; i++) {
        const rec = chunk[i];
        const box = slotsLayout[i];
        const rawData =
          input.imageBase64Map[rec.id_registro] ||
          (rec.drive_file_id ? input.imageBase64Map[rec.drive_file_id] : '') ||
          rec.local_data_url ||
          '';

        // Card backdrop
        slide.addShape('rect', {
          x: box.x,
          y: box.y,
          w: box.w,
          h: box.h,
          fill: {color: 'F8FAFC'},
          line: {color: 'CBD5E1', pt: 0.75},
        });

        if (rawData) {
          let finalData = rawData.startsWith('data:')
            ? rawData
            : `data:image/jpeg;base64,${rawData}`;
          if (rec.rotacion_deg && rec.rotacion_deg % 360 !== 0) {
            try {
              const rotated = await processImageForCostaSur(finalData, rec.rotacion_deg, false, 1400);
              finalData = rotated.dataUrl;
            } catch {
              // keep unrotated fallback
            }
          }

          slide.addImage({
            data: finalData,
            x: box.x + 0.06,
            y: box.y + 0.06,
            w: box.w - 0.12,
            h: box.h - 0.44,
            sizing: {type: 'contain', w: box.w - 0.12, h: box.h - 0.44},
          });
        } else {
          slide.addText('Imagen no disponible', {
            x: box.x,
            y: box.y + box.h / 2 - 0.25,
            w: box.w,
            h: 0.4,
            fontSize: 11,
            color: '94A3B8',
            align: 'center',
          });
        }

        const captionText = rec.codigo_verificacion
          ? `${rec.ranura}  ·  ${rec.codigo_verificacion}`
          : rec.ranura;

        slide.addText(captionText, {
          x: box.x + 0.08,
          y: box.y + box.h - 0.34,
          w: box.w - 0.16,
          h: 0.28,
          fontSize: 9.5,
          bold: true,
          color: '1E293B',
          align: 'center',
          fontFace: 'Calibri',
        });
      }
    }
  }

  const cleanTitle = (input.coverTitle || 'DISTRITO_COSTA_SUR')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 42);
  const fileName = `${cleanTitle}_${input.periodo}.pptx`;

  const base64Pptx = (await pptx.write({outputType: 'base64'})) as string;

  // Trigger local download for the user
  await pptx.writeFile({fileName});

  return {
    fileName,
    base64Pptx,
    totalSlides,
    pdvsIncluidos: orderedPdvCodes,
  };
}
