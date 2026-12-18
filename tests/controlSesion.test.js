import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  TTL_SYNC_PERFIL_OPERADOR_MS,
  actualizarLicenciaPerfilCache, borrarPerfil, borrarRespaldoReporte, construirPadronLicenciasAdmin,
  debeSincronizarPerfilOperador, esCuentaServicioAdmin, esFechaIsoValida, evaluarEstadoLicenciaOperador,
  evaluarFechaVigencia, extraerNumeroEmpleado, filtrarPadronLicenciasAdmin,
  guardarPerfil, guardarRespaldoReporte, hayTrabajoAnterior,
  intervaloHistorial, leerPerfil, listarRespaldosReportes, normalizarLicencia,
  normalizarUsuarioAcceso, perfilValido, permisosMenu, puedeVerHistorial, registrarEspacio,
  validarEntrada, validarEspacio
} from '../apptolva_bitacora/js/controlSesion.js';

function storage() {
  const entries = new Map();
  return {
    get length() { return entries.size; },
    key(i) { return [...entries.keys()][i]; },
    getItem(key) { return entries.has(key) ? entries.get(key) : null; },
    setItem(key, value) { entries.set(key, String(value)); },
    removeItem(key) { entries.delete(key); }
  };
}

test('el menú muestra operación a los roles válidos y respeta los permisos de supervisión y evaluaciones', () => {
  const normal = { isAnonymous: false };
  assert.deepEqual(permisosMenu(normal, { rol: 'operador' }),
    { operacion: true, panel: false, evaluaciones: false });
  assert.deepEqual(permisosMenu(normal, { rol: 'operador', rolEvaluaciones: 'evaluador' }),
    { operacion: true, panel: false, evaluaciones: true });
  assert.deepEqual(permisosMenu(normal, { rol: 'admin', rolEvaluaciones: 'admin' }),
    { operacion: true, panel: true, evaluaciones: true });
  assert.deepEqual(permisosMenu(normal, { rol: 'master', rolEvaluaciones: 'evaluador' }),
    { operacion: true, panel: true, evaluaciones: true });
  assert.deepEqual(permisosMenu(normal, { rol: 'lectura' }),
    { operacion: true, panel: true, evaluaciones: false });
  assert.deepEqual(permisosMenu({ ...normal, email: ' FRANK@APPTOLVA.COM ' }, { rol: 'master' }),
    { operacion: true, panel: true, evaluaciones: false });
  assert.deepEqual(permisosMenu({ ...normal, email: ' OMAR_MASTER@APPTOLVA.COM ' }, { rol: 'master' }),
    { operacion: true, panel: true, evaluaciones: false });
  assert.deepEqual(permisosMenu({ ...normal, email: 'omar_master@otro.com' }, { rol: 'master' }),
    { operacion: true, panel: true, evaluaciones: false });
  assert.deepEqual(permisosMenu({ ...normal, email: 'otra@apptolva.com' }, { rol: 'admin' }),
    { operacion: true, panel: true, evaluaciones: false });
  assert.deepEqual(permisosMenu({ isAnonymous: true }, null),
    { operacion: true, panel: false, evaluaciones: false });
  assert.deepEqual(permisosMenu(normal, null),
    { operacion: false, panel: false, evaluaciones: false });
  assert.deepEqual(permisosMenu(normal, { rol: 'invalido', rolEvaluaciones: 'admin' }),
    { operacion: false, panel: false, evaluaciones: false });
});

test('el intervalo del historial cubre exactamente 48 horas hasta el instante actual', () => {
  const now = Date.parse('2026-11-11T18:00:00.000Z');
  assert.deepEqual(intervaloHistorial(now), {
    desde: '2026-11-09T18:00:00.000Z', hasta: '2026-11-11T18:00:00.000Z'
  });
});

test('el historial consulta solo al propietario y distingue un índice faltante', async () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const start = html.indexOf('            async function cargarHistorial()');
  const end = html.indexOf('            function mostrarRespaldos()', start);
  assert.ok(start >= 0 && end > start);
  const elements = {
    'historial-estado': { textContent: '' },
    'historial-lista': { replaceChildren() {}, append() {} }
  };
  let constraints;
  const context = vm.createContext({
    document: { getElementById: (id) => elements[id] },
    usuarioActivo: { uid: 'operador' }, perfilActivo: { rol: 'operador' },
    puedeVerHistorial, intervaloHistorial, db: {},
    collection: () => ({}), where: (...args) => args, orderBy: (...args) => args,
    query: (_, ...args) => { constraints = args; return {}; },
    getDocs: async () => { const error = new Error('Índice'); error.code = 'failed-precondition'; throw error; },
    console: { error() {} }
  });
  vm.runInContext(html.slice(start, end), context);
  await context.cargarHistorial();
  assert.deepEqual([...constraints[0]], ['owner_uid', '==', 'operador']);
  assert.deepEqual([...constraints[3]], ['created_at', 'desc']);
  assert.match(elements['historial-estado'].textContent, /índice de Firestore/);
});

test('solo cuentas autenticadas con rol operador pueden ver su historial', () => {
  const user = { isAnonymous: false };
  assert.equal(puedeVerHistorial(user, { rol: 'operador' }), true);
  assert.equal(puedeVerHistorial(user, { rol: 'admin' }), false);
  assert.equal(puedeVerHistorial(user, { rol: 'master' }), false);
  assert.equal(puedeVerHistorial(user, { rol: 'lectura' }), false);
  assert.equal(puedeVerHistorial({ isAnonymous: true }, { rol: 'operador' }), false);
  assert.equal(puedeVerHistorial(user, null), false);
});

