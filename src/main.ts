import './style.css';
import { Audio } from './audio/audio';
import { ARENA, PLAYER, ROUND, SCORE, SWAP, TICK_RATE, ULTIMATE } from './config/balance';
import { DIFFICULTIES, DIFFICULTY_IDS, type DifficultyId } from './config/difficulty';
import type { Threat } from './config/enemies';
import { MODES, MODE_IDS, isMode, type ModeId } from './config/modes';
import { BOOSTERS, creditsFor, heartPrice, lookOf, type BoosterId } from './config/shop';
import { FIRST_SHIP, SHIPS, type ShipId } from './config/ships';
import { TWISTS, twistOf, type TwistId } from './config/twists';
import { COMBOS, comboHints, combosOf, type UpgradeId } from './config/upgrades';
import { autoAim } from './input/autoAim';
import { Input } from './input/input';
import { TouchControls } from './input/touch';
import { Renderer, ghostColor } from './render/renderer';
import { SLOW_MOTION, SlowMotion } from './render/slowMotion';
import {
  createRunLog, hashGame, recordCommand, recordExtra, recordRound, recordTwist, replayRun, type RunLog,
} from './replay/runLog';
import { Game } from './sim/game';
import { Practice } from './sim/practice';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge } from './ui/challenge';
import { bindFullscreen, bindShake } from './ui/display';
import { Haptics } from './ui/haptics';
import { bindFireKey } from './ui/keybind';
import { LessonView } from './ui/lesson';
import {
  hasPlayed, loadBest, loadDaily, loadDifficulty, loadFireKey, loadMet, loadMode, loadModeBest,
  loadTaught, loadTwist, loadTwistBest, loadWallet, saveBest, saveDaily, saveDifficulty, saveFireKey, saveMet,
  saveMode, saveTaught, saveTwist, saveWallet,
} from './ui/storage';
import { copyText, plural, points } from './ui/dom';
import { bindInstall } from './ui/install';
import { loadoutPicker, type Packed } from './ui/loadout';
import { meetCards, threatsOf } from './ui/meet';
import { modeCard, twistCard, twistMenu, twistRules } from './ui/modeCards';
import { howItWorks, roundRecap } from './ui/recap';
import { shopScreen } from './ui/shop';
import { causeOfDeath, modeName, shareText, summary } from './ui/summary';
import { earn, findCombos, pay, reward } from './ui/wallet';
import { bindArrange } from './ui/arrange';
import { SettingsMenu } from './ui/settings';
import { Ui, difficultyCard, ghostCard, ultimateRunning, upgradeCard, upgradeChips } from './ui/ui';

const TICK = 1 / TICK_RATE;
const COUNTDOWN = 1.8;
/** How long R must be held to restart, so a slip in the middle of a run costs nothing. */
const RESTART_MS = 500;

/** What the screen is doing. */
type Phase = 'menu' | 'countdown' | 'playing' | 'paused';

/** Which run to play, and what it is measured against. */
interface Setup {
  seed: number;
  difficulty: DifficultyId;
  mode: ModeId;
  ship: ShipId;
  /** Paid for when the run starts. Never in a challenge or the daily one. */
  booster: BoosterId | null;
  /** What an Obsession run is about. */
  twist: TwistId | null;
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

  let mode: Phase = 'menu';
  let met = new Set<Threat>();
  const dress = () => renderer.wear(loadWallet().wearing);
  dress();
  bindInstall();
  let game: Game | null = null;
  let log: RunLog = createRunLog(0);
  let countdown = 0;
  let countShown = 0;
  let owed = 0;
  /** Real seconds left to watch a round that ended with a lost heart. */
  let ending = 0;
  let practice = false;
  let resumeTo: 'countdown' | 'playing' = 'playing';

  const setMode = (next: Phase) => {
    mode = next;
    input.enabled = next === 'countdown' || next === 'playing';
    if (!input.enabled) input.clear();
    document.body.classList.toggle('in-play', input.enabled);
    audio.setMood(input.enabled ? 'play' : 'menu');
  };

