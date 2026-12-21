"use client";

// Asignación de cuentas (Dashboard SDR, 30-nov-2026): el KAM ve el universo de
// empresas de cada cliente en vivo de HubSpot y asigna las disponibles a un
// SDR. Ver CLAUDE.md → "Dashboard SDR" y lib/dashboardSdr/kam.ts.
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconAlertTriangle, IconExternalLink, IconLoader2, IconRefresh, IconSearch, IconUserPlus } from "@tabler/icons-react";
import type { KamAccount, KamCompany, KamUniverse } from "@/lib/dashboardSdr/kam";
import AlloHsCallsCard from "./AlloHsCallsCard";

type Universe = KamUniverse & { canAssign: boolean; log: { at: string; by: string; sdr: string; ids: string[] }[] };
type View = "free" | "assigned" | "all";
const nf = new Intl.NumberFormat("es-CL");
const fmtDate = (v: string | null) => {
  if (!v) return "—";
  const d = new Date(/^\d+$/.test(v) ? Number(v) : v.length === 10 ? `${v}T12:00:00Z` : v);
  return Number.isNaN(d.getTime()) ? v : new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", year: "2-digit" }).format(d);
};
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const keyOf = (a: KamAccount) => `${a.id}|${a.sub ?? ""}`;

export default function AsignacionPage() {
  const [accounts, setAccounts] = useState<KamAccount[] | null>(null);
  const [canAssign, setCanAssign] = useState(false);
  const [sel, setSel] = useState("");
  const [data, setData] = useState<Universe | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>("free");
  const [q, setQ] = useState("");
  const [fSt, setFSt] = useState("");
  const [fSdr, setFSdr] = useState("");
  const [fPais, setFPais] = useState("");
  const [fInd, setFInd] = useState("");
  const [sort, setSort] = useState<{ k: keyof KamCompany; dir: 1 | -1 }>({ k: "created", dir: -1 });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sdr, setSdr] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  useEffect(() => {
    fetch("/api/sdr/asignacion").then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setAccounts(j.accounts); setCanAssign(j.canAssign);
      const pre = new URLSearchParams(window.location.search).get("cliente");
      const hit = pre ? (j.accounts as KamAccount[]).find((a) => norm(a.name) === norm(pre)) : null;
      if (hit) setSel(keyOf(hit));
    }).catch((e) => setErr(e.message));
  }, []);

  const account = accounts?.find((a) => keyOf(a) === sel) ?? null;
  const load = useCallback(async () => {
    if (!account) return;
    setLoading(true); setErr(null); setMsg(null); setChecked(new Set());
    try {
      const qs = new URLSearchParams({ client_id: account.id, ...(account.sub ? { sub: account.sub } : {}) });
      const r = await fetch(`/api/sdr/asignacion?${qs}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setData(j);
    } catch (e) { setErr((e as Error).message); setData(null); } finally { setLoading(false); }
  }, [account]);
  useEffect(() => { setData(null); setFSt(""); setFSdr(""); setFPais(""); setFInd(""); setQ(""); setSdr(""); if (account) load(); }, [account, load]);

  const cos = data?.companies ?? [];
  const counts = { all: cos.length, free: cos.filter((c) => c.free).length, assigned: cos.filter((c) => !!c.sdr).length };
  const bySdr = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cos) if (c.sdr) m.set(c.sdr, (m.get(c.sdr) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [cos]);
  const uniq = (f: (c: KamCompany) => string | null) => [...new Set(cos.map(f).filter(Boolean) as string[])].sort();
  const list = useMemo(() => {
    const t = norm(q.trim());
    const rows = cos.filter((c) => (view === "all" || (view === "free" ? c.free : !!c.sdr))
      && (!t || norm(`${c.n} ${c.dom ?? ""}`).includes(t))
      && (!fSt || (c.st ?? "Sin status") === fSt) && (!fSdr || (c.sdr ?? "Sin SDR") === fSdr)
      && (!fPais || c.pais === fPais) && (!fInd || c.ind === fInd));
    return [...rows].sort((a, b) => {
      const x = a[sort.k] ?? "", y = b[sort.k] ?? "";
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [cos, view, q, fSt, fSdr, fPais, fInd, sort]);
  const shown = list.slice(0, 500);
  const allChecked = shown.length > 0 && shown.every((c) => checked.has(c.hs));
  const chosen = cos.filter((c) => checked.has(c.hs));
  const reassign = chosen.filter((c) => c.sdr).length;

  const assign = async () => {
    if (!account || !sdr || !chosen.length) return;
    const label = data?.sdrOptions.find((o) => o.value === sdr)?.label ?? sdr;
    if (reassign && !window.confirm(`${reassign} de las ${chosen.length} empresas ya tienen SDR. ¿Reasignarlas a ${label}?`)) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/sdr/asignacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: account.id, sub: account.sub, ids: chosen.map((c) => c.hs), sdr }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      const ok = new Set(chosen.map((c) => c.hs));
      if (j.updated) setData((d) => d ? { ...d, companies: d.companies.map((c) => ok.has(c.hs) ? { ...c, sdr: label, st: c.st ?? (j.statusSet ? "Asignada" : c.st), free: false } : c) } : d);
      setChecked(new Set());
      setMsg({ ok: !j.errors?.length, t: `${j.updated} empresa${j.updated === 1 ? "" : "s"} asignada${j.updated === 1 ? "" : "s"} a ${label} en HubSpot.${j.statusSet ? ` ${j.statusSet} quedaron en «Asignada».` : ""}${j.list && j.listAdded ? ` Quedaron en la lista «${j.list}».` : ""}${j.errors?.length ? ` Errores: ${j.errors.join(" ")}` : ""}` });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };

  const th = (k: keyof KamCompany, label: string, right = false) => (
    <th className={`px-3 py-2 font-medium cursor-pointer select-none whitespace-nowrap ${right ? "text-right" : "text-left"}`}
      onClick={() => setSort((s) => ({ k, dir: s.k === k ? ((-s.dir) as 1 | -1) : -1 }))}>{label}{sort.k === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</th>
  );
  const portal = account?.portal;

  return (
    <div className="space-y-5 max-w-6xl">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="label">SDR</div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight"><IconUserPlus size={24} className="text-brand" /> Asignación de cuentas</h1>
          <p className="text-sm text-ink-muted mt-1">Universo de empresas de cada cliente leído en vivo de HubSpot. Por defecto, las disponibles para asignar (sin SDR y sin gestión).{!canAssign && accounts ? " Solo los KAM, las prospectoras y las líderes de célula pueden asignar." : ""}</p>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-ink-muted">Cliente
            <select className="input w-auto min-w-[220px]" value={sel} onChange={(e) => setSel(e.target.value)} disabled={!accounts}>
              <option value="">{accounts ? "Elige un cliente…" : "Cargando clientes…"}</option>
              {(accounts ?? []).map((a) => <option key={keyOf(a)} value={keyOf(a)}>{a.name}</option>)}
            </select>
          </label>
          {account && <button onClick={load} disabled={loading} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm border hover:bg-black/5 disabled:opacity-50">{loading ? <IconLoader2 size={15} className="animate-spin" /> : <IconRefresh size={15} />} Releer HubSpot</button>}
        </div>
      </header>

      {err && <div className="flex items-center gap-2 text-danger-fg text-sm p-3 rounded-lg bg-danger-bg"><IconAlertTriangle size={16} /> {err}</div>}
      {!account && accounts && <div className="card text-sm text-ink-muted">Elige un cliente para ver su universo de empresas.</div>}
      {loading && !data && <div className="flex items-center gap-2 text-sm text-ink-muted py-10 justify-center"><IconLoader2 size={16} className="animate-spin" /> Leyendo las empresas del cliente en HubSpot…</div>}
      {account && !account.writable && <div className="text-sm p-3 rounded-lg bg-warning-bg text-warning-fg">{account.reason}</div>}
      {account?.own && <AlloHsCallsCard clientId={account.id} />}

      {data && (
        <>
          {data.warnings.map((w) => <div key={w} className="text-sm p-3 rounded-lg bg-warning-bg text-warning-fg">{w}</div>)}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {([["free", "Disponibles para asignar", counts.free], ["assigned", "Con SDR", counts.assigned], ["all", "Universo del cliente", counts.all]] as [View, string, number][]).map(([v, l, n]) => (
              <button key={v} type="button" onClick={() => { setView(v); setChecked(new Set()); }} className={`card text-left ${view === v ? "ring-2 ring-brand" : ""}`}>
                <div className="text-xs text-ink-muted">{l}</div><div className="text-2xl font-semibold mt-1">{nf.format(n)}</div>
              </button>
            ))}
            <div className="card">
              <div className="text-xs text-ink-muted">Empresas por SDR</div>
              <div className="mt-1 text-sm space-y-0.5 max-h-24 overflow-y-auto">
                {bySdr.length ? bySdr.map(([s, n]) => <button key={s} type="button" onClick={() => { setView("assigned"); setFSdr(s); }} className="flex justify-between w-full hover:text-brand"><span className="truncate">{s}</span><b className="tabular-nums">{n}</b></button>) : <span className="text-ink-muted">Ninguna asignada</span>}
              </div>
            </div>
          </div>

          <section className="card space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <label className="relative flex-1 min-w-[220px]"><IconSearch size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input className="input w-full pl-9" placeholder="Empresa o dominio" value={q} onChange={(e) => setQ(e.target.value)} /></label>
              <select className="input w-auto" value={fSt} onChange={(e) => setFSt(e.target.value)} aria-label="Status"><option value="">Todos los status</option>{uniq((c) => c.st ?? "Sin status").map((s) => <option key={s}>{s}</option>)}</select>
              <select className="input w-auto" value={fSdr} onChange={(e) => setFSdr(e.target.value)} aria-label="SDR"><option value="">Todos los SDR</option>{uniq((c) => c.sdr ?? "Sin SDR").map((s) => <option key={s}>{s}</option>)}</select>
              <select className="input w-auto" value={fPais} onChange={(e) => setFPais(e.target.value)} aria-label="País"><option value="">Todos los países</option>{uniq((c) => c.pais).map((s) => <option key={s}>{s}</option>)}</select>
              <select className="input w-auto max-w-[220px]" value={fInd} onChange={(e) => setFInd(e.target.value)} aria-label="Industria"><option value="">Todas las industrias</option>{uniq((c) => c.ind).map((s) => <option key={s}>{s}</option>)}</select>
            </div>

            {data.canAssign && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[#F7F6FB] p-3">
                <span className="text-sm"><b>{chosen.length}</b> seleccionada{chosen.length === 1 ? "" : "s"}{reassign ? ` (${reassign} ya con SDR)` : ""}</span>
                <select className="input w-auto min-w-[220px]" value={sdr} onChange={(e) => setSdr(e.target.value)} aria-label="SDR a asignar">
                  <option value="">Elige el SDR…</option>
                  {data.sdrOptions.map((o) => <option key={o.value} value={o.value}>{o.label}{o.active ? "" : " (no activo en la Maestra)"}</option>)}
                </select>
                <button type="button" disabled={busy || !sdr || !chosen.length} onClick={assign} className="px-3 py-2 rounded-lg bg-brand text-white text-sm disabled:opacity-50 flex items-center gap-1.5">
                  {busy && <IconLoader2 size={14} className="animate-spin" />} Asignar en HubSpot
                </button>
                {msg && <span className={`text-sm ${msg.ok ? "text-success-fg" : "text-danger-fg"}`}>{msg.t}</span>}
              </div>
            )}

            <div className="text-xs text-ink-muted">{nf.format(list.length)} empresa{list.length === 1 ? "" : "s"}{list.length > shown.length ? ` · se muestran las primeras ${shown.length} (usa los filtros)` : ""}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted border-b"><tr>
                  {data.canAssign && <th className="px-3 py-2"><input type="checkbox" checked={allChecked} aria-label="Seleccionar todas" onChange={() => setChecked((s) => { const n = new Set(s); if (allChecked) shown.forEach((c) => n.delete(c.hs)); else shown.forEach((c) => n.add(c.hs)); return n; })} /></th>}
                  {th("n", "Empresa")}{th("st", "Status")}{th("sdr", "SDR")}{th("pais", "País")}{th("ind", "Industria")}{th("nct", "Contactos", true)}{th("asg", "Asignada el")}{th("last", "Última actividad")}{th("created", "Creada")}
                </tr></thead>
                <tbody>
                  {shown.map((c) => (
                    <tr key={c.hs} className="border-t">
                      {data.canAssign && <td className="px-3 py-2"><input type="checkbox" checked={checked.has(c.hs)} aria-label={`Seleccionar ${c.n}`} onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(c.hs)) n.delete(c.hs); else n.add(c.hs); return n; })} /></td>}
                      <td className="px-3 py-2">
                        {portal ? <a href={`https://app.hubspot.com/contacts/${portal}/record/0-2/${c.hs}`} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline inline-flex items-center gap-1">{c.n}<IconExternalLink size={12} className="opacity-60" /></a> : c.n}
                        {c.dom && <div className="text-xs text-ink-muted">{c.dom}</div>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{c.st ?? <span className="text-ink-muted">Sin status</span>}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{c.sdr ?? <span className="text-success-fg">Disponible</span>}</td>
                      <td className="px-3 py-2">{c.pais ?? "—"}</td>
                      <td className="px-3 py-2">{c.ind ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.nct}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDate(c.asg)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDate(c.last)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{fmtDate(c.created)}</td>
                    </tr>
                  ))}
                  {!shown.length && <tr><td colSpan={10} className="px-3 py-6 text-center text-ink-muted">{view === "free" ? "No hay empresas disponibles para asignar en este cliente." : "Sin empresas con estos filtros."}</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {!!data.log.length && (
            <details className="card">
              <summary className="cursor-pointer text-sm font-semibold">Últimas asignaciones ({data.log.length})</summary>
              <ul className="mt-2 text-sm divide-y">
                {data.log.map((l, i) => <li key={i} className="py-1.5">{fmtDate(l.at)} · <b>{l.ids.length}</b> empresa{l.ids.length === 1 ? "" : "s"} → {l.sdr} <span className="text-ink-muted">· {l.by}</span></li>)}
              </ul>
            </details>
          )}
          <p className="text-xs text-ink-muted">Leído de HubSpot {fmtDate(data.at)}. Asignar escribe «{data.sdrLabel ?? "SDR - <cliente>"}»; si la empresa no tenía status queda en «Asignada» y se completa la fecha de asignación. La empresa aparece al instante en «Mis listas» del SDR.</p>
        </>
      )}
    </div>
  );
}
