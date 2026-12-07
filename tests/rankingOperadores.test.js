import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ESQUEMAS_OPERATIVOS,
  parsearCsvSamsara,
  parsearCsvVelocidadSamsara,
  calcularRankingSemanal,
  empatarOperadorPorNombre,
  filtrarSegmentoPorEvento,
  calcularCorteAnualVelocidad
} from '../apptolva_bitacora/js/rankingOperadores.js';

const CATALOGO_PRUEBA = {
  '228196': { nombre: 'CABAÑAS ELVIRA REYES' },
  '272019': { nombre: 'MORALES SOTO JOSE LUIS' },
  '272022': { nombre: 'HERNANDEZ TORRES HIPOLITO' },
  '227210': { nombre: 'RODRIGUEZ MARTINEZ WILMER' },
  '236019': { nombre: 'FAJARDO RUEDA ISMAEL' },
  '268953': { nombre: 'JIMENEZ FUENTES ERNESTO' },
  '262354': { nombre: 'GUTIERREZ REYES RODRIGO' },
  '221416': { nombre: 'SALAS DOMINGUEZ JOSE CARLOS' },
  '221417': { nombre: 'AMBROSIO SOLIS FRANCISCO ALBERTO' },
  '231782': { nombre: 'VALENZUELA ALEJANDRO VICTOR' },
  '275225': { nombre: 'CHAGALA REYES VICTOR' },
  '257715': { nombre: 'LAGUNES BARRADAS JORGE' },
  '288150': { nombre: 'DE DIOS LAZARO CARLOS DAVID' },
  '297285': { nombre: 'TOLEDO SANTIAGO ALEJANDRO' },
  '234380': { nombre: 'HERNANDEZ CERDA RAFAEL' },
  '262185': { nombre: 'JUNCO GONZALEZ KENI DANIEL' }
};

test('empata nombres de Samsara aunque cambie el orden o falten acentos', () => {
  assert.equal(empatarOperadorPorNombre('REYES CABAÑAS ELVIRA', CATALOGO_PRUEBA), '228196');
  assert.equal(empatarOperadorPorNombre('VICTOR ALEJANDRO VALENZUELA', CATALOGO_PRUEBA), '231782');
});

test('parsearCsvSamsara y parsearCsvVelocidadSamsara (Data 25) filtran por rango y descuentan por km/h', () => {
  const csvAlertas = [
    'Total de eventos,42,,,,,',
    'Unidad,Fecha y hora,Operador,Tipo de alerta,Comentarios,Evidencia fotográfica,Revisión',
    '02 DE NOVIEMBRE 2026,,,,,,',
    'T14138,2 de nov. de 2026 04:37,WILMER RODRIGUEZ MARTINEZ,CONDUCCIÓN DISTRAÍDA,OK,#VALUE!,No Aplica',
    'T14138,4 de nov. de 2026 11:33,REYES CABAÑAS ELVIRA,CONDUCCIÓN DISTRAÍDA,OK,#VALUE!,Aplica'
  ].join('\n');

  const csvData25 = [
    'Fecha del Evento,Horario,Economico,Operador,Flota,Velocidad,Semana,Nombre Operador,,',
    '10/30/2026,10:36:40 a. m.,T14132,OP-82837 -,PA CHAPO,92,44,Wilmer Rodriguez Martinez,#VALUE!,',
    '11/04/2026,12:29:44 a. m.,T14132,OP-82837 -,PA CHAPO,96,45,MORALES SOTO JOSE LUIS,#VALUE!,',
    '11/05/2026,07:40:27 p. m.,T14132,OP-82837 -,PA CHAPO,88,45,,,',
    '12/30/1899,12:00:00 AM,,,,,,,,'
  ].join('\n');

  const alertas = parsearCsvSamsara(csvAlertas, CATALOGO_PRUEBA);
  const velocidad = parsearCsvVelocidadSamsara(csvData25, CATALOGO_PRUEBA, {
    fechaInicio: '2026-11-02',
    fechaFin: '2026-11-08'
  });

  assert.equal(alertas.aplican, 1);
  assert.equal(alertas.eventosAplicables[0].descuento, 6);
  assert.equal(velocidad.totalRegistros, 1);
  assert.equal(velocidad.eventosVelocidad[0].noEmpleado, '272019');
  assert.equal(velocidad.eventosVelocidad[0].descuento, 7);
});

