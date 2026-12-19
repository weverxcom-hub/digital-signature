import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOfficial } from "@/lib/official";
import { checkOfficialPin } from "@/lib/officialPin";
import { issueOtp } from "@/lib/officialOtp";
import { rateLimitByUser } from "@/lib/rateLimit";

const schema = z.object({ currentPin: z.string().max(12).optional() });

/**
 * Step 1 of setting the PIN: send a code to Telegram. Changing an existing
 * PIN also needs the current PIN (a super admin reset clears it instead).
 */
export async function POST(req: Request) {
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  const rl = await rateLimitByUser(req, "officialOtpSend", ctx.userId);
  if (rl) return rl;
  const body = schema.safeParse(await req.json().catch(() => ({})));
  if (ctx.signatory.pinHash) {
    const bad = await checkOfficialPin(ctx.signatory, body.success ? body.data.currentPin ?? "" : "", ctx.userId);
    if (bad) return bad;
  }
  const r = await issueOtp({
    purpose: "SET_PIN",
    signatoryId: ctx.signatory.id,
    userId: ctx.userId,
    chatId: ctx.signatory.telegramChatId,
    message: (code) => `🔐 Kode untuk membuat PIN TTE: <b>${code}</b>\nBerlaku 5 menit. Jangan berikan kepada siapa pun.`,
  });
  if (r instanceof NextResponse) return r;
  return NextResponse.json({ challengeId: r.challengeId, expiresAt: r.expiresAt.toISOString() });
}
