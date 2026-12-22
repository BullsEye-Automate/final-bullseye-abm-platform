import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { pool } from '../db';
import { analyzeMeetingAudio } from '../postMeetingAnalysis';
import { generatePreMeetingBrief } from '../preMeetingBrief';
import { resolveMeetingClientAndContact, refreshMatchedRowFields, resolveTentativeMatch } from '../metasSheet';
import { resyncBotInviteMeeting } from '../calendarSync';
import { scheduleRecallBotForMeeting, cancelRecallBot, createRecallBot, cancelBotIfClientUsesExtension } from '../recall';
import { runAudioJob } from '../audioJobLimiter';
import { processRecallDone } from './webhooks';
import { requireAuth, requireAdmin } from '../authMiddleware';
import { getSupabaseAdminClient } from '../supabaseAdmin';
import { resolveClientGroupIds, extractText } from '../knowledgeBase';
import { ejecutivosExtraDeReunion, guardarEjecutivosExtra } from '../meetingExecutives';

const VIDEO_BUCKET = 'meeting-videos';
// El link firmado es de un solo uso mental — se pide cada vez que el
// frontend abre la pestaña de video, no se guarda ni se reutiliza, así que
// no hace falta que dure mucho.
const VIDEO_SIGNED_URL_TTL_SECONDS = 60 * 10;

export const meetingsRouter = Router();

// Dominio propio de BullsEye — se usa para excluir reuniones internas
// (ej. dos personas del equipo) de las listas del frontend. Mismo patrón de
// hardcoding que EMPRESA_CLIENTE en postMeetingAnalysis.ts: Peitho todavía no
// modela múltiples clientes, así que esto es fijo por ahora. Exportada para
// que routes/panel.ts (Panel de control) reutilice el mismo criterio de
// exclusión en vez de duplicar el string.
export const INTERNAL_DOMAIN = 'bullseye-abm.com';

const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname) || '.webm';
      cb(null, `${req.params.id}-${Date.now()}${ext}`);
    },
  }),
});

// Para POST /meetings/manual — el PDF de transcripción solo se usa para
// extraer texto (ver extractText en knowledgeBase.ts), nunca se guarda el
// archivo en sí, así que alcanza con memoria (no disco, a diferencia del
// `upload` de arriba). Mismo límite de 50MB que la Base de conocimiento
// (routes/clients.ts) — no hay motivo para que una transcripción pese más.
const MANUAL_TRANSCRIPT_MAX_MB = 50;
const uploadManualTranscript = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MANUAL_TRANSCRIPT_MAX_MB * 1024 * 1024 },
});

