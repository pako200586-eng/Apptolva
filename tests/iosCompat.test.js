import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  compartirODescargarPdf,
  crearFirestoreResiliente,
  esDispositivoIOS,
  esModoStandalone,
  esNavegadorEmbebido,
  esperarConTimeout,
  estaReporteConfirmadoEnServidor,
  exportarCanvasAJpegSobreBlanco,
  formatoImagenDataUrl,
  guardarDocumentoConRecuperacionIOS,
  parseFechaSegura,
  tieneErrorRespaldoParaUid
} from '../apptolva_bitacora/js/iosCompat.js';
import { construirPayloadDescargaFirestore } from '../apptolva_bitacora/js/evaluacionDescarga.js';

test('detecta iPhone, iPad, iPadOS, WebViews y modo standalone', () => {
  assert.equal(esDispositivoIOS({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(esDispositivoIOS({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X)' }), true);
  assert.equal(esDispositivoIOS({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(esDispositivoIOS({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }), false);
  assert.equal(esDispositivoIOS({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' }), false);

  assert.equal(esNavegadorEmbebido({ userAgent: 'Mozilla/5.0 (iPhone) WhatsApp/2.24' }), true);
  assert.equal(esNavegadorEmbebido({ userAgent: 'Mozilla/5.0 (iPhone) FBAN/FBIOS' }), true);
  assert.equal(esNavegadorEmbebido({ userAgent: 'Mozilla/5.0 (iPhone) Safari/604.1' }), false);

  assert.equal(esModoStandalone({}, { standalone: true }), true);
  assert.equal(esModoStandalone({ matchMedia: (q) => ({ matches: q.includes('standalone') }) }, { standalone: false }), true);
  assert.equal(esModoStandalone({ matchMedia: () => ({ matches: false }) }, { standalone: false }), false);
});

test('parseFechaSegura evita Invalid Date en WebKit y desfase UTC en fechas sin hora', () => {
  const conEspacio = parseFechaSegura('2026-12-13 08:30');
  assert.ok(conEspacio instanceof Date && !Number.isNaN(conEspacio.getTime()));
  assert.equal(conEspacio.getFullYear(), 2026);
  assert.equal(conEspacio.getMonth(), 11);
  assert.equal(conEspacio.getDate(), 13);
  assert.equal(conEspacio.getHours(), 8);
  assert.equal(conEspacio.getMinutes(), 30);

  const soloFecha = parseFechaSegura('2026-12-13');
  assert.equal(soloFecha.getFullYear(), 2026);
  assert.equal(soloFecha.getMonth(), 11);
  assert.equal(soloFecha.getDate(), 13);
  assert.equal(soloFecha.getHours(), 0);

  assert.equal(parseFechaSegura(''), null);
  assert.equal(parseFechaSegura(null), null);
  const orig = new Date('2026-12-13T10:00:00Z');
  const clon = parseFechaSegura(orig);
  assert.notEqual(clon, orig);
  assert.equal(clon.getTime(), orig.getTime());
});

test('esperarConTimeout respeta promesas rápidas, timeouts y rechazos', async () => {
  assert.equal(await esperarConTimeout(Promise.resolve('synced'), 50, 'pending'), 'synced');
  assert.equal(await esperarConTimeout(new Promise(() => {}), 15, 'pending'), 'pending');
  await assert.rejects(
    esperarConTimeout(Promise.reject(new Error('fallo-red')), 50, 'pending'),
    /fallo-red/
  );
});

test('crearFirestoreResiliente usa singleTab en iOS, multiTab en Android y fallback a memoria', () => {
  const llamadas = [];
  const sdk = {
    initializeFirestore: (_app, opts) => {
      llamadas.push(opts);
      return { opts };
    },
    getFirestore: () => ({ fallbackGet: true }),
    persistentLocalCache: (cfg) => ({ tipo: 'persistent', ...cfg }),
    persistentSingleTabManager: (cfg) => ({ manager: 'single', ...cfg }),
    persistentMultipleTabManager: () => ({ manager: 'multi' }),
    memoryLocalCache: () => ({ tipo: 'memory' })
  };

  const iosDb = crearFirestoreResiliente({}, sdk, {
    nav: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }
  });
  assert.equal(iosDb.opts.experimentalAutoDetectLongPolling, true);
  assert.deepEqual(iosDb.opts.localCache.tabManager, { manager: 'single', forceOwnership: true });

  const androidDb = crearFirestoreResiliente({}, sdk, {
    nav: { userAgent: 'Mozilla/5.0 (Linux; Android 14)' }
  });
  assert.equal(androidDb.opts.experimentalAutoDetectLongPolling, true);
  assert.deepEqual(androidDb.opts.localCache.tabManager, { manager: 'multi' });

  const memDb = crearFirestoreResiliente({}, sdk, { persistencia: false });
  assert.equal(memDb.opts.experimentalAutoDetectLongPolling, true);
  assert.deepEqual(memDb.opts.localCache, { tipo: 'memory' });

  let intentos = 0;
  const sdkErrorIdb = {
    ...sdk,
    initializeFirestore: (_app, opts) => {
      intentos++;
      if (intentos === 1) throw new Error('IndexedDB bloqueado');
      return { opts };
    }
  };
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    const recoveredDb = crearFirestoreResiliente({}, sdkErrorIdb, {
      nav: { userAgent: 'iPhone' }
    });
    assert.equal(intentos, 2);
    assert.deepEqual(recoveredDb.opts.localCache, { tipo: 'memory' });
    assert.equal(recoveredDb.opts.experimentalAutoDetectLongPolling, true);
  } finally {
    console.warn = origWarn;
  }

  let initCallsSameApp = 0;
  const sdkMemo = {
    ...sdk,
    initializeFirestore: () => {
      initCallsSameApp++;
      return { id: 'unico' };
    }
  };
  const mismoApp = { name: 'app-unica' };
  const ref1 = crearFirestoreResiliente(mismoApp, sdkMemo, { nav: { userAgent: 'iPhone' } });
  const ref2 = crearFirestoreResiliente(mismoApp, sdkMemo, { nav: { userAgent: 'iPhone' } });
  assert.equal(initCallsSameApp, 1);
  assert.equal(ref1, ref2);

  let initCallsPrecondition = 0;
  const existente = { existente: true };
  const sdkYaInit = {
    ...sdk,
    initializeFirestore: () => {
      initCallsPrecondition++;
      const err = new Error('Firestore has already been started and its settings can no longer be changed.');
      err.code = 'failed-precondition';
      throw err;
    },
    getFirestore: () => existente
  };
  const recoveredExistente = crearFirestoreResiliente({ name: 'app-pre' }, sdkYaInit, { nav: { userAgent: 'iPhone' } });
  assert.equal(initCallsPrecondition, 1);
  assert.equal(recoveredExistente, existente);
});

test('sw.js mantiene timeout, waitUntil y emite notificación silenciosa en iOS cuando push local no aplica', async () => {
  const swSource = readFileSync(new URL('../apptolva_bitacora/sw.js', import.meta.url), 'utf8');
  assert.match(swSource, /const CACHE_VERSION = "v180";/);
  assert.match(swSource, /"\.\/js\/firebase-sdk\.js\?v=177"/);
  assert.match(swSource, /"\.\/js\/iosCompat\.js"/);
  assert.match(swSource, /new AbortController\(\)/);
  assert.match(swSource, /event\.waitUntil\(precacheOfflineUrls\(\)\.then\(\(\) => self\.skipWaiting\(\)\)\)/);
  assert.match(swSource, /\.then\(\(\) => self\.clients\.claim\(\)\)/);

  const listeners = {};
  const notificaciones = [];
  const estadoLocal = { estado: 'NO_CONDUCIENDO', fireAt270: null, fireAt300: null };
  const fakeDb = {
    transaction: () => ({
      objectStore: () => ({
        get: () => {
          const req = { result: estadoLocal, onsuccess: null, onerror: null };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        }
      })
    }),
    close() {}
  };

  const context = vm.createContext({
    URL,
    console: { log() {}, warn() {} },
    caches: {},
    indexedDB: {
      open: () => {
        const req = { result: fakeDb, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => req.onsuccess?.());
        return req;
      }
    },
    self: {
      location: { href: 'https://apptolva.test/sw.js', origin: 'https://apptolva.test' },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting() {},
      clients: { claim() {}, matchAll: async () => [] },
      registration: {
        showNotification: async (title, options) => {
          notificaciones.push({ title, options });
        }
      }
    }
  });

  vm.runInContext(swSource, context);
  assert.equal(typeof listeners.push, 'function');

  let waitPromise;
  listeners.push({
    data: {
      json: () => ({ title: '4h30', body: 'Aviso', tag: 'limite-4h30', fireAt: Date.now() })
    },
    waitUntil: (p) => { waitPromise = p; }
  });
  await waitPromise;

  assert.equal(notificaciones.length, 1);
  assert.equal(notificaciones[0].options.tag, 'nom087-sync');
  assert.equal(notificaciones[0].options.renotify, false);
  assert.equal(notificaciones[0].options.silent, true);
});

test('todos los módulos usan firebase-sdk.js?v=177 y los candados de gesto iOS en checklist, emergencias y bitácora', () => {
  const archivosBundle = [
    '../apptolva_bitacora/index.html',
    '../apptolva_bitacora/bitacora_master.html',
    '../apptolva_bitacora/emergencia.html',
    '../apptolva_bitacora/admin.html',
    '../apptolva_bitacora/evaluaciones.html',
    '../apptolva_bitacora/evaluacion_apptolva.html',
    '../apptolva_bitacora/ranking.html',
    '../apptolva_bitacora/viewer.html',
    '../apptolva_bitacora/js/emergencias.js',
    '../apptolva_bitacora/js/sincronizarOperadores.js'
  ];

  for (const rel of archivosBundle) {
    const contenido = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(contenido, /firebase-sdk\.js['"]/, `${rel} debe versionar firebase-sdk.js?v=177`);
  }

  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /id="checklistConfirmModal"/);
  assert.match(indexHtml, /id="btnChecklistDescargarPdf"/);
  assert.match(indexHtml, /Enviando al panel, no bloquees el teléfono/);
  const procesarFinalSrc = indexHtml.slice(indexHtml.indexOf('async function procesarFinal()'), indexHtml.indexOf('let checklistConfirmadoActual = null;'));
  assert.doesNotMatch(procesarFinalSrc, /\.save\(/);
  assert.doesNotMatch(procesarFinalSrc, /limpiarEstadoChecklistPorCompleto\(/);

  const emergenciaHtml = readFileSync(new URL('../apptolva_bitacora/emergencia.html', import.meta.url), 'utf8');
  assert.doesNotMatch(emergenciaHtml, /window\.open\(/);

  const bitacoraHtml = readFileSync(new URL('../apptolva_bitacora/bitacora_master.html', import.meta.url), 'utf8');
  assert.match(bitacoraHtml, /window\.refrescarBitacoraAlDespertar/);
  assert.match(bitacoraHtml, /Enviando cierre de turno al panel, no bloquees el teléfono/);
});

test('sw.js aplica timeout solo cuando hay caché previo y sirve firebase-sdk.js?v=177 con Cache-First', async () => {
  const swSource = readFileSync(new URL('../apptolva_bitacora/sw.js', import.meta.url), 'utf8');
  const listeners = {};
  const cacheStore = new Map();
  const fetchCalls = [];
  let fetchMode = 'hang';

  const makeCache = () => ({
    put: async (req, res) => {
      const key = typeof req === 'string' ? req : req.url;
      cacheStore.set(key, res);
    }
  });

  const context = vm.createContext({
    URL,
    Request: class Request { constructor(u) { this.url = String(u); } },
    Response: class Response {
      constructor(body, init = {}) { this.body = body; this.status = init.status || 200; this.ok = this.status >= 200 && this.status < 300; }
      clone() { return new Response(this.body, { status: this.status }); }
    },
    AbortController,
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {} },
    caches: {
      open: async () => makeCache(),
      match: async (req) => cacheStore.get(typeof req === 'string' ? req : req.url) || undefined
    },
    fetch: (req, opts) => {
      const url = typeof req === 'string' ? req : req.url;
      fetchCalls.push({ url, hasSignal: Boolean(opts?.signal) });
      if (fetchMode === 'hang') {
        return new Promise((_, reject) => {
          opts?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        });
      }
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(new context.Response('ok-red', { status: 200 }));
        }, 40);
      });
    },
    self: {
      location: { href: 'https://apptolva.test/sw.js', origin: 'https://apptolva.test' },
      addEventListener: (name, fn) => { listeners[name] = fn; },
      skipWaiting() {},
      clients: { claim() {}, matchAll: async () => [] },
      registration: { showNotification: async () => {} }
    }
  });

  vm.runInContext(swSource, context);

  // Caso A: Con caché previo, aborta tras timeoutMs y devuelve respaldo
  cacheStore.set('https://apptolva.test/index.html', new context.Response('ok-cache', { status: 200 }));
  const resCache = await context.networkFirstRequest({ url: 'https://apptolva.test/index.html', method: 'GET' }, 15);
  assert.equal(resCache.body, 'ok-cache');
  assert.equal(fetchCalls[0].hasSignal, true);

  // Caso B: Sin caché (primer arranque 3G lento), NO aborta aunque tarde >15 ms y guarda en caché
  fetchMode = 'slow-ok';
  const resSlow = await context.networkFirstRequest({ url: 'https://apptolva.test/bitacora_master.html', method: 'GET' }, 15);
  assert.equal(resSlow.body, 'ok-red');
  assert.equal(fetchCalls[1].hasSignal, false);
  assert.equal(cacheStore.get('https://apptolva.test/bitacora_master.html')?.body, 'ok-red');

  // Caso C: Vendor firebase-sdk.js?v=177 se sirve Cache-First sin llamar fetch de red
  const callsBeforeVendor = fetchCalls.length;
  cacheStore.set('https://apptolva.test/js/firebase-sdk.js?v=177', new context.Response('bundle-v177', { status: 200 }));
  let responded;
  listeners.fetch({
    request: { url: 'https://apptolva.test/js/firebase-sdk.js?v=177', method: 'GET', destination: 'script', mode: 'cors' },
    respondWith: (p) => { responded = p; }
  });
  const vendorRes = await responded;
  assert.equal(vendorRes.body, 'bundle-v177');
  assert.equal(fetchCalls.length, callsBeforeVendor);
});

test('index.html limpia borrador y firmas al reabrir si el checklist anterior ya fue enviado desde el modal', () => {
  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /const CHECKLIST_ULTIMO_ENVIADO_KEY = 'apptolva_checklist_ultimo_enviado';/);
  const procesarFinalSrc = indexHtml.slice(indexHtml.indexOf('async function procesarFinal()'), indexHtml.indexOf('let checklistConfirmadoActual = null;'));
  assert.match(procesarFinalSrc, /localStorage\.setItem\(CHECKLIST_ULTIMO_ENVIADO_KEY/);
  assert.match(procesarFinalSrc, /ignorarAutoGuardado = true;/);

  const storageMap = new Map([
    ['bachoco_tolva_draft_v9', JSON.stringify({ inputs: { revUnidad: '14123' }, checklist: { 'tracto-Llantas': 'BIEN' } })],
    ['apptolva_sig_op', 'data:image/png;base64,SIG1'],
    ['apptolva_sig_op2', 'data:image/png;base64,SIG2'],
    ['apptolva_sig_sup', 'data:image/png;base64,SIG3'],
    ['apptolva_pending_firestore_report_id', 'rep1'],
    ['apptolva_pending_firestore_report_draft', '{}'],
    ['apptolva_checklist_ultimo_enviado', JSON.stringify({ reportId: 'rep1', folio: 'F-1001' })],
    ['apptolva_pending_firestore_backup_rep1', JSON.stringify({ projectId: 'demo', uid: 'u1', data: { id: 'rep1', owner_uid: 'u1' } })],
    ['nom087_checklist_compartido', JSON.stringify({ inputs: { revUnidad: '14123' } })]
  ]);

  const inputEl = { id: 'revUnidad', value: '14123', style: {}, readOnly: false, removeAttribute() {}, dispatchEvent() {} };
  const sigEliminadas = [];
  let renderCalls = 0;

  const snippet = indexHtml.slice(
    indexHtml.indexOf('        function limpiarEstadoChecklistPorCompleto()'),
    indexHtml.indexOf('        function borrarDatosLocales()')
  );

  const context = vm.createContext({
    STORAGE_KEY: 'bachoco_tolva_draft_v9',
    FIRESTORE_PENDING_REPORT_ID_KEY: 'apptolva_pending_firestore_report_id',
    FIRESTORE_PENDING_REPORT_DRAFT_KEY: 'apptolva_pending_firestore_report_draft',
    CHECKLIST_ULTIMO_ENVIADO_KEY: 'apptolva_checklist_ultimo_enviado',
    ignorarAutoGuardado: false,
    autoSaveTimer: null,
    mostrarAlertaPendientes: true,
    revResults: { 'tracto-Llantas': 'BIEN' },
    obsData: { tracto: 'nota', tolva1: '', dolly: '', tolva2: '' },
    inicioInspeccionMs: 123456,
    modalidadActual: 'full',
    clearTimeout,
    Event: class Event { constructor(t) { this.type = t; } },
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k)
    },
    document: {
      querySelectorAll: () => [inputEl],
      getElementById: (id) => (id === 'revUnidad' ? inputEl : null)
    },
    window: { aplicarPerfilOperadorChecklist() {} },
    delSig: (k) => { sigEliminadas.push(k); storageMap.delete(k); },
    setModalidad() {},
    setRevTab() {},
    actualizarFirmasUI() {},
    actualizarTimerInspeccionUI() {},
    actualizarEstadoGuardadoUI() {},
    filtrarResultadosChecklist: (v) => v,
    actualizarVisibilidadFirmaOp2() {},
    renderRevList: () => { renderCalls++; },
    actualizarLabelOp() {},
    console: { error() {} }
  });

  vm.runInContext(snippet, context);
  context.cargarDatosGuardados();

  assert.equal(storageMap.has('bachoco_tolva_draft_v9'), false);
  assert.equal(storageMap.has('apptolva_checklist_ultimo_enviado'), false);
  assert.equal(storageMap.has('apptolva_sig_op'), false);
  assert.equal(storageMap.has('apptolva_sig_op2'), false);
  assert.equal(storageMap.has('apptolva_sig_sup'), false);
  assert.deepEqual(sigEliminadas, ['apptolva_sig_op', 'apptolva_sig_op2', 'apptolva_sig_sup']);
  assert.equal(inputEl.value, '');
  assert.equal(context.ignorarAutoGuardado, false);
  assert.equal(renderCalls, 1);

  // No debe borrar respaldos pendientes ni datos compartidos hacia bitácora
  assert.equal(storageMap.has('apptolva_pending_firestore_backup_rep1'), true);
  assert.equal(storageMap.has('nom087_checklist_compartido'), true);
});

test('compartirODescargarPdf usa navigator.share en iOS y revoca Blob URLs previas en fallback', async () => {
  const compartidos = [];
  const resShare = await compartirODescargarPdf(
    { output: () => new Blob(['pdf'], { type: 'application/pdf' }) },
    'REPORTE_14123.pdf',
    {
      nav: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        canShare: ({ files }) => files.length === 1 && files[0].type === 'application/pdf',
        share: async (data) => { compartidos.push(data); }
      }
    }
  );
  assert.equal(resShare.modo, 'share');
  assert.equal(compartidos.length, 1);
  assert.equal(compartidos[0].files[0].name, 'REPORTE_14123.pdf');

  const resCancel = await compartirODescargarPdf(
    new Blob(['pdf'], { type: 'application/pdf' }),
    'CANCELADO.pdf',
    {
      nav: {
        userAgent: 'iPhone',
        canShare: () => true,
        share: async () => { throw Object.assign(new Error('cancelado'), { name: 'AbortError' }); }
      }
    }
  );
  assert.equal(resCancel.modo, 'cancelled');

  const creados = [];
  const revocados = [];
  const abiertas = [];
  const urlApi = {
    createObjectURL: () => {
      const u = `blob:pdf-${creados.length + 1}`;
      creados.push(u);
      return u;
    },
    revokeObjectURL: (u) => { revocados.push(u); }
  };
  const navIosSinShare = { userAgent: 'iPhone' };
  const winOpen = { open: (u) => { abiertas.push(u); return {}; } };

  const fb1 = await compartirODescargarPdf(new Blob(['1'], { type: 'application/pdf' }), 'a.pdf', {
    nav: navIosSinShare, win: winOpen, urlApi, doc: null
  });
  const fb2 = await compartirODescargarPdf(new Blob(['2'], { type: 'application/pdf' }), 'b.pdf', {
    nav: navIosSinShare, win: winOpen, urlApi, doc: null
  });
  assert.equal(fb1.modo, 'blob-url');
  assert.equal(fb2.modo, 'blob-url');
  assert.deepEqual(abiertas, ['blob:pdf-1', 'blob:pdf-2']);
  assert.deepEqual(revocados, ['blob:pdf-1']);

  const guardados = [];
  const resDesktop = await compartirODescargarPdf(
    { save: (n) => guardados.push(n), output: () => new Blob(['x'], { type: 'application/pdf' }) },
    'desktop.pdf',
    { nav: { userAgent: 'Mozilla/5.0 (Windows NT 10.0)' } }
  );
  assert.equal(resDesktop.modo, 'save');
  assert.deepEqual(guardados, ['desktop.pdf']);
});

test('exportarCanvasAJpegSobreBlanco pinta fondo blanco, libera canvas y formatoImagenDataUrl distingue JPEG/PNG', () => {
  const ops = [];
  const tempCanvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      set fillStyle(v) { ops.push(['fillStyle', v]); },
      fillRect: (...args) => ops.push(['fillRect', ...args]),
      drawImage: (...args) => ops.push(['drawImage', ...args])
    }),
    toDataURL: (mime, q) => {
      ops.push(['toDataURL', mime, q]);
      return 'data:image/jpeg;base64,OK';
    }
  };
  const sourceCanvas = { width: 500, height: 240 };
  const out = exportarCanvasAJpegSobreBlanco(sourceCanvas, {
    quality: 0.75,
    doc: { createElement: () => tempCanvas }
  });

  assert.equal(out, 'data:image/jpeg;base64,OK');
  assert.deepEqual(ops[0], ['fillStyle', '#FFFFFF']);
  assert.deepEqual(ops[1], ['fillRect', 0, 0, 500, 240]);
  assert.deepEqual(ops[2], ['drawImage', sourceCanvas, 0, 0]);
  assert.deepEqual(ops[3], ['toDataURL', 'image/jpeg', 0.75]);
  assert.equal(tempCanvas.width, 0);
  assert.equal(tempCanvas.height, 0);

  assert.equal(formatoImagenDataUrl('data:image/jpeg;base64,AAA'), 'JPEG');
  assert.equal(formatoImagenDataUrl('data:image/jpg;base64,AAA'), 'JPEG');
  assert.equal(formatoImagenDataUrl('data:image/png;base64,AAA'), 'PNG');
});

test('cerrarModalChecklistConfirmado limpia apptolva_checklist_ultimo_enviado y restaura ignorarAutoGuardado', () => {
  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const start = indexHtml.indexOf('        function cerrarModalChecklistConfirmado(');
  const end = indexHtml.indexOf("        document.getElementById('btnChecklistDescargarPdf')", start);
  assert.ok(start >= 0 && end > start);

  const clases = { add() {}, remove() {} };
  let limpiado = false;
  let restaurado = false;
  let navegadoA = null;
  const context = vm.createContext({
    checklistConfirmadoActual: { btn: {}, originalText: 'Enviar', msg: {} },
    ignorarAutoGuardado: true,
    document: { getElementById: () => ({ classList: clases }) },
    limpiarEstadoChecklistPorCompleto: () => { limpiado = true; },
    restaurarBoton: () => { restaurado = true; },
    nav: (d) => { navegadoA = d; },
    window: { scrollTo() {} }
  });
  vm.runInContext(indexHtml.slice(start, end), context);
  context.cerrarModalChecklistConfirmado('rev');

  assert.equal(limpiado, true);
  assert.equal(restaurado, true);
  assert.equal(navegadoA, 'rev');
  assert.equal(context.ignorarAutoGuardado, false);
  assert.equal(context.checklistConfirmadoActual, null);
});

test('Fases 3 y 4: viewer iOS sin iframe, compresión segura en emergencia, degradación WebKit y UX móvil en los 8 HTML', () => {
  const viewerHtml = readFileSync(new URL('../apptolva_bitacora/viewer.html', import.meta.url), 'utf8');
  assert.match(viewerHtml, /mostrarVistaPdfIOS/);
  assert.match(viewerHtml, /apptolvaCompartirODescargarPdf/);
  assert.match(viewerHtml, /Abrir \/ Compartir PDF/);

  const emergenciaHtml = readFileSync(new URL('../apptolva_bitacora/emergencia.html', import.meta.url), 'utf8');
  assert.match(emergenciaHtml, /URL\.createObjectURL\(file\)/);
  assert.match(emergenciaHtml, /URL\.revokeObjectURL\(objUrl\)/);
  assert.match(emergenciaHtml, /canvas\.width = 0;\s*canvas\.height = 0;/);
  assert.doesNotMatch(emergenciaHtml, /readAsDataURL/);

  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  assert.match(indexHtml, /exportarFirmaJpegConFondoBlanco/);
  assert.match(indexHtml, /reproducirRespuestaAI/);
  assert.match(indexHtml, /<span>Escuchar<\/span>/);

  const bitacoraHtml = readFileSync(new URL('../apptolva_bitacora/bitacora_master.html', import.meta.url), 'utf8');
  assert.match(bitacoraHtml, /window\.volverAlMenuSeguro/);
  assert.doesNotMatch(bitacoraHtml, /onclick="window\.history\.back\(\)"/);
  assert.match(bitacoraHtml, /id="btnEscanerVIN"/);
  assert.match(bitacoraHtml, /id="vinManualHint"/);
  assert.match(bitacoraHtml, /id="bitacoraPdfModal"/);

  const htmlPages = [
    'index.html',
    'bitacora_master.html',
    'emergencia.html',
    'viewer.html',
    'ranking.html',
    'evaluaciones.html',
    'evaluacion_apptolva.html',
    'admin.html'
  ];

  for (const page of htmlPages) {
    const content = readFileSync(new URL(`../apptolva_bitacora/${page}`, import.meta.url), 'utf8');
    assert.match(content, /viewport-fit=cover/, `${page} debe incluir viewport-fit=cover`);
    assert.match(content, /name="apple-mobile-web-app-capable" content="yes"/, `${page} debe incluir apple-mobile-web-app-capable`);
    assert.match(content, /rel="apple-touch-icon"/, `${page} debe incluir apple-touch-icon`);
    assert.match(content, /env\(safe-area-inset-/, `${page} debe aplicar safe-area-inset`);
    assert.match(content, /font-size:\s*16px\s*!important/, `${page} debe asegurar inputs 16px en iOS`);
    assert.match(content, /100dvh/, `${page} debe incluir fallback progresivo 100dvh`);
  }
});

test('emergencia.html comprimirImagen garantiza <= 560,000 caracteres bajando calidad y resolución, y limpia recursos', async () => {
  const emergenciaHtml = readFileSync(new URL('../apptolva_bitacora/emergencia.html', import.meta.url), 'utf8');
  const start = emergenciaHtml.indexOf('const MAX_FOTO_BASE64_CHARS');
  const end = emergenciaHtml.indexOf('function onFallaFotoSeleccionada', start);
  assert.ok(start >= 0 && end > start);

  const intentos = [];
  const revocadas = [];
  const canvasCreados = [];

  class FakeImage {
    set src(val) {
      this._src = val;
      if (val) {
        this.width = 4000;
        this.height = 3000;
        setImmediate(() => this.onload?.());
      }
    }
    get src() { return this._src; }
  }

  const fakeDoc = {
    createElement: () => {
      const c = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage() {} }),
        toDataURL: (_mime, quality) => {
          intentos.push({ width: c.width, height: c.height, quality });
          // Fuerza a pasar por todas las calidades de 1280px y luego aceptar 960px con calidad 0.58
          const chars = (c.width <= 960 && quality <= 0.58) ? 420000 : 580000;
          return `data:image/jpeg;base64,${'A'.repeat(chars)}`;
        }
      };
      canvasCreados.push(c);
      return c;
    }
  };

  const context = vm.createContext({
    document: fakeDoc,
    Image: FakeImage,
    URL: {
      createObjectURL: () => 'blob:foto-48mp',
      revokeObjectURL: (u) => revocadas.push(u)
    }
  });
  vm.runInContext(emergenciaHtml.slice(start, end), context);

  const b64 = await context.comprimirImagen({ size: 8000000 });
  assert.equal(b64.length, 420000);
  assert.ok(b64.length <= 560000);
  assert.deepEqual(revocadas, ['blob:foto-48mp']);
  assert.equal(canvasCreados[0].width, 0);
  assert.equal(canvasCreados[0].height, 0);
  assert.ok(intentos.some((i) => i.width === 1280 && i.quality === 0.72));
  assert.ok(intentos.some((i) => i.width === 960 && i.quality === 0.58));
});

