// Fase H — Recall.ai crea un bot ("Peitho") que se une a la reunión y la
// graba, reemplazando chrome.tabCapture (la extensión de Chrome).
//
// El análisis post-reunión (Claude, en postMeetingAnalysis.ts) transcribe con
// Deepgram sobre el audio descargado — el intento de reemplazarlo por el
// transcript nativo de Recall (recording_config.transcript) quedó revertido
// por ahora, ver el comentario en createRecallBot() con el detalle de los dos
// intentos fallidos reales.
//
// Confirmado con una llamada real a la API (curl, 01-09-2026 y 03-09-2026,
// esta última con un bot que grabó una llamada real de punta a punta):
//   - El endpoint de Create/Retrieve Bot vive bajo /api/v1/bot/, NO /v2/
//     (v2 devuelve 404 — solo google-login-groups y otros recursos nuevos
//     usan v2, el recurso "bot" en sí sigue siendo v1).
//   - El campo `metadata` sí existe en el schema (confirmado, vino de vuelta
//     como `{}` en la respuesta).
//   - Por default Recall SOLO genera el video mezclado (`media_shortcuts.
//     video_mixed`) — el audio-solo (`media_shortcuts.audio_mixed`) viene
//     `null` a menos que se pida explícitamente con `audio_mixed_mp3: {}`
//     dentro de `recording_config` al crear el bot (confirmado real: sin
//     este campo, `audio_mixed` quedó `null` en la respuesta de un bot que
//     sí completó la grabación).

import fs from 'fs';
import path from 'path';
import { pool } from './db';
import { resolveMeetingClientAndContact, getRealizadoForMatchId } from './metasSheet';
import { clientTienePeitho } from './informeBullseye';

// Imagen que muestra el bot como su "cámara" mientras graba (logo de Peitho,
// 1280x720 JPEG generado a partir de logo-peitho-transparent.png en
// peitho-frontend/public) — Recall exige base64 vía
// recording_config.automatic_video_output, no un archivo/URL. Se lee y
// codifica una sola vez (no en cada bot creado): el archivo no cambia en
// caliente, y a diferencia del bot signed-in de Google (que usa la foto de
// perfil de la cuenta), un bot anónimo (ej. Teams) no tiene otra forma de
// mostrar marca — sin esto, su recuadro de video queda en negro.
const BOT_VIDEO_IMAGE_PATH = path.join(__dirname, '..', 'assets', 'recall-bot-video.jpg');
let cachedBotVideoBase64: string | null | undefined;
function getBotVideoBase64(): string | null {
  if (cachedBotVideoBase64 !== undefined) return cachedBotVideoBase64;
  try {
    cachedBotVideoBase64 = fs.readFileSync(BOT_VIDEO_IMAGE_PATH).toString('base64');
  } catch (error) {
    console.error(`[recall] no se pudo leer la imagen del bot (${BOT_VIDEO_IMAGE_PATH})`, error);
    cachedBotVideoBase64 = null;
  }
  return cachedBotVideoBase64;
}

function getRecallConfig(): { apiKey: string; region: string; loginGroupId: string | null } {
  const apiKey = process.env.RECALL_API_KEY;
  const region = process.env.RECALL_REGION;
  if (!apiKey || !region) {
    throw new Error('Faltan RECALL_API_KEY o RECALL_REGION en las variables de entorno (ver .env.example)');
  }
  return { apiKey, region, loginGroupId: process.env.RECALL_GOOGLE_LOGIN_GROUP_ID ?? null };
}

function recallApiUrl(region: string, path: string): string {
  return `https://${region}.recall.ai/api/v1${path}`;
}

const RECALL_TIMEOUT_MS = 15_000;

