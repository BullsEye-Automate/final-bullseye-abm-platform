"use client";

import { createContext, Fragment, useContext, useEffect, useMemo, useState } from "react";
import { IconLoader2, IconReceipt } from "@tabler/icons-react";

// Sistema → Reuniones a facturar (dic-2026, pedido de BullsEye): solo para
// Colomba, Cote e Ingri (lib/finanzas/access.ts). Quien puede marcar
// (comisionable: canMarkComisionable; por facturar: canMarkBilling) marca
// aquí una por una o todas las visibles de un cliente / SDR; son las mismas
// marcas del Dashboard SDR (Comisionables) y de Pulso ABM (Por facturar).
type Row = {
  id: string; cliente: string; fecha: string; hora: string; empresa: string; contacto: string; cargo: string;
  sdr: string; realizado: string; oportunidad: string; origen: string;
  com: boolean; comBy: string | null; comAt: string | null;
  fac: boolean; facBy: string | null; facAt: string | null;
};
type Mark = "todas" | "alguna" | "com" | "fac" | "sin_com" | "sin_fac";
type Kind = "com" | "fac";
// Permisos y acción de marcar, compartidos por las tablas
type EditCtx = { canCom: boolean; canFac: boolean; busy: boolean; setMarks: (ids: string[], kind: Kind, value: boolean) => void };
const Edit = createContext<EditCtx>({ canCom: false, canFac: false, busy: false, setMarks: () => {} });

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
const fmtDay = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
const atCL = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "");
const Th = ({ children, n }: { children: React.ReactNode; n?: boolean }) => <th className={`px-3 py-2 font-medium ${n ? "text-right" : "text-left"}`}>{children}</th>;
const Td = ({ children, n, b }: { children: React.ReactNode; n?: boolean; b?: boolean }) => <td className={`px-3 py-2 ${n ? "text-right tabular-nums" : ""} ${b ? "font-semibold text-brand" : ""}`}>{children}</td>;

function Badge({ on, by, at }: { on: boolean; by: string | null; at: string | null }) {
  const title = by ? `${on ? "Marcada" : "Desmarcada"} por ${by}${at ? ` · ${atCL(at)}` : ""}` : undefined;
  return on
    ? <span title={title} className="inline-block px-2 py-0.5 rounded-full text-xs bg-success-bg text-success-fg">Sí</span>
    : <span title={title} className="text-ink-muted">No</span>;
}

// Celda de una marca: casilla si la persona puede marcar, si no solo el estado
function MarkCell({ r, kind, detail }: { r: Row; kind: Kind; detail?: boolean }) {
  const ed = useContext(Edit);
  const on = kind === "com" ? r.com : r.fac;
  const by = kind === "com" ? r.comBy : r.facBy;
  const at = kind === "com" ? r.comAt : r.facAt;
  const can = kind === "com" ? ed.canCom : ed.canFac;
  const who = by && (on || detail) ? <div className="text-xs text-ink-muted">{by} · {atCL(at)}</div> : null;
  if (!can) return <><Badge on={on} by={by} at={at} />{detail && on && who}</>;
  return (
    <label className="inline-flex flex-col gap-0.5 cursor-pointer" title={by ? `${on ? "Marcada" : "Desmarcada"} por ${by} · ${atCL(at)}` : undefined}>
      <span className="inline-flex items-center gap-1.5">
        <input type="checkbox" checked={on} disabled={ed.busy} onChange={(e) => ed.setMarks([r.id], kind, e.target.checked)} onClick={(e) => e.stopPropagation()} />
        <span className={on ? "text-success-fg font-medium" : "text-ink-muted"}>{on ? "Sí" : "No"}</span>
      </span>
      {detail && on && who}
    </label>
  );
}

// Botones para marcar / quitar todas las reuniones visibles de un grupo
function BulkButtons({ rows }: { rows: Row[] }) {
  const ed = useContext(Edit);
  if (!rows.length || (!ed.canCom && !ed.canFac)) return null;
  const btn = "px-2.5 py-1 rounded-lg text-xs border hover:bg-black/5 disabled:opacity-50";
  const one = (kind: Kind, label: string) => {
    const off = rows.filter((r) => !(kind === "com" ? r.com : r.fac)).map((r) => r.id);
    const onIds = rows.filter((r) => (kind === "com" ? r.com : r.fac)).map((r) => r.id);
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-xs text-ink-muted">{label}:</span>
        <button type="button" className={btn} disabled={ed.busy || !off.length} onClick={() => ed.setMarks(off, kind, true)}>Marcar {off.length}</button>
        <button type="button" className={btn} disabled={ed.busy || !onIds.length} onClick={() => { if (confirm(`¿Quitar la marca a ${onIds.length} reuniones?`)) ed.setMarks(onIds, kind, false); }}>Quitar {onIds.length}</button>
      </span>
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-4 py-2">
      {ed.canCom && one("com", "Comisionables (SDR)")}
      {ed.canFac && one("fac", "Por facturar (cliente)")}
      <span className="text-xs text-ink-muted">Aplica a las {rows.length} reuniones de esta lista.</span>
    </div>
  );
}

