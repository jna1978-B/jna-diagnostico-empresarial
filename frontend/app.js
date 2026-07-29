const APP_CONFIG = Object.freeze({
  API_URL: 'https://script.google.com/macros/s/AKfycbxX9dcj5yPH3uxK5PT3JI10BQjA95VSwq0NYhW56CR_jfEthLhJFKRucIsvirZzg4y3Gw/exec',
  CTA_URL: 'https://calendly.com/jna1978/sesion-ejecutiva-de-diagnostico-empresarial',
  REQUEST_TIMEOUT_MS: 10000,
  MAX_POLL_ATTEMPTS: 15,
  POLL_INTERVAL_MS: 2000
});

document.addEventListener('DOMContentLoaded', initialize);

function initialize() {
  const id = getDiagnosticId();
  if (!id) return showError('No encontramos el ID del diagnóstico en la URL.');
  startProcessingExperience(id);
}

function getDiagnosticId() {
  const params = new URLSearchParams(window.location.search);
  const queryId = params.get('id');
  if (queryId) return queryId.trim();
  const parts = window.location.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  return last !== 'resultado' ? last.trim() : '';
}

function startProcessingExperience(id) {
  setText('processingId', id);
  updateProcessingState(0);
  pollDiagnostic(id, 1);
}

function pollDiagnostic(id, attempt) {
  loadDiagnosticWithJsonp(id, (payload) => {
    if (payload?.success && payload?.data) {
      updateProcessingState(APP_CONFIG.MAX_POLL_ATTEMPTS);
      window.setTimeout(() => renderDiagnostic(payload.data), 450);
      return;
    }

    if (attempt >= APP_CONFIG.MAX_POLL_ATTEMPTS) {
      showError('El diagnóstico fue registrado, pero el informe todavía no está disponible. Espera unos segundos y recarga esta página.');
      return;
    }

    updateProcessingState(attempt);
    window.setTimeout(() => pollDiagnostic(id, attempt + 1), APP_CONFIG.POLL_INTERVAL_MS);
  });
}

