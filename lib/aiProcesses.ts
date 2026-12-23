// Registro de procesos que consumen la API de Claude (dic-2026).
//
// Cada llamada a Claude pasa por `callClaude(proceso, …)` (lib/claude.ts) con
// uno de estos procesos. De aquí salen:
//  - la llave de API: `process.env[envVar]`, y si no está seteada,
//    ANTHROPIC_API_KEY (fallback obligatorio, así nada se rompe mientras se
//    crean las llaves en la consola);
//  - lo que se registra en ai_usage_log: área, proceso, dueño y nombre de la
//    llave (nunca su valor).
//
// `keyName` = nombre de la llave en la consola de Anthropic
// (`area-proceso-dueño`); los procesos que comparten llave comparten keyName
// y envVar. `functionName` = el function_name histórico de ai_usage_log (se
// conserva para no cortar las series de /admin/uso-ia ni el correo de costo
// del Centro). `grupo` = el proceso del inventario (docs/costos-ia), para
// sumar sub-procesos (ej. P01 = secuencia + revisión + ruteo). `unidad` =
// qué cuenta `units` al llamar, para el costo por unidad.

export type AiArea = "Prospección" | "Contenido" | "SDR" | "Reporting" | "Plataforma" | "Comercial" | "Peitho";

export type AiProcessDef = {
  area: AiArea;
  dueno: string;
  keyName: string;
  envVar: string;
  functionName: string;
  grupo: string;
  descripcion: string;
  // Unidad de trabajo del grupo (ej. "contacto"). Solo las llamadas que la
  // cuentan pasan `units`; el costo del grupo se divide por la suma.
  unidad?: string;
  // Pantallas o rutas que BullsEye decidió retirar (dic-2026).
  retirar?: boolean;
};

const CONT_SECUENCIAS = { area: "Contenido", dueno: "jguajardo", keyName: "cont-secuencias-contacto-jguajardo", envVar: "ANTHROPIC_KEY_CONT_SECUENCIAS", grupo: "P01", unidad: "contacto" } as const;
const CONT_AGENTE     = { area: "Contenido", dueno: "jguajardo", keyName: "cont-agente-contenido-jguajardo", envVar: "ANTHROPIC_KEY_CONT_AGENTE", unidad: "mensaje" } as const;
const CONT_HIBRIDA    = { area: "Contenido", dueno: "por-definir", keyName: "cont-campana-hibrida-por-definir", envVar: "ANTHROPIC_KEY_CONT_HIBRIDA", grupo: "P17" } as const;
const PROS_FIT        = { area: "Prospección", dueno: "amadriz", keyName: "pros-fit-empresas-amadriz", envVar: "ANTHROPIC_KEY_PROS_FIT", grupo: "P03", unidad: "empresa evaluada" } as const;
const PROS_CONTACTOS  = { area: "Prospección", dueno: "amadriz", keyName: "pros-contactos-ia-amadriz", envVar: "ANTHROPIC_KEY_PROS_CONTACTOS", grupo: "P04", unidad: "cargo evaluado" } as const;
const PROS_RESEARCH   = { area: "Prospección", dueno: "jkarmy", keyName: "pros-research-empresas-jkarmy", envVar: "ANTHROPIC_KEY_PROS_RESEARCH" } as const;
const PROS_FILTROS    = { area: "Prospección", dueno: "jkarmy", keyName: "pros-filtros-busqueda-jkarmy", envVar: "ANTHROPIC_KEY_PROS_FILTROS", grupo: "P20" } as const;
const SDR_LLAMADAS    = { area: "SDR", dueno: "jkarmy", keyName: "sdr-senales-llamadas-jkarmy", envVar: "ANTHROPIC_KEY_SDR_LLAMADAS", unidad: "llamada" } as const;
// P02 pasó a Prospección con amadriz (dic-2026, pedido de BullsEye): las señales de las
// llamadas alimentan la inteligencia del Centro de prospección.
const PROS_SENALES    = { area: "Prospección", dueno: "amadriz", keyName: "pros-senales-llamadas-amadriz", envVar: "ANTHROPIC_KEY_PROS_SENALES", unidad: "llamada" } as const;
const PLAT_CONFIG     = { area: "Plataforma", dueno: "jkarmy", keyName: "plat-config-cliente-jkarmy", envVar: "ANTHROPIC_KEY_PLAT_CONFIG", grupo: "P18" } as const;

