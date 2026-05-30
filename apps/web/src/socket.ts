import type { ClientToServerEvents, ServerToClientEvents } from "@holdem/shared";
import { io, type Socket } from "socket.io-client";

const serverUrl = import.meta.env.VITE_SERVER_URL ?? "http://localhost:4000";

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(serverUrl, {
  autoConnect: true,
});

