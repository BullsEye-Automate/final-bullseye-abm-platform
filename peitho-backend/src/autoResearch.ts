// Research automático (18-12-2026, pedido de Ingri): "estandarizar que ese
// research no lo tenga que apretar el cliente". Dos partes, cada 10 min:
//
// 1. Informe copiado (sin IA, sin costo): toda reunión agendada de un cliente
//    con Peitho contratado trae sola, como research, el informe que BullsEye
//    ya armó y le mandó al cliente al agendar, más el comentario del SDR (ver
//    informeBullseye.ts). Así sirve también para reuniones agendadas con
//    poca anticipación. Queda con pre_brief.solo_informe = true y el botón
//    pasa a "Complementar research": ese corre la parte de Peitho
//    (competidores, experiencia del contacto, preguntas, hilos abiertos) con
//    3 búsquedas web en vez de 8 (generatePreMeetingBrief).
//    Encendido con PEITHO_AUTO_RESEARCH=true. No suma al tope de 2 del rol
//    cliente.
//
// 2. Correo de aviso al cliente: "tienes una reunión con X en N horas, acá
//    puedes ver el research" con el link público /research-compartido/<token>
//    (el mismo de "Compartir research"), por Resend, una vez por reunión,
//    cuando falta 24 h o menos (o apenas está el research, si se agendó con
//    menos anticipación). PEITHO_RESEARCH_EMAIL_MODE:
//      off (por defecto) = no se manda nada
//      test = solo a PEITHO_RESEARCH_EMAIL_TEST_TO, con el destinatario real
//             en el cuerpo, máximo 5 por día
//      activo = al organizador de la reunión (quien invitó al bot), nunca a un
//             correo de BullsEye

import { randomUUID } from 'crypto';
import { pool } from './db';
import { clientTienePeitho, loadInformeYComentario } from './informeBullseye';
import { INTERNAL_DOMAIN } from './routes/meetings';

const DIAS_ADELANTE = 30;
const POR_CICLO = 40;
const REVISAR_CADA_MS = 30 * 60_000; // una reunión sin informe se vuelve a mirar cada 30 min
const AVISO_HORAS_ANTES = 24;
const MAX_TEST_POR_DIA = 5;
const RESEND_API_URL = 'https://api.resend.com/emails';

const ultimaRevision = new Map<string, number>();

// Las columnas de la migración 042, aseguradas acá también porque en Railway
// `npm run migrate` no corre solo con el deploy (idempotente: add column if
// not exists). Así el research automático funciona apenas se enciende.
let columnasListas = false;
async function asegurarColumnas(): Promise<void> {
  if (columnasListas) return;
  await pool.query(`alter table meetings add column if not exists research_auto boolean not null default false`);
  await pool.query(`alter table meetings add column if not exists research_email_sent_at timestamptz`);
  await pool.query(`alter table meetings add column if not exists research_email_mode text`);
  columnasListas = true;
}

export async function runAutoResearch(): Promise<void> {
  // Encendido por defecto desde el 21-12-2026 (sin acceso a Railway); se apaga con PEITHO_AUTO_RESEARCH=false.
  const auto = process.env.PEITHO_AUTO_RESEARCH !== 'false';
  const mode = process.env.PEITHO_RESEARCH_EMAIL_MODE ?? 'off';
  if (!auto && mode !== 'test' && mode !== 'activo') return;
  await asegurarColumnas();
  if (auto) await copiarInformes();
  await enviarAvisos();
}

async function copiarInformes(): Promise<void> {
  const { rows } = await pool.query(
    `select m.id, m.client_id, m.contacto_nombre, m.empresa_nombre, m.empresa_contraparte, m.metas_sheet_match_id,
            c.name as cliente_bullseye, c.external_id as cliente_external_id
     from meetings m
     join clients c on c.id = m.client_id
     where m.status = 'scheduled'
       and m.pre_brief_status = 'none'
       and lower(coalesce(m.empresa_contraparte, '')) <> $1
       and m.start_time > now() - interval '30 minutes'
       and m.start_time < now() + ($2 || ' days')::interval
     order by m.start_time asc
     limit 200`,
    [INTERNAL_DOMAIN, String(DIAS_ADELANTE)]
  );

  let revisadas = 0;
  for (const m of rows) {
    if (revisadas >= POR_CICLO) break;
    const last = ultimaRevision.get(m.id);
    if (last && Date.now() - last < REVISAR_CADA_MS) continue;
    ultimaRevision.set(m.id, Date.now());
    revisadas++;

    if ((await clientTienePeitho(m.client_id)) !== true) continue;
    const { informe, comentarioSdr } = await loadInformeYComentario(m);
    // Solo el informe de esta misma reunión (no el de otro contacto de la
    // misma empresa); sin informe ni comentario no hay nada que mostrar.
    const propio = informe?.match === 'contacto' ? informe.informe : null;
    if (!propio && !comentarioSdr) continue;

    const brief: Record<string, unknown> = { solo_informe: true };
    if (comentarioSdr) brief.comentario_sdr = comentarioSdr;
    if (propio) brief.informe_bullseye = propio;
    const { rowCount } = await pool.query(
      `update meetings set pre_brief = $1, pre_brief_status = 'done', research_auto = true, updated_at = now()
       where id = $2 and pre_brief_status = 'none'`,
      [brief, m.id]
    );
    if (rowCount) console.log(`[auto-research] reunión ${m.id}: research con el informe de BullsEye listo`);
  }
}

