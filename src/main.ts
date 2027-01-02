import './style.css';
import { Audio } from './audio/audio';
import { ARENAS, ARENA_IDS, isArena, type ArenaId } from './config/arenas';
import { ROUND, SCORE, SWAP, TICK_RATE, ULTIMATE } from './config/balance';
import { TITANS } from './config/bosses';
import { dailyRule, isDailyRule, type DailyRuleId } from './config/daily';
import { DIFFICULTIES, DIFFICULTY_IDS, type DifficultyId } from './config/difficulty';
import type { Threat } from './config/enemies';
import { MODES, MODE_IDS, isMode, type ModeId } from './config/modes';
import { BOOSTERS, creditsFor, heartPrice, lookOf, type BoosterId } from './config/shop';
import { FIRST_SHIP, SHIPS, type ShipId } from './config/ships';
import { TWISTS, twistOf, type TwistId } from './config/twists';
import { COMBOS, comboHints, combosOf, type UpgradeId } from './config/upgrades';
import { FIRST_WEAPON, WEAPONS, type WeaponId } from './config/weapons';
import { aimAssist } from './input/aimAssist';
import { Input } from './input/input';
import { TouchControls } from './input/touch';
import { Renderer, ghostColor } from './render/renderer';
import { SLOW_MOTION, SlowMotion } from './render/slowMotion';
import {
  createRunLog, hashGame, recordCommand, recordExtra, recordRound, recordTwist, replayRun, type RunLog,
} from './replay/runLog';
import { Game } from './sim/game';
import { Practice } from './sim/practice';
import { challengeCode, dailySeed, dayName, dayOf, parseChallenge, ruleOn } from './ui/challenge';
import { bindFullscreen, bindShake } from './ui/display';
import { TitleFight } from './ui/titleFight';
import { afterRun, playedOn, rivalOf, rivalText, streakOn } from './ui/history';
import { Haptics } from './ui/haptics';
import { bindFireKey } from './ui/keybind';
import { LessonView } from './ui/lesson';
import {
  hasPlayed, loadArena, loadBest, loadDaily, loadDifficulty, loadFireKey, loadGrabbed, loadKindBest, loadMet, loadMode,
  loadModeBest, loadRivals, loadStreak, loadTaught, loadTime, loadTwist, loadWallet, loadWeapon, saveBest, saveDaily, saveDifficulty,
  saveFireKey, saveGrabbed, saveMet, saveMode, saveRivals, saveStreak, saveTaught, saveTime, saveTwist, saveWallet, type RunKind,
} from './ui/storage';
import { Cover } from './ui/cover';
import { clockText, copyText, make, plural, points } from './ui/dom';
import { FullscreenTip } from './ui/fullscreen';
import { bindInstall } from './ui/install';
import { gearPicker, type Packed } from './ui/gear';
import { meetCards, meetTitle, threatsOf } from './ui/meet';
import { arenaIcon, modeCard, ruleLine, twistCard, twistMenu, twistRules } from './ui/modeCards';
import { howItWorks, roundRecap } from './ui/recap';
import {
  canSharePicture, copyPicture, drawScore, picturePreview, savePicture, sharePicture,
} from './ui/scorePicture';
import { shopScreen } from './ui/shop';
import { causeOfDeath, modeName, shareText, summary, type RunResult } from './ui/summary';
import { earn, findCombos, pay, reward } from './ui/wallet';
import { bindArrange } from './ui/arrange';
import { BackButton } from './ui/back';
import type { Online } from './online/online';
import { count, countVisit, crashed, watchForCrashes } from './report/counter';
import { bindFeedback, nowPlaying } from './report/feedback';
import { SettingsMenu } from './ui/settings';
import { Ui, difficultyCard, ghostCard, ultimateRunning, upgradeCard, upgradeChips } from './ui/ui';

const TICK = 1 / TICK_RATE;
const COUNTDOWN = 1.8;
/** How long R must be held to restart, so a slip in the middle of a run costs nothing. */
const RESTART_MS = 500;
/** Banking ends the run, so it takes a second press. How long it waits for that one, and how soon it may come. */
const BANK = { waits: 3000, apart: 300 } as const;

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
  /** Where Classic is played. Null: the plain arena. */
  arena: ArenaId | null;
  /** What is special about a daily challenge. */
  rule: DailyRuleId | null;
  /** What you and your ghosts shoot with. */
  weapon: WeaponId;
  /** A friend's score to beat. */
  target: number | null;
  /** The day whose challenge this is. */
  day: string | null;
}

