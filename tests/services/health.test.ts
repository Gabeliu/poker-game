import { afterEach, describe, expect, it } from "vitest";
import { healthReply } from "@/server/health";
import { addBot } from "@/server/ai/botService";
import { createRoom, joinRoom } from "@/server/services/roomService";
import { roomStore } from "@/server/services/roomStore";

describe("the health page", () => {
  const opened: string[] = [];
  const open = (name: string) => {
    const made = createRoom(name, {});
    opened.push(made.room.id);
    return made.room;
  };
  afterEach(() => opened.splice(0).forEach((id) => roomStore.delete(id)));

  it("says ok, and nothing else, to a host's checks", () => {
    expect(healthReply("/healthz")).toBe("ok");
    expect(healthReply("/")).toBeNull();
    expect(healthReply("/healthz?x")).toBeNull();
    expect(healthReply(undefined)).toBeNull();
  });

  it("counts tables with someone at them, and people, not AI players", () => {
    expect(healthReply("/healthz?tables")).toBe("ok\ntables: 0\npeople: 0\n");
    const one = open("Ana");
    joinRoom(one.id, "Ben");
    addBot(one, { difficulty: "easy" });
    const left = open("Cal");
    left.players[0].connectionStatus = "disconnected";
    expect(healthReply("/healthz?tables")).toBe("ok\ntables: 1\npeople: 2\n");
  });
});
