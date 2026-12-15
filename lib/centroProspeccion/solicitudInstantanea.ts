import { supabaseAdmin } from "@/lib/supabase";
import { readDoc, writeDoc } from "@/lib/centroProspeccion/store";
import { loadClientLinks } from "@/lib/centroProspeccion/portalLink";
import { buscarEmpresas, type FoundCompany } from "@/lib/centroProspeccion/buscarEmpresas";

// Listado de empresas al instante (dic-2026, pedido de BullsEye: las
// prospectoras esperaban hasta el siguiente horario de la tarea programada).
// Al enviar una solicitud «Listado de empresas», el navegador llama a
// POST /api/centro/solicitudes/buscar una vez por tanda (≤ 60 empresas, ~3 min
// máx.) hasta completar la cantidad: cada tanda busca en nuestra base de
// HubSpot y en la de Lemlist con el ICP + los criterios (buscarEmpresas),
// agrega las filas a resultados/<id> y deja el avance en la solicitud.
// - Completa → «lista», con historial del cliente (igual que la tarea).
// - Bases agotadas antes de completar → queda «pendiente» con lo encontrado y
//   progreso.baseAgotada: la tarea programada (cada hora) completa con la web.
// - Si se cierra el navegador a medias, queda «en_proceso» con el cursor y la
//   tarea programada la retoma pasados 50 minutos.

export const TIPO_LISTADO = "Listado de empresas";
const COLS = ["Empresa", "Sitio web", "LinkedIn de la empresa", "País", "Industria", "Tamaño aproximado (empleados)", "Calce ICP (%)", "Por qué encaja", "Fuente"];
const STALE_MS = 50 * 60_000;

type Progreso = { hechas?: number; total?: number; cursor?: string | null; via?: string; revisadas?: number; ocultas?: number; baseAgotada?: boolean };

export const normEmp = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[.,;:()'"´`]/g, " ")
  .replace(/\b(s ?a ?c|s ?a ?s|s ?a|spa|s ?p ?a|ltda|limitada|eirl|inc|llc|ltd|sociedad anonima|s de r ?l|de c ?v|cia|y cia)\b/g, " ")
  .replace(/[^a-z0-9&]+/g, " ").trim();

const pick = (d: Record<string, string>, re: RegExp) => Object.entries(d).find(([k]) => re.test(k.toLowerCase()))?.[1] ?? "";

function toRow(c: FoundCompany): string[] {
  return [
    c.empresa, c.sitio_web ?? "", c.linkedin ?? "",
    pick(c.datos, /pa[ií]s|country/), pick(c.datos, /industr/), pick(c.datos, /emplead|tama/),
    String(c.fit), c.revisar ? `${c.por_que} (Revisar: ${c.revisar})` : c.por_que, c.fuente,
  ];
}

// Nombres de empresa del adjunto (lista de referencia «parecidas a»)
async function referenceNames(id: string, partes: number): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < Math.min(partes, 10) && out.length < 40; i++) {
    const d = await readDoc("adjuntos", `${id}-${i}`);
    if (!d) break;
    const cols = (d.data.columnas as string[]) ?? [];
    const rows = (d.data.filas as unknown[][]) ?? [];
    let k = cols.findIndex((c) => /empresa|raz[oó]n|compa|nombre|company|cuenta/i.test(String(c)));
    if (k < 0) k = 0;
    for (const r of rows) { const v = String(r?.[k] ?? "").trim(); if (v) out.push(v); if (out.length >= 40) break; }
  }
  return out;
}

async function addHistorial(clienteId: string, solicitudId: string, names: string[], by: string) {
  if (!names.length) return;
  const { count } = await supabaseAdmin().from("centro_docs").select("doc_id", { count: "exact", head: true })
    .eq("collection", "historial").eq("data->>clienteId", clienteId);
  const k = count ?? 0;
  const fecha = new Date().toISOString().slice(0, 10);
  await writeDoc({
    collection: "historial", docId: `${clienteId}-${k}`, mode: "set", by, source: "portal",
    data: { clienteId, parte: k, empresas: names.map((n) => [normEmp(n), n, fecha, `solicitud ${solicitudId}`]), actualizado: new Date().toISOString() },
  });
}

export type TandaResult = {
  estado: "lista" | "en_proceso" | "pendiente" | "omitida";
  hechas: number; total: number; nuevas: number; seguir: boolean; mensaje: string;
};

