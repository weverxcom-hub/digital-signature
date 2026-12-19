import { NextResponse } from "next/server";
import type { OtpPurpose } from "@prisma/client";
import { prisma } from "./prisma";
import { logAudit } from "./audit";
import { evaluateOtp, generateOtp, hashOtp, OTP_MINUTES } from "./otp";
import { sendTelegram, telegramConfigured } from "./telegram";

/**
 * Create a challenge and send its code to the official's Telegram. Older
 * open challenges of the same purpose (and archive) are voided first.
 */
export async function issueOtp(params: {
  purpose: OtpPurpose;
  signatoryId: string;
  userId: string;
  chatId: string | null;
  archiveId?: string;
  documentSha256?: string;
  message: (code: string) => string;
}): Promise<NextResponse | { challengeId: string; expiresAt: Date }> {
  if (!telegramConfigured()) {
    return NextResponse.json({ error: "Bot Telegram belum dipasang di server. Kode tidak bisa dikirim." }, { status: 503 });
  }
  if (!params.chatId) {
    return NextResponse.json({ error: "Tautkan Telegram dulu." }, { status: 409 });
  }
  await prisma.otpChallenge.updateMany({
    where: {
      signatoryId: params.signatoryId,
      purpose: params.purpose,
      archiveId: params.archiveId ?? null,
      usedAt: null,
    },
    data: { usedAt: new Date() },
  });
  const expiresAt = new Date(Date.now() + OTP_MINUTES * 60000);
  const challenge = await prisma.otpChallenge.create({
    data: {
      purpose: params.purpose,
      signatoryId: params.signatoryId,
      userId: params.userId,
      archiveId: params.archiveId ?? null,
      documentSha256: params.documentSha256 ?? null,
      codeHash: "pending",
      expiresAt,
    },
  });
  const code = generateOtp();
  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { codeHash: hashOtp(challenge.id, code) },
  });
  const sent = await sendTelegram(params.chatId, params.message(code));
  if (!sent) {
    await prisma.otpChallenge.update({ where: { id: challenge.id }, data: { usedAt: new Date() } });
    return NextResponse.json({ error: "Kode gagal dikirim ke Telegram. Coba lagi." }, { status: 502 });
  }
  await logAudit({
    action: "OTP_SENT",
    entityType: params.archiveId ? "Archive" : "Signatory",
    entityId: params.archiveId ?? params.signatoryId,
    userId: params.userId,
    metadata: { purpose: params.purpose, challengeId: challenge.id },
  });
  return { challengeId: challenge.id, expiresAt };
}

/**
 * Consume a challenge. On success the challenge is marked used (atomically:
 * a second concurrent use matches nothing) and returned.
 */
export async function consumeOtp(params: {
  challengeId: string;
  code: string;
  purpose: OtpPurpose;
  signatoryId: string;
  userId: string;
  archiveId?: string;
}) {
  const ch = await prisma.otpChallenge.findUnique({ where: { id: params.challengeId } });
  if (
    !ch ||
    ch.purpose !== params.purpose ||
    ch.signatoryId !== params.signatoryId ||
    ch.userId !== params.userId ||
    (ch.archiveId ?? undefined) !== params.archiveId
  ) {
    return { error: NextResponse.json({ error: "Kode tidak berlaku. Minta kode baru." }, { status: 410 }) };
  }
  const verdict = evaluateOtp(ch, params.code);
  if (verdict === "expired") {
    return { error: NextResponse.json({ error: "Kode kedaluwarsa atau sudah dipakai. Minta kode baru." }, { status: 410 }) };
  }
  if (verdict === "wrong") {
    await prisma.otpChallenge.update({ where: { id: ch.id }, data: { attempts: { increment: 1 } } });
    await logAudit({
      action: "OTP_FAIL",
      entityType: ch.archiveId ? "Archive" : "Signatory",
      entityId: ch.archiveId ?? ch.signatoryId,
      userId: params.userId,
      metadata: { purpose: ch.purpose, challengeId: ch.id },
    });
    return { error: NextResponse.json({ error: "Kode salah." }, { status: 401 }) };
  }
  const claimed = await prisma.otpChallenge.updateMany({
    where: { id: ch.id, usedAt: null },
    data: { usedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claimed.count !== 1) {
    return { error: NextResponse.json({ error: "Kode sudah dipakai." }, { status: 410 }) };
  }
  return { challenge: ch };
}
