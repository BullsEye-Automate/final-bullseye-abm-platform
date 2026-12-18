"use client";

// Contratos (BETA): detalle de un contrato con todos sus campos agrupados,
// los calculados, el historial de cambios y la acción «Registrar renovación».
import { fugaDe, type FugaCliente } from "@/lib/contratos/fuga";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { IconExternalLink, IconLoader2, IconPencil, IconRefresh } from "@tabler/icons-react";
import { calcular, hoyChile } from "@/lib/contratos/compute";
import { FIELD_BY_KEY, FIELDS, fmtFecha, GROUPS, type Contrato, type GroupKey } from "@/lib/contratos/schema";
import type { HistEntry } from "@/lib/contratos/store";
import { atCL, Dias, Header, money, Pill, SemaforoTag, SIN_DATO, Txt } from "../ui";

const ACCION: Record<string, string> = { crear: "Creó el contrato", editar: "Editó", carga: "Carga inicial", renovar: "Renovación" };
const showVal = (campo: string, v: unknown) => {
  if (v == null || v === "") return SIN_DATO;
  return FIELD_BY_KEY[campo]?.kind === "date" ? fmtFecha(v) : String(v);
};

function Item({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2 lg:col-span-3" : ""}>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-sm whitespace-pre-wrap break-words">{children}</dd>
    </div>
  );
}

