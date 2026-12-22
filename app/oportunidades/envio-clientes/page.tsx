"use client";

// Oportunidades → Envío a clientes (22-dic-2026, pedido de Ingri): las reuniones
// agendadas que hay que informar a cada cliente, el mensaje tal como saldría y
// el modo de envío. Reglas y destinatarios en lib/envioClientes/rules.ts.
import { useCallback, useEffect, useState } from "react";
import { IconBrandWhatsapp, IconCopy, IconLoader2, IconMail, IconMailForward, IconRefresh, IconSend } from "@tabler/icons-react";
import type { Item, Modo, Remitente } from "@/lib/envioClientes/server";
import type { Mensaje, Sociedad } from "@/lib/envioClientes/rules";
import type { Quitado } from "@/lib/envioClientes/tono";

const API = "/api/oportunidades/envio-clientes";
type Panel = {
  config: { modo: Modo; remitente: Remitente; by: string | null; at: string | null };
  hoy: string; avisos: string[]; sinConfig: Record<string, number>; gmail: boolean; items: Item[];
  enviadas: { id: string; destino: string; empresa: string; contacto: string; fecha: string; hora: string; at: string; by: string; via: string }[];
  puede: { aprobar: boolean; modo: boolean };
};
type Detalle = { item: Item; mensaje: Mensaje; quitado: Quitado[]; conservar: string[]; sociedad: Sociedad | null; omitir: string[]; nota: string; pideRut: boolean };

const MODO: Record<Modo, { nombre: string; que: string }> = {
  apagado: { nombre: "Apagado", que: "No sale nada." },
  prueba: { nombre: "Prueba", que: "Todo le llega a Ingri con copia a Robin. Ningún cliente recibe nada." },
  aprobacion: { nombre: "Con tu aprobación", que: "Cada mensaje espera que aprietes Enviar." },
  automatico: { nombre: "Automático", que: "Lo completo sale solo a los 10 minutos. Lo que tiene dudas te espera aquí." },
};
const SECCIONES: [string, string][] = [["lo_que_conto", "Lo que nos contó"], ["sobre_empresa", "Sobre la empresa"], ["contexto", "Contexto"], ["sobre_contacto", "Sobre el contacto"], ["por_que_encaja", "Por qué encaja"]];
const dia = (f: string) => f.split("-").reverse().join("/");
const momento = (iso: string) => new Date(iso).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const VIA: Record<string, string> = { correo: "Enviada por correo", whatsapp: "Enviada por WhatsApp", prueba: "Prueba enviada", descartada: "No se envió" };

