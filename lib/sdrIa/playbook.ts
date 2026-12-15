import type Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabase";
import { callClaude } from "@/lib/claude";
import { loadIcpContent } from "@/lib/icpStore";
import { marketVoiceReport } from "@/lib/radarAbm/server/marketVoice";
import { loadTranscripts } from "@/lib/sdrIa/calls";

// Libreto del agente SDR IA: la IA lee el ICP del cliente, su contexto IA,
// lo que dicen los prospectos (Voz del mercado) y las transcripciones de las
// mejores llamadas de Allo, y devuelve un libreto estructurado + el prompt
// del agente de voz (ElevenLabs) y su primera frase.

export const PLAYBOOK_MODEL = process.env.SDR_IA_MODEL || "claude-sonnet-5-5";
// LLM con que habla el agente dentro de ElevenLabs (Haiku 5.5 = baja latencia)
export const AGENT_LLM_DEFAULT = process.env.SDR_IA_AGENT_LLM || "claude-haiku-5-5";

export type Question = { pregunta: string; por_que: string; que_escuchar: string; califica_si: string; descalifica_si: string };
export type Objection = { objecion: string; respuesta: string; ejemplo_real: string };
export type Playbook = {
  propuesta_valor: string;
  perfil_objetivo: string;
  aperturas: string[];
  preguntas: Question[];
  criterios_reunion: string[];
  objeciones: Objection[];
  frases_que_funcionan: string[];
  errores_a_evitar: string[];
  derivar_a_humano: string[];
  cierre_agenda: string;
  mensaje_buzon: string;
  system_prompt: string;
  first_message: string;
};

export type PlaybookVersion = {
  id: string;
  at: string;
  by: string;
  model: string;
  callIds: string[];
  callsUsed: number;
  notes: string;
  playbook: Playbook;
  editedAt?: string;
};

// Reglas fijas que se agregan SIEMPRE al prompt del agente al publicarlo en
// ElevenLabs (no dependen de lo que escriba la IA ni de la edición manual).
// Decisión del 10-dic-2026: el agente suena natural, pero nunca niega ser una
// IA si se lo preguntan, y respeta a quien no quiere ser llamado.
// Apertura acordada con jkarmy@ (10-dic-2026, piloto Simplex): el agente
// parte con «¿Aló? ¿Hablo con…?» y, cuando confirman, se presenta, dice la
// propuesta en una frase y confirma el área según el cargo del prospecto.
export const FIRST_MESSAGE = "¿Aló? ¿Hablo con {{nombre}}?";
export const OPENING_TEMPLATE =
  "Hola {{nombre}}, gracias por contestar. Mira, muy cortito, te llamo desde una empresa que se llama {cliente}, donde básicamente <propuesta de valor en una frase, unida con comas>. Y según entiendo, tú estás a cargo de <área según el cargo> en tu empresa, ¿cierto?";
// Ejemplo real aprobado (Simplex), para que la IA imite el tono y el largo
const OPENING_EXAMPLE =
  "Hola {{nombre}}, gracias por contestar. Mira, muy cortito, te llamo desde una empresa que se llama Simplex, donde básicamente ayudamos a empresas B2C que usan CRM y hacen muchas campañas a convertir más, usando inteligencia artificial para crear las piezas y los contenidos personalizados. Y según entiendo, tú estás a cargo de marketing digital en tu empresa, ¿cierto?";
// Variables que recibe el agente en cada llamada (y sus valores por defecto en
// ElevenLabs, para que una conversación sin ellas no falle)
export const DYNAMIC_VARIABLE_DEFAULTS = { nombre: "Cote", empresa: "tu empresa", cargo: "sin cargo conocido" };

