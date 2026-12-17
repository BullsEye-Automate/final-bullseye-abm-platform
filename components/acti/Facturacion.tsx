"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PAYMENT_LABEL, PROFILE_FIELDS, type BillingProfile, type PaymentStatus } from "@/lib/acti/payments";

// ACTI · Facturación del socio: detalle del mes (base, reuniones realizadas,
// no-shows sin cargo, IVA y total en UF y CLP) e historial. En Freemium, $0 y
// la invitación a cambiar de plan. Datos de facturación (razón social, RUT,
// giro, dirección y contacto) y estado de pago de cada mes cerrado.

type Line = { id: string; empresa: string; fecha: string | null; estado: "cobrada" | "no_show" | "en_revision" | "sin_cargo" };
type Bill = {
  month: string;
  free: boolean;
  baseUf: number;
  perMeetingUf: number;
  meetingsCharged: number;
  meetingsDone: number;
  meetingsNoShow: number;
  meetingsDisputed: number;
  variableUf: number;
  subtotalUf: number;
  ivaPct: number;
  ivaUf: number;
  totalUf: number;
  lines: Line[];
  closed: boolean;
  ufValue: number | null;
  ufDate: string | null;
  totalClp: number | null;
  paymentStatus?: PaymentStatus | null;
  paidAt?: string | null;
  invoiceNumber?: string | null;
};
type ProfileState = { data: BillingProfile; complete: boolean; missing: string[]; required: boolean; updatedAt: string | null };
type Data = { current: Bill; history: Bill[]; planName: string; billingProfile?: ProfileState };

const uf = (n: number) => `${n.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} UF`;
const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);
const clpOf = (ufAmount: number, b: Bill) => (b.ufValue ? clp(ufAmount * b.ufValue) : "—");
const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const s = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const LINE: Record<Line["estado"], { label: string; cls: string }> = {
  cobrada: { label: "Se cobra", cls: "ok" },
  no_show: { label: "No asistió · sin cargo", cls: "" },
  en_revision: { label: "En revisión · sin cargo por ahora", cls: "warn" },
  sin_cargo: { label: "Sin cargo", cls: "" },
};

