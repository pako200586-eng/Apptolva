const CLAVE_BANNER_CERRADO = 'apptolva_ios_banner_cerrado';

export function esDispositivoIOS(nav = globalThis.navigator) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  const platform = String(nav.platform || '');
  const maxTouchPoints = Number(nav.maxTouchPoints || 0);
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

export function esNavegadorEmbebido(nav = globalThis.navigator) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  return /WhatsApp|FBAN|FBAV|Instagram|Line\/|MicroMessenger/i.test(ua);
}

export function esModoStandalone(win = globalThis.window, nav = globalThis.navigator) {
  if (nav?.standalone === true) return true;
  try {
    return Boolean(win?.matchMedia?.('(display-mode: standalone)')?.matches);
  } catch {
    return false;
  }
}

export function parseFechaSegura(valor) {
  if (valor === null || valor === undefined || valor === '') return null;
  if (valor instanceof Date) return new Date(valor.getTime());
  if (typeof valor === 'number') return new Date(valor);
  const texto = String(valor).trim();
  if (!texto) return null;

  const soloFecha = texto.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (soloFecha) {
    return new Date(Number(soloFecha[1]), Number(soloFecha[2]) - 1, Number(soloFecha[3]));
  }

  const fechaHoraEspacio = texto.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)$/);
  if (fechaHoraEspacio) {
    return new Date(`${fechaHoraEspacio[1]}T${fechaHoraEspacio[2]}`);
  }

  return new Date(texto);
}

