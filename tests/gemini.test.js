import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  crearHandlerGemini,
  DEFAULT_MODEL,
  parsearRespuestaNormalizacion,
  preservaNumerosEconomicos,
  resolverModelo,
  resolverSistemaOficial
} from '../netlify/functions/gemini.js';

function crearContexto({
  identidad = { uid: 'uid-op-1', email: '221417@apptolva.com', firebase: { sign_in_provider: 'password' } },
  verifyError = null,
  perfil = { rol: 'operador', uid: 'uid-op-1', activo: true, estatus: 'activo' },
  env = { GEMINI_API_KEY: 'clave-prueba' },
  fetchStatus = 200,
  fetchBody = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Respuesta técnica' }] } }] })
} = {}) {
  const fetchCalls = [];
  const verifyCalls = [];
  const handler = crearHandlerGemini({
    obtenerServicios: () => ({
      auth: {
        verifyIdToken: async (token, checkRevoked) => {
          verifyCalls.push({ token, checkRevoked });
          if (verifyError) throw verifyError;
          return identidad;
        }
      },
      db: {
        collection: (col) => ({
          doc: (id) => ({
            get: async () => ({
              exists: Boolean(perfil) && col === 'usuarios' && id === String(identidad?.email || '').toLowerCase(),
              data: () => perfil
            })
          })
        })
      }
    }),
    fetchImpl: async (url, options) => {
      fetchCalls.push({ url, options });
      return new Response(fetchBody, { status: fetchStatus, headers: { 'Content-Type': 'application/json' } });
    },
    getEnv: () => env
  });
  return { handler, fetchCalls, verifyCalls };
}

