import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { addDays } from "@/lib/celulasSdr/calendar";
import { delNegocio } from "./reuniones";
import { INICIO_SDR, SDR_VENTAS, type Seguimiento } from "./rules";

// Vista «Resultados» (24-dic-2026, pedido de Cote): score de llamadas, reuniones
// agendadas, propuestas enviadas y cierres, separados por quién agendó la
// reunión (Pame y Mati). Reglas puras; las lecturas están en resultadosServer.ts.
export const OTROS = "Otras personas", SIN_REUNION = "Sin reunión registrada";
export const FILAS = [...SDR_VENTAS, OTROS, SIN_REUNION];
const VIGENCIA = 180; // días hacia atrás en que una reunión explica una propuesta

export type FilaPlanilla = { id: string; empresa: string | null; contacto_nombre: string | null; fecha_agendamiento: string | null; fecha_reunion: string | null; realizado: string | null; responsable: string | null };
export type Item = { id: string; seg: string | null; empresa: string; fecha: string; detalle: string };
export type FilaResultado = { quien: string; reuniones: Item[]; propuestas: Item[]; cierres: Item[] };
export type Llamadas = { quien: string; llamadas: number; evaluadas: number; score: number | null };

const llaves = new Map(SDR_VENTAS.map((n) => [resolveSdrKey(n), n]));
export const grupo = (nombre: string) => llaves.get(resolveSdrKey(nombre)) ?? OTROS;
const agendada = (f: FilaPlanilla) => (f.fecha_agendamiento ?? f.fecha_reunion ?? "").slice(0, 10);

// La reunión que originó el negocio: la primera agendada en los 180 días antes
// de la propuesta o el cierre; si no hay, la última anterior. Una reunión de
// seguimiento posterior no le quita el negocio a quien lo trajo.
export function origen(s: Pick<Seguimiento, "empresa" | "contacto">, filas: FilaPlanilla[], hasta: string): FilaPlanilla | null {
  const l = filas.filter((f) => f.responsable?.trim() && agendada(f) && agendada(f) <= hasta && delNegocio(s, { empresa: f.empresa ?? "", contacto: f.contacto_nombre ?? "" }))
    .sort((a, b) => agendada(a).localeCompare(agendada(b)));
  return l.find((f) => agendada(f) >= addDays(hasta, -VIGENCIA)) ?? l[l.length - 1] ?? null;
}

export function resultados(segs: Seguimiento[], filas: FilaPlanilla[], desde: string, hasta: string): FilaResultado[] {
  const out = new Map(FILAS.map((quien) => [quien, { quien, reuniones: [], propuestas: [], cierres: [] } as FilaResultado]));
  const en = (d: string) => !!d && d >= desde && d <= hasta, vistos = new Set<string>();
  for (const f of filas) if (en(agendada(f))) {
    const quien = f.responsable?.trim() ?? "", g = quien ? grupo(quien) : OTROS;
    out.get(g)!.reuniones.push({ id: f.id, seg: null, empresa: f.empresa?.trim() || "Sin empresa", fecha: agendada(f), detalle: g === OTROS ? quien || "Sin responsable" : "" });
  }
  const sumar = (tipo: "propuestas" | "cierres", s: Seguimiento, fecha: string) => {
    // Un negocio con dos seguimientos cuenta una vez
    const k = `${tipo}|${s.empresa.trim().toLowerCase()}|${fecha}`;
    if (!en(fecha) || vistos.has(k)) return;
    vistos.add(k);
    const o = s.agendo ? null : origen(s, filas, s.propuesta || fecha), g = s.agendo || (o ? grupo(o.responsable!) : SIN_REUNION);
    out.get(out.has(g) ? g : OTROS)![tipo].push({ id: `${tipo}-${s.id}`, seg: s.id, empresa: s.empresa, fecha, detalle: s.agendo ? "Asignado a mano" : o ? `Agendó ${o.responsable!.trim()}` : "" });
  };
  for (const s of segs) {
    if (s.propuesta) sumar("propuestas", s, s.propuesta);
    if (s.estado === "cerrado" && s.cierre === "Ganado") sumar("cierres", s, s.cerradoEl);
  }
  for (const f of out.values()) for (const k of ["reuniones", "propuestas", "cierres"] as const) f[k].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return [...out.values()];
}

type Dia = { d: string; s: string; c: string | null; calls: number };
type Eval = { d: string; s: string; c: string | null; score: number };
const media = (l: number[]) => (l.length ? Math.round(l.reduce((t, n) => t + n, 0) / l.length) : null);
// Score de Allo (0 a 100) en la cuenta BullsEye. Pame y Mati cuentan desde que parten.
export function llamadas(calls: Dia[], evals: Eval[], cuenta: string): { filas: Llamadas[]; total: Llamadas } {
  const una = (quien: string, es: (s: string) => boolean): Llamadas => {
    const vale = (x: { d: string; s: string; c: string | null }) => x.c === cuenta && es(x.s) && (grupo(x.s) === OTROS || x.d >= INICIO_SDR), suyas = evals.filter(vale);
    return { quien, llamadas: calls.filter(vale).reduce((t, d) => t + d.calls, 0), evaluadas: suyas.length, score: media(suyas.map((e) => e.score)) };
  };
  return { filas: [...SDR_VENTAS, OTROS].map((q) => una(q, (s) => grupo(s) === q)), total: una("Total", () => true) };
}
