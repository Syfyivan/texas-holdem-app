import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { HoldemTable, PokerRuleError } from "@holdem/game-engine";
import {
  type ClientToServerEvents,
  type CreateRoomPayload,
  type JoinRoomPayload,
  type OperationResult,
  type PlayerActionPayload,
  type ServerToClientEvents,
  formatRoomCode,
} from "@holdem/shared";
import cors from "cors";
import express from "express";
import { Server, type Socket } from "socket.io";

interface RoomRuntime {
  table: HoldemTable;
  socketToPlayer: Map<string, string>;
}

type HoldemSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const port = Number(process.env.PORT ?? 4000);
const clientUrl = process.env.CLIENT_URL ?? "http://localhost:5173";
const rooms = new Map<string, RoomRuntime>();

const app = express();
app.use(cors({ origin: clientUrl }));
app.use(express.json());
app.get("/health", (_request, response) => {
  response.json({ ok: true, rooms: rooms.size });
});

const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: clientUrl,
  },
});

io.on("connection", (socket) => {
  socket.on("room:create", (payload, ack) => {
    withAck(ack, () => createRoom(socket, payload));
  });

  socket.on("room:join", (payload, ack) => {
    withAck(ack, () => joinRoom(socket, payload));
  });

  socket.on("room:leave", () => {
    leaveCurrentRoom(socket);
  });

  socket.on("player:ready", (ready, ack) => {
    withAck(ack, () => {
      const context = requireSocketContext(socket);
      context.room.table.setReady(context.playerId, ready);
      emitSnapshots(context.roomCode);
      return success(context.roomCode, context.playerId);
    });
  });

  socket.on("player:action", (payload, ack) => {
    withAck(ack, () => applyPlayerAction(socket, payload));
  });

  socket.on("disconnect", () => {
    leaveCurrentRoom(socket);
  });
});

httpServer.listen(port, () => {
  console.log(`Hold'em server listening on http://localhost:${port}`);
});

function createRoom(socket: HoldemSocket, payload: CreateRoomPayload): OperationResult {
  const roomCode = generateRoomCode();
  const table = new HoldemTable(roomCode, payload.settings);
  rooms.set(roomCode, {
    table,
    socketToPlayer: new Map(),
  });
  return seatSocketInRoom(socket, roomCode, payload.playerName);
}

function joinRoom(socket: HoldemSocket, payload: JoinRoomPayload): OperationResult {
  const roomCode = formatRoomCode(payload.roomCode);
  return seatSocketInRoom(socket, roomCode, payload.playerName);
}

function seatSocketInRoom(socket: HoldemSocket, roomCode: string, playerName: string): OperationResult {
  const room = rooms.get(roomCode);
  if (!room) {
    return { ok: false, error: "Room not found." };
  }

  leaveCurrentRoom(socket);

  const playerId = randomUUID();
  room.table.addPlayer(playerId, playerName);
  room.socketToPlayer.set(socket.id, playerId);
  socket.data.roomCode = roomCode;
  socket.join(roomCode);
  emitSnapshots(roomCode);
  return success(roomCode, playerId);
}

function applyPlayerAction(socket: HoldemSocket, payload: PlayerActionPayload): OperationResult {
  const context = requireSocketContext(socket);
  context.room.table.applyAction(context.playerId, payload);
  emitSnapshots(context.roomCode);
  return success(context.roomCode, context.playerId);
}

function leaveCurrentRoom(socket: HoldemSocket): void {
  const roomCode = socket.data.roomCode as string | undefined;
  if (!roomCode) {
    return;
  }

  const room = rooms.get(roomCode);
  const playerId = room?.socketToPlayer.get(socket.id);
  socket.leave(roomCode);
  delete socket.data.roomCode;

  if (!room || !playerId) {
    return;
  }

  room.socketToPlayer.delete(socket.id);
  room.table.removePlayer(playerId);

  if (room.table.isEmpty()) {
    rooms.delete(roomCode);
    return;
  }

  emitSnapshots(roomCode);
}

function emitSnapshots(roomCode: string): void {
  const room = rooms.get(roomCode);
  if (!room) {
    return;
  }

  for (const [socketId, playerId] of room.socketToPlayer.entries()) {
    const socket = io.sockets.sockets.get(socketId);
    socket?.emit("table:update", room.table.snapshotFor(playerId));
  }
}

function requireSocketContext(socket: HoldemSocket): { roomCode: string; room: RoomRuntime; playerId: string } {
  const roomCode = socket.data.roomCode as string | undefined;
  if (!roomCode) {
    throw new PokerRuleError("You are not in a room.");
  }
  const room = rooms.get(roomCode);
  const playerId = room?.socketToPlayer.get(socket.id);
  if (!room || !playerId) {
    throw new PokerRuleError("Room context was lost.");
  }

  return { roomCode, room, playerId };
}

function withAck(ack: (result: OperationResult) => void, handler: () => OperationResult): void {
  try {
    ack(handler());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected server error.";
    ack({ ok: false, error: message });
  }
}

function success(roomCode: string, playerId: string): OperationResult {
  return { ok: true, roomCode, playerId };
}

function generateRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)] ?? "A").join("");
    if (!rooms.has(code)) {
      return code;
    }
  }
  return randomUUID().slice(0, 4).toUpperCase();
}

