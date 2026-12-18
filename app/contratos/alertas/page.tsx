"use client";

// Contratos (BETA) → Alertas por correo (18-dic-2026, pedido de Ingri).
// Las reglas viven en la pestaña «Alertas» de la planilla (la planilla manda);
// aquí se ven, se editan, se prueban y se ve lo que sale hoy.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IconArrowLeft, IconExternalLink, IconLoader2, IconMail, IconPlus, IconRefresh } from "@tabler/icons-react";
import { BetaBadge } from "../ui";
import { CONTRATOS_CSS } from "../styles";

type Regla = {
  fila?: number; activa: boolean; nombre: string; evento: string; campo: string | null; dias: number;
  frecuencia: string; para: string; copia: string; estados: string; mensaje: string;
};
type Persona = { nombre: string; correo: string };
type Disparo = { regla: string; contratoId: string; cliente: string; detalle: string; para: string[]; copia: string[]; sinCorreo: string[]; yaEnviada: boolean };
type Data = {
  canEdit: boolean; hoy: string; modo: string; correoPrueba: string;
  reglas: Regla[]; personas: Persona[]; errores: string[]; avisos: string[]; disparos: Disparo[];
  ultimoEnvio: { at: string; info: unknown } | null;
  opciones: { eventos: string[]; campos: string[]; frecuencias: string[]; roles: string[]; modos: string[] };
  planillaUrl: string | null;
};

const VACIA: Regla = { activa: true, nombre: "", evento: "Fecha", campo: "Fecha término", dias: 14, frecuencia: "Una vez", para: "", copia: "", estados: "", mensaje: "" };

function cuando(r: Regla): string {
  if (r.evento !== "Fecha") return `Mientras se cumpla · ${r.frecuencia.toLowerCase()}`;
  const d = r.dias === 0 ? "el mismo día de" : r.dias > 0 ? `${r.dias} días antes de` : `${-r.dias} días después de`;
  return `${d} «${r.campo}» · ${r.frecuencia.toLowerCase()}`;
}

