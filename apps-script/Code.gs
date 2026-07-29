const CONFIG = Object.freeze({
  SPREADSHEET_ID: '1PIanH2NLJapdgDNNMGZgpoe1YHVbX6FFQ0AEqXZWiDY',
  BASE_SHEET: 'Base de Respuestas',
  MOTOR_SHEET: 'Motor de Evaluación',
  CACHE_SECONDS: 60
});

/**
 * API pública del Diagnóstico Empresarial.
 *
 * Uso JSON:
 *   /exec?id=M18174Y
 *
 * Uso JSONP:
 *   /exec?id=M18174Y&callback=renderDiagnostic
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const id = String(params.id || '').trim();
  const callback = sanitizeCallback_(params.callback || '');

  let payload;

  try {
    if (!id) {
      payload = response_(false, null, 'Debes indicar el ID del diagnóstico.');
    } else {
      payload = getDiagnostic_(id);
    }
  } catch (error) {
    console.error(error);
    payload = response_(false, null, 'No fue posible consultar el diagnóstico.');
  }

  const json = JSON.stringify(payload);

  if (callback) {
    return ContentService
      .createTextOutput(`${callback}(${json});`)
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }

  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

function getDiagnostic_(submissionId) {
  const cache = CacheService.getScriptCache();
  const cacheKey = `diagnostic:${submissionId}`;
  const cached = cache.get(cacheKey);

  if (cached) {
    return JSON.parse(cached);
  }

  const spreadsheet = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const baseSheet = spreadsheet.getSheetByName(CONFIG.BASE_SHEET);
  const motorSheet = spreadsheet.getSheetByName(CONFIG.MOTOR_SHEET);

  if (!baseSheet || !motorSheet) {
    throw new Error('No se encontraron las hojas Base de Respuestas o Motor de Evaluación.');
  }

  const baseTable = baseSheet.getDataRange().getDisplayValues();
  const motorTable = motorSheet.getDataRange().getDisplayValues();

  const baseRow = findRow_(baseTable, submissionId);
  const motorRow = findRow_(motorTable, submissionId);

  if (!baseRow || !motorRow) {
    return response_(false, null, 'No encontramos un diagnóstico asociado a este ID.');
  }

  const base = toObject_(baseTable[0], baseRow);
  const motor = toObject_(motorTable[0], motorRow);

  const challenge = resolveChallenge_(
    base['Si pudieras resolver un solo problema de tu empresa en los próximos 6 meses, ¿cuál sería?'],
    base['¿Cuál es ese otro reto?']
  );

  const level = motor['Nivel de madurez'] || '';
  const priority = motor['Prioridad principal'] || '';
  const strength = motor['Fortaleza principal'] || '';

  const result = {
    id: submissionId,
    respondent: {
      name: base['Nombre y Apellido'] || '',
      company: base['Empresa'] || 'Empresa',
      role: base['Cargo'] || '',
      email: base['Correo electrónico'] || '',
      phone: base['Teléfono o WhatsApp'] || '',
      sector: base['Sector de la empresa'] || '',
      companySize: base['¿Cuántas personas trabajan actualmente en tu empresa?'] || ''
    },
    submittedAt: normalizeDate_(base['Submitted at']),
    score: parseNumber_(motor['Puntaje']),
    resultPercent: parsePercent_(motor['Resultado %']),
    maturityLevel: level,
    maturityDescription: maturityDescription_(level),
    strength: strength,
    priority: priority,
    declaredChallenge: challenge,
    opportunity: {
      title: priority,
      description: opportunityDescription_(priority),
      benefits: opportunityBenefits_(priority)
    },
    pillars: [
      pillar_('Estrategia', '🎯', motor['Estrategia %']),
      pillar_('Finanzas', '💰', motor['Finanzas %']),
      pillar_('Clientes', '🤝', motor['Clientes %']),
      pillar_('Operaciones', '⚙️', motor['Operaciones %']),
      pillar_('Personas', '👥', motor['Personas %'])
    ]
  };

  const payload = response_(true, result, null);
  cache.put(cacheKey, JSON.stringify(payload), CONFIG.CACHE_SECONDS);
  return payload;
}

function findRow_(table, submissionId) {
  for (let row = 1; row < table.length; row += 1) {
    if (String(table[row][0]).trim() === submissionId) {
      return table[row];
    }
  }
  return null;
}

function toObject_(headers, row) {
  return headers.reduce((result, header, index) => {
    result[String(header).trim()] = row[index] || '';
    return result;
  }, {});
}

function parsePercent_(value) {
  const number = Number(String(value || '').replace('%', '').replace(',', '.').trim());
  return Number.isFinite(number) ? Math.round(number) : 0;
}

function parseNumber_(value) {
  const number = Number(String(value || '').replace(',', '.').trim());
  return Number.isFinite(number) ? number : 0;
}

function normalizeDate_(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);

  return Utilities.formatDate(
    parsed,
    Session.getScriptTimeZone(),
    "d 'de' MMMM 'de' yyyy"
  );
}

function resolveChallenge_(challenge, otherChallenge) {
  const selected = String(challenge || '').trim();
  const other = String(otherChallenge || '').trim();

  if (/otro/i.test(selected) && other) return other;
  return selected.replace(/\.$/, '');
}

function pillar_(name, icon, percentText) {
  const value = parsePercent_(percentText);
  return {
    name,
    icon,
    value,
    status: pillarStatus_(value),
    tone: pillarTone_(name)
  };
}

function pillarStatus_(value) {
  if (value >= 75) return 'Fortaleza';
  if (value >= 50) return 'En desarrollo';
  return 'Prioridad alta';
}

function pillarTone_(name) {
  return {
    Estrategia: 'blue',
    Finanzas: 'orange',
    Clientes: 'green',
    Operaciones: 'red',
    Personas: 'purple'
  }[name] || 'blue';
}

function maturityDescription_(level) {
  return {
    'Empresa Reactiva':
      'Tu empresa funciona principalmente resolviendo urgencias del día a día. Existen oportunidades importantes para ordenar la gestión y ganar mayor visibilidad sobre el negocio.',
    'Empresa en Desarrollo':
      'Tu empresa cuenta con bases importantes para crecer, pero existen oportunidades clave para fortalecer la gestión, tomar mejores decisiones y obtener resultados sostenibles.',
    'Empresa Gestionada':
      'Tu empresa utiliza información para tomar decisiones y mantiene prácticas sólidas de gestión en la mayoría de los pilares evaluados.',
    'Empresa Estratégica':
      'Tu empresa integra objetivos, indicadores, procesos y seguimiento para anticiparse a los problemas y dirigir su crecimiento con mayor claridad.'
  }[level] || '';
}

function opportunityDescription_(pillar) {
  return {
    Estrategia:
      'Fortalecer el rumbo estratégico permitirá alinear mejor las decisiones, prioridades y oportunidades de crecimiento.',
    Finanzas:
      'Contar con información financiera oportuna permitirá tomar decisiones con mayor seguridad y proteger la rentabilidad del negocio.',
    Clientes:
      'Escuchar y comprender mejor a los clientes permitirá fortalecer la experiencia, la recompra y la recomendación.',
    Operaciones:
      'Existen oportunidades para estandarizar procesos, mejorar el cumplimiento de lo planificado y tener mayor control sobre la ejecución diaria.',
    Personas:
      'Fortalecer la colaboración, la iniciativa y la mejora continua del equipo permitirá sostener mejores resultados.'
  }[pillar] || 'Este pilar presenta la principal oportunidad de mejora de tu empresa.';
}

function opportunityBenefits_(pillar) {
  return {
    Estrategia: [
      'Mayor claridad en las prioridades',
      'Decisiones mejor alineadas',
      'Mejor foco en oportunidades',
      'Crecimiento más ordenado'
    ],
    Finanzas: [
      'Mayor control del dinero disponible',
      'Decisiones con información confiable',
      'Mejor protección de la rentabilidad',
      'Menor riesgo financiero'
    ],
    Clientes: [
      'Mayor satisfacción y fidelización',
      'Mejor respuesta a comentarios y reclamos',
      'Más recompra y recomendación',
      'Mayor orientación al cliente'
    ],
    Operaciones: [
      'Mayor productividad y eficiencia en los procesos',
      'Menos errores, retrabajos y desperdicios',
      'Mayor cumplimiento de lo planificado',
      'Más capacidad para crecer sin perder el control'
    ],
    Personas: [
      'Mayor colaboración en el equipo',
      'Más iniciativa para resolver problemas',
      'Mejor ejecución de prioridades',
      'Mayor capacidad de mejora continua'
    ]
  }[pillar] || [];
}

function response_(success, data, error) {
  return {
    success,
    data,
    error,
    generatedAt: new Date().toISOString()
  };
}

function sanitizeCallback_(callback) {
  const value = String(callback || '').trim();
  return /^[a-zA-Z_$][0-9a-zA-Z_$\.]*$/.test(value) ? value : '';
}
