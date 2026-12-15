"use client";

import { useEffect, useRef, useState } from "react";
import { IconMicrophone, IconPhoneOff, IconLoader2 } from "@tabler/icons-react";

// Conversación de prueba con el agente desde el navegador (micrófono del
// computador). El servidor entrega una URL firmada de ElevenLabs que vence en
// minutos: la llave nunca llega al navegador. No necesita número de teléfono.

type Line = { role: "agent" | "user"; text: string };
type Session = { endSession: () => Promise<void> };

export default function BrowserTest({ clientId, contactName, company, title }: { clientId: string; contactName: string; company: string; title: string }) {
  const [status, setStatus] = useState<"idle" | "connecting" | "connected">("idle");
  const [mode, setMode] = useState<"speaking" | "listening">("listening");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => { session.current?.endSession().catch(() => {}); }, []);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [lines]);

  const start = async () => {
    setError(null);
    setLines([]);
    setStatus("connecting");
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = await fetch("/api/sdr-ia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "browser_session", client_id: clientId }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.signedUrl) throw new Error(j.error || `Error ${r.status}`);
      const { Conversation } = await import("@elevenlabs/client");
      session.current = await Conversation.startSession({
        signedUrl: j.signedUrl,
        dynamicVariables: { nombre: contactName.trim() || "Cote", empresa: company.trim() || "tu empresa", cargo: title.trim() || "sin cargo conocido" },
        onConnect: () => setStatus("connected"),
        onDisconnect: () => { setStatus("idle"); session.current = null; },
        onError: (message: string) => setError(message),
        onModeChange: ({ mode: m }: { mode: "speaking" | "listening" }) => setMode(m),
        onMessage: ({ message, source }: { message: string; source: "user" | "ai" }) => {
          if (message?.trim()) setLines((prev) => [...prev, { role: source === "ai" ? "agent" : "user", text: message }]);
        },
      });
    } catch (e) {
      const msg = (e as Error).message || String(e);
      setError(/Permission|NotAllowed/i.test(msg) ? "El navegador no dio permiso al micrófono. Actívalo en el candado de la barra de direcciones y vuelve a intentar." : msg);
      setStatus("idle");
      session.current = null;
    }
  };

  const stop = async () => {
    await session.current?.endSession().catch(() => {});
    session.current = null;
    setStatus("idle");
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {status === "idle" ? (
          <button className="btn-primary" onClick={start}><IconMicrophone size={16} /> Conversar con el agente</button>
        ) : (
          <button className="btn-secondary" onClick={stop}><IconPhoneOff size={16} /> Terminar</button>
        )}
        {status === "connecting" && <span className="text-sm text-ink-muted inline-flex items-center gap-1"><IconLoader2 className="animate-spin" size={14} /> Conectando…</span>}
        {status === "connected" && (
          <span className={`chip ${mode === "speaking" ? "bg-success-bg text-success-fg" : ""}`}>
            {mode === "speaking" ? "El agente está hablando" : "Te está escuchando"}
          </span>
        )}
      </div>
      {error && <div className="text-sm text-danger-fg bg-danger-bg rounded px-3 py-2">{error}</div>}
      {lines.length > 0 && (
        <div ref={logRef} className="max-h-72 overflow-y-auto rounded border p-3 space-y-2 text-sm">
          {lines.map((l, i) => (
            <div key={i}><span className="font-medium">{l.role === "agent" ? "Agente" : "Tú"}:</span> {l.text}</div>
          ))}
        </div>
      )}
    </div>
  );
}
