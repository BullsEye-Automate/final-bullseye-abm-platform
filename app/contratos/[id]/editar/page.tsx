"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IconLoader2 } from "@tabler/icons-react";
import type { Contrato } from "@/lib/contratos/schema";
import ContratoForm from "../../ContratoForm";
import { Header } from "../../ui";

// Contratos (BETA): editar un contrato (solo administración).
export default function EditarContrato({ params }: { params: { id: string } }) {
  const [c, setC] = useState<Contrato | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/contratos/${encodeURIComponent(params.id)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "No encontrado");
      setC(j.contrato); setCanEdit(!!j.canEdit);
    }).catch((e) => setError(e.message));
  }, [params.id]);
  const back = <Link href={`/contratos/${encodeURIComponent(params.id)}`} className="text-brand hover:underline">← Volver al contrato</Link>;
  return (
    <div className="space-y-4">
      <Header title={c ? `Editar · ${String(c.data.cliente ?? "")}` : "Editar contrato"} subtitle={back} />
      {error ? <div className="card p-4 text-sm text-danger-fg">{error}</div>
        : !c ? <div className="flex items-center gap-2 text-ink-muted"><IconLoader2 className="animate-spin" size={18} /> Cargando…</div>
        : !canEdit ? <div className="card p-4 text-sm text-ink-muted">Solo administración y gestión pueden editar contratos.</div>
        : <ContratoForm id={c.id} version={c.version} initial={c.data} />}
    </div>
  );
}
