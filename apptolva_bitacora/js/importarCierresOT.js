import { CATALOGO_SEMILLA, TIPOS_EQUIPO, normalizarEconomico } from './catalogoEquipos.js';
import { ZONA_HORARIA_MX, normalizarTextoSimple, partesFechaLocal } from './pendientesFallas.js';

export const ESTATUS_OT_CERRADA = new Set(['TERMINADA', 'CERRADA']);
export const SUPERVISORES_OT = Object.freeze([
  Object.freeze({ nombre: 'Luis Antonio Alvarado Aquino', cargo: 'Supervisor de Mantenimiento' }),
  Object.freeze({ nombre: 'Ing. Bernardino Cruz', cargo: 'Jefe de Transporte' })
]);
export const SUPERVISOR_POR_DEFECTO = SUPERVISORES_OT[0].nombre;

export function supervisorOficial(valor) {
  const buscado = normalizarTextoSimple(valor);
  return SUPERVISORES_OT.find((item) => normalizarTextoSimple(item.nombre) === buscado)?.nombre || '';
}

const ETIQUETA_TIPO_EQUIPO = {
  [TIPOS_EQUIPO.TRACTO]: 'TRACTOCAMIÓN',
  [TIPOS_EQUIPO.TOLVA]: 'TOLVA',
  [TIPOS_EQUIPO.DOLLY]: 'DOLLY',
  [TIPOS_EQUIPO.UTILITARIA]: 'UTILITARIA'
};

// Prioriza el catálogo sincronizado; si no hay coincidencia usa la semilla. Sin dato, no inventa "TRACTOCAMIÓN".
export function tipoEquipoDeUnidad(unidad, equipos = []) {
  const economico = normalizarEconomico(unidad);
  if (!economico) return 'EQUIPO';
  const buscar = (lista) => (Array.isArray(lista) ? lista : []).find((equipo) => String(equipo?.economico) === economico);
  const equipo = buscar(equipos) || buscar(CATALOGO_SEMILLA);
  return ETIQUETA_TIPO_EQUIPO[equipo?.tipo] || 'EQUIPO';
}

const RE_LIMPIEZA = /\b(limpi\w*|lav(?:ad\w*|o|ar|ando))\b/;
const RE_FALLA_REAL = /\b(fuga|falla|fallas|repar\w*|solda\w*|cambi\w*|reemplaz\w*|ajust\w*|freno\w*|balata\w*|llanta\w*|neumatic\w*|luz|luces|electric\w*|suspension|ballesta\w*|compuerta\w*|valvula\w*|aire|perno\w*|rotura|roto\w*|fisura\w*|grieta\w*|seguridad|mecanic\w*)\b/;

// Limpieza/lavado de tolva sin trabajo mecánico ni de seguridad: no genera OT.
export function esLimpiezaDeTolva(registro = {}, equipos = []) {
  if (tipoEquipoDeUnidad(registro.unidad, equipos) !== 'TOLVA') return false;
  const textoRegistro = normalizarTextoSimple([
    ...(registro.palabrasClave || []), ...(registro.sistemas || []), registro.comentariosEjecutor
  ].filter(Boolean).join(' '));
  return RE_LIMPIEZA.test(textoRegistro) && !RE_FALLA_REAL.test(textoRegistro);
}

export const CORREO_ELIMINAR_OT = 'frank@apptolva.com';

export function puedeEliminarOT(correo, rol = 'admin') {
  return rol === 'admin' && String(correo || '').trim().toLowerCase() === CORREO_ELIMINAR_OT;
}

export const TIPO_CREAR_OT_DIRECTA = 'CREAR_OT_DIRECTA';
export const ETIQUETA_OT_DIRECTA = 'OT directa (sin checklist)';

const PALABRAS_VACIAS = new Set([
  'a', 'al', 'con', 'de', 'del', 'el', 'en', 'la', 'las', 'lo', 'los',
  'o', 'para', 'por', 'se', 'sin', 'su', 'sus', 'un', 'una', 'unas', 'unos', 'y'
]);

