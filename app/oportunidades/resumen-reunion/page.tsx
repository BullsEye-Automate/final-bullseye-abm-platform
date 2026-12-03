"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconLoader2, IconCopy, IconSparkles, IconBrandWhatsapp, IconMail } from "@tabler/icons-react";
import { ALL_CLIENTS, useClient } from "@/lib/clientContext";
import type { SummaryAi } from "@/lib/formularioReunion/summary";
import { emailHtml, emailSubject, whatsappText, type MeetingData } from "@/lib/formularioReunion/compose";

// Oportunidades → Resumen de reunión (dic-2026, pedido de BullsEye): el KAM,
// con el cliente elegido en el menú, pega la reunión que mandó el SDR y la IA
// la complementa (empresa, contexto, contacto, por qué encaja con el cliente).
// Sale en dos versiones editables: WhatsApp y correo. Correo, teléfono y
// LinkedIn se sacan del texto aquí y no viajan a la IA.

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s)\]>]+/i;
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/;

// Saca los datos de contacto del texto pegado y deja el texto sin ellos
function extractContact(text: string) {
  const correo = (text.match(EMAIL_RE) ?? [""])[0];
  const linkedin = (text.match(LINKEDIN_RE) ?? [""])[0];
  let rest = text.replace(new RegExp(EMAIL_RE, "gi"), "[correo]").replace(new RegExp(LINKEDIN_RE, "gi"), "[linkedin]");
  // Teléfono: el de la línea con 📞 / teléfono / celular, o el primer número largo
  let telefono = "";
  const lines = rest.split("\n");
  const phoneLine = lines.find((l) => /📞|tel[eé]fono|celular|m[oó]vil|whatsapp|fono/i.test(l) && PHONE_RE.test(l));
  const cand = (phoneLine ?? lines.find((l) => (l.match(PHONE_RE)?.[0].replace(/\D/g, "").length ?? 0) >= 8 && !/\d{1,2}\/\d{1,2}\/\d{2,4}/.test(l))) ?? "";
  const m = cand.match(PHONE_RE);
  if (m && m[0].replace(/\D/g, "").length >= 8) {
    telefono = m[0].trim();
    rest = rest.replace(m[0], "[teléfono]");
  }
  return { correo, telefono, linkedin, rest };
}

async function copyText(t: string) {
  await navigator.clipboard.writeText(t);
}
async function copyHtml(html: string, text: string) {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
  } else await navigator.clipboard.writeText(text);
}

function CopyBtn({ label, onCopy }: { label: string; onCopy: () => Promise<void> }) {
  const [done, setDone] = useState<"" | "ok" | "fail">("");
  return (
    <button
      type="button"
      className="btn btn-secondary text-xs inline-flex items-center gap-1.5"
      onClick={() => onCopy().then(() => setDone("ok"), () => setDone("fail")).finally(() => setTimeout(() => setDone(""), 2000))}
    >
      <IconCopy size={14} /> {done === "ok" ? "Copiado" : done === "fail" ? "Cópialo a mano" : label}
    </button>
  );
}