// Lo consume el frontend (peitho-frontend): listado de reuniones futuras
// (Módulo 1) o pasadas (Módulo 2). No incluye audio_path/analysis completos
// a propósito — son pesados y no hacen falta para una vista de lista.
meetingsRouter.get('/meetings', requireAuth, async (req, res) => {
  const scope = req.query.scope;
  if (scope !== 'upcoming' && scope !== 'past') {
    res.status(400).json({ error: 'El parámetro scope debe ser "upcoming" o "past"' });
    return;
  }

  try {
    // "past" se acota a los últimos 90 días — algunas cuentas tienen reuniones
    // recurrentes sincronizadas desde antes del fix de timeMin/timeMax de la
    // Tarea 2 (ver CLAUDE.md), y sin este límite la lista se llena de
    // ocurrencias históricas de hace años que no son relevantes para revisar.
    // También se excluyen reuniones internas (contraparte con el mismo dominio
    // de BullsEye) y reuniones recurrentes (recurring_event_id no nulo) — una
    // reunión que se repite cada semana/mes casi nunca es con un prospecto
    // nuevo, y sin este filtro Google sigue generando ocurrencias futuras
    // hacia adelante indefinidamente (se vieron filas hasta el año 2051).
    // "is distinct from" en vez de "<>" para no descartar filas con
    // empresa_contraparte en null (dominio desconocido, se muestran igual).
    //
    // Excepción al filtro de dominio interno: si a la reunión se invitó al
    // bot a mano (upsertMeetingFromBotInvite en calendarSync.ts, único lugar
    // que setea meeting_url), que se haya invitado ya es señal explícita de
    // que se quiere grabar/registrar — no debe ocultarse aunque la
    // contraparte detectada termine siendo de bullseye-abm.com (ej. no hay
    // ningún asistente externo real, o quedan solo personas del equipo). Esas
    // reuniones quedan sin client_id hasta que alguien las clasifique a mano
    // o hagan match con el excel de metas.
    // pre_brief_status y has_bot: solo se usan hoy para el mini-dashboard de
    // "Reuniones futuras" (contar cuántas tienen research listo / bot
    // agendado) — livianos, no rompe el criterio de "no incluir
    // audio_path/analysis completos" de arriba (eso sigue fuera).
    // cliente_bullseye ahora se trae en el mismo select (join) en vez de una
    // segunda consulta después de resolver — ver bug de performance más abajo.
    const { rows } = await pool.query(
      scope === 'upcoming'
        ? `select m.id, m.ejecutivo, m.contraparte, m.contacto_nombre, m.empresa_contraparte, m.empresa_nombre, m.cliente_sales_manager, m.start_time, m.status, m.client_id,
                  m.client_executive_id, ce.name as client_executive_name,
                  m.pre_brief_status, (m.recall_bot_id is not null) as has_bot, c.name as cliente_bullseye
           from meetings m
           left join clients c on c.id = m.client_id
           left join client_executives ce on ce.id = m.client_executive_id
           where m.start_time >= now()
             and (m.meeting_url is not null or lower(m.empresa_contraparte) is distinct from $1)
             and m.recurring_event_id is null
           order by m.start_time asc`
        : `select m.id, m.ejecutivo, m.contraparte, m.contacto_nombre, m.contacto_cargo, m.empresa_contraparte, m.empresa_nombre, m.cliente_sales_manager, m.start_time, m.status, m.client_id,
                  m.client_executive_id, ce.name as client_executive_name,
                  (m.analysis->'desempeno_vendedor'->>'puntaje')::int as puntaje,
                  (m.analysis->'prediccion_exito'->>'puntaje')::int as prediccion_exito,
                  (m.analysis->'fit_empresa'->>'puntaje')::int as fit_empresa,
                  -- fit_cargo_contacto/fit_rol_contacto reemplazaron a
                  -- fit_contacto (09-10-2026, ver analisisPostReunion.ts) —
                  -- coalesce con el campo viejo en cargo (no en rol, que es
                  -- un dato nuevo sin equivalente previo) para que reuniones
                  -- analizadas antes del cambio sigan mostrando su puntaje.
                  coalesce((m.analysis->'fit_cargo_contacto'->>'puntaje')::int, (m.analysis->'fit_contacto'->>'puntaje')::int) as fit_contacto,
                  (m.analysis->'fit_rol_contacto'->>'puntaje')::int as fit_rol_contacto,
                  c.name as cliente_bullseye
           from meetings m
           left join clients c on c.id = m.client_id
           left join client_executives ce on ce.id = m.client_executive_id
           where m.start_time < now() and m.start_time >= now() - interval '90 days'
             and (m.meeting_url is not null or lower(m.empresa_contraparte) is distinct from $1)
             and m.recurring_event_id is null
           order by m.start_time desc`,
      [INTERNAL_DOMAIN]
    );

    // Igual que en el detalle: se resuelve el cliente al vuelo si todavía no
    // se hizo (gratis, no llama a Claude) — necesario para poder filtrar por
    // cliente acá abajo, tanto para el rol "client" como para el filtro del admin.
    // De paso (solo en "upcoming"), intenta agendar el bot de Recall si la
    // reunión recién hizo match con el excel de metas — cubre el caso en que
    // el excel se completa después de que la reunión ya se sincronizó desde
    // Calendar (ver Fase H en CLAUDE.md). No-op si ya tiene bot o si no matchea.
    //
    // Bug real de performance encontrado (08-09-2026): esto corría en un
    // for...of con await secuencial — con muchas reuniones sin client_id (el
    // caso normal: nunca van a matchear y esto se repite en cada carga de la
    // página), cada una sumaba una consulta a Postgres una detrás de otra,
    // haciendo el listado visiblemente lento.
    //
    // Segundo bug real de performance encontrado (11-09-2026): pasar esto a
    // Promise.allSettled corrió las filas en paralelo, pero seguía siendo
    // `await`-ado ANTES de responder — con "Reuniones futuras" en particular,
    // scheduleRecallBotForMeeting hace una llamada HTTP real a la API de
    // Recall por cada fila sin bot todavía, así que la respuesta HTTP seguía
    // esperando esas llamadas de red (los ~5s reportados por el usuario). Como
    // esta resolución es best-effort e idempotente (ya corre en cada carga de
    // la página, y en el sync de Calendar), no hace falta que el usuario
    // espere el resultado: se dispara en segundo plano (sin await) y la
    // respuesta sale con el estado actual de la base. Si algo se resuelve
    // recién en este ciclo, se refleja solo en la próxima carga/refresh.
    Promise.allSettled(
      rows.map(async (row) => {
        if (!row.client_id) {
          await resolveMeetingClientAndContact(row.id);
        }
        if (scope === 'upcoming') {
          // requireClientMatch: false — las filas de este endpoint ya
          // pasaron el filtro SQL de arriba (sin dominio interno, o con
          // meeting_url por invitación manual al bot), así que cualquiera
          // acá es una reunión externa real: no debe depender de que
          // además haya matcheado el excel de metas (ver el mismo fix en
          // GET /meetings/:id, bug real 08-09-2026).
          // cancelBotIfClientUsesExtension primero: cubre el caso de un bot
          // ya agendado ANTES de saber que el cliente está en modo
          // "extension" (ver recall.ts) — scheduleRecallBotForMeeting por sí
          // solo no lo cancelaría (ya tiene recall_bot_id).
          await cancelBotIfClientUsesExtension(row.id);
          await scheduleRecallBotForMeeting(row.id, { requireClientMatch: false });
        }
      })
    ).catch((error) => {
      // No debería pasar nunca (allSettled no rechaza), pero por si acaso no
      // se pierde el error en silencio.
      console.error('Error resolviendo cliente/bot en segundo plano', error);
    });

    let result = rows;

    const peithoUser = req.peithoUser!;
    if (peithoUser.role === 'client') {
      // Pedido explícito del usuario (13-10-2026, CChC): variantes
      // regionales de un mismo cliente real (CChC/CChC - Valle, mismo
      // external_id — ver resolveClientGroupIds) deben verse como una sola
      // cosa para quien tiene acceso de "client" — antes un admin/sales
      // manager de CChC solo veía las reuniones de esa fila puntual, nunca
      // las de CChC - Valle, aunque sean el mismo cliente real repartido en
      // 2 filas solo para que metasSheet.ts pueda distinguir cada variante
      // al matchear (eso sigue igual, no se toca).
      const groupIds = await resolveClientGroupIds(peithoUser.clientId ?? '');
      result = result.filter((row) => !!row.client_id && groupIds.includes(row.client_id));
    } else if (req.query.client_id === 'sin_cliente') {
      // Filtro admin-only para encontrar reuniones que nunca hicieron match
      // con el excel de metas (o donde el match se equivocó) y así poder
      // asignarles el cliente a mano con PUT /meetings/:id/client.
      result = result.filter((row) => !row.client_id);
    } else if (typeof req.query.client_id === 'string' && req.query.client_id) {
      result = result.filter((row) => row.client_id === req.query.client_id);
    }

    res.json(result);
  } catch (error) {
    console.error('Error en /meetings', error);
    res.status(500).json({ error: 'Error consultando las reuniones' });
  }
});

// Reduce una URL de videollamada a host+path en minúsculas, sin query ni
// hash — para que "https://teams.microsoft.com/l/meetup-join/19%3a...&context=..."
// (lo que trae la pestaña real al unirse) matchee contra el mismo link
// guardado en meeting_url (extraído del texto crudo de la invitación en
// calendarSync.ts), aunque Teams le agregue u ordene distinto los parámetros
// de query. Mismo criterio conservador de siempre: si la URL no parsea, no
// matchea nada (no se adivina).
function normalizeMeetingUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return `${u.hostname.toLowerCase()}${u.pathname.toLowerCase()}`;
  } catch {
    return null;
  }
}

