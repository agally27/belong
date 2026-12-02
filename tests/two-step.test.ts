import { describe, expect, it } from "vitest";
import { inDb } from "./helpers";
import { login, register } from "@/lib/services/auth";
import { assertAdmin } from "@/lib/services/admin";
import { base32Decode, base32Encode, codeForStep, stepAt, verifyTotp } from "@/lib/services/totp";
import { adminNeedsTwoStep, completeTwoStep, confirmTwoStepSetup, disableTwoStep, pendingTwoStepSetup, regenerateRecoveryCodes, startTwoStepSetup, twoStepStatus } from "@/lib/services/two-step";

const PASSWORD = "correct-horse-battery";
const join = async (email: string) => (await register({ email, password: PASSWORD, displayName: "Tester", ageConfirmed: true, termsAccepted: true })).user.id;
const codeNow = (secret: string, offset = 0) => codeForStep(secret, stepAt() + offset);

/** Switches two-step on and returns the secret and recovery codes. */
async function enable(userId: string) {
  const { secret } = await startTwoStepSetup(userId);
  const codes = await confirmTwoStepSetup(userId, codeNow(secret, -1));
  return { secret, codes };
}

describe("authenticator codes (RFC 6238)", () => {
  it("match the published test vectors", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(codeForStep(secret, Math.floor(59 / 30), 8)).toBe("94287082");
    expect(codeForStep(secret, Math.floor(1111111109 / 30), 8)).toBe("07081804");
    expect(codeForStep(secret, Math.floor(2000000000 / 30), 8)).toBe("69279037");
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });

  it("allow a step of clock drift, but not more, and never reuse a step", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    const at = 1_700_000_000_000;
    const step = stepAt(at);
    expect(verifyTotp(secret, codeForStep(secret, step), { at })).toBe(step);
    expect(verifyTotp(secret, codeForStep(secret, step - 1), { at })).toBe(step - 1);
    expect(verifyTotp(secret, codeForStep(secret, step - 2), { at })).toBeNull();
    expect(verifyTotp(secret, codeForStep(secret, step), { at, lastStep: step })).toBeNull();
    expect(verifyTotp(secret, "12 34 5", { at })).toBeNull();
  });
});

describe("two-step sign-in", () => {
  it(
    "is off until the member proves their app works, and the secret is stored encrypted",
    inDb(async (db) => {
      const id = await join("ann@test.example");
      const { secret } = await startTwoStepSetup(id);
      expect((await pendingTwoStepSetup(id))?.secret).toBe(secret);
      expect((await login("ann@test.example", PASSWORD)).token).toBeTruthy(); // not enforced yet
      await expect(confirmTwoStepSetup(id, "000000")).rejects.toThrow(/didn't match/);
      const codes = await confirmTwoStepSetup(id, codeNow(secret));
      expect(codes).toHaveLength(10);
      expect(new Set(codes).size).toBe(10);
      const stored = await db.get<{ totp_secret: string }>("SELECT totp_secret FROM users WHERE id = ?", [id]);
      expect(stored!.totp_secret).not.toContain(secret);
      expect(stored!.totp_secret.startsWith("v1.")).toBe(true);
      const hashes = await db.all<{ code_hash: string }>("SELECT code_hash FROM recovery_codes WHERE user_id = ?", [id]);
      expect(hashes.some((h) => codes.some((c) => h.code_hash.includes(c.replace("-", ""))))).toBe(false);
      expect((await twoStepStatus(id)).enabled).toBe(true);
    }),
  );

  it(
    "asks for a code after the password, and only then creates a session",
    inDb(async () => {
      const id = await join("ann@test.example");
      const { secret } = await enable(id);
      const first = await login("ann@test.example", PASSWORD);
      expect(first.token).toBeUndefined();
      expect(first.challenge).toBeTruthy();
      await expect(completeTwoStep(first.challenge!, "000000")).rejects.toThrow(/didn't match/);
      const done = await completeTwoStep(first.challenge!, codeNow(secret, 1));
      expect(done.user.id).toBe(id);
      expect(done.token).toBeTruthy();
      await expect(completeTwoStep(first.challenge!, codeNow(secret, 1))).rejects.toThrow(/expired/); // challenge is single-use
      // The same code can't be used again, even with a fresh challenge.
      const again = await login("ann@test.example", PASSWORD);
      await expect(completeTwoStep(again.challenge!, codeNow(secret, 1))).rejects.toThrow(/didn't match/);
      await expect(completeTwoStep("made-up", codeNow(secret))).rejects.toThrow(/expired/);
    }),
  );

  it(
    "accepts each recovery code once",
    inDb(async () => {
      const id = await join("ann@test.example");
      const { codes } = await enable(id);
      const c1 = await login("ann@test.example", PASSWORD);
      const done = await completeTwoStep(c1.challenge!, codes[0].toUpperCase());
      expect(done.usedRecoveryCode).toBe(true);
      expect((await twoStepStatus(id)).recoveryCodesLeft).toBe(9);
      const c2 = await login("ann@test.example", PASSWORD);
      await expect(completeTwoStep(c2.challenge!, codes[0])).rejects.toThrow(/didn't match/);
    }),
  );

  it(
    "throttles repeated wrong codes",
    inDb(async () => {
      const id = await join("ann@test.example");
      const { secret } = await enable(id);
      const c = await login("ann@test.example", PASSWORD);
      for (let i = 0; i < 8; i++) await expect(completeTwoStep(c.challenge!, "000000")).rejects.toThrow(/didn't match/);
      await expect(completeTwoStep(c.challenge!, codeNow(secret, 1))).rejects.toThrow(/Too many attempts/);
    }),
  );

  it(
    "needs the password and a code to switch off, and new recovery codes replace the old",
    inDb(async () => {
      const id = await join("ann@test.example");
      const { secret, codes } = await enable(id);
      const fresh = await regenerateRecoveryCodes(id, codeNow(secret));
      expect(fresh).not.toEqual(codes);
      await expect(disableTwoStep(id, "wrong-password", fresh[0])).rejects.toThrow(/password/);
      await expect(disableTwoStep(id, PASSWORD, codes[0])).rejects.toThrow(/didn't match/); // old codes stopped working
      await disableTwoStep(id, PASSWORD, fresh[0]);
      expect((await twoStepStatus(id)).enabled).toBe(false);
      expect((await login("ann@test.example", PASSWORD)).token).toBeTruthy();
    }),
  );

  it(
    "is required for administrators outside demo mode",
    inDb(async (db) => {
      const id = await join("boss@test.example");
      await db.run("UPDATE users SET role = 'admin' WHERE id = ?", [id]);
      await expect(assertAdmin(id)).resolves.toBeUndefined(); // demo mode: allowed
      process.env.BELONG_DEMO_MODE = "false";
      try {
        expect(adminNeedsTwoStep({ role: "admin", twoStepEnabled: false })).toBe(true);
        expect(adminNeedsTwoStep({ role: "member", twoStepEnabled: false })).toBe(false);
        await expect(assertAdmin(id)).rejects.toThrow(/two-step/);
        expect((await twoStepStatus(id)).required).toBe(true);
        await enable(id);
        await expect(assertAdmin(id)).resolves.toBeUndefined();
      } finally {
        process.env.BELONG_DEMO_MODE = "true";
      }
    }),
  );
});
