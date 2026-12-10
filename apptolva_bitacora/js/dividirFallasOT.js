// Separadores: " ; ", "•" o salto de línea (mismo criterio que descripcionConEconomicos en etiquetasOT.js).
const RE_SEPARADOR_FALLAS = /\s*;\s*|\s*•\s*|\n+/;
const RE_SISTEMA_FALLA = /^\s*(?:[•-]\s*)?[^|]+?\s\|\s([^:]+):/;

export function extraerFallasOT(descripcion) {
  return String(descripcion ?? '')
    .split(RE_SEPARADOR_FALLAS)
    .map((parte) => parte.trim())
    .filter(Boolean);
}

export function sistemaDeFalla(texto) {
  const coincidencia = RE_SISTEMA_FALLA.exec(String(texto ?? ''));
  return coincidencia ? coincidencia[1].trim() : '';
}

export function validarDivisionFallas({ total = 0, indicesMarcados = [] } = {}) {
  if (total < 2) return 'La OT tiene una sola falla; usa el cierre normal de la OT.';
  const indices = [...new Set(indicesMarcados)];
  if (indices.some((indice) => !Number.isInteger(indice) || indice < 0 || indice >= total)) {
    return 'La selección de fallas no es válida.';
  }
  if (indices.length === 0) return 'Marca al menos una falla para cerrarla por separado.';
  if (indices.length >= total) return 'Si marcas todas las fallas usa el cierre normal de la OT.';
  return '';
}

export function dividirFallasOT(descripcion, indicesMarcados = []) {
  const lineas = extraerFallasOT(descripcion);
  const error = validarDivisionFallas({ total: lineas.length, indicesMarcados });
  const marcados = new Set(indicesMarcados);
  const etiquetar = (filtro) => lineas
    .map((texto, indice) => ({ indice, texto }))
    .filter(({ indice }) => filtro(indice));
  return {
    valido: !error,
    error,
    total: lineas.length,
    marcadas: etiquetar((indice) => marcados.has(indice)),
    restantes: etiquetar((indice) => !marcados.has(indice))
  };
}

export function construirDescripcionFallas(textos) {
  return textos.join(' ; ');
}

export function fallasAlineadas(fallas, total) {
  return !Array.isArray(fallas) || fallas.length === total;
}

export function filtrarPorIndices(lista, indices) {
  const seleccion = new Set(indices);
  return lista.filter((_, indice) => seleccion.has(indice));
}