// La extensión de Chrome llama esto al detectar una pestaña de videollamada,
// para saber si debe ofrecer arrancar chrome.tabCapture.
//
// Pedido explícito del usuario (12-11-2026, extensión como alternativa al
// bot visible): el diseño original de este endpoint (Tarea 4) solo
// reconocía meet_code — reuniones de Google Meet agendadas en el calendario
// PROPIO del ejecutivo de BullsEye. Pero el flujo real con la mayoría de los
// clientes hoy es la invitación al bot (el SDR agenda en el calendario DEL
// CLIENTE, meeting_url en vez de meet_code — ver calendarSync.ts), y no
// todos esos clientes usan Google Meet (varios usan Teams). Ahora también
// acepta `url` (la URL completa de la pestaña, Meet o Teams) y matchea por
// meeting_url normalizado — así la extensión sirve para el caso real de uso
// (reuniones con clientes), no solo para el calendario interno de BullsEye.
meetingsRouter.get('/meetings/lookup', async (req, res) => {
  const meetCode = req.query.meet_code;
  const url = req.query.url;

  try {
    let meeting: { id: string; auto_capture: boolean } | undefined;

    if (typeof meetCode === 'string' && meetCode.trim() !== '') {
      const { rows } = await pool.query(
        `select id, auto_capture
         from meetings
         where meet_code = $1
         order by abs(extract(epoch from (start_time - now())))
         limit 1`,
        [meetCode]
      );
      meeting = rows[0];
    } else if (typeof url === 'string' && url.trim() !== '') {
      const normalizedTarget = normalizeMeetingUrl(url);
      if (normalizedTarget) {
        // Ventana acotada (no todo el histórico) — una reunión real se
        // detecta cerca de su propio horario, nunca días de diferencia.
        const { rows } = await pool.query(
          `select id, auto_capture, meeting_url, start_time
           from meetings
           where meeting_url is not null
             and start_time between now() - interval '3 hours' and now() + interval '1 day'
           order by abs(extract(epoch from (start_time - now())))`
        );
        const match = rows.find((row: any) => normalizeMeetingUrl(row.meeting_url) === normalizedTarget);
        meeting = match;
      }
    } else {
      res.status(400).json({ error: 'Falta el parámetro meet_code o url' });
      return;
    }

    if (!meeting) {
      res.json({ registered: false });
      return;
    }

    res.json({
      registered: true,
      meeting_id: meeting.id,
      auto_capture: meeting.auto_capture,
    });
  } catch (error) {
    console.error('Error en /meetings/lookup', error);
    res.status(500).json({ error: 'Error consultando la reunión' });
  }
});

// Detalle de una reunión para el frontend (página de detalle del Módulo 1/2).
// A diferencia de GET /meetings (lista), sí incluye `analysis` completo.
// Registrado después de /meetings/lookup para no interceptarlo (si no, ":id"
// capturaría también la palabra literal "lookup").
meetingsRouter.get('/meetings/:id', requireAuth, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(
      `select m.id, m.ejecutivo, m.contraparte, m.empresa_contraparte, m.empresa_nombre, m.cliente_sales_manager, m.start_time, m.status,
              m.analysis, m.pre_brief, m.pre_brief_status, m.research_run_count, m.client_id, m.transcript_text, m.updated_at,
              m.audio_duration_seconds,
              m.contacto_nombre, m.contacto_cargo, m.contacto_industria, m.contacto_linkedin_url,
              m.contacto_match_status, m.contacto_match_candidates,
              m.participantes, m.research_share_token, m.analysis_share_token,
              m.client_executive_id, ce.name as client_executive_name,
              (m.video_path is not null) as video_available,
              (m.recall_bot_id is not null) as recall_bot_available,
              m.recall_bot_id,
              (m.meeting_url is not null) as is_bot_invite,
              c.name as cliente_bullseye
       from meetings m
       left join clients c on c.id = m.client_id
       left join client_executives ce on ce.id = m.client_executive_id
       where m.id = $1`,
      [id]
    );

    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    // Gratis (no llama a Claude) — se intenta en cada carga del detalle para
    // que nombre/cargo/industria/cliente aparezcan aunque nunca se haya usado
    // el botón "Iniciar research". De paso, intenta agendar el bot de Recall
    // si todavía no tiene uno (no-op si ya pasó la reunión o ya tiene bot).
    // Bug real (08-09-2026): una reunión con un prospecto real (contraparte
    // externa) nunca se agendó porque requireClientMatch defaulteaba a true y
    // esa reunión no había hecho match con el excel de metas — el match es
    // solo para CLASIFICAR a qué cliente pertenece, no debería bloquear la
    // grabación. Solo se exige el match cuando la contraparte es alguien de
    // BullsEye mismo (reunión interna) — mismo criterio que INTERNAL_DOMAIN
    // arriba.
    //
    // Bug real de performance encontrado (11-09-2026): ambas llamadas se
    // `await`-eaban antes de responder — resolveMeetingClientAndContact pega
    // contra Google Sheets y scheduleRecallBotForMeeting contra la API de
    // Recall, así que abrir el detalle de CUALQUIER reunión quedaba
    // bloqueado esperando dos llamadas de red externas (mismo patrón que el
    // fix de GET /meetings). Se disparan ahora en segundo plano, sin await
    // — la respuesta sale con el estado actual de la fila; si algo se
    // resuelve recién en este ciclo, se refleja solo en la próxima
    // carga/refresh (ya es el comportamiento normal de este endpoint desde
    // hace rato: "Re-sincronizar desde Calendar" y el research ya dependen
    // de recargar la página para ver el resultado).
    const isInternalMeeting = meeting.empresa_contraparte?.toLowerCase() === INTERNAL_DOMAIN;
    resolveMeetingClientAndContact(id)
      .then(() => cancelBotIfClientUsesExtension(id))
      .then(() => scheduleRecallBotForMeeting(id, { requireClientMatch: isInternalMeeting }))
      .catch((error) => {
        console.error(`Error resolviendo cliente/bot en segundo plano para reunión ${id}`, error);
      });

    // Un usuario "client" solo puede ver el detalle de reuniones de su propio
    // grupo de cliente (variantes regionales con el mismo external_id, ej.
    // CChC/CChC - Valle — ver resolveClientGroupIds) — se responde 404 (no
    // 403) para no revelar que la reunión existe pero es de otro cliente.
    if (req.peithoUser!.role === 'client') {
      const groupIds = await resolveClientGroupIds(req.peithoUser!.clientId ?? '');
      if (!meeting.client_id || !groupIds.includes(meeting.client_id)) {
        res.status(404).json({ error: 'Reunión no encontrada' });
        return;
      }
    }

    // Ejecutivos adicionales (22-12-2026, ver meetingExecutives.ts). Si falla,
    // el detalle se muestra igual, solo sin los adicionales.
    meeting.extra_executive_ids = await ejecutivosExtraDeReunion(meeting.id).catch((err) => {
      console.error(`[meetings] no se pudieron leer los ejecutivos adicionales de ${meeting.id}`, err);
      return [];
    });

    res.json(meeting);
  } catch (error) {
    console.error('Error en GET /meetings/:id', error);
    res.status(500).json({ error: 'Error consultando la reunión' });
  }
});