export default function EnvioClientesPage() {
  const [data, setData] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [busy, setBusy] = useState("");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [det, setDet] = useState<Detalle | null>(null);
  const [nota, setNota] = useState("");
  const [rut, setRut] = useState({ razon: "", rut: "" });

  const cargar = useCallback(async () => {
    const r = await fetch(API), j = await r.json().catch(() => ({}));
    if (!r.ok) { setError(j.error || "No se pudo cargar"); return; }
    setError(""); setData(j);
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const abrir = useCallback(async (id: string) => {
    setAbierta(id); setDet(null); setAviso("");
    const r = await fetch(`${API}?id=${encodeURIComponent(id)}`), j = await r.json().catch(() => ({}));
    if (!r.ok) { setAviso(j.error || "No se pudo abrir"); setAbierta(null); return; }
    setDet(j); setNota(j.nota ?? ""); setRut({ razon: j.sociedad?.razon ?? "", rut: j.sociedad?.rut ?? "" });
  }, []);

  // La alerta por correo abre directo su reunión (?id=)
  useEffect(() => { const id = new URLSearchParams(window.location.search).get("id"); if (id) void abrir(id); }, [abrir]);

  async function hacer(action: string, body: Record<string, unknown>, ok: string, sigueAbierta = false) {
    setBusy(action); setAviso("");
    try {
      const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      if (sigueAbierta && abierta) await abrir(abierta); else if (action !== "probar") { setAbierta(null); setDet(null); }
      setAviso(ok);
    } catch (e) { setAviso((e as Error).message); }
    finally { await cargar().catch(() => {}); setBusy(""); }
  }

  if (error) return <div className="p-6"><div className="card text-sm bg-danger-bg text-danger-fg">{error}</div></div>;
  if (!data) return <div className="p-6 text-sm text-ink-muted"><IconLoader2 size={16} className="animate-spin inline" /> Leyendo la planilla de reuniones…</div>;

  const { config, puede } = data, vivo = config.modo === "aprobacion" || config.modo === "automatico";
  const nuevas = data.items.filter((i) => !i.yaEstaba), previas = data.items.filter((i) => i.yaEstaba);
  const cambiarModo = (m: Modo) => {
    if (m === config.modo) return;
    if ((m === "automatico" || m === "aprobacion") && !confirm(m === "automatico" ? "¿Encender el envío automático? Las reuniones nuevas y completas saldrán solas a los clientes." : "¿Encender el envío con tu aprobación? Los mensajes que apruebes les llegarán a los clientes.")) return;
    void hacer("modo", { modo: m }, `Modo cambiado a ${MODO[m].nombre}.`);
  };

  const lista = (items: Item[], vacio: string) => items.length === 0 ? <p className="text-sm text-ink-muted">{vacio}</p> : (
    <ul className="divide-y">
      {items.map((i) => (
        <li key={i.id} className="py-3">
          <button type="button" className="w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1" aria-expanded={abierta === i.id} onClick={() => (abierta === i.id ? (setAbierta(null), setDet(null)) : void abrir(i.id))}>
            {i.canal === "whatsapp" ? <IconBrandWhatsapp size={16} /> : <IconMail size={16} />}
            <span className="font-medium text-sm">{i.destino} / {i.empresa}</span>
            <span className="text-xs text-ink-muted">{i.contacto} · {i.fecha ? dia(i.fecha) : "sin fecha"} {i.hora}{i.tipo === "reagendada" && i.antes ? ` · antes ${dia(i.antes.fecha)} ${i.antes.hora}` : ""}</span>
            {i.tipo === "reagendada" && <span className="text-xs px-2 py-0.5 rounded-full bg-warning-bg text-warning-fg">Reagendada</span>}
            {!i.falta.length && !i.duda.length && !i.incierto && <span className="text-xs px-2 py-0.5 rounded-full bg-success-bg text-success-fg">Completa</span>}
          </button>
          {(i.incierto || i.falta.length > 0 || i.duda.length > 0) && (
            <p className="text-xs mt-1">{i.incierto && <span className="text-danger-fg">No se sabe si salió. </span>}{i.falta.length > 0 && <span className="text-danger-fg">{i.falta.join(" · ")}</span>}{i.falta.length > 0 && i.duda.length > 0 && " · "}<span className="text-warning-fg">{i.duda.join(" · ")}</span></p>
          )}
          {abierta === i.id && (det ? vista(det) : <p className="text-sm text-ink-muted mt-2"><IconLoader2 size={14} className="animate-spin inline" /> Abriendo…</p>)}
        </li>
      ))}
    </ul>
  );

  const vista = (d: Detalle) => {
    const { item: i, mensaje: m } = d, wsp = i.canal === "whatsapp";
    return (
      <div className="mt-3 rounded-lg border p-4 space-y-3">
        {wsp ? <p className="text-xs text-ink-muted">Se manda por WhatsApp al grupo de {i.destino}.</p> : (
          <dl className="text-xs space-y-1">
            <div><dt className="inline text-ink-muted">Para: </dt><dd className="inline break-words">{m.para.join(", ")}</dd></div>
            {m.copia.length > 0 && <div><dt className="inline text-ink-muted">Copia: </dt><dd className="inline break-words">{m.copia.join(", ")}</dd></div>}
            <div><dt className="inline text-ink-muted">Asunto: </dt><dd className="inline font-medium">{m.asunto}</dd></div>
          </dl>
        )}
        {wsp ? <pre className="whitespace-pre-wrap text-sm font-sans">{m.texto}</pre> : <iframe title={`Mensaje para ${i.destino}`} sandbox="" srcDoc={m.html} className="w-full h-[420px] rounded border bg-white" />}

        {(d.quitado.length > 0 || d.conservar.length > 0) && (
          <div className="text-xs space-y-1">
            <p className="font-medium">Se sacó del mensaje original ({d.quitado.length})</p>
            <ul className="space-y-1">
              {d.quitado.map((q) => <li key={q.texto}>«{q.texto}» <span className="text-ink-muted">({q.motivo})</span>{puede.aprobar && <button className="ml-1 underline" disabled={!!busy} onClick={() => void hacer("conservar", { id: i.id, frases: [...d.conservar, q.texto] }, "La frase volvió al mensaje.", true)}>Dejarla</button>}</li>)}
              {d.conservar.map((t) => <li key={t}>«{t}» <span className="text-ink-muted">(la dejaste)</span>{puede.aprobar && <button className="ml-1 underline" disabled={!!busy} onClick={() => void hacer("conservar", { id: i.id, frases: d.conservar.filter((x) => x !== t) }, "La frase salió del mensaje.", true)}>Sacarla</button>}</li>)}
            </ul>
          </div>
        )}

        {puede.aprobar && (
          <>
            {i.incierto && (
              <div className="text-sm p-3 rounded-lg bg-danger-bg text-danger-fg space-y-2">
                <p>El último envío falló sin confirmar si salió ({i.incierto}). Revisa tu correo enviado antes de repetirlo.</p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-secondary text-xs" disabled={!!busy} onClick={() => void hacer("resolver", { id: i.id, salio: true }, "Quedó como enviada.")}>Sí salió</button>
                  <button className="btn btn-secondary text-xs" disabled={!!busy} onClick={() => void hacer("resolver", { id: i.id, salio: false }, "Listo: puedes enviarla de nuevo.", true)}>No salió</button>
                </div>
              </div>
            )}
            {d.pideRut && (
              <div className="flex flex-wrap gap-2 items-end">
                <label className="flex flex-col gap-1 text-xs text-ink-muted">Razón social<input className="input min-w-[260px]" value={rut.razon} onChange={(e) => setRut({ ...rut, razon: e.target.value })} /></label>
                <label className="flex flex-col gap-1 text-xs text-ink-muted">RUT<input className="input w-40" value={rut.rut} onChange={(e) => setRut({ ...rut, rut: e.target.value })} placeholder="76.123.456-7" /></label>
                <button className="btn btn-secondary text-xs" disabled={!!busy || !rut.razon.trim() || !rut.rut.trim()} onClick={() => void hacer("rut", { empresa: i.empresaPlanilla, ...rut }, "Guardado: queda para las próximas reuniones con esta empresa.", true)}>Guardar</button>
              </div>
            )}
            <div className="flex flex-wrap gap-2 items-end">
              <label className="flex flex-col gap-1 text-xs text-ink-muted">Nota para el cliente (ej. la dirección, si es presencial)<input className="input min-w-[260px] sm:min-w-[420px]" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} /></label>
              <button className="btn btn-secondary text-xs" disabled={!!busy || nota.trim() === d.nota} onClick={() => void hacer("nota", { id: i.id, nota }, "Mensaje actualizado.", true)}>Guardar</button>
            </div>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <legend className="text-ink-muted mb-1">Partes del informe que van en el mensaje</legend>
              {SECCIONES.map(([k, n]) => (
                <label key={k} className="inline-flex items-center gap-1.5"><input type="checkbox" disabled={!!busy} checked={!d.omitir.includes(k)} onChange={(e) => void hacer("omitir", { id: i.id, secciones: e.target.checked ? d.omitir.filter((x) => x !== k) : [...d.omitir, k] }, "Mensaje actualizado.", true)} /> {n}</label>
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-2">
              {wsp ? (
                <>
                  <button className="btn btn-secondary text-xs inline-flex items-center gap-1" onClick={() => void navigator.clipboard.writeText(m.texto).then(() => setAviso("Mensaje copiado."), () => setAviso("No se pudo copiar: selecciónalo a mano."))}><IconCopy size={14} /> Copiar</button>
                  <a className="btn btn-secondary text-xs inline-flex items-center gap-1" href={`https://api.whatsapp.com/send?text=${encodeURIComponent(m.texto)}`} target="_blank" rel="noreferrer"><IconBrandWhatsapp size={14} /> Abrir en WhatsApp</a>
                  {vivo && <button className="btn btn-primary text-xs" disabled={!!busy || i.falta.length > 0} onClick={() => void hacer("enviar", { id: i.id, huella: i.huella }, "Quedó como enviada.")}>Ya la envié</button>}
                </>
              ) : vivo && (
                <button className="btn btn-primary text-xs inline-flex items-center gap-1" disabled={!!busy || i.falta.length > 0 || !!i.incierto} onClick={() => { if (confirm(`¿Enviar a ${[...m.para, ...m.copia].join(", ")}?`)) void hacer("enviar", { id: i.id, huella: i.huella }, "Enviado al cliente."); }}>
                  {busy === "enviar" ? <IconLoader2 size={14} className="animate-spin" /> : <IconSend size={14} />} Enviar al cliente
                </button>
              )}
              <button className="btn btn-secondary text-xs inline-flex items-center gap-1" disabled={!!busy} onClick={() => void hacer("probar", { id: i.id }, "Prueba enviada solo a Ingri.")}><IconMailForward size={14} /> Prueba solo para mí</button>
              {i.falta.includes("Falta el informe de la empresa") && <button className="btn btn-secondary text-xs" disabled={!!busy} onClick={() => void hacer("informe", { id: i.id }, "Informe listo.", true)}>{busy === "informe" ? "Investigando, tarda unos minutos…" : "Generar el informe"}</button>}
              {vivo && !i.yaEstaba && <button className="btn btn-secondary text-xs" disabled={!!busy} onClick={() => { if (confirm("¿No enviar esta reunión al cliente?")) void hacer("descartar", { id: i.id }, "No se enviará."); }}>No enviar</button>}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="p-6 max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2"><IconMailForward size={22} className="text-brand" /> Envío a clientes</h1>
          <p className="text-sm text-ink-muted mt-1">Las reuniones agendadas que hay que informarle a cada cliente, con el mensaje tal como sale.</p>
        </div>
        <button className="btn btn-secondary text-xs inline-flex items-center gap-1" disabled={!!busy} onClick={() => void cargar()}><IconRefresh size={14} /> Actualizar</button>
      </div>
      {aviso && <div role="status" className="card text-sm">{aviso}</div>}
      {data.avisos.map((a) => <div key={a} className="card text-sm bg-warning-bg text-warning-fg">{a}</div>)}

      <section className="card space-y-3">
        <h2 className="font-medium">Modo de envío: {MODO[config.modo].nombre}</h2>
        <p className="text-sm text-ink-muted">{MODO[config.modo].que}</p>
        {puede.modo && (
          <div className="flex flex-wrap gap-2">
            {(Object.keys(MODO) as Modo[]).map((m) => <button key={m} aria-pressed={m === config.modo} disabled={!!busy} className={`btn text-xs ${m === config.modo ? "btn-primary" : "btn-secondary"}`} onClick={() => cambiarModo(m)}>{MODO[m].nombre}</button>)}
          </div>
        )}
        <div className="text-sm">
          Sale desde: <b>{config.remitente === "gmail" ? "el Gmail de Ingri" : "la casilla de alertas, a nombre de Ingri"}</b>
          {config.remitente === "gmail" && !data.gmail && <span className="text-danger-fg"> · Falta conectar ese Gmail en el portal; hasta entonces no sale nada.</span>}
          {puede.modo && <button className="ml-2 underline text-xs" disabled={!!busy} onClick={() => void hacer("remitente", { remitente: config.remitente === "gmail" ? "alertas" : "gmail" }, "Remitente cambiado.")}>Usar {config.remitente === "gmail" ? "la casilla de alertas" : "el Gmail de Ingri"}</button>}
        </div>
      </section>

      <section className="card space-y-2">
        <h2 className="font-medium">Por enviar ({nuevas.length})</h2>
        {lista(nuevas, config.modo === "apagado" ? "Con el envío apagado no se acumula nada aquí." : "No hay reuniones por enviar.")}
      </section>
      <section className="card space-y-2">
        <h2 className="font-medium">Ya estaban en la planilla ({previas.length})</h2>
        <p className="text-xs text-ink-muted">Agendadas en los últimos 14 días, antes de encender el envío. No salen solas: el cliente probablemente ya las recibió.</p>
        {lista(previas, "No hay.")}
      </section>
      {Object.keys(data.sinConfig).length > 0 && (
        <section className="card space-y-1">
          <h2 className="font-medium">Clientes sin envío configurado</h2>
          <p className="text-sm text-ink-muted">{Object.entries(data.sinConfig).map(([c, n]) => `${c} (${n})`).join(", ")}. A ellos nunca les sale nada desde aquí.</p>
        </section>
      )}
      {data.enviadas.length > 0 && (
        <section className="card space-y-2">
          <h2 className="font-medium">Últimos envíos</h2>
          <ul className="divide-y text-sm">
            {data.enviadas.map((e) => <li key={e.id} className="py-2">{e.destino} / {e.empresa} · {e.contacto} · {dia(e.fecha)} {e.hora}<span className="text-xs text-ink-muted"> · {VIA[e.via] ?? e.via} el {momento(e.at)}, {e.by === "automático" ? "automático" : e.by}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
