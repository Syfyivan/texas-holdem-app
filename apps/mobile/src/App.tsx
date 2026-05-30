import type {
  Card,
  OperationResult,
  PlayerActionPayload,
  PlayerMove,
  PlayerSnapshot,
  TableSnapshot,
} from "@holdem/shared";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@holdem/shared";

const DEFAULT_SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? "http://localhost:4000";

const ACTION_LABELS: Record<PlayerMove, string> = {
  fold: "Fold",
  check: "Check",
  call: "Call",
  bet: "Bet",
  raise: "Raise",
};

export default function App() {
  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER_URL);
  const [connectedUrl, setConnectedUrl] = useState(DEFAULT_SERVER_URL);
  const [connected, setConnected] = useState(false);
  const [playerName, setPlayerName] = useState("");
  const [roomCodeInput, setRoomCodeInput] = useState("");
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TableSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [amount, setAmount] = useState("40");

  useEffect(() => {
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(connectedUrl, {
      autoConnect: true,
      transports: ["websocket"],
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setConnected(true);
      setError(null);
    });
    socket.on("disconnect", () => {
      setConnected(false);
    });
    socket.on("connect_error", () => {
      setConnected(false);
      setError("Cannot connect to the game server.");
    });
    socket.on("room:error", setError);
    socket.on("table:update", (nextSnapshot) => {
      setSnapshot(nextSnapshot);
      setError(null);
      if (nextSnapshot.actionRequest) {
        const suggested = nextSnapshot.actionRequest.minRaiseTo || nextSnapshot.actionRequest.minBet;
        setAmount(String(suggested));
      }
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [connectedUrl]);

  const me = useMemo(() => snapshot?.players.find((player) => player.id === playerId), [playerId, snapshot]);

  function reconnect() {
    setSnapshot(null);
    setPlayerId(null);
    setConnectedUrl(serverUrl.trim() || DEFAULT_SERVER_URL);
  }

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
    socketRef.current?.emit("room:create", { playerName }, handleResult);
  }

  function joinRoom() {
    if (!playerName.trim() || !roomCodeInput.trim()) {
      setError("Enter a name and room code.");
      return;
    }
    setPending(true);
    socketRef.current?.emit("room:join", { playerName, roomCode: roomCodeInput.trim().toUpperCase() }, handleResult);
  }

  function leaveRoom() {
    socketRef.current?.emit("room:leave");
    setSnapshot(null);
    setPlayerId(null);
  }

  function setReady(ready: boolean) {
    socketRef.current?.emit("player:ready", ready, handleResult);
  }

  function submitAction(type: PlayerMove) {
    const parsedAmount = Number(amount);
    const payload: PlayerActionPayload =
      type === "bet" || type === "raise" ? { type, amount: Number.isFinite(parsedAmount) ? parsedAmount : undefined } : { type };
    socketRef.current?.emit("player:action", payload, handleResult);
  }

  if (!snapshot || !playerId) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.entryKeyboard}>
          <ScrollView contentContainerStyle={styles.entryShell} keyboardShouldPersistTaps="handled">
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>H</Text>
            </View>
            <Text style={styles.title}>Hold'em Table</Text>
            <Text style={styles.subtitle}>Native multiplayer poker for play chips.</Text>

            <View style={styles.formGroup}>
              <FieldLabel label="Server URL" />
              <View style={styles.inlineField}>
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={setServerUrl}
                  placeholder="http://192.168.1.10:4000"
                  style={[styles.input, styles.inlineInput]}
                  value={serverUrl}
                />
                <Pressable accessibilityRole="button" onPress={reconnect} style={styles.smallButton}>
                  <Text style={styles.smallButtonText}>Use</Text>
                </Pressable>
              </View>
              <Text style={[styles.connection, connected ? styles.connected : styles.disconnected]}>
                {connected ? `Connected to ${connectedUrl}` : "Disconnected"}
              </Text>
            </View>

            <View style={styles.formGroup}>
              <FieldLabel label="Player name" />
              <TextInput
                maxLength={20}
                onChangeText={setPlayerName}
                placeholder="Ada"
                style={styles.input}
                value={playerName}
              />
            </View>

            <View style={styles.formGroup}>
              <FieldLabel label="Room code" />
              <TextInput
                autoCapitalize="characters"
                maxLength={6}
                onChangeText={(value) => setRoomCodeInput(value.toUpperCase())}
                placeholder="ABCD"
                style={styles.input}
                value={roomCodeInput}
              />
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <View style={styles.entryActions}>
              <ActionButton disabled={pending || !connected} label="Create room" tone="primary" onPress={createRoom} />
              <ActionButton disabled={pending || !connected} label="Join room" tone="secondary" onPress={joinRoom} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  const actionRequest = snapshot.actionRequest;
  const canAct = Boolean(actionRequest);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <View style={styles.tableHeader}>
        <View>
          <Text style={styles.headerLabel}>Room</Text>
          <Pressable
            accessibilityRole="button"
            onLongPress={() => Alert.alert("Room code", snapshot.roomCode)}
            style={styles.roomCode}
          >
            <Text style={styles.roomCodeText}>{snapshot.roomCode}</Text>
          </Pressable>
        </View>
        <View style={styles.headerStats}>
          <Text style={styles.headerStat}>Hand #{snapshot.handNumber || "-"}</Text>
          <Text style={styles.headerStat}>{snapshot.phase.toUpperCase()}</Text>
          <Text style={styles.headerStat}>Pot {snapshot.pot}</Text>
        </View>
        <Pressable accessibilityRole="button" onPress={leaveRoom} style={styles.leaveButton}>
          <Text style={styles.leaveButtonText}>Leave</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.tableScroll}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.felt}>
          <View style={styles.communityRow}>
            {Array.from({ length: 5 }, (_, index) => (
              <CardView card={snapshot.communityCards[index]} key={index} />
            ))}
          </View>
          <Text style={styles.potLabel}>Pot</Text>
          <Text style={styles.potValue}>{snapshot.pot}</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Your hand</Text>
          <View style={styles.heroHand}>
            {me?.holeCards?.length ? me.holeCards.map((card) => <CardView card={card} key={`${card.rank}${card.suit}`} />) : <Text style={styles.muted}>Waiting for cards</Text>}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Players</Text>
          {snapshot.players.map((player) => (
            <PlayerRow
              isActive={player.id === snapshot.activePlayerId}
              isMe={player.id === playerId}
              key={player.id}
              player={player}
            />
          ))}
        </View>

        {snapshot.winners.length > 0 ? (
          <View style={styles.winnerBox}>
            {snapshot.winners.map((winner, index) => (
              <Text key={`${winner.playerId}-${index}`} style={styles.winnerText}>
                {winner.name} won {winner.amount} - {winner.handDescription}
              </Text>
            ))}
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Action</Text>
          {!canAct && (snapshot.phase === "lobby" || snapshot.phase === "showdown") ? (
            <ActionButton label={me?.ready ? "Cancel ready" : "Ready"} tone="primary" onPress={() => setReady(!me?.ready)} />
          ) : null}

          {canAct ? (
            <View style={styles.actionPanel}>
              <View style={styles.toCall}>
                <Text style={styles.muted}>To call</Text>
                <Text style={styles.toCallValue}>{actionRequest?.toCall}</Text>
              </View>
              <FieldLabel label="Amount" />
              <TextInput
                keyboardType="number-pad"
                onChangeText={setAmount}
                style={styles.input}
                value={amount}
              />
              <View style={styles.actionGrid}>
                {actionRequest?.legalActions.map((action) => (
                  <ActionButton
                    key={action}
                    label={ACTION_LABELS[action]}
                    tone={action === "fold" ? "danger" : action === "check" || action === "call" ? "secondary" : "primary"}
                    onPress={() => submitAction(action)}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Log</Text>
          {snapshot.actionLog.length === 0 ? (
            <Text style={styles.muted}>No actions yet.</Text>
          ) : (
            snapshot.actionLog.map((line, index) => (
              <Text key={`${line}-${index}`} style={styles.logLine}>
                {line}
              </Text>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function FieldLabel({ label }: { label: string }) {
  return <Text style={styles.fieldLabel}>{label}</Text>;
}

function ActionButton({
  disabled = false,
  label,
  onPress,
  tone,
}: {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  tone: "danger" | "primary" | "secondary";
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        tone === "primary" && styles.primaryButton,
        tone === "secondary" && styles.secondaryButton,
        tone === "danger" && styles.dangerButton,
        pressed && !disabled && styles.buttonPressed,
        disabled && styles.buttonDisabled,
      ]}
    >
      <Text style={[styles.buttonText, tone === "secondary" && styles.secondaryButtonText]}>{label}</Text>
    </Pressable>
  );
}

function PlayerRow({ player, isMe, isActive }: { player: PlayerSnapshot; isMe: boolean; isActive: boolean }) {
  return (
    <View style={[styles.playerRow, isActive && styles.activePlayerRow]}>
      <View style={styles.playerMain}>
        <View style={styles.playerTitleRow}>
          <Text style={styles.playerName}>
            {player.name}
            {isMe ? " (you)" : ""}
          </Text>
          <View style={styles.badgeRow}>
            {player.isDealer ? <Badge label="D" /> : null}
            {player.isSmallBlind ? <Badge label="SB" /> : null}
            {player.isBigBlind ? <Badge label="BB" /> : null}
          </View>
        </View>
        <Text style={styles.muted}>
          {player.status.replace("_", " ")}
          {player.lastAction ? ` - ${player.lastAction}` : ""}
        </Text>
      </View>
      <View style={styles.playerCards}>
        {player.holeCards?.length
          ? player.holeCards.map((card) => <MiniCard card={card} key={`${card.rank}${card.suit}`} />)
          : Array.from({ length: player.cardCount }, (_, index) => <View key={index} style={styles.cardBack} />)}
      </View>
      <Text style={styles.stack}>{player.chips}</Text>
    </View>
  );
}

function Badge({ label }: { label: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  );
}

function CardView({ card }: { card?: Card }) {
  if (!card) {
    return <View style={[styles.card, styles.emptyCard]} />;
  }
  const red = card.suit === "h" || card.suit === "d";
  return (
    <View style={styles.card}>
      <Text style={[styles.cardRank, red ? styles.redSuit : styles.blackSuit]}>{card.rank}</Text>
      <Text style={[styles.cardSuit, red ? styles.redSuit : styles.blackSuit]}>{suitSymbol(card.suit)}</Text>
    </View>
  );
}

function MiniCard({ card }: { card: Card }) {
  const red = card.suit === "h" || card.suit === "d";
  return (
    <View style={styles.miniCard}>
      <Text style={[styles.miniCardText, red ? styles.redSuit : styles.blackSuit]}>{card.rank}</Text>
      <Text style={[styles.miniCardText, red ? styles.redSuit : styles.blackSuit]}>{suitSymbol(card.suit)}</Text>
    </View>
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

const styles = StyleSheet.create({
  actionGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 12,
  },
  actionPanel: {
    gap: 10,
  },
  activePlayerRow: {
    borderColor: "#f0c15f",
    shadowOpacity: 0.14,
  },
  badge: {
    alignItems: "center",
    backgroundColor: "#1b1f1b",
    borderRadius: 999,
    minWidth: 24,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  badgeRow: {
    flexDirection: "row",
    gap: 4,
  },
  badgeText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "900",
  },
  blackSuit: {
    color: "#1b1f1b",
  },
  brandMark: {
    alignItems: "center",
    alignSelf: "center",
    backgroundColor: "#c53e35",
    borderColor: "#fffefa",
    borderRadius: 48,
    borderStyle: "dashed",
    borderWidth: 6,
    height: 92,
    justifyContent: "center",
    marginBottom: 18,
    width: 92,
  },
  brandMarkText: {
    color: "#ffffff",
    fontSize: 38,
    fontWeight: "900",
  },
  button: {
    alignItems: "center",
    borderRadius: 8,
    justifyContent: "center",
    minHeight: 48,
    minWidth: 112,
    paddingHorizontal: 18,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
  },
  buttonText: {
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "800",
  },
  card: {
    alignItems: "center",
    backgroundColor: "#fffefa",
    borderColor: "#d9d0c0",
    borderRadius: 8,
    borderWidth: 1,
    elevation: 2,
    height: 92,
    justifyContent: "center",
    shadowColor: "#1d1d17",
    shadowOffset: { height: 4, width: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
    width: 64,
  },
  cardBack: {
    backgroundColor: "#2e6f91",
    borderColor: "rgba(255,255,255,0.5)",
    borderRadius: 5,
    borderWidth: 1,
    height: 36,
    width: 26,
  },
  cardRank: {
    fontSize: 24,
    fontWeight: "900",
  },
  cardSuit: {
    fontSize: 22,
    fontWeight: "800",
  },
  communityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
    minHeight: 96,
  },
  connected: {
    color: "#1f7a4f",
  },
  connection: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 6,
  },
  dangerButton: {
    backgroundColor: "#bd463d",
  },
  disconnected: {
    color: "#bd463d",
  },
  emptyCard: {
    backgroundColor: "rgba(255,255,255,0.16)",
    borderColor: "rgba(255,255,255,0.42)",
    borderStyle: "dashed",
    elevation: 0,
    shadowOpacity: 0,
  },
  entryActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 18,
  },
  entryKeyboard: {
    flex: 1,
  },
  entryShell: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 22,
  },
  error: {
    backgroundColor: "#ffe8e4",
    borderColor: "#e7aaa2",
    borderRadius: 8,
    borderWidth: 1,
    color: "#8f2c24",
    fontWeight: "800",
    marginTop: 12,
    padding: 12,
  },
  felt: {
    alignItems: "center",
    backgroundColor: "#176342",
    borderColor: "#7a4a31",
    borderRadius: 34,
    borderWidth: 10,
    justifyContent: "center",
    minHeight: 250,
    padding: 18,
  },
  fieldLabel: {
    color: "#5f6159",
    fontSize: 12,
    fontWeight: "800",
    marginBottom: 7,
    textTransform: "uppercase",
  },
  formGroup: {
    marginTop: 16,
  },
  headerLabel: {
    color: "#fffefa",
    fontSize: 11,
    fontWeight: "800",
    opacity: 0.78,
    textTransform: "uppercase",
  },
  headerStat: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 999,
    color: "#fffefa",
    fontSize: 12,
    fontWeight: "800",
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  headerStats: {
    alignItems: "center",
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    justifyContent: "center",
  },
  heroHand: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minHeight: 94,
  },
  inlineField: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  inlineInput: {
    flex: 1,
  },
  input: {
    backgroundColor: "#fffefa",
    borderColor: "#d8d1c2",
    borderRadius: 8,
    borderWidth: 1,
    color: "#17201b",
    minHeight: 48,
    paddingHorizontal: 13,
  },
  leaveButton: {
    backgroundColor: "#fffefa",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  leaveButtonText: {
    color: "#314038",
    fontWeight: "900",
  },
  logLine: {
    color: "#5f6159",
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 6,
  },
  miniCard: {
    alignItems: "center",
    backgroundColor: "#fffefa",
    borderColor: "#d9d0c0",
    borderRadius: 5,
    borderWidth: 1,
    height: 36,
    justifyContent: "center",
    width: 26,
  },
  miniCardText: {
    fontSize: 10,
    fontWeight: "900",
    lineHeight: 12,
  },
  muted: {
    color: "#73766d",
    fontSize: 13,
  },
  playerCards: {
    flexDirection: "row",
    gap: 4,
    minWidth: 58,
  },
  playerMain: {
    flex: 1,
    gap: 4,
  },
  playerName: {
    color: "#17201b",
    flexShrink: 1,
    fontSize: 15,
    fontWeight: "900",
  },
  playerRow: {
    alignItems: "center",
    backgroundColor: "#fffefa",
    borderColor: "#ebe5d8",
    borderRadius: 8,
    borderWidth: 1,
    elevation: 1,
    flexDirection: "row",
    gap: 10,
    marginTop: 9,
    padding: 12,
    shadowColor: "#1d1d17",
    shadowOffset: { height: 3, width: 0 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  playerTitleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  potLabel: {
    color: "#fffefa",
    fontSize: 13,
    fontWeight: "700",
    marginTop: 12,
    opacity: 0.76,
  },
  potValue: {
    color: "#ffffff",
    fontSize: 30,
    fontWeight: "900",
  },
  primaryButton: {
    backgroundColor: "#1f7a4f",
  },
  redSuit: {
    color: "#c63f36",
  },
  roomCode: {
    backgroundColor: "#fffefa",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  roomCodeText: {
    color: "#1e2b23",
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: 1.2,
  },
  safeArea: {
    backgroundColor: "#e9e3d5",
    flex: 1,
  },
  secondaryButton: {
    backgroundColor: "#f0c15f",
  },
  secondaryButtonText: {
    color: "#2a2417",
  },
  section: {
    backgroundColor: "#fffefa",
    borderColor: "#ded6c7",
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 14,
    padding: 14,
  },
  sectionTitle: {
    color: "#17201b",
    fontSize: 16,
    fontWeight: "900",
    marginBottom: 4,
  },
  smallButton: {
    alignItems: "center",
    backgroundColor: "#1f7a4f",
    borderRadius: 8,
    justifyContent: "center",
    minHeight: 48,
    paddingHorizontal: 16,
  },
  smallButtonText: {
    color: "#ffffff",
    fontWeight: "900",
  },
  stack: {
    color: "#1f7a4f",
    fontSize: 15,
    fontWeight: "900",
    minWidth: 48,
    textAlign: "right",
  },
  subtitle: {
    alignSelf: "center",
    color: "#73766d",
    fontSize: 15,
    marginTop: 8,
  },
  tableHeader: {
    alignItems: "center",
    backgroundColor: "#176342",
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  tableScroll: {
    padding: 14,
    paddingBottom: 32,
  },
  title: {
    alignSelf: "center",
    color: "#17201b",
    fontSize: 38,
    fontWeight: "900",
    letterSpacing: 0,
    lineHeight: 42,
    textAlign: "center",
  },
  toCall: {
    alignItems: "center",
    backgroundColor: "#edf7f1",
    borderColor: "#c4e2d1",
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 12,
  },
  toCallValue: {
    color: "#1f7a4f",
    fontSize: 22,
    fontWeight: "900",
  },
  winnerBox: {
    backgroundColor: "#fff4d8",
    borderColor: "#eed08b",
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 14,
    padding: 12,
  },
  winnerText: {
    color: "#4a3710",
    fontWeight: "800",
    marginBottom: 4,
  },
});

