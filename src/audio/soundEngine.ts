import { type BallHit } from '../wheel/wheelPhysics';

/** A sound is a bit different every time, like in real life. */
function vary(value: number, amount: number): number {
  return value * (1 + (Math.random() * 2 - 1) * amount);
}

interface Tone {
  type: OscillatorType;
  from: number;
  to: number;
  volume: number;
  seconds: number;
  delay?: number;
}

interface RollingSound {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private rolling: RollingSound | null = null;
  private isMuted = false;
  private output: GainNode | null = null;
  private level = 1;
  /** Whether the croupier speaks. */
  public hasVoice = true;

  public get muted(): boolean {
    return this.isMuted;
  }

  public set muted(muted: boolean) {
    this.isMuted = muted;
    if (!muted) return;
    this.stopRolling();
    window.speechSynthesis?.cancel();
  }

  /** 0 to 1 */
  public set volume(volume: number) {
    this.level = volume;
    if (this.output && this.ctx) {
      this.output.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
    }
  }

  private getOutput(ctx: AudioContext): GainNode {
    if (!this.output) {
      this.output = ctx.createGain();
      this.output.gain.value = this.level;
      this.output.connect(ctx.destination);
    }
    return this.output;
  }

  private getContext(): AudioContext | null {
    if (this.isMuted) return null;
    if (typeof window === 'undefined') return null;
    const webkitCtor =
      'webkitAudioContext' in window && typeof window.webkitAudioContext === 'function'
        ? window.webkitAudioContext
        : undefined;
    const AudioCtx = window.AudioContext || webkitCtor;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }

  private playTone({ type, from, to, volume, seconds, delay = 0 }: Tone): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + seconds * 0.9);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    osc.connect(gain);
    gain.connect(this.getOutput(ctx));
    osc.start(start);
    osc.stop(start + seconds + 0.01);
  }

  /** A short burst of filtered noise: the hard part of a knock or a clink. */
  private playKnock(frequency: number, volume: number, seconds: number, delay = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = 3;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutput(ctx));
    source.start(start, Math.random());
    source.stop(start + seconds + 0.01);
  }

  /** One clay chip that touches another one or the felt. */
  private playClink(volume: number, delay = 0): void {
    this.playKnock(vary(3600, 0.15), volume * 1.6, 0.03, delay);
    this.playTone({
      type: 'triangle',
      from: vary(1900, 0.1),
      to: 900,
      volume,
      seconds: 0.05,
      delay,
    });
  }

  public playChipPlace(): void {
    this.playClink(0.09);
    this.playClink(0.05, vary(0.035, 0.3));
  }

  public playChipClear(): void {
    this.playClink(0.05);
    this.playTone({ type: 'sine', from: vary(420, 0.08), to: 180, volume: 0.05, seconds: 0.09 });
  }

  /** Several chips that are pushed or stacked. */
  public playChipClatter(count: number): void {
    let delay = 0;
    for (let i = 0; i < Math.min(count, 12); i += 1) {
      this.playClink(vary(0.05, 0.4), delay);
      delay += vary(0.055, 0.5);
    }
  }

  /** Follows the rolling ball. The speed is in turns per second, 0 when it does not roll. */
  public setRollingSpeed(speed: number): void {
    if (speed <= 0) {
      this.stopRolling();
      return;
    }
    const ctx = this.getContext();
    if (!ctx) return;
    this.rolling ??= this.startRolling(ctx);
    const { filter, gain, source } = this.rolling;
    const now = ctx.currentTime;
    filter.frequency.setTargetAtTime(260 + speed * 520, now, 0.05);
    source.playbackRate.setTargetAtTime(0.5 + speed * 0.35, now, 0.05);
    gain.gain.setTargetAtTime(Math.min(0.24, 0.04 + speed * 0.13), now, 0.05);
  }

  private startRolling(ctx: AudioContext): RollingSound {
    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutput(ctx));
    source.start();
    return { source, filter, gain };
  }

  public stopRolling(): void {
    if (!this.rolling || !this.ctx) return;
    const { source, gain } = this.rolling;
    this.rolling = null;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    source.stop(this.ctx.currentTime + 0.2);
  }

  public playBallHit({ kind, strength }: BallHit): void {
    const volume = 0.05 + strength * 0.16;
    if (kind === 'deflector') {
      // Ball on a solid metal diamond
      this.playKnock(vary(2400, 0.12), volume * 1.5, 0.05);
      this.playTone({
        type: 'triangle',
        from: vary(1250, 0.08),
        to: 700,
        volume,
        seconds: 0.09,
      });
    } else {
      // Ball on a thin wall between two pockets
      this.playKnock(vary(4200, 0.15), volume * 1.4, 0.025);
      this.playTone({ type: 'sine', from: vary(2300, 0.1), to: 1500, volume, seconds: 0.045 });
    }
    if (strength > 0.35 && !this.isMuted) this.vibrate(Math.round(8 + strength * 14));
  }

  public playWinChime(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) => {
      this.playTone({
        type: 'triangle',
        from: frequency,
        to: frequency,
        volume: 0.08,
        seconds: 0.35,
        delay: i * 0.07,
      });
    });
  }

  /** Says a croupier call, if the browser has an English voice. */
  public say(text: string): void {
    const speech = window.speechSynthesis;
    if (this.isMuted || !this.hasVoice || !speech) return;
    const voices = speech.getVoices();
    const voice =
      voices.find((v) => v.lang === 'en-GB') ?? voices.find((v) => v.lang.startsWith('en'));
    if (voices.length > 0 && !voice) return;
    const call = new SpeechSynthesisUtterance(text);
    call.lang = 'en-GB';
    if (voice) call.voice = voice;
    call.rate = 1.05;
    call.volume = 0.8 * this.level;
    speech.cancel();
    speech.speak(call);
  }

  /** Only Android browsers can vibrate. Elsewhere this does nothing. */
  public vibrate(milliseconds: number): void {
    if (!this.isMuted) navigator.vibrate?.(milliseconds);
  }

  public destroy(): void {
    this.stopRolling();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }
}

export const soundEngine = new SoundEngine();
