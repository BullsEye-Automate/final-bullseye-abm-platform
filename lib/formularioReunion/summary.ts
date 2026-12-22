import type Anthropic from "@anthropic-ai/sdk";
import { callClaude } from "@/lib/claude";
import { supabaseAdmin } from "@/lib/supabase";
import { loadIcpContent } from "@/lib/icpStore";
import { compactName } from "@/lib/academiaSdr/catalog";
import { fixWeekdays, weekdayEs } from "./weekday";
import { saveMeetingReport } from "./reportStore";

// Resumen enriquecido de una reunión agendada para el cliente: lo usan el
// Formulario de reuniones (SDR, mensaje de WhatsApp) y Oportunidades →
// Resumen de reunión (el KAM pega la reunión que mandó el SDR). La IA busca en
// la web la empresa del prospecto y arma sobre la empresa, contexto, sobre el
// contacto y por qué encaja con el cliente. El correo y el teléfono del
// prospecto NO se mandan a la IA: los pone el formulario o la página.
// Ver CLAUDE.md → "Formulario de reuniones".

export type SummaryInput = {
  cliente: string;
  empresa: string;
  pais: string;
  contacto: string;
  cargo: string;
  origen: string;
  industria: string;
  comentario: string;
  fecha_reunion: string;
};

// Formato del mensaje (2-dic-2026, ejemplo de BullsEye con Caja Arequipa / Ki):
// sobre la empresa, un bloque de contexto con título propio según lo que vende
// el cliente, sobre el contacto y por qué encaja con el cliente. Cada dato de
// la web lleva su fuente (solo URLs que la búsqueda web devolvió de verdad).
export type SourcedText = { texto: string; fuentes: string[] };

export type SummaryAi = {
  empresa: string; // nombre comercial ("Caja Arequipa")
  contacto: string; // nombre ordenado
  cargo: string; // sin repeticiones ni "en <empresa>"
  pais: string; // país del prospecto (para el mensaje pegado)
  fecha: string; // "18/12/2026" o "" (para el mensaje pegado)
  hora: string; // "10:45" (24 h) o ""
  // Lo que el SDR averiguó en el contacto (3-dic-2026, pedido de BullsEye):
  // necesidad, proyecto, proveedor actual, plazos, interés. Va antes de la
  // investigación web y alimenta "por qué encaja".
  lo_que_conto: string[];
  sobre_empresa: SourcedText; // párrafo: qué es, tamaño, posición
  contexto_titulo: string; // ej. "Contexto digital y de CX"
  contexto: SourcedText[]; // 2-4 viñetas del contexto relevante para el cliente
  sobre_contacto: SourcedText; // párrafo sobre su rol
  por_que_encaja: string; // párrafo: calce con el ICP y cómo abordar la reunión
};

const MAX_WEB_SEARCHES = 6;
const MAX_ROUNDS = 4; // pause_turn de la búsqueda web

// Costo (7-dic-2026, pedido de BullsEye: la tarea salía cara). Tres palancas
// que no cambian el mensaje:
// 1. Modelo fijo Sonnet 5.5 para este proceso (más barato que el modelo
//    general; RESUMEN_REUNION_MODEL lo cambia sin tocar el código).
// 2. Caché de prompt: cada búsqueda web vuelve a leer todo lo anterior
//    (instrucciones, ICP y resultados); con caché esa relectura cuesta 0,1x.
// 3. Investigación de la empresa guardada 30 días por cliente + empresa: una
//    segunda reunión con la misma cuenta no repite las búsquedas web.
const SUMMARY_MODEL = process.env.RESUMEN_REUNION_MODEL || "claude-sonnet-5-5";
const RESEARCH_TTL_MS = 30 * 86400000;
const RESEARCH_PREFIX = "resumen_reunion_research:v1:";

type Research = {
  empresa: string;
  contacto: string;
  sobre_empresa: SourcedText;
  contexto_titulo: string;
  contexto: SourcedText[];
  sobre_contacto: SourcedText;
  at: string;
};

function researchKey(clientKey: string, empresa: string): string | null {
  const co = compactName(empresa);
  return clientKey && co ? `${RESEARCH_PREFIX}${clientKey}:${co}` : null;
}

