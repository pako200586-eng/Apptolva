const CACHE_VERSION = "v180"; // Incremento de versión para forzar actualización y compatibilidad iOS
const CACHE_NAME = `apptolva-cache-${CACHE_VERSION}`;
const RUNTIME_CACHE = `apptolva-runtime-${CACHE_VERSION}`;

const OFFLINE_URLS = [
  "./",
  "./index.html",
  "./evaluaciones.html",
  "./evaluacion_apptolva.html",
  "./emergencia.html",
  "./bitacora_master.html",
  "./ranking.html",
  "./admin.html",
  "./viewer.html",
  "./manifest.json",
  "./icon-192x192.png",
  "./icon-512x512.png",
  "./icon-maskable-512x512.png",
  "./favicon-32x32.png",
  "./apple-touch-icon.png",
  "./screenshot-mobile.png",
  "./screenshot-mobile-dark.png",
  "./screenshot-desktop.png",
  "./screenshot-desktop-dark.png",
  "./css/fontawesome.min.css",
  "./js/tailwindcss.js",
  "./js/themeToggle.js",
  "./js/jspdf.min.js",
  "./js/checklistPdf.js",
  "./js/firebase-sdk.js?v=177",
  "./js/iosCompat.js",
  "./js/firebase-config.js",
  "./js/firebase-config-runtime.js",
  "./js/controlSesion.js",
  "./js/emergencias.js",
  "./js/evaluacionDescarga.js",
  "./js/guiaMaster.js",
  "./js/validacionChecklist.js",
  "./js/observadorFolio.js",
  "./js/qrcode.min.js",
  "./js/confetti.min.js",
  "./js/catalogoOperadores.js",
  "./js/sincronizarOperadores.js",
  "./js/rankingOperadores.js",
  "./js/catalogoEquipos.js",
  "./js/catalogoBachoco.js",
  "./js/normalizadorFallas.js",
  "./js/alertasSeguridad.js",
  "./js/pendientesFallas.js",
  "./js/dashboardPeriodo.js",
  "./js/importarCierresOT.js",
  "./js/dividirFallasOT.js",
  "./js/firmaFalla.js",
  "./js/etiquetasOT.js",
  "./js/generarPDF_OT.js",
  "./img/ot/logo.jpg",
  "./img/logo-bachoco.jpg",
  "./img/ot/tracto.jpg",
  "./img/ot/tolva1.jpg",
  "./img/ot/tolva2.jpg",
  "./img/ot/dolly1.jpg",
  "./img/ot/dolly2.jpg",
  "./webfonts/fa-solid-900.woff2",
  "./webfonts/fa-brands-400.woff2",
  "./webfonts/fa-regular-400.woff2"
];

async function precacheOfflineUrls() {
  const cache = await caches.open(CACHE_NAME);
  const requests = OFFLINE_URLS.map((url) => new Request(new URL(url, self.location.href), { cache: "reload" }));
  const results = await Promise.allSettled(
    requests.map(async (request) => {
      const response = await fetch(request);
      if (!response || !response.ok) {
        throw new Error(`No se pudo precachear ${request.url}`);
      }
      await cache.put(request, response);
    })
  );

  const failed = results.filter((result) => result.status === "rejected");
  if (failed.length) {
    console.warn("Service worker: algunos recursos offline no se precargaron.", failed);
  }
}

