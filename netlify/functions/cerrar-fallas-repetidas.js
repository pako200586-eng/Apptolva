import { createHash, randomUUID } from 'node:crypto';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { claveAgrupacionEquipo, clavePosibleDuplicado, crearFirmasFalla, firmasEquivalentesPosicion, normalizarTextoFalla } from '../../apptolva_bitacora/js/firmaFalla.js';
import '../../apptolva_bitacora/js/catalogoBachoco.js';
import '../../apptolva_bitacora/js/normalizadorFallas.js';

const COLECCION_REPORTES = 'bitacora_reports';
const COLECCION_ORDENES = 'ordenes_trabajo';
const COLECCION_EVENTOS = 'ot_seguimiento';
const COLECCION_COBERTURAS = 'falla_ot_cobertura';
const COLECCION_CIERRES = 'cierres_masivos_ot';
const COLECCION_CONTROL = 'control_depuracion';
const DOCUMENTO_DEPURACION = 'retroactiva';
const ESTATUS_CERRADOS = new Set(['TERMINADA', 'CERRADA']);
const TAMANO_PAGINA = 200;
const DIA_MS = 24 * 60 * 60 * 1000;
const VENTANA_APERTURA_DIAS = 30;
const VENTANA_FALLBACK_DIAS = 60;

function correosDepuracion() {
  return new Set(String(process.env.DEPURACION_MASIVA_EMAILS || '')
    .split(',')
    .map((correo) => correo.trim().toLowerCase())
    .filter(Boolean));
}

function intervaloDepuracionMs() {
  const dias = Number(process.env.DEPURACION_INTERVALO_DIAS || 30);
  return (Number.isFinite(dias) && dias >= 0 ? dias : 30) * DIA_MS;
}

function exigirResponsableDepuracion(usuario) {
  return correosDepuracion().has(usuario.correo)
    ? null
    : respuesta(403, { error: 'Esta operación está reservada al responsable autorizado.' });
}

const COLECCIONES_RESPALDO = new Set([
  'bitacora_reports',
  'ordenes_trabajo',
  'ot_seguimiento',
  'ot_por_reporte',
  'falla_ot_cobertura',
  'cierres_masivos_ot'
]);
const LIMITE_BYTES_PAGINA = 3.5 * 1024 * 1024;

function reemplazarTimestamps(_clave, valor) {
  if (valor && typeof valor === 'object' && typeof valor.toDate === 'function' && 'seconds' in valor) {
    return { seconds: valor.seconds, nanoseconds: valor.nanoseconds };
  }
  return valor;
}

function fechaDocumento(datos) {
  const valor = datos.created_at || datos.fecha_apertura || datos.fecha || datos.updated_at;
  if (!valor) return null;
  const fecha = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha.toISOString();
}

async function paginaFirestore(db, body) {
  const coleccion = String(body.coleccion || '');
  if (!COLECCIONES_RESPALDO.has(coleccion)) return respuesta(400, { error: 'Colección no permitida.' });
  const respaldo = body.modo === 'backup';
  let consulta = db.collection(coleccion).orderBy(FieldPath.documentId()).limit(respaldo ? 50 : 500);
  if (body.cursor) consulta = consulta.startAfter(String(body.cursor));
  const snapshot = await consulta.get();

  const documentos = [];
  const stats = { documentos: 0, bytesJson: 0, fechaMinima: null, fechaMaxima: null };
  let bytesPagina = 0;
  let incluidos = 0;
  let ultimoId = body.cursor || '';
  for (const documento of snapshot.docs) {
    const datos = documento.data();
    const json = JSON.stringify(respaldo ? { _id: documento.id, ...datos } : { id: documento.id, ...datos }, reemplazarTimestamps);
    const bytes = Buffer.byteLength(json);
    if (respaldo && incluidos > 0 && bytesPagina + bytes > LIMITE_BYTES_PAGINA) break;
    bytesPagina += bytes;
    incluidos += 1;
    ultimoId = documento.id;
    if (respaldo) {
      documentos.push(json);
    } else {
      stats.documentos += 1;
      stats.bytesJson += bytes;
      const fecha = fechaDocumento(datos);
      if (fecha && (!stats.fechaMinima || fecha < stats.fechaMinima)) stats.fechaMinima = fecha;
      if (fecha && (!stats.fechaMaxima || fecha > stats.fechaMaxima)) stats.fechaMaxima = fecha;
    }
  }
  const limite = respaldo ? 50 : 500;
  const terminado = incluidos === snapshot.size && snapshot.size < limite;
  return respuesta(200, { done: terminado, cursor: ultimoId, documentos, stats });
}

