"use client";

import { useMemo } from "react";
import { IconInfoCircle } from "@tabler/icons-react";

export interface CeldaHeatmap {
  dia: number; // 0=Lunes ... 6=Domingo
  hora: number; // 0-23, hora de Chile
  llamadas: number;
  conectadas: number;
  tasa: number; // %, 0 si no hubo llamadas
}

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

// Con menos llamadas que esto en la celda, la tasa es ruido de muestra chica
// (ej. 1 de 1 = 100%) — se pinta en gris en vez de aportar al color.
const MIN_LLAMADAS_PARA_COLOR = 3;

function colorForTasa(tasa: number, llamadas: number): string {
  if (llamadas < MIN_LLAMADAS_PARA_COLOR) return "#f3f4f6";
  const clamped = Math.max(0, Math.min(100, tasa));
  const alpha = 0.12 + (clamped / 100) * 0.78;
  return `rgba(16, 163, 127, ${alpha.toFixed(2)})`;
}

function textColorFor(tasa: number, llamadas: number): string {
  if (llamadas < MIN_LLAMADAS_PARA_COLOR) return "#9ca3af";
  return tasa >= 55 ? "#ffffff" : "#111827";
}

// Escala relativa (Modo Demo): el color se reparte entre la peor y la
// mejor tasa del propio mapa (rojo → ámbar → verde), en vez de 0–100 %, para
// que se vean de verdad los mejores horarios. Las celdas con pocas llamadas
// quedan en gris.
const MIN_LLAMADAS_RELATIVA = 10;
type Escala = { lo: number; hi: number };

function colorRelativo(tasa: number, llamadas: number, e: Escala): { bg: string; fg: string } {
  if (llamadas < MIN_LLAMADAS_RELATIVA) return { bg: "#f3f4f6", fg: "#9ca3af" };
  const t = e.hi > e.lo ? Math.max(0, Math.min(1, (tasa - e.lo) / (e.hi - e.lo))) : 0.5;
  const hue = t < 0.5 ? 4 + 41 * (t * 2) : 45 + 97 * ((t - 0.5) * 2);
  const fuerza = Math.abs(t - 0.5) * 2; // 0 en el medio, 1 en los extremos
  const light = 90 - fuerza * (t >= 0.5 ? 52 : 38);
  return { bg: `hsl(${hue.toFixed(0)}, 68%, ${light.toFixed(0)}%)`, fg: light < 62 ? "#ffffff" : "#111827" };
}

function percentil(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const v = [...xs].sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.max(0, Math.round(q * (v.length - 1))))];
}

