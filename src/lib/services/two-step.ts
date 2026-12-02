import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../config";
import { getDb, now, uid } from "../db";
import { assertNotThrottled, attemptKey, createSession, LOGIN_LIMITS, recordFailedAttempt, toUser, verifyPassword, type User } from "./auth";
import { AppError, audit } from "./core";
import { newTotpSecret, otpauthUri, verifyTotp } from "./totp";

/**
 * Two-step sign-in with an authenticator app.
 *
 * - Optional for members; required for administrators outside demo mode
 *   (`adminNeedsTwoStep`), enforced by requireAdmin and by assertAdmin in the services.
 * - The secret is stored encrypted with AES-256-GCM. The key is BELONG_ENCRYPTION_KEY
 *   (64 hex characters) when set, otherwise one generated once and kept in app_settings.
 * - Each code works once (the last used time step is remembered) and failed codes count
 *   towards the same sign-in throttle as passwords.
 * - Ten single-use recovery codes, stored only as SHA-256 hashes, for a lost phone.
 */

const RECOVERY_CODES = 10;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

async function encryptionKey(): Promise<Buffer> {
  const fromEnv = process.env.BELONG_ENCRYPTION_KEY;
  if (fromEnv && /^[0-9a-f]{64}$/i.test(fromEnv)) return Buffer.from(fromEnv, "hex");
  const db = await getDb();
  const row = await db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'two_step_key'");
  if (row) return Buffer.from(row.value, "hex");
  await db.run("INSERT INTO app_settings (key, value, updated_at) VALUES ('two_step_key', ?, ?) ON CONFLICT (key) DO NOTHING", [randomBytes(32).toString("hex"), now()]);
  const stored = await db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'two_step_key'");
  return Buffer.from(stored!.value, "hex");
}

async function seal(secret: string): Promise<string> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

async function unseal(sealed: string): Promise<string> {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable two-step secret");
  const decipher = createDecipheriv("aes-256-gcm", await encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

type Row = { id: string; email: string; password_hash: string; totp_secret: string | null; totp_enabled_at: string | null; totp_last_step: number | null };

async function row(userId: string): Promise<Row> {
  const db = await getDb();
  const r = await db.get<Row>("SELECT id, email, password_hash, totp_secret, totp_enabled_at, totp_last_step FROM users WHERE id = ?", [userId]);
  if (!r) throw new AppError("Account not found.", "not_found");
  return r;
}

export interface TwoStepStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
  /** An administrator who must switch it on before using the admin console. */
  required: boolean;
}

export async function twoStepStatus(userId: string): Promise<TwoStepStatus> {
  const r = await row(userId);
  const db = await getDb();
  const left = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL", [userId]);
  const role = await db.get<{ role: string }>("SELECT role FROM users WHERE id = ?", [userId]);
  return { enabled: Boolean(r.totp_enabled_at), enabledAt: r.totp_enabled_at, recoveryCodesLeft: Number(left?.n ?? 0), required: role?.role === "admin" && !env.demoMode() };
}

/** Administrators must use two-step sign-in, except in demo mode (where the demo admin signs in with one click). */
export const adminNeedsTwoStep = (user: Pick<User, "role" | "twoStepEnabled">) => user.role === "admin" && !user.twoStepEnabled && !env.demoMode();

/** Step 1 of switching it on: a new secret to add to the authenticator app. Nothing is enforced until confirmed. */
export async function startTwoStepSetup(userId: string): Promise<{ secret: string; uri: string }> {
  const r = await row(userId);
  if (r.totp_enabled_at) throw new AppError("Two-step sign-in is already on.", "conflict");
  const secret = newTotpSecret();
  const db = await getDb();
  await db.run("UPDATE users SET totp_secret = ?, totp_last_step = NULL WHERE id = ?", [await seal(secret), userId]);
  return { secret, uri: otpauthUri(secret, r.email) };
}

/** The setup in progress, so the page can show the same QR code again after a reload. */
export async function pendingTwoStepSetup(userId: string): Promise<{ secret: string; uri: string } | null> {
  const r = await row(userId);
  if (r.totp_enabled_at || !r.totp_secret) return null;
  const secret = await unseal(r.totp_secret);
  return { secret, uri: otpauthUri(secret, r.email) };
}

async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const db = await getDb();
  await db.run("DELETE FROM recovery_codes WHERE user_id = ?", [userId]);
  const codes: string[] = [];
  for (let i = 0; i < RECOVERY_CODES; i++) {
    const raw = randomBytes(8).toString("hex").slice(0, 10);
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
    await db.run("INSERT INTO recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)", [uid(), userId, hash(raw), now()]);
  }
  return codes;
}