test('calcularRankingSemanal y filtrarSegmentoPorEvento ordenan por evento individual', () => {
  const ranking = calcularRankingSemanal({
    catalogoOperadores: CATALOGO_PRUEBA,
    esquemasPorEmpleado: {
      '228196': 'full_48h',
      '272019': 'full_48h',
      '272022': 'full_48h',
      '227210': 'full_24h',
      '236019': 'full_48h',
      '268953': 'full_48h',
      '262354': 'full_48h',
      '221416': 'full_48h',
      '221417': 'full_48h',
      '231782': 'sencillo_24h',
      '275225': 'sencillo_24h',
      '257715': 'sencillo_24h',
      '288150': 'sencillo_24h',
      '297285': 'sencillo_24h',
      '234380': 'sencillo_24h',
      '262185': 'excluido'
    },
    eventosAplicables: [{ noEmpleado: '228196', descuento: 6 }],
    eventosVelocidad: [{ noEmpleado: '272019', cantidad: 1, descuento: 7 }],
    checklistsPorEmpleado: { '221417': 4, '275225': 5 },
    bitacorasPorEmpleado: { '221417': 2, '275225': 5 }
  });

  assert.equal(ranking.full.totalOperadores, 9);
  assert.equal(ranking.full.topLimit, 5);
  assert.equal(ranking.sencillo.totalOperadores, 6);
  assert.equal(ranking.sencillo.topLimit, 3);

  const porVelocidad = filtrarSegmentoPorEvento(ranking.full, 'velocidad');
  assert.equal(porVelocidad.ultimos3[porVelocidad.ultimos3.length - 1].noEmpleado, '272019');

  const porAlertas = filtrarSegmentoPorEvento(ranking.full, 'samsara');
  assert.equal(porAlertas.ultimos3[porAlertas.ultimos3.length - 1].noEmpleado, '228196');
  assert.equal(ranking.esCorteParcial, false);
  assert.equal(ranking.pesoActivo, 100);
  assert.deepEqual(ranking.rubrosPendientes, []);
});

test('calcularRankingSemanal aplica prorrateo dinámico sobre base activa cuando falta CSV de Velocidad', () => {
  const ranking = calcularRankingSemanal({
    catalogoOperadores: {
      '100001': { nombre: 'OPERADOR A' },
      '100002': { nombre: 'OPERADOR B' }
    },
    esquemasPorEmpleado: {
      '100001': 'full_48h',
      '100002': 'full_24h'
    },
    eventosAplicables: [],
    eventosVelocidad: [],
    checklistsPorEmpleado: {
      '100001': 3, // 3/4 de 20 = 15 pts
      '100002': 2  // 2/5 de 20 = 8 pts
    },
    bitacorasPorEmpleado: {
      '100001': 2, // meta 2 -> 20 pts
      '100002': 2  // meta 5 -> 8 pts
    },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 },
    velocidadCargada: false
  });

  assert.equal(ranking.esCorteParcial, true);
  assert.equal(ranking.pesoActivo, 65);
  assert.deepEqual(ranking.rubrosPendientes, ['velocidad']);

  const opA = ranking.full.posiciones.find((op) => op.noEmpleado === '100001');
  const opB = ranking.full.posiciones.find((op) => op.noEmpleado === '100002');

  assert.equal(opA.rubros.samsara, 25);
  assert.equal(opA.rubros.bitacoras, 20);
  assert.equal(opA.rubros.checklists, 15);
  assert.equal(opA.rubros.velocidad, null);
  assert.equal(opA.total, 92.3);

  assert.equal(opB.rubros.samsara, 25);
  assert.equal(opB.rubros.bitacoras, 8);
  assert.equal(opB.rubros.checklists, 8);
  assert.equal(opB.rubros.velocidad, null);
  assert.equal(opB.total, 63.1);

  const filtroVel = filtrarSegmentoPorEvento(ranking.full, 'velocidad', {
    rubrosPendientes: ranking.rubrosPendientes
  });
  assert.equal(filtroVel.pendiente, true);
  assert.equal(filtroVel.rubroPendiente, 'velocidad');
  assert.equal(filtroVel.posiciones.length, 0);

  const filtroChk = filtrarSegmentoPorEvento(ranking.full, 'checklists', {
    rubrosPendientes: ranking.rubrosPendientes
  });
  assert.equal(filtroChk.pendiente, false);
  assert.equal(filtroChk.posiciones[0].noEmpleado, '100001');
  assert.equal(filtroChk.posiciones[1].noEmpleado, '100002');
});

