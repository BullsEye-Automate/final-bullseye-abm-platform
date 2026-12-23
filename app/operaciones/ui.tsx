"use client";

import { useMemo, useState } from "react";
import { periodOf, quarterOf, type ClientEstado, type PeriodKind, type Recomendacion, type RecTabla } from "@/lib/operaciones/compute";

// Piezas compartidas del Tablero de Operaciones y de «Mis números» (vista por SDR).
export const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const MSHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const nf0 = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });
export const nf1 = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const n0 = (x: number | null | undefined) => (x === null || x === undefined ? "—" : nf0.format(x));
export const n1 = (x: number | null | undefined) => (x === null || x === undefined ? "—" : nf1.format(x));
export const pc = (x: number | null | undefined) => (x === null || x === undefined ? "—" : `${nf0.format(Math.round(x * 100))}%`);
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
export const monthShort = (m: string) => `${MSHORT[Number(m.slice(5, 7)) - 1]}`;
export const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} de ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
export const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const hhmm = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

// Series del gráfico de líneas (paleta categórica validada, orden fijo)
export const C1 = "#257de0", C2 = "#f47230", C3 = "#00b894", BAR = "#3D2878", INK = "#1A1733";

export type Tone = "good" | "warn" | "bad" | "neutral";
export const TONE: Record<Tone, string> = {
  good: "border-l-[#0F6E56]", warn: "border-l-[#C88A1A]", bad: "border-l-[#993C1D]", neutral: "border-l-[#9794AC]",
};
export const TONE_TXT: Record<Tone, string> = { good: "text-success-fg", warn: "text-warning-fg", bad: "text-danger-fg", neutral: "text-ink-muted" };

export function Kpi({ title, value, sub, tone, delta }: { title: string; value: string; sub?: React.ReactNode; tone: Tone; delta?: { text: string; tone: Tone } }) {
  return (
    <div className={`bg-white rounded-card border border-black/5 border-l-4 ${TONE[tone]} p-4 flex flex-col gap-1`}>
      <div className="text-xs text-ink-muted">{title}</div>
      <div className="text-2xl font-semibold text-ink tabular-nums">{value}</div>
      {sub && <div className="text-xs text-ink-muted">{sub}</div>}
      {delta && <div className={`text-xs font-medium ${TONE_TXT[delta.tone]}`}>{delta.text}</div>}
    </div>
  );
}

export function Section({ title, children, error, right }: { title: string; children: React.ReactNode; error?: string | null; right?: React.ReactNode }) {
  return (
    <section className="bg-white rounded-card border border-black/5 p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {right}
      </div>
      {error ? <div className="text-sm rounded-lg bg-danger-bg text-danger-fg px-3 py-2">No se pudo leer la fuente: {error}</div> : children}
    </section>
  );
}

export const ESTADO_CLS: Record<ClientEstado, string> = {
  "En riesgo": "bg-danger-bg text-danger-fg", "Atención": "bg-warning-bg text-warning-fg",
  "En meta": "bg-success-bg text-success-fg", "Sin meta": "bg-black/5 text-ink-muted",
};
export const ESTADO_DOT: Record<ClientEstado, string> = { "En riesgo": "🔴", "Atención": "🟡", "En meta": "🟢", "Sin meta": "⚪" };

export const Th = ({ children, n, title }: { children: React.ReactNode; n?: boolean; title?: string }) => (
  <th title={title} className={`px-2.5 py-2 font-medium text-xs text-ink-muted whitespace-nowrap ${n ? "text-right" : "text-left"}`}>{children}</th>
);
export const Td = ({ children, n, cls = "" }: { children: React.ReactNode; n?: boolean; cls?: string }) => (
  <td className={`px-2.5 py-2 whitespace-nowrap ${n ? "text-right tabular-nums" : ""} ${cls}`}>{children}</td>
);
export const pctTone = (x: number | null, good = 1, warn = 0.8) => (x === null ? "" : x >= good ? "text-success-fg" : x >= warn ? "text-warning-fg" : "text-danger-fg");

export function monthOptions(cur: string): string[] {
  const out: string[] = [];
  for (let m = cur; m >= "2026-01"; ) {
    out.push(m);
    const [y, mo] = m.split("-").map(Number);
    m = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
  }
  return out;
}

