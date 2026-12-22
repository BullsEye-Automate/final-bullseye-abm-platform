// Aprendizajes del mercado: analiza las respuestas de Lemlist del cliente y
// genera items individuales que la IA puede usar para mejorar los mensajes.
//
// Cada item: { id, observacion, sugerencia, basado_en, fecha, activo }
// Guardado en allo_response_cache `market_learnings:<client_id>` (sin migración).
// Solo se generan si hay ≥ MIN_REPLIES respuestas del cliente en la tabla
// lemlist_replies.
import type Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabase";
import { callClaude, CLAUDE_MODEL } from "@/lib/claude";

const ML_PROCESS = "cont_market_learnings" as const;
const MIN_REPLIES = 5;         // mínimo de respuestas para generar aprendizajes
const MAX_REPLIES = 200;       // máximo que se le envía a la IA
const CACHE_DAYS = 3650;       // los items quedan indefinidamente hasta archivar

export type LearningItem = {
  id: string;             // uuid simple
  observacion: string;    // qué se detectó (patrón en las respuestas)
  sugerencia: string;     // qué cambiar o incluir en los mensajes
  basado_en: number;      // cantidad de respuestas que respaldaron el patrón
  fecha: string;          // ISO date de cuando se generó
  activo: boolean;        // si se inyecta en el prompt
};

export type LearningsData = {
  items: LearningItem[];
  generated_at: string | null;
  total_replies_analyzed: number;
};

const cacheKey = (clientId: string) => `market_learnings:${clientId}`;

// ── Leer desde caché ──────────────────────────────────────────────────────────

export async function getLearnings(clientId: string): Promise<LearningsData> {
  const { data } = await supabaseAdmin()
    .from("allo_response_cache")
    .select("response")
    .eq("cache_key", cacheKey(clientId))
    .maybeSingle();
  if (!data?.response) return { items: [], generated_at: null, total_replies_analyzed: 0 };
  return data.response as LearningsData;
}

// ── Guardar al caché ──────────────────────────────────────────────────────────

async function saveLearnings(clientId: string, learnings: LearningsData): Promise<void> {
  const expires = new Date();
  expires.setDate(expires.getDate() + CACHE_DAYS);
  await supabaseAdmin().from("allo_response_cache").upsert({
    cache_key: cacheKey(clientId),
    response: learnings,
    expires_at: expires.toISOString(),
  }, { onConflict: "cache_key" });
}

// ── Actualizar estado (activo/archivado) de un item ───────────────────────────

export async function toggleLearningItem(
  clientId: string,
  itemId: string,
  activo: boolean,
): Promise<LearningsData> {
  const data = await getLearnings(clientId);
  data.items = data.items.map((it) => it.id === itemId ? { ...it, activo } : it);
  await saveLearnings(clientId, data);
  return data;
}

// ── Eliminar un item ──────────────────────────────────────────────────────────

export async function deleteLearningItem(
  clientId: string,
  itemId: string,
): Promise<LearningsData> {
  const data = await getLearnings(clientId);
  data.items = data.items.filter((it) => it.id !== itemId);
  await saveLearnings(clientId, data);
  return data;
}

// ── Generar aprendizajes con IA ───────────────────────────────────────────────

