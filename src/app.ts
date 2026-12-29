import { soundEngine } from './audio/soundEngine';
import { RouletteCanvasRenderer } from './canvas/RouletteCanvasRenderer';
import { TABLE_METRICS, type CanvasHotspot } from './canvas/tableGeometry';
import { CHIP_DENOMINATIONS, RouletteGameEngine, STARTING_BALANCE } from './engine/rouletteEngine';
import { formatMoney } from './format';
import { RoundController } from './game/roundController';
import { loadTable, saveTable } from './game/savedTable';
import { getElement } from './ui/dom';
import { createHud } from './ui/hud';
import { createSetupDialog, PLAYER_COLORS } from './ui/setupDialog';

export interface MountedRouletteApp {
  engine: RouletteGameEngine;
  destroy: () => void;
}

function createEngine(rng?: (maxExclusive: number) => number): RouletteGameEngine {
  const saved = loadTable();
  const players = saved?.players ?? [
    { name: 'Player 1', isBot: false, balance: STARTING_BALANCE },
    { name: 'House Bot', isBot: true, balance: STARTING_BALANCE },
  ];
  const engine = new RouletteGameEngine({
    config: saved ?? undefined,
    players: players.map(({ name, isBot, balance }, idx) => ({
      id: `p${idx + 1}`,
      name,
      color: PLAYER_COLORS[idx],
      isBot,
      balance,
    })),
    rng,
  });
  engine.resetTurns();
  return engine;
}

export function mountRouletteApp(options?: {
  rng?: (maxExclusive: number) => number;
}): MountedRouletteApp {
  const engine = createEngine(options?.rng);
  let selectedChipValue: number = CHIP_DENOMINATIONS[1];
  let announcement = '';

  const canvas = getElement('roulette-canvas', HTMLCanvasElement);
  const stage = getElement('table-stage', HTMLElement);
  const btnSound = getElement('btn-sound', HTMLButtonElement);

  const canHumanBet = () => engine.roundState === 'BETTING_OPEN' && !engine.activePlayer.isBot;

  const hud = createHud(engine, selectedChipValue, {
    undo,
    clear: () => {
      if (!canHumanBet()) return;
      const refunded = engine.clearPlayerBets();
      if (refunded === 0) return;
      soundEngine.playChipClear();
      hud.setFeedback(`Cleared ${formatMoney(refunded)} in bets`);
      hud.sync();
    },
    double: () => repeatBets(() => engine.doublePlayerBets(), 'Doubled all bets'),
    rebet: () => repeatBets(() => engine.rebetPlayer(), 'Repeated the last bets'),
    confirm: () => round.confirmTurn(),
    spin: () => round.spin(),
    selectChip: (value) => {
      selectedChipValue = value;
    },
    selectSeat: (playerId) => {
      if (!engine.selectActivePlayer(playerId)) return;
      hud.setFeedback(`Betting for ${engine.activePlayer.name}`);
      hud.sync();
    },
  });

  const renderer = new RouletteCanvasRenderer(
    canvas,
    () => ({
      variant: engine.config.variant,
      laPartage: engine.config.laPartage,
      roundState: engine.roundState,
      bets: engine.bets,
      players: engine.players,
      activePlayer: engine.activePlayer,
      selectedChipValue,
      winningPocket: engine.winningPocket,
      lastSettlement: engine.lastSettlement,
      history: engine.history,
      announcement,
    }),
    {
      onHotspotClick: placeBet,
      onHotspotRightClick: undo,
      onHotspotFocus: ({ def }) => hud.setFeedback(`${def.label}, pays ${def.payoutRatio} to 1`),
      onFretTick: () => soundEngine.playWheelTick(),
    }
  );

  const round = new RoundController(engine, {
    announce: (text) => {
      announcement = text;
    },
    feedback: (text, tone) => hud.setFeedback(text, tone),
    changed: () => hud.sync(),
    bettingOpened: () => scrollTable('felt'),
    botBetPlaced: () => soundEngine.playChipPlace(),
    spinStarted: () => {
      renderer.triggerSpinAnimation();
      scrollTable('wheel');
    },
    ballDropped: (winningPocket) => {
      renderer.triggerBallDrop(winningPocket, engine.config.variant);
      soundEngine.playBallDrop();
    },
    settled: (anyWinners) => {
      if (anyWinners) soundEngine.playWinChime();
      saveTable(engine);
    },
  });

  const destroySetup = createSetupDialog(engine, {
    opened: () => round.suspend(),
    cancelled: () => round.resume(),
    applied: ({ config, players }) => {
      engine.updateConfig(config);
      engine.setPlayers(players);
      saveTable(engine);
      hud.setFeedback('Table updated.');
      round.openBetting();
    },
  });

  function placeBet({ def }: CanvasHotspot): void {
    if (!canHumanBet()) return;
    const res = engine.placeBet({
      type: def.type,
      coveredNumbers: def.coveredNumbers,
      stake: selectedChipValue,
      label: def.label,
      hotspotId: def.id,
    });
    if (!res.ok) {
      hud.setFeedback(res.error ?? 'Could not place bet', 'error');
      return;
    }
    soundEngine.playChipPlace();
    hud.setFeedback(`${formatMoney(selectedChipValue)} on ${def.label}`);
    round.humanBetPlaced();
    hud.sync();
  }

  function undo(): void {
    if (!canHumanBet()) return;
    const removed = engine.undoLastBet();
    if (!removed) return;
    soundEngine.playChipClear();
    hud.setFeedback(`Removed ${formatMoney(removed.stake)} from ${removed.label}`);
    hud.sync();
  }

  function repeatBets(action: () => { ok: boolean; error?: string }, message: string): void {
    if (!canHumanBet()) return;
    const res = action();
    if (!res.ok) {
      hud.setFeedback(res.error ?? 'Could not place bets', 'error');
      return;
    }
    soundEngine.playChipPlace();
    hud.setFeedback(message);
    round.humanBetPlaced();
    hud.sync();
  }

  /** On narrow screens the table is wider than the page, so show the part that matters. */
  function scrollTable(target: 'wheel' | 'felt'): void {
    const feltStart = (TABLE_METRICS.feltOrigin.x - 12) / TABLE_METRICS.canvasW;
    stage.scrollTo?.({
      left: target === 'wheel' ? 0 : stage.scrollWidth * feltStart,
      behavior: 'smooth',
    });
  }

  const onSoundClick = () => {
    soundEngine.muted = !soundEngine.muted;
    btnSound.textContent = soundEngine.muted ? 'Muted' : 'Sound On';
  };
  btnSound.addEventListener('click', onSoundClick);

  renderer.start();
  round.openBetting();

  return {
    engine,
    destroy: () => {
      round.destroy();
      renderer.destroy();
      destroySetup();
      hud.destroy();
      btnSound.removeEventListener('click', onSoundClick);
    },
  };
}
