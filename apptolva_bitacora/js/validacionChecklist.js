export const TIEMPO_MINIMO_INSPECCION_SEG = 120;
export const MIN_CARACTERES_OBS_FALLA = 8;
export const ESTADOS_REACTIVO_VALIDOS = Object.freeze(['OK', 'MAL', 'NA']);
export const RE_LINEA_PLANTILLA_FALLA = /^\s*[-•*]?\s*\[([^\]\n]+)\]\s*:\s*(.*)$/;

const ETIQUETAS_COMPONENTE = Object.freeze({
  tracto: 'Tracto',
  tolva1: '1ra Tolva',
  dolly: 'Dolly',
  tolva2: '2da Tolva'
});

const TOKENS_RELLENO = new Set([
  'ok', 'si', 'no', 'mal', 'bien', 'na', 'nada', 'falla', 'fallas',
  'todo', 'prueba', 'test', 'xxx', 'xxxx', 'asdf', 'qwer', 'ninguna'
]);

export function obtenerComponentesActivos(modalidad = 'full') {
  return String(modalidad || 'full').toLowerCase() === 'sencillo'
    ? ['tracto', 'tolva1']
    : ['tracto', 'tolva1', 'dolly', 'tolva2'];
}

export function etiquetaComponenteChecklist(compId, modalidad = 'full') {
  if (compId === 'tolva1' && String(modalidad || 'full').toLowerCase() === 'sencillo') {
    return 'Tolva';
  }
  return ETIQUETAS_COMPONENTE[compId] || compId;
}

export function calcularDuracionInspeccionSeg(inicioInspeccionMs, ahoraMs = Date.now()) {
  const inicio = Number(inicioInspeccionMs);
  const ahora = Number(ahoraMs);
  if (!Number.isFinite(inicio) || inicio <= 0 || !Number.isFinite(ahora)) {
    return 0;
  }
  return Math.max(0, Math.floor((ahora - inicio) / 1000));
}

