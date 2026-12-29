import type { Server, Socket } from "socket.io";
import type { ClientToServerEvents, InterServerEvents, ServerToClientEvents, SocketData } from "@/lib/events";
import { roomStore } from "@/server/services/roomStore";
import {
  RoomServiceError,
  assertHost,
  buildClientView,
  createRoom,
  getRoomOrThrow,
  joinRoom,
  takeSeat,
  takenCharacters,
  transferOwnership,
  updateSettings,
} from "@/server/services/roomService";
import type { Player, RoomState } from "@/lib/types";
import type { Entitlement } from "@/lib/entitlements";
import type { VipKind } from "@/lib/vip";
import { requestBuyIn, resolveBuyInRequest } from "@/server/services/buyInService";
import {
  removeSeatClaim,
  requestSeatClaim,
  sanitizeRejectionReason,
  takeSeatClaim,
} from "@/server/services/seatClaimService";
import { generatePlayerToken } from "@/server/utils/ids";
import { postChatMessage, postSystemMessage } from "@/server/services/chatService";
import { chooseRunIt, HandEngineError, startHand, submitAction } from "@/server/engine/handEngine";
import { broadcastRoomState, broadcastThrow, scheduleHandFlowTimer, scheduleTurnTimer, syncSeats } from "./broadcast";
import { announceRemoval, evictPlayerSockets } from "./removal";
import { answerSeatAsk, cancelMove, keepPlayer, moveSeat, seeOff } from "@/server/services/seatService";
import { makeCall, rabbitHunt, showCards, throwAt } from "@/server/services/clubService";
import { advise, startAssist, stopAssist } from "@/server/services/assistant";
import { onThrown } from "./regularsTalk";
import { assertOpenTable, assertRegularFree, createBackRoom } from "@/server/services/backRoom";
import type { TicketError } from "@/lib/backRoomTicket";
import { TicketRefused, handInTicket, printTicket } from "@/server/services/backRoomSaves";
import { logArrived, logLeft, logVisit } from "@/server/services/playLog";
import { clientIp, readConnection } from "@/server/connection";
import { grantVip, provenVip } from "@/server/vipPass";
import { unlocksFor } from "@/server/entitlements";
import { addBot, pickRegular, removeBot } from "@/server/ai/botService";
import { acted, carryOn, changeAcademy, createAcademy, academyOf, goBack, hinted, nextHand, noted, summary, assertStudent } from "@/server/academy/table";
import { cleanNote, loadProfile, shownProfile } from "@/server/academy/record";
import { dataPass } from "@/server/academy/data";
import { startBotDriver } from "./botDriver";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

