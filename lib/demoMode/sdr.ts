// Modo Demo → Dashboard SDR con datos de ejemplo (pedido de BullsEye, 16-dic-2026:
// en el Demo se muestra el dashboard de SDR, no el de prospección). Arma la misma
// respuesta que /api/sdr/dashboard a partir del informe de ejemplo de Pulso ABM
// (lib/demoMode/pulso.ts), sin leer HubSpot, la planilla ni Supabase. Empresas
// reales, contactos y SDR inventados. Nada de esto se guarda.
import type { SdrCompany, SdrContact, SdrDashboardResponse, SdrMeeting, SdrSlice } from "@/lib/dashboardSdr/types";
import type { DayTask, DayTasks } from "@/lib/dashboardSdr/miDia";
import type { Ficha, FichaContact, FichaItem } from "@/lib/dashboardSdr/ficha";
import { analyze, summarize } from "@/lib/dashboardSdr/compute";
import { demoPulsoDataset, DEMO_CLIENT_NAME } from "./pulso";

export const DEMO_SDR_TODAY = "2026-12-16";
const GENERATED_AT = "2026-12-16T11:30:00.000Z";
const CELL_LEADER = "Paula Méndez";
const DEMO_ACCT = { id: "__demo__", sub: null, edit: false };

const slug = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Built = { slices: Map<string, SdrSlice>; ds: ReturnType<typeof demoPulsoDataset> };
let cache: Built | null = null;

function build(): Built {
  if (cache) return cache;
  const ds = demoPulsoDataset();
  const d = ds.client;
  const client = DEMO_CLIENT_NAME;
  const slices = new Map<string, SdrSlice>();
  const sliceOf = (name: string) => {
    const key = slug(name);
    let x = slices.get(key);
    if (!x) {
      x = { key, name, companies: [], contacts: [], meetings: [], goals: {}, ctData: { [client]: true }, accts: { [client]: DEMO_ACCT } };
      slices.set(key, x);
    }
    return x;
  };
  const gid = (id: string | number) => `demo:${id}`;
  const coName = new Map(d.companies.map((c) => [String(c.id), c.n]));
  const coSdr = new Map(d.companies.map((c) => [String(c.id), c.sdr ?? ""]));
  const ctById = new Map(d.contacts.map((k) => [String(k.id), k]));
  const pend = new Set(["Hot Calling 🔥", "Por gestionar", "Buscar"]);

  for (const co of d.companies) {
    const id = String(co.id);
    const K = d.contacts.filter((k) => String(k.co) === id);
    const row: SdrCompany = {
      id: gid(id), hs: id, c: client, n: co.n, st: co.st || "Sin status", pais: co.pais || "", ind: co.ind ?? null,
      nct: K.length, nmg: K.filter((k) => !pend.has(k.st)).length, msch: co.msch ?? 0, mheld: co.mheld ?? 0, asg: co.asg || "",
      ...(co.next ? { next: co.next } : {}), ...(K.some((k) => (k.calls ?? 0) > 0) ? { tr: 1 as const } : {}),
    };
    sliceOf(co.sdr ?? "").companies.push(row);
  }
  for (const k of d.contacts) {
    const co = String(k.co);
    const row: SdrContact = {
      id: gid(`c${k.id}`), hs: String(k.id), co: gid(co), con: coName.get(co) ?? "", c: client, n: k.n, cargo: k.cargo ?? "", st: k.st || "Sin status",
      ...(k.sen ? { sen: k.sen } : {}), ...(k.area ? { area: k.area } : {}), ...(k.next ? { next: k.next } : {}),
      ...((k.calls ?? 0) > 0 ? { tr: 1 as const } : {}),
      ph: k.ph ? 1 : 0, ml: k.ml ? 1 : 0, lk: k.lk ? 1 : 0,
    };
    sliceOf(k.sdr || coSdr.get(co) || "").contacts.push(row);
  }
  for (const m of d.meetings ?? []) {
    const coId = String(m.co ?? "");
    const k = m.ct != null ? ctById.get(String(m.ct)) : undefined;
    const row: SdrMeeting = {
      id: `demo-m${m.id}`, c: client, co: coName.has(coId) ? gid(coId) : "", con: coName.get(coId) ?? m.emp ?? "",
      ctn: k?.n || m.ctn || "", ...(k?.sen ? { sen: k.sen } : {}), ...(k?.area ? { area: k.area } : {}),
      ag: m.agendada || "", f: m.fecha || "", st: m.st || "", ...(m.hora ? { hora: m.hora } : {}), ...(m.cargo ? { cargo: m.cargo } : {}),
      ...(m.org ? { org: m.org } : {}), ...(m.res === "Oportunidad" ? { opp: "Oportunidad" } : {}),
    };
    sliceOf(m.sdr ?? coSdr.get(coId) ?? "").meetings.push(row);
  }
  cache = { slices, ds };
  return cache;
}

