import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MIN_CARACTERES_OBS_FALLA,
  TIEMPO_MINIMO_INSPECCION_SEG,
  actualizarDetalleFallaEnObservacion,
  asegurarPlantillaFalla,
  calcularDuracionInspeccionSeg,
  contarAvanceChecklist,
  extraerTextoRealObservacion,
  limpiarPlantillaFallaVacia,
  limpiarPlantillasVaciasObservacion,
  obtenerDetalleFallaDeObservacion,
  validarChecklistAntesDeEnviar,
  validarObservacionFalla
} from '../apptolva_bitacora/js/validacionChecklist.js';
import '../apptolva_bitacora/js/catalogoBachoco.js';
import '../apptolva_bitacora/js/normalizadorFallas.js';
import { crearFirmaFalla } from '../apptolva_bitacora/js/firmaFalla.js';
import { extraerFallasReporte } from '../netlify/functions/cerrar-fallas-repetidas.js';

const REV_DATA_SAMPLE = {
  tracto: [{ cat: 'MOTOR', i: ['Nivel de aceite', 'Bandas'] }],
  tolva1: [{ cat: 'HIDRAULICO', i: ['Fugas', 'Mangueras'] }],
  dolly: [{ cat: 'FRENOS', i: ['Balatas'] }],
  tolva2: [{ cat: 'ESTRUCTURA', i: ['Tapas'] }]
};

function todoMarcado(modalidad = 'full', override = {}) {
  const res = {
    'tracto-Nivel de aceite': 'OK',
    'tracto-Bandas': 'OK',
    'tolva1-Fugas': 'OK',
    'tolva1-Mangueras': 'OK'
  };
  if (modalidad === 'full') {
    res['dolly-Balatas'] = 'OK';
    res['tolva2-Tapas'] = 'OK';
  }
  return { ...res, ...override };
}

test('bloquea envío/firma si han transcurrido menos de 120 segundos y reporta segundos faltantes', () => {
  const inicio = 1_700_000_000_000;
  const ahora45s = inicio + 45_000;
  assert.equal(calcularDuracionInspeccionSeg(inicio, ahora45s), 45);

  const resCorto = validarChecklistAntesDeEnviar({
    modalidad: 'full',
    revData: REV_DATA_SAMPLE,
    revResults: todoMarcado('full'),
    obsData: {},
    inicioInspeccionMs: inicio,
    ahoraMs: ahora45s
  });
  assert.equal(resCorto.ok, false);
  assert.equal(resCorto.duracionInspeccionSeg, 45);
  assert.equal(resCorto.segundosFaltantes, TIEMPO_MINIMO_INSPECCION_SEG - 45);
  assert.ok(resCorto.errores.some((e) => e.includes('75 segundos')));

  const ahora120s = inicio + 120_000;
  const resValido = validarChecklistAntesDeEnviar({
    modalidad: 'full',
    revData: REV_DATA_SAMPLE,
    revResults: todoMarcado('full'),
    obsData: {},
    inicioInspeccionMs: inicio,
    ahoraMs: ahora120s
  });
  assert.equal(resValido.ok, true);
  assert.equal(resValido.duracionInspeccionSeg, 120);
  assert.equal(resValido.segundosFaltantes, 0);
});

test('exige completitud 100% en secciones activas para Full y Sencillo', () => {
  const inicio = 1_700_000_000_000;
  const ahora = inicio + 150_000;

  // En Full falta dolly-Balatas
  const incompletoFull = todoMarcado('full');
  delete incompletoFull['dolly-Balatas'];
  const resFull = validarChecklistAntesDeEnviar({
    modalidad: 'full',
    revData: REV_DATA_SAMPLE,
    revResults: incompletoFull,
    obsData: {},
    inicioInspeccionMs: inicio,
    ahoraMs: ahora
  });
  assert.equal(resFull.ok, false);
  assert.equal(resFull.avance.pendientes, 1);
  assert.ok(resFull.errores.some((e) => e.includes('Dolly: 1')));

  // En Sencillo solo exige tracto + tolva1 y acepta OK/MAL/NA
  const resSencillo = validarChecklistAntesDeEnviar({
    modalidad: 'sencillo',
    revData: REV_DATA_SAMPLE,
    revResults: todoMarcado('sencillo', { 'tolva1-Mangueras': 'NA' }),
    obsData: {},
    inicioInspeccionMs: inicio,
    ahoraMs: ahora
  });
  assert.equal(resSencillo.ok, true);
  assert.equal(resSencillo.avance.total, 4);
  assert.equal(resSencillo.avance.marcados, 4);
  assert.equal(contarAvanceChecklist({ modalidad: 'sencillo', revData: REV_DATA_SAMPLE, revResults: todoMarcado('sencillo') }).completo, true);
});