function errorMessage(err: unknown): string {
  if (err instanceof RoomServiceError || err instanceof HandEngineError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

function ticketError(err: unknown): TicketError {
  if (err instanceof TicketRefused) return err.code;
  // Kept somewhere that's down (Upstash): theirs stays on their device.
  console.warn("[coat check]", err instanceof Error ? err.message : err);
  return "down";
}

export function registerRoomHandlers(io: AppServer, socket: AppSocket): void {
  // AI players' turns are played from the table's broadcasts (once per server).
  startBotDriver();

  // Every event our client sends is (payload object, answer callback).
  // Anything else didn't come from it, and is dropped before a handler runs:
  // each handler answers its own errors through the callback, so without
  // one, a bad message would throw straight out of the handler — and an
  // uncaught throw ends the server, with every table on it.
  socket.use((packet, next) => {
    const [event, payload, ack] = packet;
    if (packet.length !== 3 || typeof ack !== "function" || typeof payload !== "object" || payload === null) return;
    if (!withinRateLimit(socket.id, String(event))) {
      // Throwing faster than anyone can see isn't an error, it just stops there.
      if (event === "club:throw") return void ack({ ok: true });
      ack({ ok: false, error: event === "chat:send" ? "You're sending messages too fast." : "Too many requests. Slow down a little." });
      return;
    }
    next();
  });

  socket.on("room:create", async (payload, ack) => {
    try {
      const vip = grantVip(payload.displayName, payload.vipPass, clientIp(socket.handshake.headers, socket.handshake.address));
      const unlocks = await unlocksFor({ vip: provenVip(vip) });
      if (!socket.connected) return; // gone while we looked that up
      const study = payload.academy !== undefined, solo = payload.run !== undefined || study;
      const record = study ? await academyRecord(vip, unlocks) : null;
      if (!socket.connected) return;
      const { room, playerId, playerToken } = study
        ? createAcademy(payload.displayName, payload.academy, payload.character, unlocks, record)
        : solo
          ? createBackRoom(payload.displayName, payload.run, payload.character, unlocks)
          : createRoom(payload.displayName, payload.settings ?? {});
      const created = room.players.find((p) => p.id === playerId);
      if (created) markSpecial(created, vip, unlocks);
      if (!solo) applyJoinCharacter(room, playerId, payload.character);
      detachFromRoom(io, socket, "left the table");
      socket.join(room.id);
      socket.data.roomId = room.id;
      socket.data.playerId = playerId;
      socket.data.playerToken = playerToken;
      linkPlayer(socket, room, playerId);
      socket.emit("room:state", buildClientView(room, playerId));
      ack({ ok: true, roomId: room.id, playerId, playerToken });
      logVisit(room, playerId, true);
      // Its AI players are here already: have them noticed, and say hello.
      if (solo) void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err), code: err instanceof RoomServiceError && (err.code === "vip-pass" || err.code === "academy-locked") ? err.code : undefined });
    }
  });

  socket.on("room:join", async (payload, ack) => {
    try {
      const vip = grantVip(payload.displayName, payload.vipPass, clientIp(socket.handshake.headers, socket.handshake.address));
      const unlocks = await unlocksFor({ vip: provenVip(vip) });
      if (!socket.connected) return; // gone while we looked that up
      const { room, playerId, playerToken, reconnected } = joinRoom(
        payload.roomId,
        payload.displayName,
        payload.playerToken
      );
      const joined = room.players.find((p) => p.id === playerId);
      if (joined) markSpecial(joined, vip, unlocks);
      // (Back in a Back Room game, they stay who they were in it.)
      if (!room.run) applyJoinCharacter(room, playerId, payload.character);
      // One connection is only ever at one table. Without this, a player who
      // went back to the home page and into another room stayed subscribed
      // to the first one, and its broadcasts kept overwriting their screen.
      if (roomStore.getSocketLocation(socket.id)?.roomId !== room.id) {
        detachFromRoom(io, socket, "left the table");
      }
      // In as a player now (by token, or under another name) — a seat
      // request this connection still had waiting no longer means anything.
      dropClaimForSocket(io, socket);
      socket.join(room.id);
      socket.data.roomId = room.id;
      socket.data.playerId = playerId;
      socket.data.playerToken = playerToken;
      linkPlayer(socket, room, playerId);
      ack({ ok: true, playerId, playerToken });
      const joiner = room.players.find((p) => p.id === playerId);
      const displayName = joiner?.displayName ?? "A player";
      // Told to everyone else — the player themselves can see they're in.
      if (reconnected) {
        socket.to(room.id).emit("toast", { message: `${displayName} reconnected.` });
      } else {
        // G-Money and Cindy make their own entrance across the table; a toast
        // on top of it would only cover it (on a phone, most of it).
        if (!joiner?.vip) socket.to(room.id).emit("toast", { message: `${displayName} joined the table.` });
        postSystemMessage(room, `${displayName} joined the table`);
        logVisit(room, playerId, false);
      }
      void broadcastRoomState(io, room.id);
    } catch (err) {
      const code = err instanceof RoomServiceError && (err.code === "name-taken" || err.code === "vip-pass") ? err.code : undefined;
      ack({ ok: false, error: errorMessage(err), code });
    }
  });

  socket.on("vip:check", async (payload, ack) => {
    try {
      const vip = grantVip(payload.displayName, payload.vipPass, clientIp(socket.handshake.headers, socket.handshake.address));
      const proven = provenVip(vip);
      ack({
        ok: true,
        unlocks: await unlocksFor({ vip: proven }),
        ...(vip === "gmoney" && !proven && { note: "No G-Money passcode is set on this server (OWNER_KEY), so Tycoon, the assistant, the Back Room and GTO Academy stay locked." }),
      });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("backRoom:keep", async (payload, ack) => {
    try {
      ack({ ok: true, ticket: await printTicket(payload?.progress, clientIp(socket.handshake.headers, socket.handshake.address)) });
    } catch (err) {
      ack({ ok: false, error: ticketError(err) });
    }
  });

  socket.on("backRoom:ticket", async (payload, ack) => {
    try {
      const from = clientIp(socket.handshake.headers, socket.handshake.address);
      ack({ ok: true, ...(await handInTicket(payload?.ticket, payload?.progress, from, payload?.mine === true)) });
    } catch (err) {
      ack({ ok: false, error: ticketError(err) });
    }
  });

  socket.on("seatClaim:request", (payload, ack) => {
    try {
      const room = getRoomOrThrow(String(payload.roomId ?? "").toUpperCase());
      assertOpenTable(room);
      if (roomStore.getSocketLocation(socket.id)?.roomId === room.id) {
        throw new RoomServiceError("You're already at this table.");
      }
      // The host says yes to a name; G-Money's and Cindy's (and what comes
      // with them) take the passcode here too, like at the door.
      grantVip(payload.displayName, payload.vipPass, clientIp(socket.handshake.headers, socket.handshake.address));
      dropClaimForSocket(io, socket); // one request at a time per connection
      const claim = requestSeatClaim(room, payload.displayName);
      roomStore.linkClaim(claim.id, socket.id, room.id);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("seatClaim:cancel", (_payload, ack) => {
    dropClaimForSocket(io, socket);
    ack({ ok: true });
  });

  socket.on("seatClaim:resolve", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const resolverId = requirePlayerId(socket);
      const claim = takeSeatClaim(room, payload.claimId, resolverId);
      const askerSocketId = roomStore.unlinkClaim(claim.id);
      const asker = askerSocketId ? io.sockets.sockets.get(askerSocketId) : undefined;
      const player = room.players.find((p) => p.id === claim.playerId);

      if (payload.approve && asker && player) {
        // The seat changes hands: a fresh token for the new browser, and
        // every old one retired so the previous browser can't come back in
        // alongside it. The seat itself — chips, cards, position, hostship —
        // is untouched; only who is holding it changes.
        const playerToken = generatePlayerToken();
        roomStore.revokeTokensForPlayer(room.id, player.id);
        roomStore.registerToken(room.id, playerToken, player.id);
        evictPlayerSockets(io, room.id, player.id, "Your seat was moved to another browser or device, with the host's approval.");
        player.connectionStatus = "disconnected"; // until the new browser's join lands, a moment from now
        postSystemMessage(room, `${player.displayName} moved to another device`);
        asker.emit("seatClaim:approved", { roomId: room.id, playerToken });
      } else if (!payload.approve) {
        asker?.emit("seatClaim:rejected", { roomId: room.id, reason: sanitizeRejectionReason(payload.reason) });
      }

      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("room:leave", (_payload, ack) => {
    // Leaving keeps the seat and chips (the stored token brings the player
    // straight back), but the table has to know they're gone: otherwise they
    // stay "connected", get dealt in, and stall every hand until they time out.
    detachFromRoom(io, socket, "left the table");
    ack({ ok: true });
  });

  socket.on("buyin:request", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertOpenTable(room);
      requestBuyIn(room, playerId, payload.amount, payload.type);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("buyin:resolve", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      const request = room.buyInRequests.find((r) => r.id === payload.requestId);
      resolveBuyInRequest(room, payload.requestId, payload.approve);
      if (request) {
        postSystemMessage(
          room,
          payload.approve
            ? `${request.playerDisplayName}'s ${request.amount.toLocaleString()} chip buy-in was approved`
            : `${request.playerDisplayName}'s ${request.amount.toLocaleString()} chip buy-in was rejected`
        );
      }
      // The chat line is easy to miss, so the player who asked also gets a
      // message on screen, on top of whatever they're looking at — including
      // *when* approved chips can be played, since a hand that's already
      // running never has a stack changed underneath it.
      if (request) {
        const amount = request.amount.toLocaleString();
        const toast: { message: string; variant: "success" | "error" } = !payload.approve
          ? { message: `The host declined your ${amount} chip buy-in.`, variant: "error" }
          : request.deferredToNextHand
            ? { message: `Buy-in approved — your ${amount} chips are added at the start of the next hand.`, variant: "success" }
            : { message: `Buy-in approved — ${amount} chips added to your stack.`, variant: "success" };
        for (const socketId of roomStore.socketsForPlayer(room.id, request.playerId)) {
          io.to(socketId).emit("toast", toast);
        }
      }
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:updateSettings", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      assertOpenTable(room);
      updateSettings(room, payload.settings);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:startHand", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      // (The Academy deals its own: academy:next.)
      if (room.academy) assertOpenTable(room);
      // Must be checked before touching the timer or deck: a duplicate/stray
      // start request mid-reveal would otherwise cancel the pending reveal
      // timer and swap the deck out from under the runout, then throw —
      // leaving the hand stuck forever with nothing left to advance it.
      if (room.status === "in-hand") {
        throw new RoomServiceError("A hand is already in progress.");
      }
      roomStore.clearRevealTimer(room.id);
      const seats = room.players.map((p) => p.seat).join();
      syncSeats(io, room.id, true);
      const deck = roomStore.replaceDeck(room.id);
      try {
        startHand(room, deck, { paced: true });
      } catch (err) {
        // Nobody left to deal to, say: the table still has to see who moved.
        if (room.players.map((p) => p.seat).join() !== seats) void broadcastRoomState(io, room.id);
        throw err;
      }
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
      scheduleTurnTimer(io, room.id);
      scheduleHandFlowTimer(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:removePlayer", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      assertOpenTable(room);
      const leaver = room.players.find((p) => p.id === payload.playerId);
      const claims = (room.seatClaims ?? []).filter((c) => c.playerId === payload.playerId);
      const how = seeOff(room, payload.playerId);
      if (how === "removed" && leaver) announceRemoval(io, room.id, leaver, claims);
      ack({ ok: true, leaving: how === "leaving" });
      void broadcastRoomState(io, room.id);
      scheduleTurnTimer(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:keepPlayer", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      assertHost(room, requirePlayerId(socket));
      assertOpenTable(room);
      keepPlayer(room, payload.playerId);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:moveSeat", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      assertOpenTable(room);
      if (payload.seat === null) {
        cancelMove(room, payload.playerId);
        ack({ ok: true, how: "cancelled" });
      } else {
        ack({ ok: true, how: moveSeat(room, playerId, payload.playerId, payload.seat) });
      }
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("seat:answer", (payload, ack) => {
    const roomId = payload.roomId;
    try {
      const room = getRoomOrThrow(roomId);
      const playerId = requirePlayerId(socket);
      assertOpenTable(room);
      const player = room.players.find((p) => p.id === playerId);
      const asked = player?.seatAsk !== undefined;
      const how = answerSeatAsk(room, playerId, payload.accept === true);
      ack({ ok: true, how });
      // A yes shows itself (in the chat, and on the table); a no wouldn't.
      if (how === "declined" && asked) {
        for (const socketId of roomStore.socketsForPlayer(room.id, room.hostPlayerId)) {
          io.to(socketId).emit("toast", { message: `${player?.displayName} would rather stay put.` });
        }
      }
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
      void broadcastRoomState(io, roomId);
    }
  });

  socket.on("host:transferOwnership", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertHost(room, playerId);
      assertOpenTable(room);
      transferOwnership(room, payload.playerId);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:addBot", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      assertHost(room, requirePlayerId(socket));
      assertOpenTable(room);
      const bot = addBot(room, { seat: payload.seat, difficulty: payload.difficulty, character: payload.character });
      ack({ ok: true, playerId: bot.id });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("host:removeBot", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      assertHost(room, requirePlayerId(socket));
      assertOpenTable(room);
      const how = removeBot(room, payload.playerId);
      ack({ ok: true, leaving: how === "leaving" });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("seat:take", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      assertOpenTable(room);
      const how = takeSeat(room, playerId, payload.seat);
      const player = room.players.find((p) => p.id === playerId);
      if (player && how === "seated") postSystemMessage(room, `${player.displayName} took a seat`);
      if (player && how === "moved") {
        const said = `${player.displayName} changed seats`;
        // Trying out a few seats is one line in the chat, not one each.
        if (room.chatMessages.at(-1)?.text !== said) postSystemMessage(room, said);
      }
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("player:sitOut", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      const player = room.players.find((p) => p.id === playerId);
      if (!player) throw new RoomServiceError("Player not found in this room.");
      if (room.academy) assertOpenTable(room);
      player.sittingOut = payload.sittingOut === true;
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("player:setCharacter", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      // Cosmetic and cheap, but each change is a room-wide broadcast, so a
      // held-down arrow key or a script can't turn it into a flood.
      const now = Date.now();
      if (now - (lastCharacterChange.get(socket.id) ?? 0) < CHARACTER_CHANGE_GAP_MS) {
        throw new RoomServiceError("Slow down a little.");
      }
      lastCharacterChange.set(socket.id, now);
      assertRegularFree(room, playerId, payload.character ?? null);
      // A Regular an AI player has is the person's: it moves over (pickRegular).
      pickRegular(room, playerId, payload.character ?? null);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  // Which Regulars are spoken for at a table, so the picker that comes
  // before joining it can offer only the free ones. Anyone with the room
  // code may ask (they could join and see as much); it names no one.
  socket.on("room:characters", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      ack({ ok: true, taken: takenCharacters(room) });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("action:submit", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      const deck = roomStore.getOrCreateDeck(room.id);
      const result = submitAction(room, deck, playerId, payload.action, { paced: true });
      if (!result.ok) {
        ack({ ok: false, error: result.error ?? "Invalid action." });
        return;
      }
      ack({ ok: true });
      acted(room);
      void broadcastRoomState(io, room.id);
      scheduleTurnTimer(io, room.id);
      scheduleHandFlowTimer(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("runIt:choose", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      const result = chooseRunIt(room, playerId, payload.choice);
      if (!result.ok) {
        ack({ ok: false, error: result.error ?? "Can't choose right now." });
        return;
      }
      ack({ ok: true });
      if (result.resolved) {
        postSystemMessage(room, room.hand.runout?.runs === 2 ? "Running it twice." : "Running it once.");
      }
      void broadcastRoomState(io, room.id);
      // Re-derives its own target from live state — an early "once" cancels
      // the decision timer and installs the first reveal timer automatically.
      scheduleHandFlowTimer(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("room:resync", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const loc = roomStore.getSocketLocation(socket.id);

      // Fast path: this socket is still correctly linked — the common case,
      // since most visibility/focus/online events fire without the
      // transport actually having dropped. Just the latest snapshot, no
      // broadcast, no toast.
      if (loc && loc.roomId === room.id && room.players.some((p) => p.id === loc.playerId)) {
        ack({ ok: true, view: buildClientView(room, loc.playerId) });
        return;
      }

      // Slow path: the transport genuinely dropped and reconnected as a new
      // Socket.IO connection, so this socket has fresh, empty socket.data.
      // Re-link exactly like room:join does, but skip its display-name
      // validation and its always-broadcast/always-toast side effects —
      // those would spam every player each time someone's phone screen
      // locks, when nothing actually needs telling.
      if (!payload.playerToken) {
        ack({ ok: false, error: "Not linked to a player in this room." });
        return;
      }
      const playerId = roomStore.resolveToken(room.id, payload.playerToken);
      const player = playerId ? room.players.find((p) => p.id === playerId) : undefined;
      if (!player) {
        ack({ ok: false, error: "Not linked to a player in this room." });
        return;
      }

      socket.join(room.id);
      socket.data.roomId = room.id;
      socket.data.playerId = player.id;
      socket.data.playerToken = payload.playerToken;
      linkPlayer(socket, room, player.id);

      const wasDisconnected = player.connectionStatus === "disconnected";
      player.connectionStatus = "connected";

      ack({ ok: true, view: buildClientView(room, player.id) });

      if (wasDisconnected) {
        io.to(room.id).emit("toast", { message: `${player.displayName} reconnected.` });
        void broadcastRoomState(io, room.id);
      }
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  socket.on("chat:send", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      postChatMessage(room, playerId, payload.text);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });

  // The club: cosmetic, so each just updates the room and broadcasts.
  const clubCommand = <P extends { roomId: string }>(run: (room: RoomState, playerId: string, payload: P) => void) =>
    (payload: P, ack: (res: { ok: true } | { ok: false; error: string }) => void) => {
      try {
        const room = getRoomOrThrow(payload.roomId);
        run(room, requirePlayerId(socket), payload);
        ack({ ok: true });
        void broadcastRoomState(io, room.id);
      } catch (err) {
        ack({ ok: false, error: errorMessage(err) });
      }
    };
  // G-Money's strategist: the service checks who's asking, every time.
  socket.on("assist:set", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const playerId = requirePlayerId(socket);
      if (payload.on === true) startAssist(room, playerId, payload.open === true);
      else stopAssist(room, playerId);
      ack({ ok: true });
      void broadcastRoomState(io, room.id);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  socket.on("assist:advise", async (payload, ack) => {
    try {
      ack({ ok: true, answer: await advise(getRoomOrThrow(payload.roomId), requirePlayerId(socket), payload.glance === true) });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  // GTO Academy: each checks it's a table there, and that this player has it.
  socket.on("academy:record", async (payload, ack) => {
    try {
      const vip = grantVip(payload.displayName, payload.vipPass, clientIp(socket.handshake.headers, socket.handshake.address));
      const unlocks = await unlocksFor({ vip: provenVip(vip) });
      assertStudent(unlocks);
      ack({ ok: true, profile: shownProfile(await loadProfile(vip!)) });
    } catch (err) {
      const code = err instanceof RoomServiceError && (err.code === "vip-pass" || err.code === "academy-locked") ? err.code : undefined;
      if (!code) console.warn("[academy]", errorMessage(err));
      ack({ ok: false, error: code ? errorMessage(err) : "Your record couldn't be fetched just now. Try again in a moment.", code });
    }
  });
  const academyCommand = <P extends { roomId: string }>(run: (room: RoomState, playerId: string, payload: P) => void) =>
    (payload: P, ack: (res: { ok: true } | { ok: false; error: string }) => void) => {
      try {
        const room = getRoomOrThrow(payload.roomId);
        run(room, requirePlayerId(socket), payload);
        ack({ ok: true });
        void broadcastRoomState(io, room.id);
        scheduleTurnTimer(io, room.id);
        scheduleHandFlowTimer(io, room.id);
      } catch (err) {
        ack({ ok: false, error: errorMessage(err) });
      }
    };
  socket.on("academy:go", academyCommand((room, playerId) => carryOn(room, playerId)));
  socket.on("academy:pause", academyCommand((room, playerId, p) => carryOn(room, playerId, p.on === true)));
  socket.on("academy:next", academyCommand((room, playerId, p) => nextHand(room, playerId, p)));
  socket.on("academy:retry", academyCommand((room, playerId, p) => goBack(room, playerId, p.turn)));
  socket.on("academy:hint", academyCommand((room, playerId) => hinted(room, playerId)));
  socket.on("academy:change", academyCommand((room, playerId, p) => changeAcademy(room, playerId, p.setup)));
  // (Neither of these changes anything on the table.)
  socket.on("academy:note", (payload, ack) => {
    try {
      const note = cleanNote(payload.note);
      if (!note) throw new RoomServiceError("That doesn't look like a decision.");
      noted(getRoomOrThrow(payload.roomId), requirePlayerId(socket), note);
      ack({ ok: true });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  socket.on("academy:summary", (payload, ack) => {
    try {
      ack({ ok: true, summary: summary(getRoomOrThrow(payload.roomId), requirePlayerId(socket)) });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  socket.on("academy:pass", (payload, ack) => {
    try {
      academyOf(getRoomOrThrow(payload.roomId), requirePlayerId(socket));
      ack({ ok: true, pass: dataPass() });
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  socket.on("club:call", clubCommand((room, playerId, p) => makeCall(room, playerId, p.kind, p.pick)));
  socket.on("club:throw", (payload, ack) => {
    try {
      const room = getRoomOrThrow(payload.roomId);
      const thrown = throwAt(room, requirePlayerId(socket), payload.targetId, payload.item);
      ack({ ok: true });
      if (!thrown) return;
      broadcastThrow(io, room.id, thrown);
      onThrown(io, room, thrown);
    } catch (err) {
      ack({ ok: false, error: errorMessage(err) });
    }
  });
  socket.on("club:show", clubCommand((room, playerId) => showCards(room, playerId)));
  socket.on("club:rabbit", clubCommand((room, playerId) => rabbitHunt(room, playerId, roomStore.getOrCreateDeck(room.id))));

  socket.on("disconnect", () => {
    lastCharacterChange.delete(socket.id);
    rateBySocket.delete(socket.id);
    detachFromRoom(io, socket, "disconnected");
  });
}

/** The record a practice table adds to. Without it (the database is down)
 * they can still practise; it just isn't kept. */
async function academyRecord(vip: VipKind | null, unlocks: Entitlement[]) {
  assertStudent(unlocks);
  if (!vip) return null;
  try {
    return { who: vip, profile: await loadProfile(vip) };
  } catch (err) {
    console.warn("[academy] no record to be had:", errorMessage(err));
    return null;
  }
}

/** Per connection: anything over a generous ceiling (a busy player sends a
 * handful a second at most), and chat a little tighter, since every
 * message redraws the table for everyone in the room. Throws are counted on
 * their own, so holding one down never costs a player their bet or fold. */
const RATE_WINDOW_MS = 5_000;
const RATE_MAX = 60;
const CHAT_WINDOW_MS = 10_000;
const CHAT_MAX = 8;
const rateBySocket = new Map<string, { at: number; count: number; throws: number; chatAt: number; chats: number }>();

function withinRateLimit(socketId: string, event: string): boolean {
  const now = Date.now();
  const r = rateBySocket.get(socketId) ?? { at: now, count: 0, throws: 0, chatAt: now, chats: 0 };
  if (now - r.at >= RATE_WINDOW_MS) Object.assign(r, { at: now, count: 0, throws: 0 });
  if (now - r.chatAt >= CHAT_WINDOW_MS) Object.assign(r, { chatAt: now, chats: 0 });
  rateBySocket.set(socketId, r);
  if (event === "club:throw") return ++r.throws <= RATE_MAX;
  r.count += 1;
  if (event === "chat:send") r.chats += 1;
  return r.count <= RATE_MAX && (event !== "chat:send" || r.chats <= CHAT_MAX);
}

const CHARACTER_CHANGE_GAP_MS = 250;
const lastCharacterChange = new Map<string, number>();

/** The Regular a player picked on their device before joining. Purely
 * cosmetic, so anything unusable (unknown, unfinished, or just taken by
 * someone else) is ignored rather than failing the join: the seat keeps
 * whatever it had, and the table asks a player with none to pick. */
/** What came of checking who this is: their special look, and what they've
 * unlocked. Coming back by their seat's token never takes either away. */
function markSpecial(player: Player, vip: VipKind | null, unlocks: Entitlement[]): void {
  if (vip) player.vip = vip;
  if (unlocks.length) player.unlocks = [...new Set([...(player.unlocks ?? []), ...unlocks])];
}

function applyJoinCharacter(room: RoomState, playerId: string, character: unknown): void {
  if (character === undefined) return;
  try {
    pickRegular(room, playerId, character);
  } catch {
    // Unknown, unfinished or not unlocked: join without one.
  }
}

/** This connection now acts as this player. */
function linkPlayer(socket: AppSocket, room: RoomState, playerId: string): void {
  roomStore.linkSocket(socket.id, room.id, playerId);
  roomStore.markActive(room.id);
  logArrived(room, playerId, readConnection(socket.handshake));
}

/**
 * Takes this connection out of whatever room it's in — on a dropped
 * connection, on "Leave table", or when it moves on to a different room.
 * The player keeps their seat, chips and token; they're only marked offline,
 * and only if no other connection of theirs (a second tab, a reconnect that
 * already landed) is still at the table.
 */
function detachFromRoom(io: AppServer, socket: AppSocket, verb: "disconnected" | "left the table"): void {
  dropClaimForSocket(io, socket);
  const loc = roomStore.unlinkSocket(socket.id);
  const previousRoomId = loc?.roomId ?? socket.data.roomId;
  if (previousRoomId) void socket.leave(previousRoomId);
  socket.data.roomId = undefined;
  socket.data.playerId = undefined;
  socket.data.playerToken = undefined;
  if (!loc) return;
  if (roomStore.socketsForPlayer(loc.roomId, loc.playerId).length > 0) return;
  logLeft(loc.roomId, loc.playerId);

  const room = roomStore.get(loc.roomId);
  const player = room?.players.find((p) => p.id === loc.playerId);
  if (!room || !player) return;

  player.connectionStatus = "disconnected";
  // AI players don't count: a table they're alone at is empty.
  if (room.players.every((p) => p.bot || p.connectionStatus === "disconnected")) {
    roomStore.markEmpty(loc.roomId);
  }
  void broadcastRoomState(io, loc.roomId);
  io.to(loc.roomId).emit("toast", { message: `${player.displayName} ${verb}.`, variant: "default" });
}

/** Withdraws the seat request a connection has waiting, if any — it went
 * away, changed its mind, or got in some other way — so the host isn't left
 * looking at a request nobody is waiting on. */
function dropClaimForSocket(io: AppServer, socket: AppSocket): void {
  const pending = roomStore.claimForSocket(socket.id);
  if (!pending) return;
  roomStore.unlinkClaim(pending.claimId);
  const room = roomStore.get(pending.roomId);
  if (room && removeSeatClaim(room, pending.claimId)) void broadcastRoomState(io, room.id);
}

function requirePlayerId(socket: AppSocket): string {
  if (!socket.data.playerId) throw new RoomServiceError("You are not in a room.");
  return socket.data.playerId;
}