test('el perfil offline queda vinculado al usuario y proyecto', () => {
  const s = storage();
  const profile = perfilValido({ rol: 'operador', nombre: 'Operador' });
  guardarPerfil(s, 'staging', 'uid-a', profile);
  assert.deepEqual(leerPerfil(s, 'staging', 'uid-a'), profile);
  assert.equal(leerPerfil(s, 'produccion', 'uid-a'), null);
  assert.equal(leerPerfil(s, 'staging', 'uid-b'), null);
  borrarPerfil(s);
  assert.equal(leerPerfil(s, 'staging', 'uid-a'), null);
  assert.equal(perfilValido({ rol: 'desconocido', nombre: 'Operador' }), null);
  assert.equal(perfilValido({ rol: 'admin' }, 'admin@example.test').rol, 'admin');
});

test('no mezcla datos de otro usuario o de una sesión anterior', () => {
  const s = storage();
  const user = { uid: 'uid-a', email: 'a@example.test' };
  registrarEspacio(s, 'staging', user);
  validarEntrada(s, 'staging', 'a@example.test');
  validarEspacio(s, 'staging', user);
  assert.throws(() => validarEntrada(s, 'staging', 'b@example.test'));
  assert.throws(() => validarEspacio(s, 'staging', { uid: 'uid-b' }));
  assert.throws(() => validarEspacio(s, 'produccion', user));
  const anterior = storage();
  anterior.setItem('nom087_logs', '[{"status":3}]');
  assert.equal(hayTrabajoAnterior(anterior), true);
  assert.throws(() => validarEntrada(anterior, 'staging', 'a@example.test'));
});

test('el acceso acepta número de empleado o correo sin perder el aislamiento local', () => {
  assert.equal(normalizarUsuarioAcceso(' 221417 '), '221417@apptolva.com');
  assert.equal(normalizarUsuarioAcceso(' Mantenimiento@Ejemplo.com '), 'mantenimiento@ejemplo.com');
  assert.throws(() => normalizarUsuarioAcceso('  '), /número de empleado o correo/);
  const s = storage();
  registrarEspacio(s, 'staging', { uid: 'uid-a', email: '221417@apptolva.com' });
  validarEntrada(s, 'staging', normalizarUsuarioAcceso('221417'));
  validarEntrada(s, 'staging', normalizarUsuarioAcceso('221417@apptolva.com'));
  assert.throws(() => validarEntrada(s, 'staging', normalizarUsuarioAcceso('221418')));
});

test('el formulario valida y autentica con el mismo correo normalizado', async () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const start = html.indexOf("            form.addEventListener('submit',");
  const end = html.indexOf("            document.getElementById('legacy-submit')", start);
  assert.ok(start !== -1 && end !== -1);
  const s = storage();
  registrarEspacio(s, 'staging', { uid: 'uid-a', email: '221417@apptolva.com' });
  const elements = {
    'login-email': { value: ' 221417 ' },
    'login-password': { value: 'clave' },
    'login-submit': { disabled: false }
  };
  const calls = [];
  let submit;
  const context = vm.createContext({
    form: { addEventListener: (_event, handler) => { submit = handler; } },
    document: { getElementById: id => elements[id] },
    errorElement: { classList: { add() {} } },
    normalizarUsuarioAcceso, validarEntrada, localStorage: s, projectId: 'staging',
    esperarEscrituras: async () => {},
    signInWithEmailAndPassword: async (_auth, email, password) => calls.push([email, password]),
    auth: {}, mostrarError: message => calls.push(message), console: { error() {} }
  });
  vm.runInContext(html.slice(start, end), context);
  await submit({ preventDefault() {} });
  assert.deepEqual(calls, [['221417@apptolva.com', 'clave']]);
  assert.equal(elements['login-password'].value, '');

  elements['login-email'].value = '221417@apptolva.com';
  elements['login-password'].value = 'clave';
  await submit({ preventDefault() {} });
  assert.deepEqual(calls[1], ['221417@apptolva.com', 'clave']);

  elements['login-email'].value = '221418';
  elements['login-password'].value = 'otra';
  await submit({ preventDefault() {} });
  assert.equal(calls.length, 3);
  assert.match(calls[2], /otra cuenta/);
});

test('respalda reportes completos por cuenta y solo borra la versión confirmada', () => {
  const s = storage();
  const report = { id: 'uno', owner_uid: 'uid-a', created_at: 'fecha', payload: { firma: 'firma' } };
  guardarRespaldoReporte(s, 'staging', 'uid-a', report);
  assert.deepEqual(listarRespaldosReportes(s, 'staging', 'uid-a'), [report]);
  assert.deepEqual(listarRespaldosReportes(s, 'staging', 'uid-b'), []);
  assert.deepEqual(listarRespaldosReportes(s, 'produccion', 'uid-a'), []);
  assert.equal(hayTrabajoAnterior(s), true);
  assert.throws(() => guardarRespaldoReporte(s, 'staging', 'uid-b', report));
  assert.throws(() => guardarRespaldoReporte(s, 'staging', 'uid-a', { ...report, payload: {} }));
  borrarRespaldoReporte(s, 'staging', 'uid-a', { ...report, payload: {} });
  assert.equal(listarRespaldosReportes(s, 'staging', 'uid-a').length, 1);
  borrarRespaldoReporte(s, 'staging', 'uid-a', report);
  assert.equal(listarRespaldosReportes(s, 'staging', 'uid-a').length, 0);
});

