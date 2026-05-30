import { createRequire } from "node:module";
import {
  type ActionRequest,
  type Card,
  type CardRank,
  type CardSuit,
  type GamePhase,
  type PlayerActionPayload,
  type PlayerMove,
  type PlayerSnapshot,
  RANKS,
  type RoomSettings,
  SUITS,
  type SeatStatus,
  type TableSnapshot,
  type WinnerSnapshot,
  formatCard,
} from "@holdem/shared";
import type { SolvedHand } from "pokersolver";

const require = createRequire(import.meta.url);
const { Hand } = require("pokersolver") as {
  Hand: {
    solve(cards: string[], game?: string, canDisqualify?: boolean): SolvedHand;
    winners(hands: SolvedHand[]): SolvedHand[];
  };
};

const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 6,
  startingChips: 1_000,
  smallBlind: 10,
  bigBlind: 20,
};

interface InternalPlayer {
  id: string;
  name: string;
  seat: number;
  chips: number;
  committed: number;
  currentBet: number;
  ready: boolean;
  holeCards: Card[];
  folded: boolean;
  allIn: boolean;
  hasActed: boolean;
  connected: boolean;
  lastAction?: string;
}

interface SidePot {
  amount: number;
  eligible: InternalPlayer[];
}

interface SolvedEntry {
  player: InternalPlayer;
  solved: SolvedHand;
}

export class PokerRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PokerRuleError";
  }
}

export class HoldemTable {
  readonly roomCode: string;
  readonly settings: RoomSettings;

  private players: InternalPlayer[] = [];
  private deck: Card[] = [];
  private communityCards: Card[] = [];
  private phase: GamePhase = "lobby";
  private handNumber = 0;
  private dealerSeat: number | null = null;
  private smallBlindSeat: number | null = null;
  private bigBlindSeat: number | null = null;
  private currentTurnSeat: number | null = null;
  private pot = 0;
  private currentBet = 0;
  private minRaise = 0;
  private actionLog: string[] = [];
  private winners: WinnerSnapshot[] = [];

