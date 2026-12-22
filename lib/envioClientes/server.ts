import { createHash } from "crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { compactName } from "@/lib/academiaSdr/catalog";
import { addDays, chileToday, isBusinessDay } from "@/lib/celulasSdr/calendar";
import { TEST_RECIPIENT } from "@/lib/celulasSdr/server/alertsMail";
import { getSheetFormulasByKey, getSheetRows } from "@/lib/googleSheets";
import { sendMail } from "@/lib/mailer";
import { chileNow } from "@/lib/respuestasLemlist/hours";
import { findMeetingReport, findPartialReport } from "@/lib/formularioReunion/reportStore";
import { generateMeetingSummary, type SummaryAi } from "@/lib/formularioReunion/summary";
import { enviarConGmail, gmailConectado, NoSalio } from "./gmail";
import {
  armarMensaje, destinoDe, leerFila, ROBIN, mismoContenido, queToca, revisar, rutValido,
  type Cuando, type Destino, type Mensaje, type Reunion, type Revision, type Sociedad, type Toca,
} from "./rules";
import { neutralizar, type Quitado } from "./tono";

// Envío de reuniones agendadas a los clientes. Reglas en ./rules.ts.
// La fuente es la planilla de reuniones en vivo; el informe con IA es el que ya
// guardó el formulario del SDR. Sin migración: configuración en
// sdr_cells_config; lo enviado y los candados en allo_response_cache.
//
// Modos (los cambia solo Ingri desde el panel):
//   apagado     no sale nada.
//   prueba      todo le llega a Ingri con copia a Robin, con los destinatarios
//               reales solo como texto. Parte así al publicarse (Ingri, 22-dic-2026).
//   aprobacion  cada correo espera el botón «Enviar» de Ingri.
//   automatico  lo completo sale solo; lo que tiene dudas espera su aprobación.
// Al pasar a un modo que envía se guarda una foto de la planilla: lo que ya
// estaba no se vuelve a mandar (Robin ya lo mandó).

export const MODOS = ["apagado", "prueba", "aprobacion", "automatico"] as const;
export type Modo = (typeof MODOS)[number];
export type Remitente = "gmail" | "alertas";
const enVivo = (m: Modo) => m === "aprobacion" || m === "automatico";

const HOJA = "API Reuniones - IA";
const CONFIG = "envio_clientes", BASE = "envio_clientes_base", RUTS = "envio_clientes_rut";
const ESTADO = "envio_clientes:v1:", ENVIO = "envio_clientes_envio:", CANDADO = "envio_clientes_corrida";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://portal.bullseye-abm.com";
const PANEL = `${APP_URL}/oportunidades/envio-clientes`;
const FIRMA = "Ingri Hincapié", NOMBRE = "Ingri Hincapié · BullsEye";
const ESPERA_MIN = 10;   // margen para que el SDR corrija lo que acaba de registrar
const TOPE = 8;          // más envíos juntos que esto no es normal: se frena y se avisa
const DESDE_H = 8, HASTA_H = 20;

type Config = { modo: Modo; remitente: Remitente; by: string | null; at: string | null };
type Envio = Cuando & { at: string; by: string; via: "correo" | "whatsapp" | "prueba" | "descartada"; para: string[]; asunto: string; id?: string };
type Estado = {
  hist: Envio[];
  visto?: { contenido: string; desde: string };
  omitir?: string[];
  conservar?: string[]; // frases que se habían sacado y Ingri quiere dejar
  nota?: string;   // ej. la dirección de una reunión presencial
  ai?: SummaryAi;
  intentosAi?: number;
  avisado?: string;
  incierto?: { at: string; error: string; clave: string; cuando: Cuando } | null;
};
type Base = { at: string; filas: Record<string, string> };

