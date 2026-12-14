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

export function listarRespaldosReportes(storage, projectId, uid, opciones = {}) {
  const incluirAnonimos = opciones?.incluirAnonimosProyecto === true && !leerObjeto(storage, CLAVE_ESPACIO);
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
    if (backup.projectId === projectId && (backup.uid === uid || incluirAnonimos)) result.push(backup.data);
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
  const raw = profile?.numero_empleado ?? profile?.numeroEmpleado;
  const directo = raw !== null && raw !== undefined ? String(raw).trim() : '';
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
  if (cambios.nombre !== undefined) {
    const nom = typeof cambios.nombre === 'string' ? cambios.nombre.trim() : '';
    if (nom) next.nombre = nom;
  }
  if (cambios.numeroEmpleado !== undefined) {
    const num = String(cambios.numeroEmpleado ?? '').trim();
    if (num) next.numeroEmpleado = num;
  }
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

const CORREOS_SERVICIO_EXCLUIDOS = /^(frank|mantenimiento|vigilancia)@/i;
const ROLES_USUARIOS_LICENCIAS = new Set(['operador', 'master', 'lectura']);

export function esCuentaServicioAdmin(email, rol = '') {
  return String(rol || '').trim().toLowerCase() === 'admin'
    || CORREOS_SERVICIO_EXCLUIDOS.test(String(email || '').trim());
}

function normalizarTextoBusqueda(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

export function construirPadronLicenciasAdmin({ usuariosDocs = [], operadoresDocs = [], catalogoOperadores = {} } = {}) {
  const catalogo = catalogoOperadores && typeof catalogoOperadores === 'object' ? catalogoOperadores : {};
  const padronNums = new Set(Object.keys(catalogo).map((k) => String(k).trim()).filter(Boolean));
  const opsPorUid = new Map();

  for (const op of operadoresDocs || []) {
    const id = String(op?.id ?? op?.uid ?? '').trim();
    if (id) opsPorUid.set(id, op);
  }

  const prioridadCandidato = (cand) => {
    let score = 0;
    if (cand.uid) score += 100;
    const opDoc = cand.uid ? opsPorUid.get(cand.uid) : null;
    if (opDoc && (normalizarLicencia(opDoc.licencia || '') || opDoc.requiereLicencia === true)) score += 40;
    if (cand.rolEvaluaciones === 'evaluador') score += 20;
    if (cand.rol === 'operador' || cand.rol === 'master') score += 10;
    if (cand.numeroEmpleado && !/^\d+@apptolva\.com$/i.test(cand.email)) score += 5;
    return score;
  };

  const porClave = new Map();

  for (const u of usuariosDocs || []) {
    if (!u || u.activo === false || String(u.estatus || '').trim().toLowerCase() === 'baja') continue;
    const email = String(u.id ?? u.email ?? '').trim().toLowerCase();
    const rol = String(u.rol || '').trim().toLowerCase();
    const uid = typeof u.uid === 'string' ? u.uid.trim() : '';
    const numeroEmpleado = extraerNumeroEmpleado(u, email);
    const enPadronFlota = Boolean(numeroEmpleado && padronNums.has(numeroEmpleado));

    if (esCuentaServicioAdmin(email, rol) && !enPadronFlota) continue;
    if (!ROLES_USUARIOS_LICENCIAS.has(rol)) continue;

    const candidato = {
      uid,
      email,
      rol,
      rolEvaluaciones: u.rol_evaluaciones || null,
      numeroEmpleado,
      nombre: String(u.nombre || catalogo[numeroEmpleado]?.nombre || email || 'Sin nombre').trim(),
      enPadronFlota
    };

    const clave = numeroEmpleado ? `emp:${numeroEmpleado}` : (uid ? `uid:${uid}` : `email:${email}`);
    const previo = porClave.get(clave);
    if (!previo || prioridadCandidato(candidato) > prioridadCandidato(previo)) {
      porClave.set(clave, candidato);
    }
  }

  const registros = [];
  const uidsProcesados = new Set();
  const empleadosProcesados = new Set();

  for (const item of porClave.values()) {
    if (item.uid) uidsProcesados.add(item.uid);
    if (item.numeroEmpleado) empleadosProcesados.add(item.numeroEmpleado);
    const opDoc = item.uid ? (opsPorUid.get(item.uid) || {}) : {};
    const licencia = normalizarLicencia(opDoc.licencia || '');
    const vigenciaLicencia = String(opDoc.vigenciaLicencia || '').trim();
    const requiereLicencia = opDoc.requiereLicencia === true;
    const enPadronFlota = Boolean(item.numeroEmpleado && padronNums.has(item.numeroEmpleado));
    registros.push({
      ...item,
      nombre: String(item.nombre || opDoc.nombre || catalogo[item.numeroEmpleado]?.nombre || 'Operador').trim(),
      licencia,
      vigenciaLicencia,
      requiereLicencia,
      enPadronFlota,
      enVistaPrincipal: enPadronFlota || Boolean(licencia) || requiereLicencia
    });
  }

  for (const [uid, opDoc] of opsPorUid.entries()) {
    if (uidsProcesados.has(uid)) continue;
    const numeroEmpleado = extraerNumeroEmpleado(opDoc, '');
    const licencia = normalizarLicencia(opDoc.licencia || '');
    const vigenciaLicencia = String(opDoc.vigenciaLicencia || '').trim();
    const requiereLicencia = opDoc.requiereLicencia === true;
    const enPadronFlota = Boolean(numeroEmpleado && padronNums.has(numeroEmpleado));
    if (!enPadronFlota && !licencia && !requiereLicencia) continue;

    if (numeroEmpleado && empleadosProcesados.has(numeroEmpleado)) {
      const existente = registros.find((r) => r.numeroEmpleado === numeroEmpleado);
      if (existente && !existente.uid) {
        existente.uid = uid;
        existente.licencia = licencia;
        existente.vigenciaLicencia = vigenciaLicencia;
        existente.requiereLicencia = requiereLicencia;
        existente.enVistaPrincipal = true;
        continue;
      }
    }

    if (numeroEmpleado) empleadosProcesados.add(numeroEmpleado);
    registros.push({
      uid,
      email: '',
      rol: '',
      rolEvaluaciones: null,
      numeroEmpleado,
      nombre: String(opDoc.nombre || catalogo[numeroEmpleado]?.nombre || 'Operador').trim(),
      licencia,
      vigenciaLicencia,
      requiereLicencia,
      enPadronFlota,
      enVistaPrincipal: true
    });
  }

  for (const [num, info] of Object.entries(catalogo)) {
    const numeroEmpleado = String(num).trim();
    if (!numeroEmpleado || empleadosProcesados.has(numeroEmpleado)) continue;
    registros.push({
      uid: '',
      email: '',
      rol: '',
      rolEvaluaciones: null,
      numeroEmpleado,
      nombre: String(info?.nombre || '').trim(),
      licencia: '',
      vigenciaLicencia: '',
      requiereLicencia: false,
      enPadronFlota: true,
      enVistaPrincipal: true
    });
  }

  return registros;
}

export function filtrarPadronLicenciasAdmin(registros = [], { filtroEstado = 'todos', busqueda = '', ahora = new Date() } = {}) {
  const q = normalizarTextoBusqueda(busqueda);
  const enriquecidos = (registros || []).map((reg) => {
    const licencia = normalizarLicencia(reg.licencia || '');
    const vigenciaLicencia = String(reg.vigenciaLicencia || '').trim();
    const enPadronFlota = Boolean(reg.enPadronFlota);
    const requiereLicencia = reg.requiereLicencia === true;
    const enVistaPrincipal = enPadronFlota || Boolean(licencia) || requiereLicencia;
    return {
      ...reg,
      licencia,
      vigenciaLicencia,
      enPadronFlota,
      requiereLicencia,
      enVistaPrincipal,
      estadoInfo: evaluarEstadoLicenciaOperador(licencia, vigenciaLicencia, ahora)
    };
  });

  const flota = enriquecidos.filter((r) => r.enVistaPrincipal);
  const fueraCatalogo = enriquecidos.filter((r) => !r.enVistaPrincipal);
  const sinCapturarFlota = flota.filter((r) => r.estadoInfo.estado === 'sin_capturar').length;

  const base = filtroEstado === 'fuera_catalogo' ? fueraCatalogo : flota;
  const filas = base
    .filter((reg) => {
      if (filtroEstado !== 'todos' && filtroEstado !== 'fuera_catalogo' && reg.estadoInfo.estado !== filtroEstado) {
        return false;
      }
      if (!q) return true;
      return normalizarTextoBusqueda(reg.nombre).includes(q)
        || normalizarTextoBusqueda(reg.numeroEmpleado).includes(q)
        || normalizarTextoBusqueda(reg.email).includes(q);
    })
    .sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es-MX'));

  return {
    filas,
    totalFlota: flota.length,
    sinCapturarFlota,
    fueraCatalogoCount: fueraCatalogo.length
  };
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
