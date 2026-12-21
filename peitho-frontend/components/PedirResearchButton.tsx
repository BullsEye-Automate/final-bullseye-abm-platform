"use client";

import { useState } from "react";

// "Pedir research completo" (18-12-2026, pedido de Ingri): en el link
// público, quien no tiene acceso a Peitho no puede apretar "Complementar
// research". Esto le avisa por correo a BullsEye (ver
// routes/publicResearch.ts en el backend). Solo se muestra mientras el
// research es la copia del informe (pre_brief.solo_informe).
export default function PedirResearchButton({ token }: { token: string }) {
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [estado, setEstado] = useState<"idle" | "enviando" | "listo" | "error">("idle");

  async function pedir() {
    setEstado("enviando");
    try {
      const res = await fetch(`/api/public/research/${encodeURIComponent(token)}/solicitar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, correo }),
      });
      setEstado(res.ok ? "listo" : "error");
    } catch {
      setEstado("error");
    }
  }

  if (estado === "listo") {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
        <p className="text-sm font-semibold text-gray-900">Listo, le avisamos a BullsEye</p>
        <p className="text-sm text-gray-500 mt-1">Te van a dar acceso o completar el research de esta reunión.</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 space-y-3">
      <div>
        <p className="text-sm font-semibold text-gray-900">¿Quieres el research completo?</p>
        <p className="text-sm text-gray-500 mt-1">
          Suma competidores, experiencia del contacto, preguntas clave e hilos abiertos. Pídelo y le avisamos a
          BullsEye.
        </p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-xs font-medium text-gray-500">
          Tu nombre (opcional)
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            maxLength={120}
            className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900"
          />
        </label>
        <label className="text-xs font-medium text-gray-500">
          Tu correo (opcional)
          <input
            type="email"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            maxLength={200}
            className="mt-1 w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-900"
          />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={pedir}
          disabled={estado === "enviando"}
          className="px-4 py-2 rounded-xl text-sm font-semibold text-white transition disabled:opacity-50"
          style={{ background: "#251762" }}
        >
          {estado === "enviando" ? "Enviando…" : "Pedir research completo"}
        </button>
        {estado === "error" && <p className="text-xs text-red-600">No se pudo enviar. Intenta de nuevo en un rato.</p>}
      </div>
    </div>
  );
}