test('exige al menos 8 caracteres reales en observación al marcar falla y bloquea relleno trivial', () => {
  assert.equal(MIN_CARACTERES_OBS_FALLA, 8);
  for (const invalida of ['', '   ', '...', 'ok', 'mal', '---ok---', 'aaaaaaaa', '11111111', 'ok ok ok ok', 'falla mal']) {
    const check = validarObservacionFalla(invalida);
    assert.equal(check.valida, false, `Debió rechazar observación trivial: "${invalida}"`);
  }

  for (const valida of ['Fuga de aire en cámara trasera', 'Balatas desgastadas eje 2', 'Luz direccional izquierda fundida']) {
    const check = validarObservacionFalla(valida);
    assert.equal(check.valida, true, `Debió aceptar observación real: "${valida}"`);
  }

  const inicio = 1_700_000_000_000;
  const ahora = inicio + 180_000;

  const conFallaSinObs = validarChecklistAntesDeEnviar({
    modalidad: 'full',
    revData: REV_DATA_SAMPLE,
    revResults: todoMarcado('full', { 'tracto-Bandas': 'MAL' }),
    obsData: { tracto: '...' },
    inicioInspeccionMs: inicio,
    ahoraMs: ahora
  });
  assert.equal(conFallaSinObs.ok, false);
  assert.ok(conFallaSinObs.errores.some((e) => e.includes('Observaciones de Tracto')));

  const conFallaObsValida = validarChecklistAntesDeEnviar({
    modalidad: 'full',
    revData: REV_DATA_SAMPLE,
    revResults: todoMarcado('full', { 'tracto-Bandas': 'MAL' }),
    obsData: { tracto: 'Banda de alternador agrietada' },
    inicioInspeccionMs: inicio,
    ahoraMs: ahora
  });
  assert.equal(conFallaObsValida.ok, true);
  assert.equal(conFallaObsValida.duracionInspeccionSeg, 180);
});

test('index.html elimina el llenado masivo y guarda duracionInspeccionSeg dentro de payload', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /MARCAR TODO BIEN/);
  assert.doesNotMatch(html, /function\s+markAllOk\s*\(/);
  assert.doesNotMatch(html, /onclick="markAllOk\(\)"/);
  assert.match(html, /duracionInspeccionSeg:\s*duracionInspeccionSeg/);
  assert.match(html, /validarCandadosChecklist\(\)/);
});

test('auto-plantilla de fallas no duplica ítems, descuenta prefijos al validar y limpia líneas vacías al pasar a BIEN', () => {
  // Al marcar MAL en Matracas y Mangueras (incluso dos veces Mangueras por aparecer en dos categorías), no duplica la línea.
  let obs = asegurarPlantillaFalla('', 'Matracas');
  assert.equal(obs, '- [Matracas]: ');
  obs = asegurarPlantillaFalla(obs, 'Mangueras');
  obs = asegurarPlantillaFalla(obs, 'Mangueras');
  assert.equal(obs, '- [Matracas]: \n- [Mangueras]: ');

  // Los prefijos vacíos o con relleno no pasan el candado de 8 caracteres reales.
  assert.equal(extraerTextoRealObservacion(obs), '');
  assert.equal(validarObservacionFalla(obs).valida, false);
  assert.equal(validarObservacionFalla('- [Luces de navegación]: ok').valida, false);
  assert.equal(validarObservacionFalla('- [Poleas]: ...').valida, false);

  // Actualizar detalle desde la mini nota contextual sincroniza la línea sin duplicarla.
  obs = actualizarDetalleFallaEnObservacion(obs, 'Mangueras', 'Fuga de aire en acople');
  assert.equal(obtenerDetalleFallaDeObservacion(obs, 'Mangueras'), 'Fuga de aire en acople');
  assert.equal(obs, '- [Matracas]: \n- [Mangueras]: Fuga de aire en acople');
  assert.equal(validarObservacionFalla(obs).valida, true);

  // Cambiar Matracas a BIEN elimina su línea vacía pero conserva Mangueras con texto; cambiar Mangueras a BIEN NO borra texto escrito.
  obs = limpiarPlantillaFallaVacia(obs, 'Matracas');
  assert.equal(obs, '- [Mangueras]: Fuga de aire en acople');
  obs = limpiarPlantillaFallaVacia(obs, 'Mangueras');
  assert.equal(obs, '- [Mangueras]: Fuga de aire en acople');

  // limpiarPlantillasVaciasObservacion solo limpia las plantillas vacías antes de PDF/Firestore.
  const mixto = '- [Poleas]: \n- [Matracas]: Desajustada eje 2\n- [ABS]: ';
  assert.equal(limpiarPlantillasVaciasObservacion(mixto), '- [Matracas]: Desajustada eje 2');
});

