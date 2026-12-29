import { describe, expect, it } from 'vite-plus/test';
import { type OnlineRules, type PlayMessage, type ServerMessage } from '../src/online/protocol';
import { EMPTY_TABLE_MS, OnlineRoom, SPIN_LIMIT_MS, type SavedRoom } from './room';

const RULES: OnlineRules = {
  variant: 'european',
  zeroRule: 'none',
  luckyNumbers: false,
  tableMin: 1,
  tableMax: 1000,
};

function createTable(rules: Partial<OnlineRules> = {}) {
  /** Pockets 0, 1, and 2 of the wheel are 0, 32 red, and 15 black. */
  const world = { now: 1_000_000, pocket: 1, tokens: 0 };
  const inbox = new Map<string, ServerMessage[]>();
  const options = {
    send: (id: string, message: ServerMessage) => {
      inbox.set(id, [...(inbox.get(id) ?? []), message]);
    },
    now: () => world.now,
    rng: () => world.pocket,
    createToken: () => {
      world.tokens += 1;
      return `token-${world.tokens}`;
    },
  };
  const table = { room: new OnlineRoom({ ...RULES, ...rules }, options) };
  let n = 0;
  const act = (id: string, message: PlayMessage) => {
    n += 1;
    table.room.handle(id, { ...message, n });
    return n;
  };
  const getMessages = <T extends ServerMessage['type']>(id: string, type: T) =>
    (inbox.get(id) ?? []).filter(
      (message): message is Extract<ServerMessage, { type: T }> => message.type === type
    );
  return {
    table,
    world,
    act,
    join: (name: string, token?: string) => table.room.join({ type: 'join', name, token, n: 1 }),
    bet: (id: string, spot: string, stake: number) =>
      act(id, { type: 'place', bets: [{ spot, stake }], asOne: false }),
    getMessages,
    getState: (id: string) => getMessages(id, 'state').at(-1)!,
    getBalances: (id: string) =>
      getMessages(id, 'state')
        .at(-1)!
        .table.players.map((p) => p.balance),
    /** Goes to the next time at which the table wants to do something. */
    passTime: () => {
      world.now = table.room.nextTick ?? world.now;
      table.room.tick();
    },
    restart: () => {
      const saved: SavedRoom = structuredClone(table.room.toJSON());
      table.room = new OnlineRoom(saved, options);
    },
  };
}

