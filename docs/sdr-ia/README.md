# SDR IA — notas del laboratorio (jkarmy@)

> Bitácora de decisiones del agente de voz SDR IA. Léela al empezar una sesión nueva sobre este tema.
> Módulo privado: solo jkarmy@ (`lib/sdrIa/access.ts`). No ampliar el acceso sin que lo pida jkarmy@.

## Visión

«Army of One»: la IA recomienda empresas y contactos, escribe, llama y agenda reuniones, con apoyo humano. El SDR IA es la pieza de llamadas: venta consultiva que aprende del ICP del cliente y de las llamadas con mejor puntaje de Allo, precalifica y lleva a reunión. Piloto: **Simplex** (pregunta obligatoria: si usan CRM y cuál, o planillas).

## Regla de honestidad (decisión de base, no negociable)

El agente suena natural y humano en el tono, pero **nunca dice ser una persona**: si le preguntan, responde que es el asistente virtual de BullsEye que llama en nombre del cliente y ofrece un ejecutivo humano. Respeta «no me llamen», no inventa datos ni precios, no pide datos sensibles (solo correo). Estas reglas van siempre al final del prompt (`FIXED_RULES` en `lib/sdrIa/playbook.ts`). Tampoco se usan voces clonadas de personas reales (José Antonio Karmy, Jaime Guajardo) sin su permiso explícito: el agente podría pasar por esa persona.

## Cómo funciona (portal)

`/laboratorio/sdr-ia` → (1) elige las mejores llamadas de Allo del cliente, (2) la IA arma el libreto (`sdr_ia_libreto`, Sonnet 5.5 con `tool_choice: auto` porque no acepta herramienta forzada), editable y con versiones, (3) crea / actualiza el agente en ElevenLabs y hace una llamada de prueba. Código en `lib/sdrIa/`, API `app/api/sdr-ia/route.ts`, guardado en `allo_response_cache` (`sdr_ia:*`).

- «Actualizar agente con esta versión» manda **prompt, primer mensaje, voz, modelo TTS (`eleven_v4_turbo`), `turn_timeout` 7 y duración máx. 600 s**. No toca el resto de los ajustes de abajo. Ojo: si el prompt se editó directo en ElevenLabs, ese botón lo pisa con el libreto guardado en el portal.
- La prueba solo ofrece números de ElevenLabs con llamada saliente (`supports_outbound`).

## ElevenLabs (estado al 10-dic-2026)

