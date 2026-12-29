import { soundEngine } from './audio/soundEngine';
import { RouletteCanvasRenderer } from './canvas/RouletteCanvasRenderer';
import { COLLECT_SECONDS } from './canvas/settlement';
import { type CanvasHotspot } from './canvas/tableGeometry';
import { getNeighbourBets, getSectionBets, WHEEL_SECTIONS } from './engine/announcedBets';
import {
  CHIP_DENOMINATIONS,
  getPayoutRatio,
  getWheelSequence,
  RouletteGameEngine,
  STARTING_BALANCE,
  type BetInput,
} from './engine/rouletteEngine';
import { formatMoney } from './format';
import { createMatch, loadMatch, storeMatch } from './game/match';
import { RoundController } from './game/roundController';
import { describePocket } from './game/roundText';
import { PLAYER_COLORS } from './game/seats';
import { loadTable, saveTable, type SavedTable } from './game/savedTable';
import { loadSettings, storeSettings } from './game/settings';
import { Statistics } from './game/statistics';
import { OnlineGame } from './online/onlineGame';
import { parseTableCode, type PlayMessage } from './online/protocol';
import { getServerUrl } from './online/serverUrl';
import { getElement } from './ui/dom';
import { createGuideDialog } from './ui/guideDialog';
import { createHud, type HudActions } from './ui/hud';
import { createLandscapeGuard } from './ui/landscape';
import { createMatchDialog } from './ui/matchDialog';
import { createOnlineDialog } from './ui/onlineDialog';
import { createRacetrack } from './ui/racetrack';
import { createReactionMenu } from './ui/reactionMenu';
import { createSavedBetsDialog } from './ui/savedBetsDialog';
import { createSettingsDialog } from './ui/settingsDialog';
import { createSetupDialog } from './ui/setupDialog';
import { createStatisticsDialog } from './ui/statisticsDialog';
import { Wheel } from './wheel/wheel';

const FAST_SPIN_RATE = 1.8;

export interface MountedRouletteApp {
  engine: RouletteGameEngine;
  destroy: () => void;
}

function createEngine(rng?: (maxExclusive: number) => number): RouletteGameEngine {
  const saved = loadTable();
  const players: SavedTable['players'] = saved?.players ?? [
    { name: 'Player 1', isBot: false, balance: STARTING_BALANCE },
    { name: 'House Bot', isBot: true, balance: STARTING_BALANCE },
  ];
  const engine = new RouletteGameEngine({
    config: saved ?? undefined,
    players: players.map(({ name, isBot, botStyle, balance }, idx) => ({
      id: `p${idx + 1}`,
      name,
      color: PLAYER_COLORS[idx],
      isBot,
      botStyle,
      balance,
    })),
    rng,
  });
  engine.resetTurns();
  return engine;
}

// Nothing is drawn in a background tab, so nothing would stop the sound of the rolling ball
const onVisibilityChange = () => {
  if (document.hidden) soundEngine.stopRolling();
};

