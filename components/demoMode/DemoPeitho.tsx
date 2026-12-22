"use client";

import { useMemo, useState } from "react";
import { IconSparkles } from "@tabler/icons-react";
import { demoPulsoDataset, DEMO_CLIENT_NAME } from "@/lib/demoMode/pulso";

// Modo Demo → Oportunidades → Peitho: reuniones del cliente ficticio con el
// formato de Peitho (pasadas con análisis y futuras con research). Datos de
// ejemplo armados en el navegador; no consulta el backend de Peitho.
const dmy = (s: string) => `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;

export default function DemoPeitho() {
  const [tab, setTab] = useState<"pasadas" | "futuras">("pasadas");
  const { past, future, names, cos } = useMemo(() => {
    const ds = demoPulsoDataset();
    const names = new Map(ds.client.contacts.map((c) => [String(c.id), c] as const));
    const cos = new Map(ds.client.companies.map((c) => [String(c.id), c] as const));
    const ms = [...ds.client.meetings].sort((a, b) => b.fecha.localeCompare(a.fecha));
    return { past: ms.filter((m) => m.st === "Realizada"), future: ms.filter((m) => m.st === "Pendiente" || m.st === "Reprogramada").reverse(), names, cos };
  }, []);
  // Predicción de éxito de Peitho (1 a 5) a partir de la probabilidad de cierre
  const score = (prob?: number, res?: string) => (prob != null ? Math.max(1, Math.min(5, Math.round(prob / 20))) : res === "Oportunidad" ? 4 : 3);
  const scored = past.map((m) => score(m.prob, m.res));
  const avg = scored.reduce((s, x) => s + x, 0) / Math.max(1, scored.length);
  const opp = past.filter((m) => m.res === "Oportunidad").length;

  return (
    <div className="space-y-6 max-w-7xl">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">Oportunidades</div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <IconSparkles size={22} style={{ color: "#62E0D8" }} /> Peitho
          </h1>
          <p className="text-sm text-ink-muted mt-1">Feedback automático de las reuniones de {DEMO_CLIENT_NAME}.</p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full" style={{ background: "#E1F5EE", color: "#0F6E56" }}>Datos de ejemplo</span>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Reuniones analizadas" value={String(past.length)} sub="con transcripción y análisis" />
        <Tile label="Predicción de éxito" value={`${avg.toLocaleString("es-CL", { maximumFractionDigits: 1 })} / 5`} sub="promedio de las reuniones" />
        <Tile label="Con oportunidad" value={String(opp)} sub={`${Math.round((opp / Math.max(1, past.length)) * 100)}% de las realizadas`} />
        <Tile label="Próximas reuniones" value={String(future.length)} sub="con research previo listo" />
      </div>

      <div className="flex gap-2">
        <button className={tab === "pasadas" ? "btn-primary py-1.5 text-sm" : "btn-secondary py-1.5 text-sm"} onClick={() => setTab("pasadas")}>Reuniones pasadas</button>
        <button className={tab === "futuras" ? "btn-primary py-1.5 text-sm" : "btn-secondary py-1.5 text-sm"} onClick={() => setTab("futuras")}>Reuniones futuras</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="py-2 pr-3">Fecha</th>
              <th className="py-2 pr-3">Empresa</th>
              <th className="py-2 pr-3">Contacto</th>
              <th className="py-2 pr-3">Cargo</th>
              {tab === "pasadas" ? (
                <>
                  <th className="py-2 pr-3">Predicción</th>
                  <th className="py-2 pr-3">Necesidad detectada</th>
                  <th className="py-2 pr-3">Resultado</th>
                </>
              ) : (
                <>
                  <th className="py-2 pr-3">Hora</th>
                  <th className="py-2 pr-3">Research</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {(tab === "pasadas" ? past : future).map((m) => {
              const ct = names.get(String(m.ct));
              const co = cos.get(String(m.co));
              const sc = score(m.prob, m.res);
              return (
                <tr key={String(m.id)}>
                  <td className="py-2 pr-3 whitespace-nowrap">{dmy(m.fecha)}</td>
                  <td className="py-2 pr-3 font-medium">{co?.n}</td>
                  <td className="py-2 pr-3">{ct?.n}</td>
                  <td className="py-2 pr-3 text-ink-muted">{ct?.cargo}</td>
                  {tab === "pasadas" ? (
                    <>
                      <td className="py-2 pr-3">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: sc >= 4 ? "#E1F5EE" : "#FAEEDA", color: sc >= 4 ? "#0F6E56" : "#854F0B" }}>{sc} / 5</span>
                      </td>
                      <td className="py-2 pr-3 text-ink-muted">{m.need}</td>
                      <td className="py-2 pr-3">{m.res}</td>
                    </>
                  ) : (
                    <>
                      <td className="py-2 pr-3">{m.hora}</td>
                      <td className="py-2 pr-3">
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={{ background: "#E1F5EE", color: "#0F6E56" }}>Listo</span>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card">
      <div className="label">{label}</div>
      <div className="text-3xl font-bold mt-1" style={{ color: "#1A1733" }}>{value}</div>
      <div className="text-xs text-ink-muted mt-1">{sub}</div>
    </div>
  );
}
