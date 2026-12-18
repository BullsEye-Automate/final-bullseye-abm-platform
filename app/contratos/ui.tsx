"use client";

// Contratos (BETA): piezas de pantalla compartidas por el Panel, el Listado,
// el Detalle y el formulario.
import Link from "next/link";
import { SEMAFORO_LABEL, tonoDias, type Semaforo } from "@/lib/contratos/compute";
import type { Contrato } from "@/lib/contratos/schema";

export type ContratoApi = Contrato;
export const SIN_DATO = "Sin dato";

export function BetaBadge() {
  return <span className="ml-2 align-middle inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide bg-[#9B4FC0]/15 text-[#7B3BA3]">Beta</span>;
}

export function Header({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b-2 [border-image:linear-gradient(90deg,#62E0D8,#9B4FC0,#E0457B)_1]">
      <div>
        <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[#7B3BA3]">BullsEye · Contratos</div>
        <h1 className="text-xl font-semibold text-[#140F3D]">{title}<BetaBadge /></h1>
        {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Tabs({ active }: { active: "panel" | "listado" }) {
  const cls = (on: boolean) => `px-3 py-1.5 rounded-lg text-sm ${on ? "bg-brand text-white" : "border hover:bg-black/5"}`;
  return (
    <div className="flex gap-2">
      <Link href="/contratos" className={cls(active === "panel")}>Panel</Link>
      <Link href="/contratos?vista=listado" className={cls(active === "listado")}>Listado</Link>
    </div>
  );
}

const ESTADO_TONE: Record<string, string> = {
  "Activo": "bg-success-bg text-success-fg",
  "Por renovar": "bg-warning-bg text-warning-fg",
  "En negociación": "bg-info-bg text-info-fg",
  "Pausado": "bg-black/5 text-ink-muted",
  "Terminado": "bg-black/5 text-ink-subtle",
};
export function Pill({ v }: { v: unknown }) {
  const s = typeof v === "string" && v ? v : null;
  if (!s) return <span className="text-ink-subtle">{SIN_DATO}</span>;
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${ESTADO_TONE[s] ?? "bg-brand-tint text-brand"}`}>{s}</span>;
}

export function SemaforoTag({ s }: { s: Semaforo }) {
  if (!s) return <span className="text-ink-subtle">—</span>;
  const tone = s === "ROJO" ? "bg-[#E0457B]/15 text-[#B5265A]" : s === "AMARILLO" ? "bg-warning-bg text-warning-fg" : s === "VERDE" ? "bg-success-bg text-success-fg" : "bg-black/5 text-ink-muted";
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs whitespace-nowrap ${tone}`}>{SEMAFORO_LABEL[s]}</span>;
}

export function Dias({ d }: { d: number | null }) {
  if (d == null) return <span className="text-ink-subtle">{SIN_DATO}</span>;
  const t = tonoDias(d);
  return <span className={`tabular-nums ${t === "rojo" ? "text-[#B5265A] font-semibold" : t === "amarillo" ? "text-warning-fg font-semibold" : ""}`}>{d.toLocaleString("es-CL")}</span>;
}

export function Txt({ v }: { v: unknown }) {
  if (v == null || v === "") return <span className="text-ink-subtle">{SIN_DATO}</span>;
  return <>{String(v)}</>;
}

export function money(v: unknown, moneda: unknown): React.ReactNode {
  if (typeof v !== "number") return <span className="text-ink-subtle">{SIN_DATO}</span>;
  const m = typeof moneda === "string" && moneda ? moneda : null;
  const n = v.toLocaleString("es-CL", { maximumFractionDigits: m === "CLP" ? 0 : 2 });
  return m ? `${n} ${m}` : <>{n} <span className="text-ink-subtle">(sin moneda)</span></>;
}

export function Bars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <p className="text-sm text-ink-muted">Sin datos.</p>;
  return (
    <div className="space-y-2">
      {rows.map(([l, v]) => (
        <div key={l} className="grid grid-cols-[130px_1fr_32px] items-center gap-2 text-sm" title={`${l}: ${v} contratos`}>
          <span className="truncate">{l}</span>
          <span className="h-3 rounded-full bg-brand-tint overflow-hidden"><span className="block h-full rounded-full bg-gradient-to-r from-[#62E0D8] to-[#9B4FC0]" style={{ width: `${(v / max) * 100}%` }} /></span>
          <span className="text-right tabular-nums font-medium">{v}</span>
        </div>
      ))}
    </div>
  );
}

export const atCL = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";
