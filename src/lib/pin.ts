import { randomBytes, scryptSync } from "crypto";
import { hexEqual } from "./secrets";

export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MINUTES = 15;

const WEAK_PINS = new Set(["123456", "654321", "012345", "123123", "112233"]);

/** Six digits, not all the same digit, not an obvious sequence. */
export function isAcceptablePin(pin: string): boolean {
  if (!/^\d{6}$/.test(pin)) return false;
  if (/^(\d)\1{5}$/.test(pin)) return false;
  if (WEAK_PINS.has(pin)) return false;
  const ascending = "01234567890123456789";
  const descending = "98765432109876543210";
  if (ascending.includes(pin) || descending.includes(pin)) return false;
  return true;
}

export function hashPin(pin: string): { pinHash: string; pinSalt: string } {
  const pinSalt = randomBytes(16).toString("hex");
  const pinHash = scryptSync(pin, pinSalt, 32).toString("hex");
  return { pinHash, pinSalt };
}

export function verifyPin(
  pin: string,
  stored: { pinHash: string | null; pinSalt: string | null }
): boolean {
  if (!stored.pinHash || !stored.pinSalt) return false;
  const candidate = scryptSync(pin, stored.pinSalt, 32).toString("hex");
  return hexEqual(candidate, stored.pinHash);
}

/** Minutes left on a PIN lock, 0 when not locked. */
export function pinLockMinutesLeft(
  lockedUntil: Date | null,
  now: Date = new Date()
): number {
  if (!lockedUntil) return 0;
  const ms = lockedUntil.getTime() - now.getTime();
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}

/**
 * State after a wrong PIN: bump the counter and lock once it reaches the
 * limit (the counter then restarts so the next window gets full attempts).
 */
export function afterWrongPin(
  failedCount: number,
  now: Date = new Date()
): { pinFailedCount: number; pinLockedUntil: Date | null; locked: boolean } {
  const next = failedCount + 1;
  if (next >= PIN_MAX_FAILURES) {
    return {
      pinFailedCount: 0,
      pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MINUTES * 60000),
      locked: true,
    };
  }
  return { pinFailedCount: next, pinLockedUntil: null, locked: false };
}