test('guardarDocumentoConRecuperacionIOS omite lecturas en éxito y confirma vía getDoc ante permission-denied', async () => {
  const crearStorage = () => {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k)
    };
  };

  // Camino feliz: cero llamadas a getDoc
  let getDocCalls = 0;
  const resOk = await guardarDocumentoConRecuperacionIOS({
    ref: { id: 'chk-1' },
    data: { id: 'chk-1', owner_uid: 'op-1', report_type: 'checklist' },
    user: { uid: 'op-1', isAnonymous: false },
    setDoc: async () => {},
    getDoc: async () => { getDocCalls++; return { exists: () => false }; },
    storage: crearStorage()
  });
  assert.equal(resOk.estado, 'synced');
  assert.equal(getDocCalls, 0);

  // permission-denied pero getDoc confirma existencia del mismo checklist -> already-synced
  let getDocPermCalls = 0;
  const resConfirmado = await guardarDocumentoConRecuperacionIOS({
    ref: { id: 'chk-2' },
    data: { id: 'chk-2', owner_uid: 'op-1', report_type: 'checklist' },
    user: { uid: 'op-1', isAnonymous: false },
    setDoc: async () => { throw Object.assign(new Error('denied'), { code: 'permission-denied' }); },
    getDoc: async () => {
      getDocPermCalls++;
      return {
        id: 'chk-2',
        exists: () => true,
        metadata: { fromCache: false },
        data: () => ({ id: 'chk-2', report_type: 'checklist', owner_uid: 'op-1' })
      };
    },
    storage: crearStorage()
  });
  assert.equal(resConfirmado.estado, 'already-synced');
  assert.equal(resConfirmado.yaExistiaEnServidor, true);
  assert.equal(getDocPermCalls, 1);

  // Recuperación única de owner_uid para sesión anónima regenerada cuando no existe en servidor
  const escritos = [];
  const storageAnon = crearStorage();
  const resAnon = await guardarDocumentoConRecuperacionIOS({
    ref: { id: 'emg-1' },
    data: { id: 'emg-1', owner_uid: 'anon-viejo', report_type: 'emergencia' },
    user: { uid: 'anon-nuevo', isAnonymous: true },
    setDoc: async (_ref, d) => {
      escritos.push(d.owner_uid);
      if (d.owner_uid === 'anon-viejo') {
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      }
    },
    getDoc: async () => { throw Object.assign(new Error('denied'), { code: 'permission-denied' }); },
    storage: storageAnon
  });
  assert.equal(resAnon.estado, 'synced');
  assert.equal(resAnon.ownerActualizado, true);
  assert.deepEqual(escritos, ['anon-viejo', 'anon-nuevo']);

  // Si falla también el reintento único, marca error y NO cicla automáticamente; nunca reasigna owner_uid a cuenta con correo
  let intentosLoop = 0;
  let getDocLoop = 0;
  const storageLoop = crearStorage();
  await assert.rejects(
    guardarDocumentoConRecuperacionIOS({
      ref: { id: 'emg-2' },
      data: { id: 'emg-2', owner_uid: 'anon-viejo', report_type: 'emergencia' },
      user: { uid: 'anon-nuevo', isAnonymous: true },
      setDoc: async () => {
        intentosLoop++;
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      },
      getDoc: async () => { getDocLoop++; return { exists: () => false }; },
      storage: storageLoop
    }),
    { code: 'permission-denied' }
  );
  assert.equal(intentosLoop, 2); // 1 intento original + 1 recuperación anónima única
  assert.equal(getDocLoop, 1);
  assert.equal(tieneErrorRespaldoParaUid(storageLoop, 'emg-2', 'anon-nuevo'), true);

  await assert.rejects(
    guardarDocumentoConRecuperacionIOS({
      ref: { id: 'emg-2' },
      data: { id: 'emg-2', owner_uid: 'anon-viejo', report_type: 'emergencia' },
      user: { uid: 'anon-nuevo', isAnonymous: true },
      setDoc: async () => { intentosLoop++; },
      getDoc: async () => { getDocLoop++; return { exists: () => false }; },
      storage: storageLoop,
      forzarReintento: false
    }),
    (err) => err.code === 'permission-denied' && err.yaMarcadoError === true
  );
  assert.equal(intentosLoop, 2);
  assert.equal(getDocLoop, 1);

  const escritosEmail = [];
  await assert.rejects(
    guardarDocumentoConRecuperacionIOS({
      ref: { id: 'chk-3' },
      data: { id: 'chk-3', owner_uid: 'otro-uid', report_type: 'checklist' },
      user: { uid: 'op-email', isAnonymous: false },
      setDoc: async (_r, d) => {
        escritosEmail.push(d.owner_uid);
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      },
      getDoc: async () => ({ exists: () => false }),
      storage: crearStorage()
    }),
    { code: 'permission-denied' }
  );
  assert.deepEqual(escritosEmail, ['otro-uid']);
});

