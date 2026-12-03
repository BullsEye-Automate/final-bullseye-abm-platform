import fs from 'fs';
import path from 'path';
import { callClaude } from './claude';
import { pool } from './db';
import { ANALISIS_SYSTEM_PROMPT, buildAnalisisUserMessage } from './prompts/analisisPostReunion';
import { resolveMeetingClientAndContact } from './metasSheet';
import { getClientKnowledgeBaseContext } from './knowledgeBase';

const DEEPGRAM_TIMEOUT_MS = 180_000;
// BullsEye vende en nombre de sus clientes (ej. presenta el producto de
// Webfleet a un prospecto de Webfleet), así que "la empresa que presta el
// servicio" en el prompt debe ser el cliente de BullsEye resuelto para esta
// reunión (Fase D) — "BullsEye" queda solo como fallback para reuniones sin
// cliente resuelto (ej. BullsEye vendiéndose a sí misma, que también es un
// cliente más según lo definido en Fase E).
const EMPRESA_CLIENTE_FALLBACK = 'BullsEye';
const PLAYBOOK = 'Ventas'; // fijo por ahora, per el diseño del prompt (doc sección 1)

interface DeepgramUtterance {
  speaker: number;
  transcript: string;
}

function getDeepgramApiKey(): string {
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key) throw new Error('Falta la variable de entorno DEEPGRAM_API_KEY (ver .env.example)');
  return key;
}

