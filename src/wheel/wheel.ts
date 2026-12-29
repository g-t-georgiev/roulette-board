import {
  FRAME_SIZE,
  FRAME_STEP,
  planFlight,
  slowHead,
  WHEEL_SHAPE,
  type BallHit,
  type Flight,
  type MotionState,
} from './wheelPhysics';

const IDLE_SPEED = 0.14;
const MIN_SPIN_SPEED = 2;
const MAX_SPIN_SPEED = 3.4;
const MAX_FLICK_SPEED = 9;

export interface FlightTimes {
  /** Seconds from now until the ball leaves the track. */
  drop: number;
  /** Seconds from now until the ball rests. */
  settle: number;
}

/** The moving wheel: turns the head, throws the ball, and plays the planned flight. */
export class Wheel {
  public headAngle = 0;
  public ballAngle = 0;
  public ballR: number = WHEEL_SHAPE.trackR;
  public ballZ = 0;
  public ballState: 'hidden' | 'flying' | 'resting' = 'hidden';

  private headSpeed = IDLE_SPEED;
  private ballSpeed = 0;
  private lastTime: number;
  private isHeld = false;
  private flight: Flight | null = null;
  private flightStart = 0;
  private nextHit = 0;

  /** `now` returns seconds. */
  constructor(
    private readonly now: () => number = () => performance.now() / 1000,
    private readonly random: () => number = Math.random
  ) {
    this.lastTime = now();
  }

  /** Moves everything to the current time and returns the ball hits since the last call. */
  public advance(): BallHit[] {
    const now = this.now();
    const dt = Math.max(0, now - this.lastTime);
    this.lastTime = now;

    if (this.flight) return this.playFlight(this.flight, now - this.flightStart);
    if (this.isHeld) return [];

    const headBefore = this.headAngle;
    if (this.ballState === 'flying') {
      this.headSpeed = slowHead(this.headSpeed, dt);
      this.ballAngle += this.ballSpeed * dt;
    } else {
      // Between rounds the wheel slows down to a gentle drift
      const idle = Math.sign(this.headSpeed || 1) * IDLE_SPEED;
      this.headSpeed = idle + (this.headSpeed - idle) * Math.exp(-0.7 * dt);
    }
    this.headAngle += this.headSpeed * dt;
    if (this.ballState === 'resting') this.ballAngle += this.headAngle - headBefore;
    return [];
  }

  /** Spins the head, keeping its direction, and throws the ball the other way. */
  public launch(): void {
    this.advance();
    this.isHeld = false;
    const direction = Math.sign(this.headSpeed || 1);
    const speed = Math.min(MAX_SPIN_SPEED, Math.max(MIN_SPIN_SPEED, Math.abs(this.headSpeed)));
    this.headSpeed = direction * (speed + this.random() * 0.4);
    this.ballSpeed = -direction * (8.5 + this.random() * 2.5);
    this.ballAngle = -Math.PI / 2;
    this.ballR = WHEEL_SHAPE.trackR;
    this.ballZ = 0;
    this.ballState = 'flying';
    this.flight = null;
  }

  /** Plans the rest of the throw so that the ball ends in the given pocket. */
  public land(pocketIndex: number, pocketCount: number): FlightTimes {
    this.advance();
    const start: MotionState = {
      headAngle: this.headAngle,
      headSpeed: this.headSpeed,
      ballAngle: this.ballAngle,
      ballSpeed: this.ballSpeed,
      ballR: this.ballR,
      ballRSpeed: 0,
      ballZ: 0,
      ballZSpeed: 0,
    };
    this.flight = planFlight(start, pocketIndex, pocketCount, this.random);
    this.flightStart = this.now();
    this.nextHit = 0;
    return { drop: this.flight.dropTime, settle: this.flight.settleTime };
  }

  /** Jumps to the end of the planned flight. */
  public finish(): void {
    if (this.flight) this.playFlight(this.flight, Infinity);
  }

  public hideBall(): void {
    this.flight = null;
    this.ballState = 'hidden';
  }

  /** Turns the head by hand. Only between rounds. */
  public turnBy(angle: number): void {
    if (this.ballState === 'flying') return;
    this.isHeld = true;
    this.headAngle += angle;
    if (this.ballState === 'resting') this.ballAngle += angle;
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
    const position = Math.min(time / FRAME_STEP, flight.frameCount) - 1;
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

    const hits: BallHit[] = [];
    while (this.nextHit < flight.hits.length && flight.hits[this.nextHit].time <= time) {
      hits.push(flight.hits[this.nextHit]);
      this.nextHit += 1;
    }
    if (position >= flight.frameCount - 1) {
      this.headSpeed = flight.end.headSpeed;
      this.ballState = 'resting';
      this.flight = null;
    }
    return hits;
  }
}
