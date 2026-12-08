/**
 * js/rankingOperadores.js
 * Motor de cálculo y parsers de Samsara (Alertas + Exceso de Velocidad Data 25) para Ranking Semanal - AppTolva
 * Soporta esquemas 48x48 Zona Larga (Arriaga/Chiapas), 24h Full y 24h Sencillo (T3-S2).
 */

export const PESOS_INICIALES = {
  samsara: 20,
  velocidad: 20,
  bitacoras: 35,
  checklists: 25
};

/**
 * Contrato de rubros futuros (Fase 2). Pesos propuestos por gerencia; hoy NO se usan en el puntaje vigente
 * (PESOS_INICIALES sigue sumando 100). Se conectarán con un importador CSV.
 */
export const ESQUEMA_RUBROS_EXTENDIDO = Object.freeze({
  rendimiento: 25,
  numViajes: 20,
  samsara: 15,
  checklists: 15,
  variacion: 15,
  tiempoCiclo: 10
});

export const RUBROS_EXTERNOS_FUTUROS = Object.freeze(['rendimiento', 'variacion', 'tiempoCiclo', 'numViajes']);

export const ESQUEMAS_OPERATIVOS = {
  full_48h: {
    id: 'full_48h',
    categoria: 'full',
    etiqueta: 'Full 48x48 (Zona Larga)',
    checklistPorTurno: 2,
    bitacoraPorTurno: 1,
    metaChecklistsSemana: 4,
    metaBitacorasSemana: 2,
    descripcion: '1 checklist c/24h por operador · 1 bitácora individual c/48h'
  },
  full_24h: {
    id: 'full_24h',
    categoria: 'full',
    etiqueta: 'Full 24h',
    checklistPorTurno: 1,
    bitacoraPorTurno: 1,
    metaChecklistsSemana: 5,
    metaBitacorasSemana: 5,
    descripcion: '1 checklist y 1 bitácora por turno de 24h'
  },
  sencillo_24h: {
    id: 'sencillo_24h',
    categoria: 'sencillo',
    etiqueta: 'Articulado Sencillo 24h',
    checklistPorTurno: 1,
    bitacoraPorTurno: 1,
    metaChecklistsSemana: 5,
    metaBitacorasSemana: 5,
    descripcion: 'Categoría independiente · 1 checklist y 1 bitácora por turno de 24h'
  }
};

const PENALIZACION_ALERTAS_SAMSARA = {
  'USO DE MOVIL': 10,
  'SIN CINTURON DE SEGURIDAD': 10,
  'CINTURON DE SEGURIDAD': 10,
  'CAMARA OBSTRUIDA': 10,
  'CONDUCCION DISTRAIDA': 6,
  'POSIBLE FATIGA': 6
};

const PENALIZACION_VELOCIDAD_SEVERIDAD = {
  GRAVE: 10,
  SEVERE: 10,
  CRITICO: 10,
  FUERTE: 7,
  HEAVY: 7,
  MODERADO: 4,
  MODERATE: 4,
  LEVE: 4,
  LIGHT: 4
};