// La extensión de Chrome sube .webm; el bot de Recall (Fase H) sube .mp3
// (media_shortcuts.audio_mixed, formato mp3) — Deepgram necesita el
// Content-Type real del archivo, no uno fijo.
const DEEPGRAM_CONTENT_TYPES: Record<string, string> = {
  '.webm': 'audio/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

async function transcribeAudio(filePath: string): Promise<any> {
  const audioBuffer = fs.readFileSync(filePath);
  const contentType = DEEPGRAM_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'audio/webm';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEEPGRAM_TIMEOUT_MS);

  try {
    const res = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-2&language=es&punctuate=true&diarize=true&utterances=true&smart_format=true',
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${getDeepgramApiKey()}`,
          'Content-Type': contentType,
        },
        body: audioBuffer,
        signal: controller.signal,
      }
    );

    if (!res.ok) {
      throw new Error(`Deepgram respondió ${res.status}: ${await res.text()}`);
    }

    return res.json();
  } finally {
    clearTimeout(timeout);
  }
}

// Transcript nativo de Recall (Fase H) — reemplaza a Deepgram+heurística para
// las reuniones capturadas por el bot. Trae el nombre REAL de cada hablante
// (diarización por participante de la plataforma, no acústica), así que acá
// no hace falta adivinar quién es el ejecutivo — el prompt de análisis ya
// recibe por separado los nombres de ejecutivo/contraparte (columnas de
// `meetings`) y puede correlacionarlos él mismo contra estos nombres reales.
// Formato confirmado por la documentación de Recall: un array de segmentos
// por participante, cada uno con sus palabras.
interface RecallTranscriptSegment {
  participant?: { name?: string | null } | null;
  words?: Array<{ text?: string }>;
}

export function buildTranscriptFromRecall(segments: RecallTranscriptSegment[]): string {
  const lines: string[] = [];
  for (const segment of segments) {
    const name = segment.participant?.name?.trim() || 'Desconocido';
    const text = (segment.words ?? [])
      .map((word) => word.text ?? '')
      .join(' ')
      .trim();
    if (text) lines.push(`[${name}] ${text}`);
  }
  return lines.join('\n');
}

export interface ParticipantStat {
  nombre: string;
  palabras: number;
}

// "Peitho" es el nombre de perfil de la cuenta de Google del bot (ver
// createRecallBot en recall.ts) — nunca debería hablar (no tiene micrófono),
// pero se excluye igual por las dudas para no contaminar el conteo.
const BOT_PARTICIPANT_NAME = 'peitho';

// Cuenta palabras por participante real (nombre de la plataforma, vía
// diarización de Recall) y ordena de mayor a menor — usado para (a) mostrar
// "Participantes de la llamada" en el detalle de la reunión y (b) detectar
// quién es el ejecutivo por heurística ("quien más habla" — pedido explícito
// del usuario, 09-09-2026: muchas reuniones ahora las agenda directamente el
// cliente de BullsEye con el prospecto, sin nadie de BullsEye en el
// calendario, así que no hay ningún organizador de quien "heredar" el campo
// ejecutivo — el transcript real es la única señal disponible).
export function computeParticipantStats(segments: RecallTranscriptSegment[]): ParticipantStat[] {
  const counts = new Map<string, number>();
  for (const segment of segments) {
    const name = segment.participant?.name?.trim();
    if (!name || name.toLowerCase() === BOT_PARTICIPANT_NAME) continue;
    const wordCount = (segment.words ?? []).length;
    counts.set(name, (counts.get(name) ?? 0) + wordCount);
  }
  return Array.from(counts.entries())
    .map(([nombre, palabras]) => ({ nombre, palabras }))
    .sort((a, b) => b.palabras - a.palabras);
}

// Sin diarización distinguible, Deepgram no separa hablantes por rol — se asume
// que quien habla primero es el ejecutivo (quien inicia la llamada), como sugiere
// la arquitectura del prompt (ver docs/peitho_prompt_analisis_v1.md). Queda como
// fallback solo para la extensión de Chrome (nunca tiene transcript_text de
// Recall) — ver analyzeMeetingAudio.
function buildTranscriptText(deepgramResponse: any): string {
  const utterances: DeepgramUtterance[] = deepgramResponse?.results?.utterances ?? [];

  if (utterances.length === 0) {
    const flat = deepgramResponse?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '';
    return flat ? `[Transcripción]\n${flat}` : '';
  }

  let firstSpeaker: number | null = null;
  const lines: string[] = [];

  for (const utterance of utterances) {
    if (firstSpeaker === null) firstSpeaker = utterance.speaker;
    const label = utterance.speaker === firstSpeaker ? 'Ejecutivo' : 'Contraparte';
    lines.push(`[${label}] ${utterance.transcript}`);
  }

  return lines.join('\n');
}

function formatDuration(seconds: number | null): string {
  if (!seconds) return 'Desconocida';
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return `${mins} min ${secs} seg`;
}

async function runAnalysisPrompt(input: {
  transcript: string;
  ejecutivo: string;
  contraparte: string;
  fecha: string | null;
  durationSeconds: number | null;
  empresaCliente: string;
  baseConocimiento: string | null;
  empresaProspecto: string | null;
  contactoCargo: string | null;
  contactoIndustria: string | null;
}, ctx: { meetingId: string; clientId: string | null }): Promise<unknown> {

  const userMessage = buildAnalisisUserMessage({
    empresaCliente: input.empresaCliente,
    ejecutivos: input.ejecutivo,
    contrapartes: input.contraparte,
    playbook: PLAYBOOK,
    fecha: input.fecha ? new Date(input.fecha).toLocaleString('es-CL') : 'Desconocida',
    duracion: formatDuration(input.durationSeconds),
    transcript: input.transcript,
    baseConocimiento: input.baseConocimiento,
    empresaProspecto: input.empresaProspecto,
    contactoCargo: input.contactoCargo,
    contactoIndustria: input.contactoIndustria,
  });

  const response = await callClaude(
    'peitho_analisis',
    {
      model: 'claude-sonnet-5',
      // Bug real (09-09-2026, reunión de CodersLab/Camila Ormeño): con
      // max_tokens=4096, una reunión con transcript largo + base de
      // conocimiento grande dejó tan poco margen de contexto para la salida
      // que Claude cortó la respuesta apenas después de abrir el bloque
      // ```json — JSON.parse fallaba con un texto de 7 caracteres, sin forma
      // de saberlo hasta loguear stop_reason/usage (ver el catch de abajo).
      // Subido a 8192 como margen razonable para un esquema tan detallado.
      max_tokens: 8192,
      thinking: { type: 'disabled' },
      system: [{ type: 'text', text: ANALISIS_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userMessage }],
    },
    { timeout: 60_000 },
    ctx
  );

  const textBlock = response.content.find((block) => block.type === 'text');
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('Claude no devolvió un bloque de texto');
  }

  // El prompt pide "sin markdown, sin backticks", pero el modelo a veces igual
  // envuelve la respuesta en ```json ... ``` — se limpia como red de seguridad.
  const cleaned = textBlock.text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Se loguea stop_reason + conteo de tokens (no solo el texto) para poder
    // distinguir "se cortó por max_tokens" de "el modelo mandó un JSON mal
    // formado" sin tener que reproducir el fallo de nuevo — ver el bug real
    // de arriba, que costó una ronda entera de ida y vuelta para diagnosticar
    // porque el log original solo mostraba los primeros 500 caracteres.
    throw new Error(
      `No se pudo parsear el JSON de Claude (stop_reason=${response.stop_reason}, ` +
        `output_tokens=${response.usage.output_tokens}, largo_texto=${textBlock.text.length}): ` +
        textBlock.text.slice(0, 1500)
    );
  }
}