describe('online table', () => {
  it('has four seats with equal chips', () => {
    const { join, table, getState } = createTable();
    expect(['Ann', '  ', 'C', 'D'].map((name) => join(name))).toMatchObject([
      { playerId: 'p1' },
      { playerId: 'p2' },
      { playerId: 'p3' },
      { playerId: 'p4' },
    ]);
    expect(join('E')).toEqual({ error: 'This table is full.' });
    table.room.broadcastState();
    // Otherwise the browser would take this state for an old one
    expect(getState('p1').ack).toBe(1);
    const { players } = getState('p1').table;
    expect(players.map((p) => p.name)).toEqual(['Ann', 'Player 2', 'C', 'D']);
    expect(players.every((p) => p.balance === 1000)).toBe(true);
  });

  it('spins after the shared countdown and pays every player', () => {
    const { join, bet, getState, getMessages, getBalances, passTime, act, world } = createTable();
    join('Ann');
    join('Ben');
    bet('p1', 'red', 10);
    expect(getState('p2')).toMatchObject({ phase: 'betting', closesIn: 20_000 });
    world.now += 5000;
    bet('p2', 'black', 30);
    expect(getState('p1').closesIn).toBe(15_000);
    expect(getMessages('p1', 'spin')).toHaveLength(0);

    passTime();
    for (const id of ['p1', 'p2']) {
      const [spin] = getMessages(id, 'spin');
      expect(spin.pocket).toBe(32);
      expect(spin.table.bets).toHaveLength(2);
      expect(spin.table.lastSettlement).toBeNull();
    }
    act('p1', { type: 'done' });
    expect(getState('p1').table.bets).toHaveLength(2);
    act('p2', { type: 'done' });
    expect(getState('p1')).toMatchObject({ phase: 'betting', closesIn: null });
    expect(getBalances('p1')).toEqual([1010, 970]);
  });

  it('never tells the result before betting is closed', () => {
    const { join, bet, getMessages } = createTable({ luckyNumbers: true });
    join('Ann');
    bet('p1', 'red', 10);
    for (const { table } of getMessages('p1', 'state')) {
      expect(table.winningPocket).toBeNull();
      expect(table.luckyNumbers).toEqual([]);
    }
  });

  it('spins at once when everyone who is here is ready', () => {
    const { join, bet, act, table, getMessages } = createTable();
    join('Ann');
    join('Ben');
    join('Gone');
    table.room.disconnect('p3');
    bet('p1', 'red', 10);
    act('p1', { type: 'ready' });
    act('p2', { type: 'ready' });
    expect(getMessages('p1', 'spin')).toHaveLength(1);
  });

  it('asks again after a changed bet, and does not spin an empty table', () => {
    const { join, bet, act, getMessages } = createTable();
    join('Ann');
    act('p1', { type: 'ready' });
    expect(getMessages('p1', 'error').at(-1)?.text).toContain('at least one bet');
    join('Ben');
    bet('p1', 'red', 10);
    act('p1', { type: 'ready' });
    bet('p1', 'red', 10);
    act('p2', { type: 'ready' });
    expect(getMessages('p1', 'spin')).toHaveLength(0);
  });

  it('refuses bets that break the rules, and bets during a spin', () => {
    const { join, bet, act, getMessages, getBalances, getState } = createTable();
    join('Ann');
    bet('p1', 'moon', 5);
    bet('p1', 'red', 1001);
    expect(getMessages('p1', 'error')).toHaveLength(2);
    expect(getBalances('p1')).toEqual([1000]);
    const n = bet('p1', 'red', 5);
    expect(getState('p1').ack).toBe(n);
    act('p1', { type: 'ready' });
    bet('p1', 'straight-32', 5);
    expect(getMessages('p1', 'error').at(-1)?.text).toBe('Betting is closed.');
    act('p1', { type: 'done' });
    expect(getBalances('p1')).toEqual([1005]);
  });

  it('changes only the bets of the player who asks', () => {
    const { join, bet, act, getState } = createTable();
    join('Ann');
    join('Ben');
    bet('p1', 'red', 10);
    bet('p2', 'black', 20);
    act('p1', { type: 'double' });
    act('p1', { type: 'undo' });
    act('p1', { type: 'clear' });
    expect(getState('p1').table.bets.map((b) => [b.playerId, b.stake])).toEqual([['p2', 20]]);
  });

  it('keeps the seat and the bets of a player who comes back with the token', () => {
    const { join, bet, table, getState } = createTable();
    join('Ann');
    join('Ben');
    bet('p1', 'red', 10);
    table.room.disconnect('p1');
    expect(getState('p2').offline).toEqual(['p1']);
    expect(join('Ann', 'token-1')).toEqual({ playerId: 'p1', token: 'token-1' });
    table.room.broadcastState();
    expect(getState('p1')).toMatchObject({ offline: [], table: { bets: [{ stake: 10 }] } });
    expect(join('Thief', 'token-x')).toMatchObject({ playerId: 'p3' });
  });

  it('gives the seat of an absent player away only when the table is full', () => {
    const { join, table } = createTable();
    for (const name of ['A', 'B', 'C']) join(name);
    table.room.disconnect('p2');
    expect(join('D')).toMatchObject({ playerId: 'p4' });
    expect(join('E')).toMatchObject({ playerId: 'p2' });
    expect(join('B', 'token-2')).toEqual({ error: 'This table is full.' });
  });

  it('does not wait for a player who leaves or never finishes', () => {
    const { join, bet, act, passTime, getState, world } = createTable();
    join('Ann');
    join('Ben');
    bet('p1', 'red', 10);
    passTime();
    act('p1', { type: 'done' });
    act('p2', { type: 'leave' });
    expect(getState('p1')).toMatchObject({ phase: 'betting', offline: [] });
    expect(getState('p1').table.players).toHaveLength(1);

    bet('p1', 'red', 10);
    passTime();
    const spunAt = world.now;
    passTime();
    expect(world.now - spunAt).toBe(SPIN_LIMIT_MS);
    expect(getState('p1').phase).toBe('betting');
  });

  it('gives new chips to a player without money, but not while a bet is in prison', () => {
    const { join, bet, act, world, getBalances, getMessages } = createTable({
      zeroRule: 'enPrison',
    });
    join('Ann');
    bet('p1', 'red', 1000);
    world.pocket = 0;
    act('p1', { type: 'ready' });
    act('p1', { type: 'done' });
    expect(getBalances('p1')).toEqual([0]);
    world.pocket = 2;
    act('p1', { type: 'ready' });
    act('p1', { type: 'done' });
    expect(getBalances('p1')).toEqual([1000]);
    expect(getMessages('p1', 'notice')).toHaveLength(1);
  });

  it('passes reactions on, but not too many', () => {
    const { join, act, world, getMessages } = createTable();
    join('Ann');
    join('Ben');
    act('p1', { type: 'react', reaction: 'luck' });
    act('p1', { type: 'react', reaction: 'ouch' });
    world.now += 2000;
    act('p1', { type: 'react', reaction: 'more' });
    expect(getMessages('p2', 'reaction').map((m) => m.reaction)).toEqual(['luck', 'more']);
  });

  it('goes on after the server restarts in the middle of betting or a spin', () => {
    const { table, join, bet, restart, passTime, act, getMessages, getBalances } = createTable();
    join('Ann');
    join('Ben');
    bet('p1', 'red', 10);
    restart();
    table.room.keepConnected(new Set(['p1']));
    passTime();
    expect(getMessages('p1', 'spin')).toHaveLength(1);
    restart();
    act('p1', { type: 'done' });
    expect(getBalances('p1')).toEqual([1010, 1000]);
  });

  it('is deleted some time after the last player is gone', () => {
    const { table, join, world } = createTable();
    join('Ann');
    expect(table.room.nextTick).toBeNull();
    table.room.disconnect('p1');
    expect(table.room.nextTick).toBe(world.now + EMPTY_TABLE_MS);
    expect(table.room.isExpired).toBe(false);
    world.now += EMPTY_TABLE_MS;
    expect(table.room.isExpired).toBe(true);
  });
});
