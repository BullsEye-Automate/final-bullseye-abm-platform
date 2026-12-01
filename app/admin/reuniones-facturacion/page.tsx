"use client";

import { useEffect, useMemo, useState } from "react";
import { IconLoader2, IconReceipt } from "@tabler/icons-react";

// Sistema → Reuniones a facturar (dic-2026, pedido de BullsEye): solo para
// Colomba y Cote (lib/finanzas/access.ts). Solo lectura: las marcas se hacen
// en el Dashboard SDR (Comisionables) y en Pulso ABM → Detalle de reuniones
// (Por facturar).
type Row = {
  id: string; cliente: string; fecha: string; hora: string; empresa: string; contacto: string; cargo: string;
  sdr: string; realizado: string; oportunidad: string; origen: string;
  com: boolean; comBy: string | null; comAt: string | null;
  fac: boolean; facBy: string | null; facAt: string | null;
};
type Mark = "todas" | "alguna" | "com" | "fac";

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
  const [mark, setMark] = useState<Mark>("alguna");
  const [q, setQ] = useState("");

  useEffect(() => {
    setRows(null); setErr(null);
    fetch(`/api/finanzas/reuniones?month=${month}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setRows(j.rows);
    }).catch((e) => setErr((e as Error).message));
  }, [month]);

  const label = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const all = rows ?? [];
  const byClient = new Map<string, { total: number; realizadas: number; com: number; fac: number }>();
  for (const r of all) {
    const x = byClient.get(r.cliente) ?? { total: 0, realizadas: 0, com: 0, fac: 0 };
    x.total++; if (norm(r.realizado) === "si") x.realizadas++; if (r.com) x.com++; if (r.fac) x.fac++;
    byClient.set(r.cliente, x);
  }
  const clients = [...byClient.entries()].sort((a, b) => (b[1].fac + b[1].com) - (a[1].fac + a[1].com) || a[0].localeCompare(b[0]));
  const qn = norm(q);
  const list = all.filter((r) =>
    (!cl || r.cliente === cl) &&
    (mark === "todas" || (mark === "alguna" && (r.com || r.fac)) || (mark === "com" && r.com) || (mark === "fac" && r.fac)) &&
    (!qn || norm(`${r.empresa} ${r.contacto} ${r.sdr}`).includes(qn)));
  const tot = { total: all.length, realizadas: all.filter((r) => norm(r.realizado) === "si").length, com: all.filter((r) => r.com).length, fac: all.filter((r) => r.fac).length };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2"><IconReceipt size={22} className="text-brand" /> Reuniones a facturar</h1>
        <p className="text-sm text-ink-muted">Reuniones comisionables de los SDR y reuniones por facturar a cada cliente. Solo lectura; vista exclusiva de Colomba, Cote e Ingri.</p>
      </div>

      <div className="flex items-end gap-2 flex-wrap">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Mes (fecha de la reunión)
          <select className="input" value={month} onChange={(e) => setMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Cliente
          <select className="input min-w-[180px]" value={cl} onChange={(e) => setCl(e.target.value)}><option value="">Todos</option>{clients.map(([c]) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Marca
          <select className="input" value={mark} onChange={(e) => setMark(e.target.value as Mark)}>
            <option value="alguna">Comisionables o por facturar</option>
            <option value="com">Solo comisionables (SDR)</option>
            <option value="fac">Solo por facturar (cliente)</option>
            <option value="todas">Todas las reuniones</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Buscar
          <input className="input min-w-[200px]" placeholder="Empresa, contacto o SDR" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {err && <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg">{err}</div>}
      {!rows && !err && <div className="flex items-center gap-2 text-ink-muted text-sm py-8 justify-center"><IconLoader2 size={16} className="animate-spin" /> Cargando reuniones…</div>}

      {rows && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {([["Reuniones del mes", tot.total], ["Realizadas", tot.realizadas], ["Comisionables (SDR)", tot.com], ["Por facturar (clientes)", tot.fac]] as [string, number][]).map(([l, v]) => (
              <div key={l} className="card"><div className="text-xs text-ink-muted">{l}</div><div className="text-2xl font-semibold tabular-nums">{v.toLocaleString("es-CL")}</div></div>
            ))}
          </div>

          <section className="card p-0 overflow-hidden">
            <h2 className="text-base font-semibold px-4 pt-4 pb-2">Por cliente · {label(month)}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD]"><tr><Th>Cliente</Th><Th n>Reuniones</Th><Th n>Realizadas</Th><Th n>Comisionables (SDR)</Th><Th n>Por facturar (cliente)</Th></tr></thead>
                <tbody>
                  {clients.map(([c, x]) => (
                    <tr key={c} className={`border-t hover:bg-black/[0.02] cursor-pointer ${cl === c ? "bg-brand/5" : ""}`} onClick={() => setCl(cl === c ? "" : c)}>
                      <td className="px-3 py-2 font-medium">{c}</td><Td n>{x.total}</Td><Td n>{x.realizadas}</Td><Td n b>{x.com}</Td><Td n b>{x.fac}</Td>
                    </tr>
                  ))}
                  {!clients.length && <tr><td colSpan={5} className="px-3 py-4 text-ink-muted">Sin reuniones en el mes.</td></tr>}
                  {clients.length > 1 && (
                    <tr className="border-t bg-[#FAF9FD] font-semibold"><td className="px-3 py-2">Total</td><Td n>{tot.total}</Td><Td n>{tot.realizadas}</Td><Td n>{tot.com}</Td><Td n>{tot.fac}</Td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card p-0 overflow-hidden">
            <h2 className="text-base font-semibold px-4 pt-4 pb-2">Detalle{cl ? ` · ${cl}` : ""} ({list.length.toLocaleString("es-CL")})</h2>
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
                      <td className="px-3 py-2"><Badge on={r.com} by={r.comBy} at={r.comAt} />{r.com && r.comBy && <div className="text-xs text-ink-muted">{r.comBy} · {atCL(r.comAt)}</div>}</td>
                      <td className="px-3 py-2"><Badge on={r.fac} by={r.facBy} at={r.facAt} />{r.fac && r.facBy && <div className="text-xs text-ink-muted">{r.facBy} · {atCL(r.facAt)}</div>}</td>
                    </tr>
                  ))}
                  {!list.length && <tr><td colSpan={9} className="px-3 py-4 text-ink-muted">Sin reuniones con estos filtros.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <p className="text-xs text-ink-muted">«Comisionable» = marca del Dashboard SDR (pestaña Comisionables) para las reuniones que comisionan los SDR. «Por facturar» = marca de Pulso ABM → Detalle de reuniones para facturar al cliente. Esta vista solo las muestra; no cambia la planilla ni las marcas. Reuniones de la planilla por fecha de la reunión.</p>
        </>
      )}
    </div>
  );
}
