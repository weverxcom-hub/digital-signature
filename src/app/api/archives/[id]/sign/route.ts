import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { authOptions, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { rateLimitByUser } from "@/lib/rateLimit";
import {
  PROXY_SIGNING_DISABLED_MESSAGE,
  proxySigningEnabled,
} from "@/lib/signingPolicy";
import { createSignatureInTx, SignError } from "@/lib/signArchive";

const signSchema = z.object({
  signatoryId: z.string().min(1),
});

/**
 * Legacy admin "sign on behalf of" route. Off unless TTE_IZINKAN_ATAS_NAMA=1
 * (local testing only). Officials sign through /api/pejabat/archives/[id]/sign/*.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!proxySigningEnabled()) {
    return NextResponse.json(
      { error: PROXY_SIGNING_DISABLED_MESSAGE },
      { status: 403 }
    );
  }
  const rl = await rateLimitByUser(req, "archiveSign", session.user.id);
  if (rl) return rl;

  const parsed = signSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  let created;
  try {
    created = await prisma.$transaction(
      async (tx) => {
        const signatory = await tx.signatory.findUnique({
          where: { id: parsed.data.signatoryId },
        });
        if (!signatory || signatory.deletedAt || !signatory.active) {
          throw new SignError("Signatory not found or inactive", 400);
        }
        return createSignatureInTx(tx, {
          archiveId: params.id,
          signatory,
          signedById: session.user.id,
          method: null,
          documentSha256: null,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (err) {
    if (err instanceof SignError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      (err.code === "P2002" || err.code === "P2034")
    ) {
      return NextResponse.json(
        { error: "This signatory already has an active signature on this archive." },
        { status: 409 }
      );
    }
    throw err;
  }

  await logAudit({
    action: "SIGN",
    entityType: "Archive",
    entityId: params.id,
    userId: session.user.id,
    metadata: { signatoryId: created.signatoryId, token: created.token, method: "PROXY_TEST" },
  });
  return NextResponse.json(created, { status: 201 });
}
