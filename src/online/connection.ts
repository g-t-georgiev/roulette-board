import {
  type ClientMessage,
  type JoinMessage,
  type PlayMessage,
  type ServerMessage,
} from './protocol';

const PING_MS = 20_000;
/** The connection counts as lost when nothing comes back in this time. */
const PONG_MS = 8000;
const RETRY_MS = [500, 1000, 2000, 4000, 8000, 8000, 8000, 8000, 8000, 8000] as const;
/** The same number as in server/worker.ts. */
const REPLACED = 4001;

export interface ConnectionEvents {
  message: (message: ServerMessage) => void;
  /** The connection is lost, and it is being restored. */
  lost: () => void;
  /** The connection is over for good. */
  ended: (reason: string) => void;
}

/** A WebSocket to one table that comes back by itself after a break. */
export class TableConnection {
  private socket: WebSocket | null = null;
  private seat: { code: string; token: string } | null = null;
  private attempt = 0;
  private sent = 0;
  private pingTimer = 0;
  private pongTimer = 0;
  private retryTimer = 0;
  private isOver = false;

  constructor(
    private readonly serverUrl: string,
    private readonly first: JoinMessage,
    /** Empty to open a new table. */
    private readonly code: string,
    private readonly events: ConnectionEvents
  ) {
    this.connect();
  }

  /** The number of the last message. States that do not include it are out of date. */
  public get lastSent(): number {
    return this.sent;
  }

  public send(message: PlayMessage): void {
    this.post(message);
  }

  public close(): void {
    this.isOver = true;
    this.stopTimers();
    this.socket?.close();
  }

  private connect(): void {
    const code = this.seat?.code ?? this.code;
    const socket = new WebSocket(`${this.serverUrl}/tables/${code || 'new'}`);
    this.socket = socket;
    this.sent = 0;
    const isCurrent = () => !this.isOver && this.socket === socket;
    // A server that does not answer at all
    this.pongTimer = window.setTimeout(() => this.drop(socket), PONG_MS);

    socket.addEventListener('open', () => {
      if (!isCurrent()) return;
      const { name } = this.first;
      this.post(this.seat ? { type: 'join', name, token: this.seat.token } : this.first);
    });
    socket.addEventListener('message', ({ data }) => {
      if (!isCurrent()) return;
      window.clearTimeout(this.pongTimer);
      if (data === 'pong') return;
      // Our own server sends it, in the format of protocol.ts
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'rejected') {
        this.end(message.text);
        return;
      }
      if (message.type === 'welcome') {
        this.seat = message;
        this.attempt = 0;
        this.startPing();
      }
      this.events.message(message);
    });
    socket.addEventListener('close', ({ code: reason }) => {
      if (!isCurrent()) return;
      if (reason === REPLACED) this.end('This seat was opened in another tab.');
      else this.retry();
    });
  }

  private post(message: JoinMessage | PlayMessage): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.sent += 1;
    const numbered: ClientMessage = { ...message, n: this.sent };
    this.socket.send(JSON.stringify(numbered));
  }

  private startPing(): void {
    window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      const { socket } = this;
      if (socket?.readyState !== WebSocket.OPEN) return;
      socket.send('ping');
      window.clearTimeout(this.pongTimer);
      this.pongTimer = window.setTimeout(() => this.drop(socket), PONG_MS);
    }, PING_MS);
  }

  /** Does not wait for the close event, which can take minutes on a dead connection. */
  private drop(socket: WebSocket): void {
    if (this.isOver || this.socket !== socket) return;
    this.retry();
    socket.close();
  }

  private retry(): void {
    this.stopTimers();
    this.socket = null;
    if (!this.seat) {
      this.end('The table server does not answer.');
      return;
    }
    if (this.attempt >= RETRY_MS.length) {
      this.end('The connection to the table was lost.');
      return;
    }
    this.events.lost();
    this.retryTimer = window.setTimeout(() => this.connect(), RETRY_MS[this.attempt]);
    this.attempt += 1;
  }

  private end(reason: string): void {
    this.close();
    this.events.ended(reason);
  }

  private stopTimers(): void {
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.pongTimer);
    window.clearTimeout(this.retryTimer);
  }
}
