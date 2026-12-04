import { ZONA_HORARIA_MX, partesFechaLocal } from './pendientesFallas.js';

export { ZONA_HORARIA_MX };

export const MODOS_PERIODO_DASHBOARD = Object.freeze({
  MES_ACTUAL: 'mes_actual',
  ULTIMOS_30_DIAS: 'ultimos_30_dias',
  HISTORICO: 'historico',
  MES_ESPECIFICO: 'mes_especifico'
});

export const ESTATUS_OT_CERRADA_DASHBOARD = new Set(['TERMINADA', 'CERRADA']);

export const MESES_ES = Object.freeze([
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
]);

const DIA_MS = 24 * 60 * 60 * 1000;

function pad2(valor) {
  return String(valor).padStart(2, '0');
}

function esFechaCalendarioValida(anio, mes, dia) {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return false;
  if (anio < 1970 || anio > 9999 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const check = new Date(Date.UTC(anio, mes - 1, dia));
  return check.getUTCFullYear() === anio
    && check.getUTCMonth() + 1 === mes
    && check.getUTCDate() === dia;
}

function construirPartes(anio, mes, dia) {
  const anioStr = String(anio).padStart(4, '0');
  const mesStr = pad2(mes);
  const diaStr = pad2(dia);
  return {
    anio,
    mes,
    dia,
    clave: `${anioStr}-${mesStr}-${diaStr}`,
    claveMes: `${anioStr}-${mesStr}`
  };
}

/**
 * Extrae la fecha calendario (YYYY-MM-DD) en zona horaria de México (America/Mexico_City).
 * Las fechas puras sin hora ("YYYY-MM-DD" o "DD/MM/YYYY") se preservan sin desplazar por UTC.
 */
export function partesFechaDashboard(valor, timeZone = ZONA_HORARIA_MX) {
  if (valor === null || valor === undefined || valor === '') return null;

  if (typeof valor === 'string') {
    const texto = valor.trim();
    if (!texto) return null;

    const matchIso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
    if (matchIso) {
      const anio = Number(matchIso[1]);
      const mes = Number(matchIso[2]);
      const dia = Number(matchIso[3]);
      return esFechaCalendarioValida(anio, mes, dia) ? construirPartes(anio, mes, dia) : null;
    }

    const matchDMY = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(texto);
    if (matchDMY) {
      const dia = Number(matchDMY[1]);
      const mes = Number(matchDMY[2]);
      const anio = Number(matchDMY[3]);
      return esFechaCalendarioValida(anio, mes, dia) ? construirPartes(anio, mes, dia) : null;
    }
  }

  const partes = partesFechaLocal(valor, timeZone);
  if (!partes) return null;
  return construirPartes(partes.anio, partes.mes, partes.dia);
}

export function claveDiaLocalMX(valor, timeZone = ZONA_HORARIA_MX) {
  return partesFechaDashboard(valor, timeZone)?.clave || '';
}

export function claveMesLocalMX(valor, timeZone = ZONA_HORARIA_MX) {
  return partesFechaDashboard(valor, timeZone)?.claveMes || '';
}

export function obtenerMesActualMX(ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  return claveMesLocalMX(ahora, timeZone);
}

export function obtenerHoyLocalMX(ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  return claveDiaLocalMX(ahora, timeZone);
}

export function validarClaveMes(valor) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(valor || '').trim());
  if (!match) return null;
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  if (anio < 1970 || anio > 9999 || mes < 1 || mes > 12) return null;
  return { anio, mes, claveMes: `${match[1]}-${match[2]}` };
}

export function diasEnMes(anio, mes) {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) return 30;
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

export function etiquetaMesMX(claveMes) {
  const parsed = validarClaveMes(claveMes);
  if (!parsed) return String(claveMes || '');
  return `${MESES_ES[parsed.mes - 1]} ${parsed.anio}`;
}

