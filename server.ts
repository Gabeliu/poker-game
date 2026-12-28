import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import next from "next";
import { Server } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "./src/lib/events";
import { movedPage } from "./src/lib/moving";
import { registerRoomHandlers } from "./src/server/socket/handlers";
import { roomStore } from "./src/server/services/roomStore";
import { forgetRoom } from "./src/server/services/playLog";
import { forgetBots } from "./src/server/socket/botDriver";
import { answeredData } from "./src/server/academy/data";
import { forgetAcademy } from "./src/server/academy/table";
import { HEALTH_PATH, healthReply } from "./src/server/health";
import { OWNER_API_PATH, handleOwnerApi } from "./src/server/ownerApi";

// Rooms live only in memory; drop ones nobody has been connected to for a
// long while so abandoned tables don't accumulate until the next restart.
const IDLE_ROOM_TTL_MS = 6 * 60 * 60 * 1000;
const REAP_INTERVAL_MS = 10 * 60 * 1000;

// Some free hosts put a service to sleep after a quiet spell (Render: 15
// minutes without traffic) and wipe its memory when they do — which closes
// every table. A game with everyone's phone locked for a break looks exactly
// like "quiet". So while any table is open, the server requests its own
// public URL often enough to count as traffic. With no tables left it stops,
// and the host is free to sleep it. Render provides RENDER_EXTERNAL_URL by
// itself; anywhere else that sleeps, set KEEP_AWAKE_URL to the site's address.
// KEEP_AWAKE=always does it with no tables open too, so nobody ever waits for
// it to wake up. Only for the one service: Render's free hours (750 a month
// for a whole workspace) last just one of them all month.
const KEEP_AWAKE_URL = (process.env.KEEP_AWAKE_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/+$/, "");
const KEEP_AWAKE_ALWAYS = process.env.KEEP_AWAKE === "always";
const KEEP_AWAKE_INTERVAL_MS = 5 * 60 * 1000;
/** The address from before the game had its name, and where it is now. */
const MOVED: Record<string, string> = { "https://felt-poker-qxjk.onrender.com": "https://noirante.onrender.com" };
/** Where the game used to be (or with MOVED_TO set), everyone's sent on to
 * where it is now: the same page, so old invite links still work. Nothing
 * else runs there. */
const MOVED_TO = (process.env.MOVED_TO || MOVED[process.env.RENDER_EXTERNAL_URL ?? ""] || "").replace(/\/+$/, "");

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT) || 3000;
// Bind all interfaces by default — required on most hosting platforms
// (Render, Railway, Fly, etc.), which route external traffic to 0.0.0.0.
// IMPORTANT: do NOT read process.env.HOSTNAME here. Linux containers
// (Render included) auto-populate HOSTNAME with the container's own
// internal name (e.g. "srv-xxxx-hibernate-yyyy") — it has nothing to do
// with which network interface to bind to, and binding to it makes the
// server unreachable from the platform's proxy (502 Bad Gateway). Use a
// distinct BIND_HOST var if you ever need to override the bind address.
const hostname = process.env.BIND_HOST || "0.0.0.0";

function answeredHealth(req: IncomingMessage, res: ServerResponse): boolean {
  const reply = healthReply(req.url);
  if (reply === null) return false;
  res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(reply);
  return true;
}

function sendOn(req: IncomingMessage, res: ServerResponse): void {
  const path = req.url?.startsWith("/") ? req.url : "/";
  if (path.startsWith("/socket.io")) {
    // A tab left open on the old page: no table to go back to here.
    res.writeHead(410, { "cache-control": "no-store" }).end();
  } else if (req.method === "GET" && req.headers.accept?.includes("text/html")) {
    // A page, not a plain redirect: it takes what they've done along.
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(movedPage(MOVED_TO, path));
  } else {
    // Not "forever" (308), which browsers would remember after a move back.
    res.writeHead(307, { location: `${MOVED_TO}${path}`, "cache-control": "no-store" }).end();
  }
}

if (MOVED_TO) {
  createServer((req, res) => {
    if (!answeredHealth(req, res)) sendOn(req, res);
  }).listen(port, hostname, () => console.log(`> Sending everyone on to ${MOVED_TO}`));
} else {
  void start();
}

async function start(): Promise<void> {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const httpServer = createServer((req, res) => {
    if (answeredHealth(req, res) || answeredData(req, res)) return;
    if (req.url?.split("?")[0] === OWNER_API_PATH) {
      void handleOwnerApi(req, res);
      return;
    }
    handle(req, res);
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(httpServer, {
    path: "/socket.io",
    cors: { origin: "*" },
  });

  io.on("connection", (socket) => {
    registerRoomHandlers(io, socket);
  });

  setInterval(() => roomStore.reapIdleRooms(IDLE_ROOM_TTL_MS).forEach((roomId) => {
    forgetRoom(roomId);
    forgetBots(roomId);
    forgetAcademy(roomId);
  }), REAP_INTERVAL_MS).unref();

  if (KEEP_AWAKE_URL) {
    setInterval(() => {
      if (roomStore.size() === 0 && !KEEP_AWAKE_ALWAYS) return;
      fetch(`${KEEP_AWAKE_URL}${HEALTH_PATH}`).catch(() => {
        // A failed ping just means this round didn't count; the next one will.
      });
    }, KEEP_AWAKE_INTERVAL_MS).unref();
  }

  httpServer.listen(port, hostname, () => {
    console.log(`> Poker table ready on http://${hostname}:${port}`);
  });
}
