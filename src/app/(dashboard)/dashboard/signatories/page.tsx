import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import { authOptions, isSuperAdmin } from "@/lib/auth";
import { ADMIN_SIGNATORY_SELECT, toAdminSignatoryView } from "@/lib/signatorySelect";
import { SignatoriesClient } from "./SignatoriesClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Signatories" };

export default async function SignatoriesPage() {
  const [session, rows] = await Promise.all([
    getServerSession(authOptions),
    prisma.signatory.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: ADMIN_SIGNATORY_SELECT,
    }),
  ]);
  const initial = toAdminSignatoryView(rows);
  return (
    <SignatoriesClient
      initial={JSON.parse(JSON.stringify(initial))}
      isSuperAdmin={isSuperAdmin(session?.user.role)}
    />
  );
}