function loadDiagnosticWithJsonp(id, onComplete) {
  const callbackName = `jnaDiagnostic_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const script = document.createElement('script');
  let timeoutId;
  let finished = false;

  function finish(payload) {
    if (finished) return;
    finished = true;
    clearTimeout(timeoutId);
    if (script.parentNode) script.parentNode.removeChild(script);
    delete window[callbackName];
    onComplete(payload);
  }

  window[callbackName] = (payload) => finish(payload);
  script.onerror = () => finish({ success: false, error: 'connection_error' });
  script.src = `${APP_CONFIG.API_URL}?id=${encodeURIComponent(id)}&callback=${encodeURIComponent(callbackName)}&_=${Date.now()}`;
  document.body.appendChild(script);
  timeoutId = window.setTimeout(() => finish({ success: false, error: 'timeout' }), APP_CONFIG.REQUEST_TIMEOUT_MS);
}

function updateProcessingState(attempt) {
  const progress = Math.min(96, Math.max(8, Math.round((attempt / APP_CONFIG.MAX_POLL_ATTEMPTS) * 100)));
  const bar = document.getElementById('processingBar');
  if (bar) bar.style.width = `${progress}%`;
  const status = document.getElementById('processingStatus');
  if (status) {
    status.textContent = attempt < 4
      ? 'Registrando tus respuestas...'
      : attempt < 9
        ? 'Evaluando los cinco pilares de gestión...'
        : 'Generando tu informe ejecutivo personalizado...';
  }
  document.querySelectorAll('.processing-step').forEach((step, index) => {
    step.classList.toggle('is-complete', attempt >= (index + 1) * 3);
    step.classList.toggle('is-active', attempt >= index * 3 && attempt < (index + 1) * 3);
  });
}

function renderDiagnostic(data) {
  document.title = `Informe Ejecutivo | ${data.respondent.company}`;
  setText('companyName', data.respondent.company);
  setText('diagnosticDate', data.submittedAt);
  setText('diagnosticId', data.id);
  setText('maturityLevel', data.maturityLevel);
  setText('maturityDescription', data.maturityDescription);
  setText('resultPercent', `${data.resultPercent}%`);
  setText('strength', `${data.strength} (${getPillarValue(data, data.strength)}%)`);
  setText('priority', `${data.priority} (${getPillarValue(data, data.priority)}%)`);
  setText('declaredChallenge', data.declaredChallenge || 'No indicado');
  setText('opportunityPillarInline', data.opportunity.title);
  setText('opportunityDescription', data.opportunity.description);
  setText('benefitsTitle', `¿Qué puede mejorar al fortalecer ${data.opportunity.title}?`);

  const normalized = normalizeLevel(data.maturityLevel);
  document.getElementById('maturityBadge').dataset.level = normalized;
  document.getElementById('resultRing').style.setProperty('--result', data.resultPercent);
  renderMaturityScale(normalized);
  renderExecutiveSummary(data);
  renderPillars(data.pillars);
  renderRadarChart(data.pillars);
  renderBenefits(data.opportunity.benefits);
  renderRoadmap(data.priority);

  const cta = document.getElementById('ctaButton');
  cta.href = APP_CONFIG.CTA_URL;
  cta.addEventListener('click', () => trackEvent('reservar_sesion_click', { maturity_level: data.maturityLevel, priority_pillar: data.priority }));

  document.getElementById('loadingState').hidden = true;
  document.getElementById('resultPage').hidden = false;
  trackEvent('diagnostico_resultado_visto', { maturity_level: data.maturityLevel, priority_pillar: data.priority });
}

function getPillarValue(data, name) {
  return (data.pillars || []).find((p) => p.name === name)?.value ?? 0;
}

function renderExecutiveSummary(data) {
  const strengthTexts = {
    Estrategia: 'La empresa muestra claridad para definir su rumbo, alinear decisiones y dar seguimiento a sus objetivos.',
    Finanzas: 'La empresa dispone de una base financiera sólida para conocer sus resultados y tomar decisiones con mayor control.',
    Clientes: 'La empresa demuestra capacidad para escuchar a sus clientes, aprender de sus comentarios y generar recompra o recomendación.',
    Operaciones: 'La empresa destaca por contar con procesos definidos, medidos y revisados para mejorar su ejecución.',
    Personas: 'La empresa muestra una organización del equipo con responsabilidades, capacitación y comunicación consolidadas.'
  };
  const priorityTexts = {
    Estrategia: 'Se requiere fortalecer la definición, alineamiento y seguimiento de objetivos para orientar mejor las decisiones del negocio.',
    Finanzas: 'Es necesario mejorar la disponibilidad y revisión de información financiera para conocer rentabilidad, liquidez y anticipar decisiones.',
    Clientes: 'Existe una oportunidad para escuchar de forma sistemática al cliente y convertir sus comentarios en mejoras y fidelización.',
    Operaciones: 'Se necesita estandarizar, medir y revisar los procesos para reducir errores, retrabajos y dependencia de la supervisión directa.',
    Personas: 'Conviene clarificar responsabilidades, fortalecer la capacitación y mejorar la comunicación entre el equipo y la dirección.'
  };
  setText('strengthDetail', strengthTexts[data.strength] || 'Este es el pilar con mejor desempeño relativo dentro del diagnóstico.');
  setText('priorityDetail', priorityTexts[data.priority] || data.opportunity?.description || 'Este es el pilar que requiere mayor atención.');
  const next = getNextLevel(data.maturityLevel);
  setText('nextLevel', next.name);
  setText('nextLevelDetail', next.detail);
}

function getNextLevel(level) {
  const normalized = normalizeLevel(level);
  const map = {
    'empresa-reactiva': { name: 'Empresa en Desarrollo', detail: 'Consolidar prácticas básicas de control y seguimiento para reducir la gestión reactiva.' },
    'empresa-en-desarrollo': { name: 'Empresa Gestionada', detail: 'Estandarizar procesos, indicadores y rutinas de gestión para crecer con mayor control.' },
    'empresa-gestionada': { name: 'Empresa Estratégica', detail: 'Integrar objetivos, indicadores y decisiones para anticiparse y dirigir el crecimiento.' },
    'empresa-estrategica': { name: 'Consolidar la excelencia', detail: 'Sostener la disciplina de gestión, innovación y mejora continua en toda la organización.' }
  };
  return map[normalized] || map['empresa-en-desarrollo'];
}

function renderMaturityScale(activeLevel) {
  const stages = [...document.querySelectorAll('.maturity-stage')];
  const activeIndex = stages.findIndex((s) => s.dataset.stage === activeLevel);
  stages.forEach((stage, index) => {
    stage.classList.toggle('is-active', index === activeIndex);
    stage.classList.toggle('is-complete', activeIndex >= 0 && index < activeIndex);
  });
  document.querySelector('.maturity-scale')?.style.setProperty('--progress', `${Math.max(0, activeIndex) / (stages.length - 1) * 100}%`);
}

function renderPillars(pillars) {
  const container = document.getElementById('pillarBars');
  container.innerHTML = '';
  pillars.forEach((pillar) => {
    const item = document.createElement('article');
    item.className = `pillar-row tone-${pillar.tone}`;
    item.innerHTML = `<div class="pillar-row-head"><span>${escapeHtml(pillar.icon)} ${escapeHtml(pillar.name)}</span><strong>${pillar.value}%</strong></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, pillar.value))}%"></div></div><small>${escapeHtml(pillar.status)}</small>`;
    container.appendChild(item);
  });
}

