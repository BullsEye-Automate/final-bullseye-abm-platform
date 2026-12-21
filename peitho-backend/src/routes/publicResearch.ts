import { Router } from 'express';
import { pool } from '../db';

// Router propio (mismo patrón que webhooksRouter) — sin requireAuth en
// ningún punto, a propósito: este es el link que se comparte con el CLIENTE
// externo (pedido explícito del usuario, 10-09-2026) para que pueda leer el
// research de UNA reunión puntual sin login a Peitho. El scoping de
// seguridad acá es el token en sí (uuid impredecible, generado en
// POST /meetings/:id/research/share) — nunca se expone client_id, análisis,
// transcript, ni ninguna otra reunión, solo lo mínimo necesario para leer el
// research de esta reunión.
export const publicResearchRouter = Router();

publicResearchRouter.get('/public/research/:token', async (req, res) => {
  const { token } = req.params;

  try {
    const { rows } = await pool.query(
      `select m.contraparte, m.empresa_contraparte, m.empresa_nombre,
              m.contacto_nombre, m.contacto_cargo, m.contacto_industria,
              m.start_time, m.pre_brief, c.name as cliente_bullseye
       from meetings m
       left join clients c on c.id = m.client_id
       where m.research_share_token = $1`,
      [token]
    );
    const meeting = rows[0];
    if (!meeting || !meeting.pre_brief) {
      res.status(404).json({ error: 'Este link no es válido, o todavía no hay research generado para compartir' });
      return;
    }

    // El botón "Pedir research completo" solo se muestra si hay a dónde
    // mandar la solicitud (si no, el ejecutivo apretaría y vería un error).
    const puedePedir = Boolean(
      (process.env.PEITHO_RESEARCH_REQUEST_TO ?? process.env.PEITHO_RESEARCH_EMAIL_TEST_TO) && process.env.RESEND_API_KEY
    );
    res.json({ ...meeting, puede_pedir_research: puedePedir });
  } catch (error) {
    console.error('Error en GET /public/research/:token', error);
    res.status(500).json({ error: 'Error consultando el research' });
  }
});

// "Pedir research completo" (18-12-2026, pedido de Ingri): el ejecutivo que
// abre el link público puede no tener acceso a Peitho, así que no puede
// apretar "Complementar research". Este botón le avisa por correo a BullsEye
// (PEITHO_RESEARCH_REQUEST_TO, o si no está, PEITHO_RESEARCH_EMAIL_TEST_TO)
// con la reunión, quién lo pide y el link a la reunión en Peitho. Una vez
// cada 24 h por reunión, para que nadie lo use para mandar correos en serie.
const RESEND_API_URL = 'https://api.resend.com/emails';
const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);
}
let columnaLista = false;

publicResearchRouter.post('/public/research/:token/solicitar', async (req, res) => {
  const { token } = req.params;
  const body = (req.body ?? {}) as { nombre?: unknown; correo?: unknown };
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim().slice(0, 120) : '';
  const correo = typeof body.correo === 'string' ? body.correo.trim().slice(0, 200) : '';

  try {
    if (!columnaLista) {
      await pool.query(`alter table meetings add column if not exists research_requested_at timestamptz`);
      columnaLista = true;
    }

    const { rows } = await pool.query(
      `select m.id, m.empresa_nombre, m.contacto_nombre, m.start_time, m.organizer_email,
              m.research_requested_at, c.name as cliente_bullseye
       from meetings m
       left join clients c on c.id = m.client_id
       where m.research_share_token = $1 and m.pre_brief is not null`,
      [token]
    );
    const m = rows[0];
    if (!m) {
      res.status(404).json({ error: 'Este link no es válido' });
      return;
    }

    const ultima = m.research_requested_at ? new Date(m.research_requested_at).getTime() : 0;
    if (Date.now() - ultima < 24 * 60 * 60 * 1000) {
      res.json({ ok: true, yaPedido: true });
      return;
    }

    const to = process.env.PEITHO_RESEARCH_REQUEST_TO ?? process.env.PEITHO_RESEARCH_EMAIL_TEST_TO;
    const apiKey = process.env.RESEND_API_KEY;
    if (!to || !apiKey) {
      console.error('[pedir-research] falta PEITHO_RESEARCH_REQUEST_TO / PEITHO_RESEARCH_EMAIL_TEST_TO o RESEND_API_KEY');
      res.status(503).json({ error: 'Por ahora no se pudo enviar la solicitud' });
      return;
    }

    const empresa = String(m.empresa_nombre ?? 'la empresa');
    const fecha = m.start_time
      ? new Date(m.start_time).toLocaleString('es-CL', { dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Santiago' })
      : 'sin fecha';
    const quien = [nombre, correo].filter(Boolean).join(' · ') || (m.organizer_email ? `${m.organizer_email} (organizador)` : 'sin datos');
    const base = process.env.PEITHO_FRONTEND_BASE_URL ?? 'https://app.peithob2b.com';
    const html = `
      <p>Piden el research completo de una reunión desde el link compartido.</p>
      <p><b>Reunión:</b> ${escapeHtml(empresa)}${m.contacto_nombre ? ` (${escapeHtml(String(m.contacto_nombre))})` : ''}, ${escapeHtml(fecha)}<br>
      <b>Cliente:</b> ${escapeHtml(String(m.cliente_bullseye ?? 'sin cliente'))}<br>
      <b>Lo pide:</b> ${escapeHtml(quien)}</p>
      <p>Para complementarlo, abre la reunión en Peitho y aprieta Complementar research, o dale acceso a quien lo pide.</p>
      <p><a href="${base}/reuniones/${m.id}" style="background:#251762;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Abrir la reunión en Peitho</a></p>
      <p style="color:#888;font-size:12px">Peitho · BullsEye ABM</p>`;

    const r = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: `Peitho <${process.env.PEITHO_ALERTS_FROM_EMAIL ?? 'alertas@peithob2b.com'}>`,
        to: [to],
        subject: `Piden el research completo: reunión con ${empresa}`,
        html,
      }),
    });
    if (!r.ok) {
      console.error(`[pedir-research] Resend respondió ${r.status}: ${await r.text()}`);
      res.status(502).json({ error: 'No se pudo enviar la solicitud' });
      return;
    }

    await pool.query(`update meetings set research_requested_at = now() where id = $1`, [m.id]);
    console.log(`[pedir-research] reunión ${m.id}: solicitud enviada`);
    res.json({ ok: true });
  } catch (error) {
    console.error('Error en POST /public/research/:token/solicitar', error);
    res.status(500).json({ error: 'Error enviando la solicitud' });
  }
});