/** Step 2: the member proves the app works. Returns recovery codes — shown once, never again. */
export async function confirmTwoStepSetup(userId: string, code: string): Promise<string[]> {
  const r = await row(userId);
  if (r.totp_enabled_at) throw new AppError("Two-step sign-in is already on.", "conflict");
  if (!r.totp_secret) throw new AppError("Start the setup again.", "conflict");
  const step = verifyTotp(await unseal(r.totp_secret), code);
  if (step === null) throw new AppError("That code didn't match. Check your app shows BELONG and try the newest code.");
  const db = await getDb();
  return db.tx(async () => {
    await db.run("UPDATE users SET totp_enabled_at = ?, totp_last_step = ? WHERE id = ?", [now(), step, userId]);
    const codes = await issueRecoveryCodes(userId);
    await audit(userId, "user.two_step_enabled", "user", userId);
    return codes;
  });
}

/** Checks an authenticator code or a recovery code. Used codes are spent. */
async function spendSecondFactor(r: Row, code: string): Promise<"app" | "recovery" | null> {
  if (!r.totp_enabled_at || !r.totp_secret) return null;
  const db = await getDb();
  const step = verifyTotp(await unseal(r.totp_secret), code, { lastStep: r.totp_last_step });
  if (step !== null) {
    await db.run("UPDATE users SET totp_last_step = ? WHERE id = ?", [step, r.id]);
    return "app";
  }
  const normalised = String(code ?? "").toLowerCase().replace(/[\s-]/g, "");
  if (/^[0-9a-f]{10}$/.test(normalised)) {
    const rec = await db.get<{ id: string }>("SELECT id FROM recovery_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", [r.id, hash(normalised)]);
    if (rec) {
      await db.run("UPDATE recovery_codes SET used_at = ? WHERE id = ?", [now(), rec.id]);
      return "recovery";
    }
  }
  return null;
}

/**
 * Finishes a sign-in that needed a code. The challenge comes from login(); it is
 * single-use and expires after a few minutes. Failed codes are throttled per account.
 */
export async function completeTwoStep(challenge: string, code: string): Promise<{ user: User; token: string; usedRecoveryCode: boolean }> {
  const expired = new AppError("That sign-in has expired. Please enter your email and password again.", "forbidden");
  if (!challenge || challenge.length > 200) throw expired;
  const db = await getDb();
  const t = await db.get<{ user_id: string; expires_at: string; used_at: string | null; purpose: string }>("SELECT user_id, expires_at, used_at, purpose FROM auth_tokens WHERE id = ?", [hash(challenge)]);
  if (!t || t.purpose !== "two_step" || t.used_at || t.expires_at <= now()) throw expired;
  const key = attemptKey("two-step", t.user_id);
  await assertNotThrottled([[key, LOGIN_LIMITS.perEmail]]);
  const r = await row(t.user_id);
  const used = await spendSecondFactor(r, code);
  if (!used) {
    await recordFailedAttempt([key]);
    throw new AppError("That code didn't match. Try the newest code in your app, or a recovery code.", "forbidden");
  }
  await db.run("UPDATE auth_tokens SET used_at = ? WHERE id = ?", [now(), hash(challenge)]);
  await db.run("DELETE FROM login_attempts WHERE key_hash = ?", [key]);
  const full = await db.get<Parameters<typeof toUser>[0]>("SELECT * FROM users WHERE id = ?", [t.user_id]);
  if (!full || full.status !== "active") throw new AppError("This account is currently suspended. Contact support for help.", "forbidden");
  await db.run("UPDATE users SET last_active_at = ? WHERE id = ?", [now(), t.user_id]);
  await audit(t.user_id, used === "recovery" ? "user.login_recovery_code" : "user.login", "user", t.user_id);
  return { user: toUser(full), token: await createSession(t.user_id), usedRecoveryCode: used === "recovery" };
}

/** Switching it off needs the password and a current code (or a recovery code). */
export async function disableTwoStep(userId: string, password: string, code: string): Promise<void> {
  const r = await row(userId);
  if (!r.totp_enabled_at) throw new AppError("Two-step sign-in is already off.", "conflict");
  if (!(await verifyPassword(password, r.password_hash))) throw new AppError("Your password isn't right.", "forbidden");
  if (!(await spendSecondFactor(r, code))) throw new AppError("That code didn't match.", "forbidden");
  const db = await getDb();
  await db.run("UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?", [userId]);
  await db.run("DELETE FROM recovery_codes WHERE user_id = ?", [userId]);
  await audit(userId, "user.two_step_disabled", "user", userId);
}

/** New recovery codes (the old ones stop working). Needs a current code. */
export async function regenerateRecoveryCodes(userId: string, code: string): Promise<string[]> {
  const r = await row(userId);
  if (!(await spendSecondFactor(r, code))) throw new AppError("That code didn't match.", "forbidden");
  const codes = await issueRecoveryCodes(userId);
  await audit(userId, "user.recovery_codes_regenerated", "user", userId);
  return codes;
}
