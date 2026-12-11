// Costos de IA agrupados por área, proceso, grupo (proceso del inventario),
// dueño, cliente y llave. Lógica pura: la usa /api/admin/ai-usage/costos y
// sus tests. Las filas anteriores a la migración 20261201 no traen área ni
// proceso: se clasifican por function_name (classifyFunction).

import { AI_PROCESSES, EXTERNAL_PROCESSES, classifyFunction, type AiProcessDef } from "@/lib/aiProcesses";

const ALL_DEFS: Record<string, AiProcessDef> = { ...AI_PROCESSES, ...EXTERNAL_PROCESSES };
const defOf = (p: string): AiProcessDef | undefined => ALL_DEFS[p];

export type UsageRow = {
  created_at: string;
  client_id: string | null;
  function_name: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number | string;
  metadata: Record<string, unknown> | null;
  area?: string | null;
  proceso?: string | null;
  dueno?: string | null;
  key_name?: string | null;
  cache_read_tokens?: number | null;
  cache_creation_tokens?: number | null;
  // Filas ya agregadas (Peitho llega sumado por proceso, llave y cliente):
  // cuántas llamadas representa la fila. Sin el campo = 1.
  calls?: number;
};

type Agg = { calls: number; cost: number; input: number; output: number; cacheRead: number };
const empty = (): Agg => ({ calls: 0, cost: 0, input: 0, output: 0, cacheRead: 0 });

export type GroupRow = Agg & { key: string; label: string; share: number };
export type ProcesoRow = GroupRow & { area: string; dueno: string; grupo: string };
export type GrupoRow = GroupRow & { area: string; dueno: string; unidad: string | null; units: number; costPerUnit: number | null };

export type CostReport = {
  from: string;
  to: string;
  total: Agg;
  sinCliente: number;          // costo sin cliente identificado
  sinClasificar: number;       // costo de function_name que no está en el registro
  byArea: GroupRow[];
  byProceso: ProcesoRow[];
  byGrupo: GrupoRow[];
  byDueno: GroupRow[];
  byCliente: GroupRow[];
  byKey: GroupRow[];
};

// Procesos donde cada llamada procesa una unidad (para filas antiguas sin
// metadata.units). Los de lote (fit de empresas, cargos, filtros) usan
// metadata.companies / metadata.titles.
const BATCH_PROCESSES = new Set<string>(["pros_fit_empresas", "pros_contactos_cargos", "pros_filtros_traduccion", "pros_filtros_industrias"]);

export function unitsOf(row: UsageRow, proceso: string): number {
  const m = row.metadata ?? {};
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const explicit = n(m.units) ?? n(m.companies) ?? n(m.titles) ?? n(m.num_contacts);
  if (explicit != null) return explicit;
  const def = defOf(proceso);
  if (!def?.unidad || BATCH_PROCESSES.has(proceso)) return 0;
  return 1;
}

// Tokens leídos de caché: la columna o, si el logger guardó con las columnas
// antiguas, metadata.cache_read_tokens.
function cacheReadOf(r: UsageRow): number {
  if (r.cache_read_tokens != null) return r.cache_read_tokens;
  const m = r.metadata?.cache_read_tokens;
  return typeof m === "number" ? m : 0;
}

function add(map: Map<string, Agg>, key: string, row: UsageRow, cost: number) {
  const a = map.get(key) ?? empty();
  a.calls += row.calls ?? 1;
  a.cost += cost;
  a.input += row.input_tokens ?? 0;
  a.output += row.output_tokens ?? 0;
  a.cacheRead += cacheReadOf(row);
  map.set(key, a);
}

function rows(map: Map<string, Agg>, total: number, label: (k: string) => string = (k) => k): GroupRow[] {
  return [...map.entries()]
    .map(([key, a]) => ({ key, label: label(key), ...a, share: total ? a.cost / total : 0 }))
    .sort((x, y) => y.cost - x.cost);
}

