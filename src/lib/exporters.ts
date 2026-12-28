import {jsPDF} from 'jspdf';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import type {AttendanceLog, FieldCapture, KmlOverlayLayer} from '../types/geocam';
import {getLocalMedia} from './offlineDb';

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function resolveCaptureDataUrl(capture: FieldCapture): Promise<string> {
  const local = await getLocalMedia(capture.id);
  if (local?.stampedBlob && local.mimeType.startsWith('image/')) {
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || capture.thumbnailDataUrl || ''));
      reader.readAsDataURL(local.stampedBlob);
    });
  }
  return capture.thumbnailDataUrl || '';
}

async function resolveCaptureBlob(capture: FieldCapture): Promise<Blob | null> {
  const local = await getLocalMedia(capture.id);
  if (local?.stampedBlob) return local.stampedBlob;
  if (!capture.thumbnailDataUrl) return null;
  const res = await fetch(capture.thumbnailDataUrl);
  return await res.blob();
}

// 1. Professional PDF Report (Cover + Structured Photo Cards)
export async function exportPdfReport(
  captures: FieldCapture[],
  reportTitle: string,
  teamName: string,
): Promise<Blob> {
  const pdf = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();

  // Cover page
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, pageW, 68, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(24);
  pdf.text('GeoCam · Informe Fotográfico', 18, 30);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(13);
  pdf.text(reportTitle || 'Reporte de Evidencia en Campo', 18, 44);
  pdf.setFontSize(10);
  pdf.setTextColor(203, 213, 225);
  pdf.text(`Equipo: ${teamName}  ·  Generado: ${new Date().toLocaleString('es-CO')}`, 18, 56);

  // Summary block
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  pdf.text('Resumen Ejecutivo', 18, 86);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  const photoCount = captures.filter((c) => c.mediaType === 'photo').length;
  const videoCount = captures.filter((c) => c.mediaType === 'video').length;
  const projects = Array.from(new Set(captures.map((c) => c.projectName))).join(', ');
  pdf.text(`Total de evidencias incluidas: ${captures.length} (${photoCount} fotos, ${videoCount} videos)`, 18, 96);
  pdf.text(`Proyectos cubiertos: ${projects || 'General'}`, 18, 104);
  pdf.text('Todas las capturas incluyen código alfanumérico de verificación antifraude de 14 caracteres.', 18, 112);

  // Per-photo pages (2 cards per page)
  for (let i = 0; i < captures.length; i++) {
    const cap = captures[i];
    const slot = i % 2;
    if (slot === 0) {
      pdf.addPage();
    }
    const topY = slot === 0 ? 16 : 154;

    pdf.setDrawColor(226, 232, 240);
    pdf.setFillColor(248, 250, 252);
    pdf.roundedRect(14, topY, pageW - 28, 128, 3, 3, 'FD');

    const imgData = await resolveCaptureDataUrl(cap);
    if (imgData && imgData.startsWith('data:image/')) {
      try {
        pdf.addImage(imgData, 'JPEG', 18, topY + 6, 78, 96);
      } catch {
        // skip invalid image
      }
    }

    const metaX = 102;
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(`${i + 1}. ${cap.fileName.slice(0, 38)}`, metaX, topY + 14);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(51, 65, 85);
    const rows = [
      `Proyecto: ${cap.projectName}`,
      `Autor: ${cap.authorName}`,
      `Fecha/Hora: ${new Date(cap.networkTimeIso || cap.capturedAtIso).toLocaleString('es-CO')}`,
      `Código de Foto: ${cap.photoCode}`,
      `Origen: ${cap.source === 'live_camera' ? 'Cámara directa GeoCam' : 'Galería importada'}`,
      `GPS: ${
        typeof cap.lat === 'number' && typeof cap.lng === 'number'
          ? `${cap.lat.toFixed(6)}, ${cap.lng.toFixed(6)}`
          : 'Sin GPS'
      }`,
      `Altitud / Brújula: ${cap.altitudeM != null ? `${Math.round(cap.altitudeM)}m` : '--'} / ${
        cap.azimuthDeg != null ? `${Math.round(cap.azimuthDeg)}°` : '--'
      }`,
      `Dirección: ${(cap.address || 'Sin dirección').slice(0, 75)}`,
      `Notas: ${(cap.notes || 'Sin notas').slice(0, 95)}`,
    ];

    let ry = topY + 24;
    for (const r of rows) {
      const wrapped = pdf.splitTextToSize(r, pageW - metaX - 18) as string[];
      pdf.text(wrapped, metaX, ry);
      ry += wrapped.length * 4.8 + 1.8;
    }

    // Footer page number
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text(`GeoCam · Página ${pdf.getNumberOfPages()}`, pageW - 44, pageH - 8);
  }

  return pdf.output('blob');
}

