"use client";

import { Fragment, useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { looksOverdue, PAYMENT_LABEL, PAYMENT_STATUSES, PROFILE_FIELDS, revenueShareReleased, type BillingProfile, type PaymentStatus } from "@/lib/acti/payments";

// ACTI · Facturación (equipo BullsEye): mes por socio (cerrado o en vivo),
// revenue share de ACTI (10% de la base), cierre del mes con la UF y
// reuniones en revisión (el socio dijo que no se realizó). Datos de
// facturación de cada socio y estado de pago de la factura: el 10% de ACTI se
// libera solo con la factura pagada.

type Row = {
  clientId: string; clientName: string; plan: string; closed: boolean; baseUf: number; variableUf: number; totalUf: number;
  meetingsCharged: number; meetingsNoShow: number; meetingsDisputed: number; revenueShareUf: number; totalClp: number | null;
  revenueShareClp: number | null; ufValue: number | null; ufDate: string | null; free: boolean;
  paymentStatus: PaymentStatus | null; invoiceNumber: string | null; invoicedAt: string | null; dueDate: string | null;
  paidAt: string | null; paymentNote: string | null; paymentUpdatedBy: string | null; paymentUpdatedAt: string | null;
};
type Profile = { complete: boolean; missing: string[]; data: (BillingProfile & { updated_at?: string | null; updated_by?: string | null }) | null };
type Dispute = { meeting_id: string; comentario: string | null; disputa_at: string | null; meetings: { empresa: string; fecha_reunion: string | null } | null; clients: { name: string } | null };
type Data = {
  month: string; closed: boolean; rows: Row[]; disputes: Dispute[]; canClose: boolean; canPay?: boolean;
  revenueShare?: { releasedUf: number; pendingUf: number };
  billingProfiles?: Record<string, Profile>;
  totals: { baseUf: number; variableUf: number; totalUf: number; revenueShareUf: number; meetingsCharged: number; meetingsNoShow: number; meetingsDisputed: number };
};

const uf = (n: number) => n.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);

function monthsBack(n: number) {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < n; i++) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(x.toISOString().slice(0, 7));
  }
  return out;
}

