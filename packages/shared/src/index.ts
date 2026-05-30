export const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
export const SUITS = ["c", "d", "h", "s"] as const;

export type CardRank = (typeof RANKS)[number];
export type CardSuit = (typeof SUITS)[number];

export interface Card {
  rank: CardRank;
  suit: CardSuit;
}

export type GamePhase = "lobby" | "preflop" | "flop" | "turn" | "river" | "showdown";
export type PlayerMove = "fold" | "check" | "call" | "bet" | "raise";
export type SeatStatus = "waiting" | "in_hand" | "folded" | "all_in" | "disconnected";

export interface RoomSettings {
  maxPlayers: number;
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  seat: number;
  chips: number;
  committed: number;
  currentBet: number;
  ready: boolean;
  status: SeatStatus;
  cardCount: number;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  holeCards?: Card[];
  lastAction?: string;
}

export interface WinnerSnapshot {
  playerId: string;
  name: string;
  amount: number;
  handDescription: string;
}

export interface ActionRequest {
  playerId: string;
  legalActions: PlayerMove[];
  toCall: number;
  minBet: number;
  minRaiseTo: number;
  maxBet: number;
  currentBet: number;
}

export interface TableSnapshot {
  roomCode: string;
  settings: RoomSettings;
  phase: GamePhase;
  handNumber: number;
  dealerSeat: number | null;
  activePlayerId: string | null;
  communityCards: Card[];
  pot: number;
  players: PlayerSnapshot[];
  actionLog: string[];
  winners: WinnerSnapshot[];
  actionRequest?: ActionRequest;
  serverTime: number;
}

export interface CreateRoomPayload {
  playerName: string;
  settings?: Partial<RoomSettings>;
}

export interface JoinRoomPayload {
  roomCode: string;
  playerName: string;
}

export interface PlayerActionPayload {
  type: PlayerMove;
  amount?: number;
}

export type OperationResult =
  | {
      ok: true;
      roomCode: string;
      playerId: string;
    }
  | {
      ok: false;
      error: string;
    };

export interface ServerToClientEvents {
  "table:update": (snapshot: TableSnapshot) => void;
  "room:error": (message: string) => void;
}

export interface ClientToServerEvents {
  "room:create": (payload: CreateRoomPayload, ack: (result: OperationResult) => void) => void;
  "room:join": (payload: JoinRoomPayload, ack: (result: OperationResult) => void) => void;
  "room:leave": () => void;
  "player:ready": (ready: boolean, ack: (result: OperationResult) => void) => void;
  "player:action": (payload: PlayerActionPayload, ack: (result: OperationResult) => void) => void;
}

export function formatCard(card: Card): string {
  return `${card.rank}${card.suit}`;
}

export function formatRoomCode(roomCode: string): string {
  return roomCode.trim().toUpperCase();
}

