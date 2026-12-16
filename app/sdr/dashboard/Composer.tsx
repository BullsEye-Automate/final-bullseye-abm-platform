"use client";

// Ficha del contacto → «Escribir con el agente» (1-dic-2026, pedido de
// BullsEye): el mismo agente de contenido de Jaime de /chat-v2
// (/api/agente-contenido-v2), sin sacarlo de allá. Correo: se envía desde el
// Gmail del SDR (/api/auth/gmail/send, que lo registra en el HubSpot de
// BullsEye). WhatsApp y LinkedIn quedan asistidos por ahora (decisión de
// BullsEye): se copia el mensaje, se abre WhatsApp o el perfil desde el
// teléfono / cuenta del SDR, y «Registrar en HubSpot» lo deja en el historial.
import { useEffect, useState } from "react";
import { IconBrandLinkedin, IconBrandWhatsapp, IconCopy, IconLoader2, IconMail, IconSend, IconSparkles } from "@tabler/icons-react";
import type { ContactChannels } from "@/lib/dashboardSdr/ficha";
import { sdrFetch } from "@/lib/demoMode/sdrFetch";

type Channel = "email" | "whatsapp" | "linkedin";
type Acct = { id: string; sub: string | null };
const TYPES: { id: string; label: string }[] = [
  { id: "cold", label: "Primer contacto" }, { id: "no_contact", label: "Sin contacto telefónico" },
  { id: "followup", label: "Seguimiento" }, { id: "info", label: "Más información" },
  { id: "referral", label: "Derivación / referido" }, { id: "meeting", label: "Confirmación de reunión" },
];
const CHANNELS: { id: Channel; label: string; icon: typeof IconMail }[] = [
  { id: "email", label: "Correo", icon: IconMail }, { id: "whatsapp", label: "WhatsApp", icon: IconBrandWhatsapp }, { id: "linkedin", label: "LinkedIn", icon: IconBrandLinkedin },
];
type Msg = { role: "user" | "assistant"; content: string };

function split(text: string, channel: Channel) {
  const clean = text.replace(/^```(?:\w+)?\s*/m, "").replace(/\s*```\s*$/m, "").trim();
  if (channel === "email" && clean.startsWith("Asunto:")) {
    const nl = clean.indexOf("\n");
    return { subject: (nl >= 0 ? clean.slice(7, nl) : clean.slice(7)).trim(), body: nl >= 0 ? clean.slice(nl + 1).trim() : "" };
  }
  return { subject: "", body: clean };
}

