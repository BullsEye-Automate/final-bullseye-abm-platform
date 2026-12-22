"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import ContratoForm from "../ContratoForm";
import { Header } from "../ui";

// Contratos (BETA): nuevo contrato (solo administración; la API lo valida).
export default function NuevoContrato() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { fetch("/api/contratos?check=1").then((r) => r.json()).then((j) => setOk(!!j.canEdit)).catch(() => setOk(false)); }, []);
  return (
    <div className="space-y-4">
      <Header title="Nuevo contrato" subtitle={<Link href="/contratos" className="text-brand hover:underline">← Contratos</Link>} />
      {ok === null ? null : ok ? <ContratoForm /> : <div className="card p-4 text-sm text-ink-muted">Solo administración y gestión pueden crear contratos.</div>}
    </div>
  );
}
