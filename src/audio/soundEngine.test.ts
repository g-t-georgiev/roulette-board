// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { SoundEngine } from './soundEngine';

describe('sound engine', () => {
  const speech = { getVoices: vi.fn(), speak: vi.fn(), cancel: vi.fn() };
  const vibrate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    speech.getVoices.mockReturnValue([{ lang: 'bg-BG' }, { lang: 'en-US' }]);
    vi.stubGlobal('speechSynthesis', speech);
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(public text: string) {}
      }
    );
    vi.stubGlobal('AudioContext', undefined);
    Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('speaks with an English voice and vibrates on a hard hit', () => {
    const engine = new SoundEngine();
    engine.say('No more bets');
    expect(speech.speak).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'No more bets', voice: { lang: 'en-US' } })
    );
    engine.playBallHit({ time: 0, kind: 'fret', strength: 0.1 });
    expect(vibrate).not.toHaveBeenCalled();
    engine.playBallHit({ time: 0, kind: 'deflector', strength: 0.9 });
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('stays silent without an English voice', () => {
    speech.getVoices.mockReturnValue([{ lang: 'bg-BG' }]);
    new SoundEngine().say('No more bets');
    expect(speech.speak).not.toHaveBeenCalled();
  });

  it('does nothing while it is muted', () => {
    const engine = new SoundEngine();
    engine.muted = true;
    engine.say('No more bets');
    engine.playBallHit({ time: 0, kind: 'deflector', strength: 1 });
    engine.setRollingSpeed(1);
    expect(speech.speak).not.toHaveBeenCalled();
    expect(vibrate).not.toHaveBeenCalled();
  });
});