export function normalizarUnidadOT(valor) {
  const texto = normalizarTextoSimple(valor).toUpperCase();
  if (!texto || texto === 'S/N' || texto === 'N/A') return '';
  const sinPrefijo = texto
    .replace(/^(?:TRACTOCAMION|TRACTO|TOLVA(?:\s+[12]\b)?|1RA\s+TOLVA|2DA\s+TOLVA|DOLLY|UNIDAD|ECO(?:NOMICO)?)\b\s*[-:#.]?\s*/i, '')
    .trim();
  const matchT = /^T\s*([0-9]+)$/i.exec(sinPrefijo);
  if (matchT) return matchT[1];
  return sinPrefijo.replace(/\s+/g, '');
}

export function fechaHoyLocalMX(ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  return partesFechaLocal(ahora, timeZone)?.clave || '';
}

function esFechaCalendarioValida(anio, mes, dia) {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return false;
  if (anio < 1970 || anio > 9999 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const check = new Date(Date.UTC(anio, mes - 1, dia));
  return check.getUTCFullYear() === anio && check.getUTCMonth() + 1 === mes && check.getUTCDate() === dia;
}

export function normalizarFechaRealizacionMX(valor, ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  if (valor === null || valor === undefined || valor === '') return fechaHoyLocalMX(ahora, timeZone);

  if (valor instanceof Date || typeof valor === 'number') {
    return partesFechaLocal(valor, timeZone)?.clave || '';
  }

  if (typeof valor === 'object') {
    if (typeof valor.toDate === 'function') {
      return partesFechaLocal(valor.toDate(), timeZone)?.clave || '';
    }
    const segs = typeof valor.seconds === 'number'
      ? valor.seconds
      : (typeof valor._seconds === 'number' ? valor._seconds : null);
    if (segs !== null) {
      return partesFechaLocal(new Date(segs * 1000), timeZone)?.clave || '';
    }
    return '';
  }

  const texto = String(valor ?? '').trim();
  if (!texto) return fechaHoyLocalMX(ahora, timeZone);

  const matchIsoPuro = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (matchIsoPuro) {
    const anio = Number(matchIsoPuro[1]);
    const mes = Number(matchIsoPuro[2]);
    const dia = Number(matchIsoPuro[3]);
    return esFechaCalendarioValida(anio, mes, dia) ? `${matchIsoPuro[1]}-${matchIsoPuro[2]}-${matchIsoPuro[3]}` : '';
  }

  const matchIsoHoraLocal = /^(\d{4})-(\d{2})-(\d{2})\s+\d{1,2}:\d{2}/.exec(texto);
  if (matchIsoHoraLocal && !/[Zz]$|[+-]\d{2}:?\d{2}$/.test(texto)) {
    const anio = Number(matchIsoHoraLocal[1]);
    const mes = Number(matchIsoHoraLocal[2]);
    const dia = Number(matchIsoHoraLocal[3]);
    return esFechaCalendarioValida(anio, mes, dia) ? `${matchIsoHoraLocal[1]}-${matchIsoHoraLocal[2]}-${matchIsoHoraLocal[3]}` : '';
  }

  const matchDMY = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:$|[\s,T])/.exec(texto);
  if (matchDMY) {
    const dia = Number(matchDMY[1]);
    const mes = Number(matchDMY[2]);
    const anio = Number(matchDMY[3]);
    return esFechaCalendarioValida(anio, mes, dia)
      ? `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
      : '';
  }

  return partesFechaLocal(texto, timeZone)?.clave || '';
}

function normalizarListaTexto(valor) {
  if (Array.isArray(valor)) {
    return [...new Set(valor.map((item) => String(item ?? '').trim()).filter(Boolean))];
  }
  if (typeof valor === 'string') {
    return [...new Set(valor.split(/[,;|\n]+/).map((item) => item.trim()).filter(Boolean))];
  }
  return [];
}

export function esOrdenAbierta(orden) {
  const estatus = normalizarTextoSimple(orden?.estatus || 'NUEVA').toUpperCase();
  return !ESTATUS_OT_CERRADA.has(estatus);
}

export function extraerRegistrosJsonCierres(contenido) {
  let parsed = contenido;
  if (typeof contenido === 'string') {
    const limpio = contenido.trim();
    if (!limpio) throw new Error('El archivo JSON está vacío.');
    try {
      parsed = JSON.parse(limpio);
    } catch (error) {
      throw new Error(`El archivo no contiene un JSON válido: ${error.message}`);
    }
  }

  const lista = Array.isArray(parsed)
    ? parsed
    : (Array.isArray(parsed?.cierres)
      ? parsed.cierres
      : (Array.isArray(parsed?.registros) ? parsed.registros : null));

  if (!lista) {
    throw new Error('El JSON debe ser un arreglo de reparaciones confirmadas (o un objeto con "cierres" / "registros").');
  }
  if (!lista.length) {
    throw new Error('El arreglo JSON no contiene registros para importar.');
  }
  return lista;
}

export function normalizarRegistroCierre(crudo, indice = 0, opciones = {}) {
  const { ahora = Date.now(), timeZone = ZONA_HORARIA_MX, supervisorGlobal = '' } = opciones;
  const obj = crudo && typeof crudo === 'object' ? crudo : {};
  const unidadOriginal = String(obj.unidad ?? obj.economico ?? obj.unitId ?? '').trim();
  const unidad = normalizarUnidadOT(unidadOriginal);
  const palabrasClave = normalizarListaTexto(obj.palabrasClave ?? obj.palabras_clave);
  const sistemas = normalizarListaTexto(obj.sistemas ?? obj.sistema);
  const mecanico = String(obj.mecanico ?? obj.electromecanico ?? '').trim();
  const supervisor = supervisorOficial(supervisorGlobal) || String(obj.supervisor ?? obj.supervisor_mantenimiento ?? '').trim();
  const fechaCruda = obj.fechaRealizacion ?? obj.fecha_realizacion ?? '';
  const fechaRealizacion = normalizarFechaRealizacionMX(fechaCruda, ahora, timeZone);
  const comentariosEjecutor = String(obj.comentariosEjecutor ?? obj.comentarios_ejecutor ?? obj.descripcion ?? '').trim();
  const evidencia = String(obj.evidencia ?? obj.evidencia_cierre ?? '').trim();
  const crearDirectaSiNoCoincide = obj.crearDirectaSiNoCoincide === true;

  return {
    indice,
    unidadOriginal,
    unidad,
    palabrasClave,
    sistemas,
    mecanico,
    supervisor,
    fechaCruda: String(fechaCruda ?? '').trim(),
    fechaRealizacion,
    comentariosEjecutor,
    evidencia,
    crearDirectaSiNoCoincide
  };
}

function singularBasico(palabra) {
  if (palabra.length >= 5 && palabra.endsWith('ces')) return `${palabra.slice(0, -3)}z`;
  if (palabra.length >= 5 && palabra.endsWith('es') && /(?:ion|dor|tor|sor|z|r|l|n)es$/.test(palabra)) {
    return palabra.slice(0, -2);
  }
  if (palabra.length >= 5 && palabra.endsWith('s') && !palabra.endsWith('ss')) {
    return palabra.slice(0, -1);
  }
  return palabra;
}

function coincidePalabraEnTexto(palabraClave, textoNormalizado) {
  const kw = normalizarTextoSimple(palabraClave);
  if (!kw || kw.length < 2 || !textoNormalizado) return false;
  if (textoNormalizado.includes(kw)) return true;

  const tokens = (kw.match(/[a-z0-9]+/g) || []).filter((t) => t.length >= 2 && !PALABRAS_VACIAS.has(t));
  if (!tokens.length) return false;

  const palabrasTexto = textoNormalizado.match(/[a-z0-9]+/g) || [];
  const raicesTexto = new Set(palabrasTexto.map(singularBasico));

  return tokens.every((token) => {
    if (textoNormalizado.includes(token)) return true;
    const sing = singularBasico(token);
    if (sing.length >= 3 && (textoNormalizado.includes(sing) || raicesTexto.has(sing))) return true;
    return false;
  });
}

function dividirSistemas(texto) {
  return String(texto ?? '')
    .split(/[,/;]+/)
    .map((parte) => normalizarTextoSimple(parte))
    .filter(Boolean);
}

// Coincide por tokens completos (no por subcadena): "base" no empata con "basemento" ni "sistema base" sin el token.
function sistemaCoincide(buscado, candidato) {
  if (!buscado || !candidato) return false;
  if (buscado === candidato) return true;
  const tokensCandidato = (candidato.match(/[a-z0-9]+/g) || []).map(singularBasico);
  const tokensBuscado = (buscado.match(/[a-z0-9]+/g) || []).map(singularBasico);
  return tokensBuscado.length > 0 && tokensBuscado.every((token) => tokensCandidato.includes(token));
}

function coincideSistema(sistemasBuscados, sistemasCandidato) {
  const buscados = sistemasBuscados.map(normalizarTextoSimple).filter(Boolean);
  const candidatos = sistemasCandidato.flatMap(dividirSistemas);
  return buscados.filter((buscado) => candidatos.some((cand) => sistemaCoincide(buscado, cand)));
}

// Palabras demasiado cortas o ambiguas: no bastan por sí solas para empatar una OT.
const PALABRAS_GENERICAS = new Set([
  'base', 'general', 'falla', 'fallas', 'unidad', 'equipo', 'servicio',
  'revision', 'reparacion', 'cambio', 'ajuste', 'mantenimiento'
]);

function esPalabraGenerica(palabra) {
  const normalizada = normalizarTextoSimple(palabra);
  return normalizada.length < 3 || PALABRAS_GENERICAS.has(normalizada);
}

function sistemasAjenosDeOrden(orden, sistemasRegistro) {
  const buscados = sistemasRegistro.map(normalizarTextoSimple).filter(Boolean);
  const sistemasOrden = [orden?.sistema];
  if (Array.isArray(orden?.payload?.fallas)) {
    orden.payload.fallas.forEach((falla) => {
      if (falla && typeof falla === 'object') sistemasOrden.push(falla.sistema);
    });
  }
  const candidatos = new Set(sistemasOrden.flatMap(dividirSistemas));
  return [...candidatos].filter((candidato) => !buscados.some((buscado) => sistemaCoincide(buscado, candidato)));
}

function contarFallasDistintas(orden) {
  const fallas = Array.isArray(orden?.payload?.fallas)
    ? orden.payload.fallas.filter((falla) => falla && typeof falla === 'object')
    : [];
  if (!fallas.length) return 1;
  const firmas = fallas.map((falla) => normalizarTextoSimple(
    [falla.sistema, falla.componente, falla.itemReportado || falla.itemOficial || falla.descripcion].filter(Boolean).join('|')
  ));
  return new Set(firmas).size;
}

function unidadesDeOrden(orden) {
  const set = new Set();
  const agregar = (valor) => {
    String(valor ?? '')
      .split(/[,/;]+/)
      .map(normalizarUnidadOT)
      .filter(Boolean)
      .forEach((u) => set.add(u));
  };
  agregar(orden?.unidad);
  agregar(orden?.unidad_busqueda);
  agregar(orden?.tolva1);
  agregar(orden?.tolva2);
  agregar(orden?.dolly);
  agregar(orden?.unidad_componente);
  if (Array.isArray(orden?.fallas_detalle)) {
    orden.fallas_detalle.forEach((falla) => agregar(falla?.economico_componente));
  }
  if (Array.isArray(orden?.payload?.fallas)) {
    orden.payload.fallas.forEach((falla) => agregar(falla?.economico_componente));
  }
  return set;
}

function textoBuscableDeOrden(orden) {
  const partes = [
    orden?.componente,
    orden?.sistema,
    orden?.descripcion_falla,
    orden?.comentarios_operador
  ];
  if (Array.isArray(orden?.payload?.fallas)) {
    orden.payload.fallas.forEach((falla) => {
      if (!falla || typeof falla !== 'object') return;
      partes.push(falla.componente, falla.sistema, falla.categoria, falla.itemReportado, falla.itemOficial, falla.descripcion);
    });
  }
  return normalizarTextoSimple(partes.filter(Boolean).join(' '));
}

function sistemasDeOrden(orden) {
  const lista = [orden?.sistema];
  if (Array.isArray(orden?.payload?.fallas)) {
    orden.payload.fallas.forEach((falla) => {
      if (falla && typeof falla === 'object') lista.push(falla.sistema, falla.categoria);
    });
  }
  return lista.filter(Boolean);
}

function textoBuscableDeGrupo(grupo) {
  const partes = [
    grupo?.componente,
    grupo?.sistema,
    grupo?.item,
    grupo?.descripcion
  ];
  if (Array.isArray(grupo?.reportes)) {
    grupo.reportes.forEach(({ falla }) => {
      if (!falla) return;
      partes.push(falla.sistema, falla.categoria, falla.itemReportado, falla.itemOficial, falla.descripcion);
    });
  }
  return normalizarTextoSimple(partes.filter(Boolean).join(' '));
}

function evaluarCandidato(registro, textoCandidato, sistemasCandidato) {
  const palabras = registro.palabrasClave.filter((kw) => !esPalabraGenerica(kw));
  const keywordsCoincidentes = palabras.filter((kw) => coincidePalabraEnTexto(kw, textoCandidato));
  const sistemasCoincidentes = coincideSistema(registro.sistemas, sistemasCandidato);

  if (palabras.length > 0) {
    if (!keywordsCoincidentes.length) {
      return { coincide: false, puntaje: 0, keywordsCoincidentes: [], sistemasCoincidentes: [] };
    }
    const puntaje = keywordsCoincidentes.length * 10 + sistemasCoincidentes.length * 6;
    return { coincide: true, puntaje, keywordsCoincidentes, sistemasCoincidentes };
  }

  if (registro.sistemas.length > 0 && sistemasCoincidentes.length > 0) {
    return {
      coincide: true,
      puntaje: sistemasCoincidentes.length * 6,
      keywordsCoincidentes: [],
      sistemasCoincidentes
    };
  }

  return { coincide: false, puntaje: 0, keywordsCoincidentes: [], sistemasCoincidentes: [] };
}

export const ADVERTENCIA_MULTI_FALLA = '⚠️ OT multi-falla: revisar antes de cerrar';
export const ADVERTENCIA_OT_POSTERIOR = '⚠️ OT abierta posterior a la fecha del JSON — revisar antes de cerrar';

export function fechaLocalDeValor(valor, timeZone = ZONA_HORARIA_MX) {
  if (valor === null || valor === undefined || valor === '') return '';
  if (typeof valor === 'string') {
    const limpio = valor.trim();
    if (!limpio) return '';
    return normalizarFechaRealizacionMX(limpio, Date.now(), timeZone);
  }
  return normalizarFechaRealizacionMX(valor, Date.now(), timeZone);
}

export function variantesFechaRealizacionConsulta(fecha, timeZone = ZONA_HORARIA_MX) {
  const iso = fechaLocalDeValor(fecha, timeZone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return [];
  const [anio, mes, dia] = iso.split('-');
  return [...new Set([
    iso,
    `${dia}/${mes}/${anio}`,
    `${Number(dia)}/${Number(mes)}/${anio}`
  ])];
}

export function fechaAperturaDeOrden(orden, timeZone = ZONA_HORARIA_MX) {
  if (!orden || typeof orden !== 'object') return '';
  const candidatos = [
    orden.fecha_apertura,
    orden.fechaApertura,
    orden.created_at,
    orden.createdAt,
    orden.fecha_creacion,
    orden.fecha,
    orden.payload?.created_at,
    orden.payload?.createdAt,
    orden.payload?.fecha
  ];
  for (const candidato of candidatos) {
    const clave = fechaLocalDeValor(candidato, timeZone);
    if (clave) return clave;
  }
  return '';
}

function timestampMsParaOrden(valor) {
  if (valor === null || valor === undefined || valor === '') return 0;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? 0 : valor.getTime();
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (typeof valor === 'object') {
    if (typeof valor.toDate === 'function') {
      const fecha = valor.toDate();
      return fecha instanceof Date && !Number.isNaN(fecha.getTime()) ? fecha.getTime() : 0;
    }
    const segs = typeof valor.seconds === 'number'
      ? valor.seconds
      : (typeof valor._seconds === 'number' ? valor._seconds : null);
    if (segs !== null) return segs * 1000;
    return 0;
  }
  const texto = String(valor).trim();
  if (!texto) return 0;
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}(?:$|[\s,T])/.test(texto)) {
    const clave = normalizarFechaRealizacionMX(texto);
    return clave ? (Date.parse(`${clave}T12:00:00Z`) || 0) : 0;
  }
  return Date.parse(texto) || 0;
}

function timestampAperturaOrden(orden) {
  if (!orden || typeof orden !== 'object') return 0;
  return (
    timestampMsParaOrden(orden.fecha_apertura)
    || timestampMsParaOrden(orden.fechaApertura)
    || timestampMsParaOrden(orden.created_at)
    || timestampMsParaOrden(orden.createdAt)
    || timestampMsParaOrden(orden.fecha_creacion)
    || timestampMsParaOrden(orden.fecha)
  );
}

function folioOrdenTexto(orden) {
  const folio = String(orden?.folio_ot ?? '').trim();
  if (!folio) return orden?.id ? `OT ${orden.id}` : 'S/F';
  if (orden?.tipo_reporte === 'emergencia' || /^EMG-/i.test(folio) || /^OT-/i.test(folio)) return folio;
  return `OT-${folio}`;
}

function normalizarDescripcionComparacion(valor) {
  return normalizarTextoSimple(valor).replace(/[^a-z0-9]+/g, ' ').trim();
}

function quitarLineaEvidencia(texto) {
  return String(texto ?? '')
    .split(/\r?\n/)
    .map((linea) => linea.trim())
    .filter((linea) => linea && !/^evidencia\s*:/i.test(normalizarTextoSimple(linea)))
    .join(' ')
    .replace(/(?:^|\s)evidencia\s*:[\s\S]*$/i, '')
    .trim();
}

function descripcionSinEncabezado(texto) {
  const limpio = String(texto ?? '').trim();
  const matchPipe = /^[^|]+\|\s*[^:]+:\s*(.+)$/.exec(limpio);
  if (matchPipe) return matchPipe[1].trim();
  const matchSistema = /^[A-ZÁÉÍÓÚÑ0-9\s/()-]{2,40}:\s*(.+)$/i.exec(limpio);
  if (matchSistema) return matchSistema[1].trim();
  return limpio;
}

function textosDescripcionOrden(orden) {
  const textos = new Set();
  const agregar = (valor) => {
    const norm = normalizarDescripcionComparacion(valor);
    if (norm) textos.add(norm);
  };

  [orden?.comentarios_ejecutor, orden?.comentarios].forEach((campo) => {
    const comentario = String(campo ?? '').trim();
    if (!comentario) return;
    agregar(comentario);
    agregar(quitarLineaEvidencia(comentario));
    comentario
      .split(/\r?\n/)
      .map((linea) => linea.trim())
      .filter((linea) => linea && !/^evidencia\s*:/i.test(normalizarTextoSimple(linea)))
      .forEach(agregar);
  });

  agregar(orden?.descripcion);
  agregar(orden?.falla);

  const descFalla = String(orden?.descripcion_falla ?? '').trim();
  if (descFalla) {
    agregar(descFalla);
    agregar(descripcionSinEncabezado(descFalla));
    descFalla
      .split(/\s*;\s*|\r?\n/)
      .map((seg) => seg.trim())
      .filter(Boolean)
      .forEach((seg) => {
        agregar(seg);
        agregar(descripcionSinEncabezado(seg));
      });
  }

  if (Array.isArray(orden?.fallas_detalle)) {
    orden.fallas_detalle.forEach((falla) => {
      if (falla && typeof falla === 'object') agregar(falla.descripcion);
    });
  }

  if (Array.isArray(orden?.payload?.fallas)) {
    orden.payload.fallas.forEach((falla) => {
      if (!falla || typeof falla !== 'object') return;
      agregar(falla.descripcion);
      agregar(falla.itemReportado);
      agregar(falla.itemOficial);
    });
  }

  return textos;
}

function fechasDeOrdenCerrada(orden, timeZone = ZONA_HORARIA_MX) {
  const fechaRealizacion = fechaLocalDeValor(orden?.fecha_realizacion, timeZone)
    || fechaLocalDeValor(orden?.fechaRealizacion, timeZone);
  if (fechaRealizacion) return [fechaRealizacion];
  const respaldo = fechaLocalDeValor(orden?.cerrada_at, timeZone)
    || fechaLocalDeValor(orden?.fecha_cierre, timeZone)
    || fechaLocalDeValor(orden?.fecha_apertura, timeZone)
    || fechaLocalDeValor(orden?.fechaApertura, timeZone)
    || fechaLocalDeValor(orden?.created_at, timeZone)
    || fechaLocalDeValor(orden?.createdAt, timeZone)
    || fechaLocalDeValor(orden?.fecha, timeZone);
  return respaldo ? [respaldo] : [];
}

function buscarOTCerradaEquivalente(registro, ordenesCerradas, timeZone = ZONA_HORARIA_MX) {
  if (!registro?.unidad || !registro?.fechaRealizacion) return null;
  const textosRegistro = new Set(
    [
      normalizarDescripcionComparacion(registro.comentariosEjecutor),
      normalizarDescripcionComparacion(quitarLineaEvidencia(registro.comentariosEjecutor))
    ].filter(Boolean)
  );
  if (!textosRegistro.size) return null;

  return ordenesCerradas.find((orden) => {
    if (!unidadesDeOrden(orden).has(registro.unidad)) return false;
    if (!fechasDeOrdenCerrada(orden, timeZone).includes(registro.fechaRealizacion)) return false;
    const textosOrden = textosDescripcionOrden(orden);
    return [...textosRegistro].some((texto) => textosOrden.has(texto));
  }) || null;
}

export function planearImportacionCierresOT({
  registros = [],
  ordenesAbiertas = [],
  ordenesCerradas = [],
  gruposPendientes = [],
  permitirCrearDirecta = false,
  supervisorGlobal = '',
  equipos = [],
  ahora = Date.now(),
  timeZone = ZONA_HORARIA_MX
} = {}) {
  const abiertas = (ordenesAbiertas || []).filter(esOrdenAbierta);
  const cerradasPorId = new Map();
  const cerradasSinId = [];
  [...(ordenesAbiertas || []), ...(ordenesCerradas || [])].forEach((orden) => {
    if (!orden || esOrdenAbierta(orden)) return;
    if (orden.id) {
      cerradasPorId.set(String(orden.id), orden);
    } else {
      cerradasSinId.push(orden);
    }
  });
  const cerradas = [...cerradasPorId.values(), ...cerradasSinId];
  const grupos = Array.isArray(gruposPendientes) ? gruposPendientes : [];

  const cerrarOT = [];
  const crearYCerrarOT = [];
  const crearOTDirecta = [];
  const sinCoincidencia = [];
  const omitidas = [];

  const otsReclamadas = new Map();
  const firmasPendientesReclamadas = new Set();

  registros.forEach((crudo, indice) => {
    const registro = normalizarRegistroCierre(crudo, indice, { ahora, timeZone, supervisorGlobal });

    if (!registro.unidad) {
      sinCoincidencia.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'sin_coincidencia',
        registro,
        motivo: 'El registro no incluye un número de unidad válido.'
      });
      return;
    }

    if (esLimpiezaDeTolva(registro, equipos)) {
      omitidas.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'omitida_limpieza',
        registro,
        motivo: 'Las limpiezas de tolva no generan OT.'
      });
      return;
    }

    if (!registro.palabrasClave.length && !registro.sistemas.length) {
      sinCoincidencia.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'sin_coincidencia',
        registro,
        motivo: 'Se requiere al menos una palabra clave o un sistema para emparejar.'
      });
      return;
    }

    if (registro.fechaCruda && !registro.fechaRealizacion) {
      sinCoincidencia.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'sin_coincidencia',
        registro,
        motivo: `La fecha "${registro.fechaCruda}" no tiene un formato válido (usa YYYY-MM-DD).`
      });
      return;
    }

    // a) Buscar OT abierta existente de esa unidad
    const ordenesUnidad = abiertas.filter((orden) => unidadesDeOrden(orden).has(registro.unidad));
    const candidatasOT = ordenesUnidad
      .map((orden) => {
        const evalRes = evaluarCandidato(registro, textoBuscableDeOrden(orden), sistemasDeOrden(orden));
        if (!evalRes.coincide) return null;
        // Si el JSON especifica sistemas, la OT debe pertenecer a al menos uno de ellos.
        if (registro.sistemas.length && !evalRes.sistemasCoincidentes.length) return null;
        const esUnidadPrincipal = normalizarUnidadOT(orden.unidad) === registro.unidad;
        const yaReclamada = otsReclamadas.has(String(orden.id));
        const sistemasAjenos = registro.sistemas.length ? sistemasAjenosDeOrden(orden, registro.sistemas) : [];
        const fallasDistintas = contarFallasDistintas(orden);
        const multiFalla = fallasDistintas > 3 || sistemasAjenos.length > 0;
        const fechaAperturaOT = fechaAperturaDeOrden(orden, timeZone);
        const otPosteriorAFechaJson = Boolean(
          fechaAperturaOT
          && registro.fechaRealizacion
          && fechaAperturaOT > registro.fechaRealizacion
        );
        return {
          orden,
          ...evalRes,
          esUnidadPrincipal,
          yaReclamada,
          multiFalla,
          fallasDistintas,
          sistemasAjenos,
          fechaAperturaOT,
          otPosteriorAFechaJson,
          puntajeTotal: evalRes.puntaje + (esUnidadPrincipal ? 2 : 0) - (yaReclamada ? 5 : 0)
        };
      })
      .filter(Boolean)
      .sort((a, b) =>
        b.puntajeTotal - a.puntajeTotal
        || Number(a.otPosteriorAFechaJson) - Number(b.otPosteriorAFechaJson)
        || (timestampAperturaOrden(b.orden) - timestampAperturaOrden(a.orden))
      );

    if (candidatasOT.length) {
      const elegida = candidatasOT[0];
      const otKey = String(elegida.orden.id);
      const filaPrevia = otsReclamadas.get(otKey);
      const duplicadaEnLote = filaPrevia !== undefined;
      if (!duplicadaEnLote) otsReclamadas.set(otKey, indice + 1);

      const advertencias = [];
      if (elegida.multiFalla) advertencias.push(ADVERTENCIA_MULTI_FALLA);
      if (elegida.otPosteriorAFechaJson) advertencias.push(ADVERTENCIA_OT_POSTERIOR);

      cerrarOT.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'cerrar_ot',
        registro,
        orden: elegida.orden,
        coincidencias: {
          palabrasClave: elegida.keywordsCoincidentes,
          sistemas: elegida.sistemasCoincidentes
        },
        multiFalla: elegida.multiFalla,
        fallasDistintas: elegida.fallasDistintas,
        sistemasAjenos: elegida.sistemasAjenos,
        fechaAperturaOT: elegida.fechaAperturaOT,
        otPosteriorAFechaJson: elegida.otPosteriorAFechaJson,
        advertencias,
        advertencia: advertencias.join(' · '),
        seleccionadaPorDefecto: !duplicadaEnLote && !elegida.multiFalla && !elegida.otPosteriorAFechaJson,
        duplicadaEnLote,
        aviso: duplicadaEnLote
          ? `Esta OT ya coincide con la fila #${filaPrevia} del mismo archivo (desmarcada por defecto para evitar doble cierre).`
          : ''
      });
      return;
    }

    // b) Buscar fallas SIN OT pendientes de esa unidad
    const gruposUnidad = grupos.filter((grupo) =>
      normalizarUnidadOT(grupo?.unidad) === registro.unidad
      && !firmasPendientesReclamadas.has(grupo.firma)
    );

    const evaluados = gruposUnidad
      .map((grupo) => {
        const evalRes = evaluarCandidato(registro, textoBuscableDeGrupo(grupo), [grupo.sistema]);
        if (!evalRes.coincide) return null;
        return { grupo, ...evalRes };
      })
      .filter(Boolean);

    if (evaluados.length) {
      const tieneMatchConSistema = registro.sistemas.length > 0 && evaluados.some((e) => e.sistemasCoincidentes.length > 0);
      const seleccionados = tieneMatchConSistema
        ? evaluados.filter((e) => e.sistemasCoincidentes.length > 0 || /^general\b/.test(normalizarTextoSimple(e.grupo.sistema)))
        : evaluados;

      const gruposFinales = seleccionados.map((e) => e.grupo);
      gruposFinales.forEach((grupo) => {
        if (grupo.firma) firmasPendientesReclamadas.add(grupo.firma);
      });

      const foliosIds = new Set(
        gruposFinales.flatMap((g) => (g.reportes || []).map((item) => String(item.reporte?.id || '')))
          .filter(Boolean)
      );

      crearYCerrarOT.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'crear_y_cerrar_ot',
        registro,
        grupos: gruposFinales,
        resumenFallas: {
          cantidadGrupos: gruposFinales.length,
          cantidadFolios: foliosIds.size,
          sistemas: [...new Set(gruposFinales.map((g) => g.sistema).filter(Boolean))],
          items: gruposFinales.map((g) => `${g.sistema}: ${g.item}`)
        },
        coincidencias: {
          palabrasClave: [...new Set(seleccionados.flatMap((e) => e.keywordsCoincidentes))],
          sistemas: [...new Set(seleccionados.flatMap((e) => e.sistemasCoincidentes))]
        },
        seleccionadaPorDefecto: true
      });
      return;
    }

    // c) Sin coincidencia
    const otDuplicada = buscarOTCerradaEquivalente(registro, cerradas, timeZone);
    if (otDuplicada) {
      const folio = folioOrdenTexto(otDuplicada);
      const estatus = normalizarTextoSimple(otDuplicada.estatus || 'CERRADA').toUpperCase();
      omitidas.push({
        id: `fila-${indice}`,
        indice,
        tipo: 'omitida_duplicada',
        registro,
        orden: otDuplicada,
        motivo: `Ya registrada en ${folio} (${estatus})`
      });
      return;
    }

    const motivo = ordenesUnidad.length || grupos.some((g) => normalizarUnidadOT(g?.unidad) === registro.unidad)
      ? `Unidad ${registro.unidad} tiene registros, pero ninguna OT abierta ni falla SIN OT disponible coincide con "${registro.palabrasClave.join(', ') || registro.sistemas.join(', ')}".`
      : `La unidad ${registro.unidad} no tiene OTs abiertas ni fallas SIN OT pendientes en los reportes cargados.`;

    if (permitirCrearDirecta === true || registro.crearDirectaSiNoCoincide) {
      crearOTDirecta.push({
        id: `fila-${indice}`,
        indice,
        tipo: TIPO_CREAR_OT_DIRECTA,
        etiqueta: ETIQUETA_OT_DIRECTA,
        registro,
        seleccionadaPorDefecto: false
      });
      return;
    }

    sinCoincidencia.push({
      id: `fila-${indice}`,
      indice,
      tipo: 'sin_coincidencia',
      registro,
      motivo
    });
  });

  return {
    cerrarOT,
    crearYCerrarOT,
    crearOTDirecta,
    sinCoincidencia,
    omitidas,
    totales: {
      total: registros.length,
      cerrarOT: cerrarOT.length,
      crearYCerrarOT: crearYCerrarOT.length,
      crearOTDirecta: crearOTDirecta.length,
      sinCoincidencia: sinCoincidencia.length,
      omitidas: omitidas.length
    }
  };
}