// ---------- almacenamiento ----------
async function leerConfig<T>(id: string): Promise<T | null> {
  const { data, error } = await supabaseAdmin().from("sdr_cells_config").select("config").eq("id", id).maybeSingle();
  if (error) throw new Error(`No se pudo leer ${id}: ${error.message}`);
  return (data?.config as T | undefined) ?? null;
}
async function guardarConfig(id: string, config: unknown): Promise<void> {
  const { error } = await supabaseAdmin().from("sdr_cells_config").upsert({ id, config }, { onConflict: "id" });
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);
}
export async function leerModo(): Promise<Config> {
  const c = await leerConfig<Partial<Config>>(CONFIG);
  return { modo: MODOS.includes(c?.modo as Modo) ? (c!.modo as Modo) : "apagado", remitente: c?.remitente === "alertas" ? "alertas" : "gmail", by: c?.by ?? null, at: c?.at ?? null };
}
const vence = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();
async function leerEstados(ids: string[]): Promise<Map<string, Estado>> {
  const out = new Map<string, Estado>();
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabaseAdmin().from("allo_response_cache").select("cache_key, response").in("cache_key", ids.slice(i, i + 80).map((x) => ESTADO + x));
    if (error) throw new Error(`No se pudo leer lo enviado: ${error.message}`); // sin esto no se sabe qué salió: no se sigue
    for (const r of (data ?? []) as { cache_key: string; response: Estado }[]) out.set(r.cache_key.slice(ESTADO.length), { ...r.response, hist: r.response?.hist ?? [] });
  }
  return out;
}
async function guardarEstado(id: string, e: Estado): Promise<void> {
  const { error } = await supabaseAdmin().from("allo_response_cache").upsert({ cache_key: ESTADO + id, response: e, expires_at: vence(400) }, { onConflict: "cache_key" });
  if (error) throw new Error(`No se pudo guardar el estado: ${error.message}`);
}
// INSERT, no upsert: si la clave ya existe, otro proceso ya lo está enviando o lo envió
async function reservar(clave: string, dias: number): Promise<boolean> {
  const { error } = await supabaseAdmin().from("allo_response_cache").insert({ cache_key: clave, response: {}, expires_at: vence(dias) });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new NoSalio(`No se pudo reservar el envío: ${error.message}`);
}
const soltar = async (clave: string) => { await supabaseAdmin().from("allo_response_cache").delete().eq("cache_key", clave); };

// ---------- lectura ----------
async function leerReuniones(): Promise<{ todas: Reunion[]; repetidos: string[] }> {
  const id = process.env.GOOGLE_SHEETS_MEETINGS_ID;
  if (!id) throw new Error("GOOGLE_SHEETS_MEETINGS_ID no configurado");
  const [filas, telefonos] = await Promise.all([getSheetRows(id, HOJA), getSheetFormulasByKey(id, HOJA, "ID Reunión", "Teléfono")]);
  const todas = filas.map((f) => leerFila(f, telefonos.get((f["ID Reunión"] ?? "").trim()))).filter((m) => m.id && m.empresa);
  const veces = new Map<string, number>();
  for (const m of todas) veces.set(m.id, (veces.get(m.id) ?? 0) + 1);
  const repetidos = [...veces].filter(([, n]) => n > 1).map(([k]) => k);
  if (!todas.length) throw new Error("La planilla de reuniones llegó vacía");
  return { todas, repetidos };
}
const cuando = (m: Reunion): Cuando => ({ fecha: m.fecha, hora: m.hora ?? "" });
const aTexto = (c: Cuando) => `${c.fecha}|${c.hora}`;
const deTexto = (s: string): Cuando => ({ fecha: s.split("|")[0] ?? "", hora: s.split("|")[1] ?? "" });

type Clientes = Map<string, string[]>; // nombre compactado → ids en la app
async function leerClientes(): Promise<Clientes> {
  const { data } = await supabaseAdmin().from("clients").select("id, name, slug");
  const out: Clientes = new Map();
  for (const r of (data ?? []) as { id: string; name: string; slug: string | null }[])
    for (const n of new Set([compactName(r.name), compactName(r.slug ?? "")])) if (n) out.set(n, [...(out.get(n) ?? []), r.id]);
  return out;
}