test('no oculta un respaldo ilegible ni ignora fallos de almacenamiento', () => {
  const s = storage();
  s.setItem('apptolva_pending_firestore_backup_roto', '{');
  assert.throws(() => listarRespaldosReportes(s, 'staging', 'uid-a'), /dañado/);
  s.setItem = () => { throw new Error('cuota'); };
  assert.throws(() => guardarRespaldoReporte(s, 'staging', 'uid-a', { id: 'x', owner_uid: 'uid-a' }), /cuota/);
});

test('observarSincronizacionReporte omite escritura redundante de synced_at si nunca estuvo pendiente', async () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const start = html.indexOf('            const observersByReportId = new Map();');
  const end = html.indexOf('            window.reservarFolioCloud = async function()', start);
  assert.ok(start >= 0 && end > start);

  const setDocCalls = [];
  const events = [];
  const listeners = [];
  const context = vm.createContext({
    usuarioActivo: { uid: 'op-1', isAnonymous: false },
    db: {},
    doc: (...args) => args,
    collection: (...args) => args,
    where: (...args) => args,
    query: (...args) => args,
    onSnapshot: (_q, _opts, onNext) => {
      listeners.push(onNext);
      return () => {};
    },
    setDoc: async (ref, data, opts) => { setDocCalls.push({ ref, data, opts }); },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    window: { dispatchEvent: (event) => events.push(event) }
  });
  vm.runInContext(html.slice(start, end), context);

  // Caso 1: confirmación directa en línea (sin hasPendingWrites) -> no hace setDoc redundante
  context.observarSincronizacionReporte('rep-online');
  listeners[0]({
    metadata: { hasPendingWrites: false, fromCache: false },
    docs: [{ id: 'rep-online', exists: () => true }]
  });
  assert.equal(setDocCalls.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'firestore-report-synced');
  assert.equal(events[0].detail.id, 'rep-online');

  // Caso 2: reporte pasó por cola offline (hasPendingWrites: true -> false) -> refresca synced_at
  let pendingCount = 0;
  context.observarSincronizacionReporte('rep-offline', () => { pendingCount++; });
  listeners[1]({
    metadata: { hasPendingWrites: true, fromCache: true },
    docs: [{ id: 'rep-offline', exists: () => true }]
  });
  assert.equal(pendingCount, 1);
  assert.equal(setDocCalls.length, 0);
  listeners[1]({
    metadata: { hasPendingWrites: false, fromCache: false },
    docs: [{ id: 'rep-offline', exists: () => true }]
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(setDocCalls.length, 1);
  assert.equal(setDocCalls[0].opts.merge, true);
  assert.equal(typeof setDocCalls[0].data.synced_at, 'string');
  assert.equal(events.length, 2);
  assert.equal(events[1].detail.id, 'rep-offline');
});

test('sincronizarCatalogo exige sesión activa y respeta el TTL de 6 horas', async () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const start = html.indexOf('        async function sincronizarCatalogo(forzar = false) {');
  const end = html.indexOf('\n        poblarListas();', start);
  assert.ok(start >= 0 && end > start);

  assert.match(html, /const TTL_SYNC_CATALOGO_MS = 6 \* 60 \* 60 \* 1000;/);
  assert.doesNotMatch(html, /\n\s*sincronizarCatalogo\(\);\s*\n/);

  const s = storage();
  let lecturasCloud = 0;
  let poblarCalls = 0;
  let vigenteActual = { equipos: [], origen: 'base', sincronizado_at: null };
  const windowObj = {
    apptolvaAccesoActivo: false,
    leerCatalogoEquiposCloud: async () => {
      lecturasCloud++;
      return [{ economico: '14137', tipo: 'tracto', activo: true }];
    }
  };
  const context = vm.createContext({
    CLAVE_CACHE: 'apptolva_catalogo_equipos_v1',
    TTL_SYNC_CATALOGO_MS: 6 * 60 * 60 * 1000,
    sincronizandoCatalogo: false,
    window: windowObj,
    localStorage: s,
    catalogoVigente: () => vigenteActual,
    validarCatalogo: () => [],
    poblarListas: () => { poblarCalls++; },
    console: { warn() {} }
  });
  vm.runInContext(html.slice(start, end), context);

  // Antes de auth -> no consulta Firestore
  await context.sincronizarCatalogo(false);
  assert.equal(lecturasCloud, 0);

  // Con auth y caché vigente (< 6h) -> omite consulta
  windowObj.apptolvaAccesoActivo = true;
  vigenteActual = { equipos: [{ economico: '14137' }], origen: 'sincronizado', sincronizado_at: new Date().toISOString() };
  await context.sincronizarCatalogo(false);
  assert.equal(lecturasCloud, 0);

  // Con caché vencida (> 6h) -> sincroniza y guarda en localStorage
  vigenteActual = {
    equipos: [{ economico: '14137' }],
    origen: 'sincronizado',
    sincronizado_at: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString()
  };
  await context.sincronizarCatalogo(false);
  assert.equal(lecturasCloud, 1);
  assert.equal(poblarCalls, 1);
  assert.ok(s.getItem('apptolva_catalogo_equipos_v1'));
});

