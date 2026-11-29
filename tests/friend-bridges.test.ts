import { describe, expect, it } from "vitest";
import { inDb, makeMember } from "./helpers";
import { friendClusters } from "@/lib/matching/clusters";
import { getDb, now, pair, uid } from "@/lib/db";
import { setConsent } from "@/lib/services/core";
import { listGatherings, proposeBridges, proposeFriendBridges, respondToGathering } from "@/lib/services/gatherings";
import { getMessages } from "@/lib/services/messaging";
import { runNetwork } from "@/lib/services/network";
import { blockUser } from "@/lib/services/safety";
import { createCircle, joinCircle } from "@/lib/services/circles";

describe("finding friend groups", () => {
  it("knits triangles that share a connection into one group", () => {
    const g = friendClusters([
      ["a", "b"],
      ["b", "c"],
      ["a", "c"],
      ["c", "d"],
      ["b", "d"],
    ]);
    expect(g).toEqual([["a", "b", "c", "d"]]);
  });

  it("doesn't call a chain of acquaintances a group", () => {
    expect(
      friendClusters([
        ["a", "b"],
        ["b", "c"],
        ["c", "d"],
        ["d", "e"],
      ]),
    ).toEqual([]);
  });

  it("keeps two groups apart when they only share one person", () => {
    const g = friendClusters([
      ["a", "b"],
      ["b", "c"],
      ["a", "c"],
      ["c", "d"],
      ["d", "e"],
      ["c", "e"],
    ]);
    expect(g).toEqual([
      ["a", "b", "c"],
      ["c", "d", "e"],
    ]);
  });

  it("ignores groups that are too large to be a friend group", () => {
    const people = "abcdefghij".split("");
    const edges = people.flatMap((x, i) => people.slice(i + 1).map((y) => [x, y] as [string, string]));
    expect(friendClusters(edges)).toEqual([]);
    expect(friendClusters(edges, { max: 10 })[0].length).toBe(10);
  });
});

/** Connections made directly: how they arose is tested elsewhere. */
async function befriend(...ids: string[]) {
  const db = await getDb();
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = pair(ids[i], ids[j]);
      await db.run("INSERT INTO connections (id, user_a, user_b, shared_topics, status, created_at) VALUES (?, ?, ?, '[]', 'active', ?)", [uid(), a, b, now()]);
    }
  }
}

const twoGroups = async (topicB = "hiking") => {
  const mk = (n: string, interests: string[]) => makeMember(n, { interests, postcode: "BS3", free: ["weekend_mornings"] });
  const side1 = [await mk("Ann", ["hiking", "coffee"]), await mk("Ben", ["hiking"]), await mk("Cat", ["hiking", "chess"])];
  const side2 = [await mk("Dot", [topicB]), await mk("Eve", [topicB]), await mk("Fay", [topicB, "coffee"])];
  await befriend(...side1);
  await befriend(...side2);
  return { side1, side2 };
};

describe("bridges between informal friend groups", () => {
  it(
    "offers one joint get-together, without naming either group",
    inDb(async () => {
      const { side1, side2 } = await twoGroups();
      expect(await proposeBridges()).toBe(0); // no Circles involved
      expect(await proposeFriendBridges()).toBe(1);
      expect(await proposeFriendBridges()).toBe(0); // already invited, and cooled down
      const g = (await listGatherings(side1[0]))[0];
      expect(g.bridge).toEqual({ kind: "friends", mine: "You and your friends", other: "another group of friends nearby" });
      expect((await listGatherings(side2[0]))[0].bridge).toEqual(g.bridge);
      expect(g.reason).toBe("You, some of your connections and another group of friends nearby all enjoy hiking");
      expect(g.invited).toBe(6);
      expect(g.members).toEqual([]);
      expect(g.canBecomeCircle).toBe(false);
    }),
  );

  it(
    "needs two yeses from each group, and only reveals who's coming after that",
    inDb(async () => {
      const { side1, side2 } = await twoGroups();
      await proposeFriendBridges();
      const id = (await listGatherings(side1[0]))[0].id;
      for (const u of side1) expect((await respondToGathering(u, id, true)).status).toBe("proposed");
      expect((await listGatherings(side1[0]))[0].members).toEqual([]);
      expect((await respondToGathering(side2[0], id, true)).status).toBe("proposed");
      expect((await respondToGathering(side2[1], id, true)).status).toBe("confirmed");
      const g = (await listGatherings(side2[0]))[0];
      expect(g.members.length).toBe(4);
      await expect(getMessages(side2[2], g.conversationId!)).rejects.toThrow(); // hasn't said yes
    }),
  );

  it(
    "uses a connection only when both people allow it",
    inDb(async () => {
      const { side1 } = await twoGroups();
      await setConsent(side1[0], "mutual_connections", false);
      expect(await proposeFriendBridges()).toBe(0); // Ann's connections no longer count, so her group isn't a triangle
    }),
  );

  it(
    "invites only people who opted in to group suggestions and share the interest",
    inDb(async () => {
      const mk = (n: string, interests: string[]) => makeMember(n, { interests, postcode: "BS3", free: ["weekend_mornings"] });
      const { side1, side2 } = await twoGroups();
      const extra = await mk("Gus", ["chess"]); // in Ann's group, but not into hiking
      await befriend(side1[0], extra);
      await befriend(side1[1], extra);
      await setConsent(side2[2], "group_suggestions", false);
      expect(await proposeFriendBridges()).toBe(1);
      expect(await listGatherings(extra)).toEqual([]);
      expect(await listGatherings(side2[2])).toEqual([]);
      expect((await listGatherings(side1[0]))[0].invited).toBe(5);
    }),
  );

  it(
    "skips groups whose interests are unrelated",
    inDb(async () => {
      await twoGroups("chess"); // only one person in the first group plays chess
      expect(await proposeFriendBridges()).toBe(0);
    }),
  );

  it(
    "doesn't bridge groups that are already connected",
    inDb(async () => {
      const { side1, side2 } = await twoGroups();
      await befriend(side1[0], side2[0]);
      expect(await proposeFriendBridges()).toBe(0);
    }),
  );

  it(
    "doesn't bridge groups whose members already share a Circle",
    inDb(async () => {
      const { side1, side2 } = await twoGroups();
      const c = await createCircle(side1[0], { name: "Book club", topic: "reading", capacity: 6 });
      await joinCircle(side2[0], c);
      expect(await proposeFriendBridges()).toBe(0);
    }),
  );

  it(
    "never invites two people where one has blocked the other",
    inDb(async () => {
      const { side1, side2 } = await twoGroups();
      await blockUser(side1[0], side2[0]);
      expect(await proposeFriendBridges()).toBe(1);
      expect(await listGatherings(side1[0])).toEqual([]);
      expect(await listGatherings(side2[0])).toEqual([]);
      expect((await listGatherings(side1[1]))[0].invited).toBe(4);
    }),
  );

  it(
    "runs as part of the agent network",
    inDb(async () => {
      const { side1 } = await twoGroups();
      await runNetwork();
      expect((await listGatherings(side1[0])).some((g) => g.bridge?.kind === "friends")).toBe(true);
    }),
  );
});
