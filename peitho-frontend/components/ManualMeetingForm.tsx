"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { ClientListItem } from "@/lib/peithoBackend";

function backendUrl(): string {
  return process.env.NEXT_PUBLIC_PEITHO_BACKEND_URL ?? "http://localhost:3001";
}

// Reunión que nunca pasó por Peitho (sin bot, sin evento de Calendar) pero
// cuya transcripción existe en un archivo (PDF, Word, texto) — pedido
// explícito del usuario (09-12-2026, caso real: SR Soluciones/AFP Modelo).
// Sube directo a peitho-backend, mismo motivo que DocumentUploadForm (límite
// de 4.5MB de una función serverless de Vercel para el proxy de Next.js).
export default function ManualMeetingForm({ clients }: { clients: ClientListItem[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [meetingId, setMeetingId] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("loading");
    setError(null);
    setMeetingId(null);

    try {
      const {
        data: { session },
      } = await supabaseBrowser().auth.getSession();

      const formData = new FormData(e.currentTarget);
      const res = await fetch(`${backendUrl()}/meetings/manual`, {
        method: "POST",
        headers: session ? { Authorization: `Bearer ${session.access_token}` } : undefined,
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "No se pudo crear la reunión");
        setStatus("error");
        return;
      }
      setMeetingId(data.id);
      setStatus("done");
      formRef.current?.reset();
    } catch (err) {
      console.error("Error creando la reunión manual", err);
      setError(
        err instanceof TypeError
          ? "No se pudo conectar con el servidor (posible bloqueo de red/CORS)."
          : "Ocurrió un error inesperado."
      );
      setStatus("error");
    }
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs text-gray-500 space-y-1">
          Cliente
          <select
            name="client_id"
            required
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          >
            <option value="">Elegir…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Fecha y hora de la reunión
          <input
            type="datetime-local"
            name="start_time"
            required
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Nombre del contacto
          <input
            type="text"
            name="contraparte"
            required
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Empresa del prospecto
          <input
            type="text"
            name="empresa_nombre"
            required
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Cargo del contacto (opcional)
          <input
            type="text"
            name="contacto_cargo"
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Industria del contacto (opcional)
          <input
            type="text"
            name="contacto_industria"
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Ejecutivo de BullsEye (opcional)
          <input
            type="text"
            name="ejecutivo"
            disabled={status === "loading"}
            className="w-full text-sm border border-gray-200 rounded-[9px] px-2.5 py-1.5 bg-white outline-none focus:border-[#62E0D8]"
          />
        </label>
        <label className="text-xs text-gray-500 space-y-1">
          Transcripción (PDF, Word o texto)
          <input
            type="file"
            name="transcript"
            required
            accept=".pdf,.docx,.doc,.txt,.rtf,.odt"
            disabled={status === "loading"}
            className="w-full text-sm block"
          />
        </label>
      </div>
      <button
        type="submit"
        disabled={status === "loading"}
        className="px-4 py-2 rounded-lg text-sm font-medium text-white disabled:opacity-50"
        style={{ background: "#251762" }}
      >
        {status === "loading" ? "Creando y analizando…" : "Crear reunión y analizar"}
      </button>
      {status === "done" && meetingId && (
        <p className="text-xs" style={{ color: "#1F8A5C" }}>
          Reunión creada — el análisis está corriendo en segundo plano, puede tardar uno o dos minutos.{" "}
          <Link href={`/reuniones/${meetingId}`} className="underline">
            Ver la reunión
          </Link>
          .
        </p>
      )}
      {status === "error" && <p className="text-xs text-red-600">{error}</p>}
    </form>
  );
}
