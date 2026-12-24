import './style.css';
import { Audio } from './audio/audio';
import { ARENA, GHOST, PLAYER, ROUND, SCORE, TICK_RATE, isBossRound } from './config/balance';
import type { UpgradeId } from './config/upgrades';
import { Input } from './input/input';
import { Renderer, ghostColor } from './render/renderer';
import {
  createRunLog, hashGame, recordCommand, recordRound, replayRun, type RunLog,
} from './replay/runLog';
import { Game } from './sim/game';
import { Practice } from './sim/practice';
import { bindFireKey } from './ui/keybind';
import { LessonView } from './ui/lesson';
import { loadBest, loadFireKey, loadTaught, saveBest, saveFireKey, saveTaught } from './ui/storage';
import { causeOfDeath, copyText, points, shareText, summary } from './ui/summary';
import { Ui, ghostCard, upgradeCard } from './ui/ui';

const TICK = 1 / TICK_RATE;
const COUNTDOWN = 1.8;

type Mode = 'menu' | 'countdown' | 'playing' | 'paused';

async function start(): Promise<void> {
  const arena = document.getElementById('arena')!;
  const renderer = new Renderer();
  await renderer.init(arena);
  const input = new Input(arena);
  const ui = new Ui();
  const audio = new Audio();
  ui.bindSound(audio);

  const savedKey = loadFireKey();
  let fireKeyName = savedKey?.label ?? null;
  input.setFireKey(savedKey);
  bindFireKey(savedKey, (key) => {
    fireKeyName = key?.label ?? null;
    input.setFireKey(key);
    saveFireKey(key);
  });

  let mode: Mode = 'menu';
  let game: Game | null = null;
  let log: RunLog = createRunLog(0);
  let countdown = 0;
  let countShown = 0;
  let owed = 0;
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
    countdown = COUNTDOWN;
    renderer.reset(game!);
    audio.startRound(game!.ghosts.length, !!game!.boss);
    setMode('countdown');
  };

  const newRun = () => {
    audio.unlock();
    const query = new URLSearchParams(location.search);
    if (import.meta.env.DEV && Number(query.get('round')) > 1) {
      void skipAhead(Number(query.get('round')));
      return;
    }
    practice = false;
    const wanted = Number(query.get('seed'));
    const seed = wanted || crypto.getRandomValues(new Uint32Array(1))[0]!;
    game = new Game(seed);
    log = createRunLog(seed);
    beginCountdown();
  };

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
    g.nextRound(pick, erase);
    recordRound(log, pick, erase);
    beginCountdown();
  };

  const bankButton = (g: Game) => ({
    label: `Bank ${points(g.score)} and end run`,
    quiet: true,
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
      body: final
        ? 'You beat everyone you’ve ever been. Bank your score and take the win, or erase one ghost forever and play on in endless mode.'
        : `Choose one ghost to erase forever. You also win back a heart, up to ${PLAYER.hearts}.`,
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
    const lines: string[] = [];
    if (erase !== null) lines.push(`Ghost ${erase} is gone for good.`);
    else if (g.boss) lines.push('The boss outlasted you, so you lost a heart and get no upgrade.');
    else {
      lines.push(
        `You got ${g.progress} of ${g.quota} cores${g.met ? '.' : ', so you lost a heart and get no upgrade.'}`,
      );
    }
    if (g.round === 1) {
      lines.push(`That round is now a ghost that repeats everything you did. Shoot it: it’s worth ${GHOST.coreValue} cores.`);
    } else if (isBossRound(next)) {
      lines.push(`Next is the boss: your ${ghosts} ghosts fight as one, and this time they aim at you.`);
    } else {
      lines.push(`Next you face ${ghosts} ghosts, worth ${GHOST.coreValue} cores each.`);
    }
    lines.push(
      `${g.offers.length ? 'Pick an upgrade to risk' : 'Risk'} round ${next}, or bank your score. If you die, you keep only ${kept}.`,
    );
    const risk = { label: `Risk round ${next}`, action: () => riskIt(g, null, erase) };
    ui.show({
      title: g.met ? (g.boss ? (g.offers.length ? 'Choose your reward' : 'Ready for more?') : `Round ${g.round} survived`)
        : g.boss ? 'Out of time' : 'Quota missed',
      body: lines.join('\n'),
      cards: g.offers.map((id) => upgradeCard(id, () => riskIt(g, id, erase))),
      buttons: g.offers.length ? [bankButton(g)] : [risk, bankButton(g)],
      afterPlay: true,
    });
  };

  const runOver = (g: Game) => {
    if (import.meta.env.DEV) {
      const same = hashGame(replayRun(log)) === hashGame(g);
      console.info(`[replay] seed ${log.seed}: ${same ? 'exact match' : 'MISMATCH'}`);
    }
    const best = loadBest();
    if (g.finalScore > best && !practice) saveBest(g.finalScore);
    audio.menu(g.status === 'dead' ? 'fall' : 'bank');

    const dead = g.status === 'dead';
    const wonNow = g.won && g.round === ROUND.final;
    ui.show({
      title: dead ? causeOfDeath(g) : wonNow ? 'You outlived yourself' : 'Score banked',
      body: dead
        ? `You fell in round ${g.round}${g.won ? ', after beating the final boss' : ''}.`
        : wonNow ? 'You beat the final boss and walked away a winner.'
        : `You walked away after round ${g.round}.`,
      content: summary({
        game: g, best, practice,
        ghostColor: (round) => `#${ghostColor(round).toString(16).padStart(6, '0')}`,
      }),
      buttons: [
        { label: 'Play again', action: newRun },
        {
          label: 'Copy result',
          quiet: true,
          action: (button) => {
            void copyText(shareText(g)).then((ok) => {
              button.textContent = ok ? 'Copied!' : 'Could not copy';
            });
          },
        },
      ],
      afterPlay: true,
    });
  };

  /** The tutorial is a game of its own: nothing in it is logged or scored. */
  const startTutorial = () => {
    audio.unlock();
    if (import.meta.env.DEV && /round|seed/.test(location.search)) return newRun();
    const p = new Practice(crypto.getRandomValues(new Uint32Array(1))[0]!);
    game = p;
    owed = 0;
    ui.hide();
    ui.hideHud();
    renderer.reset(p);
    audio.startRound(0, false);
    lesson.show(p, fireKeyName);
    setMode('playing');
  };

  const leaveTutorial = (finished: boolean) => {
    saveTaught();
    lesson.hide();
    if (!finished) {
      newRun();
      return;
    }
    setMode('menu');
    audio.menu('bank');
    ui.show({
      title: 'You’re ready',
      body: 'Every round lasts 20 seconds and leaves one more ghost of you behind.\nGet enough cores to earn an upgrade, but your ghosts will have it too.\nKilling a ghost counts as 3 cores.',
      buttons: [{ label: 'Start round 1', action: newRun }],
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
      body: '',
      buttons: [
        { label: 'Resume', action: resume },
        ...(game instanceof Practice
          ? [{ label: 'Skip tutorial', quiet: true, action: () => leaveTutorial(false) }]
          : []),
      ],
      showHelp: true,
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
  document.addEventListener('visibilitychange', () => document.hidden && pause());
  addEventListener('keydown', (e) => {
    if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
    if (mode === 'paused') resume();
    else pause();
  });

  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // Capped, so a long stall slows the game down instead of skipping ahead.
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (mode === 'countdown') {
      countdown -= dt;
      if (countdown <= 0) setMode('playing');
    }
    const n = mode === 'countdown' ? Math.ceil(countdown / (COUNTDOWN / 3)) : 0;
    if (n !== countShown) {
      countShown = n;
      ui.countdown(n > 0 ? String(n) : '');
      if (n > 0) audio.countdownBeep();
    }

    if (!game) return;
    if (mode === 'playing') {
      owed += dt;
      while (owed >= TICK && game.status === 'playing') {
        owed -= TICK;
        const cmd = input.command(game.player.x, game.player.y, ARENA.w);
        const lessonBefore = game instanceof Practice ? game.lesson : null;
        if (!lessonBefore) recordCommand(log, cmd);
        renderer.capture(game);
        game.step(cmd);
        renderer.onEvents(game, game.events);
        audio.onEvents(game, game.events);
        if (game instanceof Practice) {
          if (game.lesson !== lessonBefore) {
            audio.menu('pick');
            audio.startRound(game.ghosts.length, false);
            renderer.capture(game); // ghosts may have come or gone
          }
          if (game.lesson === 'done') break;
        } else audio.tick(game);
      }
      audio.setMood(game.slowTicks > 0 ? 'slow' : 'play');
    }
    const live = mode === 'playing' && game.status === 'playing';
    const smooth = live || mode === 'paused' || (mode === 'countdown' && game.tick > 0);
    renderer.draw(game, smooth ? owed / TICK : 1, mode === 'paused' ? 0 : dt);
    if (game instanceof Practice) {
      if (game.lesson !== 'done') lesson.show(game, fireKeyName);
      else if (mode === 'playing') leaveTutorial(true);
      return;
    }
    ui.hud(game, input.autoFire ? fireKeyName : null);
    if (mode === 'playing' && !live) {
      setMode('menu');
      if (game.status !== 'roundOver') runOver(game);
      else if (game.mustErase) bossBeaten(game);
      else roundOver(game);
    }
  };
  requestAnimationFrame(frame);

  const best = loadBest();
  const experienced = best > 0 || loadTaught();
  ui.show({
    title: 'Yesterme',
    body: `Every round, you fight everyone you’ve ever been.${
      best ? `\nYour best is ${points(best)}.` : ''
    }`,
    buttons: experienced
      ? [{ label: 'Play', action: newRun }, { label: 'Tutorial', quiet: true, action: startTutorial }]
      : [{ label: 'Play', action: startTutorial }],
    showHelp: true,
  });

  if (import.meta.env.DEV) Object.assign(window, { debugGame: () => game });
}

start().catch((err: unknown) => {
  console.error(err);
  document.getElementById('panel')!.hidden = false;
  document.getElementById('panel-title')!.textContent = 'The game could not start';
  document.getElementById('panel-body')!.textContent =
    'It needs WebGL. Try updating your browser or turning on hardware acceleration.';
});
