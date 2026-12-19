import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { requireOfficial } from "@/lib/official";
import { loadArchiveForOfficial } from "@/lib/officialArchive";
import { recomputeArchiveStatus } from "@/lib/signArchive";
import { rateLimitByUser } from "@/lib/rateLimit";

const schema = z.object({ reason: z.string().trim().min(5, "Tulis alasan minimal 5 karakter.").max(1000) });

/** The official declines with a reason; the admin must upload a fix. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  const rl = await rateLimitByUser(req, "officialAction", ctx.userId);
  if (rl) return rl;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Alasan wajib diisi." }, { status: 400 });
  }
  const loaded = await loadArchiveForOfficial(id, ctx.signatory.id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const status = await prisma.$transaction(async (tx) => {
    await tx.archiveRequiredSignatory.update({
      where: { id: loaded.required.id },
      data: { declinedAt: new Date(), declineReason: parsed.data.reason, declinedById: ctx.userId },
    });
    await tx.otpChallenge.updateMany({
      where: { archiveId: id, signatoryId: ctx.signatory.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return recomputeArchiveStatus(tx, id);
  });
  await logAudit({
    action: "SIGN_DECLINE",
    entityType: "Archive",
    entityId: id,
    userId: ctx.userId,
    metadata: { signatoryId: ctx.signatory.id, reason: parsed.data.reason },
  });
  return NextResponse.json({ ok: true, status });
}
