# Llaves de API de Claude por proceso

Generado desde `lib/aiProcesses.ts` (dic-2026). Crear cada llave en la consola de
Anthropic, en el workspace de su área, y pegar su valor en Vercel con la variable
indicada. Mientras una variable no exista, el proceso usa `ANTHROPIC_API_KEY`.

| Workspace | Llave en la consola | Variable de entorno | Procesos |
|---|---|---|---|
| Contenido | `cont-secuencias-contacto-jguajardo` | `ANTHROPIC_KEY_CONT_SECUENCIAS` | Secuencias por contacto (secuencia, simple, revisión, ruteo) |
| Contenido | `cont-agente-contenido-jguajardo` | `ANTHROPIC_KEY_CONT_AGENTE` | Agente de contenido /chat y /chat-v2 |
| Contenido | `cont-campana-hibrida-por-definir` | `ANTHROPIC_KEY_CONT_HIBRIDA` | Campaña híbrida (dueño y continuidad por confirmar) |
| Contenido | `cont-entrenamiento-pdf-jguajardo` | `ANTHROPIC_KEY_CONT_PDF` | Parseo de PDF para entrenar el modelo |
| Prospección | `pros-fit-empresas-amadriz` | `ANTHROPIC_KEY_PROS_FIT` | Fit de empresas vs ICP + ICP a filtros |
| Prospección | `pros-contactos-ia-amadriz` | `ANTHROPIC_KEY_PROS_CONTACTOS` | Contactos IA (prefiltro y cargos) |
| Prospección | `pros-inteligencia-semanal-amadriz` | `ANTHROPIC_KEY_PROS_INTEL` | Inteligencia semanal del Centro |
| Prospección | `pros-receptivos-amadriz` | `ANTHROPIC_KEY_PROS_RECEPTIVOS` | Receptivos: chequeo de competencia |
| Prospección | `pros-prefiltro-contactos-jkarmy` | `ANTHROPIC_KEY_PROS_PREFILTRO` | Pre-filtro de contactos (Clay / importación) |
| Prospección | `pros-research-empresas-jkarmy` | `ANTHROPIC_KEY_PROS_RESEARCH` | Deep research, discovery, research de empresa, scrape de contactos |
| Prospección | `pros-filtros-busqueda-jkarmy` | `ANTHROPIC_KEY_PROS_FILTROS` | Traducción de filtros y mapeo de industrias |
| Prospección | `pros-senales-llamadas-amadriz` | `ANTHROPIC_KEY_PROS_SENALES` | Señales comerciales en llamadas de Allo (P02; pasó de SDR/jkarmy a Prospección/amadriz en dic-2026) |
| SDR | `sdr-senales-llamadas-jkarmy` | `ANTHROPIC_KEY_SDR_LLAMADAS` | Análisis de llamadas HubSpot (a retirar) |
| SDR | `sdr-resumen-reunion-ihincapie` | `ANTHROPIC_KEY_SDR_RESUMEN` | Resumen de reunión para WhatsApp |
| SDR | `sdr-respuestas-lemlist-amadriz` | `ANTHROPIC_KEY_SDR_RESPUESTAS` | Clasificación de respuestas de Lemlist |
| Reporting | `rep-insights-kam-ihincapie` | `ANTHROPIC_KEY_REP_KAM` | Insights KAM |
| Reporting | `rep-pantallazos-ihincapie` | `ANTHROPIC_KEY_REP_PANTALLAZOS` | Lectura de pantallazos de reuniones |
| Reporting | `rep-voz-mercado-ihincapie` | `ANTHROPIC_KEY_REP_VOZ_MERCADO` | Motivos de las llamadas (Pulso ABM → Voz del mercado) |
| Plataforma | `plat-config-cliente-jkarmy` | `ANTHROPIC_KEY_PLAT_CONFIG` | Config. Clay, textos de campaña, prompt de scoring |