export default function Composer({ acct, companyHs, contact, onLogged }: {
  acct: Acct; companyHs: string; contact: { hs: string; n: string; cargo: string; company: string };
  onLogged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<Channel>("email");
  const [type, setType] = useState("cold");
  const [notes, setNotes] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [tweak, setTweak] = useState("");
  const [busy, setBusy] = useState<"" | "gen" | "send" | "log">("");
  const [ch, setCh] = useState<ContactChannels | null>(null);
  const [chErr, setChErr] = useState<string | null>(null);
  const [gmail, setGmail] = useState<{ email: string | null; userId: string | null } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!open || ch || chErr) return;
    sdrFetch("/api/sdr/dashboard/ficha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: acct.id, sub: acct.sub, hs: companyHs, action: "channels", contact: contact.hs }) })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); setCh(j); })
      .catch((e) => setChErr(e.message));
    sdrFetch("/api/auth/gmail/status").then((r) => r.json()).then((j) => setGmail({ email: j.email ?? null, userId: j.userId ?? null })).catch(() => setGmail({ email: null, userId: null }));
  }, [open, ch, chErr, acct.id, acct.sub, companyHs, contact.hs]);

  const generate = async (extra?: string) => {
    setBusy("gen"); setMsg(null); setOpened(false);
    const history: Msg[] = extra ? [...msgs, { role: "user", content: extra }] : [{ role: "user", content: "Genera el mensaje" }];
    try {
      const r = await sdrFetch("/api/agente-contenido-v2", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: acct.id, messages: history, emailType: type, channel,
          recipientName: ch?.name ?? contact.n, recipientCompany: ch?.company || contact.company, recipientTitle: ch?.cargo ?? contact.cargo,
          contextNotes: notes || undefined,
          // El agente lee el contacto del HubSpot de BullsEye: en un HubSpot propio del cliente va solo con nombre, cargo y empresa
          hubspotContactId: ch && !ch.own ? contact.hs : undefined,
          save: !extra,
        }),
      });
      const j = await r.json();
      if (!r.ok || !j.message) throw new Error(j.error || `Error ${r.status}`);
      setMsgs([...history, { role: "assistant", content: j.message }]);
      const s = split(j.message, channel);
      setSubject(s.subject); setBody(s.body); setTweak("");
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(""); }
  };

  const logActivity = async (kind: "whatsapp" | "linkedin" | "email") => {
    const r = await sdrFetch("/api/sdr/dashboard/ficha", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: acct.id, sub: acct.sub, hs: companyHs, action: "create", kind, body, subject: subject || undefined, contact: contact.hs }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  };

  const sendEmail = async () => {
    if (!ch?.email) return;
    setBusy("send"); setMsg(null);
    try {
      const r = await sdrFetch("/api/auth/gmail/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: ch.email, subject, body, clientId: acct.id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      // El envío ya lo registra en el HubSpot de BullsEye; en un HubSpot propio del cliente se deja la nota
      if (ch.own) await logActivity("email").catch(() => {});
      setMsg({ ok: true, t: `Correo enviado desde ${gmail?.email ?? "tu Gmail"} y registrado en HubSpot.` });
      onLogged();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(""); }
  };

  const openAssisted = async () => {
    try { await navigator.clipboard.writeText(body); } catch { /* sin permiso de portapapeles */ }
    const url = channel === "whatsapp" ? (ch?.whatsapp ? `https://wa.me/${ch.whatsapp}?text=${encodeURIComponent(body)}` : null) : ch?.linkedin ?? null;
    if (url) window.open(url, "_blank", "noopener,noreferrer");
    setOpened(true);
    setMsg({ ok: true, t: channel === "whatsapp" ? "Mensaje listo en WhatsApp (también copiado). Envíalo y luego regístralo." : "Mensaje copiado y perfil abierto: pégalo en LinkedIn, envíalo y luego regístralo." });
  };
  const register = async () => {
    setBusy("log"); setMsg(null);
    try { await logActivity(channel === "whatsapp" ? "whatsapp" : "linkedin"); setMsg({ ok: true, t: "Registrado en HubSpot." }); setOpened(false); onLogged(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(""); }
  };

  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} className="text-xs px-2.5 py-1.5 rounded-lg border bg-white hover:bg-black/5 flex items-center gap-1"><IconSparkles size={12} /> Escribir con el agente</button>
  );
  const missing = channel === "email" ? !ch?.email && "El contacto no tiene correo en HubSpot." : channel === "whatsapp" ? !ch?.whatsapp && "El contacto no tiene celular en HubSpot." : !ch?.linkedin && "El contacto no tiene LinkedIn en HubSpot.";

  return (
    <div className="rounded-lg border bg-white p-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-sm font-semibold flex items-center gap-1.5"><IconSparkles size={14} className="text-brand" /> Agente de contenido</div>
        <div className="flex items-center gap-3 text-xs">
          <a href="/chat-v2" target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">Abrir el agente completo</a>
          <button type="button" onClick={() => setOpen(false)} className="text-ink-muted hover:underline">Cerrar</button>
        </div>
      </div>
      {chErr && <p className="text-xs text-danger-fg">{chErr}</p>}
      <div className="flex flex-wrap gap-1.5">
        {CHANNELS.map((c) => {
          const I = c.icon;
          return <button key={c.id} type="button" onClick={() => { setChannel(c.id); setMsgs([]); setBody(""); setSubject(""); setMsg(null); setOpened(false); }}
            className={`px-3 py-1 rounded-full text-sm border flex items-center gap-1 ${channel === c.id ? "bg-brand text-white border-brand" : "bg-white hover:bg-black/[0.03]"}`}><I size={13} /> {c.label}</button>;
        })}
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Tipo de mensaje
          <select className="input" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">Contexto (opcional)
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej. habló de su proyecto de nube en la llamada" maxLength={500} />
        </label>
      </div>
      {missing && ch && <p className="text-xs text-warning-fg">{missing}</p>}
      <button type="button" disabled={busy !== "" || !ch} onClick={() => generate()} className="px-3 py-1.5 rounded-lg bg-brand text-white text-sm disabled:opacity-50 flex items-center gap-1.5">
        {busy === "gen" ? <IconLoader2 size={14} className="animate-spin" /> : <IconSparkles size={14} />} {msgs.length ? "Generar de nuevo" : "Generar mensaje"}
      </button>

      {(body || subject) && (
        <div className="space-y-2">
          {channel === "email" && <input className="input w-full" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Asunto" placeholder="Asunto" />}
          <textarea className="input w-full min-h-[160px]" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Mensaje" />
          <div className="flex gap-2">
            <input className="input flex-1" value={tweak} onChange={(e) => setTweak(e.target.value)} placeholder="Pídele un ajuste: más corto, otro tono, menciona…" />
            <button type="button" disabled={busy !== "" || !tweak.trim()} onClick={() => generate(tweak.trim())} className="px-3 py-1.5 rounded-lg border text-sm disabled:opacity-50">Ajustar</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {channel === "email" ? (
              gmail?.email ? (
                <button type="button" disabled={busy !== "" || !ch?.email || !subject.trim() || !body.trim()} onClick={sendEmail} className="px-3 py-1.5 rounded-lg bg-brand text-white text-sm disabled:opacity-50 flex items-center gap-1.5">
                  {busy === "send" ? <IconLoader2 size={14} className="animate-spin" /> : <IconSend size={14} />} Enviar desde mi Gmail
                </button>
              ) : gmail ? (
                <a href={gmail.userId ? `/api/auth/gmail?userId=${gmail.userId}` : "#"} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg border text-sm">Conectar mi Gmail (una vez)</a>
              ) : null
            ) : (
              <>
                <button type="button" disabled={busy !== "" || !body.trim() || !!missing} onClick={openAssisted} className="px-3 py-1.5 rounded-lg bg-brand text-white text-sm disabled:opacity-50 flex items-center gap-1.5">
                  <IconCopy size={14} /> {channel === "whatsapp" ? "Abrir en WhatsApp" : "Copiar y abrir perfil"}
                </button>
                <button type="button" disabled={busy !== "" || !body.trim()} onClick={register} className={`px-3 py-1.5 rounded-lg border text-sm disabled:opacity-50 flex items-center gap-1.5 ${opened ? "border-brand text-brand" : ""}`}>
                  {busy === "log" && <IconLoader2 size={14} className="animate-spin" />} Registrar en HubSpot
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {msg && <p className={`text-sm ${msg.ok ? "text-success-fg" : "text-danger-fg"}`}>{msg.t}</p>}
    </div>
  );
}
