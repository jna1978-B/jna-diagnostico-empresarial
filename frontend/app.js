const APP_CONFIG = Object.freeze({
  API_URL: 'https://script.google.com/macros/s/AKfycbxX9dcj5yPH3uxK5PT3JI10BQjA95VSwq0NYhW56CR_jfEthLhJFKRucIsvirZzg4y3Gw/exec',
  CTA_URL: 'https://calendly.com/jna1978/sesion-ejecutiva-de-diagnostico-empresarial',
  REQUEST_TIMEOUT_MS: 10000,
  MAX_POLL_ATTEMPTS: 15,
  POLL_INTERVAL_MS: 2000
});

let currentDiagnosticData = null;
let pdfGenerationInProgress = false;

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
  currentDiagnosticData = data;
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

  configurePdfDownload(data);

  document.getElementById('loadingState').hidden = true;
  document.getElementById('resultPage').hidden = false;
  trackEvent('diagnostico_resultado_visto', { maturity_level: data.maturityLevel, priority_pillar: data.priority });
}


function configurePdfDownload(data) {
  const button = document.getElementById('downloadPdfButton');
  if (!button) return;
  button.disabled = false;
  button.addEventListener('click', () => downloadExecutiveReportPdf(data), { once: true });
}

async function downloadExecutiveReportPdf(data) {
  if (pdfGenerationInProgress) return;

  const button = document.getElementById('downloadPdfButton');
  const report = document.getElementById('resultPage');

  if (!report || typeof window.html2canvas !== 'function' || !window.jspdf?.jsPDF) {
    setPdfStatus('No fue posible iniciar la descarga. Recarga la página e inténtalo nuevamente.', true);
    return;
  }

  pdfGenerationInProgress = true;
  button.disabled = true;
  button.classList.add('is-loading');
  button.querySelector('.pdf-button-text').textContent = 'Generando PDF...';
  setPdfStatus('Preparando el informe. Este proceso puede tardar algunos segundos.');

  let exportRoot = null;

  try {
    await waitForPdfAssets(report);
    exportRoot = buildPdfExportPages(data);
    document.body.appendChild(exportRoot);
    await waitForPdfAssets(exportRoot);

    const pages = [...exportRoot.querySelectorAll('.pdf-page')];
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const footerHeight = 8;
    const printableWidth = pageWidth - margin * 2;
    const printableHeight = pageHeight - margin * 2 - footerHeight;

    for (let index = 0; index < pages.length; index += 1) {
      if (index > 0) pdf.addPage();

      const canvas = await window.html2canvas(pages[index], {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#f3f5f8',
        logging: false,
        windowWidth: 1180,
        scrollX: 0,
        scrollY: 0
      });

      const scale = Math.min(printableWidth / canvas.width, printableHeight / canvas.height);
      const renderedWidth = canvas.width * scale;
      const renderedHeight = canvas.height * scale;
      const x = margin + (printableWidth - renderedWidth) / 2;
      const imageData = canvas.toDataURL('image/jpeg', 0.95);
      pdf.addImage(imageData, 'JPEG', x, margin, renderedWidth, renderedHeight, undefined, 'FAST');

      addPdfFooter(pdf, index + 1, pages.length, pageWidth, pageHeight, margin, footerHeight);
    }

    pdf.save(buildPdfFilename(data));
    setPdfStatus('Informe descargado correctamente.');
    trackEvent('informe_pdf_descargado', {
      maturity_level: data.maturityLevel,
      priority_pillar: data.priority
    });
  } catch (error) {
    console.error('Error al generar el PDF:', error);
    setPdfStatus('No fue posible generar el PDF. Recarga la página e inténtalo nuevamente.', true);
  } finally {
    exportRoot?.remove();
    pdfGenerationInProgress = false;
    button.disabled = false;
    button.classList.remove('is-loading');
    button.querySelector('.pdf-button-text').textContent = 'Descargar Informe Ejecutivo (PDF)';
  }
}