  const beginCountdown = () => {
    ui.hide();
    // Without a clock the arena is still full. You only need a moment to find yourself.
    const midway = !game!.mode.timed && game!.tick > 0;
    owed = 0;
    ending = 0;
    slowMotion.stop();
    countdown = midway ? COUNTDOWN / 2 : COUNTDOWN;
    renderer.reset(game!);
    audio.startRound(Math.min(8, game!.crowd?.size ?? game!.ghosts.length), !!game!.boss);
    setMode('countdown');
    const twists = game!.twists.map((t) => twistOf(t.id));
    if (twists.length) renderer.announce(twists.map((t) => t.hint).join('. '), 5);
  };

  /** Names go once you have spent a round with an enemy. */
  const learn = (g: Game) => {
    const faced = threatsOf(g);
    if (faced.every((id) => met.has(id))) return;
    met = new Set([...met, ...faced]);
    saveMet(g.mode.id, met);
    renderer.met = met;
  };

  /** Straight into the countdown, unless there is someone you do not know yet. */
  const meetThenPlay = (g: Game) => {
    const fresh = threatsOf(g).filter((id) => !met.has(id));
    if (!fresh.length) {
      beginCountdown();
      return;
    }
    setMode('menu');
    renderer.reset(g);
    const endless = !g.mode.timed && g.round === 1;
    ui.show({
      title: endless ? 'Endless' : fresh.length > 1 ? 'New enemies' : 'New enemy',
      body: endless ? `There are no rounds and no clock. Every ${g.quota} cores or so bring an upgrade, and a kill counts as 3. Take too long and the enemies get tougher. You start against:` : '',
      content: meetCards(fresh),
      buttons: [
        { label: g.round === 1 ? 'Start' : 'Fight', action: beginCountdown },
        ...(g.round === 1 ? [{ label: 'Menu', quiet: true, action: showTitle }] : []),
      ],
      afterPlay: g.round > 1,
    });
  };

  const query = new URLSearchParams(location.search);
  const challenge = parseChallenge(query.get('run'));

  const randomRun = (
    difficulty: DifficultyId, gameMode: ModeId, twist: TwistId | null = null, booster: BoosterId | null = null,
  ): Setup => ({
    difficulty, mode: gameMode, twist, booster, ship: loadWallet().ship,
    seed: Number(query.get('seed')) || crypto.getRandomValues(new Uint32Array(1))[0]!,
    target: null, day: null,
  });
  const dailyRun = (): Setup => {
    const day = dayOf(new Date());
    // One difficulty and one ship for everyone, so scores can be compared.
    return { seed: dailySeed(day), difficulty: 'medium', mode: 'classic', ship: FIRST_SHIP, booster: null, twist: null, target: null, day };
  };
  const challengeRun = (): Setup => {
    if (!challenge) return randomRun(loadDifficulty(), loadMode());
    const { seed, difficulty, mode: gameMode, ship, twist, score } = challenge;
    // A friend's link to today's challenge counts as playing it.
    const today = dailyRun();
    const isToday = seed === today.seed && difficulty === today.difficulty && gameMode === today.mode;
    return { seed, difficulty, mode: gameMode, ship, twist, booster: null, target: score, day: isToday ? today.day : null };
  };
  let setup: Setup = {
    seed: 0, difficulty: 'medium', mode: 'classic', ship: FIRST_SHIP, booster: null, twist: null, target: null, day: null,
  };

  const know = (gameMode: ModeId) => {
    met = loadMet(gameMode);
    renderer.met = met;
  };

  /** Pays for a booster. Without the credits for it you simply go without. */
  const charge = (booster: BoosterId | null): BoosterId | null => {
    const paid = booster && pay(loadWallet(), BOOSTERS.find((b) => b.id === booster)!.price);
    if (paid) saveWallet(paid);
    return paid ? booster : null;
  };

  const newRun = (next: Setup) => {
    audio.unlock();
    stopRestart();
    setup = next;
    if (import.meta.env.DEV && (Number(query.get('round')) > 1 || query.has('twist') || query.has('mode'))) {
      void skipAhead(Number(query.get('round')) || 1);
      return;
    }
    practice = false;
    game = new Game(setup.seed, setup.difficulty, setup.mode, setup);
    log = createRunLog(setup.seed, setup.difficulty, setup.mode, setup);
    know(setup.mode);
    openRound(game);
  };