export function normalizarClaveItemPlantilla(item) {
  return String(item || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

export function extraerTextoRealObservacion(texto) {
  return String(texto || '')
    .split(/\r?\n/)
    .map((linea) => {
      const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
      return (match ? match[2] : linea).trim();
    })
    .filter(Boolean)
    .join(' ');
}

export function asegurarPlantillaFalla(texto, item) {
  const original = String(texto || '');
  const etiqueta = String(item || '').trim();
  const clave = normalizarClaveItemPlantilla(etiqueta);
  if (!clave) return original;

  const lineas = original.split(/\r?\n/);
  const yaExiste = lineas.some((linea) => {
    const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
    return match && normalizarClaveItemPlantilla(match[1]) === clave;
  });
  if (yaExiste) return original;

  const nuevaLinea = `- [${etiqueta}]: `;
  if (!original.trim()) return nuevaLinea;
  return `${original.replace(/[\r\n]+$/, '')}\n${nuevaLinea}`;
}

export function limpiarPlantillaFallaVacia(texto, item) {
  const original = String(texto || '');
  const clave = normalizarClaveItemPlantilla(item);
  if (!clave || !original) return original;

  const restantes = original.split(/\r?\n/).filter((linea) => {
    const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
    if (!match) return true;
    if (normalizarClaveItemPlantilla(match[1]) !== clave) return true;
    return match[2].trim().length > 0;
  });

  if (!restantes.some((linea) => linea.trim() !== '')) return '';
  return restantes.join('\n').replace(/^[\r\n]+|[\r\n]+$/g, '');
}

export function obtenerDetalleFallaDeObservacion(texto, item) {
  const clave = normalizarClaveItemPlantilla(item);
  if (!clave) return '';

  const lineas = String(texto || '').split(/\r?\n/);
  for (const linea of lineas) {
    const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
    if (match && normalizarClaveItemPlantilla(match[1]) === clave) {
      return match[2];
    }
  }
  return '';
}

export function actualizarDetalleFallaEnObservacion(texto, item, detalle = '') {
  const original = String(texto || '');
  const etiqueta = String(item || '').trim();
  const clave = normalizarClaveItemPlantilla(etiqueta);
  if (!clave) return original;

  const detalleUnaLinea = String(detalle ?? '').replace(/[\r\n]+/g, ' ');
  const lineaActualizada = `- [${etiqueta}]: ${detalleUnaLinea}`;
  if (!original.trim()) return lineaActualizada;

  let reemplazada = false;
  const nuevasLineas = [];
  for (const linea of original.split(/\r?\n/)) {
    const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
    if (match && normalizarClaveItemPlantilla(match[1]) === clave) {
      if (!reemplazada) {
        nuevasLineas.push(lineaActualizada);
        reemplazada = true;
      }
      continue;
    }
    nuevasLineas.push(linea);
  }

  if (!reemplazada) nuevasLineas.push(lineaActualizada);
  return nuevasLineas.join('\n').replace(/^[\r\n]+/, '');
}

export function limpiarPlantillasVaciasObservacion(texto) {
  const original = String(texto || '');
  if (!original.trim()) return '';

  const filtradas = original.split(/\r?\n/).filter((linea) => {
    const match = RE_LINEA_PLANTILLA_FALLA.exec(linea);
    if (!match) return linea.trim().length > 0;
    return match[2].trim().length > 0;
  });

  return filtradas.join('\n').trim();
}

export function validarObservacionFalla(texto) {
  const crudo = extraerTextoRealObservacion(texto);
  const alfanumericos = crudo.match(/[A-Za-z0-9ÁÉÍÓÚáéíóúÑñÜü]/g) || [];

  if (alfanumericos.length < MIN_CARACTERES_OBS_FALLA) {
    return {
      valida: false,
      motivo: `escribe al menos ${MIN_CARACTERES_OBS_FALLA} caracteres reales describiendo la falla (no uses relleno como "..." u "ok").`
    };
  }

  const normalizado = crudo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const charsUnicos = new Set(normalizado.match(/[a-z0-9]/g) || []);
  if (charsUnicos.size < 3) {
    return {
      valida: false,
      motivo: 'describe la falla de forma concreta (se detectó relleno o caracteres repetidos).'
    };
  }

  const tokens = normalizado.match(/[a-z0-9]+/g) || [];
  if (tokens.length > 0 && tokens.every((tok) => TOKENS_RELLENO.has(tok))) {
    return {
      valida: false,
      motivo: 'describe concretamente el detalle de la falla (evita respuestas genéricas como "ok" o "mal").'
    };
  }

  return { valida: true, motivo: '' };
}

export function contarAvanceChecklist({ modalidad = 'full', revData = {}, revResults = {} } = {}) {
  const activos = obtenerComponentesActivos(modalidad);
  const porComponente = {};
  let total = 0;
  let marcados = 0;
  let pendientes = 0;
  let fallas = 0;

  activos.forEach((compId) => {
    let compTotal = 0;
    let compMarcados = 0;
    let compFallas = 0;

    (revData[compId] || []).forEach((cat) => {
      (cat.i || []).forEach((item) => {
        compTotal++;
        const estado = revResults?.[`${compId}-${item}`];
        if (ESTADOS_REACTIVO_VALIDOS.includes(estado)) {
          compMarcados++;
          if (estado === 'MAL') compFallas++;
        }
      });
    });

    const compPendientes = compTotal - compMarcados;
    porComponente[compId] = {
      etiqueta: etiquetaComponenteChecklist(compId, modalidad),
      total: compTotal,
      marcados: compMarcados,
      pendientes: compPendientes,
      fallas: compFallas
    };

    total += compTotal;
    marcados += compMarcados;
    pendientes += compPendientes;
    fallas += compFallas;
  });

  return {
    total,
    marcados,
    pendientes,
    fallas,
    completo: total > 0 && pendientes === 0,
    porComponente
  };
}

export function validarChecklistAntesDeEnviar({
  modalidad = 'full',
  revData = {},
  revResults = {},
  obsData = {},
  inicioInspeccionMs = null,
  ahoraMs = Date.now(),
  tiempoMinimoSeg = TIEMPO_MINIMO_INSPECCION_SEG
} = {}) {
  const errores = [];
  const avance = contarAvanceChecklist({ modalidad, revData, revResults });

  if (avance.pendientes > 0) {
    const detallePendientes = Object.values(avance.porComponente)
      .filter((c) => c.pendientes > 0)
      .map((c) => `${c.etiqueta}: ${c.pendientes}`)
      .join(', ');
    errores.push(
      `Faltan ${avance.pendientes} de ${avance.total} reactivos por marcar (${detallePendientes}). Debes revisar y marcar cada punto individualmente.`
    );
  }

  Object.entries(avance.porComponente).forEach(([compId, info]) => {
    if (info.fallas > 0) {
      const checkObs = validarObservacionFalla(obsData?.[compId]);
      if (!checkObs.valida) {
        errores.push(`Observaciones de ${info.etiqueta} (${info.fallas} falla${info.fallas > 1 ? 's' : ''}): ${checkObs.motivo}`);
      }
    }
  });

  const inicioValido = Number.isFinite(Number(inicioInspeccionMs)) && Number(inicioInspeccionMs) > 0;
  const duracionInspeccionSeg = inicioValido
    ? calcularDuracionInspeccionSeg(inicioInspeccionMs, ahoraMs)
    : 0;
  const segundosFaltantes = Math.max(0, tiempoMinimoSeg - duracionInspeccionSeg);

  if (!inicioValido || segundosFaltantes > 0) {
    errores.push(
      `Tiempo mínimo de inspección física: ${tiempoMinimoSeg} segundos (2 minutos). Llevas ${duracionInspeccionSeg}s; faltan ${segundosFaltantes} segundos para poder firmar o enviar.`
    );
  }

  return {
    ok: errores.length === 0,
    errores,
    duracionInspeccionSeg,
    segundosFaltantes,
    avance
  };
}
