import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ZONA_HORARIA_MX,
  MODOS_PERIODO_DASHBOARD,
  claveDiaLocalMX,
  claveMesLocalMX,
  obtenerMesActualMX,
  etiquetaMesMX,
  resolverRangoPeriodo,
  estaEnRangoPeriodo,
  esAnteriorAlInicioDelMes,
  filtrarChecklistsPorPeriodo,
  filtrarOrdenesPorPeriodo,
  calcularDeudaTecnicaMesesAnteriores,
  generarOpcionesMeses,
  diasVentanaRequeridosParaPeriodo
} from '../apptolva_bitacora/js/dashboardPeriodo.js';

test('usa siempre fecha local de México (America/Mexico_City) sin desfase UTC', () => {
  assert.equal(ZONA_HORARIA_MX, 'America/Mexico_City');
  // 2026-12-01T03:00:00Z en Ciudad de México (UTC-6) sigue siendo 30 de noviembre 21:00
  assert.equal(claveDiaLocalMX('2026-12-01T03:00:00Z'), '2026-11-30');
  assert.equal(claveMesLocalMX('2026-12-01T03:00:00Z'), '2026-11');
  assert.equal(obtenerMesActualMX('2026-12-01T03:00:00Z'), '2026-11');

  // 2026-12-01T06:00:00Z en Ciudad de México ya es 1 de diciembre 00:00
  assert.equal(claveDiaLocalMX('2026-12-01T06:00:00Z'), '2026-12-01');
  assert.equal(claveMesLocalMX('2026-12-01T06:00:00Z'), '2026-12');

  // Fechas calendario puras (ej. fecha_realizacion = "2026-12-01") no deben desplazarse al día anterior
  assert.equal(claveDiaLocalMX('2026-12-01'), '2026-12-01');
  assert.equal(claveDiaLocalMX('01/12/2026'), '2026-12-01');
  assert.equal(claveDiaLocalMX('2026-02-30'), '');
});

test('resolverRangoPeriodo calcula mes actual, últimos 30 días, histórico y mes específico', () => {
  // 2026-12-04T04:00:00Z = 2026-12-03 22:00 en MX
  const ahora = '2026-12-04T04:00:00Z';

  const mesActual = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.MES_ACTUAL }, ahora);
  assert.equal(mesActual.esMensual, true);
  assert.equal(mesActual.mesClave, '2026-12');
  assert.equal(mesActual.inicioClave, '2026-12-01');
  assert.equal(mesActual.finClave, '2026-12-31');
  assert.equal(mesActual.etiqueta, 'Mes actual (Diciembre 2026)');
  assert.equal(mesActual.hoyClave, '2026-12-03');

  const ultimos30 = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.ULTIMOS_30_DIAS }, ahora);
  assert.equal(ultimos30.esMensual, false);
  assert.equal(ultimos30.inicioClave, '2026-11-04');
  assert.equal(ultimos30.finClave, '2026-12-03');
  assert.equal(ultimos30.etiqueta, 'Últimos 30 días');

  const historico = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.HISTORICO }, ahora);
  assert.equal(historico.esMensual, false);
  assert.equal(historico.inicioClave, '');
  assert.equal(historico.finClave, '');
  assert.equal(historico.etiqueta, 'Histórico completo');

  const febBisiesto = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.MES_ESPECIFICO, mes: '2024-02' }, ahora);
  assert.equal(febBisiesto.esMensual, true);
  assert.equal(febBisiesto.inicioClave, '2024-02-01');
  assert.equal(febBisiesto.finClave, '2024-02-29');
  assert.equal(febBisiesto.etiqueta, 'Febrero 2024');
  assert.equal(etiquetaMesMX('2026-11'), 'Noviembre 2026');

  // Mes inválido cae de manera segura al mes actual MX
  const invalido = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.MES_ESPECIFICO, mes: '2026-13' }, ahora);
  assert.equal(invalido.mesClave, '2026-12');
  assert.ok(diasVentanaRequeridosParaPeriodo(febBisiesto, ahora) > 1000);
});

