import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import {db, handleFirestoreError, OperationType} from './firebase';
import {triggerBrowserDownload, uploadBlobToGoogleDrive} from './exporters';
import type {
  AlbumEmissionRecord,
  AlbumEstadoFoto,
  AlbumMarca,
  AlbumPdvLeader,
  AlbumPdvRecord,
  AlbumPhotoRecord,
  AlbumSlotDefinition,
  AlbumTeamConfig,
  TeamMember,
} from '../types/geocam';

export const SELECTABLE_ALBUM_MARCAS: AlbumMarca[] = ['POPSY', 'JUAN_VALDEZ', 'POPSY_KOKORIKO'];

export const ALBUM_BRAND_META: Record<
  AlbumMarca,
  {label: string; short: string; colorHex: string; softBg: string; textHex: string}
> = {
  POPSY: {
    label: 'Popsy',
    short: 'Popsy',
    colorHex: '#E4005F',
    softBg: '#FCE4EC',
    textHex: '#AD1457',
  },
  JUAN_VALDEZ: {
    label: 'Juan Valdez',
    short: 'Juan Valdez',
    colorHex: '#B5121B',
    softBg: '#FFEBEE',
    textHex: '#991B1B',
  },
  POPSY_KOKORIKO: {
    label: 'Popsy + Cookie Jaar',
    short: 'Popsy + Cookie Jaar',
    colorHex: '#00897B',
    softBg: '#E0F2F1',
    textHex: '#00695C',
  },
  COOKIE_JAAR: {
    label: 'Popsy + Cookie Jaar',
    short: 'Popsy + Cookie Jaar',
    colorHex: '#00897B',
    softBg: '#E0F2F1',
    textHex: '#00695C',
  },
};

export function getAlbumBrandMeta(marca?: AlbumMarca) {
  return (marca && ALBUM_BRAND_META[marca]) || ALBUM_BRAND_META.POPSY;
}

