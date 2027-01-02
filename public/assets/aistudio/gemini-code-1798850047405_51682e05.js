/**
 * POPSY & JUAN VALDEZ - DISTRITO COSTA SUR
 * Backend Google Apps Script v2.0 (Drive + Sheets + Gemini Vision IA + doPost JSON)
 */

const SHEET_PDVS = 'PDVs';
const SHEET_FOTOS = 'Fotos';
const SHEET_CONFIG = 'Config';
const SHEET_EMISIONES = 'Emisiones';

function doGet() {
  const output = HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Popsy Costa Sur - Álbum Fotográfico')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);

  try {
    const cfg = getConfig_();
    if (cfg.FAVICON_URL && /^https?:\/\//i.test(cfg.FAVICON_URL)) {
      output.setFaviconUrl(cfg.FAVICON_URL);
    }
  } catch (e) {}

  return output;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();
    const payload = body.payload || body;

    switch (action) {
      case 'ping':
        return jsonResponse_({ ok: true, version: '2.0', periodo: getPeriodoActual_() });
      case 'inicializarEsquemaYPermisos':
        return jsonResponse_({ ok: true, data: inicializarEsquemaYPermisos() });
      case 'obtenerListaPdvsPublica':
        return jsonResponse_({ ok: true, data: obtenerListaPdvsPublica() });
      case 'iniciarSesion':
        return jsonResponse_({ ok: true, data: iniciarSesion(payload.rol, payload.codigo_pdv || payload.codigoPdv, payload.pin) });
      case 'subirFoto':
        return jsonResponse_({ ok: true, data: subirFoto(payload) });
      case 'marcarNoAplica':
        return jsonResponse_({ ok: true, data: marcarNoAplica(payload) });
      case 'eliminarFoto':
        return jsonResponse_({ ok: true, data: eliminarFoto(payload) });
      case 'actualizarEstadoFoto':
        return jsonResponse_({ ok: true, data: actualizarEstadoFoto(payload.adminPin || payload.pin, payload.idRegistro || payload.id_registro, payload.nuevoEstado || payload.estado, payload.observacion) });
      case 'obtenerImagenesBase64':
        return jsonResponse_({ ok: true, data: obtenerImagenesBase64(payload.adminPin || payload.pin, payload.driveFileIds || payload.ids || []) });
      case 'estadoEmisionMensual':
        return jsonResponse_({ ok: true, data: estadoEmisionMensual(payload.adminPin || payload.pin) });
      case 'guardarPresentacionMensualDrive':
        return jsonResponse_({
          ok: true,
          data: guardarPresentacionMensualDrive(
            payload.adminPin || payload.pin,
            payload.base64Pptx || payload.base64,
            Boolean(payload.forzarReemision),
            payload.tituloPersonalizado || payload.titulo,
            Number(payload.totalDiapositivas || 0),
            payload.pdvsIncluidos || []
          )
        });
      default:
        return jsonResponse_({ ok: false, error: 'Acción no soportada: ' + action });
    }
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function getConfig_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_CONFIG);
  const rows = sh.getDataRange().getValues();
  const cfg = {};
  for (let i = 1; i < rows.length; i++) {
    if (rows[i][0]) cfg[String(rows[i][0]).trim()] = String(rows[i][1]).trim();
  }
  return cfg;
}

function getPeriodoActual_() {
  return Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM');
}

function estaVentanaAbierta_(cfg) {
  const modo = (cfg.VENTANA_ABIERTA || 'AUTO').toUpperCase();
  if (modo === 'ABIERTA') return true;
  if (modo === 'CERRADA') return false;
  const diaCierre = parseInt(cfg.DIA_CIERRE || '5', 10);
  const hoy = parseInt(Utilities.formatDate(new Date(), 'America/Bogota', 'd'), 10);
  return hoy <= diaCierre;
}

function getOrCreateSubfolder_(parentFolder, name) {
  const iter = parentFolder.getFoldersByName(name);
  return iter.hasNext() ? iter.next() : parentFolder.createFolder(name);
}

