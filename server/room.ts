import {
  generateAllBetHotspots,
  RouletteGameEngine,
  STARTING_BALANCE,
  type BetInput,
  type EngineSnapshot,
} from '../src/engine/rouletteEngine';
import { formatMoney } from '../src/format';
import { BETTING_SECONDS, PLAYER_COLORS } from '../src/game/seats';
import {
  MAX_NAME_LENGTH,
  type JoinMessage,
  type OnlineRules,
  type PlayMessage,
  type ServerMessage,
} from '../src/online/protocol';

/** The next round starts after this time, even when a screen has not reported that it is done. */
export const SPIN_LIMIT_MS = 30_000;
/** A table without anyone connected is deleted after this time. */
export const EMPTY_TABLE_MS = 10 * 60_000;
const REACTION_PAUSE_MS = 1500;
/** Enough for the last numbers on the screen. */
const SENT_HISTORY = 30;
const MAX_BETS_PER_PLAYER = 400;

interface Seat {
  id: string;
  token: string;
  isConnected: boolean;
  /** This screen has finished showing the round. */
  isDone: boolean;
  ack: number;
  lastReaction: number;
}

export interface SavedRoom {
  table: EngineSnapshot;
  seats: Seat[];
  phase: 'betting' | 'spinning';
  phaseEnds: number | null;
  emptySince: number | null;
}

export interface RoomOptions {
  send: (playerId: string, message: ServerMessage) => void;
  now?: () => number;
  rng?: (maxExclusive: number) => number;
  createToken?: () => string;
}

/**
 * One online table. It owns the balances and draws the numbers, and knows nothing about sockets
 * or Cloudflare. Rounds are settled at once. The screens then show the result in their own time.
 */
export class OnlineRoom {
  private readonly engine: RouletteGameEngine;
  private seats: Seat[] = [];
  private phase: SavedRoom['phase'] = 'betting';
  /** When the wheel spins, or when the next round starts at the latest. */
  private phaseEnds: number | null = null;
  private emptySince: number | null;
  private readonly send: RoomOptions['send'];
  private readonly now: () => number;
  private readonly createToken: () => string;

  constructor(start: OnlineRules | SavedRoom, options: RoomOptions) {
    this.send = options.send;
    this.now = options.now ?? Date.now;
    this.createToken = options.createToken ?? (() => crypto.randomUUID());
    const isSaved = 'table' in start;
    this.engine = new RouletteGameEngine({
      config: isSaved ? start.table.config : { ...start, turnMode: 'simultaneous' },
      players: [],
      rng: options.rng,
    });
    this.emptySince = this.now();
    if (!isSaved) return;
    this.engine.restore(start.table);
    this.seats = start.seats.map((seat) => ({ ...seat }));
    this.phase = start.phase;
    this.phaseEnds = start.phaseEnds;
    this.emptySince = start.emptySince;
  }

  public toJSON(): SavedRoom {
    const { seats, phase, phaseEnds, emptySince } = this;
    return { table: this.engine.takeSnapshot(), seats, phase, phaseEnds, emptySince };
  }

  /** When tick() has something to do, or null. */
  public get nextTick(): number | null {
    const times = [this.phaseEnds, this.deleteAt].filter((time) => time !== null);
    return times.length > 0 ? Math.min(...times) : null;
  }

  public get isExpired(): boolean {
    return this.deleteAt !== null && this.now() >= this.deleteAt;
  }

  private get deleteAt(): number | null {
    return this.emptySince === null ? null : this.emptySince + EMPTY_TABLE_MS;
  }

  private get connected(): Seat[] {
    return this.seats.filter((seat) => seat.isConnected);
  }

