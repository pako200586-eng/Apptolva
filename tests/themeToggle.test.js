import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function cargarModuloTema() {
  const codigo = readFileSync(new URL('../apptolva_bitacora/js/themeToggle.js', import.meta.url), 'utf8');
  const contexto = { window: {} };
  vm.runInNewContext(codigo, contexto);
  return contexto.window.apptolvaTheme;
}

function crearStorage(inicial = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (k) => (datos.has(k) ? datos.get(k) : null),
    setItem: (k, v) => datos.set(k, String(v)),
    removeItem: (k) => datos.delete(k)
  };
}

function crearDocumentoMock() {
  const clases = new Set();
  const listeners = new Map();
  const metaColorScheme = {
    content: 'light dark',
    setAttribute(nombre, valor) {
      if (nombre === 'content') this.content = valor;
    }
  };
  const crearSpan = () => {
    const c = new Set();
    return {
      classList: {
        toggle: (n, force) => (force === undefined ? (c.has(n) ? (c.delete(n), false) : (c.add(n), true)) : (force ? (c.add(n), true) : (c.delete(n), false))),
        contains: (n) => c.has(n)
      }
    };
  };
  const crearBoton = () => {
    const attrs = {};
    const optLight = crearSpan();
    const optDark = crearSpan();
    return {
      dataset: {},
      attrs,
      optLight,
      optDark,
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      querySelector(sel) {
        if (sel === '.theme-option-light') return optLight;
        if (sel === '.theme-option-dark') return optDark;
        return null;
      },
      addEventListener(evt, fn) {
        if (!listeners.has(evt)) listeners.set(evt, []);
        listeners.get(evt).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) fn();
      }
    };
  };

  const boton = crearBoton();
  const doc = {
    readyState: 'complete',
    documentElement: {
      dataset: {},
      classList: {
        toggle(nombre, force) {
          if (force === undefined) {
            if (clases.has(nombre)) { clases.delete(nombre); return false; }
            clases.add(nombre);
            return true;
          }
          if (force) clases.add(nombre);
          else clases.delete(nombre);
          return Boolean(force);
        },
        contains: (nombre) => clases.has(nombre)
      }
    },
    querySelector: (sel) => (sel === 'meta[name="color-scheme"]' ? metaColorScheme : null),
    querySelectorAll: (sel) => (sel === '[data-theme-toggle]' ? [boton] : []),
    boton,
    metaColorScheme
  };
  return doc;
}

test('guarda y lee apptolva_theme en localStorage y respeta prefers-color-scheme cuando no existe', () => {
  const tema = cargarModuloTema();
  assert.equal(tema.THEME_STORAGE_KEY, 'apptolva_theme');

  const vacio = crearStorage();
  assert.equal(tema.leerTemaGuardado(vacio), null);
  assert.equal(tema.resolverTemaInicial({ storage: vacio, matchMedia: () => ({ matches: true }) }), 'dark');
  assert.equal(tema.resolverTemaInicial({ storage: vacio, matchMedia: () => ({ matches: false }) }), 'light');

  // El valor guardado en localStorage tiene prioridad sobre prefers-color-scheme.
  const guardadoClaro = crearStorage({ apptolva_theme: 'light' });
  assert.equal(tema.leerTemaGuardado(guardadoClaro), 'light');
  assert.equal(tema.resolverTemaInicial({ storage: guardadoClaro, matchMedia: () => ({ matches: true }) }), 'light');

  tema.guardarTema('dark', guardadoClaro);
  assert.equal(guardadoClaro.getItem('apptolva_theme'), 'dark');
  assert.equal(tema.leerTemaGuardado(guardadoClaro), 'dark');

  // Valores inválidos se ignoran de forma segura.
  const invalido = crearStorage({ apptolva_theme: 'azul' });
  assert.equal(tema.leerTemaGuardado(invalido), null);
});

test('alternarTema e iniciarTemaUI aplican clase dark, meta color-scheme, etiquetas accesibles y persisten apptolva_theme', () => {
  const tema = cargarModuloTema();
  const storage = crearStorage();
  const doc = crearDocumentoMock();
  let changeHandler = null;
  const matchMedia = () => ({
    matches: false,
    addEventListener(evt, fn) {
      if (evt === 'change') changeHandler = fn;
    }
  });
  const winListeners = {};
  const win = {
    addEventListener(evt, fn) { winListeners[evt] = fn; }
  };

  tema.iniciarTemaUI({ storage, doc, win, matchMedia });
  assert.equal(doc.documentElement.classList.contains('dark'), false);
  assert.equal(doc.documentElement.dataset.theme, 'light');
  assert.equal(doc.metaColorScheme.content, 'light');
  assert.equal(doc.boton.getAttribute('aria-label'), 'Cambiar a tema oscuro');
  assert.equal(doc.boton.getAttribute('aria-pressed'), 'false');

  // Cambio del sistema sin preferencia guardada actualiza en vivo.
  changeHandler({ matches: true });
  assert.equal(doc.documentElement.classList.contains('dark'), true);
  assert.equal(doc.boton.getAttribute('aria-label'), 'Cambiar a tema claro');
  assert.equal(storage.getItem('apptolva_theme'), null);

  // Al hacer clic en el botón persiste la selección en apptolva_theme.
  doc.boton.click();
  assert.equal(storage.getItem('apptolva_theme'), 'light');
  assert.equal(doc.documentElement.classList.contains('dark'), false);
  assert.equal(doc.metaColorScheme.content, 'light');

  doc.boton.click();
  assert.equal(storage.getItem('apptolva_theme'), 'dark');
  assert.equal(doc.documentElement.classList.contains('dark'), true);
  assert.equal(doc.documentElement.dataset.theme, 'dark');
  assert.equal(doc.metaColorScheme.content, 'dark');
  assert.equal(doc.boton.getAttribute('aria-label'), 'Cambiar a tema claro');
  assert.equal(doc.boton.getAttribute('aria-pressed'), 'true');

  // Un cambio del sistema posterior no sobrescribe el tema fijado por el usuario.
  changeHandler({ matches: false });
  assert.equal(doc.documentElement.classList.contains('dark'), true);
  assert.equal(storage.getItem('apptolva_theme'), 'dark');

  // Sincronización entre pestañas mediante evento storage.
  storage.setItem('apptolva_theme', 'light');
  winListeners.storage({ key: 'apptolva_theme' });
  assert.equal(doc.documentElement.classList.contains('dark'), false);
});

