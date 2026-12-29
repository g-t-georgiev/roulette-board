import {
  FRAME_SIZE,
  planFlight,
  slowHead,
  STEP,
  TRACK_DRAG,
  WHEEL_SHAPE,
  type BallHit,
  type Flight,
  type MotionState,
} from './wheelPhysics';

const IDLE_SPEED = 0.14;
const MIN_SPIN_SPEED = 2;
const MAX_SPIN_SPEED = 3.4;
const MAX_FLICK_SPEED = 9;
/** After a longer break, e.g. in a background tab, the wheel just goes on from where it was. */
const MAX_CATCH_UP = 5;

export interface FlightTimes {
  /** Seconds from now until the ball leaves the track. */
  drop: number;
  /** Seconds from now until the ball rests. */
  settle: number;
}

/**
 * The moving wheel: turns the head, throws the ball, and plays the planned flight.
 *
 * All motion runs in fixed steps, so it does not depend on the frame rate. The public values are
 * blended between two steps to stay smooth on any screen.
 */
export class Wheel {
  public headAngle = 0;
  public ballAngle = 0;
  public ballR: number = WHEEL_SHAPE.trackR;
  public ballZ = 0;
  public ballState: 'hidden' | 'flying' | 'resting' = 'hidden';

  private headSpeed = IDLE_SPEED;
  private ballSpeed = 0;
  /** The time that the simulation has reached. It is at most one step behind the clock. */
  private simTime: number;
  private headBase = 0;
  private ballBase = 0;
  private isHeld = false;
  private flight: Flight | null = null;
  private flightStart = 0;
  private nextHit = 0;

  /** How much faster than real time the next spins run. */
  public spinRate = 1;
  private rate = 1;
  private clockStart: number;
  private simStart: number;

  /** `clock` returns seconds. */
  constructor(
    private readonly clock: () => number = () => performance.now() / 1000,
    private readonly random: () => number = Math.random
  ) {
    this.clockStart = clock();
    this.simStart = this.clockStart;
    this.simTime = this.clockStart;
  }

  /** The time of the simulation. It runs faster than the clock during a fast spin. */
  private now(): number {
    return this.simStart + (this.clock() - this.clockStart) * this.rate;
  }

  private setRate(rate: number): void {
    this.simStart = this.now();
    this.clockStart = this.clock();
    this.rate = rate;
  }

  /** Moves everything to the current time and returns the ball hits since the last call. */
  public advance(): BallHit[] {
    const now = this.now();
    if (this.flight) return this.playFlight(this.flight, now - this.flightStart);

    if (now - this.simTime > MAX_CATCH_UP) this.simTime = now - MAX_CATCH_UP;
    while (this.simTime + STEP <= now) {
      this.simTime += STEP;
      this.step();
    }
    this.show(Math.max(0, now - this.simTime));
    return [];
  }

  private step(): void {
    if (this.isHeld) return;
    if (this.ballState === 'flying') {
      this.headSpeed = slowHead(this.headSpeed, STEP);
      this.ballSpeed -= TRACK_DRAG * this.ballSpeed * Math.abs(this.ballSpeed) * STEP;
      this.ballBase += this.ballSpeed * STEP;
    } else {
      // Between rounds the wheel slows down to a gentle drift
      const idle = Math.sign(this.headSpeed || 1) * IDLE_SPEED;
      this.headSpeed = idle + (this.headSpeed - idle) * Math.exp(-0.7 * STEP);
      if (this.ballState === 'resting') this.ballBase += this.headSpeed * STEP;
    }
    this.headBase += this.headSpeed * STEP;
  }

  /** Sets the visible angles, a part of a step after the simulated ones. */
  private show(ahead: number): void {
    const headAhead = this.isHeld ? 0 : this.headSpeed * ahead;
    this.headAngle = this.headBase + headAhead;
    if (this.ballState === 'flying') {
      this.ballAngle = this.ballBase + this.ballSpeed * ahead;
    } else {
      this.ballAngle = this.ballBase + headAhead;
    }
  }