// El formulario guarda el informe con el id del cliente en la app, que puede
// llamarse más corto que en la planilla («Sr Soluciones» / «SR Soluciones
// Digitales», «Nisum» / «Nisum Perú»): mismo criterio que findClient en summary.ts.
export function clavesInforme(clientes: Clientes, cliente: string): string[] {
  const k = compactName(cliente);
  if (!k) return [];
  const parecidos = [...clientes].filter(([n]) => n !== k && (n.startsWith(k) || k.startsWith(n))).flatMap(([, ids]) => ids);
  return [...new Set([...(clientes.get(k) ?? []), ...parecidos, k])];
}

export type Item = {
  id: string; destino: string; canal: Destino["canal"]; cliente: string; empresa: string; empresaPlanilla: string; contacto: string; sdr: string;
  fecha: string; hora: string; agendada: string; tipo: "nueva" | "reagendada"; antes: Cuando | null;
  falta: string[]; duda: string[]; asunto: string; huella: string; visto: string | null;
  incierto: string | null; yaEstaba: boolean; intentosAi: number;
};
type Caso = { m: Reunion; destino: Destino; toca: NonNullable<Toca>; estado: Estado; ai: SummaryAi | null; quitado: Quitado[]; sociedad: Sociedad | null; rev: Revision; msg: Mensaje; item: Item };
type Foto = { config: Config; hoy: string; casos: Caso[]; enviadas: { m: Reunion; destino: Destino; envio: Envio }[]; sinConfig: Record<string, number>; avisos: string[] };

const ultimo = (e: Estado, base: Base | null) => [...e.hist].reverse().find((h) => !base || h.at > base.at) ?? null;

async function evaluar(): Promise<Foto> {
  const hoy = chileToday(), reciente = addDays(hoy, -14);
  const [config, base, ruts, { todas, repetidos }, clientes] = await Promise.all([leerModo(), leerConfig<Base>(BASE), leerConfig<Record<string, Sociedad>>(RUTS), leerReuniones(), leerClientes()]);
  if (config.modo !== "apagado" && !base) throw new Error("Falta la foto inicial de la planilla: vuelve a encender el envío");
  const avisos = repetidos.length ? [`${repetidos.length} reuniones comparten el mismo ID en la planilla y quedan fuera del envío`] : [];
  const futuras = todas.filter((m) => !repetidos.includes(m.id) && m.estado.toLowerCase() === "pendiente" && (!m.fecha || m.fecha >= hoy));
  const mias = futuras.map((m) => ({ m, destino: destinoDe(m.cliente) }));
  const sinConfig: Record<string, number> = {};
  for (const { m, destino } of mias) if (!destino && m.agendada >= reciente) sinConfig[m.cliente] = (sinConfig[m.cliente] ?? 0) + 1;
  const propias = mias.filter((x): x is { m: Reunion; destino: Destino } => !!x.destino);
  const estados = await leerEstados(propias.map((x) => x.m.id));
  const casos: Caso[] = [], enviadas: Foto["enviadas"] = [];
  for (const { m, destino } of propias) {
    const estado = estados.get(m.id) ?? { hist: [] };
    const env = ultimo(estado, base), foto = base?.filas[m.id];
    const previa = env ?? (foto != null ? deTexto(foto) : null);
    let toca = config.modo === "apagado" ? null : queToca(m, previa, hoy), yaEstaba = false;
    // Ingri decidió no mandarla: el cliente no la conoce, así que no es un cambio
    const descartada = env?.via === "descartada";
    if (toca && descartada) toca = { tipo: "nueva", antes: null, dudaHora: false };
    if (env && !toca) { enviadas.push({ m, destino, envio: env }); continue; }
    // Agendadas hace poco que ya estaban en la planilla: no salen solas, pero
    // se pueden revisar y mandar a mano (ej. una que Robin no alcanzó a enviar)
    if (!toca && !env && m.agendada >= reciente) { toca = queToca(m, null, hoy); yaEstaba = true; }
    if (!toca) continue;
    const claves = clavesInforme(clientes, m.cliente);
    let crudo = estado.ai ?? null;
    if (!crudo) {
      const r = await findMeetingReport(claves, m.contacto, m.empresa);
      // Por empresa puede ser de otro contacto: ese informe no sirve
      if (r && (r.match === "contacto" || compactName(r.report.contacto) === compactName(m.contacto))) crudo = r.report.informe;
      else crudo = (await findPartialReport(claves, m.contacto))?.informe ?? null;
    }
    const { ai, quitado } = neutralizar(crudo, estado.omitir, estado.conservar);
    const sociedad = ruts?.[compactName(m.empresa)] ?? null;
    const rev = revisar({ m, destino, toca, ai, quitado, sociedad, nota: estado.nota, hoy, otras: futuras });
    if (descartada) rev.duda.push("Antes decidiste no enviarla y ahora cambió la fecha");
    const msg = armarMensaje({ m, destino, toca, ai, sociedad, nota: estado.nota, firma: FIRMA });
    const huella = createHash("sha256").update(JSON.stringify([msg, m.id, toca.tipo])).digest("hex").slice(0, 16);
    casos.push({
      m, destino, toca, estado, ai, quitado, sociedad, rev, msg,
      item: {
        id: m.id, destino: destino.nombre, canal: destino.canal, cliente: m.cliente, empresa: ai?.empresa || m.empresa, empresaPlanilla: m.empresa, contacto: m.contacto, sdr: m.sdr,
        fecha: m.fecha, hora: m.hora ?? "", agendada: m.agendada, tipo: toca.tipo, antes: toca.antes, ...rev, asunto: msg.asunto, huella,
        visto: estado.visto?.desde ?? null, incierto: estado.incierto?.error ?? null, yaEstaba, intentosAi: estado.intentosAi ?? 0,
      },
    });
  }
  return { config, hoy, casos, enviadas, sinConfig, avisos };
}