export function formatearClaveFechaDMY(claveFecha) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(claveFecha || '').trim());
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function sumarDiasClaveFecha(claveFecha, deltaDias) {
  const partes = partesFechaDashboard(claveFecha);
  if (!partes || !Number.isFinite(deltaDias)) return '';
  const ms = Date.UTC(partes.anio, partes.mes - 1, partes.dia) + Math.trunc(deltaDias) * DIA_MS;
  const d = new Date(ms);
  return construirPartes(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()).clave;
}

export function resolverRangoPeriodo(config = {}, ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  const hoy = partesFechaDashboard(ahora, timeZone) || partesFechaDashboard(Date.now(), timeZone);
  const modoRaw = String(config?.modo || MODOS_PERIODO_DASHBOARD.MES_ACTUAL).trim();

  if (modoRaw === MODOS_PERIODO_DASHBOARD.HISTORICO) {
    return {
      modo: MODOS_PERIODO_DASHBOARD.HISTORICO,
      mesClave: '',
      inicioClave: '',
      finClave: '',
      esMensual: false,
      etiqueta: 'Histórico completo',
      etiquetaCorta: 'Histórico completo',
      rangoTexto: 'Todos los registros cargados',
      hoyClave: hoy.clave,
      mesActualClave: hoy.claveMes,
      timeZone
    };
  }

  if (modoRaw === MODOS_PERIODO_DASHBOARD.ULTIMOS_30_DIAS) {
    const inicioClave = sumarDiasClaveFecha(hoy.clave, -29);
    const finClave = hoy.clave;
    return {
      modo: MODOS_PERIODO_DASHBOARD.ULTIMOS_30_DIAS,
      mesClave: '',
      inicioClave,
      finClave,
      esMensual: false,
      etiqueta: 'Últimos 30 días',
      etiquetaCorta: 'Últimos 30 días',
      rangoTexto: `${formatearClaveFechaDMY(inicioClave)} al ${formatearClaveFechaDMY(finClave)}`,
      hoyClave: hoy.clave,
      mesActualClave: hoy.claveMes,
      timeZone
    };
  }

  const esEspecifico = modoRaw === MODOS_PERIODO_DASHBOARD.MES_ESPECIFICO;
  const mesObjetivo = (esEspecifico && validarClaveMes(config?.mes)) || validarClaveMes(hoy.claveMes);
  const ultimoDia = diasEnMes(mesObjetivo.anio, mesObjetivo.mes);
  const inicioClave = `${mesObjetivo.claveMes}-01`;
  const finClave = `${mesObjetivo.claveMes}-${pad2(ultimoDia)}`;
  const nombreMes = etiquetaMesMX(mesObjetivo.claveMes);

  return {
    modo: esEspecifico ? MODOS_PERIODO_DASHBOARD.MES_ESPECIFICO : MODOS_PERIODO_DASHBOARD.MES_ACTUAL,
    mesClave: mesObjetivo.claveMes,
    inicioClave,
    finClave,
    esMensual: true,
    etiqueta: esEspecifico ? nombreMes : `Mes actual (${nombreMes})`,
    etiquetaCorta: nombreMes,
    rangoTexto: `${formatearClaveFechaDMY(inicioClave)} al ${formatearClaveFechaDMY(finClave)}`,
    hoyClave: hoy.clave,
    mesActualClave: hoy.claveMes,
    timeZone
  };
}

export function diasVentanaRequeridosParaPeriodo(rango, ahora = Date.now(), timeZone = ZONA_HORARIA_MX) {
  if (!rango?.inicioClave) return 0;
  const inicio = partesFechaDashboard(rango.inicioClave, timeZone);
  const hoy = partesFechaDashboard(ahora, timeZone);
  if (!inicio || !hoy) return 0;
  const msInicio = Date.UTC(inicio.anio, inicio.mes - 1, inicio.dia);
  const msHoy = Date.UTC(hoy.anio, hoy.mes - 1, hoy.dia);
  return Math.max(0, Math.ceil((msHoy - msInicio) / DIA_MS) + 2);
}

