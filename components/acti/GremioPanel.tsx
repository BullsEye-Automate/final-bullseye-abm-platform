"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import EquipoEventos from "@/components/acti/EquipoEventos";
import { PAYMENT_LABEL, type PaymentStatus } from "@/lib/acti/payments";

// ACTI · vista del Administrador ACTI: resumen del mes, socios (avance contra
// la garantía), revenue share mes a mes y eventos. Sin datos de prospectos.

type Row = {
  clientId: string; name: string; plan: string; planName: string; status: string; joinedAt: string;
  guaranteed: number; done: number; scheduled: number; noShows: number; progressPct: number | null;
  onTrack: "al_dia" | "en_riesgo" | "atrasado" | null; expectedToDate: number; requested: number; companyQuota: number;
  avgRating: number | null; opportunities: number; totalUf: number; revenueShareUf: number;
  billClosed?: boolean; paymentStatus?: PaymentStatus | null; paidAt?: string | null; revenueShareReleased?: boolean;
};
type Overview = {
  month: string; socios: number; byPlan: { plan: string; socios: number }[];
  totals: { guaranteed: number; done: number; scheduled: number; noShows: number; requested: number; opportunities: number; revenueShareUf: number; revenueShareReleasedUf?: number; revenueSharePendingUf?: number };
  rows: Row[];
  events: { id: string; title: string; starts_at: string; modality: string; has_matchmaking: boolean; status: string; attendees: number; meetingsConfirmed: number }[];
};
type Series = { month: string; closed: boolean; socios: number; baseUf: number; revenueShareUf: number; revenueShareClp: number | null; releasedUf?: number; pendingUf?: number; paidInvoices?: number }[];

export const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const s = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
export const ufFmt = (n: number) => `${n.toLocaleString("es-CL", { maximumFractionDigits: 2 })} UF`;
const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);
export const PACE: Record<string, { label: string; cls: string }> = {
  al_dia: { label: "Al día", cls: "ok" },
  en_riesgo: { label: "En riesgo", cls: "warn" },
  atrasado: { label: "Atrasado", cls: "bad" },
};
export const PAY_CLS: Record<PaymentStatus, string> = { pendiente: "", pagada: "ok", atrasada: "bad" };

// Estado de pago y si el 10% de ACTI ya se liberó (solo con la factura pagada)
export function PayCell({ closed, status, paidAt, charge }: { closed?: boolean; status?: PaymentStatus | null; paidAt?: string | null; charge: boolean }) {
  if (!charge) return <span className="acti-muted">Sin cobro</span>;
  if (!closed) return <span className="acti-muted" title="El mes se cierra entre el día 1 y 5 del mes siguiente">Mes sin cerrar</span>;
  const st = status ?? "pendiente";
  return <span className={`acti-tag ${PAY_CLS[st]}`}>{PAYMENT_LABEL[st]}{st === "pagada" && paidAt ? ` · ${paidAt}` : ""}</span>;
}

export function ShareCell({ uf, released, closed }: { uf: number; released?: boolean; closed?: boolean }) {
  if (!uf) return <span className="acti-muted">—</span>;
  return (
    <span>
      {ufFmt(uf)}{" "}
      <span className={`acti-tag ${released ? "ok" : "warn"}`} title={released ? "El socio pagó la factura" : closed ? "Se libera cuando el socio pague la factura" : "Se libera cuando el mes se cierre y el socio pague"}>
        {released ? "Liberado" : "Por liberar"}
      </span>
    </span>
  );
}

const STATUS: Record<string, string> = { activo: "Activo", en_prueba: "En prueba", pausado: "Pausado", baja: "Baja" };

function lastMonths(n: number) {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < n; i++) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(x.toISOString().slice(0, 7));
  }
  return out;
}

