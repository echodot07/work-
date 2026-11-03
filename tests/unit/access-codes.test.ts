import { describe, expect, it } from "vitest";
import { codeStatus, generateAccessCode, hashAccessCode, normalizeAccessCode } from "@/lib/auth/access";

describe("access codes", () => {
  it("generates readable codes with no ambiguous letters", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateAccessCode();
      expect(c).toMatch(/^FOLIO-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
      seen.add(c);
    }
    expect(seen.size).toBe(200);
  });

  it("normalizes how people actually type codes", () => {
    const canonical = normalizeAccessCode("FOLIO-AB12-CD34-EF56");
    expect(canonical).toBe("AB12CD34EF56");
    expect(normalizeAccessCode(" folio ab12 cd34 ef56 ")).toBe(canonical);
    expect(normalizeAccessCode("ab12-cd34-ef56")).toBe(canonical);
    expect(normalizeAccessCode("FOLIO-1O1L-0000-0000")).toBe("101100000000"); // O→0, I/L→1
    expect(normalizeAccessCode("FOLIO-AB12-CD34")).toBeNull();
    expect(normalizeAccessCode("FOLIO-AB12-CD34-EF5U")).toBeNull();
    expect(normalizeAccessCode("")).toBeNull();
  });

  it("hashes codes instead of storing them", () => {
    const h = hashAccessCode("AB12CD34EF56");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("AB12");
  });

  it("reports status in priority order", () => {
    const now = new Date("2026-11-02T12:00:00Z");
    const base = { uses: 0, maxUses: 1, expiresAt: null, revokedAt: null };
    expect(codeStatus(base, now)).toBe("active");
    expect(codeStatus({ ...base, uses: 1 }, now)).toBe("used_up");
    expect(codeStatus({ ...base, expiresAt: "2026-11-01T00:00:00Z" }, now)).toBe("expired");
    expect(codeStatus({ ...base, uses: 1, revokedAt: "2026-10-01T00:00:00Z" }, now)).toBe("revoked");
  });
});