async function readResearch(key: string | null): Promise<Research | null> {
  if (!key) return null;
  try {
    const { data } = await supabaseAdmin()
      .from("allo_response_cache")
      .select("response, expires_at")
      .eq("cache_key", key)
      .maybeSingle();
    if (data && new Date(data.expires_at).getTime() > Date.now()) return data.response as Research;
  } catch (err) {
    console.error("Lectura de la investigación guardada falló, se sigue sin ella:", err);
  }
  return null;
}

async function writeResearch(key: string | null, r: Research): Promise<void> {
  if (!key || !r.sobre_empresa.texto) return;
  try {
    const { error } = await supabaseAdmin()
      .from("allo_response_cache")
      .upsert(
        { cache_key: key, response: r, expires_at: new Date(new Date(r.at).getTime() + RESEARCH_TTL_MS).toISOString() },
        { onConflict: "cache_key" }
      );
    if (error) console.error("No se pudo guardar la investigación de la empresa:", error.message);
  } catch (err) {
    console.error("No se pudo guardar la investigación de la empresa:", err);
  }
}

function researchBlock(r: Research, sameContact: boolean): string {
  const s = (t: SourcedText) => `${t.texto}${t.fuentes.length ? ` [fuentes: ${t.fuentes.join(" ")}]` : ""}`;
  const lines = [
    `Investigación web de ${r.empresa} ya hecha el ${r.at.slice(0, 10)} (úsala tal cual con sus fuentes; no vuelvas a buscar la empresa):`,
    `- Sobre la empresa: ${s(r.sobre_empresa)}`,
    `- ${r.contexto_titulo}:`,
    ...r.contexto.map((c) => `  - ${s(c)}`),
  ];
  if (sameContact && r.sobre_contacto.texto) lines.push(`- Sobre el contacto (${r.contacto}): ${s(r.sobre_contacto)}`);
  else lines.push(`- Del contacto de esta reunión no hay investigación: puedes buscar solo su rol profesional en la empresa.`);
  return lines.join("\n");
}

const SOURCED = {
  type: "object",
  additionalProperties: false,
  required: ["texto", "fuentes"],
  properties: {
    texto: { type: "string" },
    fuentes: {
      type: "array",
      items: { type: "string" },
      description: "URLs exactas (de los resultados de búsqueda) que respaldan el texto. 1 o 2.",
    },
  },
} as const;

