import type {
  Card,
  OperationResult,
  PlayerActionPayload,
  PlayerMove,
  PlayerSnapshot,
  TableSnapshot,
} from "@holdem/shared";
import { Check, Copy, DoorOpen, Play, Plus, RefreshCw, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { socket } from "./socket";

const ACTION_LABELS: Record<PlayerMove, string> = {
  fold: "Fold",
  check: "Check",
  call: "Call",
  bet: "Bet",
  raise: "Raise",
};

export function App() {
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TableSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [amount, setAmount] = useState(40);

  useEffect(() => {
    const onUpdate = (nextSnapshot: TableSnapshot) => {
      setSnapshot(nextSnapshot);
      setError(null);
      if (nextSnapshot.actionRequest) {
        setAmount(nextSnapshot.actionRequest.minRaiseTo || nextSnapshot.actionRequest.minBet);
      }
    };

    socket.on("table:update", onUpdate);
    socket.on("room:error", setError);
    return () => {
      socket.off("table:update", onUpdate);
      socket.off("room:error", setError);
    };
  }, []);

  const me = useMemo(() => snapshot?.players.find((player) => player.id === playerId), [playerId, snapshot]);

  function handleResult(result: OperationResult) {
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setPlayerId(result.playerId);
    setRoomCodeInput(result.roomCode);
    setError(null);
  }

  function createRoom() {
    if (!playerName.trim()) {
      setError("Enter a player name first.");
      return;
    }
    setPending(true);
    socket.emit("room:create", { playerName }, handleResult);
  }

  function joinRoom() {
    if (!playerName.trim() || !roomCodeInput.trim()) {
      setError("Enter a name and room code.");
      return;
    }
    setPending(true);
    socket.emit("room:join", { playerName, roomCode: roomCodeInput }, handleResult);
  }

  function leaveRoom() {
    socket.emit("room:leave");
    setSnapshot(null);
    setPlayerId(null);
  }

  function setReady(ready: boolean) {
    socket.emit("player:ready", ready, handleResult);
  }

  function submitAction(type: PlayerMove) {
    const payload: PlayerActionPayload = type === "bet" || type === "raise" ? { type, amount } : { type };
    socket.emit("player:action", payload, handleResult);
  }

  if (!snapshot || !playerId) {
    return (
      <main className="entry-shell">
        <section className="entry-panel">
          <div className="brand-row">
            <div className="chip-mark">H</div>
            <div>
              <h1>Hold'em Table</h1>
              <p>Multiplayer poker room for play chips.</p>
            </div>
          </div>

          <div className="entry-grid">
            <label>
              Player name
              <input value={playerName} maxLength={20} onChange={(event) => setPlayerName(event.target.value)} placeholder="Ada" />
            </label>
            <label>
              Room code
              <input
                value={roomCodeInput}
                maxLength={6}
                onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase())}
                placeholder="ABCD"
              />
            </label>
          </div>

          {error && <div className="error-banner">{error}</div>}

          <div className="entry-actions">
            <button className="primary" disabled={pending} onClick={createRoom}>
              <Plus size={18} />
              Create room
            </button>
            <button disabled={pending} onClick={joinRoom}>
              <Users size={18} />
              Join room
            </button>
          </div>
        </section>
      </main>
    );
  }

  const actionRequest = snapshot.actionRequest;
  const canAct = Boolean(actionRequest);

  return (
    <main className="table-shell">
      <header className="topbar">
        <div>
          <span className="eyebrow">Room</span>
          <button className="room-code" onClick={() => navigator.clipboard?.writeText(snapshot.roomCode)}>
            {snapshot.roomCode}
            <Copy size={15} />
          </button>
        </div>
        <div className="status-strip">
          <span>Hand #{snapshot.handNumber || "-"}</span>
          <span>{snapshot.phase.toUpperCase()}</span>
          <span>Pot {snapshot.pot}</span>
        </div>
        <button className="ghost" onClick={leaveRoom}>
          <DoorOpen size={18} />
          Leave
        </button>
      </header>

      {error && <div className="error-banner floating">{error}</div>}

      <section className="table-layout">
        <aside className="side-panel">
          <h2>Players</h2>
          <div className="player-list">
            {snapshot.players.map((player) => (
              <PlayerRow key={player.id} player={player} isMe={player.id === playerId} isActive={player.id === snapshot.activePlayerId} />
            ))}
          </div>
        </aside>

        <section className="felt">
          <div className="community">
            {Array.from({ length: 5 }, (_, index) => (
              <CardView key={index} card={snapshot.communityCards[index]} />
            ))}
          </div>
          <div className="pot-stack">
            <span>Pot</span>
            <strong>{snapshot.pot}</strong>
          </div>
          <div className="seats">
            {snapshot.players.map((player) => (
              <Seat key={player.id} player={player} isMe={player.id === playerId} isActive={player.id === snapshot.activePlayerId} />
            ))}
          </div>
        </section>

        <aside className="side-panel">
          <h2>Action</h2>
          <div className="hero-hand">
            <span>Your hand</span>
            <div className="card-pair">{me?.holeCards?.map((card) => <CardView key={`${card.rank}${card.suit}`} card={card} />)}</div>
          </div>

          {snapshot.winners.length > 0 && (
            <div className="winner-box">
              {snapshot.winners.map((winner, index) => (
                <p key={`${winner.playerId}-${index}`}>
                  <strong>{winner.name}</strong> won {winner.amount}
                  <span>{winner.handDescription}</span>
                </p>
              ))}
            </div>
          )}

          {!canAct && (snapshot.phase === "lobby" || snapshot.phase === "showdown") && (
            <button className="primary full" onClick={() => setReady(!me?.ready)}>
              {me?.ready ? <RefreshCw size={18} /> : <Play size={18} />}
              {me?.ready ? "Cancel ready" : "Ready"}
            </button>
          )}

          {canAct && (
            <div className="action-box">
              <div className="callout">
                <span>To call</span>
                <strong>{actionRequest?.toCall}</strong>
              </div>
              <label>
                Amount
                <input
                  type="number"
                  min={actionRequest?.minBet}
                  max={actionRequest?.maxBet}
                  value={amount}
                  onChange={(event) => setAmount(Number(event.target.value))}
                />
              </label>
              <div className="action-grid">
                {actionRequest?.legalActions.map((action) => (
                  <button key={action} className={action === "fold" ? "danger" : action === "check" || action === "call" ? "secondary" : "primary"} onClick={() => submitAction(action)}>
                    {action === "check" && <Check size={17} />}
                    {ACTION_LABELS[action]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="log">
            <h2>Log</h2>
            {snapshot.actionLog.length === 0 ? <p>No actions yet.</p> : snapshot.actionLog.map((line, index) => <p key={`${line}-${index}`}>{line}</p>)}
          </div>
        </aside>
      </section>
    </main>
  );
}

function PlayerRow({ player, isMe, isActive }: { player: PlayerSnapshot; isMe: boolean; isActive: boolean }) {
  return (
    <div className={`player-row ${isActive ? "active" : ""}`}>
      <div>
        <strong>
          {player.name}
          {isMe ? " (you)" : ""}
        </strong>
        <span>{player.status.replace("_", " ")}</span>
      </div>
      <div className="stack">{player.chips}</div>
    </div>
  );
}

function Seat({ player, isMe, isActive }: { player: PlayerSnapshot; isMe: boolean; isActive: boolean }) {
  return (
    <article className={`seat seat-${player.seat} ${isMe ? "me" : ""} ${isActive ? "active" : ""}`}>
      <div className="badges">
        {player.isDealer && <span>D</span>}
        {player.isSmallBlind && <span>SB</span>}
        {player.isBigBlind && <span>BB</span>}
      </div>
      <div className="mini-cards">
        {player.holeCards?.length ? player.holeCards.map((card) => <CardView key={`${card.rank}${card.suit}`} card={card} mini />) : Array.from({ length: player.cardCount }, (_, index) => <div key={index} className="card back mini" />)}
      </div>
      <strong>{player.name}</strong>
      <span>{player.chips} chips</span>
      {player.lastAction && <em>{player.lastAction}</em>}
    </article>
  );
}

function CardView({ card, mini = false }: { card?: Card; mini?: boolean }) {
  if (!card) {
    return <div className={`card empty ${mini ? "mini" : ""}`} />;
  }
  const red = card.suit === "h" || card.suit === "d";
  return (
    <div className={`card ${red ? "red" : "black"} ${mini ? "mini" : ""}`}>
      <span>{card.rank}</span>
      <small>{suitSymbol(card.suit)}</small>
    </div>
  );
}

function suitSymbol(suit: Card["suit"]) {
  return {
    c: "♣",
    d: "♦",
    h: "♥",
    s: "♠",
  }[suit];
}