function peticion(body = { mensaje: 'Presión de aceite DD16' }, { method = 'POST', token = 'token-valido' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request('https://apptolva.test/.netlify/functions/gemini', {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined
  });
}

test('gemini rechaza métodos distintos a POST con 405', async () => {
  const { handler, fetchCalls } = crearContexto();
  const res = await handler(peticion(null, { method: 'GET' }));
  assert.equal(res.status, 405);
  assert.equal(fetchCalls.length, 0);
});

test('gemini devuelve 401 sin token o con token inválido/revocado sin consultar la IA', async () => {
  const sinToken = crearContexto();
  const r1 = await sinToken.handler(peticion({ mensaje: 'hola' }, { token: '' }));
  assert.equal(r1.status, 401);
  assert.equal(sinToken.fetchCalls.length, 0);

  const errRevocado = Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' });
  const revocado = crearContexto({ verifyError: errRevocado });
  const r2 = await revocado.handler(peticion({ mensaje: 'hola' }, { token: 'token-revocado' }));
  assert.equal(r2.status, 401);
  assert.equal(revocado.verifyCalls[0].checkRevoked, true);
  assert.equal(revocado.fetchCalls.length, 0);
});

test('gemini devuelve 403 para usuarios anónimos, sin rol o dados de baja', async () => {
  const anonimo = crearContexto({
    identidad: { uid: 'anon-1', firebase: { sign_in_provider: 'anonymous' } }
  });
  assert.equal((await anonimo.handler(peticion())).status, 403);
  assert.equal(anonimo.fetchCalls.length, 0);

  const inactivo = crearContexto({
    perfil: { rol: 'operador', uid: 'uid-op-1', activo: false, estatus: 'activo' }
  });
  assert.equal((await inactivo.handler(peticion())).status, 403);

  const baja = crearContexto({
    perfil: { rol: 'operador', uid: 'uid-op-1', activo: true, estatus: 'baja' }
  });
  assert.equal((await baja.handler(peticion())).status, 403);

  const uidDistinto = crearContexto({
    perfil: { rol: 'operador', uid: 'otro-uid', activo: true, estatus: 'activo' }
  });
  assert.equal((await uidDistinto.handler(peticion())).status, 403);

  const sinPerfil = crearContexto({ perfil: null });
  assert.equal((await sinPerfil.handler(peticion())).status, 403);
});

test('gemini valida el identificador de modelo y responde 200 a usuarios activos autorizados', async () => {
  assert.equal(resolverModelo({}), DEFAULT_MODEL);
  assert.equal(resolverModelo({ GEMINI_MODEL: 'gemini-2.5-flash' }), 'gemini-2.5-flash');
  assert.equal(resolverModelo({ GEMINI_MODEL: '../otro/modelo' }), null);
  assert.equal(resolverModelo({ GEMINI_MODEL: 'gpt-4o' }), null);

  const modeloInvalido = crearContexto({
    env: { GEMINI_API_KEY: 'clave-prueba', GEMINI_MODEL: '../inyeccion' }
  });
  const rInvalido = await modeloInvalido.handler(peticion());
  assert.equal(rInvalido.status, 500);
  assert.equal(modeloInvalido.fetchCalls.length, 0);

  const ok = crearContexto();
  const res = await ok.handler(peticion({ mensaje: 'Cople degollado en descarga' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(ok.fetchCalls.length, 1);
  assert.match(ok.fetchCalls[0].url, new RegExp(`/models/${DEFAULT_MODEL}:generateContent$`));
  assert.equal(ok.fetchCalls[0].options.headers['x-goog-api-key'], 'clave-prueba');
  const data = await res.json();
  assert.equal(data.candidates[0].content.parts[0].text, 'Respuesta técnica');
});

test('index.html envía Authorization Bearer en sendAI y employee_number en checklists', () => {
  const indexHtml = readFileSync(new URL('../apptolva_bitacora/index.html', import.meta.url), 'utf8');
  const sendAi = indexHtml.slice(indexHtml.indexOf('async function sendAI()'), indexHtml.indexOf('function formatText('));
  assert.match(sendAi, /obtenerTokenAuth/);
  assert.match(sendAi, /'Authorization': `Bearer \$\{token\}`/);

  const guardarChecklist = indexHtml.slice(
    indexHtml.indexOf('window.guardarReporteEnFirestore = async function'),
    indexHtml.indexOf('async function escribirReporte(')
  );
  assert.match(guardarChecklist, /employee_number:\s*reportePayload\.employeeNumber\s*\|\|\s*""/);
});

test('normalizar_observaciones requiere rol admin y devuelve JSON estructurado válido', async () => {
  const noAdmin = crearContexto({
    perfil: { rol: 'operador', uid: 'uid-op-1', activo: true, estatus: 'activo' }
  });
  const resOp = await noAdmin.handler(peticion({
    action: 'normalizar_observaciones',
    observaciones: ['no sirbe clhutc']
  }));
  assert.equal(resOp.status, 403);
  assert.equal(noAdmin.fetchCalls.length, 0);

  const respuestaIa = {
    resultados: [
      {
        indice: 0,
        texto_normalizado: 'Falla en clutch de unidad 14132',
        sistema_sugerido: 'MOTOR'
      },
      {
        indice: 1,
        texto_normalizado: 'Parabrisas estrellado',
        sistema_sugerido: 'carroceria'
      },
      {
        indice: 2,
        texto_normalizado: 'Alarma de reversa no funciona en tolva 14096',
        sistema_sugerido: 'electrico'
      }
    ]
  };
  const adminCtx = crearContexto({
    identidad: { uid: 'uid-admin', email: 'frank@apptolva.com', firebase: { sign_in_provider: 'password' } },
    perfil: { rol: 'admin', uid: 'uid-admin', activo: true, estatus: 'activo' },
    fetchBody: JSON.stringify({
      candidates: [{
        content: {
          parts: [{ text: '```json\n' + JSON.stringify(respuestaIa) + '\n```' }]
        }
      }]
    })
  });

  const res = await adminCtx.handler(peticion({
    action: 'normalizar_observaciones',
    observaciones: [
      { id: '0:0:0', componente: 'TRACTOCAMIÓN', sistema: 'GENERAL / REVISIÓN TALLER', texto: 'falla el clhutc unidad 14132' },
      { id: '0:1:0', componente: 'TRACTOCAMIÓN', sistema: 'CARROCERÍA', texto: 'parabriza estrellado' },
      { id: '0:2:0', componente: '1ra TOLVA', sistema: 'ELÉCTRICO', texto: 'reversero no jala en tolba 14096' }
    ]
  }));

  assert.equal(res.status, 200);
  assert.equal(adminCtx.fetchCalls.length, 1);
  const bodyEnviado = JSON.parse(adminCtx.fetchCalls[0].options.body);
  assert.equal(bodyEnviado.generationConfig.responseMimeType, 'application/json');

  const data = await res.json();
  assert.equal(data.fallback, false);
  assert.equal(data.resultados.length, 3);
  assert.deepEqual(data.resultados[0], {
    indice: 0,
    id: '0:0:0',
    texto_original: 'falla el clhutc unidad 14132',
    texto_normalizado: 'Falla en clutch de unidad 14132',
    sistema_sugerido: 'MOTOR',
    fallback: false
  });
  assert.equal(data.resultados[1].sistema_sugerido, 'CARROCERÍA');
  assert.equal(data.resultados[2].texto_normalizado, 'Alarma de reversa no funciona en tolva 14096');
  assert.equal(data.resultados[2].sistema_sugerido, 'ELÉCTRICO');
  assert.equal(resolverSistemaOficial('hidraulico'), 'SISTEMA HIDRÁULICO');
  assert.equal(resolverSistemaOficial('sistema inventado', 'FRENOS'), 'FRENOS');
});

test('normalizar_observaciones preserva números económicos y rechaza alteraciones', async () => {
  assert.equal(preservaNumerosEconomicos('clhutc de 14132 y 14096', 'Clutch de 14132 y 14096'), true);
  assert.equal(preservaNumerosEconomicos('clhutc de 14132', 'Clutch de 14133'), false);
  assert.equal(preservaNumerosEconomicos('parabriza roto', 'Parabrisas roto en 14120'), false);

  const respuestaAlterada = {
    resultados: [
      { indice: 0, texto_normalizado: 'Clutch dañado en unidad 14199', sistema_sugerido: 'MOTOR' },
      { indice: 1, texto_normalizado: 'Fuga hidráulica en manguera', sistema_sugerido: 'SISTEMA HIDRÁULICO' },
      { indice: 2, texto_normalizado: 'Fuga hidráulica en tolva 14096', sistema_sugerido: 'SISTEMA HIDRÁULICO' }
    ]
  };
  const ctx = crearContexto({
    identidad: { uid: 'uid-admin', email: 'frank@apptolva.com', firebase: { sign_in_provider: 'password' } },
    perfil: { rol: 'admin', uid: 'uid-admin', activo: true, estatus: 'activo' },
    fetchBody: JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(respuestaAlterada) }] } }]
    })
  });

  const res = await ctx.handler(peticion({
    action: 'normalizar_observaciones',
    observaciones: [
      { id: 'a', sistema: 'GENERAL / REVISIÓN TALLER', texto: 'clhutc dañado unidad 14132' },
      { id: 'b', sistema: 'SISTEMA HIDRÁULICO', texto: 'fuga hidraulica tolba 14097' },
      { id: 'c', sistema: 'GENERAL / REVISIÓN TALLER', texto: 'fuga hidraulica en tolba 14096' }
    ]
  }));

  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.fallback, true);
  assert.equal(data.resultados[0].texto_normalizado, 'clhutc dañado unidad 14132');
  assert.equal(data.resultados[0].fallback, true);
  assert.equal(data.resultados[1].texto_normalizado, 'fuga hidraulica tolba 14097');
  assert.equal(data.resultados[1].fallback, true);
  assert.equal(data.resultados[2].texto_normalizado, 'Fuga hidráulica en tolva 14096');
  assert.equal(data.resultados[2].fallback, false);
});

