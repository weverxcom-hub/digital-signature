import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { sendTelegram } from "@/lib/telegram";

/**
 * Super admin removes the Telegram link (lost phone). The PIN is cleared
 * too: a new PIN can only be set through the newly linked Telegram.
 */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user || !isSuperAdmin(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const s = await prisma.signatory.findUnique({ where: { id } });
  if (!s) return NextResponse.json({ error: "Penandatangan tidak ditemukan." }, { status: 404 });
  await sendTelegram(s.telegramChatId, "⚠️ Telegram ini dilepas dari akun TTE Anda oleh admin. Kode TTE tidak akan dikirim ke sini lagi.");
  await prisma.signatory.update({
    where: { id },
    data: {
      telegramChatId: null,
      telegramLinkedAt: null,
      telegramLinkCodeHash: null,
      telegramLinkExpiresAt: null,
      pinHash: null,
      pinSalt: null,
      pinSetAt: null,
      pinFailedCount: 0,
      pinLockedUntil: null,
    },
  });
  await logAudit({ action: "TELEGRAM_UNLINK", entityType: "Signatory", entityId: id, userId: session.user.id });
  return NextResponse.json({ ok: true });
}
