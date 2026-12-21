"use client";

// Llamadas de Allo → HubSpot propio del cliente (lib/dashboardSdr/alloHsCalls.ts):
// última corrida, «Subir llamadas ahora» y las llamadas que no calzaron con un
// contacto (para revisar a mano). Se muestra en Asignación de cuentas cuando el
// cliente elegido tiene la sincronización activa.
import { useCallback, useEffect, useState } from "react";
import { IconLoader2, IconPhoneCall } from "@tabler/icons-react";
import type { SyncRun } from "@/lib/dashboardSdr/alloHsCalls";

const fmt = (v: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(v));

export default function AlloHsCallsCard({ clientId }: { clientId: string }) {
  const [runs, setRuns] = useState<SyncRun[] | null>(null);
  const [canRun, setCanRun] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/sdr/llamadas-hubspot");
    if (!r.ok) return;
    const j = await r.json();
    const c = (j.clients ?? []).find((x: any) => x.client.id === clientId);
    setRuns(c ? c.runs : null);
    setCanRun(!!j.canRun);
  }, [clientId]);
  useEffect(() => { setRuns(null); load(); }, [load]);

  async function runNow() {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/sdr/llamadas-hubspot?client_id=${clientId}`, { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      const x: SyncRun | undefined = j.runs?.[0];
      setMsg(x ? (x.error ? x.error : `Listo: ${x.created} llamada${x.created === 1 ? "" : "s"} nueva${x.created === 1 ? "" : "s"} en HubSpot.`) : "Este cliente no tiene la sincronización activa.");
      await load();
    } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  if (runs === null) return null; // cliente sin la sincronización activa
  const last = runs[0];
  return (
    <section className="card space-y-2">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-sm font-semibold flex items-center gap-1.5"><IconPhoneCall size={16} className="text-brand" /> Llamadas de Allo en el HubSpot del cliente</h2>
        {canRun && <button onClick={runNow} disabled={busy} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border hover:bg-black/5 disabled:opacity-50">{busy && <IconLoader2 size={14} className="animate-spin" />} Subir llamadas ahora</button>}
      </div>
      <p className="text-xs text-ink-muted">Lunes a viernes a las 14:00 y 20:00 (Chile) las llamadas de las líneas de Allo del cliente se registran en su HubSpot, en el contacto (buscado por teléfono) y su empresa, con el nombre del SDR en el título.</p>
      {msg && <div className="text-sm">{msg}</div>}
      {!last ? <div className="text-sm text-ink-muted">Aún no hay corridas.</div> : (
        <div className="text-sm space-y-1">
          <div>Última corrida {fmt(last.at)} · {last.calls} llamadas del {last.from} al {last.to} · <b>{last.created}</b> registradas · {last.already} ya estaban · {last.unmatched} sin contacto · {last.errors} con error{last.timedOut ? " · quedó a medias (sigue en la próxima)" : ""}</div>
          {last.error && <div className="text-danger-fg">{last.error}</div>}
          {!!last.errorSample.length && <div className="text-danger-fg text-xs">{last.errorSample[0]}</div>}
          {!!last.unmatchedSample.length && (
            <details>
              <summary className="cursor-pointer text-xs text-ink-muted">Llamadas sin contacto en HubSpot ({last.unmatched}): revisar si el teléfono está bien cargado</summary>
              <table className="mt-1 w-full text-xs">
                <thead><tr className="text-left text-ink-muted"><th className="py-1">Fecha</th><th>SDR</th><th>Teléfono</th><th>Nombre / empresa según Allo</th></tr></thead>
                <tbody>{last.unmatchedSample.map((u, i) => <tr key={i} className="border-t"><td className="py-1">{fmt(u.date)}</td><td>{u.sdr || "—"}</td><td>…{u.tail}</td><td>{[u.name, u.company].filter(Boolean).join(" · ") || "—"}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
