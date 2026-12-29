import {
  type DrawnResult,
  type Player,
  type PocketValue,
  type RouletteGameEngine,
} from '../engine/rouletteEngine';
import { type FlightTimes } from '../wheel/wheel';
import { placeBotBets } from './bots';
import { BETTING_SECONDS } from './seats';
import { describeLuckyNumbers, describePocket, describeResults } from './roundText';

export type FeedbackTone = 'neutral' | 'error' | 'win';

/** What the round flow needs from the screen and the speakers. */
export interface RoundEvents {
  announce: (text: string) => void;
  feedback: (text: string, tone?: FeedbackTone) => void;
  /** Called after every change to the engine. */
  changed: () => void;
  botBetPlaced: () => void;
  spinStarted: () => void;
  /** The result is drawn. Returns how long the ball takes to get there. */
  ballPlanned: (winningPocket: PocketValue) => FlightTimes;
  /** The ball rests in the pocket. Not called when the spin is skipped. */
  ballSettled: (winningPocket: PocketValue) => void;
  /** The player does not want to wait for the ball. */
  spinSkipped: () => void;
  /** Bets are paid. Returns how many seconds the croupier needs to move the chips. */
  settled: (anyWinners: boolean) => number;
  /** The table is clear again. Betting opens right after this. */
  roundFinished: () => void;
  /** The spin of an online table has been shown. The table server opens the next round. */
  onlineSpinShown: () => void;
}

const DELAY = {
  botThinks: 600,
  botConfirms: 650,
  openTableBot: 450,
  noMoreBets: 550,
  dolly: 1300,
  payout: 1250,
} as const;

/** Runs turns, bots, the betting countdown, and the timed steps of a spin. */
export class RoundController {
  private readonly timers = new Set<number>();
  private secondsLeft: number | null = null;
  private isPaused = false;
  /** An online table decides when to bet and when to spin. */
  private isFollowing = false;
  private drawnResult: DrawnResult | undefined;
  private isPlaying = false;

  constructor(
    private readonly engine: RouletteGameEngine,
    private readonly events: RoundEvents
  ) {}

  /** Starts a fresh betting round. */
  public openBetting(): void {
    this.secondsLeft = null;
    this.continueBetting();
  }

  /** Stops bots and the countdown while the player cannot act. A running spin still ends. */
  public pause(): void {
    this.isPaused = true;
    if (this.isFollowing) return;
    if (this.engine.roundState === 'BETTING_OPEN') this.clearTimers();
  }

