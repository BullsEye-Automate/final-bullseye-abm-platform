"use client";

import { useEffect, useState } from "react";

// ACTI · Mi plan → solicitar un cambio de plan. El equipo de BullsEye lo
// aprueba o rechaza; mientras tanto el socio ve el estado de su solicitud.

type Req = {
  id: string;
  current_plan: string;
  requested_plan: string;
  comment: string | null;
  status: "pendiente" | "aprobada" | "rechazada" | "cancelada";
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
};

const STATUS: Record<Req["status"], { label: string; cls: string }> = {
  pendiente: { label: "En revisión del equipo", cls: "warn" },
  aprobada: { label: "Aprobada", cls: "ok" },
  rechazada: { label: "No aplicada", cls: "bad" },
  cancelada: { label: "Cancelada", cls: "" },
};
const day = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" });

export default function PlanChange({ plans, current }: { plans: { id: string; name: string }[]; current: string }) {
  const [reqs, setReqs] = useState<Req[] | null>(null);
  const [plan, setPlan] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const name = (id: string) => plans.find((p) => p.id === id)?.name ?? id;

  const load = () =>
    fetch("/api/acti/plan", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setReqs(j.requests ?? []))
      .catch(() => setReqs([]));
  useEffect(() => { load(); }, []);

  const pending = reqs?.find((r) => r.status === "pendiente") ?? null;

  async function send() {
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/acti/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan, comment }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: j.error ?? "No se pudo enviar" });
    setMsg({ ok: true, text: "Listo. El equipo de BullsEye revisará tu solicitud y te avisará por correo." });
    setPlan("");
    setComment("");
    load();
  }

  async function cancel(id: string) {
    setBusy(true);
    await fetch(`/api/acti/plan?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setBusy(false);
    load();
  }

  return (
    <section className="acti-card acti-stack" style={{ gap: 14 }}>
      <div>
        <h2 style={{ margin: 0 }}>Solicitar un cambio de plan</h2>
        <p className="acti-small acti-muted" style={{ margin: "6px 0 0" }}>
          El equipo de BullsEye confirma el cambio contigo. Nada se cobra automáticamente: el nuevo plan rige desde que se aprueba.
        </p>
      </div>

      {reqs === null ? (
        <div className="acti-small acti-muted">Cargando…</div>
      ) : pending ? (
        <div className="acti-banner warn">
          <span>
            Pediste pasar a <b>{name(pending.requested_plan)}</b> el {day(pending.created_at)}. Está en revisión del equipo de BullsEye.
          </span>
          <button className="acti-btn ghost sm" disabled={busy} onClick={() => cancel(pending.id)}>Cancelar solicitud</button>
        </div>
      ) : (
        <div className="acti-grid2" style={{ alignItems: "end" }}>
          <label className="acti-field">
            <span className="acti-field-label">Plan que quieres</span>
            <select value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="">Elige un plan</option>
              {plans.filter((p) => p.id !== current).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="acti-field">
            <span className="acti-field-label">Comentario (opcional)</span>
            <input type="text" value={comment} maxLength={1000} onChange={(e) => setComment(e.target.value)} placeholder="Ej. queremos más reuniones desde el próximo mes" />
          </label>
          <div>
            <button className="acti-btn" disabled={busy || !plan} onClick={send}>{busy ? "Enviando…" : "Solicitar cambio"}</button>
          </div>
        </div>
      )}
      {msg && <div className={`acti-small ${msg.ok ? "acti-ok" : "acti-bad"}`}>{msg.text}</div>}

      {reqs && reqs.filter((r) => r.status !== "pendiente").length > 0 && (
        <ul className="acti-list">
          {reqs.filter((r) => r.status !== "pendiente").slice(0, 5).map((r) => (
            <li key={r.id} className="acti-between">
              <span className="acti-small">
                {name(r.current_plan)} → <b>{name(r.requested_plan)}</b> · {day(r.created_at)}
                {r.resolution_note && <span className="acti-muted"> · {r.resolution_note}</span>}
              </span>
              <span className={`acti-tag ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