test('filtrarChecklistsPorPeriodo y filtrarOrdenesPorPeriodo separan honestamente actividad del periodo', () => {
  const rangoDic = resolverRangoPeriodo(
    { modo: MODOS_PERIODO_DASHBOARD.MES_ACTUAL },
    '2026-12-15T18:00:00Z'
  );

  const checklists = [
    { id: 'c-nov-limite', createdAt: '2026-12-01T04:59:00Z' }, // 30 nov 22:59 MX -> fuera de dic
    { id: 'c-dic-1', createdAt: '2026-12-01T06:01:00Z' },      // 01 dic 00:01 MX -> dentro
    { id: 'c-dic-2', createdAt: '2026-12-10T15:00:00Z' }       // 10 dic MX -> dentro
  ];
  const checklistsDic = filtrarChecklistsPorPeriodo(checklists, rangoDic);
  assert.deepEqual(checklistsDic.map((c) => c.id), ['c-dic-1', 'c-dic-2']);

  const ordenes = [
    // Abierta en nov y sigue abierta -> NO es actividad de dic (es deuda técnica)
    { id: 'ot-nov-abierta', unidad: '14132', estatus: 'EN PROCESO', fecha_apertura: '2026-11-20T15:00:00Z' },
    // Abierta en nov, pero CERRADA en dic -> cuenta en cerradasEnPeriodo de dic, no en creadasEnPeriodo
    { id: 'ot-nov-cerrada-dic', unidad: '14133', estatus: 'CERRADA', fecha_apertura: '2026-11-25T15:00:00Z', cerrada_at: '2026-12-02T16:00:00Z' },
    // Abierta en nov y cerrada con fecha_realizacion pura "2026-12-01" -> cuenta en cerradasEnPeriodo de dic
    { id: 'ot-nov-term-dic', unidad: '14134', estatus: 'TERMINADA', fecha_apertura: '2026-11-28T15:00:00Z', fecha_realizacion: '2026-12-01' },
    // Abierta en dic y aún abierta -> cuenta en creadas y abiertas de dic
    { id: 'ot-dic-nueva', unidad: '14135', estatus: 'NUEVA', fecha_apertura: '2026-12-03T12:00:00Z' },
    // Abierta y cerrada en dic -> cuenta en creadas y cerradas de dic
    { id: 'ot-dic-cerrada', unidad: '14136', estatus: 'CERRADA', fecha_apertura: '2026-12-04T12:00:00Z', cerrada_at: '2026-12-05T18:00:00Z' }
  ];

  const res = filtrarOrdenesPorPeriodo(ordenes, rangoDic);
  assert.deepEqual(res.creadasEnPeriodo.map((o) => o.id), ['ot-dic-nueva', 'ot-dic-cerrada']);
  assert.deepEqual(res.abiertasEnPeriodo.map((o) => o.id), ['ot-dic-nueva']);
  assert.deepEqual(res.cerradasEnPeriodo.map((o) => o.id), ['ot-nov-cerrada-dic', 'ot-nov-term-dic', 'ot-dic-cerrada']);
  assert.deepEqual(res.abiertasTotales.map((o) => o.id), ['ot-nov-abierta', 'ot-dic-nueva']);

  // En histórico completo entra todo
  const rangoHist = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.HISTORICO }, '2026-12-15T18:00:00Z');
  assert.equal(estaEnRangoPeriodo('2025-01-01T12:00:00Z', rangoHist), true);
  assert.equal(filtrarChecklistsPorPeriodo(checklists, rangoHist).length, 3);
});

test('calcularDeudaTecnicaMesesAnteriores calcula fallas SIN OT y OTs abiertas previas al mes', () => {
  const rangoDic = resolverRangoPeriodo(
    { modo: MODOS_PERIODO_DASHBOARD.MES_ACTUAL },
    '2026-12-03T20:00:00Z'
  );

  // Límite horario MX: 2026-12-01T02:00:00Z es 30 nov 20:00 MX -> previo al inicio de diciembre
  assert.equal(esAnteriorAlInicioDelMes('2026-12-01T02:00:00Z', rangoDic), true);
  assert.equal(esAnteriorAlInicioDelMes('2026-12-01T06:00:00Z', rangoDic), false);

  const fallasSinOtPendientes = [
    // Falla física 1: reportada en noviembre y repetida en diciembre -> sigue siendo 1 falla de arrastre
    {
      claveFalla: '14137|tracto|frenos|abs',
      reporte: { id: 'r1', createdAt: '2026-11-22T15:00:00Z' },
      falla: { unidad: '14137', sistema: 'FRENOS', itemReportado: 'ABS' }
    },
    {
      claveFalla: '14137|tracto|frenos|abs',
      reporte: { id: 'r2', createdAt: '2026-12-02T15:00:00Z' },
      falla: { unidad: '14137', sistema: 'FRENOS', itemReportado: 'ABS' }
    },
    // Falla física 2: creada en el límite horario MX (30 nov 22:00 MX) -> arrastre
    {
      claveFalla: '14096|tolva1|hidraulico|manguera',
      reporte: { id: 'r3', createdAt: '2026-12-01T04:00:00Z' },
      falla: { unidad: '14096', sistema: 'HIDRAULICO', itemReportado: 'Manguera' }
    },
    // Falla física 3: creada ya en diciembre -> NO es arrastre
    {
      claveFalla: '14150|dolly|electrico|plafon',
      reporte: { id: 'r4', createdAt: '2026-12-02T14:00:00Z' },
      falla: { unidad: '14150', sistema: 'ELECTRICO', itemReportado: 'Plafón' }
    }
  ];

  const ordenes = [
    { id: 'ot-1', unidad: '14137', estatus: 'NUEVA', fecha_apertura: '2026-11-10T12:00:00Z' },
    { id: 'ot-2', unidad: '14138', estatus: 'EN PROCESO', fecha_apertura: '2026-11-29T18:00:00Z' },
    { id: 'ot-3', unidad: '14139', estatus: 'ASIGNADA', fecha_apertura: '2026-12-01T02:30:00Z' }, // 30 nov MX
    { id: 'ot-4', unidad: '14140', estatus: 'PENDIENTE REFACCION', fecha_apertura: '2026-10-15T12:00:00Z' },
    { id: 'ot-5', unidad: '14141', estatus: 'CERRADA', fecha_apertura: '2026-11-05T12:00:00Z' },
    { id: 'ot-6', unidad: '14142', estatus: 'TERMINADA', fecha_apertura: '2026-11-06T12:00:00Z' },
    { id: 'ot-7', unidad: '14143', estatus: 'NUEVA', fecha_apertura: '2026-12-01T12:00:00Z' } // ya de diciembre
  ];

  const deuda = calcularDeudaTecnicaMesesAnteriores({
    fallasSinOtPendientes,
    ordenes,
    rango: rangoDic
  });

  assert.equal(deuda.aplica, true);
  assert.equal(deuda.inicioMesClave, '2026-12-01');
  assert.equal(deuda.fallasSinOt, 2);
  assert.equal(deuda.incidenciasSinOt, 2);
  assert.equal(deuda.unidadesConFallasSinOt, 2);
  assert.equal(deuda.otAbiertas, 4);
  assert.equal(deuda.unidadesConOtAbiertas, 4);
  assert.deepEqual(deuda.ordenesAbiertas.map((o) => o.id), ['ot-1', 'ot-2', 'ot-3', 'ot-4']);
  assert.deepEqual(deuda.porEstatusOt, {
    NUEVA: 1,
    'EN PROCESO': 1,
    ASIGNADA: 1,
    'PENDIENTE REFACCION': 1
  });

  // En Últimos 30 días o Histórico completo el banner de arrastre mensual no aplica
  const rango30 = resolverRangoPeriodo({ modo: MODOS_PERIODO_DASHBOARD.ULTIMOS_30_DIAS }, '2026-12-03T20:00:00Z');
  const deuda30 = calcularDeudaTecnicaMesesAnteriores({ fallasSinOtPendientes, ordenes, rango: rango30 });
  assert.equal(deuda30.aplica, false);
  assert.equal(deuda30.fallasSinOt, 0);
  assert.equal(deuda30.otAbiertas, 0);
});