export default function Facturacion() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/acti/facturacion", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setData(j)))
      .catch(() => setErr("No se pudo cargar la facturación"));
  }, []);

  if (err) return <div className="acti-banner warn">{err}</div>;
  if (!data) return <div className="acti-card acti-empty">Cargando…</div>;
  const b = data.current;
  const prof = data.billingProfile;
  const onSaved = (p: ProfileState) => setData((d) => (d ? { ...d, billingProfile: p } : d));
  const profileBanner = prof && prof.required && !prof.complete && (
    <div className="acti-banner warn" id="datos-facturacion-aviso">
      <span><b>Completa tus datos de facturación antes de tu primer cobro.</b> Faltan: {prof.missing.join(", ") || "RUT válido"}.</span>
      <a href="#datos-facturacion" className="acti-btn sm">Completar</a>
    </div>
  );

  if (b.free) {
    return (
      <div className="acti-stack" style={{ gap: 16 }}>
        <section className="acti-card acti-stat">
          <div className="v">$0</div>
          <div className="l">Tu plan {data.planName} está incluido en la membresía ACTI</div>
          <div className="b">No tienes cobros este mes.</div>
        </section>
        <div className="acti-banner">
          <span><b>¿Quieres reuniones todos los meses?</b> Con un plan pagado tienes reuniones garantizadas, prioridad en la prospección y, desde Crece, KAM dedicado y Peitho.</span>
          <Link href="/acti/mi-plan" className="acti-btn sm">Ver planes</Link>
        </div>
        {data.history.length > 0 && <History list={data.history} />}
        {prof && <DatosFacturacion state={prof} onSaved={onSaved} />}
      </div>
    );
  }

  return (
    <div className="acti-stack" style={{ gap: 16 }}>
      {profileBanner}
      <section className="acti-card">
        <div className="acti-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{monthLabel(b.month)} · plan {data.planName}</h2>
          <span className="acti-tag">{b.closed ? "Cerrado" : "Mes en curso (estimado)"}</span>
        </div>
        <div className="acti-tw">
          <table>
            <thead><tr><th>Concepto</th><th className="r" style={{ textAlign: "right" }}>UF</th><th style={{ textAlign: "right" }}>CLP</th></tr></thead>
            <tbody>
              <tr><td>Base mensual</td><td style={{ textAlign: "right" }}>{uf(b.baseUf)}</td><td style={{ textAlign: "right" }}>{clpOf(b.baseUf, b)}</td></tr>
              <tr>
                <td>Reuniones realizadas: {b.meetingsCharged} × {uf(b.perMeetingUf)}</td>
                <td style={{ textAlign: "right" }}>{uf(b.variableUf)}</td><td style={{ textAlign: "right" }}>{clpOf(b.variableUf, b)}</td>
              </tr>
              <tr><td>No asistió el prospecto: {b.meetingsNoShow} (sin cargo)</td><td style={{ textAlign: "right" }}>{uf(0)}</td><td style={{ textAlign: "right" }}>$0</td></tr>
              {b.meetingsDisputed > 0 && (
                <tr><td>En revisión: {b.meetingsDisputed} (sin cargo mientras se revisa)</td><td style={{ textAlign: "right" }}>{uf(0)}</td><td style={{ textAlign: "right" }}>$0</td></tr>
              )}
              <tr><td>Subtotal</td><td style={{ textAlign: "right" }}>{uf(b.subtotalUf)}</td><td style={{ textAlign: "right" }}>{clpOf(b.subtotalUf, b)}</td></tr>
              <tr><td>IVA ({b.ivaPct}%)</td><td style={{ textAlign: "right" }}>{uf(b.ivaUf)}</td><td style={{ textAlign: "right" }}>{clpOf(b.ivaUf, b)}</td></tr>
            </tbody>
            <tfoot>
              <tr><td style={{ fontWeight: 700 }}>Total</td><td style={{ textAlign: "right", fontWeight: 700 }}>{uf(b.totalUf)}</td><td style={{ textAlign: "right", fontWeight: 700 }}>{clp(b.totalClp)}</td></tr>
            </tfoot>
          </table>
        </div>
        <p className="acti-tiny acti-muted" style={{ margin: "8px 0 0" }}>
          {b.ufValue ? `UF del ${b.ufDate}: ${clp(b.ufValue)}. ` : ""}
          {b.closed ? "" : "El total se confirma al cierre del mes con la UF del último día."}
        </p>
      </section>

      {b.lines.length > 0 && (
        <section className="acti-card">
          <h2>Reuniones del mes</h2>
          <ul className="acti-list">
            {b.lines.map((l) => (
              <li key={l.id} className="acti-between">
                <span><b style={{ fontWeight: 600 }}>{l.empresa}</b> <span className="acti-small acti-muted">· {l.fecha ?? "—"}</span></span>
                <span className={`acti-tag ${LINE[l.estado].cls}`}>{LINE[l.estado].label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <History list={data.history} />
      {prof && <DatosFacturacion state={prof} onSaved={onSaved} />}
    </div>
  );
}

const PAY_CLS: Record<PaymentStatus, string> = { pendiente: "", pagada: "ok", atrasada: "bad" };

function DatosFacturacion({ state, onSaved }: { state: ProfileState; onSaved: (p: ProfileState) => void }) {
  const [form, setForm] = useState<BillingProfile>(state.data);
  const [editing, setEditing] = useState(!state.complete);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function save() {
    setBusy(true); setMsg(null); setFields({});
    const r = await fetch("/api/acti/facturacion", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) {
      setFields(j.fields ?? {});
      return setMsg(j.error ?? "No se pudieron guardar los datos");
    }
    setForm(j.data);
    onSaved({ ...state, data: j.data, complete: j.complete, missing: j.missing, updatedAt: j.data?.updated_at ?? null });
    if (j.complete) setEditing(false);
    setMsg(j.complete ? "Datos guardados." : `Guardado. Aún faltan: ${j.missing.join(", ")}.`);
  }

  return (
    <section className="acti-card" id="datos-facturacion">
      <div className="acti-between" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Datos de facturación</h2>
        <span className={`acti-tag ${state.complete ? "ok" : "warn"}`}>{state.complete ? "Completos" : "Incompletos"}</span>
      </div>
      <p className="acti-small acti-muted" style={{ marginTop: 0 }}>
        Con estos datos BullsEye emite tu factura mensual. Solo los ve el equipo de facturación de BullsEye.
      </p>
      {!editing ? (
        <>
          <div className="acti-tw">
            <table>
              <tbody>
                {PROFILE_FIELDS.map((f) => (
                  <tr key={f.key}><td className="acti-muted" style={{ width: 220 }}>{f.label}</td><td>{form[f.key] || "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}><button type="button" className="acti-btn ghost sm" onClick={() => { setEditing(true); setMsg(null); }}>Editar datos</button></div>
        </>
      ) : (
        <>
          <div className="acti-grid2" style={{ gap: 14 }}>
            {PROFILE_FIELDS.map((f) => (
              <label key={f.key} className="acti-field">
                <span className="acti-field-label">{f.label}{f.required ? " *" : ""}</span>
                <input
                  type="text"
                  value={form[f.key] ?? ""}
                  placeholder={f.key === "rut" ? "76.123.456-7" : ""}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
                {fields[f.key] && <span className="acti-small acti-bad">{fields[f.key]}</span>}
              </label>
            ))}
          </div>
          <div className="acti-row" style={{ marginTop: 14, gap: 10, display: "flex", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="acti-btn sm" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar datos"}</button>
            {state.complete && <button type="button" className="acti-btn ghost sm" disabled={busy} onClick={() => { setForm(state.data); setEditing(false); setFields({}); setMsg(null); }}>Cancelar</button>}
          </div>
        </>
      )}
      {msg && <p className="acti-small" style={{ marginBottom: 0 }}>{msg}</p>}
    </section>
  );
}

function History({ list }: { list: Bill[] }) {
  return (
    <section className="acti-card">
      <h2>Historial</h2>
      {list.length === 0 ? (
        <div className="acti-empty">Aún no hay meses cerrados.</div>
      ) : (
        <div className="acti-tw">
          <table>
            <thead><tr><th>Mes</th><th>Reuniones cobradas</th><th>No-shows</th><th style={{ textAlign: "right" }}>Total UF</th><th style={{ textAlign: "right" }}>Total CLP</th><th>Pago</th></tr></thead>
            <tbody>
              {list.map((h) => (
                <tr key={h.month}>
                  <td>{monthLabel(h.month)}</td>
                  <td>{h.meetingsCharged}</td>
                  <td>{h.meetingsNoShow}</td>
                  <td style={{ textAlign: "right" }}>{uf(h.totalUf)}</td>
                  <td style={{ textAlign: "right" }}>{clp(h.totalClp)}</td>
                  <td>
                    {h.free || !h.totalUf ? <span className="acti-muted">Sin cobro</span> : (
                      <span className={`acti-tag ${PAY_CLS[h.paymentStatus ?? "pendiente"]}`}>
                        {PAYMENT_LABEL[h.paymentStatus ?? "pendiente"]}{h.paymentStatus === "pagada" && h.paidAt ? ` · ${h.paidAt}` : ""}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