export async function generateLearnings(
  clientId: string,
  clientName: string,
): Promise<{ data: LearningsData; skipped?: string }> {
  const db = supabaseAdmin();

  // Leer respuestas del cliente (descartamos fuera_oficina y baja: no dan señal)
  const { data: rows } = await db
    .from("lemlist_replies")
    .select("category, summary, reply_text, campaign_name, channel, replied_at")
    .eq("client_id", clientId)
    .not("category", "in", '("fuera_oficina","baja","sin_texto")')
    .order("replied_at", { ascending: false })
    .limit(MAX_REPLIES);

  const replies: Array<{ category: string; summary: string | null; reply_text: string | null; campaign_name: string | null; channel: string | null; replied_at: string | null }> = rows ?? [];

  if (replies.length < MIN_REPLIES) {
    return {
      data: await getLearnings(clientId),
      skipped: `Solo hay ${replies.length} respuesta(s) clasificadas (mínimo ${MIN_REPLIES}). Se necesitan más antes de generar aprendizajes.`,
    };
  }

  // Preparar resumen para la IA
  const repliesSummary = replies.map((r, i) => {
    const fecha = r.replied_at ? r.replied_at.slice(0, 10) : "s/f";
    return `[${i + 1}] ${r.channel === "linkedin" ? "LinkedIn" : "Email"} · ${r.category} · ${fecha}\n${r.summary ?? r.reply_text?.slice(0, 200) ?? "(sin texto)"}`;
  }).join("\n\n");

  // Leer los aprendizajes actuales para conservar los archivados
  const existing = await getLearnings(clientId);
  const archivedItems = existing.items.filter((it) => !it.activo);

  const tool: Anthropic.Tool = {
    name: "entregar_aprendizajes",
    description: "Entrega los aprendizajes del mercado detectados en las respuestas",
    input_schema: {
      type: "object" as const,
      required: ["aprendizajes"],
      properties: {
        aprendizajes: {
          type: "array",
          description: "Lista de aprendizajes detectados (mínimo 1, máximo 10)",
          items: {
            type: "object",
            required: ["observacion", "sugerencia", "basado_en"],
            properties: {
              observacion: { type: "string", description: "Patrón o señal detectada en las respuestas (1-2 oraciones)" },
              sugerencia: { type: "string", description: "Qué incluir, quitar o cambiar en los mensajes futuros (1-2 oraciones concretas)" },
              basado_en: { type: "number", description: "Cantidad aproximada de respuestas que respaldan este patrón (≥ 5)" },
            },
          },
        },
      },
    },
  };

  const system = `Eres un experto en prospección B2B outbound. Analizas respuestas de prospectos a campañas de email y LinkedIn para identificar qué funciona y qué no, y así mejorar los mensajes futuros.

Tu tarea: leer las respuestas clasificadas del cliente "${clientName}" y detectar patrones que indiquen qué agregar, quitar o ajustar en los mensajes de prospección.

Reglas:
- Solo propón aprendizajes con al menos ${MIN_REPLIES} respuestas de respaldo.
- El aprendizaje debe ser sobre el CONTENIDO de los mensajes (qué temas generan interés, qué objeciones aparecen, qué cosas alejan a las personas), no sobre la operación.
- NO toques las reglas de escritura (formato, largo, tono) — esas están en otra capa.
- Sé específico y accionable. Ejemplo de observacion: "Varios prospectos mencionaron que ya tienen un proveedor y preguntaron qué nos diferencia". Ejemplo de sugerencia: "Incluir en el primer mensaje una diferenciación concreta frente a proveedores incumbentes".
- Categorías de respuestas: interesado (abrió la puerta), tibio (interés futuro), referido (derivó a otro), no_interesado (rechazó), ambigua (sin señal clara).`;

  const userMsg = `Respuestas del cliente (${replies.length} en total):

${repliesSummary}

Detecta los patrones más relevantes para mejorar los mensajes futuros. Usa la herramienta \`entregar_aprendizajes\`.`;

  const msg = await callClaude(ML_PROCESS, {
    model: CLAUDE_MODEL,
    max_tokens: 2000,
    system,
    tools: [tool],
    tool_choice: { type: "tool" as const, name: "entregar_aprendizajes" },
    messages: [{ role: "user", content: userMsg }],
  }, { clientId, units: replies.length });

  // Extraer resultado de la herramienta
  const toolUse = msg.content.find((b: { type: string }) => b.type === "tool_use") as
    | { type: "tool_use"; input: { aprendizajes: Array<{ observacion: string; sugerencia: string; basado_en: number }> } }
    | undefined;

  if (!toolUse?.input?.aprendizajes?.length) {
    return { data: existing, skipped: "La IA no devolvió aprendizajes." };
  }

  // Construir items nuevos (todos activos por defecto)
  const newItems: LearningItem[] = toolUse.input.aprendizajes.map((a) => ({
    id: Math.random().toString(36).slice(2, 11),
    observacion: a.observacion,
    sugerencia: a.sugerencia,
    basado_en: Math.max(MIN_REPLIES, a.basado_en),
    fecha: new Date().toISOString().slice(0, 10),
    activo: true,
  }));

  const result: LearningsData = {
    items: [...newItems, ...archivedItems],
    generated_at: new Date().toISOString(),
    total_replies_analyzed: replies.length,
  };

  await saveLearnings(clientId, result);
  return { data: result };
}

// ── Texto para inyectar en el prompt ─────────────────────────────────────────

export async function getLearningsPromptBlock(clientId: string): Promise<string | null> {
  const data = await getLearnings(clientId);
  const active = data.items.filter((it) => it.activo);
  if (!active.length) return null;

  const lines = active.map((it, i) =>
    `${i + 1}. OBSERVACIÓN: ${it.observacion}\n   SUGERENCIA: ${it.sugerencia} (basado en ~${it.basado_en} respuestas)`
  ).join("\n\n");

  return `## APRENDIZAJES DEL MERCADO (aplica al redactar)
Los siguientes patrones se detectaron en las respuestas reales de prospectos de este cliente. Úsalos para hacer los mensajes más relevantes:

${lines}`;
}
