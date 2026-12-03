import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GUIA_OPERADOR_MASTER,
  renderizarGuiaMasterHTML
} from '../apptolva_bitacora/js/guiaMaster.js';
import {
  ITEMS_DESCARGA_POR_ID,
  MAX_FIRMA_DESCARGA_CHARS,
  RESULTADO_APTO,
  RESULTADO_FALLA_CRITICA,
  RESULTADO_NO_APTO,
  RESULTADO_PENDIENTE,
  calcularDuracionMinutos,
  calcularEvaluacionDescarga,
  construirPayloadDescargaFirestore,
  debeMostrarReevaluacion,
  esEvaluacionHistoricaV1,
  esResultadoAptoDescarga,
  formatearEconomicoDescarga,
  normalizarFirmaDataUrl,
  obtenerSeccionesDescarga
} from '../apptolva_bitacora/js/evaluacionDescarga.js';

function respuestasTodoSi(soloV1 = false) {
  const res = {};
  obtenerSeccionesDescarga({ soloV1 }).forEach((sec) => {
    sec.items.forEach((item) => {
      res[item.id] = 'SI';
    });
  });
  return res;
}

test('evaluaciones históricas v1 (16 criterios s1_1..s4_4) suman 100 pts sin falsos faltantes', () => {
  const historica = {
    folio: 'DESC-100001-ABCD',
    operador: 'JUAN PEREZ',
    fecha: '2026-10-15',
    granja: 'GRANJA SUR',
    economico: '14120 / T-01',
    calificacion: 95,
    resultado: RESULTADO_APTO,
    observaciones: 'Sin novedad',
    respuestas: {
      ...respuestasTodoSi(true),
      s1_4: 'NO'
    },
    evaluador: 'Master 1',
    timestamp: '2026-10-15T12:00:00.000Z'
  };

  assert.equal(esEvaluacionHistoricaV1(historica), true);
  const seccionesV1 = obtenerSeccionesDescarga({ soloV1: true });
  const totalItemsV1 = seccionesV1.reduce((acc, s) => acc + s.items.length, 0);
  assert.equal(totalItemsV1, 16);

  const resumen = calcularEvaluacionDescarga(historica.respuestas, { soloV1: true });
  assert.equal(resumen.total, 16);
  assert.equal(resumen.contestados, 16);
  assert.equal(resumen.maximoPosible, 100);
  assert.equal(resumen.aplicables, 100);
  assert.equal(resumen.ganados, 95);
  assert.equal(resumen.pct, 95);
  assert.equal(resumen.estado, RESULTADO_APTO);
  assert.equal(resumen.apto, true);

  const payload = construirPayloadDescargaFirestore(historica, { emailEvaluador: 'master@example.test' });
  assert.equal(payload.versionFormato, undefined);
  assert.equal(Object.keys(payload.respuestas).length, 16);
  assert.equal(payload.economico, '14120 / T-01');
});

test('formato v2 incluye los 20 criterios (120 pts) y aprueba con 100% cuando todo es SÍ', () => {
  const seccionesV2 = obtenerSeccionesDescarga({ soloV1: false });
  assert.equal(seccionesV2.reduce((acc, s) => acc + s.items.length, 0), 20);

  const resumen = calcularEvaluacionDescarga(respuestasTodoSi(false));
  assert.equal(resumen.total, 20);
  assert.equal(resumen.contestados, 20);
  assert.equal(resumen.ganados, 120);
  assert.equal(resumen.aplicables, 120);
  assert.equal(resumen.pct, 100);
  assert.equal(resumen.estado, RESULTADO_APTO);
  assert.equal(resumen.apto, true);
  assert.equal(resumen.fallaCritica, false);
  assert.equal(resumen.requiereReevaluacion, false);
});

test('cualquier criterio crítico respondido NO fuerza NO APTO (FALLA CRÍTICA) aunque el puntaje sea >= 80%', () => {
  for (const criticoId of ['s1_1', 's1_6', 's1_7', 's4_2', 's4_3']) {
    const resp = { ...respuestasTodoSi(false), [criticoId]: 'NO' };
    const resumen = calcularEvaluacionDescarga(resp);
    assert.ok(resumen.pct >= 80, `Esperaba >= 80% al fallar solo ${criticoId}, obtuvo ${resumen.pct}%`);
    assert.equal(resumen.fallaCritica, true, `Debe marcar fallaCritica en ${criticoId}`);
    assert.deepEqual(resumen.fallasCriticas, [criticoId]);
    assert.equal(resumen.estado, RESULTADO_FALLA_CRITICA);
    assert.equal(resumen.apto, false);
    assert.equal(resumen.requiereReevaluacion, true);
  }
});

