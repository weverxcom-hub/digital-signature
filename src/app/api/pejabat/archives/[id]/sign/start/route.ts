import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOfficial } from "@/lib/official";
import { checkOfficialPin } from "@/lib/officialPin";
import { issueOtp } from "@/lib/officialOtp";
import { loadArchiveForOfficial } from "@/lib/officialArchive";
import { rateLimitByUser } from "@/lib/rateLimit";
import { escapeHtml } from "@/lib/telegram";

const schema = z.object({ pin: z.string().max(12) });

/** Step 1 of signing: PIN, then a code bound to this archive and PDF. */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const ctx = await requireOfficial();
  if (ctx instanceof NextResponse) return ctx;
  const rl = await rateLimitByUser(req, "officialPin", ctx.userId);
  if (rl) return rl;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Masukkan PIN." }, { status: 400 });

  const loaded = await loadArchiveForOfficial(id, ctx.signatory.id);
  if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });

  const bad = await checkOfficialPin(ctx.signatory, parsed.data.pin, ctx.userId);
  if (bad) return bad;

  const otpRl = await rateLimitByUser(req, "officialOtpSend", ctx.userId);
  if (otpRl) return otpRl;
  const a = loaded.archive;
  const r = await issueOtp({
    purpose: "SIGN",
    signatoryId: ctx.signatory.id,
    userId: ctx.userId,
    chatId: ctx.signatory.telegramChatId,
    archiveId: a.id,
    documentSha256: loaded.documentSha256,
    message: (code) =>
      `✍️ Kode TTE: <b>${code}</b>\nUntuk menandatangani:\n<b>${escapeHtml(a.number)}</b>\n${escapeHtml(a.subject)}\nBerlaku 5 menit. Jangan berikan kepada siapa pun.`,
  });
  if (r instanceof NextResponse) return r;
  return NextResponse.json({ challengeId: r.challengeId, expiresAt: r.expiresAt.toISOString() });
}
