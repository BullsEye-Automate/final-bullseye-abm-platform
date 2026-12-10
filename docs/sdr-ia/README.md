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
- Voz: **«Camila – SDR Chile»** (`CKsB2R4JCM1m6U7EAtzQ`), diseñada con Voice Design: mujer chilena ~32 años, ejecutiva B2B, cálida, acento chileno suave. Elegida por tono; a jkarmy@ le pareció pausada y algo robótica en la muestra y pidió más calidez → se corrigió con los ajustes de abajo y el prompt. Si sigue fría: nueva tanda de Voice Design «más cálida, sonriente, cercana» y comparar.
- Voz (TTS): velocidad **1,08**, estabilidad **0,40** (más entonación; las preguntas suben), similitud 0,75.
- Turnos: «Mmm, ya…» / «Claro…» / «A ver…» si la IA tarda > 2 s; «ajá, ya, mmm, claro, ok, okey, ah, mm, aja» no la interrumpen; corta tras 30 s de silencio; aviso de ruido en español.
- Oído (ASR): palabras clave Simplex, CRM, HubSpot, Salesforce, Pipedrive, Zoho, Excel, planilla, BullsEye.
- Herramientas: cortar llamada; buzón de voz con mensaje honesto («soy Camila, asistente virtual de BullsEye, te llamaba de parte de Simplex…»).
- Prompt: español chileno profesional (tuteo), ritmo ágil y cálido, preguntas con «¿…?», no repite el saludo del primer mensaje. La generación del portal ya pide este estilo.
- Números: el chileno (SIP, «Cote») **solo recibe**; el +1 775 (Twilio, «weCAD US») sí llama → sirve para probar, no para prospectos chilenos (baja contestación).
- Agentes antiguos de 2025 sin uso: BullsEye Agent, Nisum, weCAD4You, Fintual Test, Jaime - Omnitok, test, Support agent.

## Pendientes / próximos pasos

1. Probar a Camila (navegador o «Llamarme ahora») y afinar velocidad, calidez y entonación con lo que diga jkarmy@.
2. Medir el costo real por minuto y por reunión agendada con las primeras conversaciones.
3. Generar un libreto nuevo en el portal (ya sale en chileno) antes de volver a usar «Actualizar agente».
4. Pruebas automáticas en ElevenLabs antes de llamar prospectos: «¿eres un robot?», «no me llames», prospecto molesto, no es la persona, pide precio.
5. Número chileno con llamada saliente (Twilio o habilitar salida en el SIP).
6. Etapa siguiente para llamar prospectos: lista de contactos, horarios, registro en HubSpot, agendamiento real y paso a humano.
