import { DurableObject } from 'cloudflare:workers';
import { cryptoRandomInt } from '../src/engine/rouletteEngine';
import {
  createTableCode,
  parseClientMessage,
  parseTableCode,
  type ServerMessage,
} from '../src/online/protocol';
import { OnlineRoom, type SavedRoom } from './room';

interface Env {
  TABLES: DurableObjectNamespace<TableObject>;
  /** The pages that may connect, separated by commas, or * for any page. */
  ALLOWED_ORIGINS: string;
}

interface SocketInfo {
  code: string;
  /** Empty until the player has a seat. */
  playerId: string;
}

const STORAGE_KEY = 'room';
/** Close codes that tell the browser not to connect again. */
const REJECTED = 4000;
const REPLACED = 4001;
const MAX_MESSAGES_PER_SECOND = 30;
/** Four seats, and some room for people who are about to join or come back. */
const MAX_SOCKETS = 12;

/** One table: keeps the sockets, saves the room, and wakes it up in time. */
export class TableObject extends DurableObject<Env> {
  private room: OnlineRoom | null = null;
  private readonly rates = new WeakMap<WebSocket, { second: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    void ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<SavedRoom>(STORAGE_KEY);
      if (!saved) return;
      this.room = this.createRoom(saved);
      const ids = ctx.getWebSockets().map((socket) => getInfo(socket).playerId);
      this.room.keepConnected(new Set(ids));
    });
  }

  private createRoom(start: ConstructorParameters<typeof OnlineRoom>[0]): OnlineRoom {
    return new OnlineRoom(start, {
      send: (playerId, message) => {
        for (const socket of this.ctx.getWebSockets()) {
          if (getInfo(socket).playerId === playerId) sendMessage(socket, message);
        }
      },
    });
  }

  public override fetch(request: Request): Response {
    const url = new URL(request.url);
    const sockets = this.ctx.getWebSockets();
    if (url.searchParams.has('create') && (this.room || sockets.length > 0)) {
      return new Response('This code is taken', { status: 409 });
    }
    if (sockets.length >= MAX_SOCKETS) return new Response('Too many connections', { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    setInfo(server, { code: url.pathname.split('/').at(-1) ?? '', playerId: '' });
    return new Response(null, { status: 101, webSocket: client });
  }

  public override async webSocketMessage(
    socket: WebSocket,
    data: string | ArrayBuffer
  ): Promise<void> {
    const message = typeof data === 'string' ? parseClientMessage(data) : null;
    if (!message || this.isTooFast(socket)) {
      reject(socket, 'The table did not understand this browser. Reload the page.');
      return;
    }
    const { code, playerId } = getInfo(socket);
    if (message.type === 'create' || message.type === 'join') {
      if (playerId !== '') return;
      if (message.type === 'create') {
        if (this.room) {
          reject(socket, 'This table exists already.');
          return;
        }
        this.room = this.createRoom(message.rules);
      }
      if (!this.room) {
        reject(socket, 'There is no table with this code.');
        return;
      }
      const seat = this.room.join(message);
      if ('error' in seat) {
        reject(socket, seat.error);
        return;
      }
      for (const other of this.ctx.getWebSockets()) {
        if (other === socket || getInfo(other).playerId !== seat.playerId) continue;
        setInfo(other, { code, playerId: '' });
        other.close(REPLACED, 'Opened in another tab');
      }
      setInfo(socket, { code, playerId: seat.playerId });
      sendMessage(socket, { type: 'welcome', code, ...seat });
      this.room.broadcastState();
    } else if (playerId !== '' && this.room) {
      this.room.handle(playerId, message);
      if (message.type === 'leave') setInfo(socket, { code, playerId: '' });
    }
    await this.save();
  }

  public override async webSocketClose(socket: WebSocket): Promise<void> {
    const { code, playerId } = getInfo(socket);
    setInfo(socket, { code, playerId: '' });
    if (playerId === '' || !this.room) return;
    this.room.disconnect(playerId);
    await this.save();
  }

  public override async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket);
  }

  public override async alarm(): Promise<void> {
    this.room?.tick();
    await this.save();
  }

  private async save(): Promise<void> {
    if (!this.room) return;
    if (this.room.isExpired) {
      this.room = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    await this.ctx.storage.put(STORAGE_KEY, this.room.toJSON());
    const { nextTick } = this.room;
    if (nextTick === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(nextTick);
  }

  private isTooFast(socket: WebSocket): boolean {
    const second = Math.floor(Date.now() / 1000);
    const rate = this.rates.get(socket);
    const count = rate?.second === second ? rate.count + 1 : 1;
    this.rates.set(socket, { second, count });
    return count > MAX_MESSAGES_PER_SECOND;
  }
}

function getInfo(socket: WebSocket): SocketInfo {
  // Only setInfo() writes it
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (socket.deserializeAttachment() as SocketInfo | null) ?? { code: '', playerId: '' };
}

function setInfo(socket: WebSocket, info: SocketInfo): void {
  socket.serializeAttachment(info);
}

function sendMessage(socket: WebSocket, message: ServerMessage): void {
  try {
    socket.send(JSON.stringify(message));
  } catch {
    // The socket is closing. webSocketClose() follows.
  }
}

function reject(socket: WebSocket, text: string): void {
  sendMessage(socket, { type: 'rejected', text });
  socket.close(REJECTED, 'Rejected');
}

function isAllowedOrigin(origin: string | null, allowed: string): boolean {
  const origins = new Set(allowed.split(',').map((entry) => entry.trim()));
  return origins.has('*') || (origin !== null && origins.has(origin));
}

/** `/tables/new` opens a new table, and `/tables/ABCDE` goes to an existing one. */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, name] = /^\/tables\/(\w+)$/.exec(url.pathname) ?? [];
    if (!name) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    if (!isAllowedOrigin(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) {
      return new Response('This page may not connect', { status: 403 });
    }
    const connect = (code: string, query = '') =>
      env.TABLES.getByName(code).fetch(
        new Request(`${url.origin}/tables/${code}${query}`, request)
      );
    if (name !== 'new') {
      const code = parseTableCode(name);
      return code ? connect(code) : new Response('Not found', { status: 404 });
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      // One after the other, because most of the time the first code is free
      // oxlint-disable-next-line no-await-in-loop
      const response = await connect(createTableCode(cryptoRandomInt), '?create');
      if (response.status !== 409) return response;
    }
    return new Response('No free table', { status: 503 });
  },
} satisfies ExportedHandler<Env>;
