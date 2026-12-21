// Informe de reunión de BullsEye (18-12-2026, pedido de Ingri): por cada
// reunión agendada el portal de BullsEye ya arma un informe con investigación
// web con fuentes (Formulario de reuniones / Resumen de reunión, ver
// lib/formularioReunion/reportStore.ts en el portal) y se lo manda al
// cliente. Peitho lo trae para:
//   1. Mostrarlo en el research de la reunión, junto con el comentario del
//      SDR en su propia sección.
//   2. Usarlo como base del research: Claude no repite esas búsquedas web y
//      solo complementa (experiencia del contacto, icebreakers, competidores).
// También trae del portal qué clientes tienen Peitho contratado ("Incluir
// Peitho" en Config. cliente) — ver clientTienePeitho.
//
// Variables: BULLSEYE_PORTAL_URL (ej. https://portal.bullseye-abm.com) y la
// misma PEITHO_INTEGRATION_KEY que ya usa el portal para llamar a Peitho. Sin
// BULLSEYE_PORTAL_URL todo esto queda apagado y Peitho funciona como antes.

import { pool } from './db';

export interface SourcedText {
  texto?: string;
  fuentes?: string[];
}

export interface InformeBullseye {
  empresa?: string;
  contacto?: string;
  cargo?: string;
  lo_que_conto?: string[];
  sobre_empresa?: SourcedText;
  contexto_titulo?: string;
  contexto?: SourcedText[];
  sobre_contacto?: SourcedText;
  por_que_encaja?: string;
  // Agregado por Peitho: cuándo lo generó el portal
  generado_el?: string;
}

export interface InformeEncontrado {
  informe: InformeBullseye;
  comentarioSdr: string;
  // 'contacto' = es el informe de esta misma reunión; 'empresa' = de otra
  // reunión con la misma empresa (sirve la investigación de la empresa, no lo
  // que contó el contacto)
  match: 'contacto' | 'empresa';
}

const PORTAL_TIMEOUT_MS = 10_000;

// 21-12-2026: el portal tiene una sola URL de producción, así que va por
// defecto — Ingri no tiene acceso a Railway para cargar la variable. Con
// BULLSEYE_PORTAL_URL=off se apaga todo.
const PORTAL_URL_DEFAULT = 'https://portal.bullseye-abm.com';
let avisoSinClave = false;

function portalConfig(): { base: string; key: string } | null {
  const raw = process.env.BULLSEYE_PORTAL_URL ?? PORTAL_URL_DEFAULT;
  if (raw === 'off') return null;
  const base = raw.replace(/\/+$/, '');
  const key = process.env.PEITHO_INTEGRATION_KEY;
  if (!key) {
    if (!avisoSinClave) {
      console.error('[informe-bullseye] falta PEITHO_INTEGRATION_KEY — Peitho no puede leer los informes del portal');
      avisoSinClave = true;
    }
    return null;
  }
  return { base, key };
}

async function portalGet(path: string, params: Record<string, string>): Promise<any | null> {
  const cfg = portalConfig();
  if (!cfg) return null;
  const url = new URL(`${cfg.base}${path}`);
  for (const [k, v] of Object.entries(params)) if (v) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { 'x-peitho-integration-key': cfg.key },
    signal: AbortSignal.timeout(PORTAL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`El portal respondió ${res.status} en ${path}`);
  return res.json();
}

