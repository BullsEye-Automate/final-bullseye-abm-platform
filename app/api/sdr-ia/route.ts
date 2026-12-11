import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canUseSdrIa } from "@/lib/sdrIa/access";
import { cachedClientCalls, listClientCalls } from "@/lib/sdrIa/calls";
import { readKey, writeKey } from "@/lib/sdrIa/store";
import { AGENT_LLM_DEFAULT, agentFirstMessage, agentPrompt, FIXED_RULES, generatePlaybook, type Playbook, type PlaybookVersion } from "@/lib/sdrIa/playbook";
import { attachToolsToAgent, createAgent, DEFAULT_VOICE_ID, elevenConfigured, listPhoneNumbers, listVoices, liveAgentVoice, outboundCall, signedUrl, updateAgent } from "@/lib/sdrIa/elevenlabs";
import { explainCalendarError, freeSlots, normalizeCalendarConfig, pickTwo, serviceAccountEmail } from "@/lib/sdrIa/calendar";
import { bookingsKey, calKey, connectCalendarToAgent, linkKey, readCalendarConfig, withCalendarBlock, type Booking, type CalendarLink } from "@/lib/sdrIa/calendarTools";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Laboratorio SDR IA (dic-2026): solo las personas de lib/sdrIa/access.ts.
// Al resto se le responde 404 para no revelar que el módulo existe.
// GET ?check=1                 → { allowed } (menú)
// GET                          → clientes con números de Allo (Simplex por defecto)
// GET ?client_id=&days=&fresh= → llamadas con puntaje, libretos y agente
// POST { action, client_id, … }:
//   generate   { callIds, notes }            → nueva versión del libreto
//   save       { versionId, system_prompt, first_message } → edición manual
//   voices     { search }                    → voces de ElevenLabs
//   phones                                   → números de ElevenLabs
//   sync_agent { versionId, voiceId, agentName, llm } → crea o actualiza el agente
//   test_call  { phoneId, toNumber, contactName, company }       → el agente llama a ese número
//   calendar_save    { calendar }  → guarda la agenda del cliente (Google Calendar compartido)
//   calendar_test                  → próximos horarios libres (prueba)
//   calendar_connect               → registra las herramientas en ElevenLabs y las suma al agente

type AgentLink = { agentId: string; voiceId: string; agentName: string; llm: string; versionId: string; syncedAt: string; syncedBy: string };
type Store = { versions: PlaybookVersion[] };

const notFound = () => NextResponse.json({ error: "No encontrado" }, { status: 404 });
const pbKey = (id: string) => `sdr_ia:playbook:${id}`;
const agKey = (id: string) => `sdr_ia:agent:${id}`;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function clientById(id: unknown): Promise<{ id: string; name: string } | null> {
  if (typeof id !== "string" || !UUID_RE.test(id)) return null;
  const { data } = await supabaseAdmin().from("clients").select("id, name").eq("id", id).maybeSingle();
  return (data as { id: string; name: string } | null) ?? null;
}

