export const RESULTADO_PENDIENTE = 'PENDIENTE';
export const RESULTADO_APTO = 'APTO (APROBADO)';
export const RESULTADO_NO_APTO = 'NO APTO';
export const RESULTADO_FALLA_CRITICA = 'NO APTO (FALLA CRÍTICA)';

export const RESULTADOS_DESCARGA_VALIDOS = Object.freeze([
  RESULTADO_PENDIENTE,
  RESULTADO_APTO,
  RESULTADO_NO_APTO,
  RESULTADO_FALLA_CRITICA
]);

export const UMBRAL_APROBACION_DESCARGA = 80;
export const UMBRAL_REEVALUACION_DESCARGA = 85;
export const MAX_FIRMA_DESCARGA_CHARS = 150000;

export const CONFIGURACIONES_DESCARGA = Object.freeze(['Full', 'Sencillo']);
export const CONDICIONES_SELLOS = Object.freeze(['Íntegros', 'Dañados / Rotos', 'Sin sello']);
export const CONDICIONES_LIMPIEZA = Object.freeze(['Limpia', 'Residuos leves', 'Contaminada / Sucia']);
export const CONDICIONES_HUMEDAD = Object.freeze(['Seca', 'Humedad leve', 'Húmeda / Filtración']);

export const SECCIONES_DESCARGA = Object.freeze([
  Object.freeze({
    id: 's1',
    titulo: '1. Llegada y Posicionamiento',
    items: Object.freeze([
      Object.freeze({
        id: 's1_1',
        desc: 'Confirma con encargado el silo correcto (Evita mezcla)',
        pts: 5,
        critico: true,
        permiteNA: false,
        version: 'v1'
      }),
      Object.freeze({
        id: 's1_2',
        desc: 'Alineación correcta del tubo sin forzarse',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's1_3',
        desc: 'Verifica tapa del silo abierta y limpia',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's1_4',
        desc: 'Verifica área despejada y sin personal cerca del radio de descarga',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's1_5',
        desc: 'Verifica terreno firme y nivelación de la unidad antes de operar',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v2'
      }),
      Object.freeze({
        id: 's1_6',
        desc: 'Aplica freno de estacionamiento (tractor y remolques) antes de operar',
        pts: 5,
        critico: true,
        permiteNA: false,
        version: 'v2'
      }),
      Object.freeze({
        id: 's1_7',
        desc: 'Verifica despeje de cables aéreos / alta tensión antes de levantar pluma/bazuka',
        pts: 5,
        critico: true,
        permiteNA: false,
        version: 'v2'
      })
    ])
  }),
  Object.freeze({
    id: 's2',
    titulo: '2. Preparación Mecánica y EPP',
    items: Object.freeze([
      Object.freeze({
        id: 's2_1',
        desc: 'Uso de EPP requerido en granja (botas de seguridad, chaleco y protección aplicable)',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's2_2',
        desc: 'Revisión de mangueras hidráulicas antes de conectar',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's2_3',
        desc: 'Conexión suave de Toma de Fuerza (PTO)',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's2_4',
        desc: 'Ajuste de RPM correctas (No sobre-revoluciona)',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's2_5',
        desc: 'Respeta prohibición de subir a la tolva (maniobra 100% a nivel de piso)',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v2'
      })
    ])
  }),
  Object.freeze({
    id: 's3',
    titulo: '3. Operación de Descarga',
    items: Object.freeze([
      Object.freeze({
        id: 's3_1',
        desc: 'Apertura secuencial de compuertas (evita atascos)',
        pts: 10,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's3_2',
        desc: 'Monitoreo auditivo del sistema (ruidos extraños)',
        pts: 10,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's3_3',
        desc: 'Control de flujo para no ahogar el sistema',
        pts: 10,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's3_4',
        desc: 'Verifica vaciado por caída de presión y cierre ordenado de compuertas a nivel de piso',
        pts: 10,
        critico: false,
        permiteNA: true,
        version: 'v1'
      })
    ])
  }),
  Object.freeze({
    id: 's4',
    titulo: '4. Limpieza y Salida',
    items: Object.freeze([
      Object.freeze({
        id: 's4_1',
        desc: 'Realiza barrido final de tubería y desconexión limpia de manguera',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's4_2',
        desc: 'Desconecta PTO y baja RPM antes de apagar',
        pts: 5,
        critico: true,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's4_3',
        desc: 'Asegura el tubo en su base (candado/seguro)',
        pts: 5,
        critico: true,
        permiteNA: true,
        version: 'v1'
      }),
      Object.freeze({
        id: 's4_4',
        desc: 'Entrega documentación completa y limpia zona',
        pts: 5,
        critico: false,
        permiteNA: true,
        version: 'v1'
      })
    ])
  })
]);

