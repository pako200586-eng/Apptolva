import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MIN_CARACTERES_OBS_FALLA,
  TIEMPO_MINIMO_INSPECCION_SEG,
  calcularDuracionInspeccionSeg,
  contarAvanceChecklist,
  validarChecklistAntesDeEnviar,
  validarObservacionFalla
} from '../apptolva_bitacora/js/validacionChecklist.js';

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