export function normalizeAlbumLeadersList(
  leaders: AlbumPdvLeader[],
  members: TeamMember[] = [],
): {
  leaders: AlbumPdvLeader[];
  assignedUserIds: string[];
  assignedEmails: string[];
  assignedNames: string[];
  assignedUserId: string;
  assignedEmail: string;
  assignedName: string;
} {
  const deduped: AlbumPdvLeader[] = [];
  const seenKeys = new Set<string>();

  for (const raw of leaders) {
    const cleanEmail = (raw.email || '').trim().toLowerCase().slice(0, 200);
    const cleanUid = (raw.uid || '').trim().slice(0, 128);
    const matchedMember = members.find(
      (m) =>
        (cleanUid && m.uid === cleanUid) ||
        (cleanEmail && m.email && m.email.trim().toLowerCase() === cleanEmail),
    );
    const uid = (matchedMember?.uid || cleanUid || '').trim().slice(0, 128);
    const email = (cleanEmail || matchedMember?.email?.trim().toLowerCase() || '').slice(0, 200);
    const name = (
      raw.name?.trim() ||
      matchedMember?.displayName?.trim() ||
      (email ? email.split('@')[0] : '')
    ).slice(0, 120);

    if (!uid && !email) continue;
    const dedupeKey = email ? `e:${email}` : `u:${uid}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    deduped.push({uid: uid || undefined, email, name});
    if (deduped.length >= 15) break;
  }

  const assignedUserIds = Array.from(
    new Set(deduped.map((l) => l.uid || '').filter((v) => v.length > 0)),
  ).slice(0, 15);
  const assignedEmails = Array.from(
    new Set(deduped.map((l) => l.email).filter((v) => v.length > 0)),
  ).slice(0, 15);
  const assignedNames = deduped
    .map((l) => l.name || (l.email ? l.email.split('@')[0] : ''))
    .filter((v) => v.length > 0)
    .slice(0, 15);

  const primary = deduped[0];
  return {
    leaders: deduped,
    assignedUserIds,
    assignedEmails,
    assignedNames,
    assignedUserId: primary?.uid || assignedUserIds[0] || '',
    assignedEmail: primary?.email || assignedEmails[0] || '',
    assignedName: primary?.name || assignedNames[0] || '',
  };
}

export function getPdvAssignedLeaders(
  pdv: Pick<
    AlbumPdvRecord,
    | 'assignedUserId'
    | 'assignedEmail'
    | 'assignedName'
    | 'assignedUserIds'
    | 'assignedEmails'
    | 'assignedNames'
  >,
  members: TeamMember[] = [],
): AlbumPdvLeader[] {
  const raw: AlbumPdvLeader[] = [];
  const emails = Array.isArray(pdv.assignedEmails) ? pdv.assignedEmails : [];
  const uids = Array.isArray(pdv.assignedUserIds) ? pdv.assignedUserIds : [];
  const names = Array.isArray(pdv.assignedNames) ? pdv.assignedNames : [];

  const maxLen = Math.max(emails.length, uids.length, names.length);
  for (let i = 0; i < maxLen; i++) {
    const email = (emails[i] || '').trim().toLowerCase();
    const uid = (uids[i] || '').trim();
    const name = (names[i] || '').trim();
    if (email || uid) {
      raw.push({uid: uid || undefined, email, name});
    }
  }

  if (pdv.assignedEmail || pdv.assignedUserId) {
    raw.push({
      uid: pdv.assignedUserId || undefined,
      email: (pdv.assignedEmail || '').trim().toLowerCase(),
      name: (pdv.assignedName || '').trim(),
    });
  }

  return normalizeAlbumLeadersList(raw, members).leaders;
}

export function isMemberAssignedToPdv(
  pdv: AlbumPdvRecord,
  member: Pick<TeamMember, 'uid' | 'email'>,
): boolean {
  const emailLower = (member.email || '').trim().toLowerCase();
  if (pdv.assignedUserId && pdv.assignedUserId === member.uid) return true;
  if (Array.isArray(pdv.assignedUserIds) && pdv.assignedUserIds.includes(member.uid)) return true;
  if (emailLower) {
    if (pdv.assignedEmail && pdv.assignedEmail.trim().toLowerCase() === emailLower) return true;
    if (
      Array.isArray(pdv.assignedEmails) &&
      pdv.assignedEmails.some((e) => e.trim().toLowerCase() === emailLower)
    ) {
      return true;
    }
  }
  return false;
}

export const DEFAULT_ALBUM_SLOTS: AlbumSlotDefinition[] = [
  {
    id: 'aviso_frente',
    ranura: 'Aviso noche - Frente',
    shortLabel: 'Aviso Frente (Noche)',
    required: true,
    hint: 'Foto horizontal nocturna de frente al aviso iluminado del punto de venta.',
    recommendedOrientation: 'horizontal',
  },
  {
    id: 'aviso_lat_1',
    ranura: 'Aviso noche - Lateral 1',
    shortLabel: 'Aviso Lateral 1',
    required: true,
    hint: 'Foto horizontal nocturna del costado izquierdo del aviso iluminado.',
    recommendedOrientation: 'horizontal',
  },
  {
    id: 'aviso_lat_2',
    ranura: 'Aviso noche - Lateral 2',
    shortLabel: 'Aviso Lateral 2',
    required: true,
    hint: 'Foto horizontal nocturna del costado derecho del aviso iluminado.',
    recommendedOrientation: 'horizontal',
  },
  {
    id: 'zona_experiencia',
    ranura: 'Zona experiencia (sillas unicolor)',
    shortLabel: 'Zona Experiencia',
    required: false,
    hint: 'Sillas unicolor y zona de mesas limpias. Si el punto no cuenta con zona, marca "No aplica".',
    recommendedOrientation: 'any',
  },
  {
    id: 'parque_infantil',
    ranura: 'Parque infantil',
    shortLabel: 'Parque Infantil',
    required: false,
    hint: 'Evidencia del parque infantil (si el punto cuenta con él). De lo contrario marca "No aplica".',
    recommendedOrientation: 'any',
  },
  {
    id: 'evidencia_extra',
    ranura: 'Evidencia adicional',
    shortLabel: 'Evidencia Adicional',
    required: false,
    hint: 'Foto complementaria de fachada, vitrina o novedad importante del mes.',
    recommendedOrientation: 'any',
  },
];

export interface StarterPdvSeed {
  codigoPdv: string;
  nombrePdv: string;
  marca: AlbumMarca;
  ciudad: string;
  direccionOficial: string;
  codigoPostal: string;
  tieneParque: boolean;
  palabrasClaveOcr: string;
}

export const COSTA_SUR_STARTER_PDVS: StarterPdvSeed[] = [
  {
    codigoPdv: 'PY-MON-01',
    nombrePdv: 'Popsy Alamedas del Sinú',
    marca: 'POPSY',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Alamedas del Sinú, Montería',
    codigoPostal: '230002',
    tieneParque: true,
    palabrasClaveOcr: 'popsy, alamedas, sinu, monteria, calle 44',
  },
  {
    codigoPdv: 'PY-MON-02',
    nombrePdv: 'Popsy Buenavista Montería',
    marca: 'POPSY',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Buenavista, Montería',
    codigoPostal: '230001',
    tieneParque: false,
    palabrasClaveOcr: 'popsy, buenavista, monteria',
  },
  {
    codigoPdv: 'PY-MON-03',
    nombrePdv: 'Popsy Nuestro Montería',
    marca: 'POPSY',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Nuestro, Montería',
    codigoPostal: '230002',
    tieneParque: false,
    palabrasClaveOcr: 'popsy, nuestro, monteria',
  },
  {
    codigoPdv: 'PY-SIN-01',
    nombrePdv: 'Popsy Guacarí Sincelejo',
    marca: 'POPSY',
    ciudad: 'Sincelejo',
    direccionOficial: 'C.C. Guacarí, Sincelejo',
    codigoPostal: '700001',
    tieneParque: true,
    palabrasClaveOcr: 'popsy, guacari, sincelejo',
  },
  {
    codigoPdv: 'PY-CTG-01',
    nombrePdv: 'Popsy Caribe Plaza Cartagena',
    marca: 'POPSY',
    ciudad: 'Cartagena',
    direccionOficial: 'C.C. Caribe Plaza, Cartagena',
    codigoPostal: '130001',
    tieneParque: true,
    palabrasClaveOcr: 'popsy, caribe plaza, cartagena',
  },
  {
    codigoPdv: 'PY-CTG-02',
    nombrePdv: 'Popsy Bocagrande Cartagena',
    marca: 'POPSY',
    ciudad: 'Cartagena',
    direccionOficial: 'Av. San Martín, Bocagrande, Cartagena',
    codigoPostal: '130001',
    tieneParque: false,
    palabrasClaveOcr: 'popsy, bocagrande, cartagena',
  },
  {
    codigoPdv: 'JV-MON-01',
    nombrePdv: 'Juan Valdez Alamedas Montería',
    marca: 'JUAN_VALDEZ',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Alamedas del Sinú, Montería',
    codigoPostal: '230002',
    tieneParque: false,
    palabrasClaveOcr: 'juan valdez, alamedas, monteria',
  },
  {
    codigoPdv: 'JV-MON-02',
    nombrePdv: 'Juan Valdez Buenavista Montería',
    marca: 'JUAN_VALDEZ',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Buenavista, Montería',
    codigoPostal: '230001',
    tieneParque: false,
    palabrasClaveOcr: 'juan valdez, buenavista, monteria',
  },
  {
    codigoPdv: 'JV-SIN-01',
    nombrePdv: 'Juan Valdez Guacarí Sincelejo',
    marca: 'JUAN_VALDEZ',
    ciudad: 'Sincelejo',
    direccionOficial: 'C.C. Guacarí, Sincelejo',
    codigoPostal: '700001',
    tieneParque: false,
    palabrasClaveOcr: 'juan valdez, guacari, sincelejo',
  },
  {
    codigoPdv: 'JV-CTG-01',
    nombrePdv: 'Juan Valdez Plaza Bocagrande',
    marca: 'JUAN_VALDEZ',
    ciudad: 'Cartagena',
    direccionOficial: 'Plaza Bocagrande, Cartagena',
    codigoPostal: '130001',
    tieneParque: false,
    palabrasClaveOcr: 'juan valdez, bocagrande, cartagena',
  },
  {
    codigoPdv: 'PCJ-MON-01',
    nombrePdv: 'Popsy + Cookie Jaar Alamedas Montería',
    marca: 'POPSY_KOKORIKO',
    ciudad: 'Montería',
    direccionOficial: 'C.C. Alamedas del Sinú, Montería',
    codigoPostal: '230002',
    tieneParque: false,
    palabrasClaveOcr: 'popsy, cookie jaar, alamedas, monteria',
  },
  {
    codigoPdv: 'PCJ-CTG-01',
    nombrePdv: 'Popsy + Cookie Jaar Caribe Plaza',
    marca: 'POPSY_KOKORIKO',
    ciudad: 'Cartagena',
    direccionOficial: 'C.C. Caribe Plaza, Cartagena',
    codigoPostal: '130001',
    tieneParque: false,
    palabrasClaveOcr: 'popsy, cookie jaar, caribe plaza, cartagena',
  },
];

export function getCurrentAlbumPeriodoYm(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatAlbumPeriodoEs(periodo: string): string {
  const [y, m] = (periodo || getCurrentAlbumPeriodoYm()).split('-');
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
  const idx = Math.max(0, Math.min(11, (parseInt(m || '1', 10) || 1) - 1));
  return `${months[idx]} ${y || new Date().getFullYear()}`;
}

export function createDefaultAlbumConfig(teamId: string, teamName?: string): AlbumTeamConfig {
  return {
    id: 'settings',
    teamId,
    tituloPortadaDefault: teamName
      ? `CIERRE DE MES · ${teamName.toUpperCase()}`.slice(0, 140)
      : 'CIERRE DE MES · ÁLBUM DE FOTOS',
    periodoActivo: getCurrentAlbumPeriodoYm(),
    ventanaAbierta: true,
    modoEstrictoHorizontal: false,
    permitirEliminarLider: true,
    permitirPinLider: true,
    slots: DEFAULT_ALBUM_SLOTS.map((s) => ({...s})),
  };
}

export function makeAlbumSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function normalizeAlbumMarca(raw: string): AlbumMarca {
  const clean = (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
  if (clean.includes('VALDEZ') || clean === 'JV' || clean.includes('JUAN')) {
    return 'JUAN_VALDEZ';
  }
  if (
    clean.includes('KOKORIKO') ||
    clean.includes('POPSY_KOKORIKO') ||
    clean === 'PK' ||
    clean.includes('COOKIE') ||
    clean.includes('JAAR') ||
    clean.includes('COQUILLAR') ||
    clean === 'CJ'
  ) {
    return 'POPSY_KOKORIKO';
  }
  return 'POPSY';
}

export async function hashAlbumPin(rawPin: string): Promise<string> {
  const clean = (rawPin || '').trim();
  if (!clean) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(`geocam_album_pin_v1:${clean}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic non-plaintext hex if SubtleCrypto unavailable in insecure context
  let h1 = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    h1 ^= clean.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return `fb${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyAlbumPin(rawPin: string, storedHash?: string): Promise<boolean> {
  if (!storedHash) return true;
  const computed = await hashAlbumPin(rawPin);
  return computed === storedHash;
}

// ============================================================================
// EXCEL TEMPLATE DOWNLOAD & SIMPLE PDV EXCEL / CSV IMPORTER (15+ PDVs)
// ============================================================================

export function buildSimplePdvExcelBlob(currentPdvs?: AlbumPdvRecord[]): {
  blob: Blob;
  fileName: string;
} {
  const wb = XLSX.utils.book_new();
  const hasLiveStores = Array.isArray(currentPdvs) && currentPdvs.length > 0;
  const rows = hasLiveStores
    ? currentPdvs.map((p) => {
        const leaders = getPdvAssignedLeaders(p);
        const emailsStr = leaders
          .map((l) => l.email)
          .filter(Boolean)
          .join(', ');
        return {
          Marca: p.marca === 'POPSY_KOKORIKO' || p.marca === 'COOKIE_JAAR' ? 'POPSY_COOKIE_JAAR' : p.marca,
          Codigo_PDV: p.codigoPdv,
          Nombre_PDV: p.nombrePdv,
          Ciudad: p.ciudad || '',
          Correo_Lider: emailsStr || p.assignedEmail || '',
          PIN_Opcional: '',
          Tiene_Parque: p.tieneParque ? 'SI' : 'NO',
          Direccion_Oficial: p.direccionOficial || '',
        };
      })
    : [
        {
          Marca: 'POPSY',
          Codigo_PDV: 'PY-MON-01',
          Nombre_PDV: 'Popsy Alamedas del Sinú',
          Ciudad: 'Montería',
          Correo_Lider: 'lider1@gmail.com',
          PIN_Opcional: '',
          Tiene_Parque: 'SI',
          Direccion_Oficial: 'C.C. Alamedas del Sinú, Montería',
        },
        {
          Marca: 'JUAN_VALDEZ',
          Codigo_PDV: 'JV-MON-01',
          Nombre_PDV: 'Juan Valdez Buenavista Montería',
          Ciudad: 'Montería',
          Correo_Lider: 'lider2@gmail.com, encargado2@gmail.com',
          PIN_Opcional: '1234',
          Tiene_Parque: 'NO',
          Direccion_Oficial: 'C.C. Buenavista, Montería',
        },
        {
          Marca: 'POPSY_COOKIE_JAAR',
          Codigo_PDV: 'PCJ-MON-01',
          Nombre_PDV: 'Popsy + Cookie Jaar Alamedas Montería',
          Ciudad: 'Montería',
          Correo_Lider: 'lider3@gmail.com',
          PIN_Opcional: '',
          Tiene_Parque: 'NO',
          Direccion_Oficial: 'C.C. Alamedas del Sinú, Montería',
        },
      ];

  const wsStores = XLSX.utils.json_to_sheet(rows);
  wsStores['!cols'] = [
    {wch: 20},
    {wch: 14},
    {wch: 38},
    {wch: 16},
    {wch: 36},
    {wch: 14},
    {wch: 14},
    {wch: 34},
  ];
  XLSX.utils.book_append_sheet(wb, wsStores, 'Tiendas');

  const instructions = [
    {
      Columna: 'Marca',
      Descripcion: 'Escribe POPSY, JUAN_VALDEZ o POPSY_COOKIE_JAAR (Popsy + Cookie Jaar).',
    },
    {Columna: 'Codigo_PDV', Descripcion: 'Código corto único del punto (ej. PY-01, JV-02, PCJ-01).'},
    {Columna: 'Nombre_PDV', Descripcion: 'Nombre completo de la tienda o punto de venta.'},
    {Columna: 'Ciudad', Descripcion: 'Ciudad o municipio del punto.'},
    {
      Columna: 'Correo_Lider',
      Descripcion:
        'Uno o varios correos Google separados por coma (ej. lider1@gmail.com, lider2@gmail.com).',
    },
    {
      Columna: 'PIN_Opcional',
      Descripcion: 'Opcional (4 a 6 dígitos). Déjalo vacío para entrada directa sin clave.',
    },
    {Columna: 'Tiene_Parque', Descripcion: 'SI o NO (si cuenta con parque infantil).'},
    {Columna: 'Direccion_Oficial', Descripcion: 'Opcional. Dirección de referencia.'},
  ];
  const wsHelp = XLSX.utils.json_to_sheet(instructions);
  wsHelp['!cols'] = [{wch: 20}, {wch: 70}];
  XLSX.utils.book_append_sheet(wb, wsHelp, 'Instrucciones');

  const arrayBuffer = XLSX.write(wb, {bookType: 'xlsx', type: 'array'});
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const fileName = hasLiveStores
    ? 'Tiendas_GeoCam_Actuales.xlsx'
    : 'Plantilla_Tiendas_GeoCam.xlsx';
  return {blob, fileName};
}

export async function downloadSimplePdvExcelTemplate(
  currentPdvs?: AlbumPdvRecord[],
): Promise<{method: 'share' | 'download'; fileName: string}> {
  const {blob, fileName} = buildSimplePdvExcelBlob(currentPdvs);

  // On mobile/Android WebView, try native file share first if supported so user can save or open directly in Excel/Sheets
  const isTouchMobile =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if (isTouchMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], fileName, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      if (typeof navigator.canShare === 'function' && navigator.canShare({files: [file]})) {
        await navigator.share({
          title: fileName,
          text: 'Plantilla de tiendas para importar en GeoCam',
          files: [file],
        });
        return {method: 'share', fileName};
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return {method: 'share', fileName};
      }
      // Fallback to direct download below
    }
  }

  triggerBrowserDownload(blob, fileName);
  return {method: 'download', fileName};
}

export async function uploadPdvExcelTemplateToGoogleDrive(
  accessToken: string,
  currentPdvs?: AlbumPdvRecord[],
): Promise<{fileId: string; webViewLink: string; fileName: string}> {
  const {blob, fileName} = buildSimplePdvExcelBlob(currentPdvs);
  const uploaded = await uploadBlobToGoogleDrive(accessToken, 'Plantillas Excel', fileName, blob);
  return {...uploaded, fileName};
}

export interface ParsedPdvImportRow {
  codigoPdv: string;
  nombrePdv: string;
  marca: AlbumMarca;
  ciudad: string;
  assignedEmail: string;
  assignedEmails?: string[];
  rawPin: string;
  tieneParque: boolean;
  direccionOficial: string;
  warning?: string;
}

function normalizeHeaderKey(k: string): string {
  return (k || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function readRowCell(row: Record<string, unknown>, candidates: string[]): string {
  for (const key of Object.keys(row)) {
    const norm = normalizeHeaderKey(key);
    if (candidates.some((c) => norm === c || norm.includes(c))) {
      const val = row[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

export async function parsePdvExcelFile(file: File): Promise<ParsedPdvImportRow[]> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('El archivo Excel supera el tamaño máximo de 5 MB.');
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {type: 'array'});
  const preferredSheet =
    workbook.SheetNames.find((n) => /tienda|pdv|punto|sede/i.test(n)) || workbook.SheetNames[0];
  if (!preferredSheet) {
    throw new Error('El archivo no contiene hojas válidas.');
  }
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    workbook.Sheets[preferredSheet],
    {defval: ''},
  );

  const out: ParsedPdvImportRow[] = [];
  const seenCodes = new Set<string>();

  for (let i = 0; i < Math.min(rawRows.length, 150); i++) {
    const row = rawRows[i];
    const nombrePdv = readRowCell(row, ['nombre_pdv', 'nombre', 'tienda', 'pdv', 'punto_de_venta', 'punto']);
    if (!nombrePdv) continue;

    const marcaRaw = readRowCell(row, ['marca', 'brand', 'empresa']) || nombrePdv;
    const marca = normalizeAlbumMarca(marcaRaw);
    const rawCode = readRowCell(row, ['codigo_pdv', 'codigo', 'code', 'id_pdv']);
    const prefix =
      marca === 'JUAN_VALDEZ'
        ? 'JV'
        : marca === 'POPSY_KOKORIKO' || marca === 'COOKIE_JAAR'
        ? 'PCJ'
        : 'PY';
    let codigoPdv = (rawCode || `${prefix}-${String(out.length + 1).padStart(2, '0')}`)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 40);

    if (seenCodes.has(codigoPdv)) {
      codigoPdv = `${codigoPdv}-${out.length + 1}`.slice(0, 40);
    }
    seenCodes.add(codigoPdv);

    const ciudad = readRowCell(row, ['ciudad', 'municipio', 'city', 'zona']).slice(0, 80);
    const rawEmailsCell = readRowCell(row, [
      'correo_lider',
      'correos_lideres',
      'correo',
      'email',
      'mail',
      'responsable',
      'usuario',
    ]);
    const rawTokens = rawEmailsCell
      .split(/[,;\n]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const validEmails = Array.from(
      new Set(rawTokens.filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))),
    ).slice(0, 15);
    const hasInvalidEmail = rawTokens.length > validEmails.length;
    const assignedEmail = validEmails[0] || '';
    const rawPin = readRowCell(row, ['pin_opcional', 'pin', 'clave'])
      .replace(/\s+/g, '')
      .slice(0, 12);
    const parqueRaw = readRowCell(row, ['tiene_parque', 'parque']).toUpperCase();
    const tieneParque = ['SI', 'SÍ', 'YES', 'TRUE', '1', 'X'].includes(parqueRaw);
    const direccionOficial = readRowCell(row, ['direccion_oficial', 'direccion', 'address']).slice(
      0,
      240,
    );

    const warning = hasInvalidEmail
      ? 'Algún correo tiene formato inválido y fue omitido.'
      : undefined;

    out.push({
      codigoPdv,
      nombrePdv: nombrePdv.slice(0, 140),
      marca,
      ciudad,
      assignedEmail,
      assignedEmails: validEmails,
      rawPin,
      tieneParque,
      direccionOficial,
      warning,
    });
  }

  return out;
}

// ============================================================================
// IMAGE COMPRESSION FOR CLOUD SYNC + GOOGLE DRIVE BACKUP
// ============================================================================

export async function compressAlbumPhotoForCloud(
  sourceDataUrl: string,
  rotationDeg = 0,
  boostBrightness = false,
): Promise<{dataUrl: string; width: number; height: number}> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = sourceDataUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
  });

  const normRot = ((rotationDeg % 360) + 360) % 360;
  const swap = normRot === 90 || normRot === 270;
  const srcW = swap ? img.naturalHeight || img.height : img.naturalWidth || img.width;
  const srcH = swap ? img.naturalWidth || img.width : img.naturalHeight || img.height;

  const maxSide = 1120;
  const scale = Math.min(1, maxSide / Math.max(1, srcW, srcH));
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo inicializar el lienzo de imagen.');

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((normRot * Math.PI) / 180);
  if (boostBrightness) {
    ctx.filter = 'brightness(1.16) contrast(1.06)';
  }
  const drawW = swap ? outH : outW;
  const drawH = swap ? outW : outH;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  // Keep payload comfortably under Firestore 320,000 char bound
  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > 275000 && quality > 0.44) {
    quality = Number((quality - 0.08).toFixed(2));
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  return {dataUrl, width: outW, height: outH};
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return await res.blob();
}

export async function uploadAlbumPhotoToGoogleDrive(
  accessToken: string,
  periodo: string,
  pdvName: string,
  ranura: string,
  dataUrl: string,
): Promise<{fileId: string; webViewLink: string}> {
  const blob = await dataUrlToBlob(dataUrl);
  const safePdv = pdvName.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '').trim().slice(0, 50) || 'Tienda';
  const safeSlot = ranura.replace(/[^a-zA-Z0-9À-ÿ _-]/g, '').trim().slice(0, 40) || 'Foto';
  const fileName = `${periodo}_${safePdv}_${safeSlot}_${Date.now().toString().slice(-4)}.jpg`.replace(
    /\s+/g,
    '_',
  );
  return uploadBlobToGoogleDrive(
    accessToken,
    `Álbum de Fotos - ${periodo} - ${safePdv}`.slice(0, 90),
    fileName,
    blob,
  );
}

export async function uploadAlbumPptxToGoogleDrive(
  accessToken: string,
  periodo: string,
  fileName: string,
  blob: Blob,
): Promise<{fileId: string; webViewLink: string}> {
  return uploadBlobToGoogleDrive(
    accessToken,
    `Álbum de Fotos - ${periodo}`,
    fileName,
    blob,
  );
}

// ============================================================================
// POWERPOINT (.PPTX) CLOSING PRESENTATION GENERATOR (3 BRANDS)
// ============================================================================

export async function generateNativeAlbumPptx(params: {
  titulo: string;
  periodo: string;
  teamName: string;
  pdvs: AlbumPdvRecord[];
  photos: AlbumPhotoRecord[];
  onlyApproved?: boolean;
}): Promise<{blob: Blob; fileName: string; totalSlides: number}> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = 'GeoCam';
  pptx.title = params.titulo;

  const periodoLabel = formatAlbumPeriodoEs(params.periodo);
  const filteredPhotos = params.photos.filter((p) => {
    if (p.estado === 'NO_APLICA') return false;
    if (!p.thumbnailDataUrl) return false;
    if (params.onlyApproved) return p.estado === 'APROBADA';
    return p.estado === 'APROBADA' || p.estado === 'PENDIENTE';
  });

  // Slide 1: Cover
  const cover = pptx.addSlide();
  cover.background = {color: '0F172A'};
  cover.addShape(pptx.ShapeType.rect, {x: 0, y: 0, w: 13.33, h: 0.22, fill: {color: '00897B'}});
  cover.addShape(pptx.ShapeType.rect, {x: 0, y: 0.22, w: 4.44, h: 0.1, fill: {color: 'E4005F'}});
  cover.addShape(pptx.ShapeType.rect, {x: 4.44, y: 0.22, w: 4.45, h: 0.1, fill: {color: '00897B'}});
  cover.addShape(pptx.ShapeType.rect, {x: 8.89, y: 0.22, w: 4.44, h: 0.1, fill: {color: 'B5121B'}});

  cover.addText(params.teamName.toUpperCase(), {
    x: 0.9,
    y: 1.5,
    w: 11.5,
    h: 0.5,
    fontSize: 14,
    bold: true,
    color: '5EEAD4',
  });
  cover.addText(params.titulo || 'CIERRE DE MES · ÁLBUM DE FOTOS', {
    x: 0.9,
    y: 2.1,
    w: 11.5,
    h: 1.4,
    fontSize: 34,
    bold: true,
    color: 'FFFFFF',
  });
  cover.addText(
    `${periodoLabel} · ${params.pdvs.length} Puntos de Venta · ${filteredPhotos.length} Evidencias`,
    {
      x: 0.9,
      y: 3.7,
      w: 11.5,
      h: 0.5,
      fontSize: 16,
      color: 'CBD5E1',
    },
  );
  cover.addText(`Generado con GeoCam · ${new Date().toLocaleDateString('es-CO')}`, {
    x: 0.9,
    y: 6.4,
    w: 11.5,
    h: 0.4,
    fontSize: 11,
    color: '94A3B8',
  });

  let slideCount = 1;

  // Group photos by PDV in deterministic order
  for (const pdv of params.pdvs) {
    const pdvPhotos = filteredPhotos.filter((p) => p.pdvId === pdv.id || p.codigoPdv === pdv.codigoPdv);
    if (pdvPhotos.length === 0) continue;

    const brandColor = ALBUM_BRAND_META[pdv.marca]?.colorHex.replace('#', '') || '00897B';

    // Pair up to 2 photos per slide for executive density
    for (let i = 0; i < pdvPhotos.length; i += 2) {
      const pair = pdvPhotos.slice(i, i + 2);
      const slide = pptx.addSlide();
      slide.background = {color: 'F8FAFC'};

      // Top brand header strip
      slide.addShape(pptx.ShapeType.rect, {x: 0, y: 0, w: 13.33, h: 0.92, fill: {color: 'FFFFFF'}});
      slide.addShape(pptx.ShapeType.rect, {x: 0, y: 0.9, w: 13.33, h: 0.06, fill: {color: brandColor}});
      slide.addText(`${ALBUM_BRAND_META[pdv.marca].label.toUpperCase()}  ·  ${pdv.nombrePdv}`, {
        x: 0.55,
        y: 0.14,
        w: 9.2,
        h: 0.42,
        fontSize: 18,
        bold: true,
        color: '0F172A',
      });
      const pdvLeaders = getPdvAssignedLeaders(pdv);
      const leaderSummary = pdvLeaders
        .map((l) => l.name || l.email)
        .filter(Boolean)
        .slice(0, 3)
        .join(', ');
      slide.addText(
        `${pdv.codigoPdv}${pdv.ciudad ? ` · ${pdv.ciudad}` : ''}${
          leaderSummary ? ` · Líderes: ${leaderSummary}` : ''
        }`,
        {
          x: 0.55,
          y: 0.54,
          w: 9.2,
          h: 0.3,
          fontSize: 11,
          color: '64748B',
        },
      );
      slide.addText(periodoLabel, {
        x: 10.2,
        y: 0.28,
        w: 2.6,
        h: 0.36,
        fontSize: 12,
        bold: true,
        align: 'right',
        color: brandColor,
      });

      if (pair.length === 1) {
        const ph = pair[0];
        slide.addText(ph.ranura, {
          x: 0.7,
          y: 1.15,
          w: 11.9,
          h: 0.36,
          fontSize: 14,
          bold: true,
          color: '1E293B',
        });
        if (ph.thumbnailDataUrl) {
          slide.addImage({
            data: ph.thumbnailDataUrl,
            x: 1.5,
            y: 1.6,
            w: 10.3,
            h: 5.1,
            sizing: {type: 'contain', w: 10.3, h: 5.1},
          });
        }
        slide.addText(
          `${ph.estado}${ph.codigoVerificacion ? ` · Código: ${ph.codigoVerificacion}` : ''}${
            ph.gps ? ` · GPS: ${ph.gps}` : ''
          }`,
          {
            x: 0.7,
            y: 6.85,
            w: 11.9,
            h: 0.32,
            fontSize: 10,
            color: '475569',
            align: 'center',
          },
        );
      } else {
        pair.forEach((ph, idx) => {
          const leftX = idx === 0 ? 0.55 : 6.85;
          slide.addText(ph.ranura, {
            x: leftX,
            y: 1.15,
            w: 5.9,
            h: 0.36,
            fontSize: 13,
            bold: true,
            color: '1E293B',
          });
          if (ph.thumbnailDataUrl) {
            slide.addImage({
              data: ph.thumbnailDataUrl,
              x: leftX,
              y: 1.58,
              w: 5.9,
              h: 4.9,
              sizing: {type: 'contain', w: 5.9, h: 4.9},
            });
          }
          slide.addText(
            `${ph.estado}${ph.codigoVerificacion ? ` · ${ph.codigoVerificacion}` : ''}`,
            {
              x: leftX,
              y: 6.62,
              w: 5.9,
              h: 0.3,
              fontSize: 9.5,
              color: '475569',
            },
          );
        });
      }

      slideCount++;
    }
  }

  const out = (await pptx.write({outputType: 'blob'})) as Blob;
  const safeTeam = params.teamName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || 'Equipo';
  const fileName = `Album_Fotos_${safeTeam}_${params.periodo}.pptx`;
  return {blob: out, fileName, totalSlides: slideCount};
}

// ============================================================================
// FIRESTORE NATIVE ALBUM CRUD & REAL-TIME LISTENERS (STORE-ISOLATED RBAC)
// ============================================================================

export async function loadTeamAlbumConfig(
  teamId: string,
  teamName?: string,
): Promise<AlbumTeamConfig> {
  const path = `teams/${teamId}/albumConfig/settings`;
  try {
    const snap = await getDoc(doc(db, 'teams', teamId, 'albumConfig', 'settings'));
    if (!snap.exists()) {
      return createDefaultAlbumConfig(teamId, teamName);
    }
    const raw = snap.data();
    const slots: AlbumSlotDefinition[] =
      Array.isArray(raw.slots) && raw.slots.length > 0
        ? (raw.slots as AlbumSlotDefinition[])
        : DEFAULT_ALBUM_SLOTS;
    return {
      id: 'settings',
      teamId,
      tituloPortadaDefault: raw.tituloPortadaDefault || 'CIERRE DE MES · ÁLBUM DE FOTOS',
      periodoActivo: raw.periodoActivo || getCurrentAlbumPeriodoYm(),
      ventanaAbierta: raw.ventanaAbierta !== false,
      modoEstrictoHorizontal: Boolean(raw.modoEstrictoHorizontal),
      permitirEliminarLider: raw.permitirEliminarLider !== false,
      permitirPinLider: raw.permitirPinLider !== false,
      slots,
      updatedBy: raw.updatedBy,
      updatedAtIso: raw.updatedAt?.toDate ? raw.updatedAt.toDate().toISOString() : undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveTeamAlbumConfig(
  teamId: string,
  config: AlbumTeamConfig,
  updatedByUid: string,
): Promise<void> {
  const path = `teams/${teamId}/albumConfig/settings`;
  try {
    const cleanSlots = (config.slots.length > 0 ? config.slots : DEFAULT_ALBUM_SLOTS)
      .slice(0, 20)
      .map((s, idx) => ({
        id: (s.id || `slot_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `slot_${idx + 1}`,
        ranura: (s.ranura || `Evidencia ${idx + 1}`).trim().slice(0, 100),
        shortLabel: (s.shortLabel || s.ranura || `Foto ${idx + 1}`).trim().slice(0, 60),
        required: Boolean(s.required),
        hint: (s.hint || '').trim().slice(0, 240),
        recommendedOrientation: s.recommendedOrientation === 'horizontal' ? 'horizontal' : 'any',
      }));

    await setDoc(doc(db, 'teams', teamId, 'albumConfig', 'settings'), {
      id: 'settings',
      teamId,
      tituloPortadaDefault: (config.tituloPortadaDefault || 'CIERRE DE MES · ÁLBUM DE FOTOS')
        .trim()
        .slice(0, 140),
      periodoActivo: /^[0-9]{4}-[0-9]{2}$/.test(config.periodoActivo)
        ? config.periodoActivo
        : getCurrentAlbumPeriodoYm(),
      ventanaAbierta: Boolean(config.ventanaAbierta),
      modoEstrictoHorizontal: Boolean(config.modoEstrictoHorizontal),
      permitirEliminarLider: Boolean(config.permitirEliminarLider),
      permitirPinLider: Boolean(config.permitirPinLider),
      slots: cleanSlots,
      updatedBy: updatedByUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function parseAlbumPdvDoc(raw: Record<string, any>): AlbumPdvRecord {
  const rawMarca = (raw.marca || 'POPSY') as AlbumMarca;
  const normalizedMarca: AlbumMarca =
    rawMarca === 'COOKIE_JAAR' ? 'POPSY_KOKORIKO' : rawMarca;
  const assignedUserIds = Array.isArray(raw.assignedUserIds)
    ? (raw.assignedUserIds as unknown[]).map((v) => String(v || '').trim()).filter(Boolean)
    : raw.assignedUserId
    ? [String(raw.assignedUserId).trim()]
    : [];
  const assignedEmails = Array.isArray(raw.assignedEmails)
    ? (raw.assignedEmails as unknown[])
        .map((v) => String(v || '').trim().toLowerCase())
        .filter(Boolean)
    : raw.assignedEmail
    ? [String(raw.assignedEmail).trim().toLowerCase()]
    : [];
  const assignedNames = Array.isArray(raw.assignedNames)
    ? (raw.assignedNames as unknown[]).map((v) => String(v || '').trim()).filter(Boolean)
    : raw.assignedName
    ? [String(raw.assignedName).trim()]
    : [];

  return {
    id: raw.id,
    teamId: raw.teamId,
    codigoPdv: raw.codigoPdv || '',
    nombrePdv: raw.nombrePdv || '',
    marca: normalizedMarca,
    ciudad: raw.ciudad || '',
    direccionOficial: raw.direccionOficial || '',
    codigoPostal: raw.codigoPostal || '',
    lat: typeof raw.lat === 'number' && Number.isFinite(raw.lat) ? raw.lat : undefined,
    lng: typeof raw.lng === 'number' && Number.isFinite(raw.lng) ? raw.lng : undefined,
    tieneParque: Boolean(raw.tieneParque),
    palabrasClaveOcr: raw.palabrasClaveOcr || '',
    assignedUserId: raw.assignedUserId || assignedUserIds[0] || '',
    assignedEmail: raw.assignedEmail || assignedEmails[0] || '',
    assignedName: raw.assignedName || assignedNames[0] || '',
    assignedUserIds,
    assignedEmails,
    assignedNames,
    pinHash: raw.pinHash || '',
    hasPin: Boolean(raw.hasPin),
    active: raw.active !== false,
    createdBy: raw.createdBy || '',
    createdAtIso: raw.createdAt?.toDate ? raw.createdAt.toDate().toISOString() : undefined,
    updatedAtIso: raw.updatedAt?.toDate ? raw.updatedAt.toDate().toISOString() : undefined,
  };
}

export function subscribeTeamAlbumPdvs(
  teamId: string,
  user: User,
  isSupervisorOrAbove: boolean,
  onData: (pdvs: AlbumPdvRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const colRef = collection(db, 'teams', teamId, 'albumPdvs');

  if (isSupervisorOrAbove) {
    const q = query(colRef, limit(150));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => parseAlbumPdvDoc(d.data()))
          .sort((a, b) => a.nombrePdv.localeCompare(b.nombrePdv, 'es'));
        onData(list);
      },
      (err) => {
        console.error('Album PDVs subscription error:', err);
        onError?.(err);
      },
    );
  }

  // Strict Store Isolation for field_tech: combine single + multi-leader UID & email queries
  const byUid = new Map<string, AlbumPdvRecord>();
  const byUidsArr = new Map<string, AlbumPdvRecord>();
  const byEmail = new Map<string, AlbumPdvRecord>();
  const byEmailsArr = new Map<string, AlbumPdvRecord>();
  const emitMerged = () => {
    const merged = new Map<string, AlbumPdvRecord>([
      ...byUid,
      ...byUidsArr,
      ...byEmail,
      ...byEmailsArr,
    ]);
    const list = Array.from(merged.values()).sort((a, b) =>
      a.nombrePdv.localeCompare(b.nombrePdv, 'es'),
    );
    onData(list);
  };

  const unsubs: Array<() => void> = [];

  unsubs.push(
    onSnapshot(
      query(colRef, where('assignedUserId', '==', user.uid), limit(50)),
      (snap) => {
        byUid.clear();
        snap.docs.forEach((d) => {
          const item = parseAlbumPdvDoc(d.data());
          byUid.set(item.id, item);
        });
        emitMerged();
      },
      (err) => {
        console.error('Assigned PDV (UID) listener error:', err);
        onError?.(err);
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(colRef, where('assignedUserIds', 'array-contains', user.uid), limit(50)),
      (snap) => {
        byUidsArr.clear();
        snap.docs.forEach((d) => {
          const item = parseAlbumPdvDoc(d.data());
          byUidsArr.set(item.id, item);
        });
        emitMerged();
      },
      (err) => {
        console.error('Assigned PDV (UIDs array) listener error:', err);
      },
    ),
  );

  const emailLower = (user.email || '').trim().toLowerCase();
  if (emailLower) {
    unsubs.push(
      onSnapshot(
        query(colRef, where('assignedEmail', '==', emailLower), limit(50)),
        (snap) => {
          byEmail.clear();
          snap.docs.forEach((d) => {
            const item = parseAlbumPdvDoc(d.data());
            byEmail.set(item.id, item);
          });
          emitMerged();
        },
        (err) => {
          console.error('Assigned PDV (email) listener error:', err);
          onError?.(err);
        },
      ),
    );
    unsubs.push(
      onSnapshot(
        query(colRef, where('assignedEmails', 'array-contains', emailLower), limit(50)),
        (snap) => {
          byEmailsArr.clear();
          snap.docs.forEach((d) => {
            const item = parseAlbumPdvDoc(d.data());
            byEmailsArr.set(item.id, item);
          });
          emitMerged();
        },
        (err) => {
          console.error('Assigned PDV (emails array) listener error:', err);
        },
      ),
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function saveAlbumPdvDoc(
  teamId: string,
  pdv: {
    id?: string;
    codigoPdv: string;
    nombrePdv: string;
    marca: AlbumMarca;
    ciudad: string;
    direccionOficial?: string;
    codigoPostal?: string;
    lat?: number;
    lng?: number;
    tieneParque: boolean;
    palabrasClaveOcr?: string;
    assignedUserId?: string;
    assignedEmail?: string;
    assignedName?: string;
    assignedUserIds?: string[];
    assignedEmails?: string[];
    assignedNames?: string[];
    pinHash?: string;
    hasPin?: boolean;
    active?: boolean;
  },
  actorUid: string,
  isNew: boolean,
): Promise<string> {
  const id = pdv.id || makeAlbumSafeId('pdv');
  const path = `teams/${teamId}/albumPdvs/${id}`;
  const cleanEmail = (pdv.assignedEmail || '').trim().toLowerCase().slice(0, 200);
  const cleanUid = (pdv.assignedUserId || '').trim().slice(0, 128);
  const cleanName = (pdv.assignedName || '').trim().slice(0, 120);
  const assignedUserIds = Array.from(
    new Set([...(pdv.assignedUserIds || []), ...(cleanUid ? [cleanUid] : [])].map((v) => v.trim()).filter(Boolean)),
  ).slice(0, 15);
  const assignedEmails = Array.from(
    new Set(
      [...(pdv.assignedEmails || []), ...(cleanEmail ? [cleanEmail] : [])]
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).slice(0, 15);
  const assignedNames = (
    Array.isArray(pdv.assignedNames) && pdv.assignedNames.length > 0
      ? pdv.assignedNames
      : cleanName
      ? [cleanName]
      : []
  )
    .map((v) => v.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 15);

  const cleanPinHash = (pdv.pinHash || '').slice(0, 64);
  const coordsPatch =
    typeof pdv.lat === 'number' &&
    typeof pdv.lng === 'number' &&
    Number.isFinite(pdv.lat) &&
    Number.isFinite(pdv.lng)
      ? {lat: pdv.lat, lng: pdv.lng}
      : {};

  try {
    if (isNew) {
      await setDoc(doc(db, 'teams', teamId, 'albumPdvs', id), {
        id,
        teamId,
        codigoPdv: pdv.codigoPdv.trim().toUpperCase().slice(0, 40) || id.slice(-6).toUpperCase(),
        nombrePdv: pdv.nombrePdv.trim().slice(0, 140),
        marca: pdv.marca,
        ciudad: (pdv.ciudad || '').trim().slice(0, 80),
        direccionOficial: (pdv.direccionOficial || '').trim().slice(0, 240),
        codigoPostal: (pdv.codigoPostal || '').trim().slice(0, 24),
        ...coordsPatch,
        tieneParque: Boolean(pdv.tieneParque),
        palabrasClaveOcr: (pdv.palabrasClaveOcr || '').trim().slice(0, 300),
        assignedUserId: cleanUid || assignedUserIds[0] || '',
        assignedEmail: cleanEmail || assignedEmails[0] || '',
        assignedName: cleanName || assignedNames[0] || '',
        assignedUserIds,
        assignedEmails,
        assignedNames,
        pinHash: cleanPinHash,
        hasPin: Boolean(cleanPinHash),
        active: pdv.active !== false,
        createdBy: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'teams', teamId, 'albumPdvs', id), {
        codigoPdv: pdv.codigoPdv.trim().toUpperCase().slice(0, 40) || id.slice(-6).toUpperCase(),
        nombrePdv: pdv.nombrePdv.trim().slice(0, 140),
        marca: pdv.marca,
        ciudad: (pdv.ciudad || '').trim().slice(0, 80),
        direccionOficial: (pdv.direccionOficial || '').trim().slice(0, 240),
        codigoPostal: (pdv.codigoPostal || '').trim().slice(0, 24),
        ...coordsPatch,
        tieneParque: Boolean(pdv.tieneParque),
        palabrasClaveOcr: (pdv.palabrasClaveOcr || '').trim().slice(0, 300),
        assignedUserId: cleanUid || assignedUserIds[0] || '',
        assignedEmail: cleanEmail || assignedEmails[0] || '',
        assignedName: cleanName || assignedNames[0] || '',
        assignedUserIds,
        assignedEmails,
        assignedNames,
        pinHash: cleanPinHash,
        hasPin: Boolean(cleanPinHash),
        active: pdv.active !== false,
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateAlbumPdvPinDoc(
  teamId: string,
  pdvId: string,
  rawPin: string,
): Promise<{hasPin: boolean; pinHash: string}> {
  const path = `teams/${teamId}/albumPdvs/${pdvId}`;
  try {
    const pinHash = await hashAlbumPin(rawPin);
    const hasPin = Boolean(pinHash);
    await updateDoc(doc(db, 'teams', teamId, 'albumPdvs', pdvId), {
      pinHash,
      hasPin,
      updatedAt: serverTimestamp(),
    });
    return {hasPin, pinHash};
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateAlbumPdvLeadersDoc(
  teamId: string,
  pdvId: string,
  leaders: AlbumPdvLeader[],
  members: TeamMember[] = [],
): Promise<void> {
  const path = `teams/${teamId}/albumPdvs/${pdvId}`;
  const normalized = normalizeAlbumLeadersList(leaders, members);
  try {
    await updateDoc(doc(db, 'teams', teamId, 'albumPdvs', pdvId), {
      assignedUserId: normalized.assignedUserId,
      assignedEmail: normalized.assignedEmail,
      assignedName: normalized.assignedName,
      assignedUserIds: normalized.assignedUserIds,
      assignedEmails: normalized.assignedEmails,
      assignedNames: normalized.assignedNames,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function assignAlbumPdvLeaderDoc(
  teamId: string,
  pdvId: string,
  assignment: {assignedUserId: string; assignedEmail: string; assignedName: string},
): Promise<void> {
  const hasAny = Boolean(assignment.assignedUserId || assignment.assignedEmail);
  await updateAlbumPdvLeadersDoc(
    teamId,
    pdvId,
    hasAny
      ? [
          {
            uid: assignment.assignedUserId,
            email: assignment.assignedEmail,
            name: assignment.assignedName,
          },
        ]
      : [],
  );
}

export async function deleteAlbumPdvDoc(teamId: string, pdvId: string): Promise<void> {
  const path = `teams/${teamId}/albumPdvs/${pdvId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'albumPdvs', pdvId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function batchImportAlbumPdvsToFirestore(
  teamId: string,
  rows: ParsedPdvImportRow[],
  actorUid: string,
  members: TeamMember[],
  existingPdvs: AlbumPdvRecord[] = [],
): Promise<number> {
  const path = `teams/${teamId}/albumPdvs`;
  try {
    const existingByCode = new Map<string, AlbumPdvRecord>();
    for (const p of existingPdvs) {
      if (p.codigoPdv) existingByCode.set(p.codigoPdv.trim().toUpperCase(), p);
    }

    let processed = 0;
    // Chunk by 40 docs per batch for safe atomic commits
    for (let i = 0; i < rows.length; i += 40) {
      const chunk = rows.slice(i, i + 40);
      const batch = writeBatch(db);
      for (const row of chunk) {
        const cleanCode = row.codigoPdv.trim().toUpperCase().slice(0, 40);
        const existing = existingByCode.get(cleanCode);
        const rowEmails =
          Array.isArray(row.assignedEmails) && row.assignedEmails.length > 0
            ? row.assignedEmails
            : row.assignedEmail
            ? [row.assignedEmail.trim().toLowerCase()]
            : [];
        const rawLeaders: AlbumPdvLeader[] =
          rowEmails.length > 0
            ? rowEmails.map((em) => ({email: em, name: ''}))
            : existing
            ? getPdvAssignedLeaders(existing, members)
            : [];
        const normalizedLeaders = normalizeAlbumLeadersList(rawLeaders, members);
        const pinHash = row.rawPin ? await hashAlbumPin(row.rawPin) : '';

        if (existing) {
          batch.update(doc(db, 'teams', teamId, 'albumPdvs', existing.id), {
            codigoPdv: cleanCode,
            nombrePdv: row.nombrePdv.trim().slice(0, 140),
            marca: row.marca,
            ciudad: (row.ciudad || '').trim().slice(0, 80),
            direccionOficial: (row.direccionOficial || '').trim().slice(0, 240),
            tieneParque: Boolean(row.tieneParque),
            palabrasClaveOcr: `${row.marca.toLowerCase()}, ${row.nombrePdv.toLowerCase()}, ${row.ciudad.toLowerCase()}`.slice(
              0,
              300,
            ),
            assignedUserId: normalizedLeaders.assignedUserId,
            assignedEmail: normalizedLeaders.assignedEmail,
            assignedName: normalizedLeaders.assignedName,
            assignedUserIds: normalizedLeaders.assignedUserIds,
            assignedEmails: normalizedLeaders.assignedEmails,
            assignedNames: normalizedLeaders.assignedNames,
            ...(row.rawPin ? {pinHash, hasPin: Boolean(pinHash)} : {}),
            active: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          const id = makeAlbumSafeId('pdv');
          batch.set(doc(db, 'teams', teamId, 'albumPdvs', id), {
            id,
            teamId,
            codigoPdv: cleanCode,
            nombrePdv: row.nombrePdv.trim().slice(0, 140),
            marca: row.marca,
            ciudad: (row.ciudad || '').trim().slice(0, 80),
            direccionOficial: (row.direccionOficial || '').trim().slice(0, 240),
            codigoPostal: '',
            tieneParque: Boolean(row.tieneParque),
            palabrasClaveOcr: `${row.marca.toLowerCase()}, ${row.nombrePdv.toLowerCase()}, ${row.ciudad.toLowerCase()}`.slice(
              0,
              300,
            ),
            assignedUserId: normalizedLeaders.assignedUserId,
            assignedEmail: normalizedLeaders.assignedEmail,
            assignedName: normalizedLeaders.assignedName,
            assignedUserIds: normalizedLeaders.assignedUserIds,
            assignedEmails: normalizedLeaders.assignedEmails,
            assignedNames: normalizedLeaders.assignedNames,
            pinHash,
            hasPin: Boolean(pinHash),
            active: true,
            createdBy: actorUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        processed++;
      }
      await batch.commit();
    }
    return processed;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function seedCostaSurStarterPdvsToFirestore(
  teamId: string,
  actorUid: string,
): Promise<number> {
  const rows: ParsedPdvImportRow[] = COSTA_SUR_STARTER_PDVS.map((s) => ({
    codigoPdv: s.codigoPdv,
    nombrePdv: s.nombrePdv,
    marca: s.marca,
    ciudad: s.ciudad,
    assignedEmail: '',
    rawPin: '',
    tieneParque: s.tieneParque,
    direccionOficial: s.direccionOficial,
  }));
  return batchImportAlbumPdvsToFirestore(teamId, rows, actorUid, []);
}

function parseAlbumPhotoDoc(raw: Record<string, any>): AlbumPhotoRecord {
  return {
    id: raw.id,
    teamId: raw.teamId,
    pdvId: raw.pdvId,
    codigoPdv: raw.codigoPdv || '',
    nombrePdv: raw.nombrePdv || '',
    marca: raw.marca || 'POPSY',
    periodo: raw.periodo || getCurrentAlbumPeriodoYm(),
    ranura: raw.ranura || '',
    estado: raw.estado || 'PENDIENTE',
    observacion: raw.observacion || '',
    observacionAdmin: raw.observacionAdmin || '',
    thumbnailDataUrl: raw.thumbnailDataUrl || '',
    driveFileId: raw.driveFileId || '',
    driveUrl: raw.driveUrl || '',
    rotacionDeg: typeof raw.rotacionDeg === 'number' ? raw.rotacionDeg : 0,
    codigoVerificacion: raw.codigoVerificacion || '',
    gps: raw.gps || '',
    plusCode: raw.plusCode || '',
    precisionGpsM: typeof raw.precisionGpsM === 'number' ? raw.precisionGpsM : undefined,
    origenApp: raw.origenApp === 'ARCHIVO' ? 'ARCHIVO' : 'GEOCAM',
    anchoPx: typeof raw.anchoPx === 'number' ? raw.anchoPx : undefined,
    altoPx: typeof raw.altoPx === 'number' ? raw.altoPx : undefined,
    authorId: raw.authorId || '',
    authorName: raw.authorName || '',
    assignedEmail: raw.assignedEmail || '',
    assignedUserId: raw.assignedUserId || '',
    assignedEmails: Array.isArray(raw.assignedEmails) ? raw.assignedEmails : [],
    assignedUserIds: Array.isArray(raw.assignedUserIds) ? raw.assignedUserIds : [],
    fechaSubidaIso: raw.fechaSubidaIso || new Date().toISOString(),
  };
}

export function subscribeTeamAlbumPhotos(
  teamId: string,
  periodo: string,
  user: User,
  isSupervisorOrAbove: boolean,
  onData: (photos: AlbumPhotoRecord[]) => void,
  onError?: (err: unknown) => void,
): () => void {
  const colRef = collection(db, 'teams', teamId, 'albumPhotos');

  if (isSupervisorOrAbove) {
    const q = query(colRef, where('periodo', '==', periodo), limit(300));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => parseAlbumPhotoDoc(d.data()))
          .sort(
            (a, b) =>
              new Date(b.fechaSubidaIso || 0).getTime() - new Date(a.fechaSubidaIso || 0).getTime(),
          );
        onData(list);
      },
      (err) => {
        console.error('Album photos subscription error:', err);
        onError?.(err);
      },
    );
  }

  // Store-isolated listener for field_tech (supports single + multi-leader assignments)
  const byAuthor = new Map<string, AlbumPhotoRecord>();
  const byEmail = new Map<string, AlbumPhotoRecord>();
  const byEmailsArr = new Map<string, AlbumPhotoRecord>();
  const byUidsArr = new Map<string, AlbumPhotoRecord>();
  const emitMerged = () => {
    const merged = new Map<string, AlbumPhotoRecord>([
      ...byAuthor,
      ...byEmail,
      ...byEmailsArr,
      ...byUidsArr,
    ]);
    const list = Array.from(merged.values())
      .filter((p) => p.periodo === periodo)
      .sort(
        (a, b) =>
          new Date(b.fechaSubidaIso || 0).getTime() - new Date(a.fechaSubidaIso || 0).getTime(),
      );
    onData(list);
  };

  const unsubs: Array<() => void> = [];
  unsubs.push(
    onSnapshot(
      query(colRef, where('authorId', '==', user.uid), limit(150)),
      (snap) => {
        byAuthor.clear();
        snap.docs.forEach((d) => {
          const item = parseAlbumPhotoDoc(d.data());
          byAuthor.set(item.id, item);
        });
        emitMerged();
      },
      (err) => {
        console.error('Album photos (author) error:', err);
        onError?.(err);
      },
    ),
  );

  unsubs.push(
    onSnapshot(
      query(colRef, where('assignedUserIds', 'array-contains', user.uid), limit(150)),
      (snap) => {
        byUidsArr.clear();
        snap.docs.forEach((d) => {
          const item = parseAlbumPhotoDoc(d.data());
          byUidsArr.set(item.id, item);
        });
        emitMerged();
      },
      (err) => {
        console.error('Album photos (assignedUserIds) error:', err);
      },
    ),
  );

  const emailLower = (user.email || '').trim().toLowerCase();
  if (emailLower) {
    unsubs.push(
      onSnapshot(
        query(colRef, where('assignedEmail', '==', emailLower), limit(150)),
        (snap) => {
          byEmail.clear();
          snap.docs.forEach((d) => {
            const item = parseAlbumPhotoDoc(d.data());
            byEmail.set(item.id, item);
          });
          emitMerged();
        },
        (err) => {
          console.error('Album photos (assignedEmail) error:', err);
          onError?.(err);
        },
      ),
    );
    unsubs.push(
      onSnapshot(
        query(colRef, where('assignedEmails', 'array-contains', emailLower), limit(150)),
        (snap) => {
          byEmailsArr.clear();
          snap.docs.forEach((d) => {
            const item = parseAlbumPhotoDoc(d.data());
            byEmailsArr.set(item.id, item);
          });
          emitMerged();
        },
        (err) => {
          console.error('Album photos (assignedEmails) error:', err);
        },
      ),
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function createAlbumPhotoDoc(
  teamId: string,
  photo: Omit<AlbumPhotoRecord, 'id' | 'teamId'>,
): Promise<string> {
  const id = makeAlbumSafeId('aph');
  const path = `teams/${teamId}/albumPhotos/${id}`;
  const cleanEmail = (photo.assignedEmail || '').trim().toLowerCase().slice(0, 200);
  const cleanUid = (photo.assignedUserId || '').slice(0, 128);
  const assignedEmails = Array.from(
    new Set(
      [...(photo.assignedEmails || []), ...(cleanEmail ? [cleanEmail] : [])]
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  ).slice(0, 15);
  const assignedUserIds = Array.from(
    new Set(
      [...(photo.assignedUserIds || []), ...(cleanUid ? [cleanUid] : [])]
        .map((u) => u.trim())
        .filter(Boolean),
    ),
  ).slice(0, 15);
  try {
    const payload: Record<string, unknown> = {
      id,
      teamId,
      pdvId: photo.pdvId,
      codigoPdv: photo.codigoPdv.slice(0, 40),
      nombrePdv: photo.nombrePdv.slice(0, 140),
      marca: photo.marca,
      periodo: photo.periodo,
      ranura: photo.ranura.slice(0, 120),
      estado: photo.estado,
      observacion: (photo.observacion || '').slice(0, 600),
      observacionAdmin: (photo.observacionAdmin || '').slice(0, 600),
      thumbnailDataUrl: (photo.thumbnailDataUrl || '').slice(0, 315000),
      driveFileId: (photo.driveFileId || '').slice(0, 180),
      driveUrl: (photo.driveUrl || '').slice(0, 500),
      rotacionDeg: typeof photo.rotacionDeg === 'number' ? photo.rotacionDeg : 0,
      codigoVerificacion: (photo.codigoVerificacion || '').slice(0, 40),
      gps: (photo.gps || '').slice(0, 120),
      plusCode: (photo.plusCode || '').slice(0, 40),
      origenApp: photo.origenApp === 'ARCHIVO' ? 'ARCHIVO' : 'GEOCAM',
      authorId: photo.authorId,
      authorName: photo.authorName.slice(0, 120),
      assignedEmail: cleanEmail || assignedEmails[0] || '',
      assignedUserId: cleanUid || assignedUserIds[0] || '',
      assignedEmails,
      assignedUserIds,
      fechaSubidaIso: photo.fechaSubidaIso.slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof photo.precisionGpsM === 'number') payload.precisionGpsM = photo.precisionGpsM;
    if (typeof photo.anchoPx === 'number') payload.anchoPx = photo.anchoPx;
    if (typeof photo.altoPx === 'number') payload.altoPx = photo.altoPx;

    await setDoc(doc(db, 'teams', teamId, 'albumPhotos', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewAlbumPhotoDoc(
  teamId: string,
  photoId: string,
  estado: AlbumEstadoFoto,
  observacionAdmin = '',
): Promise<void> {
  const path = `teams/${teamId}/albumPhotos/${photoId}`;
  try {
    await updateDoc(doc(db, 'teams', teamId, 'albumPhotos', photoId), {
      estado,
      observacionAdmin: observacionAdmin.trim().slice(0, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function attachDriveBackupToAlbumPhotoDoc(
  teamId: string,
  photoId: string,
  driveFileId: string,
  driveUrl: string,
): Promise<void> {
  const path = `teams/${teamId}/albumPhotos/${photoId}`;
  try {
    await updateDoc(doc(db, 'teams', teamId, 'albumPhotos', photoId), {
      driveFileId: driveFileId.slice(0, 180),
      driveUrl: driveUrl.slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAlbumPhotoDoc(teamId: string, photoId: string): Promise<void> {
  const path = `teams/${teamId}/albumPhotos/${photoId}`;
  try {
    await deleteDoc(doc(db, 'teams', teamId, 'albumPhotos', photoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadTeamAlbumEmissions(teamId: string): Promise<AlbumEmissionRecord[]> {
  const path = `teams/${teamId}/albumEmissions`;
  try {
    const snap = await getDocs(query(collection(db, 'teams', teamId, 'albumEmissions'), limit(30)));
    return snap.docs
      .map((d) => {
        const raw = d.data();
        return {
          id: raw.id,
          teamId: raw.teamId,
          periodo: raw.periodo,
          titulo: raw.titulo,
          nombreArchivo: raw.nombreArchivo,
          driveUrl: raw.driveUrl || '',
          totalDiapositivas: typeof raw.totalDiapositivas === 'number' ? raw.totalDiapositivas : 0,
          emitidaPorUid: raw.emitidaPorUid || '',
          emitidaPorNombre: raw.emitidaPorNombre || '',
          fechaEmisionIso: raw.fechaEmisionIso || '',
        };
      })
      .sort(
        (a, b) =>
          new Date(b.fechaEmisionIso || 0).getTime() - new Date(a.fechaEmisionIso || 0).getTime(),
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAlbumEmissionDoc(
  teamId: string,
  emission: Omit<AlbumEmissionRecord, 'id' | 'teamId'>,
): Promise<AlbumEmissionRecord> {
  const id = makeAlbumSafeId('emi');
  const path = `teams/${teamId}/albumEmissions/${id}`;
  try {
    await setDoc(doc(db, 'teams', teamId, 'albumEmissions', id), {
      id,
      teamId,
      periodo: emission.periodo,
      titulo: emission.titulo.slice(0, 140),
      nombreArchivo: emission.nombreArchivo.slice(0, 180),
      driveUrl: (emission.driveUrl || '').slice(0, 500),
      totalDiapositivas: Math.max(0, Math.min(500, Math.round(emission.totalDiapositivas))),
      emitidaPorUid: emission.emitidaPorUid,
      emitidaPorNombre: emission.emitidaPorNombre.slice(0, 120),
      fechaEmisionIso: emission.fechaEmisionIso.slice(0, 40),
      createdAt: serverTimestamp(),
    });
    return {id, teamId, ...emission};
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ============================================================================
// LOCAL MODE SNAPSHOT STORAGE (Offline / Signed-Out Zero-Error Mode)
// ============================================================================

const LOCAL_NATIVE_ALBUM_KEY = 'geocam_native_album_local_v2';

export interface LocalNativeAlbumState {
  config: AlbumTeamConfig;
  pdvs: AlbumPdvRecord[];
  photos: AlbumPhotoRecord[];
  emissions: AlbumEmissionRecord[];
}

export function loadLocalNativeAlbumState(teamId = 'local_team'): LocalNativeAlbumState {
  try {
    const raw = localStorage.getItem(LOCAL_NATIVE_ALBUM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalNativeAlbumState>;
      return {
        config: parsed.config || createDefaultAlbumConfig(teamId, 'Espacio Local'),
        pdvs: Array.isArray(parsed.pdvs) ? parsed.pdvs : [],
        photos: Array.isArray(parsed.photos) ? parsed.photos : [],
        emissions: Array.isArray(parsed.emissions) ? parsed.emissions : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    config: createDefaultAlbumConfig(teamId, 'Espacio Local'),
    pdvs: [],
    photos: [],
    emissions: [],
  };
}

export function saveLocalNativeAlbumState(state: LocalNativeAlbumState): void {
  try {
    localStorage.setItem(LOCAL_NATIVE_ALBUM_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}