test('generarOpcionesMeses genera meses YYYY-MM ordenados e incluye fechas históricas', () => {
  const opciones = generarOpcionesMeses({
    ahora: '2026-12-03T18:00:00Z',
    mesesMinimos: 6,
    fechasExtras: ['2025-08-15T12:00:00Z', '2026-12-01T12:00:00Z']
  });
  assert.equal(opciones[0].value, '2026-12');
  assert.equal(opciones[0].label, 'Diciembre 2026 (2026-12)');
  assert.ok(opciones.some((o) => o.value === '2026-07'));
  assert.ok(opciones.some((o) => o.value === '2025-08'));
  assert.equal(opciones.length, 7);
});

test('admin.html y sw.js integran filtro de periodo, banner obligatorio de deuda técnica y caché actualizada', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  assert.match(html, /import \* as dashboardPeriodo from "\.\/js\/dashboardPeriodo\.js";/);
  assert.match(html, /id="dashPeriodoTipo"/);
  assert.match(html, /value="mes_actual"/);
  assert.match(html, /value="ultimos_30_dias"/);
  assert.match(html, /value="historico"/);
  assert.match(html, /value="mes_especifico"/);
  assert.match(html, /id="dashPeriodoMes"/);

  // Banner fijo y obligatorio para todos los roles (sin btn-accion-admin ni botón de ocultar)
  const inicioBanner = html.indexOf('id="bannerDeudaTecnica"');
  const finBanner = html.indexOf('</section>', inicioBanner);
  assert.ok(inicioBanner >= 0 && finBanner > inicioBanner);
  const bloqueBanner = html.slice(inicioBanner, finBanner);
  assert.doesNotMatch(bloqueBanner, /btn-accion-admin/);
  assert.match(bloqueBanner, /Deuda Técnica \/ Arrastre de Meses Anteriores/);
  assert.match(bloqueBanner, /id="deudaFallasSinOt"/);
  assert.match(bloqueBanner, /id="deudaOtAbiertas"/);
  assert.match(bloqueBanner, /id="btnDeudaIrFallas"/);
  assert.match(bloqueBanner, /id="btnDeudaIrOrdenes"/);

  // cargarFallas() no debe filtrarse por el periodo del Dashboard
  const inicioFallas = html.indexOf('    async function cargarFallas() {');
  const finFallas = html.indexOf('    // CARGA DE ÓRDENES DE TRABAJO', inicioFallas);
  assert.ok(inicioFallas >= 0 && finFallas > inicioFallas);
  assert.doesNotMatch(html.slice(inicioFallas, finFallas), /dashboardPeriodo|dashPeriodo/);

  // sw.js versionado y precacheando el nuevo módulo
  const sw = readFileSync(new URL('../apptolva_bitacora/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /const CACHE_VERSION = "v170";/);
  assert.match(sw, /"\.\/js\/dashboardPeriodo\.js"/);
});
