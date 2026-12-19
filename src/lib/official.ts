import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import type { Signatory } from "@prisma/client";
import { authOptions } from "./auth";
import { prisma } from "./prisma";

export type OfficialContext = {
  userId: string;
  signatory: Signatory;
};

/**
 * The logged-in official and the Signatory their account is linked to.
 * Re-reads the user from the DB so a deactivated account or a removed link
 * stops working at once, whatever the JWT still says.
 */
export async function getOfficial(): Promise<OfficialContext | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "SIGNER") return null;
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    include: { signatory: true },
  });
  if (!user || !user.active || user.role !== "SIGNER") return null;
  const s = user.signatory;
  if (!s || !s.active || s.deletedAt) return null;
  return { userId: user.id, signatory: s };
}

export async function requireOfficial(): Promise<OfficialContext | NextResponse> {
  const ctx = await getOfficial();
  if (!ctx) {
    return NextResponse.json(
      { error: "Hanya untuk akun pejabat yang aktif." },
      { status: 403 }
    );
  }
  return ctx;
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}