function getModuloFolder_(moduloNombre, periodo) {
  const cfg = getConfig_();
  const rootFolder = DriveApp.getFolderById(cfg.CARPETA_RAIZ_ID);
  const moduloFolder = getOrCreateSubfolder_(rootFolder, moduloNombre);
  return periodo ? getOrCreateSubfolder_(moduloFolder, periodo) : moduloFolder;
}

function obtenerTituloPresentacionMensual_(fechaRef) {
  const tz = 'America/Bogota';
  const d = fechaRef ? new Date(fechaRef) : new Date();
  const meses = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  const mesIdx = parseInt(Utilities.formatDate(d, tz, 'M'), 10) - 1;
  const anio = Utilities.formatDate(d, tz, 'yyyy');
  return 'Distrito Costa Sur ' + meses[mesIdx] + ' ' + anio;
}

function asegurarEncabezados_(sh, headers) {
  const lastCol = Math.max(sh.getLastColumn(), headers.length);
  const current = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  let changed = false;
  headers.forEach((h, idx) => {
    if (!current[idx] || String(current[idx]).trim() === '') {
      sh.getRange(1, idx + 1).setValue(h);
      changed = true;
    }
  });
  if (changed) sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}

function inicializarEsquemaYPermisos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const shPdvs = ss.getSheetByName(SHEET_PDVS) || ss.insertSheet(SHEET_PDVS);
  asegurarEncabezados_(shPdvs, [
    'codigo_pdv', 'nombre_pdv', 'ciudad', 'lider', 'pin', 'tiene_parque', 'palabras_clave_ocr', 'activo',
    'marca', 'nombre_marca_agua', 'direccion_oficial', 'codigo_postal', 'lat', 'lng'
  ]);

  const shFotos = ss.getSheetByName(SHEET_FOTOS) || ss.insertSheet(SHEET_FOTOS);
  asegurarEncabezados_(shFotos, [
    'id_registro', 'periodo', 'codigo_pdv', 'nombre_pdv', 'ranura', 'archivo_nombre', 'drive_file_id',
    'drive_url', 'ancho_px', 'alto_px', 'fecha_subida', 'subido_por', 'estado', 'observacion_admin',
    'marca', 'rotacion_deg', 'codigo_verificacion', 'gps', 'plus_code', 'precision_gps_m', 'origen_app'
  ]);

  const shCfg = ss.getSheetByName(SHEET_CONFIG) || ss.insertSheet(SHEET_CONFIG);
  const cfgRows = shCfg.getDataRange().getValues();
  const existentesCfg = new Set(cfgRows.slice(1).map(r => String(r[0] || '').trim()));
  const defaultsCfg = [
    ['TITULO_PORTADA_DEFAULT', 'DISTRITO COSTA SUR', 'Título por defecto en portada'],
    ['MODO_ESTRICTO_HORIZONTAL', 'SI', 'Exige orientación horizontal en Líder'],
    ['PERMITIR_ELIMINAR_LIDER', 'SI', 'Permite al Líder eliminar PENDIENTE/DEVUELTA/NO_APLICA']
  ];
  defaultsCfg.forEach(row => {
    if (!existentesCfg.has(row[0])) shCfg.appendRow(row);
  });

  const shEm = ss.getSheetByName(SHEET_EMISIONES) || ss.insertSheet(SHEET_EMISIONES);
  asegurarEncabezados_(shEm, [
    'periodo', 'titulo', 'archivo', 'drive_file_id', 'drive_url',
    'fecha_emision', 'total_diapositivas', 'pdvs_incluidos', 'reemision'
  ]);

  const cfg = getConfig_();
  if (!cfg.CARPETA_RAIZ_ID) throw new Error('Falta CARPETA_RAIZ_ID en Config.');
  const rootFolder = DriveApp.getFolderById(cfg.CARPETA_RAIZ_ID);
  const fotosFolder = getOrCreateSubfolder_(rootFolder, 'Fotos');
  const presFolder = getOrCreateSubfolder_(rootFolder, 'Presentaciones');

  return {
    ok: true,
    carpetaRaiz: rootFolder.getName(),
    fotosFolderId: fotosFolder.getId(),
    presentacionesFolderId: presFolder.getId()
  };
}

