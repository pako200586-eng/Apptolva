import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { cert, initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { initializeApp as initializeClientApp, deleteApp as deleteClientApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  getIdToken,
  signInAnonymously
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setLogLevel,
  setDoc,
  terminate,
  updateDoc,
  where
} from 'firebase/firestore';
import cerrarFallasHandler, { idCobertura } from '../netlify/functions/cerrar-fallas-repetidas.js';
import { crearFirmaFalla } from '../apptolva_bitacora/js/firmaFalla.js';
import { migrarCuenta } from '../migrar_operadores.js';

const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (!firestoreEmulatorHost || !authEmulatorHost) {
  throw new Error('Ejecuta esta prueba con `npm run test:emulator` para iniciar Auth y Firestore Emulator.');
}

function dividirHost(host) {
  const separador = host.lastIndexOf(':');
  if (separador < 1) throw new Error(`Host de emulador no válido: ${host}`);
  return {
    hostname: host.slice(0, separador).replace(/^\[|\]$/g, ''),
    port: Number(host.slice(separador + 1))
  };
}

const proyecto = process.env.GCLOUD_PROJECT || 'demo-apptolva';
const firestoreAddress = dividirHost(firestoreEmulatorHost);
const appId = randomUUID().replace(/-/g, '');
const emailAdmin = `admin-${appId}@example.test`;
const emailLectura = `lectura-${appId}@example.test`;
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const adminApp = initializeAdminApp({
  credential: cert({
    project_id: proyecto,
    client_email: `emulator-admin-${appId}@${proyecto}.iam.gserviceaccount.com`,
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
  }),
  projectId: proyecto
});
const adminAuth = getAdminAuth(adminApp);
const adminDb = getAdminFirestore(adminApp);
const clientApp = initializeClientApp({
  apiKey: 'emulator-only-key',
  authDomain: `${proyecto}.firebaseapp.com`,
  projectId: proyecto
}, `apptolva-test-${appId}`);
const clientAuth = getAuth(clientApp);
connectAuthEmulator(clientAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
const clientDb = getFirestore(clientApp);
connectFirestoreEmulator(clientDb, firestoreAddress.hostname, firestoreAddress.port);
const readerApp = initializeClientApp({
  apiKey: 'emulator-only-key',
  authDomain: `${proyecto}.firebaseapp.com`,
  projectId: proyecto
}, `apptolva-reader-${appId}`);
const readerAuth = getAuth(readerApp);
connectAuthEmulator(readerAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
const readerDb = getFirestore(readerApp);
connectFirestoreEmulator(readerDb, firestoreAddress.hostname, firestoreAddress.port);
const ownerApp = initializeClientApp({
  apiKey: 'demo-api-key',
  projectId: proyecto
}, `apptolva-owner-${appId}`);
const ownerAuth = getAuth(ownerApp);
connectAuthEmulator(ownerAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
const ownerDb = getFirestore(ownerApp);
connectFirestoreEmulator(ownerDb, firestoreAddress.hostname, firestoreAddress.port);
const emailResponsable = 'frank@apptolva.com';
setLogLevel('silent');

test('migración crea el perfil por correo y es reanudable en Auth y Firestore', async (t) => {
  const uid = `migration-${appId}`;
  const email = `migration-${appId}@example.test`;
  const operador = { numero: '221948', nombre: 'Prueba', email, rol: 'master' };
  const credencial = { uid, password: 'Temporal-unica-para-emulador' };
  const ctx = { auth: adminAuth, db: adminDb, operador, credencial, timestamp: () => new Date() };
  t.after(async () => {
    await adminDb.collection('usuarios').doc(email).delete();
    try {
      await adminAuth.deleteUser(uid);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error;
    }
  });
  assert.equal(await migrarCuenta(ctx), 'creado');
  const profile = await adminDb.collection('usuarios').doc(email).get();
  assert.equal(profile.get('uid'), uid);
  assert.equal(profile.get('rol_evaluaciones'), 'evaluador');
  assert.equal(await migrarCuenta(ctx), 'existente');
});

test('operadores autenticados solo consultan y modifican sus propios reportes', async (t) => {
  const apps = ['a', 'b', 'master', 'lectura'].map((suffix) => initializeClientApp({
    apiKey: 'demo-api-key', projectId: proyecto
  }, `route-${suffix}-${appId}`));
  const clients = apps.map((app) => {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, firestoreAddress.hostname, firestoreAddress.port);
    return { auth, db };
  });
  const emails = clients.map((_, i) => `route-${i}-${appId}@example.test`);
  const users = [];
  const id = `route-report-${appId}`;
  const idLectura = `route-reader-${appId}`;
  const historicos = ['inside', 'outside', 'future'].map((suffix) => `${id}-${suffix}`);
  t.after(async () => {
    await adminDb.collection('bitacora_reports').doc(id).delete();
    await adminDb.collection('bitacora_reports').doc(idLectura).delete();
    for (const historico of historicos) await adminDb.collection('bitacora_reports').doc(historico).delete();
    for (const email of emails) await adminDb.collection('usuarios').doc(email).delete();
    for (const user of users) await adminAuth.deleteUser(user.uid);
    for (const client of clients) await terminate(client.db);
    for (const app of apps) await deleteClientApp(app);
  });
  for (let i = 0; i < clients.length; i++) {
    const { user } = await createUserWithEmailAndPassword(clients[i].auth, emails[i], 'Emulator123!');
    users.push(user);
    await adminDb.collection('usuarios').doc(emails[i]).set({
      rol: i === 2 ? 'master' : (i === 3 ? 'lectura' : 'operador'),
      uid: user.uid,
      activo: true,
      estatus: 'activo',
      ...(i < 2 ? { numero_empleado: i === 0 ? '221417' : '221418' } : {}),
      ...(i === 2 ? { rol_evaluaciones: 'evaluador' } : {})
    });
  }
  const reference = clients.map(({ db }) => doc(db, 'bitacora_reports', id));
  const report = {
    id, owner_uid: users[0].uid, report_type: 'checklist',
    employee_number: '221417',
    created_at: new Date().toISOString(), payload: { employeeNumber: '221417' }
  };
  await assert.rejects(setDoc(reference[0], { ...report, employee_number: '221418' }), { code: 'permission-denied' });
  await assert.rejects(setDoc(reference[0], { ...report, payload: { employeeNumber: '221418' } }), { code: 'permission-denied' });
  await setDoc(reference[0], report);
  assert.equal((await getDoc(reference[0])).exists(), true);
  await assert.rejects(getDoc(reference[1]), { code: 'permission-denied' });
  await assert.rejects(setDoc(reference[1], { ...report, owner_uid: users[1].uid }));
  await assert.rejects(setDoc(reference[0], { ...report, owner_uid: users[1].uid }));
  await assert.rejects(setDoc(reference[0], { ...report, extra: true }));
  await assert.rejects(setDoc(reference[0], { ...report, folio_definitivo: 'falso' }));
  await assert.rejects(setDoc(reference[0], { ...report, unit_id: '99999' }), { code: 'permission-denied' });
  await assert.rejects(
    setDoc(reference[0], { payload: { employeeNumber: '221417', alterado: true } }, { merge: true }),
    { code: 'permission-denied' }
  );
  await setDoc(reference[0], { synced_at: new Date().toISOString() }, { merge: true });
  const own = query(collection(clients[0].db, 'bitacora_reports'), where('owner_uid', '==', users[0].uid));
  assert.equal((await getDocs(own)).size, 1);
  const porId = (idBuscado) => query(collection(clients[0].db, 'bitacora_reports'),
    where('owner_uid', '==', users[0].uid), where('id', '==', idBuscado));
  assert.equal((await getDocs(porId(id))).size, 1);
  assert.equal((await getDocs(porId(`${id}-inexistente`))).size, 0);
  const ahora = Date.now();
  for (const [i, offset] of [-47, -49, 1].entries()) {
    await adminDb.collection('bitacora_reports').doc(historicos[i]).set({
      ...report, id: historicos[i], created_at: new Date(ahora + offset * 3600000).toISOString()
    });
  }
  const reciente = query(collection(clients[0].db, 'bitacora_reports'),
    where('owner_uid', '==', users[0].uid),
    where('created_at', '>=', new Date(ahora - 48 * 3600000).toISOString()),
    where('created_at', '<=', new Date(ahora).toISOString()),
    orderBy('created_at', 'desc'));
  assert.deepEqual((await getDocs(reciente)).docs.map((d) => d.id), [id, historicos[0]]);
  await assert.rejects(getDocs(collection(clients[1].db, 'bitacora_reports')), { code: 'permission-denied' });
  assert.equal((await getDoc(reference[2])).exists(), true);
  await assert.rejects(setDoc(reference[2], report));
  const refLectura = doc(clients[3].db, 'bitacora_reports', idLectura);
  const reporteLectura = { ...report, id: idLectura, owner_uid: users[3].uid };
  await setDoc(refLectura, reporteLectura);
  assert.equal((await getDoc(refLectura)).data().owner_uid, users[3].uid);
  await setDoc(refLectura, { synced_at: new Date().toISOString() }, { merge: true });
  await assert.rejects(setDoc(reference[3], { synced_at: new Date().toISOString() }, { merge: true }), { code: 'permission-denied' });

  // Baja inmediata: activo: false revoca acceso de inmediato aunque el ID token siga vigente
  await adminDb.collection('usuarios').doc(emails[0]).update({ activo: false, estatus: 'baja' });
  await assert.rejects(getDoc(reference[0]), { code: 'permission-denied' });
  await assert.rejects(setDoc(reference[0], { synced_at: new Date().toISOString() }, { merge: true }), { code: 'permission-denied' });
});

test('reglas blindan bitacoras_087, ranking_semanal, acceso anónimo y edición en evaluaciones', async (t) => {
  const apps = ['eval1', 'eval2', 'evalAdmin', 'operador', 'anon'].map((suffix) =>
    initializeClientApp({ apiKey: 'demo-api-key', projectId: proyecto }, `sec-${suffix}-${appId}`));
  const clients = apps.map((app) => {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, firestoreAddress.hostname, firestoreAddress.port);
    return { auth, db };
  });
  const emails = ['eval1', 'eval2', 'evaladmin', 'op'].map((n) => `sec-${n}-${appId}@example.test`);
  const users = [];
  const docLegacy = `legado-${appId}`;
  const docDescarga = `DESC-${appId}`;
  const docDescargaLegada = `DESC-LEG-${appId}`;
  const docConduccion = `BACH-${appId}`;
  const docReporte = `rep-anon-${appId}`;
  t.after(async () => {
    await adminDb.collection('bitacoras_087').doc(docLegacy).delete();
    await adminDb.collection('ranking_semanal').doc('actual').delete();
    await adminDb.collection('evaluaciones_descarga').doc(docDescarga).delete();
    await adminDb.collection('evaluaciones_descarga').doc(docDescargaLegada).delete();
    await adminDb.collection('evaluaciones_conduccion').doc(docConduccion).delete();
    await adminDb.collection('bitacora_reports').doc(docReporte).delete();
    for (const email of emails) await adminDb.collection('usuarios').doc(email).delete();
    for (const user of users) await adminAuth.deleteUser(user.uid);
    for (const client of clients) await terminate(client.db);
    for (const app of apps) await deleteClientApp(app);
  });

  const roles = [
    { rol: 'master', rol_evaluaciones: 'evaluador' },
    { rol: 'master', rol_evaluaciones: 'evaluador' },
    { rol: 'admin', rol_evaluaciones: 'admin' },
    { rol: 'operador', numero_empleado: '221419' }
  ];
  for (let i = 0; i < 4; i++) {
    const { user } = await createUserWithEmailAndPassword(clients[i].auth, emails[i], 'Emulator123!');
    users.push(user);
    await adminDb.collection('usuarios').doc(emails[i]).set({ ...roles[i], uid: user.uid, activo: true, estatus: 'activo' });
  }
  users.push((await signInAnonymously(clients[4].auth)).user);

  await adminDb.collection('bitacoras_087').doc(docLegacy).set({ folio: docLegacy, created_at: new Date().toISOString() });
  await adminDb.collection('ranking_semanal').doc('actual').set({ semanaId: '2026-W48' });
  await adminDb.collection('bitacora_reports').doc(docReporte).set({
    id: docReporte, owner_uid: users[3].uid, report_type: 'checklist', employee_number: '221419',
    created_at: new Date().toISOString(), payload: {}
  });

  // bitacoras_087: solo lectura de panel; nadie puede crear; operador y anónimo bloqueados
  assert.equal((await getDoc(doc(clients[2].db, 'bitacoras_087', docLegacy))).exists(), true);
  await assert.rejects(getDoc(doc(clients[3].db, 'bitacoras_087', docLegacy)), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(clients[4].db, 'bitacoras_087', docLegacy)), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(clients[2].db, 'bitacoras_087', `nuevo-${appId}`), { folio: 'x' }), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(clients[4].db, 'bitacoras_087', `anon-${appId}`), { folio: 'x' }), { code: 'permission-denied' });

  // ranking_semanal/actual: cuentas con contraseña leen, anónimo bloqueado
  assert.equal((await getDoc(doc(clients[3].db, 'ranking_semanal', 'actual'))).exists(), true);
  await assert.rejects(getDoc(doc(clients[4].db, 'ranking_semanal', 'actual')), { code: 'permission-denied' });

  // bitacora_reports: anónimo NO puede leer reporte ajeno ni crear sin owner_uid
  await assert.rejects(getDoc(doc(clients[4].db, 'bitacora_reports', docReporte)), { code: 'permission-denied' });
  await assert.rejects(setDoc(doc(clients[4].db, 'bitacora_reports', `sin-owner-${appId}`), {
    id: `sin-owner-${appId}`, report_type: 'checklist', created_at: new Date().toISOString(), payload: {}
  }), { code: 'permission-denied' });

  // evaluaciones_conduccion: anónimo bloqueado; evaluador crea/edita propia; admin edita cualquiera
  const evalCond = {
    id: docConduccion, tipoEvaluacion: 'Conducción', creadoPor: users[0].uid,
    timestamp: new Date().toISOString(), fecha: '2026-11-28', aspirante: 'ASP', master: 'MASTER',
    centro: 'PA CHAPO', unidad_neg: 'PA CHAPO', configuracion: 'Full', motor: 'DD16', transmision: 'Manual',
    score: 90, apto: true, fullState: {}
  };
  await assert.rejects(setDoc(doc(clients[4].db, 'evaluaciones_conduccion', docConduccion), {
    ...evalCond, creadoPor: users[4].uid
  }), { code: 'permission-denied' });
  await setDoc(doc(clients[0].db, 'evaluaciones_conduccion', docConduccion), evalCond);
  await setDoc(doc(clients[0].db, 'evaluaciones_conduccion', docConduccion), { ...evalCond, score: 95 });
  await assert.rejects(setDoc(doc(clients[1].db, 'evaluaciones_conduccion', docConduccion), {
    ...evalCond, creadoPor: users[1].uid, score: 80
  }), { code: 'permission-denied' });
  await setDoc(doc(clients[2].db, 'evaluaciones_conduccion', docConduccion), {
    ...evalCond, creadoPor: users[2].uid, score: 98
  });

  // evaluaciones_descarga: evaluador crea y actualiza la suya; otro evaluador bloqueado; admin puede actualizar
  const evalDesc = {
    folio: docDescarga, operador: 'OP', fecha: '2026-11-28', granja: 'G1', economico: '14120',
    calificacion: 85, resultado: 'APTO (APROBADO)', observaciones: 'OK', respuestas: { s1_1: 'SI' },
    evaluador: 'Master 1', evaluadorEmail: emails[0], timestamp: new Date().toISOString()
  };
  const { evaluadorEmail: _sinCorreo, ...evalDescSinEmail } = evalDesc;
  await assert.rejects(
    setDoc(doc(clients[0].db, 'evaluaciones_descarga', `sin-email-${appId}`), {
      ...evalDescSinEmail,
      folio: `sin-email-${appId}`
    }),
    { code: 'permission-denied' }
  );
  await setDoc(doc(clients[0].db, 'evaluaciones_descarga', docDescarga), evalDesc);
  await setDoc(doc(clients[0].db, 'evaluaciones_descarga', docDescarga), { ...evalDesc, calificacion: 92 });
  await assert.rejects(setDoc(doc(clients[1].db, 'evaluaciones_descarga', docDescarga), {
    ...evalDesc, evaluadorEmail: emails[1], calificacion: 70
  }), { code: 'permission-denied' });
  // Admin puede actualizar preservando el correo del autor o asignando el suyo
  await setDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescarga), {
    ...evalDesc, evaluadorEmail: emails[0], calificacion: 94
  });
  await setDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescarga), {
    ...evalDesc, evaluadorEmail: emails[2], calificacion: 96
  });
  // Registro legado sin evaluadorEmail: un evaluador regular no puede apropiárselo; el admin sí puede normalizarlo
  await adminDb.collection('evaluaciones_descarga').doc(docDescargaLegada).set({
    ...evalDescSinEmail,
    folio: docDescargaLegada
  });
  await assert.rejects(
    setDoc(doc(clients[1].db, 'evaluaciones_descarga', docDescargaLegada), {
      ...evalDescSinEmail,
      folio: docDescargaLegada,
      evaluadorEmail: emails[1],
      calificacion: 60
    }),
    { code: 'permission-denied' }
  );
  await setDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescargaLegada), {
    ...evalDescSinEmail,
    folio: docDescargaLegada,
    evaluadorEmail: emails[2],
    calificacion: 88
  });
  await assert.rejects(deleteDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescarga)), { code: 'permission-denied' });
  await assert.rejects(deleteDoc(doc(clients[2].db, 'evaluaciones_conduccion', docConduccion)), { code: 'permission-denied' });
  // Esquema v2 con falla crítica, trazabilidad técnica y firmas ligeras
  const evalDescV2 = {
    ...evalDesc,
    evaluadorEmail: emails[2],
    versionFormato: 'v2',
    configuracion: 'Full',
    tracto: '14120',
    tolva1: 'T-01',
    tolva2: 'T-02',
    horaInicio: '08:00',
    horaFin: '08:45',
    duracionMinutos: 45,
    presionHidraulicaPsi: 1850,
    condicionSellos: 'Íntegros',
    condicionLimpieza: 'Limpia',
    condicionHumedad: 'Seca',
    calificacion: 96,
    resultado: 'NO APTO (FALLA CRÍTICA)',
    fallaCritica: true,
    fallasCriticas: ['s1_6'],
    firmaEvaluador: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    firmaOperador: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
    fechaCompromisoReevaluacion: '2026-12-10'
  };
  await setDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescarga), evalDescV2);
  // Rechaza contradicción fallaCritica=true con resultado APTO
  await assert.rejects(setDoc(doc(clients[2].db, 'evaluaciones_descarga', docDescarga), {
    ...evalDescV2, resultado: 'APTO (APROBADO)'
  }), { code: 'permission-denied' });
});