  /** Asks for a twist first, if there is one to choose. */
  const openRound = (g: Game) => {
    if (g.status === 'choosing') chooseTwist(g);
    else meetThenPlay(g);
  };

  const chooseTwist = (g: Game) => {
    setMode('menu');
    const boss = g.mode.isBoss(g.round);
    ui.show({
      title: boss ? `Round ${g.round}: the boss` : `Round ${g.round}`,
      body: '',
      prompt: g.twistOffers[0]!.length > 1 ? 'Choose a pair of twists. The harder one pays more' : 'Choose a twist. The harder one pays more',
      cards: g.twistOffers.map((pick, i) => twistCard(pick, g, () => {
        audio.menu('pick');
        g.chooseTwist(i);
        recordTwist(log, i);
        meetThenPlay(g);
      })),
      // Easy to get out of before the run has begun. After that there is the pause screen.
      buttons: g.round === 1 ? [{ label: 'Menu', quiet: true, action: showTitle }] : [],
      focusCard: 0,
      afterPlay: g.round > 1,
    });
  };

  /** The same cores again for a challenge or the daily one, otherwise a fresh run. */
  const isFixed = () => setup.target !== null || setup.day !== null;
  const again = () => {
    if (isFixed()) return newRun(setup);
    // Starting over in the first round does not use up what you paid for.
    const unused = game && game.round === 1 && (game.status === 'playing' || game.status === 'choosing');
    newRun(randomRun(setup.difficulty, setup.mode, setup.twist, unused ? setup.booster : null));
  };

  const chooseMode = () => {
    setMode('menu');
    game = null;
    ui.hideHud();
    ui.show({
      title: 'Choose a mode',
      body: '',
      cards: MODE_IDS.map((id) => modeCard(MODES[id], loadModeBest(id), () => {
        saveMode(id);
        if (id === 'obsession') chooseObsession();
        else chooseDifficulty(id);
      })),
      focusCard: MODE_IDS.indexOf(loadMode()),
      buttons: [{ label: 'Back', quiet: true, action: showTitle }],
    });
  };

  const chooseObsession = () => {
    let twist = loadTwist();
    ui.show({
      title: 'Obsession: pick your twist',
      body: '',
      content: twistMenu(twist, (id) => loadTwistBest('obsession', id), (id) => (twist = id)),
      buttons: [
        {
          label: 'Play this twist',
          action: () => {
            saveTwist(twist);
            chooseDifficulty('obsession', twist);
          },
        },
        { label: 'Back', quiet: true, action: chooseMode },
      ],
    });
  };

  const chooseDifficulty = (
    gameMode: ModeId, twist: TwistId | null = null, packed: Packed = { ship: loadWallet().ship, booster: null },
  ) => {
    const back = () => chooseDifficulty(gameMode, twist, { ship: loadWallet().ship, booster: packed.booster });
    ui.show({
      title: `${twist ? twistOf(twist).name : MODES[gameMode].name}: choose a difficulty`,
      body: '',
      content: loadoutPicker(packed, () => openShop(back)),
      cards: DIFFICULTY_IDS.map((id) => difficultyCard(DIFFICULTIES[id], loadBest(id, gameMode, twist), () => {
        saveDifficulty(id);
        newRun(randomRun(id, gameMode, twist, charge(packed.booster)));
      })),
      focusCard: DIFFICULTY_IDS.indexOf(loadDifficulty()),
      buttons: [{ label: 'Back', quiet: true, action: twist ? chooseObsession : chooseMode }],
    });
  };

  const openShop = (back: () => void) => {
    ui.show({
      title: 'Shop',
      body: '',
      content: shopScreen((bought) => {
        audio.unlock();
        audio.menu(bought ? 'bank' : 'pick');
        dress();
      }),
      buttons: [{ label: 'Back', quiet: true, action: back }],
    });
  };
  /** The run the link asked for, or one of your own. */
  const firstRun = () => (challenge ? newRun(challengeRun()) : chooseMode());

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