export function estaEnRangoPeriodo(valorFecha, rango, timeZone = ZONA_HORARIA_MX) {
  if (!rango || (!rango.inicioClave && !rango.finClave)) return true;
  const clave = claveDiaLocalMX(valorFecha, timeZone);
  if (!clave) return false;
  if (rango.inicioClave && clave < rango.inicioClave) return false;
  if (rango.finClave && clave > rango.finClave) return false;
  return true;
}

export function esAnteriorAlInicioDelMes(valorFecha, rango, timeZone = ZONA_HORARIA_MX) {
  if (!rango?.esMensual || !rango?.inicioClave) return false;
  const clave = claveDiaLocalMX(valorFecha, timeZone);
  return Boolean(clave && clave < rango.inicioClave);
}

export function normalizarEstatusOT(estatus) {
  return String(estatus || 'NUEVA')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim() || 'NUEVA';
}

export function esOrdenAbiertaDashboard(orden) {
  return !ESTATUS_OT_CERRADA_DASHBOARD.has(normalizarEstatusOT(orden?.estatus));
}

export function fechaEfectivaCierreOT(orden) {
  return orden?.cerrada_at || orden?.fecha_realizacion || orden?.updated_at || orden?.fecha_apertura || '';
}

export function filtrarChecklistsPorPeriodo(checklists, rango, timeZone = ZONA_HORARIA_MX) {
  return (checklists || []).filter((reporte) =>
    estaEnRangoPeriodo(reporte?.createdAt ?? reporte?.created_at, rango, timeZone)
  );
}

export function filtrarOrdenesPorPeriodo(ordenes, rango, timeZone = ZONA_HORARIA_MX) {
  const lista = Array.isArray(ordenes) ? ordenes : [];
  const creadasEnPeriodo = lista.filter((orden) =>
    estaEnRangoPeriodo(orden?.fecha_apertura, rango, timeZone)
  );
  const abiertasEnPeriodo = creadasEnPeriodo.filter(esOrdenAbiertaDashboard);
  const cerradasEnPeriodo = lista.filter((orden) =>
    !esOrdenAbiertaDashboard(orden) && estaEnRangoPeriodo(fechaEfectivaCierreOT(orden), rango, timeZone)
  );
  const abiertasTotales = lista.filter(esOrdenAbiertaDashboard);

  const idsVistos = new Set();
  const todasEnPeriodo = [];
  for (const orden of [...creadasEnPeriodo, ...cerradasEnPeriodo]) {
    const id = String(orden?.id ?? '');
    if (id && idsVistos.has(id)) continue;
    if (id) idsVistos.add(id);
    todasEnPeriodo.push(orden);
  }

  return {
    creadasEnPeriodo,
    abiertasEnPeriodo,
    cerradasEnPeriodo,
    abiertasTotales,
    todasEnPeriodo
  };
}

/**
 * Calcula la Deuda Técnica / Arrastre de Meses Anteriores respecto al inicio del mes seleccionado.
 * - Fallas SIN OT abiertas: fallas físicas pendientes cuya incidencia más antigua fue reportada antes de inicioClave.
 * - OTs abiertas: órdenes en estatus abierto (NUEVA / ASIGNADA / EN PROCESO / PENDIENTE REFACCION)
 *   con fecha_apertura anterior a inicioClave.
 */
