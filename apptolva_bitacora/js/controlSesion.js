const CLAVE_ESPACIO = 'apptolva_espacio_operativo_v1';
const CLAVE_PERFIL = 'apptolva_perfil_v1';
const ROLES = new Set(['operador', 'master', 'admin', 'lectura']);
const PREFIJO_RESPALDO = 'apptolva_pending_firestore_backup_';

export function guardarRespaldoReporte(storage, projectId, uid, data) {
  if (!projectId || !uid || !data?.id || data.owner_uid !== uid) {
    throw new Error('No se pudo identificar al propietario del reporte.');
  }
  const key = PREFIJO_RESPALDO + data.id;
  const contenido = JSON.stringify({ projectId, uid, data });
  const anterior = storage.getItem(key);
  if (anterior && anterior !== contenido) throw new Error('Ya existe un respaldo diferente con ese identificador.');
  storage.setItem(key, contenido);
}

export function listarRespaldosReportes(storage, projectId, uid) {
  const result = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key.startsWith(PREFIJO_RESPALDO)) continue;
    const raw = storage.getItem(key);
    let backup;
    try { backup = JSON.parse(raw); } catch { throw new Error('Hay un respaldo de reporte dañado; no lo borres y contacta al administrador.'); }
    if (!backup || !backup.data || typeof backup.data.id !== 'string' ||
        key !== PREFIJO_RESPALDO + backup.data.id || backup.data.owner_uid !== backup.uid) {
      throw new Error('Hay un respaldo de reporte inválido; no lo borres y contacta al administrador.');
    }
    if (backup.projectId === projectId && backup.uid === uid) result.push(backup.data);
  }
  return result;
}

export function borrarRespaldoReporte(storage, projectId, uid, data) {
  const key = PREFIJO_RESPALDO + data.id;
  const esperado = JSON.stringify({ projectId, uid, data });
  if (storage.getItem(key) === esperado) storage.removeItem(key);
}

export function intervaloHistorial(now = Date.now()) {
  return {
    desde: new Date(now - 48 * 60 * 60 * 1000).toISOString(),
    hasta: new Date(now).toISOString()
  };
}

export function hayTrabajoAnterior(storage) {
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key === 'bachoco_tolva_draft_v9' || key === 'nombreOperadorActual' ||
        key.startsWith('apptolva_pending_firestore_') || key.startsWith('apptolva_sig_') ||
        (key.startsWith('nom087_') && key !== 'nom087_device_id')) {
      if (storage.getItem(key)) return true;
    }
  }
  return false;
}

function leerObjeto(storage, key) {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function validarEspacio(storage, projectId, user) {
  const espacio = leerObjeto(storage, CLAVE_ESPACIO);
  if (!espacio) {
    if (storage.getItem(CLAVE_ESPACIO) || hayTrabajoAnterior(storage)) {
      throw new Error('Hay datos de una sesión anterior sin propietario confirmado. Termina y sincroniza ese trabajo antes de cambiar de cuenta.');
    }
    return;
  }
  if (espacio.projectId !== projectId || espacio.uid !== user.uid) {
    throw new Error('Este dispositivo contiene datos de otra cuenta o entorno. Usa otro perfil de navegador para evitar mezclar o perder pendientes.');
  }
}

export function registrarEspacio(storage, projectId, user) {
  validarEspacio(storage, projectId, user);
  storage.setItem(CLAVE_ESPACIO, JSON.stringify({ projectId, uid: user.uid, email: user.email?.toLowerCase() || '' }));
}

export function normalizarUsuarioAcceso(valor) {
  const usuario = valor.trim().toLowerCase();
  if (!usuario) throw new Error('Ingresa tu número de empleado o correo.');
  return usuario.includes('@') ? usuario : `${usuario}@apptolva.com`;
}

export function validarEntrada(storage, projectId, email) {
  const espacio = leerObjeto(storage, CLAVE_ESPACIO);
  if (!espacio) {
    if (storage.getItem(CLAVE_ESPACIO) || hayTrabajoAnterior(storage)) {
      throw new Error('Hay datos de una sesión anterior sin propietario confirmado. Termina y sincroniza ese trabajo antes de cambiar de cuenta.');
    }
    return;
  }
  if (espacio.projectId !== projectId || espacio.email !== email.toLowerCase()) {
    throw new Error('Este dispositivo contiene datos de otra cuenta o entorno. Usa otro perfil de navegador para evitar mezclar o perder pendientes.');
  }
}

export const TTL_SYNC_PERFIL_OPERADOR_MS = 24 * 60 * 60 * 1000;
export const DIAS_ALERTA_VIGENCIA_LICENCIA = 30;

export function normalizarLicencia(valor) {
  return String(valor ?? '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 40);
}

export function esFechaIsoValida(valor) {
  if (typeof valor !== 'string') return false;
  const limpia = valor.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limpia)) return false;
  const [anio, mes, dia] = limpia.split('-').map(Number);
  const fecha = new Date(anio, mes - 1, dia);
  return fecha.getFullYear() === anio && fecha.getMonth() === mes - 1 && fecha.getDate() === dia;
}

export function extraerNumeroEmpleado(profile, email = '') {
  const directo = String(profile?.numeroEmpleado ?? profile?.numero_empleado ?? '').trim();
  if (directo) return directo;
  const match = String(email || '').trim().match(/^(\d+)@apptolva\.com$/i);
  return match ? match[1] : '';
}

