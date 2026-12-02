import { getDb } from "../db";
import { unreadNotificationCount } from "./account";
import { unreadMessageCount } from "./messaging";

export type NavCounts = { messages: number; introductions: number; notifications: number; suggestions: number; gatherings: number };

/** The numbers shown on the member navigation. Counts only — never who or what. */
export async function navCounts(userId: string): Promise<NavCounts> {
  const db = await getDb();
  const intros = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM introductions WHERE status = 'pending' AND ((user_a = ? AND a_decision = 'pending') OR (user_b = ? AND b_decision = 'pending'))",
    [userId, userId],
  );
  const suggestions = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM matches WHERE status = 'suggested' AND ((user_a = ? AND a_state = 'new') OR (user_b = ? AND b_state = 'new'))",
    [userId, userId],
  );
  const gatherings = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM gathering_invites i JOIN gatherings g ON g.id = i.gathering_id WHERE i.user_id = ? AND i.status = 'invited' AND g.status IN ('proposed', 'confirmed') AND g.starts_at > ?",
    [userId, new Date().toISOString()],
  );
  return {
    gatherings: Number(gatherings?.n ?? 0),
    messages: await unreadMessageCount(userId),
    introductions: Number(intros?.n ?? 0),
    notifications: await unreadNotificationCount(userId),
    suggestions: Number(suggestions?.n ?? 0),
  };
}