// ---------- salida ----------
const alertas = () => process.env.CELULAS_ALERTS_FROM || "onboarding@resend.dev";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// Única salida hacia clientes. Vuelve a leer el modo justo antes: en prueba o
// apagado no pasa nada, aunque el modo haya cambiado a mitad de una corrida.
async function despachar(remitente: Remitente, msg: Mensaje): Promise<{ id: string }> {
  const { modo } = await leerModo().catch((e) => { throw new NoSalio((e as Error).message); });
  if (!enVivo(modo)) throw new NoSalio("El envío a clientes no está encendido");
  if (!msg.para.length) throw new NoSalio("Este cliente no tiene destinatarios de correo");
  if (remitente === "gmail") return enviarConGmail({ de: TEST_RECIPIENT, nombre: FIRMA, para: msg.para, copia: msg.copia, asunto: msg.asunto, html: msg.html });
  try {
    // Desde la casilla de alertas Ingri va en copia (así lo hacía Robin) y recibe las respuestas
    return await sendMail({ from: alertas(), fromName: NOMBRE, replyTo: [TEST_RECIPIENT], to: msg.para, cc: [...msg.copia, TEST_RECIPIENT], subject: msg.asunto, html: msg.html });
  } catch (e) {
    throw /^Resend 4\d\d/.test((e as Error).message) ? new NoSalio((e as Error).message) : e;
  }
}
// Lo que se sacó del informe, siempre a la vista de Ingri
const seSaco = (c: Caso) => (c.quitado.length ? `<br><br><b>Se sacó del mensaje original:</b><ul style="margin:4px 0;padding-left:20px">${c.quitado.map((q) => `<li>«${esc(q.texto)}» (${esc(q.motivo)})</li>`).join("")}</ul>` : "");
async function mandarPrueba(c: Caso, copia: string[]): Promise<void> {
  const linea = c.destino.canal === "whatsapp" ? "El mensaje real iría por WhatsApp al grupo de " + c.destino.nombre + "."
    : `El correo real iría a ${c.msg.para.join(", ")}${c.msg.copia.length ? ` con copia a ${c.msg.copia.join(", ")}` : ""}.`;
  const nota = [...c.rev.falta, ...c.rev.duda].join(" · ");
  const cuerpo = c.destino.canal === "whatsapp" ? `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(c.msg.texto)}</pre>` : c.msg.html;
  await sendMail({
    from: alertas(), fromName: "Envío a clientes · BullsEye", to: [TEST_RECIPIENT], cc: copia, replyTo: [TEST_RECIPIENT], subject: `[PRUEBA, no enviado al cliente] ${c.msg.asunto}`,
    html: `<div style="background:#FAEEDA;border:1px solid #E8C98F;padding:8px 10px;border-radius:6px;font-size:13px;margin-bottom:14px"><b>ES UNA PRUEBA. Este correo NO se le envió al cliente.</b><br>No lo reenvíes: el cliente recibe el que manda Robin, como siempre.<br>${esc(linea)}${nota ? `<br><b>Por revisar:</b> ${esc(nota)}` : ""}${seSaco(c)}</div>${cuerpo}`,
  });
}