// Devuelve una URL firmada (temporal) para reproducir el respaldo de video
// de la reunión — el bucket es privado, no se puede linkear directo. Mismo
// scoping por client_id que GET /meetings/:id (404, no 403, para no revelar
// que la reunión existe si es de otro cliente).
meetingsRouter.get('/meetings/:id/video', requireAuth, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select client_id, video_path from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }
    if (req.peithoUser!.role === 'client') {
      const groupIds = await resolveClientGroupIds(req.peithoUser!.clientId ?? '');
      if (!meeting.client_id || !groupIds.includes(meeting.client_id)) {
        res.status(404).json({ error: 'Reunión no encontrada' });
        return;
      }
    }
    if (!meeting.video_path) {
      res.status(404).json({ error: 'Esta reunión no tiene video disponible (venció el respaldo de 30 días, o nunca se guardó)' });
      return;
    }

    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.storage
      .from(VIDEO_BUCKET)
      .createSignedUrl(meeting.video_path, VIDEO_SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      throw new Error(error?.message ?? 'Supabase Storage no devolvió una URL firmada');
    }

    res.json({ url: data.signedUrl });
  } catch (error) {
    console.error('Error en GET /meetings/:id/video', error);
    res.status(500).json({ error: 'Error generando el link del video' });
  }
});

// La extensión sube el audio grabado al terminar la llamada. Dispara la
// transcripción + análisis (Tarea 5) en segundo plano, sin bloquear la respuesta.
meetingsRouter.post('/meetings/:id/audio', upload.single('audio'), async (req, res) => {
  const { id } = req.params;

  if (!req.file) {
    res.status(400).json({ error: 'Falta el archivo de audio (campo "audio")' });
    return;
  }

  try {
    const { rowCount } = await pool.query(
      `update meetings set audio_path = $1, status = 'captured', updated_at = now() where id = $2`,
      [req.file.path, id]
    );

    if (rowCount === 0) {
      // La reunión no existe — borra el archivo que ya se guardó en disco para no dejarlo huérfano
      fs.unlink(req.file.path, () => {});
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    console.log(`[audio] guardado ${req.file.path} para la reunión ${id}`);
    res.json({ status: 'ok' });

    runAudioJob(`audio subido reunión ${id}`, () => analyzeMeetingAudio(id)).catch((error) => {
      console.error(`[analysis] falló el análisis de la reunión ${id}`, error);
    });
  } catch (error) {
    console.error('Error guardando el audio de la reunión', error);
    res.status(500).json({ error: 'Error guardando el audio' });
  }
});

// El <input type="datetime-local"> del formulario manda "YYYY-MM-DDTHH:mm"
// sin zona horaria — interpretarlo con `new Date(...)` lo toma como hora
// local del SERVIDOR (Railway corre en UTC), no la de quien llena el
// formulario (BullsEye, Chile) — mismo tipo de bug horario ya documentado
// varias veces en metasSheet.ts. Misma técnica que getUtcOffsetMinutes en
// server.ts (no exportada desde ahí, se duplica acá: es la única otra
// función del backend que necesita convertir un reloj de pared a UTC).
function parseChileLocalDateTime(naive: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(naive);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const wallClockAsUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute));
  const offsetMinutes = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Santiago',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(wallClockAsUtc))
      .map((p) => [p.type, p.value])
  );
  const asUtcInSantiago = Date.UTC(
    Number(offsetMinutes.year),
    Number(offsetMinutes.month) - 1,
    Number(offsetMinutes.day),
    Number(offsetMinutes.hour),
    Number(offsetMinutes.minute),
    Number(offsetMinutes.second)
  );
  const offset = (asUtcInSantiago - wallClockAsUtc) / 60_000;
  return new Date(wallClockAsUtc - offset * 60_000);
}

// Reunión que nunca pasó por Peitho (ningún bot, ninguna sincronización de
// Calendar — ej. el cliente la grabó por su cuenta) pero cuya transcripción
// sí existe en un archivo (PDF, Word, texto plano — ver extractText en
// knowledgeBase.ts). Pedido explícito del usuario (09-12-2026, caso real:
// SR Soluciones/AFP Modelo): poder cargarla a mano para que pase por el
// mismo análisis que cualquier otra reunión y quede reflejada en el portal.
// admin-only — crear reuniones "fantasma" sin respaldo en el calendario no
// es algo que deba quedar disponible para un usuario "client".
//
// A diferencia de /meetings/:id/audio (que actualiza una fila que YA existe,
// creada por calendarSync.ts), acá la fila nace entera en este mismo
// request — no hay evento de calendario detrás, así que no hay
// google_event_id/meet_code/meeting_url que guardar, y contacto_match_status
// se fija en 'manual' para que resolveMeetingClientAndContact (que
// analyzeMeetingAudio llama siempre, primera línea) no intente "mejorar" el
// match más tarde con el excel de metas — esta reunión nunca va a estar ahí.
meetingsRouter.post(
  '/meetings/manual',
  requireAuth,
  requireAdmin,
  uploadManualTranscript.single('transcript'),
  async (req, res) => {
    const { client_id: clientId, contraparte, empresa_nombre: empresaNombre, contacto_cargo: contactoCargo,
      contacto_industria: contactoIndustria, ejecutivo, start_time: startTime } = req.body ?? {};

    if (typeof clientId !== 'string' || !clientId.trim()) {
      res.status(400).json({ error: 'Falta el cliente' });
      return;
    }
    if (typeof contraparte !== 'string' || !contraparte.trim()) {
      res.status(400).json({ error: 'Falta el nombre del contacto' });
      return;
    }
    if (typeof empresaNombre !== 'string' || !empresaNombre.trim()) {
      res.status(400).json({ error: 'Falta el nombre de la empresa' });
      return;
    }
    const parsedStartTime = typeof startTime === 'string' && startTime ? parseChileLocalDateTime(startTime) : null;
    if (!parsedStartTime || Number.isNaN(parsedStartTime.getTime())) {
      res.status(400).json({ error: 'Falta o es inválida la fecha de la reunión' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'Falta el archivo de la transcripción (PDF, Word o texto)' });
      return;
    }

    try {
      const { rows: clientRows } = await pool.query(`select id from clients where id = $1`, [clientId.trim()]);
      if (!clientRows[0]) {
        res.status(400).json({ error: 'El cliente no existe' });
        return;
      }

      const transcriptText = await extractText(req.file.buffer, req.file.originalname);
      if (!transcriptText || !transcriptText.trim()) {
        res.status(400).json({ error: 'No se pudo extraer texto del archivo — probá con otro formato' });
        return;
      }

      const { rows } = await pool.query(
        `insert into meetings (
           client_id, contraparte, empresa_nombre, contacto_cargo, contacto_industria, ejecutivo,
           start_time, status, contacto_match_status, transcript_text, meeting_title
         ) values ($1, $2, $3, $4, $5, $6, $7, 'captured', 'manual', $8, $9)
         returning id`,
        [
          clientId.trim(),
          contraparte.trim(),
          empresaNombre.trim(),
          contactoCargo?.trim() || null,
          contactoIndustria?.trim() || null,
          ejecutivo?.trim() || null,
          parsedStartTime.toISOString(),
          transcriptText,
          `${contraparte.trim()} — ${empresaNombre.trim()}`,
        ]
      );
      const meetingId = rows[0].id;

      console.log(`[meetings] reunión manual ${meetingId} creada (cliente ${clientId}) con transcripción cargada a mano`);
      res.status(201).json({ status: 'ok', id: meetingId });

      runAudioJob(`reunión manual ${meetingId}`, () => analyzeMeetingAudio(meetingId)).catch((error) => {
        console.error(`[analysis] falló el análisis de la reunión manual ${meetingId}`, error);
      });
    } catch (error) {
      console.error('Error creando la reunión manual', error);
      res.status(500).json({ error: 'Error creando la reunión' });
    }
  }
);

