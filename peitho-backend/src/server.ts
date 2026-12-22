import 'dotenv/config';
import { app } from './app';
import { pool } from './db';
import { checkAndRetryFailedRecallBots, checkAndFixStaleRecallBots, checkAndScheduleMissingRecallBots, checkStuckMeetingsWithoutRecording, checkStuckMeetingsAgainstMetasSheet } from './recall';
import { retryStuckAnalyses } from './routes/webhooks';
import { deleteExpiredMeetingVideos } from './videoRetention';
import { renewExpiringCalendarWatches, catchUpAllActiveChannels } from './calendarWatchRenewal';
import { sendDailyMeetingAlerts } from './dailyAlerts';
import { syncClientesDesdeMaestra } from './clientesMaestra';
import { runAutoResearch } from './autoResearch';
import { runAnalisisCorreo } from './analisisCorreo';

const port = process.env.PORT ? Number(process.env.PORT) : 3001;

// Bug real (14-09-2026): Railway mandó 3 avisos de "Deploy Ran Out of
// Memory" — la causa real no fue ninguna integración externa, fue que
// TODOS los procesos periódicos de abajo se lanzan con setInterval sin
// esperar a que la corrida anterior termine. Para el reintento de análisis
// en particular (retryStuckAnalyses, cada 60s) eso es catastrófico: bajar
// el audio completo + transcribir con Deepgram + correr el prompt de
// análisis con Claude para una reunión real fácilmente toma más de 60
// segundos — así que mientras una reunión seguía "pegada" en captured (el
// intento anterior ni siquiera había terminado), el siguiente tick la
// volvía a agarrar y lanzaba OTRO intento completo en paralelo, encima del
// que ya estaba corriendo. Confirmado real en los logs: el mismo audio de
// la misma reunión se descargó 3 veces distintas en un lapso de minutos.
// Este wrapper hace que un tick se salte por completo si la corrida
// anterior de esa misma función todavía no terminó — aplica a los 5
// procesos periódicos de este archivo, no solo al de análisis, porque
// ninguno tenía esta protección.
function everyGuarded(label: string, fn: () => Promise<void>, intervalMs: number) {
  let running = false;
  const tick = () => {
    if (running) {
      console.warn(`[startup] ${label}: la corrida anterior todavía no termina, se salta este ciclo`);
      return;
    }
    running = true;
    fn()
      .catch((error) => console.error(`[startup] error en ${label}`, error))
      .finally(() => {
        running = false;
      });
  };
  setInterval(tick, intervalMs);
  return tick;
}

// Pedido explícito del usuario (05-11-2026): correo diario de alertas (ver
// dailyAlerts.ts), a una hora fija del día (no cada N horas como los
// chequeos de arriba). `setInterval` de 24h puro se desalinearía con el
// horario de Chile apenas hubiera un cambio de horario de verano — acá se
// recalcula el delay hasta la próxima ocurrencia de la hora pedida en
// America/Santiago en cada corrida (vía el offset UTC real de ese instante,
// no un offset fijo hardcodeado), así que un cambio de horario de verano a
// lo sumo corre el envío una hora ese día puntual, nunca lo deja desalineado
// para siempre.
function getUtcOffsetMinutes(date: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return (asUtc - date.getTime()) / 60_000;
}

function nextDailyRunAt(hour: number, minute: number, timeZone: string): Date {
  const now = new Date();
  const offsetMin = getUtcOffsetMinutes(now, timeZone);
  const nowInZone = new Date(now.getTime() + offsetMin * 60_000);
  const candidateInZone = new Date(
    Date.UTC(nowInZone.getUTCFullYear(), nowInZone.getUTCMonth(), nowInZone.getUTCDate(), hour, minute, 0)
  );
  let target = new Date(candidateInZone.getTime() - offsetMin * 60_000);
  if (target <= now) target = new Date(target.getTime() + 24 * 60 * 60 * 1000);
  return target;
}

function scheduleDaily(label: string, hour: number, minute: number, timeZone: string, fn: () => Promise<void>) {
  function arm() {
    const target = nextDailyRunAt(hour, minute, timeZone);
    const delayMs = target.getTime() - Date.now();
    setTimeout(() => {
      fn()
        .catch((error) => console.error(`[startup] error en ${label}`, error))
        .finally(arm);
    }, delayMs);
  }
  arm();
}

// Cada 1 min, revisa bots de Recall que ya deberían haber intentado unirse y
// reintenta los que fallaron por el "sso_not_configured" intermitente (ver
// checkAndRetryFailedRecallBots en recall.ts) — así no depende de que alguien
// note a mano, en plena reunión, que el bot no llegó.
const RECALL_RETRY_POLL_MS = 60_000;
everyGuarded('chequeo de bots de Recall fallidos', checkAndRetryFailedRecallBots, RECALL_RETRY_POLL_MS);

