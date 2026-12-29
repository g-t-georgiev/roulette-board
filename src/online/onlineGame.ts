import { type EngineSnapshot, type RouletteGameEngine } from '../engine/rouletteEngine';
import { type RoundController } from '../game/roundController';
import { isRecord } from '../game/storage';
import { TableConnection } from './connection';
import { REACTIONS, type JoinMessage, type PlayMessage, type ServerMessage } from './protocol';

const SEAT_KEY = 'roulette-board:online-seat';
const REACTION_MS = 3500;

export interface OnlineEvents {
  /** We have a seat. The table on the screen is now the online one. */
  joined: (code: string) => void;
  /** The local table is back. The reason is empty after leave(). */
  left: (reason: string) => void;
  /** There is no seat, and the local table was never replaced. */
  failed: (reason: string) => void;
  announce: (text: string) => void;
  feedback: (text: string, tone?: 'neutral' | 'error') => void;
  /** Stops the ball, because the next round has already started. */
  spinCut: () => void;
  changed: () => void;
}

interface StoredSeat {
  code: string;
  token: string;
  name: string;
}

/** For this tab only, so that two tabs can be two players. */
function storeSeat(seat: StoredSeat | null): void {
  try {
    if (seat) window.sessionStorage.setItem(SEAT_KEY, JSON.stringify(seat));
    else window.sessionStorage.removeItem(SEAT_KEY);
  } catch {
    // Without storage, a reload leaves the table
  }
}

function loadSeat(): StoredSeat | null {
  try {
    const seat: unknown = JSON.parse(window.sessionStorage.getItem(SEAT_KEY) ?? 'null');
    if (!isRecord(seat)) return null;
    const { code, token, name } = seat;
    if (typeof code !== 'string' || typeof token !== 'string' || typeof name !== 'string') {
      return null;
    }
    return { code, token, name };
  } catch {
    return null;
  }
}

/**
 * Plays at an online table. The server decides everything. Bets are also placed on the local
 * engine right away, so that they do not wait for the network, and the next state corrects them.
 */
export class OnlineGame {
  /** The code of the table, or empty while playing locally. */
  public code = '';
  private connection: TableConnection | null = null;
  private name = '';
  private playerId = '';
  private offline: ReadonlySet<string> = new Set();
  private readonly remarks = new Map<string, { text: string; timer: number }>();
  /** The local table, for the way back. */
  private localTable: EngineSnapshot | null = null;

  constructor(
    private readonly engine: RouletteGameEngine,
    private readonly round: RoundController,
    private readonly serverUrl: string,
    private readonly events: OnlineEvents
  ) {}

  public get isOnline(): boolean {
    return this.code !== '';
  }

  public isOffline(playerId: string): boolean {
    return this.offline.has(playerId);
  }

  public getRemark(playerId: string): string {
    return this.remarks.get(playerId)?.text ?? '';
  }

  public enter(first: JoinMessage, code = ''): void {
    this.connection?.close();
    this.name = first.name;
    this.connection = new TableConnection(this.serverUrl, first, code, {
      message: (message) => this.receive(message),
      lost: () => this.pauseTable(),
      ended: (reason) => this.end(reason),
    });
  }

  /** Goes back to the table after a reload. Returns false when there was none. */
  public resume(): boolean {
    const seat = loadSeat();
    if (!seat) return false;
    this.enter({ type: 'join', name: seat.name, token: seat.token }, seat.code);
    return true;
  }

  /** Stops connecting before there is a seat. */
  public cancel(): void {
    if (this.isOnline) return;
    this.connection?.close();
    this.connection = null;
    storeSeat(null);
  }

  public send(message: PlayMessage): void {
    this.connection?.send(message);
  }

  public leave(): void {
    this.send({ type: 'leave' });
    this.end('');
  }

  /** Keeps the seat for a reload. */
  public destroy(): void {
    this.connection?.close();
    this.clearRemarks();
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        this.playerId = message.playerId;
        storeSeat({ code: message.code, token: message.token, name: this.name });
        if (this.isOnline) return;
        this.engine.clearAllBets();
        this.localTable = this.engine.takeSnapshot();
        this.code = message.code;
        this.round.startFollowing();
        this.events.joined(message.code);
        return;
      case 'state':
        this.showState(message);
        return;
      case 'spin': {
        if (this.round.isPlayingSpin) this.events.spinCut();
        this.showTable(message.table);
        const { pocket, luckyNumbers } = message;
        this.round.playSpin({ pocket, luckyNumbers });
        return;
      }
      case 'reaction':
        this.showReaction(message.playerId, REACTIONS[message.reaction]);
        return;
      case 'notice':
        this.events.feedback(message.text);
        return;
      case 'error':
        this.events.feedback(message.text, 'error');
        return;
      case 'rejected':
    }
  }

  private showState(state: Extract<ServerMessage, { type: 'state' }>): void {
    this.offline = new Set(state.offline);
    if (state.phase === 'spinning') {
      if (this.round.isPlayingSpin) return;
      // We came in the middle of a spin
      this.showTable(state.table);
      this.engine.roundState = 'ROUND_CLEANUP';
      this.events.announce('Waiting for the next round');
      this.events.changed();
      this.send({ type: 'done' });
      return;
    }
    // A bet of ours is still on its way, and the next state includes it
    if (state.ack < (this.connection?.lastSent ?? 0)) return;
    if (this.round.isPlayingSpin) this.events.spinCut();
    this.showTable(state.table);
    this.round.followBetting(state.closesIn);
  }

  private showTable(table: EngineSnapshot): void {
    this.engine.restore(table);
    this.engine.selectActivePlayer(this.playerId);
  }

  private pauseTable(): void {
    if (!this.isOnline) return;
    if (!this.round.isPlayingSpin) {
      this.round.stopCountdown();
      this.engine.roundState = 'ROUND_CLEANUP';
    }
    this.events.announce('Reconnecting');
    this.events.changed();
  }

  private showReaction(playerId: string, text: string): void {
    window.clearTimeout(this.remarks.get(playerId)?.timer);
    const timer = window.setTimeout(() => {
      this.remarks.delete(playerId);
      this.events.changed();
    }, REACTION_MS);
    this.remarks.set(playerId, { text, timer });
    this.events.changed();
  }

  private clearRemarks(): void {
    for (const { timer } of this.remarks.values()) window.clearTimeout(timer);
    this.remarks.clear();
  }

  private end(reason: string): void {
    this.connection?.close();
    this.connection = null;
    storeSeat(null);
    this.clearRemarks();
    this.offline = new Set();
    if (!this.localTable) {
      this.events.failed(reason);
      return;
    }
    this.events.spinCut();
    this.engine.restore(this.localTable);
    this.localTable = null;
    this.code = '';
    this.round.stopFollowing();
    this.events.left(reason);
  }
}
