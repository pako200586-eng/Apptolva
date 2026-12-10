import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as catalogoEquipos from '../apptolva_bitacora/js/catalogoEquipos.js';
import {
  construirActualizacionCierreOT,
  esOrdenAbierta,
  extraerRegistrosJsonCierres,
  fechaHoyLocalMX,
  normalizarFechaRealizacionMX,
  normalizarRegistroCierre,
  normalizarUnidadOT,
  SUPERVISORES_OT,
  SUPERVISOR_POR_DEFECTO,
  construirOTDirecta,
  supervisorOficial,
  tipoEquipoDeUnidad,
  planearImportacionCierresOT,
  puedeEliminarOT
} from '../apptolva_bitacora/js/importarCierresOT.js';
import { ZONA_HORARIA_MX } from '../apptolva_bitacora/js/pendientesFallas.js';

test('normalizes unit ids, keywords, and Mexico City local realization dates', () => {
  assert.equal(normalizarUnidadOT(' T14096 '), '14096');
  assert.equal(normalizarUnidadOT('Tolva 14110'), '14110');
  assert.equal(normalizarUnidadOT('Tolva 1 14110'), '14110');
  assert.equal(normalizarUnidadOT('Tolva 2: 14096'), '14096');
  assert.equal(normalizarUnidadOT('Tracto 14132'), '14132');
  assert.equal(normalizarUnidadOT('S/N'), '');

  // 2026-11-28T01:30:00Z = 2026-11-27 19:30 America/Mexico_City
  const nocheMx = '2026-11-28T01:30:00Z';
  assert.equal(fechaHoyLocalMX(nocheMx, ZONA_HORARIA_MX), '2026-11-27');
  assert.equal(normalizarFechaRealizacionMX('', nocheMx, ZONA_HORARIA_MX), '2026-11-27');
  assert.equal(normalizarFechaRealizacionMX('27/11/2026', nocheMx, ZONA_HORARIA_MX), '2026-11-27');
  assert.equal(normalizarFechaRealizacionMX('2026-11-25', nocheMx, ZONA_HORARIA_MX), '2026-11-25');
  assert.equal(normalizarFechaRealizacionMX('2026-02-31', nocheMx, ZONA_HORARIA_MX), '');

  const reg = normalizarRegistroCierre({
    unidad: 'T14096',
    palabrasClave: 'fuga de aire, balatas ; manguera',
    sistemas: 'FRENOS',
    mecanico: 'Carlos Ruiz',
    supervisor: 'Luis Antonio Alvarado Aquino',
    fechaRealizacion: '2026-11-27',
    comentariosEjecutor: 'Se cambió manguera y se ajustaron balatas',
    evidencia: 'Foto WhatsApp taller'
  });
  assert.equal(reg.unidad, '14096');
  assert.deepEqual(reg.palabrasClave, ['fuga de aire', 'balatas', 'manguera']);
  assert.deepEqual(reg.sistemas, ['FRENOS']);
  assert.equal(reg.mecanico, 'Carlos Ruiz');
  assert.equal(reg.supervisor, 'Luis Antonio Alvarado Aquino');
  assert.equal(reg.evidencia, 'Foto WhatsApp taller');
});

test('extracts JSON repair arrays and rejects invalid or empty payloads', () => {
  assert.equal(extraerRegistrosJsonCierres('[{"unidad":"14096"}]').length, 1);
  assert.equal(extraerRegistrosJsonCierres({ cierres: [{ unidad: '14096' }] }).length, 1);
  assert.equal(extraerRegistrosJsonCierres({ registros: [{ unidad: '14096' }] }).length, 1);
  assert.throws(() => extraerRegistrosJsonCierres(''), /vacío/);
  assert.throws(() => extraerRegistrosJsonCierres('{mal'), /JSON válido/);
  assert.throws(() => extraerRegistrosJsonCierres('[]'), /no contiene registros/);
  assert.throws(() => extraerRegistrosJsonCierres('{"otro":1}'), /arreglo/);
});

