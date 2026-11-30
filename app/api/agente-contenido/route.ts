import { NextRequest, NextResponse } from "next/server";
import { anthropic, CLAUDE_MODEL } from "@/lib/claude";
import { getClientContext } from "@/lib/getClientContext";
import { supabaseAdmin } from "@/lib/supabase";
import { requireAgentAccess } from "@/lib/agentAccess";
import { logAiUsage } from "@/lib/aiUsageLogger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EMAIL_TYPE_LABELS: Record<string, string> = {
  info:     "más información sobre el servicio",
  referral: "contacto derivado por un conocido",
  cold:     "primer contacto frío",
  meeting:  "confirmación de reunión agendada",
};

const CHANNEL_INSTRUCTIONS: Record<string, { label: string; length: string; hasSubject: boolean }> = {
  email:    { label: "Email",    length: "máximo 150 palabras en el cuerpo",                    hasSubject: true  },
  whatsapp: { label: "WhatsApp", length: "máximo 50 palabras, 3-4 líneas, tono conversacional", hasSubject: false },
  linkedin: { label: "LinkedIn", length: "máximo 80 palabras, tono profesional pero breve",     hasSubject: false },
};

type RecipientInfo = {
  name?: string;
  company?: string;
  title?: string;
  emailType?: string;
  channel?: string;
  referrerName?: string;
  meetingDate?: string;
  meetingCountry?: string;
  contextNotes?: string;
  segmentStyleGuide?: string;
};

function formatMeetingDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  // El input datetime-local llega sin zona horaria (ej. "2026-10-05T16:30").
  // Parsearlo con new Date() lo interpreta como UTC y convierte a la TZ del servidor.
  // Para preservar la hora exacta que ingresó el usuario, parseamos los componentes manualmente.
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return raw;
  const [, y, mo, d, h, mi] = match;
  const dt = new Date(+y, +mo - 1, +d, +h, +mi);
  return dt.toLocaleString("es-CL", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function buildSystemPrompt(ctx: Awaited<ReturnType<typeof getClientContext>>, recipient: RecipientInfo): string {
  const contextBlock = ctx.aiContext.length
    ? ctx.aiContext.map((t, i) => `--- Documento ${i + 1} ---\n${t}`).join("\n\n")
    : "No hay documentos de contexto cargados para este cliente.";

  const icpBlock = ctx.icpNotes
    ? `\n\nPerfil de cliente ideal (ICP):\n${ctx.icpNotes}`
    : "";

  const typeLabel    = EMAIL_TYPE_LABELS[recipient.emailType ?? ""] ?? "";
  const channelInfo  = CHANNEL_INSTRUCTIONS[recipient.channel ?? "email"] ?? CHANNEL_INSTRUCTIONS.email;

  const recipientBlock = [
    recipient.name        ? `- Nombre: ${recipient.name}`                         : "",
    recipient.company     ? `- Empresa: ${recipient.company}`                     : "",
    recipient.title       ? `- Cargo: ${recipient.title}`                         : "",
    typeLabel             ? `- Tipo de mensaje: ${typeLabel}`                     : "",
    recipient.referrerName? `- Derivado por: ${recipient.referrerName}`           : "",
    recipient.meetingDate ? `- Reunión agendada para: ${formatMeetingDate(recipient.meetingDate)}${recipient.meetingCountry ? ` (${recipient.meetingCountry})` : ""}` : "",
    recipient.contextNotes? `- Contexto adicional: ${recipient.contextNotes}`     : "",
  ].filter(Boolean).join("\n");

  const styleBlock = recipient.segmentStyleGuide
    ? `\n\nGuía de estilo para esta segmentación (aplica estrictamente):\n${recipient.segmentStyleGuide}`
    : "";

  const jsonFormat = channelInfo.hasSubject
    ? `{\n  "subject": "Asunto del mensaje",\n  "body": "Cuerpo con salto de línea \\n entre párrafos"\n}`
    : `{\n  "subject": "",\n  "body": "Texto del mensaje"\n}`;

  const meetingInstruction = recipient.emailType === "meeting"
    ? `\n\nPara este correo de confirmación de reunión: confirma la fecha y hora agendada, recuerda brevemente la propuesta de valor de ${ctx.clientName} basándote en el contexto anterior, y enmarca la reunión como una conversación para explorar cómo aportar específicamente a la empresa del prospecto.`
    : "";

  return `Eres un asistente experto en prospección B2B que ayuda a los SDRs de ${ctx.clientName} a redactar mensajes de outreach.

Canal de esta sesión: ${channelInfo.label}. Extensión: ${channelInfo.length}. Adapta el tono y formato al canal.${channelInfo.hasSubject ? "" : " No incluyas asunto."} No incluyas firma, despedida con nombre ni datos de contacto. El SDR añadirá su propia firma. Nunca uses el carácter — (guión largo o em dash) en ningún mensaje. PROHIBICIÓN ABSOLUTA: Nunca uses la palabra "colega" en ningún mensaje, bajo ninguna circunstancia.

${recipientBlock ? `Datos del destinatario de esta sesión:\n${recipientBlock}\n\nUsa estos datos en todos los mensajes sin pedirlos de nuevo. Si se indica el cargo del destinatario, adapta SIEMPRE el mensaje a ese cargo: el ángulo, el dolor relevante y el lenguaje deben reflejar su rol específico. Un CEO recibe un mensaje estratégico y de alto nivel; un gerente de operaciones, uno enfocado en eficiencia; un SDR o vendedor, uno orientado a resultados de ventas. Nunca generes un mensaje genérico cuando hay cargo disponible.` : ""}

Contexto sobre ${ctx.clientName}:
${contextBlock}${icpBlock}${styleBlock}${meetingInstruction}

Cuando generes un mensaje, devuelve SIEMPRE este JSON (sin markdown extra):
${jsonFormat}

Si el usuario adjunta una captura de pantalla, léela, entiende qué dijo el prospecto y genera una respuesta adecuada en el mismo formato JSON.

Para cualquier ajuste o variación, aplica los cambios directamente y devuelve el mensaje completo en JSON.`;
}

export async function POST(req: NextRequest) {
  try {
  const body = await req.json();
  const {
    clientId, messages, emailType, channel, segmentId,
    recipientName, recipientCompany, recipientTitle,
    referrerName, meetingDate, meetingCountry, contextNotes, save, image,
  } = body;

  if (!clientId || !messages?.length) {
    return NextResponse.json({ error: "clientId y messages son requeridos" }, { status: 400 });
  }
  const access = await requireAgentAccess(clientId);
  if (access.response) return access.response;
  const userId = access.userId;

  // Carga guía de estilo del segmento si se seleccionó uno
  let segmentStyleGuide: string | undefined;
  if (segmentId) {
    const db = supabaseAdmin();
    const { data: seg } = await db
      .from("training_segments")
      .select("name, message_focus, style_tone, style_rules, style_avoid, style_email_length")
      .eq("id", segmentId)
      .single();
    if (seg) {
      const parts = [
        `Segmento: ${seg.name}`,
        seg.message_focus      ? `Enfoque del mensaje: ${seg.message_focus}`   : "",
        seg.style_tone         ? `Tono: ${seg.style_tone}`                     : "",
        seg.style_email_length ? `Largo del correo: ${seg.style_email_length}` : "",
        seg.style_rules        ? `Reglas de escritura: ${seg.style_rules}`     : "",
        seg.style_avoid        ? `Evitar: ${seg.style_avoid}`                  : "",
      ].filter(Boolean);
      segmentStyleGuide = parts.join("\n");
    }
  }

  const ctx = await getClientContext(clientId);
  const systemPrompt = buildSystemPrompt(ctx, {
    name:              recipientName,
    company:           recipientCompany,
    title:             recipientTitle,
    emailType,
    channel:           channel ?? "email",
    referrerName,
    meetingDate,
    meetingCountry,
    contextNotes,
    segmentStyleGuide,
  });

  // Construye los mensajes del chat
  const chatMessages: any[] = messages.map((m: { role: string; content: string }, idx: number) => {
    const isLastUser = m.role === "user" && idx === messages.length - 1;
    if (isLastUser && image?.base64) {
      return {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } },
          { type: "text", text: m.content },
        ],
      };
    }
    return { role: m.role as "user" | "assistant", content: m.content };
  });

  const response = await anthropic().messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 1024,
    system: systemPrompt,
    messages: chatMessages,
  });

  // Registrar uso de IA
  void logAiUsage({
    userId,
    clientId,
    functionName: "agente_contenido_chat",
    model: CLAUDE_MODEL,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    metadata: {
      channel,
      emailType,
      recipientName,
      recipientCompany,
      recipientTitle,
    },
  });

  const assistantText = (response.content[0] as { type: string; text: string }).text ?? "";

  let parsed: { subject?: string; body?: string } | null = null;
  try {
    const match = assistantText.match(/\{[\s\S]*\}/);
    if (match) parsed = JSON.parse(match[0]);
  } catch {}

  if (save && parsed?.body) {
    const db = supabaseAdmin();
    await db.from("generated_emails").insert({
      client_id:       clientId,
      email_type:      emailType ?? "unknown",
      recipient_title: recipientTitle ?? null,
      referrer_name:   referrerName   ?? null,
      context_notes:   contextNotes   ?? null,
      subject:         parsed.subject ?? null,
      body:            parsed.body,
    });
  }

  return NextResponse.json({ message: assistantText, parsed });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("agente-contenido error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