async function iniciarDepuracion(db, usuario) {
  const referencia = db.collection(COLECCION_CONTROL).doc(DOCUMENTO_DEPURACION);
  return db.runTransaction(async (transaction) => {
    const actual = (await transaction.get(referencia)).data();
    const ahora = Date.now();
    const iniciada = actual?.iniciada_at ? Date.parse(actual.iniciada_at) : NaN;
    if (actual?.estado === 'en_curso' && actual.usuario === usuario.correo && ahora - iniciada < DIA_MS) {
      return { run_id: actual.run_id, reanudada: true };
    }
    if (Number.isFinite(iniciada) && ahora - iniciada < intervaloDepuracionMs()) {
      const disponible = new Date(iniciada + intervaloDepuracionMs()).toISOString();
      return { limitada: true, disponible_desde: disponible, ultima: actual.iniciada_at };
    }
    const runId = randomUUID();
    transaction.set(referencia, {
      run_id: runId,
      estado: 'en_curso',
      usuario: usuario.correo,
      iniciada_at: new Date(ahora).toISOString()
    });
    return { run_id: runId, reanudada: false };
  });
}

async function corridaVigente(db, runId, usuario) {
  const referencia = db.collection(COLECCION_CONTROL).doc(DOCUMENTO_DEPURACION);
  const actual = (await referencia.get()).data();
  const vigente = Boolean(runId) && actual?.run_id === runId && actual.estado === 'en_curso'
    && actual.usuario === usuario.correo && Date.now() - Date.parse(actual.iniciada_at) < DIA_MS;
  return vigente ? referencia : null;
}

function respuesta(status, data) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

function serviciosFirebase() {
  const emuladoresActivos = Boolean(
    process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST
  );
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!serviceAccountJson && !emuladoresActivos) {
    throw new Error('Falta configurar FIREBASE_SERVICE_ACCOUNT_JSON en Netlify.');
  }

  const serviceAccount = serviceAccountJson ? JSON.parse(serviceAccountJson) : null;
  if (serviceAccount?.private_key) {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  }

  const appOptions = {
    projectId: serviceAccount?.project_id || process.env.GCLOUD_PROJECT || 'demo-apptolva'
  };
  if (serviceAccount) appOptions.credential = cert(serviceAccount);
  const app = getApps()[0] || initializeApp(appOptions);
  return { auth: getAuth(app), db: getFirestore(app) };
}

async function verificarAdministrador(request, auth, db) {
  const autorizacion = request.headers.get('authorization') || '';
  const token = autorizacion.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;

  const identidad = await auth.verifyIdToken(token);
  const correo = String(identidad.email || '').trim().toLowerCase();
  if (!correo) return null;
  const usuario = await db.collection('usuarios').doc(correo).get();
  return usuario.exists && usuario.get('rol') === 'admin'
    ? { uid: identidad.uid, correo }
    : null;
}

function componenteKey(valor) {
  const texto = normalizarTextoFalla(valor);
  if (texto.includes('DOLLY')) return 'DOLLY';
  if (/TOLVA\s*2|TOLVA2|2DA\s*TOLVA/.test(texto)) return 'TOLVA2';
  if (/TOLVA\s*1|TOLVA1|1RA\s*TOLVA/.test(texto)) return 'TOLVA1';
  if (texto === 'TRACTO' || texto.includes('TRACTOCAMION')) return 'TRACTO';
  return texto;
}