// Meta, reuniones y llamadas del mes pedido. Mes en curso: la meta va por
// delante del ritmo; meses cerrados: meta cumplida con holgura.
function forMonth(s: SdrSlice, month: string, idx: number): SdrSlice {
  // Realizadas que cuentan para la meta (mismo cálculo del dashboard)
  const held = analyze({ ...s, goals: { [DEMO_CLIENT_NAME]: 1 } }, DEMO_SDR_TODAY, "", month).goal.done;
  const any = s.meetings.some((m) => m.f.startsWith(month) || m.ag.startsWith(month));
  const cur = month === DEMO_SDR_TODAY.slice(0, 7);
  const goal = !any ? 0 : cur ? (held <= 2 ? held + 1 : Math.round(held / 0.65)) : held ? Math.max(1, Math.round(held * 0.9)) : 0;
  const days = cur ? Number(DEMO_SDR_TODAY.slice(8, 10)) : 30;
  const calls = Math.round(days * (14 + idx * 1.5));
  const conn = Math.round(calls * (0.36 + idx * 0.02));
  const cts = Math.min(s.contacts.filter((k) => k.tr).length, Math.round(calls / 2.4));
  return { ...s, goals: goal ? { [DEMO_CLIENT_NAME]: goal } : {}, calls: { [DEMO_CLIENT_NAME]: { calls, conn, cts } } };
}

export function demoSdrDashboard(sdrKey: string | null, monthArg: string | null): SdrDashboardResponse {
  const { slices } = build();
  const cur = DEMO_SDR_TODAY.slice(0, 7);
  const month = monthArg && /^\d{4}-\d{2}$/.test(monthArg) && monthArg <= cur ? monthArg : cur;
  const list = [...slices.values()].map((s, i) => forMonth(s, month, i));
  const me = list[0];
  const sel = list.find((s) => s.key === sdrKey) ?? me;
  return {
    generated: GENERATED_AT,
    today: DEMO_SDR_TODAY,
    month,
    me: { key: me.key, name: me.name, canEditAll: false, canBill: false },
    index: list.map((s) => ({
      key: s.key, name: s.name, companies: s.companies.length, contacts: s.contacts.length,
      clients: [DEMO_CLIENT_NAME], cell: CELL_LEADER, summary: summarize(s, DEMO_SDR_TODAY, month),
    })),
    cells: [CELL_LEADER],
    sources: [{ client: DEMO_CLIENT_NAME, syncedAt: GENERATED_AT }],
    missing: [],
    notActive: [],
    unmatched: [],
    sdr: sel,
    fcReady: false,
  };
}

// Status en vivo = el del informe (en el Demo no hay HubSpot)
export function demoSdrStatuses(sdrKey: string) {
  const s = build().slices.get(sdrKey);
  const map: Record<string, string> = {};
  for (const k of s?.contacts ?? []) map[k.hs] = k.st;
  return { at: GENERATED_AT, statuses: { [DEMO_CLIENT_NAME]: map }, errors: {} };
}

const iso = (day: string, hm: string) => new Date(`${day}T${hm}:00-03:00`).toISOString();

// «Mi día»: seguimientos de ejemplo (vencidos, de hoy y de los próximos 7 días)
export function demoSdrTasks(sdrKey: string): DayTasks {
  const s = build().slices.get(sdrKey);
  const tasks: DayTask[] = [];
  if (s) {
    const withNext = s.contacts.filter((k) => k.next && k.st !== "Por gestionar").slice(0, 9);
    const HOURS = ["09:30", "10:00", "11:30", "12:00", "15:00", "16:30"];
    const TITLES = [
      ["Llamar para confirmar la reunión", "CALL"], ["Enviar el caso de éxito que pidió", "TODO"], ["Retomar la conversación: pidió llamar esta semana", "CALL"],
      ["Seguimiento por WhatsApp", "TODO"], ["Llamar al gerente que refirió", "CALL"], ["Enviar agenda de la reunión", "TODO"],
    ] as const;
    withNext.forEach((k, i) => {
      const day = i === 0 ? addDays(DEMO_SDR_TODAY, -1) : i <= 3 ? DEMO_SDR_TODAY : k.next!;
      const co = s.companies.find((c) => c.id === k.co);
      const [title, type] = TITLES[i % TITLES.length];
      tasks.push({
        id: `demo-t${sdrKey}-${i}`, c: DEMO_CLIENT_NAME, coHs: co?.hs ?? null, con: k.con, ctHs: k.hs, ctn: k.n,
        title, body: `${k.cargo} en ${k.con}.`, due: iso(day, HOURS[i % HOURS.length]), type,
      });
    });
  }
  tasks.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  return { at: GENERATED_AT, tasks, errors: [], noOwner: [] };
}