test('index.html incluye nuevo fondo de login, script temprano en head y botones de cambio de tema', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));

  assert.match(head, /<meta name="color-scheme" content="light dark">/);
  assert.match(head, /localStorage\.getItem\(['"]apptolva_theme['"]\)/);
  assert.match(head, /prefers-color-scheme:\s*dark/);
  assert.match(head, /tailwind\.config\s*=\s*\{\s*darkMode:\s*['"]selector['"]\s*\}/);
  assert.match(head, /src="\.\/js\/themeToggle\.js"/);

  // Reemplaza el fondo naranja sólido del overlay de login por fondo neutro claro y pizarra oscuro.
  assert.doesNotMatch(html, /#login-overlay\s*\{[^}]*background:\s*#ea580c/);
  assert.match(html, /#login-overlay[\s\S]*#f8fafc[\s\S]*#eef2f6/);
  assert.match(html, /html\.dark\s+#login-overlay\s*\{\s*background:\s*#0f172a;/);
  assert.match(html, /html\.dark\s+\.login-card[\s\S]*background-color:\s*#1e293b;[\s\S]*border-color:\s*#334155;/);

  // Botón compacto en esquina de login y en barra superior de index.html.
  assert.match(html, /id="theme-toggle-login"[^>]*data-theme-toggle/);
  assert.match(html, /id="theme-toggle-header"[^>]*data-theme-toggle/);
  assert.match(html, /Cambiar a tema oscuro/);
  assert.match(html, /Cambiar a tema claro/);
});

test('admin.html incluye botón de tema junto a Actualizar, script temprano y estilos dark', () => {
  const html = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));

  assert.match(head, /<meta name="color-scheme" content="light dark">/);
  assert.match(head, /localStorage\.getItem\(['"]apptolva_theme['"]\)/);
  assert.match(head, /prefers-color-scheme:\s*dark/);
  assert.match(head, /tailwind\.config\s*=\s*\{\s*darkMode:\s*['"]selector['"]\s*\}/);
  assert.match(head, /src="\.\/js\/themeToggle\.js"/);

  // Botón visible junto a #refreshBtn (sin clase hidden).
  const idxRefresh = html.indexOf('id="refreshBtn"');
  const idxHerramientas = html.indexOf('id="herramientas-menu-wrap"');
  assert.ok(idxRefresh !== -1 && idxHerramientas > idxRefresh);
  const bloqueBarra = html.slice(idxRefresh, idxHerramientas);
  assert.match(bloqueBarra, /id="theme-toggle-admin"[^>]*data-theme-toggle/);
  assert.doesNotMatch(bloqueBarra, /id="theme-toggle-admin"[^>]*class="[^"]*\bhidden\b/);
  assert.match(html, /Cambiar a tema oscuro/);
  assert.match(html, /Cambiar a tema claro/);
  assert.match(html, /html\.dark\s+#menu-herramientas/);
  assert.match(html, /html\.dark\s+\.panel-card/);

  const sw = readFileSync(new URL('../apptolva_bitacora/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /const CACHE_VERSION = "v170";/);
  assert.match(sw, /"\.\/js\/themeToggle\.js"/);
});

test('manifest.json y sw.js declaran fondo neutro y capturas claro/oscuro con dimensiones reales', () => {
  const manifest = JSON.parse(readFileSync(new URL('../apptolva_bitacora/manifest.json', import.meta.url), 'utf8'));
  const sw = readFileSync(new URL('../apptolva_bitacora/sw.js', import.meta.url), 'utf8');

  assert.equal(manifest.background_color, '#f8fafc');
  assert.equal(manifest.theme_color, '#ea580c');
  assert.ok(Array.isArray(manifest.screenshots) && manifest.screenshots.length >= 4);

  const formFactors = new Set();
  for (const shot of manifest.screenshots) {
    assert.equal(shot.type, 'image/png');
    assert.ok(shot.src.startsWith('/'));
    formFactors.add(shot.form_factor);

    const relPath = `../apptolva_bitacora${shot.src}`;
    const png = readFileSync(new URL(relPath, import.meta.url));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    assert.equal(shot.sizes, `${width}x${height}`);
    assert.ok(sw.includes(`".${shot.src}"`), `sw.js debe precachear ${shot.src}`);
  }

  assert.equal(formFactors.has('narrow'), true);
  assert.equal(formFactors.has('wide'), true);
  assert.match(sw, /const CACHE_VERSION = "v170";/);
});