// Bug real (15-09-2026): este chequeo revisaba una ventana de ±48h alrededor
// de start_time cada 60s (mismo intervalo que los chequeos más urgentes de
// arriba) — un bot para una reunión hasta 2 días en el futuro se consultaba
// contra la API de Recall una vez por minuto durante días enteros. Con el
// volumen actual de reuniones, eso alcanzó a saturar el rate limit de Recall
// (confirmado con logs reales: un solo bot recibiendo 429 Rate limit
// exceeded sin pausa por más de 24 horas seguidas), lo que además tapaba
// otras señales de error reales en los logs. Realinear join_at no es tan
// urgente como reintentar un bot que falló justo antes de que la reunión
// empiece — no necesita revisarse cada minuto. Intervalo propio, más largo,
// separado del de los chequeos urgentes de arriba.
const STALE_BOT_CHECK_POLL_MS = 5 * 60_000;
everyGuarded('chequeo de bots de Recall desalineados', checkAndFixStaleRecallBots, STALE_BOT_CHECK_POLL_MS);

// Bug real (15-09-2026, SeguriMaxima/Felipe Salgado): una reunión con link
// real y contraparte externa se quedó sin bot para siempre porque el intento
// original de agendarlo falló en silencio (ver el comentario completo en
// checkAndScheduleMissingRecallBots, recall.ts) — nadie se enteró hasta que
// la reunión ya estaba en curso. Mismo intervalo que los chequeos de Recall
// de arriba: reintenta agendar bot para cualquier reunión sin uno todavía,
// dentro de una ventana alrededor de start_time.
everyGuarded('chequeo de bots de Recall faltantes', checkAndScheduleMissingRecallBots, RECALL_RETRY_POLL_MS);

// Bug real (13-10-2026, reunión de Eduardo Castellanos/Bancóldex, Crossnet):
// un bot nunca admitido de la sala de espera no genera ninguna grabación —
// processRecallDone tira en su primera línea (no hay audio que bajar) y la
// reunión se queda en status='scheduled' para siempre, sin que ningún otro
// chequeo periódico la toque (retryStuckAnalyses solo mira 'captured'). Ver
// el comentario completo en checkStuckMeetingsWithoutRecording (recall.ts).
// Mismo intervalo que los otros chequeos de Recall — barato, solo consulta
// reuniones con bot agendado, sin análisis, hace más de 2h de su start_time.
everyGuarded(
  'chequeo de reuniones sin grabación utilizable',
  checkStuckMeetingsWithoutRecording,
  RECALL_RETRY_POLL_MS
);

// Segunda señal para lo mismo de arriba, pero mirando la columna
// "Realizado" del excel de metas en vez del bot de Recall — cubre también
// reuniones que ni siquiera llegaron a tener un bot asignado, y las
// resuelve más rápido cuando el equipo ya anotó a mano que no pasaron. Ver
// el comentario completo en checkStuckMeetingsAgainstMetasSheet (recall.ts).
// Intervalo propio, más largo: depende de una planilla que el equipo
// actualiza a mano, no tiene sentido revisarla cada 60s.
const METAS_SHEET_STUCK_CHECK_POLL_MS = 15 * 60_000;
everyGuarded(
  'chequeo de reuniones pegadas contra el excel de metas',
  checkStuckMeetingsAgainstMetasSheet,
  METAS_SHEET_STUCK_CHECK_POLL_MS
);

// Reintento automático del análisis post-reunión (10-09-2026, pedido
// explícito del usuario: "necesito que el análisis de las reuniones corra
// sola post reu") — mismo intervalo que los chequeos de Recall de arriba.
// Ver el comentario completo en retryStuckAnalyses (postMeetingAnalysis.ts):
// hoy toda reunión cae al fallback de Deepgram (el transcript nativo de
// Recall quedó revertido), y si ese paso o el llamado a Claude fallan una
// vez, nadie se entera hasta que un admin nota que quedó en "Capturada".
everyGuarded('reintento de análisis pegados', retryStuckAnalyses, RECALL_RETRY_POLL_MS);

// Research automático (18-12-2026, pedido de Ingri: que el cliente no tenga
// que apretar "Iniciar research"): copia el informe de BullsEye a cada
// reunión (sin IA, PEITHO_AUTO_RESEARCH=true) y manda el aviso con el link
// del research (PEITHO_RESEARCH_EMAIL_MODE) — ver autoResearch.ts.
const AUTO_RESEARCH_POLL_MS = 10 * 60_000;
everyGuarded('research automático', runAutoResearch, AUTO_RESEARCH_POLL_MS);

// Análisis por correo al ejecutivo que tomó la reunión — ver analisisCorreo.ts.
everyGuarded('análisis por correo', runAnalisisCorreo, AUTO_RESEARCH_POLL_MS);

// Borra videos de reuniones con más de 30 días (ver videoRetention.ts) —
// una vez al día alcanza sobra, no hace falta más seguido que eso.
const VIDEO_RETENTION_POLL_MS = 24 * 60 * 60 * 1000;
everyGuarded('borrado de videos vencidos', deleteExpiredMeetingVideos, VIDEO_RETENTION_POLL_MS);
// Corre también una vez al arrancar — si el servidor estuvo caído varios
// días, no hay que esperar 24h más para la primera limpieza.
deleteExpiredMeetingVideos().catch((error) =>
  console.error('[startup] error en el borrado inicial de videos vencidos', error)
);