test('plans JSON batch import into (a) close open OT, (b) create & close new OT, and (c) unmatched', () => {
  const ordenes = [
    {
      id: 'ot-579',
      folio_ot: 579,
      unidad: '14132',
      estatus: 'EN PROCESO',
      sistema: 'FRENOS',
      descripcion_falla: 'Tracto 14132 | FRENOS: Fuga de aire en cámara trasera',
      fecha_apertura: '2026-11-20T15:00:00Z',
      payload: { fallas: [{ sistema: 'FRENOS', itemReportado: 'Fuga de aire en cámara trasera', economico_componente: '14132' }] }
    },
    {
      id: 'ot-500-cerrada',
      folio_ot: 500,
      unidad: '14096',
      estatus: 'CERRADA',
      sistema: 'SISTEMA HIDRÁULICO',
      descripcion_falla: 'Tolva 14096 | SISTEMA HIDRÁULICO: Motor de arrastre tira aceite',
      fecha_apertura: '2026-11-10T15:00:00Z'
    }
  ];

  const gruposPendientes = [
    {
      firma: '["14096","TOLVA2","SISTEMA HIDRAULICO","MOTOR DE ARRASTRE TIRA ACEITE"]',
      unidad: '14096',
      componenteKey: 'tolva2',
      componente: '2da TOLVA',
      sistema: 'SISTEMA HIDRÁULICO',
      item: 'Motor de arrastre tira aceite',
      descripcion: 'Motor de arrastre tira aceite',
      reportes: [{ reporte: { id: 'rep-1', folio: 'F-3100', createdAt: '2026-11-24T15:00:00Z' }, falla: {} }]
    },
    {
      firma: '["14096","TOLVA2","ELECTRICO","PLAFON TRASERO FUNDIDO"]',
      unidad: '14096',
      componenteKey: 'tolva2',
      componente: '2da TOLVA',
      sistema: 'ELÉCTRICO',
      item: 'Plafón trasero fundido',
      descripcion: 'Plafón trasero fundido',
      reportes: [{ reporte: { id: 'rep-2', folio: 'F-3105', createdAt: '2026-11-25T15:00:00Z' }, falla: {} }]
    }
  ];

  assert.equal(esOrdenAbierta(ordenes[0]), true);
  assert.equal(esOrdenAbierta(ordenes[1]), false);

  const plan = planearImportacionCierresOT({
    ordenesAbiertas: ordenes,
    gruposPendientes,
    ahora: '2026-11-28T01:30:00Z',
    registros: [
      // (a) Cierra OT-579 abierta existente
      {
        unidad: '14132',
        palabrasClave: ['fuga de aire', 'camara'],
        sistemas: ['FRENOS'],
        mecanico: 'Luis Gómez',
        fechaRealizacion: '2026-11-27',
        comentariosEjecutor: 'Se cambió rotochamber trasero'
      },
      // (a) Duplicado a la misma OT-579 -> queda desmarcado por defecto con aviso
      {
        unidad: '14132',
        palabrasClave: 'fuga aire',
        mecanico: 'Luis Gómez',
        fechaRealizacion: '2026-11-27',
        comentariosEjecutor: 'Ajuste adicional'
      },
      // (b) La OT-500 de 14096 ya está cerrada, pero sí hay falla SIN OT pendiente de hidráulico
      {
        unidad: 'T14096',
        palabrasClave: ['aceite', 'arrastre'],
        sistemas: ['HIDRÁULICO'],
        mecanico: 'Mario Díaz',
        supervisor: 'Luis Antonio Alvarado Aquino',
        fechaRealizacion: '2026-11-27',
        comentariosEjecutor: 'Se cambiaron sellos del motor de arrastre',
        evidencia: 'Foto #44'
      },
      // (c) Sin coincidencia: falla distinta en 14096 que no existe ni en OT ni en SIN OT
      {
        unidad: '14096',
        palabrasClave: ['parabrisas'],
        mecanico: 'Mario Díaz',
        fechaRealizacion: '2026-11-27',
        comentariosEjecutor: 'Cambio de parabrisas'
      },
      // (c) Sin coincidencia: unidad inexistente
      {
        unidad: '99999',
        palabrasClave: ['llanta'],
        mecanico: 'Mario Díaz',
        fechaRealizacion: '2026-11-27',
        comentariosEjecutor: 'Cambio de llanta'
      }
    ]
  });

  assert.equal(plan.totales.total, 5);
  assert.equal(plan.cerrarOT.length, 2);
  assert.equal(plan.cerrarOT[0].orden.id, 'ot-579');
  assert.equal(plan.cerrarOT[0].seleccionadaPorDefecto, true);
  assert.equal(plan.cerrarOT[1].orden.id, 'ot-579');
  assert.equal(plan.cerrarOT[1].duplicadaEnLote, true);
  assert.equal(plan.cerrarOT[1].seleccionadaPorDefecto, false);

  assert.equal(plan.crearYCerrarOT.length, 1);
  assert.equal(plan.crearYCerrarOT[0].grupos.length, 1);
  assert.equal(plan.crearYCerrarOT[0].grupos[0].sistema, 'SISTEMA HIDRÁULICO');
  assert.equal(plan.crearYCerrarOT[0].resumenFallas.cantidadFolios, 1);

  assert.equal(plan.sinCoincidencia.length, 2);
  assert.match(plan.sinCoincidencia[0].motivo, /14096/);
  assert.match(plan.sinCoincidencia[1].motivo, /99999/);
});