  /** Spins the head, keeping its direction, and throws the ball the other way. */
  public launch(): void {
    this.advance();
    this.setRate(this.spinRate);
    this.isHeld = false;
    const direction = Math.sign(this.headSpeed || 1);
    const speed = Math.min(MAX_SPIN_SPEED, Math.max(MIN_SPIN_SPEED, Math.abs(this.headSpeed)));
    this.headSpeed = direction * (speed + this.random() * 0.4);
    this.ballSpeed = -direction * (8.5 + this.random() * 2.5);
    this.ballBase = -Math.PI / 2;
    this.ballR = WHEEL_SHAPE.trackR;
    this.ballZ = 0;
    this.ballState = 'flying';
    this.flight = null;
    this.show(0);
  }

  /** Plans the rest of the throw so that the ball ends in the given pocket. */
  public land(pocketIndex: number, pocketCount: number): FlightTimes {
    this.advance();
    const start: MotionState = {
      headAngle: this.headBase,
      headSpeed: this.headSpeed,
      ballAngle: this.ballBase,
      ballSpeed: this.ballSpeed,
      ballR: this.ballR,
      ballRSpeed: 0,
      ballZ: 0,
      ballZSpeed: 0,
    };
    this.flight = planFlight(start, pocketIndex, pocketCount, this.random);
    this.flightStart = this.simTime;
    this.nextHit = 0;
    const { dropTime, settleTime } = this.flight;
    return { drop: dropTime / this.rate, settle: settleTime / this.rate };
  }

  /** Turns per second while the ball rolls on the fixed part of the wheel, otherwise 0. */
  public get rollingSpeed(): number {
    const isRolling =
      this.ballState === 'flying' && this.ballZ === 0 && this.ballR > WHEEL_SHAPE.headR;
    return isRolling ? Math.abs(this.ballSpeed) / (Math.PI * 2) : 0;
  }

  /** Seconds until the ball leaves the track, negative after that. Null without a planned flight. */
  public get timeToDrop(): number | null {
    return this.flight ? (this.flightStart + this.flight.dropTime - this.now()) / this.rate : null;
  }

  /** Jumps to the end of the planned flight. */
  public finish(): void {
    if (this.flight) this.playFlight(this.flight, Infinity);
  }

  public hideBall(): void {
    this.setRate(1);
    this.flight = null;
    this.ballState = 'hidden';
  }

  /** Turns the head by hand. Only between rounds. */
  public turnBy(angle: number): void {
    if (this.ballState === 'flying') return;
    this.isHeld = true;
    this.headBase += angle;
    this.ballBase += angle;
    this.show(0);
  }

  /** Lets go of the head with the given speed. */
  public release(speed: number): void {
    if (!this.isHeld) return;
    this.isHeld = false;
    if (speed !== 0) {
      this.headSpeed = Math.max(-MAX_FLICK_SPEED, Math.min(MAX_FLICK_SPEED, speed));
    }
  }

  private playFlight(flight: Flight, time: number): BallHit[] {
    const position = Math.min(time / STEP, flight.frameCount) - 1;
    if (position < 0) return [];
    const index = Math.floor(position);
    const next = Math.min(index + 1, flight.frameCount - 1);
    const at = (field: number) => {
      const from = flight.frames[index * FRAME_SIZE + field];
      return from + (flight.frames[next * FRAME_SIZE + field] - from) * (position - index);
    };
    this.headAngle = at(0);
    this.ballAngle = at(1);
    this.ballR = at(2);
    this.ballZ = at(3);
    if (index > 0) {
      const before = flight.frames[(index - 1) * FRAME_SIZE + 1];
      this.ballSpeed = (flight.frames[index * FRAME_SIZE + 1] - before) / STEP;
    }

    const hits: BallHit[] = [];
    while (this.nextHit < flight.hits.length && flight.hits[this.nextHit].time <= time) {
      hits.push(flight.hits[this.nextHit]);
      this.nextHit += 1;
    }
    if (position >= flight.frameCount - 1) {
      this.headSpeed = flight.end.headSpeed;
      this.headBase = flight.end.headAngle;
      this.ballBase = flight.end.ballAngle;
      this.simTime = Math.min(this.now(), this.flightStart + flight.settleTime);
      this.setRate(1);
      this.ballState = 'resting';
      this.flight = null;
    }
    return hits;
  }
}
