"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IconAlertTriangle, IconCalendarPlus, IconExternalLink, IconLoader2, IconRefresh } from "@tabler/icons-react";

// Formulario de reuniones: el mismo formulario que los SDR usaban en GitHub
// Pages (registrar una reunión nueva o actualizar una pendiente), dentro del
// portal. El HTML corre en un iframe aislado (sin allow-same-origin: no ve la
// sesión ni las APIs de la plataforma) y sigue escribiendo en la planilla por
// el Apps Script de siempre. Ver CLAUDE.md → "Formulario de reuniones".

// GitHub Pages redirige al portal; con ?respaldo=1 se queda allá (por si el
// portal falla).
const BACKUP_URL = "https://bullseye-automate.github.io/Hubspot-y-SDR-Dashboard/?respaldo=1";

type Payload = { html: string; source: "live" | "local"; sdrName: string | null; prefill?: { empresa: string; contacto: string | null } | null; prefillError?: string | null };

export default function FormularioReunionPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    setData(null);
    try {
      // Desde la ficha del Dashboard SDR: ?client_id=&sub=&hs=&ct= (empresa y contacto a precargar)
      const q = new URLSearchParams(window.location.search);
      const qs = new URLSearchParams();
      for (const k of ["client_id", "sub", "hs", "ct"]) { const v = q.get(k); if (v) qs.set(k, v); }
      const res = await fetch(`/api/sdr/formulario-reunion${qs.toString() ? `?${qs}` : ""}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "No se pudo cargar el formulario");
      setData(json);
      setNonce((n) => n + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  // El formulario pide el resumen con IA por postMessage (content/formulario-
  // reunion/bridge.js): la página llama a la API con la sesión y le devuelve
  // el resultado. Solo se atienden mensajes del iframe del formulario.
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow;
      if (!frame || e.source !== frame) return;
      const m = e.data || {};
      // Motivo obligatorio de «Reagendar» / «No» (bridge.js, sección 4).
      if (m.type === "be-form:motivo") {
        let ok = false;
        let error = "";
        try {
          const res = await fetch("/api/sdr/formulario-reunion/motivo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(m.data || {}),
          });
          const json = await res.json().catch(() => ({}));
          ok = res.ok && !!json.ok;
          if (!ok) error = json.error || `error ${res.status}`;
        } catch (err) {
          error = (err as Error).message || "sin conexión";
        }
        frame.postMessage({ type: "be-form:motivo-result", id: m.id, ok, error }, "*");
        return;
      }
      if (m.type !== "be-form:summary") return;
      let reply: Record<string, unknown>;
      try {
        const res = await fetch("/api/sdr/formulario-reunion/resumen", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(m.data || {}),
        });
        const json = await res.json().catch(() => ({}));
        reply = res.ok && json.ai ? { ai: json.ai } : { error: json.error || `error ${res.status}` };
      } catch (err) {
        reply = { error: (err as Error).message || "sin conexión" };
      }
      frame.postMessage({ type: "be-form:summary-result", id: m.id, ...reply }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <IconCalendarPlus size={26} className="text-[#251762]" />
          <div>
            <h1 className="text-xl font-semibold text-[#251762]">Formulario de reuniones</h1>
            <p className="text-sm text-gray-500">
              Registra una reunión agendada o actualiza el estado de una pendiente. Se guarda en la planilla de reuniones. No se
              permiten reuniones en feriados del país del prospecto.
              {data?.sdrName ? ` Responsable sugerido: ${data.sdrName}.` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="btn-secondary flex items-center gap-1 text-sm" title="Volver a cargar el formulario">
            <IconRefresh size={16} /> Recargar
          </button>
          <a href={BACKUP_URL} target="_blank" rel="noreferrer" className="btn-secondary flex items-center gap-1 text-sm">
            <IconExternalLink size={16} /> Formulario de respaldo
          </a>
        </div>
      </div>

      {data?.prefill && (
        <div className="rounded-lg border border-success-bg bg-success-bg/40 p-3 text-sm">
          Reunión desde la ficha: <b>{data.prefill.empresa}</b>{data.prefill.contacto ? <> · {data.prefill.contacto}</> : null}. Revisa los datos, elige fecha, hora y origen, y envía.
        </div>
      )}
      {data?.prefillError && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">No se pudieron precargar los datos de la ficha ({data.prefillError}). Completa el formulario a mano.</div>
      )}

      {data?.source === "local" && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          <IconAlertTriangle size={18} className="mt-0.5 shrink-0" />
          GitHub Pages no respondió: se muestra la copia guardada en la plataforma. Funciona igual, pero podría no tener el último cambio del formulario.
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          <IconAlertTriangle size={18} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {!data && !error && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <IconLoader2 size={18} className="animate-spin" /> Cargando formulario…
        </div>
      )}

      {data && (
        <div className="card p-0 overflow-hidden">
          <iframe
            key={nonce}
            ref={iframeRef}
            title="Formulario de reuniones"
            srcDoc={data.html}
            className="w-full block"
            style={{ height: "88vh", border: 0 }}
            // allow-forms: el envío pasa por el evento submit del formulario.
            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
            // Botón "Copiar para WhatsApp" del resumen.
            allow="clipboard-write"
          />
        </div>
      )}
    </div>
  );
}
