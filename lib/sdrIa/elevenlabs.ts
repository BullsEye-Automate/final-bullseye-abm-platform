// Cliente server-side de ElevenLabs Agents (Conversational AI) para el
// laboratorio SDR IA. Llave en ELEVENLABS_API_KEY (Vercel), header xi-api-key.
// Endpoints (docs de la API, dic-2026):
//   POST  /v1/convai/agents/create          → { agent_id }
//   PATCH /v1/convai/agents/{agent_id}      → agente completo
//   GET   /v2/voices?search=&language=&page_size=
//   GET   /v1/convai/phone-numbers          → números importados (Twilio / SIP)
//   POST  /v1/convai/twilio/outbound-call   { agent_id, agent_phone_number_id, to_number }
//   POST  /v1/convai/sip-trunk/outbound-call (mismo cuerpo)
//   GET   /v1/convai/conversation/get-signed-url?agent_id= → { signed_url } (conversación en el navegador)
import { DYNAMIC_VARIABLE_DEFAULTS } from "@/lib/sdrIa/playbook";

const BASE = "https://api.elevenlabs.io";

export function elevenConfigured(): boolean {
  return !!process.env.ELEVENLABS_API_KEY?.trim();
}

async function el<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new Error("Falta ELEVENLABS_API_KEY en Vercel (ElevenLabs → Settings → API keys).");
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "xi-api-key": key, "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 400);
    try { const j = JSON.parse(text); detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail ?? j).slice(0, 400); } catch { /* texto plano */ }
    throw new Error(`ElevenLabs ${res.status}: ${detail}`);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export type ElVoice = { voice_id: string; name: string; accent: string | null; gender: string | null; category: string | null; preview_url: string | null; spanish: boolean };

// Voces de la cuenta y de la biblioteca con español verificado (latinoamericano primero)
export async function listVoices(search = ""): Promise<ElVoice[]> {
  const q = new URLSearchParams({ page_size: "100", include_total_count: "false" });
  if (search) q.set("search", search);
  const d = await el<{ voices: any[] }>(`/v2/voices?${q}`);
  const voices: ElVoice[] = (d.voices ?? []).map((v) => {
    const langs: { language?: string; accent?: string }[] = Array.isArray(v.verified_languages) ? v.verified_languages : [];
    const es = langs.find((l) => (l.language ?? "").toLowerCase().startsWith("es"));
    return {
      voice_id: v.voice_id,
      name: v.name ?? v.voice_id,
      accent: es?.accent ?? v.labels?.accent ?? null,
      gender: v.labels?.gender ?? null,
      category: v.category ?? null,
      preview_url: v.preview_url ?? null,
      spanish: !!es || /spanish|español|latin|chile|mexic/i.test(`${v.labels?.language ?? ""} ${v.labels?.accent ?? ""} ${v.name ?? ""}`),
    };
  });
  return voices.sort((a, b) => Number(b.spanish) - Number(a.spanish) || a.name.localeCompare(b.name));
}

// Voz del agente elegida por jkarmy@ (10-dic-2026): «Catalina – Español Chileno»
// de la biblioteca de ElevenLabs (locutora chilena real que publicó su voz para
// este uso). Las voces diseñadas con IA sonaban a doblaje neutro.
export const DEFAULT_VOICE_ID = process.env.SDR_IA_VOICE_ID || "6Gr4AVmTax1pMJO0lHRK";
// Ajustes de voz que se mandan siempre al crear o actualizar el agente
// (más rápido que lo normal; ElevenLabs no permite pasar de 1,2)
export const VOICE_SETTINGS = { speed: 1.2, stability: 0.4, similarity_boost: 0.8 };

export type AgentSpec = {
  name: string;
  prompt: string;
  firstMessage: string;
  voiceId: string;
  llm: string;
  maxDurationSeconds?: number;
};

function conversationConfig(s: AgentSpec) {
  return {
    agent: {
      first_message: s.firstMessage,
      language: "es",
      prompt: { prompt: s.prompt, llm: s.llm },
      // Valores por defecto de {{nombre}}, {{empresa}} y {{cargo}}: sin ellos una
      // conversación que no los mande fallaría
      dynamic_variables: { dynamic_variable_placeholders: DYNAMIC_VARIABLE_DEFAULTS },
    },
    tts: { voice_id: s.voiceId, model_id: "eleven_v4_turbo", ...VOICE_SETTINGS },
    turn: { turn_timeout: 7, turn_eagerness: "eager", speculative_turn: true },
    conversation: { max_duration_seconds: s.maxDurationSeconds ?? 600 },
  };
}

export async function createAgent(s: AgentSpec): Promise<string> {
  const d = await el<{ agent_id: string }>(`/v1/convai/agents/create`, {
    method: "POST",
    body: JSON.stringify({ name: s.name, tags: ["bullseye", "sdr-ia"], conversation_config: conversationConfig(s) }),
  });
  if (!d.agent_id) throw new Error("ElevenLabs no devolvió el id del agente");
  return d.agent_id;
}

export async function updateAgent(agentId: string, s: AgentSpec): Promise<void> {
  await el(`/v1/convai/agents/${encodeURIComponent(agentId)}`, {
    method: "PATCH",
    body: JSON.stringify({ name: s.name, conversation_config: conversationConfig(s) }),
  });
}

