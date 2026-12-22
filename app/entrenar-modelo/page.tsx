"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useClient } from "@/lib/clientContext";
import {
  IconFlask,
  IconSparkles,
  IconCheck,
  IconTrash,
  IconLoader2,
  IconStar,
  IconStarFilled,
  IconChevronDown,
  IconChevronUp,
  IconChevronRight,
  IconSearch,
  IconX,
  IconDeviceFloppy,
  IconBrain,
  IconAlertCircle,
  IconPlus,
  IconLink,
  IconFileText,
  IconTag,
  IconEdit,
  IconRoute,
  IconUpload,
  IconCopy,
  IconBuildingFactory2,
} from "@tabler/icons-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

type Tab = "segments" | "lab" | "examples" | "learnings";

type GeneratedMessages = {
  // Secuencia completa (cuando el segmento tiene email_count > 1, etc.)
  emails?: { subject: string; body: string }[];
  linkedinMessages?: string[];
  connectMessage?: string;
  // Compatibilidad hacia atrás (modo simple)
  emailSubject?: string;
  emailBody?: string;
  linkedinIcebreaker?: string;
  linkedinIcebreakerNoEmail?: string;
};

type Routing = {
  segmentId: string | null;
  segmentName: string | null;
  reasoning: string;
};

type Source = {
  id: string;
  segment_id: string;
  source_type: "text" | "url" | "document";
  title: string | null;
  content: string | null;
  url: string | null;
  created_at: string;
};

type Segment = {
  id: string;
  name: string;
  description: string | null;
  routing_hint: string;
  email_count: number;
  linkedin_msg_count: number;
  include_connect_msg: boolean;
  segment_sources?: Source[];
  created_at: string;
  // Guía de estilo propia del segmento
  message_focus:      string | null;
  style_tone:         string | null;
  style_rules:        string | null;
  style_avoid:        string | null;
  style_email_length: string | null;
  // ICP de industria específico para este segmento
  icp_industry_id:    string | null;
  // Qué contexto usar al generar mensajes
  context_mode:       "all" | "icp_only" | "segment_only" | null;
};

type IcpIndustry = {
  id: string;
  name: string;
};

type SegmentStyle = {
  message_focus:      string;
  style_tone:         string;
  style_rules:        string;
  style_avoid:        string;
  style_email_length: string;
};

type Example = {
  id: string;
  segment_id?: string | null;
  contact_name?: string;
  job_title?: string;
  company_name?: string;
  email_subject: string;
  email_body: string;
  icebreaker?: string;
  had_reply: boolean;
  notes?: string;
  created_at: string;
};

type StyleGuide = { tone: string; rules: string; avoid: string; email_length: string };

type ContactSuggestion = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  job_title: string | null;
  company_name: string | null;
  email: string | null;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function EmptyState({ icon, text, action }: { icon: React.ReactNode; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3 text-ink-muted">
      <div className="opacity-30">{icon}</div>
      <p className="text-sm">{text}</p>
      {action}
    </div>
  );
}

function MessageBlock({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{label}</label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={label.includes("Body") ? 6 : 2}
        className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y bg-white"
      />
      {label.includes("Icebreaker") && (
        <p className="text-[10px] text-ink-muted text-right">{value.length}/400 chars</p>
      )}
    </div>
  );
}

// ─── Componente: Configuración de secuencia ───────────────────────────────────

function SequenceConfig({
  emailCount,
  linkedinMsgCount,
  includeConnectMsg,
  onChange,
}: {
  emailCount: number;
  linkedinMsgCount: number;
  includeConnectMsg: boolean;
  onChange: (field: string, value: number | boolean) => void;
}) {
  return (
    <div className="space-y-3 pt-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted flex items-center gap-1">
        Configuración de secuencia
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs text-ink-muted">Cantidad de emails</label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange("email_count", Math.max(0, emailCount - 1))}
              className="w-7 h-7 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center justify-center text-sm font-bold"
            >−</button>
            <span className="text-sm font-semibold text-ink w-4 text-center">{emailCount}</span>
            <button
              type="button"
              onClick={() => onChange("email_count", Math.min(10, emailCount + 1))}
              className="w-7 h-7 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center justify-center text-sm font-bold"
            >+</button>
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-xs text-ink-muted">Mensajes de LinkedIn</label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange("linkedin_msg_count", Math.max(0, linkedinMsgCount - 1))}
              className="w-7 h-7 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center justify-center text-sm font-bold"
            >−</button>
            <span className="text-sm font-semibold text-ink w-4 text-center">{linkedinMsgCount}</span>
            <button
              type="button"
              onClick={() => onChange("linkedin_msg_count", Math.min(10, linkedinMsgCount + 1))}
              className="w-7 h-7 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center justify-center text-sm font-bold"
            >+</button>
          </div>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
        <input
          type="checkbox"
          checked={includeConnectMsg}
          onChange={(e) => onChange("include_connect_msg", e.target.checked)}
          className="accent-[#251762]"
        />
        Incluir mensaje en invitación a conectar (LinkedIn)
      </label>
    </div>
  );
}

// ─── TAB: Segmentos ───────────────────────────────────────────────────────────

