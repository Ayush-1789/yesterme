import './style.css';
import { Audio } from './audio/audio';
import { ARENA, PLAYER, ROUND, SCORE, SWAP, TICK_RATE, ULTIMATE, isBossRound } from './config/balance';
import { DIFFICULTIES, DIFFICULTY_IDS, type DifficultyId } from './config/difficulty';
import { comboHints, type UpgradeId } from './config/upgrades';
import { autoAim } from './input/autoAim';
import { Input } from './input/input';
import { TouchControls } from './input/touch';
import { Renderer, ghostColor } from './render/renderer';
import { SLOW_MOTION, SlowMotion } from './render/slowMotion';
import {
  createRunLog, hashGame, recordCommand, recordRound, replayRun, type RunLog,
} from './replay/runLog';
import { Game } from './sim/game';
import { Practice } from './sim/practice';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge } from './ui/challenge';
import { bindFullscreen, bindShake } from './ui/display';
import { Haptics } from './ui/haptics';
import { bindFireKey } from './ui/keybind';
import { LessonView } from './ui/lesson';
import {
  hasPlayed, loadBest, loadDaily, loadDifficulty, loadFireKey, loadTaught, saveBest, saveDaily,
  saveDifficulty, saveFireKey, saveTaught,
} from './ui/storage';
import { points } from './ui/dom';
import { howItWorks, roundRecap } from './ui/recap';
import { causeOfDeath, copyText, shareText, summary } from './ui/summary';
import { bindArrange } from './ui/arrange';
import { SettingsMenu } from './ui/settings';
import { Ui, difficultyCard, ghostCard, upgradeCard, upgradeChips } from './ui/ui';

const TICK = 1 / TICK_RATE;
const COUNTDOWN = 1.8;
/** How long R must be held to restart, so a slip in the middle of a run costs nothing. */
const RESTART_MS = 500;

type Mode = 'menu' | 'countdown' | 'playing' | 'paused';

/** Which run to play, and what it is measured against. */
interface Setup {
  seed: number;
  difficulty: DifficultyId;
  /** A friend's score to beat. */
  target: number | null;
  /** The day whose challenge this is. */
  day: string | null;
}