export const AI_PROCESSES = {
  // ── Contenido ────────────────────────────────────────────────────────────
  cont_secuencias:          { ...CONT_SECUENCIAS, functionName: "message_generation_sequence", descripcion: "Secuencia de correos/LinkedIn por contacto (carga masiva)" },
  cont_secuencias_simple:   { ...CONT_SECUENCIAS, functionName: "message_generation_simple", descripcion: "Mensajes por contacto (modo simple / preview)" },
  cont_secuencias_revision: { ...CONT_SECUENCIAS, unidad: undefined, functionName: "message_review_haiku", descripcion: "Revisión de los mensajes generados (Haiku)" },
  cont_secuencias_ruteo:    { ...CONT_SECUENCIAS, unidad: undefined, functionName: "segment_routing", descripcion: "Ruteo del contacto a un segmento de estilo (Haiku)" },
  cont_agente_v1:           { ...CONT_AGENTE, grupo: "P06", functionName: "agente_contenido_chat", descripcion: "Agente de contenido SDR /chat" },
  cont_agente_v2:           { ...CONT_AGENTE, grupo: "P07", functionName: "agente_contenido_v2", descripcion: "Agente de contenido SDR /chat-v2" },
  cont_hibrida_senal:       { ...CONT_HIBRIDA, unidad: "empresa", functionName: "campana_hibrida_senal", descripcion: "Campaña híbrida: señal por empresa" },
  cont_hibrida_hipotesis:   { ...CONT_HIBRIDA, unidad: "contacto", functionName: "campana_hibrida_hipotesis", descripcion: "Campaña híbrida: hipótesis por contacto" },
  cont_entrenamiento_pdf:   { area: "Contenido", dueno: "jguajardo", keyName: "cont-entrenamiento-pdf-jguajardo", envVar: "ANTHROPIC_KEY_CONT_PDF", grupo: "P19", unidad: "PDF", functionName: "training_parse_pdf", descripcion: "Parseo de PDF para entrenar el modelo" },
  cont_market_learnings:    { area: "Contenido", dueno: "jguajardo", keyName: "cont-market-learnings-jguajardo", envVar: "ANTHROPIC_KEY_CONT_LEARNINGS", grupo: "P20", unidad: "cliente", functionName: "market_learnings_analisis", descripcion: "Aprendizajes del mercado desde respuestas de Lemlist" },

  // ── Prospección ──────────────────────────────────────────────────────────
  pros_fit_empresas:        { ...PROS_FIT, functionName: "portal_wishlist_fit", descripcion: "Fit de empresas vs ICP (lotes de 8)" },
  pros_fit_icp_filtros:     { ...PROS_FIT, unidad: undefined, functionName: "portal_wishlist_icp_filters", descripcion: "Traducción del ICP a filtros de búsqueda" },
  pros_contactos_prefiltro: { ...PROS_CONTACTOS, unidad: undefined, functionName: "wishlist_contacts_prefilter", descripcion: "Contactos IA: prefiltro de buyer persona" },
  pros_contactos_cargos:    { ...PROS_CONTACTOS, functionName: "wishlist_contacts_titles", descripcion: "Contactos IA: puntaje de cargos (lotes de 30)" },
  pros_inteligencia:        { area: "Prospección", dueno: "amadriz", keyName: "pros-inteligencia-semanal-amadriz", envVar: "ANTHROPIC_KEY_PROS_INTEL", grupo: "P08", unidad: "cliente-semana", functionName: "centro_inteligencia_semanal", descripcion: "Inteligencia semanal del Centro de prospección" },
  pros_receptivos:          { area: "Prospección", dueno: "amadriz", keyName: "pros-receptivos-amadriz", envVar: "ANTHROPIC_KEY_PROS_RECEPTIVOS", grupo: "P21", unidad: "par de clientes", functionName: "receptivos_competencia", descripcion: "Receptivos: ¿los clientes compiten entre sí?" },
  pros_prefiltro_contactos: { area: "Prospección", dueno: "jkarmy", keyName: "pros-prefiltro-contactos-jkarmy", envVar: "ANTHROPIC_KEY_PROS_PREFILTRO", grupo: "P12", unidad: "contacto", functionName: "prefilter", descripcion: "Pre-filtro sí/no de contactos (Clay / importación)" },
  pros_deep_research:       { ...PROS_RESEARCH, grupo: "P13", unidad: "empresa", functionName: "deep_research", descripcion: "Deep research de empresa (Perplexity + síntesis)" },
  pros_discovery:           { ...PROS_RESEARCH, grupo: "P14", functionName: "discovery_recommendation", descripcion: "Discovery de empresas (flujo anterior)" },
  pros_research_one:        { ...PROS_RESEARCH, grupo: "P15", unidad: "empresa", retirar: true, functionName: "company_research_one", descripcion: "Investigación de una empresa (/empresas/anterior)" },
  pros_research_diagnostic: { ...PROS_RESEARCH, grupo: "P15", unidad: "empresa", retirar: true, functionName: "company_research_diagnostic", descripcion: "Diagnóstico de investigación de empresa" },
  pros_research_fast:       { ...PROS_RESEARCH, grupo: "P15", unidad: "empresa", functionName: "company_research_fast", descripcion: "Investigación rápida de empresa (fit de contacto)" },
  pros_scrape_contactos:    { ...PROS_RESEARCH, grupo: "P16", unidad: "empresa", functionName: "company_scrape_contacts", descripcion: "Extracción de contactos desde la web de la empresa" },
  pros_filtros_traduccion:  { ...PROS_FILTROS, functionName: "portal_translate_filters", descripcion: "Traducción de valores de filtros de Lemlist" },
  pros_senales_llamadas:    { ...PROS_SENALES, grupo: "P02", functionName: "allo_call_signal_analysis", descripcion: "Señales comerciales en llamadas de Allo" },
  pros_filtros_industrias:  { ...PROS_FILTROS, functionName: "portal_industry_map", descripcion: "Mapeo de industrias Lemlist → HubSpot" },

  // ── SDR ──────────────────────────────────────────────────────────────────
  sdr_llamadas_hubspot:     { ...SDR_LLAMADAS, grupo: "P22", retirar: true, functionName: "hubspot_calls_analyze", descripcion: "Análisis de llamadas HubSpot (antiguo)" },
  sdr_resumen_reunion:      { area: "SDR", dueno: "ihincapie", keyName: "sdr-resumen-reunion-ihincapie", envVar: "ANTHROPIC_KEY_SDR_RESUMEN", grupo: "P05", unidad: "reunión", functionName: "formulario_reunion_resumen", descripcion: "Resumen de reunión para WhatsApp (con búsqueda web)" },
  sdr_ia_libreto:           { area: "SDR", dueno: "jkarmy", keyName: "sdr-laboratorio-jkarmy", envVar: "ANTHROPIC_KEY_SDR_LAB", grupo: "P25", unidad: "libreto", functionName: "sdr_ia_libreto", descripcion: "Laboratorio jkarmy: libretos" },
  sdr_respuestas_lemlist:   { area: "SDR", dueno: "amadriz", keyName: "sdr-respuestas-lemlist-amadriz", envVar: "ANTHROPIC_KEY_SDR_RESPUESTAS", grupo: "P11", unidad: "respuesta", functionName: "lemlist_reply_classify", descripcion: "Clasificación de respuestas de Lemlist" },

  // ── Reporting ────────────────────────────────────────────────────────────
  rep_insights_kam:         { area: "Reporting", dueno: "ihincapie", keyName: "rep-insights-kam-ihincapie", envVar: "ANTHROPIC_KEY_REP_KAM", grupo: "P09", unidad: "informe", functionName: "pulso_kam_insights", descripcion: "Insights KAM de feedback y Peitho" },
  rep_pantallazos:          { area: "Reporting", dueno: "ihincapie", keyName: "rep-pantallazos-ihincapie", envVar: "ANTHROPIC_KEY_REP_PANTALLAZOS", grupo: "P10", unidad: "imagen", functionName: "pantallazo_reunion", descripcion: "Lectura IA de pantallazos de reuniones" },
  rep_voz_mercado:          { area: "Reporting", dueno: "ihincapie", keyName: "rep-voz-mercado-ihincapie", envVar: "ANTHROPIC_KEY_REP_VOZ_MERCADO", grupo: "P24", unidad: "llamada", functionName: "pulso_voz_mercado", descripcion: "Motivos de las llamadas de Allo para Voz del mercado (Pulso ABM)" },

  // ── Plataforma ───────────────────────────────────────────────────────────
  plat_config_clay:         { ...PLAT_CONFIG, functionName: "client_generate_clay_config", descripcion: "Configuración Clay del cliente" },
  plat_textos_campana:      { ...PLAT_CONFIG, functionName: "client_generate_campaign_texts", descripcion: "Textos de campaña del cliente" },
  plat_scoring_clay:        { ...PLAT_CONFIG, functionName: "client_clay_scoring_prompt", descripcion: "Prompt de scoring para Clay" },

  // ── Comercial ────────────────────────────────────────────────────────────
  com_correo_consuelo:      { area: "Comercial", dueno: "ihincapie", keyName: "com-correo-cartera-ihincapie", envVar: "ANTHROPIC_KEY_COM_CORREO", grupo: "P26", unidad: "hilo de correo", functionName: "gestion_comercial_correo", descripcion: "Gestión Comercial: seguimientos desde el correo de Consuelo" },
} satisfies Record<string, AiProcessDef>;