async function cacheStaticRequest(request) {
  const url = new URL(request.url);

  // Solo cachea recursos del mismo origen
  if (url.origin !== self.location.origin) {
    return fetch(request);
  }

  const cached = await caches.match(request, { ignoreSearch: !url.search });
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok) {
    const cache = await caches.open(RUNTIME_CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstRequest(request, timeoutMs = 4500) {
  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    return fetch(request);
  }

  const cached = await caches.match(request, { ignoreSearch: !url.search });
  // Solo abortamos por timeout si ya existe respaldo en caché; en primer arranque (sin caché) dejamos terminar en 3G lento.
  const controller = cached && typeof AbortController === "function" ? new AbortController() : null;
  const timerId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(request, controller ? { signal: controller.signal } : undefined);
    if (request.method === "GET" && response && response.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

async function offlineNavigationFallback(request) {
  const url = new URL(request.url);
  
  // 1. Si la petición es hacia viewer.html (incluso con ?id=...), devolver viewer.html precargado
  if (url.pathname.includes("viewer.html")) {
    const viewerPage = await caches.match(new URL("./viewer.html", self.location.href));
    if (viewerPage) return viewerPage;
  }

  // 2. Si es hacia bitacora_master.html
  if (url.pathname.includes("bitacora_master.html")) {
    const masterPage = await caches.match(new URL("./bitacora_master.html", self.location.href));
    if (masterPage) return masterPage;
  }

  // 3. Coincidencia genérica
  const directMatch = await caches.match(request, { ignoreSearch: true });
  if (directMatch) return directMatch;

  // 4. Fallback final al menú principal
  return caches.match(new URL("./index.html", self.location.href));
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheOfflineUrls().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isFunctionApi = isSameOrigin && (
    url.pathname.includes("/.netlify/functions/") ||
    url.pathname.startsWith("/api/")
  );

  if (event.request.method !== "GET") {
    if (isFunctionApi) {
      event.respondWith(
        fetch(event.request).catch(() => new Response(JSON.stringify({
          error: "Sin conexión. Esta función requiere internet."
        }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        }))
      );
    }
    return;
  }

  if (isFunctionApi) {
    event.respondWith(networkFirstRequest(event.request).catch(() => new Response(JSON.stringify({
      error: "Sin conexión y sin datos guardados para esta solicitud."
    }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    })));
    return;
  }

  if (event.request.mode === "navigate") {
    event.respondWith(
      networkFirstRequest(event.request).catch(() => offlineNavigationFallback(event.request))
    );
    return;
  }

  const VENDOR_SCRIPTS = new Set([
    "tailwindcss.js",
    "jspdf.min.js",
    "qrcode.min.js",
    "confetti.min.js",
    "firebase-sdk.js"
  ]);

  if (isSameOrigin && event.request.destination === "script") {
    const nombreArchivo = url.pathname.split("/").pop() || "";
    if (!VENDOR_SCRIPTS.has(nombreArchivo)) {
      event.respondWith(networkFirstRequest(event.request));
      return;
    }
  }

  if (["image", "script", "style", "font", "manifest"].includes(event.request.destination)) {
    event.respondWith(cacheStaticRequest(event.request));
  }
});

// Avisos NOM-087 enviados por el servidor (Web Push) cuando la app está cerrada o el teléfono bloqueado.
// Usan los mismos tags que la alerta local de bitacora_master.html para reemplazarla, no duplicarla.
// Lee el estado que bitacora_master.html refleja en IndexedDB. Sin dato legible devuelve null (se avisa por seguridad).
function leerEstadoLocal() {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const abrir = indexedDB.open("apptolva_estado", 1);
    abrir.onupgradeneeded = () => abrir.result.createObjectStore("operacion");
    abrir.onerror = () => resolve(null);
    abrir.onsuccess = () => {
      const db = abrir.result;
      try {
        const lectura = db.transaction("operacion", "readonly").objectStore("operacion").get("estado_actual");
        lectura.onsuccess = () => { db.close(); resolve(lectura.result || null); };
        lectura.onerror = () => { db.close(); resolve(null); };
      } catch {
        db.close();
        resolve(null);
      }
    };
  });
}

// El push puede estar desfasado (el operador cambió de estado sin red): manda la verdad local.
function pushVigenteSegunEstadoLocal(estado, datos) {
  if (!estado) return true;
  if (estado.estado !== "CONDUCIENDO") return false;
  if (typeof datos.fireAt !== "number") return true;
  const local = datos.tag === "limite-5h" ? estado.fireAt300 : estado.fireAt270;
  return typeof local !== "number" || Math.abs(local - datos.fireAt) <= 2 * 60 * 1000;
}

self.addEventListener("push", (event) => {
  let datos = {};
  try {
    datos = event.data ? event.data.json() : {};
  } catch {
    datos = { body: event.data ? event.data.text() : "" };
  }
  const titulo = String(datos.title || "🚨 Alerta Bitácora NOM-087").slice(0, 120);
  const tag = typeof datos.tag === "string" ? datos.tag.slice(0, 60) : "alerta-nom087";

  event.waitUntil((async () => {
    const estado = await leerEstadoLocal();
    if (!pushVigenteSegunEstadoLocal(estado, datos)) {
      console.log("Push NOM-087 silenciado localmente: notificación discreta para preservar permiso iOS.");
      return self.registration.showNotification("Bitácora NOM-087 al día", {
        body: "Tu estado de conducción ya fue actualizado en este dispositivo.",
        icon: "./icon-192x192.png",
        badge: "./favicon-32x32.png",
        tag: "nom087-sync",
        renotify: false,
        silent: true,
        data: { ts: Date.now(), silenciosa: true }
      });
    }
    return self.registration.showNotification(titulo, {
      body: String(datos.body || "Revisa tu estado de conducción en Apptolva.").slice(0, 300),
      icon: "./icon-192x192.png",
      badge: "./favicon-32x32.png",
      tag,
      renotify: true,
      requireInteraction: true,
      vibrate: [500, 200, 500, 200, 800],
      actions: [{ action: "iniciar_pausa", title: "⏸️ Iniciar pausa" }],
      data: { ts: Date.now() }
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const ACCIONES_APP = ["iniciar_pausa", "iniciar_descanso", "voy_volante", "soy_copiloto"];
  if (ACCIONES_APP.includes(event.action)) {
    const ts = (event.notification.data && event.notification.data.ts) || Date.now();
    event.waitUntil(
      clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
        const cliente = clientList.find((c) => c.url.includes("bitacora_master.html"));
        if (cliente) {
          cliente.postMessage({ type: "ACCION_NOTIFICACION", accion: event.action, ts });
          return cliente.focus();
        }
        if (clients.openWindow) {
          return clients.openWindow(`./bitacora_master.html?accionBitacora=${event.action}&ts=${ts}`);
        }
      })
    );
    return;
  }

  if (event.action === "abrir_bitacora" || !event.action) {
    const bitacoraUrl = "./bitacora_master.html";

    event.waitUntil(
      clients.matchAll({ type: "window" }).then((clientList) => {
        for (const client of clientList) {
          if ((client.url.includes("bitacora_master.html") || client.url.includes("index.html")) && "focus" in client) {
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(bitacoraUrl);
        }
      })
    );
  }
});