export default function AlertasContratos() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [edit, setEdit] = useState<Regla | null>(null);
  const [personas, setPersonas] = useState<Persona[] | null>(null);

  const cargar = useCallback(() => {
    setError(null);
    fetch("/api/contratos/alertas").then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "No se pudieron leer las alertas");
      setData(j);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(cargar, [cargar]);

  async function post(action: string, body: Record<string, unknown>, ok: string) {
    setBusy(action); setMsg(null);
    try {
      const r = await fetch("/api/contratos/alertas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      setMsg(action === "probar" ? (j.enviados?.length ? `Prueba enviada a tu correo: ${j.enviados.length} correo(s), uno por cada persona que recibiría avisos hoy.` : "Hoy no hay avisos que enviar.") : ok);
      return true;
    } catch (e) {
      setMsg((e as Error).message);
      return false;
    } finally { setBusy(null); }
  }

  if (error) return <div className="ct-root"><style>{CONTRATOS_CSS}</style><div className="ccard bad">{error}</div></div>;
  if (!data) return <div className="ct-root"><style>{CONTRATOS_CSS}</style><div className="ccard"><IconLoader2 className="animate-spin inline" size={16} /> Leyendo las alertas de la planilla…</div></div>;

  const pendientes = data.disparos.filter((d) => !d.yaEnviada);
  const o = data.opciones;

  return (
    <div className="ct-root">
      <style>{CONTRATOS_CSS + ALERT_CSS}</style>
      <header>
        <div>
          <Link href="/contratos" className="lk inline-flex items-center gap-1"><IconArrowLeft size={14} /> Contratos</Link>
          <h1>Alertas por correo <BetaBadge /></h1>
          <p className="lead">Recordatorios automáticos de lunes a viernes a las 8:30 (hora de Chile). Las reglas están en la pestaña «Alertas» de la planilla: lo que cambies aquí queda allá y al revés.</p>
        </div>
        <div className="tools">
          {data.planillaUrl && <a className="btn btn-secondary inline-flex items-center gap-1" href={data.planillaUrl} target="_blank" rel="noreferrer"><IconExternalLink size={16} /> Abrir la planilla</a>}
          <button className="btn btn-secondary inline-flex items-center gap-1" onClick={cargar}><IconRefresh size={16} /> Actualizar</button>
        </div>
      </header>

      {msg && <div className="ccard am">{msg}</div>}
      {data.errores.length > 0 && <div className="ccard warn"><b>Reglas con errores en la planilla (no se envían):</b><ul>{data.errores.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      {data.avisos.length > 0 && <div className="ccard warn">{data.avisos.map((a) => <div key={a}>{a}</div>)}</div>}

      <section className="ccard">
        <h2>Modo de envío</h2>
        <div className="arow">
          <span className={`pill ${data.modo === "Activo" ? "ok" : "warn"}`}>{data.modo}</span>
          <span className="sub">{data.modo === "Activo" ? "Los correos van a cada responsable." : `Prueba: todo llega solo a ${data.correoPrueba} con los destinatarios reales en el cuerpo.`}</span>
          {data.canEdit && (
            <button className="btn btn-secondary" disabled={!!busy} onClick={async () => {
              const nuevo = data.modo === "Activo" ? "Prueba" : "Activo";
              if (nuevo === "Activo" && !confirm("¿Pasar a Activo? Desde mañana los correos llegan a cada responsable.")) return;
              if (await post("modo", { modo: nuevo }, `Modo cambiado a ${nuevo}.`)) cargar();
            }}>{data.modo === "Activo" ? "Volver a Prueba" : "Pasar a Activo"}</button>
          )}
          {data.canEdit && (
            <button className="btn btn-primary inline-flex items-center gap-1" disabled={!!busy} onClick={() => post("probar", {}, "")}>
              {busy === "probar" ? <IconLoader2 className="animate-spin" size={16} /> : <IconMail size={16} />} Enviarme ahora lo de hoy
            </button>
          )}
        </div>
        {data.ultimoEnvio && <p className="sub">Último envío automático: {new Date(data.ultimoEnvio.at).toLocaleString("es-CL", { timeZone: "America/Santiago" })}</p>}
      </section>

      <section className="ccard">
        <h2>Lo que sale hoy ({pendientes.length} por enviar{data.disparos.length > pendientes.length ? `, ${data.disparos.length - pendientes.length} ya enviadas` : ""})</h2>
        {data.disparos.length === 0 ? <p className="empty">Hoy no corresponde ningún aviso.</p> : (
          <div className="tw"><table>
            <thead><tr><th>Alerta</th><th>Cliente</th><th>Detalle</th><th>Para</th><th>Copia</th><th>Estado</th></tr></thead>
            <tbody>{data.disparos.map((d, i) => (
              <tr key={i}>
                <td className="nw">{d.regla}</td>
                <td><Link className="lk" href={`/contratos/${d.contratoId}`}>{d.cliente}</Link></td>
                <td>{d.detalle}</td>
                <td>{d.para.join(", ") || "—"}{d.sinCorreo.length > 0 && <div className="bad">Sin correo: {d.sinCorreo.join(", ")} (va a Ingri)</div>}</td>
                <td>{d.copia.join(", ") || "—"}</td>
                <td className="nw">{d.yaEnviada ? <span className="pill">Ya enviada</span> : <span className="pill warn">Por enviar</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>

      <section className="ccard">
        <div className="arow sp">
          <h2>Reglas ({data.reglas.length})</h2>
          {data.canEdit && <button className="btn btn-primary inline-flex items-center gap-1" onClick={() => setEdit({ ...VACIA })}><IconPlus size={16} /> Nueva alerta</button>}
        </div>
        <p className="sub">Avisar a / Copia: roles del contrato ({o.roles.join(", ")}), nombres de la lista de personas o correos, separados por coma.</p>
        <div className="tw"><table>
          <thead><tr><th>Activa</th><th>Alerta</th><th>Qué vigila</th><th>Cuándo</th><th>Avisar a</th><th>Copia</th><th>Mensaje</th>{data.canEdit && <th></th>}</tr></thead>
          <tbody>{data.reglas.map((r) => (
            <tr key={r.fila ?? r.nombre}>
              <td>{r.activa ? <span className="pill ok">Sí</span> : <span className="pill">No</span>}</td>
              <td className="nw"><b>{r.nombre}</b></td>
              <td>{r.evento}{r.estados ? ` · solo ${r.estados}` : ""}</td>
              <td>{cuando(r)}</td>
              <td>{r.para}</td>
              <td>{r.copia || "—"}</td>
              <td className="msg">{r.mensaje}</td>
              {data.canEdit && <td className="nw">
                <button className="lk" onClick={() => setEdit({ ...r })}>Editar</button>{" · "}
                <button className="lk" disabled={!!busy} onClick={async () => {
                  if (!confirm(`¿Borrar la alerta «${r.nombre}»? Se borra también de la planilla.`)) return;
                  if (await post("borrar_regla", { fila: r.fila }, "Alerta borrada.")) cargar();
                }}>Borrar</button>
              </td>}
            </tr>
          ))}</tbody>
        </table></div>
      </section>

      {edit && (
        <section className="ccard aform">
          <h2>{edit.fila ? `Editar «${edit.nombre}»` : "Nueva alerta"}</h2>
          <div className="agrid">
            <label>Nombre<input value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} placeholder="Ej. Revisar upselling" /></label>
            <label>Qué vigila<select value={edit.evento} onChange={(e) => setEdit({ ...edit, evento: e.target.value, campo: e.target.value === "Fecha" ? edit.campo || o.campos[0] : null })}>{o.eventos.map((x) => <option key={x}>{x}</option>)}</select></label>
            {edit.evento === "Fecha" && <>
              <label>Fecha a vigilar<select value={edit.campo ?? ""} onChange={(e) => setEdit({ ...edit, campo: e.target.value })}>{o.campos.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label>Días antes (negativo = después)<input type="number" value={edit.dias} onChange={(e) => setEdit({ ...edit, dias: Number(e.target.value) })} /></label>
            </>}
            <label>Frecuencia<select value={edit.frecuencia} onChange={(e) => setEdit({ ...edit, frecuencia: e.target.value })}>{o.frecuencias.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Avisar a<input value={edit.para} onChange={(e) => setEdit({ ...edit, para: e.target.value })} placeholder="Responsable renovación, Consuelo…" list="ct-roles" /></label>
            <label>Copia a<input value={edit.copia} onChange={(e) => setEdit({ ...edit, copia: e.target.value })} placeholder="Control" list="ct-roles" /></label>
            <label>Solo estados (vacío = todos menos Terminado)<input value={edit.estados} onChange={(e) => setEdit({ ...edit, estados: e.target.value })} placeholder="Activo, Por renovar" /></label>
            <label className="full">Mensaje<textarea rows={2} value={edit.mensaje} onChange={(e) => setEdit({ ...edit, mensaje: e.target.value })} /></label>
            <label className="chk"><input type="checkbox" checked={edit.activa} onChange={(e) => setEdit({ ...edit, activa: e.target.checked })} /> Activa</label>
          </div>
          <datalist id="ct-roles">{[...o.roles, ...data.personas.map((p) => p.nombre)].map((x) => <option key={x} value={x} />)}</datalist>
          <div className="arow">
            <button className="btn btn-primary" disabled={!!busy} onClick={async () => {
              const { fila, ...regla } = edit;
              if (await post("guardar_regla", { fila: fila ?? null, regla }, "Alerta guardada en la planilla.")) { setEdit(null); cargar(); }
            }}>{busy === "guardar_regla" ? "Guardando…" : "Guardar"}</button>
            <button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancelar</button>
          </div>
        </section>
      )}

      <section className="ccard">
        <div className="arow sp">
          <h2>Personas y correos</h2>
          {data.canEdit && !personas && <button className="lk" onClick={() => setPersonas(data.personas.map((p) => ({ ...p })))}>Editar</button>}
        </div>
        <p className="sub">Los nombres de los contratos (KAM, quién cerró, control) se buscan aquí para saber a qué correo avisar.</p>
        {!personas ? (
          <div className="tw"><table><thead><tr><th>Nombre</th><th>Correo</th></tr></thead>
            <tbody>{data.personas.map((p) => <tr key={p.nombre + p.correo}><td>{p.nombre}</td><td>{p.correo}</td></tr>)}</tbody></table></div>
        ) : (
          <>
            {personas.map((p, i) => (
              <div className="arow" key={i}>
                <input value={p.nombre} placeholder="Nombre" onChange={(e) => setPersonas(personas.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x))} />
                <input value={p.correo} placeholder="correo@bullseye-abm.com" onChange={(e) => setPersonas(personas.map((x, j) => j === i ? { ...x, correo: e.target.value } : x))} />
                <button className="lk" onClick={() => setPersonas(personas.filter((_, j) => j !== i))}>Quitar</button>
              </div>
            ))}
            <div className="arow">
              <button className="lk" onClick={() => setPersonas([...personas, { nombre: "", correo: "" }])}>+ Agregar persona</button>
              <button className="btn btn-primary" disabled={!!busy} onClick={async () => {
                if (await post("personas", { personas: personas.filter((p) => p.nombre.trim()) }, "Personas guardadas en la planilla.")) { setPersonas(null); cargar(); }
              }}>Guardar</button>
              <button className="btn btn-secondary" onClick={() => setPersonas(null)}>Cancelar</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const ALERT_CSS = `
.ct-root .arow{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:6px 0}
.ct-root .arow.sp{justify-content:space-between}
.ct-root .am{border-left:4px solid var(--cyan)}
.ct-root td.msg{max-width:320px;color:var(--tx2)}
.ct-root .agrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px 14px;margin:8px 0}
.ct-root .agrid label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--tx2)}
.ct-root .agrid label.full{grid-column:1/-1}
.ct-root .agrid label.chk{flex-direction:row;align-items:center}
.ct-root input,.ct-root select,.ct-root textarea{border:1px solid var(--bd);border-radius:8px;padding:6px 8px;font-size:13px;color:var(--tx);background:var(--s1)}
.ct-root button.lk{background:none;border:0;padding:0;cursor:pointer}
`;
