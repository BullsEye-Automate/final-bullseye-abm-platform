import { normalizeSdrName as norm } from "@/lib/sdrAnalytics";

// Cartera por SDR (23-dic-2026, pedido de Ingri): el arrastre que trae cada SDR
// en la cuenta BullsEye según HubSpot, y su conversión. Cálculo puro. El estado
// es el de hoy: HubSpot no dice por qué etapas pasó antes cada empresa.
export type Registro = { id: string; estado: string; sdr: string; titular: string; empresa?: string };
export type GrupoEmpresa = "asignada" | "gestion" | "seguimiento" | "reunion" | "sinFit" | "otras";
export type GrupoContacto = "seguimiento" | "porLlamar" | "reunion" | "otros";
export type FilaSdr = {
  sdr: string; activo: boolean | null;          // null = la Maestra no lo dice
  empresas: number; contactos: number;
  e: Record<GrupoEmpresa, number>; c: Record<GrupoContacto, number>;
  estadosE: [string, number][]; estadosC: [string, number][];
};
export const SIN_SDR = "Sin SDR asignado";
export const GRUPOS_E: [GrupoEmpresa, string][] = [["asignada", "Asignadas"], ["gestion", "En gestión"], ["seguimiento", "En seguimiento"], ["reunion", "Con reunión"], ["sinFit", "Sin contactos fit"], ["otras", "Otras"]];

export function grupoEmpresa(estado: string): GrupoEmpresa {
  const t = norm(estado);
  if (t === "asignada") return "asignada";
  if (t.includes("contactos fit")) return "sinFit";
  if (t.includes("reunion") || t === "clientes") return "reunion";
  if (t === "en seguimiento") return "seguimiento";
  if (t === "en gestion" || t === "gestionada por linkedin") return "gestion";
  return "otras"; // no califica, no interesados, sin comunicación, retomar, nutrir…
}
export function grupoContacto(estado: string): GrupoContacto {
  const t = norm(estado);
  if (t === "hacer seguimiento") return "seguimiento";
  if (["por llamar", "hot calling", "buscar"].includes(t)) return "porLlamar";
  if (t === "reunion agendada") return "reunion";
  return "otros";
}

// Conversión: de lo que ya se trabajó (todo menos lo que aún no se empieza), cuánto tiene reunión
const tasa = (a: number, b: number) => (b > 0 ? a / b : null);
export const trabajadas = (f: FilaSdr) => f.empresas - f.e.asignada;
export const gestionados = (f: FilaSdr) => f.contactos - f.c.porLlamar;
export const tasas = (f: FilaSdr) => ({ trabajo: tasa(trabajadas(f), f.empresas), empresas: tasa(f.e.reunion, trabajadas(f)), contactos: tasa(f.c.reunion, gestionados(f)) });

const vacia = (sdr: string, activo: boolean | null): FilaSdr => ({ sdr, activo, empresas: 0, contactos: 0, e: { asignada: 0, gestion: 0, seguimiento: 0, reunion: 0, sinFit: 0, otras: 0 }, c: { seguimiento: 0, porLlamar: 0, reunion: 0, otros: 0 }, estadosE: [], estadosC: [] });
const orden = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]);

// Fuera las que hoy son de otro cliente; sin titular se cuentan. El contacto sin
// SDR toma el de su empresa.
export function armar(empresas: Registro[], contactos: Registro[], quien: (sdr: string) => { nombre: string; activo: boolean | null }) {
  const mia = (r: Registro) => !r.titular.trim() || r.titular.split(";").some((x) => norm(x) === "bullseye");
  const filas = new Map<string, FilaSdr>(), eE = new Map<string, Map<string, number>>(), eC = new Map<string, Map<string, number>>();
  const fila = (raw: string) => {
    const q = raw.trim() ? quien(raw.trim()) : { nombre: SIN_SDR, activo: null };
    if (!filas.has(q.nombre)) { filas.set(q.nombre, vacia(q.nombre, q.activo)); eE.set(q.nombre, new Map()); eC.set(q.nombre, new Map()); }
    return filas.get(q.nombre)!;
  };
  const suma = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const sdrDe = new Map(empresas.map((x) => [x.id, x.sdr]));
  const conEstado = empresas.filter((x) => x.estado), propias = conEstado.filter(mia), cts = contactos.filter(mia);
  for (const x of propias) { const f = fila(x.sdr); f.empresas++; f.e[grupoEmpresa(x.estado)]++; suma(eE.get(f.sdr)!, x.estado); }
  for (const x of cts) { const f = fila(x.sdr.trim() || sdrDe.get(x.empresa ?? "") || ""); f.contactos++; f.c[grupoContacto(x.estado)]++; suma(eC.get(f.sdr)!, x.estado); }
  const lista = [...filas.values()].map((f) => ({ ...f, estadosE: orden(eE.get(f.sdr)!), estadosC: orden(eC.get(f.sdr)!) }))
    .sort((a, b) => Number(a.sdr === SIN_SDR) - Number(b.sdr === SIN_SDR) || b.empresas - a.empresas || b.contactos - a.contactos);
  return { filas: lista, total: sumar(lista), deOtro: { empresas: conEstado.length - propias.length, contactos: contactos.length - cts.length } };
}
export function sumar(filas: FilaSdr[]): FilaSdr {
  const t = vacia("Total", null);
  for (const f of filas) {
    t.empresas += f.empresas; t.contactos += f.contactos;
    for (const k of Object.keys(t.e) as GrupoEmpresa[]) t.e[k] += f.e[k];
    for (const k of Object.keys(t.c) as GrupoContacto[]) t.c[k] += f.c[k];
  }
  return t;
}
export type CarteraSdr = ReturnType<typeof armar> & { at: string };
