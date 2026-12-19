import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { requireOfficial } from "@/lib/official";
import { consumeOtp } from "@/lib/officialOtp";
import { loadArchiveForOfficial } from "@/lib/officialArchive";
import { createSignatureInTx, SignError } from "@/lib/signArchive";
import { rateLimitByUser } from "@/lib/rateLimit";
import { escapeHtml, sendTelegram } from "@/lib/telegram";

const schema = z.object({
  challengeId: z.string().min(1).max(64),
  otp: z.string().min(1).max(12),
});

/** Step 2: the Telegram code. The PDF fingerprint is re-checked here. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  const rl = await rateLimitByUser(req, "officialPin", ctx.userId);
  if (rl) return rl;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Masukkan kode dari Telegram." }, { status: 400 });

  const loaded = await loadArchiveForOfficial(id, ctx.signatory.id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const used = await consumeOtp({
    challengeId: parsed.data.challengeId,
    code: parsed.data.otp,
    purpose: "SIGN",
    signatoryId: ctx.signatory.id,
    userId: ctx.userId,
    archiveId: id,
  });
  if ("error" in used) return used.error;
  if (used.challenge.documentSha256 !== loaded.documentSha256) {
    return NextResponse.json(
      { error: "PDF berubah sejak kode dikirim. Baca ulang PDF-nya lalu minta kode baru." },
      { status: 409 }
    );
  }

  let created;
  try {
    created = await prisma.$transaction(
      async (tx) => {
        // Final check inside the transaction: the stored PDF must still be
        // the one the official was shown when the code was issued.
        const doc = await tx.archiveDocument.findUnique({ where: { archiveId: id }, select: { sha256: true } });
        if (!doc || doc.sha256 !== used.challenge.documentSha256) {
          throw new SignError("PDF berubah. Baca ulang lalu minta kode baru.", 409);
        }
        return createSignatureInTx(tx, {
          archiveId: id,
          signatory: ctx.signatory,
          signedById: ctx.userId,
          method: "PIN_OTP",
          documentSha256: doc.sha256,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
  } catch (err) {
    if (err instanceof SignError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2002" || err.code === "P2034")) {
      return NextResponse.json({ error: "Anda sudah menandatangani arsip ini." }, { status: 409 });
    }
    throw err;
  }

  await logAudit({
    action: "SIGN",
    entityType: "Archive",
    entityId: id,
    userId: ctx.userId,
    metadata: { signatoryId: ctx.signatory.id, token: created.token, method: "PIN_OTP", documentSha256: created.documentSha256 },
  });
  await sendTelegram(
    ctx.signatory.telegramChatId,
    `✅ Anda telah menandatangani <b>${escapeHtml(loaded.archive.number)}</b>.\nJika bukan Anda, segera hubungi admin.`
  );
  return NextResponse.json({ token: created.token, signedAt: created.signedAt }, { status: 201 });
}
