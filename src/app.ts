import {
  CHIP_DENOMINATIONS,
  generateAllBetHotspots,
  getPocketColor,
  RouletteGameEngine,
  type Player,
  type TurnMode,
  type WheelVariant,
} from './engine/rouletteEngine';
import { RouletteCanvasRenderer } from './canvas/RouletteCanvasRenderer';
import { type CanvasHotspot } from './canvas/tableGeometry';
import { soundEngine } from './audio/soundEngine';

const PLAYER_COLORS = ['#EAB308', '#38BDF8', '#F472B6', '#A78BFA'] as const;

function getElement<T extends HTMLElement>(id: string, ctor: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof ctor)) {
    throw new Error(`Expected element #${id} to be ${ctor.name}`);
  }
  return el;
}

function parseWheelVariant(value: string): WheelVariant {
  return value === 'american' ? 'american' : 'european';
}

function parseTurnMode(value: string): TurnMode {
  return value === 'simultaneous' ? 'simultaneous' : 'sequential';
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface MountedRouletteApp {
  engine: RouletteGameEngine;
  destroy: () => void;
}

export function mountRouletteApp(options?: {
  rng?: (maxExclusive: number) => number;
}): MountedRouletteApp {
  const engine = new RouletteGameEngine({
    config: {
      variant: 'european',
      laPartage: false,
      tableMin: 1,
      tableMax: 1000,
      turnMode: 'sequential',
    },
    players: [
      { id: 'p1', name: 'Player 1', color: PLAYER_COLORS[0], isBot: false, balance: 1000 },
      { id: 'p2', name: 'House Bot', color: PLAYER_COLORS[1], isBot: true, balance: 1000 },
    ],
    rng: options?.rng,
  });

  let selectedChipValue: number = CHIP_DENOMINATIONS[1]; // $5 default
  let announcement = "Place your bets — Player 1's turn";
  let feedbackMessage = 'Hover any cell, border, or corner to preview payouts.';
  let feedbackTone: 'neutral' | 'error' | 'win' = 'neutral';
  let activeTimers: number[] = [];

  // DOM Elements
  const canvasEl = getElement('roulette-canvas', HTMLCanvasElement);
  const rulesSummaryEl = getElement('table-rules-summary', HTMLElement);
  const seatsStripEl = getElement('seats-strip', HTMLElement);
  const chipRackEl = getElement('chip-rack', HTMLElement);
  const feedbackLineEl = getElement('feedback-line', HTMLElement);

  const btnSound = getElement('btn-sound', HTMLButtonElement);
  const btnSetup = getElement('btn-setup', HTMLButtonElement);
  const btnUndo = getElement('btn-undo', HTMLButtonElement);
  const btnClear = getElement('btn-clear', HTMLButtonElement);
  const btnDouble = getElement('btn-double', HTMLButtonElement);
  const btnRebet = getElement('btn-rebet', HTMLButtonElement);
  const btnConfirm = getElement('btn-confirm', HTMLButtonElement);
  const btnSpin = getElement('btn-spin', HTMLButtonElement);

  // Setup Dialog Elements
  const setupDialog = getElement('setup-dialog', HTMLDialogElement);
  const setupForm = getElement('setup-form', HTMLFormElement);
  const btnCloseSetup = getElement('btn-close-setup', HTMLButtonElement);
  const btnResetBankrolls = getElement('btn-reset-bankrolls', HTMLButtonElement);
  const cfgVariant = getElement('cfg-variant', HTMLSelectElement);
  const cfgTurnMode = getElement('cfg-turn-mode', HTMLSelectElement);
  const cfgLaPartage = getElement('cfg-la-partage', HTMLInputElement);
  const laPartageRow = getElement('la-partage-row', HTMLElement);
  const seatCountControl = getElement('seat-count-control', HTMLElement);
  const playerConfigList = getElement('player-config-list', HTMLElement);

  let draftPlayers: Array<{
    id: string;
    name: string;
    color: string;
    isBot: boolean;
    balance: number;
  }> = [];
  let draftSeatCount = 2;

  function scheduleTimer(fn: () => void, ms: number): void {
    const id = window.setTimeout(fn, ms);
    activeTimers.push(id);
  }

  function clearAllTimers(): void {
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers = [];
  }

  function setFeedback(message: string, tone: 'neutral' | 'error' | 'win' = 'neutral'): void {
    feedbackMessage = message;
    feedbackTone = tone;
    feedbackLineEl.textContent = message;
    feedbackLineEl.className = `feedback-line${tone === 'error' ? ' is-error' : tone === 'win' ? ' is-win' : ''}`;
  }

  const renderer = new RouletteCanvasRenderer(
    canvasEl,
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
      onHotspotClick: (hotspot: CanvasHotspot) => {
        handlePlaceHotspotBet(hotspot);
      },
      onHotspotRightClick: () => {
        handleUndo();
      },
      onFretTick: () => {
        soundEngine.playWheelTick();
      },
    }
  );

  function handlePlaceHotspotBet(hotspot: CanvasHotspot): void {
    if (engine.roundState !== 'BETTING_OPEN') return;
    if (engine.activePlayer.isBot) {
      setFeedback(`${engine.activePlayer.name} is thinking...`, 'neutral');
      return;
    }

    const res = engine.placeBet({
      type: hotspot.def.type,
      coveredNumbers: hotspot.def.coveredNumbers,
      stake: selectedChipValue,
      label: hotspot.def.label,
      hotspotId: hotspot.def.id,
    });

    if (!res.ok) {
      setFeedback(res.error ?? 'Could not place bet', 'error');
      return;
    }

    soundEngine.playChipPlace();
    setFeedback(
      `${engine.activePlayer.name} placed $${selectedChipValue} on ${hotspot.def.label} (${hotspot.def.payoutRatio}:1)`,
      'neutral'
    );
    syncHUD();
  }

  function handleUndo(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.activePlayer.isBot) return;
    const removed = engine.undoLastBet();
    if (removed) {
      soundEngine.playChipClear();
      setFeedback(`Removed $${removed.stake} from ${removed.label}`, 'neutral');
      syncHUD();
    }
  }

  function handleClear(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.activePlayer.isBot) return;
    const refunded = engine.clearPlayerBets();
    if (refunded > 0) {
      soundEngine.playChipClear();
      setFeedback(`Cleared $${refunded} in bets for ${engine.activePlayer.name}`, 'neutral');
      syncHUD();
    }
  }

  function handleDouble(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.activePlayer.isBot) return;
    const res = engine.doublePlayerBets();
    if (!res.ok) {
      setFeedback(res.error ?? 'Cannot double bets', 'error');
      return;
    }
    soundEngine.playChipPlace();
    setFeedback(`${engine.activePlayer.name} doubled all active bets`, 'neutral');
    syncHUD();
  }

  function handleRebet(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.activePlayer.isBot) return;
    const res = engine.rebetPlayer();
    if (!res.ok) {
      setFeedback(res.error ?? 'Cannot rebet', 'error');
      return;
    }
    soundEngine.playChipPlace();
    setFeedback(`${engine.activePlayer.name} repeated previous round bets`, 'neutral');
    syncHUD();
  }

  function handleConfirmTurn(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.activePlayer.isBot) return;
    const res = engine.confirmPlayerTurn(engine.activePlayer.id);
    if (!res.ok) return;

    if (res.allConfirmed) {
      if (engine.bets.length === 0) {
        engine.players.forEach((p) => (p.confirmed = false));
        engine.activePlayerIndex = 0;
        announcement = `Place your bets — ${engine.activePlayer.name}'s turn`;
        setFeedback('Place at least one bet before spinning the wheel.', 'error');
        syncHUD();
        return;
      }
      startSpinLifecycle();
      return;
    }

    if (res.nextPlayer) {
      announcement = `Place your bets — ${res.nextPlayer.name}'s turn`;
      setFeedback(`${res.nextPlayer.name}'s turn to bet.`, 'neutral');
      syncHUD();
      maybeRunBotTurn();
    }
  }

  function maybeRunBotTurn(): void {
    if (engine.roundState !== 'BETTING_OPEN') return;
    const current = engine.activePlayer;
    if (!current || !current.isBot) return;

    if (engine.config.turnMode === 'sequential') {
      executeBotBetSequence(current, () => {
        const res = engine.confirmPlayerTurn(current.id);
        if (res.allConfirmed) {
          if (engine.bets.length > 0) {
            startSpinLifecycle();
          }
        } else if (res.nextPlayer) {
          announcement = `Place your bets — ${res.nextPlayer.name}'s turn`;
          setFeedback(`${res.nextPlayer.name}'s turn to bet.`, 'neutral');
          syncHUD();
          maybeRunBotTurn();
        }
      });
    }
  }

  function runSimultaneousBots(): void {
    if (engine.roundState !== 'BETTING_OPEN' || engine.config.turnMode !== 'simultaneous') return;
    const bots = engine.players.filter((p) => p.isBot && !p.confirmed);
    bots.forEach((bot, idx) => {
      scheduleTimer(
        () => {
          if (engine.roundState !== 'BETTING_OPEN') return;
          placeBotBetsOnce(bot);
          bot.confirmed = true;
          syncHUD();
        },
        450 + idx * 450
      );
    });
  }

  function placeBotBetsOnce(bot: Player): void {
    if (bot.balance < engine.config.tableMin) return;
    const hotspots = generateAllBetHotspots(engine.config.variant);
    const outsidePool = hotspots.filter((h) =>
      ['red', 'black', 'even', 'odd', 'low', 'high', 'dozen', 'column'].includes(h.type)
    );
    const insidePool = hotspots.filter((h) =>
      ['straight', 'split', 'corner', 'street'].includes(h.type)
    );

    const pick1 = outsidePool[Math.floor(Math.random() * outsidePool.length)];
    const pick2 = insidePool[Math.floor(Math.random() * insidePool.length)];

    const stake1 = Math.min(25, bot.balance);
    if (stake1 >= engine.config.tableMin && pick1) {
      engine.placeBet({
        playerId: bot.id,
        type: pick1.type,
        coveredNumbers: pick1.coveredNumbers,
        stake: stake1,
        label: pick1.label,
        hotspotId: pick1.id,
      });
      soundEngine.playChipPlace();
    }

    const stake2 = Math.min(5, bot.balance);
    if (stake2 >= engine.config.tableMin && pick2) {
      engine.placeBet({
        playerId: bot.id,
        type: pick2.type,
        coveredNumbers: pick2.coveredNumbers,
        stake: stake2,
        label: pick2.label,
        hotspotId: pick2.id,
      });
      soundEngine.playChipPlace();
    }
  }

  function executeBotBetSequence(bot: Player, onComplete: () => void): void {
    announcement = `${bot.name} is placing bets...`;
    syncHUD();

    scheduleTimer(() => {
      if (engine.roundState !== 'BETTING_OPEN') return;
      placeBotBetsOnce(bot);
      setFeedback(`${bot.name} placed bets on the felt.`, 'neutral');
      syncHUD();

      scheduleTimer(() => {
        if (engine.roundState !== 'BETTING_OPEN') return;
        onComplete();
      }, 650);
    }, 600);
  }

  function startSpinLifecycle(): void {
    const init = engine.initiateSpin();
    if (!init.ok) {
      setFeedback(init.error ?? 'Cannot start spin', 'error');
      return;
    }

    announcement = 'Wheel spinning — Place final bets...';
    setFeedback('Spin initiated...', 'neutral');
    renderer.triggerSpinAnimation();
    syncHUD();

    // Transition 1: NO_MORE_BETS
    scheduleTimer(() => {
      const winningPocket = engine.lockBetsAndDrawPocket();
      announcement = 'No more bets!';
      setFeedback('Betting locked. Ball orbiting outer track...', 'neutral');
      syncHUD();

      // Transition 2: BALL_DROP_AND_SETTLE
      scheduleTimer(() => {
        engine.beginBallDrop();
        renderer.triggerBallDrop(winningPocket, engine.config.variant);
        soundEngine.playBallDrop();
        announcement = 'Ball dropping onto rotor...';
        syncHUD();

        // Transition 3: DOLLY_PLACEMENT
        scheduleTimer(() => {
          engine.placeDolly();
          const color = getPocketColor(winningPocket);
          const colorLabel = color.charAt(0).toUpperCase() + color.slice(1);
          const parityLabel =
            winningPocket === 0 || winningPocket === '00'
              ? 'Zero'
              : winningPocket % 2 === 0
                ? 'Even'
                : 'Odd';
          const rangeLabel =
            winningPocket === 0 || winningPocket === '00'
              ? 'House'
              : winningPocket <= 18
                ? 'Low'
                : 'High';

          announcement = `${winningPocket} ${colorLabel} · ${parityLabel} · ${rangeLabel}`;
          setFeedback(`Winning number: ${winningPocket} (${colorLabel})`, 'neutral');
          syncHUD();

          // Transition 4: SWEEP_AND_PAYOUT
          scheduleTimer(() => {
            const summary = engine.sweepAndPayout();
            const anyWinners = summary.results.some((r) => r.won);
            if (anyWinners) {
              soundEngine.playWinChime();
            }

            const winNotes = engine.players
              .map((p) => {
                const pt = summary.playerTotals[p.id];
                if (!pt || pt.wagered === 0) return null;
                if (pt.returned > 0) {
                  return `${p.name} won $${pt.returned}`;
                }
                return `${p.name} -$${pt.wagered}`;
              })
              .filter(Boolean);

            setFeedback(
              winNotes.length > 0 ? winNotes.join(' · ') : 'Round settled.',
              anyWinners ? 'win' : 'neutral'
            );
            syncHUD();

            // Transition 5: ROUND_CLEANUP -> BETTING_OPEN
            scheduleTimer(() => {
              engine.cleanupRound();
              announcement =
                engine.config.turnMode === 'sequential'
                  ? `Place your bets — ${engine.activePlayer.name}'s turn`
                  : 'Place your bets — Open Table';
              setFeedback('New round open. Place your chips on the felt.', 'neutral');
              syncHUD();

              if (engine.config.turnMode === 'sequential') {
                maybeRunBotTurn();
              } else {
                runSimultaneousBots();
              }
            }, 1900);
          }, 1250);
        }, 1750);
      }, 1150);
    }, 550);
  }

  function renderChipRack(): void {
    chipRackEl.innerHTML = '';
    for (const denom of CHIP_DENOMINATIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chip-btn${selectedChipValue === denom ? ' is-selected' : ''}`;
      btn.dataset.value = String(denom);
      btn.setAttribute('aria-label', `$${denom} chip`);
      btn.setAttribute('aria-pressed', String(selectedChipValue === denom));
      btn.innerHTML = `<span>$${denom}</span>`;
      btn.addEventListener('click', () => {
        selectedChipValue = denom;
        renderChipRack();
      });
      chipRackEl.append(btn);
    }
  }

  function renderSeatsStrip(): void {
    seatsStripEl.innerHTML = '';
    const isSimultaneous = engine.config.turnMode === 'simultaneous';

    engine.players.forEach((player, idx) => {
      const isActive = idx === engine.activePlayerIndex && engine.roundState === 'BETTING_OPEN';
      const card = document.createElement('div');
      card.className = `seat-card${isActive ? ' is-active' : ''}${player.confirmed ? ' is-confirmed' : ''}${isSimultaneous && !player.isBot ? ' is-clickable' : ''}`;

      const activeBetTotal = engine.getPlayerActiveStake(player.id);
      const roleTag = player.isBot ? 'Bot' : 'Human';
      const turnStatus =
        engine.roundState !== 'BETTING_OPEN'
          ? `${roleTag} · Locked`
          : player.confirmed
            ? `${roleTag} · Ready`
            : isActive
              ? `${roleTag} · Active Turn`
              : `${roleTag} · Waiting`;

      card.innerHTML = `
        <div class="seat-identity">
          <span class="seat-swatch" style="background:${player.color}"></span>
          <div class="seat-meta">
            <span class="seat-name">${escapeHtml(player.name)}</span>
            <span class="seat-status">${turnStatus}</span>
          </div>
        </div>
        <div class="seat-figures">
          <span class="seat-balance">$${player.balance.toLocaleString()}</span>
          <span class="seat-bet">Bet $${activeBetTotal.toLocaleString()}</span>
        </div>
      `;

      if (isSimultaneous && !player.isBot && engine.roundState === 'BETTING_OPEN') {
        card.addEventListener('click', () => {
          if (engine.selectActivePlayer(player.id)) {
            setFeedback(`Controlling ${player.name}'s chips`, 'neutral');
            syncHUD();
          }
        });
      }

      seatsStripEl.append(card);
    });
  }

  function syncHUD(): void {
    const variantText =
      engine.config.variant === 'european'
        ? `European Single-Zero${engine.config.laPartage ? ' · La Partage' : ''}`
        : 'American Double-Zero';
    const modeText =
      engine.config.turnMode === 'sequential' ? 'Sequential Turns' : 'Simultaneous Table';
    rulesSummaryEl.textContent = `${variantText} · Min $${engine.config.tableMin} · Max $${engine.config.tableMax.toLocaleString()} · ${modeText}`;

    renderSeatsStrip();

    const bettingOpen = engine.roundState === 'BETTING_OPEN';
    const activeIsBot = engine.activePlayer?.isBot ?? false;
    const playerStake = engine.getPlayerActiveStake(engine.activePlayer.id);
    const hasRebet = engine.activePlayer.lastRoundBets.length > 0;
    const isSequential = engine.config.turnMode === 'sequential';

    btnUndo.disabled = !bettingOpen || activeIsBot || playerStake === 0;
    btnClear.disabled = !bettingOpen || activeIsBot || playerStake === 0;
    btnDouble.disabled = !bettingOpen || activeIsBot || playerStake === 0;
    btnRebet.disabled = !bettingOpen || activeIsBot || !hasRebet;

    btnConfirm.style.display = isSequential ? 'inline-flex' : 'none';
    btnConfirm.disabled = !bettingOpen || activeIsBot;

    btnSpin.disabled = !bettingOpen || engine.bets.length === 0;
    btnSetup.disabled = !bettingOpen;

    feedbackLineEl.textContent = feedbackMessage;
    feedbackLineEl.className = `feedback-line${feedbackTone === 'error' ? ' is-error' : feedbackTone === 'win' ? ' is-win' : ''}`;
  }

  function openSetupModal(): void {
    if (engine.roundState !== 'BETTING_OPEN') return;
    cfgVariant.value = engine.config.variant;
    cfgTurnMode.value = engine.config.turnMode;
    cfgLaPartage.checked = engine.config.laPartage;
    draftSeatCount = engine.players.length;
    draftPlayers = engine.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      balance: p.balance,
    }));
    syncSetupModalFields();
    if (typeof setupDialog.showModal === 'function') {
      setupDialog.showModal();
    } else {
      setupDialog.setAttribute('open', '');
    }
  }

  function closeSetupModal(): void {
    if (typeof setupDialog.close === 'function') {
      setupDialog.close();
    } else {
      setupDialog.removeAttribute('open');
    }
  }

  function syncSetupModalFields(): void {
    const isAmerican = cfgVariant.value === 'american';
    cfgLaPartage.disabled = isAmerican;
    if (isAmerican) cfgLaPartage.checked = false;
    laPartageRow.classList.toggle('is-disabled', isAmerican);

    seatCountControl.querySelectorAll<HTMLButtonElement>('.seg-btn').forEach((btn) => {
      const count = Number(btn.dataset.count);
      btn.classList.toggle('is-active', count === draftSeatCount);
    });

    while (draftPlayers.length < draftSeatCount) {
      const idx = draftPlayers.length;
      draftPlayers.push({
        id: `p${idx + 1}`,
        name: idx === 0 ? 'Player 1' : `Player ${idx + 1}`,
        color: PLAYER_COLORS[idx],
        isBot: idx > 0,
        balance: 1000,
      });
    }

    playerConfigList.innerHTML = '';
    for (let i = 0; i < draftSeatCount; i++) {
      const p = draftPlayers[i];
      const row = document.createElement('div');
      row.className = 'player-config-row';

      const dot = document.createElement('span');
      dot.className = 'seat-swatch';
      dot.style.width = '12px';
      dot.style.height = '24px';
      dot.style.background = p.color;

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'field-input';
      nameInput.value = p.name;
      nameInput.maxLength = 20;
      nameInput.addEventListener('input', () => {
        draftPlayers[i].name = nameInput.value.trim() || `Player ${i + 1}`;
      });

      const roleSelect = document.createElement('select');
      roleSelect.className = 'field-input';
      roleSelect.innerHTML = `
        <option value="human"${!p.isBot ? ' selected' : ''}>Human</option>
        <option value="bot"${p.isBot ? ' selected' : ''}>Bot</option>
      `;
      roleSelect.addEventListener('change', () => {
        draftPlayers[i].isBot = roleSelect.value === 'bot';
      });

      row.append(dot, nameInput, roleSelect);
      playerConfigList.append(row);
    }
  }

  // Event Listeners
  const onSoundClick = () => {
    soundEngine.muted = !soundEngine.muted;
    btnSound.textContent = soundEngine.muted ? 'Muted' : 'Sound On';
  };
  const onCloseSetupClick = () => closeSetupModal();
  const onResetBankrollsClick = () => {
    draftPlayers.forEach((p) => {
      p.balance = 1000;
    });
    setFeedback('Draft bankrolls reset to $1,000. Click Apply Settings to save.', 'neutral');
  };
  const onSetupSubmit = (e: Event) => {
    e.preventDefault();
    clearAllTimers();

    const nextVariant = parseWheelVariant(cfgVariant.value);
    const nextTurnMode = parseTurnMode(cfgTurnMode.value);
    const nextLaPartage = nextVariant === 'european' && cfgLaPartage.checked;

    engine.updateConfig({
      variant: nextVariant,
      turnMode: nextTurnMode,
      laPartage: nextLaPartage,
    });

    engine.setPlayers(draftPlayers.slice(0, draftSeatCount));
    closeSetupModal();

    announcement =
      nextTurnMode === 'sequential'
        ? `Place your bets — ${engine.activePlayer.name}'s turn`
        : 'Place your bets — Open Table';
    setFeedback('Table rules updated.', 'neutral');
    syncHUD();

    if (nextTurnMode === 'sequential') {
      maybeRunBotTurn();
    } else {
      runSimultaneousBots();
    }
  };
  const onSpinClick = () => {
    if (engine.roundState !== 'BETTING_OPEN') return;
    if (engine.bets.length === 0) {
      setFeedback('Place at least one bet before spinning.', 'error');
      return;
    }
    startSpinLifecycle();
  };

  btnSound.addEventListener('click', onSoundClick);
  btnSetup.addEventListener('click', openSetupModal);
  btnCloseSetup.addEventListener('click', onCloseSetupClick);
  cfgVariant.addEventListener('change', syncSetupModalFields);

  const segButtons = Array.from(seatCountControl.querySelectorAll<HTMLButtonElement>('.seg-btn'));
  const segHandlers = segButtons.map((btn) => {
    const handler = () => {
      draftSeatCount = Number(btn.dataset.count);
      syncSetupModalFields();
    };
    btn.addEventListener('click', handler);
    return { btn, handler };
  });

  btnResetBankrolls.addEventListener('click', onResetBankrollsClick);
  setupForm.addEventListener('submit', onSetupSubmit);
  btnUndo.addEventListener('click', handleUndo);
  btnClear.addEventListener('click', handleClear);
  btnDouble.addEventListener('click', handleDouble);
  btnRebet.addEventListener('click', handleRebet);
  btnConfirm.addEventListener('click', handleConfirmTurn);
  btnSpin.addEventListener('click', onSpinClick);

  // Initialize UI & Canvas loop
  renderChipRack();
  syncHUD();
  renderer.start();
  if (engine.config.turnMode === 'sequential') {
    maybeRunBotTurn();
  } else {
    runSimultaneousBots();
  }

  return {
    engine,
    destroy: () => {
      clearAllTimers();
      renderer.destroy();
      btnSound.removeEventListener('click', onSoundClick);
      btnSetup.removeEventListener('click', openSetupModal);
      btnCloseSetup.removeEventListener('click', onCloseSetupClick);
      cfgVariant.removeEventListener('change', syncSetupModalFields);
      segHandlers.forEach(({ btn, handler }) => btn.removeEventListener('click', handler));
      btnResetBankrolls.removeEventListener('click', onResetBankrollsClick);
      setupForm.removeEventListener('submit', onSetupSubmit);
      btnUndo.removeEventListener('click', handleUndo);
      btnClear.removeEventListener('click', handleClear);
      btnDouble.removeEventListener('click', handleDouble);
      btnRebet.removeEventListener('click', handleRebet);
      btnConfirm.removeEventListener('click', handleConfirmTurn);
      btnSpin.removeEventListener('click', onSpinClick);
    },
  };
}