// Un correo por reunión y fecha: la reserva se hace ANTES de enviar. Si no
// queda claro que salió, no se reintenta: se le pregunta a una persona.
async function enviar(c: Caso, by: string, remitente: Remitente): Promise<void> {
  const clave = `${ENVIO}${c.m.id}:${c.estado.hist.length}`;
  if (c.estado.incierto) throw new Error("Primero confirma si el envío anterior salió");
  if (!(await reservar(clave, 400))) {
    const ahora = (await leerEstados([c.m.id])).get(c.m.id);
    if ((ahora?.hist.length ?? 0) > c.estado.hist.length) return; // otra persona o la corrida ya lo envió
    await guardarEstado(c.m.id, { ...c.estado, incierto: { at: new Date().toISOString(), error: "Ya había un envío en curso para esta reunión", clave, cuando: cuando(c.m) } });
    throw new Error("Ya había un envío en curso para esta reunión: revisa si salió");
  }
  let id = "";
  try {
    id = (await despachar(remitente, c.msg)).id;
  } catch (e) {
    const error = (e as Error).message;
    if (e instanceof NoSalio) await soltar(clave);
    else await guardarEstado(c.m.id, { ...c.estado, incierto: { at: new Date().toISOString(), error, clave, cuando: cuando(c.m) } });
    throw e;
  }
  await registrar(c, { via: "correo", by, id });
}
async function registrar(c: Caso, o: { via: Envio["via"]; by: string; id?: string }): Promise<void> {
  const envio: Envio = { ...cuando(c.m), at: new Date().toISOString(), by: o.by, via: o.via, para: o.via === "correo" ? [...c.msg.para, ...c.msg.copia] : [], asunto: c.msg.asunto, id: o.id };
  await guardarEstado(c.m.id, { ...c.estado, incierto: null, visto: undefined, avisado: undefined, hist: [...c.estado.hist, envio] });
}

// ---------- corrida automática ----------
export type Corrida = { saltada?: string; enviados: string[]; esperan: string[]; errores: { reunion: string; error: string }[]; informe?: string };
const rotulo = (c: Caso) => `${c.destino.nombre} / ${c.item.empresa}`;