export function construirActualizacionCierreOT(orden = {}, datos = {}, opciones = {}) {
  const { ahora = Date.now(), timeZone = ZONA_HORARIA_MX } = opciones;
  const fechaIso = normalizarFechaRealizacionMX(datos.fechaRealizacion ?? datos.fecha_realizacion, ahora, timeZone)
    || fechaHoyLocalMX(ahora, timeZone);

  const conservarMecanico = datos.conservarMecanicoSiVacio !== false;
  const mecanicoNuevo = String(datos.mecanico ?? datos.electromecanico ?? '').trim();
  const electromecanico = mecanicoNuevo
    || (conservarMecanico ? String(orden?.electromecanico || '').trim() : '');

  const supervisorNuevo = String(datos.supervisor ?? datos.supervisor_mantenimiento ?? '').trim();
  const supervisor_mantenimiento = supervisorNuevo || String(orden?.supervisor_mantenimiento || '').trim();

  const comentarioNuevo = String(datos.comentariosEjecutor ?? datos.comentarios_ejecutor ?? '').trim();
  const evidencia = String(datos.evidencia ?? datos.evidencia_cierre ?? '').trim();
  const comentarioPrevio = String(orden?.comentarios_ejecutor || '').trim();

  const bloquesComentario = [];
  if (comentarioPrevio && comentarioNuevo && normalizarTextoSimple(comentarioPrevio) !== normalizarTextoSimple(comentarioNuevo)) {
    bloquesComentario.push(comentarioPrevio, comentarioNuevo);
  } else if (comentarioNuevo) {
    bloquesComentario.push(comentarioNuevo);
  } else if (comentarioPrevio) {
    bloquesComentario.push(comentarioPrevio);
  }

  if (evidencia && !normalizarTextoSimple(bloquesComentario.join(' ')).includes(normalizarTextoSimple(evidencia))) {
    bloquesComentario.push(`Evidencia: ${evidencia}`);
  }

  const actualizacion = {
    fecha_realizacion: fechaIso,
    electromecanico: electromecanico || null,
    supervisor_mantenimiento: supervisor_mantenimiento || null,
    comentarios_ejecutor: bloquesComentario.join('\n') || null,
    updated_at: new Date(ahora).toISOString()
  };

  if (evidencia) {
    actualizacion.evidencia_cierre = evidencia;
  }

  return actualizacion;
}