export async function analyzeMeetingAudio(meetingId: string): Promise<void> {
  console.log(`[analysis] reunión ${meetingId}: buscando datos...`);

  // Gratis y sin tocar la API de Claude — mismo patrón que en el research
  // pre-reunión (ver preMeetingBrief.ts). No-op si la reunión ya tiene
  // client_id resuelto (ej. porque ya corrió el research antes).
  await resolveMeetingClientAndContact(meetingId);

  const { rows } = await pool.query(
    `select m.id, m.ejecutivo, m.contraparte, m.audio_path, m.transcript_text, m.start_time, m.client_id,
            m.empresa_nombre, m.contacto_cargo, m.contacto_industria,
            c.name as cliente_bullseye
     from meetings m
     left join clients c on c.id = m.client_id
     where m.id = $1`,
    [meetingId]
  );
  const meeting = rows[0];
  if (!meeting) throw new Error(`Reunión ${meetingId} no encontrada`);

  // El bot de Recall (Fase H) ya deja el transcript armado (con nombres
  // reales) en transcript_text al bajar la grabación — ver webhooks.ts. Solo
  // se recurre a Deepgram sobre el audio si no hay transcript_text (flujo
  // viejo de la extensión de Chrome, que nunca lo tiene).
  let transcript: string;
  let durationSeconds: number | null = null;

  if (meeting.transcript_text) {
    console.log(`[analysis] reunión ${meetingId}: usando el transcript de Recall (sin Deepgram)...`);
    transcript = meeting.transcript_text;
  } else {
    if (!meeting.audio_path) throw new Error(`Reunión ${meetingId} no tiene audio_path ni transcript_text`);
    console.log(`[analysis] reunión ${meetingId}: transcribiendo con Deepgram...`);
    const deepgramResponse = await transcribeAudio(meeting.audio_path);
    transcript = buildTranscriptText(deepgramResponse);
    // Bug real (19-11-2026): Deepgram devuelve metadata.duration con
    // decimales (ej. 185.43) — la columna audio_duration_seconds es
    // integer, y Postgres rechaza un valor con decimales para ese tipo
    // (error 22P02, "invalid input syntax for type integer"). Esto hacía
    // fallar el UPDATE final silenciosamente para TODA reunión que pasara
    // por Deepgram (extensión de Chrome, o fallback cuando el transcript de
    // Recall no bajó) — la reunión quedaba pegada en 'captured' para
    // siempre, sin análisis. Math.round en vez de truncar sin más.
    const rawDuration = deepgramResponse?.metadata?.duration;
    durationSeconds = typeof rawDuration === 'number' ? Math.round(rawDuration) : null;
  }

  if (!transcript) {
    // Bug real (23-09-2026, confirmado con el usuario viendo la grabación en
    // el dashboard de Recall — reunión de MAX Service/Jenny Contreras): un
    // audio sin ninguna palabra detectable por Deepgram casi siempre es un
    // no-show real (Recall lo confirma con "Call Ended — reason:
    // timeout_exceeded_everyone_left", el prospecto nunca llegó y el
    // ejecutivo se quedó solo unos minutos antes de cortar), no un fallo
    // técnico que valga la pena reintentar. Antes esto tiraba error y la
    // reunión quedaba pegada en status='captured' reintentando hasta agotar
    // los 3 intentos (ver retryStuckAnalyses en routes/webhooks.ts), con
    // apariencia de "rota" en vez de dejar claro que no hubo conversación.
    // "Reprocesar grabación" (botón manual) sigue disponible por si alguna
    // vez esta clasificación estuviera mal.
    console.log(
      `[analysis] reunión ${meetingId}: sin transcripción detectable — se marca como sin conversación (probable no-show)`
    );
    await pool.query(`update meetings set status = 'no_show', updated_at = now() where id = $1`, [meetingId]);
    return;
  }

  const baseConocimiento = await getClientKnowledgeBaseContext(meeting.client_id);

  console.log(`[analysis] reunión ${meetingId}: corriendo el prompt de análisis con Claude...`);
  const analysis = await runAnalysisPrompt({
    transcript,
    ejecutivo: meeting.ejecutivo ?? 'Ejecutivo',
    contraparte: meeting.contraparte ?? 'Contraparte',
    fecha: meeting.start_time,
    durationSeconds,
    empresaCliente: meeting.cliente_bullseye ?? EMPRESA_CLIENTE_FALLBACK,
    baseConocimiento,
    empresaProspecto: meeting.empresa_nombre,
    contactoCargo: meeting.contacto_cargo,
    contactoIndustria: meeting.contacto_industria,
  }, { meetingId, clientId: meeting.client_id ?? null });

  // Bug real (30-09-2026, Grupo Suppla/John Becerra): una grabación real (no
  // vacía, así que no caía en la rama de arriba) resultó ser una
  // coordinación interna del equipo comercial, no la reunión con el
  // prospecto — Claude lo detectó bien en su propio análisis ("esta
  // transcripción no corresponde a una reunión de ventas con el prospecto")
  // pero igual se guardaba con nota mínima (1/10, 1/5) en vez de dejar claro
  // que no hubo reunión real, pedido explícito del usuario. `reunion_valida`
  // (ver el prompt, instrucción 11) es la señal que Claude ya calcula para
  // esto — si viene en false, se guarda SOLO ese campo (sin los puntajes,
  // que vienen igual completados "por las dudas" según el prompt) para que
  // las columnas puntaje/prediccion_exito/fit_empresa/fit_contacto
  // (extraídas de analysis->'...'->>'puntaje' en routes/meetings.ts) den
  // null en vez de una nota real, y se marca no_show — mismo estado que ya
  // existía para transcripción vacía, mismo criterio: no es un error técnico
  // que valga la pena reintentar, es que esta grabación no fue la reunión.
  const reunionValida = (analysis as { reunion_valida?: { es_reunion_con_prospecto?: boolean; motivo?: string | null } })
    ?.reunion_valida;
  if (reunionValida?.es_reunion_con_prospecto === false) {
    console.log(
      `[analysis] reunión ${meetingId}: la transcripción no corresponde a una reunión real con la contraparte (${
        reunionValida.motivo ?? 'sin motivo detallado'
      }) — se marca como no_show sin calificar`
    );
    await pool.query(
      `update meetings set analysis = $1, transcript_text = $2, audio_duration_seconds = coalesce($3, audio_duration_seconds), updated_at = now() where id = $4`,
      [{ reunion_valida: reunionValida }, transcript, durationSeconds, meetingId]
    );
    return;
  }

  // Bug real (08-09-2026, reunión de Noventiq): cuando el transcript de
  // Recall falla y se cae a Deepgram, `transcript` queda armado en memoria
  // (arriba) y se usa para el prompt de Claude, pero nunca se guardaba de
  // vuelta en transcript_text — la pestaña "Transcripción" del frontend
  // mostraba "no disponible" aunque el análisis sí se hubiera generado bien.
  // Guardarlo acá es idempotente: si ya venía de Recall, es el mismo valor.
  // Pedido explícito del usuario (17-11-2026): no había forma de ver cuánto
  // duró la reunión sin ir al dashboard de Recall (y para reuniones
  // capturadas por la extensión de Chrome, ni siquiera eso — Recall nunca
  // estuvo involucrado). Deepgram ya calculaba esta duración (metadata.duration,
  // arriba) solo para redactar el prompt, y se descartaba después — ahora
  // queda guardada. coalesce(..., audio_duration_seconds) porque el flujo de
  // Recall (transcript_text ya venía armado) nunca calcula durationSeconds
  // acá — no pisa un valor que se haya guardado por otra vía en el futuro.
  await pool.query(
    `update meetings set analysis = $1, transcript_text = $2, audio_duration_seconds = coalesce($3, audio_duration_seconds), status = 'analyzed', updated_at = now() where id = $4`,
    [analysis, transcript, durationSeconds, meetingId]
  );

  console.log(`[analysis] reunión ${meetingId}: análisis guardado, status=analyzed`);
}

