"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import SearchableSelect from "@/components/SearchableSelect";

export interface SelectionState {
  enabled: boolean;
  locked?: boolean;
  selectedId?: string;
  clients?: { id: string; name: string }[];
}

// Selector de cliente del menú lateral (16-12-2026, pedido explícito del
// usuario): reemplaza los filtros de cliente que tenía cada página. El
// cliente elegido vale para todos los módulos y queda guardado en este
// navegador (ver lib/clientSelection.ts). Solo lo ve un admin de BullsEye.
export default function ClientSwitcher({ onState }: { onState?: (state: SelectionState) => void } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<SelectionState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/cliente-seleccionado", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { enabled: false }))
      .then((data: SelectionState) => {
        if (active) {
          setState(data);
          onState?.(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!state?.enabled) return null;

  const clients = state.clients ?? [];
  const options = state.locked
    ? clients.map((c) => ({ value: c.id, label: c.name }))
    : [
        { value: "", label: "Todos los clientes" },
        { value: "sin_cliente", label: "Sin cliente asignado" },
        ...clients.map((c) => ({ value: c.id, label: c.name })),
      ];

  async function handleChange(value: string) {
    if (state?.locked || value === state?.selectedId) return;
    setSaving(true);
    const res = await fetch("/api/cliente-seleccionado", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId: value }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) return;
    setState((prev) => (prev ? { ...prev, selectedId: value } : prev));

    // La base de conocimiento de un cliente puntual no tiene sentido con
    // otro cliente elegido — se vuelve al índice, que redirige al nuevo.
    if (pathname?.startsWith("/base-de-conocimiento")) {
      router.push("/base-de-conocimiento");
    } else if (new URLSearchParams(window.location.search).has("client_id")) {
      router.replace(pathname ?? "/");
    }
    router.refresh();
  }

  return (
    <div className="px-1 mb-4">
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#948DA8] px-1.5 pb-1.5">
        Cliente
      </div>
      <div className={saving ? "opacity-60 pointer-events-none" : undefined}>
        <SearchableSelect
          options={options}
          value={state.selectedId ?? ""}
          onChange={handleChange}
          className="w-full"
          placeholder="Buscar cliente..."
        />
      </div>
    </div>
  );
}
