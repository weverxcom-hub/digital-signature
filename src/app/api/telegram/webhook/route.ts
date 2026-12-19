import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { sha256Hex } from "@/lib/secrets";
import { escapeHtml, parseStartCode, sendTelegram, webhookAuthorised } from "@/lib/telegram";
import { rateLimitByIp } from "@/lib/rateLimit";

type Update = {
  message?: { chat?: { id?: number | string; type?: string }; text?: string; from?: { first_name?: string } };
};

const HELP =
  "Bot ini mengirim kode tanda tangan elektronik (TTE) Universitas Gajayana Malang.\nUntuk menautkan akun: masuk ke aplikasi TTE → <b>Tautkan Telegram</b>.";

/**
 * Telegram webhook. Only requests carrying our secret header are processed.
 * Always answers 200 for authorised calls so Telegram does not retry.
 */
export async function POST(req: Request) {
  if (!webhookAuthorised(req.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const rl = await rateLimitByIp(req, "telegramWebhook");
  if (rl) return rl;
  const update = (await req.json().catch(() => null)) as Update | null;
  const msg = update?.message;
  const chatId = msg?.chat?.id != null ? String(msg.chat.id) : null;
  if (!chatId) return NextResponse.json({ ok: true });
  // Codes go only to private chats, never to groups.
  if (msg?.chat?.type && msg.chat.type !== "private") return NextResponse.json({ ok: true });

  const code = parseStartCode(msg?.text);
  if (!code) {
    await sendTelegram(chatId, HELP);
    return NextResponse.json({ ok: true });
  }

  const signatory = await prisma.signatory.findUnique({
    where: { telegramLinkCodeHash: sha256Hex(code) },
  });
  if (!signatory || !signatory.telegramLinkExpiresAt || signatory.telegramLinkExpiresAt < new Date()) {
    await sendTelegram(chatId, "Kode penautan tidak berlaku atau kedaluwarsa. Ulangi dari aplikasi TTE (tombol Tautkan Telegram).");
    return NextResponse.json({ ok: true });
  }
  const previousChat = signatory.telegramChatId;
  await prisma.signatory.update({
    where: { id: signatory.id },
    data: {
      telegramChatId: chatId,
      telegramLinkedAt: new Date(),
      telegramLinkCodeHash: null,
      telegramLinkExpiresAt: null,
    },
  });
  await logAudit({
    action: "TELEGRAM_LINK",
    entityType: "Signatory",
    entityId: signatory.id,
    userId: signatory.userId,
    metadata: { replacedPrevious: Boolean(previousChat && previousChat !== chatId) },
  });
  if (previousChat && previousChat !== chatId) {
    await sendTelegram(previousChat, "⚠️ Akun TTE Anda baru saja ditautkan ke Telegram lain. Jika bukan Anda, segera hubungi admin.");
  }
  await sendTelegram(
    chatId,
    `✅ Telegram ini tertaut sebagai <b>${escapeHtml(signatory.position)}</b> (${escapeHtml(signatory.name)}).\nKode TTE akan dikirim ke sini. Jangan berikan kode kepada siapa pun.`
  );
  return NextResponse.json({ ok: true });
}
