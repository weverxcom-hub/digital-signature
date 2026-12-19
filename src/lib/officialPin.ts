import { NextResponse } from "next/server";
import type { Signatory } from "@prisma/client";
import { prisma } from "./prisma";
import { logAudit } from "./audit";
import { afterWrongPin, pinLockMinutesLeft, PIN_MAX_FAILURES, verifyPin } from "./pin";
import { sendTelegram } from "./telegram";

/**
 * Check an official's PIN with the DB-backed lockout. Returns null when the
 * PIN is right, otherwise the error response to send.
 */
export async function checkOfficialPin(
  signatory: Signatory,
  pin: string,
  userId: string
): Promise<NextResponse | null> {
  if (!signatory.pinHash) {
    return NextResponse.json({ error: "PIN belum dibuat." }, { status: 409 });
  }
  const left = pinLockMinutesLeft(signatory.pinLockedUntil);
  if (left > 0) {
    return NextResponse.json(
      { error: `PIN terkunci. Coba lagi dalam ${left} menit.` },
      { status: 423 }
    );
  }
  if (verifyPin(pin, signatory)) {
    if (signatory.pinFailedCount > 0 || signatory.pinLockedUntil) {
      await prisma.signatory.update({
        where: { id: signatory.id },
        data: { pinFailedCount: 0, pinLockedUntil: null },
      });
    }
    return null;
  }
  const next = afterWrongPin(signatory.pinFailedCount);
  await prisma.signatory.update({
    where: { id: signatory.id },
    data: { pinFailedCount: next.pinFailedCount, pinLockedUntil: next.pinLockedUntil },
  });
  await logAudit({
    action: next.locked ? "PIN_LOCK" : "PIN_FAIL",
    entityType: "Signatory",
    entityId: signatory.id,
    userId,
  });
  if (next.locked) {
    await sendTelegram(
      signatory.telegramChatId,
      `⚠️ PIN TTE Anda salah ${PIN_MAX_FAILURES} kali dan dikunci 15 menit. Jika bukan Anda, segera hubungi admin.`
    );
    return NextResponse.json({ error: "PIN salah 5 kali. Dikunci 15 menit." }, { status: 423 });
  }
  return NextResponse.json(
    { error: `PIN salah. Sisa ${PIN_MAX_FAILURES - next.pinFailedCount} percobaan sebelum dikunci.` },
    { status: 401 }
  );
}