export function calcularDeudaTecnicaMesesAnteriores({
  fallasSinOtPendientes = [],
  ordenes = [],
  rango,
  obtenerClaveFalla,
  timeZone = ZONA_HORARIA_MX
} = {}) {
  if (!rango?.esMensual || !rango?.inicioClave) {
    return {
      aplica: false,
      inicioMesClave: '',
      etiquetaMes: '',
      fallasSinOt: 0,
      incidenciasSinOt: 0,
      unidadesConFallasSinOt: 0,
      otAbiertas: 0,
      unidadesConOtAbiertas: 0,
      ordenesAbiertas: [],
      porEstatusOt: {}
    };
  }

  const gruposFallas = new Map();
  let incidenciasSinOt = 0;

  (fallasSinOtPendientes || []).forEach((entrada, indice) => {
    const reporte = entrada?.reporte || entrada;
    const falla = entrada?.falla || entrada;
    const fechaRaw = reporte?.createdAt ?? reporte?.created_at ?? entrada?.createdAt ?? '';
    const claveDia = claveDiaLocalMX(fechaRaw, timeZone);
    if (!claveDia) return;

    const claveGrupo = typeof obtenerClaveFalla === 'function'
      ? obtenerClaveFalla(entrada)
      : (entrada?.claveFalla || falla?.firma || `${falla?.unidad || ''}|${falla?.componenteKey || ''}|${falla?.sistema || ''}|${falla?.itemReportado || falla?.item || indice}`);

    const unidad = String(falla?.unidad || reporte?.unitId || '').trim().toUpperCase();
    let grupo = gruposFallas.get(claveGrupo);
    if (!grupo) {
      grupo = {
        clave: claveGrupo,
        unidad,
        fechaMasAntigua: claveDia,
        incidenciasPrevias: 0
      };
      gruposFallas.set(claveGrupo, grupo);
    }
    if (claveDia < grupo.fechaMasAntigua) {
      grupo.fechaMasAntigua = claveDia;
    }
    if (!grupo.unidad && unidad) {
      grupo.unidad = unidad;
    }
    if (claveDia < rango.inicioClave) {
      grupo.incidenciasPrevias += 1;
      incidenciasSinOt += 1;
    }
  });

  const fallasDeArrastre = [...gruposFallas.values()].filter(
    (grupo) => grupo.fechaMasAntigua < rango.inicioClave
  );
  const unidadesFallas = new Set(
    fallasDeArrastre.map((grupo) => grupo.unidad).filter((u) => u && u !== 'S/N')
  );

  const ordenesAbiertas = (ordenes || []).filter((orden) =>
    esOrdenAbiertaDashboard(orden) && esAnteriorAlInicioDelMes(orden?.fecha_apertura, rango, timeZone)
  );
  const unidadesOt = new Set(
    ordenesAbiertas.map((orden) => String(orden?.unidad || '').trim().toUpperCase()).filter((u) => u && u !== 'S/N')
  );
  const porEstatusOt = {};
  ordenesAbiertas.forEach((orden) => {
    const est = normalizarEstatusOT(orden?.estatus);
    porEstatusOt[est] = (porEstatusOt[est] || 0) + 1;
  });

  return {
    aplica: true,
    inicioMesClave: rango.inicioClave,
    etiquetaMes: rango.etiquetaCorta,
    fallasSinOt: fallasDeArrastre.length,
    incidenciasSinOt,
    unidadesConFallasSinOt: unidadesFallas.size,
    otAbiertas: ordenesAbiertas.length,
    unidadesConOtAbiertas: unidadesOt.size,
    ordenesAbiertas,
    porEstatusOt
  };
}

export function generarOpcionesMeses({
  ahora = Date.now(),
  mesesMinimos = 12,
  fechasExtras = [],
  timeZone = ZONA_HORARIA_MX
} = {}) {
  const mesActual = validarClaveMes(obtenerMesActualMX(ahora, timeZone));
  if (!mesActual) return [];

  const conjunto = new Set();
  const total = Math.max(1, Number(mesesMinimos) || 12);
  let anio = mesActual.anio;
  let mes = mesActual.mes;
  for (let i = 0; i < total; i += 1) {
    conjunto.add(`${String(anio).padStart(4, '0')}-${pad2(mes)}`);
    mes -= 1;
    if (mes < 1) {
      mes = 12;
      anio -= 1;
    }
  }

  (fechasExtras || []).forEach((valor) => {
    const claveMes = validarClaveMes(valor)?.claveMes || claveMesLocalMX(valor, timeZone);
    if (claveMes && claveMes <= mesActual.claveMes) {
      conjunto.add(claveMes);
    }
  });

  return [...conjunto]
    .sort((a, b) => b.localeCompare(a))
    .map((claveMes) => ({
      value: claveMes,
      label: `${etiquetaMesMX(claveMes)} (${claveMes})`
    }));
}