  /** Dev only: ?round=5&mode=twist&twist=lava,frozen lets the test bot play the earlier rounds for you. */
  const skipAhead = async (target: number) => {
    const { playBot } = await import('../tests/bot');
    const forced = query.get('twist')?.split(',').filter((id) => TWISTS.some((t) => t.id === id)) as TwistId[] | undefined;
    const wanted = query.get('mode');
    const gameMode = isMode(wanted) ? wanted : forced ? 'twist' : setup.mode;
    const loadout = { ship: setup.ship, booster: setup.booster, twist: gameMode === 'obsession' ? forced?.[0] ?? 'blackout' : null };
    know(gameMode);
    if (target === 1) {
      game = new Game(setup.seed, setup.difficulty, gameMode, loadout);
      log = createRunLog(setup.seed, setup.difficulty, gameMode, loadout);
      practice = true;
      if (forced && gameMode === 'twist') game.twistOffers = [forced];
      openRound(game);
      return;
    }
    for (let seed = 1; seed <= 40; seed++) {
      const run = playBot(seed, target - 1, false, 'medium', gameMode, loadout);
      if (run.game.status !== 'banked') continue;
      // Replaying without the bank leaves a legal run, waiting for its next choice.
      log = { ...run.log, banked: false };
      game = replayRun(log);
      practice = true;
      renderer.reset(game);
      if (forced && gameMode === 'twist') {
        game.nextRound(game.offers[0] ?? null);
        game.twistOffers = [forced];
        openRound(game);
      } else if (game.mustErase) bossBeaten(game);
      else roundOver(game);
      return;
    }
  };

  const riskIt = (g: Game, pick: UpgradeId | null, erase: number | null) => {
    audio.menu('pick');
    const unlocked = pick ? comboHints(g.player.upgrades, pick).unlocks : [];
    g.nextRound(pick, erase);
    recordRound(log, pick, erase);
    if (!practice) saveWallet(findCombos(loadWallet(), combosOf(g.player.upgrades).map((c) => c.id)));
    openRound(g);
    if (g.status === 'choosing') return;
    if (unlocked.length) renderer.announce(`★ ${unlocked.map((c) => c.name).join(' and ')} unlocked!`, 3);
    else if (g.laws.swaps && g.mode.id === 'classic') renderer.announce('Break a ghost and you take its place', 4);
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
    ui.show({
      title: 'Boss beaten',
      tone: 'good',
      body: `You win back a heart, up to ${PLAYER.hearts}.`,
      prompt: 'Choose one ghost to erase forever',
      cards: g.tracks.map((t) =>
        ghostCard(t, ghostColor(t.round), () => {
          audio.menu('pick');
          roundOver(g, t.round);
        }),
      ),
      buttons: [],
      afterPlay: true,
    });
  };

  /** What credits can still do between two rounds. Nothing, where scores are compared. */
  const extraButtons = (g: Game, redraw: () => void) => {
    const price = heartPrice(g.round + 1);
    const { credits } = loadWallet();
    return [
      ...(g.canBuyHeart && !isFixed() ? [{
        label: credits >= price ? `Extra heart: ${price} credits` : `Extra heart: ${price} credits (you have ${points(credits)})`,
        quiet: true,
        disabled: credits < price,
        action: () => {
          const paid = pay(loadWallet(), price);
          if (!paid) return;
          saveWallet(paid);
          g.buyHeart();
          recordExtra(log, 'heart');
          audio.menu('pick');
          redraw();
        },
      }] : []),
      ...(g.canReroll ? [{
        label: 'Reroll upgrades',
        quiet: true,
        action: () => {
          g.reroll();
          recordExtra(log, 'reroll');
          audio.menu('pick');
          redraw();
        },
      }] : []),
    ];
  };