export const ITEMS_DESCARGA_POR_ID = Object.freeze(
  SECCIONES_DESCARGA.reduce((acc, sec) => {
    sec.items.forEach((item) => {
      acc[item.id] = item;
    });
    return acc;
  }, {})
);

export const ITEMS_V2_IDS = Object.freeze(
  Object.values(ITEMS_DESCARGA_POR_ID)
    .filter((item) => item.version === 'v2')
    .map((item) => item.id)
);

const CAMPOS_TRAZABILIDAD_V2 = [
  'configuracion',
  'tracto',
  'tolva1',
  'tolva2',
  'horaInicio',
  'horaFin',
  'duracionMinutos',
  'presionHidraulicaPsi',
  'condicionSellos',
  'condicionLimpieza',
  'condicionHumedad',
  'fallaCritica',
  'fallasCriticas',
  'firmaEvaluador',
  'firmaOperador',
  'fechaCompromisoReevaluacion'
];

export function obtenerSeccionesDescarga({ soloV1 = false } = {}) {
  return SECCIONES_DESCARGA.map((sec) => {
    const items = soloV1
      ? sec.items.filter((item) => item.version === 'v1')
      : [...sec.items];
    const pts = items.reduce((sum, item) => sum + item.pts, 0);
    return {
      id: sec.id,
      titulo: sec.titulo,
      pts,
      items
    };
  });
}

export function esEvaluacionHistoricaV1(evaluacion) {
  if (!evaluacion || typeof evaluacion !== 'object') return false;
  if (evaluacion.versionFormato === 'v2') return false;
  if (evaluacion.resultado === RESULTADO_FALLA_CRITICA) return false;

  const respuestas = evaluacion.respuestas || evaluacion.radios || evaluacion.fullState?.radios || evaluacion.checklist || {};
  const tieneRespuestasV2 = ITEMS_V2_IDS.some((id) => Boolean(respuestas && respuestas[id]));
  if (tieneRespuestasV2) return false;

  const tieneCamposV2 = CAMPOS_TRAZABILIDAD_V2.some((campo) => {
    const val = evaluacion[campo];
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return Number.isFinite(val);
    return typeof val === 'string' && val.trim().length > 0;
  });
  return !tieneCamposV2;
}

export function normalizarRespuestaDescarga(valor, item) {
  const raw = String(valor || '').trim().toUpperCase();
  if (raw === 'SI' || raw === 'SÍ') return 'SI';
  if (raw === 'NO') return 'NO';
  if (raw === 'NA' || raw === 'N/A') {
    if (item && item.permiteNA === false) return '';
    return 'NA';
  }
  return '';
}

export function debeMostrarReevaluacion({ estado, pct, contestados }) {
  if (!contestados || contestados <= 0) return false;
  if (estado === RESULTADO_NO_APTO || estado === RESULTADO_FALLA_CRITICA) return true;
  return Number(pct) < UMBRAL_REEVALUACION_DESCARGA;
}

