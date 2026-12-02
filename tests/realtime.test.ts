import { describe, expect, it } from "vitest";
import { inDb, makeMember } from "./helpers";
import { getRealtimeConfig } from "@/lib/adapters/realtime";
import { requestIntroduction, respondToIntroduction } from "@/lib/services/introductions";
import { endConnection, getMessagesSince, listConnections, listConversations, markRead, sendMessage } from "@/lib/services/messaging";
import { navCounts } from "@/lib/services/counts";
import { listMatches, runNetwork } from "@/lib/services/network";
import { blockUser } from "@/lib/services/safety";

async function connected() {
  const opts = { interests: ["hiking", "coffee"], postcode: "BS3" };
  const a = await makeMember("Ann", opts);
  const b = await makeMember("Bea", opts);
  const c = await makeMember("Cy", opts);
  await runNetwork();
  const m = (await listMatches(a)).find((x) => x.member.id === b)!;
  const res = await respondToIntroduction(b, await requestIntroduction(a, m.id), "approved");
  return { a, b, c, conv: res.conversationId!, connectionId: (await listConnections(a)).find((x) => x.member.id === b)!.id };
}

describe("live message updates", () => {
  it(
    "return only messages at or after the given time, for the two people in the conversation",
    inDb(async () => {
      const { a, b, c, conv } = await connected();
      await sendMessage(a, conv, "Hello!");
      await new Promise((r) => setTimeout(r, 5));
      const cursor = new Date().toISOString();
      await new Promise((r) => setTimeout(r, 5));
      await sendMessage(b, conv, "Hi Ann, lovely to meet you");
      const fresh = await getMessagesSince(a, conv, cursor);
      expect(fresh.map((m) => m.content)).toEqual(["Hi Ann, lovely to meet you"]);
      expect(fresh[0].mine).toBe(false);
      expect((await getMessagesSince(b, conv, new Date(0).toISOString())).map((m) => m.content)).toEqual(["Hello!", "Hi Ann, lovely to meet you"]);
      await expect(getMessagesSince(c, conv, cursor)).rejects.toThrow(); // not in the conversation
      await expect(getMessagesSince(a, conv, "not-a-time")).rejects.toThrow(/Invalid time/);
    }),
  );

  it(
    "stop as soon as someone blocks the other",
    inDb(async () => {
      const first = await connected();
      await blockUser(first.b, first.a);
      await expect(getMessagesSince(first.a, first.conv, new Date(0).toISOString())).rejects.toThrow();
    }),
  );

  it(
    "stop when the connection ends",
    inDb(async () => {
      const { a, conv, connectionId } = await connected();
      await endConnection(a, connectionId);
      await expect(getMessagesSince(a, conv, new Date(0).toISOString())).rejects.toThrow();
      expect((await listConversations(a)).some((x) => x.id === conv)).toBe(false);
    }),
  );

  it("poll every few seconds by default, within sensible bounds", () => {
    expect(getRealtimeConfig()).toEqual({ provider: "poll", intervalMs: 3000, countsIntervalMs: 20000 });
    process.env.BELONG_MESSAGE_POLL_SECONDS = "0";
    expect(getRealtimeConfig().intervalMs).toBe(1000);
    process.env.BELONG_MESSAGE_POLL_SECONDS = "nonsense";
    expect(getRealtimeConfig().intervalMs).toBe(3000);
    delete process.env.BELONG_MESSAGE_POLL_SECONDS;
    process.env.BELONG_COUNTS_POLL_SECONDS = "1";
    expect(getRealtimeConfig().countsIntervalMs).toBe(5000); // never hammers the server
    delete process.env.BELONG_COUNTS_POLL_SECONDS;
  });

  it(
    "keep the navigation counts current, as numbers only",
    inDb(async () => {
      const { a, b, conv } = await connected();
      const before = await navCounts(b);
      await sendMessage(a, conv, "Are you free on Saturday?");
      const after = await navCounts(b);
      expect(after.messages).toBe(before.messages + 1);
      expect(after.notifications).toBeGreaterThan(before.notifications);
      expect(Object.values(after).every((v) => typeof v === "number")).toBe(true);
      await markRead(b, conv);
      expect((await navCounts(b)).messages).toBe(before.messages);
      expect((await navCounts(a)).messages).toBe(0); // your own messages never count as unread
    }),
  );
});
