import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOfficial } from "@/lib/official";
import { randomCode, sha256Hex } from "@/lib/secrets";
import { linkUrl, telegramConfigured } from "@/lib/telegram";
import { rateLimitByUser } from "@/lib/rateLimit";
import { checkOfficialPin } from "@/lib/officialPin";

const LINK_MINUTES = 10;

/** A fresh deep link t.me/<bot>?start=<code>; the webhook completes it. */
export async function POST(req: Request) {
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  if (!telegramConfigured()) {
    return NextResponse.json({ error: "Bot Telegram belum dipasang di server. Hubungi admin." }, { status: 503 });
  }
  const rl = await rateLimitByUser(req, "officialAction", ctx.userId);
  if (rl) return rl;
  // Moving an existing link to another chat needs the PIN, so someone who
  // only knows the password cannot redirect the codes to their own phone.
  if (ctx.signatory.telegramChatId && ctx.signatory.pinHash) {
    const body = (await req.json().catch(() => null)) as { pin?: unknown } | null;
    const pin = typeof body?.pin === "string" ? body.pin : "";
    const bad = await checkOfficialPin(ctx.signatory, pin, ctx.userId);
    if (bad) return bad;
  }
  const code = randomCode(12);
  const expiresAt = new Date(Date.now() + LINK_MINUTES * 60000);
  await prisma.signatory.update({
    where: { id: ctx.signatory.id },
    data: { telegramLinkCodeHash: sha256Hex(code), telegramLinkExpiresAt: expiresAt },
  });
  return NextResponse.json({ url: linkUrl(code), expiresAt: expiresAt.toISOString() });
}