export default function GremioPanel() {
  const [tab, setTab] = useState<"resumen" | "socios" | "revenue" | "eventos">("resumen");
  const [month, setMonth] = useState(lastMonths(1)[0]);
  const [data, setData] = useState<{ overview: Overview; series: Series } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setErr(null);
    fetch(`/api/acti-gremio/resumen?month=${month}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setData(j)))
      .catch(() => setErr("No se pudo cargar"));
  }, [month]);

  return (
    <div className="acti-stack" style={{ gap: 18 }}>
      <div className="acti-between" style={{ flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>Red de Negocios ACTI</h1>
          <p className="acti-lead" style={{ margin: "4px 0 0" }}>Lo gestionado con los socios ACTI. Sin datos personales de los prospectos.</p>
        </div>
        <label className="acti-field" style={{ minWidth: 180 }}>
          <span className="acti-field-label">Mes</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {lastMonths(12).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
          </select>
        </label>
      </div>

      <div className="acti-tabs" role="tablist">
        {(["resumen", "socios", "revenue", "eventos"] as const).map((t) => (
          <button key={t} className="acti-tab" data-on={tab === t || undefined} onClick={() => setTab(t)}>
            {t === "resumen" ? "Resumen" : t === "socios" ? "Socios" : t === "revenue" ? "Revenue share" : "Eventos"}
          </button>
        ))}
      </div>

      {tab === "eventos" ? (
        <EquipoEventos />
      ) : err ? (
        <div className="acti-banner warn">{err}</div>
      ) : !data ? (
        <div className="acti-card acti-empty">Cargando…</div>
      ) : tab === "resumen" ? (
        <Resumen o={data.overview} series={data.series} />
      ) : tab === "socios" ? (
        <SociosTable rows={data.overview.rows} month={month} />
      ) : (
        <Revenue series={data.series} />
      )}
    </div>
  );
}

function Resumen({ o, series }: { o: Overview; series: Series }) {
  const rs = series.find((s) => s.month === o.month);
  const t = o.totals;
  return (
    <div className="acti-stack" style={{ gap: 16 }}>
      <div className="acti-grid4">
        <Stat v={String(o.socios)} l="Socios activos" b={o.byPlan.filter((p) => p.socios).map((p) => `${p.socios} ${p.plan}`).join(" · ") || "—"} />
        <Stat v={`${t.done} / ${t.guaranteed}`} l="Reuniones realizadas / garantizadas" b={`${t.scheduled} por realizar · ${t.noShows} no-show`} />
        <Stat v={String(t.requested)} l="Empresas pedidas en el mes" b={`${t.opportunities} oportunidades según los socios`} />
        <Stat
          v={ufFmt(t.revenueShareUf)}
          l="Revenue share ACTI del mes"
          b={`${rs ? `${rs.closed ? "Mes cerrado" : "En vivo"} · ${clp(rs.revenueShareClp)} · ` : ""}liberado ${ufFmt(t.revenueShareReleasedUf ?? 0)} (facturas pagadas)`}
        />
      </div>
      <section className="acti-card">
        <h2 style={{ marginTop: 0 }}>Socios por plan</h2>
        <div className="acti-grid4">
          {o.byPlan.map((p) => (
            <div key={p.plan}>
              <div className="acti-small acti-muted" style={{ textTransform: "capitalize" }}>{p.plan}</div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{p.socios}</div>
            </div>
          ))}
        </div>
      </section>
      <section className="acti-card">
        <h2 style={{ marginTop: 0 }}>Eventos e inscritos</h2>
        {o.events.length === 0 ? (
          <div className="acti-small acti-muted">No hay eventos publicados desde el mes pasado.</div>
        ) : (
          <div className="acti-tw">
            <table>
              <thead><tr><th>Evento</th><th>Fecha</th><th>Modalidad</th><th>Inscritos</th><th>Reuniones 1 a 1</th></tr></thead>
              <tbody>
                {o.events.map((e) => (
                  <tr key={e.id}>
                    <td>{e.title}{e.status === "cancelado" && <span className="acti-tag bad" style={{ marginLeft: 6 }}>Cancelado</span>}</td>
                    <td>{new Date(e.starts_at).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" })}</td>
                    <td style={{ textTransform: "capitalize" }}>{e.modality}</td>
                    <td>{e.attendees}</td>
                    <td>{e.has_matchmaking ? e.meetingsConfirmed : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function SociosTable({ rows, month, linkBase = "/acti-gremio/socios" }: { rows: Row[]; month: string; linkBase?: string | null }) {
  if (!rows.length) return <div className="acti-card acti-empty">Aún no hay socios ACTI en {monthLabel(month)}.</div>;
  return (
    <div className="acti-tw">
      <table>
        <thead>
          <tr>
            <th>Socio</th><th>Plan</th><th>Estado</th><th>Realizadas / garantía</th><th>Ritmo</th><th>Por realizar</th>
            <th>No-show</th><th>Empresas pedidas</th><th>Calificación</th><th>Facturación del mes</th><th>Pago</th><th>10% ACTI</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.clientId}>
              <td>{linkBase ? <Link className="acti-link" href={`${linkBase}/${r.clientId}?month=${month}`}>{r.name}</Link> : r.name}</td>
              <td>{r.planName}</td>
              <td>{STATUS[r.status] ?? r.status}</td>
              <td>{r.guaranteed ? `${r.done} / ${r.guaranteed} (${r.progressPct}%)` : `${r.done}`}</td>
              <td>{r.onTrack ? <span className={`acti-tag ${PACE[r.onTrack].cls}`} title={`Esperado a la fecha: ${r.expectedToDate}`}>{PACE[r.onTrack].label}</span> : "—"}</td>
              <td>{r.scheduled}</td>
              <td>{r.noShows}</td>
              <td>{r.requested} / {r.companyQuota}</td>
              <td>{r.avgRating ?? "—"}</td>
              <td>{r.totalUf ? ufFmt(r.totalUf) : "$0"}</td>
              <td><PayCell closed={r.billClosed} status={r.paymentStatus} paidAt={r.paidAt} charge={r.totalUf > 0} /></td>
              <td><ShareCell uf={r.revenueShareUf} released={r.revenueShareReleased} closed={r.billClosed} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Revenue({ series }: { series: Series }) {
  const total = series.reduce((s, x) => s + x.revenueShareUf, 0);
  const released = series.reduce((s, x) => s + (x.releasedUf ?? 0), 0);
  const pending = series.reduce((s, x) => s + (x.pendingUf ?? 0), 0);
  return (
    <div className="acti-stack" style={{ gap: 16 }}>
      <div className="acti-note">
        ACTI recibe un porcentaje de la base mensual de cada socio (no del variable por reunión). Los meses se cierran entre el día 1 y 5 del mes siguiente con la UF del último día.
        Ese porcentaje <b>se libera solo cuando el socio paga la factura del mes</b>: lo que figura «por liberar» aún no es pagable.
      </div>
      <div className="acti-tw">
        <table>
          <thead><tr><th>Mes</th><th>Estado</th><th>Socios con base</th><th>Base mensual</th><th>Revenue share</th><th>En pesos</th><th>Liberado</th><th>Por liberar</th></tr></thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.month}>
                <td>{monthLabel(s.month)}</td>
                <td>{s.closed ? <span className="acti-tag ok">Cerrado</span> : <span className="acti-tag">En vivo</span>}</td>
                <td>{s.socios}</td>
                <td>{ufFmt(s.baseUf)}</td>
                <td><b>{ufFmt(s.revenueShareUf)}</b></td>
                <td>{clp(s.revenueShareClp)}</td>
                <td>{ufFmt(s.releasedUf ?? 0)}{s.paidInvoices ? <span className="acti-small acti-muted"> · {s.paidInvoices} pagada{s.paidInvoices === 1 ? "" : "s"}</span> : null}</td>
                <td>{ufFmt(s.pendingUf ?? 0)}</td>
              </tr>
            ))}
            <tr>
              <td colSpan={4}><b>Total del período</b></td><td><b>{ufFmt(Math.round(total * 100) / 100)}</b></td><td />
              <td><b>{ufFmt(Math.round(released * 100) / 100)}</b></td><td><b>{ufFmt(Math.round(pending * 100) / 100)}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ v, l, b }: { v: string; l: string; b?: string }) {
  return (
    <section className="acti-card acti-stat">
      <div className="v">{v}</div>
      <div className="l">{l}</div>
      {b && <div className="b">{b}</div>}
    </section>
  );
}