test('calcularRankingSemanal aplica prorrateo dinámico cuando falta CSV de Alertas Samsara', () => {
  const ranking = calcularRankingSemanal({
    catalogoOperadores: {
      '100001': { nombre: 'OPERADOR A' },
      '100002': { nombre: 'OPERADOR B' }
    },
    esquemasPorEmpleado: {
      '100001': 'full_48h',
      '100002': 'full_48h'
    },
    eventosAplicables: [],
    eventosVelocidad: [{ noEmpleado: '100002', cantidad: 1, descuento: 10 }],
    checklistsPorEmpleado: { '100001': 4, '100002': 4 },
    bitacorasPorEmpleado: { '100001': 2, '100002': 2 },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 },
    samsaraCargada: false,
    velocidadCargada: true
  });

  assert.equal(ranking.esCorteParcial, true);
  assert.equal(ranking.pesoActivo, 75);
  assert.deepEqual(ranking.rubrosPendientes, ['samsara']);

  const opA = ranking.full.posiciones.find((op) => op.noEmpleado === '100001');
  const opB = ranking.full.posiciones.find((op) => op.noEmpleado === '100002');

  assert.equal(opA.rubros.samsara, null);
  assert.equal(opA.total, 100);
  assert.equal(opB.rubros.samsara, null);
  assert.equal(opB.total, 86.7);

  const filtroSam = filtrarSegmentoPorEvento(ranking.full, 'samsara', {
    rubrosPendientes: ranking.rubrosPendientes
  });
  assert.equal(filtroSam.pendiente, true);
  assert.equal(filtroSam.rubroPendiente, 'samsara');
});

test('calcularRankingSemanal expone esquemaId, esquemaEtiqueta, metaChecklists y metaBitacoras por operador', () => {
  const ranking = calcularRankingSemanal({
    catalogoOperadores: {
      '100001': { nombre: 'OPERADOR FULL 48H' },
      '100002': { nombre: 'OPERADOR FULL 24H' },
      '100003': { nombre: 'OPERADOR SENCILLO 24H' }
    },
    esquemasPorEmpleado: {
      '100001': 'full_48h',
      '100002': 'full_24h',
      '100003': 'sencillo_24h'
    },
    checklistsPorEmpleado: {
      '100001': 4,
      '100002': 4,
      '100003': 5
    },
    bitacorasPorEmpleado: {
      '100001': 2,
      '100002': 4,
      '100003': 5
    },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 }
  });

  const op48 = ranking.full.posiciones.find((op) => op.noEmpleado === '100001');
  const op24 = ranking.full.posiciones.find((op) => op.noEmpleado === '100002');
  const opSencillo = ranking.sencillo.posiciones.find((op) => op.noEmpleado === '100003');

  assert.equal(op48.esquemaId, 'full_48h');
  assert.equal(op48.esquemaEtiqueta, 'Full 48x48 (Zona Larga)');
  assert.equal(op48.metaChecklists, 4);
  assert.equal(op48.metricas.metaChecklists, 4);
  assert.equal(op48.metaBitacoras, 2);
  assert.equal(op48.metricas.metaBitacoras, 2);
  assert.equal(op48.rubros.checklists, 20);

  assert.equal(op24.esquemaId, 'full_24h');
  assert.equal(op24.esquemaEtiqueta, 'Full 24h');
  assert.equal(op24.metaChecklists, 5);
  assert.equal(op24.metricas.metaChecklists, 5);
  assert.equal(op24.metaBitacoras, 5);
  assert.equal(op24.metricas.metaBitacoras, 5);
  assert.equal(op24.rubros.bitacoras, 16);
  assert.equal(op24.rubros.checklists, 16);

  assert.equal(opSencillo.esquemaId, 'sencillo_24h');
  assert.equal(opSencillo.esquemaEtiqueta, 'Articulado Sencillo 24h');
  assert.equal(opSencillo.metaChecklists, 5);
  assert.equal(opSencillo.metricas.metaChecklists, 5);
  assert.equal(opSencillo.metaBitacoras, 5);
  assert.equal(opSencillo.metricas.metaBitacoras, 5);
});

