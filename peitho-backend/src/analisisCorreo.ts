// Análisis por correo al ejecutivo (22-12-2026, pedido de Ingri: "que el
// ejecutivo que tome la reunión tenga el análisis de Peitho en su mail").
// Cada 10 min: toda reunión de un cliente con Peitho contratado que quedó
// analizada (status = 'analyzed') en los últimos 3 días le manda al
// EJECUTIVO ASIGNADO (meetings.client_executive_id → client_executives.email,
// se carga en Base de conocimiento > Ejecutivos) un resumen del análisis y
// el link público /analisis-compartido/<token> (el mismo de "Compartir
// análisis"), una vez por reunión. No se usa el organizador de la
// invitación: en Noventiq, por ejemplo, invita el SDR de BullsEye o
// marketing del cliente, no el ejecutivo. Sin ejecutivo asignado o sin
// correo, no se manda nada. Nunca a un correo de BullsEye.
//
// PEITHO_ANALYSIS_EMAIL_MODE (si no está, usa PEITHO_RESEARCH_EMAIL_MODE;
// si tampoco, ANALISIS_MODO_POR_DEFECTO):
//   off    = no se manda nada
//   test   = solo a PEITHO_RESEARCH_EMAIL_TEST_TO, con el destinatario real
//            en el cuerpo, máximo 5 por día
//   activo = al organizador de la reunión

import { randomUUID } from 'crypto';
import { pool } from './db';
import { clientTienePeitho } from './informeBullseye';
import { INTERNAL_DOMAIN } from './routes/meetings';
import { asegurarEmailEjecutivos } from './routes/clients';

const ANALISIS_MODO_POR_DEFECTO = 'off';
const DIAS_ATRAS = 3;
const MAX_TEST_POR_DIA = 5;
const RESEND_API_URL = 'https://api.resend.com/emails';

let columnasListas = false;
async function asegurarColumnas(): Promise<void> {
  if (columnasListas) return;
  await pool.query(`alter table meetings add column if not exists analysis_email_sent_at timestamptz`);
  await pool.query(`alter table meetings add column if not exists analysis_email_mode text`);
  columnasListas = true;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}

function lista(items: string[]): string {
  const limpios = items.map((s) => s.trim()).filter(Boolean).slice(0, 5);
  if (!limpios.length) return '';
  return `<ul style="padding-left:18px;margin:4px 0 12px">${limpios.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`;
}

function modoActual(): string {
  return process.env.PEITHO_ANALYSIS_EMAIL_MODE ?? process.env.PEITHO_RESEARCH_EMAIL_MODE ?? ANALISIS_MODO_POR_DEFECTO;
}