export function normalizarTexto(texto = '') {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dividirLineaCsv(linea) {
  const resultado = [];
  let actual = '';
  let enComillas = false;
  for (let i = 0; i < linea.length; i++) {
    const ch = linea[i];
    if (ch === '"') {
      if (enComillas && linea[i + 1] === '"') {
        actual += '"';
        i++;
      } else {
        enComillas = !enComillas;
      }
    } else if (ch === ',' && !enComillas) {
      resultado.push(actual.trim());
      actual = '';
    } else {
      actual += ch;
    }
  }
  resultado.push(actual.trim());
  return resultado;
}

function parsearFechaEventoMDY(fechaStr = '') {
  const m = String(fechaStr).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const mes = Number(m[1]);
  const dia = Number(m[2]);
  const anio = Number(m[3]);
  if (anio < 2000) return null;
  const mm = String(mes).padStart(2, '0');
  const dd = String(dia).padStart(2, '0');
  return `${anio}-${mm}-${dd}`;
}

export function descuentoPorVelocidadKmh(velocidadKmh) {
  const vel = Number(velocidadKmh);
  if (!Number.isFinite(vel) || vel <= 0) return 4;
  if (vel >= 100) return 10;
  if (vel >= 95) return 7;
  if (vel >= 88) return 4;
  return 2;
}

export function empatarOperadorPorNombre(nombreSamsara, catalogoOperadores) {
  const tokensSamsara = new Set(normalizarTexto(nombreSamsara).split(' ').filter(Boolean));
  if (tokensSamsara.size === 0) return null;

  let mejorId = null;
  let mejorPuntaje = 0;

  for (const [id, info] of Object.entries(catalogoOperadores || {})) {
    const tokensCat = normalizarTexto(info.nombre).split(' ').filter(Boolean);
    if (tokensCat.length === 0) continue;

    let coincidencias = 0;
    for (const t of tokensCat) {
      if (tokensSamsara.has(t)) coincidencias++;
    }
    const puntaje = coincidencias / Math.max(tokensCat.length, tokensSamsara.size);
    if (puntaje > mejorPuntaje) {
      mejorPuntaje = puntaje;
      mejorId = id;
    }
  }

  return mejorPuntaje >= 0.75 ? mejorId : null;
}

export function parsearCsvSamsara(csvTexto, catalogoOperadores = {}, opciones = {}) {
  const { detalleNoAplicables = false } = opciones || {};
  const noAplicables = [];
  const lineas = String(csvTexto || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');

  let idxHeader = -1;
  let cols = [];
  for (let i = 0; i < lineas.length; i++) {
    const campos = dividirLineaCsv(lineas[i]).map((c) => normalizarTexto(c));
    if (campos.includes('UNIDAD') && campos.includes('OPERADOR') && campos.includes('TIPO DE ALERTA')) {
      idxHeader = i;
      cols = campos;
      break;
    }
  }

  if (idxHeader === -1) {
    throw new Error('No se encontró el encabezado esperado (Unidad, Operador, Tipo de alerta) en el CSV de Alertas Samsara.');
  }

  const iUnidad = cols.indexOf('UNIDAD');
  const iFecha = cols.indexOf('FECHA Y HORA');
  const iOperador = cols.indexOf('OPERADOR');
  const iAlerta = cols.indexOf('TIPO DE ALERTA');
  const iRevision = cols.indexOf('REVISION');

  const eventosAplicables = [];
  const sinEmpatar = [];
  let totalEventos = 0;
  let noAplican = 0;
  let sinRevisar = 0;

  for (let i = idxHeader + 1; i < lineas.length; i++) {
    const c = dividirLineaCsv(lineas[i]);
    const operador = (c[iOperador] || '').trim();
    const alerta = (c[iAlerta] || '').trim();
    if (!operador || !alerta) continue;

    totalEventos++;
    const revisionNorm = normalizarTexto(c[iRevision] || '');
    if (revisionNorm === 'NO APLICA') {
      noAplican++;
      if (detalleNoAplicables) noAplicables.push({ fechaHora: (c[iFecha] || '').trim(), aplica: false });
      continue;
    }
    if (revisionNorm !== 'APLICA') {
      sinRevisar++;
      if (detalleNoAplicables) noAplicables.push({ fechaHora: (c[iFecha] || '').trim(), aplica: false });
      continue;
    }

    const noEmpleado = empatarOperadorPorNombre(operador, catalogoOperadores);
    const alertaNorm = normalizarTexto(alerta);
    const descuento = PENALIZACION_ALERTAS_SAMSARA[alertaNorm] ?? 6;

    eventosAplicables.push({
      noEmpleado,
      nombreSamsara: operador,
      unidad: (c[iUnidad] || '').trim(),
      fechaHora: (c[iFecha] || '').trim(),
      tipoAlerta: alerta,
      descuento
    });
    if (!noEmpleado) sinEmpatar.push(operador);
  }

  return {
    totalEventos,
    aplican: eventosAplicables.length,
    noAplican,
    sinRevisar,
    eventosAplicables,
    ...(detalleNoAplicables ? { noAplicables } : {}),
    sinEmpatar: [...new Set(sinEmpatar)]
  };
}

export function parsearCsvVelocidadSamsara(csvTexto, catalogoOperadores = {}, opciones = {}) {
  const { fechaInicio = null, fechaFin = null, numeroSemana = null, incluirSinNombre = false } = opciones || {};
  const lineas = String(csvTexto || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');

  if (lineas.length === 0) {
    return { totalRegistros: 0, filtradosFueraDeRango: 0, sinNombre: 0, eventosVelocidad: [], sinEmpatar: [] };
  }

  let idxHeader = -1;
  let cols = [];
  for (let i = 0; i < lineas.length; i++) {
    const campos = dividirLineaCsv(lineas[i]).map((c) => normalizarTexto(c));
    const tieneOperador = campos.some((c) =>
      ['NOMBRE OPERADOR', 'NOMBRE DEL CONDUCTOR', 'CONDUCTOR', 'DRIVER', 'DRIVER NAME', 'OPERADOR'].includes(c)
    );
    if (tieneOperador) {
      idxHeader = i;
      cols = campos;
      break;
    }
  }

  if (idxHeader === -1) {
    throw new Error('No se encontró columna de Nombre Operador / Conductor en el CSV de Exceso de Velocidad.');
  }

  let iNombre = cols.findIndex((c) => ['NOMBRE OPERADOR', 'NOMBRE DEL CONDUCTOR', 'CONDUCTOR', 'DRIVER', 'DRIVER NAME'].includes(c));
  if (iNombre === -1) iNombre = cols.indexOf('OPERADOR');

  const iFecha = cols.findIndex((c) => ['FECHA DEL EVENTO', 'FECHA', 'DATE'].includes(c));
  const iSemana = cols.indexOf('SEMANA');
  const iEconomico = cols.findIndex((c) => ['ECONOMICO', 'UNIDAD', 'VEHICLE'].includes(c));
  const iVelocidad = cols.findIndex((c) => ['VELOCIDAD', 'VELOCIDAD MAXIMA', 'MAX SPEED'].includes(c));
  const iSeveridad = cols.findIndex((c) => ['SEVERIDAD', 'SEVERITY', 'GRAVEDAD', 'NIVEL'].includes(c));
  const iCantidad = cols.findIndex((c) => ['EVENTOS', 'CANTIDAD', 'EXCESOS', 'TOTAL EVENTOS', 'SPEEDING EVENTS'].includes(c));
  const iRevision = cols.findIndex((c) => ['REVISION', 'ESTADO', 'STATUS'].includes(c));

  const eventosVelocidad = [];
  const sinEmpatar = [];
  let filtradosFueraDeRango = 0;
  let sinNombre = 0;

  for (let i = idxHeader + 1; i < lineas.length; i++) {
    const c = dividirLineaCsv(lineas[i]);
    if (iRevision !== -1 && normalizarTexto(c[iRevision] || '') === 'NO APLICA') continue;

    if (numeroSemana !== null && numeroSemana !== undefined && iSemana !== -1) {
      const semFila = Number(c[iSemana]);
      if (semFila !== Number(numeroSemana)) {
        filtradosFueraDeRango++;
        continue;
      }
    } else if ((fechaInicio || fechaFin) && iFecha !== -1) {
      const fechaISO = parsearFechaEventoMDY(c[iFecha]);
      if (!fechaISO) continue;
      if ((fechaInicio && fechaISO < fechaInicio) || (fechaFin && fechaISO > fechaFin)) {
        filtradosFueraDeRango++;
        continue;
      }
    }

    const operador = (c[iNombre] || '').trim();
    if (!operador || normalizarTexto(operador) === 'SIN CONDUCTOR' || normalizarTexto(operador) === 'UNASSIGNED') {
      sinNombre++;
      if (!incluirSinNombre) continue;
    }

    const velNum = iVelocidad !== -1 ? Number(String(c[iVelocidad]).replace(/[^\d.]/g, '')) : 0;
    const severidadRaw = iSeveridad !== -1 ? normalizarTexto(c[iSeveridad] || '') : '';
    const cantidad = iCantidad !== -1 ? Math.max(1, Number(String(c[iCantidad]).replace(/[^\d.]/g, '')) || 1) : 1;

    const descuentoUnitario = severidadRaw && PENALIZACION_VELOCIDAD_SEVERIDAD[severidadRaw]
      ? PENALIZACION_VELOCIDAD_SEVERIDAD[severidadRaw]
      : descuentoPorVelocidadKmh(velNum);

    const noEmpleado = operador ? empatarOperadorPorNombre(operador, catalogoOperadores) : null;

    eventosVelocidad.push({
      noEmpleado,
      nombreSamsara: operador,
      unidad: iEconomico !== -1 ? (c[iEconomico] || '').trim() : '',
      fecha: iFecha !== -1 ? (c[iFecha] || '').trim() : '',
      semana: iSemana !== -1 ? Number(c[iSemana]) || null : null,
      velocidadMax: velNum || '',
      cantidad,
      descuento: cantidad * descuentoUnitario
    });
    if (!noEmpleado && operador) sinEmpatar.push(operador);
  }

  return {
    totalRegistros: eventosVelocidad.length,
    filtradosFueraDeRango,
    sinNombre,
    eventosVelocidad,
    sinEmpatar: [...new Set(sinEmpatar)]
  };
}

export function desempatarOperadores(a, b) {
  const segA = Math.round(((a.rubros?.velocidad ?? 0) + (a.rubros?.samsara ?? 0)) * 100) / 100;
  const segB = Math.round(((b.rubros?.velocidad ?? 0) + (b.rubros?.samsara ?? 0)) * 100) / 100;
  if (segB !== segA) return segB - segA;

  const docsA = (a.metricas?.bitacoras ?? 0) + (a.metricas?.checklists ?? 0);
  const docsB = (b.metricas?.bitacoras ?? 0) + (b.metricas?.checklists ?? 0);
  if (docsB !== docsA) return docsB - docsA;

  const incA = (a.metricas?.alertasAplican ?? 0) + (a.metricas?.excesosVelocidad ?? 0);
  const incB = (b.metricas?.alertasAplican ?? 0) + (b.metricas?.excesosVelocidad ?? 0);
  if (incA !== incB) return incA - incB;

  return String(a.nombre || '').localeCompare(String(b.nombre || ''));
}

// Solo informativo: los rubros externos no modifican `total` hasta la Fase 2.
function rubrosExternosOperador(rubrosExternos, noEmpleado) {
  if (!rubrosExternos || typeof rubrosExternos !== 'object') return {};
  const valores = {};
  for (const rubro of RUBROS_EXTERNOS_FUTUROS) {
    const valor = rubrosExternos[rubro]?.[noEmpleado];
    if (valor !== undefined && valor !== null) valores[rubro] = valor;
  }
  return Object.keys(valores).length ? { rubrosExternos: valores } : {};
}

export function calcularRankingSemanal({
  catalogoOperadores = {},
  esquemasPorEmpleado = {},
  eventosAplicables = [],
  eventosVelocidad = [],
  checklistsPorEmpleado = {},
  bitacorasPorEmpleado = {},
  excluidos = {},
  pesos = PESOS_INICIALES,
  velocidadCargada = true,
  samsaraCargada = true,
  rubrosExternos = null
}) {
  const pesoSamsara = Number(pesos.samsara ?? PESOS_INICIALES.samsara);
  const pesoVelocidad = Number(pesos.velocidad ?? PESOS_INICIALES.velocidad);
  const pesoBitacoras = Number(pesos.bitacoras ?? PESOS_INICIALES.bitacoras);
  const pesoChecklists = Number(pesos.checklists ?? PESOS_INICIALES.checklists);

  const rubrosPendientes = [];
  if (!samsaraCargada) rubrosPendientes.push('samsara');
  if (!velocidadCargada) rubrosPendientes.push('velocidad');
  const esCorteParcial = rubrosPendientes.length > 0;
  const pesoActivo = (samsaraCargada ? pesoSamsara : 0)
    + (velocidadCargada ? pesoVelocidad : 0)
    + pesoBitacoras
    + pesoChecklists;

  const descuentoAlertas = {};
  const conteoAlertas = {};
  if (samsaraCargada) {
    for (const ev of eventosAplicables) {
      if (!ev.noEmpleado) continue;
      descuentoAlertas[ev.noEmpleado] = (descuentoAlertas[ev.noEmpleado] || 0) + ev.descuento;
      conteoAlertas[ev.noEmpleado] = (conteoAlertas[ev.noEmpleado] || 0) + 1;
    }
  }

  const descuentoVelocidad = {};
  const conteoVelocidad = {};
  if (velocidadCargada) {
    for (const ev of eventosVelocidad) {
      if (!ev.noEmpleado) continue;
      descuentoVelocidad[ev.noEmpleado] = (descuentoVelocidad[ev.noEmpleado] || 0) + ev.descuento;
      conteoVelocidad[ev.noEmpleado] = (conteoVelocidad[ev.noEmpleado] || 0) + (ev.cantidad || 1);
    }
  }

  const evaluados = { full: [], sencillo: [] };

  for (const [noEmpleado, info] of Object.entries(catalogoOperadores)) {
    if (excluidos[noEmpleado]) continue;

    const esquemaId = esquemasPorEmpleado[noEmpleado] || 'full_48h';
    if (esquemaId === 'excluido') continue;
    const esquema = ESQUEMAS_OPERATIVOS[esquemaId] || ESQUEMAS_OPERATIVOS.full_48h;

    const checklists = Number(checklistsPorEmpleado[noEmpleado] || 0);
    const bitacoras = Number(bitacorasPorEmpleado[noEmpleado] || 0);

    const ptsSamsara = samsaraCargada
      ? Math.max(0, pesoSamsara - (descuentoAlertas[noEmpleado] || 0))
      : null;
    const ptsVelocidad = velocidadCargada
      ? Math.max(0, pesoVelocidad - (descuentoVelocidad[noEmpleado] || 0))
      : null;

    const metaChecklistsSemana = Math.max(1, Number(esquema.metaChecklistsSemana) || 1);
    const ratioChecklists = Math.min(1, Math.max(0, checklists) / metaChecklistsSemana);
    const ptsChecklists = Math.round(ratioChecklists * pesoChecklists * 10) / 10;

    const metaBitacorasSemana = Math.max(1, Number(esquema.metaBitacorasSemana) || 1);
    const ratioBitacoras = Math.min(1, Math.max(0, bitacoras) / metaBitacorasSemana);
    const ptsBitacoras = Math.round(ratioBitacoras * pesoBitacoras * 10) / 10;

    const puntosObtenidosActivos = (ptsSamsara ?? 0) + (ptsVelocidad ?? 0) + ptsChecklists + ptsBitacoras;
    const total = esCorteParcial
      ? (pesoActivo > 0 ? Number(((puntosObtenidosActivos / pesoActivo) * 100).toFixed(1)) : 0)
      : Math.round(puntosObtenidosActivos * 10) / 10;

    evaluados[esquema.categoria].push({
      noEmpleado,
      nombre: info.nombre,
      esquema: esquema.id,
      esquemaId: esquema.id,
      esquemaEtiqueta: esquema.etiqueta,
      metaChecklists: esquema.metaChecklistsSemana,
      metaBitacoras: esquema.metaBitacorasSemana,
      total,
      rubros: {
        samsara: ptsSamsara,
        velocidad: ptsVelocidad,
        bitacoras: ptsBitacoras,
        checklists: ptsChecklists
      },
      ...(rubrosExternosOperador(rubrosExternos, noEmpleado)),
      metricas: {
        alertasAplican: conteoAlertas[noEmpleado] || 0,
        excesosVelocidad: conteoVelocidad[noEmpleado] || 0,
        checklists,
        metaChecklists: esquema.metaChecklistsSemana,
        bitacoras,
        metaBitacoras: esquema.metaBitacorasSemana
      }
    });
  }

  const construirSegmento = (lista) => {
    lista.sort((a, b) => b.total - a.total || desempatarOperadores(a, b));
    const conPosicion = lista.map((item, idx) => ({ ...item, posicion: idx + 1 }));
    const totalOperadores = conPosicion.length;
    const topLimit = totalOperadores <= 8 ? 3 : 5;
    const topLista = conPosicion.slice(0, topLimit);
    const ultimos3 = totalOperadores > topLimit
      ? conPosicion.slice(Math.max(topLimit, totalOperadores - 3))
      : [];
    return {
      totalOperadores,
      topLimit,
      top5: topLista,
      ultimos3,
      posiciones: conPosicion
    };
  };

  return {
    pesos,
    esCorteParcial,
    pesoActivo,
    rubrosPendientes,
    full: construirSegmento(evaluados.full),
    sencillo: construirSegmento(evaluados.sencillo)
  };
}

/**
 * Subsegmento de un ranking publicado (full/sencillo) para una categoría real: full_48h | full_24h | sencillo_24h.
 * Reutiliza `posiciones` ya ordenadas y recalcula posición/top/últimos sin lecturas extra.
 */
export function filtrarSegmentoPorEsquema(segmento = {}, esquemaId = 'full_48h') {
  const lista = (segmento.posiciones || [])
    .filter((op) => (op.esquemaId || op.esquema || 'full_48h') === esquemaId)
    .map((op, idx) => ({ ...op, posicion: idx + 1 }));
  const totalOperadores = lista.length;
  const topLimit = totalOperadores <= 8 ? 3 : 5;
  return {
    totalOperadores,
    topLimit,
    top5: lista.slice(0, topLimit),
    ultimos3: totalOperadores > topLimit ? lista.slice(Math.max(topLimit, totalOperadores - 3)) : [],
    posiciones: lista
  };
}

/**
 * Reordena un segmento publicado por un filtro de evento específico sin lecturas extra.
 * filtro: 'general' | 'velocidad' | 'samsara' | 'bitacoras' | 'checklists'
 */
export function filtrarSegmentoPorEvento(segmento = {}, filtro = 'general', { rubrosPendientes = [] } = {}) {
  const posicionesBase = Array.isArray(segmento.posiciones) ? [...segmento.posiciones] : [];
  const pendientes = Array.isArray(rubrosPendientes) ? rubrosPendientes : [];
  const rubroEsNull = posicionesBase.length > 0
    && (filtro === 'velocidad' || filtro === 'samsara')
    && posicionesBase.every((item) => item.rubros?.[filtro] === null);
  const esPendiente = filtro !== 'general' && (pendientes.includes(filtro) || rubroEsNull);

  if (esPendiente) {
    const totalOperadores = segmento.totalOperadores || posicionesBase.length;
    const topLimit = segmento.topLimit || (totalOperadores <= 8 ? 3 : 5);
    return {
      totalOperadores,
      topLimit,
      top5: [],
      ultimos3: [],
      posiciones: [],
      pendiente: true,
      rubroPendiente: filtro
    };
  }

  if (posicionesBase.length === 0) {
    return {
      totalOperadores: segmento.totalOperadores || 0,
      topLimit: segmento.topLimit || 3,
      top5: segmento.top5 || [],
      ultimos3: segmento.ultimos3 || [],
      posiciones: [],
      pendiente: false
    };
  }

  const filtrosRubro = new Set(['velocidad', 'samsara', 'bitacoras', 'checklists']);
  if (filtro !== 'general' && !filtrosRubro.has(filtro)) {
    return {
      totalOperadores: segmento.totalOperadores || posicionesBase.length,
      topLimit: segmento.topLimit || (posicionesBase.length <= 8 ? 3 : 5),
      top5: segmento.top5 || [],
      ultimos3: segmento.ultimos3 || [],
      posiciones: posicionesBase,
      pendiente: false
    };
  }

  posicionesBase.sort((a, b) => {
    const puntajePrincipal = filtro === 'general'
      ? (b.total ?? 0) - (a.total ?? 0)
      : (b.rubros?.[filtro] ?? 0) - (a.rubros?.[filtro] ?? 0);
    return puntajePrincipal || desempatarOperadores(a, b);
  });

  const conPosicion = posicionesBase.map((item, idx) => ({ ...item, posicion: idx + 1 }));
  const totalOperadores = conPosicion.length;
  const topLimit = segmento.topLimit || (totalOperadores <= 8 ? 3 : 5);
  return {
    totalOperadores,
    topLimit,
    top5: conPosicion.slice(0, topLimit),
    ultimos3: totalOperadores > topLimit
      ? conPosicion.slice(Math.max(topLimit, totalOperadores - 3))
      : [],
    posiciones: conPosicion,
    pendiente: false
  };
}
const MESES_ES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

function etiquetaMesClave(clave) {
  const [anio, mes] = String(clave).split('-');
  return `${MESES_ES[Number(mes) - 1] || mes} ${anio}`;
}

function resumenEventosVelocidad(eventos) {
  const semanas = eventos.map((ev) => ev.semana).filter((sem) => Number.isFinite(sem) && sem > 0);
  const resumen = {
    totalEventos: 0,
    criticos: 0,
    velocidadMax: 0,
    eventosIdentificados: 0,
    eventosSinOperador: 0,
    semanaMin: semanas.length ? Math.min(...semanas) : null,
    semanaMax: semanas.length ? Math.max(...semanas) : null
  };
  for (const ev of eventos) {
    const cantidad = ev.cantidad || 1;
    const vel = Number(ev.velocidadMax) || 0;
    resumen.totalEventos += cantidad;
    if (vel >= 100) resumen.criticos += cantidad;
    resumen.velocidadMax = Math.max(resumen.velocidadMax, vel);
    if (ev.noEmpleado) resumen.eventosIdentificados += cantidad;
    else resumen.eventosSinOperador += cantidad;
  }
  return resumen;
}

export const CATEGORIAS_RANKING = Object.freeze(['full_48h', 'full_24h', 'sencillo_24h']);

export function ordenarReincidentesVelocidad(a, b) {
  return (b.totalEventos - a.totalEventos)
    || (b.criticos - a.criticos)
    || (b.penalizacionAcumulada - a.penalizacionAcumulada)
    || (b.velocidadMax - a.velocidadMax)
    || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es-MX');
}

function agruparReincidentes(filas, comparador, esReincidente) {
  const listas = Object.fromEntries(CATEGORIAS_RANKING.map((id) => [id, []]));
  for (const fila of filas) {
    if (!esReincidente(fila)) continue;
    const { categoria, ...resto } = fila;
    listas[categoria].push(resto);
  }
  for (const id of CATEGORIAS_RANKING) {
    listas[id].sort(comparador);
    listas[id] = listas[id].map((fila, idx) => ({ ...fila, posicion: idx + 1 }));
  }
  return listas;
}

function rankingVelocidadPorCorte(eventos, catalogoOperadores, esquemasPorEmpleado) {
  const filas = new Map();
  for (const [noEmpleado, info] of Object.entries(catalogoOperadores || {})) {
    const esquemaId = esquemasPorEmpleado?.[noEmpleado] || 'full_48h';
    if (esquemaId === 'excluido') continue;
    filas.set(String(noEmpleado), {
      noEmpleado: String(noEmpleado),
      nombre: info?.nombre || String(noEmpleado),
      esquemaId,
      categoria: esquemaId in ESQUEMAS_OPERATIVOS ? esquemaId : 'full_48h',
      totalEventos: 0,
      criticos: 0,
      fuertes: 0,
      moderados: 0,
      velocidadMax: 0,
      penalizacionAcumulada: 0
    });
  }

  for (const ev of eventos) {
    const fila = ev.noEmpleado ? filas.get(String(ev.noEmpleado)) : null;
    if (!fila) continue;
    const cantidad = ev.cantidad || 1;
    const vel = Number(ev.velocidadMax) || 0;
    fila.totalEventos += cantidad;
    fila.velocidadMax = Math.max(fila.velocidadMax, vel);
    if (vel >= 100) {
      fila.criticos += cantidad;
      fila.penalizacionAcumulada += 10 * cantidad;
    } else if (vel >= 95) {
      fila.fuertes += cantidad;
      fila.penalizacionAcumulada += 7 * cantidad;
    } else if (vel >= 88) {
      fila.moderados += cantidad;
      fila.penalizacionAcumulada += 4 * cantidad;
    }
  }

  return agruparReincidentes(filas.values(), ordenarReincidentesVelocidad, (fila) => fila.totalEventos > 0);
}

/**
 * Histórico de velocidad (CSV anual Samsara): rankings independientes Anual / 2do semestre / mes a mes.
 * Orden de mejor a peor: menos eventos, menos críticos (>=100), menor penalización, menor velocidad máxima.
 */
export function calcularCorteAnualVelocidad({
  csvTexto,
  catalogoOperadores = {},
  esquemasPorEmpleado = {},
  anio = 2026,
  semanaInicioSegundoSemestre = 23
} = {}) {
  const parseado = parsearCsvVelocidadSamsara(csvTexto, catalogoOperadores, { incluirSinNombre: true });

  let descartadosFechaInvalida = 0;
  const eventos = [];
  for (const ev of parseado.eventosVelocidad) {
    const fechaIso = ev.fecha ? parsearFechaEventoMDY(ev.fecha) : null;
    if (ev.fecha && (!fechaIso || Number(fechaIso.slice(0, 4)) !== Number(anio))) {
      descartadosFechaInvalida++;
      continue;
    }
    eventos.push({ ...ev, mes: fechaIso ? fechaIso.slice(0, 7) : null });
  }

  const construirCorte = (clave, etiqueta, subconjunto) => ({
    clave,
    etiqueta,
    resumen: resumenEventosVelocidad(subconjunto),
    ...rankingVelocidadPorCorte(subconjunto, catalogoOperadores, esquemasPorEmpleado)
  });

  const eventosSemestre = eventos.filter((ev) => ev.semana !== null && ev.semana >= semanaInicioSegundoSemestre);
  const mesesDisponibles = [...new Set(eventos.map((ev) => ev.mes).filter(Boolean))].sort();
  const porMes = {};
  for (const clave of mesesDisponibles) {
    porMes[clave] = construirCorte(clave, etiquetaMesClave(clave), eventos.filter((ev) => ev.mes === clave));
  }

  return {
    anio: Number(anio),
    semanaInicioSegundoSemestre: Number(semanaInicioSegundoSemestre),
    descartadosFechaInvalida,
    sinEmpatar: parseado.sinEmpatar,
    anual: construirCorte('anual', `Año ${anio}`, eventos),
    segundoSemestre: construirCorte('segundoSemestre', `2do Semestre ${anio} (semana ${semanaInicioSegundoSemestre}+)`, eventosSemestre),
    porMes,
    mesesDisponibles
  };
}

const MESES_TEXTO = {
  ENE: 1, ENERO: 1, FEB: 2, FEBRERO: 2, MAR: 3, MARZO: 3, ABR: 4, ABRIL: 4, MAY: 5, MAYO: 5, JUN: 6, JUNIO: 6,
  JUL: 7, JULIO: 7, AGO: 8, AGOSTO: 8, SEP: 9, SEPT: 9, SEPTIEMBRE: 9, SET: 9, OCT: 10, OCTUBRE: 10,
  NOV: 11, NOVIEMBRE: 11, DIC: 12, DICIEMBRE: 12
};

/** Devuelve 'YYYY-MM' desde '4 de nov. de 2026 11:33', '11/04/2026 10:00', '11-04-2026' o '2026-11-04'. */
function mesClaveDeFechaAlerta(texto = '') {
  const t = String(texto).trim();
  let m = t.match(/^(\d{1,2})\s+de\s+([A-Za-zÁÉÍÓÚáéíóú.]+)\s+de\s+(\d{4})/i);
  if (m) {
    const mes = MESES_TEXTO[normalizarTexto(m[2]).replace(/\./g, '')];
    return mes ? `${m[3]}-${String(mes).padStart(2, '0')}` : null;
  }
  m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return Number(m[1]) >= 2000 && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `${m[1]}-${m[2].padStart(2, '0')}` : null;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return Number(m[3]) >= 2000 && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? `${m[3]}-${m[1].padStart(2, '0')}` : null;
  return null;
}

export function ordenarReincidentesAlertas(a, b) {
  return (b.totalAlertas - a.totalAlertas)
    || (b.criticas - a.criticas)
    || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es-MX');
}

function cortesAlertas(eventos, noAplicables, catalogoOperadores, esquemasPorEmpleado) {
  const filas = new Map();
  for (const [noEmpleado, info] of Object.entries(catalogoOperadores || {})) {
    const esquemaId = esquemasPorEmpleado?.[noEmpleado] || 'full_48h';
    if (esquemaId === 'excluido') continue;
    filas.set(String(noEmpleado), {
      noEmpleado: String(noEmpleado),
      nombre: info?.nombre || String(noEmpleado),
      esquemaId,
      categoria: esquemaId in ESQUEMAS_OPERATIVOS ? esquemaId : 'full_48h',
      totalAlertas: 0,
      criticas: 0,
      tipos: {}
    });
  }

  const resumen = {
    totalDisparos: eventos.length + noAplicables.length,
    aplican: eventos.length,
    noAplican: noAplicables.length,
    criticas: 0,
    eventosIdentificados: 0,
    eventosSinOperador: 0
  };
  for (const ev of eventos) {
    const critica = ev.descuento >= 10;
    if (critica) resumen.criticas++;
    const fila = ev.noEmpleado ? filas.get(String(ev.noEmpleado)) : null;
    if (!fila) {
      resumen.eventosSinOperador++;
      continue;
    }
    resumen.eventosIdentificados++;
    fila.totalAlertas++;
    if (critica) fila.criticas++;
    const tipo = ev.tipoAlerta || 'Sin tipo';
    fila.tipos[tipo] = (fila.tipos[tipo] || 0) + 1;
  }

  const conTipos = [...filas.values()].map(({ tipos, ...fila }) => ({
    ...fila,
    tiposPrincipales: Object.entries(tipos)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es-MX'))
      .slice(0, 3)
      .map(([tipo, cantidad]) => ({ tipo, cantidad }))
  }));
  return { resumen, ...agruparReincidentes(conTipos, ordenarReincidentesAlertas, (fila) => fila.totalAlertas > 0) };
}

/**
 * Histórico de Alertas Samsara (cámara). Solo cuentan alertas con revisión "Aplica";
 * cada corte lista únicamente operadores con totalAlertas > 0, de mayor a menor reincidencia.
 */
export function calcularCorteAnualAlertas({
  csvTexto,
  catalogoOperadores = {},
  esquemasPorEmpleado = {},
  anio = 2026,
  mesInicioSegundoSemestre = 6
} = {}) {
  const parseado = parsearCsvSamsara(csvTexto, catalogoOperadores, { detalleNoAplicables: true });

  let descartadosFechaInvalida = 0;
  const aplicables = [];
  for (const ev of parseado.eventosAplicables) {
    const mes = mesClaveDeFechaAlerta(ev.fechaHora);
    if (!mes || Number(mes.slice(0, 4)) !== Number(anio)) {
      descartadosFechaInvalida++;
      continue;
    }
    aplicables.push({ ...ev, mes });
  }
  const noAplicables = parseado.noAplicables
    .map((ev) => ({ ...ev, mes: mesClaveDeFechaAlerta(ev.fechaHora) }))
    .filter((ev) => ev.mes && Number(ev.mes.slice(0, 4)) === Number(anio));

  const construir = (clave, etiqueta, filtro) => ({
    clave,
    etiqueta,
    ...cortesAlertas(aplicables.filter(filtro), noAplicables.filter(filtro), catalogoOperadores, esquemasPorEmpleado)
  });

  const mesesDisponibles = [...new Set(aplicables.map((ev) => ev.mes))].sort();
  const porMes = {};
  for (const clave of mesesDisponibles) {
    porMes[clave] = construir(clave, etiquetaMesClave(clave), (ev) => ev.mes === clave);
  }
  const mesDe = (ev) => Number(ev.mes.slice(5, 7));

  return {
    anio: Number(anio),
    mesInicioSegundoSemestre: Number(mesInicioSegundoSemestre),
    descartadosFechaInvalida,
    sinEmpatar: parseado.sinEmpatar,
    anual: construir('anual', `Año ${anio}`, () => true),
    segundoSemestre: construir('segundoSemestre', `2do Semestre ${anio}`, (ev) => mesDe(ev) >= mesInicioSegundoSemestre),
    porMes,
    mesesDisponibles
  };
}