export function construirOTDirecta({ registro = {}, folio, id, estatus = 'CERRADA', creadoPor = '' } = {}, opciones = {}) {
  const { ahora = Date.now(), equipos = [] } = opciones;
  const tipoEquipo = tipoEquipoDeUnidad(registro.unidad, equipos);
  const ejecucion = construirActualizacionCierreOT({}, registro, opciones);
  const iso = new Date(ahora).toISOString();
  const sistemas = registro.sistemas || [];
  const comentarios = String(registro.comentariosEjecutor || '').trim();
  const sistemaTexto = sistemas.join(' / ') || 'General';
  const economico = registro.unidad;
  const enTolva = tipoEquipo === 'TOLVA';
  const enDolly = tipoEquipo === 'DOLLY';
  return {
    id,
    folio_ot: folio,
    estatus,
    origen: 'TALLER_DIRECTO',
    unidad: enTolva || enDolly ? '' : economico,
    unidad_busqueda: economico,
    ...(enTolva ? { tolva1: economico } : {}),
    ...(enDolly ? { dolly: economico } : {}),
    tipo_equipo: tipoEquipo,
    componente: tipoEquipo,
    unidad_componente: economico,
    sistemas,
    sistema: sistemaTexto,
    mecanico: registro.mecanico || '',
    electromecanico: ejecucion.electromecanico || '',
    supervisor: registro.supervisor || '',
    supervisor_mantenimiento: ejecucion.supervisor_mantenimiento || '',
    fecha_realizacion: ejecucion.fecha_realizacion,
    comentarios_ejecutor: comentarios,
    evidencia: registro.evidencia || '',
    ...(ejecucion.evidencia_cierre ? { evidencia_cierre: ejecucion.evidencia_cierre } : {}),
    fallas_detalle: sistemas.length
      ? sistemas.map((sistema) => ({ componente: tipoEquipo, economico_componente: registro.unidad, sistema, descripcion: comentarios }))
      : [{ componente: tipoEquipo, economico_componente: registro.unidad, sistema: sistemaTexto, descripcion: comentarios }],
    descripcion_falla: `${tipoEquipo} ${registro.unidad} | ${sistemaTexto}: ${comentarios || 'Trabajo directo sin checklist'}`,
    reporte_id: null,
    folio_checklist: 'SIN CHECKLIST',
    creado_por: creadoPor,
    fecha_apertura: iso,
    updated_at: iso,
    cerrada_at: iso
  };
}