// Permite pegar a mano la URL de LinkedIn del contacto — usado cuando el
// research no encuentra el perfil por búsqueda (ej. nombres homónimos, como
// pasó con "Felipe Almazan"). Se guarda para que el próximo research la use
// directo con la tool web_fetch en vez de adivinar por búsqueda.
meetingsRouter.put('/meetings/:id/contacto-linkedin', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { linkedin_url } = req.body ?? {};

  if (typeof linkedin_url !== 'string') {
    res.status(400).json({ error: 'Falta el campo linkedin_url' });
    return;
  }

  const trimmed = linkedin_url.trim();
  if (trimmed && !/^https?:\/\/([\w-]+\.)*linkedin\.com\//i.test(trimmed)) {
    res.status(400).json({ error: 'La URL debe ser un link de linkedin.com' });
    return;
  }

  try {
    const { rowCount } = await pool.query(
      `update meetings set contacto_linkedin_url = $1, updated_at = now() where id = $2`,
      [trimmed || null, id]
    );

    if (rowCount === 0) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error guardando la URL de LinkedIn del contacto', error);
    res.status(500).json({ error: 'Error guardando la URL' });
  }
});

// Corregir/asignar a mano el cliente de una reunión — admin-only. Necesario
// para reuniones que se llevan un bot por invitación manual (Fase H, punto b,
// todavía sin conectar) o cualquier caso donde el match automático contra el
// excel de metas (metasSheet.ts) se equivocó o nunca hizo match.
meetingsRouter.put('/meetings/:id/client', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { client_id } = req.body ?? {};

  if (client_id !== null && typeof client_id !== 'string') {
    res.status(400).json({ error: 'client_id debe ser un string (uuid) o null' });
    return;
  }

  try {
    if (client_id) {
      const { rowCount } = await pool.query(`select id from clients where id = $1`, [client_id]);
      if (rowCount === 0) {
        res.status(400).json({ error: 'El cliente indicado no existe' });
        return;
      }
    }

    const { rowCount } = await pool.query(
      `update meetings set client_id = $1, updated_at = now() where id = $2`,
      [client_id, id]
    );

    if (rowCount === 0) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error corrigiendo el cliente de la reunión', error);
    res.status(500).json({ error: 'Error guardando el cliente' });
  }
});

// Edición manual admin-only de los campos de contacto/empresa — pedido
// explícito del usuario (15-09-2026): "la facultad para admin de poder
// cambiar manualmente la información de una reunión... el sales manager, el
// nombre, el cargo, todo lo que sea necesario para que el research pueda
// correr bien". Complementa (no reemplaza) el match automático contra el
// excel de metas — sirve para los casos donde ese match nunca encontró la
// fila correcta, o la encontró con datos desactualizados. Cualquier campo
// omitido en el body queda sin tocar; un string vacío borra el campo (queda
// null), a diferencia de omitirlo. Marca contacto_match_status='manual' y
// limpia cualquier candidato pendiente — una edición a mano cierra la
// revisión, no hace falta seguir preguntando.
meetingsRouter.put('/meetings/:id/contact-info', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { contacto_nombre, contacto_cargo, contacto_industria, empresa_nombre, cliente_sales_manager } = req.body ?? {};

  const fields: Array<{ column: string; value: unknown }> = [
    { column: 'contacto_nombre', value: contacto_nombre },
    { column: 'contacto_cargo', value: contacto_cargo },
    { column: 'contacto_industria', value: contacto_industria },
    { column: 'empresa_nombre', value: empresa_nombre },
    { column: 'cliente_sales_manager', value: cliente_sales_manager },
  ].filter((f) => f.value !== undefined);

  if (fields.length === 0) {
    res.status(400).json({ error: 'No se envió ningún campo para actualizar' });
    return;
  }
  if (fields.some((f) => f.value !== null && typeof f.value !== 'string')) {
    res.status(400).json({ error: 'Cada campo debe ser un string o null' });
    return;
  }

  try {
    const setClauses = fields.map((f, i) => `${f.column} = $${i + 1}`);
    const values = fields.map((f) => (typeof f.value === 'string' ? (f.value.trim() || null) : null));

    const { rowCount } = await pool.query(
      `update meetings set ${setClauses.join(', ')}, contacto_match_status = 'manual', contacto_match_candidates = null, updated_at = now()
       where id = $${fields.length + 1}`,
      [...values, id]
    );

    if (rowCount === 0) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error guardando la info de contacto de la reunión', error);
    res.status(500).json({ error: 'Error guardando los cambios' });
  }
});