export async function GET(req: NextRequest) {
  const email = await currentUserEmail();
  const allowed = canUseSdrIa(email);
  const sp = req.nextUrl.searchParams;
  if (sp.get("check") === "1") return NextResponse.json({ allowed });
  if (!allowed) return notFound();

  try {
    const clientId = sp.get("client_id");
    if (!clientId) {
      const db = supabaseAdmin();
      const { data: nums } = await db.from("client_allo_numbers").select("client_id");
      const ids = Array.from(new Set((nums ?? []).map((r: { client_id: string }) => r.client_id)));
      const { data: cl } = ids.length ? await db.from("clients").select("id, name").in("id", ids).order("name") : { data: [] };
      const clients = (cl ?? []) as { id: string; name: string }[];
      const simplex = clients.find((c) => c.name.toLowerCase().includes("simplex"));
      return NextResponse.json({ clients, defaultClientId: simplex?.id ?? clients[0]?.id ?? null, elevenConfigured: elevenConfigured(), fixedRules: FIXED_RULES });
    }
    const client = await clientById(clientId);
    if (!client) return NextResponse.json({ error: "Cliente no válido" }, { status: 400 });
    const days = Math.min(Math.max(Number(sp.get("days")) || 90, 14), 180);
    // Llamadas de Allo aparte: solo se leen de Allo si se piden (part=calls);
    // el resto de la página usa la lista guardada, si hay
    if (sp.get("part") === "calls") {
      return NextResponse.json(await listClientCalls(client.id, days, sp.get("fresh") === "1"));
    }
    const [calls, store, agent, calendar, calendarLink, bookings] = await Promise.all([
      cachedClientCalls(client.id, days),
      readKey<Store>(pbKey(client.id)),
      readKey<AgentLink>(agKey(client.id)),
      readCalendarConfig(client.id),
      readKey<CalendarLink>(linkKey(client.id)),
      readKey<Booking[]>(bookingsKey(client.id)),
    ]);
    // La voz se cambia a veces directo en ElevenLabs: el laboratorio muestra la
    // que está viva para que «Actualizar agente» no vuelva a una anterior
    const liveVoice = agent && elevenConfigured() ? await liveAgentVoice(agent.agentId) : null;
    const agentOut = agent ? { ...agent, voiceId: liveVoice || agent.voiceId } : null;
    return NextResponse.json({ client, days, callList: calls, versions: store?.versions ?? [], agent: agentOut, agentLlmDefault: AGENT_LLM_DEFAULT, defaultVoiceId: DEFAULT_VOICE_ID,
      calendar, calendarLink, bookings: (bookings ?? []).slice(0, 20), serviceAccount: serviceAccountEmail() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const email = await currentUserEmail();
  if (!canUseSdrIa(email)) return notFound();
  const body = await req.json().catch(() => ({}));
  try {
    const action = String(body.action ?? "");
    if (action === "voices") return NextResponse.json({ voices: await listVoices(String(body.search ?? "")) });
    if (action === "phones") return NextResponse.json({ phones: await listPhoneNumbers() });

    const client = await clientById(body.client_id);
    if (!client) return NextResponse.json({ error: "Cliente no válido" }, { status: 400 });
    const store: Store = (await readKey<Store>(pbKey(client.id))) ?? { versions: [] };

    if (action === "generate") {
      const callIds = (Array.isArray(body.callIds) ? body.callIds : []).map(String).filter(Boolean).slice(0, 12);
      if (callIds.length < 2) return NextResponse.json({ error: "Elige al menos 2 llamadas" }, { status: 400 });
      const v = await generatePlaybook({ clientId: client.id, clientName: client.name, callIds, notes: String(body.notes ?? "").slice(0, 4000), by: email! });
      store.versions = [v, ...store.versions].slice(0, 20);
      await writeKey(pbKey(client.id), store);
      return NextResponse.json({ version: v, versions: store.versions });
    }

    if (action === "save") {
      const v = store.versions.find((x) => x.id === body.versionId);
      if (!v) return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
      const p: Playbook = { ...v.playbook };
      if (typeof body.system_prompt === "string") p.system_prompt = body.system_prompt.slice(0, 40_000);
      if (typeof body.first_message === "string") p.first_message = body.first_message.slice(0, 1000);
      v.playbook = p;
      v.editedAt = new Date().toISOString();
      await writeKey(pbKey(client.id), store);
      return NextResponse.json({ versions: store.versions });
    }

    if (action === "sync_agent") {
      const v = store.versions.find((x) => x.id === body.versionId);
      if (!v) return NextResponse.json({ error: "Versión no encontrada" }, { status: 404 });
      const voiceId = String(body.voiceId ?? "").trim();
      if (!voiceId) return NextResponse.json({ error: "Elige una voz" }, { status: 400 });
      const agentName = String(body.agentName ?? "").trim().slice(0, 40) || "Camila";
      const llm = String(body.llm ?? "").trim() || AGENT_LLM_DEFAULT;
      const spec = {
        name: `SDR IA · ${client.name}`,
        prompt: agentPrompt(v.playbook, client.name, agentName),
        firstMessage: agentFirstMessage(v.playbook, client.name, agentName),
        voiceId,
        llm,
      };
      // Si la agenda ya está conectada, el prompt nuevo mantiene su bloque y
      // el agente sus herramientas
      const [prev, cal, calLink] = await Promise.all([readKey<AgentLink>(agKey(client.id)), readCalendarConfig(client.id), readKey<CalendarLink>(linkKey(client.id))]);
      if (cal && calLink) spec.prompt = withCalendarBlock(spec.prompt, cal.hostName || client.name);
      let agentId = prev?.agentId;
      if (agentId) await updateAgent(agentId, spec);
      else agentId = await createAgent(spec);
      if (calLink) await attachToolsToAgent(agentId, [calLink.tools.disponibilidad, calLink.tools.agendar]);
      const link: AgentLink = { agentId, voiceId, agentName, llm, versionId: v.id, syncedAt: new Date().toISOString(), syncedBy: email! };
      await writeKey(agKey(client.id), link);
      return NextResponse.json({ agent: link, created: !prev?.agentId });
    }

    if (action === "browser_session") {
      const agent = await readKey<AgentLink>(agKey(client.id));
      if (!agent) return NextResponse.json({ error: "Primero publica el agente en ElevenLabs" }, { status: 400 });
      return NextResponse.json({ signedUrl: await signedUrl(agent.agentId) });
    }

    if (action === "test_call") {
      const agent = await readKey<AgentLink>(agKey(client.id));
      if (!agent) return NextResponse.json({ error: "Primero publica el agente en ElevenLabs" }, { status: 400 });
      const to = String(body.toNumber ?? "").replace(/[^\d+]/g, "");
      if (!/^\+\d{8,15}$/.test(to)) return NextResponse.json({ error: "Número en formato internacional, ej. +56912345678" }, { status: 400 });
      const phone = (await listPhoneNumbers()).find((p) => p.id === body.phoneId);
      if (!phone) return NextResponse.json({ error: "Elige el número de ElevenLabs desde el que llama el agente" }, { status: 400 });
      const nombre = String(body.contactName ?? "").trim().slice(0, 60) || "Cote";
      const r = await outboundCall(agent.agentId, phone, to, {
        nombre,
        empresa: String(body.company ?? "").trim().slice(0, 80) || "tu empresa",
        // Cargo del prospecto: el agente adapta la apertura y las preguntas a su rol
        cargo: String(body.title ?? "").trim().slice(0, 120) || "sin cargo conocido",
      });
      return NextResponse.json(r);
    }

    if (action === "calendar_save") {
      const raw = (body.calendar ?? {}) as Record<string, unknown>;
      const cfg = normalizeCalendarConfig({ ...raw, updatedAt: new Date().toISOString(), updatedBy: email! } as never);
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(cfg.calendarId)) return NextResponse.json({ error: "Escribe el correo del calendario compartido" }, { status: 400 });
      await writeKey(calKey(client.id), cfg);
      return NextResponse.json({ calendar: cfg });
    }

    if (action === "calendar_test") {
      const cfg = await readCalendarConfig(client.id);
      if (!cfg) return NextResponse.json({ error: "Primero guarda el calendario" }, { status: 400 });
      try {
        const slots = await freeSlots(cfg);
        return NextResponse.json({ total: slots.length, proponer: pickTwo(slots), slots: slots.slice(0, 40) });
      } catch (e) {
        return NextResponse.json({ error: explainCalendarError(e) }, { status: 400 });
      }
    }

    if (action === "calendar_connect") {
      const [cfg, agent] = await Promise.all([readCalendarConfig(client.id), readKey<AgentLink>(agKey(client.id))]);
      if (!cfg) return NextResponse.json({ error: "Primero guarda el calendario" }, { status: 400 });
      if (!agent) return NextResponse.json({ error: "Primero publica el agente en ElevenLabs" }, { status: 400 });
      // Antes de conectar se comprueba que el calendario se pueda leer
      try { await freeSlots(cfg); } catch (e) { return NextResponse.json({ error: explainCalendarError(e) }, { status: 400 }); }
      const link = await connectCalendarToAgent({ clientId: client.id, clientName: client.name, agentId: agent.agentId, cfg, by: email! });
      return NextResponse.json({ calendarLink: link });
    }

    return NextResponse.json({ error: "Acción no válida" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
