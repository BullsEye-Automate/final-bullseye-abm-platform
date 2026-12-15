import GremioSocio from "@/components/acti/GremioSocio";

export const dynamic = "force-dynamic";

export default function ActiGremioSocioPage({ params }: { params: { clientId: string } }) {
  return <GremioSocio clientId={params.clientId} />;
}
