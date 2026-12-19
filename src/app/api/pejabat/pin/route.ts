import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { requireOfficial } from "@/lib/official";
import { consumeOtp } from "@/lib/officialOtp";
import { hashPin, isAcceptablePin } from "@/lib/pin";
import { rateLimitByUser } from "@/lib/rateLimit";
import { sendTelegram } from "@/lib/telegram";

const schema = z.object({
  challengeId: z.string().min(1).max(64),
  otp: z.string().min(1).max(12),
  pin: z.string().max(12),
});

/** Step 2: the code from Telegram plus the new PIN. */
export async function POST(req: Request) {
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  const rl = await rateLimitByUser(req, "officialPin", ctx.userId);
  if (rl) return rl;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Data tidak lengkap." }, { status: 400 });
  if (!isAcceptablePin(parsed.data.pin)) {
    return NextResponse.json(
      { error: "PIN harus 6 angka dan tidak mudah ditebak (bukan 123456, 111111, dan sejenisnya)." },
      { status: 400 }
    );
  }
  const used = await consumeOtp({
    challengeId: parsed.data.challengeId,
    code: parsed.data.otp,
    purpose: "SET_PIN",
    signatoryId: ctx.signatory.id,
    userId: ctx.userId,
  });
  if ("error" in used) return used.error;
  await prisma.signatory.update({
    where: { id: ctx.signatory.id },
    data: { ...hashPin(parsed.data.pin), pinSetAt: new Date(), pinFailedCount: 0, pinLockedUntil: null },
  });
  await logAudit({ action: "PIN_SET", entityType: "Signatory", entityId: ctx.signatory.id, userId: ctx.userId });
  await sendTelegram(ctx.signatory.telegramChatId, "✅ PIN TTE Anda berhasil dibuat/diganti. Jika bukan Anda, segera hubungi admin.");
  return NextResponse.json({ ok: true });
}
