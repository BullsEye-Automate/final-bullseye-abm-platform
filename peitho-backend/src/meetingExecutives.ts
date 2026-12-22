// Más de un ejecutivo por reunión (22-12-2026, pedido de Ingri: en Noventiq
// "eran los 2 responsables" de AFP Cuprum y de Puerto Ventanas).
//
// meetings.client_executive_id sigue siendo el ejecutivo PRINCIPAL: el match
// automático, los filtros y el Panel de control lo siguen usando igual, así
// que una reunión cuenta una sola vez, bajo su principal. Los demás
// ejecutivos van en meeting_extra_executives y sirven para mostrar quién más
// la tomó y para que el análisis por correo les llegue también
// (analisisCorreo.ts). La tabla se crea sola si falta (migración 046).
import { pool } from './db';

let tablaLista = false;
export async function asegurarEjecutivosExtra(): Promise<void> {
  if (tablaLista) return;
  await pool.query(
    `create table if not exists meeting_extra_executives (
       meeting_id uuid not null references meetings(id) on delete cascade,
       client_executive_id uuid not null references client_executives(id) on delete cascade,
       created_at timestamptz not null default now(),
       primary key (meeting_id, client_executive_id)
     )`
  );
  tablaLista = true;
}

export async function ejecutivosExtraDeReunion(meetingId: string): Promise<string[]> {
  await asegurarEjecutivosExtra();
  const { rows } = await pool.query(
    `select client_executive_id from meeting_extra_executives where meeting_id = $1 order by created_at asc`,
    [meetingId]
  );
  return rows.map((r) => r.client_executive_id as string);
}

// Reemplaza la lista de ejecutivos adicionales. Nunca guarda al principal
// como adicional.
export async function guardarEjecutivosExtra(meetingId: string, ids: string[], principalId: string | null): Promise<void> {
  await asegurarEjecutivosExtra();
  const limpios = Array.from(new Set(ids)).filter((x) => x && x !== principalId);
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`delete from meeting_extra_executives where meeting_id = $1`, [meetingId]);
    for (const execId of limpios) {
      await client.query(
        `insert into meeting_extra_executives (meeting_id, client_executive_id) values ($1, $2) on conflict do nothing`,
        [meetingId, execId]
      );
    }
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
