"use client";

// Mi día → «Compromisos de tus llamadas» (22-dic-2026, pedido de Ingri): lo que
// el SDR acordó en sus llamadas según los «Próximos pasos» de Allo, y el correo
// de la mañana con lo mismo (lib/dashboardSdr/compromisos.ts y compromisosMail.ts).
// Solo Ingri ve los controles del correo.
import { useCallback, useEffect, useState } from "react";
import { IconLoader2, IconMail, IconPhoneCall, IconRefresh } from "@tabler/icons-react";
import { useClient } from "@/lib/clientContext";
import { shortDay, type Pending } from "@/lib/dashboardSdr/compromisos";

type Item = Omit<Pending, "phone" | "line"> & { client: string | null };
type Res = {
  at: string; warnings: string[]; canManage: boolean; mail: { mode: "apagado" | "activo"; by: string | null; at: string | null } | null;
  pending: { today: Item[]; late: Item[]; undated: Item[]; next: Item[] } | null;
};
type Plan = { at: string; warnings: string[]; rows: { name: string; email: string; meetings: number; today: number; late: number; undated: number; subject: string; send: boolean; why?: string }[] };
const API = "/api/sdr/compromisos";
const BTN = "text-xs px-2.5 py-1.5 rounded-lg border bg-white hover:bg-black/5 disabled:opacity-50";