export async function runTanda(id: string, by: string, deadline: number): Promise<TandaResult> {
  const sol = await readDoc("solicitudes", id);
  if (!sol) throw new Error("La solicitud no existe");
  const s = sol.data;
  const pg = (s.progreso ?? {}) as Progreso;
  const skip = (mensaje: string): TandaResult => ({ estado: "omitida", hechas: pg.hechas ?? 0, total: pg.total ?? 0, nuevas: 0, seguir: false, mensaje });

  if (s.tipo !== TIPO_LISTADO) return skip("Solo los listados de empresas se buscan al instante");
  const estado = String(s.estado ?? "");
  if (estado === "revision") return skip("Espera la aprobación de tu líder por su consumo alto");
  if (estado !== "pendiente" && estado !== "en_proceso") return skip("La solicitud ya no está abierta");
  if (pg.baseAgotada) return skip("Nuestras bases ya se revisaron; la tarea programada completa con búsqueda web");
  const fresh = Date.now() - new Date(String(s.actualizado ?? 0)).getTime() < STALE_MS;
  if (estado === "en_proceso" && pg.via !== "portal" && fresh) return skip("La tarea programada la está trabajando en este momento");

  const links = await loadClientLinks();
  const client = links.byFicha.get(String(s.clienteId ?? ""));
  if (!client) return skip("El cliente no está vinculado al portal: la atiende la tarea programada con búsqueda web");

  const total = Math.min(Math.max(1, Number(s.cantidad) || 0), s.aprobada ? 400 : 200);

  // Marca la solicitud como tomada antes de buscar (si la tarea la tomó recién, no la pisa)
  const now = () => new Date().toISOString();
  const claim = await writeDoc({
    collection: "solicitudes", docId: id, mode: "update", ifVersion: sol.version, by, source: "portal",
    data: { estado: "en_proceso", actualizado: now(), progreso: { ...pg, hechas: pg.hechas ?? 0, total, via: "portal" } },
  });
  if (claim.status !== "ok") return skip("Otra persona o la tarea programada tomó la solicitud recién");

  const prev = pg.via === "portal" ? await readDoc("resultados", id) : null;
  const rows: string[][] = prev ? ((prev.data.filas as string[][]) ?? []) : [];
  const seen = new Set(rows.map((r) => normEmp(r[0])));
  const parecidas = s.adjunto ? await referenceNames(id, Number((s.adjunto as { partes?: number }).partes) || 0) : [];
  const criterios = [String(s.titulo ?? ""), String(s.detalle ?? "")].filter(Boolean).join(". ").slice(0, 1200);

  const r = await buscarEmpresas(supabaseAdmin(), client.id, {
    cantidad: Math.min(60, total - rows.length), criterios, parecidasA: parecidas, cursor: pg.cursor ?? null, deadline,
  });
  const nuevas = r.empresas.filter((c) => { const k = normEmp(c.empresa); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  rows.push(...nuevas.map(toRow));
  const hechas = Math.min(rows.length, total);
  const finalRows = rows.slice(0, total);
  const revisadas = (pg.revisadas ?? 0) + r.revisadas;
  const ocultas = (pg.ocultas ?? 0) + r.ocultas_ya_trabajadas;
  const done = hechas >= total;
  const agotado = !done && r.agotado;

  if (finalRows.length) {
    await writeDoc({
      collection: "resultados", docId: id, mode: "set", by, source: "portal",
      data: {
        columnas: COLS, filas: finalRows, generado: now(),
        resumen: `Listado armado al instante desde nuestra base de empresas de HubSpot y la base de empresas de Lemlist, con el ICP de ${client.name} y los criterios de la solicitud. Solo empresas nuevas para el cliente con calce ICP de 60% o más.`,
      },
    });
  }

  const cur = await readDoc("solicitudes", id);
  const nota = `${fmt(hechas)} empresas desde nuestras bases (HubSpot y Lemlist) · ${fmt(revisadas)} candidatas revisadas · ${fmt(ocultas)} descartadas por ya trabajadas`;
  let patch: Record<string, unknown>;
  let out: TandaResult;
  if (done) {
    patch = { estado: "lista", entregado: now(), resultadoCount: hechas, notaEntrega: `${nota}. Entregado al instante desde el portal.`, progreso: { hechas, total, via: "portal", revisadas, ocultas } };
    out = { estado: "lista", hechas, total, nuevas: nuevas.length, seguir: false, mensaje: `Listo: ${fmt(hechas)} empresas` };
  } else if (agotado) {
    patch = {
      estado: "pendiente", resultadoCount: hechas,
      notaEntrega: `${nota}. Nuestras bases no alcanzan las ${fmt(total)} pedidas con estos criterios: ya puedes descargar lo encontrado y la tarea programada completa el resto con búsqueda web en su próxima ronda.`,
      progreso: { hechas, total, via: "portal", revisadas, ocultas, baseAgotada: true },
    };
    out = { estado: "pendiente", hechas, total, nuevas: nuevas.length, seguir: false, mensaje: hechas ? `${fmt(hechas)} de ${fmt(total)} desde nuestras bases; el resto lo completa la búsqueda web` : "Nuestras bases no tienen empresas con estos criterios: la atiende la búsqueda web" };
  } else {
    patch = { estado: "en_proceso", resultadoCount: hechas, progreso: { hechas, total, cursor: r.cursor, via: "portal", revisadas, ocultas } };
    out = { estado: "en_proceso", hechas, total, nuevas: nuevas.length, seguir: true, mensaje: `${fmt(hechas)} de ${fmt(total)}` };
  }
  await writeDoc({ collection: "solicitudes", docId: id, mode: "update", ifVersion: cur?.version ?? null, by, source: "portal", data: { ...patch, actualizado: now() } });
  if (done || agotado) await addHistorial(String(s.clienteId), id, finalRows.map((x) => x[0]), by).catch(() => {});
  return out;
}

const fmt = (n: number) => n.toLocaleString("es-CL");
