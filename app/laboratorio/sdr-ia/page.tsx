"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import BrowserTest from "./BrowserTest";
import AgendaSection, { type Booking, type CalendarCfg, type CalendarLink } from "./AgendaSection";
import { IconLoader2, IconRobot, IconPhoneCall, IconRefresh, IconExternalLink, IconLock } from "@tabler/icons-react";

// Laboratorio SDR IA (dic-2026, privado de Cote Karmy): 1) elegir las mejores
// llamadas de Allo del cliente, 2) generar el libreto con IA (ICP + Voz del
// mercado + transcripciones), 3) publicarlo como agente de voz en ElevenLabs
// y probarlo con una llamada al propio celular.

type Call = { id: string; date: string; duration: number; sdr: string; cargo: string | null; empresa: string | null; score: number | null; nivel: string | null; fortaleza: string | null; meeting: boolean };
type Question = { pregunta: string; por_que: string; que_escuchar: string; califica_si: string; descalifica_si: string };
type Playbook = {
  propuesta_valor: string; perfil_objetivo: string; aperturas: string[]; preguntas: Question[]; criterios_reunion: string[];
  objeciones: { objecion: string; respuesta: string; ejemplo_real: string }[]; frases_que_funcionan: string[]; errores_a_evitar: string[];
  derivar_a_humano: string[]; cierre_agenda: string; mensaje_buzon: string; system_prompt: string; first_message: string;
};
type Version = { id: string; at: string; by: string; model: string; callsUsed: number; notes: string; playbook: Playbook; editedAt?: string };
type Agent = { agentId: string; voiceId: string; agentName: string; llm: string; versionId: string; syncedAt: string };
type Voice = { voice_id: string; name: string; accent: string | null; gender: string | null; preview_url: string | null; spanish: boolean };
type Phone = { id: string; number: string; label: string; provider: string };