// Sin esto, un fetch a Recall que se cuelga (red lenta, algo raro del lado de
// Recall) deja la promesa pendiente para siempre — y con eso,
// scheduleRecallBotForMeeting() (llamado desde el sync de calendario) se
// cuelga entero. Mismo patrón que ya usa transcribeAudio en postMeetingAnalysis.ts.
async function fetchRecall(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RECALL_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

// Crea el bot programado para unirse a la reunión a la hora indicada
// (`joinAt`) — Recall lo mantiene en espera y lo hace entrar solo, no hace
// falta un cron propio para "despertar" al bot en el momento justo.
export async function createRecallBot(meetingId: string, meetingUrl: string, joinAt: Date): Promise<string> {
  const { apiKey, region, loginGroupId } = getRecallConfig();

  const body: Record<string, unknown> = {
    meeting_url: meetingUrl,
    bot_name: 'Peitho',
    join_at: joinAt.toISOString(),
    // Referencia de vuelta a nuestra reunión — confirmado que "metadata" es
    // el campo correcto (ver nota arriba).
    metadata: { peitho_meeting_id: meetingId },
    // audio_mixed_mp3: se sigue pidiendo igual — respaldo de 30 días (ver
    // videoRetention.ts) y última red de seguridad si el transcript fallara
    // por cualquier motivo (analyzeMeetingAudio cae a Deepgram sobre este
    // audio solo si transcript_text viene vacío).
    //
    // transcript.provider.recallai_streaming (03-12-2026, pedido explícito
    // del usuario — "que Recall sea la única fuente, eliminar Deepgram"):
    // dos intentos anteriores de pedir un transcript nativo de Recall
    // (ambos con proveedores que dependen de Deepgram) fallaron en
    // producción, justo antes de reuniones reales, y quedó revertido sin
    // reintentar:
    //   1. "deepgram_async" no es un valor de proveedor válido — 400 de
    //      Recall, cancela la creación ENTERA del bot (ni siquiera entraba a
    //      la reunión).
    //   2. "deepgram_streaming" (nombre correcto) también falló: 400
    //      "Deepgram credentials not configured" — exige cargar una API key
    //      de Deepgram propia en el dashboard de Recall, paso manual nunca
    //      hecho.
    // `recallai_streaming` es el motor de transcripción PROPIO de Recall
    // (documentación oficial, confirmado por búsqueda — docs.recall.ai) — no
    // depende de ninguna cuenta ni clave externa, nada que configurar en su
    // dashboard. Elimina la dependencia de Deepgram para toda reunión que
    // pase por el bot (que es la gran mayoría del volumen y lo que estaba
    // agotando el crédito de Deepgram) — Deepgram directo (transcribeAudio en
    // postMeetingAnalysis.ts) queda solo como respaldo si esto llegara a
    // fallar, y como único método para las reuniones capturadas por la
    // extensión de Chrome (que no pasan por el bot en absoluto).
    recording_config: {
      audio_mixed_mp3: {},
      transcript: {
        provider: {
          recallai_streaming: {},
        },
      },
    },
  };

  // Logo de Peitho como "cámara" del bot — mismo tanto antes (in_call_not_
  // recording, mientras espera/se conecta) como durante la grabación
  // (in_call_recording), así nunca queda un recuadro negro. Confirmado por
  // documentación de Recall que este campo va en la raíz del body, no dentro
  // de recording_config.
  const botVideoBase64 = getBotVideoBase64();
  if (botVideoBase64) {
    body.automatic_video_output = {
      in_call_recording: { kind: 'jpeg', b64_data: botVideoBase64 },
      in_call_not_recording: { kind: 'jpeg', b64_data: botVideoBase64 },
    };
  }

  // El campo google_meet solo aplica (y solo lo acepta Recall) si el link es
  // de Meet — para Teams no hace falta nada acá: el signed-in bot de Teams
  // se configura una vez a nivel de cuenta en el dashboard de Recall, no por
  // bot creado (ver CLAUDE.md, Fase H).
  if (loginGroupId && meetingUrl.includes('meet.google.com')) {
    body.google_meet = { google_login_group_id: loginGroupId };
  }

  const res = await fetchRecall(recallApiUrl(region, '/bot/'), {
    method: 'POST',
    headers: {
      Authorization: `Token ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw new Error(`Recall respondió ${res.status} creando el bot: ${await res.text()}`);
  }

  const data = await res.json();
  return data.id;
}

// Cancela un bot que todavía no despachó (join_at futuro, no entró a la
// reunión) — Recall no tiene forma de "reagendar" un join_at directo
// (confirmado mirando el dashboard: el menú de acciones de un bot
// "Scheduled" solo tiene Delete, no Edit/Reschedule), así que la única forma
// de corregir el horario es cancelar y crear uno nuevo. Se usa cuando una
// reunión se reagenda (start_time cambia) después de que ya existía un bot
// creado para el horario viejo — ver el bug real documentado en
// calendarSync.ts. 404 (ya cancelado/borrado a mano, o ya se despachó) no es
// un error real acá.
export async function cancelRecallBot(botId: string): Promise<void> {
  const { apiKey, region } = getRecallConfig();
  const res = await fetchRecall(recallApiUrl(region, `/bot/${botId}/`), {
    method: 'DELETE',
    headers: { Authorization: `Token ${apiKey}` },
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Recall respondió ${res.status} cancelando el bot ${botId}: ${await res.text()}`);
  }
}

// Modo de captura por cliente (12-11-2026, pedido explícito del usuario):
// cubre el caso en que el cliente de una reunión recién se resuelve DESPUÉS
// de que ya se le había agendado un bot (ej. invitación manual al bot,
// requireClientMatch:false — el bot se crea antes de saber a qué cliente
// pertenece). scheduleRecallBotForMeetingInner por sí solo no alcanza para
// esto: su primer chequeo descarta cualquier reunión que YA tenga
// recall_bot_id, sin llegar a mirar el capture_mode del cliente. Se llama
// desde routes/meetings.ts (no desde acá mismo) para no crear un import
// circular con metasSheet.ts, que este módulo ya importa.
export async function cancelBotIfClientUsesExtension(meetingId: string): Promise<void> {
  const { rows } = await pool.query(`select client_id, recall_bot_id from meetings where id = $1`, [meetingId]);
  const meeting = rows[0];
  if (!meeting?.client_id || !meeting.recall_bot_id) return;

  const { rows: clientRows } = await pool.query(`select capture_mode from clients where id = $1`, [meeting.client_id]);
  if (clientRows[0]?.capture_mode !== 'extension') return;

  console.log(
    `[recall] reunión ${meetingId}: cliente pasó a modo "extension" — cancelando el bot ${meeting.recall_bot_id} ya agendado`
  );
  try {
    await cancelRecallBot(meeting.recall_bot_id);
  } catch (error) {
    console.error(`[recall] no se pudo cancelar el bot ${meeting.recall_bot_id} de la reunión ${meetingId} (se ignora)`, error);
  }
  await pool.query(`update meetings set recall_bot_id = null, recall_bot_retries = 0 where id = $1`, [meetingId]);
}

// Se llama cuando el webhook de Recall avisa que la grabación ya está lista.
// Devuelve la URL para descargar el audio/video de la reunión.
export async function getRecallRecordingUrl(botId: string): Promise<string> {
  const { apiKey, region } = getRecallConfig();

  const res = await fetchRecall(recallApiUrl(region, `/bot/${botId}/`), {
    headers: { Authorization: `Token ${apiKey}` },
  });

  if (!res.ok) {
    throw new Error(`Recall respondió ${res.status} consultando el bot ${botId}: ${await res.text()}`);
  }

  const data = await res.json();

  const url = data?.recordings?.[0]?.media_shortcuts?.audio_mixed?.data?.download_url;
  if (!url) {
    throw new Error(`No se encontró la URL de descarga de la grabación para el bot ${botId}`);
  }
  return url;
}

// Igual que getRecallRecordingUrl, pero para el transcript nativo de Recall
// (media_shortcuts.transcript) — confirmado por documentación real que el
// JSON descargado es un array de segmentos por participante:
// [{ participant: { name, ... }, words: [{ text, ... }, ...] }, ...].
export async function getRecallTranscriptUrl(botId: string): Promise<string> {
  const { apiKey, region } = getRecallConfig();

  const res = await fetchRecall(recallApiUrl(region, `/bot/${botId}/`), {
    headers: { Authorization: `Token ${apiKey}` },
  });

  if (!res.ok) {
    throw new Error(`Recall respondió ${res.status} consultando el bot ${botId}: ${await res.text()}`);
  }

  const data = await res.json();

  const url = data?.recordings?.[0]?.media_shortcuts?.transcript?.data?.download_url;
  if (!url) {
    throw new Error(`No se encontró la URL de descarga del transcript para el bot ${botId}`);
  }
  return url;
}

// Igual que getRecallRecordingUrl, pero para el video mezclado
// (media_shortcuts.video_mixed) — a diferencia del audio, Recall lo genera
// por default sin que haga falta pedirlo en recording_config (ver
// createRecallBot). Se usa para guardar un respaldo de 30 días en Supabase
// Storage (ver webhooks.ts).
export async function getRecallVideoUrl(botId: string): Promise<string> {
  const { apiKey, region } = getRecallConfig();

  const res = await fetchRecall(recallApiUrl(region, `/bot/${botId}/`), {
    headers: { Authorization: `Token ${apiKey}` },
  });

  if (!res.ok) {
    throw new Error(`Recall respondió ${res.status} consultando el bot ${botId}: ${await res.text()}`);
  }

  const data = await res.json();

  const url = data?.recordings?.[0]?.media_shortcuts?.video_mixed?.data?.download_url;
  if (!url) {
    throw new Error(`No se encontró la URL de descarga del video para el bot ${botId}`);
  }
  return url;
}

// Devuelve el bot completo tal cual lo entrega Recall (status_changes
// incluido) — usado por checkAndRetryFailedRecallBots para ver en qué quedó
// un bot después de su intento de unirse, y por checkStuckMeetingsWithoutRecording
// para lo mismo pero sobre reuniones que ni siquiera llegaron a 'captured'.
async function getRecallBot(botId: string): Promise<any> {
  const { apiKey, region } = getRecallConfig();

  const res = await fetchRecall(recallApiUrl(region, `/bot/${botId}/`), {
    headers: { Authorization: `Token ${apiKey}` },
  });

  if (!res.ok) {
    throw new Error(`Recall respondió ${res.status} consultando el bot ${botId}: ${await res.text()}`);
  }

  return res.json();
}

// Bug real (15-09-2026, SeguriMaxima/Felipe Salgado): el bot original (creado
// con margen de sobra, con el join_at correcto) SÍ intentó entrar a horario,
// pero Google lo rechazó con sso_not_configured 3 VECES SEGUIDAS — un caso
// más severo del rechazo intermitente ya documentado (07-09-2026), donde
// hasta ahora un solo reintento alcanzaba. Con el tope viejo de 2 reintentos
// (3 intentos en total), el tercero también falló y ya no quedaba
// presupuesto para un cuarto — la reunión se quedó sin bot pese a que el
// mecanismo automático funcionó exactamente como está diseñado, solo que la
// mala suerte duró más intentos de los que el tope permitía. Subido a 5 —
// cada reintento es barato (un join fallido no genera ninguna grabación que
// cobrar) y la naturaleza intermitente del problema hace que más intentos
// signifiquen más chances de que uno entre limpio.
const MAX_RECALL_BOT_RETRIES = 5;

// Confirmado real (07-09-2026, con dos reuniones reales de prospectos en
// juego): el bot puede fallar al entrar con "sso_not_configured" aunque toda
// la config esté bien (Recall dashboard mostraba el login "Ready") — es un
// rechazo intermitente de Google al momento real de unirse, no un problema de
// configuración persistente. Un segundo bot creado inmediatamente después
// entró sin problema. Esta función revisa periódicamente los bots de
// reuniones que ya deberían haber intentado unirse y, si fallaron
// específicamente por esto, crea un bot nuevo (join inmediato) en vez de
// depender de que alguien lo note a mano en plena reunión.
//
// Se acota a sub_code === 'sso_not_configured' a propósito (no cualquier
// "fatal") — otros motivos de fallo (ej. link de reunión inválido) son
// permanentes y reintentar no cambiaría nada, solo gastaría bot-horas.
export async function checkAndRetryFailedRecallBots(): Promise<void> {
  if (!process.env.RECALL_API_KEY || !process.env.RECALL_REGION) return; // Recall no configurado — no-op

  const { rows } = await pool.query(
    `select id, meet_code, meeting_url, start_time, recall_bot_id, recall_bot_retries
     from meetings
     where recall_bot_id is not null
       and status not in ('captured', 'analyzed')
       and recall_bot_retries < $1
       and start_time <= now() - interval '90 seconds'
       and start_time >= now() - interval '20 minutes'`,
    [MAX_RECALL_BOT_RETRIES]
  );

  for (const meeting of rows) {
    const meetingUrl: string | null =
      meeting.meeting_url ?? (meeting.meet_code ? `https://meet.google.com/${meeting.meet_code}` : null);
    if (!meetingUrl) continue; // no debería pasar (scheduleRecallBotForMeeting ya exige meetingUrl), pero por las dudas

    try {
      const bot = await getRecallBot(meeting.recall_bot_id);
      const lastStatus = bot?.status_changes?.[bot.status_changes.length - 1];
      if (lastStatus?.code !== 'fatal' || lastStatus?.sub_code !== 'sso_not_configured') continue;

      console.log(
        `[recall] reunión ${meeting.id}: bot ${meeting.recall_bot_id} falló con sso_not_configured (reintento ${
          meeting.recall_bot_retries + 1
        }/${MAX_RECALL_BOT_RETRIES}), creando uno nuevo con join inmediato...`
      );
      const newBotId = await createRecallBot(meeting.id, meetingUrl, new Date());
      await pool.query(
        `update meetings set recall_bot_id = $1, recall_bot_retries = recall_bot_retries + 1, updated_at = now() where id = $2`,
        [newBotId, meeting.id]
      );
      console.log(`[recall] reunión ${meeting.id}: bot reintentado (${newBotId})`);
    } catch (error) {
      console.error(`[recall] error reintentando el bot de la reunión ${meeting.id}`, error);
    }
  }
}

// Red de seguridad para bots ya agendados con un horario desalineado —
// cancelStaleRecallBotIfRescheduled (calendarSync.ts) corrige esto hacia
// adelante en el momento del reagendado, pero esta función revisa
// periódicamente (mismo intervalo que checkAndRetryFailedRecallBots, ver
// server.ts) los bots ya creados por si alguno quedó desalineado de todos
// modos — bug real (09-09-2026, reunión de hacku.com/Edward Rojas): un bot
// quedó apuntando a un join_at de un horario viejo después de un reagendado,
// sin ningún error en los logs que lo explicara, y Peitho se perdió la
// reunión entera. Tolerancia de 2 minutos entre join_at y start_time para no
// disparar por redondeos menores que no son el bug real.
//
// Ya NO se filtra por `start_time > now()` — segundo bug real encontrado el
// mismo día: para una reunión cuyo start_time YA PASÓ pero cuyo bot quedó
// desalineado apuntando a una fecha futura (ej. la misma reunión de Edward
// Rojas, con el bot todavía "Scheduled for September 10" un día después de
// que la reunión real ya había ocurrido), no tiene sentido CREAR un
// reemplazo (la reunión ya no va a pasar), pero tampoco hay que dejar ese
// bot huérfano esperando entrar solo a una reunión ya terminada — se separa
// en dos ramas: reunión futura → cancelar y recrear (como antes); reunión ya
// pasada → cancelar nomás, sin crear nada, y limpiar recall_bot_id.
export async function checkAndFixStaleRecallBots(): Promise<void> {
  if (!process.env.RECALL_API_KEY || !process.env.RECALL_REGION) return; // Recall no configurado — no-op

  // Bug real (14-09-2026): esta consulta no acotaba start_time (a propósito,
  // ver el comentario de arriba sobre cubrir reuniones ya pasadas) — con el
  // volumen actual eso significa pedirle a Recall el estado de CADA reunión
  // "scheduled" con bot que exista, sin importar cuán lejos en el futuro esté,
  // CADA 60 SEGUNDOS para siempre hasta que se capture. Recall mandó un
  // aviso real de "80% del rate limit" en /api/v1/bot/{id} (300/min) — no
  // hacía falta ningún cambio del lado de Recall, el problema era que
  // acumulábamos cientos de reuniones futuras lejanas en el mismo chequeo por
  // minuto. Basta con revisar una ventana angosta alrededor de "ahora" (±48h)
  // — una reunión desalineada de acá a 3 semanas no es urgente de corregir
  // todavía, se va a revisar igual cuando entre en esta ventana.
  //
  // Segundo bug real (15-09-2026): la ventana de ±48h seguía dejando pasar
  // rate limits reales — confirmado con un bot real que recibió 429 sin parar
  // durante más de un día seguido (desde ~44h antes de su propio start_time,
  // que ya caía dentro de la ventana). El intervalo de 60s (compartido con
  // checkAndRetryFailedRecallBots, que sí necesita esa frecuencia porque
  // reintenta bots que están a punto de entrar) era demasiado seguido para
  // esta función — a diferencia de un reintento de join que sí es urgente
  // segundo a segundo, una reunión desalineada 40 horas en el futuro no
  // necesita revisarse cada minuto; alcanza de sobra con cada 5 minutos (ver
  // el intervalo propio en server.ts). Esto solo achica CUÁNTAS veces se
  // llama a Recall en total, no achica la ventana de reuniones cubiertas.
  const { rows } = await pool.query(
    `select id, meet_code, meeting_url, start_time, recall_bot_id
     from meetings
     where recall_bot_id is not null
       and status = 'scheduled'
       and start_time between now() - interval '48 hours' and now() + interval '48 hours'`
  );

  for (const meeting of rows) {
    const meetingUrl: string | null =
      meeting.meeting_url ?? (meeting.meet_code ? `https://meet.google.com/${meeting.meet_code}` : null);
    if (!meetingUrl) continue; // no debería pasar, pero por las dudas

    try {
      const bot = await getRecallBot(meeting.recall_bot_id);
      if (!bot?.join_at) continue; // sin join_at en la respuesta — ya despachó o algo distinto, no tocar

      const botJoinAtMs = new Date(bot.join_at).getTime();
      // Si el bot ya está a punto de despachar (o ya debería haberlo hecho),
      // no hay que tocarlo — puede estar entrando a la reunión justo ahora.
      if (botJoinAtMs <= Date.now() + 60_000) continue;

      const meetingStartMs = new Date(meeting.start_time).getTime();
      if (Math.abs(botJoinAtMs - meetingStartMs) <= 2 * 60_000) continue; // alineado, nada que hacer

      if (meetingStartMs <= Date.now()) {
        // La reunión ya pasó y el bot quedó apuntando a una fecha futura
        // equivocada — limpieza de huérfano, sin crear reemplazo.
        console.log(
          `[recall] reunión ${meeting.id}: bot ${meeting.recall_bot_id} quedó huérfano (join_at=${bot.join_at} futuro, pero la reunión ya pasó, start_time=${meeting.start_time}) — cancelando sin reemplazo...`
        );
        await cancelRecallBot(meeting.recall_bot_id);
        await pool.query(`update meetings set recall_bot_id = null, updated_at = now() where id = $1`, [meeting.id]);
        console.log(`[recall] reunión ${meeting.id}: bot huérfano cancelado`);
        continue;
      }

      console.log(
        `[recall] reunión ${meeting.id}: bot ${meeting.recall_bot_id} desalineado (join_at=${bot.join_at}, start_time=${meeting.start_time}) — cancelando y recreando con el horario correcto...`
      );
      await cancelRecallBot(meeting.recall_bot_id);
      const newBotId = await createRecallBot(meeting.id, meetingUrl, new Date(meeting.start_time));
      await pool.query(`update meetings set recall_bot_id = $1, updated_at = now() where id = $2`, [
        newBotId,
        meeting.id,
      ]);
      console.log(`[recall] reunión ${meeting.id}: bot recreado (${newBotId}) con el horario correcto`);
    } catch (error) {
      console.error(`[recall] error revisando/corrigiendo el bot de la reunión ${meeting.id}`, error);
    }
  }
}

// Dos vías para que una reunión se lleve un bot (decidido explícitamente por
// el usuario, ver CLAUDE.md Fase H): (a) hace match con el excel de metas —
// implementado acá; (b) alguien invita al bot a mano a una reunión — todavía
// no implementado, requiere sincronizar el calendario propio de
// bot@peithob2b.com (mismo mecanismo de events.watch que ya existe para los
// ejecutivos).
//
// Se llama desde dos puntos (calendarSync.ts, apenas se sincroniza el evento;
// y meetings.ts, cada vez que se carga el listado/detalle) para cubrir ambos
// timings reales: la reunión ya tiene su fila en el excel de metas cuando se
// agenda, o recién se agrega al excel después — nunca rompe nada llamarlo de
// más, es idempotente (no-op si ya tiene recall_bot_id, o si nunca hace match).
// Bug real (15-09-2026, SeguriMaxima/Felipe Salgado): esta reunión ya vivía
// en Peitho desde antes (invitación al bot), pero recall_bot_id nunca se
// llegó a setear — el intento original de agendar el bot falló en silencio
// en algún momento (un error de red o de la API de Recall dentro del
// try/catch de esta función solo queda logueado, sin ninguna alerta
// visible — ver checkAndScheduleMissingRecallBots más abajo, agregado por
// esto mismo). Para cuando alguien recargó la reunión (o el evento se volvió
// a sincronizar), start_time YA HABÍA PASADO, y el chequeo de abajo se
// negaba a agendar un bot para cualquier reunión "vieja" sin ningún margen —
// quedó bloqueada para siempre pese a estar ocurriendo en ese momento. Con
// este margen, una reunión que empezó hace poco (probablemente sigue en
// curso) todavía puede recibir un bot — con join_at=ahora, no el horario
// original, para que entre de inmediato en vez de esperar a una hora que ya
// pasó.
const RECALL_LATE_JOIN_GRACE_MS = 60 * 60 * 1000; // 60 min

// Bug real (24-09-2026, reunión de Umine/Red Megacentro — confirmado con el
// usuario viendo DOS bots "Peitho" reales entrar a la misma videollamada,
// pero un solo recall_bot_id guardado en la fila): esta función chequea
// "¿ya tiene recall_bot_id?" al principio y recién lo GUARDA varias líneas
// después de crear el bot en Recall — en el medio hay un `await` real
// (resolveMeetingClientAndContact, llamada a Google Sheets) que puede tardar
// segundo(s). Como scheduleRecallBotForMeeting se llama todo el tiempo sin
// ningún control (cada carga de "Reuniones futuras", cada detalle de
// reunión, el chequeo periódico de bots faltantes, el sync de Calendar), una
// segunda llamada para la MISMA reunión que entra en esa ventana ve
// recall_bot_id todavía null y crea OTRO bot en Recall — el primero que
// termine gana la fila (`update ... recall_bot_id = $1`), el otro bot queda
// huérfano en Recall sin ningún registro nuestro, pero igual entra a la
// llamada real. Mismo patrón exacto ya encontrado y arreglado antes en
// resolveMeetingClientAndContact (metasSheet.ts) — mismo fix: un lock en
// memoria por reunión, para que una segunda llamada mientras la primera
// sigue en curso sea un no-op en vez de una carrera.
const schedulingMeetingIds = new Set<string>();

export async function scheduleRecallBotForMeeting(
  meetingId: string,
  options: { requireClientMatch?: boolean } = {}
): Promise<void> {
  if (schedulingMeetingIds.has(meetingId)) return;
  schedulingMeetingIds.add(meetingId);
  try {
    await scheduleRecallBotForMeetingInner(meetingId, options);
  } finally {
    schedulingMeetingIds.delete(meetingId);
  }
}

async function scheduleRecallBotForMeetingInner(
  meetingId: string,
  options: { requireClientMatch?: boolean } = {}
): Promise<void> {
  if (!process.env.RECALL_API_KEY || !process.env.RECALL_REGION) return; // Recall no configurado — no-op

  // requireClientMatch=false para el disparador (b) — invitación manual del
  // bot (ver upsertMeetingFromBotInvite en calendarSync.ts): que alguien haya
  // invitado al bot a mano ya es señal suficiente de que quiere que grabe,
  // sin depender de que además haga match con el excel de metas (el match
  // sigue intentándose igual, solo para saber a qué cliente clasificarla).
  const requireClientMatch = options.requireClientMatch ?? true;

  console.log(`[recall] scheduleRecallBotForMeeting(${meetingId}) arrancó`);
  try {
    const { rows } = await pool.query(
      `select id, meet_code, meeting_url, start_time, client_id, recall_bot_id from meetings where id = $1`,
      [meetingId]
    );
    console.log(`[recall] reunión ${meetingId}: select inicial OK`);
    const meeting = rows[0];
    const meetingUrl: string | null =
      meeting?.meeting_url ?? (meeting?.meet_code ? `https://meet.google.com/${meeting.meet_code}` : null);
    if (!meeting || meeting.recall_bot_id || !meetingUrl || !meeting.start_time) {
      console.log(
        `[recall] reunión ${meetingId}: no se agenda (existe=${!!meeting}, recall_bot_id=${meeting?.recall_bot_id}, meetingUrl=${meetingUrl}, start_time=${meeting?.start_time})`
      );
      return;
    }

    const startTime = new Date(meeting.start_time);
    const msSinceStart = Date.now() - startTime.getTime();
    if (msSinceStart > RECALL_LATE_JOIN_GRACE_MS) {
      console.log(
        `[recall] reunión ${meetingId}: start_time pasó hace más de ${RECALL_LATE_JOIN_GRACE_MS / 60000} min (${startTime.toISOString()}), no se agenda`
      );
      return; // pasó hace demasiado, ya terminó — no tiene sentido agendar un bot
    }
    // Si ya empezó (pero dentro del margen de arriba), el bot entra AHORA, no
    // al horario original — join_at en el pasado no tiene efecto en Recall.
    const joinAt = msSinceStart > 0 ? new Date() : startTime;

    if (!meeting.client_id) {
      console.log(`[recall] reunión ${meetingId}: resolviendo cliente contra el excel de metas...`);
      await resolveMeetingClientAndContact(meetingId);
    }

    // Siempre se refresca (antes solo cuando requireClientMatch), porque
    // también hace falta para el chequeo de capture_mode de abajo.
    const { rows: refreshed } = await pool.query(`select client_id from meetings where id = $1`, [meetingId]);
    const clientId: string | null = refreshed[0]?.client_id ?? null;

    if (requireClientMatch && !clientId) {
      // Sin match en el excel de metas todavía — no se agenda (requisito
      // explícito: el bot NO entra a cualquier reunión, solo a las que
      // matchean o a las que se invita a mano).
      return;
    }

    // Modo de captura por cliente (12-11-2026, pedido explícito del
    // usuario): algunos clientes no quieren un bot visible en la
    // videollamada — graban con la extensión de Chrome en su lugar (ver
    // peitho-chrome-extension/). Si el cliente ya resuelto está en modo
    // "extension", el bot NUNCA se agenda para sus reuniones — ambos
    // mecanismos no conviven (ver PUT /clients/:id/capture-mode, que además
    // cancela cualquier bot ya agendado al activar este modo).
    if (clientId) {
      const { rows: clientRows } = await pool.query(`select capture_mode from clients where id = $1`, [clientId]);
      if (clientRows[0]?.capture_mode === 'extension') {
        console.log(
          `[recall] reunión ${meetingId}: cliente en modo "extension" (captura por extensión de Chrome) — no se agenda bot de Recall`
        );
        return;
      }
    }

    // Solo clientes con Peitho contratado (18-12-2026, pedido de Ingri: "solo
    // agendarle reuniones a Peitho de clientes que estén pagando por la
    // plataforma o que por contrato lo tengamos"). Contratado = "Incluir
    // Peitho" en Config. cliente del portal (ver informeBullseye.ts). Se
    // enciende con PEITHO_SOLO_CLIENTES_CONTRATADOS=true. Si el portal no
    // responde, el bot se agenda igual (mejor grabar de más que perder una
    // reunión). Reuniones sin cliente resuelto (invitación manual) no cambian.
    if (clientId && process.env.PEITHO_SOLO_CLIENTES_CONTRATADOS === 'true') {
      const contratado = await clientTienePeitho(clientId);
      if (contratado === false) {
        console.log(`[recall] reunión ${meetingId}: el cliente no tiene Peitho contratado — no se agenda bot de Recall`);
        return;
      }
    }

    console.log(`[recall] reunión ${meetingId}: creando bot en Recall (${meetingUrl})...`);
    const botId = await createRecallBot(meetingId, meetingUrl, joinAt);

    await pool.query(`update meetings set recall_bot_id = $1, updated_at = now() where id = $2`, [botId, meetingId]);
    console.log(`[recall] bot agendado (${botId}) para la reunión ${meetingId} a las ${joinAt.toISOString()}`);
  } catch (error) {
    // Nunca debe romper el sync de calendario ni la carga del listado/detalle
    // de reuniones — un bot que no se pudo agendar no debe bloquear el resto.
    console.error(`[recall] error agendando el bot para la reunión ${meetingId}`, error);
  }
}

// Bug real (15-09-2026, SeguriMaxima/Felipe Salgado): scheduleRecallBotForMeeting
// nunca reintenta sola si falla la primera vez (createRecallBot puede tirar
// por un error de red o un 400 de Recall, y ese try/catch de arriba solo lo
// loguea) — una reunión con link real y contraparte externa puede quedar SIN
// bot para siempre, sin ninguna señal más visible que un log de Railway que
// nadie revisa en el momento, hasta que alguien nota en plena llamada que el
// bot nunca llegó. Mismo criterio que renewExpiringCalendarWatches +
// catchUpAllActiveChannels en calendarWatchRenewal.ts (agendar proactivo +
// red de seguridad incondicional que no depende de que el primer intento
// haya funcionado): esto reintenta agendar el bot de cualquier reunión con
// link de reunión real que todavía no tenga uno, dentro de una ventana
// alrededor de start_time — cubre tanto una reunión que ya empezó (gracias
// al margen de scheduleRecallBotForMeeting de arriba) como una agendada para
// más tarde hoy o mañana.
const BULLSEYE_DOMAIN = 'bullseye-abm.com';

export async function checkAndScheduleMissingRecallBots(): Promise<void> {
  if (!process.env.RECALL_API_KEY || !process.env.RECALL_REGION) return; // Recall no configurado — no-op

  const { rows } = await pool.query<{ id: string; empresa_contraparte: string | null }>(
    `select id, empresa_contraparte from meetings
     where recall_bot_id is null
       and (meeting_url is not null or meet_code is not null)
       and start_time > now() - interval '55 minutes'
       and start_time < now() + interval '24 hours'`
  );

  for (const meeting of rows) {
    const isInternalMeeting = meeting.empresa_contraparte?.toLowerCase() === BULLSEYE_DOMAIN;
    await scheduleRecallBotForMeeting(meeting.id, { requireClientMatch: isInternalMeeting });
  }
}

// Bug real (13-10-2026, reunión de Eduardo Castellanos/Bancóldex, Crossnet):
// el bot de Recall nunca fue admitido de la sala de espera (reason:
// timeout_exceeded_waiting_room) — no generó NINGUNA grabación. A diferencia
// del caso ya cubierto (audio sí descargado, Deepgram no detecta ninguna
// palabra → no_show, ver postMeetingAnalysis.ts), acá `processRecallDone`
// nunca llega a correr nada: tira apenas entra, en la primera línea
// (`getRecallRecordingUrl`, no hay `media_shortcuts.audio_mixed` que bajar),
// así que la reunión se queda en status='scheduled' (ni siquiera 'captured')
// para siempre — ni retryStuckAnalyses la toca (solo mira status='captured'),
// ni ningún otro chequeo periódico. El usuario señaló que ella sí tiene
// cómo saber la verdad: el dashboard de Recall (bot nunca grabó nada) y el
// excel de metas (columna "Realizado" ya decía "Reagendar" para esta fila).
// Esto cubre el lado de Recall: reuniones con bot agendado hace rato, sin
// análisis, cuyo bot en Recall ya terminó ('done'/'fatal' en status_changes)
// sin haber generado ninguna grabación utilizable — se marcan 'no_show'
// directo, sin intentar descargar nada (no hay nada que descargar). El
// cruce con la columna "Realizado" del excel de metas vive aparte, ver
// checkStuckMeetingsAgainstMetasSheet más abajo.
//
// Pedido explícito del usuario (05-11-2026): distinguir dentro de este mismo
// chequeo el caso puntual de "nunca lo admitieron de la sala de espera"
// (sub_code `timeout_exceeded_waiting_room`, visible en el dashboard de
// Recall como "This bot was never admitted from the waiting room or lobby")
// con su propio status ('bot_no_admitido', migración 037) — a diferencia del
// resto de las causas de "no_show" (reagendado según el excel, Deepgram sin
// nada que transcribir), acá el problema es que alguien tenía que admitir al
// bot y no lo hizo, así que vale la pena poder filtrarlo aparte para ver
// cuánto está pasando esto en particular.
export async function checkStuckMeetingsWithoutRecording(): Promise<void> {
  if (!process.env.RECALL_API_KEY || !process.env.RECALL_REGION) return; // Recall no configurado — no-op

  // 2 horas de margen: de sobra para que Recall termine de procesar una
  // grabación real y el webhook/análisis normal la agarre solo — esto es
  // solo para reuniones donde eso nunca va a pasar porque no hay nada que
  // procesar.
  const { rows } = await pool.query<{ id: string; recall_bot_id: string }>(
    `select id, recall_bot_id from meetings
     where recall_bot_id is not null
       and status in ('scheduled', 'captured')
       and start_time < now() - interval '2 hours'`
  );

  for (const meeting of rows) {
    try {
      const bot = await getRecallBot(meeting.recall_bot_id);
      const lastStatus = bot?.status_changes?.[bot.status_changes.length - 1];
      // Todavía en curso (ej. 'joining_call', 'in_call_recording') — no es
      // un caso estancado de verdad, solo no llegó su turno de procesarse
      // todavía. Nunca tocar nada que no sea claramente terminal.
      if (lastStatus?.code !== 'done' && lastStatus?.code !== 'fatal') continue;

      const hasRecording = !!bot?.recordings?.[0]?.media_shortcuts?.audio_mixed?.data?.download_url;
      if (hasRecording) continue; // sí grabó algo — que lo agarre el flujo normal (reintento de webhook, etc.)

      const newStatus = lastStatus?.sub_code === 'timeout_exceeded_waiting_room' ? 'bot_no_admitido' : 'no_show';
      console.log(
        `[recall] reunión ${meeting.id}: bot ${meeting.recall_bot_id} terminó (${lastStatus.code}/${lastStatus?.sub_code ?? 'sin sub_code'}) sin ninguna grabación utilizable — se marca como ${newStatus}`
      );
      await pool.query(`update meetings set status = $1, updated_at = now() where id = $2`, [newStatus, meeting.id]);
    } catch (error) {
      console.error(`[recall] error revisando si la reunión ${meeting.id} quedó sin grabación`, error);
    }
  }
}

// Segunda señal para reuniones pegadas sin análisis (13-10-2026, pedido
// explícito del usuario, reunión de Eduardo Castellanos/Bancóldex): el
// equipo de BullsEye a veces ya sabe que una reunión no pasó (se reagendó,
// el prospecto canceló) y lo anota en la columna "Realizado" del excel de
// metas mucho antes de que el chequeo de arriba (que depende del bot de
// Recall) pueda confirmarlo — o para reuniones que ni siquiera llegaron a
// tener un bot asignado. La columna es un dropdown de 4 valores fijos (no
// texto libre, confirmado con el usuario): "Pendiente" | "Si" | "No" |
// "Reagendar" — "No" y "Reagendar" son las dos que significan "esta
// reunión, tal como estaba agendada, no pasó". 24h de margen (vs. las 2h
// del chequeo de Recall) porque esta columna la actualiza el equipo a mano,
// no un sistema — no tiene sentido revisarla apenas pasa la hora de la
// reunión.
const REALIZADO_VALUES_SIGNIFICAN_NO_SHOW = ['no', 'reagendar'];

export async function checkStuckMeetingsAgainstMetasSheet(): Promise<void> {
  const { rows } = await pool.query<{ id: string; metas_sheet_match_id: string }>(
    `select id, metas_sheet_match_id from meetings
     where metas_sheet_match_id is not null
       and status in ('scheduled', 'captured')
       and start_time < now() - interval '24 hours'`
  );

  for (const meeting of rows) {
    try {
      const realizado = await getRealizadoForMatchId(meeting.metas_sheet_match_id);
      if (!realizado || !REALIZADO_VALUES_SIGNIFICAN_NO_SHOW.includes(realizado.trim().toLowerCase())) continue;

      console.log(
        `[recall] reunión ${meeting.id}: el excel de metas dice "Realizado = ${realizado}" — se marca como no_show`
      );
      await pool.query(`update meetings set status = 'no_show', updated_at = now() where id = $1`, [meeting.id]);
    } catch (error) {
      console.error(`[recall] error revisando el excel de metas para la reunión ${meeting.id}`, error);
    }
  }
}