test('s4_2 (PTO/RPM) y s4_3 (asegurar tubo) son criterios distintos y claros en el cálculo', () => {
  const resp = { ...respuestasTodoSi(false), s4_2: 'NO', s4_3: 'NO' };
  const resumen = calcularEvaluacionDescarga(resp);
  assert.equal(resumen.ganados, 110);
  assert.equal(resumen.aplicables, 120);
  assert.equal(resumen.pct, 92);
  assert.deepEqual(resumen.fallasCriticas, ['s4_2', 's4_3']);
  assert.equal(resumen.estado, RESULTADO_FALLA_CRITICA);
  assert.equal(resumen.secciones[3].ganados, 10);
  assert.equal(resumen.secciones[3].aplicables, 20);
});

test('bloquea NA en criterios críticos obligatorios (s1_1, s1_6, s1_7) y permite NA en s2_1 y s2_5', () => {
  const resp = {
    ...respuestasTodoSi(false),
    s1_1: 'NA',
    s1_6: 'NA',
    s1_7: 'NA',
    s2_1: 'NA',
    s2_5: 'NA'
  };
  const resumen = calcularEvaluacionDescarga(resp);
  // s2_1 (5 pts) y s2_5 (5 pts) sí permiten NA y descuentan del denominador: 120 - 10 = 110
  assert.equal(resumen.aplicables, 110);
  // Los 3 obligatorios (s1_1, s1_6, s1_7) con NA quedan como no contestados (0 pts ganados)
  assert.equal(resumen.ganados, 95);
  assert.equal(resumen.contestados, 17);
  assert.equal(resumen.pct, Math.round((95 / 110) * 100));
});

test('criterios actualizados cumplen la normativa de seguridad en granjas conservando llaves y pesos', () => {
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_4.desc, 'Verifica área despejada y sin personal cerca del radio de descarga');
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_4.permiteNA, true);
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_4.pts, 5);

  assert.equal(ITEMS_DESCARGA_POR_ID.s1_6.desc, 'Aplica freno de estacionamiento (tractor y remolques) antes de operar');
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_6.critico, true);
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_6.permiteNA, false);
  assert.equal(ITEMS_DESCARGA_POR_ID.s1_6.pts, 5);

  assert.equal(ITEMS_DESCARGA_POR_ID.s2_1.desc, 'Uso de EPP requerido en granja (botas de seguridad, chaleco y protección aplicable)');
  assert.equal(ITEMS_DESCARGA_POR_ID.s2_1.permiteNA, true);
  assert.equal(ITEMS_DESCARGA_POR_ID.s2_1.pts, 5);

  assert.equal(ITEMS_DESCARGA_POR_ID.s2_5.desc, 'Respeta prohibición de subir a la tolva (maniobra 100% a nivel de piso)');
  assert.equal(ITEMS_DESCARGA_POR_ID.s2_5.permiteNA, true);
  assert.equal(ITEMS_DESCARGA_POR_ID.s2_5.pts, 5);

  assert.equal(ITEMS_DESCARGA_POR_ID.s3_4.desc, 'Verifica vaciado por caída de presión y cierre ordenado de compuertas a nivel de piso');
  assert.equal(ITEMS_DESCARGA_POR_ID.s3_4.pts, 10);

  assert.equal(ITEMS_DESCARGA_POR_ID.s4_1.desc, 'Realiza barrido final de tubería y desconexión limpia de manguera');
  assert.equal(ITEMS_DESCARGA_POR_ID.s4_1.pts, 5);
});

test('fecha compromiso de re-evaluación se activa con NO APTO, FALLA CRÍTICA o calificación < 85%', () => {
  assert.equal(debeMostrarReevaluacion({ estado: RESULTADO_PENDIENTE, pct: 0, contestados: 0 }), false);
  assert.equal(debeMostrarReevaluacion({ estado: RESULTADO_APTO, pct: 85, contestados: 20 }), false);
  assert.equal(debeMostrarReevaluacion({ estado: RESULTADO_APTO, pct: 84, contestados: 20 }), true);
  assert.equal(debeMostrarReevaluacion({ estado: RESULTADO_NO_APTO, pct: 75, contestados: 20 }), true);
  assert.equal(debeMostrarReevaluacion({ estado: RESULTADO_FALLA_CRITICA, pct: 96, contestados: 20 }), true);
  assert.equal(esResultadoAptoDescarga(RESULTADO_FALLA_CRITICA, true), false);
});

test('calcula duración de descarga en minutos incluyendo cruce de medianoche', () => {
  assert.equal(calcularDuracionMinutos('08:15', '09:00'), 45);
  assert.equal(calcularDuracionMinutos('23:40', '00:25'), 45);
  assert.equal(calcularDuracionMinutos('10:00', '10:00'), 0);
  assert.equal(calcularDuracionMinutos('', '10:00'), null);
  assert.equal(calcularDuracionMinutos('25:99', '10:00'), null);
});

