/**
 * Physics of the ball and the wheel head, without any drawing. Lengths are in wheel radii,
 * angles in radians, and times in seconds. A real wheel is about 80 cm wide, which makes
 * gravity about 24.5 wheel radii per second squared.
 *
 * The ball rolls around the track until it is too slow to stay up, falls past the deflectors
 * onto the turning wheel head, and bounces over the frets until one pocket holds it. The
 * motion is described in https://arxiv.org/abs/1204.6412.
 */

export const WHEEL_SHAPE = {
  trackR: 0.87,
  deflectorR: 0.78,
  deflectorCount: 8,
  /** Edge between the fixed bowl and the turning wheel head. */
  headR: 0.71,
  pocketOuterR: 0.56,
  pocketRestR: 0.505,
  pocketInnerR: 0.45,
} as const;

/** Seconds per simulation step. */
export const STEP = 1 / 240;
const GRAVITY = 24.5;
/** Pull towards the center on the sloped bowl. It decides how fast the ball must be to stay up. */
const BOWL_PULL = 6.3;
export const TRACK_DRAG = 0.042;
const DEFLECTOR_REACH = 0.052;
const FRET_HEIGHT = 0.03;
/** Half of the ball as it touches the frets. */
const BALL_HALF_WIDTH = 0.02;
const MAX_FLIGHT = 16;

export interface MotionState {
  headAngle: number;
  headSpeed: number;
  ballAngle: number;
  ballSpeed: number;
  ballR: number;
  ballRSpeed: number;
  /** Height above the surface. */
  ballZ: number;
  ballZSpeed: number;
}

export type BallHitKind = 'deflector' | 'fret';

export interface BallHit {
  time: number;
  kind: BallHitKind;
  /** 0 to 1. */
  strength: number;
}

export interface Flight {
  /** Recorded states, one per step: head angle, ball angle, ball radius, ball height. */
  frames: Float64Array;
  frameCount: number;
  hits: BallHit[];
  /** When the ball leaves the track. */
  dropTime: number;
  /** When the ball rests in its pocket. */
  settleTime: number;
  pocketIndex: number;
  end: MotionState;
}

export const FRAME_SIZE = 4;

export function slowHead(speed: number, dt: number): number {
  return speed * Math.exp(-0.055 * dt);
}

/** Lets the ball run until it rests. `random` stands for the small differences between throws. */
export function simulateFlight(
  start: MotionState,
  pocketCount: number,
  random: () => number,
  frames = new Float64Array(Math.ceil(MAX_FLIGHT / STEP) * FRAME_SIZE)
): Flight | null {
  const s = { ...start };
  const slice = (Math.PI * 2) / pocketCount;
  const hits: BallHit[] = [];
  const drag = TRACK_DRAG * (0.87 + random() * 0.26);
  const maxFrames = frames.length / FRAME_SIZE;
  let dropTime = -1;
  let calm = 0;
  let lastDeflector = -1;

  for (let i = 0; i < maxFrames; i += 1) {
    const time = (i + 1) * STEP;
    s.headSpeed = slowHead(s.headSpeed, STEP);
    s.headAngle += s.headSpeed * STEP;

    const onSurface = s.ballZ <= 0;
    const onHead = s.ballR < WHEEL_SHAPE.headR;
    let pull = 0;
    if (onSurface) {
      if (s.ballR > WHEEL_SHAPE.pocketOuterR) {
        // The slope gets steeper towards the center, so a falling ball keeps falling
        pull = BOWL_PULL * (WHEEL_SHAPE.trackR / s.ballR) ** 3;
      } else {
        // The pocket floor holds the ball in the middle of its depth
        pull = 90 * (s.ballR - WHEEL_SHAPE.pocketRestR) + 9 * s.ballRSpeed;
        pull += s.ballR * s.ballSpeed * s.ballSpeed;
      }
      if (onHead) {
        const grip = s.ballR > WHEEL_SHAPE.pocketOuterR ? 1.6 : 5;
        s.ballSpeed += (s.headSpeed - s.ballSpeed) * grip * STEP;
      } else {
        s.ballSpeed -= drag * s.ballSpeed * Math.abs(s.ballSpeed) * STEP;
      }
    }

    s.ballRSpeed += (s.ballR * s.ballSpeed * s.ballSpeed - pull) * STEP;
    s.ballR += s.ballRSpeed * STEP;
    if (s.ballR >= WHEEL_SHAPE.trackR) {
      s.ballR = WHEEL_SHAPE.trackR;
      s.ballRSpeed = Math.min(0, -0.3 * s.ballRSpeed);
      if (s.ballRSpeed > -0.05) s.ballRSpeed = 0;
    } else {
      s.ballSpeed -= ((2 * s.ballRSpeed * s.ballSpeed) / s.ballR) * STEP;
      if (dropTime < 0) dropTime = time;
    }
    if (s.ballR < WHEEL_SHAPE.pocketInnerR) {
      // The cone in the middle sends the ball back out
      s.ballR = WHEEL_SHAPE.pocketInnerR;
      s.ballRSpeed = Math.abs(s.ballRSpeed) * 0.45;
    }
    s.ballAngle += s.ballSpeed * STEP;

    if (s.ballZ > 0 || s.ballZSpeed > 0) {
      s.ballZSpeed -= GRAVITY * STEP;
      s.ballZ += s.ballZSpeed * STEP;
      if (s.ballZ <= 0) {
        s.ballZ = 0;
        s.ballZSpeed = s.ballZSpeed < -0.35 ? -0.4 * s.ballZSpeed : 0;
      }
    }

    if (s.ballR > WHEEL_SHAPE.headR && dropTime >= 0) {
      const spacing = (Math.PI * 2) / WHEEL_SHAPE.deflectorCount;
      const index = Math.round(s.ballAngle / spacing);
      const across = (s.ballAngle - index * spacing) * WHEEL_SHAPE.deflectorR;
      const along = s.ballR - WHEEL_SHAPE.deflectorR;
      const distance = Math.hypot(across, along);
      if (distance >= DEFLECTOR_REACH) {
        if (lastDeflector === index) lastDeflector = -1;
      } else if (lastDeflector !== index && s.ballZ < 0.05) {
        lastDeflector = index;
        const speed = hitDeflector(s, along / distance, across / distance, random);
        if (speed > 0.05) hits.push({ time, kind: 'deflector', strength: Math.min(1, speed / 2) });
      }
    }

    if (s.ballR < WHEEL_SHAPE.pocketOuterR && s.ballZ < FRET_HEIGHT) {
      const speed = hitFrets(s, slice, random);
      if (speed > 0.06) hits.push({ time, kind: 'fret', strength: Math.min(1, speed / 1.8) });
    }

    const isCalm =
      s.ballR < WHEEL_SHAPE.pocketOuterR &&
      s.ballZ === 0 &&
      Math.abs(s.ballSpeed - s.headSpeed) < 0.12 &&
      Math.abs(s.ballRSpeed) < 0.05;
    calm = isCalm ? calm + STEP : 0;

    const at = i * FRAME_SIZE;
    frames[at] = s.headAngle;
    frames[at + 1] = s.ballAngle;
    frames[at + 2] = s.ballR;
    frames[at + 3] = s.ballZ;

    if (calm > 0.3) {
      const pocketIndex = Math.round((s.ballAngle - s.headAngle) / slice);
      return {
        frames,
        frameCount: i + 1,
        hits,
        dropTime,
        settleTime: time,
        pocketIndex: ((pocketIndex % pocketCount) + pocketCount) % pocketCount,
        end: s,
      };
    }
  }
  return null;
}

