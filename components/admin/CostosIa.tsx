"use client";

import { useEffect, useState } from "react";
import { IconLoader2, IconAlertCircle } from "@tabler/icons-react";
import type { CostReport, GroupRow, GrupoRow, ProcesoRow } from "@/lib/aiCostReport";

// Costos de IA por área, proceso, dueño y cliente (dic-2026). Datos de
// /api/admin/ai-usage/costos: últimos 30 días o mes en curso (hora de Chile).

type Resp = CostReport & {
  periodo: "30d" | "mes";
  hasNewColumns: boolean;
  peitho?: { ok: boolean; error: string | null; calls: number; cost: number };
  error?: string;
};
type Tab = "area" | "grupo" | "proceso" | "dueno" | "cliente" | "llave";

const TABS: { id: Tab; label: string }[] = [
  { id: "area", label: "Por área" },
  { id: "grupo", label: "Costo por unidad" },
  { id: "proceso", label: "Por proceso" },
  { id: "dueno", label: "Por dueño" },
  { id: "cliente", label: "Por cliente" },
  { id: "llave", label: "Por llave" },
];

const usd = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(4));
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
const th = "text-[11px] font-semibold uppercase tracking-wide text-ink-muted py-2.5";
const td = "py-2.5";

function Table({ head, children }: { head: { label: string; right?: boolean }[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[#E5E2F0]">
            {head.map((h, i) => (
              <th key={h.label} className={`${th} ${h.right ? "text-right" : "text-left"} ${i === 0 ? "px-5" : "px-3"}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const Row = ({ cells }: { cells: { v: React.ReactNode; right?: boolean; strong?: boolean }[] }) => (
  <tr className="border-b border-[#F0EEF8] last:border-0">
    {cells.map((c, i) => (
      <td key={i} className={`${td} ${i === 0 ? "px-5" : "px-3"} ${c.right ? "text-right" : ""} ${c.strong ? "font-semibold text-[#251762]" : "text-ink-muted"}`}>{c.v}</td>
    ))}
  </tr>
);

function Simple({ rows, first }: { rows: GroupRow[]; first: string }) {
  return (
    <Table head={[{ label: first }, { label: "Llamadas", right: true }, { label: "Costo / llamada", right: true }, { label: "Costo USD", right: true }, { label: "% del total", right: true }]}>
      {rows.map((r) => (
        <Row key={r.key} cells={[
          { v: <span className="text-ink font-medium">{r.label}</span> },
          { v: r.calls.toLocaleString("es-CL"), right: true },
          { v: `$${usd(r.cost / Math.max(r.calls, 1))}`, right: true },
          { v: `$${usd(r.cost)}`, right: true, strong: true },
          { v: pct(r.share), right: true },
        ]} />
      ))}
    </Table>
  );
}

function Grupos({ rows }: { rows: GrupoRow[] }) {
  return (
    <Table head={[{ label: "Proceso" }, { label: "Área" }, { label: "Dueño" }, { label: "Costo USD", right: true }, { label: "Unidades", right: true }, { label: "Costo / unidad", right: true }]}>
      {rows.map((r) => (
        <Row key={r.key} cells={[
          { v: <span><span className="text-[11px] text-ink-muted mr-1.5">{r.key}</span><span className="text-ink font-medium">{r.label}</span></span> },
          { v: r.area },
          { v: r.dueno },
          { v: `$${usd(r.cost)}`, right: true, strong: true },
          { v: r.unidad ? `${r.units.toLocaleString("es-CL")} ${r.unidad}${r.units === 1 ? "" : "s"}` : "—", right: true },
          { v: r.costPerUnit != null ? `$${usd(r.costPerUnit)} / ${r.unidad}` : "—", right: true },
        ]} />
      ))}
    </Table>
  );
}

function Procesos({ rows }: { rows: ProcesoRow[] }) {
  return (
    <Table head={[{ label: "Proceso" }, { label: "Grupo" }, { label: "Área" }, { label: "Dueño" }, { label: "Llamadas", right: true }, { label: "Lectura de caché", right: true }, { label: "Costo USD", right: true }, { label: "%", right: true }]}>
      {rows.map((r) => {
        const cacheShare = r.input + r.cacheRead > 0 ? r.cacheRead / (r.input + r.cacheRead) : 0;
        return (
          <Row key={r.key} cells={[
            { v: <span className="text-ink font-medium" title={r.key}>{r.label}</span> },
            { v: r.grupo },
            { v: r.area },
            { v: r.dueno },
            { v: r.calls.toLocaleString("es-CL"), right: true },
            { v: r.cacheRead ? pct(cacheShare) : "—", right: true },
            { v: `$${usd(r.cost)}`, right: true, strong: true },
            { v: pct(r.share), right: true },
          ]} />
        );
      })}
    </Table>
  );
}

export default function CostosIa() {
  const [periodo, setPeriodo] = useState<"30d" | "mes">("30d");
  const [tab, setTab] = useState<Tab>("area");
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    fetch(`/api/admin/ai-usage/costos?periodo=${periodo}`)
      .then(async (r) => {
        const d = (await r.json()) as Resp;
        if (!r.ok || d.error) throw new Error(d.error ?? `Error ${r.status}`);
        if (alive) setData(d);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [periodo]);

  return (
    <div className="card overflow-hidden">
      <div className="px-5 py-3 border-b border-[#E5E2F0] flex items-center gap-3 flex-wrap">
        <div>
          <p className="font-semibold text-sm text-ink">Costos por área, proceso, dueño y cliente</p>
          <p className="text-xs text-ink-muted">
            {periodo === "mes" ? "Mes en curso (hora de Chile)" : "Últimos 30 días"}
            {data && <> · <b className="text-[#251762]">${usd(data.total.cost)}</b> en {data.total.calls.toLocaleString("es-CL")} llamadas</>}
          </p>
        </div>
        <div className="ml-auto flex gap-1.5">
          {(["30d", "mes"] as const).map((p) => (
            <button key={p} onClick={() => setPeriodo(p)}
              className={`text-xs px-3 py-1.5 rounded-md border ${periodo === p ? "bg-[#251762] text-white border-[#251762]" : "border-[#E5E2F0] text-ink-muted hover:bg-[#F7F6FB]"}`}>
              {p === "30d" ? "Últimos 30 días" : "Mes en curso"}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5 pt-3 flex gap-1.5 flex-wrap">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`text-xs px-3 py-1.5 rounded-full ${tab === t.id ? "bg-[rgba(98,224,216,0.15)] text-[#251762] font-semibold" : "text-ink-muted hover:bg-[#F7F6FB]"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {loading && !data && (
        <div className="flex items-center gap-2 text-ink-muted py-10 justify-center text-sm">
          <IconLoader2 size={18} className="animate-spin" style={{ color: "#62E0D8" }} /> Calculando…
        </div>
      )}
      {error && (
        <div className="m-5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2 flex items-center gap-2">
          <IconAlertCircle size={15} /> {error}
        </div>
      )}

      {data && (
        <div className={`pt-2 ${loading ? "opacity-60" : ""}`}>
          {tab === "area" && <Simple rows={data.byArea} first="Área" />}
          {tab === "grupo" && <Grupos rows={data.byGrupo} />}
          {tab === "proceso" && <Procesos rows={data.byProceso} />}
          {tab === "dueno" && <Simple rows={data.byDueno} first="Dueño" />}
          {tab === "cliente" && <Simple rows={data.byCliente} first="Cliente" />}
          {tab === "llave" && <Simple rows={data.byKey} first="Llave (nombre en la consola)" />}
          <div className="px-5 py-3 text-[11px] text-ink-muted space-y-0.5 border-t border-[#F0EEF8]">
            {data.sinCliente > 0 && <p>Sin cliente identificado: ${usd(data.sinCliente)} ({pct(data.sinCliente / Math.max(data.total.cost, 1e-9))}).</p>}
            {data.sinClasificar > 0 && <p>Sin clasificar (function_name fuera del registro de procesos): ${usd(data.sinClasificar)}.</p>}
            {data.peitho?.ok && <p>Incluye Peitho (backend en Railway, su propia base): ${usd(data.peitho.cost)} en {data.peitho.calls.toLocaleString("es-CL")} llamadas, registradas desde el registro por proceso de Peitho (dic-2026).</p>}
            {data.peitho && !data.peitho.ok && <p className="text-amber-700">No se pudo leer el costo de Peitho ({data.peitho.error}): el total no lo incluye.</p>}
            {!data.hasNewColumns && <p>Falta correr la migración supabase/20261201_ai_usage_log_procesos_migration.sql: todo se clasifica por function_name y no se ve la llave ni la caché.</p>}
            <p>Las llamadas anteriores al registro por proceso se clasifican por function_name, con el costo calculado con los precios de ese momento (Haiku 4.5 estaba un 20% bajo). Costo por unidad = costo del grupo ÷ unidades procesadas (P01 incluye revisión y ruteo).</p>
          </div>
        </div>
      )}
    </div>
  );
}