test('formatea campo economico concatenado compatible para Full, Sencillo y legado', () => {
  assert.equal(
    formatearEconomicoDescarga({ configuracion: 'Full', tracto: '14120', tolva1: 'T-01', tolva2: 'T-02' }),
    'TR:14120 / T1:T-01 / T2:T-02'
  );
  assert.equal(
    formatearEconomicoDescarga({ configuracion: 'Sencillo', tracto: '14120', tolva1: 'T-01', tolva2: 'T-02' }),
    'TR:14120 / T1:T-01'
  );
  assert.equal(
    formatearEconomicoDescarga({ economicoManual: '14120 / tolva 5' }),
    '14120 / TOLVA 5'
  );
});

test('construirPayloadDescargaFirestore valida firmas ligeras y campos v2', () => {
  const firmaValida = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const firmaGigante = `data:image/png;base64,${'A'.repeat(MAX_FIRMA_DESCARGA_CHARS)}`;
  assert.equal(normalizarFirmaDataUrl(firmaValida), firmaValida);
  assert.equal(normalizarFirmaDataUrl(firmaGigante), '');
  assert.equal(normalizarFirmaDataUrl('javascript:alert(1)'), '');

  const payload = construirPayloadDescargaFirestore(
    {
      folio: 'DESC-200001-WXYZ',
      operador: 'Carlos Lopez',
      fecha: '2026-12-02',
      granja: 'Granja Norte',
      configuracion: 'Full',
      tracto: '14125',
      tolva1: 'TV-10',
      tolva2: 'TV-11',
      horaInicio: '07:30',
      horaFin: '08:20',
      presionHidraulicaPsi: 1850,
      condicionSellos: 'Íntegros',
      condicionLimpieza: 'Limpia',
      condicionHumedad: 'Seca',
      calificacion: 96,
      resultado: RESULTADO_APTO,
      fallaCritica: true,
      fallasCriticas: ['s1_6'],
      observaciones: 'No aplicó freno de estacionamiento.',
      respuestas: { ...respuestasTodoSi(false), s1_6: 'NO', s1_1: 'NA' },
      firmaEvaluador: firmaValida,
      firmaOperador: firmaValida,
      fechaCompromisoReevaluacion: '2026-12-10',
      versionFormato: 'v2'
    },
    { emailEvaluador: 'MASTER@APPTOLVA.COM', nombreEvaluador: 'Omar Morales' }
  );

  assert.equal(payload.versionFormato, 'v2');
  assert.equal(payload.economico, 'TR:14125 / T1:TV-10 / T2:TV-11');
  assert.equal(payload.duracionMinutos, 50);
  assert.equal(payload.presionHidraulicaPsi, 1850);
  assert.equal(payload.resultado, RESULTADO_FALLA_CRITICA);
  assert.equal(payload.fallaCritica, true);
  assert.deepEqual(payload.fallasCriticas, ['s1_6']);
  assert.equal(payload.respuestas.s1_1, undefined);
  assert.equal(payload.firmaEvaluador, firmaValida);
  assert.equal(payload.firmaOperador, firmaValida);
  assert.equal(payload.fechaCompromisoReevaluacion, '2026-12-10');
  assert.equal(payload.evaluadorEmail, 'master@apptolva.com');
});

test('Guía del Operador Máster incluye las 5 fases clave y queda excluida de impresión en ambos HTML', () => {
  assert.equal(GUIA_OPERADOR_MASTER.length, 5);
  assert.deepEqual(
    GUIA_OPERADOR_MASTER.map((f) => f.fase),
    ['Fase 1', 'Fase 2', 'Fase 3', 'Fase 4', 'Fase 5']
  );

  const html = renderizarGuiaMasterHTML();
  assert.match(html, /Guía del Operador Máster/);
  assert.match(html, /NOM-087/);
  assert.match(html, /prohibición estricta de subir a la tolva/i);
  assert.match(html, /NO APTO \(FALLA CRÍTICA\)/);

  const conduccionHtml = readFileSync(new URL('../apptolva_bitacora/evaluacion_apptolva.html', import.meta.url), 'utf8');
  assert.match(conduccionHtml, /id="btnTabGuide"/);
  assert.match(conduccionHtml, /#tabMobile,\s*#tabHistory,\s*#tabGuide/);
  assert.match(conduccionHtml, /class="tab-content no-print" id="tabGuide"/);

  const evaluacionesHtml = readFileSync(new URL('../apptolva_bitacora/evaluaciones.html', import.meta.url), 'utf8');
  assert.match(evaluacionesHtml, /id="btnAbrirGuiaMaster"/);
  assert.match(evaluacionesHtml, /<dialog id="guiaMasterDialog" closedby="any"/);
  assert.match(evaluacionesHtml, /guiaMasterDialog[^>]*class="no-print"/);
});
