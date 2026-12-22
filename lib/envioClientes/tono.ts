import type { SourcedText, SummaryAi } from "@/lib/formularioReunion/summary";

// Tono de lo que le llega al cliente (22-dic-2026, pedido de Ingri): neutral,
// sin términos que le resten valor a la reunión («exploratoria», «sin interés»)
// y sin nada inventado. Aquí solo se SACAN frases, nunca se reescribe ni se
// agrega: así el texto no puede decir algo que no estaba. Los patrones salen de
// los correos que Robin envió en diciembre y de los comentarios de los SDR.
// Todo lo que se saca queda a la vista en la alerta y en el panel, y se puede
// volver a poner (conservar).

export type Quitado = { texto: string; motivo: string; delSdr: boolean };

const INTERNO = /\b(sdr|bullseye)\b|otra reuni[oó]n agendada|coordinar ambas/i;
const RESTA = [
  /exploratori|\bdiscovery\b|sin compromiso|por (mera |simple )?curiosidad|por cortes[ií]a/i,
  /\b(sin|poco|bajo|escaso|ning[uú]n) (mayor |mucho |real )?inter[eé]s|no (\w+ )?(tien|mostr|demostr|manifest|ve)\w* (mucho |mayor )?inter[eé]s|no (le|les|est[aá]n?) interes/i,
  /no (se )?(mencion|declar|indic|dio|dieron|entreg|especific|defini|recogi|precis|detall|registr|dej)\w*/i,
  /\bsin (un |una |el |la )?(presupuesto|proyecto|plazo|fecha|necesidad|urgencia)|no (hay|tienen?|cuentan? con) (un |una )?(presupuesto|proyecto|plazo|necesidad)/i,
  /no (es|sea|son|parece|necesariamente)[^.;]{0,30}(decisor|industria|rubro|sector|prioritari|objetivo|principal)|fuera de (las |la |su )?(industria|icp|foco|perfil)/i,
  /otro partner|cuenta de microsoft|relaci[oó]n directa con|\batenci[oó]n:/i,
  /\b(reacio|esc[eé]ptic|dudos|desinter[eé]s|dif[ií]cil de|insist)\w*/i,
];
const SUPUESTO = /probablemente|posiblemente|seguramente|al parecer|parece (que|ser)|\bsugiere|se deduce|\bhabr[ií]an?\b|suele[n]? implicar|por su cargo|su cargo (indica|sugiere)|seg[uú]n su cargo|\bdecisor|influenciador|influyente|con influencia|peso (en|como)/i;
const SIN_DATO = /no (se )?(encontr|verific|pud|hay|logr)\w* [^.;]{0,40}(informaci|cifra|dato|verific|p[uú]blic|siem|stack|rol|facturaci)|no se verific/i;

function motivoDe(t: string, delSdr: boolean): string | null {
  if (INTERNO.test(t)) return "comentario interno";
  if (RESTA.some((r) => r.test(t))) return "le resta valor a la reunión";
  if (delSdr) return null; // lo que contó el contacto es un hecho, no un supuesto
  if (SIN_DATO.test(t)) return "dice que no hay información";
  return SUPUESTO.test(t) ? "es un supuesto, no un dato" : null;
}

const oraciones = (t: string) => t.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡«"])/).filter(Boolean);
const conPunto = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`);

function limpiar(texto: string, delSdr: boolean, conservar: string[], fuera: Quitado[]): string {
  const quedan: string[] = [];
  for (const o of oraciones(texto ?? "")) {
    if (conservar.includes(o)) { quedan.push(o); continue; }
    // «Es Subgerente de Datos; no se encontró más información»: se saca solo la parte que sobra
    const partes = o.split(/;\s+/), ok: string[] = [];
    for (const p of partes) {
      const motivo = conservar.includes(p) ? null : motivoDe(p, delSdr);
      if (motivo) fuera.push({ texto: p, motivo, delSdr }); else ok.push(p);
    }
    if (ok.length) quedan.push(ok.length === partes.length ? o : conPunto(ok.join("; ")));
  }
  return quedan.join(" ");
}

export function neutralizar(ai: SummaryAi | null, omitir: string[] = [], conservar: string[] = []): { ai: SummaryAi | null; quitado: Quitado[] } {
  if (!ai) return { ai: null, quitado: [] };
  const fuera: Quitado[] = [], vacio: SourcedText = { texto: "", fuentes: [] };
  // Datos de la web sin fuente: no se pueden comprobar. «Sobre el contacto» sin
  // fuente es lo que la IA dedujo del cargo (así lo pide su instrucción).
  const conFuente = (s: SourcedText | undefined, motivo: string): SourcedText => {
    if (!s?.texto) return vacio;
    if (!s.fuentes?.length && !conservar.includes(s.texto)) { fuera.push({ texto: s.texto, motivo, delSdr: false }); return vacio; }
    if (conservar.includes(s.texto)) return s;
    return { ...s, texto: limpiar(s.texto, false, conservar, fuera) };
  };
  const out: SummaryAi = {
    ...ai,
    lo_que_conto: omitir.includes("lo_que_conto") ? [] : (ai.lo_que_conto ?? []).map((t) => limpiar(t, true, conservar, fuera)).filter(Boolean),
    sobre_empresa: omitir.includes("sobre_empresa") ? vacio : conFuente(ai.sobre_empresa, "no tiene fuente"),
    contexto: omitir.includes("contexto") ? [] : (ai.contexto ?? []).map((c) => conFuente(c, "no tiene fuente")).filter((c) => c.texto),
    sobre_contacto: omitir.includes("sobre_contacto") ? vacio : conFuente(ai.sobre_contacto, "se dedujo del cargo"),
    por_que_encaja: omitir.includes("por_que_encaja") ? "" : limpiar(ai.por_que_encaja, false, conservar, fuera),
  };
  return { ai: out, quitado: fuera };
}