function iniciarSesion(rol, codigoPdv, pin) {
  const cfg = getConfig_();
  const pinLimpio = String(pin || '').trim();
  const periodo = getPeriodoActual_();

  if (rol === 'ADMIN') {
    if (pinLimpio !== cfg.ADMIN_PIN) throw new Error('PIN de administrador incorrecto.');
    return {
      ok: true,
      rol: 'ADMIN',
      periodo: periodo,
      ventanaAbierta: estaVentanaAbierta_(cfg),
      config: {
        tituloPortadaDefault: cfg.TITULO_PORTADA_DEFAULT || 'DISTRITO COSTA SUR',
        modoEstrictoHorizontal: (cfg.MODO_ESTRICTO_HORIZONTAL || 'SI').toUpperCase() === 'SI',
        permitirEliminarLider: (cfg.PERMITIR_ELIMINAR_LIDER || 'SI').toUpperCase() === 'SI'
      },
      pdvs: listarPdvs_(),
      fotos: listarFotosPeriodo_(periodo)
    };
  }

  if (rol === 'LIDER') {
    const pdv = buscarPdv_(codigoPdv);
    if (!pdv || pdv.activo !== 'SI') throw new Error('El PDV seleccionado no está activo.');
    if (pinLimpio !== String(pdv.pin).trim()) throw new Error('PIN incorrecto para ' + pdv.nombre_pdv + '.');
    return {
      ok: true,
      rol: 'LIDER',
      pdv: pdv,
      periodo: periodo,
      ventanaAbierta: estaVentanaAbierta_(cfg),
      config: {
        tituloPortadaDefault: cfg.TITULO_PORTADA_DEFAULT || 'DISTRITO COSTA SUR',
        modoEstrictoHorizontal: (cfg.MODO_ESTRICTO_HORIZONTAL || 'SI').toUpperCase() === 'SI',
        permitirEliminarLider: (cfg.PERMITIR_ELIMINAR_LIDER || 'SI').toUpperCase() === 'SI'
      },
      fotos: listarFotosPeriodo_(periodo, pdv.codigo_pdv)
    };
  }

  throw new Error('Rol no válido.');
}

function obtenerListaPdvsPublica() {
  return listarPdvs_()
    .filter(p => p.activo === 'SI')
    .map(p => ({
      codigo_pdv: p.codigo_pdv,
      nombre_pdv: p.nombre_pdv,
      ciudad: p.ciudad,
      tiene_parque: p.tiene_parque,
      palabras_clave_ocr: p.palabras_clave_ocr,
      marca: p.marca || (p.codigo_pdv.startsWith('JV-') ? 'JUAN_VALDEZ' : 'POPSY'),
      nombre_marca_agua: p.nombre_marca_agua || '',
      direccion_oficial: p.direccion_oficial || '',
      codigo_postal: p.codigo_postal || ''
    }));
}

function listarPdvs_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PDVS);
  const data = sh.getDataRange().getValues();
  const res = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    const cod = String(data[i][0]).trim();
    res.push({
      codigo_pdv: cod,
      nombre_pdv: String(data[i][1]).trim(),
      ciudad: String(data[i][2]).trim(),
      lider: String(data[i][3]).trim(),
      pin: String(data[i][4]).trim(),
      tiene_parque: String(data[i][5]).trim().toUpperCase(),
      palabras_clave_ocr: String(data[i][6]).trim(),
      activo: String(data[i][7]).trim().toUpperCase(),
      marca: String(data[i][8] || (cod.startsWith('JV-') ? 'JUAN_VALDEZ' : 'POPSY')).trim().toUpperCase(),
      nombre_marca_agua: String(data[i][9] || '').trim(),
      direccion_oficial: String(data[i][10] || '').trim(),
      codigo_postal: String(data[i][11] || '').trim(),
      lat: String(data[i][12] || '').trim(),
      lng: String(data[i][13] || '').trim()
    });
  }
  return res;
}