// Corrige a qué ejecutivo del roster del cliente (client_executives,
// migración 033) quedó vinculada una reunión — pedido explícito del usuario
// (23-09-2026): a diferencia de /contact-info de arriba (admin-only, texto
// libre), esto lo puede hacer CUALQUIER usuario "client" de esa MISMA
// empresa (admin cliente o usuario cliente), no solo BullsEye — el caso de
// uso es justamente que el propio ejecutivo (o alguien de su equipo) corrija
// una reunión que quedó sin vincular o mal vinculada por el match automático
// contra cliente_sales_manager (texto libre del excel, no siempre confiable
// — ver matchClientExecutiveName en metasSheet.ts).
meetingsRouter.put('/meetings/:id/executive', requireAuth, async (req, res) => {
  const { id } = req.params;
  const body = req.body ?? {};
  const { client_executive_id: clientExecutiveId, extra_executive_ids: extraIds } = body;
  // 22-12-2026: el body puede traer solo extra_executive_ids (los ejecutivos
  // adicionales, ver meetingExecutives.ts) sin tocar al principal.
  const cambiaPrincipal = Object.prototype.hasOwnProperty.call(body, 'client_executive_id');

  if (cambiaPrincipal && clientExecutiveId !== null && typeof clientExecutiveId !== 'string') {
    res.status(400).json({ error: 'client_executive_id debe ser un string (uuid) o null' });
    return;
  }
  if (extraIds !== undefined && (!Array.isArray(extraIds) || extraIds.some((x: unknown) => typeof x !== 'string'))) {
    res.status(400).json({ error: 'extra_executive_ids debe ser una lista de ids' });
    return;
  }
  if (!cambiaPrincipal && extraIds === undefined) {
    res.status(400).json({ error: 'Falta client_executive_id o extra_executive_ids' });
    return;
  }

  try {
    const { rows } = await pool.query(`select client_id, client_executive_id from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    const peithoUser = req.peithoUser!;
    if (peithoUser.role === 'client') {
      const groupIds = await resolveClientGroupIds(peithoUser.clientId ?? '');
      if (!meeting.client_id || !groupIds.includes(meeting.client_id)) {
        res.status(404).json({ error: 'Reunión no encontrada' });
        return;
      }
    }

    if (cambiaPrincipal && clientExecutiveId) {
      // Grupo de external_id (mismo criterio que la base de conocimiento) —
      // el roster que ve el usuario en el selector incluye ejecutivos
      // cargados bajo cualquier variante regional del mismo cliente (ver
      // GET /clients/:id/executives), no solo el client_id exacto de esta
      // reunión puntual.
      const groupIds = await resolveClientGroupIds(meeting.client_id);
      const { rowCount } = await pool.query(
        `select id from client_executives where id = $1 and client_id = any($2)`,
        [clientExecutiveId, groupIds]
      );
      if (rowCount === 0) {
        res.status(400).json({ error: 'El ejecutivo indicado no existe para este cliente' });
        return;
      }
    }

    const principal: string | null = cambiaPrincipal ? clientExecutiveId : meeting.client_executive_id;

    if (Array.isArray(extraIds) && extraIds.length) {
      const groupIds = await resolveClientGroupIds(meeting.client_id);
      const { rows: validos } = await pool.query(
        `select id from client_executives where id = any($1) and client_id = any($2)`,
        [extraIds, groupIds]
      );
      if (validos.length !== new Set(extraIds).size) {
        res.status(400).json({ error: 'Algún ejecutivo indicado no existe para este cliente' });
        return;
      }
    }

    if (cambiaPrincipal) {
      await pool.query(`update meetings set client_executive_id = $1, updated_at = now() where id = $2`, [
        clientExecutiveId,
        id,
      ]);
    }
    // Los adicionales se reemplazan si vinieron; si no, solo se saca al nuevo
    // principal de la lista para que no quede repetido.
    const actuales = await ejecutivosExtraDeReunion(id);
    await guardarEjecutivosExtra(id, Array.isArray(extraIds) ? extraIds : actuales, principal);
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error corrigiendo el ejecutivo de la reunión', error);
    res.status(500).json({ error: 'Error guardando el ejecutivo' });
  }
});

// Resuelve una reunión que quedó 'tentative' (2+ filas candidatas del excel
// de metas para la misma fecha, sin forma de elegir una sin adivinar — ver
// matchMeetingRow en metasSheet.ts) — admin-only, pedido explícito del
// usuario ("que me permita aprobar o rechazar el match"). Body:
// { id_reunion: string } para elegir un candidato, o { id_reunion: null }
// para rechazarlos a todos (la reunión queda sin match, pero deja de estar
// pendiente de revisión).
meetingsRouter.post('/meetings/:id/resolve-tentative-match', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { id_reunion } = req.body ?? {};

  if (id_reunion !== null && typeof id_reunion !== 'string') {
    res.status(400).json({ error: 'id_reunion debe ser un string o null' });
    return;
  }

  try {
    const result = await resolveTentativeMatch(id, id_reunion);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    // El cliente recién se confirma acá — si ya tenía un bot agendado (de
    // cuando todavía estaba "tentative") y el cliente elegido usa la
    // extensión en vez del bot, hay que cancelarlo ahora.
    await cancelBotIfClientUsesExtension(id);
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error resolviendo el match tentativo de la reunión', error);
    res.status(500).json({ error: 'Error guardando la elección' });
  }
});

// Re-matching retroactivo en bloque, admin-only (09-11-2026) — pedido
// explícito del usuario después de agregar el matching por nombre real del
// contacto (desambiguarPorContacto, metasSheet.ts): ese fix solo se aplica
// solo a reuniones nuevas, porque resolveMeetingClientAndContact se dispara
// de forma lazy (recién cuando se carga la lista o el detalle) — sin este
// botón, el histórico ya quedado como 'tentative'/'none' nunca se reintenta
// con la lógica nueva salvo que alguien abra cada reunión una por una.
// Mismos criterios de exclusión que GET /meetings (recurrentes, internas) —
// no tiene sentido gastar el intento en reuniones que nunca van a ser con un
// prospecto real.
meetingsRouter.post('/meetings/rematch-all', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select id from meetings
       where coalesce(contacto_match_status, 'none') not in ('auto', 'manual')
         and recurring_event_id is null
         and (empresa_contraparte is null or lower(empresa_contraparte) <> $1)
       order by start_time desc nulls last`,
      [INTERNAL_DOMAIN]
    );

    // Pedido explícito del usuario (09-11-2026, mismo día): "cuántas
    // funcionaron y cuántas y cuáles quedan pendientes" — antes esto solo
    // devolvía el total procesado, sin decir qué pasó con cada una. Se
    // compara el status DESPUÉS de reintentar cada reunión: 'auto'/'manual'
    // cuenta como resuelta, cualquier otra cosa (sigue 'tentative' —
    // ambigua, necesita elegir a mano — o 'none' — no hay fila que
    // corresponda) se junta en `pendientes` con los datos mínimos para
    // identificarla sin tener que adivinar cuál es.
    let resueltas = 0;
    const pendientes: Array<{
      id: string;
      contraparte: string | null;
      empresa_contraparte: string | null;
      start_time: string | null;
      contacto_match_status: string;
      client_id: string | null;
      candidatos: number;
    }> = [];

    for (const row of rows) {
      await resolveMeetingClientAndContact(row.id);
      // Mismo motivo que en resolve-tentative-match: el cliente recién se
      // confirma acá, y puede resultar ser uno que graba con la extensión
      // en vez del bot.
      await cancelBotIfClientUsesExtension(row.id);
      const { rows: after } = await pool.query(
        `select id, contraparte, empresa_contraparte, start_time, contacto_match_status, client_id,
                contacto_match_candidates
         from meetings where id = $1`,
        [row.id]
      );
      const meeting = after[0];
      if (!meeting) continue;
      if (meeting.contacto_match_status === 'auto' || meeting.contacto_match_status === 'manual') {
        resueltas++;
      } else {
        // candidatos: cuántas filas del excel quedaron como posibles — 0
        // cuando el status es 'none' (nada que elegir), el largo real del
        // array guardado cuando es 'tentative' (antes el frontend asumía
        // "2+" siempre, aunque a veces 'tentative' queda con 1 solo
        // candidato irrelevante — ver fix de arriba).
        pendientes.push({
          id: meeting.id,
          contraparte: meeting.contraparte,
          empresa_contraparte: meeting.empresa_contraparte,
          start_time: meeting.start_time,
          contacto_match_status: meeting.contacto_match_status,
          client_id: meeting.client_id,
          candidatos: Array.isArray(meeting.contacto_match_candidates) ? meeting.contacto_match_candidates.length : 0,
        });
      }
    }

    res.json({ status: 'ok', total: rows.length, resueltas, pendientes });
  } catch (error) {
    console.error('Error re-matcheando reuniones en bloque', error);
    res.status(500).json({ error: 'Error re-matcheando reuniones' });
  }
});

