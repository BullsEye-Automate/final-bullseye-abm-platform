"use client";

import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";

// ACTI · Eventos (equipo BullsEye): crear y editar eventos, horarios de la
// ronda de negocios y asistentes. Editan las personas de EVENT_EDITORS
// (lib/acti/permissions.ts); el resto del equipo los ve en solo lectura.

type Ev = {
  id?: string; title: string; summary: string; description: string; agenda: string; news: string;
  modality: "presencial" | "online" | "hibrido"; location: string; url: string; starts_at: string; ends_at: string;
  capacity: string; registration_open: boolean; has_matchmaking: boolean; status: "borrador" | "publicado" | "cancelado";
};
type Row = Ev & { id: string; attendees: number; slots: number; meetingsConfirmed: number; meetingsPending: number };
type Detail = {
  registrations: { id: string; client_id: string | null; company_name: string; attendee_title: string | null; attendee_email: string | null; status: string; source: string }[];
  slots: { id: string; time: string; label: string | null }[];
  meetings: { id: string; status: string }[];
  canEdit: boolean;
};

const empty = (): Ev => ({
  title: "", summary: "", description: "", agenda: "", news: "", modality: "presencial", location: "", url: "",
  starts_at: "", ends_at: "", capacity: "", registration_open: true, has_matchmaking: false, status: "borrador",
});
// datetime-local ↔ ISO (hora de Chile del navegador)
const toLocal = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const toIso = (local: string) => (local ? new Date(local).toISOString() : "");
const fmt = (iso: string) => new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "medium", timeStyle: "short" });

async function call(url: string, body?: Record<string, unknown>) {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "No se pudo completar");
  return j;
}