- Cuenta: plan **Starter**, 40.000 créditos/mes (renueva el 10 de cada mes), 6 conversaciones simultáneas, recarga automática apagada. Conectada también como conector de claude.ai (Claude puede leer costos y configurar).
- Agente: **«SDR IA · SIMPLEX»** (`agent_3101m9g6e5rmfm2a6fvayvg0geeb`), LLM `claude-haiku-5-5`, idioma `es`.
- Voz: **«Catalina – Español Chileno»** (`6Gr4AVmTax1pMJO0lHRK`, biblioteca de ElevenLabs: locutora chilena real que publicó su voz para este uso; elegida por jkarmy@ el 10-dic-2026 entre 5 voces chilenas). Es la voz por defecto del laboratorio (`DEFAULT_VOICE_ID` en `lib/sdrIa/elevenlabs.ts`, `SDR_IA_VOICE_ID` la cambia) y el laboratorio muestra la voz que está viva en ElevenLabs, así «Actualizar agente» no vuelve a una anterior. Antes: «Camila – SDR Chile» (`CKsB2R4JCM1m6U7EAtzQ`, Voice Design): sonaba a doblaje neutro, pausada y robótica aun con ajustes; las voces diseñadas no suenan chilenas.
- Voz (TTS): velocidad **1,2** (el máximo de ElevenLabs), estabilidad **0,40**, similitud **0,80** (con voz real se sube para no perder el acento). «Actualizar agente» los manda siempre (`VOICE_SETTINGS`).
- Turnos: «Mmm, ya…» / «Claro…» / «A ver…» si la IA tarda > 2 s; «ajá, ya, mmm, claro, ok, okey, ah, mm, aja» no la interrumpen; corta tras 30 s de silencio; aviso de ruido en español.
- Oído (ASR): palabras clave Simplex, CRM, HubSpot, Salesforce, Pipedrive, Zoho, Excel, planilla, BullsEye.
- Herramientas: cortar llamada; buzón de voz con mensaje honesto («soy Camila, asistente virtual de BullsEye, te llamaba de parte de Simplex…»).
- Prompt: español chileno profesional (tuteo), ritmo ágil y cálido, preguntas con «¿…?», sección «Cómo suenas (habla, no leas)» (conectores «ya», «mira», «oye», reacciones cortas, sin palabras de texto escrito). La generación del portal también arma la apertura y la personalización por cargo (`lib/sdrIa/playbook.ts`: `FIRST_MESSAGE` fijo «¿Aló? ¿Hablo con {{nombre}}?», `OPENING_TEMPLATE` con el ejemplo de Simplex, sección «## Personalización por cargo» por cliente desde el ICP) y agrega siempre, al publicar, los bloques fijos «Cómo suenas» y «Uso del cargo del prospecto» antes de las reglas de honestidad (`FIXED_RULES`). «Actualizar agente» manda además los valores por defecto de las variables (`DYNAMIC_VARIABLE_DEFAULTS`). La apertura va TEXTUAL en el prompt (con «una empresa que se llama» y «donde básicamente»): el modelo de voz las quitaba si solo era una base. Un libreto generado antes del 10-dic-2026 trae el saludo antiguo: generar uno nuevo antes de actualizar el agente.
- **Apertura de Simplex (10-dic-2026, definida por jkarmy@):** primer mensaje «¿Aló? ¿Hablo con {{nombre}}?»; al confirmar: «Hola {{nombre}}, gracias por contestar. Mira, muy cortito. Te llamo desde una empresa que se llama Simplex, donde básicamente ayudamos a empresas B2C que usan CRM y hacen muchas campañas a convertir más. Usando inteligencia artificial para crear las piezas y los contenidos personalizados. Y según entiendo, tú estás a cargo de marketing digital en tu empresa, ¿cierto?».
- **Prosodia (10-dic-2026):** la entonación sale sobre todo del texto, no de los ajustes de la voz: el modelo lee la puntuación como tiempos. Reglas fijas en `FIXED_RULES` («La puntuación es tu entonación»): punto = respiración, «...» = medio tiempo, nunca tres cosas separadas por comas, sin «¡!», palabra importante al final, números y horas en palabras, sin paréntesis ni abreviaturas. **Ajuste del mismo día** (jkarmy@: sonaba lenta y con muchas pausas): frases de hasta unas 20 palabras unidas con comas, «...» casi nunca (máx. una vez por llamada), apertura de corrido sin «...» y velocidad 1,2.
- **Personalización por cargo:** variable dinámica `{{cargo}}` (junto a `{{nombre}}` y `{{empresa}}`; valores por defecto en el agente para que no falle si falta). El prompt traduce el cargo a un área en palabras simples para la pregunta final de la apertura, elige el beneficio y el orden de las preguntas (Marketing, CRM / Email, E-commerce, Growth / Performance, Trade Marketing, Contenido, gerencia general, fuera de marketing). Lo confirma con «¿cierto?» y si la persona lo corrige, ajusta. El laboratorio manda el cargo en la prueba del navegador y en «Llamarme ahora» (campo «Cargo» del prospecto de prueba); en la etapa de prospectos saldrá del cargo de HubSpot.
- Números: el chileno (SIP, «Cote») **solo recibe**; el +1 775 (Twilio, «weCAD US») sí llama → sirve para probar, no para prospectos chilenos (baja contestación).
- Agentes antiguos de 2025 sin uso: BullsEye Agent, Nisum, weCAD4You, Fintual Test, Jaime - Omnitok, test, Support agent.

## Objetivo de la llamada y agenda real (10-dic-2026, pedido de jkarmy@)

- **Objetivo:** agendar una reunión de 20–30 min con quien recibe en el cliente (Simplex: Mario Ojeda) «para contarle un poco más sobre cómo podemos ayudar a su empresa», **sin presionar**: se ofrece tras 2–3 respuestas que muestran calce y se insiste a lo más una vez.
- **Agenda real = Google Calendar compartido** (decisión de jkarmy@): el cliente comparte su calendario con la cuenta de servicio de BullsEye (`client_email` de `GOOGLE_SERVICE_ACCOUNT_JSON`) con permiso «Hacer cambios en eventos». Sin delegación de dominio. Requiere la Google Calendar API habilitada en el proyecto de la cuenta de servicio.
- **Laboratorio → «4. Agenda del cliente»:** correo del calendario, quién recibe, copia, link fijo de la reunión, duración, horario (por defecto 9–18) y días hábiles ofrecidos; «Probar» lee los horarios libres; «Conectar agenda al agente» crea en ElevenLabs el secreto y las herramientas webhook `consultar_disponibilidad` / `agendar_reunion`, las suma al agente (sin quitar las que tiene) y agrega al prompt el bloque «Agenda real de <quien recibe>» entre `<!-- agenda:inicio -->` y `<!-- agenda:fin -->` (quita la línea antigua «no tienes acceso a la agenda»). «Actualizar agente» mantiene el bloque y las herramientas si la agenda está conectada.
- **Webhooks** (`/api/sdr-ia/tools/disponibilidad` y `/agendar`, `?client_id=`): públicos en `middleware.ts` porque validan `x-sdr-ia-key` = clave que genera la app (`sdr_ia:tool_secret`) y que ElevenLabs guarda como secreto; sin ella, 404. Disponibilidad: días hábiles de Chile desde mañana (nunca el mismo día), 10 min de margen con cada evento, propone dos (una de mañana y una de tarde, en días distintos) + otras por día; acepta `dia` y `franja`. Agendar: vuelve a revisar que el horario siga libre (si no, `ocupado` + opciones nuevas), crea el evento en el calendario **sin invitados** (Google no deja a una cuenta de servicio invitar sin delegación) con los datos del prospecto en la descripción, y manda la invitación al prospecto por correo con `.ics` (Resend, remitente `SDR_IA_MAIL_FROM` → `CELULAS_ALERTS_FROM`, copia y respuestas a quien recibe). El correo dice que la coordinó un asistente de IA.
- Guardado: `sdr_ia:calendar:<cliente>` (configuración), `sdr_ia:calendar_link:<cliente>` (ids del secreto y herramientas), `sdr_ia:bookings:<cliente>` (últimas 100 reuniones agendadas; el laboratorio muestra las 20 últimas). Código en `lib/sdrIa/calendar.ts` y `lib/sdrIa/calendarTools.ts`; pruebas en `tests/sdrIa/`.

## Pendientes / próximos pasos

1. Probar a Camila (navegador o «Llamarme ahora») y afinar velocidad, calidez y entonación con lo que diga jkarmy@.
2. Medir el costo real por minuto y por reunión agendada con las primeras conversaciones.
3. Generar un libreto nuevo en el portal (ya sale en chileno) antes de volver a usar «Actualizar agente».
4. Pruebas automáticas en ElevenLabs antes de llamar prospectos: «¿eres un robot?», «no me llames», prospecto molesto, no es la persona, pide precio.
5. Número chileno con llamada saliente (Twilio o habilitar salida en el SIP).
6. Etapa siguiente para llamar prospectos: lista de contactos, horarios, registro en HubSpot (y de la reunión agendada en la planilla de reuniones) y paso a humano.
7. Que Mario comparta su Google Calendar con la cuenta de servicio y conectar la agenda desde el laboratorio.

- **Llamadas de Allo guardadas (10-dic-2026, pedido de jkarmy@):** la lista de llamadas de cada cliente y período queda en `sdr_ia:calls:v2:<client_id>:<días>` (1 año) y la página la muestra al instante; Allo solo se vuelve a leer con «Releer Allo» o, la primera vez, si el cliente no tiene ni lista ni libreto. El libreto, el agente y la agenda cargan sin esperar a Allo (`GET /api/sdr-ia` ya no lee Allo; `?part=calls` sí). Vienen marcadas las llamadas del último libreto y sus indicaciones. Leer Allo no usa IA: la IA solo se cobra al generar un libreto.