type Agg = { total: number; realizadas: number; com: number; fac: number };
function groupBy(rows: Row[], key: (r: Row) => string): [string, Agg][] {
  const m = new Map<string, Agg>();
  for (const r of rows) {
    const k = key(r);
    const x = m.get(k) ?? { total: 0, realizadas: 0, com: 0, fac: 0 };
    x.total++; if (norm(r.realizado) === "si") x.realizadas++; if (r.com) x.com++; if (r.fac) x.fac++;
    m.set(k, x);
  }
  return [...m.entries()].sort((a, b) => (b[1].fac + b[1].com) - (a[1].fac + a[1].com) || b[1].total - a[1].total || a[0].localeCompare(b[0]));
}

// Tabla agrupada (por cliente o por SDR): al hacer clic en una fila se
// despliegan debajo sus reuniones (con la marca y la búsqueda elegidas).
function GroupTable({ title, col, groups, tot, rows, keyOf, passes, other, otherLabel }: {
  title: string; col: string; groups: [string, Agg][]; tot: Agg; rows: Row[];
  keyOf: (r: Row) => string; passes: (r: Row) => boolean; other: (r: Row) => string; otherLabel: string;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <section className="card p-0 overflow-hidden">
      <h2 className="text-base font-semibold px-4 pt-4 pb-1">{title}</h2>
      <p className="text-xs text-ink-muted px-4 pb-2">Haz clic en una fila para ver sus reuniones.</p>
      <div className="overflow-x-auto max-h-[700px] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0"><tr><Th>{col}</Th><Th n>Reuniones</Th><Th n>Realizadas</Th><Th n>Comisionables (SDR)</Th><Th n>Por facturar (cliente)</Th></tr></thead>
          <tbody>
            {groups.map(([c, x]) => {
              const isOpen = open.has(c);
              const mine = isOpen ? rows.filter((r) => keyOf(r) === c && passes(r)) : [];
              return (
                <Fragment key={c}>
                  <tr className={`border-t hover:bg-black/[0.02] cursor-pointer ${isOpen ? "bg-brand/5" : ""}`} onClick={() => toggle(c)}>
                    <td className="px-3 py-2 font-medium"><span className="inline-block w-4 text-ink-muted">{isOpen ? "▾" : "▸"}</span>{c}</td>
                    <Td n>{x.total}</Td><Td n>{x.realizadas}</Td><Td n b>{x.com}</Td><Td n b>{x.fac}</Td>
                  </tr>
                  {isOpen && (
                    <tr className="bg-brand/[0.03]">
                      <td colSpan={5} className="px-3 pb-3 pt-1">
                        <BulkButtons rows={mine} />
                        {mine.length ? (
                          <table className="w-full text-xs bg-white rounded-lg overflow-hidden border">
                            <thead className="text-ink-muted bg-[#FAF9FD]"><tr><Th>Fecha</Th><Th>{otherLabel}</Th><Th>Empresa</Th><Th>Contacto</Th><Th>Realizado</Th><Th>Oportunidad</Th><Th>Comisionable (SDR)</Th><Th>Por facturar (cliente)</Th></tr></thead>
                            <tbody>
                              {mine.map((r) => (
                                <tr key={r.id} className="border-t align-top">
                                  <td className="px-3 py-1.5 whitespace-nowrap">{fmtDay(r.fecha)}{r.hora ? ` · ${r.hora}` : ""}</td>
                                  <td className="px-3 py-1.5">{other(r)}</td>
                                  <td className="px-3 py-1.5 font-medium">{r.empresa || "—"}</td>
                                  <td className="px-3 py-1.5">{r.contacto || "—"}{r.cargo && <div className="text-ink-muted">{r.cargo}</div>}</td>
                                  <td className="px-3 py-1.5">{r.realizado || "—"}</td>
                                  <td className="px-3 py-1.5">{r.oportunidad || "—"}</td>
                                  <td className="px-3 py-1.5"><MarkCell r={r} kind="com" /></td>
                                  <td className="px-3 py-1.5"><MarkCell r={r} kind="fac" /></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : <p className="text-xs text-ink-muted py-2">Sin reuniones con la marca y búsqueda elegidas (cambia «Marca» a «Todas las reuniones» para verlas todas).</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!groups.length && <tr><td colSpan={5} className="px-3 py-4 text-ink-muted">Sin reuniones en el mes.</td></tr>}
            {groups.length > 1 && (
              <tr className="border-t bg-[#FAF9FD] font-semibold"><td className="px-3 py-2">Total</td><Td n>{tot.total}</Td><Td n>{tot.realizadas}</Td><Td n>{tot.com}</Td><Td n>{tot.fac}</Td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ReunionesFacturacionPage() {
  const months = useMemo(() => {
    const out: string[] = [];
    const now = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
    const d = new Date(`${now.slice(0, 7)}-01T12:00:00Z`);
    for (let i = 0; i < 12; i++) { out.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); }
    return out;
  }, []);
  const [month, setMonth] = useState(months[0]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cl, setCl] = useState("");
  const [sd, setSd] = useState("");
  const [mark, setMark] = useState<Mark>("alguna");
  const [q, setQ] = useState("");
  const [onlyDone, setOnlyDone] = useState(false);
  const [can, setCan] = useState({ com: false, fac: false });
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [markTouched, setMarkTouched] = useState(false);

  useEffect(() => {
    setRows(null); setErr(null);
    fetch(`/api/finanzas/reuniones?month=${month}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setRows(j.rows);
      setCan({ com: !!j.canCom, fac: !!j.canFac });
      // Quien aprueba parte viendo todas las reuniones (para marcar las que faltan)
      if ((j.canCom || j.canFac) && !markTouched) setMark("todas");
    }).catch((e) => setErr((e as Error).message));
  }, [month]);

  // Marca o desmarca varias reuniones a la vez y actualiza la vista al instante
  const setMarks = async (ids: string[], kind: Kind, value: boolean) => {
    if (!ids.length) return;
    setBusy(true); setSaveErr(null);
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const r = await fetch("/api/finanzas/reuniones", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids.slice(i, i + 500), kind, value }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
        const marks = j.marks as Record<string, { value: boolean; by: string; at: string }>;
        setRows((prev) => prev && prev.map((x) => {
          const m = marks[x.id];
          if (!m) return x;
          return kind === "com" ? { ...x, com: m.value, comBy: m.by, comAt: m.at } : { ...x, fac: m.value, facBy: m.by, facAt: m.at };
        }));
      }
    } catch (e) { setSaveErr((e as Error).message); } finally { setBusy(false); }
  };

  const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const all = rows ?? [];
  const sdrOf = (r: Row) => r.sdr || "Sin SDR";
  const clients = groupBy(all, (r) => r.cliente);
  const sdrs = groupBy(all, sdrOf);
  const qn = norm(q);
  // Marca y búsqueda (sin cliente ni SDR): lo usan las reuniones que se despliegan en cada fila
  const passes = (r: Row) =>
    (mark === "todas" || (mark === "alguna" && (r.com || r.fac)) || (mark === "com" && r.com) || (mark === "fac" && r.fac) || (mark === "sin_com" && !r.com) || (mark === "sin_fac" && !r.fac)) &&
    (!onlyDone || norm(r.realizado) === "si") &&
    (!qn || norm(`${r.empresa} ${r.contacto} ${r.sdr}`).includes(qn));
  const list = all.filter((r) => (!cl || r.cliente === cl) && (!sd || sdrOf(r) === sd) && passes(r));
  const tot = { total: all.length, realizadas: all.filter((r) => norm(r.realizado) === "si").length, com: all.filter((r) => r.com).length, fac: all.filter((r) => r.fac).length };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2"><IconReceipt size={22} className="text-brand" /> Reuniones a facturar</h1>
        <p className="text-sm text-ink-muted">Reuniones comisionables de los SDR y reuniones por facturar a cada cliente. Vista exclusiva de Colomba, Cote e Ingri.{(can.com || can.fac) ? " Marca aquí una por una o todas las de un cliente o SDR (clic en la fila → «Marcar»)." : " Solo lectura."}</p>
      </div>

      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Mes (fecha de la reunión)
          <select className="input" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Cliente
          <select className="input min-w-[180px]" value={cl} onChange={(e) => setCl(e.target.value)}><option value="">Todos</option>{clients.map(([c]) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">SDR
          <select className="input min-w-[180px]" value={sd} onChange={(e) => setSd(e.target.value)}><option value="">Todos</option>{[...sdrs.map(([c]) => c)].sort((a, b) => a.localeCompare(b)).map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Marca
          <select className="input" value={mark} onChange={(e) => { setMark(e.target.value as Mark); setMarkTouched(true); }}>
            <option value="alguna">Comisionables o por facturar</option>
            <option value="com">Solo comisionables (SDR)</option>
            <option value="fac">Solo por facturar (cliente)</option>
            <option value="sin_com">Sin marcar comisionable</option>
            <option value="sin_fac">Sin marcar por facturar</option>
            <option value="todas">Todas las reuniones</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted pb-2"><input type="checkbox" checked={onlyDone} onChange={(e) => setOnlyDone(e.target.checked)} /> Solo realizadas</label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Buscar
          <input className="input min-w-[200px]" placeholder="Empresa, contacto o SDR" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {err && <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg">{err}</div>}
      {saveErr && <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg">No se pudo guardar: {saveErr}</div>}
      {busy && <div className="text-sm text-ink-muted inline-flex items-center gap-1.5"><IconLoader2 size={14} className="animate-spin" /> Guardando…</div>}
      {!rows && !err && <div className="flex items-center gap-2 text-ink-muted text-sm py-8 justify-center"><IconLoader2 size={16} className="animate-spin" /> Cargando reuniones…</div>}

      {rows && (
        <Edit.Provider value={{ canCom: can.com, canFac: can.fac, busy, setMarks }}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {([["Reuniones del mes", tot.total], ["Realizadas", tot.realizadas], ["Comisionables (SDR)", tot.com], ["Por facturar (clientes)", tot.fac]] as [string, number][]).map(([l, v]) => (
              <div key={l} className="card"><div className="text-xs text-ink-muted">{l}</div><div className="text-2xl font-semibold tabular-nums">{v.toLocaleString("es-CL")}</div></div>
            ))}
          </div>

          <GroupTable title={`Por cliente · ${label(month)}`} col="Cliente" groups={clients} tot={tot} rows={all} keyOf={(r) => r.cliente} passes={passes} other={sdrOf} otherLabel="SDR" />
          <GroupTable title={`Por SDR · ${label(month)}`} col="SDR" groups={sdrs} tot={tot} rows={all} keyOf={sdrOf} passes={passes} other={(r) => r.cliente} otherLabel="Cliente" />

          <section className="card p-0 overflow-hidden">
            <h2 className="text-base font-semibold px-4 pt-4 pb-2">Detalle{cl ? ` · ${cl}` : ""}{sd ? ` · ${sd}` : ""} ({list.length.toLocaleString("es-CL")})</h2>
            <div className="overflow-auto max-h-[600px]">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0"><tr><Th>Fecha</Th><Th>Cliente</Th><Th>Empresa</Th><Th>Contacto</Th><Th>SDR</Th><Th>Realizado</Th><Th>Oportunidad</Th><Th>Comisionable (SDR)</Th><Th>Por facturar (cliente)</Th></tr></thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDay(r.fecha)}{r.hora ? ` · ${r.hora}` : ""}</td>
                      <td className="px-3 py-2">{r.cliente}</td>
                      <td className="px-3 py-2 font-medium">{r.empresa || "—"}</td>
                      <td className="px-3 py-2">{r.contacto || "—"}{r.cargo && <div className="text-xs text-ink-muted">{r.cargo}</div>}</td>
                      <td className="px-3 py-2">{r.sdr || "—"}</td>
                      <td className="px-3 py-2">{r.realizado || "—"}</td>
                      <td className="px-3 py-2">{r.oportunidad || "—"}</td>
                      <td className="px-3 py-2"><MarkCell r={r} kind="com" detail /></td>
                      <td className="px-3 py-2"><MarkCell r={r} kind="fac" detail /></td>
                    </tr>
                  ))}
                  {!list.length && <tr><td colSpan={9} className="px-3 py-4 text-ink-muted">Sin reuniones con estos filtros.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <p className="text-xs text-ink-muted">«Comisionable» = marca del Dashboard SDR (pestaña Comisionables) para las reuniones que comisionan los SDR. «Por facturar» = marca de Pulso ABM → Detalle de reuniones para facturar al cliente. Son las mismas marcas: marcar aquí es igual que marcar allá (quién y cuándo queda registrado). No cambia la planilla de reuniones. Reuniones de la planilla por fecha de la reunión.</p>
        </Edit.Provider>
      )}
    </div>
  );
}