  /** Continues betting where pause() stopped it. */
  public resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    if (this.isFollowing) return;
    if (this.engine.roundState === 'BETTING_OPEN') this.continueBetting();
  }

  /** From now on, only playSpin() and followBetting() move the round. */
  public startFollowing(): void {
    this.stopCountdown();
    this.isFollowing = true;
  }

  public stopFollowing(): void {
    this.stopCountdown();
    this.isFollowing = false;
    this.isPlaying = false;
    this.drawnResult = undefined;
  }

  public stopCountdown(): void {
    this.clearTimers();
    this.secondsLeft = null;
  }

  /** True until the spin of an online table has been shown to the end. */
  public get isPlayingSpin(): boolean {
    return this.isPlaying;
  }

  /** Shows a spin of the online table. */
  public playSpin(result: DrawnResult): void {
    this.stopCountdown();
    this.isPlaying = true;
    this.drawnResult = result;
    this.spin();
  }

  /** Shows the open bets of the online table and how long they stay open. */
  public followBetting(closesIn: number | null): void {
    this.stopCountdown();
    this.isPlaying = false;
    this.drawnResult = undefined;
    if (closesIn === null) {
      this.announceOpenTable();
    } else {
      this.followCountdown(closesIn);
    }
    this.events.changed();
  }

  private followCountdown(closesIn: number): void {
    this.secondsLeft = Math.ceil(closesIn / 1000);
    this.announceOpenTable();
    if (closesIn <= 0) return;
    const untilNextSecond = closesIn % 1000 || 1000;
    this.schedule(() => this.followCountdown(closesIn - untilNextSecond), untilNextSecond);
  }

  private continueBetting(): void {
    this.clearTimers();
    if (this.isPaused) {
      this.events.changed();
      return;
    }
    if (this.engine.config.turnMode === 'sequential') {
      this.runTurn();
      return;
    }
    this.announceOpenTable();
    this.runOpenTableBots();
    if (this.secondsLeft !== null) this.scheduleCountdownTick();
    this.events.changed();
  }

  public destroy(): void {
    this.clearTimers();
  }

  public confirmTurn(): void {
    const player = this.engine.activePlayer;
    if (!player.isBot) this.completeTurn(player);
  }

  /** Call after a human bet. The first one starts the countdown of the open table. */
  public humanBetPlaced(): void {
    if (this.isFollowing) return;
    if (this.engine.config.turnMode === 'simultaneous') this.startCountdown();
  }

  public spin(): void {
    const started = this.engine.initiateSpin();
    if (!started.ok) {
      this.events.feedback(started.error ?? 'Cannot start spin', 'error');
      return;
    }
    this.clearTimers();
    this.secondsLeft = null;
    this.events.announce('Wheel spinning');
    this.events.feedback('The wheel is spinning.');
    this.events.spinStarted();
    this.events.changed();
    this.schedule(() => this.lockBets(), DELAY.noMoreBets);
  }

  /** Goes straight to the result. The number is still drawn the normal way. */
  public skipSpin(): void {
    if (!this.canSkipSpin) return;
    this.clearTimers();
    if (this.engine.roundState === 'SPIN_INITIATED') this.lockBets();
    this.clearTimers();
    if (this.engine.roundState === 'NO_MORE_BETS') this.engine.beginBallDrop();
    this.events.spinSkipped();
    this.placeDolly();
  }

  public get canSkipSpin(): boolean {
    return ['SPIN_INITIATED', 'NO_MORE_BETS', 'BALL_DROP_AND_SETTLE'].includes(
      this.engine.roundState
    );
  }

  private lockBets(): void {
    const winningPocket = this.engine.lockBetsAndDrawPocket(this.drawnResult);
    const flight = this.events.ballPlanned(winningPocket);
    this.events.announce('No more bets');
    const { luckyNumbers } = this.engine;
    if (luckyNumbers.length > 0) this.events.feedback(describeLuckyNumbers(luckyNumbers));
    this.events.changed();
    this.schedule(() => {
      this.engine.beginBallDrop();
      this.events.changed();
    }, flight.drop * 1000);
    this.schedule(() => {
      this.events.announce(describePocket(winningPocket));
      this.events.ballSettled(winningPocket);
      this.schedule(() => this.placeDolly(), DELAY.dolly);
    }, flight.settle * 1000);
  }

  private placeDolly(): void {
    const result = describePocket(this.engine.placeDolly());
    this.events.announce(result);
    this.events.feedback(`Winning number: ${result}`);
    this.events.changed();
    this.schedule(() => this.payOut(), DELAY.payout);
  }

  private payOut(): void {
    const summary = this.engine.sweepAndPayout();
    const anyWinners = Object.values(summary.playerTotals).some((totals) => totals.net > 0);
    this.events.feedback(
      describeResults(this.engine.players, summary),
      anyWinners ? 'win' : 'neutral'
    );
    const seconds = this.events.settled(anyWinners);
    this.events.changed();
    this.schedule(() => {
      if (this.isFollowing) {
        this.isPlaying = false;
        this.events.onlineSpinShown();
        return;
      }
      this.engine.cleanupRound();
      this.events.roundFinished();
      this.openBetting();
    }, seconds * 1000);
  }

  // --- Sequential turns ---

  private runTurn(): void {
    const player = this.engine.activePlayer;
    if (player.isBot) {
      this.runBotTurn(player);
    } else {
      this.events.announce(`Place your bets, ${player.name}`);
    }
    this.events.changed();
  }

  private runBotTurn(bot: Player): void {
    this.events.announce(`${bot.name} is placing bets`);
    this.schedule(() => {
      this.placeBetsFor(bot);
      this.schedule(() => this.completeTurn(bot), DELAY.botConfirms);
    }, DELAY.botThinks);
  }

  private completeTurn(player: Player): void {
    const res = this.engine.confirmPlayerTurn(player.id);
    if (!res.ok) return;
    if (!res.allConfirmed) {
      this.runTurn();
    } else if (this.engine.bets.length > 0) {
      this.spin();
    } else {
      this.reopenAfterNoBets();
    }
  }

  private reopenAfterNoBets(): void {
    this.engine.resetTurns();
    if (this.engine.players.some((p) => this.canBet(p))) {
      this.events.feedback('Place at least one bet to spin the wheel.', 'error');
      this.runTurn();
      return;
    }
    this.events.announce('Everyone is out of money');
    this.events.feedback('Reset the bankrolls in Table Setup to keep playing.', 'error');
    this.events.changed();
  }

  // --- Open table ---

  private runOpenTableBots(): void {
    const bots = this.engine.players.filter((p) => p.isBot && !p.confirmed);
    bots.forEach((bot, idx) => {
      this.schedule(
        () => {
          this.placeBetsFor(bot);
          this.engine.confirmPlayerTurn(bot.id);
          const onlyBots = this.engine.players.every((p) => p.isBot);
          if (onlyBots && this.engine.bets.length > 0) this.startCountdown();
          this.events.changed();
        },
        DELAY.openTableBot * (idx + 1)
      );
    });
  }

  private startCountdown(): void {
    if (this.secondsLeft !== null) return;
    this.secondsLeft = BETTING_SECONDS;
    this.announceOpenTable();
    this.scheduleCountdownTick();
  }

  private scheduleCountdownTick(): void {
    this.schedule(() => {
      if (this.secondsLeft === null) return;
      this.secondsLeft -= 1;
      if (this.secondsLeft > 0) {
        this.announceOpenTable();
        this.scheduleCountdownTick();
        return;
      }
      this.secondsLeft = null;
      if (this.engine.bets.length > 0) {
        this.spin();
      } else {
        this.announceOpenTable();
      }
    }, 1000);
  }

  private announceOpenTable(): void {
    this.events.announce(
      this.secondsLeft === null ? 'Place your bets' : `Place your bets: ${this.secondsLeft}s left`
    );
  }

  // --- Helpers ---

  private canBet(player: Player): boolean {
    return player.balance >= this.engine.config.tableMin;
  }

  /** Skips bots that already bet, because the setup dialog can interrupt their turn. */
  private placeBetsFor(bot: Player): void {
    if (this.engine.getOpenStake(bot.id) > 0) return;
    if (placeBotBets(this.engine, bot) > 0) this.events.botBetPlaced();
    this.events.changed();
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  private clearTimers(): void {
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers.clear();
  }
}