test('construirActualizacionCierreOT preserves assigned mechanic when left blank and appends evidence', () => {
  const ordenExistente = {
    electromecanico: 'Juan Mecánico',
    supervisor_mantenimiento: 'Luis Antonio Alvarado Aquino',
    comentarios_ejecutor: 'Diagnóstico previo'
  };

  const conservando = construirActualizacionCierreOT(ordenExistente, {
    fechaRealizacion: '2026-11-27',
    mecanico: '',
    conservarMecanicoSiVacio: true,
    comentariosEjecutor: 'Reparación terminada',
    evidencia: 'Foto taller 1'
  }, { ahora: '2026-11-28T01:30:00Z' });

  assert.equal(conservando.electromecanico, 'Juan Mecánico');
  assert.equal(conservando.supervisor_mantenimiento, 'Luis Antonio Alvarado Aquino');
  assert.equal(conservando.fecha_realizacion, '2026-11-27');
  assert.equal(conservando.evidencia_cierre, 'Foto taller 1');
  assert.equal(conservando.comentarios_ejecutor, 'Diagnóstico previo\nReparación terminada\nEvidencia: Foto taller 1');

  const sobrescribiendo = construirActualizacionCierreOT(ordenExistente, {
    fechaRealizacion: '',
    mecanico: 'Nuevo Mecánico',
    conservarMecanicoSiVacio: true,
    comentariosEjecutor: ''
  }, { ahora: '2026-11-28T01:30:00Z' });

  assert.equal(sobrescribiendo.electromecanico, 'Nuevo Mecánico');
  assert.equal(sobrescribiendo.fecha_realizacion, '2026-11-27');
  assert.equal(sobrescribiendo.comentarios_ejecutor, 'Diagnóstico previo');
  assert.equal('evidencia_cierre' in sobrescribiendo, false);
});