function buscarPdv_(codigo) {
  return listarPdvs_().find(p => p.codigo_pdv === String(codigo || '').trim()) || null;
}

function listarFotosPeriodo_(periodo, soloCodigoPdv) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FOTOS);
  const data = sh.getDataRange().getValues();
  const res = [];
  for (let i = 1; i < data.length; i++) {
    if (!data[i][0]) continue;
    if (String(data[i][1]) !== periodo) continue;
    if (soloCodigoPdv && String(data[i][2]) !== soloCodigoPdv) continue;
    const cod = String(data[i][2]).trim();
    res.push({
      id_registro: String(data[i][0]),
      periodo: String(data[i][1]),
      codigo_pdv: cod,
      nombre_pdv: String(data[i][3]),
      ranura: String(data[i][4]),
      archivo_nombre: String(data[i][5]),
      drive_file_id: String(data[i][6]),
      drive_url: String(data[i][7]),
      ancho_px: Number(data[i][8] || 0),
      alto_px: Number(data[i][9] || 0),
      fecha_subida: String(data[i][10]),
      subido_por: String(data[i][11]),
      estado: String(data[i][12]),
      observacion_admin: String(data[i][13] || ''),
      marca: String(data[i][14] || (cod.startsWith('JV-') ? 'JUAN_VALDEZ' : 'POPSY')),
      rotacion_deg: Number(data[i][15] || 0),
      codigo_verificacion: String(data[i][16] || ''),
      gps: String(data[i][17] || ''),
      plus_code: String(data[i][18] || ''),
      precision_gps_m: String(data[i][19] || ''),
      origen_app: String(data[i][20] || 'WEB')
    });
  }
  return res;
}

function marcarNoAplica(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cfg = getConfig_();
    const codigoPdv = String(payload.codigo_pdv || '').trim();
    const pin = String(payload.pin || '').trim();
    const ranura = String(payload.ranura || '').trim();
    const pdv = buscarPdv_(codigoPdv);
    if (!pdv) throw new Error('PDV no encontrado.');
    if (payload.rol === 'LIDER') {
      if (pin !== String(pdv.pin).trim()) throw new Error('No autorizado para este PDV.');
      if (!estaVentanaAbierta_(cfg)) throw new Error('Ventana de carga cerrada.');
    } else if (payload.rol === 'ADMIN') {
      if (pin !== cfg.ADMIN_PIN) throw new Error('No autorizado (ADMIN).');
    } else {
      throw new Error('Rol inválido.');
    }

    const obligatorias = ['Aviso noche - Frente', 'Aviso noche - Lateral 1', 'Aviso noche - Lateral 2'];
    if (obligatorias.includes(ranura)) {
      throw new Error('Esta foto es obligatoria y no puede marcarse como No aplica.');
    }

    const periodo = getPeriodoActual_();
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FOTOS);
    const idReg = 'NA-' + Date.now();
    const fechaStr = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd HH:mm');
    const marca = String(payload.marca || pdv.marca || 'POPSY').toUpperCase();

    sh.appendRow([
      idReg, periodo, pdv.codigo_pdv, pdv.nombre_pdv, ranura, 'NO_APLICA', '', '',
      0, 0, fechaStr, payload.rol === 'ADMIN' ? 'ADMIN' : ('LIDER: ' + pdv.lider),
      'NO_APLICA', 'El punto no cuenta con esta zona',
      marca, 0, '', '', '', '', String(payload.origen_app || 'WEB')
    ]);

    return { ok: true, id_registro: idReg };
  } finally {
    lock.releaseLock();
  }
}

