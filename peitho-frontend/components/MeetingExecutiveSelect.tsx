"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ClientExecutive } from "@/lib/peithoBackend";

// Corrige a mano a qué ejecutivo del roster del cliente quedó vinculada esta
// reunión (23-09-2026, pedido explícito del usuario) — a diferencia de
// AssignClientForm/ManualContactForm (admin-only), esto lo puede usar
// CUALQUIER usuario "client" de esta empresa: el caso de uso es que el
// propio equipo del cliente corrija una reunión que el match automático
// dejó sin vincular o vinculó mal (ver matchClientExecutiveName en el
// backend).
export default function MeetingExecutiveSelect({
  meetingId,
  executives,
  initialExecutiveId,
  initialExtraIds = [],
}: {
  meetingId: string;
  executives: ClientExecutive[];
  initialExecutiveId: string | null;
  initialExtraIds?: string[];
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialExecutiveId ?? "");
  // Ejecutivos adicionales (22-12-2026, pedido de Ingri): una reunión puede
  // tener más de un responsable. El principal es el de arriba y es el que
  // cuenta en el Panel; los adicionales también reciben el análisis por
  // correo (ver meetingExecutives.ts en el backend).
  const [extras, setExtras] = useState<string[]>(initialExtraIds.filter((x) => x !== initialExecutiveId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleChange(next: string) {
    setValue(next);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/executive`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_executive_id: next || null }),
      });
      setExtras((prev) => prev.filter((x) => x !== next));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "No se pudo guardar");
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function toggleExtra(execId: string) {
    const next = extras.includes(execId) ? extras.filter((x) => x !== execId) : [...extras, execId];
    const previo = extras;
    setExtras(next);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${meetingId}/executive`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extra_executive_ids: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "No se pudo guardar");
        setExtras(previo);
        return;
      }
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const otros = executives.filter((exec) => exec.id !== value);

  return (
    <div className="pt-2">
      <p className="text-xs font-medium text-gray-500 mb-1">
        Corregir ejecutivo (si el nombre del excel no calzó con nadie del roster, o está mal)
      </p>
      <select
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        disabled={saving}
        className="text-sm border border-gray-200 rounded-lg px-3 py-1.5 bg-white disabled:opacity-50"
      >
        <option value="">Sin ejecutivo asignado</option>
        {executives.map((exec) => (
          <option key={exec.id} value={exec.id}>
            {exec.name}
          </option>
        ))}
      </select>
      {value && otros.length > 0 && (
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-gray-500 mb-1">
            Otros ejecutivos que también tomaron la reunión (reciben el análisis por correo)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {otros.map((exec) => (
              <label key={exec.id} className="flex items-center gap-1.5 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={extras.includes(exec.id)}
                  onChange={() => toggleExtra(exec.id)}
                  disabled={saving}
                />
                {exec.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}