export function extraerFallasReporte(datos) {
  const payload = datos?.payload && typeof datos.payload === 'object' ? datos.payload : datos || {};
  const tipo = String(datos?.report_type || datos?.reportType || payload.reportType || '').toLowerCase();
  const folio = String(datos?.folio || payload.folio || '').trim();
  const pareceBitacora = /^(?:FB\d+|OFF-\d+)/i.test(folio)
    || Array.isArray(payload.logs)
    || datos?.gpsEvidenceVersion !== undefined;
  if ((tipo && tipo !== 'checklist') || (!tipo && pareceBitacora)) return [];
  const economicos = {
    tracto: payload.unitId || datos?.unit_id || datos?.unitId,
    tolva1: payload.tolva1,
    dolly: payload.dolly,
    tolva2: payload.tolva2
  };
  const normalizar = globalThis.procesarReporteFallas;
  if (typeof normalizar !== 'function') throw new Error('No se pudo cargar el normalizador de fallas.');
  return normalizar({ ...datos, payload }).fallas.flatMap((falla) => {
    const key = falla.componenteKey || componenteKey(falla.componente);
    const unidad = economicos[key] || '';
    const firmas = crearFirmasFalla({
      unidad,
      componente: componenteKey(key),
      sistema: falla.sistema || falla.categoria || 'GENERAL',
      item: falla.itemReportado || falla.descripcion || falla.itemOficial
    });
    return firmas.map((firma) => ({
      firma,
      componenteKeyId: falla.componenteKeyId || '',
      unidad: String(unidad).trim(),
      componente: componenteKey(key)
    }));
  });
}

function extraerFallasOrden(orden) {
  const firmasGuardadas = orden.cobertura_falla_keys || orden.payload?.cobertura_falla_keys;
  if (Array.isArray(firmasGuardadas) && firmasGuardadas.length) {
    return [...new Set(firmasGuardadas)].map((firma) => ({ firma }));
  }
  const payload = orden.payload && typeof orden.payload === 'object' ? orden.payload : {};
  if (!Array.isArray(payload.fallas) || !payload.fallas.some((falla) => falla && typeof falla === 'object')) {
    return extraerFallasReporte({ payload });
  }
  const fallas = payload.fallas;
  return fallas.map((falla) => {
    const componente = componenteKey(falla.componenteKey || falla.componente);
    const unidad = falla.economico_componente || payload[componente.toLowerCase()]
      || (componente === 'TRACTO' ? payload.unitId || orden.unidad : '');
    const firmas = crearFirmasFalla({
      unidad,
      componente,
      sistema: falla.sistema || falla.categoria,
      item: falla.itemReportado || falla.item || falla.descripcion || falla.itemOficial
    });
    return firmas.map((firma) => ({ firma, unidad: String(unidad).trim(), componente }));
  }).flat();
}

export function idCobertura(reporteId, firma) {
  const hash = createHash('sha256').update(firma).digest('hex');
  return `${reporteId}_${hash}`;
}

