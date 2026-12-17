"use client";

// Botones del Reporte SDR 360 (lib/reporte360): ver la imagen con los datos
// de ahora y enviarlo en el momento a los destinatarios de la lista.
import { useState } from "react";
import { IconEye, IconLoader2, IconSend } from "@tabler/icons-react";

export default function EnviarReporte360() {
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function send() {
    if (!window.confirm("¿Enviar ahora el Reporte SDR 360 a los destinatarios de la lista? Cuenta como el envío de hoy (el de las 8:30 no se repite).")) return;
    setSending(true);
    setMsg(null);
    try {
      const res = await fetch("/api/reporte-sdr-360", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "No se pudo enviar");
      setMsg(`Enviado a ${(json.sent?.to ?? []).join(", ")}`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex items-center gap-3 flex-wrap">
      <a
        href="/api/reporte-sdr-360"
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border hover:bg-black/5 transition"
      >
        <IconEye size={15} /> Ver imagen de hoy
      </a>
      <button
        onClick={send}
        disabled={sending}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border hover:bg-black/5 transition disabled:opacity-50"
      >
        {sending ? <IconLoader2 size={15} className="animate-spin" /> : <IconSend size={15} />}
        Enviar ahora
      </button>
      {msg && <span className="text-xs text-ink-muted">{msg}</span>}
    </div>
  );
}