  /** Takes a seat, or takes the old one back with its token. */
  public join(
    message: JoinMessage & { n: number }
  ): { playerId: string; token: string } | { error: string } {
    const token = message.type === 'join' ? message.token : undefined;
    let seat = this.seats.find((s) => s.token === token);
    if (!seat) {
      const id = this.findFreeSeat();
      if (id === null) return { error: 'This table is full.' };
      seat = {
        id,
        token: this.createToken(),
        isConnected: true,
        isDone: false,
        ack: 0,
        lastReaction: 0,
      };
      this.seats.push(seat);
      const number = Number(id.slice(1));
      this.engine.seatPlayer({
        id,
        name: message.name.trim().slice(0, MAX_NAME_LENGTH) || `Player ${number}`,
        color: PLAYER_COLORS[number - 1],
        isBot: false,
        balance: STARTING_BALANCE,
      });
    }
    seat.isConnected = true;
    seat.isDone = false;
    seat.ack = message.n;
    this.emptySince = null;
    return { playerId: seat.id, token: seat.token };
  }

  private findFreeSeat(): string | null {
    const ids = PLAYER_COLORS.map((_, idx) => `p${idx + 1}`);
    const free = ids.find((id) => !this.seats.some((seat) => seat.id === id));
    if (free) return free;
    // Someone who is not here gives the seat to someone who is
    const absent = this.seats.find((seat) => !seat.isConnected);
    if (!absent) return null;
    this.removeSeat(absent.id);
    return absent.id;
  }

  private removeSeat(id: string): void {
    this.seats = this.seats.filter((seat) => seat.id !== id);
    this.engine.unseatPlayer(id);
  }

  public disconnect(playerId: string): void {
    const seat = this.seats.find((s) => s.id === playerId);
    if (!seat?.isConnected) return;
    seat.isConnected = false;
    this.playerGone();
  }

  /** After the server restarts, only the players with a socket are still here. */
  public keepConnected(playerIds: ReadonlySet<string>): void {
    for (const { id } of this.connected) if (!playerIds.has(id)) this.disconnect(id);
  }

  private playerGone(): void {
    if (this.connected.length === 0) this.emptySince = this.now();
    if (!this.continueWhenAllAgree()) this.broadcastState();
  }

  public handle(playerId: string, message: PlayMessage & { n: number }): void {
    const seat = this.seats.find((s) => s.id === playerId);
    const player = this.engine.players.find((p) => p.id === playerId);
    if (!seat || !player) return;
    seat.ack = message.n;

    switch (message.type) {
      case 'leave':
        this.removeSeat(playerId);
        this.playerGone();
        return;
      case 'done':
        seat.isDone = true;
        this.continueWhenAllAgree();
        return;
      case 'react':
        if (this.now() - seat.lastReaction >= REACTION_PAUSE_MS) {
          seat.lastReaction = this.now();
          this.broadcast({ type: 'reaction', playerId, reaction: message.reaction });
        }
        this.sendState(seat);
        return;
      default:
    }

    if (this.phase !== 'betting') {
      this.send(playerId, { type: 'error', text: 'Betting is closed.' });
      return;
    }
    if (message.type === 'ready') {
      player.confirmed = true;
      if (!this.continueWhenAllAgree()) this.broadcastState();
      return;
    }
    const error = this.changeBets(playerId, message);
    if (error) this.send(playerId, { type: 'error', text: error });
    else player.confirmed = false;
    if (this.phaseEnds === null && this.hasOpenBets()) {
      this.phaseEnds = this.now() + BETTING_SECONDS * 1000;
    }
    this.broadcastState();
  }

