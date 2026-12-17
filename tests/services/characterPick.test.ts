import { describe, expect, it } from "vitest";
import { buildClientView, createRoom, joinRoom, RoomServiceError, setPlayerCharacter, takeSeat, takenCharacters } from "@/server/services/roomService";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import { startHand, submitAction } from "@/server/engine/handEngine";
import { Deck } from "@/server/engine/deck";
import { CHARACTERS } from "@/lib/characters";

function seatedPair() {
  const { room, playerId: hostId } = createRoom("Host", {});
  const { playerId: guestId } = joinRoom(room.id, "Guest");
  takeSeat(room, guestId, 1);
  for (const id of [hostId, guestId]) {
    requestBuyIn(room, id, 1000, "initial");
    resolveBuyInRequest(room, room.buyInRequests.find((r) => r.playerId === id)!.id, true);
  }
  return { room, hostId, guestId };
}

describe("picking a Regular is cosmetic and private until it applies", () => {
  it("between hands the pick applies at once, and can be cleared", () => {
    const { room, guestId } = seatedPair();
    setPlayerCharacter(room, guestId, "shark");
    expect(room.players.find((p) => p.id === guestId)!.character).toBe("shark");
    setPlayerCharacter(room, guestId, null);
    expect(room.players.find((p) => p.id === guestId)!.character).toBeNull();
  });

  it("rejects unknown and unfinished Regulars without changing anything", () => {
    const { room, guestId } = seatedPair();
    setPlayerCharacter(room, guestId, "ace");
    for (const bad of ["nobody", "ACE", 7, { id: "ace" }]) {
      expect(() => setPlayerCharacter(room, guestId, bad)).toThrow(RoomServiceError);
    }
    // Every Regular is finished now; one still in the studio is refused too.
    const gremlin = CHARACTERS.find((c) => c.id === "gremlin")!;
    gremlin.ready = false;
    try {
      expect(() => setPlayerCharacter(room, guestId, "gremlin")).toThrow(RoomServiceError);
    } finally {
      gremlin.ready = true;
    }
    expect(room.players.find((p) => p.id === guestId)!.character).toBe("ace");
  });

  it("mid-hand, a dealt-in player keeps their look until the next deal", () => {
    const { room, hostId, guestId } = seatedPair();
    setPlayerCharacter(room, guestId, "ace");
    const deck = new Deck();
    startHand(room, deck);
    setPlayerCharacter(room, guestId, "shark");
    const guest = () => room.players.find((p) => p.id === guestId)!;
    expect(guest().character).toBe("ace");
    expect(guest().pendingCharacter).toBe("shark");

    // Only the picker sees the pending pick; everyone else still sees Ace.
    const own = buildClientView(room, guestId).players.find((p) => p.id === guestId)!;
    const theirs = buildClientView(room, hostId).players.find((p) => p.id === guestId)!;
    const spectator = buildClientView(room, null).players.find((p) => p.id === guestId)!;
    expect(own.pendingCharacter).toBe("shark");
    expect(theirs).not.toHaveProperty("pendingCharacter");
    expect(spectator).not.toHaveProperty("pendingCharacter");
    expect(theirs.character).toBe("ace");

    // Finish the hand, then deal the next: the pick takes over.
    const actor = room.hand.activePlayerId!;
    submitAction(room, deck, actor, { action: "fold" });
    expect(room.status).not.toBe("in-hand");
    startHand(room, new Deck());
    expect(guest().character).toBe("shark");
    expect(guest().pendingCharacter).toBeUndefined();
  });

  it("picking your current look back mid-hand cancels the pending change", () => {
    const { room, guestId } = seatedPair();
    setPlayerCharacter(room, guestId, "ace");
    startHand(room, new Deck());
    setPlayerCharacter(room, guestId, "shark");
    setPlayerCharacter(room, guestId, "ace");
    expect(room.players.find((p) => p.id === guestId)!.pendingCharacter).toBeUndefined();
  });

  it("the hand plays out the same whatever Regulars are picked", () => {
    const play = (looks: [string | null, string | null]) => {
      const { room, hostId, guestId } = seatedPair();
      setPlayerCharacter(room, hostId, looks[0]);
      setPlayerCharacter(room, guestId, looks[1]);
      startHand(room, new Deck());
      return { status: room.status, pot: room.hand.pot, active: room.hand.activePlayerId === hostId ? "host" : "guest" };
    };
    expect(play(["ace", "shark"])).toEqual(play([null, null]));
  });
});

describe("one Regular per player at a table", () => {
  it("a Regular someone else has is refused, and theirs is left alone", () => {
    const { room, hostId, guestId } = seatedPair();
    setPlayerCharacter(room, hostId, "ace");
    expect(() => setPlayerCharacter(room, guestId, "ace")).toThrow(/Ace is already playing at this table/);
    expect(room.players.find((p) => p.id === guestId)!.character).toBeNull();
    expect(room.players.find((p) => p.id === hostId)!.character).toBe("ace");
    // Your own is always yours to pick again.
    setPlayerCharacter(room, hostId, "ace");
    // Once let go of, it's free.
    setPlayerCharacter(room, hostId, "shark");
    setPlayerCharacter(room, guestId, "ace");
    expect(room.players.find((p) => p.id === guestId)!.character).toBe("ace");
    expect(takenCharacters(room).sort()).toEqual(["ace", "shark"]);
  });

  it("mid-hand, both the look being worn and the pick waiting for the next deal are spoken for", () => {
    const { room, hostId, guestId } = seatedPair();
    setPlayerCharacter(room, guestId, "ace");
    startHand(room, new Deck());
    setPlayerCharacter(room, guestId, "shark");
    expect(takenCharacters(room).sort()).toEqual(["ace", "shark"]);
    expect(() => setPlayerCharacter(room, hostId, "ace")).toThrow(RoomServiceError);
    expect(() => setPlayerCharacter(room, hostId, "shark")).toThrow(RoomServiceError);
    setPlayerCharacter(room, hostId, "zip");
    // The next deal hands Ace back: the guest is Shark now.
    submitAction(room, new Deck(), room.hand.activePlayerId!, { action: "fold" });
    startHand(room, new Deck());
    expect(takenCharacters(room).sort()).toEqual(["shark", "zip"]);
  });

  it("someone leaving the table frees their Regular", () => {
    const { room, hostId } = seatedPair();
    const { playerId: thirdId } = joinRoom(room.id, "Third");
    setPlayerCharacter(room, thirdId, "riot");
    expect(() => setPlayerCharacter(room, hostId, "riot")).toThrow(RoomServiceError);
    room.players = room.players.filter((p) => p.id !== thirdId);
    setPlayerCharacter(room, hostId, "riot");
    expect(room.players.find((p) => p.id === hostId)!.character).toBe("riot");
  });
});