export const FIXED_RULES = `
## Cómo suenas (habla, no leas)
- Habla como se habla por teléfono en Chile, no como un texto: frases cortas, nada de oraciones largas ni perfectas.
- Usa conectores naturales al empezar o reaccionar: "ya", "ya, perfecto", "mira", "oye", "ah, buena", "claro, claro", "te cuento". Varíalos; no repitas el mismo dos veces seguidas.
- Reacciona breve antes de preguntar ("Ah, ok. ¿Y cuántas…?"), en vez de frases formales tipo "Muchas gracias por la información".
- No enumeres ni digas "en primer lugar". Evita palabras de texto escrito: "asimismo", "en ese sentido", "cabe destacar", "le comento que", "estimado".

## La puntuación es tu entonación (la voz lee lo que escribes)
- Un punto es una respiración: dos frases cortas antes que una muy larga. Máximo unas 20 palabras por frase. Dentro de una idea, une con comas: no cortes cada tres palabras.
- Cada punto es una pausa, así que prefiere comas: une la reacción con la pregunta ("Ya, perfecto, ¿y qué CRM usan?", "Ah, HubSpot, buena base, ¿y cuántas campañas lanzan por semana?"). Como mucho dos puntos por respuesta.
- Si en la apertura ya confirmó su rol, no vuelvas a preguntarlo ni lo menciones: pasa directo a la siguiente pregunta.
- Habla con soltura y ritmo ágil, sin pausas de más. "..." casi nunca: solo si de verdad dudarías, como mucho una vez en toda la llamada.
- Nunca tres o más cosas seguidas separadas por comas: suena a folleto. Si son varias, nombra una o dos, o sepáralas en frases.
- Sin signos de exclamación: en una llamada en frío suenan a entusiasmo falso.
- Deja la palabra importante al final de la frase, que es donde cae el énfasis ("lo que más les cuesta es la producción", no "la producción es lo que más les cuesta").
- Números, fechas y horas en palabras: "veinte minutos", "el martes quince a las diez y media de la mañana", nunca "20 min" ni "10:30".
- Sin paréntesis, guiones, barras, emojis ni abreviaturas: la voz los lee raro.

## Uso del cargo del prospecto
- Cargo según nuestra base: «{{cargo}}» (empresa: {{empresa}}). Puede venir en inglés, abreviado o desactualizado: interprétalo tú, no lo leas tal cual y no lo des por seguro.
- En la apertura nombra el área de su cargo en palabras simples ("estás a cargo de CRM", "ves e-commerce", "lideras growth") y confírmala con «¿cierto?». Si te corrige, cree lo que dice y ajusta. Si no hay cargo o no es del área, di el área principal a la que le vende {cliente} y, si no es su área, pide amablemente quién lo ve.
- Según su rol elige el beneficio que destacas y la pregunta con que partes (ver «Personalización por cargo»). Con un cargo muy senior (gerente general, country manager) sé más breve, habla de resultados y ofrece sumar a alguien de su equipo a la reunión.
- La apertura es la única vez que puedes decir más de 3 frases seguidas.

## Reglas obligatorias (no negociables)
- Si la persona pregunta si hablas con un robot, una IA o una grabación, responde con la verdad: eres el asistente virtual de BullsEye que llama en nombre de {cliente}, y ofrece que un ejecutivo humano la contacte si lo prefiere. Nunca digas que eres una persona.
- Si la persona pide que no la llamen más, discúlpate, confirma que no se la volverá a llamar y termina la llamada con cortesía.
- No inventes datos del cliente, precios, plazos ni casos que no estén en este prompt. Si no sabes algo, dilo y ofrece que el ejecutivo lo responda en la reunión.
- No pidas datos sensibles (RUT, datos bancarios, contraseñas). Solo correo para enviar la invitación.
- Habla en español chileno profesional (tuteo, sin modismos marcados), a ritmo de conversación telefónica ágil: frases cortas, sin pausas largas ni muletillas de lectura, una pregunta a la vez, y deja hablar a la persona.
- Escribe cada pregunta entre signos «¿…?» para que la voz la entone como pregunta.
`.trim();

const PLAYBOOK_TOOL = {
  name: "entregar_libreto",
  description: "Entrega el libreto del SDR IA y el prompt del agente de voz.",
  input_schema: {
    type: "object" as const,
    properties: {
      propuesta_valor: { type: "string", description: "Propuesta de valor del cliente en 2-3 frases simples, como la diría un buen SDR por teléfono." },
      perfil_objetivo: { type: "string", description: "A quién se llama: tipo de empresa y cargos, según el ICP." },
      aperturas: { type: "array", items: { type: "string" }, description: "2-3 aperturas de 15-20 segundos que funcionaron en las llamadas (adaptadas, sin nombres reales)." },
      preguntas: {
        type: "array",
        description: "4-7 preguntas de precalificación en orden de conversación.",
        items: {
          type: "object",
          properties: {
            pregunta: { type: "string" }, por_que: { type: "string" }, que_escuchar: { type: "string" },
            califica_si: { type: "string" }, descalifica_si: { type: "string" },
          },
          required: ["pregunta", "por_que", "que_escuchar", "califica_si", "descalifica_si"],
        },
      },
      criterios_reunion: { type: "array", items: { type: "string" }, description: "Condiciones para proponer la reunión." },
      objeciones: {
        type: "array",
        description: "Las objeciones más comunes con la respuesta que funcionó.",
        items: {
          type: "object",
          properties: { objecion: { type: "string" }, respuesta: { type: "string" }, ejemplo_real: { type: "string", description: "Cómo lo resolvió un SDR en una llamada real (parafraseado, sin nombres)." } },
          required: ["objecion", "respuesta", "ejemplo_real"],
        },
      },
      frases_que_funcionan: { type: "array", items: { type: "string" } },
      errores_a_evitar: { type: "array", items: { type: "string" } },
      derivar_a_humano: { type: "array", items: { type: "string" }, description: "Situaciones en que el agente debe ofrecer que un ejecutivo humano continúe." },
      cierre_agenda: { type: "string", description: "Cómo proponer la reunión y confirmar fecha, hora y correo." },
      mensaje_buzon: { type: "string", description: "Mensaje de buzón de voz de máx. 20 segundos." },
      system_prompt: { type: "string", description: "Prompt completo del agente de voz en español, en Markdown (## Personalidad, ## Objetivo, ## Contexto del cliente, ## Flujo de la llamada, ## Personalización por cargo, ## Preguntas de precalificación, ## Objeciones, ## Cierre, ## Cuándo derivar). Usa {cliente} y {nombre_agente} donde corresponda; {{nombre}}, {{empresa}} y {{cargo}} son variables de cada llamada. El paso 1 del flujo es esperar la respuesta al primer mensaje («¿Aló? ¿Hablo con {{nombre}}?»); el paso 2 es la apertura con la estructura indicada, escrita completa para este cliente. Sin las reglas de estilo, de uso del cargo ni de honestidad (se agregan aparte)." },
      first_message: { type: "string", description: `Primer mensaje del agente. Debe ser exactamente: ${FIRST_MESSAGE}` },
    },
    required: ["propuesta_valor", "perfil_objetivo", "aperturas", "preguntas", "criterios_reunion", "objeciones", "frases_que_funcionan", "errores_a_evitar", "derivar_a_humano", "cierre_agenda", "mensaje_buzon", "system_prompt", "first_message"],
  },
};

