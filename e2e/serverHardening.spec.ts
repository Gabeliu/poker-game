import { test, expect } from "./fixtures";
import { io, type Socket } from "socket.io-client";

type Answer = { ok: boolean; error?: string };
const URL = "http://localhost:3000";

function connect(): Promise<Socket> {
  const socket = io(URL, { transports: ["websocket"], forceNew: true });
  return new Promise((resolve) => socket.on("connect", () => resolve(socket)));
}

test.describe("the server stands up to a misbehaving client", () => {
  test("malformed messages are dropped, floods are slowed, and the server keeps serving", async () => {
    const bad = await connect();
    // No answer callback, a null payload, a bare string: none of these come
    // from the real client. Each used to be able to throw out of a handler.
    bad.emit("room:create", null);
    bad.emit("room:join", { roomId: "NOPE", displayName: "x" });
    bad.emit("chat:send", "hello", () => {});

    // A flood is answered with "slow down" rather than served.
    const answers = await Promise.all(
      Array.from({ length: 70 }, () => new Promise<Answer>((resolve) => bad.emit("room:characters", { roomId: "NOPE" }, resolve)))
    );
    expect(answers.some((a) => !a.ok && /slow down/i.test(a.error ?? ""))).toBe(true);
    bad.close();

    // Someone else still gets answers.
    const good = await connect();
    const answer = await new Promise<Answer>((resolve) => good.emit("room:characters", { roomId: "NOPE" }, resolve));
    expect(answer.ok).toBe(false);
    expect(answer.error ?? "").not.toMatch(/slow down/i);
    good.close();
  });
});