  /** `redraw` is for a screen you were already on: no need to guard it against stray presses again. */
  const roundOver = (g: Game, erase: number | null = null, redraw = false) => {
    const next = g.round + 1;
    const kept = points(Math.floor(g.score * SCORE.keptOnDeath));
    const ghosts = g.tracks.length - (erase === null ? 0 : 1);
    const { timed } = g.mode;
    const body = erase !== null ? `Ghost ${erase} is gone for good.`
      : !timed ? (next === ROUND.bossEvery ? 'Next you face yourself: a boss made of the last minutes you played.' : '')
      : g.round === 1 ? 'That round is now a ghost that repeats everything you did. Shoot it when you meet it.'
      : g.mode.id !== 'classic' ? ''
      : next === SWAP.round ? 'Your ghosts aim at you again. Break one and you teleport to where it was.'
      : g.mode.isBoss(next) ? 'In a boss round your ghosts stop repeating themselves: they aim at you.'
      : !g.met ? 'No upgrade this time.'
      : '';
    const useless = g.obsession ? twistOf(g.obsession).useless ?? [] : [];
    const risk = { label: timed ? `Play round ${next}` : 'Play on', action: () => riskIt(g, null, erase) };
    ui.show({
      title: !timed && !g.boss ? 'Upgrade time' : g.met ? (g.boss ? (g.offers.length ? 'Choose your reward' : 'Ready for more?') : `Round ${g.round} survived`)
        : g.boss ? 'Out of time' : 'Quota missed',
      tone: g.met ? 'good' : 'bad',
      body,
      content: roundRecap(g, ghosts),
      prompt: g.offers.length ? !g.player.upgrades.length
          ? 'Pick your Origin, the upgrade that shapes all the others, or bank your score'
          : `Pick an upgrade to play ${timed ? `round ${next}` : 'on'}, or bank your score` : '',
      note: `If you die, you keep only ${kept} of your ${points(g.score)}.`,
      cards: g.offers.map((id) => upgradeCard(id, g.player.upgrades, useless, () => riskIt(g, id, erase))),
      buttons: [...(g.offers.length ? [] : [risk]), ...extraButtons(g, () => roundOver(g, erase, true)), bankButton(g)],
      ...(g.offers.length ? { focusCard: 0 } : {}),
      afterPlay: !redraw,
    });
  };

  const runOver = (g: Game) => {
    if (import.meta.env.DEV) {
      const same = hashGame(replayRun(log)) === hashGame(g);
      console.info(`[replay] seed ${log.seed}: ${same ? 'exact match' : 'MISMATCH'}`);
    }
    const difficulty = g.difficulty.id;
    const best = loadBest(difficulty, g.mode.id, g.obsession);
    if (g.finalScore > best && !practice) saveBest(difficulty, g.mode.id, g.obsession, g.finalScore);
    const earned = practice ? 0 : creditsFor(g.finalScore);
    const { wallet, won: prizes } = reward(earn(loadWallet(), earned), practice ? {} : {
      hardWin: g.won && difficulty === 'hard',
      allCombos: loadWallet().combos.length === COMBOS.length,
    });
    if (!practice) saveWallet(wallet);
    let daily = null;
    if (setup.day && !practice) {
      const before = loadDaily(setup.day);
      daily = { ...before, best: Math.max(before.best, g.finalScore), tries: before.tries + 1 };
      saveDaily(daily);
    }
    audio.menu(g.status === 'dead' ? 'fall' : 'bank');

    const dead = g.status === 'dead';
    const wonNow = g.won;
    const gotAway = !dead && !g.won && g.round === g.mode.final;
    ui.show({
      tone: dead ? 'bad' : wonNow ? 'good' : 'gold',
      title: dead ? causeOfDeath(g) : wonNow ? 'You outlived yourself' : gotAway ? 'The boss got away' : 'Score banked',
      body: (dead
        ? g.mode.timed ? `You fell in round ${g.round}.` : `You smashed ${plural(g.depth, 'core')} before you fell.`
        : wonNow ? 'You beat the final boss and walked away a winner.'
        : gotAway ? `You lived through all ${g.round} rounds and keep your score, but it doesn’t count as a win.`
        : g.mode.timed ? `You walked away after round ${g.round}.` : `You walked away after ${plural(g.depth, 'core')}.`)
        + (prizes.length ? `\nNew in your shop: ${prizes.map((id) => lookOf(id).name).join(' and ')}, for free.` : ''),
      content: summary({
        game: g, best, practice, daily, target: practice ? null : setup.target,
        credits: { earned, total: wallet.credits },
        ghostColor: (round) => `#${ghostColor(round).toString(16).padStart(6, '0')}`,
      }),
      buttons: [
        { label: isFixed() ? 'Try again' : 'Play again', action: again },
        { label: canChallenge(g) ? 'Challenge a friend' : 'Share your score', quiet: true, action: (button) => void share(g, button) },
        { label: 'Menu', quiet: true, action: showTitle },
      ],
      afterPlay: true,
    });
  };