export function calcularEvaluacionDescarga(respuestas = {}, opciones = {}) {
  const soloV1 = Boolean(opciones.soloV1);
  const evaluarCriticos = opciones.evaluarCriticos !== undefined
    ? Boolean(opciones.evaluarCriticos)
    : !soloV1;
  const seccionesCfg = obtenerSeccionesDescarga({ soloV1 });

  let ganados = 0;
  let aplicables = 0;
  let maximoPosible = 0;
  let contestados = 0;
  let total = 0;
  const fallasCriticas = [];
  const fallasCriticasDetalle = [];

  const secciones = seccionesCfg.map((sec) => {
    let secGanados = 0;
    let secAplicables = sec.pts;
    maximoPosible += sec.pts;

    const itemsDetalle = sec.items.map((item) => {
      total++;
      const r = normalizarRespuestaDescarga(respuestas?.[item.id], item);
      if (r) {
        contestados++;
        if (r === 'SI') {
          ganados += item.pts;
          secGanados += item.pts;
        } else if (r === 'NA') {
          secAplicables -= item.pts;
        } else if (r === 'NO' && evaluarCriticos && item.critico) {
          fallasCriticas.push(item.id);
          fallasCriticasDetalle.push({ id: item.id, desc: item.desc });
        }
      }
      return {
        ...item,
        respuesta: r
      };
    });

    aplicables += secAplicables;
    return {
      id: sec.id,
      titulo: sec.titulo,
      maximo: sec.pts,
      ganados: secGanados,
      aplicables: secAplicables,
      items: itemsDetalle
    };
  });

  const pct = aplicables > 0 ? Math.round((ganados / aplicables) * 100) : 0;
  const fallaCritica = fallasCriticas.length > 0;

  let estado = RESULTADO_PENDIENTE;
  if (contestados > 0) {
    if (fallaCritica) {
      estado = RESULTADO_FALLA_CRITICA;
    } else if (pct >= UMBRAL_APROBACION_DESCARGA) {
      estado = RESULTADO_APTO;
    } else {
      estado = RESULTADO_NO_APTO;
    }
  }

  const apto = estado === RESULTADO_APTO;
  const requiereReevaluacion = debeMostrarReevaluacion({ estado, pct, contestados });

  return {
    ganados,
    aplicables,
    maximoPosible,
    contestados,
    total,
    pct,
    estado,
    apto,
    fallaCritica,
    fallasCriticas,
    fallasCriticasDetalle,
    requiereReevaluacion,
    secciones
  };
}

export function calcularDuracionMinutos(horaInicio, horaFin) {
  const parsear = (hora) => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hora || '').trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const inicio = parsear(horaInicio);
  const fin = parsear(horaFin);
  if (inicio === null || fin === null) return null;
  let diff = fin - inicio;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

export function formatearEconomicoDescarga({
  configuracion = '',
  tracto = '',
  tolva1 = '',
  tolva2 = '',
  economicoManual = ''
} = {}) {
  const limpiar = (v) => String(v || '').trim().toUpperCase();
  const cfg = String(configuracion || '').trim();
  const tr = limpiar(tracto);
  const t1 = limpiar(tolva1);
  const t2 = cfg === 'Sencillo' ? '' : limpiar(tolva2);

  const partes = [];
  if (tr) partes.push(`TR:${tr}`);
  if (t1) partes.push(`T1:${t1}`);
  if (t2) partes.push(`T2:${t2}`);

  if (partes.length > 0) {
    return partes.join(' / ');
  }
  return limpiar(economicoManual);
}

export function esResultadoAptoDescarga(resultado, apto) {
  if (resultado === RESULTADO_FALLA_CRITICA || resultado === RESULTADO_NO_APTO || resultado === RESULTADO_PENDIENTE) {
    return false;
  }
  if (resultado === 'APTO' || resultado === RESULTADO_APTO) return true;
  return Boolean(apto);
}

export function normalizarFirmaDataUrl(dataUrl) {
  const texto = String(dataUrl || '').trim();
  if (!texto) return '';
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(texto)) return '';
  if (texto.length > MAX_FIRMA_DESCARGA_CHARS) return '';
  return texto;
}

export function sanitizarRespuestasDescarga(respuestas = {}, { soloV1 = false } = {}) {
  const permitidas = obtenerSeccionesDescarga({ soloV1 })
    .flatMap((sec) => sec.items);
  const mapa = {};
  permitidas.forEach((item) => {
    const val = normalizarRespuestaDescarga(respuestas?.[item.id], item);
    if (val) mapa[item.id] = val;
  });
  return mapa;
}