export default function Compromisos({ sdr, name }: { sdr: string; name: string }) {
  const { demoMode } = useClient();
  const [d, setD] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>("load");
  const [msg, setMsg] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);

  const load = useCallback(async (fresh: boolean, alive: () => boolean = () => true) => {
    setBusy("load"); setErr(null);
    try {
      const r = await fetch(`${API}?sdr=${encodeURIComponent(sdr)}${fresh ? "&fresh=1" : ""}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      if (alive()) setD(j);
    } catch (e) { if (alive()) setErr((e as Error).message); } finally { if (alive()) setBusy(null); }
  }, [sdr]);
  useEffect(() => {
    if (demoMode) return;
    let on = true;
    setD(null); setMsg(null); setAll(false);
    load(false, () => on);
    return () => { on = false; };
  }, [load, demoMode]);
  // El botón del correo llega con #compromisos: baja hasta aquí y muestra la lista completa
  const loaded = !!d;
  useEffect(() => {
    if (!loaded || window.location.hash !== "#compromisos") return;
    setAll(true);
    document.getElementById("compromisos")?.scrollIntoView({ block: "start" });
  }, [loaded]);
  if (demoMode) return null;

  const post = async (key: string, body: Record<string, unknown>, ok: (j: any) => void) => {
    setBusy(key); setMsg(null);
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      ok(j);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };
  const on = d?.mail?.mode === "activo";
  const toggle = () => {
    if (!on && !window.confirm("¿Activar el correo diario? Desde el próximo día hábil, a las 8:30, cada SDR activo recibirá sus reuniones de hoy por confirmar y sus compromisos.")) return;
    post("mode", { action: "mode", mode: on ? "apagado" : "activo" }, (j) => setD((x) => (x ? { ...x, mail: j.mail } : x)));
  };

  const review = async () => {
    setBusy("plan"); setMsg(null);
    try {
      const r = await fetch(`${API}?plan=1`), j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setPlan(j);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(null); }
  };
  const toSend = plan?.rows.filter((r) => r.send) ?? [];
  const sendToday = () => {
    if (!window.confirm(`¿Enviar ahora los correos de hoy a ${toSend.length} SDR?\n\n${toSend.map((r) => r.name).join(", ")}`)) return;
    post("today", { action: "today" }, (j) => {
      setMsg(j.skipped ? `No se envió: ${j.skipped}.` : `Enviados: ${j.sent.length}.${j.errors.length ? ` Fallaron: ${j.errors.map((e: { to: string; error: string }) => `${e.to} (${e.error})`).join(", ")}.` : ""}`);
      review();
    });
  };

  const p = d?.pending;
  const groups: [string, Item[], string][] = p ? [["Hoy", p.today, "text-success-fg"], ["Vencidos, sin una llamada posterior", p.late, "text-danger-fg"], ["Sin fecha exacta", p.undated, "text-ink-muted"], ["Próximos", p.next, "text-ink-muted"]] : [];
  return (
    <section id="compromisos" className="card space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-base font-semibold flex items-center gap-2"><IconPhoneCall size={18} className="text-brand" /> Compromisos de tus llamadas</h2>
        <button type="button" onClick={() => load(true)} disabled={!!busy} className={`${BTN} flex items-center gap-1`}>{busy === "load" ? <IconLoader2 size={12} className="animate-spin" /> : <IconRefresh size={12} />} Releer Allo</button>
      </div>
      <p className="text-xs text-ink-muted">Salen de los «Próximos pasos» que Allo anota en cada llamada. Se quitan cuando vuelves a llamar, agendas la reunión o completas o reprogramas su tarea en HubSpot.</p>
      {err && <p className="text-sm text-danger-fg">{err}</p>}
      {d?.warnings.map((w) => <p key={w} className="text-xs text-warning-fg">{w}</p>)}
      {busy === "load" && !d && <p className="text-sm text-ink-muted flex items-center gap-2"><IconLoader2 size={14} className="animate-spin" /> Leyendo las llamadas del último mes; la primera vez del día puede tardar un par de minutos.</p>}
      {d && !p && <p className="text-sm text-ink-muted">Sin compromisos pendientes en las llamadas del último mes.</p>}
      {groups.map(([label, list, tone]) => {
        if (!list.length) return null;
        const show = label === "Sin fecha exacta" && !all ? list.slice(0, 5) : list;
        return (
          <div key={label}>
            <div className={`text-xs font-semibold uppercase tracking-wide mt-2 ${tone}`}>{label} ({list.length})</div>
            <ul className="divide-y">
              {show.map((x) => (
                <li key={x.id} className="py-2">
                  <div className="text-sm"><b className="tabular-nums">{x.day ? `${label === "Hoy" ? "" : shortDay(x.day)} ${x.time ?? (label === "Hoy" ? "Sin hora" : "")}`.trim() : ""}</b> <span className="font-medium">{x.contact ?? "Contacto sin nombre"}</span> <span className="text-ink-muted">{[x.company, x.client].filter(Boolean).join(" · ")}</span></div>
                  <div className="text-sm">{x.action}</div>
                  <div className="text-xs text-ink-muted">Llamada del {shortDay(x.callDay)}{x.said && !(x.day && x.time) ? ` · La nota dice: «${x.said}»` : ""}{x.note ? ` · ${x.note}` : ""}{x.otherAt ? " · En HubSpot hay actividad posterior" : ""}</div>
                </li>
              ))}
            </ul>
            {show.length < list.length && <button type="button" onClick={() => setAll(true)} className="text-xs text-brand hover:underline">Ver los {list.length}</button>}
          </div>
        );
      })}
      {d?.canManage && (
        <div className="border-t pt-3 mt-2 flex items-center gap-2 flex-wrap text-sm">
          <IconMail size={16} className="text-brand" />
          <span><b>Correo diario a los SDR:</b> {on ? "activo, a las 8:30 de lunes a viernes hábiles" : "apagado"}</span>
          <a href={`${API}?sdr=${encodeURIComponent(sdr)}&html=1`} target="_blank" rel="noopener noreferrer" className={BTN}>Ver el de {name.split(" ")[0]}</a>
          <button type="button" disabled={!!busy} onClick={() => post("test", { action: "test", sdr }, (j) => setMsg(`Prueba enviada solo a ${j.to}.`))} className={BTN}>{busy === "test" ? "Enviando…" : "Enviarme una prueba"}</button>
          <button type="button" disabled={!!busy} onClick={toggle} className={BTN}>{on ? "Apagar" : "Activar envío diario"}</button>
          <button type="button" disabled={!!busy} onClick={review} className={BTN}>{busy === "plan" ? "Revisando…" : "Revisar los de hoy"}</button>
          {plan && (
            <div className="basis-full overflow-x-auto">
              <table className="w-full text-xs"><thead><tr className="text-left text-ink-muted"><th className="py-1 pr-3">SDR</th><th className="pr-3">Correo</th><th className="pr-3">Asunto</th><th className="pr-3">Reuniones</th><th className="pr-3">Hoy</th><th className="pr-3">Vencidos</th><th className="pr-3">Sin fecha</th><th>Envío</th></tr></thead>
                <tbody>{plan.rows.map((r) => <tr key={r.email} className={`border-t ${r.send ? "" : "text-ink-muted"}`}><td className="py-1 pr-3 font-medium">{r.name}</td><td className="pr-3">{r.email}</td><td className="pr-3">{r.send ? r.subject : "—"}</td><td className="pr-3">{r.meetings}</td><td className="pr-3">{r.today}</td><td className="pr-3">{r.late}</td><td className="pr-3">{r.undated}</td><td>{r.send ? "Le toca" : r.why}</td></tr>)}</tbody></table>
              {plan.warnings.map((w) => <p key={w} className="text-xs text-warning-fg">{w}</p>)}
              {on && toSend.length > 0 && <button type="button" disabled={!!busy} onClick={sendToday} className={`${BTN} mt-2`}>{busy === "today" ? "Enviando…" : `Enviar los de hoy ahora (${toSend.length})`}</button>}
            </div>
          )}
          <span className="basis-full text-xs text-ink-muted">El correo lleva además sus reuniones de hoy por confirmar: las que siguen en «Pendiente» en la planilla. En Simplex salen al marcarlas reconfirmadas.</span>
        </div>
      )}
      {msg && <p className="text-sm text-ink-muted">{msg}</p>}
    </section>
  );
}