function renderRadarChart(pillars) {
  const canvas = document.getElementById('radarChart');
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const cssWidth = canvas.clientWidth || 520;
  const cssHeight = 420;
  canvas.width = cssWidth * dpr; canvas.height = cssHeight * dpr;
  ctx.scale(dpr, dpr);
  const cx = cssWidth / 2, cy = cssHeight / 2 + 8, radius = Math.min(cssWidth, cssHeight) * 0.31;
  const labels = pillars.map(p => p.name);
  const values = pillars.map(p => Math.max(0, Math.min(100, p.value)) / 100);
  const pointsFor = (scale) => labels.map((_, i) => { const a = -Math.PI/2 + i * 2*Math.PI/labels.length; return [cx + Math.cos(a)*radius*scale, cy + Math.sin(a)*radius*scale]; });
  ctx.clearRect(0,0,cssWidth,cssHeight);
  ctx.strokeStyle = '#dfe5ee'; ctx.lineWidth = 1;
  [0.25,0.5,0.75,1].forEach(s => drawPolygon(ctx, pointsFor(s), false));
  pointsFor(1).forEach(([x,y]) => { ctx.beginPath(); ctx.moveTo(cx,cy); ctx.lineTo(x,y); ctx.stroke(); });
  const dataPts = labels.map((_,i) => { const a = -Math.PI/2 + i*2*Math.PI/labels.length; return [cx + Math.cos(a)*radius*values[i], cy + Math.sin(a)*radius*values[i]]; });
  ctx.fillStyle = 'rgba(23,105,224,.16)'; ctx.strokeStyle = '#1769e0'; ctx.lineWidth = 2.5; drawPolygon(ctx, dataPts, true);
  ctx.fillStyle = '#1769e0'; dataPts.forEach(([x,y]) => { ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2); ctx.fill(); });
  ctx.fillStyle = '#263550'; ctx.font = '600 12px Inter, Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  labels.forEach((label,i) => { const a = -Math.PI/2 + i*2*Math.PI/labels.length; const x = cx + Math.cos(a)*radius*1.23; const y = cy + Math.sin(a)*radius*1.23; ctx.fillText(label, x, y); });
}

function drawPolygon(ctx, points, fill) {
  ctx.beginPath(); points.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.closePath(); fill ? ctx.fill() : null; ctx.stroke();
}

function renderRoadmap(priority) {
  const roadmaps = {
    Estrategia: [['Definir objetivos prioritarios y medibles','Asignar responsables y plazos','Establecer reuniones de seguimiento'],['Crear tablero de objetivos','Revisar avances mensualmente','Alinear decisiones con prioridades'],['Actualizar el plan estratégico','Integrar escenarios y riesgos','Instalar una cultura de ejecución']],
    Finanzas: [['Ordenar ingresos, costos y gastos','Actualizar flujo de caja','Definir responsables de control'],['Implementar indicadores financieros','Revisar rentabilidad por línea','Establecer cierre mensual'],['Automatizar reportes','Incorporar proyecciones','Integrar decisiones financieras y comerciales']],
    Clientes: [['Recoger opinión del cliente','Registrar reclamos y causas','Definir responsables de respuesta'],['Medir satisfacción y recompra','Analizar comentarios periódicamente','Implementar acciones de fidelización'],['Automatizar seguimiento','Segmentar clientes','Integrar CRM y experiencia del cliente']],
    Operaciones: [['Documentar procesos críticos','Definir responsables','Establecer estándares de ejecución'],['Implementar KPIs operativos','Revisar resultados periódicamente','Gestionar acciones correctivas'],['Automatizar controles','Optimizar capacidad y productividad','Consolidar mejora continua']],
    Personas: [['Clarificar funciones y responsabilidades','Identificar brechas de capacitación','Establecer canales de comunicación'],['Implementar seguimiento de desempeño','Ejecutar plan de capacitación','Realizar reuniones periódicas'],['Desarrollar liderazgo','Fortalecer cultura de mejora','Alinear desempeño con objetivos']]
  };
  const [one,two,three] = roadmaps[priority] || roadmaps.Operaciones;
  fillList('phaseOne', one); fillList('phaseTwo', two); fillList('phaseThree', three);
}

function fillList(id, items) { const list = document.getElementById(id); list.innerHTML=''; items.forEach(text => { const li=document.createElement('li'); li.textContent=text; list.appendChild(li); }); }
function renderBenefits(benefits) { fillList('benefitsList', benefits || []); }
function trackEvent(name, parameters={}) { if (typeof window.gtag === 'function') window.gtag('event', name, parameters); }
function showError(message) { document.getElementById('loadingState').hidden=true; document.getElementById('resultPage').hidden=true; setText('errorMessage',message); document.getElementById('errorState').hidden=false; }
function setText(id,value) { const el=document.getElementById(id); if(el) el.textContent=value ?? ''; }
function normalizeLevel(level) { return String(level||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,'-'); }
function escapeHtml(value) { return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;'); }