export default function EquipoEventos() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ev | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = () =>
    call("/api/acti-equipo/eventos").then((j) => { setRows(j.events); setCanEdit(!!j.canEdit); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);

  if (err) return <div className="card text-danger-fg">{err}</div>;
  if (!rows) return <div className="card flex items-center gap-2 text-ink-muted"><IconLoader2 size={16} className="animate-spin" /> Cargando…</div>;
  if (editing) return <EventForm ev={editing} onDone={() => { setEditing(null); load(); }} />;
  if (openId) {
    const row = rows.find((r) => r.id === openId)!;
    return <EventAdmin row={row} onBack={() => { setOpenId(null); load(); }} onEdit={() => setEditing(rowToEv(row))} />;
  }

  return (
    <div className="space-y-4">
      {canEdit ? (
        <button className="btn-primary" onClick={() => setEditing(empty())}>Nuevo evento</button>
      ) : (
        <div className="card text-sm text-ink-muted">Solo lectura: los eventos los cargan los administradores de ACTI, jguajardo@, iarrieta@ y ccontador@.</div>
      )}
      <div className="card p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
              <th className="p-3">Evento</th><th className="p-3">Fecha</th><th className="p-3">Estado</th>
              <th className="p-3 text-right">Inscritos</th><th className="p-3 text-right">Horarios</th><th className="p-3 text-right">Reuniones (conf. / pend.)</th><th className="p-3" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-ink-muted">Aún no hay eventos.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-[#F0EEF6] last:border-0">
                <td className="p-3 font-medium text-ink">{r.title}{r.has_matchmaking ? <span className="text-xs text-ink-muted"> · ronda</span> : null}</td>
                <td className="p-3">{fmt(r.starts_at)}</td>
                <td className="p-3 capitalize">{r.status}</td>
                <td className="p-3 text-right">{r.attendees}{r.capacity ? ` / ${r.capacity}` : ""}</td>
                <td className="p-3 text-right">{r.slots}</td>
                <td className="p-3 text-right">{r.meetingsConfirmed} / {r.meetingsPending}</td>
                <td className="p-3 text-right"><button className="btn-secondary" onClick={() => setOpenId(r.id)}>Abrir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const rowToEv = (r: Row): Ev => ({
  id: r.id, title: r.title ?? "", summary: r.summary ?? "", description: r.description ?? "", agenda: r.agenda ?? "", news: r.news ?? "",
  modality: r.modality, location: r.location ?? "", url: r.url ?? "", starts_at: toLocal(r.starts_at), ends_at: toLocal(r.ends_at),
  capacity: r.capacity ? String(r.capacity) : "", registration_open: r.registration_open, has_matchmaking: r.has_matchmaking, status: r.status,
});

function EventForm({ ev, onDone }: { ev: Ev; onDone: () => void }) {
  const [f, setF] = useState<Ev>(ev);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = <K extends keyof Ev>(k: K, v: Ev[K]) => setF({ ...f, [k]: v });

  async function save() {
    setBusy(true); setMsg(null);
    try {
      await call("/api/acti-equipo/eventos", { event: { ...f, starts_at: toIso(f.starts_at), ends_at: f.ends_at ? toIso(f.ends_at) : null, capacity: f.capacity ? Number(f.capacity) : null } });
      onDone();
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  const text = (k: keyof Ev, label: string, rows = 0) => (
    <div className={rows ? "sm:col-span-2" : ""}>
      <label className="label block mb-1">{label}</label>
      {rows ? <textarea className="input" rows={rows} value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} />
        : <input className="input" value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} />}
    </div>
  );

  return (
    <div className="card space-y-4 max-w-3xl">
      <h3 className="font-semibold text-ink">{f.id ? "Editar evento" : "Nuevo evento"}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {text("title", "Título")}
        <div>
          <label className="label block mb-1">Estado</label>
          <select className="input" value={f.status} onChange={(e) => set("status", e.target.value as Ev["status"])}>
            <option value="borrador">Borrador (no lo ven los socios)</option>
            <option value="publicado">Publicado</option>
            <option value="cancelado">Cancelado</option>
          </select>
        </div>
        <div><label className="label block mb-1">Inicio</label><input type="datetime-local" className="input" value={f.starts_at} onChange={(e) => set("starts_at", e.target.value)} /></div>
        <div><label className="label block mb-1">Término</label><input type="datetime-local" className="input" value={f.ends_at} onChange={(e) => set("ends_at", e.target.value)} /></div>
        <div>
          <label className="label block mb-1">Modalidad</label>
          <select className="input" value={f.modality} onChange={(e) => set("modality", e.target.value as Ev["modality"])}>
            <option value="presencial">Presencial</option><option value="online">Online</option><option value="hibrido">Híbrido</option>
          </select>
        </div>
        {text("location", "Lugar")}
        {text("url", "Link (transmisión o inscripción externa)")}
        <div><label className="label block mb-1">Cupos (vacío = sin límite)</label><input type="number" min={1} className="input" value={f.capacity} onChange={(e) => set("capacity", e.target.value)} /></div>
        {text("summary", "Bajada (una línea para el listado)", 2)}
        {text("description", "Descripción", 4)}
        {text("agenda", "Agenda / programa", 4)}
        {text("news", "Novedades", 3)}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.registration_open} onChange={(e) => set("registration_open", e.target.checked)} /> Inscripciones abiertas</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.has_matchmaking} onChange={(e) => set("has_matchmaking", e.target.checked)} /> Tiene ronda de negocios (reuniones 1 a 1 entre socios)</label>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={busy} onClick={save}>{busy ? "Guardando…" : "Guardar"}</button>
        <button className="btn-secondary" onClick={onDone}>Cancelar</button>
        {msg && <span className="text-sm text-danger-fg">{msg}</span>}
      </div>
    </div>
  );
}