export default function ResumenReunionPage() {
  const { currentClient: selected } = useClient();
  // «Todos los clientes» no sirve: la IA necesita el ICP de un cliente
  const currentClient = selected && selected.id !== ALL_CLIENTS.id ? selected : null;
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [clienteName, setClienteName] = useState("");
  const [texto, setTexto] = useState("");
  const [contact, setContact] = useState({ correo: "", telefono: "", linkedin: "" });
  const [ai, setAi] = useState<SummaryAi | null>(null);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState("");
  const [wsp, setWsp] = useState("");
  const [subject, setSubject] = useState("");
  const mailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/oportunidades/resumen-reunion?check=1").then((r) => r.json()).then((j) => setAllowed(!!j.allowed)).catch(() => setAllowed(false));
  }, []);
  // Cambiar de cliente reinicia todo
  useEffect(() => {
    setClienteName(currentClient?.name ?? "");
    setAi(null); setWsp(""); setSubject(""); setError("");
  }, [currentClient?.id, currentClient?.name]);

  const data: MeetingData | null = useMemo(() => {
    if (!ai) return null;
    return {
      cliente: clienteName.trim() || currentClient?.name || "",
      empresa: ai.empresa, pais: ai.pais, contacto: ai.contacto, cargo: ai.cargo,
      linkedin: contact.linkedin, fecha: ai.fecha, hora: ai.hora, correo: contact.correo, telefono: contact.telefono,
    };
  }, [ai, clienteName, contact, currentClient?.name]);

  // Arma (o rearma) las dos versiones desde la IA y los datos de contacto
  function compose(d: MeetingData | null, a: SummaryAi | null) {
    if (!d || !a) return;
    setWsp(whatsappText(d, a));
    setSubject(emailSubject(d, a));
    if (mailRef.current) mailRef.current.innerHTML = emailHtml(d, a);
  }
  // Solo al llegar un resumen nuevo de la IA (las ediciones no se pisan)
  const lastAi = useRef<SummaryAi | null>(null);
  useEffect(() => {
    if (ai && ai !== lastAi.current) { lastAi.current = ai; compose(data, ai); }
  });

  async function generate() {
    if (!currentClient || !texto.trim()) return;
    const ex = extractContact(texto);
    setContact({ correo: ex.correo, telefono: ex.telefono, linkedin: ex.linkedin });
    setBusy(true); setError(""); setSecs(0);
    const t0 = Date.now();
    const timer = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000);
    try {
      const res = await fetch("/api/oportunidades/resumen-reunion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: currentClient.id, cliente: clienteName, texto: ex.rest }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ai) throw new Error(j.error || `Error ${res.status}`);
      setAi(j.ai);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  }

  if (allowed === null) return <div className="p-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Cargando…</div>;
  if (!allowed) return <div className="p-6 text-sm text-ink-muted">Esta vista es solo para los KAM, Ingri y las líderes de célula.</div>;

  return (
    <div className="p-6 max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2"><IconSparkles size={22} className="text-brand" /> Resumen de reunión</h1>
        <p className="text-sm text-ink-muted mt-1">
          Pega la reunión tal como la mandó el SDR. La IA ordena lo que el SDR averiguó del prospecto y lo complementa con información de la empresa, del contacto y por qué encaja con el cliente, según su ICP.
          Después puedes editar y copiar la versión para WhatsApp o para correo.
        </p>
      </div>

      {!currentClient ? (
        <div className="text-sm p-3 rounded-lg bg-warning-bg text-warning-fg">Primero elige el cliente en el selector del menú: la IA usa el ICP de ese cliente.</div>
      ) : (
        <div className="card space-y-3">
          <div className="flex flex-wrap gap-3 items-end">
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Cliente elegido
              <span className="text-sm font-medium">{currentClient.name}</span>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Nombre del cliente en el mensaje
              <input className="input min-w-[220px]" value={clienteName} onChange={(e) => setClienteName(e.target.value)} placeholder="Ej. Ki" />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            Reunión que envió el SDR
            <textarea
              className="input min-h-[200px] font-mono text-xs"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={"🎯 Nueva reunión agendada!!\n🏢 Empresa…\n👤 Contacto…\n💼 Cargo…\n📅 Fecha…\n💬 Comentario del SDR (lo que averiguó del prospecto)…"}
            />
          </label>
          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-primary inline-flex items-center gap-1.5" disabled={busy || !texto.trim()} onClick={generate}>
              {busy ? <IconLoader2 size={16} className="animate-spin" /> : <IconSparkles size={16} />}
              {busy ? `Investigando… ${secs} s` : ai ? "Volver a generar" : "Complementar con IA"}
            </button>
            <span className="text-xs text-ink-muted">Suele tardar entre 30 s y 2 min. Correo, teléfono y LinkedIn no se envían a la IA.</span>
          </div>
          {error && <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg">{error}</div>}
        </div>
      )}

      {ai && data && (
        <>
          <div className="card space-y-2">
            <div className="text-sm font-medium">Datos del contacto (tomados del texto; corrígelos si hace falta)</div>
            <div className="flex flex-wrap gap-3">
              {(["correo", "telefono", "linkedin"] as const).map((k) => (
                <label key={k} className="flex flex-col gap-1 text-xs text-ink-muted">
                  {k === "correo" ? "Correo" : k === "telefono" ? "Teléfono" : "LinkedIn"}
                  <input className="input min-w-[240px]" value={contact[k]} onChange={(e) => setContact({ ...contact, [k]: e.target.value })} />
                </label>
              ))}
            </div>
            <button type="button" className="btn btn-secondary text-xs" onClick={() => compose(data, ai)}>
              Rearmar los mensajes con estos datos (se pierden las ediciones)
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold flex items-center gap-1.5"><IconBrandWhatsapp size={18} className="text-[#25D366]" /> WhatsApp</div>
                <CopyBtn label="Copiar mensaje" onCopy={() => copyText(wsp)} />
              </div>
              <textarea className="input w-full min-h-[520px] text-sm leading-relaxed" value={wsp} onChange={(e) => setWsp(e.target.value)} />
            </div>

            <div className="card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold flex items-center gap-1.5"><IconMail size={18} className="text-brand" /> Correo</div>
                <CopyBtn
                  label="Copiar cuerpo"
                  onCopy={() => copyHtml(mailRef.current?.innerHTML ?? "", mailRef.current?.innerText ?? "")}
                />
              </div>
              <label className="flex flex-col gap-1 text-xs text-ink-muted">
                Asunto
                <div className="flex gap-2">
                  <input className="input flex-1" value={subject} onChange={(e) => setSubject(e.target.value)} />
                  <CopyBtn label="Copiar" onCopy={() => copyText(subject)} />
                </div>
              </label>
              <div
                ref={mailRef}
                contentEditable
                suppressContentEditableWarning
                className="input w-full min-h-[460px] text-sm leading-relaxed overflow-auto [&_a]:text-brand [&_a]:underline [&_ul]:list-disc"
              />
              <p className="text-[11px] text-ink-muted">Puedes editar el texto aquí mismo. «Copiar cuerpo» lo copia con formato y links para pegarlo en Gmail.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