function buildPdfExportPages(data) {
  const report = document.getElementById('resultPage');
  const directSections = [...report.children];
  const header = report.querySelector('.report-header');
  const hero = report.querySelector('.hero');
  const standardSections = directSections.filter((element) => element.matches('section.panel.section'));
  const summary = standardSections[0];
  const performance = standardSections.find((element) => element.querySelector('#radarChart'));
  const roadmap = report.querySelector('.roadmap-section');
  const opportunity = report.querySelector('.opportunity-grid');
  const dashboard = report.querySelector('.dashboard-section');
  const cta = report.querySelector('.cta');

  const root = document.createElement('div');
  root.className = 'pdf-export-root';

  const pageGroups = [
    [header, hero, summary],
    [performance, roadmap],
    [opportunity, dashboard, cta]
  ];

  pageGroups.forEach((group, pageIndex) => {
    const page = document.createElement('section');
    page.className = `pdf-page pdf-page-${pageIndex + 1}`;
    group.filter(Boolean).forEach((source) => page.appendChild(clonePdfBlock(source, data)));
    root.appendChild(page);
  });

  return root;
}

function clonePdfBlock(source, data) {
  const clone = source.cloneNode(true);
  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach((element) => element.removeAttribute('id'));

  const sourceCanvases = [...source.querySelectorAll('canvas')];
  const clonedCanvases = [...clone.querySelectorAll('canvas')];
  clonedCanvases.forEach((canvas, index) => {
    const original = sourceCanvases[index];
    if (!original) return;
    const image = document.createElement('img');
    image.className = `${canvas.className || ''} pdf-canvas-snapshot`.trim();
    image.alt = canvas.getAttribute('aria-label') || 'Gráfico del diagnóstico';
    image.src = original.toDataURL('image/png');
    canvas.replaceWith(image);
  });

  const ring = clone.querySelector('.result-ring');
  if (ring) ring.replaceWith(createPdfResultRing(data.resultPercent));

  const badge = clone.querySelector('.maturity-badge');
  if (badge) {
    badge.textContent = data.maturityLevel || '';
    badge.dataset.level = normalizeLevel(data.maturityLevel);
  }

  return clone;
}

function createPdfResultRing(value) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const progress = circumference * (percent / 100);
  const remainder = circumference - progress;
  const wrapper = document.createElement('div');
  wrapper.className = 'pdf-result-ring';
  wrapper.innerHTML = `
    <svg viewBox="0 0 230 230" role="img" aria-label="Resultado general: ${percent}%">
      <circle cx="115" cy="115" r="${radius}" fill="none" stroke="#e9edf3" stroke-width="18"></circle>
      <circle cx="115" cy="115" r="${radius}" fill="none" stroke="#eaa300" stroke-width="18" stroke-linecap="round"
        stroke-dasharray="${progress} ${remainder}" transform="rotate(-90 115 115)"></circle>
    </svg>
    <div class="pdf-result-ring-content"><strong>${percent}%</strong><span>Resultado general</span></div>`;
  return wrapper;
}

function addPdfFooter(pdf, pageNumber, totalPages, pageWidth, pageHeight, margin, footerHeight) {
  pdf.setDrawColor(220, 226, 235);
  pdf.line(margin, pageHeight - footerHeight - 2, pageWidth - margin, pageHeight - footerHeight - 2);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(92, 105, 126);
  pdf.text('JNA Gestión y Negocios SAC · Informe Ejecutivo de Diagnóstico Empresarial', margin, pageHeight - 4);
  pdf.text(`Página ${pageNumber} de ${totalPages}`, pageWidth - margin, pageHeight - 4, { align: 'right' });
}

async function waitForPdfAssets(report) {
  if (document.fonts?.ready) await document.fonts.ready;
  const images = [...report.querySelectorAll('img')];
  await Promise.all(images.map((image) => {
    if (image.complete && image.naturalWidth > 0) return Promise.resolve();
    return new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
      window.setTimeout(resolve, 4000);
    });
  }));
}

function buildPdfFilename(data) {
  const company = sanitizeFilenamePart(data?.respondent?.company || 'Empresa');
  const date = formatDateForFilename(data?.submittedAt);
  return `Informe Ejecutivo - ${company} - ${date}.pdf`;
}

function sanitizeFilenamePart(value) {
  return String(value || 'Empresa')
    .replace(/[\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Empresa';
}

function formatDateForFilename(value) {
  const text = String(value || '').trim();
  const isoMatch = text.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;

  const localMatch = text.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})/);
  if (localMatch) return `${localMatch[3]}-${localMatch[2].padStart(2, '0')}-${localMatch[1].padStart(2, '0')}`;

  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function setPdfStatus(message, isError = false) {
  const status = document.getElementById('pdfStatus');
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', isError);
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
