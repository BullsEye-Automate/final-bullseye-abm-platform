// Conexión de la agenda del cliente con el agente de ElevenLabs (dic-2026).
// Guardado en allo_response_cache (sin migración):
//   sdr_ia:tool_secret               → { value } clave que ElevenLabs manda en
//                                      x-sdr-ia-key a los webhooks (la genera la app)
//   sdr_ia:calendar:<client_id>      → CalendarConfig
//   sdr_ia:calendar_link:<client_id> → CalendarLink (secreto y herramientas en ElevenLabs)
//   sdr_ia:bookings:<client_id>      → últimas 100 reuniones agendadas por el agente
import { randomBytes, timingSafeEqual } from "crypto";
import { readKey, writeKey } from "@/lib/sdrIa/store";
import { normalizeCalendarConfig, type CalendarConfig } from "@/lib/sdrIa/calendar";
import { attachToolsToAgent, createSecret, upsertWebhookTool } from "@/lib/sdrIa/elevenlabs";

export const calKey = (id: string) => `sdr_ia:calendar:${id}`;
export const linkKey = (id: string) => `sdr_ia:calendar_link:${id}`;
export const bookingsKey = (id: string) => `sdr_ia:bookings:${id}`;
const SECRET_KEY = "sdr_ia:tool_secret";

export type CalendarLink = {
  agentId: string;
  secretId: string;
  tools: { disponibilidad: string; agendar: string };
  connectedAt: string;
  connectedBy: string;
};

export type Booking = { at: string; inicio: string; etiqueta: string; nombre: string; empresa: string; cargo: string; eventId: string; mailed: boolean };

export async function readCalendarConfig(clientId: string): Promise<CalendarConfig | null> {
  const raw = await readKey<Partial<CalendarConfig>>(calKey(clientId));
  if (!raw?.calendarId) return null;
  return normalizeCalendarConfig(raw);
}

async function toolSecret(create: boolean): Promise<string | null> {
  const s = await readKey<{ value: string }>(SECRET_KEY);
  if (s?.value) return s.value;
  if (!create) return null;
  const value = randomBytes(32).toString("hex");
  await writeKey(SECRET_KEY, { value });
  return value;
}

