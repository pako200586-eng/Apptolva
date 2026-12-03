export const GUIA_OPERADOR_MASTER = Object.freeze([
  Object.freeze({
    id: 'fase_1',
    fase: 'Fase 1',
    titulo: 'Preparación y encuadre con el operador',
    icono: '🤝',
    acento: 'orange',
    resumen: 'Genera confianza, explica el objetivo formativo y valida unidad y configuración antes de arrancar.',
    puntos: Object.freeze([
      'Preséntate con el operador y explica que la evaluación es formativa y orientada a prevenir incidentes, no punitiva.',
      'Confirma la configuración real de la unidad (Full o Sencillo) y verifica los números económicos de Tracto, Tolva 1 y Tolva 2.',
      'Revisa en conjunto documentación vigente, estado general de la unidad y que el operador conozca la ruta y granja destino.',
      'Aclara que durante la maniobra no interferirás salvo ante una condición insegura o riesgo inminente.'
    ])
  }),
  Object.freeze({
    id: 'fase_2',
    fase: 'Fase 2',
    titulo: 'Observación en ruta / maniobra',
    icono: '🛣️',
    acento: 'blue',
    resumen: 'Evalúa conducción defensiva, hábitos de anticipación y cumplimiento de NOM-087 en operación real.',
    puntos: Object.freeze([
      'Observa manejo defensivo: distancia de seguimiento acorde al peso, anticipación en frenado y control de pendientes.',
      'Verifica espejeo constante (cada 5–8 segundos), uso oportuno de direccionales y control de puntos ciegos en giros y patios.',
      'Confirma respeto estricto a límites de velocidad, señalización vial y maniobras suaves sin sobre-revolucionar el motor.',
      'Valida cumplimiento de pausas y límites de conducción conforme a la NOM-087-SCT-2-2017 y registro en bitácora.'
    ])
  }),
  Object.freeze({
    id: 'fase_3',
    fase: 'Fase 3',
    titulo: 'Protocolo seguro en granja',
    icono: '🌾',
    acento: 'amber',
    resumen: 'Prioriza integridad física: operación 100% a nivel de piso, entorno despejado y control mecánico.',
    puntos: Object.freeze([
      'Verifica prohibición estricta de subir a la tolva: toda la maniobra (incluyendo cierre y verificación de vaciado) debe realizarse 100% a nivel de piso.',
      'Confirma área despejada sin personal cerca del radio de descarga, terreno firme/nivelado y despeje total de cables aéreos o líneas de alta tensión antes de levantar pluma/bazuka.',
      'Valida aplicación de freno de estacionamiento en tractor y remolques antes de operar y confirmación del silo correcto con el encargado para evitar mezclas.',
      'Supervisa conexión suave de PTO, presión hidráulica de trabajo (PSI), registro de hora inicio/fin, vaciado por caída de presión y barrido final limpio.'
    ])
  }),
  Object.freeze({
    id: 'fase_4',
    fase: 'Fase 4',
    titulo: 'Cierre y retroalimentación efectiva',
    icono: '📋',
    acento: 'green',
    resumen: 'Comunica resultados con respeto, estructura clara y acuerdos medibles de seguimiento.',
    puntos: Object.freeze([
      'Inicia siempre reconociendo los aciertos y buenas prácticas observadas durante la ruta o descarga.',
      'Expón las áreas de mejora con hechos concretos y objetivos (qué ocurrió, por qué representa riesgo y cuál es la práctica correcta).',
      'Si el resultado es NO APTO, NO APTO (FALLA CRÍTICA) o la calificación es menor al 85%, acuerda y registra una Fecha compromiso de re-evaluación.',
      'Recaba ambas firmas digitales (Op. Máster y Operador evaluado) en señal de enterado y conformidad antes de emitir el PDF.'
    ])
  }),
  Object.freeze({
    id: 'fase_5',
    fase: 'Fase 5',
    titulo: 'Criterios de Falla Crítica (Eliminatorios)',
    icono: '🚨',
    acento: 'red',
    resumen: 'Si cualquiera de estos 5 criterios se responde NO, el dictamen queda automáticamente como NO APTO (FALLA CRÍTICA) aunque el puntaje sea >= 80%.',
    puntos: Object.freeze([
      'S1_1 — No confirmar con el encargado el silo correcto (riesgo directo de mezcla de alimento).',
      'S1_6 — No aplicar freno de estacionamiento (tractor y remolques) antes de operar.',
      'S1_7 — No verificar despeje de cables aéreos / alta tensión antes de levantar pluma o bazuka.',
      'S4_2 — No desconectar la Toma de Fuerza (PTO) ni bajar RPM antes de apagar o retirarse.',
      'S4_3 — No asegurar el tubo/bazuka en su base con candado o seguro antes de salir de granja.'
    ])
  })
]);

const ACENTOS = Object.freeze({
  orange: { border: '#ea580c', bg: '#fff7ed', badgeBg: '#ea580c', title: '#9a3412' },
  blue: { border: '#2563eb', bg: '#eff6ff', badgeBg: '#2563eb', title: '#1e3a8a' },
  amber: { border: '#d97706', bg: '#fffbeb', badgeBg: '#d97706', title: '#92400e' },
  green: { border: '#16a34a', bg: '#f0fdf4', badgeBg: '#16a34a', title: '#166534' },
  red: { border: '#dc2626', bg: '#fef2f2', badgeBg: '#b91c1c', title: '#991b1b' }
});

function escapar(valor) {
  return String(valor == null ? '' : valor).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

export function renderizarGuiaMasterHTML() {
  const tarjetas = GUIA_OPERADOR_MASTER.map((fase) => {
    const tema = ACENTOS[fase.acento] || ACENTOS.orange;
    const esCritica = fase.id === 'fase_5';
    const itemsHtml = fase.puntos
      .map((punto) => `<li style="margin-bottom:6px;line-height:1.45;color:${esCritica ? '#7f1d1d' : '#334155'};">${escapar(punto)}</li>`)
      .join('');

    return `
      <section style="background:#ffffff;border:1px solid #e2e8f0;border-left:5px solid ${tema.border};border-radius:12px;margin-bottom:12px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.06);">
        <div style="background:${tema.bg};padding:10px 14px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span style="background:${tema.badgeBg};color:#ffffff;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;padding:2px 8px;border-radius:999px;">${escapar(fase.fase)}</span>
          <h3 style="margin:0;font-size:13.5px;font-weight:800;color:${tema.title};flex:1;">${fase.icono} ${escapar(fase.titulo)}</h3>
        </div>
        <div style="padding:11px 14px;">
          <p style="margin:0 0 8px 0;font-size:12px;font-weight:700;color:#475569;line-height:1.4;">${escapar(fase.resumen)}</p>
          <ul style="margin:0;padding-left:18px;font-size:12px;">${itemsHtml}</ul>
        </div>
      </section>`;
  }).join('');

  return `
    <div style="max-width:760px;margin:0 auto;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);color:#ffffff;border-radius:14px;padding:14px 16px;margin-bottom:14px;border-bottom:4px solid #ea580c;">
        <div style="font-size:10px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#fdba74;">Grupo Bachoco · Flota Propia PA Chapo</div>
        <h2 style="margin:4px 0 4px 0;font-size:17px;font-weight:900;line-height:1.2;">📘 Guía del Operador Máster</h2>
        <p style="margin:0;font-size:12px;color:#cbd5e1;line-height:1.4;">Protocolo paso a paso para evaluaciones en campo (Conducción y Descarga). Material de consulta rápida: no modifica registros ni PDFs.</p>
      </div>
      ${tarjetas}
    </div>`;
}