const MAX_LARGO_CADENA_EXPORTACION_OT = 600;
const CLAVES_CONSERVAR_INTACTAS_OT = new Set([
  'id', 'folio_ot', 'estatus', 'unidad', 'economico_componente', 'componente',
  'sistema', 'sistemas', 'falla', 'descripcion', 'descripcion_falla',
  'fecha_apertura', 'created_at', 'updated_at', 'cobertura_falla_keys',
  'reporte_ids', 'comentarios', 'comentarios_operador', 'comentarios_ejecutor'
]);
const RE_CLAVE_PESADA_OT = /^(?:foto|fotos|imagen|imagenes|image|images|photo|firma|firmas|signature|signatures|avatar|logo|pdf|archivo|base64)|(?:Base64|_base64)$/i;
const CLAVES_PAYLOAD_PESADAS_OT = new Set(['checklist', 'checklistData', 'ticketsFallas', 'logs']);
const RE_DATA_URI_BASE64 = /^data:[^;]+;base64,/i;

function esCadenaBase64Pesada(texto) {
  if (RE_DATA_URI_BASE64.test(texto)) return true;
  return texto.length > 200 && /^[A-Za-z0-9+/=\r\n]+$/.test(texto.trim());
}

function serializarTimestampExport(valor) {
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? undefined : valor.toISOString();
  }
  if (typeof valor === 'object' && valor !== null && typeof valor.toDate === 'function') {
    const fecha = valor.toDate();
    return fecha instanceof Date && !Number.isNaN(fecha.getTime()) ? fecha.toISOString() : undefined;
  }
  if (
    typeof valor === 'object'
    && valor !== null
    && typeof valor.seconds === 'number'
    && !Array.isArray(valor)
    && Object.keys(valor).every((k) => k === 'seconds' || k === 'nanoseconds' || k === '_seconds' || k === '_nanoseconds')
  ) {
    const fecha = new Date(valor.seconds * 1000);
    return Number.isNaN(fecha.getTime()) ? undefined : fecha.toISOString();
  }
  return null;
}