export function mountRouletteApp(options?: {
  rng?: (maxExclusive: number) => number;
}): MountedRouletteApp {
  const engine = createEngine(options?.rng);
  let selectedChipValue: number = CHIP_DENOMINATIONS[1];
  let announcement = '';
  let isDialogOpen = false;
  let match = loadMatch();
  let lastMatchId = '';

  const canvas = getElement('roulette-canvas', HTMLCanvasElement);
  const btnSound = getElement('btn-sound', HTMLButtonElement);

  const racetrack = createRacetrack(engine, {
    neighboursPicked: (pocket, count) =>
      placeTogether(
        getNeighbourBets(pocket, count, selectedChipValue, engine.config.variant),
        `${pocket} and ${count} on each side`
      ),
    sectionPicked: (section) =>
      placeTogether(getSectionBets(section, selectedChipValue), WHEEL_SECTIONS[section].label),
  });

  const savedBets = createSavedBetsDialog(engine, placeTogether);

  let online: OnlineGame | null = null;

  const hudActions: HudActions = {
    undo,
    clear: () => {
      if (!engine.canHumanBet) return;
      const refunded = engine.clearPlayerBets();
      if (refunded === 0) return;
      share({ type: 'clear' });
      soundEngine.playChipClear();
      hud.setFeedback(`Cleared ${formatMoney(refunded)} in bets`);
      hud.sync();
    },
    double: () =>
      repeatBets(() => engine.doublePlayerBets(), 'Doubled all bets', { type: 'double' }),
    rebet: () =>
      repeatBets(() => engine.rebetPlayer(), 'Repeated the last bets', { type: 'rebet' }),
    confirm: () => {
      if (!online?.isOnline) {
        round.confirmTurn();
        return;
      }
      online.send({ type: 'ready' });
      engine.activePlayer.confirmed = true;
      hud.sync();
    },
    spin: () => round.spin(),
    skipSpin: () => round.skipSpin(),
    selectChip: (value) => {
      selectedChipValue = value;
    },
    selectSeat: (playerId) => {
      if (!engine.selectActivePlayer(playerId)) return;
      hud.setFeedback(`Betting for ${engine.activePlayer.name}`);
      hud.sync();
    },
  };
  const hud = createHud(engine, selectedChipValue, hudActions, () => online);

  const wheel = new Wheel();
  const renderer = new RouletteCanvasRenderer(
    canvas,
    wheel,
    () => ({
      variant: engine.config.variant,
      roundState: engine.roundState,
      bets: engine.bets,
      players: engine.players,
      activePlayer: engine.activePlayer,
      selectedChipValue,
      winningPocket: engine.winningPocket,
      luckyNumbers: engine.luckyNumbers,
      hasLuckyNumbers: engine.config.luckyNumbers,
      lastSettlement: engine.lastSettlement,
      history: engine.history,
      announcement,
      matchStatus: online?.isOnline ? `Table ${online.code}` : (match?.describe() ?? ''),
    }),
    {
      onHotspotClick: placeBet,
      onHotspotRightClick: undo,
      onHotspotFocus: ({ def }) => {
        const ratio = getPayoutRatio(def.type, def.payoutRatio, engine.config);
        hud.setFeedback(`${def.label}, pays ${ratio} to 1`);
      },
      onBallHit: (hit) => soundEngine.playBallHit(hit),
      onBallRoll: (speed) => soundEngine.setRollingSpeed(speed),
      onChipsMoved: (count) => soundEngine.playChipClatter(count),
    }
  );

  const statistics = new Statistics();
  const settings = loadSettings();
  function applySettings(): void {
    soundEngine.volume = settings.volume;
    soundEngine.hasVoice = settings.voice;
    wheel.spinRate = settings.fastSpin ? FAST_SPIN_RATE : 1;
    renderer.reduceMotion = settings.reduceMotion;
    renderer.felt = settings.felt;
  }
  applySettings();

  const round = new RoundController(engine, {
    announce: (text) => {
      announcement = text;
    },
    feedback: (text, tone) => hud.setFeedback(text, tone),
    changed: () => {
      hud.sync();
      racetrack.sync();
      savedBets.sync();
    },
    botBetPlaced: () => soundEngine.playChipPlace(),
    spinStarted: () => wheel.launch(),
    ballPlanned: (winningPocket) => {
      soundEngine.say('No more bets');
      const pockets = getWheelSequence(engine.config.variant);
      return wheel.land(pockets.indexOf(winningPocket), pockets.length);
    },
    ballSettled: (winningPocket) => soundEngine.say(describePocket(winningPocket)),
    spinSkipped: () => {
      wheel.finish();
      soundEngine.stopRolling();
    },
    settled: (anyWinners) => {
      const isOnline = online?.isOnline === true;
      const ownNet = engine.lastSettlement?.playerTotals[engine.activePlayer.id]?.net ?? 0;
      if (isOnline ? ownNet > 0 : anyWinners) {
        soundEngine.playWinChime();
        soundEngine.vibrate(60);
      }
      // The saved table, the challenge, and the statistics belong to the local table
      if (!isOnline) {
        saveTable(engine);
        match?.countSpin();
        if (engine.lastSettlement) statistics.add(engine.lastSettlement);
      }
      const { collectStart, duration } = renderer.startSettlement();
      // The balance rises while the players take their chips
      hud.countWinnings(collectStart, COLLECT_SECONDS);
      return duration;
    },
    roundFinished: showMatchResult,
    onlineSpinShown: () => online?.send({ type: 'done' }),
  });

  const serverUrl = getServerUrl();
  getElement('btn-play-online', HTMLButtonElement).hidden = serverUrl === '';

  const destroySetup = createSetupDialog(engine, () => match?.rules.id ?? '', {
    opened: () => {
      isDialogOpen = true;
      syncPause();
    },
    cancelled: () => {
      isDialogOpen = false;
      syncPause();
    },
    applied: ({ config, players, matchId }) => {
      // The resting ball would sit between two pockets of the other wheel
      if (config.variant !== engine.config.variant) wheel.hideBall();
      engine.updateConfig(config);
      engine.setPlayers(players);
      startMatch(matchId);
      hud.setFeedback('Table updated.');
      isDialogOpen = false;
      round.openBetting();
      syncPause();
    },
    onlinePicked: () => onlineDialog.open(),
  });

  const pauseWhileOpen = {
    opened: () => {
      isDialogOpen = true;
      syncPause();
    },
    closed: () => {
      isDialogOpen = false;
      syncPause();
    },
  };

  const matchDialog = createMatchDialog({
    ...pauseWhileOpen,
    playAgain: () => {
      startMatch(lastMatchId);
      hud.setFeedback('');
      round.openBetting();
    },
  });

  const onlineGame = new OnlineGame(engine, round, serverUrl, {
    joined: (code) => {
      wheel.hideBall();
      hud.setFeedback(`You are at table ${code}`);
      onlineDialog.showJoined();
    },
    left: (reason) => {
      wheel.hideBall();
      hud.setFeedback('You are back at your own table.');
      round.openBetting();
      if (reason) onlineDialog.showProblem(reason);
    },
    failed: (reason) => onlineDialog.showProblem(reason),
    announce: (text) => {
      announcement = text;
    },
    feedback: (text, tone) => hud.setFeedback(text, tone),
    spinCut: () => {
      wheel.finish();
      soundEngine.stopRolling();
    },
    changed: () => {
      hud.sync();
      racetrack.sync();
      savedBets.sync();
    },
  });
  online = onlineGame;

  const onlineDialog = createOnlineDialog(() => onlineGame.code, {
    ...pauseWhileOpen,
    create: (name) => {
      const { variant, zeroRule, luckyNumbers, tableMin, tableMax } = engine.config;
      const rules = { variant, zeroRule, luckyNumbers, tableMin, tableMax };
      onlineGame.enter({ type: 'create', name, rules });
    },
    join: (name, code) => onlineGame.enter({ type: 'join', name }, code),
    cancelled: () => onlineGame.cancel(),
    leave: () => onlineGame.leave(),
  });
  const destroyReactions = createReactionMenu((reaction) =>
    onlineGame.send({ type: 'react', reaction })
  );

  const guide = createGuideDialog(engine, pauseWhileOpen);

  const destroyStatistics = createStatisticsDialog(engine, statistics, pauseWhileOpen);

  const destroySettings = createSettingsDialog(engine, settings, () => onlineGame.isOnline, {
    ...pauseWhileOpen,
    changed: () => {
      applySettings();
      storeSettings(settings);
    },
    limitsChanged: (limits) => {
      engine.updateConfig(limits);
      saveTable(engine);
      hud.sync();
    },
  });

  const landscape = createLandscapeGuard(syncPause);

  /** Starts the game with this id, or free play when there is none. */
  function startMatch(id: string): void {
    match = createMatch(id);
    storeMatch(match);
    if (match) {
      engine.setPlayers(engine.players.map((p) => ({ ...p, balance: STARTING_BALANCE })));
    }
    saveTable(engine);
  }

  /** Free play goes on after the last spin, with the balances of the game. */
  function showMatchResult(): void {
    const result = match?.getResult(engine);
    if (!match || !result) return;
    lastMatchId = match.rules.id;
    match = null;
    storeMatch(null);
    matchDialog.show(result);
  }

  function placeBet({ def }: CanvasHotspot): void {
    if (!engine.canHumanBet) return;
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
    share({
      type: 'place',
      bets: [{ spot: def.id, stake: selectedChipValue }],
      asOne: false,
    });
    soundEngine.playChipPlace();
    hud.setFeedback(`${formatMoney(selectedChipValue)} on ${def.label}`);
    round.humanBetPlaced();
    hud.sync();
  }

  function placeTogether(bets: BetInput[], label: string): boolean {
    const total = bets.reduce((sum, bet) => sum + bet.stake, 0);
    return repeatBets(() => engine.placeAnnouncedBet(bets), `${formatMoney(total)} on ${label}`, {
      type: 'place',
      bets: bets.map(({ hotspotId, stake }) => ({ spot: hotspotId ?? '', stake })),
      asOne: true,
    });
  }

  function undo(): void {
    if (!engine.canHumanBet) return;
    const removed = engine.undoLastBets();
    if (removed.length === 0) return;
    share({ type: 'undo' });
    soundEngine.playChipClear();
    const total = formatMoney(removed.reduce((sum, bet) => sum + bet.stake, 0));
    hud.setFeedback(
      removed.length === 1
        ? `Removed ${total} from ${removed[0].label}`
        : `Removed ${total} in ${removed.length} bets`
    );
    hud.sync();
  }

  /** Tells the online table about a change of the bets. Does nothing at the local table. */
  function share(message: PlayMessage): void {
    if (!online?.isOnline) return;
    engine.activePlayer.confirmed = false;
    online.send(message);
  }

  function repeatBets(
    action: () => { ok: boolean; error?: string },
    message: string,
    shared: PlayMessage
  ): boolean {
    if (!engine.canHumanBet) return false;
    const res = action();
    if (!res.ok) {
      hud.setFeedback(res.error ?? 'Could not place bets', 'error');
      return false;
    }
    share(shared);
    soundEngine.playChipPlace();
    hud.setFeedback(message);
    round.humanBetPlaced();
    hud.sync();
    return true;
  }

  /** The game waits while a menu or the rotate prompt covers it. */
  function syncPause(): void {
    if (isDialogOpen || landscape.isBlocked()) {
      round.pause();
    } else {
      round.resume();
    }
  }

  const onSoundClick = () => {
    soundEngine.muted = !soundEngine.muted;
    btnSound.textContent = soundEngine.muted ? 'Muted' : 'Sound On';
  };
  btnSound.addEventListener('click', onSoundClick);

  document.addEventListener('visibilitychange', onVisibilityChange);

  renderer.start();
  syncPause();
  round.openBetting();
  guide.openOnFirstVisit();
  showMatchResult();
  if (serverUrl !== '') {
    const invite = parseTableCode(new URLSearchParams(window.location.search).get('table') ?? '');
    if (onlineGame.resume()) onlineDialog.showConnecting();
    else if (invite) onlineDialog.open(invite);
  }

  return {
    engine,
    destroy: () => {
      round.destroy();
      renderer.destroy();
      destroySetup();
      destroySettings();
      destroyStatistics();
      guide.destroy();
      matchDialog.destroy();
      onlineGame.destroy();
      onlineDialog.destroy();
      destroyReactions();
      landscape.destroy();
      hud.destroy();
      racetrack.destroy();
      savedBets.destroy();
      btnSound.removeEventListener('click', onSoundClick);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      soundEngine.destroy();
    },
  };
}