export async function runAnalisisCorreo(): Promise<void> {
  const mode = modoActual();
  if (mode !== 'test' && mode !== 'activo') return;
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('[analisis-correo] falta RESEND_API_KEY — no se manda el análisis por correo');
    return;
  }
  await asegurarColumnas();
  await asegurarEmailEjecutivos();

  let cupoTest = Infinity;
  if (mode === 'test') {
    const { rows } = await pool.query(
      `select count(*)::int as n from meetings where analysis_email_mode = 'test' and analysis_email_sent_at > now() - interval '1 day'`
    );
    cupoTest = MAX_TEST_POR_DIA - (rows[0]?.n ?? 0);
    if (cupoTest <= 0) return;
  }

  const { rows } = await pool.query(
    `select m.id, m.client_id, m.start_time, m.analysis_share_token, m.analysis,
            ce.email as ejecutivo_email, ce.name as ejecutivo_nombre,
            coalesce(m.empresa_nombre, m.empresa_contraparte) as empresa,
            coalesce(m.contacto_nombre, m.contraparte) as contacto
     from meetings m
     join client_executives ce on ce.id = m.client_executive_id
     where m.status = 'analyzed'
       and ce.email is not null
       and m.analysis is not null
       and m.client_id is not null
       and m.updated_at > now() - ($1 || ' days')::interval
       and (m.analysis_email_sent_at is null or ($2 = 'activo' and m.analysis_email_mode = 'test'))
     order by m.updated_at asc
     limit 20`,
    [String(DIAS_ATRAS), mode]
  );

  for (const m of rows) {
    if (cupoTest <= 0) break;
    const destinatario = String(m.ejecutivo_email ?? '').trim().toLowerCase();
    if (!destinatario || destinatario.endsWith(`@${INTERNAL_DOMAIN}`)) continue;
    if ((await clientTienePeitho(m.client_id)) !== true) continue;

    const to =
      mode === 'test'
        ? (process.env.PEITHO_RESEARCH_EMAIL_TEST_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean)
        : [destinatario];
    if (!to.length) {
      console.error('[analisis-correo] modo test sin PEITHO_RESEARCH_EMAIL_TEST_TO — no se manda el análisis');
      return;
    }

    let token = m.analysis_share_token as string | null;
    if (!token) {
      token = randomUUID();
      await pool.query(`update meetings set analysis_share_token = $1 where id = $2`, [token, m.id]);
    }
    const base = process.env.PEITHO_FRONTEND_BASE_URL ?? 'https://app.peithob2b.com';
    const link = `${base}/analisis-compartido/${token}`;

    const a = (m.analysis ?? {}) as any;
    const empresa = String(m.empresa ?? 'tu prospecto');
    const fecha = m.start_time
      ? new Date(m.start_time).toLocaleString('es-CL', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Santiago' })
      : '';
    const prediccion = a?.prediccion_exito?.etiqueta ? `${esc(a.prediccion_exito.etiqueta)} (${esc(a.prediccion_exito.puntaje)}/5)` : '';
    const resumen = a?.apuntes_clave?.resumen_general ?? '';
    const acuerdos: string[] = Array.isArray(a?.apuntes_clave?.acuerdos_proximos_pasos) ? a.apuntes_clave.acuerdos_proximos_pasos : [];
    const compromisos: string[] = Array.isArray(a?.compromisos)
      ? a.compromisos.map((c: any) => [c?.descripcion, c?.responsable ? `(${c.responsable})` : '', c?.fecha_limite ? `para ${c.fecha_limite}` : ''].filter(Boolean).join(' '))
      : [];
    const recomendaciones: string[] = Array.isArray(a?.recomendaciones_proximos_pasos)
      ? a.recomendaciones_proximos_pasos.map((r: any) => [r?.titulo, r?.detalle].filter(Boolean).join(': '))
      : [];
    const saludo = m.ejecutivo_nombre ? `Hola ${esc(String(m.ejecutivo_nombre).split(' ')[0])},` : 'Hola,';

    const subject = `Análisis de tu reunión con ${empresa}`;
    const html = `
      ${mode === 'test' ? `<p style="color:#B4740E"><b>Prueba:</b> en modo activo este correo iría a ${esc(destinatario)}.</p>` : ''}
      <p>${saludo}</p>
      <p>Ya está el análisis de tu reunión con <b>${esc(empresa)}</b>${m.contacto ? ` (${esc(m.contacto)})` : ''}${fecha ? `, del ${esc(fecha)}` : ''}.</p>
      ${resumen ? `<p>${esc(resumen)}</p>` : ''}
      ${prediccion ? `<p><b>Probabilidad de avanzar:</b> ${prediccion}</p>` : ''}
      ${acuerdos.length ? `<p style="margin-bottom:0"><b>Acuerdos y próximos pasos</b></p>${lista(acuerdos)}` : ''}
      ${compromisos.length ? `<p style="margin-bottom:0"><b>Compromisos</b></p>${lista(compromisos)}` : ''}
      ${recomendaciones.length ? `<p style="margin-bottom:0"><b>Recomendaciones</b></p>${lista(recomendaciones)}` : ''}
      <p><a href="${link}" style="background:#251762;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Ver análisis completo</a></p>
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
      console.error(`[analisis-correo] Resend respondió ${res.status} con la reunión ${m.id}: ${await res.text()}`);
      continue;
    }
    await pool.query(`update meetings set analysis_email_sent_at = now(), analysis_email_mode = $1 where id = $2`, [mode, m.id]);
    if (mode === 'test') cupoTest--;
    console.log(`[analisis-correo] reunión ${m.id}: análisis enviado (${mode})`);
  }
}
