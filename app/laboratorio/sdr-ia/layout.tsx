import { notFound } from "next/navigation";
import { currentUserEmail } from "@/lib/academiaSdr/server/client";
import { canUseSdrIa } from "@/lib/sdrIa/access";

export const dynamic = "force-dynamic";

// Laboratorio privado: quien no está en lib/sdrIa/access.ts ve un 404
export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!canUseSdrIa(await currentUserEmail())) notFound();
  return <>{children}</>;
}