  /** A score with bought help in it is no fair challenge. */
  const canChallenge = (g: Game) => !g.booster && !g.boughtHeart;

  const share = async (g: Game, button: HTMLButtonElement) => {
    // A link only helps if it leads somewhere others can open.
    const shareable = import.meta.env.DEV || (location.protocol === 'https:' && window.top === window);
    const code = challengeCode({ seed: log.seed, score: g.finalScore, round: g.round, difficulty: g.difficulty.id, mode: g.mode.id, ship: g.model.id, twist: g.obsession });
    const link = shareable && !practice && canChallenge(g) ? `${location.origin}${location.pathname}?run=${code}` : null;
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
    if (import.meta.env.DEV && /round|seed/.test(location.search)) return newRun(randomRun(loadDifficulty(), loadMode()));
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
      buttons: [{ label: challenge ? 'Accept the challenge' : 'Choose a mode', action: firstRun }],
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
        : game.boss ? `${game.mode.timed ? `Round ${game.round}` : 'Boss fight'}: break your ghosts, then the heart they protect.`
        : game.laws.reversed ? `Round ${game.round} on ${game.difficulty.name}: your past self has ${game.progress} of ${game.quota} cores.`
        : game.mode.timed ? `Round ${game.round} on ${game.difficulty.name}: ${game.progress} of ${game.quota} cores so far.`
        : `${modeName(game)} on ${game.difficulty.name}: ${plural(game.depth, 'core')} so far, ${game.progress} of ${game.quota} to the next upgrade.`,
      ...(game && (game.player.upgrades.length || game.twists.length)
        ? { content: upgradeChips(game.player.upgrades, twistRules(game.twists.map((t) => t.id))) } : {}),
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
      audio.setMood(game.slowTicks > 0 || game.stopped || slowMotion.active ? 'slow' : 'play');
    }
    const live = mode === 'playing' && game.status === 'playing';
    const smooth = live || mode === 'paused' || (mode === 'countdown' && game.tick > 0);
    renderer.draw(game, smooth ? owed / TICK : 1, mode === 'paused' ? 0 : dt, realDt);
    const autoFireKey = input.autoFire && !touch.active ? fireKeyName : null;
    touch.show(game.ultimateLeft > 0 ? ultimateRunning(game) * 0.99 : game.charge / ULTIMATE.charge, player.dashCooldown === 0);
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
      learn(game);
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
      lines.push(`You’ve been challenged: beat ${points(challenge.score)} points in ${MODES[challenge.mode].name}${challenge.twist ? ` (${twistOf(challenge.twist).name})` : ''} on ${DIFFICULTIES[challenge.difficulty].name}${
        MODES[challenge.mode].timed ? `, set in round ${challenge.round}` : ''}. You fly their ship, the ${SHIPS[challenge.ship].name}.`);
      if (!challenge.sameRules) lines.push('The game has changed since, so this run won’t match theirs exactly.');
    }
    const bests = [
      ...MODE_IDS.filter((m) => loadModeBest(m)).map((m) => `Your best in ${MODES[m].name}: ${points(loadModeBest(m))}.`),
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
          { label: challenge ? 'Random run' : 'Play', quiet: !!challenge, action: chooseMode },
          { label: 'Daily challenge', quiet: true, action: () => newRun(dailyRun()) },
          { label: `Shop: ${plural(loadWallet().credits, 'credit')}`, quiet: true, action: () => openShop(showTitle) },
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