test('emergencias exigen propietario y esquema válido sin alterar otros reportes', async (t) => {
  const apps = ['owner', 'other', 'anonymous', 'anonymous-other', 'panel', 'guest'].map((suffix) =>
    initializeClientApp({ apiKey: 'demo-api-key', projectId: proyecto }, `emg-${suffix}-${appId}`));
  const clients = apps.map((app) => {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, firestoreAddress.hostname, firestoreAddress.port);
    return { auth, db };
  });
  const emails = ['owner', 'other', 'panel'].map((name) => `emg-${name}-${appId}@example.test`);
  const users = [];
  const cancelaciones = [];
  const temporizadores = [];
  const ids = [`emg-password-${appId}`, `emg-anonymous-${appId}`, `emg-legacy-${appId}`, `emg-offline-${appId}`];
  t.after(async () => {
    for (const timeout of temporizadores) clearTimeout(timeout);
    for (const cancelar of cancelaciones) cancelar();
    await enableNetwork(clients[0].db);
    for (const id of ids) await adminDb.collection('bitacora_reports').doc(id).delete();
    for (const email of emails) await adminDb.collection('usuarios').doc(email).delete();
    for (const user of users) await adminAuth.deleteUser(user.uid);
    for (const client of clients) await terminate(client.db);
    for (const app of apps) await deleteClientApp(app);
  });
  for (const [clientIndex, emailIndex] of [[0, 0], [1, 1], [4, 2]]) {
    const { user } = await createUserWithEmailAndPassword(clients[clientIndex].auth, emails[emailIndex], 'Emulator123!');
    users.push(user);
    await adminDb.collection('usuarios').doc(emails[emailIndex]).set({ rol: clientIndex === 4 ? 'lectura' : 'operador' });
  }
  for (const index of [2, 3]) users.push((await signInAnonymously(clients[index].auth)).user);
  const makeReport = (index, id) => ({
    id, owner_uid: clients[index].auth.currentUser.uid, folio: `EMG-${id}`,
    report_type: 'emergencia', unit_id: '13817', driver_name: 'OPERADOR',
    priority: 'maxima', created_at: new Date().toISOString(),
    payload: { descripcion: 'Falla en ruta', gps: { lat: 0, lng: 0, accuracy: 10, capturedAt: new Date().toISOString() }, fotoBase64: null }
  });
  const report = makeReport(0, ids[0]);
  Object.assign(report.payload, { tolva1: 'T-1', dolly: 'D-1', tolva2: 'T-2', km: '123456' });
  const ref = clients.map(({ db }) => doc(db, 'bitacora_reports', ids[0]));
  await assert.rejects(getDoc(ref[0]), { code: 'permission-denied' });
  const consultaPropia = query(collection(clients[0].db, 'bitacora_reports'),
    where('owner_uid', '==', users[0].uid), where('id', '==', ids[0]));
  assert.equal((await getDocs(consultaPropia)).size, 0);
  await setDoc(ref[0], report);
  assert.equal((await getDocs(consultaPropia)).size, 1);
  await setDoc(ref[0], { synced_at: new Date().toISOString() }, { merge: true });
  assert.equal((await getDoc(ref[0])).data().payload.gps.lat, 0);
  await assert.rejects(getDoc(ref[1]), { code: 'permission-denied' });
  await assert.rejects(getDoc(ref[2]), { code: 'permission-denied' });
  await assert.rejects(getDoc(ref[5]), { code: 'permission-denied' });
  await assert.rejects(setDoc(ref[0], { ...report, owner_uid: users[1].uid }));
  await assert.rejects(setDoc(ref[0], { payload: { ...report.payload, descripcion: 'Alterada' } }, { merge: true }));
  await assert.rejects(setDoc(doc(clients[1].db, 'bitacora_reports', `invalid-${appId}`), {
    ...report, id: `invalid-${appId}`, owner_uid: users[1].uid, payload: { ...report.payload, gps: { ...report.payload.gps, lat: 91 } }
  }));
  await assert.rejects(setDoc(doc(clients[1].db, 'bitacora_reports', `invalid-${appId}`), {
    ...report, id: `invalid-${appId}`, owner_uid: users[1].uid, payload: { ...report.payload, fotoBase64: 'x'.repeat(600001) }
  }));
  for (const payload of [
    { ...report.payload, tolva1: 1 },
    { ...report.payload, dolly: 'x'.repeat(101) },
    { ...report.payload, tolva2: null },
    { ...report.payload, km: '-1' },
    { ...report.payload, km: '1'.repeat(31) },
    { ...report.payload, extra: 'no permitido' }
  ]) {
    await assert.rejects(setDoc(doc(clients[1].db, 'bitacora_reports', `invalid-${appId}`), {
      ...report, id: `invalid-${appId}`, owner_uid: users[1].uid, payload
    }), { code: 'permission-denied' });
  }
  await assert.rejects(setDoc(ref[0], { payload: { ...report.payload, km: 'no válido' } }, { merge: true }), { code: 'permission-denied' });
  const panel = query(collection(clients[4].db, 'bitacora_reports'),
    where('report_type', '==', 'emergencia'), where('created_at', '>=', '2000'),
    orderBy('created_at', 'desc'));
  let inicial;
  let llegada;
  let rechazar;
  const primeraConsulta = new Promise((resolve) => { inicial = resolve; });
  const nuevaEmergencia = new Promise((resolve, reject) => { llegada = resolve; rechazar = reject; });
  const timeout = setTimeout(() => rechazar(new Error('La emergencia no llegó al listener del panel.')), 10000);
  temporizadores.push(timeout);
  const cancelar = onSnapshot(panel, (snapshot) => {
    inicial();
    if (snapshot.docs.some((entry) => entry.id === ids[1])) llegada(snapshot);
  }, rechazar);
  cancelaciones.push(cancelar);
  await primeraConsulta;
  const anonReport = makeReport(2, ids[1]);
  await setDoc(doc(clients[2].db, 'bitacora_reports', ids[1]), anonReport);
  const snapshot = await nuevaEmergencia;
  clearTimeout(timeout);
  cancelar();
  await assert.rejects(getDoc(doc(clients[3].db, 'bitacora_reports', ids[1])), { code: 'permission-denied' });
  const legacyRef = doc(clients[2].db, 'bitacora_reports', ids[2]);
  await setDoc(legacyRef, { id: ids[2], owner_uid: anonReport.owner_uid, report_type: 'checklist', created_at: anonReport.created_at, payload: {} });
  await assert.rejects(setDoc(legacyRef, { report_type: 'emergencia' }, { merge: true }), { code: 'permission-denied' });
  assert.ok(snapshot.docs.some((entry) => entry.id === ids[0]));
  assert.ok(snapshot.docs.some((entry) => entry.id === ids[1]));
  await disableNetwork(clients[0].db);
  const offlineRef = doc(clients[0].db, 'bitacora_reports', ids[3]);
  let localReady;
  let localError;
  const localPending = new Promise((resolve, reject) => { localReady = resolve; localError = reject; });
  const offlineTimeout = setTimeout(() => localError(new Error('No se confirmó la escritura local pendiente.')), 10000);
  temporizadores.push(offlineTimeout);
  const consultaOffline = query(collection(clients[0].db, 'bitacora_reports'),
    where('owner_uid', '==', clients[0].auth.currentUser.uid), where('id', '==', ids[3]));
  const cancelarOffline = onSnapshot(consultaOffline, { includeMetadataChanges: true }, (snapshot) => {
    const entry = snapshot.docs.find((documento) => documento.id === ids[3]);
    if (entry?.metadata.hasPendingWrites) localReady();
  }, localError);
  cancelaciones.push(cancelarOffline);
  const offlineReport = makeReport(0, ids[3]);
  Object.assign(offlineReport.payload, { tolva1: 'T-1', dolly: '', tolva2: 'T-2', km: '123456' });
  const offlineWrite = setDoc(offlineRef, offlineReport);
  await localPending;
  clearTimeout(offlineTimeout);
  cancelarOffline();
  assert.equal((await getDoc(doc(clients[4].db, 'bitacora_reports', ids[3]))).exists(), false);
  await enableNetwork(clients[0].db);
  await offlineWrite;
  assert.equal((await getDoc(doc(clients[4].db, 'bitacora_reports', ids[3]))).exists(), true);
});