test('fija metaBitacorasSemana por esquema sin reducirla por checklists y aplica tope al 100%', () => {
  assert.equal(ESQUEMAS_OPERATIVOS.full_48h.metaBitacorasSemana, 2);
  assert.equal(ESQUEMAS_OPERATIVOS.full_24h.metaBitacorasSemana, 5);
  assert.equal(ESQUEMAS_OPERATIVOS.sencillo_24h.metaBitacorasSemana, 5);

  const ranking = calcularRankingSemanal({
    catalogoOperadores: {
      '200001': { nombre: 'OPERADOR FULL 24H UNO' },
      '200002': { nombre: 'OPERADOR FULL 48H EXTRA' }
    },
    esquemasPorEmpleado: {
      '200001': 'full_24h',
      '200002': 'full_48h'
    },
    checklistsPorEmpleado: {
      '200001': 1,
      '200002': 4
    },
    bitacorasPorEmpleado: {
      '200001': 1,
      '200002': 3
    },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 }
  });

  const op24 = ranking.full.posiciones.find((op) => op.noEmpleado === '200001');
  const op48 = ranking.full.posiciones.find((op) => op.noEmpleado === '200002');

  assert.equal(op24.metaBitacoras, 5);
  assert.equal(op24.metricas.metaBitacoras, 5);
  assert.equal(op24.rubros.bitacoras, 4);

  assert.equal(op48.metaBitacoras, 2);
  assert.equal(op48.metricas.metaBitacoras, 2);
  assert.equal(op48.rubros.bitacoras, 20);
});