export async function correr(): Promise<Corrida> {
  const inicio = Date.now(), nada = (saltada: string): Corrida => ({ saltada, enviados: [], esperan: [], errores: [] });
  const { day, hour } = chileNow();
  // Primera corrida tras publicarse: parte en prueba (sí de Ingri, 22-dic-2026).
  // Si después ella lo apaga, queda guardado y no se vuelve a encender solo.
  if (!(await leerConfig(CONFIG))) await cambiarModo("prueba", "publicación (Ingri, 22-dic-2026)");
  if ((await leerModo()).modo === "apagado") return nada("El envío está apagado");
  if (!isBusinessDay(day) || hour < DESDE_H || hour >= HASTA_H) return nada("Fuera de horario");
  await supabaseAdmin().from("allo_response_cache").delete().eq("cache_key", CANDADO).lt("expires_at", new Date().toISOString());
  if (!(await reservar(CANDADO, 6 / 1440))) return nada("Ya hay una corrida en curso");
  try {
    const { config, casos } = await evaluar();
    const res: Corrida = { enviados: [], esperan: [], errores: [] };
    const listos: Caso[] = [];
    for (const c of casos.filter((x) => !x.item.yaEstaba)) {
      // Lo que cambia vuelve a esperar: se envía cuando lleva 10 min quieto
      const contenido = mismoContenido(c.m);
      if (c.estado.visto?.contenido !== contenido) {
        c.estado = { ...c.estado, visto: { contenido, desde: new Date().toISOString() } };
        await guardarEstado(c.m.id, c.estado);
        continue;
      }
      if (Date.now() - new Date(c.estado.visto.desde).getTime() >= (ESPERA_MIN - 1) * 60_000) listos.push(c);
    }
    const sinInforme = listos.filter((c) => !c.ai && (c.estado.intentosAi ?? 0) < 2 && c.m.empresa && c.m.contacto);
    const resto = listos.filter((c) => !sinInforme.includes(c));
    const solo = (c: Caso) => config.modo === "automatico" && c.destino.canal === "correo" && !c.rev.falta.length && !c.rev.duda.length && !c.estado.incierto;
    const salen = config.modo === "prueba" ? resto : resto.filter(solo);
    const frenado = salen.length > TOPE;
    const esperan = config.modo === "prueba" ? [] : resto.filter((c) => frenado || !solo(c));
    if (!frenado) for (const c of salen) {
      try {
        if (config.modo === "prueba") {
          if (!(await reservar(`${ENVIO}prueba:${c.m.id}:${c.estado.hist.length}`, 60))) continue;
          await mandarPrueba(c, [ROBIN]); // con copia a Robin (pedido de Ingri)
          await registrar(c, { via: "prueba", by: "automático" });
        } else {
          await enviar(c, "automático", config.remitente);
          // Con la casilla de alertas ya va en copia; desde su Gmail se le avisa aparte
          if (config.remitente === "gmail") await sendMail({ from: alertas(), fromName: "Envío a clientes · BullsEye", to: [TEST_RECIPIENT], subject: `Enviado al cliente: ${rotulo(c)}`, html: `<p>Salió desde tu Gmail a ${esc([...c.msg.para, ...c.msg.copia].join(", "))}.${seSaco(c)}</p>${c.msg.html}` }).catch((e) => console.error("Envío a clientes: no se pudo avisar:", (e as Error).message));
        }
        res.enviados.push(rotulo(c));
      } catch (e) {
        res.errores.push({ reunion: rotulo(c), error: (e as Error).message });
        if (config.modo !== "prueba") esperan.push(c);
      }
    }
    if (frenado && config.modo === "prueba") res.errores.push({ reunion: "todas", error: `Hay ${salen.length} envíos juntos: se frenaron para revisar` });
    res.esperan = esperan.map(rotulo);
    await avisar(esperan, res.errores, frenado);
    // Un informe por corrida y al final: puede tardar varios minutos
    if (sinInforme[0] && Date.now() - inicio < 40_000) {
      const c = sinInforme[0];
      await generarInforme(c).then(() => { res.informe = rotulo(c); }, (e) => res.errores.push({ reunion: rotulo(c), error: (e as Error).message }));
    }
    return res;
  } finally {
    await soltar(CANDADO);
  }
}