const SUMMARY_TOOL = {
  name: "entregar_resumen",
  description:
    "Entrega el resumen final de la reunión para el mensaje de WhatsApp al cliente. Llamar una sola vez, al final, cuando ya terminaste de investigar.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["empresa", "contacto", "cargo", "pais", "fecha", "hora", "lo_que_conto", "sobre_empresa", "contexto_titulo", "contexto", "sobre_contacto", "por_que_encaja"],
    properties: {
      empresa: {
        type: "string",
        description: "Nombre comercial de la empresa del prospecto, bien escrito (ej. 'Caja Arequipa'). Sin razón social.",
      },
      contacto: {
        type: "string",
        description: "Nombre del contacto bien escrito (mayúsculas y tildes), sin agregar ni inventar nombres.",
      },
      cargo: {
        type: "string",
        description: "Cargo del contacto limpio: sin repeticiones y sin ' en <empresa>' al final.",
      },
      pais: { type: "string", description: "País del prospecto (ej. 'Perú'). Vacío si no se sabe." },
      fecha: { type: "string", description: "Fecha de la reunión en formato dd/mm/aaaa, o vacío si no aparece." },
      hora: { type: "string", description: "Hora de la reunión en formato 24 h HH:MM (ej. '10:45'), o vacío si no aparece." },
      lo_que_conto: {
        type: "array",
        items: { type: "string" },
        description:
          "1 a 5 viñetas (1 frase cada una, máx. 220 caracteres) con la información que el SDR obtuvo en el contacto con el prospecto: necesidad o dolor, proyecto o iniciativa en curso, solución o proveedor actual, plazos, presupuesto, quién más participa en la decisión, qué le interesó y qué espera de la reunión. Reescrita en tono profesional para el cliente, en tercera persona y sin inventar ni agregar nada que el SDR no haya dicho. Fuera: comentarios internos del SDR (dificultad para agendar, opiniones sobre la persona, notas de proceso), datos personales o sensibles, correos y teléfonos. Arreglo vacío si el SDR no dejó información del contacto.",
      },
      sobre_empresa: {
        ...SOURCED,
        description:
          "Párrafo de 2 a 3 frases (máx. 450 caracteres) con lo esencial verificado de la empresa: qué hace, posición en su mercado, tamaño con cifras recientes (cartera, ventas, empleados, clientes), reconocimientos relevantes. Texto vacío si no encontraste nada confiable.",
      },
      contexto_titulo: {
        type: "string",
        description:
          "Título corto del bloque de contexto, elegido según lo que vende el cliente (ej. 'Contexto digital y de CX', 'Contexto de datos y tecnología', 'Contexto de personas y talento').",
      },
      contexto: {
        type: "array",
        items: SOURCED,
        description:
          "2 a 4 viñetas (1 a 2 frases cada una, máx. 300 caracteres) con hechos recientes de la empresa que conectan con lo que vende el cliente: proyectos, canales, iniciativas, inversiones, premios, cambios regulatorios o de su industria. Solo hechos encontrados, con cifra o fecha cuando exista.",
      },
      sobre_contacto: {
        ...SOURCED,
        description:
          "1 a 2 frases sobre el rol profesional del contacto: qué área lidera y su peso en la decisión. Puedes usar información profesional pública de la persona en la empresa (eventos, notas de prensa, cargo); nada de su vida personal. Usa su primer nombre. Si no encontraste nada, dedúcelo del cargo y deja fuentes vacías.",
      },
      por_que_encaja: {
        type: "string",
        description:
          "Párrafo de 2 a 4 frases (máx. 500 caracteres): por qué la cuenta calza con el cliente según su ICP (industria, tamaño, país), cómo conecta lo que contó el prospecto al SDR (necesidad, proyecto, proveedor actual, plazos) con lo que ofrece el cliente que conecta con lo encontrado (nombrar sus servicios), qué tipo de perfil es el contacto (decisor, influenciador, usuario) y una recomendación concreta para la reunión (ej. a quién mapear o sumar).",
      },
    },
  },
} as const;

