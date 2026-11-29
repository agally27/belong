import { describe, expect, it } from "vitest";
import { inDb } from "./helpers";
import { LOGIN_LIMITS, login, networkOf, pruneLoginAttempts, register } from "@/lib/services/auth";

const PASSWORD = "correct-horse-battery";
const join = (email: string) => register({ email, password: PASSWORD, displayName: "Tester", ageConfirmed: true, termsAccepted: true });
const wrong = (email: string, ip?: string) => login(email, "not-the-password", { ip }).catch((e: Error) => e.message);

describe("sign-in throttling", () => {
  it(
    "locks an email after repeated failures, even with the right password, without affecting others",
    inDb(async () => {
      await join("ann@test.example");
      await join("bea@test.example");
      for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) expect(await wrong("ann@test.example")).toMatch(/don't match/);
      await expect(login("ann@test.example", PASSWORD)).rejects.toThrow(/Too many attempts/);
      await expect(login("ANN@test.example ", PASSWORD)).rejects.toThrow(/Too many attempts/); // same address, however it's typed
      await expect(login("bea@test.example", PASSWORD)).resolves.toMatchObject({ user: { email: "bea@test.example" } });
    }),
  );

  it(
    "starts afresh after a successful sign-in",
    inDb(async () => {
      await join("ann@test.example");
      for (let i = 0; i < LOGIN_LIMITS.perEmail - 1; i++) await wrong("ann@test.example");
      await login("ann@test.example", PASSWORD);
      for (let i = 0; i < LOGIN_LIMITS.perEmail - 1; i++) await wrong("ann@test.example");
      await expect(login("ann@test.example", PASSWORD)).resolves.toBeTruthy();
    }),
  );

  it(
    "slows down one network trying many addresses, but not other networks",
    inDb(async () => {
      await join("ann@test.example");
      for (let i = 0; i < LOGIN_LIMITS.perNetwork; i++) await wrong(`guess${i}@test.example`, "203.0.113.7");
      await expect(login("ann@test.example", PASSWORD, { ip: "203.0.113.7" })).rejects.toThrow(/Too many attempts/);
      await expect(login("ann@test.example", PASSWORD, { ip: "198.51.100.2" })).resolves.toBeTruthy();
    }),
    30_000,
  );

  it(
    "stores only hashes, and forgets attempts after a day",
    inDb(async (db) => {
      await wrong("someone@test.example", "203.0.113.7");
      const rows = await db.all<{ key_hash: string; created_at: string }>("SELECT key_hash, created_at FROM login_attempts");
      expect(rows.length).toBe(2);
      for (const r of rows) {
        expect(r.key_hash).toMatch(/^[0-9a-f]{64}$/);
        expect(r.key_hash).not.toContain("someone");
      }
      await db.run("UPDATE login_attempts SET created_at = ?", [new Date(Date.now() - 2 * 86400000).toISOString()]);
      expect(await pruneLoginAttempts()).toBe(2);
      expect((await db.all("SELECT * FROM login_attempts")).length).toBe(0);
    }),
  );

  it("groups addresses sensibly", () => {
    expect(networkOf("203.0.113.7, 10.0.0.1")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe("2001:db8:85a3:8d3");
    expect(networkOf("")).toBeNull();
    expect(networkOf("not an ip")).toBeNull();
  });
});