export type AiProcess = keyof typeof AI_PROCESSES;

// Procesos de Claude que NO corren en el portal sino en el backend de Peitho
// (Railway, peitho-backend/src/claude.ts, rama claude/peitho-backend-skeleton-4cin0n).
// Sus llaves (ANTHROPIC_KEY_PEITHO_*) van en Railway, no en Vercel; aquí solo
// sirven para mostrar su costo en /admin/uso-ia (lib/peithoUsage.ts). No usar
// con callClaude.
const PEITHO = { area: "Peitho", dueno: "jkarmy", grupo: "PEITHO", unidad: "reunión" } as const;
export const EXTERNAL_PROCESSES = {
  peitho_brief:     { ...PEITHO, keyName: "peitho-brief-jkarmy", envVar: "ANTHROPIC_KEY_PEITHO_BRIEF", functionName: "peitho:peitho_brief", descripcion: "Peitho: brief previo a la reunión" },
  peitho_analisis:  { ...PEITHO, keyName: "peitho-analisis-jkarmy", envVar: "ANTHROPIC_KEY_PEITHO_ANALISIS", functionName: "peitho:peitho_analisis", descripcion: "Peitho: análisis post-reunión" },
  peitho_sitio_web: { ...PEITHO, unidad: undefined, keyName: "peitho-sitio-web-jkarmy", envVar: "ANTHROPIC_KEY_PEITHO_SITIO_WEB", functionName: "peitho:peitho_sitio_web", descripcion: "Peitho: sitio web del cliente" },
} satisfies Record<string, AiProcessDef>;

