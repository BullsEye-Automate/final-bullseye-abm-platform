// Research automático (18-12-2026, pedido de Ingri): "estandarizar que ese
// research no lo tenga que apretar el cliente". Cada pocos minutos se toman
// las reuniones agendadas de las próximas 72 h sin research, de clientes con
// Peitho contratado, y se corre el mismo research del botón "Iniciar
// research" (generatePreMeetingBrief), que parte del informe de reunión de
// BullsEye (ver informeBullseye.ts) y por eso gasta pocas búsquedas.
//
// Encendido con PEITHO_AUTO_RESEARCH=true (apagado por defecto). Los
// research automáticos no suman al tope de 2 del rol cliente.
//
// Correo con el link del research al cliente: PEITHO_RESEARCH_EMAIL_MODE
//   off (por defecto) = no se manda nada
//   test = se manda solo a PEITHO_RESEARCH_EMAIL_TEST_TO, con el
//          destinatario real en el cuerpo, para revisarlo antes
//   activo = se manda al organizador de la reunión (quien invitó al bot),
//          nunca a un correo de BullsEye
// Usa la página pública /research-compartido/<token> (el mismo link de
// "Compartir research") y Resend, igual que el correo diario de alertas.

import { randomUUID } from 'crypto';
import { pool } from './db';
import { generatePreMeetingBrief } from './preMeetingBrief';
import { clientTienePeitho } from './informeBullseye';
import { INTERNAL_DOMAIN } from './routes/meetings';

const VENTANA_HORAS = 72;
const POR_CICLO = 3;
const RESEND_API_URL = 'https://api.resend.com/emails';

export async function runAutoResearch(): Promise<void> {
  if (process.env.PEITHO_AUTO_RESEARCH !== 'true') return;

  const { rows } = await pool.query<{ id: string; client_id: string }>(
    `select id, client_id from meetings
     where status = 'scheduled'
       and pre_brief_status = 'none'
       and client_id is not null
       and lower(coalesce(empresa_contraparte, '')) <> $1
       and start_time > now()
       and start_time < now() + ($2 || ' hours')::interval
     order by start_time asc
     limit 30`,
    [INTERNAL_DOMAIN, String(VENTANA_HORAS)]
  );

  let corridos = 0;
  for (const m of rows) {
    if (corridos >= POR_CICLO) break;
    // Solo clientes con Peitho contratado; si el portal no responde, se
    // espera al próximo ciclo en vez de gastar créditos a ciegas.
    if ((await clientTienePeitho(m.client_id)) !== true) continue;

    const { rowCount } = await pool.query(
      `update meetings set pre_brief_status = 'running', research_auto = true, updated_at = now()
       where id = $1 and pre_brief_status = 'none'`,
      [m.id]
    );
    if (!rowCount) continue; // alguien apretó el botón justo ahora
    corridos++;

    try {
      console.log(`[auto-research] reunión ${m.id}: research automático`);
      await generatePreMeetingBrief(m.id);
      await enviarCorreoResearch(m.id);
    } catch (error) {
      // generatePreMeetingBrief ya dejó pre_brief_status='failed': no se
      // reintenta solo para no gastar créditos en bucle; queda el botón.
      console.error(`[auto-research] reunión ${m.id}: falló el research automático`, error);
    }
  }
}

function frontendBaseUrl(): string {
  return process.env.PEITHO_FRONTEND_BASE_URL ?? 'https://app.peithob2b.com';
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

async function enviarCorreoResearch(meetingId: string): Promise<void> {
  const mode = process.env.PEITHO_RESEARCH_EMAIL_MODE ?? 'off';
  if (mode !== 'test' && mode !== 'activo') return;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('[auto-research] falta RESEND_API_KEY — no se manda el correo del research');
    return;
  }

  const { rows } = await pool.query(
    `select m.id, m.start_time, m.organizer_email, m.research_share_token, m.research_email_sent_at,
            m.pre_brief_status, coalesce(m.empresa_nombre, m.empresa_contraparte) as empresa,
            coalesce(m.contacto_nombre, m.contraparte) as contacto
     from meetings m where m.id = $1`,
    [meetingId]
  );
  const m = rows[0];
  if (!m || m.pre_brief_status !== 'done' || m.research_email_sent_at) return;

  const destinatario = String(m.organizer_email ?? '').trim().toLowerCase();
  if (!destinatario || destinatario.endsWith(`@${INTERNAL_DOMAIN}`)) {
    console.log(`[auto-research] reunión ${meetingId}: sin organizador externo, no se manda correo`);
    return;
  }
  const to = mode === 'test' ? (process.env.PEITHO_RESEARCH_EMAIL_TEST_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean) : [destinatario];
  if (!to.length) {
    console.error('[auto-research] modo test sin PEITHO_RESEARCH_EMAIL_TEST_TO — no se manda el correo');
    return;
  }

  let token = m.research_share_token as string | null;
  if (!token) {
    token = randomUUID();
    await pool.query(`update meetings set research_share_token = $1 where id = $2`, [token, meetingId]);
  }
  const link = `${frontendBaseUrl()}/research-compartido/${token}`;
  const fecha = new Date(m.start_time).toLocaleString('es-CL', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: 'America/Santiago',
  });
  const empresa = escapeHtml(String(m.empresa ?? 'tu próxima reunión'));
  const contacto = m.contacto ? escapeHtml(String(m.contacto)) : '';
  const subject = `Research listo para tu reunión con ${m.empresa ?? 'tu prospecto'}`;
  const html = `
    ${mode === 'test' ? `<p style="color:#B4740E"><b>Prueba:</b> en modo activo este correo iría a ${escapeHtml(destinatario)}.</p>` : ''}
    <p>Hola,</p>
    <p>Ya está listo el research de tu reunión con <b>${empresa}</b>${contacto ? ` (${contacto})` : ''}, el ${escapeHtml(fecha)} (hora de Chile).</p>
    <p>Incluye lo que el contacto le contó a nuestro SDR, el informe de la empresa con sus fuentes y una guía para la conversación.</p>
    <p><a href="${link}" style="background:#251762;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Ver research</a></p>
    <p style="color:#888;font-size:12px">Peitho · BullsEye ABM</p>`;

  const res = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Peitho <${process.env.PEITHO_ALERTS_FROM_EMAIL ?? 'alertas@peithob2b.com'}>`,
      to,
      subject,
      html,
    }),
  });
  if (!res.ok) {
    console.error(`[auto-research] Resend respondió ${res.status} con el correo del research: ${await res.text()}`);
    return;
  }
  // En modo test no se marca, así el correo real igual sale al activarlo.
  if (mode === 'activo') {
    await pool.query(`update meetings set research_email_sent_at = now() where id = $1`, [meetingId]);
  }
  console.log(`[auto-research] reunión ${meetingId}: correo del research enviado (${mode})`);
}