test('desempata por seguridad vial, volumen documental, menor incidencia y nombre al final', () => {
  // Caso principal: empate en total (100 pts), gana mayor volumen de documentos aunque su apellido vaya después
  const empateVolumen = calcularRankingSemanal({
    catalogoOperadores: {
      '300001': { nombre: 'AGUILAR PEREZ JUAN' },
      '300002': { nombre: 'ZAVALA TORRES PEDRO' }
    },
    esquemasPorEmpleado: {
      '300001': 'full_48h', // 4 checklists + 2 bitácoras = 6 docs -> 100 pts
      '300002': 'full_24h'  // 5 checklists + 5 bitácoras = 10 docs -> 100 pts
    },
    checklistsPorEmpleado: { '300001': 4, '300002': 5 },
    bitacorasPorEmpleado: { '300001': 2, '300002': 5 },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 }
  });

  assert.equal(empateVolumen.full.posiciones[0].total, 100);
  assert.equal(empateVolumen.full.posiciones[1].total, 100);
  assert.equal(empateVolumen.full.posiciones[0].noEmpleado, '300002');
  assert.equal(empateVolumen.full.posiciones[1].noEmpleado, '300001');

  // También aplica en filtros individuales cuando empatan en el rubro principal
  const filtroVel = filtrarSegmentoPorEvento(empateVolumen.full, 'velocidad');
  assert.equal(filtroVel.posiciones[0].noEmpleado, '300002');

  // Jerarquía completa: 1) Seguridad Vial, 2) Documentos, 3) Menos incidencias, 4) Nombre
  const jerarquia = calcularRankingSemanal({
    catalogoOperadores: {
      '400001': { nombre: 'ALVAREZ UNO' },     // 92 pts: SegVial 52 (1 alerta -8), docs 10 (full_24h 5+5)
      '400002': { nombre: 'ZUNIGA DOS' },      // 92 pts: SegVial 60 (limpio), docs 8 (full_24h 5 chk + 3 bit -> 20+12=32)
      '400003': { nombre: 'BENITEZ TRES' },    // 80 pts: SegVial 40 (5 excesos leves = -20), docs 10
      '400004': { nombre: 'ZAMORA CUATRO' },   // 80 pts: SegVial 40 (2 alertas móvil = -20), docs 10 (menos incidencias: 2 vs 5)
      '400005': { nombre: 'MORALES CINCO' },   // 80 pts: SegVial 40 (2 alertas móvil = -20), docs 10 (empate total -> alfabético antes de ZAMORA)
    },
    esquemasPorEmpleado: {
      '400001': 'full_24h',
      '400002': 'full_24h',
      '400003': 'full_24h',
      '400004': 'full_24h',
      '400005': 'full_24h'
    },
    eventosAplicables: [
      { noEmpleado: '400001', descuento: 8 },
      { noEmpleado: '400004', descuento: 10 },
      { noEmpleado: '400004', descuento: 10 },
      { noEmpleado: '400005', descuento: 10 },
      { noEmpleado: '400005', descuento: 10 }
    ],
    eventosVelocidad: [
      { noEmpleado: '400003', cantidad: 5, descuento: 20 }
    ],
    checklistsPorEmpleado: {
      '400001': 5,
      '400002': 5,
      '400003': 5,
      '400004': 5,
      '400005': 5
    },
    bitacorasPorEmpleado: {
      '400001': 5,
      '400002': 3,
      '400003': 5,
      '400004': 5,
      '400005': 5
    },
    pesos: { samsara: 25, velocidad: 35, bitacoras: 20, checklists: 20 }
  });

  assert.deepEqual(
    jerarquia.full.posiciones.map((op) => op.noEmpleado),
    ['400002', '400001', '400005', '400004', '400003']
  );
});
test('calcularCorteAnualVelocidad separa cortes, ordena y descarta filas inválidas', () => {
  const catalogo = { A1: { nombre: 'ALFA UNO' }, B2: { nombre: 'BETA DOS' }, C3: { nombre: 'CHARLIE TRES' } };
  const csv = [
    'Fecha del evento,Semana,Nombre Operador,Velocidad',
    '03/10/2026,10,ALFA UNO,90',
    '11/03/2026,45,BETA DOS,101',
    '11/04/2026,45,BETA DOS,96',
    '11/05/2026,46,ALFA UNO,89',
    '11/06/2026,46,SIN CONDUCTOR,99',
    '12/30/1899,0,BETA DOS,120'
  ].join('\n');
  const r = calcularCorteAnualVelocidad({ csvTexto: csv, catalogoOperadores: catalogo, esquemasPorEmpleado: { C3: 'sencillo_24h' } });

  assert.equal(r.descartadosFechaInvalida, 1);
  assert.equal(r.anual.resumen.totalEventos, 5);
  assert.equal(r.anual.resumen.eventosSinOperador, 1);
  assert.equal(r.anual.resumen.eventosIdentificados, 4);
  assert.equal(r.anual.resumen.criticos, 1);
  assert.equal(r.segundoSemestre.resumen.totalEventos, 4);
  assert.equal(r.segundoSemestre.resumen.semanaMin, 45);
  assert.deepEqual(r.mesesDisponibles, ['2026-03', '2026-11']);
  assert.equal(r.porMes['2026-11'].resumen.totalEventos, 4);
  assert.equal(r.porMes['2026-03'].full.find((o) => o.noEmpleado === 'A1').totalEventos, 1);

  assert.deepEqual(r.anual.full.map((o) => o.noEmpleado), ['A1', 'B2']);
  assert.equal(r.anual.full[1].penalizacionAcumulada, 17);
  assert.equal(r.anual.sencillo[0].noEmpleado, 'C3');
  assert.equal(r.anual.sencillo[0].totalEventos, 0);
  assert.deepEqual(r.segundoSemestre.full.map((o) => o.noEmpleado), ['A1', 'B2']);
  assert.equal(r.porMes['2026-11'].sencillo.length, 1);
});

test('calcularCorteAnualVelocidad deja a quien no tiene eventos arriba y excluye esquema excluido', () => {
  const catalogo = { A1: { nombre: 'ALFA UNO' }, B2: { nombre: 'BETA DOS' }, C3: { nombre: 'CHARLIE TRES' } };
  const csv = 'Fecha del evento,Semana,Nombre Operador,Velocidad\n05/05/2026,19,ALFA UNO,100\n';
  const r = calcularCorteAnualVelocidad({ csvTexto: csv, catalogoOperadores: catalogo, esquemasPorEmpleado: { C3: 'excluido' } });
  assert.deepEqual(r.anual.full.map((o) => o.noEmpleado), ['B2', 'A1']);
  assert.equal(r.segundoSemestre.full[1].totalEventos, 0);
  assert.equal(r.segundoSemestre.resumen.totalEventos, 0);
});