export function buildCostReport(
  data: UsageRow[],
  opts: { from: string; to: string; clientNames: Record<string, string> }
): CostReport {
  const total = empty();
  const area = new Map<string, Agg>();
  const proceso = new Map<string, Agg>();
  const procMeta = new Map<string, { area: string; dueno: string; grupo: string }>();
  const grupo = new Map<string, Agg>();
  const grupoUnits = new Map<string, number>();
  const dueno = new Map<string, Agg>();
  const cliente = new Map<string, Agg>();
  const key = new Map<string, Agg>();
  let sinCliente = 0;
  let sinClasificar = 0;

  for (const r of data) {
    const cost = Number(r.cost_usd) || 0;
    const c = classifyFunction(r.function_name);
    // Proceso: el guardado en la fila si sigue en el registro; si se renombró
    // (ej. sdr_senales_llamadas → pros_senales_llamadas), por function_name.
    const p = r.proceso && defOf(r.proceso) ? r.proceso : defOf(c.proceso) ? c.proceso : r.proceso ?? c.proceso;
    const def = defOf(p);
    const meta = {
      // Área y dueño = los vigentes del registro (si un proceso cambia de área o
      // de dueño, su historial se muestra con los nuevos); lo guardado en la
      // fila solo cuenta si el proceso ya no está en el registro.
      area: def?.area ?? r.area ?? c.area,
      dueno: def?.dueno ?? r.dueno ?? c.dueno,
      grupo: def?.grupo ?? c.grupo,
    };
    procMeta.set(p, meta);
    total.calls += r.calls ?? 1; total.cost += cost; total.input += r.input_tokens ?? 0; total.output += r.output_tokens ?? 0; total.cacheRead += cacheReadOf(r);
    add(area, meta.area, r, cost);
    add(proceso, p, r, cost);
    add(grupo, meta.grupo, r, cost);
    grupoUnits.set(meta.grupo, (grupoUnits.get(meta.grupo) ?? 0) + unitsOf(r, p));
    add(dueno, meta.dueno, r, cost);
    add(cliente, r.client_id ?? "sin_cliente", r, cost);
    // Llave: la columna, o metadata.key_name si el logger tuvo que guardar con
    // las columnas antiguas. Sin ninguna = filas anteriores al registro por llave.
    const keyName = r.key_name ?? (typeof r.metadata?.key_name === "string" ? (r.metadata.key_name as string) : null);
    add(key, keyName ?? "ANTHROPIC_API_KEY (antes del registro por llave)", r, cost);
    if (!r.client_id) sinCliente += cost;
    if (meta.area === "Sin clasificar") sinClasificar += cost;
  }

  const t = total.cost;
  // Descripción y unidad del grupo: las del primer proceso del registro con ese grupo.
  const grupoDef = new Map<string, { label: string; unidad: string | null; area: string; dueno: string }>();
  for (const d of Object.values(ALL_DEFS)) {
    if (!grupoDef.has(d.grupo)) grupoDef.set(d.grupo, { label: d.descripcion, unidad: null, area: d.area, dueno: d.dueno });
    const g = grupoDef.get(d.grupo)!;
    if (!g.unidad && d.unidad) g.unidad = d.unidad;
  }

  return {
    from: opts.from,
    to: opts.to,
    total,
    sinCliente,
    sinClasificar,
    byArea: rows(area, t),
    byProceso: rows(proceso, t, (k) => defOf(k)?.descripcion ?? k).map((r) => ({ ...r, ...procMeta.get(r.key)! })),
    byGrupo: rows(grupo, t, (k) => grupoDef.get(k)?.label ?? k).map((r) => {
      const g = grupoDef.get(r.key);
      const units = grupoUnits.get(r.key) ?? 0;
      const unidad = g?.unidad ?? null;
      return {
        ...r,
        area: g?.area ?? procMetaFor(procMeta, r.key, "area"),
        dueno: g?.dueno ?? procMetaFor(procMeta, r.key, "dueno"),
        unidad,
        units,
        costPerUnit: unidad && units > 0 ? r.cost / units : null,
      };
    }),
    byDueno: rows(dueno, t),
    byCliente: rows(cliente, t, (k) => (k === "sin_cliente" ? "Sin cliente" : opts.clientNames[k] ?? k)),
    byKey: rows(key, t),
  };
}

function procMetaFor(m: Map<string, { area: string; dueno: string; grupo: string }>, grupo: string, f: "area" | "dueno"): string {
  for (const v of m.values()) if (v.grupo === grupo) return v[f];
  return "—";
}

// Inicio del mes en curso en hora de Chile, como instante UTC.
export function chileMonthStart(now = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", year: "numeric", month: "2-digit" })
      .formatToParts(now).map((p) => [p.type, p.value])
  );
  // Medianoche del día 1 en Chile: se prueba con el offset de ese momento.
  const guess = new Date(`${parts.year}-${parts.month}-01T00:00:00Z`);
  const offsetMin = tzOffsetMinutes(guess, "America/Santiago");
  return new Date(guess.getTime() - offsetMin * 60_000);
}

function tzOffsetMinutes(at: Date, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at).map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - at.getTime()) / 60_000);
}
