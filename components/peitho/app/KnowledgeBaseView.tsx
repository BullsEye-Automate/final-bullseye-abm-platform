"use client";

import { useEffect, useMemo, useState } from "react";
import { usePeitho } from "./context";

// Base de conocimiento de Peitho dentro del portal (solo lectura, hoy solo en
// Modo Demo). Muestra los documentos del cliente por categoría y explica de
// dónde saca Peitho el contexto para el research y el análisis.

type KbDocument = {
  id: string;
  file_name: string;
  file_type: string | null;
  category: string | null;
  uploaded_at: string;
  content_extracted: boolean;
};

const CATEGORIES: { key: string; label: string; group: string }[] = [
  { key: "propuesta_valor", label: "Propuesta de valor", group: "Empresa" },
  { key: "icp_perfiles", label: "ICP y perfiles", group: "Empresa" },
  { key: "presentaciones", label: "Presentaciones", group: "Ventas" },
  { key: "casos_exito", label: "Casos de éxito", group: "Ventas" },
  { key: "manejo_objeciones", label: "Manejo de objeciones", group: "Ventas" },
  { key: "videos_comerciales", label: "Videos comerciales", group: "Multimedia" },
  { key: "imagenes_logos", label: "Imágenes y logos", group: "Multimedia" },
];
const GROUPS = ["Empresa", "Ventas", "Multimedia"];

const SOURCES: { title: string; text: string }[] = [
  {
    title: "Documentos del cliente",
    text: "Propuesta de valor, perfil de cliente ideal, presentaciones, casos de éxito y respuestas a objeciones. Peitho lee el texto de cada archivo.",
  },
  {
    title: "Sitio web del cliente",
    text: "Peitho revisa el sitio para entender qué vende el cliente y cómo lo cuenta.",
  },
  {
    title: "Reuniones anteriores",
    text: "Cada reunión analizada suma lo que se habló, las objeciones y los temas pendientes con esa cuenta.",
  },
  {
    title: "Investigación de cada cuenta",
    text: "Antes de cada reunión, Peitho investiga la empresa y el cargo del contacto y lo cruza con todo lo anterior.",
  },
];

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("es-CL", { dateStyle: "medium", timeZone: "America/Santiago" });
}

export default function KnowledgeBaseView({ peithoClientId }: { peithoClientId: string | null }) {
  const { api } = usePeitho();
  const [docs, setDocs] = useState<KbDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!peithoClientId) return;
    let active = true;
    setDocs(null);
    setError(null);
    api(`/clients/${peithoClientId}/documents`)
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error ?? `Peitho respondió ${res.status}`);
        if (active) setDocs(body as KbDocument[]);
      })
      .catch((e) => active && setError(e instanceof Error ? e.message : "Error"));
    return () => {
      active = false;
    };
  }, [api, peithoClientId]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of docs ?? []) map[d.category ?? "sin_categoria"] = (map[d.category ?? "sin_categoria"] ?? 0) + 1;
    return map;
  }, [docs]);

  const filtered = (docs ?? []).filter((d) => selected === null || d.category === selected);
  const labelOf = (key: string | null) => CATEGORIES.find((c) => c.key === key)?.label ?? "Sin categoría";

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <h2 className="text-sm font-semibold text-gray-900">Cómo se nutre Peitho</h2>
        <p className="text-xs text-gray-500 mt-1">
          El research antes de cada reunión y el análisis después usan esta información del cliente.
        </p>
        <div className="grid gap-3 mt-4 sm:grid-cols-2">
          {SOURCES.map((s, i) => (
            <div key={s.title} className="rounded-xl bg-[#F7F6FB] p-3">
              <p className="text-[13px] font-medium text-[#251762]">
                {i + 1}. {s.title}
              </p>
              <p className="text-xs text-gray-600 mt-1">{s.text}</p>
            </div>
          ))}
        </div>
      </div>

      {error && <div className="bg-red-50 text-red-700 text-sm px-4 py-3 rounded-xl">{error}</div>}
      {!error && !docs && <p className="text-sm text-gray-500">Cargando base de conocimiento…</p>}

      {docs && (
        <div className="flex flex-col md:flex-row items-start gap-5">
          <aside className="w-full md:w-[210px] shrink-0 space-y-3">
            <CategoryButton label="Todo el material" count={docs.length} active={selected === null} onClick={() => setSelected(null)} />
            {GROUPS.map((group) => (
              <div key={group}>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-gray-400 px-3 pb-1">{group}</p>
                {CATEGORIES.filter((c) => c.group === group).map((c) => (
                  <CategoryButton
                    key={c.key}
                    label={c.label}
                    count={counts[c.key] ?? 0}
                    active={selected === c.key}
                    onClick={() => setSelected(c.key)}
                  />
                ))}
              </div>
            ))}
          </aside>

          <div className="flex-1 min-w-0 w-full bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
            <h2 className="text-sm font-semibold text-gray-900 mb-2">
              {selected === null ? "Todo el material" : labelOf(selected)} ({filtered.length})
            </h2>
            {filtered.length === 0 ? (
              <p className="text-sm text-gray-500">No hay documentos en esta categoría.</p>
            ) : (
              <ul className="divide-y divide-gray-50">
                {filtered.map((d) => (
                  <li key={d.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{d.file_name}</p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {selected === null && <span>{labelOf(d.category)} · </span>}
                        Subido el {formatDate(d.uploaded_at)}
                      </p>
                    </div>
                    {d.file_type && (
                      <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 shrink-0">
                        {d.file_type}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryButton({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between gap-2 pl-3 pr-2.5 py-1.5 rounded-[9px] text-[13px] text-left"
      style={active ? { background: "#EFECFA", color: "#251762", fontWeight: 600 } : { color: "#635C79" }}
    >
      <span>{label}</span>
      <span
        className="text-[11px] px-1.5 py-0.5 rounded-full shrink-0"
        style={active ? { background: "#DFDAF5", color: "#251762" } : { background: "#F3F2F8", color: "#948DA8" }}
      >
        {count}
      </span>
    </button>
  );
}