function SegmentsTab({ clientId }: { clientId: string }) {
  const [segments, setSegments]       = useState<Segment[]>([]);
  const [loading, setLoading]         = useState(true);
  const [selected, setSelected]       = useState<string | null>(null);
  const [creating, setCreating]       = useState(false);
  const [newSeg, setNewSeg]           = useState({ name: "", description: "", routing_hint: "", email_count: 3, linkedin_msg_count: 2, include_connect_msg: true });
  const [saving, setSaving]           = useState(false);
  const [editSeg, setEditSeg]         = useState<Partial<Segment> | null>(null);
  const [addingSource, setAddingSource] = useState<string | null>(null); // segment id
  const [srcForm, setSrcForm]         = useState({ type: "text" as "text" | "url" | "file", title: "", content: "", url: "" });
  const [srcFiles, setSrcFiles]        = useState<File[]>([]);
  const [srcLoading, setSrcLoading]   = useState(false);
  const [srcFileProgress, setSrcFileProgress] = useState(0);
  const [srcError, setSrcError]       = useState<string | null>(null);
  const [cloningId, setCloningId]     = useState<string | null>(null);
  const [previewSrc, setPreviewSrc]   = useState<{ title: string; url?: string; content?: string } | null>(null);
  const fileInputRef                  = useRef<HTMLInputElement>(null);

  // Estado de edición de guía de estilo (independiente del editSeg de nombre/routing)
  const [styleEdit, setStyleEdit]         = useState<SegmentStyle | null>(null);
  const [styleSaving, setStyleSaving]     = useState(false);
  const [styleSaved, setStyleSaved]       = useState(false);
  // Correos de ejemplo por segmento
  const [segExamples, setSegExamples]     = useState<StyleExample[]>([]);
  const [segExLoading, setSegExLoading]   = useState(false);
  const [segExForm, setSegExForm]         = useState({ subject: "", body: "", contact_name: "", job_title: "" });
  const [segExShowing, setSegExShowing]   = useState(false);
  const [segExSaving, setSegExSaving]     = useState(false);
  const [segExEditId, setSegExEditId]     = useState<string | null>(null);
  const [segExEditForm, setSegExEditForm] = useState({ subject: "", body: "", contact_name: "", job_title: "" });
  const [segExEditSaving, setSegExEditSaving] = useState(false);
  const [segExDeletingId, setSegExDeletingId] = useState<string | null>(null);

  // ICP industries del cliente
  const [icpIndustries, setIcpIndustries] = useState<IcpIndustry[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/training/segments?client_id=${clientId}`);
    if (res.ok) setSegments((await res.json()).segments ?? []);
    setLoading(false);
  }, [clientId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    fetch(`/api/clients/${clientId}/industries`)
      .then((r) => r.ok ? r.json() : { industries: [] })
      .then((d) => setIcpIndustries(d.industries ?? []));
  }, [clientId]);

  // Cargar correos de ejemplo del segmento seleccionado
  useEffect(() => {
    if (!selected) { setSegExamples([]); return; }
    setSegExLoading(true);
    fetch(`/api/training/style-examples?client_id=${clientId}&segment_id=${selected}`)
      .then((r) => r.json())
      .then((d) => setSegExamples(d.examples ?? []))
      .finally(() => setSegExLoading(false));
  }, [selected, clientId]);

  async function createSegment() {
    if (!newSeg.name.trim()) return;
    setSaving(true);
    const res = await fetch("/api/training/segments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, ...newSeg }),
    });
    if (res.ok) {
      const d = await res.json();
      setSegments((p) => [...p, { ...d.segment, segment_sources: [] }]);
      setNewSeg({ name: "", description: "", routing_hint: "", email_count: 3, linkedin_msg_count: 2, include_connect_msg: true });
      setCreating(false);
      setSelected(d.segment.id);
    }
    setSaving(false);
  }

  async function saveEdit(id: string) {
    if (!editSeg) return;
    setSaving(true);
    const res = await fetch(`/api/training/segments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editSeg),
    });
    if (res.ok) {
      const d = await res.json();
      setSegments((p) => p.map((s) => s.id === id ? { ...s, ...d.segment } : s));
      setEditSeg(null);
    }
    setSaving(false);
  }

  async function saveStyle(id: string) {
    if (!styleEdit) return;
    setStyleSaving(true);
    const res = await fetch(`/api/training/segments/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(styleEdit),
    });
    if (res.ok) {
      const d = await res.json();
      setSegments((p) => p.map((s) => s.id === id ? { ...s, ...d.segment } : s));
      setStyleEdit(null);
      setStyleSaved(true);
      setTimeout(() => setStyleSaved(false), 3000);
    }
    setStyleSaving(false);
  }

  async function saveSegExample(segId: string) {
    if (!segExForm.subject.trim() || !segExForm.body.trim()) return;
    setSegExSaving(true);
    const res = await fetch("/api/training/style-examples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, segment_id: segId, email_subject: segExForm.subject, email_body: segExForm.body, contact_name: segExForm.contact_name || null, job_title: segExForm.job_title || null }),
    });
    const d = await res.json();
    if (res.ok && d.example) {
      setSegExamples((p) => [d.example, ...p]);
      setSegExForm({ subject: "", body: "", contact_name: "", job_title: "" });
      setSegExShowing(false);
    }
    setSegExSaving(false);
  }

  async function saveSegExampleEdit() {
    if (!segExEditId || !segExEditForm.subject.trim() || !segExEditForm.body.trim()) return;
    setSegExEditSaving(true);
    const res = await fetch("/api/training/style-examples", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: segExEditId, client_id: clientId, email_subject: segExEditForm.subject, email_body: segExEditForm.body, contact_name: segExEditForm.contact_name || null, job_title: segExEditForm.job_title || null }),
    });
    if (res.ok) {
      setSegExamples((p) => p.map((e) => e.id === segExEditId
        ? { ...e, email_subject: segExEditForm.subject, email_body: segExEditForm.body, contact_name: segExEditForm.contact_name || undefined, job_title: segExEditForm.job_title || undefined }
        : e
      ));
      setSegExEditId(null);
    }
    setSegExEditSaving(false);
  }

  async function deleteSegExample(id: string) {
    setSegExDeletingId(id);
    await fetch(`/api/training/style-examples?id=${id}&client_id=${clientId}`, { method: "DELETE" });
    setSegExamples((p) => p.filter((e) => e.id !== id));
    setSegExDeletingId(null);
  }

  async function deleteSegment(id: string) {
    if (!confirm("¿Eliminar este segmento y todas sus fuentes?")) return;
    await fetch(`/api/training/segments/${id}`, { method: "DELETE" });
    setSegments((p) => p.filter((s) => s.id !== id));
    if (selected === id) setSelected(null);
  }

  async function cloneSegment(id: string) {
    setCloningId(id);
    const res = await fetch(`/api/training/segments/${id}/clone`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId }),
    });
    if (res.ok) {
      const { segment } = await res.json();
      setSegments((p) => [...p, segment]);
      setSelected(segment.id);
      setCreating(false);
    }
    setCloningId(null);
  }

  function resetSrcForm() {
    setSrcForm({ type: "text", title: "", content: "", url: "" });
    setSrcFiles([]);
    setSrcError(null);
    setSrcLoading(false);
    setSrcFileProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const newFiles = Array.from(e.target.files ?? []);
    if (!newFiles.length) return;
    setSrcFiles((prev) => {
      // Acumular archivos evitando duplicados por nombre
      const existing = new Set(prev.map((f) => f.name));
      const merged = [...prev, ...newFiles.filter((f) => !existing.has(f.name))];
      return merged;
    });
    setSrcError(null);
    // Reset el input para poder volver a seleccionar los mismos archivos si se desea
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function readFileContent(file: File): Promise<string> {
    const isPdf = file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf";
    if (isPdf) {
      // Todos los PDFs pasan por Supabase Storage para evitar el límite de
      // Vercel y errores de form-data en archivos con encoding especial.
      const urlRes = await fetch(`/api/training/upload-url?filename=${encodeURIComponent(file.name)}`);
      if (!urlRes.ok) throw new Error("No se pudo obtener URL de subida");
      const { signedUrl, path } = await urlRes.json() as { signedUrl: string; path: string };

      const uploadRes = await fetch(signedUrl, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type || "application/pdf" },
      });
      if (!uploadRes.ok) throw new Error("Error al subir el archivo a Storage");

      const parseRes = await fetch("/api/training/parse-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storage_path: path, client_id: clientId }),
      });
      if (!parseRes.ok) {
        let errMsg = "Error al procesar el PDF";
        try { const d = await parseRes.json(); errMsg = d.error ?? errMsg; } catch { /* usar mensaje por defecto */ }
        throw new Error(errMsg);
      }
      const d = await parseRes.json();
      return d.text as string;
    }
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => resolve((ev.target?.result as string) ?? "");
      reader.onerror = () => reject(new Error("No se pudo leer el archivo"));
      reader.readAsText(file, "UTF-8");
    });
  }

  async function addSource(segmentId: string) {
    setSrcLoading(true);
    setSrcError(null);

    if (srcForm.type === "file" && srcFiles.length > 0) {
      const addedSources: Source[] = [];
      for (let fi = 0; fi < srcFiles.length; fi++) {
        const file = srcFiles[fi];
        let content: string;
        try {
          content = await readFileContent(file);
        } catch (err: unknown) {
          setSrcError((err as Error)?.message ?? "Error al leer archivo");
          setSrcLoading(false);
          return;
        }
        const body = { source_type: "document", title: file.name, content };
        let res: Response;
        try {
          res = await fetch(`/api/training/segments/${segmentId}/sources`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        } catch {
          setSrcError(`Error de red al guardar "${file.name}"`);
          setSrcLoading(false);
          return;
        }
        const d = await res.json();
        if (!res.ok) {
          setSrcError(d.error ?? `Error al guardar "${file.name}"`);
          setSrcLoading(false);
          return;
        }
        addedSources.push(d.source as Source);
        setSrcFileProgress(fi + 1);
      }
      setSegments((p) =>
        p.map((s) =>
          s.id === segmentId
            ? { ...s, segment_sources: [...(s.segment_sources ?? []), ...addedSources] }
            : s
        )
      );
      setAddingSource(null);
      resetSrcForm();
      setSrcLoading(false);
      return;
    }

    // Flujo texto / URL
    const body: Record<string, string> = {
      source_type: srcForm.type === "file" ? "document" : srcForm.type,
      title: srcForm.title.trim(),
    };
    if (srcForm.type === "url") body.url = srcForm.url;
    else body.content = srcForm.content;

    const res = await fetch(`/api/training/segments/${segmentId}/sources`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const d = await res.json();
    if (!res.ok) {
      setSrcError(d.error ?? "Error al guardar la fuente");
      setSrcLoading(false);
      return;
    }
    setSegments((p) =>
      p.map((s) =>
        s.id === segmentId
          ? { ...s, segment_sources: [...(s.segment_sources ?? []), d.source] }
          : s
      )
    );
    setAddingSource(null);
    resetSrcForm();
    setSrcLoading(false);
  }

  async function deleteSource(segmentId: string, sourceId: string) {
    await fetch(`/api/training/sources/${sourceId}`, { method: "DELETE" });
    setSegments((p) =>
      p.map((s) =>
        s.id === segmentId
          ? { ...s, segment_sources: (s.segment_sources ?? []).filter((src) => src.id !== sourceId) }
          : s
      )
    );
  }

  if (loading) return <div className="flex justify-center py-16"><IconLoader2 size={24} className="animate-spin text-ink-muted" /></div>;

  const seg = selected ? segments.find((s) => s.id === selected) : null;

  return (
    <>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
      {/* Lista de segmentos */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-ink">Segmentos</p>
          <button
            onClick={() => { setCreating(true); setSelected(null); }}
            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg transition"
            style={{ background: "#251762", color: "white" }}
          >
            <IconPlus size={12} /> Nuevo
          </button>
        </div>

        {creating && (
          <div className="card px-4 py-4 space-y-3 border-2" style={{ borderColor: "#62E0D8" }}>
            <p className="text-xs font-semibold text-ink uppercase tracking-wide">Nuevo segmento</p>
            <div className="space-y-2">
              <input
                value={newSeg.name}
                onChange={(e) => setNewSeg((p) => ({ ...p, name: e.target.value }))}
                placeholder="Nombre del segmento *"
                className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]"
              />
              <input
                value={newSeg.description}
                onChange={(e) => setNewSeg((p) => ({ ...p, description: e.target.value }))}
                placeholder="Descripción (opcional)"
                className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]"
              />
              <textarea
                value={newSeg.routing_hint}
                onChange={(e) => setNewSeg((p) => ({ ...p, routing_hint: e.target.value }))}
                rows={3}
                placeholder="Criterio de enrutamiento: ¿cuándo debe la IA elegir este segmento? Ej: Empresas con más de 200 empleados en industria fintech o SaaS"
                className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none"
              />
              <SequenceConfig
                emailCount={newSeg.email_count}
                linkedinMsgCount={newSeg.linkedin_msg_count}
                includeConnectMsg={newSeg.include_connect_msg}
                onChange={(f, v) => setNewSeg((p) => ({ ...p, [f]: v }))}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={createSegment}
                disabled={saving || !newSeg.name.trim()}
                className="flex-1 text-sm py-2 rounded-lg text-white disabled:opacity-40 transition"
                style={{ background: "#251762" }}
              >
                {saving ? "Guardando…" : "Crear segmento"}
              </button>
              <button
                onClick={() => { setCreating(false); setNewSeg({ name: "", description: "", routing_hint: "", email_count: 3, linkedin_msg_count: 2, include_connect_msg: true }); }}
                className="px-3 text-sm rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50"
              >
                <IconX size={14} />
              </button>
            </div>
          </div>
        )}

        {!segments.length && !creating && (
          <div className="text-center py-10 text-ink-muted text-sm space-y-2">
            <IconTag size={32} className="mx-auto opacity-20" />
            <p>Sin segmentos aún.</p>
            <p className="text-xs">Crea un segmento para personalizar mensajes por tipo de cliente.</p>
          </div>
        )}

        {segments.map((s) => (
          <div
            key={s.id}
            className="card px-4 py-3 transition hover:shadow-md"
            style={selected === s.id ? { borderColor: "#62E0D8", borderWidth: 2 } : {}}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                className="flex-1 text-left min-w-0"
                onClick={() => { setSelected(s.id); setEditSeg(null); setStyleEdit(null); setCreating(false); }}
              >
                <p className="text-sm font-semibold text-ink truncate">{s.name}</p>
                {s.description && <p className="text-xs text-ink-muted truncate mt-0.5">{s.description}</p>}
                <p className="text-[11px] text-ink-muted mt-1">
                  {(s.segment_sources ?? []).length} fuente{(s.segment_sources ?? []).length !== 1 ? "s" : ""}
                </p>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={(e) => { e.stopPropagation(); cloneSegment(s.id); }}
                  disabled={cloningId === s.id}
                  title="Clonar segmento"
                  className="p-1.5 rounded-lg text-ink-muted hover:text-[#251762] hover:bg-gray-100 transition"
                >
                  {cloningId === s.id
                    ? <IconLoader2 size={13} className="animate-spin" />
                    : <IconCopy size={13} />}
                </button>
                <IconChevronRight size={14} className="text-ink-muted" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Panel de edición del segmento */}
      <div className="lg:col-span-2">
        {!seg && !selected && (
          <EmptyState icon={<IconTag size={48} />} text="Selecciona un segmento para editarlo." />
        )}

        {seg && (
          <div className="space-y-5">
            {/* Header del segmento */}
            <div className="card px-5 py-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                {editSeg ? (
                  <input
                    value={editSeg.name ?? seg.name}
                    onChange={(e) => setEditSeg((p) => ({ ...p, name: e.target.value }))}
                    className="flex-1 text-sm font-semibold border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]"
                  />
                ) : (
                  <div>
                    <p className="font-semibold text-ink">{seg.name}</p>
                    {seg.description && <p className="text-xs text-ink-muted mt-0.5">{seg.description}</p>}
                  </div>
                )}
                <div className="flex gap-1.5 shrink-0">
                  {editSeg ? (
                    <>
                      <button
                        onClick={() => saveEdit(seg.id)}
                        disabled={saving}
                        className="text-xs px-3 py-1.5 rounded-lg text-white transition"
                        style={{ background: "#251762" }}
                      >
                        {saving ? "Guardando…" : "Guardar"}
                      </button>
                      <button onClick={() => setEditSeg(null)} className="text-xs px-3 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50">
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => setEditSeg({ name: seg.name, description: seg.description ?? "", routing_hint: seg.routing_hint, email_count: seg.email_count ?? 3, linkedin_msg_count: seg.linkedin_msg_count ?? 2, include_connect_msg: seg.include_connect_msg ?? true, icp_industry_id: seg.icp_industry_id ?? null })} className="text-xs px-2.5 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center gap-1">
                        <IconEdit size={12} /> Editar
                      </button>
                      <button onClick={() => deleteSegment(seg.id)} className="text-xs px-2.5 py-1.5 rounded-lg border border-red-200 text-red-400 hover:bg-red-50 flex items-center gap-1">
                        <IconTrash size={12} /> Eliminar
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editSeg && (
                <input
                  value={editSeg.description ?? ""}
                  onChange={(e) => setEditSeg((p) => ({ ...p, description: e.target.value }))}
                  placeholder="Descripción (opcional)"
                  className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]"
                />
              )}

              {/* Routing hint */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <IconRoute size={13} style={{ color: "#7C3AED" }} />
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                    Criterio de enrutamiento automático
                  </label>
                </div>
                {editSeg ? (
                  <textarea
                    value={editSeg.routing_hint ?? ""}
                    onChange={(e) => setEditSeg((p) => ({ ...p, routing_hint: e.target.value }))}
                    rows={3}
                    placeholder="Describe cuándo la IA debe elegir este segmento. Ej: Empresas B2B con más de 100 empleados en industria fintech, SaaS o banca digital"
                    className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none"
                  />
                ) : (
                  <div
                    className="text-sm text-ink px-3 py-2.5 rounded-xl"
                    style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.15)" }}
                  >
                    {seg.routing_hint || <span className="text-ink-muted italic">Sin criterio definido</span>}
                  </div>
                )}
                <p className="text-[10px] text-ink-muted">
                  La IA lee este criterio para decidir automáticamente qué segmento aplica a cada contacto.
                </p>
              </div>

              {/* ICP de industria */}
              {(editSeg || seg.icp_industry_id) && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <IconBuildingFactory2 size={13} style={{ color: "#0891B2" }} />
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                      ICP de industria (opcional)
                    </label>
                  </div>
                  {editSeg ? (
                    icpIndustries.length > 0 ? (
                      <select
                        value={editSeg.icp_industry_id ?? ""}
                        onChange={(e) => setEditSeg((p) => ({ ...p, icp_industry_id: e.target.value || null }))}
                        className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] bg-white"
                      >
                        <option value="">— Usar ICP general del cliente —</option>
                        {icpIndustries.map((ind) => (
                          <option key={ind.id} value={ind.id}>{ind.name}</option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-ink-muted italic px-1">
                        Este cliente no tiene industrias de ICP configuradas. Agrégalas en la sección de ICP.
                      </p>
                    )
                  ) : (
                    <div className="text-sm text-ink px-3 py-2 rounded-xl" style={{ background: "rgba(8,145,178,0.06)", border: "1px solid rgba(8,145,178,0.15)" }}>
                      {icpIndustries.find((i) => i.id === seg.icp_industry_id)?.name ?? <span className="text-ink-muted italic">ICP general</span>}
                    </div>
                  )}
                  {icpIndustries.length > 0 && (
                    <p className="text-[10px] text-ink-muted">
                      Si se selecciona, la generación de mensajes para este segmento usará el ICP de la industria en lugar del ICP general.
                    </p>
                  )}
                </div>
              )}

              {/* Configuración de secuencia */}
              <div className="border-t border-[#F0EEF8] pt-4">
                {editSeg ? (
                  <SequenceConfig
                    emailCount={editSeg.email_count ?? seg.email_count ?? 3}
                    linkedinMsgCount={editSeg.linkedin_msg_count ?? seg.linkedin_msg_count ?? 2}
                    includeConnectMsg={editSeg.include_connect_msg ?? seg.include_connect_msg ?? true}
                    onChange={(f, v) => setEditSeg((p) => ({ ...p, [f]: v }))}
                  />
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Configuración de secuencia</p>
                    <div className="flex gap-4 text-sm text-ink">
                      <span><span className="font-semibold">{seg.email_count ?? 3}</span> email{(seg.email_count ?? 3) !== 1 ? "s" : ""}</span>
                      <span><span className="font-semibold">{seg.linkedin_msg_count ?? 2}</span> msg LinkedIn</span>
                      <span className={seg.include_connect_msg ?? true ? "text-ink" : "text-ink-muted"}>
                        {seg.include_connect_msg ?? true ? "✓" : "✗"} Msg en invitación a conectar
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── Guía de estilo del segmento ── */}
            <div className="card px-5 py-4 space-y-4">
              {/* Selector de contexto — siempre visible en la parte superior */}
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted mb-2">Contexto al generar mensajes</p>
                <div className="flex gap-2 flex-wrap">
                  {([
                    { value: "all",          label: "Todo",           desc: "Propuesta de valor + fuentes del segmento" },
                    { value: "icp_only",     label: "Solo ICP",       desc: "Solo propuesta de valor, sin fuentes" },
                    { value: "segment_only", label: "Solo segmento",  desc: "Solo fuentes de conocimiento, sin propuesta de valor" },
                  ] as const).map(opt => {
                    const active = (seg.context_mode ?? "all") === opt.value;
                    return (
                      <button
                        key={opt.value}
                        title={opt.desc}
                        onClick={async () => {
                          await fetch(`/api/training/segments/${seg.id}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ context_mode: opt.value }),
                          });
                          setSegments(prev => prev.map(s => s.id === seg.id ? { ...s, context_mode: opt.value } : s));
                        }}
                        className={`text-xs px-3 py-1.5 rounded-lg border transition-colors ${active
                          ? "border-[#62E0D8] bg-[#62E0D8]/10 text-[#62E0D8] font-semibold"
                          : "border-[#E5E2F0] text-ink-muted hover:bg-gray-50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-ink-muted mt-1.5">
                  {(seg.context_mode ?? "all") === "all"          && "Usa propuesta de valor del cliente más las fuentes de este segmento."}
                  {seg.context_mode === "icp_only"     && "Ignora las fuentes del segmento. Solo usa la propuesta de valor del cliente."}
                  {seg.context_mode === "segment_only" && "Ignora la propuesta de valor. Solo usa las fuentes de conocimiento de este segmento."}
                </p>
              </div>

              <div className="border-t border-[#F0EEF8] pt-1 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-ink text-sm">Guía de estilo</p>
                  <p className="text-xs text-ink-muted mt-0.5">Define el tono, las reglas y el foco de los mensajes para este segmento.</p>
                </div>
                {!styleEdit ? (
                  <button
                    onClick={() => setStyleEdit({
                      message_focus:      seg.message_focus      ?? "",
                      style_tone:         seg.style_tone         ?? "",
                      style_rules:        seg.style_rules        ?? "",
                      style_avoid:        seg.style_avoid        ?? "",
                      style_email_length: seg.style_email_length ?? "corto",
                    })}
                    className="text-xs px-2.5 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center gap-1 shrink-0"
                  >
                    <IconEdit size={12} /> Editar
                  </button>
                ) : (
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => saveStyle(seg.id)}
                      disabled={styleSaving}
                      className="text-xs px-3 py-1.5 rounded-lg text-white transition"
                      style={{ background: "#251762" }}
                    >
                      {styleSaving ? "Guardando…" : styleSaved ? "✓ Guardado" : "Guardar"}
                    </button>
                    <button
                      onClick={() => setStyleEdit(null)}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>

              {styleEdit ? (
                <div className="space-y-4">
                  {/* Foco de mensajes — campo principal */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted flex items-center gap-1">
                      <IconSparkles size={11} style={{ color: "#62E0D8" }} />
                      Foco de los mensajes
                    </label>
                    <textarea
                      value={styleEdit.message_focus}
                      onChange={(e) => setStyleEdit((p) => p && ({ ...p, message_focus: e.target.value }))}
                      rows={3}
                      placeholder="Ej: Los mensajes deben enfocarse en cómo reducir el costo de adquisición de clientes, usando como ángulo principal el tiempo que pierden los equipos de ventas en tareas manuales…"
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white"
                    />
                    <p className="text-[10px] text-ink-muted">Este texto le dice a la IA cuál debe ser el ángulo y objetivo de todos los mensajes generados para este segmento.</p>
                  </div>

                  {/* Largo de email */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Largo de email</label>
                    <div className="flex gap-2">
                      {(["corto", "medio", "largo"] as const).map((len) => (
                        <button
                          key={len}
                          type="button"
                          onClick={() => setStyleEdit((p) => p && ({ ...p, style_email_length: len }))}
                          className="flex-1 py-1.5 text-xs rounded-lg border transition capitalize"
                          style={styleEdit.style_email_length === len
                            ? { background: "#251762", color: "white", borderColor: "#251762" }
                            : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
                          }
                        >
                          {len}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tono */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Tono y personalidad</label>
                    <textarea
                      value={styleEdit.style_tone}
                      onChange={(e) => setStyleEdit((p) => p && ({ ...p, style_tone: e.target.value }))}
                      rows={2}
                      placeholder="Ej: Directo y consultivo, sin ser agresivo. Usa un lenguaje simple y evita el jerga técnica…"
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white"
                    />
                  </div>

                  {/* Reglas */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Reglas de escritura</label>
                    <textarea
                      value={styleEdit.style_rules}
                      onChange={(e) => setStyleEdit((p) => p && ({ ...p, style_rules: e.target.value }))}
                      rows={3}
                      placeholder="Una regla por línea. Ej:&#10;No uses signos de exclamación&#10;El asunto del email no puede superar 7 palabras&#10;Siempre menciona el nombre de la empresa del prospecto"
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white"
                    />
                  </div>

                  {/* Palabras a evitar */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Palabras / frases a evitar</label>
                    <textarea
                      value={styleEdit.style_avoid}
                      onChange={(e) => setStyleEdit((p) => p && ({ ...p, style_avoid: e.target.value }))}
                      rows={2}
                      placeholder="Una por línea. Ej:&#10;solución integral&#10;potenciar&#10;sinergia"
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white"
                    />
                  </div>
                </div>
              ) : (
                // Vista de solo lectura
                <div className="space-y-3 text-sm">
                  {seg.message_focus ? (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted mb-1 flex items-center gap-1">
                        <IconSparkles size={10} style={{ color: "#62E0D8" }} /> Foco de mensajes
                      </p>
                      <p className="text-ink text-sm whitespace-pre-wrap">{seg.message_focus}</p>
                    </div>
                  ) : null}
                  {(seg.style_tone || seg.style_rules || seg.style_avoid || seg.style_email_length) ? (
                    <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink-muted">
                      {seg.style_email_length && <span>Largo: <strong className="text-ink">{seg.style_email_length}</strong></span>}
                      {seg.style_tone && <span>Tono: <strong className="text-ink">{seg.style_tone.slice(0, 60)}{seg.style_tone.length > 60 ? "…" : ""}</strong></span>}
                    </div>
                  ) : null}
                  {!seg.message_focus && !seg.style_tone && !seg.style_rules && !seg.style_avoid && !seg.style_email_length && (
                    <p className="text-xs text-ink-muted italic">Sin guía de estilo configurada. La IA usará la guía global del cliente.</p>
                  )}
                </div>
              )}

              {/* ── Correos de ejemplo del segmento ── */}
              <div className="border-t border-[#F0EEF8] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Correos de ejemplo</p>
                  <button
                    onClick={() => { setSegExShowing((p) => !p); setSegExEditId(null); }}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 transition"
                  >
                    <IconPlus size={12} /> Agregar correo
                  </button>
                </div>
                <p className="text-xs text-ink-muted -mt-1">Pega correos que te gusten para que Claude aprenda tu estilo en este segmento.</p>

                {segExShowing && (
                  <div className="border border-[#E5E2F0] rounded-xl px-4 py-4 space-y-3 bg-gray-50/50">
                    <div className="grid grid-cols-2 gap-2">
                      <input value={segExForm.contact_name} onChange={(e) => setSegExForm((p) => ({ ...p, contact_name: e.target.value }))} placeholder="Nombre del contacto (opcional)" className="text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8] bg-white" />
                      <input value={segExForm.job_title} onChange={(e) => setSegExForm((p) => ({ ...p, job_title: e.target.value }))} placeholder="Cargo (opcional)" className="text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8] bg-white" />
                    </div>
                    <input value={segExForm.subject} onChange={(e) => setSegExForm((p) => ({ ...p, subject: e.target.value }))} placeholder="Asunto del correo" className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8] bg-white" />
                    <textarea value={segExForm.body} onChange={(e) => setSegExForm((p) => ({ ...p, body: e.target.value }))} rows={5} placeholder="Cuerpo del correo…" className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white" />
                    <div className="flex justify-end gap-2">
                      <button onClick={() => { setSegExShowing(false); setSegExForm({ subject: "", body: "", contact_name: "", job_title: "" }); }} className="text-xs px-3 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50">Cancelar</button>
                      <button onClick={() => saveSegExample(seg.id)} disabled={segExSaving || !segExForm.subject.trim() || !segExForm.body.trim()} className="text-xs px-3 py-1.5 rounded-lg text-white disabled:opacity-40" style={{ background: "#251762" }}>{segExSaving ? "Guardando…" : "Guardar correo"}</button>
                    </div>
                  </div>
                )}

                {segExLoading ? (
                  <div className="flex justify-center py-4"><IconLoader2 size={16} className="animate-spin text-ink-muted" /></div>
                ) : segExamples.length === 0 && !segExShowing ? (
                  <p className="text-xs text-ink-muted italic">Sin correos de ejemplo. Agrega uno para que Claude aprenda tu estilo.</p>
                ) : (
                  <div className="space-y-3">
                    {segExamples.map((ex) => (
                      <div key={ex.id} className="border border-[#E5E2F0] rounded-xl px-4 py-3 space-y-2 bg-white">
                        {segExEditId === ex.id ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <input value={segExEditForm.contact_name} onChange={(e) => setSegExEditForm((p) => ({ ...p, contact_name: e.target.value }))} placeholder="Nombre (opcional)" className="text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]" />
                              <input value={segExEditForm.job_title} onChange={(e) => setSegExEditForm((p) => ({ ...p, job_title: e.target.value }))} placeholder="Cargo (opcional)" className="text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]" />
                            </div>
                            <input value={segExEditForm.subject} onChange={(e) => setSegExEditForm((p) => ({ ...p, subject: e.target.value }))} placeholder="Asunto" className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]" />
                            <textarea value={segExEditForm.body} onChange={(e) => setSegExEditForm((p) => ({ ...p, body: e.target.value }))} rows={5} className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none" />
                            <div className="flex justify-end gap-2">
                              <button onClick={() => setSegExEditId(null)} className="text-xs px-3 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50">Cancelar</button>
                              <button onClick={saveSegExampleEdit} disabled={segExEditSaving} className="text-xs px-3 py-1.5 rounded-lg text-white disabled:opacity-40" style={{ background: "#251762" }}>{segExEditSaving ? "Guardando…" : "Guardar"}</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-sm text-ink">{ex.email_subject}</p>
                                {(ex.contact_name || ex.job_title) && (
                                  <p className="text-xs text-ink-muted">{[ex.contact_name, ex.job_title].filter(Boolean).join(" · ")}</p>
                                )}
                              </div>
                              <div className="flex gap-1 shrink-0">
                                <button onClick={() => { setSegExEditId(ex.id); setSegExEditForm({ subject: ex.email_subject, body: ex.email_body, contact_name: ex.contact_name ?? "", job_title: ex.job_title ?? "" }); }} className="p-1.5 rounded-lg text-ink-muted hover:text-[#251762] hover:bg-gray-100 transition"><IconEdit size={13} /></button>
                                <button onClick={() => deleteSegExample(ex.id)} disabled={segExDeletingId === ex.id} className="p-1.5 rounded-lg text-ink-muted hover:text-red-500 hover:bg-red-50 transition"><IconTrash size={13} /></button>
                              </div>
                            </div>
                            <p className="text-xs text-ink-muted line-clamp-2">{ex.email_body}</p>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Fuentes de conocimiento */}
            <div className="card px-5 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-ink text-sm">Fuentes de conocimiento</p>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Agrega documentos, textos o URLs que la IA debe conocer para este segmento.
                  </p>
                </div>
                <button
                  onClick={() => setAddingSource(seg.id)}
                  className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 transition shrink-0"
                >
                  <IconPlus size={12} /> Agregar
                </button>
              </div>

              {addingSource === seg.id && (
                <div className="border border-[#E5E2F0] rounded-xl px-4 py-4 space-y-3 bg-gray-50/50">
                  {/* Selector de tipo + botón cancelar en la misma fila */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {([
                      { t: "text",  label: "Texto",   icon: <IconFileText size={12} /> },
                      { t: "url",   label: "URL",     icon: <IconLink size={12} /> },
                      { t: "file",  label: "Archivo", icon: <IconUpload size={12} /> },
                    ] as const).map(({ t, label, icon }) => (
                      <button
                        key={t}
                        onClick={() => { setSrcForm((p) => ({ ...p, type: t })); setSrcFiles([]); setSrcError(null); }}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition"
                        style={srcForm.type === t
                          ? { background: "#251762", color: "white", borderColor: "#251762" }
                          : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
                        }
                      >
                        {icon}{label}
                      </button>
                    ))}
                    <button
                      onClick={() => { setAddingSource(null); resetSrcForm(); }}
                      className="ml-auto px-2.5 py-1.5 text-xs rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50 flex items-center gap-1"
                    >
                      <IconX size={12} /> Cancelar
                    </button>
                  </div>

                  {/* Título — se oculta en modo archivo (cada archivo usa su propio nombre) */}
                  {srcForm.type !== "file" && (
                    <input
                      value={srcForm.title}
                      onChange={(e) => setSrcForm((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Título (opcional)"
                      className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8] bg-white"
                    />
                  )}

                  {/* Campo según tipo */}
                  {srcForm.type === "text" && (
                    <textarea
                      value={srcForm.content}
                      onChange={(e) => setSrcForm((p) => ({ ...p, content: e.target.value }))}
                      rows={5}
                      placeholder="Pega aquí el texto, descripción del producto, casos de éxito, argumentario de ventas…"
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none bg-white"
                    />
                  )}

                  {srcForm.type === "url" && (
                    <input
                      value={srcForm.url}
                      onChange={(e) => setSrcForm((p) => ({ ...p, url: e.target.value }))}
                      placeholder="https://..."
                      type="url"
                      className="w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8] bg-white"
                    />
                  )}

                  {srcForm.type === "file" && (
                    <div className="space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.txt,.md,.csv,.json,.xml,.html,.htm"
                        multiple
                        className="hidden"
                        onChange={handleFileSelect}
                      />

                      {srcFiles.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="w-full text-sm border-2 border-dashed border-[#E5E2F0] rounded-xl px-4 py-8 text-center hover:border-[#251762] transition"
                        >
                          <div className="text-ink-muted space-y-1">
                            <IconUpload size={20} className="mx-auto opacity-40" />
                            <p>Haz clic para seleccionar archivos</p>
                            <p className="text-xs opacity-60">Puedes seleccionar varios a la vez · .pdf · .txt · .md · .csv</p>
                          </div>
                        </button>
                      ) : (
                        <div className="border border-[#E5E2F0] rounded-xl overflow-hidden">
                          {srcFiles.map((f, i) => (
                            <div key={i} className="flex items-center gap-2 px-3 py-2.5 border-b border-[#F0EEF8] last:border-b-0 bg-white">
                              <IconFileText size={14} style={{ color: "#62E0D8" }} className="shrink-0" />
                              <span className="flex-1 truncate text-sm text-ink">{f.name}</span>
                              <span className="text-xs text-ink-muted shrink-0">{(f.size / 1024).toFixed(0)} KB</span>
                              <button
                                type="button"
                                onClick={() => setSrcFiles((p) => p.filter((_, idx) => idx !== i))}
                                className="shrink-0 text-red-300 hover:text-red-500 transition"
                              >
                                <IconX size={13} />
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full flex items-center justify-center gap-1.5 text-xs py-2 text-ink-muted hover:bg-gray-50 transition border-t border-[#F0EEF8]"
                          >
                            <IconPlus size={12} /> Agregar más archivos
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Error */}
                  {srcError && (
                    <p className="text-xs text-red-500 flex items-center gap-1.5">
                      <IconAlertCircle size={13} /> {srcError}
                    </p>
                  )}

                  {/* Botón guardar */}
                  <button
                    onClick={() => addSource(selected!)}
                    disabled={
                      srcLoading ||
                      (srcForm.type === "text" && !srcForm.content.trim()) ||
                      (srcForm.type === "url"  && !srcForm.url.trim()) ||
                      (srcForm.type === "file" && srcFiles.length === 0)
                    }
                    className="w-full text-sm py-2.5 rounded-lg text-white disabled:opacity-40 transition flex items-center justify-center gap-2"
                    style={{ background: "#251762" }}
                  >
                    {srcLoading ? <IconLoader2 size={13} className="animate-spin" /> : <IconPlus size={13} />}
                    {srcLoading
                      ? srcForm.type === "url"  ? "Obteniendo contenido…"
                      : srcForm.type === "file" ? `Procesando${srcFiles.length > 1 ? ` (${srcFileProgress}/${srcFiles.length})` : ""}…`
                      : "Guardando…"
                      : srcForm.type === "file" && srcFiles.length > 1
                        ? `Agregar ${srcFiles.length} archivos`
                        : "Agregar fuente"
                    }
                  </button>
                </div>
              )}

              {(seg.segment_sources ?? []).length === 0 && addingSource !== seg.id && (
                <div className="text-center py-6 text-ink-muted text-sm">
                  <IconFileText size={24} className="mx-auto opacity-20 mb-2" />
                  <p className="text-xs">Sin fuentes. Agrega textos o URLs para que la IA aprenda sobre este segmento.</p>
                </div>
              )}

              <div className="space-y-2">
                {(seg.segment_sources ?? []).map((src) => (
                  <div
                    key={src.id}
                    className="flex items-start gap-3 px-3 py-2.5 rounded-xl border border-[#E5E2F0] cursor-pointer hover:border-[#62E0D8] hover:bg-[#62E0D8]/5 transition"
                    onClick={() => setPreviewSrc({ title: src.title || src.url || "Texto sin título", url: src.url ?? undefined, content: src.content ?? undefined })}
                  >
                    <div className="mt-0.5 shrink-0">
                      {src.source_type === "url" ? (
                        <IconLink size={14} className="text-ink-muted" />
                      ) : (
                        <IconFileText size={14} className="text-ink-muted" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{src.title || (src.url ?? "Texto sin título")}</p>
                      {src.url && <p className="text-xs text-ink-muted truncate">{src.url}</p>}
                      {src.content && (
                        <p className="text-xs text-ink-muted mt-0.5 line-clamp-2">{src.content.slice(0, 120)}…</p>
                      )}
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); deleteSource(seg.id, src.id); }}
                      className="shrink-0 text-red-300 hover:text-red-500 transition mt-0.5"
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
    {/* Modal de vista previa de fuente */}
    {previewSrc && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setPreviewSrc(null)}>
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between px-6 py-4 border-b border-[#E5E2F0]">
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold text-ink text-base">{previewSrc.title}</h3>
              {previewSrc.url && (
                <a href={previewSrc.url} target="_blank" rel="noopener noreferrer" className="text-xs text-[#62E0D8] hover:underline truncate block mt-0.5">
                  {previewSrc.url}
                </a>
              )}
            </div>
            <button onClick={() => setPreviewSrc(null)} className="shrink-0 ml-4 text-ink-muted hover:text-ink transition">
              <IconX size={18} />
            </button>
          </div>
          <div className="overflow-y-auto px-6 py-4">
            {previewSrc.content ? (
              <p className="text-sm text-ink whitespace-pre-wrap leading-relaxed">{previewSrc.content}</p>
            ) : (
              <p className="text-sm text-ink-muted italic">Sin contenido extraído.</p>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  );
}

// ─── TAB: Laboratorio ─────────────────────────────────────────────────────────

function LabTab({ clientId }: { clientId: string }) {
  const [mode, setMode]               = useState<"search" | "manual">("search");
  const [query, setQuery]             = useState("");
  const [suggestions, setSuggestions] = useState<ContactSuggestion[]>([]);
  const [selected, setSelected]       = useState<ContactSuggestion | null>(null);
  const [searchHasEmail, setSearchHasEmail] = useState(true);
  const [manual, setManual]           = useState({ firstName: "", lastName: "", jobTitle: "", companyName: "", industry: "", companySize: "", hasEmail: true });
  const [generating, setGenerating]   = useState(false);
  const [messages, setMessages]       = useState<GeneratedMessages | null>(null);
  const [edited, setEdited]           = useState<GeneratedMessages>({});
  const [routing, setRouting]         = useState<Routing | null>(null);
  const [saving, setSaving]           = useState(false);
  const [saved, setSaved]             = useState(false);
  const [feedback, setFeedback]       = useState("");
  const [regenerating, setRegenerating] = useState(false);
  const [genError, setGenError]       = useState<string | null>(null);
  const [segmentId, setSegmentId]     = useState<string | null>(null);

  useEffect(() => {
    if (!query.trim() || mode !== "search") { setSuggestions([]); return; }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/contacts?client_id=${clientId}&search=${encodeURIComponent(query)}&limit=6`);
      if (res.ok) setSuggestions((await res.json()).contacts ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [query, clientId, mode]);

  // Actualizar campo simple en edited
  const setField = (f: keyof GeneratedMessages) => (v: string) =>
    setEdited((p) => ({ ...p, [f]: v }));

  // Actualizar email[i].subject o email[i].body en la secuencia
  const setEmailField = (i: number, field: "subject" | "body") => (v: string) =>
    setEdited((p) => {
      const emails = [...(p.emails ?? [])];
      if (!emails[i]) emails[i] = { subject: "", body: "" };
      emails[i] = { ...emails[i], [field]: v };
      return { ...p, emails };
    });

  // Actualizar linkedinMessages[i]
  const setLinkedinMsg = (i: number) => (v: string) =>
    setEdited((p) => {
      const msgs = [...(p.linkedinMessages ?? [])];
      msgs[i] = v;
      return { ...p, linkedinMessages: msgs };
    });

  async function generate(withFeedback?: string) {
    setGenError(null);
    if (mode === "search" && !selected) return;
    if (mode === "manual" && !manual.firstName && !manual.jobTitle) return;

    if (messages) setRegenerating(true); else setGenerating(true);

    const payload: Record<string, unknown> = { client_id: clientId };
    if (mode === "search" && selected) {
      payload.contact_id = selected.id;
      payload.has_email_override = searchHasEmail;
    } else {
      payload.manual = manual;
    }
    if (withFeedback) payload.feedback = withFeedback;

    try {
      const res = await fetch("/api/training/lab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) { setGenError(d.error ?? "Error al generar"); return; }
      const msgs = d.messages as GeneratedMessages;
      // Verificar que se generó algún contenido (secuencia o modo simple)
      const hasContent =
        (msgs?.emails && msgs.emails.length > 0) ||
        (msgs?.linkedinMessages && msgs.linkedinMessages.length > 0) ||
        msgs?.emailSubject || msgs?.emailBody ||
        msgs?.linkedinIcebreaker || msgs?.linkedinIcebreakerNoEmail;
      if (!hasContent) {
        setGenError("Claude no generó contenido. Intenta de nuevo.");
        return;
      }
      setMessages(msgs);
      // Inicializar edited con el objeto completo de mensajes
      setEdited({
        emails:                    msgs.emails                    ? [...msgs.emails]                    : undefined,
        linkedinMessages:          msgs.linkedinMessages          ? [...msgs.linkedinMessages]          : undefined,
        connectMessage:            msgs.connectMessage            ?? undefined,
        emailSubject:              msgs.emailSubject              ?? "",
        emailBody:                 msgs.emailBody                 ?? "",
        linkedinIcebreaker:        msgs.linkedinIcebreaker        ?? "",
        linkedinIcebreakerNoEmail: msgs.linkedinIcebreakerNoEmail ?? "",
      });
      setRouting(d.routing ?? null);
      setSegmentId(d.routing?.segmentId ?? null);
      setFeedback("");
      setSaved(false);
    } catch (err: unknown) {
      setGenError((err as Error)?.message ?? "Error de red");
    } finally {
      setGenerating(false);
      setRegenerating(false);
    }
  }

  async function saveAsExample() {
    setSaving(true);
    const contactName = selected
      ? [selected.first_name, selected.last_name].filter(Boolean).join(" ")
      : [manual.firstName, manual.lastName].filter(Boolean).join(" ");

    // Usar primer email de la secuencia si existe; si no, campos de compatibilidad
    const firstEmail = edited.emails?.[0];
    const firstLinkedin = edited.linkedinMessages?.[0];
    await fetch("/api/training/examples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id:     clientId,
        segment_id:    segmentId ?? undefined,
        contact_name:  contactName || undefined,
        job_title:     (selected?.job_title  ?? manual.jobTitle)    || undefined,
        company_name:  (selected?.company_name ?? manual.companyName) || undefined,
        email_subject: firstEmail?.subject ?? edited.emailSubject ?? "",
        email_body:    firstEmail?.body    ?? edited.emailBody    ?? "",
        icebreaker:    firstLinkedin ?? edited.linkedinIcebreaker ?? "",
      }),
    });
    setSaving(false);
    setSaved(true);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Panel izquierdo */}
      <div className="space-y-4">
        <div className="card px-5 py-4 space-y-4">
          <div className="flex gap-2">
            {(["search", "manual"] as const).map((m) => (
              <button
                key={m}
                onClick={() => { setMode(m); setSelected(null); setQuery(""); }}
                className="text-sm px-3 py-1.5 rounded-lg border transition"
                style={mode === m
                  ? { background: "#251762", color: "white", borderColor: "#251762" }
                  : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
                }
              >
                {m === "search" ? "Buscar contacto" : "Ingresar manual"}
              </button>
            ))}
          </div>

          {mode === "search" && (
            <div className="space-y-3">
              <div className="relative">
                <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Nombre, empresa o cargo…"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-[#E5E2F0] rounded-lg outline-none focus:border-[#62E0D8]"
                />
              </div>
              {suggestions.length > 0 && !selected && (
                <div className="border border-[#E5E2F0] rounded-xl overflow-hidden divide-y divide-[#F0EEF8]">
                  {suggestions.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => { setSelected(c); setSuggestions([]); setQuery([c.first_name, c.last_name].filter(Boolean).join(" ")); }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50 transition"
                    >
                      <div className="w-7 h-7 rounded-full bg-[#251762] flex items-center justify-center text-white text-[10px] font-bold shrink-0">
                        {[c.first_name?.[0], c.last_name?.[0]].filter(Boolean).join("").toUpperCase() || "?"}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink truncate">
                          {[c.first_name, c.last_name].filter(Boolean).join(" ") || "—"}
                        </div>
                        <div className="text-xs text-ink-muted truncate">
                          {[c.job_title, c.company_name].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {selected && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "rgba(98,224,216,0.1)" }}>
                    <IconCheck size={14} style={{ color: "#62E0D8" }} />
                    <span className="text-sm font-medium text-ink">
                      {[selected.first_name, selected.last_name].filter(Boolean).join(" ")}
                      {selected.job_title && <span className="font-normal text-ink-muted"> · {selected.job_title}</span>}
                    </span>
                    <button onClick={() => { setSelected(null); setQuery(""); }} className="ml-auto text-ink-muted hover:text-ink"><IconX size={13} /></button>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-ink cursor-pointer px-1">
                    <input
                      type="checkbox"
                      checked={searchHasEmail}
                      onChange={(e) => setSearchHasEmail(e.target.checked)}
                      className="accent-[#251762]"
                    />
                    Generar email + LinkedIn (desmarcar para solo LinkedIn)
                  </label>
                </div>
              )}
            </div>
          )}

          {mode === "manual" && (
            <div className="grid grid-cols-2 gap-3">
              {[
                { key: "firstName",   label: "Nombre" },
                { key: "lastName",    label: "Apellido" },
                { key: "jobTitle",    label: "Cargo" },
                { key: "companyName", label: "Empresa" },
                { key: "industry",    label: "Industria" },
                { key: "companySize", label: "Tamaño empresa" },
              ].map(({ key, label }) => (
                <div key={key}>
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{label}</label>
                  <input
                    value={(manual as Record<string, unknown>)[key] as string}
                    onChange={(e) => setManual((p) => ({ ...p, [key]: e.target.value }))}
                    className="mt-1 w-full text-sm border border-[#E5E2F0] rounded-lg px-3 py-2 outline-none focus:border-[#62E0D8]"
                  />
                </div>
              ))}
              <label className="col-span-2 flex items-center gap-2 text-sm text-ink cursor-pointer">
                <input type="checkbox" checked={manual.hasEmail} onChange={(e) => setManual((p) => ({ ...p, hasEmail: e.target.checked }))} />
                Tiene email
              </label>
            </div>
          )}

          <button
            onClick={() => generate()}
            disabled={generating || (mode === "search" && !selected) || (mode === "manual" && !manual.firstName && !manual.jobTitle)}
            className="btn-primary w-full flex items-center justify-center gap-2 text-sm disabled:opacity-40"
          >
            {generating ? <IconLoader2 size={14} className="animate-spin" /> : <IconSparkles size={14} />}
            {generating ? "Generando…" : "Generar mensajes"}
          </button>
        </div>

        {messages && (
          <div className="card px-5 py-4 space-y-3">
            <p className="text-sm font-semibold text-ink">Feedback para mejorar</p>
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              rows={3}
              placeholder="Ej: el subject es muy genérico, necesito algo más directo. El body es muy largo, reducirlo a 3 oraciones…"
              className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none"
            />
            <button
              onClick={() => generate(feedback)}
              disabled={regenerating || !feedback.trim()}
              className="w-full flex items-center justify-center gap-2 text-sm px-4 py-2 rounded-lg border border-[#251762] text-[#251762] hover:bg-[#F1EEF7] transition disabled:opacity-40"
            >
              {regenerating ? <IconLoader2 size={13} className="animate-spin" /> : <IconSparkles size={13} />}
              Regenerar con feedback
            </button>
          </div>
        )}
      </div>

      {/* Panel derecho */}
      <div className="space-y-4">
        {genError && (
          <div className="card border-l-4 border-red-400 px-4 py-3 text-red-600 text-sm flex items-center gap-2">
            <IconAlertCircle size={14} /> {genError}
          </div>
        )}

        {!messages && !generating && (
          <EmptyState icon={<IconFlask size={48} />} text="Selecciona un contacto y genera los mensajes para ver el resultado aquí." />
        )}

        {generating && !messages && (
          <div className="card flex flex-col items-center justify-center py-16 gap-3">
            <IconLoader2 size={28} className="animate-spin" style={{ color: "#62E0D8" }} />
            <p className="text-sm text-ink-muted">Generando mensajes personalizados…</p>
          </div>
        )}

        {messages && (
          <div className="space-y-4">
            {/* Routing info */}
            {routing && (
              <div
                className="px-4 py-3 rounded-xl text-sm flex items-start gap-2.5"
                style={{
                  background: routing.segmentId ? "rgba(124,58,237,0.07)" : "rgba(107,104,132,0.07)",
                  border: `1px solid ${routing.segmentId ? "rgba(124,58,237,0.2)" : "rgba(107,104,132,0.15)"}`,
                }}
              >
                <IconRoute size={15} style={{ color: routing.segmentId ? "#7C3AED" : "#9CA3AF", marginTop: 1 }} className="shrink-0" />
                <div>
                  <span className="font-semibold" style={{ color: routing.segmentId ? "#7C3AED" : "#6B7280" }}>
                    {routing.segmentName ? `Segmento: ${routing.segmentName}` : "Sin segmento asignado"}
                  </span>
                  <p className="text-xs text-ink-muted mt-0.5">{routing.reasoning}</p>
                </div>
              </div>
            )}

            <div className="card px-5 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-ink text-sm">Mensajes generados</p>
                {regenerating && <IconLoader2 size={14} className="animate-spin text-ink-muted" />}
              </div>

              {/* ── Secuencia de emails ── */}
              {(edited.emails && edited.emails.length > 0) ? (
                edited.emails.map((em, i) => (
                  <div key={i} className="space-y-2 border border-[#E5E2F0] rounded-xl px-4 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "#251762" }}>
                      📧 Email {i + 1} {i === 0 ? "— Primer contacto" : `— Follow-up ${i}`}
                    </p>
                    <MessageBlock
                      label={`Subject Email ${i + 1}`}
                      value={em.subject}
                      onChange={setEmailField(i, "subject")}
                    />
                    <MessageBlock
                      label={`Body Email ${i + 1}`}
                      value={em.body}
                      onChange={setEmailField(i, "body")}
                    />
                  </div>
                ))
              ) : (
                /* Modo compatibilidad hacia atrás (1 email simple) */
                (edited.emailSubject || edited.emailBody) && (
                  <>
                    <MessageBlock label="Subject {{emailSubject}}" value={edited.emailSubject ?? ""} onChange={setField("emailSubject")} />
                    <MessageBlock label="Email Body {{emailBody}}" value={edited.emailBody ?? ""} onChange={setField("emailBody")} />
                  </>
                )
              )}

              {/* ── Mensaje de invitación a conectar (LinkedIn) ── */}
              {edited.connectMessage !== undefined && (
                <div className="space-y-2 border border-[#E5E2F0] rounded-xl px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "#251762" }}>
                    💼 LinkedIn — Invitación a conectar
                  </p>
                  <div className="space-y-1">
                    <textarea
                      value={edited.connectMessage ?? ""}
                      onChange={(e) => setEdited((p) => ({ ...p, connectMessage: e.target.value }))}
                      rows={3}
                      className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y bg-white"
                    />
                    <p className="text-[10px] text-ink-muted text-right">{(edited.connectMessage ?? "").length}/190 chars</p>
                  </div>
                </div>
              )}

              {/* ── Mensajes de LinkedIn (post-conexión) ── */}
              {(edited.linkedinMessages && edited.linkedinMessages.length > 0) ? (
                edited.linkedinMessages.map((msg, i) => (
                  <div key={i} className="space-y-2 border border-[#E5E2F0] rounded-xl px-4 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1.5" style={{ color: "#251762" }}>
                      💬 LinkedIn {i + 1}
                    </p>
                    <div className="space-y-1">
                      <textarea
                        value={msg}
                        onChange={(e) => setLinkedinMsg(i)(e.target.value)}
                        rows={2}
                        className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y bg-white"
                      />
                      <p className="text-[10px] text-ink-muted text-right">{msg.length}/400 chars</p>
                    </div>
                  </div>
                ))
              ) : (
                /* Modo compatibilidad hacia atrás */
                <>
                  {edited.linkedinIcebreaker && (
                    <MessageBlock label="LinkedIn Icebreaker {{icebreaker}}" value={edited.linkedinIcebreaker ?? ""} onChange={setField("linkedinIcebreaker")} />
                  )}
                  {edited.linkedinIcebreakerNoEmail && (
                    <MessageBlock label="LinkedIn (sin email) {{icebreaker}}" value={edited.linkedinIcebreakerNoEmail ?? ""} onChange={setField("linkedinIcebreakerNoEmail")} />
                  )}
                </>
              )}

              <button
                onClick={saveAsExample}
                disabled={saving || saved}
                className="w-full flex items-center justify-center gap-2 text-sm py-2.5 rounded-xl transition"
                style={saved
                  ? { background: "#EDF9F8", color: "#0F6E56", border: "1px solid #62E0D8" }
                  : { background: "#251762", color: "white" }
                }
              >
                {saving ? <IconLoader2 size={13} className="animate-spin" /> : saved ? <IconCheck size={13} /> : <IconStarFilled size={13} />}
                {saved
                  ? "Guardado como ejemplo aprobado"
                  : routing?.segmentName
                    ? `Guardar en segmento "${routing.segmentName}"`
                    : "Guardar como ejemplo global"
                }
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── TAB: Ejemplos ────────────────────────────────────────────────────────────

function ExamplesTab({ clientId }: { clientId: string }) {
  const [examples, setExamples]     = useState<Example[]>([]);
  const [segments, setSegments]     = useState<Segment[]>([]);
  const [loading, setLoading]       = useState(true);
  const [expanded, setExpanded]     = useState<string | null>(null);
  const [filterSeg, setFilterSeg]   = useState<string>("all");

  const load = useCallback(async () => {
    setLoading(true);
    const [exRes, segRes] = await Promise.all([
      fetch(`/api/training/examples?client_id=${clientId}`),
      fetch(`/api/training/segments?client_id=${clientId}`),
    ]);
    if (exRes.ok)  setExamples((await exRes.json()).examples ?? []);
    if (segRes.ok) setSegments((await segRes.json()).segments ?? []);
    setLoading(false);
  }, [clientId]);

  useEffect(() => { load(); }, [load]);

  async function toggleReply(id: string, had_reply: boolean) {
    await fetch(`/api/training/examples/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ had_reply }),
    });
    setExamples((p) => p.map((e) => e.id === id ? { ...e, had_reply } : e));
  }

  async function deleteExample(id: string) {
    await fetch(`/api/training/examples/${id}`, { method: "DELETE" });
    setExamples((p) => p.filter((e) => e.id !== id));
  }

  if (loading) return <div className="flex justify-center py-16"><IconLoader2 size={24} className="animate-spin text-ink-muted" /></div>;

  const filtered = filterSeg === "all"
    ? examples
    : filterSeg === "__global__"
      ? examples.filter((e) => !e.segment_id)
      : examples.filter((e) => e.segment_id === filterSeg);

  const withReply = filtered.filter((e) => e.had_reply).length;

  return (
    <div className="space-y-4">
      {/* Filtro por segmento */}
      {segments.length > 0 && (
        <div className="flex gap-1.5 flex-wrap">
          {[
            { id: "all",        label: `Todos (${examples.length})` },
            { id: "__global__", label: `Sin segmento (${examples.filter((e) => !e.segment_id).length})` },
            ...segments.map((s) => ({
              id:    s.id,
              label: `${s.name} (${examples.filter((e) => e.segment_id === s.id).length})`,
            })),
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setFilterSeg(opt.id)}
              className="text-xs px-3 py-1.5 rounded-lg border transition"
              style={filterSeg === opt.id
                ? { background: "#251762", color: "white", borderColor: "#251762" }
                : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Stats */}
      <div className="flex gap-3 flex-wrap">
        <div className="card px-4 py-3 text-center min-w-[110px]">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">Total</div>
          <div className="text-2xl font-bold text-ink mt-0.5">{filtered.length}</div>
        </div>
        <div className="card px-4 py-3 text-center min-w-[110px]">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">Con reply</div>
          <div className="text-2xl font-bold mt-0.5" style={{ color: "#0F6E56" }}>{withReply}</div>
        </div>
        <div className="card px-4 py-3 flex-1 min-w-[200px]">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted mb-2">Calidad del dataset</div>
          <div className="w-full bg-gray-100 rounded-full h-2">
            <div className="h-2 rounded-full transition-all" style={{ width: `${Math.min((filtered.length / 10) * 100, 100)}%`, background: "#62E0D8" }} />
          </div>
          <div className="text-[11px] text-ink-muted mt-1">
            {filtered.length < 3 ? "Necesitas al menos 3 ejemplos" : filtered.length < 8 ? "Buen comienzo, sigue agregando" : "Excelente dataset"}
          </div>
        </div>
      </div>

      {filtered.length === 0 && (
        <EmptyState icon={<IconStarFilled size={48} />} text="Sin ejemplos aún. Genera mensajes en el Laboratorio y guárdalos aquí." />
      )}

      <div className="space-y-2">
        {filtered.map((ex) => {
          const segName = segments.find((s) => s.id === ex.segment_id)?.name;
          return (
            <div key={ex.id} className="card border border-[#E5E2F0]">
              <button
                onClick={() => setExpanded((p) => p === ex.id ? null : ex.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 transition rounded-xl"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-sm text-ink truncate">{ex.email_subject}</span>
                    {ex.had_reply && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0" style={{ background: "#DCFCE7", color: "#166534" }}>
                        Con reply
                      </span>
                    )}
                    {segName && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0" style={{ background: "rgba(124,58,237,0.1)", color: "#7C3AED" }}>
                        {segName}
                      </span>
                    )}
                  </div>
                  {(ex.contact_name || ex.job_title) && (
                    <div className="text-xs text-ink-muted mt-0.5">
                      {[ex.contact_name, ex.job_title, ex.company_name].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>
                {expanded === ex.id ? <IconChevronUp size={14} className="text-ink-muted shrink-0" /> : <IconChevronDown size={14} className="text-ink-muted shrink-0" />}
              </button>

              {expanded === ex.id && (
                <div className="px-4 pb-4 border-t border-[#E5E2F0] pt-3 space-y-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Email body</p>
                    <p className="text-sm text-ink mt-1 whitespace-pre-wrap">{ex.email_body}</p>
                  </div>
                  {ex.icebreaker && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Icebreaker LinkedIn</p>
                      <p className="text-sm text-ink mt-1">{ex.icebreaker}</p>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => toggleReply(ex.id, !ex.had_reply)}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border transition"
                      style={ex.had_reply
                        ? { background: "#DCFCE7", color: "#166534", borderColor: "#86EFAC" }
                        : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
                      }
                    >
                      {ex.had_reply ? <IconStarFilled size={12} /> : <IconStar size={12} />}
                      {ex.had_reply ? "Tuvo reply" : "Marcar con reply"}
                    </button>
                    <button
                      onClick={() => deleteExample(ex.id)}
                      className="ml-auto flex items-center gap-1 text-xs text-red-400 hover:text-red-600 transition px-2 py-1.5 rounded-lg hover:bg-red-50"
                    >
                      <IconTrash size={12} /> Eliminar
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── TAB: Guía de estilo ──────────────────────────────────────────────────────

type StyleExample = {
  id: string;
  email_subject: string;
  email_body: string;
  contact_name?: string;
  job_title?: string;
  created_at: string;
};

function StyleTab({ clientId }: { clientId: string }) {
  const [style, setStyle]     = useState<StyleGuide>({ tone: "", rules: "", avoid: "", email_length: "corto" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);

  // Ejemplos de correos
  const [examples, setExamples]         = useState<StyleExample[]>([]);
  const [exForm, setExForm]             = useState({ subject: "", body: "", contact_name: "", job_title: "" });
  const [exSaving, setExSaving]         = useState(false);
  const [exSaved, setExSaved]           = useState(false);
  const [showExForm, setShowExForm]     = useState(false);
  const [deletingId, setDeletingId]     = useState<string | null>(null);
  const [editingId, setEditingId]       = useState<string | null>(null);
  const [editForm, setEditForm]         = useState({ subject: "", body: "", contact_name: "", job_title: "" });
  const [editSaving, setEditSaving]     = useState(false);

  useEffect(() => {
    fetch(`/api/training/style-guide?client_id=${clientId}`)
      .then((r) => r.json())
      .then((d) => { if (d.style) setStyle(d.style); })
      .finally(() => setLoading(false));
  }, [clientId]);

  useEffect(() => {
    fetch(`/api/training/style-examples?client_id=${clientId}`)
      .then((r) => r.json())
      .then((d) => setExamples(d.examples ?? []));
  }, [clientId]);

  async function saveExample() {
    if (!exForm.subject.trim() || !exForm.body.trim()) return;
    setExSaving(true);
    const res = await fetch("/api/training/style-examples", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, email_subject: exForm.subject, email_body: exForm.body, contact_name: exForm.contact_name || null, job_title: exForm.job_title || null }),
    });
    const d = await res.json();
    if (res.ok && d.example) {
      setExamples((prev) => [d.example, ...prev]);
      setExForm({ subject: "", body: "", contact_name: "", job_title: "" });
      setShowExForm(false);
      setExSaved(true);
      setTimeout(() => setExSaved(false), 3000);
    }
    setExSaving(false);
  }

  async function deleteExample(id: string) {
    setDeletingId(id);
    await fetch(`/api/training/style-examples?id=${id}&client_id=${clientId}`, { method: "DELETE" });
    setExamples((prev) => prev.filter((e) => e.id !== id));
    setDeletingId(null);
  }

  function startEdit(ex: StyleExample) {
    setEditingId(ex.id);
    setEditForm({ subject: ex.email_subject, body: ex.email_body, contact_name: ex.contact_name ?? "", job_title: ex.job_title ?? "" });
  }

  async function saveEdit() {
    if (!editingId || !editForm.subject.trim() || !editForm.body.trim()) return;
    setEditSaving(true);
    const res = await fetch("/api/training/style-examples", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: editingId, client_id: clientId, email_subject: editForm.subject, email_body: editForm.body, contact_name: editForm.contact_name || null, job_title: editForm.job_title || null }),
    });
    if (res.ok) {
      setExamples((prev) => prev.map((e) => e.id === editingId
        ? { ...e, email_subject: editForm.subject, email_body: editForm.body, contact_name: editForm.contact_name || undefined, job_title: editForm.job_title || undefined }
        : e
      ));
      setEditingId(null);
    }
    setEditSaving(false);
  }

  const [saveError, setSaveError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/training/style-guide", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: clientId, ...style }),
      });
      const d = await res.json();
      if (!res.ok) {
        setSaveError(d.error ?? "Error al guardar");
        setSaving(false);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch {
      setSaveError("Error de red al guardar");
    }
    setSaving(false);
  }

  if (loading) return <div className="flex justify-center py-16"><IconLoader2 size={24} className="animate-spin text-ink-muted" /></div>;

  const LENGTH_OPTIONS = [
    { value: "corto", label: "Corto",  desc: "3 oraciones" },
    { value: "medio", label: "Medio",  desc: "4-5 oraciones" },
    { value: "largo", label: "Largo",  desc: "6+ oraciones" },
  ];

  return (
    <div className="max-w-2xl space-y-5">
      <p className="text-sm text-ink-muted">
        Estas reglas se inyectan en el prompt de Claude cada vez que se generan mensajes. Cuanto más específico seas, más parecidos serán a como tú escribes.
      </p>

      <div className="card px-5 py-4 space-y-3">
        <h3 className="font-semibold text-ink text-sm">Largo del email</h3>
        <div className="flex gap-2">
          {LENGTH_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setStyle((p) => ({ ...p, email_length: opt.value }))}
              className="flex-1 py-3 rounded-xl border text-center transition"
              style={style.email_length === opt.value
                ? { background: "#251762", color: "white", borderColor: "#251762" }
                : { background: "white", color: "#6B6884", borderColor: "#E5E2F0" }
              }
            >
              <div className="text-sm font-semibold">{opt.label}</div>
              <div className="text-[11px] opacity-70 mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="card px-5 py-4 space-y-2">
        <h3 className="font-semibold text-ink text-sm">Tono y personalidad</h3>
        <p className="text-xs text-ink-muted">Describe el tono con el que quieres sonar.</p>
        <textarea
          value={style.tone}
          onChange={(e) => setStyle((p) => ({ ...p, tone: e.target.value }))}
          rows={3}
          placeholder="Ej: Directo y confiado, sin formalismos. Tuteo siempre. Frases cortas y al punto."
          className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-none"
        />
      </div>

      <div className="card px-5 py-4 space-y-2">
        <h3 className="font-semibold text-ink text-sm">Reglas de escritura</h3>
        <p className="text-xs text-ink-muted">Una regla por línea. Cómo estructuras los mensajes.</p>
        <textarea
          value={style.rules}
          onChange={(e) => setStyle((p) => ({ ...p, rules: e.target.value }))}
          rows={5}
          placeholder={`Ej:\nSiempre abrir con algo específico de la empresa o el cargo.\nTerminar con una pregunta abierta, nunca con "¿Tienes 15 minutos?".\nEl subject nunca lleva signos de pregunta.\nNo usar "espero que estés bien" ni frases de relleno.`}
          className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y"
        />
      </div>

      <div className="card px-5 py-4 space-y-2">
        <h3 className="font-semibold text-ink text-sm">Palabras y frases a NUNCA usar</h3>
        <p className="text-xs text-ink-muted">Una por línea. Claude las evitará activamente.</p>
        <textarea
          value={style.avoid}
          onChange={(e) => setStyle((p) => ({ ...p, avoid: e.target.value }))}
          rows={4}
          placeholder={`Ej:\nespero que estés bien\ndisrupción / disruptivo\nsolución integral\n¿Tienes 15 minutos para una llamada?`}
          className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y"
        />
      </div>

      {saveError && (
        <div className="flex items-center gap-2 text-sm text-red-600 px-3 py-2 rounded-lg bg-red-50 border border-red-200">
          <IconAlertCircle size={14} /> {saveError}
        </div>
      )}

      <button
        onClick={save}
        disabled={saving}
        className="btn-primary flex items-center gap-2 text-sm"
      >
        {saving ? <IconLoader2 size={14} className="animate-spin" /> : saved ? <IconCheck size={14} /> : <IconDeviceFloppy size={14} />}
        {saved ? "Guía guardada" : "Guardar guía de estilo"}
      </button>

      {/* ── Correos de ejemplo ── */}
      <div className="border-t border-[#E5E2F0] pt-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-ink text-sm">Correos de ejemplo</h3>
            <p className="text-xs text-ink-muted mt-0.5">Pega correos que te gusten para que Claude aprenda tu estilo.</p>
          </div>
          <button
            onClick={() => setShowExForm((v) => !v)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg border transition"
            style={{ borderColor: "#62E0D8", color: "#0F6E56", background: showExForm ? "rgba(98,224,216,0.1)" : "white" }}
          >
            <IconPlus size={13} /> Agregar correo
          </button>
        </div>

        {showExForm && (
          <div className="card px-5 py-4 space-y-3 border-2" style={{ borderColor: "#62E0D8" }}>
            <div className="flex gap-3">
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-ink-muted">Nombre del contacto (opcional)</label>
                <input
                  value={exForm.contact_name}
                  onChange={(e) => setExForm((p) => ({ ...p, contact_name: e.target.value }))}
                  placeholder="Ej: María González"
                  className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]"
                />
              </div>
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-ink-muted">Cargo (opcional)</label>
                <input
                  value={exForm.job_title}
                  onChange={(e) => setExForm((p) => ({ ...p, job_title: e.target.value }))}
                  placeholder="Ej: Gerente de Tecnología"
                  className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink-muted">Asunto del correo</label>
              <input
                value={exForm.subject}
                onChange={(e) => setExForm((p) => ({ ...p, subject: e.target.value }))}
                placeholder="Ej: Re: automatización de procesos en NTT Data"
                className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-ink-muted">Cuerpo del correo</label>
              <textarea
                value={exForm.body}
                onChange={(e) => setExForm((p) => ({ ...p, body: e.target.value }))}
                rows={6}
                placeholder="Pega aquí el correo que te gustó..."
                className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setShowExForm(false)} className="text-xs px-3 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50">
                Cancelar
              </button>
              <button
                onClick={saveExample}
                disabled={exSaving || !exForm.subject.trim() || !exForm.body.trim()}
                className="flex items-center gap-1.5 text-xs font-semibold px-4 py-1.5 rounded-lg transition"
                style={{ background: "#251762", color: "white", opacity: (!exForm.subject.trim() || !exForm.body.trim()) ? 0.5 : 1 }}
              >
                {exSaving ? <IconLoader2 size={12} className="animate-spin" /> : <IconCheck size={12} />}
                Guardar ejemplo
              </button>
            </div>
          </div>
        )}

        {exSaved && (
          <div className="flex items-center gap-2 text-sm text-green-700 px-3 py-2 rounded-lg bg-green-50 border border-green-200">
            <IconCheck size={14} /> Ejemplo guardado correctamente
          </div>
        )}

        {examples.length === 0 && !showExForm && (
          <p className="text-xs text-ink-muted italic">Sin ejemplos aún.</p>
        )}

        <div className="space-y-3">
          {examples.map((ex) => (
            <div key={ex.id} className="card px-4 py-3 space-y-2">
              {editingId === ex.id ? (
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <div className="flex-1 space-y-1">
                      <label className="text-xs font-medium text-ink-muted">Nombre del contacto</label>
                      <input value={editForm.contact_name} onChange={(e) => setEditForm((p) => ({ ...p, contact_name: e.target.value }))} placeholder="Opcional" className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]" />
                    </div>
                    <div className="flex-1 space-y-1">
                      <label className="text-xs font-medium text-ink-muted">Cargo</label>
                      <input value={editForm.job_title} onChange={(e) => setEditForm((p) => ({ ...p, job_title: e.target.value }))} placeholder="Opcional" className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-muted">Asunto</label>
                    <input value={editForm.subject} onChange={(e) => setEditForm((p) => ({ ...p, subject: e.target.value }))} className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2 outline-none focus:border-[#62E0D8]" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-ink-muted">Cuerpo</label>
                    <textarea value={editForm.body} onChange={(e) => setEditForm((p) => ({ ...p, body: e.target.value }))} rows={6} className="w-full text-sm border border-[#E5E2F0] rounded-xl px-3 py-2.5 outline-none focus:border-[#62E0D8] resize-y" />
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setEditingId(null)} className="text-xs px-3 py-1.5 rounded-lg border border-[#E5E2F0] text-ink-muted hover:bg-gray-50">Cancelar</button>
                    <button onClick={saveEdit} disabled={editSaving || !editForm.subject.trim() || !editForm.body.trim()} className="flex items-center gap-1.5 text-xs font-semibold px-4 py-1.5 rounded-lg transition" style={{ background: "#251762", color: "white" }}>
                      {editSaving ? <IconLoader2 size={12} className="animate-spin" /> : <IconCheck size={12} />} Guardar cambios
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-ink truncate">{ex.email_subject}</p>
                      {(ex.contact_name || ex.job_title) && (
                        <p className="text-[11px] text-ink-muted mt-0.5">{[ex.contact_name, ex.job_title].filter(Boolean).join(" · ")}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => startEdit(ex)} className="shrink-0 p-1 rounded text-ink-muted hover:text-[#251762] hover:bg-gray-100 transition">
                        <IconEdit size={13} />
                      </button>
                      <button onClick={() => deleteExample(ex.id)} disabled={deletingId === ex.id} className="shrink-0 p-1 rounded text-ink-muted hover:text-red-500 hover:bg-red-50 transition">
                        {deletingId === ex.id ? <IconLoader2 size={13} className="animate-spin" /> : <IconTrash size={13} />}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-ink-muted whitespace-pre-wrap line-clamp-3">{ex.email_body}</p>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── TAB: Aprendizajes del mercado ───────────────────────────────────────────

type LearningItem = {
  id: string;
  observacion: string;
  sugerencia: string;
  basado_en: number;
  fecha: string;
  activo: boolean;
};

type LearningsData = {
  items: LearningItem[];
  generated_at: string | null;
  total_replies_analyzed: number;
  skipped?: string | null;
};

function MarketLearningsTab({ clientId }: { clientId: string }) {
  const [data, setData]           = useState<LearningsData>({ items: [], generated_at: null, total_replies_analyzed: 0 });
  const [loading, setLoading]     = useState(true);
  const [generating, setGenerating] = useState(false);
  const [genMsg, setGenMsg]       = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/training/market-learnings?client_id=${clientId}`)
      .then((r) => r.json())
      .then((d) => setData(d))
      .finally(() => setLoading(false));
  }, [clientId]);

  async function generate() {
    setGenerating(true);
    setGenMsg(null);
    const res = await fetch("/api/training/market-learnings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, action: "generate" }),
    });
    const d: LearningsData = await res.json();
    setData(d);
    if (d.skipped) setGenMsg(d.skipped);
    else setGenMsg(`Aprendizajes actualizados (${d.items.filter((it) => it.activo).length} activos).`);
    setGenerating(false);
    setTimeout(() => setGenMsg(null), 6000);
  }

  async function toggle(item: LearningItem) {
    setTogglingId(item.id);
    const res = await fetch("/api/training/market-learnings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, action: "toggle", item_id: item.id, activo: !item.activo }),
    });
    if (res.ok) setData(await res.json());
    setTogglingId(null);
  }

  async function deleteItem(id: string) {
    setDeletingId(id);
    const res = await fetch("/api/training/market-learnings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, action: "delete", item_id: id }),
    });
    if (res.ok) setData(await res.json());
    setDeletingId(null);
  }

  const active   = data.items.filter((it) => it.activo);
  const archived = data.items.filter((it) => !it.activo);

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="card px-5 py-4 space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-ink text-sm flex items-center gap-1.5">
              <IconBrain size={15} style={{ color: "#62E0D8" }} /> Aprendizajes del mercado
            </h3>
            <p className="text-xs text-ink-muted mt-1">
              La IA analiza las respuestas reales de prospectos en Lemlist y detecta patrones: qué temas generan interés,
              qué objeciones aparecen, qué quitar o agregar a los mensajes. Solo aplica a secuencias de campaña (no al agente SDR).
            </p>
          </div>
          <button
            onClick={generate}
            disabled={generating}
            className="shrink-0 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition"
            style={{ background: "#251762", color: "white", opacity: generating ? 0.7 : 1 }}
          >
            {generating ? <IconLoader2 size={12} className="animate-spin" /> : <IconSparkles size={12} />}
            {generating ? "Analizando…" : "Regenerar aprendizajes"}
          </button>
        </div>

        {data.generated_at && (
          <p className="text-[11px] text-ink-muted">
            Última actualización: {new Date(data.generated_at).toLocaleDateString("es-CL", { day: "2-digit", month: "short", year: "numeric" })}
            {data.total_replies_analyzed > 0 && ` · basado en ${data.total_replies_analyzed} respuestas`}
          </p>
        )}

        {genMsg && (
          <div className={`flex items-center gap-2 text-xs px-3 py-2 rounded-lg border ${genMsg.includes("activos") ? "text-green-700 bg-green-50 border-green-200" : "text-amber-700 bg-amber-50 border-amber-200"}`}>
            {genMsg.includes("activos") ? <IconCheck size={12} /> : <IconAlertCircle size={12} />} {genMsg}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <IconLoader2 size={20} className="animate-spin text-ink-muted" />
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<IconBrain size={40} />}
          text="Sin aprendizajes aún. Haz clic en «Regenerar aprendizajes» para analizar las respuestas de Lemlist."
        />
      ) : (
        <div className="space-y-5">
          {/* Items activos */}
          <div className="space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              Activos — se inyectan en el prompt ({active.length})
            </p>
            {active.length === 0 && (
              <p className="text-xs text-ink-muted italic">Ningún aprendizaje activo. Activa los que quieras aplicar.</p>
            )}
            {active.map((item) => (
              <div key={item.id} className="card px-4 py-3 space-y-1.5 border-l-4" style={{ borderLeftColor: "#62E0D8" }}>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold text-ink flex-1">{item.observacion}</p>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => toggle(item)}
                      disabled={togglingId === item.id}
                      title="Archivar"
                      className="p-1 rounded text-ink-muted hover:text-amber-600 hover:bg-amber-50 transition text-[10px] font-medium"
                    >
                      {togglingId === item.id ? <IconLoader2 size={12} className="animate-spin" /> : "Archivar"}
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      disabled={deletingId === item.id}
                      className="p-1 rounded text-ink-muted hover:text-red-500 hover:bg-red-50 transition"
                    >
                      {deletingId === item.id ? <IconLoader2 size={12} className="animate-spin" /> : <IconTrash size={12} />}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">→ {item.sugerencia}</p>
                <p className="text-[10px] text-ink-muted">Basado en ~{item.basado_en} respuestas · {item.fecha}</p>
              </div>
            ))}
          </div>

          {/* Items archivados */}
          {archived.length > 0 && (
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                Archivados — no se aplican ({archived.length})
              </p>
              {archived.map((item) => (
                <div key={item.id} className="card px-4 py-3 space-y-1.5 opacity-50">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs text-ink flex-1">{item.observacion}</p>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => toggle(item)}
                        disabled={togglingId === item.id}
                        title="Reactivar"
                        className="p-1 rounded text-ink-muted hover:text-green-600 hover:bg-green-50 transition text-[10px] font-medium"
                      >
                        {togglingId === item.id ? <IconLoader2 size={12} className="animate-spin" /> : "Activar"}
                      </button>
                      <button
                        onClick={() => deleteItem(item.id)}
                        disabled={deletingId === item.id}
                        className="p-1 rounded text-ink-muted hover:text-red-500 hover:bg-red-50 transition"
                      >
                        {deletingId === item.id ? <IconLoader2 size={12} className="animate-spin" /> : <IconTrash size={12} />}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-ink-muted">→ {item.sugerencia}</p>
                  <p className="text-[10px] text-ink-muted">Basado en ~{item.basado_en} respuestas · {item.fecha}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

const TAB_CONFIG = [
  { id: "segments"  as Tab, label: "Segmentos",    icon: <IconTag size={16} /> },
  { id: "lab"       as Tab, label: "Laboratorio",  icon: <IconFlask size={16} /> },
  { id: "examples"  as Tab, label: "Ejemplos",     icon: <IconStarFilled size={16} /> },
  { id: "learnings" as Tab, label: "Aprendizajes", icon: <IconBrain size={16} /> },
];

export default function EntrenarModeloPage() {
  const { currentClient } = useClient();
  const [tab, setTab] = useState<Tab>("segments");

  if (!currentClient) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-ink-muted">Selecciona un cliente en el sidebar.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header>
        <div className="label">Outreach · IA</div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <IconBrain size={22} style={{ color: "#62E0D8" }} /> Entrenar modelo
        </h1>
        <p className="text-sm text-ink-muted mt-0.5">
          Define segmentos, agrega fuentes de conocimiento y enseña a la IA a escribir como tú.
        </p>
      </header>

      <div className="flex gap-1 border-b border-[#E5E2F0]">
        {TAB_CONFIG.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition"
            style={tab === t.id
              ? { borderColor: "#62E0D8", color: "#62E0D8" }
              : { borderColor: "transparent", color: "#6B6884" }
            }
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div>
        {tab === "segments"  && <SegmentsTab         clientId={currentClient.id} />}
        {tab === "lab"       && <LabTab               clientId={currentClient.id} />}
        {tab === "examples"  && <ExamplesTab          clientId={currentClient.id} />}
        {tab === "learnings" && <MarketLearningsTab   clientId={currentClient.id} />}
      </div>
    </div>
  );
}
