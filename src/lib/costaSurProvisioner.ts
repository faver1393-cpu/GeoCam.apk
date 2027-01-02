import * as XLSX from 'xlsx';
import {triggerBrowserDownload} from './exporters';

export interface NewUserAlbumWorkspaceInput {
  districtName: string;
  adminPin: string;
  cityName: string;
  firstPdvName: string;
  firstPdvBrand: 'POPSY' | 'JUAN_VALDEZ';
  firstPdvPin: string;
  leaderName: string;
}

export interface ProvisionedDriveAlbumResult {
  rootFolderId: string;
  rootFolderName: string;
  rootFolderUrl: string;
  fotosFolderId: string;
  presentacionesFolderId: string;
  sheetId: string;
  sheetName: string;
  sheetUrl: string;
}

const PROVISIONED_DOC_STORAGE_KEY = 'geocam_costa_sur_own_doc_v1';

export function getSavedProvisionedDoc(): ProvisionedDriveAlbumResult | null {
  try {
    const raw = localStorage.getItem(PROVISIONED_DOC_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ProvisionedDriveAlbumResult;
  } catch {
    return null;
  }
}

export function saveProvisionedDoc(doc: ProvisionedDriveAlbumResult): void {
  try {
    localStorage.setItem(PROVISIONED_DOC_STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // ignore storage limits
  }
}

function sanitizeCodePrefix(brand: 'POPSY' | 'JUAN_VALDEZ', city: string): string {
  const brandCode = brand === 'JUAN_VALDEZ' ? 'JV' : 'PY';
  const cityCode = (city || 'GEN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'GEN';
  return `${brandCode}-${cityCode}-01`;
}

export function buildAlbumStructureWorkbookBlob(
  input: NewUserAlbumWorkspaceInput,
  rootFolderId = 'PEGA_AQUI_EL_ID_DE_TU_CARPETA_DRIVE',
): Blob {
  const wb = XLSX.utils.book_new();
  const cleanDistrict = (input.districtName || 'MI DISTRITO').trim().toUpperCase();
  const cleanCity = (input.cityName || 'Ciudad Principal').trim();
  const cleanPdv = (input.firstPdvName || 'Punto de Venta Principal').trim();
  const cleanLeader = (input.leaderName || 'Líder de Punto').trim();
  const firstCode = sanitizeCodePrefix(input.firstPdvBrand, cleanCity);
  const secondBrand: 'POPSY' | 'JUAN_VALDEZ' =
    input.firstPdvBrand === 'POPSY' ? 'JUAN_VALDEZ' : 'POPSY';
  const secondCode = sanitizeCodePrefix(secondBrand, cleanCity);

  // 1. Hoja Config (exact keys required by Apps Script v2.0)
  const configRows = [
    ['clave', 'valor', 'descripcion'],
    ['CARPETA_RAIZ_ID', rootFolderId, 'ID de la carpeta raíz en Google Drive (generado automáticamente)'],
    ['ADMIN_PIN', input.adminPin.trim() || '1234', 'PIN maestro para ingresar como Administrador'],
    ['VENTANA_ABIERTA', 'AUTO', 'AUTO (hasta DIA_CIERRE), ABIERTA o CERRADA'],
    ['DIA_CIERRE', '5', 'Día límite del mes en modo AUTO'],
    ['TITULO_PORTADA_DEFAULT', cleanDistrict, 'Título por defecto en la portada del PowerPoint (.pptx)'],
    ['MODO_ESTRICTO_HORIZONTAL', 'SI', 'Exige fotos horizontales al Líder de punto (SI / NO)'],
    ['PERMITIR_ELIMINAR_LIDER', 'SI', 'Permite al Líder eliminar fotos PENDIENTE / DEVUELTA / NO_APLICA'],
  ];
  const shConfig = XLSX.utils.aoa_to_sheet(configRows);
  XLSX.utils.book_append_sheet(wb, shConfig, 'Config');

  // 2. Hoja PDVs (exact 14 columns from Apps Script v2.0)
  const pdvsRows = [
    [
      'codigo_pdv',
      'nombre_pdv',
      'ciudad',
      'lider',
      'pin',
      'tiene_parque',
      'palabras_clave_ocr',
      'activo',
      'marca',
      'nombre_marca_agua',
      'direccion_oficial',
      'codigo_postal',
      'lat',
      'lng',
    ],
    [
      firstCode,
      cleanPdv,
      cleanCity,
      cleanLeader,
      input.firstPdvPin.trim() || '1001',
      input.firstPdvBrand === 'POPSY' ? 'SI' : 'NO',
      `${cleanPdv.toLowerCase()}, ${cleanCity.toLowerCase()}`,
      'SI',
      input.firstPdvBrand,
      cleanPdv,
      '',
      '',
      '',
      '',
    ],
    [
      secondCode,
      secondBrand === 'JUAN_VALDEZ' ? `Juan Valdez ${cleanCity}` : `Popsy ${cleanCity}`,
      cleanCity,
      'Líder 2',
      '1002',
      secondBrand === 'POPSY' ? 'SI' : 'NO',
      `${secondBrand === 'JUAN_VALDEZ' ? 'juan valdez' : 'popsy'}, ${cleanCity.toLowerCase()}`,
      'SI',
      secondBrand,
      secondBrand === 'JUAN_VALDEZ' ? `Juan Valdez ${cleanCity}` : `Popsy ${cleanCity}`,
      '',
      '',
      '',
      '',
    ],
  ];
  const shPdvs = XLSX.utils.aoa_to_sheet(pdvsRows);
  XLSX.utils.book_append_sheet(wb, shPdvs, 'PDVs');

  // 3. Hoja Fotos (exact 21 columns from Apps Script v2.0)
  const fotosRows = [
    [
      'id_registro',
      'periodo',
      'codigo_pdv',
      'nombre_pdv',
      'ranura',
      'archivo_nombre',
      'drive_file_id',
      'drive_url',
      'ancho_px',
      'alto_px',
      'fecha_subida',
      'subido_por',
      'estado',
      'observacion_admin',
      'marca',
      'rotacion_deg',
      'codigo_verificacion',
      'gps',
      'plus_code',
      'precision_gps_m',
      'origen_app',
    ],
  ];
  const shFotos = XLSX.utils.aoa_to_sheet(fotosRows);
  XLSX.utils.book_append_sheet(wb, shFotos, 'Fotos');

  // 4. Hoja Emisiones (exact 9 columns from Apps Script v2.0)
  const emisionesRows = [
    [
      'periodo',
      'titulo',
      'archivo',
      'drive_file_id',
      'drive_url',
      'fecha_emision',
      'total_diapositivas',
      'pdvs_incluidos',
      'reemision',
    ],
  ];
  const shEmisiones = XLSX.utils.aoa_to_sheet(emisionesRows);
  XLSX.utils.book_append_sheet(wb, shEmisiones, 'Emisiones');

  const arrayBuffer = XLSX.write(wb, {bookType: 'xlsx', type: 'array'});
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function downloadOfflineAlbumTemplateXlsx(input: NewUserAlbumWorkspaceInput): void {
  const blob = buildAlbumStructureWorkbookBlob(input);
  const slug = (input.districtName || 'Mi_Distrito')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 32);
  triggerBrowserDownload(blob, `GeoCam_Album_${slug}_Estructura.xlsx`);
}

async function createDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<{id: string; webViewLink: string}> {
  const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? {parents: [parentId]} : {}),
    }),
  });
  if (res.status === 401) throw new Error('DRIVE_UNAUTHORIZED');
  if (!res.ok) throw new Error('No se pudo crear la carpeta en Google Drive.');
  const data = (await res.json()) as {id: string; webViewLink?: string};
  return {
    id: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/drive/folders/${data.id}`,
  };
}

/**
 * Provisions a brand-new independent Google Drive folder + native Google Sheets document
 * with the exact 4-tab Costa Sur schema (Config with CARPETA_RAIZ_ID prefilled, PDVs, Fotos, Emisiones)
 * using GeoCam's existing `drive.file` OAuth scope.
 */
export async function createPersonalAlbumWorkspaceInDrive(
  accessToken: string,
  input: NewUserAlbumWorkspaceInput,
): Promise<ProvisionedDriveAlbumResult> {
  const cleanTitle = (input.districtName || 'Mi Distrito').trim();
  const rootFolderName = `GeoCam - Álbum Fotográfico (${cleanTitle})`;

  // 1. Create root Drive folder & standard subfolders (Fotos, Presentaciones)
  const rootFolder = await createDriveFolder(accessToken, rootFolderName);
  const [fotosFolder, presFolder] = await Promise.all([
    createDriveFolder(accessToken, 'Fotos', rootFolder.id),
    createDriveFolder(accessToken, 'Presentaciones', rootFolder.id),
  ]);

  // 2. Build workbook with rootFolder.id already injected into Config!CARPETA_RAIZ_ID
  const xlsxBlob = buildAlbumStructureWorkbookBlob(input, rootFolder.id);
  const sheetName = `Base de Datos - Álbum ${cleanTitle}`;

  // 3. Upload & convert to native Google Spreadsheet inside rootFolder
  const boundary = 'geocam_sheet_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: sheetName,
    mimeType: 'application/vnd.google-apps.spreadsheet',
    parents: [rootFolder.id],
  });

  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`,
    xlsxBlob,
    `\r\n--${boundary}--`,
  ]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );

  if (uploadRes.status === 401) throw new Error('DRIVE_UNAUTHORIZED');
  if (!uploadRes.ok) {
    throw new Error('No se pudo crear la hoja de cálculo en tu Google Drive.');
  }

  const sheetData = (await uploadRes.json()) as {
    id: string;
    name?: string;
    webViewLink?: string;
  };

  const result: ProvisionedDriveAlbumResult = {
    rootFolderId: rootFolder.id,
    rootFolderName,
    rootFolderUrl: rootFolder.webViewLink,
    fotosFolderId: fotosFolder.id,
    presentacionesFolderId: presFolder.id,
    sheetId: sheetData.id,
    sheetName: sheetData.name || sheetName,
    sheetUrl:
      sheetData.webViewLink ||
      `https://docs.google.com/spreadsheets/d/${sheetData.id}/edit`,
  };

  saveProvisionedDoc(result);
  return result;
}

export async function fetchAppsScriptBackendSource(): Promise<string> {
  const res = await fetch('/templates/geocam_album_backend.gs');
  if (!res.ok) {
    throw new Error('No se pudo cargar la plantilla Codigo.gs.');
  }
  return await res.text();
}