test('evaluacion_apptolva.html acota sus onSnapshot con limit() y libera listeners al cambiar sesión', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/evaluacion_apptolva.html', import.meta.url), 'utf8');
  const start = html.indexOf('  const LIMITE_HISTORIAL_EVALUACIONES = 300;');
  const end = html.indexOf('  onAuthStateChanged(auth, user => {', start);
  assert.ok(start >= 0 && end > start);

  const queries = [];
  let unsubsCalled = 0;
  const context = vm.createContext({
    db: {},
    STORAGE_KEY_CONDUCCION_CACHE: 'c1',
    STORAGE_KEY_DESCARGA_CACHE: 'c2',
    adminAuthError: { textContent: '' },
    document: { getElementById: () => null },
    localStorage: storage(),
    collection: (_db, name) => ({ collection: name }),
    orderBy: (field, dir) => ({ orderBy: [field, dir] }),
    limit: (n) => ({ limit: n }),
    query: (...parts) => parts,
    onSnapshot: (q) => {
      queries.push(q);
      return () => { unsubsCalled++; };
    },
    combinarYActualizarHistorial: () => {},
    nombreVisibleMaster: () => 'Master',
    console: { error() {} }
  });
  vm.runInContext(html.slice(start, end), context);

  context.startHistorySync('uid-1');
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[0], [
    { collection: 'evaluaciones_conduccion' },
    { orderBy: ['timestamp', 'desc'] },
    { limit: 300 }
  ]);
  assert.deepEqual(queries[1], [
    { collection: 'evaluaciones_descarga' },
    { orderBy: ['timestamp', 'desc'] },
    { limit: 300 }
  ]);

  // Mismo uid -> no duplica listeners
  context.startHistorySync('uid-1');
  assert.equal(queries.length, 2);
  assert.equal(unsubsCalled, 0);

  // Cambio de usuario -> cancela los 2 anteriores y suscribe 2 nuevos
  context.startHistorySync('uid-2');
  assert.equal(unsubsCalled, 2);
  assert.equal(queries.length, 4);

  // Cierre de sesión -> libera los 2 activos
  context.stopHistorySync();
  assert.equal(unsubsCalled, 4);
});

test('helpers de licencia normalizan, validan fechas y calculan semáforo de 30 días y sync de 24h', () => {
  assert.equal(normalizarLicencia('  abc-123  45 '), 'ABC-123 45');
  assert.equal(esFechaIsoValida('2026-12-31'), true);
  assert.equal(esFechaIsoValida('2026-02-30'), false);
  assert.equal(esFechaIsoValida('31/12/2026'), false);

  assert.equal(extraerNumeroEmpleado({ numeroEmpleado: '221417' }), '221417');
  assert.equal(extraerNumeroEmpleado({}, '221948@apptolva.com'), '221948');

  const hoy = new Date(2026, 11, 10); // 2026-12-10
  assert.equal(evaluarEstadoLicenciaOperador('', '2027-01-01', hoy).estado, 'sin_capturar');
  assert.equal(evaluarEstadoLicenciaOperador('LIC-1', '', hoy).estado, 'sin_capturar');
  assert.equal(evaluarEstadoLicenciaOperador('LIC-1', '2026-12-09', hoy).estado, 'vencida');
  assert.equal(evaluarEstadoLicenciaOperador('LIC-1', '2026-12-10', hoy).estado, 'por_vencer');
  assert.equal(evaluarEstadoLicenciaOperador('LIC-1', '2027-01-09', hoy).estado, 'por_vencer');
  assert.equal(evaluarEstadoLicenciaOperador('LIC-1', '2027-01-10', hoy).estado, 'vigente');
  assert.equal(evaluarFechaVigencia('2027-01-09', hoy).diasRestantes, 30);

  const ahora = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(debeSincronizarPerfilOperador({ rol: 'operador', nombre: 'A' }, ahora), true);
  assert.equal(debeSincronizarPerfilOperador({ rol: 'operador', nombre: 'A', licenciaSyncAt: ahora - 1000 }, ahora), false);
  assert.equal(debeSincronizarPerfilOperador({ rol: 'operador', nombre: 'A', licenciaSyncAt: ahora - TTL_SYNC_PERFIL_OPERADOR_MS - 1 }, ahora), true);

  const s = storage();
  const base = perfilValido({ rol: 'operador', nombre: 'JUAN', numero_empleado: '221417' });
  guardarPerfil(s, 'staging', 'uid-1', base);
  const actualizado = actualizarLicenciaPerfilCache(s, 'staging', 'uid-1', {
    licencia: '  fed-999 ',
    vigenciaLicencia: '2028-05-01',
    licenciaSyncAt: ahora
  });
  assert.equal(actualizado.licencia, 'FED-999');
  assert.equal(actualizado.vigenciaLicencia, '2028-05-01');
  assert.equal(leerPerfil(s, 'staging', 'uid-1').licencia, 'FED-999');
});

test('checklistPdf.js incluye nombre, licencia y vigencia en el PDF generado', async () => {
  globalThis.self = globalThis;
  await import('../apptolva_bitacora/js/jspdf.min.js');
  const checklistPdfSrc = readFileSync(new URL('../apptolva_bitacora/js/checklistPdf.js', import.meta.url), 'utf8');
  const ctx = vm.createContext({ window: { jspdf: globalThis.jspdf }, jspdf: globalThis.jspdf, console });
  ctx.globalThis = ctx;
  vm.runInContext(checklistPdfSrc, ctx);
  const pdf = ctx.generarPdfChecklist({
    folio: 'F-900',
    unitId: '14120',
    driverName: 'AMBROSIO SOLIS FRANCISCO',
    employeeNumber: '221417',
    licencia: 'LIC-FED-777',
    vigenciaLicencia: '2029-06-15',
    checklistData: [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }]
  });
  const contenido = pdf.output();
  assert.match(contenido, /AMBROSIO SOLIS FRANCISCO/);
  assert.match(contenido, /LIC-FED-777/);
  assert.match(contenido, /2029-06-15/);
});