// Voz con que habla hoy el agente en ElevenLabs (puede haberse cambiado allá)
export async function liveAgentVoice(agentId: string): Promise<string | null> {
  try {
    const d = await el<{ conversation_config?: { tts?: { voice_id?: string } } }>(`/v1/convai/agents/${encodeURIComponent(agentId)}`);
    return d.conversation_config?.tts?.voice_id ?? null;
  } catch (e) {
    console.warn("[sdr-ia] No se pudo leer la voz del agente:", (e as Error).message);
    return null;
  }
}

export type ElPhone = { id: string; number: string; label: string; provider: string };

export async function listPhoneNumbers(): Promise<ElPhone[]> {
  const d = await el<any>(`/v1/convai/phone-numbers`);
  const arr: any[] = Array.isArray(d) ? d : d.phone_numbers ?? [];
  // Solo los que pueden llamar hacia afuera (un número SIP solo de entrada haría fallar la prueba)
  return arr
    .filter((p) => p.supports_outbound !== false)
    .map((p) => ({ id: p.phone_number_id ?? p.id, number: p.phone_number ?? "", label: p.label ?? "", provider: p.provider ?? "twilio" }));
}

// Llamada de prueba saliente: el agente llama al número indicado
export async function outboundCall(agentId: string, phone: ElPhone, toNumber: string, dynamicVariables: Record<string, string> = {}): Promise<{ conversationId: string | null; message: string }> {
  const path = phone.provider === "sip_trunk" ? "/v1/convai/sip-trunk/outbound-call" : "/v1/convai/twilio/outbound-call";
  const d = await el<{ success?: boolean; message?: string; conversation_id?: string | null }>(path, {
    method: "POST",
    body: JSON.stringify({
      agent_id: agentId, agent_phone_number_id: phone.id, to_number: toNumber,
      conversation_initiation_client_data: { dynamic_variables: dynamicVariables },
    }),
  });
  if (d.success === false) throw new Error(d.message || "ElevenLabs no pudo iniciar la llamada");
  return { conversationId: d.conversation_id ?? null, message: d.message ?? "Llamada iniciada" };
}

// URL firmada (vence en minutos) para conversar con el agente desde el
// navegador sin exponer la llave de ElevenLabs.
export async function signedUrl(agentId: string): Promise<string> {
  const d = await el<{ signed_url?: string }>(`/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`);
  if (!d.signed_url) throw new Error("ElevenLabs no devolvió la URL de la conversación");
  return d.signed_url;
}

// ── Herramientas webhook (agenda real del cliente) ─────────────────────────
//   POST  /v1/convai/secrets  { type: "new", name, value } → { secret_id }
//   POST  /v1/convai/tools    { tool_config }              → { id }
//   PATCH /v1/convai/tools/{id} { tool_config }
//   tool_ids del agente en conversation_config.agent.prompt.tool_ids
export async function createSecret(name: string, value: string): Promise<string> {
  const d = await el<{ secret_id?: string }>(`/v1/convai/secrets`, { method: "POST", body: JSON.stringify({ type: "new", name, value }) });
  if (!d.secret_id) throw new Error("ElevenLabs no devolvió el id del secreto");
  return d.secret_id;
}

export type WebhookToolSpec = {
  name: string;
  description: string;
  url: string;
  secretId: string;
  body: { properties: Record<string, { type: string; description: string }>; required: string[] };
  timeoutSecs?: number;
};

function toolConfig(t: WebhookToolSpec) {
  return {
    type: "webhook",
    name: t.name,
    description: t.description,
    response_timeout_secs: t.timeoutSecs ?? 20,
    api_schema: {
      url: t.url,
      method: "POST",
      request_headers: { "x-sdr-ia-key": { secret_id: t.secretId } },
      request_body_schema: { type: "object", description: "Datos para la herramienta", properties: t.body.properties, required: t.body.required },
    },
  };
}

// Crea la herramienta o, si ya existe (id guardado), la actualiza
export async function upsertWebhookTool(t: WebhookToolSpec, existingId?: string | null): Promise<string> {
  if (existingId) {
    try {
      await el(`/v1/convai/tools/${encodeURIComponent(existingId)}`, { method: "PATCH", body: JSON.stringify({ tool_config: toolConfig(t) }) });
      return existingId;
    } catch (e) {
      if (!/ElevenLabs 404/.test((e as Error).message)) throw e;
    }
  }
  const d = await el<{ id?: string }>(`/v1/convai/tools`, { method: "POST", body: JSON.stringify({ tool_config: toolConfig(t) }) });
  if (!d.id) throw new Error("ElevenLabs no devolvió el id de la herramienta");
  return d.id;
}

// Suma herramientas al agente sin quitar las que ya tiene y, si se pide,
// reescribe el texto del prompt (se parte del prompt vivo de ElevenLabs).
export async function attachToolsToAgent(agentId: string, toolIds: string[], rewritePrompt?: (prompt: string) => string): Promise<void> {
  const d = await el<{ conversation_config?: { agent?: { prompt?: Record<string, any> } } }>(`/v1/convai/agents/${encodeURIComponent(agentId)}`);
  const live = { ...(d.conversation_config?.agent?.prompt ?? {}) };
  const current: string[] = Array.isArray(live.tool_ids) ? live.tool_ids : [];
  // ElevenLabs rechaza `tools` (formato antiguo) junto con `tool_ids`
  delete live.tools;
  const prompt: Record<string, any> = { ...live, tool_ids: Array.from(new Set([...current, ...toolIds])) };
  if (rewritePrompt && typeof live.prompt === "string") prompt.prompt = rewritePrompt(live.prompt);
  await el(`/v1/convai/agents/${encodeURIComponent(agentId)}`, {
    method: "PATCH",
    body: JSON.stringify({ conversation_config: { agent: { prompt } } }),
  });
}