export async function esperarConTimeout(promesa, timeoutMs, valorTimeout = 'timeout') {
  let timerId = null;
  try {
    return await Promise.race([
      promesa,
      new Promise((resolve) => {
        timerId = setTimeout(() => resolve(valorTimeout), timeoutMs);
      })
    ]);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

const INSTANCIAS_FIRESTORE = new WeakMap();

export function crearFirestoreResiliente(app, sdk, { persistencia = true, nav = globalThis.navigator } = {}) {
  if (!sdk || typeof sdk.initializeFirestore !== 'function') {
    throw new Error('SDK de Firestore incompleto.');
  }

  const esAppCacheable = (typeof app === 'object' && app !== null) || typeof app === 'function';
  if (esAppCacheable && INSTANCIAS_FIRESTORE.has(app)) {
    return INSTANCIAS_FIRESTORE.get(app);
  }

  const recordar = (instancia) => {
    if (esAppCacheable && instancia) INSTANCIAS_FIRESTORE.set(app, instancia);
    return instancia;
  };

  const esErrorYaInicializado = (error) => (
    error?.code === 'failed-precondition' || /already|inicializ/i.test(String(error?.message || ''))
  );

  const fallbackMemoria = () => {
    const opcionesMemoria = { experimentalAutoDetectLongPolling: true };
    if (typeof sdk.memoryLocalCache === 'function') {
      opcionesMemoria.localCache = sdk.memoryLocalCache();
    }
    try {
      return recordar(sdk.initializeFirestore(app, opcionesMemoria));
    } catch (error) {
      if (typeof sdk.getFirestore === 'function') {
        return recordar(sdk.getFirestore(app));
      }
      throw new Error(`No se pudo inicializar Firestore en memoria: ${error?.message || error}`);
    }
  };

  if (!persistencia) {
    return fallbackMemoria();
  }

  const esIOS = esDispositivoIOS(nav);
  const tabManager = esIOS && typeof sdk.persistentSingleTabManager === 'function'
    ? sdk.persistentSingleTabManager({ forceOwnership: true })
    : sdk.persistentMultipleTabManager?.();

  const opcionesPersistentes = {
    experimentalAutoDetectLongPolling: true,
    ...(typeof sdk.persistentLocalCache === 'function' && tabManager
      ? { localCache: sdk.persistentLocalCache({ tabManager }) }
      : {})
  };

  try {
    return recordar(sdk.initializeFirestore(app, opcionesPersistentes));
  } catch (error) {
    if (esErrorYaInicializado(error) && typeof sdk.getFirestore === 'function') {
      return recordar(sdk.getFirestore(app));
    }
    console.warn('Firestore persistencia local no disponible; usando caché en memoria:', error?.message || error);
    return fallbackMemoria();
  }
}

export function mostrarBannerInstalacionIOS({
  doc = globalThis.document,
  win = globalThis.window,
  nav = globalThis.navigator
} = {}) {
  if (!doc?.body || !esDispositivoIOS(nav) || esModoStandalone(win, nav)) return null;
  if (doc.getElementById('apptolva-ios-pwa-banner')) return doc.getElementById('apptolva-ios-pwa-banner');
  try {
    if (win?.sessionStorage?.getItem(CLAVE_BANNER_CERRADO) === '1') return null;
  } catch { /* sessionStorage bloqueado */ }

  const embebido = esNavegadorEmbebido(nav);
  const banner = doc.createElement('div');
  banner.id = 'apptolva-ios-pwa-banner';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Instalación recomendada en iPhone');
  banner.style.cssText = [
    'position:sticky',
    'top:0',
    'z-index:9990',
    'background:#7c2d12',
    'color:#fff7ed',
    'padding:10px 12px',
    'padding-top:calc(10px + env(safe-area-inset-top))',
    'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
    'font-size:12px',
    'line-height:1.35',
    'border-bottom:2px solid #fb923c',
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:10px',
    'box-shadow:0 4px 12px rgba(0,0,0,0.2)'
  ].join(';');

  const texto = doc.createElement('div');
  texto.style.cssText = 'flex:1;min-width:0;';
  const titulo = doc.createElement('strong');
  titulo.style.cssText = 'display:block;font-size:12px;margin-bottom:2px;';
  titulo.textContent = embebido
    ? 'Abriste AppTolva dentro de otra app (WhatsApp/navegador interno)'
    : 'Abre AppTolva desde tu Pantalla de Inicio en iPhone';

  const detalle = doc.createElement('span');
  detalle.textContent = embebido
    ? 'Abre este enlace en Safari y elige Compartir -> "Agregar a pantalla de inicio" para no perder bitácoras ni reportes.'
    : 'Toca Compartir -> "Agregar a pantalla de inicio" y ábrela desde el ícono para evitar que iPhone borre tus datos.';

  texto.append(titulo, detalle);

  const btnCerrar = doc.createElement('button');
  btnCerrar.type = 'button';
  btnCerrar.textContent = 'Entendido';
  btnCerrar.style.cssText = [
    'background:#ea580c',
    'color:#ffffff',
    'border:1px solid #fdba74',
    'border-radius:8px',
    'padding:8px 10px',
    'font-size:12px',
    'font-weight:700',
    'white-space:nowrap',
    'cursor:pointer'
  ].join(';');
  btnCerrar.addEventListener('click', () => {
    try { win?.sessionStorage?.setItem(CLAVE_BANNER_CERRADO, '1'); } catch { /* noop */ }
    banner.remove();
  });

  banner.append(texto, btnCerrar);
  doc.body.prepend(banner);
  return banner;
}

function mostrarBannerActualizacionSW(doc, win) {
  if (!doc?.body || doc.getElementById('apptolva-sw-update-banner')) return;
  const banner = doc.createElement('div');
  banner.id = 'apptolva-sw-update-banner';
  banner.setAttribute('role', 'status');
  banner.style.cssText = [
    'position:fixed',
    'bottom:calc(12px + env(safe-area-inset-bottom))',
    'left:12px',
    'right:12px',
    'z-index:9995',
    'background:#0f172a',
    'color:#f8fafc',
    'padding:12px 14px',
    'border-radius:12px',
    'border:1px solid #38bdf8',
    'box-shadow:0 12px 24px rgba(0,0,0,0.35)',
    'font-family:-apple-system,BlinkMacSystemFont,sans-serif',
    'font-size:12px',
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:10px'
  ].join(';');

  const msg = doc.createElement('span');
  msg.style.cssText = 'font-weight:600;flex:1;';
  msg.textContent = 'Nueva versión de AppTolva lista.';

  const acciones = doc.createElement('div');
  acciones.style.cssText = 'display:flex;gap:8px;flex-shrink:0;';

  const btnRecargar = doc.createElement('button');
  btnRecargar.type = 'button';
  btnRecargar.textContent = 'Actualizar';
  btnRecargar.style.cssText = 'background:#0284c7;color:#fff;border:none;border-radius:8px;padding:8px 12px;font-weight:700;font-size:12px;cursor:pointer;';
  btnRecargar.addEventListener('click', () => win?.location?.reload?.());

  const btnLuego = doc.createElement('button');
  btnLuego.type = 'button';
  btnLuego.textContent = 'Luego';
  btnLuego.style.cssText = 'background:#334155;color:#e2e8f0;border:none;border-radius:8px;padding:8px 10px;font-weight:600;font-size:12px;cursor:pointer;';
  btnLuego.addEventListener('click', () => banner.remove());

  acciones.append(btnRecargar, btnLuego);
  banner.append(msg, acciones);
  doc.body.append(banner);
}

export function registrarServiceWorkerActualizable({
  swUrl = './sw.js',
  nav = globalThis.navigator,
  win = globalThis.window,
  doc = globalThis.document
} = {}) {
  if (!nav || !('serviceWorker' in nav) || !win) return null;
  if (win.__apptolvaSwRegistrado) return win.__apptolvaSwRegistrado;

  const hadController = Boolean(nav.serviceWorker.controller);
  let registrationRef = null;
  let ultimoUpdateMs = Date.now();
  let bannerMostrado = false;

  const registroPromesa = nav.serviceWorker.register(swUrl)
    .then((reg) => {
      registrationRef = reg;
      reg?.update?.().catch(() => {});
      return reg;
    })
    .catch((err) => {
      console.warn('ServiceWorker registro fallido:', err?.message || err);
      return null;
    });

  win.__apptolvaSwRegistrado = registroPromesa;

  nav.serviceWorker.addEventListener?.('controllerchange', () => {
    if (!hadController || bannerMostrado) return;
    bannerMostrado = true;
    mostrarBannerActualizacionSW(doc, win);
  });

  doc?.addEventListener?.('visibilitychange', () => {
    if (doc.visibilityState === 'visible' && Date.now() - ultimoUpdateMs >= 60000) {
      ultimoUpdateMs = Date.now();
      registrationRef?.update?.().catch(() => {});
    }
  });

  return registroPromesa;
}

export function inicializarProteccionIOS({
  alDespertar = null,
  umbralSegundos = 15,
  mostrarBannerInstalacion = true,
  registrarSW = true,
  doc = globalThis.document,
  win = globalThis.window,
  nav = globalThis.navigator
} = {}) {
  if (nav?.storage?.persist) {
    nav.storage.persist().catch(() => {});
  }

  if (mostrarBannerInstalacion && doc) {
    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', () => mostrarBannerInstalacionIOS({ doc, win, nav }), { once: true });
    } else {
      mostrarBannerInstalacionIOS({ doc, win, nav });
    }
  }

  let ultimaOcultacionMs = Date.now();
  const onVisibilityChange = () => {
    if (!doc) return;
    if (doc.visibilityState === 'hidden') {
      ultimaOcultacionMs = Date.now();
    } else if (doc.visibilityState === 'visible') {
      const segundosFuera = (Date.now() - ultimaOcultacionMs) / 1000;
      if (segundosFuera >= umbralSegundos && typeof alDespertar === 'function') {
        alDespertar({ motivo: 'visibilitychange', segundosFuera });
      }
    }
  };

  const onPageShow = (event) => {
    if (event?.persisted === true && typeof alDespertar === 'function') {
      alDespertar({ motivo: 'pageshow', segundosFuera: Infinity });
    }
  };

  doc?.addEventListener?.('visibilitychange', onVisibilityChange);
  win?.addEventListener?.('pageshow', onPageShow);

  if (registrarSW) {
    registrarServiceWorkerActualizable({ nav, win, doc });
  }

  return () => {
    doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
    win?.removeEventListener?.('pageshow', onPageShow);
  };
}

export function formatoImagenDataUrl(dataUrl) {
  const texto = String(dataUrl || '').trim().toLowerCase();
  return texto.startsWith('data:image/jpeg') || texto.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
}

export function exportarCanvasAJpegSobreBlanco(sourceCanvas, { quality = 0.75, doc = globalThis.document } = {}) {
  if (!sourceCanvas || !doc?.createElement) return '';
  const tempCanvas = doc.createElement('canvas');
  const w = Number(sourceCanvas.width) || 1;
  const h = Number(sourceCanvas.height) || 1;
  tempCanvas.width = w;
  tempCanvas.height = h;
  try {
    const ctx = tempCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(sourceCanvas, 0, 0);
    }
    return tempCanvas.toDataURL('image/jpeg', quality);
  } finally {
    tempCanvas.width = 0;
    tempCanvas.height = 0;
  }
}