function compactarValorExportacionOT(valor, { clave = '', dentroDePayload = false, profundidad = 0, vistos = new WeakSet() } = {}) {
  if (valor === undefined || typeof valor === 'function' || typeof valor === 'symbol') return undefined;
  if (valor === null || typeof valor === 'boolean' || typeof valor === 'number') return valor;
  if (typeof valor === 'string') {
    if (esCadenaBase64Pesada(valor)) return undefined;
    if (!CLAVES_CONSERVAR_INTACTAS_OT.has(clave) && valor.length > MAX_LARGO_CADENA_EXPORTACION_OT) {
      return undefined;
    }
    return valor;
  }

  const ts = serializarTimestampExport(valor);
  if (ts !== null) return ts;

  if (profundidad > 8) return undefined;
  if (vistos.has(valor)) return undefined;
  vistos.add(valor);

  if (Array.isArray(valor)) {
    return valor
      .map((item) => compactarValorExportacionOT(item, { clave, dentroDePayload, profundidad: profundidad + 1, vistos }))
      .filter((item) => item !== undefined);
  }

  const salida = {};
  for (const [k, v] of Object.entries(valor)) {
    if (RE_CLAVE_PESADA_OT.test(k)) continue;
    if (dentroDePayload && CLAVES_PAYLOAD_PESADAS_OT.has(k)) continue;
    const compactado = compactarValorExportacionOT(v, {
      clave: k,
      dentroDePayload: dentroDePayload || k === 'payload',
      profundidad: profundidad + 1,
      vistos
    });
    if (compactado !== undefined) {
      salida[k] = compactado;
    }
  }
  if (dentroDePayload && Object.keys(salida).length === 0) return undefined;
  return salida;
}