// 2. Excel (.xlsx) Photo Sheet + Attendance Sheet
export function exportExcelWorkbook(
  captures: FieldCapture[],
  attendance: AttendanceLog[],
  fileName = 'GeoCam_Reporte.xlsx',
): Blob {
  const wb = XLSX.utils.book_new();

  const photoRows = captures.map((c, idx) => ({
    '#': idx + 1,
    Archivo: c.fileName,
    Tipo: c.mediaType === 'video' ? 'Video' : 'Foto',
    Proyecto: c.projectName,
    Autor: c.authorName,
    'Fecha/Hora Red': c.networkTimeIso || c.capturedAtIso,
    'Desfase Reloj (s)': c.clockDriftSec ?? 0,
    'Código de Foto (14)': c.photoCode,
    Origen: c.source === 'live_camera' ? 'Cámara GeoCam' : 'Galería',
    Dirección: c.address || '',
    Latitud: c.lat ?? '',
    Longitud: c.lng ?? '',
    'Altitud (m)': c.altitudeM ?? '',
    'Brújula (°)': c.azimuthDeg ?? '',
    Clima: c.weather || '',
    Plantilla: c.templateName || '',
    Checklist: c.checklistStep || '',
    Notas: c.notes || '',
    Etiquetas: (c.tags || []).join(', '),
    'Veredicto IA': c.aiVerdict || 'Sin analizar',
    'Enlace Drive': c.driveFileUrl || '',
    'Hash SHA-256': c.sha256,
  }));

  const wsPhotos = XLSX.utils.json_to_sheet(photoRows.length > 0 ? photoRows : [{Mensaje: 'Sin capturas'}]);
  XLSX.utils.book_append_sheet(wb, wsPhotos, 'Hoja de Fotos');

  if (attendance.length > 0) {
    const attRows = attendance.map((a) => ({
      Fecha: a.dateKey,
      Integrante: a.userName,
      Evento:
        a.eventType === 'clock_in'
          ? 'Entrada'
          : a.eventType === 'clock_out'
          ? 'Salida'
          : a.eventType === 'break_start'
          ? 'Inicio Descanso'
          : 'Fin Descanso',
      Hora: new Date(a.timestampIso).toLocaleTimeString('es-CO'),
      Dirección: a.address || '',
      Latitud: a.lat ?? '',
      Longitud: a.lng ?? '',
      'Código de Foto': a.photoCode,
    }));
    const wsAtt = XLSX.utils.json_to_sheet(attRows);
    XLSX.utils.book_append_sheet(wb, wsAtt, 'Asistencia');
  }

  const out = XLSX.write(wb, {bookType: 'xlsx', type: 'array'});
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  if (fileName) triggerBrowserDownload(blob, fileName);
  return blob;
}

// 3. Collage Builder (Screenshot 13: "Collage" export for WhatsApp / Before-After)
export async function exportCollageImage(
  captures: FieldCapture[],
  title: string,
): Promise<Blob> {
  const selected = captures.slice(0, 9);
  const cols = selected.length <= 2 ? selected.length || 1 : selected.length <= 4 ? 2 : 3;
  const rows = Math.ceil(Math.max(1, selected.length) / cols);
  const cellW = 640;
  const cellH = 800;
  const gap = 16;
  const headerH = 92;

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW + (cols + 1) * gap;
  canvas.height = headerH + rows * cellH + (rows + 1) * gap;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(title || 'GeoCam · Collage de Evidencias', gap + 8, 52);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `${selected.length} capturas · ${new Date().toLocaleDateString('es-CO')}`,
    gap + 8,
    78,
  );

  for (let i = 0; i < selected.length; i++) {
    const cap = selected[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gap + col * (cellW + gap);
    const y = headerH + gap + row * (cellH + gap);

    ctx.fillStyle = '#1E293B';
    ctx.fillRect(x, y, cellW, cellH);

    const dataUrl = await resolveCaptureDataUrl(cap);
    if (dataUrl) {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = dataUrl;
      });
      if (img) {
        const scale = Math.max(cellW / img.width, cellH / img.height);
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cellW, cellH);
        ctx.clip();
        ctx.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
        ctx.restore();
      }
    }
  }

  return await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b || new Blob()), 'image/jpeg', 0.9);
  });
}