export function construirPayloadDescargaFirestore(item = {}, { emailEvaluador = '', nombreEvaluador = '' } = {}) {
  const folio = String(item.folio || item.id || '').trim();
  const historica = esEvaluacionHistoricaV1(item);
  const respuestasRaw = item.respuestas && typeof item.respuestas === 'object'
    ? item.respuestas
    : (item.radios && typeof item.radios === 'object' ? item.radios : {});

  const respuestas = sanitizarRespuestasDescarga(respuestasRaw, { soloV1: historica });
  const calificacionNum = Math.min(100, Math.max(0, Math.round(Number(item.calificacion ?? item.score ?? 0) || 0)));

  let resultado = RESULTADOS_DESCARGA_VALIDOS.includes(item.resultado)
    ? item.resultado
    : (esResultadoAptoDescarga(item.resultado, item.apto) ? RESULTADO_APTO : RESULTADO_NO_APTO);

  const fallasCriticas = Array.isArray(item.fallasCriticas)
    ? item.fallasCriticas
      .map((id) => String(id || '').trim())
      .filter((id) => Boolean(ITEMS_DESCARGA_POR_ID[id]?.critico))
      .slice(0, 10)
    : [];
  const fallaCritica = Boolean(item.fallaCritica) || fallasCriticas.length > 0 || resultado === RESULTADO_FALLA_CRITICA;
  if (fallaCritica) {
    resultado = RESULTADO_FALLA_CRITICA;
  }

  const configuracion = CONFIGURACIONES_DESCARGA.includes(item.configuracion) ? item.configuracion : '';
  const tracto = String(item.tracto || '').trim().toUpperCase().slice(0, 40);
  const tolva1 = String(item.tolva1 || '').trim().toUpperCase().slice(0, 40);
  const tolva2 = configuracion === 'Sencillo'
    ? ''
    : String(item.tolva2 || '').trim().toUpperCase().slice(0, 40);

  const economico = formatearEconomicoDescarga({
    configuracion,
    tracto,
    tolva1,
    tolva2,
    economicoManual: item.economico || item.unidad_neg || ''
  }).slice(0, 140);

  const horaInicio = String(item.horaInicio || '').trim().slice(0, 10);
  const horaFin = String(item.horaFin || '').trim().slice(0, 10);
  const duracionCalculada = calcularDuracionMinutos(horaInicio, horaFin);
  const duracionMinutos = duracionCalculada !== null
    ? duracionCalculada
    : (typeof item.duracionMinutos === 'number' && Number.isFinite(item.duracionMinutos) && item.duracionMinutos >= 0 && item.duracionMinutos <= 1440
      ? Math.round(item.duracionMinutos)
      : null);

  const presionNumRaw = item.presionHidraulicaPsi;
  const presionParsed = presionNumRaw === '' || presionNumRaw === null || presionNumRaw === undefined
    ? null
    : Number(presionNumRaw);
  const presionHidraulicaPsi = presionParsed !== null && Number.isFinite(presionParsed) && presionParsed >= 0 && presionParsed <= 10000
    ? Math.round(presionParsed)
    : null;

  const payload = {
    folio,
    operador: String(item.operador || item.aspirante || '').trim().slice(0, 160),
    fecha: String(item.fecha || '').trim().slice(0, 30),
    granja: String(item.granja || item.centro || '').trim().slice(0, 160),
    economico,
    calificacion: calificacionNum,
    resultado,
    observaciones: String(item.observaciones ?? item.obs ?? '').slice(0, 2000),
    respuestas,
    evaluador: String(item.evaluador || nombreEvaluador || item.master || '').trim().slice(0, 160),
    evaluadorEmail: String(emailEvaluador || item.evaluadorEmail || '').trim().toLowerCase().slice(0, 160),
    timestamp: String(item.timestamp || new Date().toISOString()).slice(0, 40)
  };

  if (!historica || item.versionFormato === 'v2') {
    payload.versionFormato = 'v2';
    if (configuracion) payload.configuracion = configuracion;
    if (tracto) payload.tracto = tracto;
    if (tolva1) payload.tolva1 = tolva1;
    if (tolva2) payload.tolva2 = tolva2;
    if (horaInicio) payload.horaInicio = horaInicio;
    if (horaFin) payload.horaFin = horaFin;
    if (duracionMinutos !== null) payload.duracionMinutos = duracionMinutos;
    if (presionHidraulicaPsi !== null) payload.presionHidraulicaPsi = presionHidraulicaPsi;

    const sellos = String(item.condicionSellos || '').trim().slice(0, 60);
    const limpieza = String(item.condicionLimpieza || '').trim().slice(0, 60);
    const humedad = String(item.condicionHumedad || '').trim().slice(0, 60);
    if (sellos) payload.condicionSellos = sellos;
    if (limpieza) payload.condicionLimpieza = limpieza;
    if (humedad) payload.condicionHumedad = humedad;

    payload.fallaCritica = fallaCritica;
    payload.fallasCriticas = fallasCriticas;

    const firmaEvaluador = normalizarFirmaDataUrl(item.firmaEvaluador);
    const firmaOperador = normalizarFirmaDataUrl(item.firmaOperador);
    if (firmaEvaluador) payload.firmaEvaluador = firmaEvaluador;
    if (firmaOperador) payload.firmaOperador = firmaOperador;

    const fechaReeval = String(item.fechaCompromisoReevaluacion || '').trim().slice(0, 20);
    if (fechaReeval) payload.fechaCompromisoReevaluacion = fechaReeval;
  }

  return payload;
}
