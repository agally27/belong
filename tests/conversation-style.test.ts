import { describe, expect, it } from "vitest";
import { inDb, makeMember } from "./helpers";
import { computeMatch, type MatchSignal } from "@/lib/matching/engine";
import { detectConversationStyle, mockCompanionReply } from "@/lib/ai/mock";
import { setConsent } from "@/lib/services/core";
import { approveStyleProposal, dismissStyleProposal, getThread, sendToCompanion } from "@/lib/services/companion";
import { getProfile } from "@/lib/services/profile";
import { listMySignals, syncSignals } from "@/lib/services/signals";

const sig = (kind: MatchSignal["kind"], topic: string): MatchSignal => ({ kind, topic, label: topic, strength: 0.8, temporary: false, expiresAt: null });
const person = (talk: string) => [sig("interest", "hiking"), sig("interest", "chess"), sig("interest", "coffee"), sig("experience", "new-in-town"), sig("personality", `p:${talk}`)];

describe("conversation style in matching", () => {
  it("helps people who talk the same way and gently lowers opposite ends", () => {
    const same = computeMatch(person("deep-talks"), person("deep-talks"));
    const near = computeMatch(person("deep-talks"), person("mixed-conversation"));
    const apart = computeMatch(person("deep-talks"), person("light-chat"));
    expect(same.score).toBeGreaterThan(near.score);
    expect(near.score).toBeGreaterThan(apart.score);
    expect(apart.score).toBeGreaterThan(0); // a nudge, never a veto
    expect(same.reasons.some((r) => r.text === "You both enjoy deep, meaningful conversation")).toBe(true);
    expect(computeMatch(person("light-chat"), person("light-chat")).reasons.some((r) => r.text === "You both like easy, light-hearted chat")).toBe(true);
  });

  it("is switched off with the social-style strength", () => {
    const off = { factors: { style: 0 } } as never;
    expect(computeMatch(person("deep-talks"), person("light-chat"), off).score).toBe(computeMatch(person("deep-talks"), person("deep-talks"), off).score);
  });
});

describe("the companion's conversation-style suggestion", () => {
  it("only picks up an explicit description, never a guess", () => {
    expect(detectConversationStyle("Honestly I hate small talk")).toBe("deep");
    expect(detectConversationStyle("I love a proper deep conversation over coffee")).toBe("deep");
    expect(detectConversationStyle("I don't like deep conversations with people I've just met")).toBe("light");
    expect(detectConversationStyle("I like to keep things light")).toBe("light");
    expect(detectConversationStyle("I love walking by the river")).toBeNull();
    expect(detectConversationStyle("x".repeat(1500))).toBeNull();
  });

  it("is not offered once a style has been chosen", () => {
    const base = { companionName: "Sol", tone: "warm", proactivity: "balanced", memberName: "Ann", interests: [], memories: [], intentions: [], history: [], waitingSuggestions: 0, waitingIntroductions: 0, canProposeMemories: true };
    expect(mockCompanionReply({ ...base, canProposeStyle: true, message: "I really hate small talk" }).conversationStyle).toBe("deep");
    expect(mockCompanionReply({ ...base, canProposeStyle: false, message: "I really hate small talk" }).conversationStyle).toBeNull();
  });

  it(
    "changes nothing until approved, then becomes a signal only with consent",
    inDb(async () => {
      const a = await makeMember("Ann", { interests: ["coffee"], postcode: "BS3" });
      await sendToCompanion(a, "I really hate small talk, to be honest");
      const proposal = (await getThread(a)).find((m) => m.conversationStyle);
      expect(proposal?.conversationStyle).toBe("deep");
      expect((await getProfile(a))!.personality.conversation).toBeUndefined();
      expect((await listMySignals(a)).some((s) => s.topic === "p:deep-talks")).toBe(false);

      await approveStyleProposal(a, proposal!.id);
      expect((await getProfile(a))!.personality.conversation).toBe("deep");
      expect((await listMySignals(a)).some((s) => s.topic === "p:deep-talks")).toBe(true);
      expect((await getThread(a)).some((m) => m.conversationStyle)).toBe(false);
      await expect(approveStyleProposal(a, proposal!.id)).rejects.toThrow(/no longer available/);

      await setConsent(a, "share_personality", false);
      await syncSignals(a);
      expect((await listMySignals(a)).some((s) => s.topic === "p:deep-talks")).toBe(false);

      // Once chosen, the companion doesn't suggest it again.
      await sendToCompanion(a, "I like to keep things light");
      expect((await getThread(a)).some((m) => m.conversationStyle)).toBe(false);
    }),
  );

  it(
    "can be declined, and only by the member it belongs to",
    inDb(async () => {
      const a = await makeMember("Ann", { interests: ["coffee"], postcode: "BS3" });
      const b = await makeMember("Bea", { interests: ["coffee"], postcode: "BS3" });
      await sendToCompanion(a, "I like to keep things light");
      const proposal = (await getThread(a)).find((m) => m.conversationStyle)!;
      expect(proposal.conversationStyle).toBe("light");
      await expect(approveStyleProposal(b, proposal.id)).rejects.toThrow(/no longer available/);
      await expect(dismissStyleProposal(b, proposal.id)).rejects.toThrow(/no longer available/);
      expect((await getProfile(b))!.personality.conversation).toBeUndefined();
      await dismissStyleProposal(a, proposal.id);
      expect((await getThread(a)).some((m) => m.conversationStyle)).toBe(false);
      expect((await getProfile(a))!.personality.conversation).toBeUndefined();
    }),
  );
});