// ---------- selector de período: mes, trimestre o año (como en Pulso ABM) ----------
export function periodChoices(cur: string, kind: PeriodKind): { key: string; label: string }[] {
  const curQ = quarterOf(cur), curY = cur.slice(0, 4);
  if (kind === "mes") return monthOptions(cur).map((m) => ({ key: m, label: `${monthLabel(m)}${m === cur ? " (en curso)" : ""}` }));
  if (kind === "trimestre") {
    const out: { key: string; label: string }[] = [];
    for (let y = Number(curY); y >= 2026; y--) for (let q = 4; q >= 1; q--) {
      const key = `${y}-T${q}`;
      if (periodOf(key)!.first > cur) continue;
      const p = periodOf(key)!;
      out.push({ key, label: `T${q} ${y} (${MSHORT[Number(p.first.slice(5, 7)) - 1]}–${MSHORT[Number(p.last.slice(5, 7)) - 1]})${key === curQ ? " (en curso)" : ""}` });
    }
    return out;
  }
  const out: { key: string; label: string }[] = [];
  for (let y = Number(curY); y >= 2026; y--) out.push({ key: String(y), label: `${y}${String(y) === curY ? " (en curso)" : ""}` });
  return out;
}
export function PeriodPicker({ value, cur, onChange }: { value: string; cur: string; onChange: (key: string) => void }) {
  const kind = periodOf(value)?.kind ?? "mes";
  const pick = (k: PeriodKind) => onChange(k === "mes" ? cur : k === "trimestre" ? quarterOf(cur) : cur.slice(0, 4));
  return (
    <div className="flex items-center gap-1.5">
      <div className="inline-flex rounded-lg border bg-white p-0.5 text-sm">
        {([["mes", "Mes"], ["trimestre", "Trimestre"], ["anio", "Año"]] as [PeriodKind, string][]).map(([k, l]) => (
          <button key={k} onClick={() => kind !== k && pick(k)}
            className={`px-2.5 py-1 rounded-md ${kind === k ? "bg-brand text-white" : "text-ink-muted hover:bg-black/5"}`}>{l}</button>
        ))}
      </div>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="border rounded-lg px-3 py-1.5 text-sm bg-white">
        {periodChoices(cur, kind).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
    </div>
  );
}

// ---------- 2b. recomendaciones y alertas ----------
export const NIVEL: Record<Recomendacion["nivel"], { label: string; cls: string; border: string }> = {
  alta: { label: "Urgente", cls: "bg-danger-bg text-danger-fg", border: "border-l-[#993C1D]" },
  media: { label: "Revisar", cls: "bg-warning-bg text-warning-fg", border: "border-l-[#C88A1A]" },
  baja: { label: "Seguir", cls: "bg-canvas text-ink-muted", border: "border-l-[#9794AC]" },
};
// Columna de texto (cliente, SDR, empresa, motivo) = a la izquierda; números y % a la derecha
const isTxtCol = (t: RecTabla, j: number) => j === 0 || t.rows.some((row) => typeof row[j] === "string" && !/^[\d.,%—–\/ -]+$/.test(String(row[j])));
export function RecList({ recs, empty = "Sin alertas: el período va según lo esperado." }: { recs: Recomendacion[]; empty?: string }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const shown = all ? recs : recs.slice(0, 6);
  return (
    <Section title="Recomendaciones y alertas para trabajar"
      right={<span className="text-xs text-ink-muted">Se generan con reglas fijas sobre los números del período elegido</span>}>
      {recs.length === 0 ? (
        <div className="text-sm rounded-lg bg-success-bg text-success-fg px-3 py-2">{empty}</div>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((r, i) => (
            <li key={i} className={`rounded-lg border border-black/5 border-l-4 ${NIVEL[r.nivel].border} px-3 py-2.5`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-[11px] font-semibold rounded px-1.5 py-0.5 ${NIVEL[r.nivel].cls}`}>{NIVEL[r.nivel].label}</span>
                <span className="text-[11px] text-ink-muted uppercase tracking-wide">{r.area}</span>
                <span className="text-sm font-semibold text-ink">{r.titulo}</span>
              </div>
              {r.detalle && <div className="text-sm text-ink-muted mt-1">{r.detalle}</div>}
              <div className="text-sm text-ink mt-1"><span className="font-medium">Qué hacer:</span> {r.accion}</div>
              {r.tabla && r.tabla.rows.length > 0 && (
                <button onClick={() => setOpen((o) => ({ ...o, [i]: !o[i] }))} className="mt-1.5 text-sm text-brand font-medium">
                  {open[i] ? "Ocultar detalle" : `Ver cuáles (${r.tabla.rows.length})`}
                </button>
              )}
              {r.tabla && open[i] && (
                <div className="mt-2 overflow-x-auto max-h-80 overflow-y-auto rounded border border-black/5">
                  <table className="w-full text-sm">
                    <thead className="bg-canvas sticky top-0">
                      <tr>{r.tabla.cols.map((c, j) => <th key={j} className={`px-2 py-1.5 text-xs font-medium text-ink-muted whitespace-nowrap ${isTxtCol(r.tabla!, j) ? "text-left" : "text-right"}`}>{c}</th>)}</tr>
                    </thead>
                    <tbody>
                      {r.tabla.rows.map((row, ri) => (
                        <tr key={ri} className="border-t border-black/5">
                          {row.map((v, j) => (
                            <td key={j} className={`px-2 py-1 tabular-nums ${isTxtCol(r.tabla!, j) ? "text-left" : "text-right"}`}>{typeof v === "number" ? v.toLocaleString("es-CL") : v}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {recs.length > 6 && (
        <button onClick={() => setAll((x) => !x)} className="mt-2 text-sm text-brand font-medium">
          {all ? "Ver menos" : `Ver las ${recs.length} recomendaciones`}
        </button>
      )}
    </Section>
  );
}


// ---------- tablas ordenables (clic en el encabezado) ----------
// 1.er clic: números de mayor a menor y texto de la A a la Z; 2.º clic: al revés;
// 3.er clic: vuelve al orden original. Los vacíos («—») quedan siempre al final.
export type SortVal = number | string | null | undefined;
export type SortState = { key: string; dir: "asc" | "desc" } | null;

export function useSort<T>(rows: T[], getters: Record<string, (r: T) => SortVal>) {
  const [sort, setSort] = useState<SortState>(null);
  const sorted = useMemo(() => {
    if (!sort || !getters[sort.key]) return rows;
    const get = getters[sort.key];
    const sign = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = get(a), vb = get(b);
      const ea = va === null || va === undefined || va === "", eb = vb === null || vb === undefined || vb === "";
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
      if (typeof va === "number" && typeof vb === "number") return (va - vb) * sign;
      return String(va).localeCompare(String(vb), "es", { sensitivity: "base", numeric: true }) * sign;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort]);
  const toggle = (key: string, numeric: boolean) =>
    setSort((s) => {
      const first = numeric ? "desc" : "asc";
      if (!s || s.key !== key) return { key, dir: first };
      if (s.dir === first) return { key, dir: first === "desc" ? "asc" : "desc" };
      return null;
    });
  return { sorted, sort, toggle };
}

export function SortTh({ k, children, n, num, title, s }: {
  k: string; children: React.ReactNode; n?: boolean; num?: boolean; title?: string;
  s: { sort: SortState; toggle: (key: string, numeric: boolean) => void };
}) {
  const active = s.sort?.key === k;
  const arrow = active ? (s.sort!.dir === "desc" ? "↓" : "↑") : "↕";
  const numeric = num ?? !!n;
  const how = numeric ? "mayor a menor / menor a mayor" : "A-Z / Z-A";
  return (
    <th title={`${title ? title + " · " : ""}Clic para ordenar (${how}); tercer clic = orden original`}
      aria-sort={active ? (s.sort!.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`px-2.5 py-2 font-medium text-xs whitespace-nowrap ${n ? "text-right" : "text-left"} ${active ? "text-brand" : "text-ink-muted"}`}>
      <button type="button" onClick={() => s.toggle(k, numeric)} className={`inline-flex items-center gap-1 hover:text-ink ${n ? "flex-row-reverse" : ""}`}>
        <span>{children}</span><span className={`text-[10px] ${active ? "" : "opacity-40"}`}>{arrow}</span>
      </button>
    </th>
  );
}