test('admin.html restricts batch OT controls and CSV/PDF exports exclusively to frank@apptolva.com', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  const imported = html.match(/import\s*{([^}]+)}\s*from\s*["']\.\/js\/catalogoEquipos\.js["'];/);
  const start = html.indexOf('    function esCorreoSuperAdmin()');
  const end = html.indexOf('    function reportRowHtml(', start);
  assert.ok(imported && start !== -1 && end !== -1);

  function element(hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    return {
      classList: {
        add: (name) => classes.add(name),
        contains: (name) => classes.has(name),
        toggle: (name, force) => (force ? classes.add(name) : classes.delete(name))
      },
      click() {}
    };
  }

  const ids = [
    'gestion-operadores', 'gestionOperadoresBtn', 'depurarFallasBtn', 'auditFirestoreBtn',
    'backupFirestoreBtn', 'btn-vista-catalogo', 'vista-catalogo', 'btn-vista-ranking',
    'vista-ranking', 'btn-vista-reportes', 'cargarMasAntiguos', 'firestoreAudit',
    'downloadFirestoreAudit', 'exportCsv', 'exportPdf', 'btnImportarCierresOT', 'btnOTRapida',
    'btnCerrarSeleccionadasOT', 'th-ot-select', 'herramientas-menu-wrap'
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, element(true)]));
  const adminButton = element(true);
  const input = {};
  const state = { role: 'admin', user: { email: 'otro-admin@apptolva.com' }, operacionesSensibles: false, rankingSemanal: false, windowDays: 30 };
  const auth = { currentUser: { email: 'otro-admin@apptolva.com' } };
  let ultimaVisibilidadSeleccion = null;

  const context = vm.createContext({
    catalogoEquipos,
    auth,
    state,
    firebaseConfig: { projectId: 'apptolva-staging' },
    $: (id) => elements[id],
    VENTANA_PASO_DIAS: 7,
    sincronizarVisibilidadSeleccionOTs: (valor) => { ultimaVisibilidadSeleccion = valor; },
    document: { querySelectorAll: (selector) => (selector === '.btn-accion-admin' ? [adminButton] : [input]) }
  });

  vm.runInContext(
    `const {${imported[1]}} = catalogoEquipos; let ultimoInventarioFirestore = null;\n` +
    html.slice(start, end),
    context
  );

  const hidden = (id) => elements[id].classList.contains('hidden');
  const restringidos = ['exportCsv', 'exportPdf', 'btnImportarCierresOT', 'btnOTRapida', 'btnCerrarSeleccionadasOT', 'th-ot-select', 'herramientas-menu-wrap'];

  // Otro admin NO puede ver botones restringidos aunque tenga rol admin
  context.aplicarPermisosDeInterfaz();
  assert.equal(context.esCorreoSuperAdmin(), false);
  assert.equal(ultimaVisibilidadSeleccion, false);
  restringidos.forEach((id) => assert.equal(hidden(id), true, `${id} debe estar oculto para otro admin`));

  // frank@apptolva.com (incluso con mayúsculas/espacios) SÍ puede verlos
  auth.currentUser = { email: '  FRANK@APPTOLVA.COM ' };
  state.user = { email: 'frank@apptolva.com' };
  context.aplicarPermisosDeInterfaz();
  assert.equal(context.esCorreoSuperAdmin(), true);
  assert.equal(ultimaVisibilidadSeleccion, true);
  restringidos.forEach((id) => assert.equal(hidden(id), false, `${id} debe ser visible para frank@apptolva.com`));

  // Sin sesión vuelve a ocultar todo
  auth.currentUser = null;
  context.aplicarPermisosDeInterfaz();
  assert.equal(context.esCorreoSuperAdmin(), false);
  assert.equal(ultimaVisibilidadSeleccion, false);
  restringidos.forEach((id) => assert.equal(hidden(id), true, `${id} debe ocultarse sin sesión`));

  // Verifica que exportCsv, exportPdf y handlers de lote validen esCorreoSuperAdmin() y nunca escriban directo a cierres_masivos_ot
  assert.match(html, /\$\('exportCsv'\)\.addEventListener\('click',\s*\(\)\s*=>\s*\{\s*if\s*\(!esCorreoSuperAdmin\(\)\)/);
  assert.match(html, /\$\('exportPdf'\)\.addEventListener\('click',\s*\(\)\s*=>\s*\{\s*if\s*\(!esCorreoSuperAdmin\(\)\)/);
  assert.match(html, /id="exportCsv"[^>]*class="hidden\b/);
  assert.match(html, /id="exportPdf"[^>]*class="hidden\b/);
  assert.match(html, /id="btnImportarCierresOT"[^>]*class="hidden\b/);
  assert.match(html, /id="btnOTRapida"[^>]*class="hidden\b/);
  assert.match(html, /id="btnCerrarSeleccionadasOT"[^>]*class="hidden\b/);
  assert.doesNotMatch(html, /doc\(db,\s*['"]cierres_masivos_ot['"]/);
  assert.doesNotMatch(html, /collection\(db,\s*['"]cierres_masivos_ot['"]/);
});

test('menú Herramientas agrupa controles de frank@apptolva.com, deja 5 pestañas operativas y cambia de vista limpiamente', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');

  const inicioMenu = html.indexOf('id="herramientas-menu-wrap"');
  const finMenu = html.indexOf('<button id="logoutBtn"', inicioMenu);
  assert.ok(inicioMenu >= 0 && finMenu > inicioMenu);
  const bloqueMenu = html.slice(inicioMenu, finMenu);
  assert.match(bloqueMenu, /id="btn-herramientas"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*aria-controls="menu-herramientas"/);
  assert.match(bloqueMenu, /id="menu-herramientas"[^>]*role="menu"[^>]*aria-labelledby="btn-herramientas"/);
  for (const idMenu of [
    'exportCsv', 'exportPdf', 'gestionOperadoresBtn', 'btn-vista-ranking',
    'btn-vista-catalogo', 'depurarFallasBtn', 'auditFirestoreBtn', 'backupFirestoreBtn'
  ]) {
    assert.match(bloqueMenu, new RegExp(`id="${idMenu}"[^>]*role="menuitem"`));
  }
  assert.equal((bloqueMenu.match(/<hr aria-hidden="true"/g) || []).length, 2);

  // Barra de pestañas conserva exclusivamente las 5 pestañas operativas
  const inicioTabs = html.indexOf('id="barra-pestanas-mantenimiento"');
  const finTabs = html.indexOf('id="vista-emergencias"', inicioTabs);
  assert.ok(inicioTabs >= 0 && finTabs > inicioTabs);
  const bloqueTabs = html.slice(inicioTabs, finTabs);
  for (const tabId of ['btn-vista-reportes', 'btn-vista-emergencias', 'btn-vista-fallas', 'btn-vista-ordenes', 'btn-vista-dashboard']) {
    assert.match(bloqueTabs, new RegExp(`id="${tabId}"`));
  }
  assert.doesNotMatch(bloqueTabs, /btn-vista-ranking|btn-vista-catalogo/);

  // mostrarVistaMantenimiento desactiva las 5 pestañas operativas al abrir Ranking o Catálogo
  const inicioVistas = html.indexOf('    const vistasTabsOperativas =');
  const finVistas = html.indexOf('    function itemsVisiblesMenuHerramientas(', inicioVistas);
  assert.ok(inicioVistas >= 0 && finVistas > inicioVistas);
  function mockEl(hidden = false) {
    const classes = new Set(hidden ? ['hidden'] : []);
    const attrs = new Map();
    return {
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        contains: (n) => classes.has(n)
      },
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      getAttribute: (k) => attrs.get(k)
    };
  }
  const idsVistas = [
    'vista-reportes', 'vista-emergencias', 'vista-fallas', 'vista-ordenes', 'vista-dashboard', 'vista-ranking', 'vista-catalogo',
    'btn-vista-reportes', 'btn-vista-emergencias', 'btn-vista-fallas', 'btn-vista-ordenes', 'btn-vista-dashboard', 'btn-vista-ranking', 'btn-vista-catalogo'
  ];
  const els = Object.fromEntries(idsVistas.map((id) => [id, mockEl(id.startsWith('vista-') && id !== 'vista-reportes')]));
  const ctx = vm.createContext({
    state: { role: 'admin', operacionesSensibles: true, rankingSemanal: true },
    $: (id) => els[id],
    showToast: () => {}
  });
  vm.runInContext(`${html.slice(inicioVistas, finVistas)}`, ctx);

  ctx.mostrarVistaMantenimiento('vista-ranking', false);
  assert.equal(els['vista-ranking'].classList.contains('hidden'), false);
  assert.equal(els['vista-reportes'].classList.contains('hidden'), true);
  assert.equal(els['btn-vista-reportes'].classList.contains('bg-[#7c2d12]'), false);
  assert.equal(els['btn-vista-ranking'].getAttribute('aria-current'), 'page');

  ctx.mostrarVistaMantenimiento('vista-catalogo', false);
  assert.equal(els['vista-catalogo'].classList.contains('hidden'), false);
  assert.equal(els['vista-ranking'].classList.contains('hidden'), true);
  assert.equal(els['btn-vista-catalogo'].getAttribute('aria-current'), 'page');

  ctx.mostrarVistaMantenimiento('vista-reportes', false);
  assert.equal(els['vista-reportes'].classList.contains('hidden'), false);
  assert.equal(els['vista-ranking'].classList.contains('hidden'), true);
  assert.equal(els['vista-catalogo'].classList.contains('hidden'), true);
  assert.equal(els['btn-vista-reportes'].classList.contains('bg-[#7c2d12]'), true);
  assert.equal(els['btn-vista-catalogo'].getAttribute('aria-current'), undefined);
});

test('classifies unmatched records as CREAR_OT_DIRECTA only when enabled', () => {
  const registros = [
    { unidad: '14096', sistemas: ['FRENOS'], palabrasClave: ['balatas'], mecanico: 'Carlos', fechaRealizacion: '2026-11-27' },
    { unidad: '14097', sistemas: ['SUSPENSION'], crearDirectaSiNoCoincide: true, fechaRealizacion: '2026-11-27' },
    { unidad: '', sistemas: ['FRENOS'] }
  ];

  const sinBandera = planearImportacionCierresOT({ registros });
  assert.equal(sinBandera.crearOTDirecta.length, 1);
  assert.equal(sinBandera.crearOTDirecta[0].registro.unidad, '14097');
  assert.equal(sinBandera.sinCoincidencia.length, 2);

  const conBandera = planearImportacionCierresOT({ registros, permitirCrearDirecta: true });
  assert.equal(conBandera.totales.crearOTDirecta, 2);
  assert.equal(conBandera.totales.sinCoincidencia, 1);
  const [item] = conBandera.crearOTDirecta;
  assert.equal(item.tipo, 'CREAR_OT_DIRECTA');
  assert.equal(item.etiqueta, 'OT directa (sin checklist)');
  assert.equal(item.seleccionadaPorDefecto, false);
});

test('builds direct OT document without checklist report', () => {
  const [registro] = [normalizarRegistroCierre({
    unidad: 'T14096',
    sistemas: ['FRENOS', 'SUSPENSION'],
    mecanico: 'Carlos Ruiz',
    supervisor: 'Luis Antonio Alvarado Aquino',
    fechaRealizacion: '2026-11-27',
    comentariosEjecutor: 'Cambio de balatas',
    evidencia: 'Foto 1'
  })];
  const ot = construirOTDirecta({ registro, id: 'abc', folio: 200, estatus: 'TERMINADA', creadoPor: 'admin@apptolva.com' });
  assert.equal(ot.estatus, 'TERMINADA');
  assert.equal(ot.origen, 'TALLER_DIRECTO');
  assert.equal(ot.unidad, '');
  assert.equal(ot.tolva1, '14096');
  assert.deepEqual(ot.sistemas, ['FRENOS', 'SUSPENSION']);
  assert.equal(ot.mecanico, 'Carlos Ruiz');
  assert.equal(ot.supervisor, 'Luis Antonio Alvarado Aquino');
  assert.equal(ot.fecha_realizacion, '2026-11-27');
  assert.equal(ot.comentarios_ejecutor, 'Cambio de balatas');
  assert.equal(ot.evidencia, 'Foto 1');
  assert.equal(ot.fallas_detalle.length, 2);
  assert.equal(ot.fallas_detalle[0].descripcion, 'Cambio de balatas');
  assert.equal(ot.reporte_id, null);
  assert.equal(ot.folio_checklist, 'SIN CHECKLIST');
  assert.equal(ot.creado_por, 'admin@apptolva.com');
  assert.equal(ot.folio_ot, 200);
});

test('unit with previous non-matching OTs and SIN OT faults becomes CREAR_OT_DIRECTA when enabled', () => {
  const registros = [{ unidad: '14096', sistemas: ['MOTOR'], palabrasClave: ['turbo'], fechaRealizacion: '2026-11-27', comentariosEjecutor: 'Cambio de turbo' }];
  const ordenesAbiertas = [{ id: 'ot1', unidad: '14096', estatus: 'NUEVA', sistema: 'FRENOS', descripcion_falla: 'balatas gastadas' }];
  const gruposPendientes = [{ unidad: '14096', firma: 'f1', sistema: 'LLANTAS', item: 'Desgaste', descripcion: 'llanta lisa', reportes: [] }];

  const sin = planearImportacionCierresOT({ registros, ordenesAbiertas, gruposPendientes });
  assert.equal(sin.sinCoincidencia.length, 1);
  assert.match(sin.sinCoincidencia[0].motivo, /tiene registros/);
  assert.equal(sin.totales.crearOTDirecta, 0);

  const con = planearImportacionCierresOT({ registros, ordenesAbiertas, gruposPendientes, permitirCrearDirecta: true });
  assert.equal(con.totales.crearOTDirecta, 1);
  assert.equal(con.totales.sinCoincidencia, 0);
  assert.equal(con.crearOTDirecta[0].tipo, 'CREAR_OT_DIRECTA');
});

test('global supervisor override applies to every planned record', () => {
  const registros = [
    { unidad: '14096', sistemas: ['FRENOS'], supervisor: 'Otro', crearDirectaSiNoCoincide: true },
    { unidad: '14097', sistemas: ['MOTOR'], crearDirectaSiNoCoincide: true }
  ];
  const base = planearImportacionCierresOT({ registros });
  assert.equal(base.crearOTDirecta[0].registro.supervisor, 'Otro');
  assert.equal(base.crearOTDirecta[1].registro.supervisor, '');

  const plan = planearImportacionCierresOT({ registros, supervisorGlobal: 'Ing. Bernardino Cruz' });
  assert.deepEqual(plan.crearOTDirecta.map((i) => i.registro.supervisor), ['Ing. Bernardino Cruz', 'Ing. Bernardino Cruz']);

  const ignorado = planearImportacionCierresOT({ registros, supervisorGlobal: 'Pedro Inexistente' });
  assert.equal(ignorado.crearOTDirecta[0].registro.supervisor, 'Otro');
  assert.deepEqual(SUPERVISORES_OT.map((i) => i.nombre), ['Luis Antonio Alvarado Aquino', 'Ing. Bernardino Cruz']);
  assert.equal(SUPERVISOR_POR_DEFECTO, 'Luis Antonio Alvarado Aquino');
  assert.equal(supervisorOficial('  ing. bernardino cruz '), 'Ing. Bernardino Cruz');
});

test('direct OT uses the real equipment type (TOLVA / DOLLY / TRACTOCAMIÓN)', () => {
  assert.equal(tipoEquipoDeUnidad('14101'), 'TOLVA');
  assert.equal(tipoEquipoDeUnidad('T14145'), 'DOLLY');
  assert.equal(tipoEquipoDeUnidad('14125'), 'TRACTOCAMIÓN');
  assert.equal(tipoEquipoDeUnidad('99999'), 'EQUIPO');
  assert.equal(tipoEquipoDeUnidad('99999', [{ economico: '99999', tipo: 'dolly' }]), 'DOLLY');

  const registro = normalizarRegistroCierre({ unidad: 'Tolva 14101', sistemas: ['SUSPENSION'], comentariosEjecutor: 'Cambio de muelle' });
  const ot = construirOTDirecta({ registro, id: 'x', folio: 1, estatus: 'CERRADA' });
  assert.equal(ot.tipo_equipo, 'TOLVA');
  assert.equal(ot.componente, 'TOLVA');
  assert.equal(ot.fallas_detalle[0].componente, 'TOLVA');
  assert.match(ot.descripcion_falla, /^TOLVA 14101 \| SUSPENSION: Cambio de muelle/);
  assert.doesNotMatch(JSON.stringify(ot), /TRACTOCAM/);
});

test('Pedro Palomec no longer appears in source', () => {
  for (const f of ['../apptolva_bitacora/admin.html', '../apptolva_bitacora/js/generarPDF_OT.js']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /Palomec/);
  }
});

function datosPdfDeOT(orden) {
  const window = {};
  const context = vm.createContext({ window, globalThis: window });
  vm.runInContext(readFileSync(new URL('../apptolva_bitacora/js/etiquetasOT.js', import.meta.url), 'utf8'), context);
  vm.runInContext(readFileSync(new URL('../apptolva_bitacora/js/generarPDF_OT.js', import.meta.url), 'utf8'), context);
  return window.construirDatosOT_Bachoco(orden);
}

test('construirOTDirecta ubica TOLVA y DOLLY en su casilla y conserva la unidad del tracto', () => {
  const crear = (unidad) => construirOTDirecta({
    registro: normalizarRegistroCierre({ unidad, sistemas: ['ESTRUCTURA'], comentariosEjecutor: 'Soldadura de travesaño', mecanico: 'Ana', fechaRealizacion: '2026-11-27' }),
    id: 'x', folio: 300
  });
  const tolva = crear('14118');
  assert.equal(tolva.unidad, '');
  assert.equal(tolva.tolva1, '14118');
  assert.equal(tolva.unidad_busqueda, '14118');
  const dolly = crear('14143');
  assert.equal(dolly.unidad, '');
  assert.equal(dolly.dolly, '14143');
  const tracto = crear('14121');
  assert.equal(tracto.unidad, '14121');
  assert.equal(tracto.tolva1, undefined);
  assert.equal(tracto.dolly, undefined);

  const datos = datosPdfDeOT(tolva);
  assert.equal(datos.unidad, 'N/A');
  assert.equal(datos.tolva1, '14118');
});

test('el PDF imprime la descripción de una OT directa sin prefijo duplicado', () => {
  const ot = construirOTDirecta({
    registro: normalizarRegistroCierre({ unidad: '14118', sistemas: ['ESTRUCTURA'], comentariosEjecutor: 'Soldadura de travesaño', mecanico: 'Ana', fechaRealizacion: '2026-11-27' }),
    id: 'x', folio: 301
  });
  const { descripcion } = datosPdfDeOT(ot);
  assert.equal(descripcion, 'TOLVA 14118 | ESTRUCTURA: Soldadura de travesaño');
  assert.equal(descripcion.match(/TOLVA/g).length, 1);
});

test('puedeEliminarOT y btnEliminarOT son exclusivos de frank@apptolva.com', () => {
  assert.equal(puedeEliminarOT('frank@apptolva.com'), true);
  assert.equal(puedeEliminarOT(' Frank@Apptolva.com '), true);
  assert.equal(puedeEliminarOT('otro@apptolva.com'), false);
  assert.equal(puedeEliminarOT('frank@apptolva.com', 'operador'), false);
  assert.equal(puedeEliminarOT(''), false);

  const html = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  assert.match(html, /id="btnEliminarOT"[^>]*class="hidden /);
  assert.match(html, /classList\.toggle\('hidden', !importarCierresOT\.puedeEliminarOT\(/);
  assert.match(html, /\['falla_ot_cobertura', 'ot_por_reporte', 'ot_seguimiento'\]/);
});

test('planearImportacionCierresOT omite limpiezas de tolva pero no trabajos mecánicos', () => {
  const plan = planearImportacionCierresOT({
    registros: [
      { unidad: '14118', sistemas: ['ESTRUCTURA'], comentariosEjecutor: 'Limpieza y lavado de tolva' },
      { unidad: '14118', sistemas: ['ESTRUCTURA'], comentariosEjecutor: 'Limpieza y soldadura de compuerta' },
      { unidad: '14121', sistemas: ['GENERAL'], comentariosEjecutor: 'Limpieza de cabina' }
    ],
    permitirCrearDirecta: true
  });
  assert.equal(plan.omitidas.length, 1);
  assert.equal(plan.omitidas[0].indice, 0);
  assert.equal(plan.omitidas[0].motivo, 'Las limpiezas de tolva no generan OT.');
  assert.equal(plan.totales.omitidas, 1);
  assert.deepEqual(plan.crearOTDirecta.map((item) => item.indice), [1, 2]);
});

test('no empata OT por palabra genérica cuando el sistema del JSON no coincide', () => {
  const ordenes = [
    {
      id: 'ot-base',
      folio_ot: 601,
      unidad: '14132',
      estatus: 'EN PROCESO',
      sistema: 'ELÉCTRICO',
      descripcion_falla: 'Tracto 14132 | ELÉCTRICO: Base de batería floja',
      fecha_apertura: '2026-11-20T15:00:00Z'
    }
  ];
  const plan = planearImportacionCierresOT({
    ordenesAbiertas: ordenes,
    ahora: '2026-11-28T01:30:00Z',
    registros: [
      // Sistema FRENOS no coincide con la OT eléctrica aunque la palabra "base" sí aparezca
      { unidad: '14132', palabrasClave: ['base'], sistemas: ['FRENOS'], fechaRealizacion: '2026-11-27' },
      // Sin sistema, una palabra genérica sola no basta para empatar
      { unidad: '14132', palabrasClave: ['base'], fechaRealizacion: '2026-11-27' }
    ]
  });
  assert.equal(plan.cerrarOT.length, 0);
  assert.equal(plan.sinCoincidencia.length, 2);

  const coincidePorSistema = planearImportacionCierresOT({
    ordenesAbiertas: ordenes,
    ahora: '2026-11-28T01:30:00Z',
    registros: [{ unidad: '14132', palabrasClave: ['base'], sistemas: ['ELECTRICO'], fechaRealizacion: '2026-11-27' }]
  });
  assert.equal(coincidePorSistema.cerrarOT.length, 1);
  assert.equal(coincidePorSistema.cerrarOT[0].orden.id, 'ot-base');
});

test('OT multi-falla o con sistemas ajenos queda desmarcada por defecto con advertencia', () => {
  const ordenes = [
    {
      id: 'ot-multi',
      folio_ot: 700,
      unidad: '14200',
      estatus: 'NUEVA',
      sistema: 'FRENOS',
      descripcion_falla: 'Tracto 14200 | FRENOS: Fuga de aire en cámara',
      fecha_apertura: '2026-11-22T15:00:00Z',
      payload: {
        fallas: [
          { sistema: 'FRENOS', itemReportado: 'Fuga de aire en cámara' },
          { sistema: 'SUSPENSIÓN', itemReportado: 'Ballesta rota' },
          { sistema: 'ELÉCTRICO', itemReportado: 'Luz trasera fundida' },
          { sistema: 'MOTOR', itemReportado: 'Fuga de aceite' }
        ]
      }
    },
    {
      id: 'ot-simple',
      folio_ot: 701,
      unidad: '14201',
      estatus: 'NUEVA',
      sistema: 'FRENOS',
      descripcion_falla: 'Tracto 14201 | FRENOS: Fuga de aire en cámara',
      fecha_apertura: '2026-11-22T15:00:00Z',
      payload: { fallas: [{ sistema: 'FRENOS', itemReportado: 'Fuga de aire en cámara' }] }
    }
  ];
  const plan = planearImportacionCierresOT({
    ordenesAbiertas: ordenes,
    ahora: '2026-11-28T01:30:00Z',
    registros: [
      { unidad: '14200', palabrasClave: ['fuga de aire'], sistemas: ['FRENOS'], fechaRealizacion: '2026-11-27' },
      { unidad: '14201', palabrasClave: ['fuga de aire'], sistemas: ['FRENOS'], fechaRealizacion: '2026-11-27' }
    ]
  });

  assert.equal(plan.cerrarOT.length, 2);
  const [multi, simple] = plan.cerrarOT;
  assert.equal(multi.orden.id, 'ot-multi');
  assert.equal(multi.multiFalla, true);
  assert.equal(multi.seleccionadaPorDefecto, false);
  assert.match(multi.advertencia, /^⚠️ OT multi-falla: revisar antes de cerrar$/);
  assert.equal(simple.orden.id, 'ot-simple');
  assert.equal(simple.seleccionadaPorDefecto, true);
  assert.equal(simple.advertencia, '');
});