// Reintento manual admin-only de agendar/crear el bot con join inmediato —
// pedido explícito del usuario (15-09-2026, reunión de SeguriMaxima/Felipe
// Salgado): el bot automático agotó su presupuesto de reintentos (ver
// MAX_RECALL_BOT_RETRIES en recall.ts) sin lograr entrar (Google rechazó el
// join 3 veces seguidas con sso_not_configured, un rechazo intermitente ya
// documentado). Reemplaza al workaround manual de antes (curl directo a la
// API de Recall) por un botón real en la app — cancela el bot viejo si
// existía (best-effort, no bloquea si ya no se puede cancelar) y crea uno
// nuevo con join_at=ahora, reseteando el contador de reintentos para que el
// mecanismo automático (checkAndRetryFailedRecallBots) también pueda
// reintentarlo de nuevo si este también falla.
meetingsRouter.post('/meetings/:id/retry-bot', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(
      `select meet_code, meeting_url, recall_bot_id from meetings where id = $1`,
      [id]
    );
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    const meetingUrl: string | null =
      meeting.meeting_url ?? (meeting.meet_code ? `https://meet.google.com/${meeting.meet_code}` : null);
    if (!meetingUrl) {
      res.status(400).json({ error: 'Esta reunión no tiene un link de reunión reconocible' });
      return;
    }

    if (meeting.recall_bot_id) {
      await cancelRecallBot(meeting.recall_bot_id).catch((error) => {
        // Best-effort: si el bot viejo ya despachó o Recall lo rechaza, no
        // bloquea crear el reemplazo — mismo criterio que DELETE /meetings/:id.
        console.error(`[retry-bot] no se pudo cancelar el bot viejo ${meeting.recall_bot_id} de la reunión ${id} (se ignora)`, error);
      });
    }

    const newBotId = await createRecallBot(id, meetingUrl, new Date());
    await pool.query(
      `update meetings set recall_bot_id = $1, recall_bot_retries = 0, updated_at = now() where id = $2`,
      [newBotId, id]
    );
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error reintentando el bot manualmente', error);
    res.status(500).json({ error: 'Error creando el bot' });
  }
});

// Re-sincronización manual admin-only — para una reunión de invitación al bot
// (meeting_url no nulo) cuyo contraparte/empresa_contraparte quedaron mal
// calculados por un bug ya corregido (ej. CCHC/Paula Rios, 09-09-2026: el
// código viejo no excluía a otra persona del mismo cliente además del
// organizador). Arreglar el código no corrige las filas ya guardadas — esto
// vuelve a pedir el evento a Google Calendar y recalcula todo con la lógica
// actual, sin esperar a que Calendar avise un cambio real. De paso refresca
// los campos ya matcheados del excel (ej. cliente_sales_manager, agregado
// después del primer match de esta reunión) desde la misma fila.
meetingsRouter.post('/meetings/:id/resync-calendar', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  const result = await resyncBotInviteMeeting(id);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  await refreshMatchedRowFields(id);
  res.json({ status: 'ok' });
});

// Borrado manual — admin-only, pedido explícito del usuario para poder
// limpiar reuniones creadas por error (ej. un evento de prueba, un
// duplicado, una sincronización que enganchó algo que no correspondía).
// Best-effort: si la reunión ya tiene un bot de Recall agendado, se intenta
// cancelar primero (mismo criterio que cancelStaleRecallBotIfRescheduled en
// calendarSync.ts) para no dejar un bot entrando solo a una reunión que en
// Peitho ya no existe; un fallo cancelando no bloquea el borrado en sí.
meetingsRouter.delete('/meetings/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select recall_bot_id from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    if (meeting.recall_bot_id) {
      try {
        await cancelRecallBot(meeting.recall_bot_id);
      } catch (error) {
        console.error(`[meetings] no se pudo cancelar el bot de Recall ${meeting.recall_bot_id} al borrar la reunión ${id}`, error);
      }
    }

    await pool.query(`delete from meetings where id = $1`, [id]);
    console.log(`[meetings] reunión ${id} borrada a mano`);
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error borrando la reunión', error);
    res.status(500).json({ error: 'Error borrando la reunión' });
  }
});

// Recuperación manual para una reunión que quedó pegada en status='scheduled'
// pese a que el bot de Recall ya terminó de grabar — pasa cuando el proceso
// se cayó a mitad del webhook de /webhooks/recall (ej. el OOM real del
// respaldo de video, 08-09-2026, ver webhooks.ts) antes de guardar
// audio_path/transcript_text/status. Recall/Svix no reintentan el evento
// 'done' indefinidamente, así que sin esto una reunión así queda perdida para
// siempre. Requiere que la reunión ya tenga recall_bot_id (si nunca se
// agendó un bot, no hay nada que reprocesar). Corre en el mismo proceso que
// el resto del backend — no evita un OOM si el video sigue causándolo, pero
// el respaldo de video está desactivado, así que este camino ya no debería
// cargar el archivo completo en memoria.
meetingsRouter.post('/meetings/:id/reprocess', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select recall_bot_id, status from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }
    if (!meeting.recall_bot_id) {
      res.status(400).json({ error: 'Esta reunión no tiene un bot de grabación asociado' });
      return;
    }

    console.log(`[reprocess] reunión ${id}: reprocesamiento manual solicitado (status actual=${meeting.status})...`);
    res.json({ status: 'ok' });

    runAudioJob(`reprocesamiento manual reunión ${id}`, () => processRecallDone(meeting.recall_bot_id, id)).catch((error) => {
      console.error(`[reprocess] falló el reprocesamiento manual de la reunión ${id}`, error);
    });
  } catch (error) {
    console.error('Error iniciando el reprocesamiento manual de la reunión', error);
    res.status(500).json({ error: 'Error iniciando el reprocesamiento' });
  }
});

