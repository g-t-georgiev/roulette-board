import { describe, expect, it } from 'vite-plus/test';
import { Wheel } from './wheel';
import { FRAME_SIZE, planFlight, WHEEL_SHAPE, type MotionState } from './wheelPhysics';

/** Repeatable random numbers (mulberry32), so that a failure can be reproduced. */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const THROW: MotionState = {
  headAngle: 0.3,
  headSpeed: 2.2,
  ballAngle: -1.5,
  ballSpeed: -9.5,
  ballR: WHEEL_SHAPE.trackR,
  ballRSpeed: 0,
  ballZ: 0,
  ballZSpeed: 0,
};

function getPocketUnderBall(wheel: Wheel, pocketCount: number): number {
  const pockets = ((wheel.ballAngle - wheel.headAngle) / (Math.PI * 2)) * pocketCount;
  return ((Math.round(pockets) % pocketCount) + pocketCount) % pocketCount;
}

function createWheel(seed = 1) {
  const clock = { now: 0 };
  return { clock, wheel: new Wheel(() => clock.now, createRandom(seed)) };
}

/** Plays one whole spin with the given time between frames. */
const playAt = (frameTime: number) => {
  const { clock, wheel } = createWheel(7);
  const runUntil = (end: number) => {
    while (clock.now + frameTime < end) {
      clock.now += frameTime;
      wheel.advance();
    }
    clock.now = end;
    wheel.advance();
  };
  wheel.turnBy(0.2);
  wheel.release(5);
  runUntil(2);
  wheel.launch();
  runUntil(2.55);
  const { settle } = wheel.land(20, 37);
  runUntil(2.55 + settle + 1);
  return [settle, wheel.headAngle, wheel.ballAngle];
};

const playAtRate = (rate: number) => {
  const { clock, wheel } = createWheel();
  wheel.spinRate = rate;
  wheel.launch();
  const { drop, settle } = wheel.land(8, 37);
  expect(wheel.timeToDrop).toBeCloseTo(drop);
  clock.now = settle + 0.01;
  wheel.advance();
  expect(wheel.ballState).toBe('resting');
  // The idle wheel is not faster
  const angle = wheel.headAngle;
  clock.now += 20;
  for (let i = 0; i < 20; i += 1) wheel.advance();
  const before = wheel.headAngle;
  clock.now += 1;
  wheel.advance();
  expect(angle).not.toBe(before);
  return { settle, idle: Math.abs(wheel.headAngle - before) };
};

describe('ball physics', () => {
  it.each([37, 38])('reaches every pocket of a wheel with %i pockets', (pocketCount) => {
    const random = createRandom(pocketCount);
    for (let target = 0; target < pocketCount; target += 1) {
      const flight = planFlight(THROW, target, pocketCount, random);
      expect(flight.pocketIndex).toBe(target);
      expect(flight.settleTime).toBeGreaterThan(5);
      expect(flight.settleTime).toBeLessThan(14);
      expect(flight.dropTime).toBeLessThan(flight.settleTime);
      expect(flight.hits.length).toBeGreaterThan(0);
    }
  });

  it('moves the ball without jumps and keeps it inside the wheel', () => {
    const { frames, frameCount } = planFlight(THROW, 5, 37, createRandom(1));
    for (let i = 1; i < frameCount; i += 1) {
      const at = i * FRAME_SIZE;
      expect(Math.abs(frames[at + 1] - frames[at + 1 - FRAME_SIZE])).toBeLessThan(0.08);
      expect(Math.abs(frames[at + 2] - frames[at + 2 - FRAME_SIZE])).toBeLessThan(0.03);
      expect(frames[at + 2]).toBeGreaterThanOrEqual(WHEEL_SHAPE.pocketInnerR);
      expect(frames[at + 2]).toBeLessThanOrEqual(WHEEL_SHAPE.trackR);
    }
  });
});

describe('wheel', () => {
  it('rests in the drawn pocket and keeps turning with it', () => {
    const { clock, wheel } = createWheel();
    wheel.launch();
    clock.now = 0.55;
    const { settle } = wheel.land(12, 37);
    clock.now += settle / 2;
    wheel.advance();
    expect(wheel.ballState).toBe('flying');
    clock.now += settle;
    wheel.advance();
    expect(wheel.ballState).toBe('resting');
    expect(getPocketUnderBall(wheel, 37)).toBe(12);

    const angle = wheel.headAngle;
    clock.now += 5;
    wheel.advance();
    expect(wheel.headAngle).not.toBe(angle);
    expect(getPocketUnderBall(wheel, 37)).toBe(12);
  });

  it('shows the drawn pocket right away when the spin is skipped', () => {
    const { wheel } = createWheel();
    wheel.launch();
    wheel.land(30, 38);
    wheel.finish();
    expect(wheel.ballState).toBe('resting');
    expect(getPocketUnderBall(wheel, 38)).toBe(30);
  });

  it('throws the ball against the direction in which the player turned the wheel', () => {
    const { clock, wheel } = createWheel();
    wheel.turnBy(-0.5);
    wheel.release(-6);
    clock.now = 0.1;
    wheel.advance();
    expect(wheel.headAngle).toBeLessThan(-0.5);

    wheel.launch();
    const { headAngle, ballAngle } = wheel;
    clock.now = 0.3;
    wheel.advance();
    expect(wheel.headAngle).toBeLessThan(headAngle);
    expect(wheel.ballAngle).toBeGreaterThan(ballAngle);
    wheel.land(3, 37);
    wheel.finish();
    expect(getPocketUnderBall(wheel, 37)).toBe(3);
  });

  it('moves the same way at every frame rate', () => {
    const at60 = playAt(1 / 60);
    for (const other of [playAt(1 / 24), playAt(1 / 144)]) {
      other.forEach((value, i) => expect(value).toBeCloseTo(at60[i], 6));
    }
  });

  it('rolls slower and slower, and stops rolling in the pocket', () => {
    const { clock, wheel } = createWheel();
    expect(wheel.rollingSpeed).toBe(0);
    wheel.launch();
    const { drop, settle } = wheel.land(8, 37);
    let last = wheel.rollingSpeed;
    expect(last).toBeGreaterThan(1);
    for (let time = 0.5; time < drop; time += 0.5) {
      clock.now = time;
      wheel.advance();
      expect(wheel.rollingSpeed).toBeLessThan(last);
      expect(wheel.rollingSpeed).toBeGreaterThan(0);
      last = wheel.rollingSpeed;
    }
    clock.now = settle + 0.1;
    wheel.advance();
    expect(wheel.rollingSpeed).toBe(0);
  });

  it('plays the same spin in less time at a higher rate', () => {
    const normal = playAtRate(1);
    const fast = playAtRate(2);
    expect(fast.settle).toBeCloseTo(normal.settle / 2);
    expect(fast.idle).toBeCloseTo(normal.idle, 1);
  });
});