function eliminarFoto(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cfg = getConfig_();
    const rol = String(payload.rol || '').toUpperCase();
    const pin = String(payload.pin || '').trim();
    const idRegistro = String(payload.id_registro || payload.idRegistro || '').trim();
    const codigoPdv = String(payload.codigo_pdv || '').trim();

    if (!idRegistro) throw new Error('Falta id_registro.');

    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FOTOS);
    const data = sh.getDataRange().getValues();

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() !== idRegistro) continue;
      const filaPdv = String(data[i][2]).trim();
      const driveFileId = String(data[i][6] || '').trim();
      const estado = String(data[i][12] || '').trim().toUpperCase();

      if (rol === 'ADMIN') {
        if (pin !== cfg.ADMIN_PIN) throw new Error('No autorizado (ADMIN).');
      } else if (rol === 'LIDER') {
        const permitir = (cfg.PERMITIR_ELIMINAR_LIDER || 'SI').toUpperCase() === 'SI';
        if (!permitir) throw new Error('Eliminación deshabilitada para líderes.');
        const pdv = buscarPdv_(filaPdv);
        if (!pdv || pin !== String(pdv.pin).trim()) throw new Error('No autorizado para este PDV.');
        if (codigoPdv && codigoPdv !== filaPdv) throw new Error('El registro no pertenece a este PDV.');
        if (!['PENDIENTE', 'DEVUELTA', 'NO_APLICA'].includes(estado)) {
          throw new Error('Solo puedes eliminar registros PENDIENTE, DEVUELTA o NO_APLICA.');
        }
      } else {
        throw new Error('Rol inválido.');
      }

      if (driveFileId) {
        try { DriveApp.getFileById(driveFileId).setTrashed(true); } catch (e) {}
      }
      sh.deleteRow(i + 1);
      return { ok: true, id_registro: idRegistro };
    }

    throw new Error('Registro no encontrado.');
  } finally {
    lock.releaseLock();
  }
}

function analizarFotoConIA(adminPin, base64Data, mimeType, anchoPx, altoPx) {
  const cfg = getConfig_();
  if (String(adminPin || '').trim() !== cfg.ADMIN_PIN) throw new Error('No autorizado para análisis IA.');

  const pdvs = listarPdvs_().filter(p => p.activo === 'SI');
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  const rotacionFallback = Number(altoPx) > Number(anchoPx) ? 90 : 0;

  if (!apiKey) {
    return {
      codigo_pdv: pdvs[0] ? pdvs[0].codigo_pdv : '',
      ranura: 'Aviso noche - Frente',
      rotacion_deg: rotacionFallback,
      confianza: 60,
      marca_agua: 'Sin GEMINI_API_KEY (modo respaldo)'
    };
  }

  const catalogoTexto = pdvs
    .map(p => `${p.codigo_pdv}: ${p.nombre_pdv} (${p.ciudad}) [marca: ${p.marca}, claves: ${p.palabras_clave_ocr}]`)
    .join('\n');

  const prompt = [
    'Analiza esta foto de evidencia comercial (POPSY o JUAN_VALDEZ).',
    '1. Lee la marca de agua y asóciala al catálogo:',
    catalogoTexto,
    '2. Clasifica la ranura: Aviso noche - Frente, Aviso noche - Lateral 1, Aviso noche - Lateral 2, Zona experiencia (sillas unicolor), Parque infantil, Evidencia adicional.',
    '3. Detecta rotación horaria: 0, 90, 180 o 270.',
    'Responde ÚNICAMENTE JSON: {"codigo_pdv":"","ranura":"","rotacion_deg":0,"confianza":0,"marca_agua":""}'
  ].join('\n');

  const cleanBase64 = String(base64Data || '').split(',').pop();
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(apiKey);
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: mimeType || 'image/jpeg', data: cleanBase64 } }] }],
      generationConfig: { temperature: 0.1 }
    })
  });

  if (resp.getResponseCode() !== 200) {
    return { codigo_pdv: pdvs[0] ? pdvs[0].codigo_pdv : '', ranura: 'Aviso noche - Frente', rotacion_deg: rotacionFallback, confianza: 65, marca_agua: 'Respaldo automático' };
  }

  const json = JSON.parse(resp.getContentText());
  const rawText = (((json.candidates || [])[0] || {}).content || {}).parts
    ? json.candidates[0].content.parts.map(p => p.text || '').join('')
    : '';
  const match = rawText.match(/\{[\s\S]*\}/);
  if (!match) {
    return { codigo_pdv: pdvs[0] ? pdvs[0].codigo_pdv : '', ranura: 'Aviso noche - Frente', rotacion_deg: rotacionFallback, confianza: 65, marca_agua: 'Sin JSON' };
  }

  const parsed = JSON.parse(match[0]);
  const valido = pdvs.some(p => p.codigo_pdv === parsed.codigo_pdv);
  return {
    codigo_pdv: valido ? parsed.codigo_pdv : (pdvs[0] ? pdvs[0].codigo_pdv : ''),
    ranura: parsed.ranura || 'Aviso noche - Frente',
    rotacion_deg: [0, 90, 180, 270].includes(Number(parsed.rotacion_deg)) ? Number(parsed.rotacion_deg) : 0,
    confianza: Math.min(99, Math.max(50, Number(parsed.confianza || 85))),
    marca_agua: String(parsed.marca_agua || 'Marca de agua detectada')
  };
}

