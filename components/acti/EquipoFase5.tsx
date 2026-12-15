"use client";

import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";

// ACTI · Red de Negocios (equipo BullsEye), Fase 5:
//  - Cambios de plan pedidos por los socios (resuelven PLAN_EDITORS)
//  - Avance de cada socio contra su garantía del mes
//  - Solicitudes ACTI del mes con plan, prioridad y "Alta demanda"
//  - Administradores ACTI (crean ACTI_ADMIN_CREATORS)
//  - Revenue share de ACTI mes a mes

const Loading = () => (
  <div className="card flex items-center gap-2 text-ink-muted"><IconLoader2 size={16} className="animate-spin" /> Cargando…</div>
);
const uf = (n: number) => `${n.toLocaleString("es-CL", { maximumFractionDigits: 2 })} UF`;
const clp = (n: number | null) => (n === null ? "—" : `$${Math.round(n).toLocaleString("es-CL")}`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" }) : "—");
const monthLabel = (m: string) => {
  const [y, mm] = m.split("-").map(Number);
  const s = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("es-CL", { month: "long", year: "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const th = "p-3";
const td = "p-3";

// ── Cambios de plan ──────────────────────────────────────────────────────

type PlanReq = {
  id: string; client_name: string; current_plan: string; requested_plan: string; comment: string | null; status: string;
  requested_by: string | null; resolved_by: string | null; resolved_at: string | null; resolution_note: string | null; created_at: string;
};

export function PlanRequests() {
  const [data, setData] = useState<{ requests: PlanReq[]; ready: boolean; canResolve: boolean } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = () => fetch("/api/acti-equipo/plan-requests", { cache: "no-store" }).then((r) => r.json()).then(setData).catch(() => setErr("No se pudo cargar"));
  useEffect(() => { load(); }, []);

  async function resolve(id: string, action: "aprobar" | "rechazar") {
    if (action === "aprobar" && !confirm("¿Aprobar el cambio de plan? El nuevo plan rige desde hoy (cupos, vistas y facturación).")) return;
    setBusy(id);
    setErr(null);
    const r = await fetch("/api/acti-equipo/plan-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, note: notes[id] ?? "" }) });
    const j = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) setErr(j.error ?? "No se pudo guardar");
    load();
  }

  if (!data) return null;
  if (!data.ready) return <div className="card text-sm">Falta correr la migración <code>supabase/20261212_acti_fase5_migration.sql</code> (cambios de plan y administradores ACTI).</div>;
  const pending = data.requests.filter((r) => r.status === "pendiente");
  const recent = data.requests.filter((r) => r.status !== "pendiente").slice(0, 8);
  if (!pending.length && !recent.length) return null;
  return (
    <div className="card space-y-3">
      <h2 className="font-semibold text-ink">Cambios de plan pedidos por los socios</h2>
      {err && <div className="text-sm text-danger-fg">{err}</div>}
      {pending.length === 0 && <div className="text-sm text-ink-muted">No hay solicitudes pendientes.</div>}
      {pending.map((r) => (
        <div key={r.id} className="border border-[#E5E2F0] rounded-xl p-3 text-sm space-y-2">
          <div>
            <b className="text-ink">{r.client_name}</b>: <span className="capitalize">{r.current_plan}</span> → <b className="capitalize">{r.requested_plan}</b>
            <span className="text-ink-muted"> · {day(r.created_at)} · {r.requested_by}</span>
          </div>
          {r.comment && <div className="text-ink-muted">“{r.comment}”</div>}
          {data.canResolve ? (
            <div className="flex flex-wrap gap-2 items-center">
              <input className="input flex-1 min-w-[200px]" placeholder="Nota para el socio (opcional)" value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              <button className="btn-primary" disabled={busy === r.id} onClick={() => resolve(r.id, "aprobar")}>Aprobar</button>
              <button className="btn-secondary" disabled={busy === r.id} onClick={() => resolve(r.id, "rechazar")}>Rechazar</button>
            </div>
          ) : (
            <div className="text-xs text-ink-muted">Los resuelven Adolfo, Ingri y jkarmy@.</div>
          )}
        </div>
      ))}
      {recent.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-ink-muted">Últimas resueltas</summary>
          <ul className="mt-2 space-y-1">
            {recent.map((r) => (
              <li key={r.id}>
                {r.client_name}: <span className="capitalize">{r.current_plan} → {r.requested_plan}</span> · {r.status} {r.resolved_by ? `por ${r.resolved_by}` : ""} {r.resolved_at ? day(r.resolved_at) : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

// ── Avance contra la garantía ────────────────────────────────────────────

type Avance = {
  clientId: string; name: string; planName: string; status: string; guaranteed: number; done: number; scheduled: number; noShows: number;
  progressPct: number | null; onTrack: "al_dia" | "en_riesgo" | "atrasado" | null; expectedToDate: number; requested: number; companyQuota: number; avgRating: number | null;
};
const PACE: Record<string, { label: string; cls: string }> = {
  al_dia: { label: "Al día", cls: "bg-[#E3F6F4] text-[#0F7A73]" },
  en_riesgo: { label: "En riesgo", cls: "bg-[#FFF4DA] text-[#8A5A00]" },
  atrasado: { label: "Atrasado", cls: "bg-[#FDE7EA] text-[#A3192F]" },
};

export function AvanceGarantia() {
  const [rows, setRows] = useState<Avance[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/acti-equipo/avance", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.error ? setErr(j.error) : setRows(j.rows ?? []))).catch(() => setErr("No se pudo cargar"));
  }, []);
  if (err) return <div className="card text-sm text-danger-fg">{err}</div>;
  if (!rows) return <Loading />;
  const paid = rows.filter((r) => r.guaranteed > 0 && r.status !== "baja");
  return (
    <div className="card p-0 overflow-x-auto">
      <div className="p-3 font-semibold text-ink">Avance del mes contra la garantía</div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
            <th className={th}>Socio</th><th className={th}>Plan</th><th className={th}>Realizadas / garantía</th><th className={th}>Ritmo</th>
            <th className={th}>Por realizar</th><th className={th}>No-show</th><th className={th}>Empresas pedidas / cupo</th><th className={th}>Calificación</th>
          </tr>
        </thead>
        <tbody>
          {paid.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-ink-muted">Ningún socio con plan pagado este mes.</td></tr>}
          {paid.map((r) => (
            <tr key={r.clientId} className="border-b border-[#F0EEF6] last:border-0">
              <td className={`${td} font-medium text-ink`}>{r.name}</td>
              <td className={td}>{r.planName}</td>
              <td className={td}>{r.done} / {r.guaranteed} ({r.progressPct}%)</td>
              <td className={td}>
                {r.onTrack ? <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${PACE[r.onTrack].cls}`} title={`Esperado a la fecha: ${r.expectedToDate}`}>{PACE[r.onTrack].label}</span> : "—"}
              </td>
              <td className={td}>{r.scheduled}</td>
              <td className={td}>{r.noShows}</td>
              <td className={td}>{r.requested} / {r.companyQuota}</td>
              <td className={td}>{r.avgRating ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Solicitudes ACTI (flujo de prospección) ──────────────────────────────

type TeamReq = {
  id: string; clientName: string; plan: string; priority: number; company: string; domain: string | null; status: string;
  releaseError: string | null; wishlistStatus: string | null; contactsStatus: string | null; origin: string; fit: number | null;
  createdAt: string; demand: number; highDemand: boolean;
};
type TeamData = { month: string; threshold: number; requests: TeamReq[]; highDemand: { key: string; company: string; domain: string | null; socios: { name: string; plan: string }[] }[] };

const WL: Record<string, string> = {
  new: "Aprobada para prospectar", in_lemlist: "En Lemlist", in_progress: "En prospección", contacts_found: "Con contactos",
  discarded: "Descartada", proposed: "Propuesta", rejected_by_client: "Rechazada",
};

export function EquipoSolicitudes() {
  const [data, setData] = useState<TeamData | null>(null);
  const [onlyHot, setOnlyHot] = useState(false);
  const [q, setQ] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/acti-equipo/solicitudes", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.error ? setErr(j.error) : setData(j))).catch(() => setErr("No se pudo cargar"));
  }, []);
  if (err) return <div className="card text-sm text-danger-fg">{err}</div>;
  if (!data) return <Loading />;
  const needle = q.trim().toLowerCase();
  const list = data.requests.filter((r) => (!onlyHot || r.highDemand) && (!needle || `${r.company} ${r.clientName} ${r.domain ?? ""}`.toLowerCase().includes(needle)));
  const queued = data.requests.filter((r) => r.status === "en_cola").length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="card"><div className="label">Solicitudes de {monthLabel(data.month)}</div><div className="text-2xl font-bold text-ink">{data.requests.length}</div></div>
        <div className="card"><div className="label">En cola</div><div className="text-2xl font-bold text-ink">{queued}</div></div>
        <div className="card"><div className="label">Liberadas a prospección</div><div className="text-2xl font-bold text-ink">{data.requests.length - queued}</div></div>
        <div className="card"><div className="label">Empresas en alta demanda</div><div className="text-2xl font-bold text-ink">{data.highDemand.length}</div></div>
      </div>

      {data.highDemand.length > 0 && (
        <div className="card border-l-4 border-[#E8A93B] space-y-2">
          <div className="font-semibold text-ink">Alta demanda: pedidas por {data.threshold} o más socios este mes</div>
          <p className="text-sm text-ink-muted">Coordina los contactos para no llegar a la misma persona desde varios socios. Se avisa por correo una vez por empresa y mes.</p>
          <ul className="text-sm space-y-1">
            {data.highDemand.map((h) => (
              <li key={h.key}><b className="text-ink">{h.company}</b>{h.domain ? ` (${h.domain})` : ""}: {h.socios.map((s) => `${s.name} · ${s.plan}`).join(", ")}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input className="input max-w-xs" placeholder="Buscar empresa o socio" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyHot} onChange={(e) => setOnlyHot(e.target.checked)} /> Solo alta demanda</label>
        <span className="text-xs text-ink-muted">Orden: prioridad del plan y antigüedad (el mismo con que se liberan a la prospección).</span>
      </div>

      <div className="card p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
              <th className={th}>Empresa</th><th className={th}>Socio</th><th className={th}>Plan</th><th className={th}>Prioridad</th>
              <th className={th}>Pedida</th><th className={th}>Estado</th><th className={th}>Demanda</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-ink-muted">Sin solicitudes.</td></tr>}
            {list.map((r) => (
              <tr key={r.id} className="border-b border-[#F0EEF6] last:border-0">
                <td className={td}>
                  <div className="font-medium text-ink">{r.company}</div>
                  <div className="text-xs text-ink-muted">{r.domain ?? "sin dominio"}{r.fit !== null ? ` · fit ${r.fit}` : ""}</div>
                </td>
                <td className={td}>{r.clientName}</td>
                <td className={td}>{r.plan}</td>
                <td className={td}>{r.priority}</td>
                <td className={td}>{day(r.createdAt)}</td>
                <td className={td}>
                  {r.status === "en_cola" ? "En cola ACTI" : r.wishlistStatus ? WL[r.wishlistStatus] ?? r.wishlistStatus : "Liberada"}
                  {r.contactsStatus === "few_contacts" && <div className="text-xs text-ink-muted">Pocos contactos → búsqueda manual</div>}
                  {r.releaseError && <div className="text-xs text-danger-fg">Error al liberar: {r.releaseError}</div>}
                </td>
                <td className={td}>
                  {r.highDemand ? <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[#FFF4DA] text-[#8A5A00]">Alta demanda · {r.demand}</span> : r.demand > 1 ? `${r.demand} socios` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Administradores ACTI ─────────────────────────────────────────────────

type Admin = { id: string; email: string; full_name: string | null; is_active: boolean; created_by: string | null; created_at: string; last_sign_in_at?: string | null };

export function EquipoAdmins() {
  const [data, setData] = useState<{ admins: Admin[]; ready: boolean; migration: string | null; canCreate: boolean } | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => fetch("/api/acti-equipo/admins", { cache: "no-store" }).then((r) => r.json()).then(setData).catch(() => setErr("No se pudo cargar"));
  useEffect(() => { load(); }, []);

  async function create() {
    setBusy(true);
    setErr(null);
    setCreated(null);
    const r = await fetch("/api/acti-equipo/admins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, full_name: name }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(j.error ?? "No se pudo crear");
    setCreated({ email: j.email, password: j.password });
    setEmail("");
    setName("");
    load();
  }

  async function toggle(a: Admin) {
    if (!confirm(a.is_active ? `¿Desactivar el acceso de ${a.email}?` : `¿Reactivar el acceso de ${a.email}?`)) return;
    await fetch("/api/acti-equipo/admins", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id, active: !a.is_active }) });
    load();
  }

  if (!data) return <Loading />;
  if (!data.ready) return <div className="card text-sm">{data.migration}</div>;
  return (
    <div className="space-y-4">
      <div className="card text-sm text-ink-muted">
        Los administradores ACTI entran con su correo en <b>/acti-gremio</b>: ven los socios por plan, el avance de cada socio, reuniones y feedback,
        empresas pedidas, facturación y el revenue share de ACTI, <b>sin nombre, correo ni teléfono de los prospectos</b>. También cargan eventos.
        No ven nada más de la plataforma.
      </div>

      {data.canCreate ? (
        <div className="card space-y-3">
          <div className="font-semibold text-ink">Crear administrador ACTI</div>
          <div className="flex flex-wrap gap-2">
            <input className="input flex-1 min-w-[220px]" type="email" placeholder="correo@acti.cl" value={email} onChange={(e) => setEmail(e.target.value)} />
            <input className="input flex-1 min-w-[180px]" placeholder="Nombre (opcional)" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn-primary" disabled={busy || !email} onClick={create}>{busy ? "Creando…" : "Crear acceso"}</button>
          </div>
          {err && <div className="text-sm text-danger-fg">{err}</div>}
          {created && (
            <div className="rounded-xl bg-[#E3F6F4] p-3 text-sm">
              Acceso creado para <b>{created.email}</b>. Contraseña temporal (se muestra una sola vez): <code className="font-semibold">{created.password}</code>
              <div className="text-xs text-ink-muted mt-1">Entra en portal.bullseye-abm.com/login y la cambia en “Mi cuenta” (arriba a la derecha).</div>
            </div>
          )}
        </div>
      ) : (
        <div className="card text-sm text-ink-muted">Crean administradores ACTI: Adolfo, Ingri, Consu, Jaime y jkarmy@.</div>
      )}

      <div className="card p-0 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
              <th className={th}>Correo</th><th className={th}>Nombre</th><th className={th}>Estado</th><th className={th}>Último ingreso</th><th className={th}>Creado</th><th className={th} />
            </tr>
          </thead>
          <tbody>
            {data.admins.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-ink-muted">Aún no hay administradores ACTI.</td></tr>}
            {data.admins.map((a) => (
              <tr key={a.id} className="border-b border-[#F0EEF6] last:border-0">
                <td className={`${td} font-medium text-ink`}>{a.email}</td>
                <td className={td}>{a.full_name ?? "—"}</td>
                <td className={td}>{a.is_active ? "Activo" : "Desactivado"}</td>
                <td className={td}>{day(a.last_sign_in_at ?? null)}</td>
                <td className={td}>{day(a.created_at)}{a.created_by ? ` · ${a.created_by}` : ""}</td>
                <td className={td}>{data.canCreate && <button className="btn-secondary" onClick={() => toggle(a)}>{a.is_active ? "Desactivar" : "Reactivar"}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Revenue share ────────────────────────────────────────────────────────

type Series = { month: string; closed: boolean; socios: number; baseUf: number; revenueShareUf: number; revenueShareClp: number | null }[];

export function RevenueShareCard() {
  const [series, setSeries] = useState<Series | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/acti-equipo/revenue-share", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.error ? setErr(j.error) : setSeries(j.series ?? []))).catch(() => setErr("No se pudo cargar"));
  }, []);
  if (err) return <div className="card text-sm text-danger-fg">{err}</div>;
  if (!series) return <Loading />;
  return (
    <div className="card p-0 overflow-x-auto">
      <div className="p-3">
        <div className="font-semibold text-ink">Revenue share de ACTI mes a mes</div>
        <div className="text-xs text-ink-muted">Al cerrar cada mes (días 1 a 5) se envía el reporte a los administradores ACTI y al equipo.</div>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-ink-muted border-b border-[#E5E2F0]">
            <th className={th}>Mes</th><th className={th}>Estado</th><th className={th}>Socios con base</th><th className={th}>Base mensual</th><th className={th}>Revenue share</th><th className={th}>En pesos</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.month} className="border-b border-[#F0EEF6] last:border-0">
              <td className={td}>{monthLabel(s.month)}</td>
              <td className={td}>{s.closed ? "Cerrado" : "En vivo"}</td>
              <td className={td}>{s.socios}</td>
              <td className={td}>{uf(s.baseUf)}</td>
              <td className={`${td} font-semibold text-ink`}>{uf(s.revenueShareUf)}</td>
              <td className={td}>{clp(s.revenueShareClp)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
