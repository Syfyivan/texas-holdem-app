import { describe, expect, it } from "vitest";
import { HoldemTable, PokerRuleError } from "./index.js";

describe("HoldemTable", () => {
  it("starts a heads-up hand after two players are ready", () => {
    const table = new HoldemTable("TEST", { startingChips: 1_000, smallBlind: 10, bigBlind: 20 });
    table.addPlayer("p1", "Ada");
    table.addPlayer("p2", "Linus");

    table.setReady("p1", true);
    table.setReady("p2", true);

    const snapshot = table.snapshotFor("p1");
    expect(snapshot.phase).toBe("preflop");
    expect(snapshot.pot).toBe(30);
    expect(snapshot.players.every((player) => player.cardCount === 2)).toBe(true);
    expect(snapshot.actionRequest?.legalActions).toContain("call");
  });

  it("awards the pot when every other player folds", () => {
    const table = new HoldemTable("TEST", { startingChips: 1_000, smallBlind: 10, bigBlind: 20 });
    table.addPlayer("p1", "Ada");
    table.addPlayer("p2", "Linus");
    table.setReady("p1", true);
    table.setReady("p2", true);

    table.applyAction("p1", { type: "fold" });

    const snapshot = table.snapshotFor("p2");
    expect(snapshot.phase).toBe("showdown");
    expect(snapshot.winners).toEqual([
      {
        playerId: "p2",
        name: "Linus",
        amount: 30,
        handDescription: "Everyone else folded",
      },
    ]);
  });

  it("advances to the flop after the preflop betting round closes", () => {
    const table = new HoldemTable("TEST", { startingChips: 1_000, smallBlind: 10, bigBlind: 20 });
    table.addPlayer("p1", "Ada");
    table.addPlayer("p2", "Linus");
    table.setReady("p1", true);
    table.setReady("p2", true);

    table.applyAction("p1", { type: "call" });
    table.applyAction("p2", { type: "check" });

    const snapshot = table.snapshotFor("p1");
    expect(snapshot.phase).toBe("flop");
    expect(snapshot.communityCards).toHaveLength(3);
    expect(snapshot.pot).toBe(40);
  });

  it("rejects out-of-turn actions", () => {
    const table = new HoldemTable("TEST", { startingChips: 1_000, smallBlind: 10, bigBlind: 20 });
    table.addPlayer("p1", "Ada");
    table.addPlayer("p2", "Linus");
    table.setReady("p1", true);
    table.setReady("p2", true);

    expect(() => table.applyAction("p2", { type: "check" })).toThrow(PokerRuleError);
  });
});