test('cierre, reintento retroactivo y permisos funcionan con los emuladores', async (t) => {
  const adminUser = await createUserWithEmailAndPassword(clientAuth, emailAdmin, 'Emulator123!');
  const tokenAdmin = await getIdToken(adminUser.user);
  const lecturaUser = await createUserWithEmailAndPassword(readerAuth, emailLectura, 'Emulator123!');
  const responsableUser = await createUserWithEmailAndPassword(ownerAuth, emailResponsable, 'Emulator123!');
  const otId = `ot-${appId}`;
  const otLegadaId = `ot-legada-${appId}`;
  const otLegadaCoincidenteId = `ot-legada-coincidente-${appId}`;
  const reportesIds = {
    anterior: `reporte-anterior-${appId}`,
    posterior: `reporte-posterior-${appId}`,
    otroComponente: `reporte-componente-${appId}`,
    legadoCoincidente: `reporte-legado-${appId}`,
    notaEquivalente: `reporte-nota-${appId}`,
    notaPosterior: `reporte-nota-posterior-${appId}`,
    notaOtroEquipo: `reporte-nota-otro-${appId}`,
    notaDescartada: `reporte-nota-descartada-${appId}`,
    tolvaPrimera: `tolva-primera-${appId}`,
    tolvaSegunda: `tolva-segunda-${appId}`,
    tolvaPosterior: `tolva-posterior-${appId}`,
    tolvaOtra: `tolva-otra-${appId}`,
    tolvaDescartada: `tolva-descartada-${appId}`,
    tolvaOtraOt: `tolva-otra-ot-${appId}`,
    sincronizadoTarde: `reporte-tardio-${appId}`,
    antiguoFueraVentana: `reporte-antiguo-${appId}`
  };
  const firmaTracto = crearFirmaFalla({
    unidad: 'TR-101',
    componente: 'TRACTO',
    sistema: 'MOTOR',
    item: 'Fuga de aceite'
  });
  const firmaTolva = crearFirmaFalla({
    unidad: 'TL-202',
    componente: 'TOLVA1',
    sistema: 'MOTOR',
    item: 'Fuga de aceite'
  });
  const firmaOrden = firmaTracto;
  const firmaNota = crearFirmaFalla({
    unidad: '14096', componente: 'TOLVA2', sistema: 'GENERAL / REVISIÓN TALLER',
    item: 'Motor de arrastre tira aceite'
  });
  const firmaNotaEquivalente = crearFirmaFalla({
    unidad: '14096', componente: 'TOLVA1', sistema: 'GENERAL / REVISIÓN TALLER',
    item: 'Tira aceite el motor de arrastre'
  });
  const firmaNotaPosterior = crearFirmaFalla({
    unidad: '14096', componente: 'TOLVA2', sistema: 'GENERAL / REVISIÓN TALLER',
    item: 'Tira aceite el motor de arrastre'
  });
  const firmaNotaOtro = crearFirmaFalla({
    unidad: '14097', componente: 'TOLVA2', sistema: 'GENERAL / REVISIÓN TALLER',
    item: 'Tira aceite el motor de arrastre'
  });
  const firmaTolvaPrimera = crearFirmaFalla({ unidad: '14107', componente: 'TOLVA1', sistema: 'FRENOS', item: 'ABS' });
  const firmaTolvaSegunda = crearFirmaFalla({ unidad: '14107', componente: 'TOLVA2', sistema: 'FRENOS', item: 'ABS' });
  const firmaTolvaOtra = crearFirmaFalla({ unidad: '14108', componente: 'TOLVA2', sistema: 'FRENOS', item: 'ABS' });
  const cierreBase = Date.now();
  const antes = new Date(cierreBase - 5 * 60 * 1000).toISOString();
  const despues = new Date(cierreBase + 5 * 60 * 1000).toISOString();
  const muyAntiguo = new Date(cierreBase - 75 * 24 * 60 * 60 * 1000).toISOString();

  const construirReporte = (id, createdAt, componente = 'tracto') => ({
    id,
    folio: id,
    report_type: 'checklist',
    created_at: createdAt,
    payload: {
      unitId: 'TR-101',
      tolva1: 'TL-202',
      checklistData: [{
        id: componente,
        categorias: [{
          cat: 'MOTOR',
          items: [{ item: 'Fuga de aceite', estado: 'MAL' }]
        }]
      }]
    }
  });

  const construirTolva = (id, createdAt, posicion, unidad = '14107') => ({
    id, report_type: 'checklist', created_at: createdAt,
    payload: {
      unitId: '14132', [posicion]: unidad,
      checklistData: [{ id: posicion, categorias: [{ cat: 'FRENOS', items: [{ item: 'ABS', estado: 'MAL' }] }] }]
    }
  });

  const idsCobertura = [
    idCobertura(reportesIds.anterior, firmaTracto),
    idCobertura(reportesIds.posterior, firmaTracto),
    idCobertura(reportesIds.otroComponente, firmaTolva),
    idCobertura(reportesIds.legadoCoincidente, firmaTracto),
    idCobertura(reportesIds.notaEquivalente, firmaNotaEquivalente),
    idCobertura(reportesIds.notaPosterior, firmaNotaPosterior),
    idCobertura(reportesIds.notaOtroEquipo, firmaNotaOtro),
    idCobertura(reportesIds.notaDescartada, firmaNota),
    idCobertura(reportesIds.notaDescartada, firmaNotaEquivalente),
    idCobertura(reportesIds.tolvaPrimera, firmaTolvaPrimera),
    idCobertura(reportesIds.tolvaSegunda, firmaTolvaSegunda),
    idCobertura(reportesIds.tolvaPosterior, firmaTolvaSegunda),
    idCobertura(reportesIds.tolvaOtra, firmaTolvaOtra),
    idCobertura(reportesIds.tolvaDescartada, firmaTolvaPrimera),
    idCobertura(reportesIds.tolvaDescartada, firmaTolvaSegunda),
    idCobertura(reportesIds.tolvaOtraOt, firmaTolvaPrimera),
    idCobertura(reportesIds.tolvaOtraOt, firmaTolvaSegunda),
    idCobertura(reportesIds.sincronizadoTarde, firmaTracto),
    idCobertura(reportesIds.antiguoFueraVentana, firmaTracto),
    `directo-${appId}`,
    `descartado-${appId}`
  ];
  const otSegPruebaId = `ot-sec-${appId}`;
  const otLegadaCompatId = `ot-legado-${appId}`;
  const segPruebaId = `seg-sec-${appId}`;
  const reporteCandadoPruebaId = `rep-candado-${appId}`;
  let jobId = '';
  const economicoEquipo = String(Date.now()).slice(-9);
  const idEquipoPrueba = `dolly_${economicoEquipo}`;
  let uidAnonimo = '';

  t.after(async () => {
    await adminDb.collection('catalogo_equipos').doc(idEquipoPrueba).delete();
    if (uidAnonimo) {
      await adminDb.collection('alertas_nom087').doc(uidAnonimo).delete();
      await adminAuth.deleteUser(uidAnonimo);
    }
    for (const id of Object.values(reportesIds)) {
      await adminDb.collection('bitacora_reports').doc(id).delete();
      await adminDb.collection('ot_por_reporte').doc(id).delete();
    }
    for (const id of idsCobertura) {
      await adminDb.collection('falla_ot_cobertura').doc(id).delete();
    }
    await adminDb.collection('ordenes_trabajo').doc(otId).delete();
    await adminDb.collection('ordenes_trabajo').doc(otLegadaId).delete();
    await adminDb.collection('ordenes_trabajo').doc(otLegadaCoincidenteId).delete();
    await adminDb.collection('ordenes_trabajo').doc(otSegPruebaId).delete();
    await adminDb.collection('ordenes_trabajo').doc(otLegadaCompatId).delete();
    await adminDb.collection('ot_seguimiento').doc(segPruebaId).delete();
    await adminDb.collection('ot_por_reporte').doc(reporteCandadoPruebaId).delete();
    await adminDb.collection('sistema').doc('contadores').delete();
    if (jobId) await adminDb.collection('cierres_masivos_ot').doc(jobId).delete();
    await adminDb.collection('control_depuracion').doc('retroactiva').delete();
    const eventos = await adminDb.collection('ot_seguimiento').where('ot_id', '==', otId).get();
    await Promise.all(eventos.docs.map((evento) => evento.ref.delete()));
    await adminDb.collection('usuarios').doc(emailAdmin).delete();
    await adminDb.collection('usuarios').doc(emailLectura).delete();
    await adminDb.collection('usuarios').doc(emailResponsable).delete();
    await adminAuth.deleteUser(adminUser.user.uid);
    await adminAuth.deleteUser(lecturaUser.user.uid);
    await adminAuth.deleteUser(responsableUser.user.uid);
    await terminate(clientDb);
    await terminate(readerDb);
    await terminate(ownerDb);
    await deleteClientApp(clientApp);
    await deleteClientApp(readerApp);
    await deleteClientApp(ownerApp);
    await adminDb.terminate();
    await deleteAdminApp(adminApp);
  });

  await adminDb.collection('usuarios').doc(emailAdmin).set({ rol: 'admin' });
  await adminDb.collection('usuarios').doc(emailLectura).set({ rol: 'lectura' });
  await adminDb.collection('usuarios').doc(emailResponsable).set({ rol: 'admin' });
  await adminDb.collection('ordenes_trabajo').doc(otId).set({
    id: otId,
    folio_ot: 90001,
    estatus: 'NUEVA',
    payload: {
      unitId: 'TR-101',
      tolva1: 'TL-202',
      cobertura_falla_keys: [firmaOrden, firmaNota, firmaTolvaPrimera],
      fallas: [{
        componenteKey: 'tracto',
        sistema: 'MOTOR',
        itemReportado: 'Fuga de aceite'
      }]
    }
  });
  await Promise.all([
    adminDb.collection('ordenes_trabajo').doc(otLegadaId).set({
      estatus: 'TERMINADA', payload: {
        tolva1: 'TL-202',
        fallas: [{ componente: '1ra TOLVA', sistema: 'MOTOR', itemReportado: 'Fuga de aceite' }]
      }
    }),
    adminDb.collection('ordenes_trabajo').doc(otLegadaCoincidenteId).set({
      estatus: 'TERMINADA', payload: {
        unitId: 'TR-101',
        fallas: [{ componente: 'TRACTOCAMIÓN', sistema: 'MOTOR', itemReportado: 'Fuga de aceite' }]
      }
    }),
    adminDb.collection('ot_por_reporte').doc(reportesIds.anterior).set({ ot_id: otLegadaId }),
    adminDb.collection('ot_por_reporte').doc(reportesIds.legadoCoincidente).set({ ot_id: otLegadaCoincidenteId }),
    adminDb.collection('falla_ot_cobertura').doc(idCobertura(reportesIds.tolvaDescartada, firmaTolvaPrimera))
      .set({ reporte_id: reportesIds.tolvaDescartada, falla_key: firmaTolvaPrimera, estado: 'DESCARTADA', ot_id: '' }),
    adminDb.collection('falla_ot_cobertura').doc(idCobertura(reportesIds.tolvaOtraOt, firmaTolvaPrimera))
      .set({ reporte_id: reportesIds.tolvaOtraOt, falla_key: firmaTolvaPrimera, estado: 'EN_PROCESO', ot_id: otLegadaId }),
    adminDb.collection('falla_ot_cobertura').doc(idCobertura(reportesIds.notaDescartada, firmaNota))
      .set({ reporte_id: reportesIds.notaDescartada, falla_key: firmaNota, estado: 'DESCARTADA', ot_id: '' })
  ]);

  const reportesIniciales = [
    [reportesIds.anterior, construirReporte(reportesIds.anterior, antes)],
    [reportesIds.antiguoFueraVentana, construirReporte(reportesIds.antiguoFueraVentana, muyAntiguo)],
    [reportesIds.posterior, construirReporte(reportesIds.posterior, despues)],
    [reportesIds.otroComponente, construirReporte(reportesIds.otroComponente, antes, 'tolva1')],
    [reportesIds.legadoCoincidente, construirReporte(reportesIds.legadoCoincidente, antes)],
    [reportesIds.tolvaPrimera, construirTolva(reportesIds.tolvaPrimera, antes, 'tolva1')],
    [reportesIds.tolvaSegunda, construirTolva(reportesIds.tolvaSegunda, antes, 'tolva2')],
    [reportesIds.tolvaPosterior, construirTolva(reportesIds.tolvaPosterior, despues, 'tolva2')],
    [reportesIds.tolvaOtra, construirTolva(reportesIds.tolvaOtra, antes, 'tolva2', '14108')],
    [reportesIds.tolvaDescartada, construirTolva(reportesIds.tolvaDescartada, antes, 'tolva2')],
    [reportesIds.tolvaOtraOt, construirTolva(reportesIds.tolvaOtraOt, antes, 'tolva2')],
    ...[
      [reportesIds.notaEquivalente, antes, '14096', 'tolva1'],
      [reportesIds.notaDescartada, antes, '14096', 'tolva1'],
      [reportesIds.notaPosterior, despues, '14096', 'tolva2'],
      [reportesIds.notaOtroEquipo, antes, '14097', 'tolva2']
    ].map(([id, fecha, unidad, posicion]) => [id, {
      id, report_type: 'checklist', created_at: fecha,
      payload: { unitId: 'TR-101', [posicion]: unidad, observaciones: { [posicion]: 'Tira aceite el motor de arrastre' } }
    }])
  ];
  await Promise.all(reportesIniciales.map(([id, reporte]) =>
    adminDb.collection('bitacora_reports').doc(id).set(reporte)
  ));

  const ejecutar = async (body, token = tokenAdmin) => cerrarFallasHandler(new Request(
    'http://localhost/.netlify/functions/cerrar-fallas-repetidas',
    {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }
  ));

  const sinSesion = await ejecutar({ action: 'retroactive-list' }, '');
  assert.equal(sinSesion.status, 403);
  process.env.DEPURACION_MASIVA_EMAILS = emailAdmin;
  process.env.DEPURACION_INTERVALO_DIAS = '30';

  const cierreResponse = await ejecutar({ action: 'close', ot_id: otId, estatus: 'TERMINADA' });
  assert.equal(cierreResponse.status, 200);
  const cierre = await cierreResponse.json();
  assert.equal(cierre.done, true);
  assert.ok(cierre.cerrada_at);
  assert.ok(cierre.desde_at);
  assert.equal(
    Date.parse(cierre.cerrada_at) - Date.parse(cierre.desde_at),
    60 * 24 * 60 * 60 * 1000
  );
  jobId = cierre.jobId;
  assert.equal((await adminDb.collection('cierres_masivos_ot').doc(jobId).get()).get('desde_at'), cierre.desde_at);

  const otCerrada = await adminDb.collection('ordenes_trabajo').doc(otId).get();
  assert.equal(otCerrada.get('estatus'), 'TERMINADA');
  assert.equal(otCerrada.get('cerrada_at'), cierre.cerrada_at);

  const coberturaAnterior = await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.anterior, firmaTracto)).get();
  assert.equal(coberturaAnterior.get('ot_id'), otId);
  assert.equal(coberturaAnterior.get('atendido_en_bloque'), true);
  assert.equal(coberturaAnterior.get('estado'), 'ATENDIDA');
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.posterior, firmaTracto)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.antiguoFueraVentana, firmaTracto)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.otroComponente, firmaTolva)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.legadoCoincidente, firmaTracto)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.notaEquivalente, firmaNotaEquivalente)).get()).get('estado'), 'ATENDIDA');
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.notaPosterior, firmaNotaPosterior)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.notaOtroEquipo, firmaNotaOtro)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.notaDescartada, firmaNotaEquivalente)).get()).exists, false);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.notaDescartada, firmaNota)).get()).get('estado'), 'DESCARTADA');
  for (const [id, firma] of [[reportesIds.tolvaPrimera, firmaTolvaPrimera], [reportesIds.tolvaSegunda, firmaTolvaSegunda]]) {
    const cobertura = await adminDb.collection('falla_ot_cobertura').doc(idCobertura(id, firma)).get();
    assert.equal(cobertura.get('estado'), 'ATENDIDA');
    assert.equal(cobertura.get('ot_id'), otId);
  }
  for (const [id, firma] of [
    [reportesIds.tolvaPosterior, firmaTolvaSegunda], [reportesIds.tolvaOtra, firmaTolvaOtra],
    [reportesIds.tolvaDescartada, firmaTolvaSegunda], [reportesIds.tolvaOtraOt, firmaTolvaSegunda]
  ]) {
    assert.equal((await adminDb.collection('falla_ot_cobertura').doc(idCobertura(id, firma)).get()).exists, false);
  }
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.tolvaDescartada, firmaTolvaPrimera)).get()).get('estado'), 'DESCARTADA');
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.tolvaOtraOt, firmaTolvaPrimera)).get()).get('ot_id'), otLegadaId);

  const lateReport = construirReporte(reportesIds.sincronizadoTarde, antes);
  lateReport.synced_at = new Date().toISOString();
  await adminDb.collection('bitacora_reports').doc(reportesIds.sincronizadoTarde).set(lateReport);
  const listaResponse = await ejecutar({ action: 'retroactive-list' });
  assert.equal(listaResponse.status, 200);
  const lista = await listaResponse.json();
  assert.ok(lista.ordenes.some((orden) => orden.id === otId));
  const sinInicio = await ejecutar({
    action: 'retroactive-close',
    run_id: 'inexistente',
    ot_id: otId,
    cerrada_at: cierre.cerrada_at
  });
  assert.equal(sinInicio.status, 409);

  process.env.DEPURACION_MASIVA_EMAILS = 'otra-persona@example.test';
  assert.equal((await ejecutar({ action: 'retroactive-list' })).status, 403);
  assert.equal((await ejecutar({ action: 'retroactive-start' })).status, 403);
  assert.equal((await ejecutar({ action: 'firestore-page', modo: 'backup', coleccion: 'ordenes_trabajo' })).status, 403);
  assert.equal((await (await ejecutar({ action: 'privileges' })).json()).sensibles, false);
  process.env.DEPURACION_MASIVA_EMAILS = emailAdmin;
  assert.equal((await (await ejecutar({ action: 'privileges' })).json()).sensibles, true);
  assert.equal((await ejecutar({ action: 'firestore-page', modo: 'backup', coleccion: 'usuarios' })).status, 400);
  const respaldo = await (await ejecutar({ action: 'firestore-page', modo: 'backup', coleccion: 'ordenes_trabajo' })).json();
  assert.equal(respaldo.done, true);
  assert.ok(respaldo.documentos.some((json) => JSON.parse(json)._id === otId));
  const auditoria = await (await ejecutar({ action: 'firestore-page', modo: 'audit', coleccion: 'ordenes_trabajo' })).json();
  assert.ok(auditoria.stats.documentos >= 1 && auditoria.stats.bytesJson > 0);

  const inicioResponse = await ejecutar({ action: 'retroactive-start' });
  assert.equal(inicioResponse.status, 200);
  const { run_id: runId } = await inicioResponse.json();
  assert.ok(runId);
  const reanudada = await (await ejecutar({ action: 'retroactive-start' })).json();
  assert.equal(reanudada.run_id, runId);

  const retroactivoResponse = await ejecutar({
    action: 'retroactive-close',
    run_id: runId,
    ot_id: otId,
    cerrada_at: cierre.cerrada_at
  });
  assert.equal(retroactivoResponse.status, 200);
  assert.equal((await retroactivoResponse.json()).done, true);
  assert.equal((await ejecutar({ action: 'retroactive-finish', run_id: runId })).status, 200);
  const repetida = await ejecutar({ action: 'retroactive-start' });
  assert.equal(repetida.status, 429);
  assert.ok((await repetida.json()).disponible_desde);
  assert.equal((await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.sincronizadoTarde, firmaTracto)).get()).get('ot_id'), otId);
  const coberturaAntiguaRetro = await adminDb.collection('falla_ot_cobertura')
    .doc(idCobertura(reportesIds.antiguoFueraVentana, firmaTracto)).get();
  assert.equal(coberturaAntiguaRetro.get('ot_id'), otId);
  assert.equal(coberturaAntiguaRetro.get('estado'), 'ATENDIDA');

  const jobAdminSnapshot = await getDoc(doc(clientDb, 'cierres_masivos_ot', jobId));
  assert.equal(jobAdminSnapshot.exists(), true);
  const rechazadoPorReglas = (error) => error.code === 'permission-denied';
  const ahoraIso = new Date().toISOString();

  // falla_ot_cobertura: esquema estricto y delete condicionado (DESCARTADA vs EN_PROCESO)
  const directCoverage = doc(clientDb, 'falla_ot_cobertura', `directo-${appId}`);
  const ownerDirectCoverage = doc(ownerDb, 'falla_ot_cobertura', `directo-${appId}`);
  await assert.rejects(
    setDoc(directCoverage, { reporte_id: 'prueba-reglas', falla_key: firmaTracto, estado: 'EN_PROCESO', ot_id: '', updated_at: ahoraIso }),
    rechazadoPorReglas,
    'EN_PROCESO sin ot_id debe rechazarse'
  );
  await setDoc(directCoverage, {
    reporte_id: 'prueba-reglas',
    ot_id: otId,
    falla_key: firmaTracto,
    estado: 'EN_PROCESO',
    updated_at: ahoraIso
  });

  assert.equal((await getDoc(doc(readerDb, 'falla_ot_cobertura', `directo-${appId}`))).exists(), true);
  await assert.rejects(
    setDoc(doc(readerDb, 'falla_ot_cobertura', `lectura-${appId}`), {
      reporte_id: 'no-autorizado', ot_id: otId, falla_key: firmaTracto, estado: 'EN_PROCESO', updated_at: ahoraIso
    }),
    rechazadoPorReglas
  );
  await assert.rejects(
    getDoc(doc(readerDb, 'cierres_masivos_ot', jobId)),
    rechazadoPorReglas
  );
  await assert.rejects(
    deleteDoc(directCoverage),
    rechazadoPorReglas,
    'admin regular no puede borrar cobertura EN_PROCESO'
  );
  await deleteDoc(ownerDirectCoverage);

  const discardedCoverage = doc(clientDb, 'falla_ot_cobertura', `descartado-${appId}`);
  await setDoc(discardedCoverage, {
    reporte_id: 'prueba-descarte',
    ot_id: '',
    falla_key: firmaTracto,
    estado: 'DESCARTADA',
    motivo_descarte: 'Duplicada',
    updated_at: ahoraIso
  });
  await deleteDoc(discardedCoverage);
  assert.equal((await getDoc(discardedCoverage)).exists(), false);

  // OTs, seguimiento (append-only) y candado por reporte
  const refOtSec = doc(clientDb, 'ordenes_trabajo', otSegPruebaId);
  const refOtSecOwner = doc(ownerDb, 'ordenes_trabajo', otSegPruebaId);
  const refSegSec = doc(clientDb, 'ot_seguimiento', segPruebaId);
  const refSegSecOwner = doc(ownerDb, 'ot_seguimiento', segPruebaId);
  const refCandadoSec = doc(clientDb, 'ot_por_reporte', reporteCandadoPruebaId);
  const refCandadoSecOwner = doc(ownerDb, 'ot_por_reporte', reporteCandadoPruebaId);

  await assert.rejects(
    setDoc(refOtSec, { id: otSegPruebaId, folio_ot: 90002, estatus: 'INVALIDO', fecha_apertura: ahoraIso, updated_at: ahoraIso }),
    rechazadoPorReglas
  );
  await setDoc(refOtSec, {
    id: otSegPruebaId,
    folio_ot: 90002,
    estatus: 'NUEVA',
    unidad: '14120',
    fecha_apertura: ahoraIso,
    updated_at: ahoraIso
  });
  await updateDoc(refOtSec, { estatus: 'EN PROCESO', updated_at: ahoraIso });
  await assert.rejects(
    updateDoc(refOtSec, { folio_ot: 90099, updated_at: ahoraIso }),
    rechazadoPorReglas,
    'folio_ot debe ser inmutable'
  );
  await assert.rejects(deleteDoc(refOtSec), rechazadoPorReglas, 'solo el superadmin elimina OTs');

  await setDoc(refSegSec, {
    id: segPruebaId,
    ot_id: otSegPruebaId,
    accion: 'CREACIÓN',
    usuario: emailAdmin,
    comentario: 'Alta de prueba',
    fecha: ahoraIso
  });
  await assert.rejects(
    updateDoc(refSegSec, { comentario: 'Alterado' }),
    rechazadoPorReglas,
    'ot_seguimiento es append-only'
  );
  await assert.rejects(deleteDoc(refSegSec), rechazadoPorReglas, 'admin regular no borra seguimiento');

  await setDoc(refCandadoSec, { ot_id: otSegPruebaId, folio_ot: 90002, fecha: ahoraIso });
  await assert.rejects(deleteDoc(refCandadoSec), rechazadoPorReglas, 'admin regular no borra ot_por_reporte');

  await deleteDoc(refSegSecOwner);
  await deleteDoc(refCandadoSecOwner);
  await deleteDoc(refOtSecOwner);

  // OT legada con campo histórico extra: admin puede actualizar estatus y cerrarla sin romper por llaves antiguas
  await adminDb.collection('ordenes_trabajo').doc(otLegadaCompatId).set({
    id: otLegadaCompatId,
    folio_ot: 88001,
    estatus: 'NUEVA',
    unidad: '14105',
    sistema: null,
    campo_legado_v1: 'ok',
    fecha_apertura: '2025-06-01T10:00:00.000Z',
    updated_at: '2025-06-01T10:00:00.000Z'
  });
  const refOtLegadaCompat = doc(clientDb, 'ordenes_trabajo', otLegadaCompatId);
  await updateDoc(refOtLegadaCompat, {
    estatus: 'EN PROCESO',
    comentarios_ejecutor: 'Revisión iniciada',
    updated_at: ahoraIso
  });
  await updateDoc(refOtLegadaCompat, {
    estatus: 'CERRADA',
    fecha_realizacion: '2026-12-13',
    updated_at: ahoraIso
  });
  const snapOtLegadaCompat = await getDoc(refOtLegadaCompat);
  assert.equal(snapOtLegadaCompat.get('estatus'), 'CERRADA');
  assert.equal(snapOtLegadaCompat.get('campo_legado_v1'), 'ok');
  await assert.rejects(
    updateDoc(refOtLegadaCompat, { campo_prohibido: 1, updated_at: ahoraIso }),
    rechazadoPorReglas
  );
  await assert.rejects(
    updateDoc(refOtLegadaCompat, { campo_legado_v1: 'alterado', updated_at: ahoraIso }),
    rechazadoPorReglas
  );
  await assert.rejects(
    updateDoc(refOtLegadaCompat, { folio_ot: 99999, updated_at: ahoraIso }),
    rechazadoPorReglas
  );

  // sistema/contadores: esquema permitido y monotonicidad para admin
  const refContadores = doc(clientDb, 'sistema', 'contadores');
  await assert.rejects(
    setDoc(refContadores, { campo_desconocido: 1 }, { merge: true }),
    rechazadoPorReglas
  );
  await setDoc(refContadores, { folio_ot_actual: 200 }, { merge: true });
  await assert.rejects(
    setDoc(refContadores, { folio_ot_actual: 199 }, { merge: true }),
    rechazadoPorReglas,
    'el contador OT no puede decrementar'
  );
  await setDoc(refContadores, { folio_ot_actual: 201 }, { merge: true });

  const equipoValido = {
    id: idEquipoPrueba,
    economico: economicoEquipo,
    display: `T${economicoEquipo}`,
    tipo: 'dolly',
    estado: 'activo'
  };
  const referenciaEquipo = (db, id = idEquipoPrueba) => doc(db, 'catalogo_equipos', id);

  await assert.rejects(
    setDoc(referenciaEquipo(clientDb), equipoValido),
    rechazadoPorReglas,
    'un admin que no es el responsable no modifica el catálogo'
  );
  await setDoc(referenciaEquipo(ownerDb), equipoValido);
  await assert.rejects(
    setDoc(referenciaEquipo(ownerDb, `dolly_${economicoEquipo}9`), equipoValido),
    rechazadoPorReglas,
    'el id debe coincidir con tipo y económico'
  );
  await assert.rejects(
    setDoc(referenciaEquipo(ownerDb, 'dolly_AB'), { ...equipoValido, id: 'dolly_AB', economico: 'AB' }),
    rechazadoPorReglas,
    'el económico debe ser numérico'
  );
  await assert.rejects(
    setDoc(referenciaEquipo(ownerDb), { ...equipoValido, estado: 'perdido' }),
    rechazadoPorReglas,
    'el estado debe ser uno de los definidos'
  );
  await assert.rejects(
    setDoc(referenciaEquipo(ownerDb), { ...equipoValido, campo_extra: true }),
    rechazadoPorReglas,
    'no se admiten campos fuera del esquema'
  );
  await setDoc(referenciaEquipo(ownerDb), { ...equipoValido, estado: 'taller' });
  assert.equal((await getDoc(referenciaEquipo(ownerDb))).get('estado'), 'taller');
  await assert.rejects(deleteDoc(referenciaEquipo(ownerDb)), rechazadoPorReglas, 'el catálogo nunca se borra');

  assert.equal((await getDoc(referenciaEquipo(readerDb))).exists(), true);
  await assert.rejects(
    setDoc(referenciaEquipo(readerDb), { ...equipoValido, estado: 'activo' }),
    rechazadoPorReglas,
    'un usuario de solo lectura no modifica el catálogo'
  );

  const operador = await signInAnonymously(readerAuth);
  uidAnonimo = operador.user.uid;
  assert.equal((await getDoc(referenciaEquipo(readerDb))).get('tipo'), 'dolly');
  await assert.rejects(
    setDoc(referenciaEquipo(readerDb), { ...equipoValido, estado: 'activo' }),
    rechazadoPorReglas,
    'un operador anónimo lee pero no modifica el catálogo'
  );

  const alertaPush = {
    owner_uid: uidAnonimo,
    unit_id: 'TR-101',
    driver_name: 'Operador de prueba',
    subscription: { endpoint: 'https://push.example.test/abc', keys: { p256dh: 'p', auth: 'a' } },
    fire_at_270: Date.now() + 60000,
    fire_at_300: Date.now() + 1860000,
    sent_270: false,
    sent_300: false,
    updated_at: Date.now()
  };
  const referenciaAlerta = (db, id = uidAnonimo) => doc(db, 'alertas_nom087', id);
  await setDoc(referenciaAlerta(readerDb), alertaPush);
  assert.equal((await getDoc(referenciaAlerta(readerDb))).get('unit_id'), 'TR-101');
  await assert.rejects(
    setDoc(referenciaAlerta(readerDb, `otro-${appId}`), alertaPush),
    rechazadoPorReglas,
    'el operador solo escribe su propio documento de alerta'
  );
  await assert.rejects(
    setDoc(referenciaAlerta(readerDb), { ...alertaPush, sent_270: true }),
    rechazadoPorReglas,
    'solo el servidor marca los avisos como enviados'
  );
  await assert.rejects(
    setDoc(referenciaAlerta(readerDb), {
      ...alertaPush,
      subscription: { ...alertaPush.subscription, endpoint: 'http://inseguro.example.test' }
    }),
    rechazadoPorReglas,
    'el endpoint push debe ser https'
  );
  await assert.rejects(
    getDoc(referenciaAlerta(clientDb)),
    rechazadoPorReglas,
    'ni un administrador lee suscripciones push'
  );
  await deleteDoc(referenciaAlerta(readerDb));
  assert.equal((await getDoc(referenciaAlerta(readerDb))).exists(), false);
});