// Bug real (11-09-2026): el watch de Calendar de bot@peithob2b.com se
// registró a mano una sola vez y nunca se volvió a renovar — Google dejó de
// avisar eventos nuevos SIN NINGÚN ERROR visible, y 4 reuniones reales de un
// cliente (Crossnet, invitó bien al bot) nunca llegaron a la base. Cada 6h
// alcanza de sobra de margen (los canales de Google duran del orden de una
// semana) para renovar cualquier cuenta conectada (ejecutivos + el bot)
// mucho antes de que expire, y corre también al arrancar por si el server
// estuvo caído más de 6h.
const CALENDAR_WATCH_RENEWAL_POLL_MS = 6 * 60 * 60 * 1000;
everyGuarded('renovación de watches de Calendar', renewExpiringCalendarWatches, CALENDAR_WATCH_RENEWAL_POLL_MS);
renewExpiringCalendarWatches().catch((error) =>
  console.error('[startup] error en la renovación inicial de watches de Calendar', error)
);

// Bug real (11-09-2026, mismo día): renovar antes de la expiración no basta
// — el canal de bot@peithob2b.com todavía no estaba cerca de vencer cuando
// se desplegó el fix de arriba, así que renewExpiringCalendarWatches() no lo
// tocó, y las reuniones de Crossnet siguieron sin aparecer incluso después
// del deploy (mientras que el calendario de un ejecutivo, cuyo canal SÍ
// estaba por vencer, se renovó y sí trajo eventos nuevos). Esto fuerza un
// reintento de sincronización de cada canal activo cada 15 min, sin esperar
// a que Google avise ni a que se acerque la expiración — cubre webhooks
// perdidos y cualquier sync que haya quedado atascado. Barato: sin cambios
// reales, events.list con syncToken no trae nada.
const CALENDAR_CATCHUP_SYNC_POLL_MS = 15 * 60 * 1000;
everyGuarded('sincronización de respaldo de Calendar', catchUpAllActiveChannels, CALENDAR_CATCHUP_SYNC_POLL_MS);
catchUpAllActiveChannels().catch((error) =>
  console.error('[startup] error en la sincronización inicial de respaldo de Calendar', error)
);

// Correo diario de alertas (05-11-2026, pedido explícito del usuario) — ver
// dailyAlerts.ts para las 3 categorías que reporta (reuniones vencidas que
// siguen "Agendada", bot no admitido, sin match contra el excel de metas).
// 8am hora de Chile: después de que cualquier reunión del día anterior ya
// tuvo tiempo de sobra de pasar por los chequeos automáticos de arriba.
// Sincronización diaria con la maestra de clientes (09-12-2026, pedido
// explícito del usuario tras un bug real: un cliente creado a mano en
// /base-de-conocimiento —"SR Soluciones Digitales"— se quedó con
// external_id=null para siempre porque nadie corrió el botón manual de
// sincronización, y el portal de BullsEye no pudo conectarlo (busca el
// cliente por external_id primero, ver bullseyeIntegration.ts). Correr esto
// solo todos los días cierra ese gap automáticamente para CUALQUIER cliente
// cuyo nombre calce con una fila "Activo" de la maestra — tanto los creados
// a mano (alta manual ya deshabilitada, ver routes/clients.ts) como los que
// se siguen creando solos al matchear una reunión nueva (metasSheet.ts, que
// nunca setea external_id). 30 min antes del correo de alertas, para que
// cualquier cliente nuevo ya tenga su external_id si ese correo necesitara
// usarlo más adelante.
scheduleDaily('sincronización de clientes con la maestra', 7, 30, 'America/Santiago', async () => {
  await syncClientesDesdeMaestra();
});
scheduleDaily('correo diario de alertas', 8, 0, 'America/Santiago', sendDailyMeetingAlerts);

// Si el proceso anterior murió a mitad de un research (ej. Ctrl+C, o un
// crash) el fire-and-forget nunca llegó a marcar 'failed', y esa reunión
// queda con pre_brief_status='running' para siempre — el botón "Iniciar
// research" del frontend queda deshabilitado sin ninguna forma de
// reintentarlo. Al arrancar el servidor, cualquier 'running' es
// necesariamente viejo (no hay ningún proceso en memoria trabajando en
// eso todavía), así que se resetea a 'failed' para que se pueda reintentar.
async function resetResearchColgados() {
  const { rowCount } = await pool.query(
    `update meetings set pre_brief_status = 'failed', updated_at = now() where pre_brief_status = 'running'`
  );
  if (rowCount && rowCount > 0) {
    console.log(`[startup] ${rowCount} research que habían quedado "running" de una corrida anterior, resetados a "failed"`);
  }
}

resetResearchColgados()
  .catch((error) => console.error('[startup] no se pudo resetear research colgados', error))
  .finally(() => {
    app.listen(port, () => {
      console.log(`Peitho backend escuchando en http://localhost:${port}`);
    });
  });
