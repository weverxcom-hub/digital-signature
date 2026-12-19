import { randomInt } from "crypto";
import { hexEqual, sha256Hex } from "./secrets";

export const OTP_MINUTES = 5;
export const OTP_MAX_ATTEMPTS = 3;

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** The stored hash binds the code to its challenge, so codes don't transfer. */
export function hashOtp(challengeId: string, code: string): string {
  return sha256Hex(`${challengeId}:${code}`);
}

export type OtpChallengeState = {
  id: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  usedAt: Date | null;
};

export type OtpVerdict = "ok" | "wrong" | "expired";

/**
 * Judge a submitted code. "expired" covers used, timed-out and
 * out-of-attempts challenges: the caller must start a new one. Every
 * non-expired call counts as an attempt (the caller persists attempts + 1).
 */
export function evaluateOtp(
  challenge: OtpChallengeState,
  code: string,
  now: Date = new Date()
): OtpVerdict {
  if (challenge.usedAt) return "expired";
  if (challenge.expiresAt.getTime() <= now.getTime()) return "expired";
  if (challenge.attempts >= OTP_MAX_ATTEMPTS) return "expired";
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return "wrong";
  return hexEqual(hashOtp(challenge.id, clean), challenge.codeHash)
    ? "ok"
    : "wrong";
}