test('reglas de operadores/{userId} permiten captura del operador, listado exclusivo a frank y actualización tras edición de admin', async (t) => {
  const licAdminApp = initializeAdminApp({
    credential: cert({
      project_id: proyecto,
      client_email: `lic-admin-${appId}@${proyecto}.iam.gserviceaccount.com`,
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
    }),
    projectId: proyecto
  }, `lic-admin-app-${appId}`);
  const licAdminAuth = getAdminAuth(licAdminApp);
  const licAdminDb = getAdminFirestore(licAdminApp);

  const apps = ['op1', 'op2', 'otherAdmin', 'frank'].map((suffix) =>
    initializeClientApp({ apiKey: 'demo-api-key', projectId: proyecto }, `lic-${suffix}-${appId}`));
  const clients = apps.map((app) => {
    const auth = getAuth(app);
    connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
    const db = getFirestore(app);
    connectFirestoreEmulator(db, firestoreAddress.hostname, firestoreAddress.port);
    return { auth, db };
  });
  const emails = [
    `221417-${appId}@apptolva.com`,
    `221418-${appId}@apptolva.com`,
    `lic-admin-${appId}@example.test`,
    'frank@apptolva.com'
  ];
  const users = [];
  t.after(async () => {
    for (const user of users) {
      await licAdminDb.collection('operadores').doc(user.uid).delete();
      await licAdminAuth.deleteUser(user.uid);
    }
    for (const email of emails) await licAdminDb.collection('usuarios').doc(email).delete();
    for (const client of clients) await terminate(client.db);
    for (const app of apps) await deleteClientApp(app);
    await licAdminDb.terminate();
    await deleteAdminApp(licAdminApp);
  });

  for (let i = 0; i < 4; i++) {
    const { user } = await createUserWithEmailAndPassword(clients[i].auth, emails[i], 'Emulator123!');
    users.push(user);
    await licAdminDb.collection('usuarios').doc(emails[i]).set({
      rol: i < 2 ? 'operador' : 'admin',
      uid: user.uid,
      activo: true,
      estatus: 'activo',
      ...(i < 2 ? { numero_empleado: i === 0 ? '221417' : '221418', nombre: `OPERADOR ${i + 1}` } : { nombre: 'ADMIN' })
    });
  }

  const [op1, op2, otherAdmin, frank] = clients;
  const uid1 = users[0].uid;
  const uid2 = users[1].uid;

  // 1. Operador crea su propio documento solo con licencia, vigenciaLicencia y updatedAt
  await setDoc(doc(op1.db, 'operadores', uid1), {
    licencia: 'LIC-001',
    vigenciaLicencia: '2028-05-20',
    updatedAt: serverTimestamp()
  });
  assert.equal((await getDoc(doc(op1.db, 'operadores', uid1))).get('licencia'), 'LIC-001');

  // 2. Operador NO puede escribir campos sensibles ni leer/listar documentos ajenos
  await assert.rejects(
    setDoc(doc(op1.db, 'operadores', uid1), { rol: 'admin', licencia: 'LIC-001' }, { merge: true }),
    { code: 'permission-denied' }
  );
  await assert.rejects(
    setDoc(doc(op1.db, 'operadores', uid1), { nombre: 'HACKEADO' }, { merge: true }),
    { code: 'permission-denied' }
  );
  await assert.rejects(
    setDoc(doc(op1.db, 'operadores', uid1), { vigenciaLicencia: '31/12/2028' }, { merge: true }),
    { code: 'permission-denied' }
  );
  await assert.rejects(getDoc(doc(op2.db, 'operadores', uid1)), { code: 'permission-denied' });
  await assert.rejects(getDocs(collection(op1.db, 'operadores')), { code: 'permission-denied' });

  // 3. Otro admin (no frank@apptolva.com) NO puede listar usuarios ni leer/escribir operadores
  await assert.rejects(getDocs(collection(otherAdmin.db, 'usuarios')), { code: 'permission-denied' });
  await assert.rejects(getDocs(collection(otherAdmin.db, 'operadores')), { code: 'permission-denied' });
  await assert.rejects(getDoc(doc(otherAdmin.db, 'operadores', uid1)), { code: 'permission-denied' });
  await assert.rejects(
    setDoc(doc(otherAdmin.db, 'operadores', uid2), { licencia: 'X', vigenciaLicencia: '2027-01-01' }),
    { code: 'permission-denied' }
  );

  // 4. frank@apptolva.com puede listar usuarios y operadores, y editar/crear documento con nombre y numeroEmpleado
  assert.ok((await getDocs(collection(frank.db, 'usuarios'))).size >= 2);
  await setDoc(doc(frank.db, 'operadores', uid2), {
    uid: uid2,
    numeroEmpleado: '221418',
    nombre: 'OPERADOR 2',
    licencia: 'LIC-ADMIN-22',
    vigenciaLicencia: '2024-01-01', // vencida
    updatedAt: serverTimestamp()
  }, { merge: true });
  assert.ok((await getDocs(collection(frank.db, 'operadores'))).size >= 2);

  // 5. Ajuste obligatorio 1: después de que el admin guardó nombre, numeroEmpleado y updatedAt,
  // el operador actualiza su vigencia vencida sin recibir PERMISSION_DENIED, pero sigue sin poder alterar nombre.
  await setDoc(doc(op2.db, 'operadores', uid2), {
    vigenciaLicencia: '2029-12-31',
    updatedAt: serverTimestamp()
  }, { merge: true });
  const actualizado = await getDoc(doc(op2.db, 'operadores', uid2));
  assert.equal(actualizado.get('vigenciaLicencia'), '2029-12-31');
  assert.equal(actualizado.get('nombre'), 'OPERADOR 2');
  assert.equal(actualizado.get('licencia'), 'LIC-ADMIN-22');

  await assert.rejects(
    setDoc(doc(op2.db, 'operadores', uid2), { nombre: 'OTRO NOMBRE', vigenciaLicencia: '2030-01-01' }, { merge: true }),
    { code: 'permission-denied' }
  );

  // 6. Cuenta nominal con rol 'lectura' (omar_master@apptolva.com) y campo admin-only requiereLicencia
  const omarApp = initializeClientApp({ apiKey: 'demo-api-key', projectId: proyecto }, `lic-omar-${appId}`);
  const omarAuth = getAuth(omarApp);
  connectAuthEmulator(omarAuth, `http://${authEmulatorHost}`, { disableWarnings: true });
  const omarDb = getFirestore(omarApp);
  connectFirestoreEmulator(omarDb, firestoreAddress.hostname, firestoreAddress.port);
  const omarEmail = 'omar_master@apptolva.com';
  let omarUid = '';
  try {
    const { user: omarUser } = await createUserWithEmailAndPassword(omarAuth, omarEmail, 'Emulator123!');
    omarUid = omarUser.uid;
    await licAdminDb.collection('usuarios').doc(omarEmail).set({
      rol: 'lectura',
      rol_evaluaciones: 'evaluador',
      uid: omarUid,
      numero_empleado: '221948',
      nombre: 'MORALES REYES OMAR IGNACIO',
      activo: true,
      estatus: 'activo'
    });

    // Omar crea su propio registro de licencia en operadores/{omarUid}
    await setDoc(doc(omarDb, 'operadores', omarUid), {
      licencia: 'LIC-OMAR-221948',
      vigenciaLicencia: '2024-02-01',
      updatedAt: serverTimestamp()
    }, { merge: true });
    assert.equal((await getDoc(doc(omarDb, 'operadores', omarUid))).get('licencia'), 'LIC-OMAR-221948');

    // Omar NO puede leer otro documento ni escribir requiereLicencia
    await assert.rejects(getDoc(doc(omarDb, 'operadores', uid1)), { code: 'permission-denied' });
    await assert.rejects(
      setDoc(doc(omarDb, 'operadores', omarUid), { requiereLicencia: true }, { merge: true }),
      { code: 'permission-denied' }
    );

    // frank@apptolva.com sí puede activar requiereLicencia (boolean) y rechaza tipo no booleano
    await setDoc(doc(frank.db, 'operadores', omarUid), {
      uid: omarUid,
      numeroEmpleado: '221948',
      nombre: 'MORALES REYES OMAR IGNACIO',
      requiereLicencia: true,
      updatedAt: serverTimestamp()
    }, { merge: true });
    assert.equal((await getDoc(doc(frank.db, 'operadores', omarUid))).get('requiereLicencia'), true);
    await assert.rejects(
      setDoc(doc(frank.db, 'operadores', omarUid), { requiereLicencia: 'si' }, { merge: true }),
      { code: 'permission-denied' }
    );

    // Tras edición de admin con requiereLicencia, Omar puede renovar su vigencia vencida
    await setDoc(doc(omarDb, 'operadores', omarUid), {
      vigenciaLicencia: '2030-05-01',
      updatedAt: serverTimestamp()
    }, { merge: true });
    assert.equal((await getDoc(doc(omarDb, 'operadores', omarUid))).get('vigenciaLicencia'), '2030-05-01');
  } finally {
    if (omarUid) {
      await licAdminDb.collection('operadores').doc(omarUid).delete().catch(() => {});
      await licAdminAuth.deleteUser(omarUid).catch(() => {});
    }
    await licAdminDb.collection('usuarios').doc(omarEmail).delete().catch(() => {});
    await terminate(omarDb);
    await deleteClientApp(omarApp);
  }
});