  private changeBets(
    playerId: string,
    message: Exclude<PlayMessage, { type: 'leave' | 'done' | 'react' | 'ready' }>
  ): string | undefined {
    const { engine } = this;
    switch (message.type) {
      case 'place': {
        const spots = generateAllBetHotspots(engine.config.variant);
        const bets: BetInput[] = [];
        for (const { spot, stake } of message.bets) {
          const def = spots.find(({ id }) => id === spot);
          if (!def) return 'This bet does not exist on this table.';
          const { type, coveredNumbers, label } = def;
          bets.push({ type, coveredNumbers, label, stake, hotspotId: spot });
        }
        if (engine.getOpenBets(playerId).length + bets.length > MAX_BETS_PER_PLAYER) {
          return 'That is too many chips.';
        }
        const res = message.asOne
          ? engine.placeAnnouncedBet(bets, playerId)
          : engine.placeBets(bets, playerId);
        return res.ok ? undefined : res.error;
      }
      case 'undo':
        engine.undoLastBets(playerId);
        return undefined;
      case 'clear':
        engine.clearPlayerBets(playerId);
        return undefined;
      case 'double':
        if (engine.getOpenBets(playerId).length * 2 > MAX_BETS_PER_PLAYER) {
          return 'That is too many chips.';
        }
        return engine.doublePlayerBets(playerId).error;
      default:
        return engine.rebetPlayer(playerId).error;
    }
  }

  private hasOpenBets(): boolean {
    return this.engine.bets.some((bet) => !bet.imprisoned);
  }

  /** Goes on early when nobody has to be waited for. Returns false when nothing happened. */
  private continueWhenAllAgree(): boolean {
    const { connected, engine } = this;
    if (connected.length === 0) return false;
    if (this.phase === 'spinning') {
      if (!connected.every((seat) => seat.isDone)) return false;
      this.openBetting();
      return true;
    }
    const areReady = connected.every(
      ({ id }) => engine.players.find((p) => p.id === id)?.confirmed === true
    );
    if (!areReady) return false;
    if (engine.bets.length > 0) {
      this.spin();
      return true;
    }
    engine.resetTurns();
    this.broadcast({ type: 'error', text: 'Place at least one bet to spin the wheel.' });
    return false;
  }

  /** Call this at the time of nextTick, or later. */
  public tick(): void {
    if (this.phaseEnds === null || this.now() < this.phaseEnds) return;
    if (this.phase === 'spinning') {
      this.openBetting();
    } else if (this.engine.bets.length > 0) {
      this.spin();
    } else {
      this.phaseEnds = null;
      this.broadcastState();
    }
  }

  private spin(): void {
    const { engine } = this;
    const table = this.getSentTable();
    engine.initiateSpin();
    const pocket = engine.lockBetsAndDrawPocket();
    const luckyNumbers = [...engine.luckyNumbers];
    engine.beginBallDrop();
    engine.placeDolly();
    engine.sweepAndPayout();
    engine.cleanupRound();
    this.phase = 'spinning';
    this.phaseEnds = this.now() + SPIN_LIMIT_MS;
    for (const seat of this.seats) seat.isDone = false;
    this.broadcast({ type: 'spin', table, pocket, luckyNumbers });
  }

  private openBetting(): void {
    this.phase = 'betting';
    this.phaseEnds = null;
    const { engine } = this;
    const broke = engine.players.filter(
      (p) => p.balance < engine.config.tableMin && engine.getPlayerActiveStake(p.id) === 0
    );
    for (const player of broke) player.balance = STARTING_BALANCE;
    this.broadcastState();
    for (const { name } of broke) {
      this.broadcast({
        type: 'notice',
        text: `${name} was out of money and starts again with ${formatMoney(STARTING_BALANCE)}.`,
      });
    }
  }

  private getSentTable(): EngineSnapshot {
    const table = this.engine.takeSnapshot();
    return { ...table, history: table.history.slice(0, SENT_HISTORY), lastSettlement: null };
  }

  public broadcastState(): void {
    for (const seat of this.connected) this.sendState(seat);
  }

  private sendState(seat: Seat): void {
    const { phase, phaseEnds } = this;
    this.send(seat.id, {
      type: 'state',
      phase,
      closesIn:
        phase === 'betting' && phaseEnds !== null ? Math.max(0, phaseEnds - this.now()) : null,
      offline: this.seats.filter((s) => !s.isConnected).map((s) => s.id),
      table: this.getSentTable(),
      ack: seat.ack,
    });
  }

  private broadcast(message: ServerMessage): void {
    for (const { id } of this.connected) this.send(id, message);
  }
}