const LLMS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-sonnet-4-5"];
const atCL = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/sdr-ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items?.length) return null;
  return (
    <div>
      <div className="label mb-1">{title}</div>
      <ul className="list-disc pl-5 text-sm space-y-1">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

export default function SdrIaPage() {
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [clientId, setClientId] = useState<string>("");
  const [elevenOk, setElevenOk] = useState(true);
  const [fixedRules, setFixedRules] = useState("");
  const [days, setDays] = useState(90);
  const [calls, setCalls] = useState<Call[]>([]);
  const [meta, setMeta] = useState<{ numbers: number; total: number; readAt?: string } | null>(null);
  const [callsLoading, setCallsLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [versions, setVersions] = useState<Version[]>([]);
  const [verId, setVerId] = useState<string>("");
  const [agent, setAgent] = useState<Agent | null>(null);
  const [llmDefault, setLlmDefault] = useState("claude-haiku-5-5");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Edición del prompt
  const [prompt, setPrompt] = useState("");
  const [firstMsg, setFirstMsg] = useState("");
  // Agente
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voiceSearch, setVoiceSearch] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [agentName, setAgentName] = useState("Camila");
  const [llm, setLlm] = useState("");
  const [phones, setPhones] = useState<Phone[]>([]);
  const [phoneId, setPhoneId] = useState("");
  const [toNumber, setToNumber] = useState("");
  const [testName, setTestName] = useState("Cote");
  const [testCompany, setTestCompany] = useState("");
  const [testTitle, setTestTitle] = useState("Gerente de Marketing Digital");
  // Agenda del cliente
  const [calendar, setCalendar] = useState<CalendarCfg | null>(null);
  const [calendarLink, setCalendarLink] = useState<CalendarLink | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [serviceAccount, setServiceAccount] = useState<string | null>(null);

  const client = clients.find((c) => c.id === clientId);
  const version = versions.find((v) => v.id === verId) ?? versions[0];

  useEffect(() => {
    fetch("/api/sdr-ia").then((r) => r.json()).then((j) => {
      setClients(j.clients ?? []);
      setClientId(j.defaultClientId ?? "");
      setElevenOk(!!j.elevenConfigured);
      setFixedRules(j.fixedRules ?? "");
    }).catch((e) => setError(String(e)));
  }, []);

  type CallList = { calls: Call[]; numbers: number; total: number; readAt?: string };
  // Llamadas: se muestran desde la lista guardada; de Allo solo se leen la
  // primera vez (sin lista ni libreto) o con «Releer Allo»
  const applyCalls = useCallback((l: CallList | null, keepIds?: string[]) => {
    if (!l) { setCalls([]); setMeta(null); return; }
    setCalls(l.calls ?? []);
    setMeta({ numbers: l.numbers, total: l.total, readAt: l.readAt });
    const ids = new Set((l.calls ?? []).map((c) => c.id));
    const kept = (keepIds ?? []).filter((id) => ids.has(id));
    // Preselección: las del último libreto o hasta 8 con puntaje ≥ 80 o que agendaron
    const pre = kept.length >= 2 ? kept : (l.calls ?? []).filter((c) => (c.score ?? 0) >= 80 || c.meeting).slice(0, 8).map((c) => c.id);
    setSelected(new Set(pre));
  }, []);

  const loadCalls = useCallback(async (fresh: boolean, keepIds?: string[]) => {
    if (!clientId) return;
    setCallsLoading(true); setError(null);
    try {
      const r = await fetch(`/api/sdr-ia?client_id=${clientId}&days=${days}&part=calls${fresh ? "&fresh=1" : ""}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      applyCalls(j, keepIds);
    } catch (e) { setError((e as Error).message); }
    setCallsLoading(false);
  }, [clientId, days, applyCalls]);

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true); setError(null);
    try {
      const r = await fetch(`/api/sdr-ia?client_id=${clientId}&days=${days}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      const lastIds: string[] = j.versions?.[0]?.callIds ?? [];
      applyCalls(j.callList ?? null, lastIds);
      setVersions(j.versions ?? []);
      setVerId(j.versions?.[0]?.id ?? "");
      if (j.versions?.[0]?.notes) setNotes(j.versions[0].notes);
      setAgent(j.agent ?? null);
      setLlmDefault(j.agentLlmDefault ?? "claude-haiku-5-5");
      setCalendar(j.calendar ?? null); setCalendarLink(j.calendarLink ?? null);
      setBookings(j.bookings ?? []); setServiceAccount(j.serviceAccount ?? null);
      if (j.agent) { setVoiceId(j.agent.voiceId); setAgentName(j.agent.agentName); setLlm(j.agent.llm); }
      else if (j.defaultVoiceId) setVoiceId(j.defaultVoiceId);
      setLoading(false);
      // Sin lista guardada y sin libreto: hay que leer Allo para partir
      if (!j.callList && !(j.versions ?? []).length) await loadCalls(false);
    } catch (e) { setError((e as Error).message); setLoading(false); }
  }, [clientId, days, applyCalls, loadCalls]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    // Indicación de partida para Simplex (pedido del 10-dic-2026)
    setNotes(client?.name.toLowerCase().includes("simplex") ? "Preguntar siempre si la empresa usa un CRM y cuál (o si trabaja con planillas)." : "");
  }, [client?.name]);
  useEffect(() => {
    setPrompt(version?.playbook.system_prompt ?? "");
    setFirstMsg(version?.playbook.first_message ?? "");
  }, [version?.id, version?.editedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const scoredCount = useMemo(() => calls.filter((c) => c.score != null).length, [calls]);

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label); setError(null); setOkMsg(null);
    try { await fn(); } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 12) n.add(id); return n; });

  const generate = () => run("generate", async () => {
    const j = await api({ action: "generate", client_id: clientId, callIds: Array.from(selected), notes });
    setVersions(j.versions); setVerId(j.version.id);
    setOkMsg(`Libreto generado con ${j.version.callsUsed} llamadas.`);
  });
  const save = () => run("save", async () => {
    const j = await api({ action: "save", client_id: clientId, versionId: version!.id, system_prompt: prompt, first_message: firstMsg });
    setVersions(j.versions); setOkMsg("Cambios guardados.");
  });
  const loadVoices = () => run("voices", async () => {
    const j = await api({ action: "voices", search: voiceSearch });
    setVoices(j.voices);
    if (!voiceId && j.voices[0]) setVoiceId(j.voices[0].voice_id);
  });
  const publish = () => run("sync", async () => {
    if (prompt !== version!.playbook.system_prompt || firstMsg !== version!.playbook.first_message) {
      const s = await api({ action: "save", client_id: clientId, versionId: version!.id, system_prompt: prompt, first_message: firstMsg });
      setVersions(s.versions);
    }
    const j = await api({ action: "sync_agent", client_id: clientId, versionId: version!.id, voiceId, agentName, llm: llm || llmDefault });
    setAgent(j.agent);
    setOkMsg(j.created ? "Agente creado en ElevenLabs." : "Agente actualizado en ElevenLabs.");
  });
  const loadPhones = () => run("phones", async () => {
    const j = await api({ action: "phones" });
    setPhones(j.phones);
    if (j.phones[0]) setPhoneId(j.phones[0].id);
    if (!j.phones.length) setOkMsg("No hay números de ElevenLabs que puedan llamar hacia afuera: importa uno (Twilio o SIP con salida) en ElevenLabs → Agents → Phone numbers.");
  });
  const testCall = () => run("call", async () => {
    const j = await api({ action: "test_call", client_id: clientId, phoneId, toNumber, contactName: testName, company: testCompany, title: testTitle });
    setOkMsg(`${j.message}. Te debería sonar el teléfono en unos segundos.`);
  });

  const p = version?.playbook;

  return (
    <div className="p-6 space-y-5 max-w-6xl">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2"><IconRobot size={22} /> SDR IA · laboratorio</h1>
          <p className="text-sm text-ink-muted mt-1">Agente de voz de venta consultiva que aprende del ICP del cliente y de las mejores llamadas de Allo.</p>
          <p className="text-xs text-ink-muted mt-1 inline-flex items-center gap-1"><IconLock size={12} /> Privado: solo tú lo ves en el menú y en la API.</p>
        </div>
        <div className="flex items-center gap-2">
          <select className="input w-56" value={clientId} onChange={(e) => setClientId(e.target.value)}>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input w-32" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} días</option>)}
          </select>
        </div>
      </div>

      {error && <div className="card bg-danger-bg text-danger-fg text-sm">{error}</div>}
      {okMsg && <div className="card bg-success-bg text-success-fg text-sm">{okMsg}</div>}

      {/* 1. Llamadas */}
      <section className="card space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">1. Mejores llamadas de los SDR</h2>
            <p className="text-xs text-ink-muted">
              Salientes conectadas (≥ 1 min) de {meta?.numbers ?? "…"} números de Allo del cliente · {meta?.total ?? "…"} llamadas en el período · {scoredCount} con puntaje de Allo.
              Elige entre 2 y 12 (vienen marcadas las del último libreto o, si no hay, las con puntaje alto o que agendaron).
              {meta?.readAt && <> Leídas de Allo el {atCL(meta.readAt)}; quedan guardadas y solo se vuelven a leer con «Releer Allo».</>}
            </p>
          </div>
          <button className="btn-secondary" onClick={() => loadCalls(true, Array.from(selected))} disabled={callsLoading || loading}><IconRefresh size={16} /> {meta ? "Releer Allo" : "Leer llamadas de Allo"}</button>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-ink-muted py-6"><IconLoader2 className="animate-spin" size={16} /> Cargando…</div>
        ) : callsLoading ? (
          <div className="flex items-center gap-2 text-sm text-ink-muted py-6"><IconLoader2 className="animate-spin" size={16} /> Leyendo llamadas de Allo… (puede tardar un minuto)</div>
        ) : !meta ? (
          <p className="text-sm text-ink-muted py-4">Las llamadas de este período aún no se han leído de Allo. Solo hace falta para generar un libreto nuevo: usa «Leer llamadas de Allo».</p>
        ) : !calls.length ? (
          <p className="text-sm text-ink-muted py-4">Sin llamadas conectadas en el período. Revisa que el cliente tenga números de Allo asignados en Configuración → Cliente.</p>
        ) : (
          <div className="max-h-[420px] overflow-auto border rounded-lg">
            <table className="w-full text-sm">
              <thead className="text-xs text-ink-muted bg-[#FAF9FD] sticky top-0">
                <tr><th className="px-3 py-2" /><th className="px-3 py-2 text-left">Fecha</th><th className="px-3 py-2 text-left">SDR</th><th className="px-3 py-2 text-left">Cargo · empresa</th><th className="px-3 py-2 text-right">Duración</th><th className="px-3 py-2 text-right">Puntaje</th><th className="px-3 py-2 text-left">Lo mejor de la llamada</th></tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id} className="border-t align-top hover:bg-[#FAF9FD] cursor-pointer" onClick={() => toggle(c.id)}>
                    <td className="px-3 py-2"><input type="checkbox" checked={selected.has(c.id)} readOnly /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{atCL(c.date)}</td>
                    <td className="px-3 py-2">{c.sdr}</td>
                    <td className="px-3 py-2">{[c.cargo, c.empresa].filter(Boolean).join(" · ") || "—"}{c.meeting && <span className="chip ml-1">agendó</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{mmss(c.duration)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{c.score ?? "—"}</td>
                    <td className="px-3 py-2 text-xs text-ink-muted max-w-[320px]">{c.fortaleza ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div>
          <div className="label mb-1">Indicaciones obligatorias para el libreto</div>
          <textarea className="input min-h-[70px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: preguntar si usa CRM y cuál; no ofrecer precios; la reunión es con el gerente comercial del cliente…" />
        </div>
        <div className="flex items-center gap-3">
          <button className="btn-primary" onClick={generate} disabled={!!busy || selected.size < 2}>
            {busy === "generate" ? <><IconLoader2 className="animate-spin" size={16} /> Generando libreto (1–3 min)…</> : `Generar libreto con ${selected.size} llamadas`}
          </button>
          <span className="text-xs text-ink-muted">Usa el ICP, el Contexto IA y la Voz del mercado del cliente. Costo aprox. US$0,10–0,30 por libreto.</span>
        </div>
      </section>

      {/* 2. Libreto */}
      {p && (
        <section className="card space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">2. Libreto del agente</h2>
            <select className="input w-72" value={version!.id} onChange={(e) => setVerId(e.target.value)}>
              {versions.map((v) => <option key={v.id} value={v.id}>{atCL(v.at)} · {v.callsUsed} llamadas{v.editedAt ? " · editado" : ""}{agent?.versionId === v.id ? " · publicado" : ""}</option>)}
            </select>
          </div>
          <div className="grid md:grid-cols-2 gap-4 text-sm">
            <div><div className="label mb-1">Propuesta de valor</div><p>{p.propuesta_valor}</p></div>
            <div><div className="label mb-1">A quién se llama</div><p>{p.perfil_objetivo}</p></div>
          </div>
          <List title="Aperturas" items={p.aperturas} />
          <div>
            <div className="label mb-1">Preguntas de precalificación</div>
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full text-sm">
                <thead className="text-xs text-ink-muted bg-[#FAF9FD]"><tr><th className="px-3 py-2 text-left">Pregunta</th><th className="px-3 py-2 text-left">Para qué</th><th className="px-3 py-2 text-left">Califica si</th><th className="px-3 py-2 text-left">Descalifica si</th></tr></thead>
                <tbody>{p.preguntas.map((q, i) => (
                  <tr key={i} className="border-t align-top"><td className="px-3 py-2 font-medium">{q.pregunta}<div className="text-xs text-ink-muted font-normal mt-1">Escuchar: {q.que_escuchar}</div></td><td className="px-3 py-2">{q.por_que}</td><td className="px-3 py-2">{q.califica_si}</td><td className="px-3 py-2">{q.descalifica_si}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
          <List title="Cuándo proponer la reunión" items={p.criterios_reunion} />
          <div>
            <div className="label mb-1">Objeciones</div>
            <div className="space-y-2">{p.objeciones.map((o, i) => (
              <details key={i} className="border rounded-lg px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">«{o.objecion}»</summary><p className="mt-2">{o.respuesta}</p><p className="mt-1 text-xs text-ink-muted">En una llamada real: {o.ejemplo_real}</p></details>
            ))}</div>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <List title="Frases que funcionan" items={p.frases_que_funcionan} />
            <List title="Errores a evitar" items={p.errores_a_evitar} />
            <List title="Pasar a un humano cuando" items={p.derivar_a_humano} />
            <div className="space-y-3 text-sm">
              <div><div className="label mb-1">Cierre y agenda</div><p>{p.cierre_agenda}</p></div>
              <div><div className="label mb-1">Mensaje de buzón</div><p>{p.mensaje_buzon}</p></div>
            </div>
          </div>
          <div className="space-y-2">
            <div className="label">Primera frase del agente</div>
            <input className="input" value={firstMsg} onChange={(e) => setFirstMsg(e.target.value)} />
            <div className="label">Prompt del agente de voz (editable)</div>
            <textarea className="input min-h-[320px] font-mono text-xs" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            <details className="text-xs text-ink-muted"><summary className="cursor-pointer">Reglas fijas que se agregan siempre al publicar</summary><pre className="whitespace-pre-wrap mt-2">{fixedRules}</pre></details>
            <button className="btn-secondary" onClick={save} disabled={!!busy}>{busy === "save" ? "Guardando…" : "Guardar cambios"}</button>
          </div>
        </section>
      )}

      {/* 3. Agente de voz */}
      {p && (
        <section className="card space-y-4">
          <h2 className="text-base font-semibold">3. Agente de voz en ElevenLabs</h2>
          {!elevenOk && <p className="text-sm bg-warning-bg text-warning-fg rounded-lg px-3 py-2">Falta la variable <code>ELEVENLABS_API_KEY</code> en Vercel (ElevenLabs → Settings → API keys). Después de agregarla hay que hacer un deploy nuevo.</p>}
          <div className="grid md:grid-cols-3 gap-3">
            <div><div className="label mb-1">Nombre del agente</div><input className="input" value={agentName} onChange={(e) => setAgentName(e.target.value)} /></div>
            <div><div className="label mb-1">Modelo con que conversa</div>
              <select className="input" value={llm || llmDefault} onChange={(e) => setLlm(e.target.value)}>{LLMS.map((m) => <option key={m} value={m}>{m}{m === "claude-haiku-5-5" ? " (más rápido)" : ""}</option>)}</select>
            </div>
            <div><div className="label mb-1">Voz</div>
              <div className="flex gap-2">
                <input className="input" placeholder="Buscar (ej. chilean, latin)" value={voiceSearch} onChange={(e) => setVoiceSearch(e.target.value)} />
                <button className="btn-secondary" onClick={loadVoices} disabled={!!busy || !elevenOk}>{busy === "voices" ? "…" : "Buscar"}</button>
              </div>
            </div>
          </div>
          {voices.length > 0 && (
            <div className="max-h-56 overflow-auto border rounded-lg divide-y">
              {voices.map((v) => (
                <label key={v.voice_id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-[#FAF9FD]">
                  <input type="radio" name="voice" checked={voiceId === v.voice_id} onChange={() => setVoiceId(v.voice_id)} />
                  <span className="font-medium w-48 truncate">{v.name}</span>
                  <span className="text-xs text-ink-muted w-40">{[v.gender, v.accent].filter(Boolean).join(" · ")}{v.spanish ? " · español" : ""}</span>
                  {v.preview_url && <audio controls preload="none" src={v.preview_url} className="h-8" />}
                </label>
              ))}
            </div>
          )}
          {!voices.length && voiceId && <p className="text-xs text-ink-muted">Voz actual: {voiceId}</p>}
          <div className="flex items-center gap-3 flex-wrap">
            <button className="btn-primary" onClick={publish} disabled={!!busy || !elevenOk || !voiceId}>
              {busy === "sync" ? <><IconLoader2 className="animate-spin" size={16} /> Publicando…</> : agent ? "Actualizar agente con esta versión" : "Crear agente en ElevenLabs"}
            </button>
            {agent && (
              <a className="text-sm text-brand inline-flex items-center gap-1 hover:underline" href={`https://elevenlabs.io/app/agents/agents/${agent.agentId}`} target="_blank" rel="noreferrer">
                Abrir y probar en ElevenLabs <IconExternalLink size={14} />
              </a>
            )}
            {agent && <span className="text-xs text-ink-muted">Publicado {atCL(agent.syncedAt)} · versión {versions.find((v) => v.id === agent.versionId) ? atCL(versions.find((v) => v.id === agent.versionId)!.at) : agent.versionId}</span>}
          </div>

          {agent && (
            <div className="border-t pt-4 space-y-3">
              <div className="label">Prospecto de prueba</div>
              <p className="text-xs text-ink-muted">El agente usa estos datos en la prueba del navegador y en la llamada. Cambia el cargo para ver cómo adapta la apertura y las preguntas (CRM, e-commerce, growth, trade marketing, gerente general…).</p>
              <div className="grid md:grid-cols-3 gap-2">
                <div><div className="text-xs text-ink-muted mb-1">Nombre</div><input className="input" value={testName} onChange={(e) => setTestName(e.target.value)} /></div>
                <div><div className="text-xs text-ink-muted mb-1">Empresa ficticia</div><input className="input" placeholder="Ej. Ferretería Sur" value={testCompany} onChange={(e) => setTestCompany(e.target.value)} /></div>
                <div><div className="text-xs text-ink-muted mb-1">Cargo</div><input className="input" placeholder="Ej. Head of CRM" value={testTitle} onChange={(e) => setTestTitle(e.target.value)} /></div>
              </div>
              <div className="label pt-2">Probar en el navegador</div>
              <p className="text-xs text-ink-muted">Conversa con el agente usando el micrófono del computador, sin número de teléfono. Suena algo mejor que por teléfono.</p>
              <BrowserTest clientId={clientId} contactName={testName} company={testCompany} title={testTitle} />
            </div>
          )}

          {agent && (
            <div className="border-t pt-4 space-y-3">
              <div className="label">Llamada de prueba a tu celular</div>
              <p className="text-xs text-ink-muted">El agente llama desde un número importado en ElevenLabs (Twilio o SIP). Úsalo para probarlo tú; para llamar a prospectos falta la etapa siguiente (lista, horarios, registro en HubSpot y paso a humano).</p>
              <div className="grid md:grid-cols-3 gap-2 items-end">
                <div className="md:col-span-2"><div className="text-xs text-ink-muted mb-1">Llama desde</div>
                  <div className="flex gap-2">
                    <select className="input" value={phoneId} onChange={(e) => setPhoneId(e.target.value)}>
                      <option value="">—</option>
                      {phones.map((ph) => <option key={ph.id} value={ph.id}>{ph.number} {ph.label && `· ${ph.label}`}</option>)}
                    </select>
                    <button className="btn-secondary" onClick={loadPhones} disabled={!!busy}>{busy === "phones" ? "…" : "Cargar"}</button>
                  </div>
                </div>
                <div><div className="text-xs text-ink-muted mb-1">A tu número</div><input className="input" placeholder="+569…" value={toNumber} onChange={(e) => setToNumber(e.target.value)} /></div>
              </div>
              <button className="btn-primary" onClick={testCall} disabled={!!busy || !phoneId || !toNumber}>
                <IconPhoneCall size={16} /> {busy === "call" ? "Llamando…" : "Llamarme ahora"}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Agenda del cliente */}
      {clientId && (
        <AgendaSection clientId={clientId} clientName={client?.name ?? ""} hasAgent={!!agent} serviceAccount={serviceAccount}
          calendar={calendar} link={calendarLink} bookings={bookings} />
      )}
    </div>
  );
}