function frontendBaseUrl(): string {
  return process.env.PEITHO_FRONTEND_BASE_URL ?? 'https://app.peithob2b.com';
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

function cuantoFalta(start: Date): string {
  const min = Math.max(0, Math.round((start.getTime() - Date.now()) / 60_000));
  if (min < 60) return `${min} minutos`;
  const h = Math.round(min / 60);
  if (h < 48) return h === 1 ? '1 hora' : `${h} horas`;
  return `${Math.round(h / 24)} días`;
}

async function enviarAvisos(): Promise<void> {
  const mode = process.env.PEITHO_RESEARCH_EMAIL_MODE ?? 'off';
  if (mode !== 'test' && mode !== 'activo') return;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('[auto-research] falta RESEND_API_KEY — no se mandan los avisos del research');
    return;
  }

  let cupoTest = Infinity;
  if (mode === 'test') {
    const { rows } = await pool.query(
      `select count(*)::int as n from meetings where research_email_mode = 'test' and research_email_sent_at > now() - interval '1 day'`
    );
    cupoTest = MAX_TEST_POR_DIA - (rows[0]?.n ?? 0);
    if (cupoTest <= 0) return;
  }

  // En activo, las que solo recibieron el correo de prueba también salen.
  const { rows } = await pool.query(
    `select m.id, m.client_id, m.start_time, m.organizer_email, m.research_share_token,
            coalesce(m.empresa_nombre, m.empresa_contraparte) as empresa,
            coalesce(m.contacto_nombre, m.contraparte) as contacto
     from meetings m
     where m.status = 'scheduled'
       and m.pre_brief_status = 'done'
       and m.client_id is not null
       and m.start_time > now()
       and m.start_time < now() + ($1 || ' hours')::interval
       and (m.research_email_sent_at is null or ($2 = 'activo' and m.research_email_mode = 'test'))
     order by m.start_time asc
     limit 20`,
    [String(AVISO_HORAS_ANTES), mode]
  );

  for (const m of rows) {
    if (cupoTest <= 0) break;
    const destinatario = String(m.organizer_email ?? '').trim().toLowerCase();
    if (!destinatario || destinatario.endsWith(`@${INTERNAL_DOMAIN}`)) continue;
    if ((await clientTienePeitho(m.client_id)) !== true) continue;

    const to =
      mode === 'test'
        ? (process.env.PEITHO_RESEARCH_EMAIL_TEST_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean)
        : [destinatario];
    if (!to.length) {
      console.error('[auto-research] modo test sin PEITHO_RESEARCH_EMAIL_TEST_TO — no se mandan avisos');
      return;
    }

    let token = m.research_share_token as string | null;
    if (!token) {
      token = randomUUID();
      await pool.query(`update meetings set research_share_token = $1 where id = $2`, [token, m.id]);
    }
    const link = `${frontendBaseUrl()}/research-compartido/${token}`;
    const start = new Date(m.start_time);
    const fecha = start.toLocaleString('es-CL', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Santiago' });
    const empresa = String(m.empresa ?? 'tu prospecto');
    const contacto = m.contacto ? ` (${escapeHtml(String(m.contacto))})` : '';
    const subject = `Tu reunión con ${empresa} es en ${cuantoFalta(start)}: el research está listo`;
    const html = `
      ${mode === 'test' ? `<p style="color:#B4740E"><b>Prueba:</b> en modo activo este correo iría a ${escapeHtml(destinatario)}.</p>` : ''}
      <p>Hola,</p>
      <p>Tienes una reunión con <b>${escapeHtml(empresa)}</b>${contacto} en ${cuantoFalta(start)}, el ${escapeHtml(fecha)} (hora de Chile).</p>
      <p>Acá puedes ver el research: lo que el contacto le contó a nuestro SDR y el informe de la empresa con sus fuentes.</p>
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
      console.error(`[auto-research] Resend respondió ${res.status} con el aviso de la reunión ${m.id}: ${await res.text()}`);
      continue;
    }
    await pool.query(`update meetings set research_email_sent_at = now(), research_email_mode = $1 where id = $2`, [mode, m.id]);
    if (mode === 'test') cupoTest--;
    console.log(`[auto-research] reunión ${m.id}: aviso del research enviado (${mode})`);
  }
}