test('checklistPdf.js renderiza 3 firmas en Full, omite OPERADOR 2 en Sencillo centrando 2 firmas y respeta index/viewer', async () => {
  globalThis.self = globalThis;
  await import('../apptolva_bitacora/js/jspdf.min.js');
  const checklistPdfSrc = readFileSync(new URL('../apptolva_bitacora/js/checklistPdf.js', import.meta.url), 'utf8');
  const dummyPng = 'data:image/png;base64,' + 'A'.repeat(220);

  const ejecutarConMock = (entrada) => {
    const textos = [];
    const lineasFirma = [];
    const imagenes = [];
    class MockJsPDF {
      setFillColor() {}
      setDrawColor() {}
      setLineWidth() {}
      setTextColor() {}
      setFont() {}
      setFontSize() {}
      rect() {}
      roundedRect() {}
      addPage() {}
      splitTextToSize(t) { return [String(t || '')]; }
      line(x1, y1, x2, y2) {
        if (y1 === y2 && Math.abs(x2 - x1 - 58) < 0.01) {
          lineasFirma.push({ x1: Number(x1.toFixed(2)), x2: Number(x2.toFixed(2)), y: Number(y1.toFixed(2)) });
        }
      }
      text(txt, x, y, opts) {
        textos.push({ txt: String(txt), x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), opts });
      }
      addImage(img, fmt, x, y, w, h) {
        imagenes.push({ img, fmt, x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), w: Number(w.toFixed(2)), h });
      }
    }
    const ctx = vm.createContext({ window: { jspdf: { jsPDF: MockJsPDF } }, jspdf: { jsPDF: MockJsPDF }, console });
    ctx.globalThis = ctx;
    vm.runInContext(checklistPdfSrc, ctx);
    ctx.generarPdfChecklist({
      folio: 'F-901',
      unitId: '14120',
      driverName: 'OPERADOR PRINCIPAL',
      operador2: 'RELEVO TEST',
      supervisor: 'SUPERVISOR TEST',
      firmaOp: dummyPng,
      firmaOp2: dummyPng,
      firmaSup: dummyPng,
      checklistData: [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }],
      ...entrada
    });
    return { textos, lineasFirma, imagenes };
  };

  // 1. Modalidad Full explícita (con espacios y mayúsculas): 3 firmas en coordenadas originales
  const fullMock = ejecutarConMock({ modalidad: ' FULL ', tolva2: 'S/N', dolly: 'S/N' });
  assert.deepEqual(
    fullMock.lineasFirma.map((l) => [l.x1, l.x2]),
    [[14, 72], [76, 134], [138, 196]]
  );
  assert.equal(fullMock.imagenes.length, 3);
  assert.ok(fullMock.textos.some((t) => t.txt === 'FIRMA OPERADOR 2'));
  assert.ok(fullMock.textos.some((t) => t.txt === 'RELEVO TEST'));

  // 2. Modalidad Sencillo explícita (normalizada): omite FIRMA OPERADOR 2 y centra simétricamente las 2 firmas en A4 (centro 105)
  const sencilloMock = ejecutarConMock({ modalidad: '  Sencillo  ', tolva2: '14099', dolly: 'D-10' });
  assert.deepEqual(
    sencilloMock.lineasFirma.map((l) => [l.x1, l.x2]),
    [[36, 94], [116, 174]]
  );
  assert.equal(sencilloMock.imagenes.length, 2);
  assert.deepEqual(sencilloMock.imagenes.map((i) => i.x), [36, 116]);
  assert.equal(sencilloMock.textos.some((t) => t.txt === 'FIRMA OPERADOR 2'), false);
  assert.equal(sencilloMock.textos.some((t) => t.txt === 'RELEVO TEST'), false);
  const centrosSencillo = sencilloMock.lineasFirma.map((l) => (l.x1 + l.x2) / 2);
  assert.deepEqual(centrosSencillo, [65, 145]);
  assert.equal(centrosSencillo[0] + centrosSencillo[1], 210);

  // 3. Respaldo histórico sin bandera modalidad: secciones dolly/tolva2 ausentes o vacías -> Sencillo (2 firmas por página)
  for (const checklistSencillo of [
    [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }],
    [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }, { id: 'dolly', categorias: [] }, { id: 'tolva2', categorias: [] }],
    [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }, { id: 'dolly' }, { id: 'tolva2' }]
  ]) {
    const res = ejecutarConMock({ tolva2: 'S/N', dolly: 'S/N', checklistData: checklistSencillo });
    assert.equal(res.lineasFirma.length, checklistSencillo.length * 2, 'Sin modalidad y sin dolly/tolva2 activos debe dibujar 2 firmas por página');
    assert.ok(res.lineasFirma.every((l) => (l.x1 === 36 && l.x2 === 94) || (l.x1 === 116 && l.x2 === 174)));
    assert.equal(res.textos.some((t) => t.txt === 'FIRMA OPERADOR 2'), false);
  }
  for (const checklistVacio of [[], {}, { dolly: [], tolva2: {} }]) {
    const resVacio = ejecutarConMock({ tolva2: 'S/N', dolly: 'S/N', checklistData: checklistVacio });
    assert.equal(resVacio.lineasFirma.length, 0);
  }

  // Con tolva2/dolly activos o sección dolly no vacía sin modalidad -> Full (3 firmas)
  const conTolva2 = ejecutarConMock({ tolva2: '14097', dolly: 'S/N' });
  assert.equal(conTolva2.lineasFirma.length, 3);
  const conSeccionDolly = ejecutarConMock({
    tolva2: 'S/N',
    dolly: 'S/N',
    checklistData: [{ id: 'dolly', titulo: 'DOLLY', categorias: [{ cat: 'ACCESORIOS', items: [{ item: 'Cadena', estado: 'OK' }] }] }]
  });
  assert.equal(conSeccionDolly.lineasFirma.length, 3);

  // 4. PDF real con jsPDF para Full vs Sencillo + flujo de index.html y viewer.html
  const ctxReal = vm.createContext({ window: { jspdf: globalThis.jspdf }, jspdf: globalThis.jspdf, console });
  ctxReal.globalThis = ctxReal;
  vm.runInContext(checklistPdfSrc, ctxReal);
  const pdfFull = ctxReal.generarPdfChecklist({
    folio: 'F-902', modalidad: 'full', driverName: 'OP FULL', operador2: 'OP RELEVO', supervisor: 'SUP FULL',
    checklistData: [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }]
  }).output();
  assert.match(pdfFull, /FIRMA OPERADOR/);
  assert.match(pdfFull, /FIRMA OPERADOR 2/);
  assert.match(pdfFull, /OP RELEVO/);
  assert.match(pdfFull, /FIRMA SUPERVISOR/);

  const pdfSencillo = ctxReal.generarPdfChecklist({
    folio: 'F-903', modalidad: 'sencillo', driverName: 'OP SENCILLO', operador2: 'OP RELEVO OCULTO', supervisor: 'SUP SENCILLO',
    checklistData: [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }]
  }).output();
  assert.match(pdfSencillo, /FIRMA OPERADOR/);
  assert.doesNotMatch(pdfSencillo, /FIRMA OPERADOR 2/);
  assert.doesNotMatch(pdfSencillo, /OP RELEVO OCULTO/);
  assert.match(pdfSencillo, /FIRMA SUPERVISOR/);

  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const idxCall = indexHtml.indexOf('window.generarPdfChecklist({');
  assert.ok(idxCall >= 0);
  const callBlock = indexHtml.slice(idxCall, indexHtml.indexOf('}, { logoUrl });', idxCall));
  assert.match(callBlock, /modalidad:\s*modalidadActual/);

  const viewerHtml = readFileSync(new URL('../apptolva_bitacora/viewer.html', import.meta.url), 'utf8');
  const viewerScript = viewerHtml.slice(viewerHtml.indexOf('        const OCHO_HORAS_MS'), viewerHtml.lastIndexOf('    </script>'))
    .replace('        cargarBitacora();', '');
  const viewerCtx = vm.createContext({
    jspdf: globalThis.jspdf,
    fetch: async () => ({ ok: false }),
    console,
    setTimeout,
    URLSearchParams
  });
  viewerCtx.window = viewerCtx;
  vm.runInContext(checklistPdfSrc, viewerCtx);
  vm.runInContext(viewerScript, viewerCtx);
  const normSencillo = viewerCtx.normalizarReporte({
    report_type: 'checklist',
    folio: 'F-904',
    payload: {
      modalidad: 'sencillo',
      driverName: 'OP VISOR',
      operador2: 'RELEVO VISOR',
      supervisor: 'SUP VISOR',
      checklistData: [{ id: 'tracto', titulo: 'TRACTO', categorias: [] }]
    }
  });
  const pdfVisorSencillo = (await viewerCtx.generarPDF(normSencillo)).output();
  assert.doesNotMatch(pdfVisorSencillo, /FIRMA OPERADOR 2/);
  assert.doesNotMatch(pdfVisorSencillo, /RELEVO VISOR/);
  assert.match(pdfVisorSencillo, /FIRMA OPERADOR/);
  assert.match(pdfVisorSencillo, /FIRMA SUPERVISOR/);
});

