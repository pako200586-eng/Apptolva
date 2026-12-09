(function (root) {
  const THEME_STORAGE_KEY = 'apptolva_theme';

  function leerTemaGuardado(storage) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    try {
      const valor = storage.getItem(THEME_STORAGE_KEY);
      return valor === 'dark' || valor === 'light' ? valor : null;
    } catch (e) {
      return null;
    }
  }

  function resolverTemaInicial({ storage, matchMedia } = {}) {
    const guardado = leerTemaGuardado(storage);
    if (guardado) return guardado;
    if (typeof matchMedia === 'function') {
      try {
        return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } catch (e) {
        return 'light';
      }
    }
    return 'light';
  }

  function guardarTema(tema, storage) {
    const normalizado = tema === 'dark' ? 'dark' : 'light';
    if (!storage || typeof storage.setItem !== 'function') return normalizado;
    try {
      storage.setItem(THEME_STORAGE_KEY, normalizado);
    } catch (e) {
      // Ignora bloqueo de almacenamiento privado sin romper la UI.
    }
    return normalizado;
  }

  function actualizarBotonesTema(esOscuro, doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const etiqueta = esOscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    doc.querySelectorAll('[data-theme-toggle]').forEach((boton) => {
      boton.setAttribute('aria-pressed', esOscuro ? 'true' : 'false');
      boton.setAttribute('aria-label', etiqueta);
      boton.setAttribute('title', etiqueta);
      const iconoClaro = boton.querySelector('.theme-option-light');
      const iconoOscuro = boton.querySelector('.theme-option-dark');
      if (iconoClaro) iconoClaro.classList.toggle('hidden', !esOscuro);
      if (iconoOscuro) iconoOscuro.classList.toggle('hidden', esOscuro);
    });
  }

  function aplicarTema(tema, doc = typeof document !== 'undefined' ? document : null) {
    const normalizado = tema === 'dark' ? 'dark' : 'light';
    const esOscuro = normalizado === 'dark';
    if (doc && doc.documentElement) {
      doc.documentElement.classList.toggle('dark', esOscuro);
      if (doc.documentElement.dataset) {
        doc.documentElement.dataset.theme = normalizado;
      }
      const meta = typeof doc.querySelector === 'function'
        ? doc.querySelector('meta[name="color-scheme"]')
        : null;
      if (meta && typeof meta.setAttribute === 'function') {
        meta.setAttribute('content', normalizado);
      }
    }
    actualizarBotonesTema(esOscuro, doc);
    return normalizado;
  }

  function alternarTema({
    storage = typeof localStorage !== 'undefined' ? localStorage : null,
    doc = typeof document !== 'undefined' ? document : null,
    matchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : null
  } = {}) {
    const actualOscuro = doc?.documentElement?.classList?.contains('dark')
      ?? (resolverTemaInicial({ storage, matchMedia }) === 'dark');
    const siguiente = actualOscuro ? 'light' : 'dark';
    guardarTema(siguiente, storage);
    return aplicarTema(siguiente, doc);
  }

  function iniciarTemaUI({
    storage = typeof localStorage !== 'undefined' ? localStorage : null,
    doc = typeof document !== 'undefined' ? document : null,
    win = typeof window !== 'undefined' ? window : null,
    matchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia.bind(window)
      : null
  } = {}) {
    aplicarTema(resolverTemaInicial({ storage, matchMedia }), doc);

    if (doc && typeof doc.querySelectorAll === 'function') {
      doc.querySelectorAll('[data-theme-toggle]').forEach((boton) => {
        if (boton.dataset && boton.dataset.themeBound === '1') return;
        if (boton.dataset) boton.dataset.themeBound = '1';
        boton.addEventListener('click', () => {
          alternarTema({ storage, doc, matchMedia });
        });
      });
    }

    if (typeof matchMedia === 'function') {
      try {
        const mq = matchMedia('(prefers-color-scheme: dark)');
        if (mq && typeof mq.addEventListener === 'function') {
          mq.addEventListener('change', (evento) => {
            if (leerTemaGuardado(storage) !== null) return;
            aplicarTema(evento.matches ? 'dark' : 'light', doc);
          });
        }
      } catch (e) {}
    }

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('storage', (evento) => {
        if (evento && evento.key === THEME_STORAGE_KEY) {
          aplicarTema(resolverTemaInicial({ storage, matchMedia }), doc);
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => iniciarTemaUI());
    } else {
      iniciarTemaUI();
    }
  }

  const api = {
    THEME_STORAGE_KEY,
    leerTemaGuardado,
    resolverTemaInicial,
    guardarTema,
    aplicarTema,
    alternarTema,
    iniciarTemaUI
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.apptolvaTheme = api;
})(typeof window !== 'undefined' ? window : globalThis);
