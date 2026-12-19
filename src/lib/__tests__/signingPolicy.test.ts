import { describe, expect, it } from "vitest";
import { proxySigningEnabled } from "../signingPolicy";

describe("proxySigningEnabled", () => {
  it("is off when the variable is missing", () => {
    expect(proxySigningEnabled({})).toBe(false);
  });

  it("is off for any value other than exactly 1", () => {
    for (const v of ["", "0", "true", "yes", " 1", "1 "]) {
      expect(proxySigningEnabled({ TTE_IZINKAN_ATAS_NAMA: v })).toBe(false);
    }
  });

  it("is on only for 1", () => {
    expect(proxySigningEnabled({ TTE_IZINKAN_ATAS_NAMA: "1" })).toBe(true);
  });
});
