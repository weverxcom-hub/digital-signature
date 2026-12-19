import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions, isSuperAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { sendTelegram } from "@/lib/telegram";

/** Super admin clears a forgotten PIN; the official sets a new one with OTP. */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await getServerSession(authOptions);
  if (!session?.user || !isSuperAdmin(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const s = await prisma.signatory.findUnique({ where: { id } });
  if (!s) return NextResponse.json({ error: "Penandatangan tidak ditemukan." }, { status: 404 });
  await prisma.signatory.update({
    where: { id },
    data: { pinHash: null, pinSalt: null, pinSetAt: null, pinFailedCount: 0, pinLockedUntil: null },
  });
  await logAudit({ action: "PIN_RESET", entityType: "Signatory", entityId: id, userId: session.user.id });
  await sendTelegram(s.telegramChatId, "⚠️ PIN TTE Anda direset oleh admin. Buat PIN baru di aplikasi. Jika Anda tidak memintanya, hubungi admin.");
  return NextResponse.json({ ok: true });
}