// Recalcula el análisis de una reunión que YA tiene transcript_text guardado
// (venga de Recall o de Deepgram) — pedido explícito del usuario (10-09-2026)
// para poder reprocesar reuniones viejas cuando cambia el prompt/schema de
// análisis (ej. el Fit Score nuevo) sin gastar de nuevo la descarga de
// audio/transcript de Recall ni depender de que el bot siga disponible ahí.
// A diferencia de /reprocess (que vuelve a bajar todo desde Recall vía
// processRecallDone), esto llama directo a analyzeMeetingAudio, que ya
// prioriza transcript_text por sobre volver a transcribir (ver
// postMeetingAnalysis.ts) — no toca la API de Recall en ningún momento.
meetingsRouter.post('/meetings/:id/reanalyze', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select id, transcript_text from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }
    if (!meeting.transcript_text) {
      res.status(400).json({
        error: 'Esta reunión no tiene transcripción guardada — no se puede recalcular sin volver a grabar',
      });
      return;
    }

    console.log(`[reanalyze] reunión ${id}: recálculo manual solicitado (reusando transcript guardado)...`);
    res.json({ status: 'ok' });

    runAudioJob(`reanálisis manual reunión ${id}`, () => analyzeMeetingAudio(id)).catch((error) => {
      console.error(`[reanalyze] falló el recálculo manual de la reunión ${id}`, error);
    });
  } catch (error) {
    console.error('Error iniciando el recálculo del análisis', error);
    res.status(500).json({ error: 'Error iniciando el recálculo' });
  }
});

// Dispara el research pre-reunión (Paso 2 del roadmap frontend) — a diferencia
// del análisis post-reunión, esto NO es automático: el ejecutivo lo pide con
// un botón ("Iniciar research") desde el frontend, porque no todas las
// reuniones agendadas son con un prospecto real y correrlo en todas gastaría
// créditos de la API sin necesidad (requisito explícito del usuario).
//
// Abierto a rol "cliente" (23-09-2026, pedido explícito del usuario — venta
// de Peitho directo a los ejecutivos del cliente, no solo a BullsEye). Ya no
// es admin-only, pero sigue con dos guardas: (a) mismo scoping por client_id
// que el resto del detalle (404, no 403, para no revelar que la reunión
// existe); (b) tope de 2 corridas por reunión SOLO para el rol "cliente" —
// un admin de BullsEye puede seguir relanzando el research las veces que
// necesite (ej. para corregir un resultado malo), pero un cliente externo
// gastando créditos de la API sin límite es justo el riesgo que este límite
// existe para evitar, ahora que se cobra por el acceso.
meetingsRouter.post('/meetings/:id/research', requireAuth, async (req, res) => {
  const { id } = req.params;
  const MAX_CLIENT_RESEARCH_RUNS = 2;

  try {
    const { rows } = await pool.query(`select client_id, research_run_count from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    const peithoUser = req.peithoUser!;
    if (peithoUser.role === 'client') {
      const groupIds = await resolveClientGroupIds(peithoUser.clientId ?? '');
      if (!meeting.client_id || !groupIds.includes(meeting.client_id)) {
        res.status(404).json({ error: 'Reunión no encontrada' });
        return;
      }
      if (meeting.research_run_count >= MAX_CLIENT_RESEARCH_RUNS) {
        res.status(429).json({
          error: `Ya se generó el research ${MAX_CLIENT_RESEARCH_RUNS} veces para esta reunión — contacta a BullsEye si necesitas relanzarlo de nuevo.`,
        });
        return;
      }
    }

    await pool.query(
      `update meetings set pre_brief_status = 'running', research_run_count = research_run_count + 1, updated_at = now() where id = $1`,
      [id]
    );

    console.log(`[pre-brief] research iniciado para la reunión ${id} (rol=${peithoUser.role})`);
    res.json({ status: 'ok' });

    generatePreMeetingBrief(id).catch((error) => {
      console.error(`[pre-brief] falló el research de la reunión ${id}`, error);
    });
  } catch (error) {
    console.error('Error iniciando el research de la reunión', error);
    res.status(500).json({ error: 'Error iniciando el research' });
  }
});

// Compartir el research pre-reunión con el cliente (10-09-2026), pedido
// explícito del usuario: genera (o reusa, si ya se había generado antes) un
// token de solo lectura para ESTA reunión — el link público
// (/research-compartido/:token en el frontend, GET /public/research/:token
// acá) no requiere login y solo expone el research + los datos mínimos de
// contacto/empresa, nunca el análisis post-reunión, la base de conocimiento,
// ni ninguna otra reunión (ver routes/publicResearch.ts).
meetingsRouter.post('/meetings/:id/research/share', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select research_share_token from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    let token = meeting.research_share_token as string | null;
    if (!token) {
      token = randomUUID();
      await pool.query(`update meetings set research_share_token = $1 where id = $2`, [token, id]);
    }

    res.json({ token });
  } catch (error) {
    console.error('Error generando el link de research compartido', error);
    res.status(500).json({ error: 'Error generando el link' });
  }
});

// Revocar el link — pedido explícito del usuario (10-09-2026): si el token ya
// se compartió, borrarlo invalida el link viejo de inmediato (deja de
// matchear en GET /public/research/:token). Un próximo "Compartir" genera un
// token nuevo, distinto — el link viejo nunca vuelve a funcionar.
meetingsRouter.delete('/meetings/:id/research/share', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rowCount } = await pool.query(`update meetings set research_share_token = null where id = $1`, [id]);
    if (rowCount === 0) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error revocando el link de research compartido', error);
    res.status(500).json({ error: 'Error revocando el link' });
  }
});

// Compartir el análisis/feedback post-reunión con el cliente (11-09-2026),
// pedido explícito del usuario ("la posibilidad de generar un link para
// compartir el feedback de una reunion con el cliente... que en ese link
// solo se pueda ver el feedback de esa reunion y nada mas de peitho") —
// mismo patrón que /research/share arriba: genera (o reusa) un token de solo
// lectura para ESTA reunión, resuelto en /analisis-compartido/:token (sin
// login, ver routes/publicAnalysis.ts), que nunca expone el pre_brief, la
// transcripción, ni ninguna otra reunión.
meetingsRouter.post('/meetings/:id/analysis/share', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(`select analysis_share_token from meetings where id = $1`, [id]);
    const meeting = rows[0];
    if (!meeting) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }

    let token = meeting.analysis_share_token as string | null;
    if (!token) {
      token = randomUUID();
      await pool.query(`update meetings set analysis_share_token = $1 where id = $2`, [token, id]);
    }

    res.json({ token });
  } catch (error) {
    console.error('Error generando el link de análisis compartido', error);
    res.status(500).json({ error: 'Error generando el link' });
  }
});

meetingsRouter.delete('/meetings/:id/analysis/share', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const { rowCount } = await pool.query(`update meetings set analysis_share_token = null where id = $1`, [id]);
    if (rowCount === 0) {
      res.status(404).json({ error: 'Reunión no encontrada' });
      return;
    }
    res.json({ status: 'ok' });
  } catch (error) {
    console.error('Error revocando el link de análisis compartido', error);
    res.status(500).json({ error: 'Error revocando el link' });
  }
});