// Calce del cargo con el ICP de ejemplo (3 roles: TI, operaciones y finanzas, de jefatura hacia arriba)
export function demoIcpFit(cargo: string): { fit: number; why: string } {
  const t = cargo.toLowerCase();
  const role = /(tecnolog|ti\b|sistemas|digital|informaci|operaciones|finanz|cfo|cio|cto|coo)/.test(t);
  const senior = /(gerente|director|jefe|head|vp|chief|c[fito]o\b|subgerente)/.test(t);
  if (role && senior) return { fit: 88 + (cargo.length % 9), why: "Área y seniority del ICP." };
  if (role || senior) return { fit: 58 + (cargo.length % 12), why: role ? "Área del ICP, seniority menor." : "Seniority del ICP, otra área." };
  return { fit: 32, why: "Fuera de las áreas del ICP." };
}

// Ficha de empresa de ejemplo (sin HubSpot: solo lectura)
export function demoFicha(hs: string): Ficha | null {
  const { ds } = build();
  const d = ds.client;
  const co = d.companies.find((c) => String(c.id) === hs);
  if (!co) return null;
  const K = d.contacts.filter((k) => k.co === co.id);
  const M = (d.meetings ?? []).filter((m) => m.co === co.id);
  const contacts: FichaContact[] = K.map((k, i) => {
    const f = demoIcpFit(k.cargo ?? "");
    return { hs: String(k.id), n: k.n, cargo: k.cargo ?? "", st: k.st, ph: !!k.ph, ml: !!k.ml, lk: !!k.lk, fit: f.fit, fitWhy: f.why, prob: f.fit >= 60 ? 0.42 - i * 0.04 : 0.18, prev: [] };
  });
  const items: FichaItem[] = [];
  let n = 0;
  const push = (it: Omit<FichaItem, "id" | "owner">) => items.push({ id: `demo-i${hs}-${n++}`, owner: co.sdr ?? null, ...it });
  K.forEach((k, i) => {
    if (!k.last) return;
    const base = k.last;
    for (let j = 0; j < Math.min(k.calls ?? 0, 3); j++) {
      const conn = j === 0 && (k.conv ?? 0) > 0;
      push({ kind: "call", at: iso(addDays(base, -j * 3 - i), j % 2 ? "15:20" : "10:40"), contacts: [k.n], ctIds: [String(k.id)],
        title: conn ? "Llamada conectada" : "Llamada", body: conn ? `Conversó con ${k.n.split(" ")[0]}: ${k.sig ?? "mostró interés en conocer la propuesta"}.` : "", outcome: conn ? "Conectada" : "No contestó" });
    }
    if ((k.wa ?? 0) > 0) push({ kind: "whatsapp", at: iso(addDays(base, -1), "12:10"), contacts: [k.n], ctIds: [String(k.id)], title: "WhatsApp", body: "Mensaje con el resumen de la llamada y propuesta de horario." });
    if ((k.li ?? 0) > 0) push({ kind: "linkedin", at: iso(addDays(base, -5), "09:15"), contacts: [k.n], ctIds: [String(k.id)], title: "LinkedIn", body: "Invitación aceptada y mensaje de presentación." });
  });
  for (const m of M) {
    const k = K.find((x) => x.id === m.ct);
    push({ kind: "meeting", at: iso(m.fecha ?? DEMO_SDR_TODAY, m.hora ?? "10:00"), contacts: k ? [k.n] : [], ctIds: k ? [String(k.id)] : [],
      title: m.st === "Realizada" ? "Reunión realizada" : "Reunión agendada", body: m.need ? `Necesidad: ${m.need}` : "", outcome: m.st ?? null });
  }
  items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const tasks: FichaItem[] = K.filter((k) => k.next).map((k, i) => ({
    id: `demo-tk${hs}-${i}`, kind: "task", at: null, owner: co.sdr ?? null, contacts: [k.n], ctIds: [String(k.id)],
    title: "Seguimiento", body: `Retomar con ${k.n.split(" ")[0]} lo conversado.`, due: iso(k.next!, "10:00"), done: false,
  }));
  const info = [
    { label: "Industria", value: co.ind ?? "—" }, { label: "País", value: co.pais ?? "—" }, { label: "Tamaño", value: co.size ?? "—" },
    { label: "SDR", value: co.sdr ?? "—" }, { label: "Asignada el", value: co.asg ?? "—" },
    ...(co.next ? [{ label: "Próximo seguimiento", value: co.next }] : []),
  ];
  return {
    company: { hs, n: co.n, st: co.st ?? null, dom: null, info },
    icp: { has: true, probBase: "historial de ejemplo" },
    contacts,
    meetings: M.map((m) => ({ client: DEMO_CLIENT_NAME, same: true, emp: co.n, d: m.fecha ?? null, st: m.st ?? "", opp: m.res === "Oportunidad", ct: m.ctn ?? "", sdr: co.sdr ?? "", byContact: true })),
    items, tasks,
    writable: false, reason: "Modo Demo: datos de ejemplo, los cambios no se guardan.",
    at: GENERATED_AT,
  };
}