function subirFoto(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cfg = getConfig_();
    const rol = payload.rol;
    const codigoPdv = String(payload.codigo_pdv || '').trim();
    const pin = String(payload.pin || '').trim();
    const pdv = buscarPdv_(codigoPdv);
    if (!pdv) throw new Error('PDV no encontrado.');

    if (rol === 'ADMIN') {
      if (pin !== cfg.ADMIN_PIN) throw new Error('No autorizado (ADMIN).');
    } else if (rol === 'LIDER') {
      if (pin !== String(pdv.pin).trim()) throw new Error('No autorizado para este PDV.');
      if (!estaVentanaAbierta_(cfg)) throw new Error('Ventana de carga cerrada.');
    } else {
      throw new Error('Rol inválido.');
    }

    const rot = [0, 90, 180, 270].includes(Number(payload.rotacion_deg)) ? Number(payload.rotacion_deg) : 0;
    let ancho = Number(payload.ancho_px || 0);
    let alto = Number(payload.alto_px || 0);
    if (rot === 90 || rot === 270) {
      const tmp = ancho;
      ancho = alto;
      alto = tmp;
    }

    const estrictoHorizontal = (cfg.MODO_ESTRICTO_HORIZONTAL || 'SI').toUpperCase() === 'SI';
    if (rol === 'LIDER' && estrictoHorizontal && (ancho <= 0 || alto <= 0 || alto >= ancho)) {
      throw new Error('Protocolo rechazado: la foto debe ser horizontal.');
    }

    const periodo = getPeriodoActual_();
    const fotosPeriodoFolder = getModuloFolder_('Fotos', periodo);
    const pdvFolder = getOrCreateSubfolder_(fotosPeriodoFolder, pdv.codigo_pdv + ' - ' + pdv.nombre_pdv);

    const cleanBase64 = String(payload.base64 || '').split(',').pop();
    const mime = payload.mimeType || 'image/jpeg';
    const ext = mime.includes('png') ? '.png' : '.jpg';
    const ranuraSegura = String(payload.ranura || 'Evidencia').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = pdv.codigo_pdv + '_' + periodo + '_' + ranuraSegura + '_rot' + rot + '_' + Date.now() + ext;

    const blob = Utilities.newBlob(Utilities.base64Decode(cleanBase64), mime, fileName);
    const file = pdvFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    const driveUrl = 'https://lh3.googleusercontent.com/d/' + file.getId();
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FOTOS);
    const idReg = 'IMG-' + Date.now();
    const fechaStr = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd HH:mm');
    const marca = String(payload.marca || pdv.marca || 'POPSY').toUpperCase();
    const codigoVer = String(payload.codigo_verificacion || '').trim();
    const gps = String(payload.gps || '').trim();
    const plusCode = String(payload.plus_code || '').trim();
    const precisionM = String(payload.precision_gps_m || '').trim();
    const origenApp = String(payload.origen_app || 'WEB').toUpperCase();
    const obs = rot ? ('Ángulo ajustado: ' + rot + '°') : '';

    sh.appendRow([
      idReg, periodo, pdv.codigo_pdv, pdv.nombre_pdv, payload.ranura, fileName, file.getId(),
      driveUrl, ancho, alto, fechaStr, rol === 'ADMIN' ? 'ADMIN' : ('LIDER: ' + pdv.lider),
      rol === 'ADMIN' ? 'APROBADA' : 'PENDIENTE', obs,
      marca, rot, codigoVer, gps, plusCode, precisionM, origenApp
    ]);

    return { ok: true, id_registro: idReg, drive_url: driveUrl, archivo_nombre: fileName };
  } finally {
    lock.releaseLock();
  }
}