// Cliente de la app por el nombre que trae el formulario (Maestra).
async function findClient(name: string): Promise<{ id: string; name: string } | null> {
  const key = compactName(name);
  if (!key) return null;
  const { data } = await supabaseAdmin().from("clients").select("id, name, slug").eq("is_active", true);
  const rows = (data ?? []) as { id: string; name: string; slug: string | null }[];
  const scored = rows
    .map((r) => {
      const names = [compactName(r.name), compactName(r.slug ?? "")].filter(Boolean);
      const exact = names.includes(key);
      const prefix = names.some((n) => n.startsWith(key) || key.startsWith(n));
      return { r, score: exact ? 2 : prefix ? 1 : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  return { id: scored[0].r.id, name: scored[0].r.name };
}

// Reuniones recientes del mismo cliente (planilla de reuniones, últimos 180
// días): empresa, industria y cargo, para que la IA pueda sugerir cruzar
// aprendizajes con cuentas parecidas. Sin datos de contacto del prospecto.
async function recentMeetings(clientId: string, empresa: string): Promise<string> {
  const since = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
  const { data } = await supabaseAdmin()
    .from("meetings")
    .select("empresa, industria, contacto_cargo, fecha_reunion")
    .eq("client_id", clientId)
    .gte("fecha_reunion", since)
    .order("fecha_reunion", { ascending: false })
    .limit(150);
  const own = compactName(empresa);
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const r of (data ?? []) as { empresa: string | null; industria: string | null; contacto_cargo: string | null }[]) {
    const key = compactName(r.empresa ?? "");
    if (!key || key === own || seen.has(key)) continue;
    seen.add(key);
    lines.push(`- ${r.empresa}${r.industria ? ` (${r.industria})` : ""}${r.contacto_cargo ? ` · ${r.contacto_cargo}` : ""}`);
    if (lines.length >= 40) break;
  }
  return lines.join("\n");
}

async function clientContext(
  clientName: string,
  empresa: string
): Promise<{ id: string | null; text: string; meetings: string }> {
  try {
    const client = await findClient(clientName);
    if (!client) return { id: null, text: "", meetings: "" };
    const [icp, meetings] = await Promise.all([
      loadIcpContent(supabaseAdmin(), client.id, null).catch(() => ""),
      recentMeetings(client.id, empresa).catch(() => ""),
    ]);
    return { id: client.id, text: icp.trim().slice(0, 6000), meetings };
  } catch {
    return { id: null, text: "", meetings: "" };
  }
}

// Cliente elegido en la pestaña (Oportunidades → Resumen de reunión): ICP del
// cliente exacto, sin adivinar por nombre.
async function clientContextById(id: string, empresa: string): Promise<{ id: string | null; text: string; meetings: string }> {
  const [icp, meetings] = await Promise.all([
    loadIcpContent(supabaseAdmin(), id, null).catch(() => ""),
    recentMeetings(id, empresa).catch(() => ""),
  ]);
  return { id, text: icp.trim().slice(0, 6000), meetings };
}

function buildPrompt(input: SummaryInput, icp: string, meetings: string, pasted: boolean): string {
  const lines = pasted ? [
    `Cliente de BullsEye (quien vende): ${input.cliente}`,
    "",
    "Mensaje de la reunión tal como lo envió el SDR (de aquí salen empresa, país, contacto, cargo, fecha y hora; respeta esos datos; la información que el SDR obtuvo del prospecto va a lo_que_conto):",
    input.comentario?.trim() || "(vacío)",
  ] : [
    `Cliente de BullsEye (quien vende): ${input.cliente}`,
    `Empresa del prospecto: ${input.empresa}`,
    `País: ${input.pais}`,
    `Industria (según el SDR): ${input.industria || "—"}`,
    `Contacto: ${input.contacto}`,
    `Cargo: ${input.cargo}`,
    `Canal por el que se agendó: ${input.origen || "—"}`,
    // El día de la semana va calculado: el modelo lo calcula mal (3-dic-2026)
    `Fecha de la reunión: ${input.fecha_reunion ? `${weekdayEs(input.fecha_reunion)} ${input.fecha_reunion}`.trim() : "—"}`,
    "",
    "Información que el SDR obtuvo en el contacto con el prospecto (va a lo_que_conto y es la base del análisis):",
    input.comentario?.trim() || "(sin comentario)",
  ];
  if (icp) {
    lines.push("", `Contexto del cliente ${input.cliente} (ICP y propuesta de valor, extracto):`, icp);
  }
  if (meetings) {
    lines.push("", `Otras reuniones recientes de ${input.cliente} (empresa · industria · cargo):`, meetings);
  }
  return lines.join("\n");
}

const SYSTEM = `Eres analista de BullsEye, agencia de prospección B2B. Un SDR acaba de agendar una reunión para un cliente de BullsEye y hay que avisarle al cliente por WhatsApp con un mensaje que le dé contexto real de la cuenta para preparar la reunión.

Investiga en la web la empresa del prospecto: qué es, tamaño y cifras recientes, posición en su mercado, reconocimientos, y sus iniciativas recientes que tengan que ver con lo que vende el cliente (por ejemplo canales digitales, experiencia de cliente, datos, tecnología, talento). Puedes buscar también el rol profesional del contacto en la empresa (cargo, área, eventos o notas de prensa), nunca su vida personal. Haz búsquedas precisas y prefiere fuentes recientes (últimos 12-18 meses).

Reglas:
- Todo en español neutro, frases cortas, sin emojis ni markdown.
- No escribas el día de la semana de ninguna fecha (lunes, martes…): si necesitas una fecha, usa solo dd/mm/aaaa.
- No inventes: lo que no verificaste no va. Cada dato de la web lleva en "fuentes" la URL exacta de un resultado de búsqueda que lo respalda.
- Lo que el SDR averiguó en el contacto con el prospecto (necesidad, proyecto, proveedor actual, plazos, interés) es la información más valiosa: va en "lo_que_conto" sin perder ningún dato útil, orienta qué buscas en la web (por ejemplo, el proyecto o la herramienta que mencionó) y es la base de "por qué encaja". No lo contradigas con lo de la web: si algo no calza, quédate con lo que dijo el SDR.
- "Por qué encaja" se basa en el ICP y la propuesta de valor del cliente (su contexto), en lo que contó el prospecto al SDR y en lo que encontraste; nada genérico.
- El mensaje lo lee el cliente: nada de información personal o sensible del prospecto ni comentarios internos del SDR (cuánto costó agendar, opiniones sobre la persona, notas de proceso).
- Termina llamando a la herramienta entregar_resumen.`;

function textOf(content: Anthropic.ContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

export async function generateMeetingSummary(
  input: SummaryInput,
  userId: string | null,
  opts: { clientId?: string; pasted?: boolean } = {}
): Promise<SummaryAi> {
  const ctx = opts.clientId ? await clientContextById(opts.clientId, input.empresa) : await clientContext(input.cliente, input.empresa);
  // Investigación guardada de la misma empresa (no aplica al mensaje pegado:
  // ahí la empresa sale del texto).
  const clientKey = ctx.id ?? compactName(input.cliente);
  const rKey = opts.pasted ? null : researchKey(clientKey, input.empresa);
  const prev = await readResearch(rKey);
  const sameContact = !!prev && compactName(prev.contacto) === compactName(input.contacto);
  let prompt = buildPrompt(input, ctx.text, ctx.meetings, !!opts.pasted);
  const seen = new Set<string>();
  if (prev) {
    prompt += "\n\n" + researchBlock(prev, sameContact);
    for (const t of [prev.sobre_empresa, ...prev.contexto, prev.sobre_contacto]) for (const u of t.fuentes) seen.add(urlKey(u));
  }
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  // La versión _20260209 de la búsqueda web (filtrado dinámico) aún no está
  // tipada en el SDK instalado: se pasa tal cual. Con investigación guardada
  // solo se permite buscar el contacto nuevo.
  const searches = prev ? (sameContact ? 0 : 2) : MAX_WEB_SEARCHES;
  const tools = [
    ...(searches ? [{ type: "web_search_20260209", name: "web_search", max_uses: searches }] : []),
    SUMMARY_TOOL,
  ] as unknown as Anthropic.ToolUnion[];

  // Cada ronda se registra por separado en ai_usage_log (callClaude), con
  // sus búsquedas web (US$10 por 1.000). La reunión cuenta como unidad en la
  // primera ronda.
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await callClaude("sdr_resumen_reunion", {
      model: SUMMARY_MODEL,
      max_tokens: 12000,
      system: SYSTEM,
      tools,
      tool_choice: { type: "auto" },
      thinking: { type: "adaptive" } as unknown as Anthropic.ThinkingConfigParam,
      messages,
      // Caché automática del prompt (el SDK instalado aún no la tipa)
      ...({ cache_control: { type: "ephemeral" } } as object),
    }, {
      clientId: ctx.id,
      userId,
      units: round === 0 ? 1 : 0,
      metadata: { empresa: input.empresa, ronda: round + 1, investigacion_guardada: !!prev },
    });

    collectUrls(res.content, seen);
    if (res.stop_reason === "refusal") throw new Error("La IA no pudo generar el resumen");
    const call = res.content.find(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === SUMMARY_TOOL.name
    );
    if (call) {
      const out = normalize(call.input as SummaryAi, seen, input.fecha_reunion);
      const key = rKey ?? researchKey(clientKey, out.empresa);
      if (!prev || !sameContact) {
        await writeResearch(key, {
          empresa: out.empresa || input.empresa,
          contacto: out.contacto || input.contacto,
          sobre_empresa: out.sobre_empresa,
          contexto_titulo: out.contexto_titulo,
          contexto: out.contexto,
          sobre_contacto: out.sobre_contacto,
          // La investigación de la empresa vence 30 días después de hecha,
          // aunque se sume el contacto de otra reunión
          at: prev?.at ?? new Date().toISOString(),
        });
      }
      // Informe completo guardado para Peitho (ver reportStore.ts)
      await saveMeetingReport(clientKey, {
        client_id: ctx.id,
        cliente: input.cliente,
        empresa: out.empresa || input.empresa,
        contacto: out.contacto || input.contacto,
        cargo: out.cargo || input.cargo,
        pais: out.pais || input.pais,
        fecha_reunion: input.fecha_reunion || out.fecha,
        comentario_sdr: opts.pasted ? "" : input.comentario.trim(),
        informe: out,
        at: new Date().toISOString(),
      });
      return out;
    }
    if (res.stop_reason === "pause_turn") {
      // La búsqueda web pausó el turno: se devuelve tal cual para que siga.
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    // Terminó sin llamar a la herramienta: se le pide una vez más.
    messages.push({ role: "assistant", content: res.content.length ? res.content : textOf(res.content) || "…" });
    messages.push({ role: "user", content: "Entrega ahora el resumen llamando a entregar_resumen." });
  }
  throw new Error("La IA no entregó el resumen");
}

function clean(s: unknown, max: number): string {
  return String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

// URLs que devolvió la búsqueda web (resultados y citas): solo esas se
// aceptan como fuente, para que el mensaje no lleve links inventados.
function collectUrls(content: Anthropic.ContentBlock[], seen: Set<string>) {
  for (const b of content as unknown as Record<string, unknown>[]) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content as { url?: string }[]) if (r?.url) seen.add(urlKey(r.url));
    }
    if (b.type === "text" && Array.isArray(b.citations)) {
      for (const c of b.citations as { url?: string }[]) if (c?.url) seen.add(urlKey(c.url));
    }
  }
}

function urlKey(u: string): string {
  return u.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[#].*$/, "").replace(/\/+$/, "").toLowerCase();
}

function sourced(x: unknown, len: number, seen: Set<string>): SourcedText {
  const o = (x ?? {}) as Partial<SourcedText>;
  const fuentes = (Array.isArray(o.fuentes) ? o.fuentes : [])
    .map((u) => String(u ?? "").trim())
    .filter((u) => /^https?:\/\//i.test(u) && seen.has(urlKey(u)))
    .filter((u, i, a) => a.findIndex((v) => urlKey(v) === urlKey(u)) === i)
    .slice(0, 2);
  return { texto: clean(o.texto, len), fuentes };
}

function normalize(x: SummaryAi, seen: Set<string>, refDate = ""): SummaryAi {
  const year = +(/(\d{4})/.exec(refDate || String(x.fecha ?? ""))?.[1] ?? new Date().getFullYear());
  const out = normalizeRaw(x, seen);
  // Corrige cualquier día de la semana mal calculado junto a una fecha
  const fix = (t: string) => fixWeekdays(t, year);
  const fixS = (t: SourcedText) => ({ ...t, texto: fix(t.texto) });
  return {
    ...out,
    sobre_empresa: fixS(out.sobre_empresa),
    contexto: out.contexto.map(fixS),
    sobre_contacto: fixS(out.sobre_contacto),
    lo_que_conto: out.lo_que_conto.map(fix),
    por_que_encaja: fix(out.por_que_encaja),
  };
}

function normalizeRaw(x: SummaryAi, seen: Set<string>): SummaryAi {
  return {
    empresa: clean(x.empresa, 160),
    contacto: clean(x.contacto, 120),
    cargo: clean(x.cargo, 160),
    pais: clean(x.pais, 60),
    fecha: /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(clean(x.fecha, 20)) ? clean(x.fecha, 20) : "",
    hora: /^\d{1,2}:\d{2}$/.test(clean(x.hora, 10)) ? clean(x.hora, 10) : "",
    lo_que_conto: (Array.isArray(x.lo_que_conto) ? x.lo_que_conto : [])
      .map((t) => clean(t, 300).replace(/^[•\-–]\s*/, ""))
      .filter(Boolean)
      .slice(0, 5),
    sobre_empresa: sourced(x.sobre_empresa, 700, seen),
    contexto_titulo: clean(x.contexto_titulo, 80) || "Contexto de la cuenta",
    contexto: (Array.isArray(x.contexto) ? x.contexto : [])
      .map((b) => sourced(b, 500, seen))
      .map((b) => ({ ...b, texto: b.texto.replace(/^[•\-–]\s*/, "") }))
      .filter((b) => b.texto)
      .slice(0, 4),
    sobre_contacto: sourced(x.sobre_contacto, 500, seen),
    por_que_encaja: clean(x.por_que_encaja, 900),
  };
}