function compact(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export async function fetchInformeReunion(input: {
  clienteExternalId: string | null;
  clienteNombre: string | null;
  contacto: string | null;
  empresa: string | null;
}): Promise<InformeEncontrado | null> {
  if (!portalConfig()) return null;
  if (!input.clienteExternalId && !input.clienteNombre) return null;
  if (!input.contacto && !input.empresa) return null;
  try {
    const data = await portalGet('/api/integracion-peitho/informe-reunion', {
      cliente_id: input.clienteExternalId ?? '',
      cliente: input.clienteNombre ?? '',
      contacto: input.contacto ?? '',
      empresa: input.empresa ?? '',
    });
    if (!data?.informe || typeof data.informe !== 'object') return null;
    return {
      informe: { ...(data.informe as InformeBullseye), generado_el: typeof data.at === 'string' ? data.at : undefined },
      comentarioSdr: typeof data.comentario_sdr === 'string' ? data.comentario_sdr : '',
      match: data.match === 'empresa' ? 'empresa' : 'contacto',
    };
  } catch (error) {
    // Nunca bloquea el research: sin informe, Peitho investiga como siempre
    console.error('[informe-bullseye] no se pudo traer el informe de la reunión desde el portal', error);
    return null;
  }
}

// Comentario del SDR tal como llegó por el webhook del formulario
// (form_reservations, migración 038), por el "ID Reunión" ya vinculado a la
// reunión (metas_sheet_match_id).
export async function findComentarioSdr(idReunion: string | null): Promise<string | null> {
  if (!idReunion) return null;
  const { rows } = await pool.query(`select comentario from form_reservations where id_reunion = $1`, [idReunion]);
  const c = String(rows[0]?.comentario ?? '').trim();
  return c || null;
}

// Texto para el prompt del brief: la investigación ya hecha, con sus fuentes.
export function informeParaPrompt(found: InformeEncontrado): string {
  const i = found.informe;
  const s = (t?: SourcedText) =>
    t?.texto ? `${t.texto}${t.fuentes?.length ? ` [fuentes: ${t.fuentes.join(' ')}]` : ''}` : '';
  const lines: string[] = [];
  if (i.sobre_empresa?.texto) lines.push(`- Sobre ${i.empresa || 'la empresa'}: ${s(i.sobre_empresa)}`);
  const contexto = (i.contexto ?? []).filter((c) => c?.texto);
  if (contexto.length) {
    lines.push(`- ${i.contexto_titulo || 'Contexto'}:`);
    for (const c of contexto) lines.push(`  - ${s(c)}`);
  }
  if (found.match === 'contacto') {
    if (i.sobre_contacto?.texto) lines.push(`- Sobre el contacto (${i.contacto || 'contacto'}): ${s(i.sobre_contacto)}`);
    if (i.lo_que_conto?.length) {
      lines.push('- Lo que el contacto le contó al SDR:');
      for (const t of i.lo_que_conto) lines.push(`  - ${t}`);
    }
    if (i.por_que_encaja) lines.push(`- Por qué encaja con el cliente: ${i.por_que_encaja}`);
  }
  return lines.join('\n');
}

// --- Clientes con Peitho contratado -------------------------------------

const CLIENTES_TTL_MS = 30 * 60_000;
let clientesCache: { keys: Set<string>; at: number } | null = null;

async function clientesConPeitho(): Promise<Set<string> | null> {
  if (clientesCache && Date.now() - clientesCache.at < CLIENTES_TTL_MS) return clientesCache.keys;
  try {
    const data = await portalGet('/api/integracion-peitho/clientes', {});
    if (!data || !Array.isArray(data.clientes)) return clientesCache?.keys ?? null;
    const keys = new Set<string>();
    for (const c of data.clientes as Array<{ id?: string; name?: string; slug?: string | null }>) {
      if (c.id) keys.add(`id:${c.id}`);
      for (const n of [c.name, c.slug]) if (compact(n)) keys.add(`n:${compact(n)}`);
    }
    clientesCache = { keys, at: Date.now() };
    return keys;
  } catch (error) {
    console.error('[informe-bullseye] no se pudo leer del portal la lista de clientes con Peitho', error);
    return clientesCache?.keys ?? null;
  }
}

// ¿El cliente de esta reunión tiene Peitho contratado? Se compara por
// external_id (id o slug del portal) y por nombre. Devuelve null cuando no se
// puede saber (portal sin configurar o caído): quien llama decide qué hacer.
export async function clientTienePeitho(clientId: string): Promise<boolean | null> {
  const keys = await clientesConPeitho();
  if (!keys) return null;
  const { rows } = await pool.query(`select name, external_id from clients where id = $1`, [clientId]);
  const c = rows[0];
  if (!c) return false;
  if (c.external_id && (keys.has(`id:${c.external_id}`) || keys.has(`n:${compact(c.external_id)}`))) return true;
  return keys.has(`n:${compact(c.name)}`);
}

// Informe + comentario del SDR de una reunión, ya resueltos (lo usan el brief
// y autoResearch.ts). El comentario sale primero del webhook del formulario;
// si no, del que guardó el portal con el informe de esta misma reunión.
export async function loadInformeYComentario(meeting: {
  cliente_external_id: string | null;
  cliente_bullseye: string | null;
  contacto_nombre: string | null;
  empresa_nombre: string | null;
  empresa_contraparte: string | null;
  metas_sheet_match_id: string | null;
}): Promise<{ informe: InformeEncontrado | null; comentarioSdr: string | null }> {
  const [informe, comentarioForm] = await Promise.all([
    fetchInformeReunion({
      clienteExternalId: meeting.cliente_external_id ?? null,
      clienteNombre: meeting.cliente_bullseye ?? null,
      contacto: meeting.contacto_nombre ?? null,
      empresa: meeting.empresa_nombre ?? meeting.empresa_contraparte ?? null,
    }),
    findComentarioSdr(meeting.metas_sheet_match_id ?? null).catch(() => null),
  ]);
  const comentarioSdr = comentarioForm ?? (informe?.match === 'contacto' ? informe.comentarioSdr || null : null);
  return { informe, comentarioSdr };
}
