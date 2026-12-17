"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { monthLabel, PayCell, ShareCell, ufFmt } from "@/components/acti/GremioPanel";
import type { PaymentStatus } from "@/lib/acti/payments";

// ACTI · detalle de un socio para el Administrador ACTI: empresas pedidas,
// reuniones (empresa, fecha, estado y cargo; nunca nombre, correo ni teléfono
// del contacto), feedback del socio y facturación.

type Detail = {
  socio: { name: string; planName: string; status: string; joinedAt: string; guaranteed: number; companyQuota: number };
  meetings: { company: string; contactTitle: string | null; date: string | null; status: string; rating: number | null; perfilOk: boolean | null; oportunidad: string | null }[];
  requests: { company: string; stage: string; detail: string; requestedAt: string; meetingDate: string | null }[];
  bill: { month: string; free: boolean; baseUf: number; variableUf: number; ivaUf: number; totalUf: number; meetingsCharged: number; meetingsNoShow: number; meetingsDisputed: number; revenueShareUf: number; closed: boolean;
    paymentStatus?: PaymentStatus | null; paidAt?: string | null; revenueShareReleased?: boolean };
  history: { month: string; free?: boolean; totalUf: number; revenueShareUf: number; closed?: boolean; paymentStatus?: PaymentStatus | null; paidAt?: string | null; revenueShareReleased?: boolean }[];
};

const MSTATUS: Record<string, { label: string; cls: string }> = {
  proxima: { label: "Próxima", cls: "" },
  realizada: { label: "Realizada", cls: "ok" },
  no_show: { label: "No asistió", cls: "bad" },
  por_confirmar: { label: "Por confirmar", cls: "warn" },
  reagendada: { label: "Reagendada", cls: "warn" },
};
const STAGE: Record<string, string> = { cola: "En cola", research: "En research", contacto: "En contacto", reunion: "Reunión agendada", sin_respuesta: "Sin respuesta" };
const OPP: Record<string, string> = { si: "Sí", no: "No", aun_no: "Aún no", otra_reunion: "Otra reunión" };
const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

export default function GremioSocio({ clientId }: { clientId: string }) {
  const params = useSearchParams();
  const month = params?.get("month") ?? "";
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/acti-gremio/socios/${clientId}${month ? `?month=${month}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setD(j)))
      .catch(() => setErr("No se pudo cargar"));
  }, [clientId, month]);

  if (err) return <div className="acti-banner warn">{err}</div>;
  if (!d) return <div className="acti-card acti-empty">Cargando…</div>;
  const s = d.socio;
  const done = d.meetings.filter((m) => m.status === "realizada").length;

  return (
    <div className="acti-stack" style={{ gap: 18 }}>
      <Link href="/acti-gremio" className="acti-link acti-small">← Volver a la Red de Negocios</Link>
      <div>
        <h1 style={{ margin: 0 }}>{s.name}</h1>
        <p className="acti-lead" style={{ margin: "4px 0 0" }}>
          Plan {s.planName} · socio desde {day(s.joinedAt)} · {s.guaranteed ? `${s.guaranteed} reuniones garantizadas al mes` : "prueba Freemium"}
        </p>
      </div>

      <div className="acti-grid4">
        <Stat v={String(d.requests.length)} l="Empresas pedidas" b={`Cupo del mes: ${s.companyQuota}`} />
        <Stat v={String(done)} l="Reuniones realizadas" b="Últimos 6 meses" />
        <Stat v={d.bill.free ? "$0" : ufFmt(d.bill.totalUf)} l={`Facturación ${monthLabel(d.bill.month)}`} b={d.bill.closed ? "Mes cerrado" : "En vivo"} />
        <Stat
          v={ufFmt(d.bill.revenueShareUf)}
          l="Revenue share ACTI del mes"
          b={d.bill.revenueShareUf ? (d.bill.revenueShareReleased ? "Liberado: el socio pagó la factura" : "Por liberar: se libera cuando el socio pague") : undefined}
        />
      </div>

      <section className="acti-card">
        <h2 style={{ marginTop: 0 }}>Reuniones y feedback</h2>
        {d.meetings.length === 0 ? (
          <div className="acti-small acti-muted">Aún no hay reuniones.</div>
        ) : (
          <div className="acti-tw">
            <table>
              <thead><tr><th>Empresa</th><th>Cargo del contacto</th><th>Fecha</th><th>Estado</th><th>Calificación del perfil</th><th>¿Oportunidad?</th></tr></thead>
              <tbody>
                {d.meetings.map((m, i) => (
                  <tr key={i}>
                    <td>{m.company}</td>
                    <td>{m.contactTitle ?? "—"}</td>
                    <td>{day(m.date)}</td>
                    <td><span className={`acti-tag ${MSTATUS[m.status]?.cls ?? ""}`}>{MSTATUS[m.status]?.label ?? m.status}</span></td>
                    <td>{m.rating ? `${m.rating} / 5` : "—"}{m.perfilOk === false ? " · otro perfil" : ""}</td>
                    <td>{m.oportunidad ? OPP[m.oportunidad] ?? m.oportunidad : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="acti-card">
        <h2 style={{ marginTop: 0 }}>Empresas pedidas</h2>
        {d.requests.length === 0 ? (
          <div className="acti-small acti-muted">Aún no ha pedido empresas.</div>
        ) : (
          <div className="acti-tw">
            <table>
              <thead><tr><th>Empresa</th><th>Pedida el</th><th>Etapa</th><th>Detalle</th></tr></thead>
              <tbody>
                {d.requests.map((r, i) => (
                  <tr key={i}>
                    <td>{r.company}</td>
                    <td>{day(r.requestedAt)}</td>
                    <td>{STAGE[r.stage] ?? r.stage}</td>
                    <td className="acti-muted">{r.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="acti-card">
        <h2 style={{ marginTop: 0 }}>Facturación</h2>
        <p className="acti-small" style={{ marginTop: 0 }}>
          {monthLabel(d.bill.month)}: base {ufFmt(d.bill.baseUf)} + variable {ufFmt(d.bill.variableUf)} ({d.bill.meetingsCharged} reuniones) + IVA {ufFmt(d.bill.ivaUf)} ={" "}
          <b>{ufFmt(d.bill.totalUf)}</b>. {d.bill.meetingsNoShow} no-show sin cargo{d.bill.meetingsDisputed ? `, ${d.bill.meetingsDisputed} en revisión` : ""}.
        </p>
        {d.history.length > 0 && (
          <div className="acti-tw">
            <table>
              <thead><tr><th>Mes</th><th>Factura</th><th>Pago</th><th>10% ACTI</th></tr></thead>
              <tbody>
                {d.history.map((h) => (
                  <tr key={h.month}>
                    <td>{monthLabel(h.month)}</td>
                    <td>{h.totalUf ? ufFmt(h.totalUf) : "$0"}</td>
                    <td><PayCell closed={h.closed ?? true} status={h.paymentStatus} paidAt={h.paidAt} charge={h.totalUf > 0} /></td>
                    <td><ShareCell uf={h.revenueShareUf} released={h.revenueShareReleased} closed={h.closed ?? true} /></td>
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

function Stat({ v, l, b }: { v: string; l: string; b?: string }) {
  return (
    <section className="acti-card acti-stat">
      <div className="v">{v}</div>
      <div className="l">{l}</div>
      {b && <div className="b">{b}</div>}
    </section>
  );
}