function actualizarEstadoFoto(adminPin, idRegistro, nuevoEstado, observacion) {
  const cfg = getConfig_();
  if (String(adminPin || '').trim() !== cfg.ADMIN_PIN) throw new Error('Acceso denegado.');
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FOTOS);
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(idRegistro)) {
      sh.getRange(i + 1, 13).setValue(nuevoEstado);
      sh.getRange(i + 1, 14).setValue(observacion || '');
      return { ok: true };
    }
  }
  throw new Error('Registro no encontrado.');
}

function obtenerImagenesBase64(adminPin, driveFileIds) {
  const cfg = getConfig_();
  if (String(adminPin || '').trim() !== cfg.ADMIN_PIN) throw new Error('No autorizado.');
  const mapa = {};
  (driveFileIds || []).forEach(id => {
    if (!id) return;
    try {
      const file = DriveApp.getFileById(id);
      const blob = file.getBlob();
      mapa[id] = 'data:' + (blob.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(blob.getBytes());
    } catch (e) {
      mapa[id] = null;
    }
  });
  return mapa;
}

function estadoEmisionMensual(adminPin) {
  const cfg = getConfig_();
  if (String(adminPin || '').trim() !== cfg.ADMIN_PIN) throw new Error('No autorizado.');
  const periodo = getPeriodoActual_();
  const titulo = obtenerTituloPresentacionMensual_();
  const raw = PropertiesService.getScriptProperties().getProperty('PRESENTACION_EMITIDA_' + periodo);
  return {
    periodo: periodo,
    titulo: titulo,
    yaEmitida: Boolean(raw),
    detalle: raw ? JSON.parse(raw) : null
  };
}

function guardarPresentacionMensualDrive(adminPin, base64Pptx, forzarReemision, tituloPersonalizado, totalDiapositivas, pdvsIncluidos) {
  const cfg = getConfig_();
  if (String(adminPin || '').trim() !== cfg.ADMIN_PIN) throw new Error('No autorizado.');

  const periodo = getPeriodoActual_();
  const titulo = String(tituloPersonalizado || obtenerTituloPresentacionMensual_()).trim();
  const props = PropertiesService.getScriptProperties();
  const key = 'PRESENTACION_EMITIDA_' + periodo;
  const previa = props.getProperty(key);

  if (previa && !forzarReemision) {
    throw new Error('La presentación "' + titulo + '" ya fue emitida este mes.');
  }

  const presFolder = getModuloFolder_('Presentaciones', periodo);
  const fileName = titulo + '.pptx';
  const existentes = presFolder.getFilesByName(fileName);
  while (existentes.hasNext()) existentes.next().setTrashed(true);

  const cleanBase64 = String(base64Pptx || '').split(',').pop();
  const blob = Utilities.newBlob(
    Utilities.base64Decode(cleanBase64),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    fileName
  );
  const file = presFolder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fechaStr = Utilities.formatDate(new Date(), 'America/Bogota', 'yyyy-MM-dd HH:mm');
  const pdvsStr = Array.isArray(pdvsIncluidos) ? pdvsIncluidos.join(', ') : String(pdvsIncluidos || '');
  const reemisionFlag = previa ? 'SI' : 'NO';

  const shEm = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_EMISIONES);
  if (shEm) {
    shEm.appendRow([
      periodo, titulo, fileName, file.getId(), file.getUrl(),
      fechaStr, Number(totalDiapositivas || 0), pdvsStr, reemisionFlag
    ]);
  }

  const registro = {
    titulo: titulo,
    archivo: fileName,
    periodo: periodo,
    fecha_emision: fechaStr,
    url: file.getUrl()
  };
  props.setProperty(key, JSON.stringify(registro));
  return registro;
}