test('normalizar_observaciones aplica fallback seguro ante JSON malformado, error upstream o falla de red', async () => {
  const entradas = [
    { indice: 0, id: 'x', sistema: 'FRENOS', texto: 'rotochamber con fuga en 14107' }
  ];
  const malformado = parsearRespuestaNormalizacion('no es json {', entradas);
  assert.equal(malformado.fallback, true);
  assert.equal(malformado.resultados[0].texto_normalizado, 'rotochamber con fuga en 14107');
  assert.equal(malformado.resultados[0].sistema_sugerido, 'FRENOS');

  const upstreamError = crearContexto({
    identidad: { uid: 'uid-admin', email: 'frank@apptolva.com', firebase: { sign_in_provider: 'password' } },
    perfil: { rol: 'admin', uid: 'uid-admin', activo: true, estatus: 'activo' },
    fetchStatus: 503,
    fetchBody: 'Service Unavailable'
  });
  const r502 = await upstreamError.handler(peticion({
    action: 'normalizar_observaciones',
    observaciones: ['reversero roto 14096']
  }));
  assert.equal(r502.status, 502);
  const d502 = await r502.json();
  assert.equal(d502.fallback, true);
  assert.equal(d502.resultados[0].texto_normalizado, 'reversero roto 14096');

  // Verifica helper de admin.html ante fallo de red (offline)
  const adminHtml = readFileSync(new URL('../apptolva_bitacora/admin.html', import.meta.url), 'utf8');
  assert.match(adminHtml, /id="btn-normalizar-ia"/);
  assert.match(adminHtml, /'btn-normalizar-ia'/);
  const inicioFn = adminHtml.indexOf('    function aplicarFallbackObservaciones(');
  const finFn = adminHtml.indexOf('    async function normalizarObservacionesVisibles(');
  assert.ok(inicioFn >= 0 && finFn > inicioFn);
  const helperCliente = vm.runInNewContext(
    `${adminHtml.slice(inicioFn, finFn)}; ({ solicitarNormalizacionObservaciones })`,
    { state: {}, fetch: async () => { throw new Error('offline'); } }
  );
  const fallbackCliente = await helperCliente.solicitarNormalizacionObservaciones(
    [{ id: '0:0:0', sistema: 'MOTOR', texto: 'clhutc 14132' }],
    {
      user: { getIdToken: async () => 'token-admin' },
      fetchImpl: async () => { throw new Error('Failed to fetch'); }
    }
  );
  assert.equal(fallbackCliente.fallback, true);
  assert.equal(fallbackCliente.resultados[0].texto_normalizado, 'clhutc 14132');
});