async function start(): Promise<void> {
  const arena = document.getElementById('arena')!;
  const renderer = new Renderer();
  await renderer.init(arena);
  const touch = new TouchControls(() => (online ? online.menu() : pause()));
  const input = new Input(arena, touch);
  input.grabs = true;
  const ui = new Ui();
  const audio = new Audio();
  ui.bindSound(audio);
  const haptics = new Haptics();
  const slowMotion = new SlowMotion();
  const titleFight = new TitleFight(renderer);
  bindArrange(touch);
  const settings = new SettingsMenu();
  bindFeedback();
  bindShake(renderer);
  const fullscreenTip = new FullscreenTip();
  bindFullscreen(() => {
    const playing = mode === 'playing' || mode === 'countdown';
    pause();
    // Swiped out of it by accident, most likely.
    if (playing) fullscreenTip.offer(true);
  });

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
  /** While you play with friends. The rest of this file waits until you are back. */
  let online: Online | null = null;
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
  let grabbed = loadGrabbed();
  let resumeTo: 'countdown' | 'playing' = 'playing';

  const setMode = (next: Phase) => {
    mode = next;
    input.enabled = next === 'countdown' || next === 'playing';
    if (!input.enabled) input.clear();
    document.body.classList.toggle('in-play', input.enabled);
    audio.setMood(input.enabled ? 'play' : 'menu');
  };

  /** Which run this is, in the counts and in feedback. */
  const runName = (g: Game) => (setup.day ? 'daily' : `${g.mode.id}/${g.difficulty.id}`);
  const tell = (g: Game) => {
    if (!practice) count(`${runName(g)}/round-${g.round}`);
    nowPlaying([`${runName(g)}, round ${g.round}`, g.model.id, g.weapon, g.arena?.id, ...g.twists.map((t) => t.id), `seed ${setup.seed}`].filter(Boolean).join(', '));
  };

  const beginCountdown = () => {
    tell(game!);
    ui.hide();
    // Without a clock the arena is still full. You only need a moment to find yourself.
    const midway = !game!.mode.timed && game!.tick > 0;
    owed = 0;
    ending = 0;
    slowMotion.stop();
    countdown = midway ? COUNTDOWN / 2 : COUNTDOWN;
    renderer.reset(game!);
    audio.startRound(Math.min(8, game!.crowd?.size ?? game!.ghosts.length), game!.boss ? 'boss' : 'main');
    setMode('countdown');
    // Boss fights have no arena. The daily rule is worth a line only once.
    const hints = [
      ...(game!.arena ? [ARENAS[game!.arena.id].hint] : []),
      ...game!.twists.map((t) => twistOf(t.id).hint),
      ...(game!.special && !game!.special.arena && game!.round === 1 ? [game!.special.help] : []),
    ];
    if (hints.length) renderer.announce(hints.join('. '), 5);
    // From the first round with something to catch, until you have done it once.
    else if (!grabbed && game!.round > 1 && (touch.active || fireKeyCode !== 'KeyF')) renderer.announce(`${touch.active ? 'Hold Grab' : 'Hold F'} to catch a bullet, let go to throw it back`, 6);
    renderer.rival = rivalOf(loadRivals());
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
    const endless = g.mode.id === 'endless' && g.round === 1;
    ui.show({
      title: endless ? 'Endless' : meetTitle(fresh),
      body: endless ? `There are no rounds and no clock. Every ${g.quota} cores or so bring an upgrade, and a kill counts as 3. Take too long and the enemies get tougher. You start against:` : '',
      content: meetCards(fresh, g.model.id),
      buttons: [
        { label: g.round === 1 ? 'Start' : 'Fight', action: beginCountdown },
        ...(g.round === 1 ? [{ label: 'Menu', quiet: true, back: true, action: showTitle }] : []),
      ],
      afterPlay: g.round > 1,
    });
  };

  const query = new URLSearchParams(location.search);
  const challenge = parseChallenge(query.get('run'));

  const randomRun = (difficulty: DifficultyId, gameMode: ModeId, more: Partial<Setup> = {}): Setup => ({
    difficulty, mode: gameMode, ship: loadWallet().ship, twist: null, booster: null, arena: null, rule: null, weapon: loadWeapon(),
    seed: Number(query.get('seed')) || crypto.getRandomValues(new Uint32Array(1))[0]!,
    target: null, day: null, ...more,
  });
  const dailyRun = (): Setup => {
    const day = dayOf(new Date());
    // One difficulty and one ship for everyone, so scores can be compared.
    return {
      seed: dailySeed(day), difficulty: 'medium', mode: 'classic', ship: FIRST_SHIP, booster: null, twist: null,
      arena: null, rule: ruleOn(day), weapon: FIRST_WEAPON, target: null, day,
    };
  };
  const challengeRun = (): Setup => {
    if (!challenge) return randomRun(loadDifficulty(), loadMode());
    const { seed, difficulty, mode: gameMode, ship, twist, arena, rule, weapon, score } = challenge;
    // A friend's link to today's challenge counts as playing it.
    const today = dailyRun();
    const isToday = weapon === FIRST_WEAPON && seed === today.seed && difficulty === today.difficulty && gameMode === today.mode && rule === today.rule;
    return { seed, difficulty, mode: gameMode, ship, twist, arena, rule, weapon, booster: null, target: score, day: isToday ? today.day : null };
  };
  let setup: Setup = {
    seed: 0, difficulty: 'medium', mode: 'classic', ship: FIRST_SHIP, booster: null, twist: null, arena: null, rule: null,
    weapon: FIRST_WEAPON, target: null, day: null,
  };
  /** How often you broke each of your ghosts in this run, by its round. */
  const broken = new Map<number, number>();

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
    broken.clear();
    if (import.meta.env.DEV && ['round', 'twist', 'mode', 'arena', 'rule'].some((k) => query.has(k))) {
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
      buttons: g.round === 1 ? [{ label: 'Menu', quiet: true, back: true, action: showTitle }] : [],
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
    newRun(randomRun(setup.difficulty, setup.mode, { twist: setup.twist, arena: setup.arena, weapon: setup.weapon, booster: unused ? setup.booster : null }));
  };

  const bestScore = (score: number) => (score ? `Your best: ${points(score)}` : 'Not played yet');
  const bestTime = (ticks: number) => (ticks && Number.isFinite(ticks) ? `Your fastest: ${clockText(ticks)}` : 'Not beaten yet');

  const chooseMode = () => {
    setMode('menu');
    game = null;
    ui.hideHud();
    ui.show({
      title: 'Choose a mode',
      body: '',
      cards: MODE_IDS.map((id) => modeCard(MODES[id], id === 'rush' ? bestTime(Math.min(...DIFFICULTY_IDS.map((d) => loadTime(d) || Infinity))) : bestScore(loadModeBest(id)), () => {
        saveMode(id);
        if (id === 'obsession') chooseObsession();
        else chooseDifficulty(id);
      })),
      focusCard: MODE_IDS.indexOf(loadMode()),
      buttons: [{ label: 'Back', quiet: true, back: true, action: showTitle }],
    });
  };

  const chooseObsession = () => {
    let twist = loadTwist();
    ui.show({
      depth: 2,
      title: 'Obsession: pick your twist',
      body: '',
      content: twistMenu(twist, (id) => loadKindBest('obsession', id), (id) => (twist = id)),
      buttons: [
        {
          label: 'Play this twist',
          action: () => {
            saveTwist(twist);
            chooseDifficulty('obsession', twist);
          },
        },
        { label: 'Back', quiet: true, back: true, action: chooseMode },
      ],
    });
  };

  const chooseDifficulty = (gameMode: ModeId, twist: TwistId | null = null) => {
    // The arena comes later, so this is the best of them all.
    const best = (id: DifficultyId) => Math.max(...(twist ? [twist] : gameMode === 'classic' ? [null, ...ARENA_IDS] : [null])
      .map((kind) => loadBest(id, gameMode, kind)));
    ui.show({
      depth: twist ? 3 : 2,
      title: `${twist ? twistOf(twist).name : MODES[gameMode].name}: choose a difficulty`,
      body: '',
      cards: DIFFICULTY_IDS.map((id) => difficultyCard(DIFFICULTIES[id], gameMode === 'rush' ? bestTime(loadTime(id)) : bestScore(best(id)), () => {
        saveDifficulty(id);
        chooseGear(id, gameMode, twist);
      })),
      focusCard: DIFFICULTY_IDS.indexOf(loadDifficulty()),
      buttons: [{ label: 'Back', quiet: true, back: true, action: twist ? chooseObsession : chooseMode }],
    });
  };

  const chooseGear = (
    difficulty: DifficultyId, gameMode: ModeId, twist: TwistId | null, packed: Packed = {
      ship: loadWallet().ship, booster: null, ...(gameMode === 'classic' ? { arena: loadArena() } : {}),
      ...(twist && twistOf(twist).ownWeapon ? {} : { weapon: loadWeapon() }),
    },
  ) => {
    // Each arena has its own best scores.
    const best = () => (gameMode === 'rush' ? bestTime(loadTime(difficulty)) : bestScore(loadBest(difficulty, gameMode, twist ?? packed.arena ?? null)));
    ui.show({
      depth: twist ? 4 : 3,
      title: `${twist ? twistOf(twist).name : MODES[gameMode].name} on ${DIFFICULTIES[difficulty].name}: choose your gear`,
      body: '',
      content: gearPicker(
        packed,
        () => openShop(() => chooseGear(difficulty, gameMode, twist, { ...packed, ship: loadWallet().ship }), twist ? 5 : 4),
        () => ui.note(best()),
      ),
      buttons: [
        {
          label: 'Start',
          action: () => newRun(randomRun(difficulty, gameMode, {
            twist, arena: packed.arena ?? null, weapon: packed.weapon ?? FIRST_WEAPON, booster: charge(packed.booster),
          })),
        },
        { label: 'Back', quiet: true, back: true, action: () => chooseDifficulty(gameMode, twist) },
      ],
      note: best(),
    });
  };

  const openShop = (back: () => void, depth = 1) => {
    ui.show({
      depth,
      title: 'Shop',
      body: '',
      content: shopScreen((bought) => {
        audio.unlock();
        audio.menu(bought ? 'bank' : 'pick');
        dress();
      }),
      buttons: [{ label: 'Back', quiet: true, back: true, action: back }],
    });
  };
  /** What is special today, before you commit to it. */
  const showDaily = () => {
    const run = dailyRun();
    const rule = dailyRule(run.rule!);
    const played = loadDaily(run.day!);
    const streak = loadStreak();
    const days = streakOn(streak, run.day!);
    const icon = rule.arena ? [arenaIcon(rule.arena)] : [];
    ui.show({
      title: 'Daily challenge',
      body: `${dayName(run.day!)}. The same run for everyone: Classic on Medium in the ${SHIPS[FIRST_SHIP].name}, with one special rule.`,
      content: make('div', 'daily-rule', make('span', 'card-label', 'Today'), ...icon,
        make('strong', '', rule.name), make('p', '', rule.help),
        make('p', 'daily-facts', played.tries ? `Your best today: ${points(played.best)} (${plural(played.tries, 'try').replace('trys', 'tries')}).` : 'Not played today yet.',
          days ? ` Streak: ${plural(days, 'day')}${played.tries ? '' : ', play today to keep it'}.` : '',
          streak.best > days ? ` Longest: ${plural(streak.best, 'day')}.` : '')),
      buttons: [
        { label: played.tries ? 'Play again' : 'Play today’s run', action: () => newRun(run) },
        { label: 'Back', quiet: true, back: true, action: showTitle },
      ],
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

  /** Dev only: ?round=5&mode=twist&twist=lava,frozen or ?arena=embers or ?rule=double lets the test bot play the earlier rounds for you. */
  const skipAhead = async (target: number) => {
    const { playBot } = await import('../tests/bot');
    const forced = query.get('twist')?.split(',').filter((id) => TWISTS.some((t) => t.id === id)) as TwistId[] | undefined;
    const wanted = query.get('mode');
    const gameMode = isMode(wanted) ? wanted : forced ? 'twist' : setup.mode;
    const [arena, rule] = [query.get('arena'), query.get('rule')];
    const loadout = {
      ship: setup.ship, booster: setup.booster, twist: gameMode === 'obsession' ? forced?.[0] ?? 'blackout' as const : null,
      arena: isArena(arena) ? arena : setup.arena, rule: isDailyRule(rule) ? rule : setup.rule,
      weapon: setup.weapon,
    };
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
    if (unlocked.length) renderer.announce(`${unlocked.map((c) => c.name).join(' and ')} unlocked!`, 3);
    else if (g.laws.swaps && g.mode.id === 'classic') renderer.announce('Break a ghost and you take its place', 4);
  };

  const bankButton = (g: Game) => ({
    label: `Bank ${points(g.score)} and end run`,
    gold: true,
    action: (button: HTMLButtonElement) => {
      const now = performance.now();
      const since = now - Number(button.dataset.asked ?? -Infinity);
      if (since < BANK.apart) return;
      if (since < BANK.waits) {
        g.bank();
        log.banked = true;
        runOver(g);
        return;
      }
      button.dataset.asked = String(now);
      button.style.minWidth = `${button.offsetWidth}px`; // so nothing moves
      const { textContent } = button;
      button.textContent = 'Press again to end the run';
      button.classList.add('asking');
      setTimeout(() => {
        button.textContent = textContent;
        button.classList.remove('asking');
      }, BANK.waits);
    },
  });

  const bossBeaten = (g: Game) => {
    ui.show({
      title: 'Boss beaten',
      tone: 'good',
      body: `You win back a heart, up to ${g.maxHearts}.`,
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
    const titan = g.titanOf(next);
    const body = erase !== null ? `Ghost ${erase} is gone for good.`
      : !timed ? (titan ? `${TITANS[titan].name} is next. ${TITANS[titan].help}`
        : g.mode.isBoss(next) && !g.tracks.length ? '' : g.mode.isBoss(next) ? 'Next you face yourself: a boss made of the last minutes you played.' : '')
      : g.round === 1 ? 'That round is now a ghost that repeats everything you did. Shoot it when you meet it.'
      : g.mode.id !== 'classic' ? ''
      : next === SWAP.round ? 'Your ghosts aim at you again. Break one and you teleport to where it was.'
      : g.mode.isBoss(next) ? 'In a boss round your ghosts stop repeating themselves: they aim at you.'
      : !g.met ? 'No upgrade this time.'
      : '';
    const friends = g.turned.length ? `${g.turned.map((r) => `Ghost ${r}`).join(' and ')} will fight on your side next round.` : '';
    const risk = { label: timed ? `Play round ${next}` : 'Play on', action: () => riskIt(g, null, erase) };
    ui.show({
      title: !timed && !g.boss ? 'Upgrade time' : g.met ? (g.boss ? (g.offers.length ? 'Choose your reward' : 'Ready for more?') : `Round ${g.round} survived`)
        : g.boss ? 'Out of time' : 'Quota missed',
      tone: g.met ? 'good' : 'bad',
      body: [friends, body].filter(Boolean).join(' '),
      content: roundRecap(g, ghosts),
      prompt: g.offers.length ? !g.player.upgrades.length
          ? 'Pick your Origin, the upgrade that shapes all the others, or bank your score'
          : `Pick an upgrade to play ${timed ? `round ${next}` : 'on'}, or bank your score` : '',
      note: `If you die, you keep only ${kept} of your ${points(g.score)}.`,
      cards: g.offers.map((id) => upgradeCard(id, g.player.upgrades, g.useless, g.mode.id !== 'rush', () => riskIt(g, id, erase))),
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
    const kind: RunKind | null = g.obsession ?? g.picked;
    // A day's special rule makes scores that no other run can be measured against.
    const best = g.special ? null : loadBest(difficulty, g.mode.id, kind);
    if (best !== null && g.finalScore > best && !practice) saveBest(difficulty, g.mode.id, kind, g.finalScore);
    const rush = g.mode.id === 'rush';
    const fastest = rush ? loadTime(difficulty) : 0;
    if (rush && g.won && !practice) saveTime(difficulty, g.clock);
    const earned = practice ? 0 : creditsFor(g.finalScore);
    const { wallet, won: prizes } = reward(earn(loadWallet(), earned), practice ? {} : {
      hardWin: g.won && !rush && difficulty === 'hard',
      allCombos: loadWallet().combos.length === COMBOS.length,
    });
    const dead = g.status === 'dead';
    let daily: RunResult['daily'] = null;
    let rival: string | null = null;
    if (!practice) {
      saveWallet(wallet);
      const killer = dead && g.lastHurt && g.lastHurt.owner > 0 ? g.lastHurt.owner : null;
      const rivals = afterRun(loadRivals(), killer, broken);
      saveRivals(rivals);
      const known = rivalOf(rivals);
      // Only when it had a part in this run.
      if (known !== null && (killer === known || broken.has(known))) rival = rivalText(rivals);
      if (setup.day) {
        const before = loadDaily(setup.day);
        const played = { ...before, best: Math.max(before.best, g.finalScore), tries: before.tries + 1 };
        saveDaily(played);
        const streak = playedOn(loadStreak(), setup.day);
        saveStreak(streak);
        const days = streakOn(streak, setup.day);
        daily = { ...played, streak: days > 1 ? `Daily streak: ${plural(days, 'day')} in a row` : 'Day 1 of a new daily streak' };
      }
    }
    broken.clear();
    if (!practice) count(`${runName(g)}/${dead ? 'died' : g.won ? 'won' : 'banked'}`);
    audio.menu(dead ? 'fall' : 'bank');

    const wonNow = g.won;
    const gotAway = !dead && !g.won && g.round === g.mode.final;
    const showEnd = (afterPlay: boolean) => ui.show({
      tone: dead ? 'bad' : wonNow ? 'good' : 'gold',
      title: dead ? causeOfDeath(g) : wonNow ? (rush ? 'Every boss beaten' : 'You outlived yourself') : gotAway ? 'The boss got away' : 'Score banked',
      body: (dead
        ? rush ? `Boss ${g.round} of ${g.mode.final} got you after ${clockText(g.clock)}.`
          : g.mode.timed ? `You fell in round ${g.round}.` : `You smashed ${plural(g.depth, 'core')} before you fell.`
        : wonNow && rush ? `All ${g.mode.final} bosses in ${clockText(g.clock)}.`
        : rush ? `You walked away after ${g.stats.bosses} of ${g.mode.final} bosses.`
        : wonNow ? 'You beat the final boss and walked away a winner.'
        : gotAway ? `You lived through all ${g.round} rounds and keep your score, but it doesn’t count as a win.`
        : g.mode.timed ? `You walked away after round ${g.round}.` : `You walked away after ${plural(g.depth, 'core')}.`)
        + (prizes.length ? `\nNew in your shop: ${prizes.map((id) => lookOf(id).name).join(' and ')}, for free.` : ''),
      content: summary({
        game: g, best, fastest, practice, daily, rival, target: practice ? null : setup.target,
        credits: { earned, total: wallet.credits },
        ghostColor: (round) => `#${ghostColor(round).toString(16).padStart(6, '0')}`,
      }),
      buttons: [
        { label: isFixed() ? 'Try again' : 'Play again', action: again },
        { label: canChallenge(g) ? 'Challenge a friend' : 'Share your score', quiet: true, action: (button) => void share(g, button) },
        { label: 'Score picture', quiet: true, action: () => showPicture(g, () => showEnd(false)) },
        { label: 'Menu', quiet: true, back: true, action: showTitle },
      ],
      afterPlay,
    });
    showEnd(true);
  };

  const showPicture = (g: Game, back: () => void) => {
    const site = `${location.host}${location.pathname}`.replace(/\/$/, '');
    const canvas = drawScore(g, setup.day && dayName(setup.day), site);
    ui.show({
      depth: 2,
      title: 'Your score picture',
      body: '',
      content: picturePreview(canvas),
      buttons: [
        ...(canSharePicture() ? [{ label: 'Share', action: () => void sharePicture(canvas) }] : []),
        { label: 'Save picture', quiet: canSharePicture(), action: () => void savePicture(canvas) },
        {
          label: 'Copy picture', quiet: true,
          action: (button) => void copyPicture(canvas).then((ok) => (button.textContent = ok ? 'Copied! Now paste it' : 'Could not copy. Save it instead')),
        },
        { label: 'Back', quiet: true, back: true, action: back },
      ],
    });
  };

  /** A score with bought help in it is no fair challenge. */
  const canChallenge = (g: Game) => !g.booster && !g.boughtHeart;

  const share = async (g: Game, button: HTMLButtonElement) => {
    // A link only helps if it leads somewhere others can open.
    const shareable = import.meta.env.DEV || (location.protocol === 'https:' && window.top === window);
    const code = challengeCode({
      seed: log.seed, score: g.finalScore, round: g.round, difficulty: g.difficulty.id, mode: g.mode.id, ship: g.model.id, twist: g.obsession,
      arena: g.special ? null : g.picked, rule: g.special?.id ?? null, weapon: g.chosen,
    });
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
    if (import.meta.env.DEV && /round|seed|arena|rule/.test(location.search)) return newRun(randomRun(loadDifficulty(), loadMode()));
    const p = new Practice(crypto.getRandomValues(new Uint32Array(1))[0]!);
    game = p;
    count('tutorial/started');
    nowPlaying('tutorial');
    owed = 0;
    ending = 0;
    slowMotion.stop();
    ui.hide();
    ui.hideHud();
    renderer.reset(p);
    audio.startRound(0);
    lesson.show(p, fireKeyName, touch.active);
    setMode('playing');
  };

  const leaveTutorial = (finished: boolean) => {
    saveTaught();
    count(finished ? 'tutorial/finished' : 'tutorial/skipped');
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
      body: `Every round lasts up to ${ROUND.ticks / TICK_RATE} seconds and leaves one more ghost of you behind.\nGet enough cores to earn an upgrade, but your ghosts will have it too.\nKilling a ghost counts as 3 cores.`,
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
        : game.boss?.titan ? `${TITANS[game.boss.titan.id].name}: ${TITANS[game.boss.titan.id].help}`
        : game.boss ? `${game.mode.timed ? `Round ${game.round}` : 'Boss fight'}: break your ghosts, then the heart they protect.`
        : game.laws.reversed ? `Round ${game.round} on ${game.difficulty.name}: your past self has ${game.progress} of ${game.quota} cores.`
        : game.mode.timed ? `Round ${game.round} on ${game.difficulty.name}: ${game.progress} of ${game.quota} cores so far.`
        : `${modeName(game)} on ${game.difficulty.name}: ${plural(game.depth, 'core')} so far, ${game.progress} of ${game.quota} to the next upgrade.`,
      ...(game && (game.player.upgrades.length || game.weapon !== FIRST_WEAPON || game.twists.length || game.arena || game.special)
        ? { content: upgradeChips(game.player.upgrades, [
          ...(game.weapon !== FIRST_WEAPON ? [ruleLine(WEAPONS[game.weapon].name, WEAPONS[game.weapon].help)] : []),
          ...(game.special && !game.special.arena ? [ruleLine(game.special.name, game.special.help)] : []),
          ...(game.arena ? [ruleLine(ARENAS[game.arena.id].name, ARENAS[game.arena.id].help)] : []),
          ...twistRules(game.twists.map((t) => t.id)),
        ]) } : {}),
      buttons: [
        { label: 'Resume', back: true, action: resume },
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
    if (fullscreenTip.isOpen) return;
    if (settings.isOpen) {
      if (e.code === 'Escape' && !e.repeat && !touch.arranging) settings.close();
      return;
    }
    if (e.repeat || (e.code !== 'Escape' && e.code !== 'KeyP')) return;
    if (online) {
      if (e.code === 'Escape') online.escape();
      return;
    }
    if (mode === 'paused') resume();
    else pause();
  });

  /** The browser's back button: closes what is open, pauses a run, or goes back one menu. */
  const goBack = () => {
    if (fullscreenTip.isOpen) fullscreenTip.close();
    else if (touch.arranging) touch.setArranging(false);
    else if (settings.isOpen) settings.close();
    else if (ui.panelDepth !== null) ui.back();
    else if (online) online.menu();
    else pause();
  };
  const back = new BackButton(
    () => (ui.panelDepth ?? 2) + Number(settings.isOpen) + Number(touch.arranging), goBack,
  );
  ui.onChange = settings.onChange = touch.onArranging = () => back.sync();

  let last = performance.now();
  /** The round and the clock lie over the arena, so they fade while your ship is under them. */
  const hudCover = new Cover(() => [...document.querySelectorAll<HTMLElement>('#hud > *, #hud-foot > *')]);
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    // Capped, so a long stall slows the game down instead of skipping ahead.
    const realDt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (online) {
      online.frame(performance.now(), realDt);
      return;
    }
    const dt = mode === 'playing' ? slowMotion.pass(realDt) : realDt;
    ui.hurt(mode === 'playing' && slowMotion.now === 'hurt');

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

    if (!game) {
      if (ui.home) titleFight.frame(realDt);
      return;
    }
    renderer.show = null;
    const playing = game;
    const { player } = game;
    if (mode === 'playing') {
      owed += dt;
      while (owed >= TICK && game.status === 'playing') {
        owed -= TICK;
        const cmd = input.command(player.x, player.y, renderer.camera, (aim) => aimAssist(playing, aim));
        const lessonBefore = game instanceof Practice ? game.lesson : null;
        if (!lessonBefore) recordCommand(log, cmd);
        renderer.capture(game);
        game.step(cmd);
        renderer.onEvents(game, game.events);
        audio.onEvents(game, game.events);
        haptics.onEvents(game, game.events);
        for (const e of game.events) {
          if (e.type === 'caughtBullet' && !grabbed) {
            grabbed = true;
            saveGrabbed();
          }
          if (e.type === 'ghostKilled' && e.round > 0) broken.set(e.round, (broken.get(e.round) ?? 0) + 1);
        }
        if (game.events.some((e) => e.type === 'playerHit' || e.type === 'quotaMissed')) {
          slowMotion.start();
          if (game.status !== 'playing') ending = SLOW_MOTION.ending;
        } else if (game.events.some((e) => e.type === 'bossKilled')) slowMotion.start('boss');
        else if (game.events.some((e) => e.type === 'ghostKilled')) slowMotion.start('kill');
        if (game instanceof Practice) {
          if (game.lesson !== lessonBefore) {
            audio.menu('pick');
            audio.startRound(game.ghosts.length);
            renderer.capture(game); // ghosts may have come or gone
          }
          if (game.lesson === 'done') break;
        } else audio.tick(game);
      }
      audio.setMood(game.slowTicks > 0 || game.stopped || (slowMotion.active && slowMotion.now !== 'kill') ? 'slow' : 'play');
    }
    const live = mode === 'playing' && game.status === 'playing';
    const smooth = live || mode === 'paused' || (mode === 'countdown' && game.tick > 0);
    renderer.draw(game, smooth ? owed / TICK : 1, mode === 'paused' ? 0 : dt, realDt);
    const autoFireKey = input.autoFire && !touch.active ? fireKeyName : null;
    touch.show(game.ultimateLeft > 0 ? ultimateRunning(game) * 0.99 : game.charge / ULTIMATE.charge, player.dashCooldown === 0, game.hands.rest <= 0, game.hands.holding);
    touch.uncover(() => [player, ...playing.cores, ...playing.ghosts.filter((g) => g.alive), ...(playing.twin ? [playing.twin] : [])], renderer.camera);
    hudCover.update(() => [player], renderer.camera);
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

  /** Loaded when it is needed, because many never do. Stays loaded after that. */
  let loaded: Promise<Online> | null = null;
  const playOnline = async () => {
    try {
      loaded ??= import('./online/online').then(({ createOnline }) => createOnline({
        ui, input, touch, audio,
        setUrl: (url) => back.setUrl(url),
        leave: () => {
          online = null;
          showTitle();
        },
      }));
      const next = await loaded;
      if (online || game) return; // a run has begun in the meantime
      online = next;
      online.open();
    } catch (err) {
      console.error(err);
      if (navigator.onLine) crashed(err, 'loading online play');
      loaded = null;
      ui.show({
        title: 'Could not load', body: 'Playing with friends needs a connection. Try again in a moment.',
        buttons: [{ label: 'Back', back: true, action: showTitle }],
      });
    }
  };

  const showTitle = () => {
    setMode('menu');
    stopRestart();
    lesson.hide();
    game = null;
    ui.hideHud();
    audio.play('main');
    const day = dayOf(new Date());
    const today = loadDaily(day);
    const lines = ['Every round, you fight everyone you’ve ever been.'];
    if (challenge) {
      lines.push(`You’ve been challenged: beat ${points(challenge.score)} points in ${MODES[challenge.mode].name}${challenge.twist ? ` (${twistOf(challenge.twist).name})` : ''}${
        challenge.arena ? ` (${ARENAS[challenge.arena].name})` : challenge.rule ? ` (${dailyRule(challenge.rule).name})` : ''} on ${DIFFICULTIES[challenge.difficulty].name}${
        MODES[challenge.mode].timed ? `, set in round ${challenge.round}` : ''}. You fly their ship, the ${SHIPS[challenge.ship].name}${challenge.weapon === FIRST_WEAPON ? '' : `, with their ${WEAPONS[challenge.weapon].name}`}.`);
      if (!challenge.sameRules) lines.push('The game has changed since, so this run won’t match theirs exactly.');
    }
    const bests = [
      ...MODE_IDS.filter((m) => loadModeBest(m)).map((m) => `Your best in ${MODES[m].name}: ${points(loadModeBest(m))}.`),
      ...(today.tries ? [`Today’s challenge: ${points(today.best)}.`] : []),
    ];
    const days = streakOn(loadStreak(), day);
    const news = [
      ...(days ? [`Daily streak: ${plural(days, 'day')}.${loadStreak().last === day ? '' : ' Play today to keep it.'}`] : []),
      ...[rivalText(loadRivals())].filter((t) => t !== null),
    ];

    const accept = { label: 'Accept challenge', action: () => newRun(challengeRun()) };
    const experienced = hasPlayed() || loadTaught();
    ui.show({
      title: 'Yesterme',
      body: lines.join('\n'),
      // Once you have played, you know.
      ...(challenge || experienced ? {} : { content: howItWorks() }),
      home: true,
      note: [...news, ...bests].join(' '),
      buttons: experienced
        ? [
          ...(challenge ? [accept] : []),
          { label: challenge ? 'Random run' : 'Play', quiet: !!challenge, action: chooseMode },
          { label: 'Play with friends', quiet: true, action: () => void playOnline() },
          { label: 'Daily challenge', quiet: true, action: showDaily },
          { label: `Shop: ${plural(loadWallet().credits, 'credit')}`, quiet: true, action: () => openShop(showTitle) },
          { label: 'Tutorial', quiet: true, action: startTutorial },
        ]
        : [
          { label: challenge ? 'Learn to play first' : 'Play', action: startTutorial },
          ...(challenge ? [{ ...accept, quiet: true }] : [{ label: 'Play with friends', quiet: true, action: () => void playOnline() }]),
        ],
      showSettings: true,
    });
    titleFight.enter();
  };
  showTitle();
  // A friend's link leads straight to them.
  if (query.has('room')) void playOnline();
  fullscreenTip.offer();

  if (import.meta.env.DEV) Object.assign(window, { debugGame: () => game });
}

watchForCrashes();
countVisit();
start().catch((err: unknown) => {
  console.error(err);
  crashed(err, 'start');
  document.getElementById('panel')!.hidden = false;
  document.getElementById('panel-title')!.textContent = 'The game could not start';
  document.getElementById('panel-body')!.textContent =
    'It needs WebGL. Try updating your browser or turning on hardware acceleration.';
});