test('evaluaciones.html normaliza siempre evaluadorEmail en minúsculas y exige correo autenticado', async () => {
  const evaluacionesHtml = readFileSync(new URL('../apptolva_bitacora/evaluaciones.html', import.meta.url), 'utf8');
  const start = evaluacionesHtml.indexOf('window.guardarDescargaFirebase = async function(evalData)');
  const end = evaluacionesHtml.indexOf('</script>', start);
  assert.ok(start >= 0 && end > start);

  const guardados = [];
  const context = vm.createContext({
    window: {},
    db: {},
    auth: { currentUser: { email: '  Master.Uno@AppTolva.COM  ', displayName: 'Master Uno' } },
    currentEvaluatorEmail: 'otro@apptolva.com',
    currentEvaluatorName: 'Master Uno',
    getEvaluatorName: () => 'Master Uno',
    construirPayloadDescargaFirestore,
    doc: (_db, col, id) => ({ col, id }),
    setDoc: async (ref, data) => { guardados.push({ ref, data }); },
    crypto: { randomUUID: () => '12345678-1234-4000-8000-123456789012' },
    console: { log() {}, error() {} }
  });
  vm.runInContext(evaluacionesHtml.slice(start, end), context);

  const res = await context.window.guardarDescargaFirebase({
    folio: 'DESC-NORM-1',
    operador: 'OP 1',
    fecha: '2026-12-13',
    granja: 'G1',
    economico: '14120',
    calificacion: 90,
    resultado: 'APTO (APROBADO)',
    observaciones: 'OK',
    respuestas: { s1_1: 'SI' }
  });
  assert.equal(res.payload.evaluadorEmail, 'master.uno@apptolva.com');
  assert.equal(guardados[0].data.evaluadorEmail, 'master.uno@apptolva.com');

  context.auth.currentUser.email = '';
  context.currentEvaluatorEmail = '';
  await assert.rejects(
    context.window.guardarDescargaFirebase({ folio: 'DESC-ERR' }),
    /correo del evaluador/
  );
});

test('estaReporteConfirmadoEnServidor para bitacora solo confirma turnoCerrado === true y no folio_definitivo solo', () => {
  const data = { id: 'bit-1', owner_uid: 'op-1', report_type: 'bitacora' };
  const user = { uid: 'op-1' };

  const snapConSoloFolio = {
    id: 'bit-1',
    exists: () => true,
    metadata: { fromCache: false },
    data: () => ({ id: 'bit-1', owner_uid: 'op-1', report_type: 'bitacora', turnoCerrado: false, folio_definitivo: 'NOM-000123' })
  };
  assert.equal(estaReporteConfirmadoEnServidor(snapConSoloFolio, data, user), false);

  const snapCerrada = {
    id: 'bit-1',
    exists: () => true,
    metadata: { fromCache: false },
    data: () => ({ id: 'bit-1', owner_uid: 'op-1', report_type: 'bitacora', turnoCerrado: true, folio_definitivo: 'NOM-000123' })
  };
  assert.equal(estaReporteConfirmadoEnServidor(snapCerrada, data, user), true);
});
