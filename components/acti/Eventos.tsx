"use client";

import { useEffect, useState } from "react";

// ACTI · Eventos y networking: eventos de ACTI con novedades, inscripción,
// agenda y asistentes (empresa y cargo, sin nombres). Con ronda de negocios,
// el socio inscrito agenda reuniones 1 a 1 en horarios disponibles y el
// invitado confirma. Estas reuniones no consumen el cupo del plan.

type Ev = {
  id: string; title: string; summary: string | null; description: string | null; agenda: string | null; news: string | null;
  modality: "presencial" | "online" | "hibrido"; location: string | null; url: string | null; starts_at: string; ends_at: string | null;
  capacity: number | null; registration_open: boolean; has_matchmaking: boolean; status: "publicado" | "cancelado" | "borrador";
};
type Card = Ev & { attendees: number; myRegistration: { id: string; status: string } | null; full: boolean };
type Detail = {
  event: Ev;
  myRegistration: { id: string; status: string } | null;
  attendees: { regId: string; company: string; title: string | null; isMember: boolean; isMe: boolean }[];
  slots: { id: string; time: string; label: string | null; mine: boolean }[];
  myMeetings: { id: string; time: string; label: string | null; status: string; message: string | null; role: "solicitante" | "invitado"; counterpart: { company: string; title: string | null } }[];
  bookable: { regId: string; company: string; title: string | null; slots: { id: string; time: string; label: string | null }[] }[];
};

const MOD: Record<Ev["modality"], string> = { presencial: "Presencial", online: "Online", hibrido: "Híbrido" };
const MSTATUS: Record<string, { label: string; cls: string }> = {
  solicitada: { label: "Por confirmar", cls: "warn" },
  confirmada: { label: "Confirmada", cls: "ok" },
  rechazada: { label: "No pudo", cls: "bad" },
  cancelada: { label: "Cancelada", cls: "" },
};
const fmt = (iso: string) =>
  new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const isPast = (e: Ev) => (e.ends_at ?? e.starts_at) < new Date().toISOString();

async function post(url: string, body: Record<string, unknown>) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "No se pudo completar");
  return j;
}

export default function Eventos() {
  const [list, setList] = useState<Card[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = () =>
    fetch("/api/acti/eventos", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setList(j.events)))
      .catch(() => setErr("No se pudieron cargar los eventos"));
  useEffect(() => { load(); }, []);

  if (openId) return <EventDetail id={openId} onBack={() => { setOpenId(null); load(); }} />;
  if (err) return <div className="acti-banner warn">{err}</div>;
  if (!list) return <div className="acti-card acti-empty">Cargando…</div>;
  const upcoming = list.filter((e) => !isPast(e));
  const past = list.filter(isPast).reverse();
  if (!list.length) return <div className="acti-card acti-empty">Pronto publicaremos los próximos eventos de ACTI.</div>;

  const card = (e: Card) => (
    <section key={e.id} className="acti-card acti-stack" style={{ gap: 8, opacity: isPast(e) ? 0.75 : 1 }}>
      <div className="acti-between">
        <span className="acti-tag">{MOD[e.modality]}</span>
        {e.status === "cancelado" ? <span className="acti-tag bad">Cancelado</span>
          : e.myRegistration?.status === "inscrito" ? <span className="acti-tag ok">Inscrito</span>
          : e.full ? <span className="acti-tag warn">Sin cupos</span> : null}
      </div>
      <h2 style={{ margin: 0 }}>{e.title}</h2>
      <div className="acti-small acti-muted">{fmt(e.starts_at)}{e.location ? ` · ${e.location}` : ""}</div>
      {e.summary && <p className="acti-small" style={{ margin: 0 }}>{e.summary}</p>}
      {e.news && <div className="acti-note">{e.news}</div>}
      <div className="acti-between" style={{ marginTop: 4 }}>
        <span className="acti-tiny acti-muted">
          {e.attendees} {e.attendees === 1 ? "asistente" : "asistentes"}{e.has_matchmaking ? " · Ronda de negocios" : ""}
        </span>
        <button className="acti-btn sm" onClick={() => setOpenId(e.id)}>Ver evento</button>
      </div>
    </section>
  );

  return (
    <div className="acti-stack" style={{ gap: 20 }}>
      {upcoming.length > 0 ? <div className="acti-grid2">{upcoming.map(card)}</div> : <div className="acti-card acti-empty">No hay eventos próximos por ahora.</div>}
      {past.length > 0 && (
        <>
          <h2 style={{ margin: "8px 0 0" }}>Eventos anteriores</h2>
          <div className="acti-grid2">{past.map(card)}</div>
        </>
      )}
    </div>
  );
}

function EventDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"info" | "asistentes" | "ronda">("info");
  const [cargo, setCargo] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = () =>
    fetch(`/api/acti/eventos/${id}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.error ? setErr(j.error) : setD(j)))
      .catch(() => setErr("No se pudo cargar el evento"));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(url: string, body: Record<string, unknown>, ok: string) {
    setBusy(true); setMsg(null);
    try { await post(url, body); setMsg({ ok: true, text: ok }); await load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  if (err) return <div className="acti-banner warn">{err}</div>;
  if (!d) return <div className="acti-card acti-empty">Cargando…</div>;
  const e = d.event;
  const registered = d.myRegistration?.status === "inscrito";
  const pending = d.myMeetings.filter((m) => m.role === "invitado" && m.status === "solicitada").length;

  return (
    <div className="acti-stack" style={{ gap: 16 }}>
      <div>
        <button className="acti-link" onClick={onBack}>← Volver a eventos</button>
        <h2 style={{ margin: "6px 0 4px", fontSize: 22 }}>{e.title}</h2>
        <div className="acti-small acti-muted">
          {MOD[e.modality]} · {fmt(e.starts_at)}{e.location ? ` · ${e.location}` : ""}
          {registered && e.url ? <> · <a href={e.url} target="_blank" rel="noreferrer">Link del evento</a></> : null}
        </div>
      </div>

      {e.status === "cancelado" ? (
        <div className="acti-banner warn">Este evento fue cancelado.</div>
      ) : registered ? (
        <div className="acti-banner">
          <span>Estás inscrito.{e.has_matchmaking ? " Agenda tus reuniones en la pestaña Ronda de negocios." : ""}</span>
          {!isPast(e) && <button className="acti-btn ghost sm" disabled={busy} onClick={() => confirm("¿Cancelar tu inscripción? También se cancelan tus reuniones de la ronda.") && act(`/api/acti/eventos/${id}`, { action: "cancelar" }, "Inscripción cancelada.")}>Cancelar inscripción</button>}
        </div>
      ) : !isPast(e) && e.registration_open ? (
        <div className="acti-card acti-between">
          <label className="acti-field" style={{ flex: 1, minWidth: 220 }}>
            <span className="acti-field-label">Tu cargo (lo verán los demás asistentes, sin tu nombre)</span>
            <input type="text" value={cargo} onChange={(ev) => setCargo(ev.target.value)} placeholder="Ej.: Gerente Comercial" />
          </label>
          <button className="acti-btn" disabled={busy} onClick={() => act(`/api/acti/eventos/${id}`, { action: "inscribir", title: cargo }, "¡Listo! Quedaste inscrito.")}>Inscribirme</button>
        </div>
      ) : null}
      {msg && <div className={`acti-small ${msg.ok ? "acti-ok" : "acti-bad"}`}>{msg.text}</div>}

      <div className="acti-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "info"} className="acti-tab" data-on={tab === "info" || undefined} onClick={() => setTab("info")}>Información y agenda</button>
        <button role="tab" aria-selected={tab === "asistentes"} className="acti-tab" data-on={tab === "asistentes" || undefined} onClick={() => setTab("asistentes")}>Asistentes ({d.attendees.length})</button>
        {e.has_matchmaking && (
          <button role="tab" aria-selected={tab === "ronda"} className="acti-tab" data-on={tab === "ronda" || undefined} onClick={() => setTab("ronda")}>
            Ronda de negocios{pending ? ` · ${pending} por confirmar` : ""}
          </button>
        )}
      </div>

      {tab === "info" && (
        <div className="acti-stack">
          {e.news && <section className="acti-card"><h2>Novedades</h2><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.news}</p></section>}
          {e.description && <section className="acti-card"><h2>Sobre el evento</h2><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.description}</p></section>}
          {e.agenda && <section className="acti-card"><h2>Agenda</h2><p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.agenda}</p></section>}
          {!e.news && !e.description && !e.agenda && <div className="acti-card acti-empty">Pronto publicaremos el detalle del evento.</div>}
        </div>
      )}

      {tab === "asistentes" && (
        <section className="acti-card">
          {d.attendees.length === 0 ? <div className="acti-empty">Aún no hay asistentes inscritos.</div> : (
            <ul className="acti-list">
              {d.attendees.map((a) => (
                <li key={a.regId} className="acti-between">
                  <span><b style={{ fontWeight: 600 }}>{a.company}</b>{a.title ? <span className="acti-small acti-muted"> · {a.title}</span> : null}</span>
                  {a.isMe ? <span className="acti-tag ok">Tú</span> : a.isMember ? <span className="acti-tag">Socio ACTI</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "ronda" && e.has_matchmaking && <Ronda d={d} id={id} busy={busy} act={act} registered={registered} />}
    </div>
  );
}

function Ronda({ d, id, busy, act, registered }: {
  d: Detail; id: string; busy: boolean; registered: boolean;
  act: (url: string, body: Record<string, unknown>, ok: string) => Promise<void>;
}) {
  const [pick, setPick] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  if (!registered) return <div className="acti-card acti-empty">Inscríbete en el evento para agendar reuniones 1 a 1 con otros socios.</div>;

  return (
    <div className="acti-stack" style={{ gap: 16 }}>
      <section className="acti-card">
        <h2>Mis reuniones</h2>
        {d.myMeetings.length === 0 ? <div className="acti-empty">Aún no tienes reuniones en la ronda.</div> : (
          <ul className="acti-list">
            {d.myMeetings.map((m) => (
              <li key={m.id} className="acti-between">
                <span>
                  <b style={{ fontWeight: 600 }}>{m.time}</b>{m.label ? ` · ${m.label}` : ""} — {m.counterpart.company}
                  {m.counterpart.title ? <span className="acti-small acti-muted"> · {m.counterpart.title}</span> : null}
                  {m.message ? <div className="acti-tiny acti-muted">«{m.message}»</div> : null}
                </span>
                <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                  <span className={`acti-tag ${MSTATUS[m.status]?.cls ?? ""}`}>{MSTATUS[m.status]?.label ?? m.status}</span>
                  {m.role === "invitado" && m.status === "solicitada" && (
                    <>
                      <button className="acti-btn sm" disabled={busy} onClick={() => act(`/api/acti/eventos/reuniones/${m.id}`, { action: "confirmar" }, "Reunión confirmada.")}>Confirmar</button>
                      <button className="acti-btn ghost sm" disabled={busy} onClick={() => act(`/api/acti/eventos/reuniones/${m.id}`, { action: "rechazar" }, "Le avisamos que no puedes.")}>No puedo</button>
                    </>
                  )}
                  {(m.status === "confirmada" || (m.status === "solicitada" && m.role === "solicitante")) && (
                    <button className="acti-btn ghost sm" disabled={busy} onClick={() => act(`/api/acti/eventos/reuniones/${m.id}`, { action: "cancelar" }, "Reunión cancelada.")}>Cancelar</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="acti-card">
        <h2>Agendar con otros socios</h2>
        <p className="acti-small acti-muted" style={{ marginTop: 0 }}>Solo se muestran los horarios en que ambos están libres. La otra empresa confirma la reunión.</p>
        {d.bookable.length === 0 ? <div className="acti-empty">No hay socios con horarios disponibles por ahora.</div> : (
          <ul className="acti-list">
            {d.bookable.map((b) => (
              <li key={b.regId} className="acti-stack" style={{ gap: 8 }}>
                <div><b style={{ fontWeight: 600 }}>{b.company}</b>{b.title ? <span className="acti-small acti-muted"> · {b.title}</span> : null}</div>
                <div className="acti-between" style={{ alignItems: "flex-end" }}>
                  <select style={{ maxWidth: 220 }} value={pick[b.regId] ?? ""} onChange={(ev) => setPick({ ...pick, [b.regId]: ev.target.value })} aria-label={`Horario con ${b.company}`}>
                    <option value="">Elige un horario</option>
                    {b.slots.map((s) => <option key={s.id} value={s.id}>{s.time}{s.label ? ` · ${s.label}` : ""}</option>)}
                  </select>
                  <input type="text" style={{ flex: 1, minWidth: 180 }} placeholder="Mensaje (opcional)" value={note[b.regId] ?? ""} onChange={(ev) => setNote({ ...note, [b.regId]: ev.target.value })} />
                  <button className="acti-btn sm" disabled={busy || !pick[b.regId]}
                    onClick={() => act(`/api/acti/eventos/${id}`, { action: "agendar", slotId: pick[b.regId], inviteeReg: b.regId, message: note[b.regId] ?? "" }, `Solicitud enviada a ${b.company}.`)}>
                    Solicitar reunión
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