export default function MapaCalorHorarios({
  heatmap,
  totalLlamadas,
  escalaRelativa = false,
}: {
  heatmap: CeldaHeatmap[];
  totalLlamadas: number;
  escalaRelativa?: boolean;
}) {
  const minLlamadas = escalaRelativa ? MIN_LLAMADAS_RELATIVA : MIN_LLAMADAS_PARA_COLOR;
  const escala = useMemo<Escala>(() => {
    const tasas = heatmap.filter((c) => c.llamadas >= MIN_LLAMADAS_RELATIVA).map((c) => c.tasa);
    return { lo: percentil(tasas, 0.1), hi: percentil(tasas, 0.9) };
  }, [heatmap]);
  const celdaColor = (c: CeldaHeatmap) =>
    escalaRelativa
      ? colorRelativo(c.tasa, c.llamadas, escala)
      : { bg: colorForTasa(c.tasa, c.llamadas), fg: textColorFor(c.tasa, c.llamadas) };
  const grid = useMemo(() => {
    const g: CeldaHeatmap[][] = Array.from({ length: 7 }, (_, dia) =>
      Array.from({ length: 24 }, (_, hora) => ({ dia, hora, llamadas: 0, conectadas: 0, tasa: 0 }))
    );
    for (const c of heatmap) {
      g[c.dia][c.hora] = c;
    }
    return g;
  }, [heatmap]);

  // Oculta horas sin ninguna llamada en toda la semana (ej. madrugada) para
  // no mostrar un grid lleno de columnas vacías.
  const horasConDatos = useMemo(() => {
    const horas: number[] = [];
    for (let h = 0; h < 24; h++) {
      const total = grid.reduce((acc, dia) => acc + dia[h].llamadas, 0);
      if (total > 0) horas.push(h);
    }
    return horas;
  }, [grid]);

  const mejores = useMemo(() => {
    return [...heatmap]
      .filter((c) => c.llamadas >= minLlamadas)
      .sort((a, b) => b.tasa - a.tasa || b.llamadas - a.llamadas)
      .slice(0, 5);
  }, [heatmap, minLlamadas]);

  if (totalLlamadas === 0 || horasConDatos.length === 0) {
    return <div className="flex items-center justify-center py-8 text-ink-muted">No hay datos disponibles</div>;
  }

  return (
    <div className="space-y-4">
      {mejores.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mejores.map((c, i) => (
            <div
              key={`${c.dia}-${c.hora}`}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs"
            >
              <span className="font-semibold text-emerald-700">#{i + 1}</span>
              <span className="text-gray-700">
                {DIAS[c.dia]} {String(c.hora).padStart(2, "0")}:00
              </span>
              <span className="text-emerald-700 font-medium">{c.tasa.toFixed(0)}%</span>
              <span className="text-gray-400">({c.llamadas} llamadas)</span>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <table
          className="border-separate w-full min-w-[720px]"
          style={{ borderSpacing: 4, tableLayout: "fixed" }}
        >
          <colgroup>
            <col style={{ width: 110 }} />
            {horasConDatos.map((h) => (
              <col key={h} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="text-xs text-ink-muted font-medium text-left pr-2 sticky left-0 bg-white" />
              {horasConDatos.map((h) => (
                <th key={h} className="text-xs text-ink-muted font-medium text-center px-1 pb-1">
                  {String(h).padStart(2, "0")}h
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DIAS.map((diaLabel, dia) => (
              <tr key={dia}>
                <td className="text-sm text-gray-700 font-medium pr-2 whitespace-nowrap sticky left-0 bg-white">
                  {diaLabel}
                </td>
                {horasConDatos.map((hora) => {
                  const celda = grid[dia][hora];
                  const color = celdaColor(celda);
                  return (
                    <td
                      key={hora}
                      className="text-center align-middle rounded-lg"
                      style={{ height: 52, backgroundColor: color.bg }}
                      title={`${diaLabel} ${String(hora).padStart(2, "0")}:00 — ${celda.llamadas} llamadas, ${celda.conectadas} conectadas (${celda.llamadas > 0 ? celda.tasa.toFixed(0) : 0}%)`}
                    >
                      <span className="text-sm font-medium" style={{ color: color.fg }}>
                        {celda.llamadas > 0 ? `${celda.tasa.toFixed(0)}%` : ""}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {escalaRelativa ? (
        <div className="flex items-center gap-3 flex-wrap text-xs text-ink-muted">
          <span>Peor horario</span>
          <span
            className="h-3 w-48 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, hsl(4,68%,52%), hsl(25,68%,74%), hsl(45,68%,90%), hsl(94,68%,64%), hsl(142,68%,38%))",
            }}
          />
          <span>Mejor horario</span>
          <span className="text-ink-muted">
            (de {escala.lo.toFixed(0)}% a {escala.hi.toFixed(0)}% de conexión; en gris, menos de {MIN_LLAMADAS_RELATIVA}{" "}
            llamadas)
          </span>
        </div>
      ) : (
      <div className="flex items-center gap-2 text-xs text-ink-muted">
        <IconInfoCircle size={14} className="shrink-0" />
        Celdas en gris: menos de {MIN_LLAMADAS_PARA_COLOR} llamadas en ese horario (muestra insuficiente para
        confiar en la tasa). El color va de más pálido (tasa baja) a verde intenso (tasa alta) — pasa el mouse
        sobre una celda para ver el detalle.
      </div>
      )}
    </div>
  );
}