  constructor(roomCode: string, settings: Partial<RoomSettings> = {}) {
    this.roomCode = roomCode;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...settings,
    };
    this.minRaise = this.settings.bigBlind;
  }

  addPlayer(playerId: string, playerName: string): number {
    const trimmedName = playerName.trim();
    if (!trimmedName) {
      throw new PokerRuleError("Player name is required.");
    }

    const existing = this.players.find((player) => player.id === playerId);
    if (existing) {
      existing.connected = true;
      existing.name = trimmedName;
      return existing.seat;
    }

    if (this.players.length >= this.settings.maxPlayers) {
      throw new PokerRuleError("Room is full.");
    }

    const seat = this.nextOpenSeat();
    this.players.push({
      id: playerId,
      name: trimmedName,
      seat,
      chips: this.settings.startingChips,
      committed: 0,
      currentBet: 0,
      ready: false,
      holeCards: [],
      folded: false,
      allIn: false,
      hasActed: false,
      connected: true,
    });

    this.log(`${trimmedName} joined seat ${seat + 1}.`);
    return seat;
  }

  removePlayer(playerId: string): void {
    const player = this.getPlayer(playerId);
    if (!player) {
      return;
    }

    if (!this.isHandActive() || player.holeCards.length === 0) {
      this.players = this.players.filter((candidate) => candidate.id !== playerId);
      this.log(`${player.name} left the room.`);
      return;
    }

    player.connected = false;
    player.ready = false;
    if (!player.folded) {
      player.folded = true;
      player.hasActed = true;
      player.lastAction = "Disconnected";
      this.log(`${player.name} disconnected and folded.`);
      this.resolveAfterAction();
    }
  }

  setReady(playerId: string, ready: boolean): void {
    const player = this.requirePlayer(playerId);
    if (this.isHandActive() && player.holeCards.length > 0) {
      throw new PokerRuleError("You cannot change ready state during a hand.");
    }

    if (player.chips <= 0) {
      throw new PokerRuleError("You do not have enough chips to play another hand.");
    }

    player.ready = ready;
    this.winners = [];
    player.lastAction = ready ? "Ready" : "Not ready";
    this.log(`${player.name} is ${ready ? "ready" : "not ready"}.`);

    if (this.readyPlayers().length >= 2) {
      this.startHand();
    }
  }

  applyAction(playerId: string, payload: PlayerActionPayload): void {
    const player = this.requirePlayer(playerId);
    if (!this.isHandActive()) {
      throw new PokerRuleError("No active hand.");
    }

    if (this.activePlayer()?.id !== player.id) {
      throw new PokerRuleError("It is not your turn.");
    }

    const request = this.actionRequestFor(player);
    if (!request.legalActions.includes(payload.type)) {
      throw new PokerRuleError(`Action ${payload.type} is not legal right now.`);
    }

    const toCall = request.toCall;
    switch (payload.type) {
      case "fold":
        player.folded = true;
        player.hasActed = true;
        player.lastAction = "Fold";
        this.log(`${player.name} folded.`);
        break;
      case "check":
        if (toCall !== 0) {
          throw new PokerRuleError("You cannot check while facing a bet.");
        }
        player.hasActed = true;
        player.lastAction = "Check";
        this.log(`${player.name} checked.`);
        break;
      case "call":
        this.commitChips(player, toCall);
        player.hasActed = true;
        player.lastAction = `Call ${Math.min(toCall, player.currentBet)}`;
        this.log(`${player.name} called ${toCall}.`);
        break;
      case "bet":
        this.applyBet(player, payload.amount, request);
        break;
      case "raise":
        this.applyRaise(player, payload.amount, request);
        break;
      default:
        assertNever(payload.type);
    }

    this.resolveAfterAction();
  }

  snapshotFor(viewerId?: string): TableSnapshot {
    const activePlayer = this.activePlayer();
    const actionRequest = activePlayer && activePlayer.id === viewerId ? this.actionRequestFor(activePlayer) : undefined;

    const snapshot: TableSnapshot = {
      roomCode: this.roomCode,
      settings: this.settings,
      phase: this.phase,
      handNumber: this.handNumber,
      dealerSeat: this.dealerSeat,
      activePlayerId: activePlayer?.id ?? null,
      communityCards: [...this.communityCards],
      pot: this.pot,
      players: this.players
        .slice()
        .sort((left, right) => left.seat - right.seat)
        .map((player) => this.playerSnapshot(player, viewerId)),
      actionLog: [...this.actionLog].slice(-12),
      winners: [...this.winners],
      serverTime: Date.now(),
    };

    if (actionRequest) {
      snapshot.actionRequest = actionRequest;
    }

    return snapshot;
  }

  isEmpty(): boolean {
    return this.players.length === 0;
  }

  private startHand(): void {
    const participants = this.readyPlayers();
    if (participants.length < 2) {
      return;
    }

    this.resetHandState();
    this.handNumber += 1;
    this.phase = "preflop";
    this.deck = shuffle(createDeck());
    this.communityCards = [];
    this.pot = 0;
    this.currentBet = 0;
    this.minRaise = this.settings.bigBlind;
    this.winners = [];

    this.dealerSeat = this.nextSeatFrom(this.dealerSeat, participants);
    if (participants.length === 2) {
      this.smallBlindSeat = this.dealerSeat;
      this.bigBlindSeat = this.nextSeatFrom(this.dealerSeat, participants);
    } else {
      this.smallBlindSeat = this.nextSeatFrom(this.dealerSeat, participants);
      this.bigBlindSeat = this.nextSeatFrom(this.smallBlindSeat, participants);
    }

    for (let round = 0; round < 2; round += 1) {
      for (const player of participants) {
        player.holeCards.push(this.drawCard());
      }
    }

    const smallBlind = this.requirePlayerAtSeat(this.smallBlindSeat);
    const bigBlind = this.requirePlayerAtSeat(this.bigBlindSeat);
    this.commitChips(smallBlind, this.settings.smallBlind);
    smallBlind.lastAction = `Small blind ${this.settings.smallBlind}`;
    this.commitChips(bigBlind, this.settings.bigBlind);
    bigBlind.lastAction = `Big blind ${this.settings.bigBlind}`;
    this.currentBet = Math.max(...participants.map((player) => player.currentBet));

    this.currentTurnSeat = this.nextEligibleSeat(this.bigBlindSeat);
    this.log(`Hand #${this.handNumber} started. ${smallBlind.name} posted SB, ${bigBlind.name} posted BB.`);

    if (this.currentTurnSeat === null) {
      this.dealRunoutAndShowdown();
    }
  }

  private resetHandState(): void {
    for (const player of this.players) {
      player.committed = 0;
      player.currentBet = 0;
      player.holeCards = [];
      player.folded = false;
      player.allIn = false;
      player.hasActed = false;
      player.lastAction = undefined;
    }
    this.smallBlindSeat = null;
    this.bigBlindSeat = null;
    this.currentTurnSeat = null;
    this.actionLog = [];
  }

  private applyBet(player: InternalPlayer, amount: number | undefined, request: ActionRequest): void {
    const targetBet = normalizeAmount(amount, "Bet amount is required.");
    if (targetBet < request.minBet) {
      throw new PokerRuleError(`Minimum bet is ${request.minBet}.`);
    }
    if (targetBet > request.maxBet) {
      throw new PokerRuleError("You cannot bet more chips than you have.");
    }

    this.commitChips(player, targetBet - player.currentBet);
    this.currentBet = targetBet;
    this.minRaise = targetBet;
    this.resetActionFlagsAfterAggression(player.id);
    player.hasActed = true;
    player.lastAction = `Bet ${targetBet}`;
    this.log(`${player.name} bet ${targetBet}.`);
  }

  private applyRaise(player: InternalPlayer, amount: number | undefined, request: ActionRequest): void {
    const raiseTo = normalizeAmount(amount, "Raise amount is required.");
    if (raiseTo < request.minRaiseTo) {
      throw new PokerRuleError(`Minimum raise is to ${request.minRaiseTo}.`);
    }
    if (raiseTo > request.maxBet) {
      throw new PokerRuleError("You cannot raise more chips than you have.");
    }

    const previousBet = this.currentBet;
    this.commitChips(player, raiseTo - player.currentBet);
    this.currentBet = raiseTo;
    this.minRaise = raiseTo - previousBet;
    this.resetActionFlagsAfterAggression(player.id);
    player.hasActed = true;
    player.lastAction = `Raise to ${raiseTo}`;
    this.log(`${player.name} raised to ${raiseTo}.`);
  }

  private resolveAfterAction(): void {
    const activePlayers = this.playersInHand().filter((player) => !player.folded);
    if (activePlayers.length === 1) {
      const winner = activePlayers[0];
      if (winner) {
        this.finishByFold(winner);
      }
      return;
    }

    if (activePlayers.every((player) => player.allIn || player.chips === 0)) {
      this.dealRunoutAndShowdown();
      return;
    }

    if (this.isBettingRoundComplete()) {
      this.advanceStreet();
      return;
    }

    this.currentTurnSeat = this.nextEligibleSeat(this.currentTurnSeat);
  }

  private advanceStreet(): void {
    for (const player of this.playersInHand()) {
      player.currentBet = 0;
      player.hasActed = false;
    }

    this.currentBet = 0;
    this.minRaise = this.settings.bigBlind;

    if (this.phase === "preflop") {
      this.communityCards.push(this.drawCard(), this.drawCard(), this.drawCard());
      this.phase = "flop";
      this.log("Flop dealt.");
    } else if (this.phase === "flop") {
      this.communityCards.push(this.drawCard());
      this.phase = "turn";
      this.log("Turn dealt.");
    } else if (this.phase === "turn") {
      this.communityCards.push(this.drawCard());
      this.phase = "river";
      this.log("River dealt.");
    } else if (this.phase === "river") {
      this.showdown();
      return;
    }

    const activePlayers = this.playersInHand().filter((player) => !player.folded);
    if (activePlayers.every((player) => player.allIn || player.chips === 0)) {
      this.dealRunoutAndShowdown();
      return;
    }

    this.currentTurnSeat = this.nextEligibleSeat(this.dealerSeat);
  }

  private dealRunoutAndShowdown(): void {
    while (this.communityCards.length < 5) {
      this.communityCards.push(this.drawCard());
    }
    this.showdown();
  }

  private showdown(): void {
    this.phase = "showdown";
    this.currentTurnSeat = null;
    const sidePots = this.buildSidePots();
    const winners: WinnerSnapshot[] = [];

    for (const sidePot of sidePots) {
      const solvedEntries = sidePot.eligible.map((player) => ({
        player,
        solved: Hand.solve([...player.holeCards, ...this.communityCards].map(formatCard)),
      }));
      const winningHands = new Set(Hand.winners(solvedEntries.map((entry) => entry.solved)));
      const potWinners = solvedEntries.filter((entry) => winningHands.has(entry.solved));
      this.awardPot(sidePot.amount, potWinners, winners);
    }

    this.pot = 0;
    this.winners = winners;
    for (const player of this.players) {
      player.ready = false;
    }
    this.log(`Showdown complete: ${winners.map((winner) => `${winner.name} +${winner.amount}`).join(", ")}.`);
    this.purgeDisconnectedPlayers();
  }

  private finishByFold(winner: InternalPlayer): void {
    const amount = this.pot;
    winner.chips += amount;
    this.pot = 0;
    this.phase = "showdown";
    this.currentTurnSeat = null;
    this.winners = [
      {
        playerId: winner.id,
        name: winner.name,
        amount,
        handDescription: "Everyone else folded",
      },
    ];
    for (const player of this.players) {
      player.ready = false;
    }
    this.log(`${winner.name} won ${amount} after everyone else folded.`);
    this.purgeDisconnectedPlayers();
  }

  private awardPot(amount: number, winningEntries: SolvedEntry[], winners: WinnerSnapshot[]): void {
    if (amount <= 0 || winningEntries.length === 0) {
      return;
    }

    const share = Math.floor(amount / winningEntries.length);
    let remainder = amount % winningEntries.length;
    for (const entry of winningEntries.sort((left, right) => left.player.seat - right.player.seat)) {
      const payout = share + (remainder > 0 ? 1 : 0);
      remainder -= remainder > 0 ? 1 : 0;
      entry.player.chips += payout;
      winners.push({
        playerId: entry.player.id,
        name: entry.player.name,
        amount: payout,
        handDescription: entry.solved.descr,
      });
    }
  }

  private buildSidePots(): SidePot[] {
    const committedLevels = [...new Set(this.playersInHand().map((player) => player.committed).filter((amount) => amount > 0))].sort(
      (left, right) => left - right,
    );

    const sidePots: SidePot[] = [];
    let previousLevel = 0;
    for (const level of committedLevels) {
      const contributors = this.playersInHand().filter((player) => player.committed >= level);
      const amount = (level - previousLevel) * contributors.length;
      const eligible = contributors.filter((player) => !player.folded);
      if (amount > 0 && eligible.length > 0) {
        sidePots.push({ amount, eligible });
      }
      previousLevel = level;
    }

    return sidePots;
  }

  private isBettingRoundComplete(): boolean {
    const playersWhoCanAct = this.playersInHand().filter((player) => !player.folded && !player.allIn && player.chips > 0);
    if (playersWhoCanAct.length === 0) {
      return true;
    }

    return playersWhoCanAct.every((player) => player.hasActed && player.currentBet === this.currentBet);
  }

  private actionRequestFor(player: InternalPlayer): ActionRequest {
    const toCall = Math.max(0, this.currentBet - player.currentBet);
    const maxBet = player.currentBet + player.chips;
    const minBet = Math.min(this.settings.bigBlind, maxBet);
    const minRaiseTo = this.currentBet + this.minRaise;
    const legalActions: PlayerMove[] = [];

    if (toCall > 0) {
      legalActions.push("fold", "call");
      if (maxBet >= minRaiseTo) {
        legalActions.push("raise");
      }
    } else {
      legalActions.push("check");
      if (maxBet > 0) {
        legalActions.push("bet");
      }
    }

    return {
      playerId: player.id,
      legalActions,
      toCall,
      minBet,
      minRaiseTo,
      maxBet,
      currentBet: this.currentBet,
    };
  }

  private playerSnapshot(player: InternalPlayer, viewerId?: string): PlayerSnapshot {
    const shouldRevealCards = player.id === viewerId || (this.phase === "showdown" && !player.folded && player.holeCards.length > 0);
    const snapshot: PlayerSnapshot = {
      id: player.id,
      name: player.name,
      seat: player.seat,
      chips: player.chips,
      committed: player.committed,
      currentBet: player.currentBet,
      ready: player.ready,
      status: this.playerStatus(player),
      cardCount: player.holeCards.length,
      isDealer: player.seat === this.dealerSeat,
      isSmallBlind: player.seat === this.smallBlindSeat,
      isBigBlind: player.seat === this.bigBlindSeat,
    };

    if (shouldRevealCards) {
      snapshot.holeCards = [...player.holeCards];
    }

    if (player.lastAction) {
      snapshot.lastAction = player.lastAction;
    }

    return snapshot;
  }

  private playerStatus(player: InternalPlayer): SeatStatus {
    if (!player.connected) {
      return "disconnected";
    }
    if (player.folded) {
      return "folded";
    }
    if (player.allIn) {
      return "all_in";
    }
    if (player.holeCards.length > 0 && this.isHandActive()) {
      return "in_hand";
    }
    return "waiting";
  }

  private resetActionFlagsAfterAggression(aggressorId: string): void {
    for (const player of this.playersInHand()) {
      if (!player.folded && !player.allIn && player.id !== aggressorId) {
        player.hasActed = false;
      }
    }
  }

  private commitChips(player: InternalPlayer, requestedAmount: number): number {
    const amount = Math.max(0, Math.min(requestedAmount, player.chips));
    player.chips -= amount;
    player.currentBet += amount;
    player.committed += amount;
    this.pot += amount;
    if (player.chips === 0) {
      player.allIn = true;
    }
    return amount;
  }

  private activePlayer(): InternalPlayer | undefined {
    if (this.currentTurnSeat === null) {
      return undefined;
    }
    return this.players.find((player) => player.seat === this.currentTurnSeat);
  }

  private nextEligibleSeat(afterSeat: number | null): number | null {
    const players = this.playersInHand().filter((player) => !player.folded && !player.allIn && player.chips > 0);
    if (players.length === 0) {
      return null;
    }
    return this.nextSeatFrom(afterSeat, players);
  }

  private nextSeatFrom(afterSeat: number | null, candidates: InternalPlayer[]): number {
    const occupiedSeats = new Set(candidates.map((player) => player.seat));
    const start = afterSeat ?? -1;
    for (let offset = 1; offset <= this.settings.maxPlayers; offset += 1) {
      const seat = (start + offset + this.settings.maxPlayers) % this.settings.maxPlayers;
      if (occupiedSeats.has(seat)) {
        return seat;
      }
    }
    throw new PokerRuleError("No eligible seat found.");
  }

  private readyPlayers(): InternalPlayer[] {
    return this.players
      .filter((player) => player.connected && player.ready && player.chips > 0)
      .sort((left, right) => left.seat - right.seat);
  }

  private playersInHand(): InternalPlayer[] {
    return this.players.filter((player) => player.holeCards.length > 0);
  }

  private isHandActive(): boolean {
    return this.phase === "preflop" || this.phase === "flop" || this.phase === "turn" || this.phase === "river";
  }

  private drawCard(): Card {
    const card = this.deck.pop();
    if (!card) {
      throw new PokerRuleError("Deck is empty.");
    }
    return card;
  }

  private nextOpenSeat(): number {
    const occupiedSeats = new Set(this.players.map((player) => player.seat));
    for (let seat = 0; seat < this.settings.maxPlayers; seat += 1) {
      if (!occupiedSeats.has(seat)) {
        return seat;
      }
    }
    throw new PokerRuleError("Room is full.");
  }

  private requirePlayer(playerId: string): InternalPlayer {
    const player = this.getPlayer(playerId);
    if (!player) {
      throw new PokerRuleError("Player is not seated in this room.");
    }
    return player;
  }

  private requirePlayerAtSeat(seat: number | null): InternalPlayer {
    const player = this.players.find((candidate) => candidate.seat === seat);
    if (!player) {
      throw new PokerRuleError("Player seat is empty.");
    }
    return player;
  }

  private getPlayer(playerId: string): InternalPlayer | undefined {
    return this.players.find((player) => player.id === playerId);
  }

  private purgeDisconnectedPlayers(): void {
    this.players = this.players.filter((player) => player.connected);
  }

  private log(message: string): void {
    this.actionLog.push(message);
    this.actionLog = this.actionLog.slice(-40);
  }
}

function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank: rank as CardRank, suit: suit as CardSuit });
    }
  }
  return deck;
}

function shuffle(cards: Card[]): Card[] {
  const shuffled = [...cards];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    const current = shuffled[index];
    const swap = shuffled[swapIndex];
    if (!current || !swap) {
      continue;
    }
    shuffled[index] = swap;
    shuffled[swapIndex] = current;
  }
  return shuffled;
}

function normalizeAmount(amount: number | undefined, message: string): number {
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new PokerRuleError(message);
  }
  return Math.floor(amount);
}

function assertNever(value: never): never {
  throw new Error(`Unhandled action: ${value}`);
}