test('normalizadorFallas y firmaFalla clasifican líneas "- [Item]: detalle" en su sistema real y no en GENERAL', () => {
  const reporte = {
    report_type: 'checklist',
    payload: {
      unitId: '14132',
      tolva1: '14107',
      checklistData: [
        {
          id: 'tracto',
          titulo: 'TRACTO CAMIÓN',
          categorias: [
            { cat: 'MOTOR', items: [{ item: 'Poleas', estado: 'MAL' }] },
            { cat: 'ELÉCTRICO', items: [{ item: 'Luces de navegación', estado: 'MAL' }] },
            { cat: 'FRENOS', items: [{ item: 'Matracas', estado: 'MAL' }, { item: 'ABS', estado: 'MAL' }] }
          ]
        }
      ],
      observaciones: {
        tracto: [
          '- [Poleas]: Polea tensora con juego y ruido',
          '- [Luces de navegación]: Foco izquierdo fundido, sin prender',
          '- [Matracas]: Desajustada eje trasero, hace ruido',
          '- [ABS]: Testigo encendido en tablero',
          '- [Bandas]: '
        ].join('\n')
      }
    }
  };

  const resultado = globalThis.procesarReporteFallas(reporte);
  assert.equal(resultado.fallas.length, 4);
  assert.ok(resultado.fallas.every((f) => f.categoria !== 'GENERAL / REVISIÓN TALLER'));
  assert.ok(resultado.fallas.every((f) => f.origen === 'CHECKLIST + OBSERVACIÓN'));

  const porItem = Object.fromEntries(resultado.fallas.map((f) => [f.itemReportado, f]));
  assert.equal(porItem['Poleas'].sistema, 'MOTOR');
  assert.match(porItem['Poleas'].descripcion, /Polea tensora con juego y ruido/);
  assert.equal(porItem['Luces de navegación'].sistema, 'ELÉCTRICO');
  assert.match(porItem['Luces de navegación'].descripcion, /Foco izquierdo fundido, sin prender/);
  assert.equal(porItem['Matracas'].sistema, 'FRENOS');
  assert.match(porItem['Matracas'].descripcion, /Desajustada eje trasero, hace ruido/);
  assert.equal(porItem['ABS'].sistema, 'FRENOS');
  assert.match(porItem['ABS'].descripcion, /Testigo encendido en tablero/);

  // Las líneas vacías de plantilla no ensucian las observaciones de contexto.
  assert.doesNotMatch(resultado.observaciones[0].texto, /\[Bandas\]/);

  // Las firmas generadas en servidor coinciden exactamente con crearFirmaFalla.
  const firmasServidor = extraerFallasReporte(reporte).map((f) => f.firma);
  assert.deepEqual(firmasServidor, [
    crearFirmaFalla({ unidad: '14132', componente: 'tracto', sistema: 'MOTOR', item: 'Poleas' }),
    crearFirmaFalla({ unidad: '14132', componente: 'tracto', sistema: 'ELÉCTRICO', item: 'Luces de navegación' }),
    crearFirmaFalla({ unidad: '14132', componente: 'tracto', sistema: 'FRENOS', item: 'Matracas' }),
    crearFirmaFalla({ unidad: '14132', componente: 'tracto', sistema: 'FRENOS', item: 'ABS' })
  ]);
});

test('index.html incluye barra sticky compacta, timer en vivo, guardado silencioso con debounce y navegación al pie', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="rev-sticky-bar"/);
  assert.match(html, /id="revTimerBadge"/);
  assert.match(html, /id="revSaveStatus"/);
  assert.match(html, /id="btnNextPending"/);
  assert.match(html, /id="btnNextTabFooter"/);
  assert.match(html, /AUTO_SAVE_DEBOUNCE_MS\s*=\s*900/);
  assert.match(html, /forzarGuardadoInmediato\(\)/);
  assert.doesNotMatch(html, /id="save-indicator"/);
});

test('index.html oculta Firma Operador 2 y omite datos residuales de relevo en modalidad SENCILLO', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(html, /function actualizarVisibilidadFirmaOp2\(/);
  assert.match(html, /id="titleSigSup"/);
  assert.match(html, /cardOp2\.classList\.toggle\('hidden',\s*esSencillo\)/);
  assert.match(html, /if \(tipo === 'op2' && modalidadActual === 'sencillo'\)/);
  assert.match(html, /const esSencillo = modalidadActual === 'sencillo';\s*const firmaOp2Img = esSencillo \? ''/);
  assert.match(html, /const nombreOp2 = esSencillo \? ''/);
});