// Alerta a Ingri por cada reunión que espera su decisión, con el correo ya
// armado y el enlace para revisarlo; una vez por motivo. Si son muchas, una sola
// alerta con la lista.
async function avisar(casos: Caso[], errores: Corrida["errores"], frenado: boolean): Promise<void> {
  const nuevos = casos.map((c) => {
    const error = errores.find((e) => e.reunion === rotulo(c))?.error ?? "";
    const motivo = [...c.rev.falta, ...c.rev.duda, error].filter(Boolean).join(" · ");
    return { c, motivo, firma: [aTexto(cuando(c.m)), motivo, frenado].join("|") };
  }).filter((x) => x.c.estado.avisado !== x.firma);
  if (!nuevos.length) return;
  const base = { from: alertas(), fromName: "Envío a clientes · BullsEye", to: [TEST_RECIPIENT] };
  const marcar = async (c: Caso, firma: string) => {
    const e = (await leerEstados([c.m.id])).get(c.m.id) ?? c.estado; // enviar() pudo dejarlo «incierto»
    await guardarEstado(c.m.id, { ...e, avisado: firma });
  };
  if (frenado || nuevos.length > TOPE) {
    await sendMail({
      ...base, subject: `${nuevos.length} reuniones esperan tu revisión para el cliente`,
      html: `${frenado ? "<p>Había más envíos juntos de lo normal, así que no salió ninguno.</p>" : ""}<ul>${nuevos.map((x) => `<li><b>${esc(rotulo(x.c))}</b>${x.motivo ? `: ${esc(x.motivo)}` : ""}</li>`).join("")}</ul><p><a href="${PANEL}">Abrir el panel de envíos</a></p>`,
    });
    for (const { c, firma } of nuevos) await marcar(c, firma);
    return;
  }
  for (const { c, motivo, firma } of nuevos) {
    const wsp = c.destino.canal === "whatsapp", listo = !c.rev.falta.length;
    const que = !listo ? "Falta un dato antes de enviarlo" : wsp ? "El mensaje de WhatsApp está listo para enviar" : "El correo está listo para enviar";
    await sendMail({
      ...base, subject: `${listo ? "Por enviar" : "Falta un dato"}: ${rotulo(c)}${c.toca.tipo === "reagendada" ? " (reagendada)" : ""}`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;background:#FAEEDA;border:1px solid #E8C98F;padding:10px 12px;border-radius:6px;margin-bottom:14px"><b>${que}.</b>${motivo ? `<br>${esc(motivo)}` : ""}${wsp ? "" : `<br>Para: ${esc(c.msg.para.join(", "))}${c.msg.copia.length ? `<br>Copia: ${esc(c.msg.copia.join(", "))}` : ""}<br>Asunto: ${esc(c.msg.asunto)}`}${seSaco(c)}<br><br><a href="${PANEL}?id=${encodeURIComponent(c.m.id)}">Revisar y enviar</a></div>${wsp ? `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap">${esc(c.msg.texto)}</pre>` : c.msg.html}`,
    });
    await marcar(c, firma);
  }
}

async function generarInforme(c: Caso): Promise<void> {
  const e = { ...c.estado, intentosAi: (c.estado.intentosAi ?? 0) + 1 };
  await guardarEstado(c.m.id, e); // antes de llamar: si se corta por tiempo, cuenta igual
  const ai = await generateMeetingSummary({
    cliente: c.m.cliente, empresa: c.m.empresa, pais: c.m.pais, contacto: c.m.contacto, cargo: c.m.cargo, origen: c.m.origen,
    industria: c.m.industria, comentario: c.m.comentario, fecha_reunion: c.m.fecha,
  }, null);
  await guardarEstado(c.m.id, { ...e, ai });
}

// ---------- panel ----------
export async function panel() {
  const { config, hoy, casos, enviadas, sinConfig, avisos } = await evaluar();
  const items = casos.map((c) => c.item).sort((a, b) => Number(a.yaEstaba) - Number(b.yaEstaba) || a.fecha.localeCompare(b.fecha));
  return {
    config, hoy, avisos, sinConfig, gmail: await gmailConectado(TEST_RECIPIENT), items,
    enviadas: enviadas.map(({ m, destino, envio }) => ({ id: m.id, destino: destino.nombre, empresa: m.empresa, contacto: m.contacto, fecha: envio.fecha, hora: envio.hora, at: envio.at, by: envio.by, via: envio.via }))
      .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60),
  };
}
async function caso(id: string): Promise<{ c: Caso; config: Config }> {
  const f = await evaluar(), c = f.casos.find((x) => x.m.id === id);
  if (!c) throw new Error("Esa reunión ya no está por enviar: actualiza el panel");
  return { c, config: f.config };
}
export async function detalle(id: string) {
  const { c } = await caso(id);
  return { item: c.item, mensaje: c.msg, quitado: c.quitado, conservar: c.estado.conservar ?? [], sociedad: c.sociedad, omitir: c.estado.omitir ?? [], nota: c.estado.nota ?? "", pideRut: !!c.destino.pideRut };
}

