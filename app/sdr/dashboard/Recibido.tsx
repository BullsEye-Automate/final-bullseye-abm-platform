"use client";

// Mi día → «Recibido» del correo diario de compromisos (22-dic-2026, pedido de
// Ingri). El botón del correo abre esta página con ?recibido=1 y aquí se confirma
// con un clic. Ingri ve además quién confirmó hoy, a qué hora y quién falta.
import { useCallback, useEffect, useState } from "react";
import { IconCheck, IconLoader2, IconMailCheck, IconRefresh } from "@tabler/icons-react";
import { useClient } from "@/lib/clientContext";
import { shortDay, type ReceiptRow } from "@/lib/dashboardSdr/compromisos";

type Res = { mine: { day: string; email: string; sent: boolean; at: string | null }; list: ReceiptRow[] | null };
const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-CL", { timeZone: "America/Santiago", hour: "numeric", minute: "2-digit", hour12: false });

export default function Recibido() {
  const { demoMode } = useClient();
  const [d, setD] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fromMail, setFromMail] = useState(false);

  const call = useCallback(async (method: "GET" | "POST") => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/sdr/compromisos/recibido", { method });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setD(j);
      if (method === "POST") setFromMail(true); // deja a la vista la hora que quedó
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }, []);
  useEffect(() => {
    if (demoMode) return;
    if (new URLSearchParams(window.location.search).get("recibido") === "1") setFromMail(true);
    call("GET");
  }, [call, demoMode]);
  if (demoMode) return null;

  const m = d?.mine, list = d?.list, missing = list?.filter((x) => !x.at) ?? [], done = list?.filter((x) => x.at) ?? [];
  return (
    <>
      {m?.sent && !m.at && (
        <section className="card flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm">¿Recibiste el correo de hoy, <b>{shortDay(m.day)}</b>, con tus reuniones y compromisos?</p>
          <button type="button" disabled={busy} onClick={() => call("POST")} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-brand text-white disabled:opacity-50">
            {busy ? <IconLoader2 size={16} className="animate-spin" /> : <IconCheck size={16} />} Recibido
          </button>
        </section>
      )}
      {fromMail && m?.at && <p className="text-sm text-success-fg flex items-center gap-1.5"><IconCheck size={16} /> Quedó confirmado hoy a las {hour(m.at)}.</p>}
      {fromMail && m && !m.sent && !list && <p className="text-sm text-ink-muted">Hoy no hay un correo por confirmar para {m.email}.</p>}
      {err && <p className="text-sm text-danger-fg">{err}</p>}

      {list && (
        <section className="card space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-base font-semibold flex items-center gap-2"><IconMailCheck size={18} className="text-brand" /> Correo de hoy{list.length ? `: confirmaron ${done.length} de ${list.length}` : ""}</h2>
            <button type="button" disabled={busy} onClick={() => call("GET")} className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-black/5 flex items-center gap-1 disabled:opacity-50">{busy ? <IconLoader2 size={12} className="animate-spin" /> : <IconRefresh size={12} />} Actualizar</button>
          </div>
          {!list.length && <p className="text-sm text-ink-muted">Hoy todavía no sale el correo.</p>}
          {missing.length > 0 && <p className="text-sm"><b className="text-warning-fg">{missing.length === 1 ? "Falta" : "Faltan"} {missing.length}:</b> {missing.map((x) => x.name).join(", ")}</p>}
          {done.length > 0 && (
            <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 text-sm">
              {done.map((x) => <li key={x.email} className="py-1 flex justify-between gap-3 border-b"><span>{x.name}</span><span className="tabular-nums text-success-fg">{hour(x.at!)}</span></li>)}
            </ul>
          )}
          {list.length > 0 && <p className="text-xs text-ink-muted">Confirmar muestra que vieron el correo, no que hicieron las llamadas.</p>}
        </section>
      )}
    </>
  );
}