// Valida la clave que ElevenLabs manda a los webhooks
export async function validToolKey(header: string | null): Promise<boolean> {
  if (!header) return false;
  const s = await toolSecret(false);
  if (!s) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ── Bloque del prompt ──────────────────────────────────────────────────────
const START = "<!-- agenda:inicio -->";
const END = "<!-- agenda:fin -->";

export function calendarBlock(host: string): string {
  return `${START}
## Agenda real de ${host} (herramientas)
Tienes acceso a la agenda real de ${host} con dos herramientas. Úsalas así:
- \`consultar_disponibilidad\`: llámala justo antes de proponer horarios (cuando el prospecto acepta la idea de la reunión o pregunta cuándo). Mientras consultas di algo corto y natural, como «dame un segundito que reviso la agenda de ${host}». Te devuelve \`proponer\` (dos opciones, normalmente una de mañana y una de tarde) y \`otras\`. Propón SOLO esas horas, diciéndolas como vienen en \`etiqueta\`; nunca inventes otras.
- Si ninguna le acomoda, pregúntale qué día o franja prefiere y vuelve a consultar con \`dia\` (AAAA-MM-DD) y/o \`franja\` ("mañana" o "tarde"). Si no hay nada, ofrécele que ${host} le escriba por correo para coordinar.
- \`agendar_reunion\`: llámala solo cuando el prospecto eligió un horario Y le confirmaste el correo deletreándolo. Manda \`inicio\` exactamente como vino en la opción elegida, su nombre, correo, empresa, cargo, \`invitados\` (correos separados por coma, solo si quiere sumar a alguien) y en \`notas\` lo que contó en una o dos frases (sin datos sensibles).
- Si responde \`ocupado\`, discúlpate («justo se tomó ese horario») y ofrece las opciones nuevas que trae.
- Con \`ok\`: confírmale día y hora y que le llega la invitación al correo. Nunca digas que quedó agendada si la herramienta no respondió \`ok\`; si falla, anota el horario que prefiere y dile que ${host} le confirmará por correo.
${END}`;
}

// Agrega (o reemplaza) el bloque de la agenda y quita la instrucción antigua
// de «no tienes acceso a la agenda»
export function withCalendarBlock(prompt: string, host: string | null): string {
  let p = prompt;
  const a = p.indexOf(START);
  const b = p.indexOf(END);
  if (a >= 0 && b > a) p = (p.slice(0, a) + p.slice(b + END.length)).replace(/\n{3,}/g, "\n\n");
  if (!host) return p.trimEnd();
  p = p.split("\n").filter((l) => !/no tienes acceso a la agenda/i.test(l)).join("\n");
  return `${p.trimEnd()}\n\n${calendarBlock(host)}`;
}

// ── Registro en ElevenLabs ─────────────────────────────────────────────────
function appBase(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com").replace(/\/$/, "");
}

export async function connectCalendarToAgent(o: { clientId: string; clientName: string; agentId: string; cfg: CalendarConfig; by: string }): Promise<CalendarLink> {
  const prev = await readKey<CalendarLink>(linkKey(o.clientId));
  const secret = (await toolSecret(true))!;
  // El secreto de ElevenLabs se crea una vez por cliente y se reutiliza
  const secretId = prev?.secretId || (await createSecret(`sdr-ia-agenda-${o.clientId.slice(0, 8)}`, secret));
  const host = o.cfg.hostName || o.clientName;
  const q = `?client_id=${encodeURIComponent(o.clientId)}`;
  const disponibilidad = await upsertWebhookTool({
    name: "consultar_disponibilidad",
    description: `Consulta los horarios libres reales en la agenda de ${host} (hora de Chile, próximos días hábiles). Úsala antes de proponer horarios para la reunión.`,
    url: `${appBase()}/api/sdr-ia/tools/disponibilidad${q}`,
    secretId,
    body: {
      properties: {
        dia: { type: "string", description: "Opcional. Día que pidió el prospecto, formato AAAA-MM-DD. Vacío si no pidió uno." },
        franja: { type: "string", description: "Opcional. \"mañana\" o \"tarde\" si el prospecto tiene preferencia. Vacío si no." },
      },
      required: [],
    },
  }, prev?.tools.disponibilidad);
  const agendar = await upsertWebhookTool({
    name: "agendar_reunion",
    description: `Agenda la reunión con ${host} en el horario que eligió el prospecto y le envía la invitación por correo. Úsala solo después de confirmar horario y correo.`,
    url: `${appBase()}/api/sdr-ia/tools/agendar${q}`,
    secretId,
    timeoutSecs: 30,
    body: {
      properties: {
        inicio: { type: "string", description: "Valor `inicio` de la opción elegida, tal como lo devolvió consultar_disponibilidad." },
        nombre: { type: "string", description: "Nombre y apellido del prospecto." },
        correo: { type: "string", description: "Correo del prospecto, ya confirmado." },
        empresa: { type: "string", description: "Empresa del prospecto." },
        cargo: { type: "string", description: "Cargo del prospecto." },
        invitados: { type: "string", description: "Opcional. Correos de otras personas que quiere sumar, separados por coma." },
        notas: { type: "string", description: "Lo que contó el prospecto en una o dos frases (necesidad, contexto). Sin datos sensibles." },
      },
      required: ["inicio", "nombre", "correo", "empresa"],
    },
  }, prev?.tools.agendar);
  await attachToolsToAgent(o.agentId, [disponibilidad, agendar], (p) => withCalendarBlock(p, host));
  const link: CalendarLink = { agentId: o.agentId, secretId, tools: { disponibilidad, agendar }, connectedAt: new Date().toISOString(), connectedBy: o.by };
  await writeKey(linkKey(o.clientId), link);
  return link;
}

export async function logBooking(clientId: string, b: Booking): Promise<void> {
  const list = (await readKey<Booking[]>(bookingsKey(clientId))) ?? [];
  await writeKey(bookingsKey(clientId), [b, ...list].slice(0, 100));
}