async function start(): Promise<void> {
  const arena = document.getElementById('arena')!;
  const renderer = new Renderer();
  await renderer.init(arena);
  const touch = new TouchControls(() => pause());
  const input = new Input(arena, touch);
  const ui = new Ui();
  const audio = new Audio();
  ui.bindSound(audio);
  const haptics = new Haptics();
  const slowMotion = new SlowMotion();
  bindArrange(touch);
  const settings = new SettingsMenu();
  bindShake(renderer);
  bindFullscreen(() => pause());

  const savedKey = loadFireKey();
  let fireKeyName = savedKey?.label ?? null;
  let fireKeyCode = savedKey?.code ?? null;
  input.setFireKey(savedKey);
  bindFireKey(savedKey, (key) => {
    fireKeyName = key?.label ?? null;
    fireKeyCode = key?.code ?? null;
    input.setFireKey(key);
    saveFireKey(key);
  });

  let mode: Mode = 'menu';
  let game: Game | null = null;
  let log: RunLog = createRunLog(0);
  let countdown = 0;
  let countShown = 0;
  let owed = 0;
  /** Real seconds left to watch a round that ended with a lost heart. */
  let ending = 0;
  let practice = false;
  let resumeTo: 'countdown' | 'playing' = 'playing';

  const setMode = (next: Mode) => {
    mode = next;
    input.enabled = next === 'countdown' || next === 'playing';
    if (!input.enabled) input.clear();
    document.body.classList.toggle('in-play', input.enabled);
    audio.setMood(input.enabled ? 'play' : 'menu');
  };

  const beginCountdown = () => {
    ui.hide();
    owed = 0;
    ending = 0;
    slowMotion.stop();
    countdown = COUNTDOWN;
    renderer.reset(game!);
    audio.startRound(game!.ghosts.length, !!game!.boss);
    setMode('countdown');
  };

  const query = new URLSearchParams(location.search);
  const challenge = parseChallenge(query.get('run'));

  const randomRun = (difficulty: DifficultyId): Setup => ({
    difficulty,
    seed: Number(query.get('seed')) || crypto.getRandomValues(new Uint32Array(1))[0]!,
    target: null, day: null,
  });
  const dailyRun = (): Setup => {
    const day = dayOf(new Date());
    // One difficulty for everyone, so scores can be compared.
    return { seed: dailySeed(day), difficulty: 'medium', target: null, day };
  };
  const challengeRun = (): Setup => {
    if (!challenge) return randomRun(loadDifficulty());
    const { seed, difficulty, score } = challenge;
    // A friend's link to today's challenge counts as playing it.
    const today = dailyRun();
    const isToday = seed === today.seed && difficulty === today.difficulty;
    return { seed, difficulty, target: score, day: isToday ? today.day : null };
  };
  let setup: Setup = { seed: 0, difficulty: 'medium', target: null, day: null };

  const newRun = (next: Setup) => {
    audio.unlock();
    stopRestart();
    setup = next;
    if (import.meta.env.DEV && Number(query.get('round')) > 1) {
      void skipAhead(Number(query.get('round')));
      return;
    }
    practice = false;
    game = new Game(setup.seed, setup.difficulty);
    log = createRunLog(setup.seed, setup.difficulty);
    beginCountdown();
  };

  /** The same cores again for a challenge or the daily one, otherwise a fresh run. */
  const isFixed = () => setup.target !== null || setup.day !== null;
  const again = () => newRun(isFixed() ? setup : randomRun(setup.difficulty));

  const chooseDifficulty = () => {
    setMode('menu');
    game = null;
    ui.hideHud();
    ui.show({
      title: 'Choose a difficulty',
      body: '',
      cards: DIFFICULTY_IDS.map((id) => difficultyCard(DIFFICULTIES[id], loadBest(id), () => {
        saveDifficulty(id);
        newRun(randomRun(id));
      })),
      focusCard: DIFFICULTY_IDS.indexOf(loadDifficulty()),
      buttons: [{ label: 'Back', quiet: true, action: showTitle }],
    });
  };
  /** The run the link asked for, or one of your own. */
  const firstRun = () => (challenge ? newRun(challengeRun()) : chooseDifficulty());

  let restartTimer = 0;
  const stopRestart = () => {
    clearTimeout(restartTimer);
    document.getElementById('restarting')!.hidden = true;
  };
  const startRestart = () => {
    stopRestart();
    document.getElementById('restarting')!.hidden = false;
    restartTimer = window.setTimeout(again, RESTART_MS);
  };
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyR' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!game || game instanceof Practice || settings.isOpen || fireKeyCode === 'KeyR') return;
    startRestart();
  });
  addEventListener('keyup', (e) => e.code === 'KeyR' && stopRestart());
  addEventListener('blur', stopRestart);

  /** Dev only: ?round=5 lets the test bot play the earlier rounds for you. */
  const skipAhead = async (target: number) => {
    const { playBot } = await import('../tests/bot');
    for (let seed = 1; seed <= 40; seed++) {
      const run = playBot(seed, target - 1, false);
      if (run.game.status !== 'banked') continue;
      // Replaying without the bank leaves a legal run, waiting for its next choice.
      log = { ...run.log, banked: false };
      game = replayRun(log);
      practice = true;
      renderer.reset(game);
      if (game.mustErase) bossBeaten(game);
      else roundOver(game);
      return;
    }
  };

  const riskIt = (g: Game, pick: UpgradeId | null, erase: number | null) => {
    audio.menu('pick');
    const unlocked = pick ? comboHints(g.player.upgrades, pick).unlocks : [];
    g.nextRound(pick, erase);
    recordRound(log, pick, erase);
    beginCountdown();
    if (unlocked.length) renderer.announce(`★ ${unlocked.map((c) => c.name).join(' and ')} unlocked!`, 3);
    else if (g.round === SWAP.round) renderer.announce('Break a ghost and you take its place', 4);
  };

  const bankButton = (g: Game) => ({
    label: `Bank ${points(g.score)} and end run`,
    gold: true,
    action: () => {
      g.bank();
      log.banked = true;
      runOver(g);
    },
  });

  const bossBeaten = (g: Game) => {
    const final = g.round === ROUND.final;
    ui.show({
      title: final ? 'You outlived yourself' : 'Boss beaten',
      tone: 'good',
      body: final ? 'You beat everyone you’ve ever been.' : `You win back a heart, up to ${PLAYER.hearts}.`,
      prompt: final
        ? 'Take the win and bank your score, or erase one ghost and play on in endless mode'
        : 'Choose one ghost to erase forever',
      cards: g.tracks.map((t) =>
        ghostCard(t, ghostColor(t.round), () => {
          audio.menu('pick');
          roundOver(g, t.round);
        }),
      ),
      buttons: final ? [bankButton(g)] : [],
      afterPlay: true,
    });
  };

  const roundOver = (g: Game, erase: number | null = null) => {
    const next = g.round + 1;
    const kept = points(Math.floor(g.score * SCORE.keptOnDeath));
    const ghosts = g.tracks.length - (erase === null ? 0 : 1);
    const body = erase !== null ? `Ghost ${erase} is gone for good.`
      : g.round === 1 ? 'That round is now a ghost that repeats everything you did. Shoot it when you meet it.'
      : next === SWAP.round ? 'Your ghosts aim at you again. Break one and you teleport to where it was.'
      : isBossRound(next) ? 'In a boss round your ghosts stop repeating themselves: they aim at you.'
      : !g.met ? 'No upgrade this time.'
      : '';
    const risk = { label: `Play round ${next}`, action: () => riskIt(g, null, erase) };
    ui.show({
      title: g.met ? (g.boss ? (g.offers.length ? 'Choose your reward' : 'Ready for more?') : `Round ${g.round} survived`)
        : g.boss ? 'Out of time' : 'Quota missed',
      tone: g.met ? 'good' : 'bad',
      body,
      content: roundRecap(g, ghosts),
      prompt: g.offers.length ? !g.player.upgrades.length
          ? 'Pick your Origin, the upgrade that shapes all the others, or bank your score'
          : `Pick an upgrade to play round ${next}, or bank your score` : '',
      note: `If you die, you keep only ${kept} of your ${points(g.score)}.`,
      cards: g.offers.map((id) => upgradeCard(id, g.player.upgrades, () => riskIt(g, id, erase))),
      buttons: g.offers.length ? [bankButton(g)] : [risk, bankButton(g)],
      afterPlay: true,
    });
  };

  const runOver = (g: Game) => {
    if (import.meta.env.DEV) {
      const same = hashGame(replayRun(log)) === hashGame(g);
      console.info(`[replay] seed ${log.seed}: ${same ? 'exact match' : 'MISMATCH'}`);
    }
    const difficulty = g.difficulty.id;
    const best = loadBest(difficulty);
    if (g.finalScore > best && !practice) saveBest(difficulty, g.finalScore);
    let daily = null;
    if (setup.day && !practice) {
      const before = loadDaily(setup.day);
      daily = { ...before, best: Math.max(before.best, g.finalScore), tries: before.tries + 1 };
      saveDaily(daily);
    }
    audio.menu(g.status === 'dead' ? 'fall' : 'bank');

    const dead = g.status === 'dead';
    const wonNow = g.won && g.round === ROUND.final;
    ui.show({
      tone: dead ? 'bad' : wonNow ? 'good' : 'gold',
      title: dead ? causeOfDeath(g) : wonNow ? 'You outlived yourself' : 'Score banked',
      body: dead
        ? `You fell in round ${g.round}${g.won ? ', after beating the final boss' : ''}.`
        : wonNow ? 'You beat the final boss and walked away a winner.'
        : `You walked away after round ${g.round}.`,
      content: summary({
        game: g, best, practice, daily, target: practice ? null : setup.target,
        ghostColor: (round) => `#${ghostColor(round).toString(16).padStart(6, '0')}`,
      }),
      buttons: [
        { label: isFixed() ? 'Try again' : 'Play again', action: again },
        { label: 'Challenge a friend', quiet: true, action: (button) => void share(g, button) },
        { label: 'Menu', quiet: true, action: showTitle },
      ],
      afterPlay: true,
    });
  };

  const share = async (g: Game, button: HTMLButtonElement) => {
    // A link only helps if it leads somewhere others can open.
    const shareable = import.meta.env.DEV || (location.protocol === 'https:' && window.top === window);
    const code = challengeCode({ seed: log.seed, score: g.finalScore, round: g.round, difficulty: g.difficulty.id });
    const link = shareable && !practice ? `${location.origin}${location.pathname}?run=${code}` : null;
    const text = shareText(g, link, setup.day && dayName(setup.day));
    if (touch.active && navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        // Closing the share sheet is a choice. Anything else falls back to copying.
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    button.textContent = (await copyText(text)) ? 'Copied! Now paste it' : 'Could not copy';
  };

  /** The tutorial is a game of its own: nothing in it is logged or scored. */
  const startTutorial = () => {
    audio.unlock();
    if (import.meta.env.DEV && /round|seed/.test(location.search)) return newRun(randomRun(loadDifficulty()));
    const p = new Practice(crypto.getRandomValues(new Uint32Array(1))[0]!);
    game = p;
    owed = 0;
    ending = 0;
    slowMotion.stop();
    ui.hide();
    ui.hideHud();
    renderer.reset(p);
    audio.startRound(0, false);
    lesson.show(p, fireKeyName, touch.active);
    setMode('playing');
  };

  const leaveTutorial = (finished: boolean) => {
    saveTaught();
    lesson.hide();
    if (!finished) {
      firstRun();
      return;
    }
    setMode('menu');
    audio.menu('bank');
    ui.show({
      title: 'You’re ready',
      tone: 'good',
      body: `Every round lasts ${ROUND.ticks / TICK_RATE} seconds and leaves one more ghost of you behind.\nGet enough cores to earn an upgrade, but your ghosts will have it too.\nKilling a ghost counts as 3 cores.`,
      buttons: [{ label: challenge ? 'Accept the challenge' : 'Choose a difficulty', action: firstRun }],
      afterPlay: true,
    });
  };
  const lesson = new LessonView();

  const pause = () => {
    if (mode !== 'playing' && mode !== 'countdown') return;
    resumeTo = mode;
    setMode('paused');
    ui.show({
      title: 'Paused',
      body: !game || game instanceof Practice ? ''
        : game.boss ? `Round ${game.round}: break your ghosts, then the heart they protect.`
        : `Round ${game.round} on ${game.difficulty.name}: ${game.progress} of ${game.quota} cores so far.`,
      ...(game?.player.upgrades.length ? { content: upgradeChips(game.player.upgrades) } : {}),
      buttons: [
        { label: 'Resume', action: resume },
        ...(game instanceof Practice
          ? [{ label: 'Skip tutorial', quiet: true, action: () => leaveTutorial(false) }]
          : [{ label: 'Restart run', quiet: true, action: again }]),
        { label: 'Quit to menu', quiet: true, action: showTitle },
      ],
      note: game instanceof Practice ? '' : 'If you restart or quit, this run’s score is lost.',
      showSettings: true,
    });
  };
  const resume = () => {
    audio.unlock();
    ui.hide();
    // A short countdown gives your hands time to get back.
    countdown = resumeTo === 'countdown' ? COUNTDOWN : COUNTDOWN / 2;
    setMode('countdown');
  };
  addEventListener('blur', pause);
  matchMedia('(orientation: portrait)').addEventListener('change', (e) => {
    if (e.matches && touch.active) pause();
  });
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  addEventListener('keydown', (e) => {
    if (settings.isOpen) {
      if (e.code === 'Escape' && !e.repeat && !touch.arranging) settings.close();
      return;
    }
    if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
    if (mode === 'paused') resume();
    else pause();
  });

  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // Capped, so a long stall slows the game down instead of skipping ahead.
    const realDt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dt = mode === 'playing' ? slowMotion.pass(realDt) : realDt;
    ui.hurt(mode === 'playing' && slowMotion.active);

    if (mode === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) {
        // A dash or ultimate tapped too early would otherwise be spent on the first tick.
        input.dropTaps();
        setMode('playing');
      }
    }
    const n = mode === 'countdown' ? Math.ceil(countdown / (COUNTDOWN / 3)) : 0;
    if (n !== countShown) {
      countShown = n;
      ui.countdown(n > 0 ? String(n) : '');
      if (n > 0) audio.countdownBeep();
    }

    if (!game) return;
    const playing = game;
    const { player } = game;
    if (mode === 'playing') {
      owed += dt;
      while (owed >= TICK && game.status === 'playing') {
        owed -= TICK;
        const cmd = input.command(player.x, player.y, ARENA.w, () => autoAim(playing));
        const lessonBefore = game instanceof Practice ? game.lesson : null;
        if (!lessonBefore) recordCommand(log, cmd);
        renderer.capture(game);
        game.step(cmd);
        renderer.onEvents(game, game.events);
        audio.onEvents(game, game.events);
        haptics.onEvents(game, game.events);
        if (game.events.some((e) => e.type === 'playerHit' || e.type === 'quotaMissed')) {
          slowMotion.start();
          if (game.status !== 'playing') ending = SLOW_MOTION.ending;
        }
        if (game instanceof Practice) {
          if (game.lesson !== lessonBefore) {
            audio.menu('pick');
            audio.startRound(game.ghosts.length, false);
            renderer.capture(game); // ghosts may have come or gone
          }
          if (game.lesson === 'done') break;
        } else audio.tick(game);
      }
      audio.setMood(game.slowTicks > 0 || slowMotion.active ? 'slow' : 'play');
    }
    const live = mode === 'playing' && game.status === 'playing';
    const smooth = live || mode === 'paused' || (mode === 'countdown' && game.tick > 0);
    renderer.draw(game, smooth ? owed / TICK : 1, mode === 'paused' ? 0 : dt, realDt);
    const autoFireKey = input.autoFire && !touch.active ? fireKeyName : null;
    touch.show(game.charge / ULTIMATE.charge, player.dashCooldown === 0);
    if (game instanceof Practice) {
      ui.autoFire(autoFireKey);
      if (game.lesson !== 'done') lesson.show(game, fireKeyName, touch.active);
      else if (mode === 'playing') leaveTutorial(true);
      return;
    }
    ui.hud(game, autoFireKey);
    if (mode === 'playing' && !live) {
      ending -= realDt;
      if (ending > 0) return;
      setMode('menu');
      if (game.status !== 'roundOver') runOver(game);
      else if (game.mustErase) bossBeaten(game);
      else roundOver(game);
    }
  };
  requestAnimationFrame(frame);

  const showTitle = () => {
    setMode('menu');
    stopRestart();
    lesson.hide();
    game = null;
    ui.hideHud();
    const today = loadDaily(dayOf(new Date()));
    const lines = ['Every round, you fight everyone you’ve ever been.'];
    if (challenge) {
      lines.push(`You’ve been challenged: beat ${points(challenge.score)} points on ${DIFFICULTIES[challenge.difficulty].name}, set in round ${challenge.round}.`);
      if (!challenge.sameRules) lines.push('The game has changed since, so this run won’t match theirs exactly.');
    }
    const bests = [
      ...DIFFICULTY_IDS.filter((d) => loadBest(d))
        .map((d) => `Your best on ${DIFFICULTIES[d].name}: ${points(loadBest(d))}.`),
      ...(today.tries ? [`Today’s challenge: ${points(today.best)}.`] : []),
    ];
    if (bests.length) lines.push(bests.join(' '));

    const accept = { label: 'Accept challenge', action: () => newRun(challengeRun()) };
    const experienced = hasPlayed() || loadTaught();
    ui.show({
      title: 'Yesterme',
      body: lines.join('\n'),
      ...(challenge ? {} : { content: howItWorks() }),
      buttons: experienced
        ? [
          ...(challenge ? [accept] : []),
          { label: challenge ? 'Random run' : 'Play', quiet: !!challenge, action: chooseDifficulty },
          { label: 'Daily challenge', quiet: true, action: () => newRun(dailyRun()) },
          { label: 'Tutorial', quiet: true, action: startTutorial },
        ]
        : [
          { label: challenge ? 'Learn to play first' : 'Play', action: startTutorial },
          ...(challenge ? [{ ...accept, quiet: true }] : []),
        ],
      showSettings: true,
    });
  };
  showTitle();

  if (import.meta.env.DEV) Object.assign(window, { debugGame: () => game });
}

start().catch((err: unknown) => {
  console.error(err);
  document.getElementById('panel')!.hidden = false;
  document.getElementById('panel-title')!.textContent = 'The game could not start';
  document.getElementById('panel-body')!.textContent =
    'It needs WebGL. Try updating your browser or turning on hardware acceleration.';
});
