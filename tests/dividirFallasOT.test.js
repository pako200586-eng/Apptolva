import test from 'node:test';
import assert from 'node:assert/strict';
import {
  construirDescripcionFallas,
  dividirFallasOT,
  extraerFallasOT,
  fallasAlineadas,
  filtrarPorIndices,
  sistemaDeFalla,
  validarDivisionFallas
} from '../apptolva_bitacora/js/dividirFallasOT.js';

const DESCRIPCION_MULTI = 'Tracto 14132 | FRENOS: Fuga de aire en cámara ; Tolva 14096 | SISTEMA HIDRÁULICO: Motor tira aceite\n• Tracto 14132 | ELÉCTRICO: Luz trasera fundida';

test('extraerFallasOT separa por ";", "•" y saltos de línea conservando sistema y unidad', () => {
  assert.deepEqual(extraerFallasOT(DESCRIPCION_MULTI), [
    'Tracto 14132 | FRENOS: Fuga de aire en cámara',
    'Tolva 14096 | SISTEMA HIDRÁULICO: Motor tira aceite',
    'Tracto 14132 | ELÉCTRICO: Luz trasera fundida'
  ]);
  assert.deepEqual(extraerFallasOT('  \n ;  '), []);
  assert.equal(sistemaDeFalla('Tolva 14096 | SISTEMA HIDRÁULICO: Motor'), 'SISTEMA HIDRÁULICO');
  assert.equal(sistemaDeFalla('Texto sin formato'), '');
});

test('dividirFallasOT separa exactamente las fallas marcadas de las restantes', () => {
  const division = dividirFallasOT(DESCRIPCION_MULTI, [0, 2]);
  assert.equal(division.valido, true);
  assert.equal(division.total, 3);
  assert.deepEqual(division.marcadas, [
    { indice: 0, texto: 'Tracto 14132 | FRENOS: Fuga de aire en cámara' },
    { indice: 2, texto: 'Tracto 14132 | ELÉCTRICO: Luz trasera fundida' }
  ]);
  assert.deepEqual(division.restantes, [
    { indice: 1, texto: 'Tolva 14096 | SISTEMA HIDRÁULICO: Motor tira aceite' }
  ]);
  assert.equal(
    construirDescripcionFallas(division.restantes.map((item) => item.texto)),
    'Tolva 14096 | SISTEMA HIDRÁULICO: Motor tira aceite'
  );
});

test('validación rechaza marcar 0 fallas, marcar todas o una OT de una sola falla', () => {
  const sinMarcar = dividirFallasOT(DESCRIPCION_MULTI, []);
  assert.equal(sinMarcar.valido, false);
  assert.match(sinMarcar.error, /Marca al menos una/);

  const todas = dividirFallasOT(DESCRIPCION_MULTI, [0, 1, 2]);
  assert.equal(todas.valido, false);
  assert.match(todas.error, /cierre normal/);

  const unaSola = validarDivisionFallas({ total: 1, indicesMarcados: [0] });
  assert.match(unaSola, /una sola falla/);

  assert.match(validarDivisionFallas({ total: 3, indicesMarcados: [5] }), /no es válida/);
});

test('fallasAlineadas y filtrarPorIndices mantienen payload.fallas en sincronía con la descripción', () => {
  const fallas = [{ sistema: 'FRENOS' }, { sistema: 'HIDRÁULICO' }, { sistema: 'ELÉCTRICO' }];
  assert.equal(fallasAlineadas(fallas, 3), true);
  assert.equal(fallasAlineadas(fallas, 2), false);
  assert.equal(fallasAlineadas(undefined, 3), true);
  assert.deepEqual(filtrarPorIndices(fallas, [0, 2]), [{ sistema: 'FRENOS' }, { sistema: 'ELÉCTRICO' }]);
});
