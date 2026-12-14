import { redirect } from "next/navigation";
import { getActiSession } from "@/lib/acti/server";
import { canSeePulsoView, PULSO_VIEW_OPTIONS } from "@/lib/acti/plans";
import ActiPulso from "@/components/acti/ActiPulso";

// Pulso ABM para socios ACTI: el informe de su cuenta con las vistas de su
// plan (configuración editable en Red de Negocios → Planes y parámetros).
export default async function ActiPulsoPage({ searchParams }: { searchParams: { vista?: string } }) {
  const s = await getActiSession();
  if (!s) redirect("/acti");
  const view = PULSO_VIEW_OPTIONS.find((v) => v.slug === searchParams.vista);
  if (!view || !canSeePulsoView(s.plan, view.slug)) redirect("/acti");
  return <ActiPulso slug={view.slug} />;
}