test('index.html, bitacora_master.html y admin.html aplican sync silencioso 24h, bloqueo y control exclusivo', () => {
  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /id="revLicencia"/);
  assert.match(indexHtml, /id="revVigenciaLicencia"/);
  assert.match(indexHtml, /id="btn-actualizar-datos-operador"/);
  assert.match(indexHtml, /Captura este dato una sola vez; se guardará para tus próximos documentos/);
  assert.match(indexHtml, /async function sincronizarLicenciaOperadorMenu/);
  assert.match(indexHtml, /try\s*\{\s*const snapOp = await getDocFromServer\(doc\(db,\s*'operadores',\s*user\.uid\)\)/);
  assert.match(indexHtml, /Sync silencioso de perfil omitido por red inestable/);

  const bitacoraHtml = readFileSync(new URL('../apptolva_bitacora/bitacora_master.html', import.meta.url), 'utf8');
  assert.match(bitacoraHtml, /const LICENSE_EXP_WARNING_DAYS = 30;/);
  assert.match(bitacoraHtml, /window\.aplicarPerfilOperadorBitacora/);
  assert.match(bitacoraHtml, /window\.persistirLicenciaOperadorBitacora/);
  assert.match(bitacoraHtml, /vigencia_licencia:\s*String\(payload\.vigenciaLicencia \|\| payload\.licenseExp \|\| ""\)\.slice\(0, 40\)/);

  const adminHtml = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  assert.match(adminHtml, /id="btn-vista-licencias"/);
  assert.match(adminHtml, /id="vista-licencias"/);
  assert.match(adminHtml, /id="modalEditarLicenciaOperador"/);
  assert.match(adminHtml, /id="editLicenciaRequiere"/);
  assert.match(adminHtml, /value="fuera_catalogo"/);
  assert.match(adminHtml, /\['operador', 'master', 'lectura'\]/);
  assert.match(adminHtml, /Sin UID \(cuenta sin migrar\)/);
  assert.match(adminHtml, /disabled title="Este registro no tiene UID en usuarios; no se puede editar"/);
  assert.match(adminHtml, /if \(!esCorreoSuperAdmin\(\) \|\| state\.role !== 'admin'\)/);
});