let ultimoPdfBlobUrl = null;

function normalizarPdfABlob(blobOJsPdf, blobCtor = globalThis.Blob) {
  if (!blobOJsPdf) return null;
  if (typeof blobOJsPdf.output === 'function') {
    const out = blobOJsPdf.output('blob');
    if (out && out.type === 'application/pdf') return out;
    return typeof blobCtor === 'function' ? new blobCtor([out], { type: 'application/pdf' }) : out;
  }
  if (blobOJsPdf.type === 'application/pdf') return blobOJsPdf;
  return typeof blobCtor === 'function' ? new blobCtor([blobOJsPdf], { type: 'application/pdf' }) : blobOJsPdf;
}

export async function compartirODescargarPdf(
  blobOJsPdf,
  nombreArchivo = 'documento.pdf',
  {
    win = globalThis.window,
    nav = globalThis.navigator,
    doc = globalThis.document,
    urlApi = globalThis.URL,
    fileCtor = globalThis.File,
    blobCtor = globalThis.Blob
  } = {}
) {
  const nombre = String(nombreArchivo || 'documento.pdf').trim() || 'documento.pdf';
  const blob = normalizarPdfABlob(blobOJsPdf, blobCtor);
  const esIOS = esDispositivoIOS(nav);

  if (esIOS && blob && typeof fileCtor === 'function' && typeof nav?.canShare === 'function' && typeof nav?.share === 'function') {
    const archivo = new fileCtor([blob], nombre, { type: 'application/pdf' });
    if (nav.canShare({ files: [archivo] })) {
      try {
        await nav.share({ files: [archivo], title: nombre });
        return { modo: 'share' };
      } catch (error) {
        if (error?.name === 'AbortError') {
          return { modo: 'cancelled' };
        }
      }
    }
  }

  if (!esIOS && typeof blobOJsPdf?.save === 'function') {
    blobOJsPdf.save(nombre);
    return { modo: 'save' };
  }

  if (!blob || typeof urlApi?.createObjectURL !== 'function') {
    if (typeof blobOJsPdf?.save === 'function') {
      blobOJsPdf.save(nombre);
      return { modo: 'save' };
    }
    throw new Error('No se pudo exportar el PDF.');
  }

  if (ultimoPdfBlobUrl && typeof urlApi.revokeObjectURL === 'function') {
    try { urlApi.revokeObjectURL(ultimoPdfBlobUrl); } catch { /* noop */ }
  }
  const blobUrl = urlApi.createObjectURL(blob);
  ultimoPdfBlobUrl = blobUrl;

  if (esIOS) {
    let ventana = null;
    try {
      ventana = win?.open?.(blobUrl, '_blank', 'noopener') || null;
    } catch { /* popup bloqueado */ }
    if (ventana) {
      return { modo: 'blob-url', url: blobUrl };
    }
  }

  if (doc?.createElement) {
    const link = doc.createElement('a');
    link.href = blobUrl;
    link.download = nombre;
    if (esIOS) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    doc.body?.appendChild?.(link);
    link.click();
    link.remove?.();
  }
  return { modo: 'blob-url', url: blobUrl };
}

