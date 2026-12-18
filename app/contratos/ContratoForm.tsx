"use client";

// Formulario de contrato (crear y editar). Listas cerradas como desplegables,
// fechas con selector de fecha, números positivos; la API valida lo mismo
// (validateContrato en lib/contratos/schema.ts).
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import { calcular, hoyChile } from "@/lib/contratos/compute";
import { FIELDS, fmtFecha, GROUPS, validateContrato, type ContratoData, type GroupKey } from "@/lib/contratos/schema";
import { SemaforoTag } from "./ui";

export default function ContratoForm({ id, version, initial }: { id?: string; version?: number; initial?: ContratoData }) {
  const router = useRouter();
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const f of FIELDS) o[f.key] = initial?.[f.key] == null ? "" : String(initial[f.key]);
    return o;
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const preview = useMemo(() => calcular(validateContrato(vals, { partial: true }).data, hoyChile()), [vals]);

  const save = async () => {
    const { errors: e } = validateContrato(vals);
    setErrors(e);
    if (Object.keys(e).length) { setMsg("Revisa los campos marcados."); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(id ? `/api/contratos/${encodeURIComponent(id)}` : "/api/contratos", {
        method: id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { version, data: vals } : { data: vals }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErrors(j.errors ?? {}); setMsg(j.error ?? "No se pudo guardar"); return; }
      router.push(`/contratos/${encodeURIComponent(id ?? j.id)}`);
      router.refresh();
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      {(Object.keys(GROUPS) as GroupKey[]).map((g) => (
        <section key={g} className="card p-4">
          <h2 className="font-semibold text-[#140F3D] mb-3">{GROUPS[g]}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.filter((f) => f.group === g).map((f) => {
              const err = errors[f.key];
              const common = { id: `f-${f.key}`, className: `input w-full ${err ? "border-danger-fg" : ""}`, value: vals[f.key],
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setVals({ ...vals, [f.key]: e.target.value }) };
              return (
                <label key={f.key} htmlFor={common.id} className={`flex flex-col gap-1 text-xs text-ink-muted ${f.kind === "longtext" ? "sm:col-span-2 lg:col-span-3" : ""}`}>
                  {f.label}{f.key === "cliente" && " *"}
                  {f.kind === "select" ? (
                    <select {...common}><option value="">Sin dato</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
                  ) : f.kind === "longtext" ? (
                    <textarea {...common} rows={3} />
                  ) : (
                    <input {...common} type={f.kind === "date" ? "date" : f.kind === "int" || f.kind === "number" ? "number" : f.kind === "url" ? "url" : "text"}
                      min={f.kind === "int" ? 0 : undefined} step={f.kind === "number" ? "any" : f.kind === "int" ? 1 : undefined}
                      placeholder={f.kind === "url" ? "https://…" : undefined} />
                  )}
                  {err && <span className="text-danger-fg">{err}</span>}
                </label>
              );
            })}
          </div>
          {g === "fechas" && (
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-muted">
              <span>Término: <b className="text-ink">{fmtFecha(preview.fechaTermino)}</b></span>
              <span>Límite para avisar: <b className="text-ink">{fmtFecha(preview.fechaLimiteAviso)}</b></span>
              <span>Semáforo: <SemaforoTag s={preview.semaforo} /></span>
              {preview.alertaRespaldo && <span className="text-[#B5265A]">{preview.alertaRespaldo}</span>}
            </div>
          )}
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primary inline-flex items-center gap-1" disabled={busy} onClick={save}>
          {busy && <IconLoader2 size={16} className="animate-spin" />} {id ? "Guardar cambios" : "Crear contrato"}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => router.back()}>Cancelar</button>
        {msg && <span className="text-sm text-danger-fg">{msg}</span>}
      </div>
    </div>
  );
}