test('perfil nominal omar_master@apptolva.com prioriza numero_empleado y nombre y se vincula sin duplicados al padrón de flota', () => {
  const perfilOmar = perfilValido(
    {
      rol: 'lectura',
      rol_evaluaciones: 'evaluador',
      uid: 'uid-omar-221948',
      numero_empleado: '221948',
      nombre: 'MORALES REYES OMAR IGNACIO',
      licencia: 'fed-221948',
      vigenciaLicencia: '2029-03-15'
    },
    'omar_master@apptolva.com',
    'omar_master@apptolva.com'
  );
  assert.equal(perfilOmar.rol, 'lectura');
  assert.equal(perfilOmar.rolEvaluaciones, 'evaluador');
  assert.equal(perfilOmar.numeroEmpleado, '221948');
  assert.equal(perfilOmar.nombre, 'MORALES REYES OMAR IGNACIO');
  assert.equal(perfilOmar.licencia, 'FED-221948');
  assert.equal(extraerNumeroEmpleado({ numero_empleado: '221948' }, '999999@apptolva.com'), '221948');

  assert.equal(esCuentaServicioAdmin('frank@apptolva.com', 'admin'), true);
  assert.equal(esCuentaServicioAdmin('mantenimiento@apptolva.com', 'lectura'), true);
  assert.equal(esCuentaServicioAdmin('vigilancia@apptolva.com', 'lectura'), true);
  assert.equal(esCuentaServicioAdmin('omar_master@apptolva.com', 'lectura'), false);

  const catalogoOperadores = {
    '221417': { nombre: 'AMBROSIO SOLIS FRANCISCO ALBERTO', depto: 'TRANSPORTES' },
    '221948': { nombre: 'MORALES REYES OMAR IGNACIO', depto: 'TRANSPORTES' }
  };
  const usuariosDocs = [
    { id: 'frank@apptolva.com', rol: 'admin', uid: 'uid-frank', nombre: 'FRANK' },
    { id: 'mantenimiento@apptolva.com', rol: 'lectura', uid: 'uid-mant', nombre: 'MANTENIMIENTO' },
    { id: 'vigilancia@apptolva.com', rol: 'lectura', uid: 'uid-vig', nombre: 'VIGILANCIA' },
    { id: 'bascula@apptolva.com', rol: 'lectura', uid: 'uid-oficina', nombre: 'BASCULA PLANTA', activo: true },
    { id: 'despacho@apptolva.com', rol: 'lectura', uid: 'uid-oficina-req', nombre: 'DESPACHO PATIO', activo: true },
    { id: '221417@apptolva.com', rol: 'operador', uid: 'uid-221417', numero_empleado: '221417', nombre: 'AMBROSIO SOLIS FRANCISCO ALBERTO', activo: true },
    { id: 'baja@apptolva.com', rol: 'operador', uid: 'uid-baja', numero_empleado: '99999', nombre: 'OPERADOR BAJA', activo: false, estatus: 'baja' },
    { id: '221948@apptolva.com', rol: 'operador', numero_empleado: '221948', nombre: 'MORALES REYES OMAR IGNACIO' },
    { id: 'omar_master@apptolva.com', rol: 'lectura', rol_evaluaciones: 'evaluador', uid: 'uid-omar-221948', numero_empleado: '221948', nombre: 'MORALES REYES OMAR IGNACIO', activo: true }
  ];
  const operadoresDocs = [
    { id: 'uid-omar-221948', licencia: 'LIC-OMAR-1', vigenciaLicencia: '2027-08-01' },
    { id: 'uid-oficina-req', licencia: '', vigenciaLicencia: '', requiereLicencia: true }
  ];

  const padron = construirPadronLicenciasAdmin({ usuariosDocs, operadoresDocs, catalogoOperadores });
  // Excluye frank, mantenimiento, vigilancia y baja; no duplica 221948 y lo vincula a omar_master con UID válido
  const regs221948 = padron.filter((r) => r.numeroEmpleado === '221948');
  assert.equal(regs221948.length, 1);
  assert.equal(regs221948[0].uid, 'uid-omar-221948');
  assert.equal(regs221948[0].email, 'omar_master@apptolva.com');
  assert.equal(regs221948[0].licencia, 'LIC-OMAR-1');

  assert.equal(padron.some((r) => /frank|mantenimiento|vigilancia|baja/i.test(r.email)), false);

  const hoy = new Date(2026, 11, 10);
  const vistaTodos = filtrarPadronLicenciasAdmin(padron, { filtroEstado: 'todos', ahora: hoy });
  // Flota principal: 221417, 221948 y despacho@apptolva.com (requiereLicencia: true) => 3
  assert.equal(vistaTodos.totalFlota, 3);
  assert.equal(vistaTodos.sinCapturarFlota, 2); // 221417 y despacho@
  assert.equal(vistaTodos.fueraCatalogoCount, 1); // bascula@
  assert.equal(vistaTodos.filas.some((r) => r.email === 'bascula@apptolva.com'), false);

  const vistaOficina = filtrarPadronLicenciasAdmin(padron, { filtroEstado: 'fuera_catalogo', ahora: hoy });
  assert.equal(vistaOficina.filas.length, 1);
  assert.equal(vistaOficina.filas[0].email, 'bascula@apptolva.com');
});

