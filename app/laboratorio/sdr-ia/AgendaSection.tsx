"use client";

import { useEffect, useState } from "react";
import { IconCalendarEvent, IconCopy, IconLoader2, IconPlugConnected } from "@tabler/icons-react";

// Agenda real del cliente (dic-2026): el cliente comparte su Google Calendar
// con la cuenta de servicio de BullsEye y el agente consulta los horarios
// libres y agenda durante la llamada (herramientas webhook de ElevenLabs).

export type CalendarCfg = {
  calendarId: string; hostName: string; hostEmail: string; durationMin: number; meetingLink: string;
  daysAhead: number; startHour: number; endHour: number; updatedAt?: string;
};
export type CalendarLink = { agentId: string; connectedAt: string; connectedBy: string };
export type Booking = { at: string; inicio: string; etiqueta: string; nombre: string; empresa: string; cargo: string; mailed: boolean };
type Slot = { inicio: string; etiqueta: string; dia: string; franja: string };

const EMPTY: CalendarCfg = { calendarId: "", hostName: "", hostEmail: "", durationMin: 30, meetingLink: "", daysAhead: 6, startHour: 9, endHour: 18 };
const atCL = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/sdr-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

export default function AgendaSection(props: {
  clientId: string; clientName: string; hasAgent: boolean; serviceAccount: string | null;
  calendar: CalendarCfg | null; link: CalendarLink | null; bookings: Booking[];
}) {
  const [cfg, setCfg] = useState<CalendarCfg>(props.calendar ?? EMPTY);
  const [saved, setSaved] = useState<CalendarCfg | null>(props.calendar);
  const [link, setLink] = useState<CalendarLink | null>(props.link);
  const [slots, setSlots] = useState<{ total: number; proponer: Slot[]; slots: Slot[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  useEffect(() => {
    const isSimplex = props.clientName.toLowerCase().includes("simplex");
    setCfg(props.calendar ?? { ...EMPTY, hostName: isSimplex ? "Mario Ojeda" : "" });
    setSaved(props.calendar); setLink(props.link); setSlots(null); setError(null); setOk(null);
  }, [props.clientId, props.calendar, props.link, props.clientName]);

  const set = <K extends keyof CalendarCfg>(k: K, v: CalendarCfg[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const dirty = JSON.stringify({ ...cfg, updatedAt: undefined }) !== JSON.stringify({ ...(saved ?? EMPTY), updatedAt: undefined });

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(null); setOk(null);
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }
  const save = () => run("save", async () => {
    const j = await api({ action: "calendar_save", client_id: props.clientId, calendar: cfg });
    setCfg(j.calendar); setSaved(j.calendar); setOk("Agenda guardada.");
  });
  const test = () => run("test", async () => {
    if (dirty) { const j = await api({ action: "calendar_save", client_id: props.clientId, calendar: cfg }); setCfg(j.calendar); setSaved(j.calendar); }
    const j = await api({ action: "calendar_test", client_id: props.clientId });
    setSlots(j);
    setOk(j.total ? `Calendario leído: ${j.total} horarios libres en los próximos días hábiles.` : "Calendario leído, pero no hay horarios libres en la ventana.");
  });
  const connect = () => run("connect", async () => {
    if (dirty) { const j = await api({ action: "calendar_save", client_id: props.clientId, calendar: cfg }); setCfg(j.calendar); setSaved(j.calendar); }
    const j = await api({ action: "calendar_connect", client_id: props.clientId });
    setLink(j.calendarLink);
    setOk("Listo: el agente ya consulta la agenda real y agenda durante la llamada. Pruébalo en el navegador.");
  });

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2"><IconCalendarEvent size={18} /> 4. Agenda del cliente</h2>
        <p className="text-xs text-ink-muted mt-1">El agente propone dos horarios libres de verdad (uno de mañana y uno de tarde, desde mañana, días hábiles de Chile) y, cuando el prospecto elige y confirma su correo, bloquea el horario en el calendario y le manda la invitación por correo.</p>
      </div>

      {error && <div className="bg-danger-bg text-danger-fg text-sm rounded-lg px-3 py-2">{error}</div>}
      {ok && <div className="bg-success-bg text-success-fg text-sm rounded-lg px-3 py-2">{ok}</div>}

      <div className="rounded-lg bg-[#FAF9FD] border px-3 py-3 text-sm space-y-2">
        <div className="font-medium">Paso 1 · El cliente comparte su Google Calendar</div>
        <ol className="list-decimal pl-5 space-y-1 text-xs">
          <li>En Google Calendar (computador): Configuración → su calendario → «Compartir con personas o grupos específicos» → «Agregar personas».</li>
          <li>Pega este correo y elige el permiso <b>«Hacer cambios en eventos»</b>:</li>
        </ol>
        {props.serviceAccount ? (
          <div className="flex items-center gap-2">
            <code className="text-xs bg-white border rounded px-2 py-1 break-all">{props.serviceAccount}</code>
            <button className="btn-secondary !py-1" onClick={() => navigator.clipboard.writeText(props.serviceAccount!)}><IconCopy size={14} /> Copiar</button>
          </div>
        ) : <p className="text-xs text-danger-fg">Falta GOOGLE_SERVICE_ACCOUNT_JSON en Vercel.</p>}
        <p className="text-xs text-ink-muted">Si su empresa restringe compartir calendarios fuera del dominio, su administrador de Google Workspace debe permitirlo (Calendario → Opciones para compartir → externas: «Ver y editar»).</p>
      </div>

      <div className="space-y-2">
        <div className="font-medium text-sm">Paso 2 · Datos de la agenda</div>
        <div className="grid md:grid-cols-3 gap-2">
          <div><div className="text-xs text-ink-muted mb-1">Correo del calendario compartido</div><input className="input" placeholder="mario@simplex…" value={cfg.calendarId} onChange={(e) => set("calendarId", e.target.value)} /></div>
          <div><div className="text-xs text-ink-muted mb-1">Quién recibe la reunión</div><input className="input" placeholder="Mario Ojeda" value={cfg.hostName} onChange={(e) => set("hostName", e.target.value)} /></div>
          <div><div className="text-xs text-ink-muted mb-1">Copia de la invitación a (opcional)</div><input className="input" placeholder="Por defecto, el correo del calendario" value={cfg.hostEmail} onChange={(e) => set("hostEmail", e.target.value)} /></div>
          <div className="md:col-span-2"><div className="text-xs text-ink-muted mb-1">Link fijo de la reunión (Meet / Zoom / Teams, opcional)</div><input className="input" placeholder="https://meet.google.com/…" value={cfg.meetingLink} onChange={(e) => set("meetingLink", e.target.value)} /></div>
          <div><div className="text-xs text-ink-muted mb-1">Duración</div>
            <select className="input" value={cfg.durationMin} onChange={(e) => set("durationMin", Number(e.target.value))}>{[20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutos</option>)}</select>
          </div>
          <div><div className="text-xs text-ink-muted mb-1">Desde</div>
            <select className="input" value={cfg.startHour} onChange={(e) => set("startHour", Number(e.target.value))}>{Array.from({ length: 6 }, (_, i) => 7 + i).map((h) => <option key={h} value={h}>{h}:00</option>)}</select>
          </div>
          <div><div className="text-xs text-ink-muted mb-1">Hasta (fin de la última reunión)</div>
            <select className="input" value={cfg.endHour} onChange={(e) => set("endHour", Number(e.target.value))}>{Array.from({ length: 7 }, (_, i) => 14 + i).map((h) => <option key={h} value={h}>{h}:00</option>)}</select>
          </div>
          <div><div className="text-xs text-ink-muted mb-1">Días hábiles que ofrece</div>
            <select className="input" value={cfg.daysAhead} onChange={(e) => set("daysAhead", Number(e.target.value))}>{[3, 5, 6, 8, 10].map((d) => <option key={d} value={d}>próximos {d}</option>)}</select>
          </div>
        </div>
        <p className="text-xs text-ink-muted">Hora de Chile. Se deja 10 minutos libres antes y después de cada evento del calendario.</p>
        <div className="flex gap-2 flex-wrap">
          <button className="btn-secondary" onClick={save} disabled={!!busy || !cfg.calendarId}>{busy === "save" ? "Guardando…" : "Guardar"}</button>
          <button className="btn-secondary" onClick={test} disabled={!!busy || !cfg.calendarId}>{busy === "test" ? <><IconLoader2 className="animate-spin" size={16} /> Leyendo…</> : "Probar: ver horarios libres"}</button>
        </div>
        {slots && slots.total > 0 && (
          <div className="text-sm space-y-1">
            <div>El agente propondría: <b>{slots.proponer.map((s) => s.etiqueta).join(" o ")}</b></div>
            <details className="text-xs text-ink-muted"><summary className="cursor-pointer">Ver los {slots.total} horarios libres</summary>
              <ul className="mt-1 columns-2 md:columns-3">{slots.slots.map((s) => <li key={s.inicio}>{s.etiqueta}</li>)}</ul>
            </details>
          </div>
        )}
      </div>

      <div className="border-t pt-4 space-y-2">
        <div className="font-medium text-sm">Paso 3 · Conectar al agente</div>
        <p className="text-xs text-ink-muted">Crea en ElevenLabs las herramientas «consultar_disponibilidad» y «agendar_reunion» (con una clave secreta que genera la plataforma), las suma al agente y agrega al prompt cómo usarlas. Se puede repetir sin duplicar nada.</p>
        <div className="flex items-center gap-3 flex-wrap">
          <button className="btn-primary" onClick={connect} disabled={!!busy || !props.hasAgent || !cfg.calendarId}>
            <IconPlugConnected size={16} /> {busy === "connect" ? "Conectando…" : link ? "Volver a conectar" : "Conectar agenda al agente"}
          </button>
          {!props.hasAgent && <span className="text-xs text-ink-muted">Primero crea el agente (paso 3).</span>}
          {link && <span className="text-xs text-ink-muted">Conectada {atCL(link.connectedAt)}</span>}
        </div>
      </div>

      {props.bookings.length > 0 && (
        <div className="border-t pt-4">
          <div className="font-medium text-sm mb-2">Reuniones agendadas por el agente</div>
          <table className="w-full text-sm">
            <thead className="text-xs text-ink-muted"><tr><th className="text-left py-1">Reunión</th><th className="text-left py-1">Contacto</th><th className="text-left py-1">Agendada</th><th className="text-left py-1">Invitación</th></tr></thead>
            <tbody>{props.bookings.map((b) => (
              <tr key={`${b.at}-${b.inicio}`} className="border-t">
                <td className="py-1">{b.etiqueta}</td>
                <td className="py-1">{b.nombre}{b.cargo ? ` · ${b.cargo}` : ""}{b.empresa ? ` · ${b.empresa}` : ""}</td>
                <td className="py-1 text-xs text-ink-muted">{atCL(b.at)}</td>
                <td className="py-1 text-xs">{b.mailed ? "enviada" : "falló"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}
