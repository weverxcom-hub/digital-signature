import { describe, expect, it } from "vitest";
import { afterWrongPin, hashPin, isAcceptablePin, pinLockMinutesLeft, PIN_MAX_FAILURES, verifyPin } from "../pin";
import { evaluateOtp, generateOtp, hashOtp, OTP_MAX_ATTEMPTS } from "../otp";
import { parseStartCode, webhookAuthorised, escapeHtml } from "../telegram";
import { randomCode, hexEqual } from "../secrets";
import { deriveArchiveStatus } from "../archiveSignature";

describe("PIN", () => {
  it("accepts ordinary six-digit PINs", () => {
    for (const p of ["482915", "730264", "190827"]) expect(isAcceptablePin(p)).toBe(true);
  });
  it("rejects wrong length, letters, repeats and sequences", () => {
    for (const p of ["", "12345", "1234567", "12a456", "000000", "777777", "123456", "234567", "876543", "901234", "123123"]) {
      expect(isAcceptablePin(p)).toBe(false);
    }
  });
  it("hashes with a fresh salt and verifies only the right PIN", () => {
    const a = hashPin("482915");
    const b = hashPin("482915");
    expect(a.pinSalt).not.toBe(b.pinSalt);
    expect(a.pinHash).not.toBe(b.pinHash);
    expect(verifyPin("482915", a)).toBe(true);
    expect(verifyPin("482916", a)).toBe(false);
    expect(verifyPin("482915", { pinHash: null, pinSalt: null })).toBe(false);
  });
  it("locks after the maximum number of failures and restarts the counter", () => {
    const now = new Date("2026-12-19T10:00:00Z");
    let count = 0;
    for (let i = 1; i < PIN_MAX_FAILURES; i++) {
      const r = afterWrongPin(count, now);
      expect(r.locked).toBe(false);
      count = r.pinFailedCount;
    }
    const last = afterWrongPin(count, now);
    expect(last.locked).toBe(true);
    expect(last.pinFailedCount).toBe(0);
    expect(pinLockMinutesLeft(last.pinLockedUntil, now)).toBe(15);
    expect(pinLockMinutesLeft(last.pinLockedUntil, new Date("2026-12-19T10:15:01Z"))).toBe(0);
    expect(pinLockMinutesLeft(null, now)).toBe(0);
  });
});

describe("OTP", () => {
  const now = new Date("2026-12-19T10:00:00Z");
  const make = (code: string, over: Partial<{ attempts: number; expiresAt: Date; usedAt: Date | null }> = {}) => ({
    id: "ch_1",
    codeHash: hashOtp("ch_1", code),
    attempts: 0,
    expiresAt: new Date(now.getTime() + 5 * 60000),
    usedAt: null,
    ...over,
  });
  it("generates six digits", () => {
    for (let i = 0; i < 50; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
  });
  it("accepts the right code, with surrounding spaces", () => {
    expect(evaluateOtp(make("042731"), " 042731 ", now)).toBe("ok");
  });
  it("rejects a wrong or malformed code", () => {
    expect(evaluateOtp(make("042731"), "042732", now)).toBe("wrong");
    expect(evaluateOtp(make("042731"), "42731", now)).toBe("wrong");
  });
  it("is bound to its challenge id", () => {
    const other = { ...make("042731"), id: "ch_2" };
    expect(evaluateOtp(other, "042731", now)).toBe("wrong");
  });
  it("expires by time, by use and by attempts", () => {
    expect(evaluateOtp(make("042731", { expiresAt: now }), "042731", now)).toBe("expired");
    expect(evaluateOtp(make("042731", { usedAt: now }), "042731", now)).toBe("expired");
    expect(evaluateOtp(make("042731", { attempts: OTP_MAX_ATTEMPTS }), "042731", now)).toBe("expired");
  });
});

describe("Telegram helpers", () => {
  it("parses /start link codes only in the expected shape", () => {
    expect(parseStartCode("/start ABCDEFGH2345")).toBe("ABCDEFGH2345");
    expect(parseStartCode("/start@tte_bot ABCDEFGH2345")).toBe("ABCDEFGH2345");
    expect(parseStartCode("/start abcdefgh2345")).toBeNull();
    expect(parseStartCode("/start ABCDEFGH234")).toBeNull();
    expect(parseStartCode("/start ABCDEFGH2340")).toBeNull();
    expect(parseStartCode("halo")).toBeNull();
    expect(parseStartCode(undefined)).toBeNull();
  });
  it("checks the webhook secret header", () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = "rahasia-uji";
    expect(webhookAuthorised("rahasia-uji")).toBe(true);
    expect(webhookAuthorised("rahasia-ujI")).toBe(false);
    expect(webhookAuthorised(null)).toBe(false);
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    expect(webhookAuthorised("rahasia-uji")).toBe(false);
  });
  it("escapes HTML", () => {
    expect(escapeHtml("<b>A & B</b>")).toBe("&lt;b&gt;A &amp; B&lt;/b&gt;");
  });
});

describe("secrets", () => {
  it("random codes use the unambiguous alphabet and parse as link codes", () => {
    for (let i = 0; i < 50; i++) {
      const c = randomCode(12);
      expect(c).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
      expect(parseStartCode(`/start ${c}`)).toBe(c);
    }
  });
  it("hexEqual rejects different lengths and empty input", () => {
    expect(hexEqual("ab", "ab")).toBe(true);
    expect(hexEqual("ab", "abcd")).toBe(false);
    expect(hexEqual("", "")).toBe(false);
  });
});

describe("deriveArchiveStatus with declines", () => {
  const sig = (signatoryId: string, revoked = false) => ({ signatoryId, signedAt: new Date(), revokedAt: revoked ? new Date() : null });
  it("is DECLINED when a required official declined and has not signed", () => {
    expect(deriveArchiveStatus([sig("a")], ["a", "b"], ["b"])).toBe("DECLINED");
  });
  it("ignores a decline once that official has an active signature", () => {
    expect(deriveArchiveStatus([sig("a"), sig("b")], ["a", "b"], ["b"])).toBe("FULLY_SIGNED");
  });
  it("ignores declines by non-required officials", () => {
    expect(deriveArchiveStatus([sig("a")], ["a", "b"], ["c"])).toBe("PENDING");
  });
  it("keeps the old behaviour without declines", () => {
    expect(deriveArchiveStatus([], ["a"])).toBe("PENDING");
    expect(deriveArchiveStatus([sig("a")], ["a"])).toBe("FULLY_SIGNED");
  });
});