test('checklistPdf.js compacta 4-6+ líneas de notas dentro de MAX_OBS_H sin invadir el área de firmas', async () => {
  globalThis.self = globalThis;
  await import('../apptolva_bitacora/js/jspdf.min.js');
  const checklistPdfSrc = readFileSync(new URL('../apptolva_bitacora/js/checklistPdf.js', import.meta.url), 'utf8');

  const probarNotasConMock = (observacion) => {
    const textos = [];
    const rectangulos = [];
    let fontSizeActual = 12;
    class MockJsPDF {
      setFillColor() {}
      setDrawColor() {}
      setLineWidth() {}
      setTextColor() {}
      setFont() {}
      setFontSize(sz) { fontSizeActual = sz; }
      rect(x, y, w, h) { rectangulos.push({ x, y, w, h }); }
      roundedRect() {}
      addPage() {}
      splitTextToSize(t, maxW) {
        const texto = String(t || '');
        const maxChars = Math.max(18, Math.floor(maxW / 1.8));
        if (texto.length <= maxChars) return [texto];
        const partes = [];
        for (let i = 0; i < texto.length; i += maxChars) {
          partes.push(texto.slice(i, i + maxChars));
        }
        return partes;
      }
      line() {}
      text(txt, x, y) {
        textos.push({ txt: String(txt), x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), fontSize: fontSizeActual });
      }
      addImage() {}
    }

    const ctx = vm.createContext({ window: { jspdf: { jsPDF: MockJsPDF } }, jspdf: { jsPDF: MockJsPDF }, console });
    ctx.globalThis = ctx;
    vm.runInContext(checklistPdfSrc, ctx);
    ctx.generarPdfChecklist({
      folio: 'F-910',
      modalidad: 'sencillo',
      driverName: 'OP NOTAS',
      supervisor: 'SUP NOTAS',
      checklistData: [{ id: 'tracto', titulo: 'TRACTO CAMIÓN', observacion, categorias: [] }]
    });

    // El recuadro de NOTAS es el último rectángulo antes de las líneas de firma (altura entre 12 y 18 mm)
    const rectNotas = rectangulos.at(-1);
    const notasYMin = rectNotas.y;
    const notasYMax = rectNotas.y + rectNotas.h;
    const textosNotas = textos.filter((t) => t.y >= notasYMin && t.y <= notasYMax + 20 && !/^FIRMA|^OP NOTAS|^SUP NOTAS|^N\/A/.test(t.txt));
    return { rectNotas, textosNotas };
  };

  // 1) 6 líneas (4 o más fallas): debe usar 2 columnas con fuente <= 7pt y quedar dentro de obsY + 18
  const seisFallas = [
    '- [Balatas]: Desgaste avanzado eje delantero',
    '- [Chambers]: Fuga leve de aire en cámara 2',
    '- [Matracas]: Desajustada derecha trasera',
    '- [Extintor]: Manómetro sin presión',
    '- [Poleas]: Ruido al acelerar en frío',
    '- [Luces]: Calavera trasera izquierda fundida'
  ].join('\n');

  const resSeis = probarNotasConMock(seisFallas);
  assert.ok(resSeis.rectNotas.h <= 18, `obsH debe ser <= 18mm, fue ${resSeis.rectNotas.h}`);
  const contenidoSeis = resSeis.textosNotas.filter((t) => !t.txt.startsWith('NOTAS '));
  assert.ok(contenidoSeis.length >= 6);
  const xsUnicas = new Set(contenidoSeis.map((t) => t.x));
  assert.equal(xsUnicas.size, 2, 'Con 6 líneas debe distribuir en 2 columnas dentro del recuadro NOTAS');
  assert.ok(contenidoSeis.every((t) => t.fontSize <= 7), 'Con 6 líneas debe compactar fuente <= 7pt');
  assert.ok(
    contenidoSeis.every((t) => t.y <= resSeis.rectNotas.y + resSeis.rectNotas.h - 1),
    'Ninguna línea de NOTAS debe salirse del rectángulo'
  );

  // 2) Caso extremo (12 líneas largas): nunca debe salirse de obsY + 18 ni invadir firmas
  const doceFallas = Array.from({ length: 12 }, (_, i) => `- [Reactivo ${i + 1}]: Falla extensa reportada en inspección física número ${i + 1}`).join('\n');
  const resDoce = probarNotasConMock(doceFallas);
  assert.ok(resDoce.rectNotas.h <= 18);
  const contenidoDoce = resDoce.textosNotas.filter((t) => !t.txt.startsWith('NOTAS '));
  assert.ok(contenidoDoce.length >= 1 && contenidoDoce.length <= 5);
  assert.ok(
    contenidoDoce.every((t) => t.y <= resDoce.rectNotas.y + resDoce.rectNotas.h - 1),
    'Incluso con 12 fallas largas ninguna línea debe salirse de obsY + MAX_OBS_H'
  );

  // 3) PDF real con jsPDF verifica que se generan ambas secciones sin errores con 6 fallas
  const ctxReal = vm.createContext({ window: { jspdf: globalThis.jspdf }, jspdf: globalThis.jspdf, console });
  ctxReal.globalThis = ctxReal;
  vm.runInContext(checklistPdfSrc, ctxReal);
  const pdfNotas = ctxReal.generarPdfChecklist({
    folio: 'F-911',
    modalidad: 'sencillo',
    driverName: 'OP REAL',
    supervisor: 'SUP REAL',
    checklistData: [{ id: 'tracto', titulo: 'TRACTO', observacion: seisFallas, categorias: [] }]
  }).output();
  assert.match(pdfNotas, /Balatas/);
  assert.match(pdfNotas, /Extintor/);
  assert.doesNotMatch(pdfNotas, /FIRMA OPERADOR 2/);
});