/** Bounces the ball off a deflector. Returns the speed of the hit. */
function hitDeflector(
  s: MotionState,
  normalR: number,
  normalAcross: number,
  random: () => number
): number {
  // The faces of the metal diamonds send the ball in slightly different directions
  const turn = (random() - 0.5) * 1.1;
  const nr = normalR * Math.cos(turn) - normalAcross * Math.sin(turn);
  const na = normalR * Math.sin(turn) + normalAcross * Math.cos(turn);
  const across = s.ballSpeed * s.ballR;
  const into = s.ballRSpeed * nr + across * na;
  if (into >= 0) return 0;
  const bounce = 1.3 + random() * 0.3;
  s.ballRSpeed -= bounce * into * nr;
  s.ballSpeed = (across - bounce * into * na) / s.ballR;
  s.ballZSpeed += -into * (0.2 + random() * 0.45);
  return -into;
}

/** Bounces the ball off the metal walls between the pockets. Returns the speed of the hit. */
function hitFrets(s: MotionState, slice: number, random: () => number): number {
  const relative = s.ballAngle - s.headAngle;
  const center = Math.round(relative / slice) * slice;
  const room = slice / 2 - BALL_HALF_WIDTH / s.ballR;
  const offset = relative - center;
  const relativeSpeed = s.ballSpeed - s.headSpeed;
  if (Math.abs(offset) < room || offset * relativeSpeed <= 0) return 0;

  const speed = Math.abs(relativeSpeed) * s.ballR;
  if (speed > 0.3 && random() < 0.72) {
    // Fast enough to be thrown up and over the wall
    s.ballSpeed = s.headSpeed + relativeSpeed * (0.6 + random() * 0.28);
    s.ballZ = FRET_HEIGHT;
    s.ballZSpeed = speed * (0.45 + random() * 0.75);
    s.ballRSpeed += (random() - 0.35) * speed * 0.5;
  } else {
    s.ballSpeed = s.headSpeed - relativeSpeed * (0.3 + random() * 0.25);
    s.ballAngle = s.headAngle + center + Math.sign(offset) * room;
    s.ballZSpeed += speed * random() * 0.35;
    s.ballRSpeed += (random() - 0.5) * speed * 0.3;
  }
  return speed;
}

/**
 * Finds a throw that ends in the wanted pocket. The result is drawn first, by the engine. Then
 * throws with slightly different bounces are tried until one lands there on its own, so the ball
 * never has to be steered. This takes about as many tries as there are pockets.
 */
export function planFlight(
  start: MotionState,
  targetIndex: number,
  pocketCount: number,
  random: () => number = Math.random
): Flight {
  const frames = new Float64Array(Math.ceil(MAX_FLIGHT / STEP) * FRAME_SIZE);
  let last: Flight | null = null;
  for (let attempt = 0; attempt < pocketCount * 500; attempt += 1) {
    const flight = simulateFlight(start, pocketCount, random, frames);
    if (!flight) continue;
    if (flight.pocketIndex === targetIndex) return flight;
    last = flight;
  }
  // Even the rarest pocket gets about 1 in 150 throws, so this practically never happens
  throw new Error(`No throw reached pocket ${targetIndex}, last was ${last?.pocketIndex}`);
}