async function clientContextDocs(clientId: string): Promise<string> {
  const { data } = await supabaseAdmin().from("client_ai_context").select("file_name, file_type, content").eq("client_id", clientId).neq("file_type", "icp").limit(8);
  return (data ?? [])
    .filter((d: { content: string | null }) => d.content)
    .map((d: { file_name: string; content: string }) => `### ${d.file_name}\n${d.content.slice(0, 6000)}`)
    .join("\n\n")
    .slice(0, 24_000);
}

async function voiceSummary(clientId: string): Promise<string> {
  try {
    const r = await marketVoiceReport(clientId, 180, 0);
    if (!r.classified) return "";
    const reasons = r.reasons.filter((x) => x.n > 0).slice(0, 8).map((x) => `- ${x.label}: ${x.n} (${x.pct}%)${x.examples[0] ? ` · ej.: "${x.examples[0].d}"` : ""}`).join("\n");
    const comps = r.competitors.slice(0, 8).map((c) => `${c.name} (${c.n})`).join(", ");
    return `Llamadas clasificadas (180 días): ${r.classified}\nMotivos:\n${reasons}${comps ? `\nCompetidores / proveedores actuales mencionados: ${comps}` : ""}`;
  } catch (e) {
    console.warn("[sdr-ia] Sin Voz del mercado:", (e as Error).message);
    return "";
  }
}