function EventAdmin({ row, onBack, onEdit }: { row: Row; onBack: () => void; onEdit: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slotForm, setSlotForm] = useState({ start: "", end: "", minutes: "20", label: "" });
  const [att, setAtt] = useState({ company: "", title: "" });

  const load = () => call(`/api/acti-equipo/eventos/${row.id}`).then(setD).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, [row.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(body: Record<string, unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await call(`/api/acti-equipo/eventos/${row.id}`, body); setMsg(ok); await load(); }
    catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  const live = d?.registrations.filter((r) => r.status === "inscrito") ?? [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <button className="text-sm text-brand" onClick={onBack}>← Volver a eventos</button>
          <h3 className="text-lg font-semibold text-ink">{row.title}</h3>
          <p className="text-sm text-ink-muted">{fmt(row.starts_at)} · {row.status}{row.location ? ` · ${row.location}` : ""}</p>
        </div>
        {d?.canEdit && <button className="btn-secondary" onClick={onEdit}>Editar evento</button>}
      </div>
      {msg && <div className="text-sm text-ink">{msg}</div>}
      {!d ? <div className="card text-ink-muted">Cargando…</div> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="card space-y-3">
            <h4 className="font-semibold text-ink">Asistentes ({live.length})</h4>
            <ul className="divide-y divide-[#F0EEF6] text-sm">
              {live.map((r) => (
                <li key={r.id} className="py-2 flex justify-between gap-2">
                  <span>
                    <b>{r.company_name}</b>{r.attendee_title ? ` · ${r.attendee_title}` : ""}
                    <span className="text-xs text-ink-muted"> · {r.client_id ? "socio" : "cargado por el equipo"}{r.attendee_email ? ` · ${r.attendee_email}` : ""}</span>
                  </span>
                  {d.canEdit && <button className="text-xs text-danger-fg" disabled={busy} onClick={() => act({ action: "quitar_asistente", regId: r.id }, "Asistente quitado.")}>Quitar</button>}
                </li>
              ))}
              {live.length === 0 && <li className="py-2 text-ink-muted">Sin inscritos.</li>}
            </ul>
            {d.canEdit && (
              <div className="flex flex-wrap gap-2 items-end">
                <input className="input w-40" placeholder="Empresa" value={att.company} onChange={(e) => setAtt({ ...att, company: e.target.value })} />
                <input className="input w-40" placeholder="Cargo" value={att.title} onChange={(e) => setAtt({ ...att, title: e.target.value })} />
                <button className="btn-secondary" disabled={busy || !att.company.trim()} onClick={() => act({ action: "asistente", ...att }, "Asistente agregado.").then(() => setAtt({ company: "", title: "" }))}>Agregar asistente</button>
              </div>
            )}
            <p className="text-xs text-ink-muted">Los socios ven a los asistentes solo con empresa y cargo. Los correos son internos (avisos de la ronda).</p>
          </div>

          <div className="card space-y-3">
            <h4 className="font-semibold text-ink">Horarios de la ronda ({d.slots.length}) · reuniones confirmadas: {d.meetings.filter((m) => m.status === "confirmada").length}</h4>
            {!row.has_matchmaking && <p className="text-sm text-ink-muted">Este evento no tiene ronda de negocios (actívala en «Editar evento»).</p>}
            <div className="flex flex-wrap gap-2">
              {d.slots.map((s) => (
                <span key={s.id} className="badge" style={{ background: "#EEEDFE", color: "#3D2878" }}>
                  {s.time}{s.label ? ` · ${s.label}` : ""}
                  {d.canEdit && <button className="ml-1" aria-label="Quitar horario" disabled={busy} onClick={() => act({ action: "borrar_horario", slotId: s.id }, "Horario quitado.")}>✕</button>}
                </span>
              ))}
            </div>
            {d.canEdit && row.has_matchmaking && (
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label block mb-1">Desde</label><input type="datetime-local" className="input" value={slotForm.start} onChange={(e) => setSlotForm({ ...slotForm, start: e.target.value })} /></div>
                <div><label className="label block mb-1">Hasta</label><input type="datetime-local" className="input" value={slotForm.end} onChange={(e) => setSlotForm({ ...slotForm, end: e.target.value })} /></div>
                <div><label className="label block mb-1">Minutos por reunión</label><input type="number" min={5} className="input" value={slotForm.minutes} onChange={(e) => setSlotForm({ ...slotForm, minutes: e.target.value })} /></div>
                <div><label className="label block mb-1">Etiqueta (opcional)</label><input className="input" placeholder="Ej.: Salón A" value={slotForm.label} onChange={(e) => setSlotForm({ ...slotForm, label: e.target.value })} /></div>
                <button className="btn-secondary col-span-2" disabled={busy || !slotForm.start || !slotForm.end}
                  onClick={() => act({ action: "horarios", start: toIso(slotForm.start), end: toIso(slotForm.end), minutes: Number(slotForm.minutes), label: slotForm.label }, "Horarios agregados.")}>
                  Generar horarios
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