export function evaluarFechaVigencia(vigenciaLicencia, ahora = new Date()) {
  if (!esFechaIsoValida(vigenciaLicencia)) {
    return { estado: 'sin_capturar', diasRestantes: null, vencida: false, porVencer: false };
  }
  const [anio, mes, dia] = vigenciaLicencia.trim().split('-').map(Number);
  const fechaExp = new Date(anio, mes - 1, dia);
  const hoy = new Date(ahora);
  hoy.setHours(0, 0, 0, 0);
  const diasRestantes = Math.round((fechaExp - hoy) / 86400000);
  if (diasRestantes < 0) {
    return { estado: 'vencida', diasRestantes, vencida: true, porVencer: false };
  }
  if (diasRestantes <= DIAS_ALERTA_VIGENCIA_LICENCIA) {
    return { estado: 'por_vencer', diasRestantes, vencida: false, porVencer: true };
  }
  return { estado: 'vigente', diasRestantes, vencida: false, porVencer: false };
}

export function evaluarEstadoLicenciaOperador(licencia, vigenciaLicencia, ahora = new Date()) {
  const lic = normalizarLicencia(licencia);
  if (!lic || !esFechaIsoValida(vigenciaLicencia)) {
    return { estado: 'sin_capturar', etiqueta: 'Sin capturar', diasRestantes: null, vencida: false, porVencer: false };
  }
  const res = evaluarFechaVigencia(vigenciaLicencia, ahora);
  const etiquetas = { vencida: 'Vencida', por_vencer: 'Por vencer', vigente: 'Vigente' };
  return { ...res, etiqueta: etiquetas[res.estado] || 'Sin capturar' };
}

export function debeSincronizarPerfilOperador(profile, ahoraMs = Date.now(), ttlMs = TTL_SYNC_PERFIL_OPERADOR_MS) {
  if (!profile) return true;
  const syncAt = Number(profile.licenciaSyncAt);
  if (!Number.isFinite(syncAt) || syncAt <= 0) return true;
  return (ahoraMs - syncAt) > ttlMs;
}

export function perfilValido(data, nombreAlternativo = '', emailAlternativo = '') {
  if (!data || !ROLES.has(data.rol)) return null;
  const nombre = typeof data.nombre === 'string' && data.nombre.trim()
    ? data.nombre.trim() : nombreAlternativo;
  if (!nombre) return null;
  const profile = { rol: data.rol, nombre, rolEvaluaciones: data.rol_evaluaciones || null };
  const numeroEmpleado = extraerNumeroEmpleado(data, emailAlternativo);
  if (numeroEmpleado) profile.numeroEmpleado = numeroEmpleado;
  const licencia = normalizarLicencia(data.licencia);
  if (licencia) profile.licencia = licencia;
  if (esFechaIsoValida(data.vigenciaLicencia)) profile.vigenciaLicencia = data.vigenciaLicencia.trim();
  const syncAt = Number(data.licenciaSyncAt);
  if (Number.isFinite(syncAt) && syncAt > 0) profile.licenciaSyncAt = syncAt;
  return profile;
}

export function actualizarLicenciaPerfilCache(storage, projectId, uid, cambios = {}) {
  const actual = leerPerfil(storage, projectId, uid);
  if (!actual) return null;
  const next = { ...actual };
  if (cambios.licencia !== undefined) {
    const lic = normalizarLicencia(cambios.licencia);
    if (lic) next.licencia = lic;
    else delete next.licencia;
  }
  if (cambios.vigenciaLicencia !== undefined) {
    const vig = typeof cambios.vigenciaLicencia === 'string' ? cambios.vigenciaLicencia.trim() : '';
    if (esFechaIsoValida(vig)) next.vigenciaLicencia = vig;
    else delete next.vigenciaLicencia;
  }
  if (cambios.licenciaSyncAt !== undefined) {
    const syncAt = Number(cambios.licenciaSyncAt);
    if (Number.isFinite(syncAt) && syncAt > 0) next.licenciaSyncAt = syncAt;
  }
  guardarPerfil(storage, projectId, uid, next);
  return next;
}

export function permisosMenu(user, profile) {
  const rolValido = ROLES.has(profile?.rol);
  return {
    operacion: rolValido || user?.isAnonymous === true,
    panel: ['admin', 'master', 'lectura'].includes(profile?.rol),
    evaluaciones: rolValido && ['admin', 'evaluador'].includes(profile?.rolEvaluaciones)
  };
}

export function puedeVerHistorial(user, profile) {
  return user?.isAnonymous !== true && profile?.rol === 'operador';
}

export function guardarPerfil(storage, projectId, uid, profile) {
  storage.setItem(CLAVE_PERFIL, JSON.stringify({ projectId, uid, profile }));
}

export function leerPerfil(storage, projectId, uid) {
  const cached = leerObjeto(storage, CLAVE_PERFIL);
  if (!cached || cached.projectId !== projectId || cached.uid !== uid) return null;
  const profile = cached.profile;
  if (!profile || !ROLES.has(profile.rol) || typeof profile.nombre !== 'string' || !profile.nombre.trim()) return null;
  return profile;
}

export function borrarPerfil(storage) {
  storage.removeItem(CLAVE_PERFIL);
}