function fechaLegacy(orden) {
  const fecha = orden.fecha_realizacion || orden.updated_at || orden.fecha_apertura;
  if (!fecha) return '';
  if (typeof fecha?.toDate === 'function') return fecha.toDate().toISOString();
  const texto = String(fecha).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return `${texto}T23:59:59.999Z`;
  const parsed = new Date(texto);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

function fechaReporte(datos) {
  const payload = datos?.payload && typeof datos.payload === 'object' ? datos.payload : {};
  const candidata = datos.created_at || payload.created_at || datos.fecha || payload.fecha || datos.hora_salida || payload.horaSalida;
  if (!candidata) return '';
  if (typeof candidata?.toDate === 'function') return candidata.toDate().toISOString();
  const texto = String(candidata).trim();
  const matchDMY = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const normalizada = matchDMY
    ? `${matchDMY[3]}-${matchDMY[2].padStart(2, '0')}-${matchDMY[1].padStart(2, '0')}T12:00:00.000Z`
    : texto;
  const parsed = new Date(normalizada);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

function parsearFechaMs(valor) {
  if (!valor) return NaN;
  if (typeof valor?.toDate === 'function') {
    const fecha = valor.toDate();
    return fecha instanceof Date ? fecha.getTime() : NaN;
  }
  const texto = String(valor).trim();
  if (!texto) return NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return Date.parse(`${texto}T00:00:00.000Z`);
  const matchDMY = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (matchDMY) {
    return Date.parse(`${matchDMY[3]}-${matchDMY[2].padStart(2, '0')}-${matchDMY[1].padStart(2, '0')}T00:00:00.000Z`);
  }
  return Date.parse(texto);
}

export function calcularDesdeAt(datosOT, cerradoAt) {
  const aperturaRaw = parsearFechaMs(datosOT?.fecha_apertura);
  const aperturaMs = Number.isFinite(aperturaRaw) ? aperturaRaw : parsearFechaMs(datosOT?.created_at);
  const cierreMs = parsearFechaMs(cerradoAt);
  if (Number.isFinite(aperturaMs)) {
    const baseMs = Number.isFinite(cierreMs) ? Math.min(aperturaMs, cierreMs) : aperturaMs;
    return new Date(baseMs - VENTANA_APERTURA_DIAS * DIA_MS).toISOString();
  }
  if (Number.isFinite(cierreMs)) {
    return new Date(cierreMs - VENTANA_FALLBACK_DIAS * DIA_MS).toISOString();
  }
  return null;
}

async function abrirCierre(db, ordenRef, usuario, estatusObjetivo = '', cierreForzado = '') {
  const eventoRef = db.collection(COLECCION_EVENTOS).doc();
  return db.runTransaction(async (transaction) => {
    const otSnapshot = await transaction.get(ordenRef);
    if (!otSnapshot.exists) throw new Error('La Orden de Trabajo ya no existe.');

    const datosOT = otSnapshot.data();
    const estatusActual = String(datosOT.estatus || 'NUEVA').toUpperCase();
    const yaCerrada = ESTATUS_CERRADOS.has(estatusActual);
    if (!cierreForzado && !ESTATUS_CERRADOS.has(estatusObjetivo)) {
      throw new Error('El estatus de cierre no es válido.');
    }

    const cerradoAt = cierreForzado
      ? fechaLegacy({ fecha_realizacion: cierreForzado })
      : (yaCerrada
        ? datosOT.cerrada_at
          ? fechaLegacy({ fecha_realizacion: datosOT.cerrada_at })
          : fechaLegacy(datosOT)
        : new Date().toISOString());
    if (!cerradoAt) throw new Error(`La OT ${ordenRef.id} no tiene una fecha de cierre válida.`);
    const jobId = cierreForzado
      ? `${ordenRef.id}_${Date.parse(cerradoAt)}`
      : (yaCerrada && datosOT.cierre_masivo_job_id
        ? datosOT.cierre_masivo_job_id
        : `${ordenRef.id}_${Date.parse(cerradoAt)}`);
    const jobRef = db.collection(COLECCION_CIERRES).doc(jobId);
    const jobSnapshot = await transaction.get(jobRef);

    if (!cierreForzado && (!yaCerrada || estatusActual !== estatusObjetivo)) {
      transaction.update(ordenRef, {
        estatus: estatusObjetivo,
        cerrada_at: cerradoAt,
        updated_at: new Date().toISOString(),
        cierre_masivo_job_id: jobId
      });
      transaction.set(eventoRef, {
        id: eventoRef.id,
        ot_id: ordenRef.id,
        accion: 'CAMBIO_ESTATUS',
        usuario: usuario.correo,
        comentario: `Estatus actualizado a ${estatusObjetivo}`,
        fecha: new Date().toISOString()
      });
    } else if (!datosOT.cerrada_at || datosOT.cierre_masivo_job_id !== jobId) {
      transaction.update(ordenRef, {
        cerrada_at: cerradoAt,
        cierre_masivo_job_id: jobId,
        ...(cierreForzado ? { cierre_masivo_fecha_inferida: true } : {})
      });
    }

    if (!jobSnapshot.exists) {
      const orden = { id: ordenRef.id, ...datosOT };
      const desdeAt = cierreForzado ? null : calcularDesdeAt(datosOT, cerradoAt);
      transaction.create(jobRef, {
        ot_id: ordenRef.id,
        cerrada_at: cerradoAt,
        desde_at: desdeAt,
        firmas_falla: [...new Set(extraerFallasOrden(orden).map((falla) => falla.firma))],
        estado: 'pendiente',
        cursor_created_at: null,
        cursor_report_id: null,
        reportes_revisados: 0,
        incidencias_vinculadas: 0,
        incidencias_ya_vinculadas: 0,
        modo: cierreForzado ? 'retroactivo' : 'regular',
        iniciado_por: usuario.correo,
        iniciado_at: new Date().toISOString()
      });
    } else if (cierreForzado && (
      jobSnapshot.get('estado') === 'completado'
      || jobSnapshot.get('modo') !== 'retroactivo'
    )) {
      transaction.update(jobRef, {
        firmas_falla: [...new Set(extraerFallasOrden({ id: ordenRef.id, ...datosOT }).map((falla) => falla.firma))],
        modo: 'retroactivo',
        desde_at: null,
        estado: 'pendiente',
        cursor_created_at: null,
        cursor_report_id: null,
        reportes_revisados: 0,
        incidencias_vinculadas: 0,
        incidencias_ya_vinculadas: 0,
        reanudado_at: new Date().toISOString()
      });
    }
    return { jobId };
  });
}

async function procesarPagina(db, jobId) {
  const jobRef = db.collection(COLECCION_CIERRES).doc(jobId);
  const jobSnapshot = await jobRef.get();
  if (!jobSnapshot.exists) throw new Error('No se encontró el proceso de cierre.');
  const job = jobSnapshot.data();
  if (job.estado === 'completado') return { jobId, done: true, ...job };

  const ordenSnapshot = await db.collection(COLECCION_ORDENES).doc(job.ot_id).get();
  if (!ordenSnapshot.exists) throw new Error('La OT asociada al cierre ya no existe.');

  const firmas = new Set(job.firmas_falla || []);
  const clavesFisicas = new Set([...firmas].map((firma) => claveAgrupacionEquipo(firma)));
  const equivalentes = new Set([...firmas].filter((firma) => clavePosibleDuplicado(firma))
    .map((firma) => claveAgrupacionEquipo(firma, true)));
  if (firmas.size > 400) throw new Error('La OT contiene más de 400 fallas distintas y no puede procesarse en un lote seguro.');
  const limitePagina = Math.min(
    TAMANO_PAGINA,
    Math.floor(400 / Math.max(firmas.size, 1))
  );
  const reportesRef = db.collection(COLECCION_REPORTES);
  let consulta;
  if (job.modo === 'retroactivo') {
    consulta = reportesRef.orderBy(FieldPath.documentId(), 'asc').limit(limitePagina);
    if (job.cursor_report_id) consulta = consulta.startAfter(job.cursor_report_id);
  } else {
    consulta = reportesRef;
    if (job.desde_at) {
      consulta = consulta.where('created_at', '>=', job.desde_at);
    }
    consulta = consulta
      .where('created_at', '<=', job.cerrada_at)
      .orderBy('created_at', 'asc')
      .orderBy(FieldPath.documentId(), 'asc')
      .limit(limitePagina);
    if (job.cursor_created_at && job.cursor_report_id) {
      consulta = consulta.startAfter(job.cursor_created_at, job.cursor_report_id);
    }
  }

  const snapshot = await consulta.get();
  const coincidencias = new Map();
  let procesados = 0;
  for (const reporte of snapshot.docs) {
    const fecha = fechaReporte(reporte.data());
    const coincidenciasReporte = new Map();
    const dentroDeVentana = Boolean(fecha)
      && fecha <= job.cerrada_at
      && (job.modo === 'retroactivo' || !job.desde_at || fecha >= job.desde_at);
    if (dentroDeVentana) {
      const fallas = extraerFallasReporte({ id: reporte.id, ...reporte.data() });
      fallas.forEach((falla) => {
        if (!clavesFisicas.has(claveAgrupacionEquipo(falla.firma))
          && !(falla.componenteKeyId && equivalentes.has(claveAgrupacionEquipo(falla.firma, true)))) return;
        const ref = db.collection(COLECCION_COBERTURAS).doc(idCobertura(reporte.id, falla.firma));
        coincidenciasReporte.set(ref.id, {
          ref,
          reporteId: reporte.id,
          reporte: reporte.data(),
          falla
        });
      });
    }
    if (coincidenciasReporte.size > 400) throw new Error('Un reporte contiene más de 400 incidencias coincidentes y no puede cerrarse en un lote seguro.');
    if (coincidencias.size + coincidenciasReporte.size > 400) break;
    coincidenciasReporte.forEach((coincidencia, id) => coincidencias.set(id, coincidencia));
    procesados += 1;
  }

  const registrosCoincidentes = [...coincidencias.values()];
  const refs = [...new Map(registrosCoincidentes.flatMap(({ reporteId, falla }) =>
    firmasEquivalentesPosicion(falla.firma).map((firma) => {
      const ref = db.collection(COLECCION_COBERTURAS).doc(idCobertura(reporteId, firma));
      return [ref.id, ref];
    }))).values()];
  const existentes = refs.length ? await db.getAll(...refs) : [];
  const existentesPorId = new Map(existentes.map((item) => [item.id, item]));
  const coberturasNotas = new Map();
  const reportesNotas = [...new Set(registrosCoincidentes
    .filter(({ falla }) => falla.componenteKeyId).map(({ reporteId }) => reporteId))];
  for (let inicio = 0; inicio < reportesNotas.length; inicio += 30) {
    const lote = reportesNotas.slice(inicio, inicio + 30);
    const notas = await db.collection(COLECCION_COBERTURAS).where('reporte_id', 'in', lote).get();
    notas.forEach((cobertura) => {
      const datos = cobertura.data();
      if (!datos.falla_key || !clavePosibleDuplicado(datos.falla_key)) return;
      const clave = `${datos.reporte_id}|${claveAgrupacionEquipo(datos.falla_key, true)}`;
      if (!coberturasNotas.has(clave)) coberturasNotas.set(clave, []);
      coberturasNotas.get(clave).push(cobertura);
    });
  }
  const reportesUnicos = [...new Set(registrosCoincidentes.map((item) => item.reporteId))];
  const refsLegadas = reportesUnicos.map((reporteId) => db.collection('ot_por_reporte').doc(reporteId));
  const existentesLegados = refsLegadas.length ? await db.getAll(...refsLegadas) : [];
  const idsLegados = [...new Set(existentesLegados
    .filter((legado) => legado.exists && legado.get('ot_id') && legado.get('ot_id') !== job.ot_id)
    .map((legado) => legado.get('ot_id')))];
  const ordenesLegadas = idsLegados.length
    ? await db.getAll(...idsLegados.map((id) => db.collection(COLECCION_ORDENES).doc(id)))
    : [];
  const firmasLegadas = new Map(ordenesLegadas.filter((orden) => orden.exists).map((orden) => [
    orden.id, new Set(extraerFallasOrden(orden.data()).map((falla) => falla.firma))
  ]));
  const legadosPorReporte = new Map(reportesUnicos.map((reporteId, index) => [
    reporteId, existentesLegados[index]
  ]));
  const batch = db.batch();
  let vinculadas = 0;
  let yaVinculadas = 0;
  registrosCoincidentes.forEach(({ ref, reporteId, reporte, falla }) => {
    const existente = existentesPorId.get(ref.id);
    const coberturasEquivalentes = firmasEquivalentesPosicion(falla.firma)
      .map((firma) => existentesPorId.get(idCobertura(reporteId, firma)))
      .filter((cobertura) => cobertura?.exists);
    if (falla.componenteKeyId) {
      coberturasEquivalentes.push(...(coberturasNotas.get(`${reporteId}|${claveAgrupacionEquipo(falla.firma, true)}`) || []));
    }
    if (coberturasEquivalentes.some((cobertura) => cobertura.get('ot_id') !== job.ot_id)) {
      yaVinculadas += 1;
      return;
    }
    const legado = legadosPorReporte.get(reporteId);
    const otLegada = legado?.exists ? legado.get('ot_id') : '';
    const firmasDeLegado = firmasLegadas.get(otLegada);
    if (otLegada && otLegada !== job.ot_id && firmasDeLegado
      && (!firmasDeLegado.size || [...firmasDeLegado].some((firma) =>
        claveAgrupacionEquipo(firma) === claveAgrupacionEquipo(falla.firma)
        || (falla.componenteKeyId && clavePosibleDuplicado(firma)
          && claveAgrupacionEquipo(firma, true) === claveAgrupacionEquipo(falla.firma, true))))) {
      yaVinculadas += 1;
      return;
    }
    batch.set(ref, {
      reporte_id: reporteId,
      folio: reporte.folio || reporte.payload?.folio || reporteId,
      created_at: reporte.created_at || reporte.payload?.created_at || null,
      ot_id: job.ot_id,
      falla_key: falla.firma,
      unidad: falla.unidad,
      componente: falla.componente,
      estado: 'ATENDIDA',
      atendido_en_bloque: true,
      cerrada_at: job.cerrada_at,
      updated_at: new Date().toISOString()
    }, { merge: true });
    if (!existente?.exists || existente.get('estado') !== 'ATENDIDA') vinculadas += 1;
  });

  const ultimo = snapshot.docs[procesados - 1];
  const terminado = procesados === snapshot.size && snapshot.size < limitePagina;
  const reportesRevisados = Number(job.reportes_revisados || 0) + procesados;
  const totalVinculadas = Number(job.incidencias_vinculadas || 0) + vinculadas;
  const totalYaVinculadas = Number(job.incidencias_ya_vinculadas || 0) + yaVinculadas;
  const actualizado = {
    reportes_revisados: reportesRevisados,
    incidencias_vinculadas: totalVinculadas,
    incidencias_ya_vinculadas: totalYaVinculadas,
    estado: terminado ? 'completado' : 'pendiente',
    cursor_created_at: job.modo === 'retroactivo'
      ? null
      : ultimo?.get('created_at') || job.cursor_created_at || null,
    cursor_report_id: ultimo?.id || job.cursor_report_id || null,
    actualizado_at: new Date().toISOString()
  };

  batch.set(jobRef, actualizado, { merge: true });
  if (terminado) {
    const eventoRef = db.collection(COLECCION_EVENTOS).doc(`CIERRE-${jobId}`);
    batch.set(eventoRef, {
      id: eventoRef.id,
      ot_id: job.ot_id,
      accion: 'CIERRE_MASIVO_BLOQUE',
      usuario: job.iniciado_por,
      comentario: `Se vincularon ${totalVinculadas} incidencias de ${reportesRevisados} reportes revisados hasta ${job.cerrada_at}.`,
      fecha: new Date().toISOString()
    });
  }

  await batch.commit();
  return {
    jobId,
    done: terminado,
    cerrada_at: job.cerrada_at,
    ...(job.desde_at ? { desde_at: job.desde_at } : {}),
    ...actualizado
  };
}

async function iniciarCierre(db, otId, estatus, usuario, cierreForzado = '') {
  const ordenRef = db.collection(COLECCION_ORDENES).doc(otId);
  const snapshot = await ordenRef.get();
  if (!snapshot.exists) throw new Error('No se encontró la Orden de Trabajo.');
  return abrirCierre(db, ordenRef, usuario, estatus, cierreForzado);
}

export default async function handler(request) {
  if (request.method !== 'POST') return respuesta(405, { error: 'Método no permitido.' });

  try {
    const { auth, db } = serviciosFirebase();
    const usuario = await verificarAdministrador(request, auth, db);
    if (!usuario) return respuesta(403, { error: 'Se requiere una cuenta de administrador autorizada.' });

    const body = await request.json();
    if (body.action === 'close') {
      const otId = String(body.ot_id || '').trim();
      const estatus = String(body.estatus || '').trim().toUpperCase();
      if (!otId) return respuesta(400, { error: 'Falta el identificador de la OT.' });
      const { jobId } = await iniciarCierre(db, otId, estatus, usuario);
      return respuesta(200, await procesarPagina(db, jobId));
    }

    if (body.action === 'continue') {
      const jobId = String(body.job_id || '').trim();
      if (!jobId) return respuesta(400, { error: 'Falta el identificador del proceso.' });
      return respuesta(200, await procesarPagina(db, jobId));
    }

    if (body.action === 'privileges') {
      const esResponsable = correosDepuracion().has(usuario.correo);
      return respuesta(200, {
        sensibles: esResponsable,
        ranking: esResponsable && usuario.correo === 'frank@apptolva.com'
      });
    }

    if (String(body.action || '').startsWith('retroactive-') || String(body.action || '').startsWith('firestore-')) {
      const denegado = exigirResponsableDepuracion(usuario);
      if (denegado) return denegado;
    }

    if (body.action === 'firestore-page') return await paginaFirestore(db, body);

    if (body.action === 'retroactive-start') {
      const inicio = await iniciarDepuracion(db, usuario);
      if (inicio.limitada) {
        return respuesta(429, {
          error: `La depuración masiva ya se ejecutó el ${inicio.ultima}. Podrás repetirla a partir del ${inicio.disponible_desde}.`,
          disponible_desde: inicio.disponible_desde
        });
      }
      return respuesta(200, inicio);
    }

    if (body.action === 'retroactive-finish') {
      const referencia = await corridaVigente(db, String(body.run_id || ''), usuario);
      if (!referencia) return respuesta(409, { error: 'La depuración no está en curso.' });
      await referencia.update({ estado: 'completada', finalizada_at: new Date().toISOString() });
      return respuesta(200, { done: true });
    }

    if (body.action === 'retroactive-list') {
      const snapshot = await db.collection(COLECCION_ORDENES)
        .where('estatus', 'in', [...ESTATUS_CERRADOS])
        .get();
      const ordenes = [];
      for (const documento of snapshot.docs) {
        const datos = documento.data();
        const fecha = datos.cerrada_at
          ? fechaLegacy({ fecha_realizacion: datos.cerrada_at })
          : fechaLegacy(datos);
        if (!fecha) continue;
        ordenes.push({
          id: documento.id,
          folio_ot: datos.folio_ot || '',
          cerrada_at: fecha,
          fecha_inferida: !datos.cerrada_at || Boolean(datos.cierre_masivo_fecha_inferida)
        });
      }
      ordenes.sort((a, b) => Date.parse(a.cerrada_at) - Date.parse(b.cerrada_at));
      return respuesta(200, { ordenes });
    }

    if (body.action === 'retroactive-close') {
      if (!await corridaVigente(db, String(body.run_id || ''), usuario)) {
        return respuesta(409, { error: 'Inicia la depuración masiva antes de procesar OTs.' });
      }
      const otId = String(body.ot_id || '').trim();
      if (!otId) return respuesta(400, { error: 'Falta el identificador de la OT.' });
      const fechaSolicitada = fechaLegacy({ fecha_realizacion: body.cerrada_at });
      if (!fechaSolicitada) return respuesta(400, { error: 'La fecha de cierre retroactivo no es válida.' });
      const ordenRef = db.collection(COLECCION_ORDENES).doc(otId);
      const snapshot = await ordenRef.get();
      if (!snapshot.exists) return respuesta(404, { error: 'No se encontró la Orden de Trabajo.' });
      const orden = { id: snapshot.id, ...snapshot.data() };
      if (!ESTATUS_CERRADOS.has(String(orden.estatus || '').toUpperCase())) {
        return respuesta(409, { error: 'La OT ya no tiene estatus terminado o cerrado.' });
      }
      const { jobId } = await abrirCierre(db, ordenRef, usuario, '', fechaSolicitada);
      return respuesta(200, await procesarPagina(db, jobId));
    }

    return respuesta(400, { error: 'Acción no reconocida.' });
  } catch (error) {
    console.error('Error en cierre masivo de fallas:', error);
    if (error.code === 'auth/argument-error' && /aud/.test(String(error.message))) {
      return respuesta(409, { error: 'La sesión pertenece a otro proyecto de Firebase; el ambiente del panel y de la función no coinciden.' });
    }
    if (error.code === 'auth/argument-error' || error.code === 'auth/id-token-expired' || error.code === 'auth/invalid-id-token') {
      return respuesta(401, { error: 'La sesión expiró. Inicia sesión nuevamente.' });
    }
    return respuesta(500, {
      error: error.message || 'No se pudo procesar el cierre masivo.'
    });
  }
}