export function processDef(p: AiProcess): AiProcessDef {
  return AI_PROCESSES[p];
}

// function_name histórico → proceso (para clasificar filas antiguas de
// ai_usage_log que no tienen la columna `proceso`).
const BY_FUNCTION = new Map<string, AiProcess>(
  (Object.keys(AI_PROCESSES) as AiProcess[]).map((p) => [AI_PROCESSES[p].functionName, p])
);
// Nombres que ya no se usan pero pueden estar en filas antiguas.
const LEGACY_FUNCTIONS: Record<string, { area: AiArea; dueno: string; grupo: string }> = {
  sales_nav_recommendations: { area: "Prospección", dueno: "jkarmy", grupo: "P23" },
  infer_company_name_from_bio: { area: "Prospección", dueno: "jkarmy", grupo: "P23" },
};

export function classifyFunction(functionName: string): { proceso: string; area: string; dueno: string; grupo: string } {
  const p = BY_FUNCTION.get(functionName);
  if (p) { const d = AI_PROCESSES[p]; return { proceso: p, area: d.area, dueno: d.dueno, grupo: d.grupo }; }
  const l = LEGACY_FUNCTIONS[functionName];
  if (l) return { proceso: functionName, ...l };
  return { proceso: functionName, area: "Sin clasificar", dueno: "—", grupo: "—" };
}

// Lista de llaves a crear en la consola: nombre → variable de entorno.
export function consoleKeys(): { keyName: string; envVar: string; area: AiArea; dueno: string; procesos: AiProcess[] }[] {
  const out = new Map<string, { keyName: string; envVar: string; area: AiArea; dueno: string; procesos: AiProcess[] }>();
  for (const p of Object.keys(AI_PROCESSES) as AiProcess[]) {
    const d = AI_PROCESSES[p];
    const cur = out.get(d.envVar) ?? { keyName: d.keyName, envVar: d.envVar, area: d.area, dueno: d.dueno, procesos: [] };
    cur.procesos.push(p);
    out.set(d.envVar, cur);
  }
  return [...out.values()];
}