// 4. ZIP Archive with standardized file names + CSV index
export async function exportZipArchive(captures: FieldCapture[]): Promise<Blob> {
  const zip = new JSZip();
  const csvLines = ['Archivo,Proyecto,Autor,FechaHora,CodigoFoto,Lat,Lng,Direccion,Notas'];

  for (const cap of captures) {
    const blob = await resolveCaptureBlob(cap);
    if (blob) {
      zip.file(cap.fileName, blob);
    }
    const local = await getLocalMedia(cap.id);
    if (local?.originalBlob) {
      zip.file(`originales/ORIG_${cap.fileName}`, local.originalBlob);
    }
    const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
    csvLines.push(
      [
        esc(cap.fileName),
        esc(cap.projectName),
        esc(cap.authorName),
        esc(cap.networkTimeIso || cap.capturedAtIso),
        esc(cap.photoCode),
        cap.lat ?? '',
        cap.lng ?? '',
        esc(cap.address || ''),
        esc(cap.notes || ''),
      ].join(','),
    );
  }

  zip.file('indice_evidencias.csv', csvLines.join('\n'));
  return await zip.generateAsync({type: 'blob'});
}

// 5. KMZ Archive for Google Earth (doc.kml + embedded photos + imported KML layers)
function xmlEscape(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function exportKmzArchive(
  captures: FieldCapture[],
  documentName: string,
  kmlLayers: KmlOverlayLayer[] = [],
): Promise<Blob> {
  const zip = new JSZip();
  const placemarks: string[] = [];

  for (let i = 0; i < captures.length; i++) {
    const cap = captures[i];
    if (typeof cap.lat !== 'number' || typeof cap.lng !== 'number') continue;
    const blob = await resolveCaptureBlob(cap);
    const relPath = `files/photo_${i + 1}_${cap.photoCode}.jpg`;
    if (blob && cap.mediaType === 'photo') {
      zip.file(relPath, blob);
    }
    const descHtml = `
      <div style="font-family:sans-serif;max-width:340px">
        ${cap.mediaType === 'photo' ? `<img src="${relPath}" style="width:320px;border-radius:6px;margin-bottom:8px"/>` : ''}
        <p><b>Proyecto:</b> ${xmlEscape(cap.projectName)}</p>
        <p><b>Código de Foto:</b> ${xmlEscape(cap.photoCode)}</p>
        <p><b>Fecha/Hora:</b> ${xmlEscape(cap.networkTimeIso || cap.capturedAtIso)}</p>
        <p><b>Autor:</b> ${xmlEscape(cap.authorName)}</p>
        <p><b>Dirección:</b> ${xmlEscape(cap.address || '')}</p>
        <p><b>Notas:</b> ${xmlEscape(cap.notes || '')}</p>
      </div>
    `;
    placemarks.push(`
      <Placemark>
        <name>${xmlEscape(cap.fileName)}</name>
        <description><![CDATA[${descHtml}]]></description>
        <Point>
          <coordinates>${cap.lng},${cap.lat},${cap.altitudeM ?? 0}</coordinates>
        </Point>
      </Placemark>`);
  }

  for (const layer of kmlLayers) {
    for (const line of layer.lines) {
      const coords = line.path.map((p) => `${p.lng},${p.lat},0`).join(' ');
      placemarks.push(`
      <Placemark>
        <name>${xmlEscape(line.name)}</name>
        <LineString><coordinates>${coords}</coordinates></LineString>
      </Placemark>`);
    }
    for (const poly of layer.polygons) {
      const coords = poly.paths.map((p) => `${p.lng},${p.lat},0`).join(' ');
      placemarks.push(`
      <Placemark>
        <name>${xmlEscape(poly.name)}</name>
        <Polygon><outerBoundaryIs><LinearRing><coordinates>${coords}</coordinates></LinearRing></outerBoundaryIs></Polygon>
      </Placemark>`);
    }
  }

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${xmlEscape(documentName || 'GeoCam Evidencias')}</name>
    ${placemarks.join('\n')}
  </Document>
</kml>`;

  zip.file('doc.kml', kml);
  return await zip.generateAsync({type: 'blob'});
}

// 6. KML File Parser for Map Overlay ("Superposición de mapas KML")
export function parseKmlText(kmlText: string, fileName: string): KmlOverlayLayer {
  const parser = new DOMParser();
  const xml = parser.parseFromString(kmlText, 'application/xml');
  const placemarks = Array.from(xml.getElementsByTagName('Placemark'));

  const points: KmlOverlayLayer['points'] = [];
  const lines: KmlOverlayLayer['lines'] = [];
  const polygons: KmlOverlayLayer['polygons'] = [];

  const parseCoords = (text: string): Array<{lat: number; lng: number}> => {
    return text
      .trim()
      .split(/\s+/)
      .map((tuple) => {
        const [lngStr, latStr] = tuple.split(',');
        const lat = Number(latStr);
        const lng = Number(lngStr);
        return Number.isFinite(lat) && Number.isFinite(lng) ? {lat, lng} : null;
      })
      .filter((x): x is {lat: number; lng: number} => x !== null);
  };

  for (const pm of placemarks) {
    const name = pm.getElementsByTagName('name')[0]?.textContent?.trim() || 'Elemento KML';
    const pointEl = pm.getElementsByTagName('Point')[0];
    const lineEl = pm.getElementsByTagName('LineString')[0];
    const polyEl = pm.getElementsByTagName('Polygon')[0];

    if (pointEl) {
      const c = parseCoords(pointEl.getElementsByTagName('coordinates')[0]?.textContent || '');
      if (c[0]) points.push({name, lat: c[0].lat, lng: c[0].lng});
    }
    if (lineEl) {
      const c = parseCoords(lineEl.getElementsByTagName('coordinates')[0]?.textContent || '');
      if (c.length >= 2) lines.push({name, path: c});
    }
    if (polyEl) {
      const c = parseCoords(polyEl.getElementsByTagName('coordinates')[0]?.textContent || '');
      if (c.length >= 3) polygons.push({name, paths: c});
    }
  }

  const palette = ['#2563EB', '#D97706', '#059669', '#DC2626', '#7C3AED'];
  return {
    id: `kml_${Date.now().toString(36)}`,
    name: fileName.replace(/\.kml$/i, ''),
    color: palette[Math.floor(Math.random() * palette.length)],
    visible: true,
    points,
    lines,
    polygons,
  };
}

// 7. Google Drive Direct Folder & Multipart Upload (using drive.file scope)
async function findOrCreateDriveFolder(
  accessToken: string,
  folderName: string,
  parentId?: string,
): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  const qParts = [
    `mimeType = 'application/vnd.google-apps.folder'`,
    `name = '${safeName}'`,
    `trashed = false`,
  ];
  if (parentId) qParts.push(`'${parentId}' in parents`);

  const listRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name)`,
    {headers: {Authorization: `Bearer ${accessToken}`}},
  );
  if (listRes.status === 401) throw new Error('DRIVE_UNAUTHORIZED');
  const listData = (await listRes.json()) as {files?: Array<{id: string}>};
  if (listData.files?.[0]?.id) return listData.files[0].id;

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? {parents: [parentId]} : {}),
    }),
  });
  if (!createRes.ok) throw new Error('No se pudo crear la carpeta en Google Drive.');
  const created = (await createRes.json()) as {id: string};
  return created.id;
}

export async function uploadBlobToGoogleDrive(
  accessToken: string,
  projectName: string,
  fileName: string,
  blob: Blob,
): Promise<{fileId: string; webViewLink: string}> {
  const rootId = await findOrCreateDriveFolder(accessToken, 'GeoCam');
  const projectFolderId = await findOrCreateDriveFolder(accessToken, projectName || 'Proyecto General', rootId);

  const boundary = 'geocam_drive_boundary_' + Date.now();
  const metadata = JSON.stringify({
    name: fileName,
    parents: [projectFolderId],
  });

  const bodyParts = [
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ];

  const multipartBody = new Blob(bodyParts);
  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );
  if (res.status === 401) throw new Error('DRIVE_UNAUTHORIZED');
  if (!res.ok) throw new Error('Error subiendo archivo a Google Drive.');
  const data = (await res.json()) as {id: string; webViewLink?: string};
  return {
    fileId: data.id,
    webViewLink: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`,
  };
}