export default function EquipoFacturacion() {
  const months = monthsBack(12);
  const [month, setMonth] = useState(months[0]);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ufInput, setUfInput] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = () => {
    setData(null); setErr(null);
    fetch(`/api/acti-equipo/facturacion?month=${month}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setData(j)))
      .catch(() => setErr("No se pudo cargar"));
  };
  useEffect(load, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  async function post(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/acti-equipo/facturacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg(j.error ?? "No se pudo completar");
    if (body.action === "cerrar") setMsg(`Mes cerrado: ${j.closed} socios, ${uf(j.totalUf)} UF${j.uf ? ` con UF ${clp(j.uf)}` : " (sin valor UF)"}.${j.skippedPaid ? ` ${j.skippedPaid} factura(s) ya pagada(s) no se recalcularon.` : ""}`);
    if (body.action === "pago") { setMsg(`Pago actualizado: ${PAYMENT_LABEL[body.status as PaymentStatus]}.`); setOpen(null); }
    load();
  }

  const isPast = month < months[0];
  const today = new Date().toISOString().slice(0, 10);
  const missingProfiles = data ? data.rows.filter((r) => !r.free && r.totalUf > 0 && !data.billingProfiles?.[r.clientId]?.complete) : [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select className="input w-auto" value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        {data && <span className="badge" style={{ background: data.closed ? "#E1F5EE" : "#FAEEDA", color: data.closed ? "#0F6E56" : "#854F0B" }}>{data.closed ? "Cerrado" : isPast ? "Sin cerrar" : "Mes en curso (en vivo)"}</span>}
      </div>
      {err && <div className="card text-danger-fg">{err}</div>}
      {!data && !err && <div className="card flex items-center gap-2 text-ink-muted"><IconLoader2 size={16} className="animate-spin" /> Cargando…</div>}
      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="card"><div className="label">Facturación total</div><div className="text-2xl font-bold text-ink">{uf(data.totals.totalUf)} UF</div></div>
            <div className="card"><div className="label">Base</div><div className="text-2xl font-bold text-ink">{uf(data.totals.baseUf)} UF</div></div>
            <div className="card"><div className="label">Variable ({data.totals.meetingsCharged} reuniones)</div><div className="text-2xl font-bold text-ink">{uf(data.totals.variableUf)} UF</div></div>
            <div className="card">
              <div className="label">Revenue share ACTI</div>
              <div className="text-2xl font-bold text-ink">{uf(data.totals.revenueShareUf)} UF</div>
              {data.revenueShare && (
                <div className="text-xs text-ink-muted mt-1">Liberado (facturas pagadas): <b>{uf(data.revenueShare.releasedUf)} UF</b> · por liberar: {uf(data.revenueShare.pendingUf)} UF</div>
              )}
            </div>
          </div>

          {missingProfiles.length > 0 && (
            <div className="card text-sm" style={{ background: "#FAEEDA", color: "#854F0B" }}>
              <b>Sin datos de facturación completos:</b> {missingProfiles.map((r) => r.clientName).join(", ")}. El socio los completa en su portal (Facturación) antes del primer cobro.
            </div>
          )}

          <div className="card p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
                  <th className="p-3">Socio</th><th className="p-3">Plan</th><th className="p-3 text-right">Base</th><th className="p-3 text-right">Reuniones</th>
                  <th className="p-3 text-right">No-show</th><th className="p-3 text-right">En revisión</th><th className="p-3 text-right">Total UF (con IVA)</th>
                  <th className="p-3 text-right">Total CLP</th><th className="p-3 text-right">Revenue share ACTI</th>
                  <th className="p-3">Pago</th><th className="p-3">Datos de facturación</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-ink-muted">Sin socios en este mes.</td></tr>}
                {data.rows.map((r) => {
                  const prof = data.billingProfiles?.[r.clientId];
                  const released = revenueShareReleased(r);
                  const charge = !r.free && r.totalUf > 0;
                  return (
                  <Fragment key={r.clientId}>
                  <tr className="border-b border-[#F0EEF6] last:border-0">
                    <td className="p-3 font-medium text-ink">{r.clientName}</td>
                    <td className="p-3 capitalize">{r.plan}</td>
                    <td className="p-3 text-right">{uf(r.baseUf)}</td>
                    <td className="p-3 text-right">{r.meetingsCharged}</td>
                    <td className="p-3 text-right">{r.meetingsNoShow}</td>
                    <td className="p-3 text-right">{r.meetingsDisputed || "—"}</td>
                    <td className="p-3 text-right">{uf(r.totalUf)}</td>
                    <td className="p-3 text-right">{clp(r.totalClp)}</td>
                    <td className="p-3 text-right">
                      {uf(r.revenueShareUf)} UF <span className="text-ink-muted">{r.revenueShareClp !== null ? `· ${clp(r.revenueShareClp)}` : ""}</span>
                      {r.revenueShareUf > 0 && (
                        <div className="text-xs" style={{ color: released ? "#0F6E56" : "#854F0B" }}>{released ? "Liberado" : "Por liberar"}</div>
                      )}
                    </td>
                    <td className="p-3">
                      {!r.closed ? <span className="text-ink-muted text-xs">Al cerrar el mes</span> : !charge ? <span className="text-ink-muted text-xs">Sin cobro</span> : (
                        <>
                          <PayBadge status={r.paymentStatus} />
                          {r.paymentStatus === "pagada" && r.paidAt && <div className="text-xs text-ink-muted">el {r.paidAt}</div>}
                          {looksOverdue(r.paymentStatus, r.dueDate, today) && <div className="text-xs" style={{ color: "#A32D2D" }}>Venció el {r.dueDate}</div>}
                        </>
                      )}
                    </td>
                    <td className="p-3">
                      <button className="text-xs underline" style={{ color: prof?.complete ? "#0F6E56" : "#854F0B" }} onClick={() => setOpen(open === r.clientId ? null : r.clientId)}>
                        {prof?.complete ? "Completos" : prof?.data ? "Incompletos" : "Sin datos"}{r.closed && charge && data.canPay ? " · editar pago" : ""}
                      </button>
                    </td>
                  </tr>
                  {open === r.clientId && (
                    <tr className="border-b border-[#F0EEF6] bg-[#FAF9FD]">
                      <td colSpan={11} className="p-4">
                        <div className="grid gap-6 md:grid-cols-2">
                          <ProfileBlock prof={prof} />
                          {r.closed && charge ? (
                            <PaymentForm row={r} canPay={!!data.canPay} busy={busy} onSave={(p) => post({ action: "pago", clientId: r.clientId, month, ...p })} />
                          ) : (
                            <p className="text-sm text-ink-muted">{r.closed ? "Este mes no tiene cobro." : "El estado de pago se marca cuando el mes está cerrado."}</p>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {isPast && data.canClose && (
            <div className="card flex flex-wrap items-end gap-3">
              <div>
                <label className="label block mb-1">Valor UF (opcional)</label>
                <input className="input w-40" placeholder="Del último día del mes" value={ufInput} onChange={(e) => setUfInput(e.target.value)} />
              </div>
              <button className="btn-primary" disabled={busy} onClick={() => post({ action: "cerrar", month, uf: ufInput ? Number(ufInput.replace(/\./g, "").replace(",", ".")) : undefined })}>
                {data.closed ? "Volver a cerrar el mes" : "Cerrar el mes"}
              </button>
              <span className="text-xs text-ink-muted">Congela los montos con los precios actuales. Sin valor, se usa la UF del último día del mes (mindicador.cl). Se cierra solo los días 1 a 5.</span>
            </div>
          )}
          {msg && <div className="text-sm text-ink">{msg}</div>}

          <div className="card">
            <h3 className="font-semibold text-ink mb-2">Reuniones en revisión</h3>
            <p className="text-xs text-ink-muted mb-3">El socio indicó que no se realizaron pero la planilla dice que sí. No se cobran hasta resolverlas.</p>
            {data.disputes.length === 0 ? (
              <p className="text-sm text-ink-muted">No hay reuniones en revisión.</p>
            ) : (
              <ul className="divide-y divide-[#F0EEF6]">
                {data.disputes.map((d) => (
                  <li key={d.meeting_id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      <b>{d.clients?.name ?? "—"}</b> · {d.meetings?.empresa ?? "—"} · {d.meetings?.fecha_reunion ?? "—"}
                      {d.comentario && <span className="text-ink-muted"> — «{d.comentario}»</span>}
                    </span>
                    <span className="flex gap-2">
                      <button className="btn-secondary" disabled={busy} onClick={() => post({ action: "disputa", meetingId: d.meeting_id, decision: "cobrar" })}>Sí se realizó: cobrar</button>
                      <button className="btn-secondary" disabled={busy} onClick={() => post({ action: "disputa", meetingId: d.meeting_id, decision: "no_cobrar" })}>No cobrar</button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const PAY_COLORS: Record<PaymentStatus, { bg: string; fg: string }> = {
  pendiente: { bg: "#F0EEF6", fg: "#4A4560" },
  pagada: { bg: "#E1F5EE", fg: "#0F6E56" },
  atrasada: { bg: "#FBE7E7", fg: "#A32D2D" },
};

function PayBadge({ status }: { status: PaymentStatus | null }) {
  const st = status ?? "pendiente";
  return <span className="badge" style={{ background: PAY_COLORS[st].bg, color: PAY_COLORS[st].fg }}>{PAYMENT_LABEL[st]}</span>;
}

function ProfileBlock({ prof }: { prof: Profile | undefined }) {
  return (
    <div>
      <h4 className="font-semibold text-ink mb-2 text-sm">Datos de facturación</h4>
      {!prof?.data ? (
        <p className="text-sm text-ink-muted">El socio aún no los completa (portal ACTI → Facturación).</p>
      ) : (
        <>
          <dl className="grid grid-cols-[160px_1fr] gap-x-3 gap-y-1 text-sm">
            {PROFILE_FIELDS.map((f) => (
              <Fragment key={f.key}><dt className="text-ink-muted">{f.label}</dt><dd className="text-ink">{prof.data?.[f.key] || "—"}</dd></Fragment>
            ))}
          </dl>
          {!prof.complete && <p className="text-xs mt-2" style={{ color: "#854F0B" }}>Faltan: {prof.missing.join(", ") || "RUT válido"}</p>}
          {prof.data.updated_at && <p className="text-xs text-ink-muted mt-2">Actualizado {prof.data.updated_at.slice(0, 10)}{prof.data.updated_by ? ` por ${prof.data.updated_by}` : ""}</p>}
        </>
      )}
    </div>
  );
}

type PaymentInput = { status: PaymentStatus; invoiceNumber: string; invoicedAt: string; dueDate: string; paidAt: string; note: string };

function PaymentForm({ row, canPay, busy, onSave }: { row: Row; canPay: boolean; busy: boolean; onSave: (p: PaymentInput) => void }) {
  const [f, setF] = useState<PaymentInput>({
    status: row.paymentStatus ?? "pendiente",
    invoiceNumber: row.invoiceNumber ?? "",
    invoicedAt: row.invoicedAt ?? "",
    dueDate: row.dueDate ?? "",
    paidAt: row.paidAt ?? "",
    note: row.paymentNote ?? "",
  });
  const set = (k: keyof PaymentInput, v: string) => setF({ ...f, [k]: v });
  return (
    <div>
      <h4 className="font-semibold text-ink mb-2 text-sm">Estado de pago de la factura</h4>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="label">Estado</span>
          <select className="input" disabled={!canPay} value={f.status} onChange={(e) => set("status", e.target.value)}>
            {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{PAYMENT_LABEL[s]}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">N° de factura</span>
          <input className="input" disabled={!canPay} value={f.invoiceNumber} onChange={(e) => set("invoiceNumber", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Emitida el</span>
          <input type="date" className="input" disabled={!canPay} value={f.invoicedAt} onChange={(e) => set("invoicedAt", e.target.value)} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Vence el</span>
          <input type="date" className="input" disabled={!canPay} value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
        </label>
        {f.status === "pagada" && (
          <label className="flex flex-col gap-1">
            <span className="label">Pagada el</span>
            <input type="date" className="input" disabled={!canPay} value={f.paidAt} onChange={(e) => set("paidAt", e.target.value)} />
          </label>
        )}
        <label className="flex flex-col gap-1 col-span-2">
          <span className="label">Nota</span>
          <input className="input" disabled={!canPay} value={f.note} onChange={(e) => set("note", e.target.value)} />
        </label>
      </div>
      {canPay ? (
        <div className="mt-3 flex items-center gap-3">
          <button className="btn-primary" disabled={busy} onClick={() => onSave(f)}>Guardar pago</button>
          <span className="text-xs text-ink-muted">El 10% de ACTI de este mes se libera al marcarla pagada.</span>
        </div>
      ) : (
        <p className="text-xs text-ink-muted mt-3">Solo quienes editan los planes ACTI (o ACTI_PAYMENT_EDITORS) marcan pagos.</p>
      )}
      {row.paymentUpdatedAt && <p className="text-xs text-ink-muted mt-2">Último cambio {row.paymentUpdatedAt.slice(0, 16).replace("T", " ")}{row.paymentUpdatedBy ? ` por ${row.paymentUpdatedBy}` : ""}</p>}
    </div>
  );
}
