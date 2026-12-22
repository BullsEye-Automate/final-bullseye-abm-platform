import { agg, makeFilter, ok, type Filters, type Model, type Period } from "@/lib/celulasSdr/engine";

// Distribución por cuenta de un SDR (Ficha individual y Ranking de SDR):
// meta, llamadas, contactados, agendadas y realizadas por cliente en el
// período, y la referencia contra la que se mide el reparto de la gestión
// (% acordado en config.sdrMix o, sin acuerdo, % de su meta). Gestión =
// llamadas de Allo por cliente (el único canal con cliente para todos).
export type MixRow = {
  c: string; name: string; goal: number; calls: number; contacted: number; sched: number; held: number;
  compl: number | null; goalPct: number | null; callPct: number | null; ref: number | null; dev: number | null;
};
export type Mix = { rows: MixRow[]; tg: number; tc: number; noClient: number; hasMix: boolean; worst: MixRow | null };

export function computeMix(M: Model, f: Filters, P: Period, sdr: string): Mix {
  const saved = M.cfg.sdrMix?.[sdr] ?? {};
  const hasMix = Object.keys(saved).length > 0;
  const ids = new Set<string>();
  for (const g of M.goals) if (g.sdr === sdr && [...P.dates].some((x) => x.startsWith(g.month))) ids.add(g.client);
  for (const c of M.calls) if (c.s === sdr && c.c && P.dates.has(c.d)) ids.add(c.c);
  for (const m of M.meetings) if (m.sdr === sdr && m.client && ((m.md && P.dates.has(m.md)) || (m.sd && P.dates.has(m.sd)))) ids.add(m.client);
  for (const c of Object.keys(saved)) ids.add(c);
  const base = { ...f, sdr, leader: "" };
  const raw = [...ids].filter((c) => !f.client || c === f.client).map((c) => {
    const a = agg(M, P, makeFilter(M, { ...base, client: c }));
    return { c, name: M.CL[c]?.name ?? "Cliente desconocido", goal: a.goal || 0, calls: a.calls, contacted: a.contacted, sched: a.sched, held: a.held, compl: a.compl };
  });
  // llamadas desde números sin cliente asignado
  const noClient = M.calls.filter((c) => c.s === sdr && !c.c && P.dates.has(c.d)).reduce((t, c) => t + c.calls, 0);
  const tg = raw.reduce((t, r) => t + r.goal, 0);
  const tc = raw.reduce((t, r) => t + r.calls, 0) + noClient;
  const rows: MixRow[] = raw.map((r) => {
    const goalPct = tg ? r.goal / tg : null;
    const callPct = tc ? r.calls / tc : null;
    const ref = hasMix ? (saved[r.c] ?? 0) / 100 : goalPct;
    const dev = ok(callPct) && ok(ref) ? (callPct - ref) * 100 : null;
    return { ...r, goalPct, callPct, ref, dev };
  }).sort((x, y) => y.goal - x.goal || y.calls - x.calls);
  const worst = rows.filter((r) => ok(r.dev)).sort((x, y) => Math.abs(y.dev!) - Math.abs(x.dev!))[0] ?? null;
  return { rows, tg, tc, noClient, hasMix, worst };
}