export default function DetalleContrato({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [c, setC] = useState<Contrato | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [cliente, setCliente] = useState<{ id: string; nombre: string } | null>(null);
  const [fugaCli, setFugaCli] = useState<FugaCliente[] | null>(null);
  useEffect(() => {
    fetch("/api/contratos/fuga").then((r) => r.json()).then((j) => setFugaCli(j.allowed ? j.clientes ?? [] : null)).catch(() => setFugaCli(null));
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/contratos/${encodeURIComponent(params.id)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "No encontrado");
      setC(j.contrato); setCanEdit(!!j.canEdit); setCliente(j.cliente ?? null);
    }).catch((e) => setError(e.message));
  }, [params.id]);

  const renovar = async () => {
    if (!c || !confirm("Se creará un contrato nuevo (Renovación) y este pasará a Terminado. ¿Continuar?")) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/contratos/${encodeURIComponent(c.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "renovar", version: c.version }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok && !j.id) { alert(j.error ?? "No se pudo registrar la renovación"); return; }
      if (j.error) alert(j.error);
      router.push(`/contratos/${encodeURIComponent(j.id)}/editar`);
    } finally { setBusy(false); }
  };

  const back = <Link href="/contratos?vista=listado" className="text-brand hover:underline">← Contratos</Link>;
  if (error) return <div className="space-y-4"><Header title="Contrato" subtitle={back} /><div className="card p-4 text-sm text-danger-fg">{error}</div></div>;
  if (!c) return <div className="flex items-center gap-2 text-ink-muted"><IconLoader2 className="animate-spin" size={18} /> Cargando…</div>;

  const d = c.data;
  const calc = calcular(d, hoyChile());
  const hist = (Array.isArray((d as Record<string, unknown>)._historial) ? (d as Record<string, unknown>)._historial : []) as HistEntry[];
  const link = typeof d.linkContrato === "string" && /^https:\/\//i.test(d.linkContrato) ? d.linkContrato : null;
  const extra = d as Record<string, unknown>;
  const render = (key: string): React.ReactNode => {
    const f = FIELD_BY_KEY[key];
    const v = d[key];
    if (key === "estado") return <Pill v={v} />;
    if (key === "valorMensual" || key === "upsellingValorMensual") return money(v, d.moneda);
    if (f.kind === "date") return v ? fmtFecha(v) : <span className="text-ink-subtle">{SIN_DATO}</span>;
    if (f.kind === "url") return link ? <a href={link} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline break-all">{link}</a> : <Txt v={v} />;
    return <Txt v={v} />;
  };

  return (
    <div className="space-y-4">
      <Header title={String(d.cliente ?? SIN_DATO)} subtitle={back}>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="btn btn-secondary inline-flex items-center gap-1"><IconExternalLink size={16} /> Abrir contrato</a>}
        {canEdit && <Link href={`/contratos/${encodeURIComponent(c.id)}/editar`} className="btn btn-primary inline-flex items-center gap-1"><IconPencil size={16} /> Editar</Link>}
        {canEdit && d.estado !== "Terminado" && <button type="button" className="btn btn-secondary inline-flex items-center gap-1" disabled={busy} onClick={renovar}><IconRefresh size={16} /> Registrar renovación</button>}
      </Header>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Pill v={d.estado} />
        <span>Semáforo: <SemaforoTag s={calc.semaforo} /></span>
        {calc.alertaRespaldo && <span className="px-2 py-0.5 rounded-full text-xs bg-[#E0457B]/15 text-[#B5265A]">{calc.alertaRespaldo}</span>}
        <span className="text-ink-muted">Maestra: {typeof extra.clienteMaestra === "string" ? <b className="text-ink">{extra.clienteMaestra}</b> : "no está en la Maestra"}{typeof extra.clienteId === "string" ? <span className="text-ink-subtle"> · ID {extra.clienteId.slice(0, 8)}…</span> : typeof extra.clienteMaestra === "string" ? " · sin ID Cliente" : ""}</span>
        {fugaCli && d.estado !== "Terminado" && fugaDe(d, fugaCli)?.fuga && <span className="px-2 py-0.5 rounded-full text-xs bg-[#E0457B]/15 text-[#B5265A]" title="Tablero de Operaciones: los dos meses cerrados anteriores bajo el 80% de la meta de reuniones">Riesgo de fuga</span>}
        {cliente && <Link href={`/clientes/${encodeURIComponent(cliente.id)}`} className="text-brand hover:underline">Cliente en la app: {cliente.nombre} →</Link>}
        {typeof extra.contratoAnterior === "string" && <Link href={`/contratos/${encodeURIComponent(extra.contratoAnterior)}`} className="text-brand hover:underline">Contrato anterior →</Link>}
        {typeof extra.contratoSiguiente === "string" && <Link href={`/contratos/${encodeURIComponent(extra.contratoSiguiente)}`} className="text-brand hover:underline">Renovación →</Link>}
      </div>

      {(Object.keys(GROUPS) as GroupKey[]).map((g) => (
        <section key={g} className="card p-4">
          <h2 className="font-semibold text-[#140F3D] mb-3">{GROUPS[g]}</h2>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.filter((f) => f.group === g).map((f) => <Item key={f.key} label={f.label} wide={f.kind === "longtext"}>{render(f.key)}</Item>)}
            {g === "fechas" && <>
              <Item label="Fecha de término (calculada)">{fmtFecha(calc.fechaTermino)}</Item>
              <Item label="Días para vencer (calculado)"><Dias d={calc.diasParaVencer} /></Item>
              <Item label="Límite para avisar (calculado)">{fmtFecha(calc.fechaLimiteAviso)}</Item>
            </>}
            {g === "condiciones" && <Item label="Valor total del contrato (calculado)">{money(calc.valorTotal, d.moneda)}</Item>}
          </dl>
        </section>
      ))}

      <section className="card p-4">
        <h2 className="font-semibold text-[#140F3D] mb-2">Historial de cambios</h2>
        {hist.length ? (
          <ul className="space-y-2 text-sm">
            {hist.map((h, i) => (
              <li key={i} className="border-t pt-2 first:border-0 first:pt-0">
                <div className="text-ink-muted text-xs">{atCL(h.at)} · {h.by} · {ACCION[h.accion] ?? h.accion}</div>
                {h.accion !== "crear" && h.accion !== "carga" && h.cambios.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {h.cambios.map((x, j) => <li key={j}><b>{FIELD_BY_KEY[x.campo]?.label ?? x.campo}:</b> {showVal(x.campo, x.antes)} → {showVal(x.campo, x.despues)}</li>)}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-muted">Sin cambios registrados.</p>}
      </section>
    </div>
  );
}