export async function cambiarModo(modo: Modo, by: string): Promise<void> {
  const antes = await leerModo();
  // La foto se guarda antes que el modo: nunca queda encendido sin ella
  if (modo !== "apagado" && !(enVivo(antes.modo) && enVivo(modo))) {
    const { todas } = await leerReuniones();
    await guardarConfig(BASE, { at: new Date().toISOString(), filas: Object.fromEntries(todas.map((m) => [m.id, aTexto(cuando(m))])) } satisfies Base);
  }
  await guardarConfig(CONFIG, { ...antes, modo, by, at: new Date().toISOString() });
}
export async function cambiarRemitente(remitente: Remitente, by: string): Promise<void> {
  await guardarConfig(CONFIG, { ...(await leerModo()), remitente, by, at: new Date().toISOString() });
}

// huella = lo que se vio en pantalla: si la planilla cambió, se revisa de nuevo
export async function enviarUna(id: string, huella: string, by: string): Promise<void> {
  const { c, config } = await caso(id);
  if (!enVivo(config.modo)) throw new Error("El envío a clientes no está encendido");
  if (c.item.huella !== huella) throw new Error("La reunión cambió desde que la abriste: revísala otra vez");
  if (c.rev.falta.length) throw new Error(c.rev.falta.join(" · "));
  if (c.destino.canal === "whatsapp") return registrar(c, { via: "whatsapp", by }); // ya la mandó por WhatsApp
  await enviar(c, by, config.remitente);
}
export async function probarUna(id: string): Promise<void> { await mandarPrueba((await caso(id)).c, []); }
export async function descartar(id: string, by: string): Promise<void> {
  const { c, config } = await caso(id);
  if (!enVivo(config.modo)) throw new Error("El envío a clientes no está encendido");
  await registrar(c, { via: "descartada", by });
}
export async function omitir(id: string, secciones: string[]): Promise<void> {
  const { c } = await caso(id), validas = ["lo_que_conto", "sobre_empresa", "contexto", "sobre_contacto", "por_que_encaja"];
  await guardarEstado(id, { ...c.estado, omitir: secciones.filter((s) => validas.includes(s)) });
}
export async function conservarFrases(id: string, frases: string[]): Promise<void> {
  const { c } = await caso(id);
  await guardarEstado(id, { ...c.estado, conservar: frases.map((f) => f.slice(0, 1000)).slice(0, 40) });
}
export async function guardarNota(id: string, nota: string): Promise<void> {
  const { c } = await caso(id);
  await guardarEstado(id, { ...c.estado, nota: nota.replace(/\s+/g, " ").trim().slice(0, 300) || undefined });
}
export async function resolverIncierto(id: string, salio: boolean, by: string): Promise<void> {
  const { c } = await caso(id), i = c.estado.incierto;
  if (!i) return;
  if (salio) return guardarEstado(id, { ...c.estado, incierto: null, hist: [...c.estado.hist, { ...i.cuando, at: i.at, by, via: "correo", para: c.msg.para, asunto: c.msg.asunto }] });
  await soltar(i.clave);
  await guardarEstado(id, { ...c.estado, incierto: null });
}
export async function informeUna(id: string): Promise<void> { await generarInforme((await caso(id)).c); }
export async function guardarRut(empresa: string, razon: string, rut: string): Promise<void> {
  const ok = rutValido(rut), k = compactName(empresa), nombre = razon.replace(/\s+/g, " ").trim().slice(0, 160);
  if (!ok) throw new Error("El RUT no es válido: revisa el dígito verificador");
  if (!k || nombre.length < 3) throw new Error("Falta la razón social");
  await guardarConfig(RUTS, { ...((await leerConfig<Record<string, Sociedad>>(RUTS)) ?? {}), [k]: { razon: nombre, rut: ok } });
}
