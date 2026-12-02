import { identifySdr } from "@/lib/academiaSdr/server/progress";
import { canEditMeetings } from "@/lib/celulasSdr/editors";
import { resolveSdrKey } from "@/lib/sdrAnalytics";
import { loadSdrDashboard } from "./server";

// ¿Quien inició sesión puede trabajar esta empresa? Líderes de célula e Ingri
// (MEETING_EDITOR_EMAILS) cualquiera; un SDR, solo las empresas de su cartera.
// Mismo criterio que registrar en la ficha y cambiar status.
export async function canWorkCompany(email: string, clientId: string, sub: string | null, hs: string): Promise<boolean> {
  if (canEditMeetings(email)) return true;
  const me = await identifySdr(email).catch(() => ({ sdrName: null }));
  const key = me.sdrName ? resolveSdrKey(me.sdrName) : null;
  if (!key) return false;
  const mine = (await loadSdrDashboard({ sdr: key, email })).sdr;
  const client = mine ? Object.entries(mine.accts ?? {}).find(([, a]) => a.id === clientId && (a.sub ?? null) === sub)?.[0] : undefined;
  return !!mine && !!client && mine.companies.some((c) => c.c === client && c.hs === hs);
}
