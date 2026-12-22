import { endOf, fmt, goalMet, monthGoals, pct, sdrList, sgn, suggestedSplit, type Filters, type Model, type Period } from "./engine";
import { monthOf } from "./calendar";
import { computeMix } from "./mix";

// «Para decidir hoy» (pedido de Ingri, 22-dic-2026: las líderes no alcanzan a
// revisar cada vista; necesitan lo accionable apenas entran y en su correo).
// Reglas generales, sin reglas por cliente:
//  1. Cliente con la meta del mes cumplida → mover la gestión de sus SDR a los
//     clientes que aún no llegan, en proporción a lo que les falta.
//  2. SDR con algún cliente ya cumplido → reparto sugerido de sus llamadas.
//  3. SDR cuyo reparto de llamadas se desvía de lo acordado (≥ 10 pts) o, sin
//     acuerdo, del % de su meta (≥ 20 pts).
// Lo calcula el navegador (Resumen ejecutivo) y el correo diario de las líderes.
export type Decision = {
  lvl: "r" | "y"; kind: "meta" | "reparto" | "desvio";
  title: string; action: string; sdr?: string; client?: string; score: number;
};

export function buildDecisions(M: Model, f: Filters, P: Period): Decision[] {
  const out: Decision[] = [];
  const month = monthOf(endOf(P));
  const current = month === monthOf(M.today);
  const sdrs = sdrList(M, f).filter((s) => !s.nodata);
  const nm = (c: string) => M.CL[c]?.name ?? "Cliente";

  if (current) {
    const G = monthGoals(M, f, month);
    const open = suggestedSplit([...G.clients].filter(([, v]) => !goalMet(v)).map(([c, v]) => [c, v.rem]));
    const vis = new Set(sdrs.map((s) => s.key));
    for (const [c, v] of G.clients) {
      if (!goalMet(v) || !M.CL[c]) continue;
      const who = [...G.bySdr].filter(([s, sm]) => vis.has(s) && sm.has(c)).map(([s]) => M.SD[s]?.short ?? s);
      if (!who.length) continue;
      out.push({ lvl: "y", kind: "meta", client: c, score: 90,
        title: `${nm(c)} ya cumplió su meta del mes (${fmt(v.held)} de ${fmt(v.goal, 1)} realizadas).`,
        action: `Mover la gestión de ${who.join(", ")} a los clientes que aún no llegan${open.length ? `: ${open.slice(0, 4).map((x) => `${nm(x.c)} ${pct(x.p)}`).join(" · ")}` : ""}.` });
    }
    for (const s of sdrs) {
      const sm = G.bySdr.get(s.key);
      if (!sm) continue;
      const done = [...sm.keys()].filter((c) => goalMet(G.clients.get(c)));
      if (!done.length) continue;
      const own = suggestedSplit([...sm.keys()].filter((c) => !goalMet(G.clients.get(c))).map((c) => [c, G.clients.get(c)!.rem]));
      out.push({ lvl: "y", kind: "reparto", sdr: s.key, score: 80,
        title: `${s.name}: ${done.map(nm).join(", ")} ya ${done.length > 1 ? "cumplieron" : "cumplió"} la meta.`,
        action: own.length
          ? `Repartir sus llamadas: ${own.map((x) => `${nm(x.c)} ${pct(x.p)} (faltan ${fmt(x.rem)})`).join(" · ")}.`
          : open.length ? `No tiene otras cuentas pendientes: puede apoyar a ${open.slice(0, 3).map((x) => nm(x.c)).join(", ")}.` : "Todos los clientes con meta ya la cumplieron." });
    }
  }

  for (const s of sdrs) {
    const mix = computeMix(M, f, P, s.key);
    if (mix.tc < 30) continue; // muy pocas llamadas para juzgar el reparto
    const lim = mix.hasMix ? 10 : 20;
    const w = mix.rows.filter((r) => !r.met && r.dev != null && Math.abs(r.dev) >= lim).sort((a, b) => Math.abs(b.dev!) - Math.abs(a.dev!))[0];
    if (!w) continue;
    const ref = mix.hasMix ? "lo acordado" : "su % de meta";
    out.push({ lvl: Math.abs(w.dev!) >= 20 ? "r" : "y", kind: "desvio", sdr: s.key, score: 60 + Math.abs(w.dev!),
      title: `${s.name}: ${pct(w.callPct)} de sus llamadas a ${w.name} vs ${pct(w.ref)} de ${ref} (${sgn(w.dev!, 0)} pts).`,
      action: w.dev! < 0 ? `Subir la gestión en ${w.name} esta semana.` : `Bajar la gestión en ${w.name} y llevarla a sus otras cuentas.` });
  }
  return out.sort((a, b) => b.score - a.score);
}