export function filtrarOrdenesActivas(ordenes = []) {
  const porId = new Map();
  const sinId = [];
  (Array.isArray(ordenes) ? ordenes : []).forEach((orden) => {
    if (!orden || typeof orden !== 'object') return;
    if (orden.id !== undefined && orden.id !== null && String(orden.id).trim() !== '') {
      porId.set(String(orden.id), orden);
    } else {
      sinId.push(orden);
    }
  });
  return [...porId.values(), ...sinId].filter(esOrdenAbierta);
}

export function compactarOrdenActiva(orden = {}) {
  return compactarValorExportacionOT(orden, { profundidad: 0 }) || {};
}

export function construirExportacionOTsActivas(ordenes = [], opciones = {}) {
  const { ahora = Date.now(), timeZone = ZONA_HORARIA_MX } = opciones;
  const fechaCorte = fechaHoyLocalMX(ahora, timeZone);
  const activas = filtrarOrdenesActivas(ordenes).sort((a, b) => {
    const fechaB = timestampMsParaOrden(b.fecha_apertura) || timestampMsParaOrden(b.created_at);
    const fechaA = timestampMsParaOrden(a.fecha_apertura) || timestampMsParaOrden(a.created_at);
    return (fechaB - fechaA) || ((Number(b.folio_ot) || 0) - (Number(a.folio_ot) || 0));
  });

  const conteoPorEstatus = {};
  activas.forEach((orden) => {
    const estatus = normalizarTextoSimple(orden?.estatus || 'NUEVA').toUpperCase() || 'NUEVA';
    conteoPorEstatus[estatus] = (conteoPorEstatus[estatus] || 0) + 1;
  });

  return {
    fecha_corte: fechaCorte,
    generado_at: new Date(ahora).toISOString(),
    total_activas: activas.length,
    conteo_por_estatus: conteoPorEstatus,
    ordenes_activas: activas.map(compactarOrdenActiva)
  };
}

if (typeof window !== 'undefined') {
  window.importarCierresOT = {
    ESTATUS_OT_CERRADA,
    SUPERVISORES_OT,
    SUPERVISOR_POR_DEFECTO,
    CORREO_ELIMINAR_OT,
    TIPO_CREAR_OT_DIRECTA,
    ETIQUETA_OT_DIRECTA,
    ADVERTENCIA_MULTI_FALLA,
    ADVERTENCIA_OT_POSTERIOR,
    supervisorOficial,
    tipoEquipoDeUnidad,
    esLimpiezaDeTolva,
    puedeEliminarOT,
    normalizarUnidadOT,
    fechaHoyLocalMX,
    normalizarFechaRealizacionMX,
    fechaLocalDeValor,
    variantesFechaRealizacionConsulta,
    fechaAperturaDeOrden,
    esOrdenAbierta,
    extraerRegistrosJsonCierres,
    normalizarRegistroCierre,
    planearImportacionCierresOT,
    construirActualizacionCierreOT,
    construirOTDirecta,
    filtrarOrdenesActivas,
    compactarOrdenActiva,
    construirExportacionOTsActivas
  };
}