export const CLAVE_PREFIJO_ERROR_RESPALDO = 'apptolva_retry_error_';

function claveErrorRespaldo(id) {
  return `${CLAVE_PREFIJO_ERROR_RESPALDO}${String(id || '').trim()}`;
}

export function leerErrorRespaldo(storage, id) {
  if (!storage || !id) return null;
  try {
    const raw = storage.getItem(claveErrorRespaldo(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function marcarErrorRespaldo(storage, id, { uid = '', code = 'permission-denied', message = '' } = {}) {
  if (!storage || !id) return false;
  try {
    storage.setItem(claveErrorRespaldo(id), JSON.stringify({
      uid: String(uid || ''),
      code: String(code || 'permission-denied'),
      message: String(message || '').slice(0, 200),
      at: new Date().toISOString()
    }));
    return true;
  } catch {
    return false;
  }
}

export function limpiarErrorRespaldo(storage, id) {
  if (!storage || !id) return;
  try {
    storage.removeItem?.(claveErrorRespaldo(id));
  } catch { /* noop */ }
}

export function tieneErrorRespaldoParaUid(storage, id, uid = '') {
  const err = leerErrorRespaldo(storage, id);
  if (!err) return false;
  return !uid || !err.uid || err.uid === uid;
}

function leerCampoSnap(snap, campo) {
  if (!snap) return undefined;
  if (typeof snap.get === 'function') return snap.get(campo);
  return snap.data?.()?.[campo];
}

export function estaReporteConfirmadoEnServidor(snap, data = {}, user = null) {
  if (!snap?.exists?.()) return false;
  if (snap?.metadata?.fromCache === true) return false;
  const tipoEsperado = String(data?.report_type || 'checklist');
  const tipoServidor = leerCampoSnap(snap, 'report_type');
  if (tipoServidor && tipoServidor !== tipoEsperado) return false;

  if (tipoEsperado === 'bitacora') {
    const ownerServidor = leerCampoSnap(snap, 'owner_uid');
    if (user?.uid && ownerServidor && ownerServidor !== user.uid) return false;
    return leerCampoSnap(snap, 'turnoCerrado') === true || Boolean(leerCampoSnap(snap, 'folio_definitivo'));
  }

  const idServidor = leerCampoSnap(snap, 'id') || snap.id || data?.id;
  return Boolean(data?.id) && idServidor === data.id;
}

export async function resolverPermisoDenegadoRespaldo({
  ref,
  data,
  user,
  setDoc,
  getDoc,
  setDocOptions = undefined,
  storage = null
} = {}) {
  let snap = null;
  if (typeof getDoc === 'function') {
    try {
      snap = await getDoc(ref);
    } catch {
      snap = null;
    }
  }

  if (estaReporteConfirmadoEnServidor(snap, data, user)) {
    limpiarErrorRespaldo(storage, data?.id);
    return { recuperado: true, estado: 'already-synced', ownerActualizado: false, dataFinal: data };
  }

  const puedeRecuperarAnonimo = Boolean(user?.isAnonymous === true)
    && typeof user?.uid === 'string'
    && user.uid.length > 0
    && typeof data?.owner_uid === 'string'
    && data.owner_uid !== user.uid
    && !snap?.exists?.()
    && typeof setDoc === 'function';

  if (puedeRecuperarAnonimo) {
    const dataActualizada = { ...data, owner_uid: user.uid };
    try {
      if (setDocOptions !== undefined) {
        await setDoc(ref, dataActualizada, setDocOptions);
      } else {
        await setDoc(ref, dataActualizada);
      }
      limpiarErrorRespaldo(storage, data?.id);
      return { recuperado: true, estado: 'synced', ownerActualizado: true, dataFinal: dataActualizada };
    } catch (retryErr) {
      marcarErrorRespaldo(storage, data?.id, {
        uid: user?.uid || '',
        code: retryErr?.code || 'permission-denied',
        message: retryErr?.message || ''
      });
      return { recuperado: false, estado: 'error', ownerActualizado: false, error: retryErr };
    }
  }

  marcarErrorRespaldo(storage, data?.id, {
    uid: user?.uid || '',
    code: 'permission-denied',
    message: 'Permiso denegado sin confirmación en servidor'
  });
  return { recuperado: false, estado: 'error', ownerActualizado: false, error: null };
}

export async function guardarDocumentoConRecuperacionIOS({
  ref,
  data,
  user,
  setDoc,
  getDoc,
  setDocOptions = undefined,
  storage = null,
  forzarReintento = false
} = {}) {
  if (!forzarReintento && tieneErrorRespaldoParaUid(storage, data?.id, user?.uid)) {
    const err = new Error('El respaldo tuvo un rechazo previo de permisos y espera revisión manual.');
    err.code = 'permission-denied';
    err.yaMarcadoError = true;
    throw err;
  }

  try {
    if (setDocOptions !== undefined) {
      await setDoc(ref, data, setDocOptions);
    } else {
      await setDoc(ref, data);
    }
    limpiarErrorRespaldo(storage, data?.id);
    return {
      estado: 'synced',
      yaExistiaEnServidor: false,
      ownerActualizado: false,
      dataFinal: data
    };
  } catch (error) {
    if (error?.code === 'permission-denied') {
      const res = await resolverPermisoDenegadoRespaldo({
        ref,
        data,
        user,
        setDoc,
        getDoc,
        setDocOptions,
        storage
      });
      if (res.recuperado) {
        return {
          estado: res.estado,
          yaExistiaEnServidor: res.estado === 'already-synced',
          ownerActualizado: res.ownerActualizado,
          dataFinal: res.dataFinal
        };
      }
      if (res.error) throw res.error;
    }
    throw error;
  }
}