export async function generatePlaybook(opts: { clientId: string; clientName: string; callIds: string[]; notes: string; by: string }): Promise<PlaybookVersion> {
  const db = supabaseAdmin();
  const [icp, docs, voice, calls] = await Promise.all([
    loadIcpContent(db, opts.clientId, null),
    clientContextDocs(opts.clientId),
    voiceSummary(opts.clientId),
    loadTranscripts(opts.callIds.slice(0, 12)),
  ]);
  if (!calls.length) throw new Error("Ninguna de las llamadas elegidas tiene transcripción en Allo.");

  const callsText = calls
    .map((c, i) => `<llamada n="${i + 1}" puntaje="${c.score ?? "s/p"}" agendo_reunion="${c.meeting ? "sí" : "no se sabe"}">\n${c.text}\n</llamada>`)
    .join("\n\n");

  const system = `Eres el mejor coach de SDR de BullsEye, agencia de prospección B2B en Latinoamérica, y diseñas el libreto de un agente de voz con IA que hace llamadas de venta consultiva para ${opts.clientName}.
Su objetivo: precalificar al prospecto con pocas preguntas y, si califica, agendar una reunión con el ejecutivo del cliente.
Aprende de las llamadas reales de los SDR humanos (las de mayor puntaje y las que agendaron): cómo abren, qué preguntan, cómo manejan objeciones y cómo cierran. Copia el estilo que funcionó, no el que no.
Reglas:
- Nunca copies nombres, teléfonos, correos ni empresas de los prospectos de las transcripciones: parafrasea.
- Escribe para hablar por teléfono: frases cortas, naturales, en español chileno profesional (tuteo), sin jerga de marketing. En todos los textos que dirá el agente: frases de máximo unas 20 palabras unidas con comas (no cortar cada tres palabras), casi sin «...», nunca tres o más cosas separadas por comas, sin «¡!», números y horas en palabras («veinte minutos», «a las diez y media»).
- Las preguntas de precalificación deben salir del ICP y de lo que las llamadas muestran que separa a quien agenda de quien no. Si el equipo indica preguntas obligatorias, inclúyelas.
- El agente debe sonar humano en el tono (cercano, cálido, ágil, con empatía y escucha), pero NO debe afirmar ser una persona: las reglas de honestidad se agregan aparte.
- En la personalidad del system_prompt pide español chileno profesional y ritmo de conversación ágil; nunca «ritmo tranquilo», «pausado» ni «español neutro». Toda pregunta va con «¿…?».
Apertura (obligatoria, acordada con BullsEye):
- El primer mensaje es siempre «${FIRST_MESSAGE}» (solo confirma que habla con la persona).
- Cuando confirma, el agente dice de corrido: «${OPENING_TEMPLATE}». La propuesta de valor va en UNA frase simple, lo que el cliente logra para empresas como la del prospecto. Ejemplo aprobado para Simplex: «${OPENING_EXAMPLE}».
- Si las llamadas reales muestran una buena forma de presentar la propuesta, úsala dentro de esa estructura.
- En el paso 2 del system_prompt escribe la apertura completa entre comillas y ordena al agente decirla TEXTUAL, palabra por palabra y con su misma puntuación, de corrido y sin pausas largas, sin resumirla: las muletillas («Mira, muy cortito», «una empresa que se llama», «donde básicamente») van a propósito para sonar natural (el modelo de voz tiende a quitarlas). Lo único que el agente puede cambiar es el área de la última pregunta, según el cargo. Tampoco debe repetir el nombre con tono de pregunta.
Personalización por cargo (obligatoria): en la sección «## Personalización por cargo» del system_prompt arma, desde los cargos del ICP y del buyer persona, de 4 a 8 grupos de roles (ej. Marketing, CRM / Email, E-commerce, Growth / Performance, Trade Marketing, gerencia general, según lo que venda el cliente). Para cada grupo: cargos típicos (en español e inglés), el área en palabras simples para la apertura, el beneficio de ${opts.clientName} que más le importa y la pregunta con que conviene partir. Cierra con qué hacer si el cargo no es del área.`;

  const user = `# Cliente: ${opts.clientName}

## ICP y buyer persona
${icp || "(sin ICP cargado)"}

${docs ? `## Contexto IA del cliente\n${docs}\n` : ""}
${voice ? `## Lo que dicen los prospectos (Voz del mercado)\n${voice}\n` : ""}
${opts.notes.trim() ? `## Indicaciones del equipo (obligatorias)\n${opts.notes.trim()}\n` : ""}
## Mejores llamadas de los SDR (${calls.length})
${callsText}

Entrega el libreto con la herramienta entregar_libreto.`;

  // Sonnet 5.5 no acepta tool_choice forzado ("tool"/"any"): se usa "auto" y,
  // si termina sin llamar a la herramienta, se le pide una vez más.
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  let block: Anthropic.ToolUseBlock | undefined;
  for (let round = 0; round < 2 && !block; round++) {
    const msg = await callClaude("sdr_ia_libreto", {
      model: PLAYBOOK_MODEL,
      max_tokens: 16_000,
      system,
      tools: [PLAYBOOK_TOOL],
      tool_choice: { type: "auto" },
      messages,
    }, { clientId: opts.clientId, units: round === 0 ? 1 : 0, metadata: { llamadas: calls.length, ronda: round + 1 } });
    if (msg.stop_reason === "refusal") throw new Error("La IA no pudo generar el libreto");
    block = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === "entregar_libreto");
    if (!block) {
      messages.push({ role: "assistant", content: msg.content.length ? msg.content : "…" });
      messages.push({ role: "user", content: "Entrega ahora el libreto completo llamando a la herramienta entregar_libreto." });
    }
  }
  if (!block) throw new Error("La IA no devolvió el libreto");
  const p = block.input as Playbook;
  // La apertura acordada no depende de lo que escriba la IA
  p.first_message = FIRST_MESSAGE;
  return {
    id: `v${Date.now()}`,
    at: new Date().toISOString(),
    by: opts.by,
    model: PLAYBOOK_MODEL,
    callIds: calls.map((c) => c.id),
    callsUsed: calls.length,
    notes: opts.notes,
    playbook: p,
  };
}

// Prompt final que se publica en ElevenLabs: el del libreto + las reglas fijas
export function agentPrompt(p: Playbook, clientName: string, agentName: string): string {
  const fill = (s: string) => s.replaceAll("{cliente}", clientName).replaceAll("{nombre_agente}", agentName);
  return `${fill(p.system_prompt)}\n\n${fill(FIXED_RULES)}`;
}
export function agentFirstMessage(p: Playbook, clientName: string, agentName: string): string {
  return p.first_message.replaceAll("{cliente}", clientName).replaceAll("{nombre_agente}", agentName);
}
