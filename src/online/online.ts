import './online.css';
import type { Audio } from '../audio/audio';
import { BULLET, TICK_RATE } from '../config/balance';
import { BOSS, NET, ONLINE_VERSION, ULTS, isOnlineMode, type AttackId, type ExtraAttackId, type OnlineModeId } from '../config/online';
import type { Input } from '../input/input';
import { nudge } from '../input/aimAssist';
import type { TouchControls } from '../input/touch';
import { Link, type Route } from '../net/link';
import { Match } from '../net/match';
import { CODE_LETTERS, ROOM_CODE, type Player } from '../net/messages';
import { decode, encode } from '../net/packet';
import type { Profile, Setup, Talk } from '../net/talk';
import { BTN, packCommand, withSlot } from '../sim/command';
import { Boss } from '../sim/online/boss';
import { Heist } from '../sim/online/heist';
import type { Fight, FightEvent, Plan } from '../sim/online/fight';
import { ultimateOf } from '../sim/online/ultimates';
import type { GameEvent } from '../sim/game';
import { count, crashed } from '../report/counter';
import { nowPlaying } from '../report/feedback';
import { Cover } from '../ui/cover';
import { copyText, el, make } from '../ui/dom';
import { goFullscreen } from '../ui/fullscreen';
import { MOST_NAME, loadAttacks, loadFireKey, loadName, loadWallet, saveAttacks, saveName, saveWallet, tidyName } from '../ui/storage';
import type { Panel, Ui } from '../ui/ui';
import { takeShip } from '../ui/wallet';
import { EMOTES, EMOTE_MS } from './emotes';
import { Hud, setText, verdict, type Cast } from './hud';
import { emoteRow, lobby, offerCards } from './lobby';
import { changeBots, distinctNames, everyone, nextSides, planFor, problemWith, readProfile, readSetup } from './room';
import { serverAddress, wakeServer } from './server';
import { FightView, colorsFor } from './view';

/** Online, a command has 20 bits. Buttons beyond those are only for playing alone. */
const ONLINE_BITS = (1 << 20) - 1;
const TICK = 1 / TICK_RATE;
/** A server that has to wake up takes about a minute. Say so once it is clear that this one does. */
const WAKING_AFTER_MS = 4000;
const SILENT_MS = 1000;
/** How long the end stays on screen. Meanwhile the others get the last inputs they need. */
const ENDING_MS = 4000;
const SAVED = 'yesterme-room';

interface Saved {
  code: string;
  id: string;
  seat: number | null;
}

/** Your place in a room, kept in this tab so that a reload does not lose it. */
function savedRoom(): Saved | null {
  try {
    return JSON.parse(sessionStorage.getItem(SAVED) ?? 'null') as Saved | null;
  } catch {
    return null;
  }
}

function saveRoom(room: Saved | null): void {
  try {
    if (room) sessionStorage.setItem(SAVED, JSON.stringify(room));
    else sessionStorage.removeItem(SAVED);
  } catch {
    // Private windows may refuse. Then a reload simply joins again.
  }
}

const random = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;
const newCode = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => CODE_LETTERS[n % CODE_LETTERS.length]).join('');

/** Upgrades come up in the middle of a fight, so a click right then was meant for something else. */
const PICK_GUARD_MS = 500;
interface Playing {
  match: Match;
  cast: Cast;
  /** The page of each player. */
  pages: readonly number[];
  /** When it ended for certain, or 0. */
  endedAt: number;
  mode: OnlineModeId;
}

/** What the page already has. */
export interface Stage {
  ui: Ui;
  input: Input;
  touch: TouchControls;
  audio: Audio;
  /** Shows another address without leaving the page. */
  setUrl: (url: string) => void;
  /** Back to the title screen. */
  leave: () => void;
}

export interface Online {
  /** From the title screen, or right from a friend's link. */
  open(): void;
  /** While it is open, once for every picture. dt: seconds since the last one. */
  frame(now: number, dt: number): void;
  /** The pause button. */
  menu(): void;
  /** The Escape key. */
  escape(): void;
}

/** The room a friend's link leads to. */
export const invitedTo = (): string | null => {
  const code = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  return ROOM_CODE.test(code) ? code : null;
};

/** Playing with friends, on the same page and with the same controls as the rest of the game. */
export async function createOnline({ ui, input, touch, audio, setUrl, leave: backToTitle }: Stage): Promise<Online> {
  wakeServer();
  const view = new FightView();
  await view.init(el('arena'));
  const hud = new Hud();

  let link: Link | null = null;
  let playing: Playing | null = null;
  let code = '';
  let here: readonly Player[] = [];
  const profiles = new Map<number, Profile>();
  const FIRST_SETUP: Setup = { mode: 'possession', boss: 0, right: [], bots: 0, arena: null };
  let setup = FIRST_SETUP;
  /** How the last match went, for the top of the lobby. */
  let last: Pick<Panel, 'title' | 'body' | 'tone'> | null = null;
  /** You would like to go again. */
  let again = false;
  /** Faces in the lobby, by page, and until when. */
  const faces = new Map<number, { face: string; until: number }>();
  let emotedAt = -Infinity;
  let pickFrom = 0;
  let connectingSince = 0;
  let owed = 0;
  let sentAt = 0;
  let sentInput = 0;
  let lastRoute: Route | null = null;
  /** Buttons on screen, pressed since the last tick. */
  let tapped = 0;
  let screen: 'closed' | 'start' | 'lobby' | 'menu' | 'pick' | 'none' = 'closed';

  // Screens

  const showPanel = (title: string, body: string, buttons: Panel['buttons'], more: Partial<Panel> = {}) => {
    ui.show({ title, body, buttons, ...more });
    setPlaying(false);
  };
  const setPlaying = (on: boolean) => {
    if (input.enabled !== on) input.clear();
    input.enabled = on;
    document.body.classList.toggle('in-play', on);
    audio.setMood(on ? 'play' : 'menu');
  };
  const hidePanel = () => {
    screen = 'none';
    ui.hide();
    setPlaying(true);
  };

  /** What is in the way, or nothing. */
  const status = (): string => {
    if (!link || link.state !== 'offline') return '';
    return performance.now() - connectingSince > WAKING_AFTER_MS
      ? 'Waking up the server. This can take about a minute.' : 'Connecting…';
  };

  const people = (): Profile[] => here.flatMap((p) => profiles.get(p.page) ?? []);
  const isHost = () => !!link && here.length > 0 && here.every((p) => p.seat >= link!.seat!);
  const myProfile = (): Profile => ({
    page: link!.page, name: loadName() || 'Friend', version: ONLINE_VERSION, busy: !!playing, attacks: loadAttacks(),
    ship: loadWallet().ship, again,
  });
  const tellMe = () => {
    if (!link) return;
    profiles.set(link.page, myProfile());
    link.talk({ k: 'me', me: myProfile() });
  };
  const tellSetup = () => {
    if (isHost()) link!.talk({ k: 'setup', setup });
  };
  const changeSetup = (next: Setup) => {
    setup = next;
    audio.menu('pick');
    tellSetup();
    showLobby();
  };

  const showLobby = () => {
    if (!link || playing || link.state === 'full') return;
    screen = 'lobby';
    const url = `${location.origin}${location.pathname}?room=${code}`;
    const friends = people();
    const all = everyone(setup, friends);
    const alone = friends.length < 2;
    const problem = problemWith(setup, all);
    const host = isHost();
    const hostName = friends[0]?.name ?? 'your friend';
    const connecting = status();
    const ready = friends.filter((p) => p.again).length;
    const share: Panel['buttons'] = [
      ...('share' in navigator ? [{
        label: 'Share link', quiet: all.length > 1,
        action: () => void navigator.share({ title: 'Yesterme', text: 'Play Yesterme with me', url }).catch(() => {}),
      }] : []),
      {
        label: 'Copy link', quiet: all.length > 1 || 'share' in navigator,
        action: (b) => void copyText(url).then((ok) => (b.textContent = ok ? 'Copied! Now send it' : url)),
      },
    ];
    showPanel(
      last?.title ?? 'Play with friends', connecting || last?.body || (alone ? 'Send the link to up to three friends, then come back here.' : ''),
      [
        ...(last ? [{
          label: ready ? `Rematch: ${ready} of ${friends.length} ready` : 'Rematch', disabled: !!problem || !!connecting || again,
          action: rematch,
        }] : []),
        // Without waiting for everybody, or for the first time.
        ...(host && all.length > 1 && !(last && alone) ? [{ label: last ? 'Start now' : 'Start', quiet: !!last, disabled: !!problem || !!connecting, action: startMatch }] : []),
        ...(friends.length < 4 ? share : []),
        { label: 'Leave', quiet: true, back: true, action: leave },
      ],
      {
        ...(last?.tone && { tone: last.tone }),
        content: connecting && !friends.length ? make('div') : lobby({
          setup, people: all, own: link.page, isHost: host, faces: new Map([...faces].filter(([, f]) => f.until > performance.now()).map(([page, f]) => [page, f.face])),
          onMode: (mode) => changeSetup({ ...setup, mode }),
          onSides: () => changeSetup(nextSides(setup, people())),
          onAttacks: chooseAttacks,
          onArena: (to) => changeSetup({ ...setup, arena: to }),
          fewer: changeBots(setup, friends.length, false), more: changeBots(setup, friends.length, true), onBots: changeSetup,
          onShip: (ship) => {
            saveWallet(takeShip(loadWallet(), ship) ?? loadWallet());
            audio.menu('pick');
            tellMe();
            showLobby();
          },
          onEmote: emote,
        }),
        note: problem ?? (host ? '' : `${hostName} chooses the mode and starts.`),
      },
    );
  };

  const chooseAttacks = (ids: ExtraAttackId[]) => {
    saveAttacks(ids);
    audio.menu('pick');
    tellMe();
    showLobby();
  };

  const rematch = () => {
    again = true;
    audio.menu('pick');
    tellMe();
    showLobby();
    startIfReady();
  };
  /** Once everybody wants to go again, nobody has to press Start. */
  const startIfReady = () => {
    if (last && isHost() && people().length === here.length && people().every((p) => p.again)) startMatch();
  };

  const emote = (which: number) => {
    const now = performance.now();
    if (!link || now - emotedAt < EMOTE_MS.apart) return;
    emotedAt = now;
    link.talk({ k: 'emote', page: link.page, which });
    showEmote(link.page, which);
  };
  const showEmote = (page: number, which: number) => {
    const face = EMOTES[which]?.face;
    if (!face) return;
    if (playing) view.emote(playing.pages.indexOf(page), face);
    if (screen !== 'lobby') return;
    faces.set(page, { face, until: performance.now() + EMOTE_MS.shown });
    showLobby();
    setTimeout(() => screen === 'lobby' && showLobby(), EMOTE_MS.shown + 50);
  };
  el('emote-row').replaceChildren(...emoteRow((which) => {
    emote(which);
    el('emote-row').hidden = true;
  }));
  el('emote-open').addEventListener('click', () => (el('emote-row').hidden = !el('emote-row').hidden));

  // The room

  const onTalk = (talk: Talk) => {
    if (talk?.k === 'me') {
      const p = readProfile(talk.me);
      if (p) profiles.set(p.page, p);
    } else if (talk?.k === 'emote') {
      showEmote(talk.page, talk.which);
      return;
    } else if (talk?.k === 'setup') setup = readSetup(talk.setup) ?? setup;
    else if (talk?.k === 'start') {
      if (isOnlineMode(talk.plan?.mode) && talk.players.includes(link!.page)) begin(talk.id, talk.plan, talk.players);
      return;
    }
    if (screen !== 'lobby') return;
    showLobby();
    startIfReady();
  };

  const enter = (roomCode: string) => {
    audio.unlock();
    if (touch.active) void goFullscreen();
    code = roomCode;
    const saved = savedRoom();
    const mine: Saved = saved?.code === code ? saved : { code, id: crypto.randomUUID(), seat: null };
    saveRoom(mine);
    setUrl(`?room=${code}`);
    connectingSince = performance.now();
    link = new Link(serverAddress(), code, mine.id, mine.seat, {
      onState: (state) => {
        connectingSince = state === 'offline' ? connectingSince || performance.now() : 0;
        if (state === 'full') {
          playing = null;
          showPanel('This room is full', 'Four players are in it already. You can start one of your own.', [{ label: 'New room', back: true, action: leave }]);
        } else if (state === 'online') saveRoom({ ...mine, seat: link!.seat });
        if (screen === 'lobby') showLobby();
      },
      onPlayers: (players) => {
        const more = players.length > here.length;
        here = players;
        // Whoever is new does not know anything yet.
        tellMe();
        tellSetup();
        if (more && players.length > 1 && !playing) audio.menu('pick');
        if (screen === 'lobby') showLobby();
      },
      onTalk,
      onBytes: (bytes) => {
        const packet = decode(bytes);
        if (packet) playing?.match.receive(packet, performance.now());
      },
    });
    screen = 'lobby';
    showLobby();
  };

  const leave = () => {
    link?.close();
    link = null;
    playing = null;
    last = null;
    again = false;
    here = [];
    setup = FIRST_SETUP;
    profiles.clear();
    faces.clear();
    saveRoom(null);
    hud.end();
    setUrl(location.pathname);
    screen = 'closed';
    document.body.classList.remove('online');
    setPlaying(false);
    backToTitle();
  };

  // A match

  const startMatch = () => {
    const all = everyone(setup, people());
    if (!isHost() || playing || problemWith(setup, all)) return;
    if (touch.active) void goFullscreen();
    const plan = planFor(setup, all, random());
    const id = random();
    const players = all.map((p) => p.page);
    link!.talk({ k: 'start', id, plan, players });
    begin(id, plan, players);
  };

  const begin = (id: number, plan: Plan, pages: readonly number[]) => {
    const seat = pages.indexOf(link!.page);
    const match = new Match(id, seat, plan, performance.now());
    count(`online/${plan.mode}/started`);
    nowPlaying(`online/${plan.mode}, ${pages.length} players, ${plan.arena ?? 'plain arena'}`);
    const bots = everyone({ ...setup, mode: plan.mode, bots: plan.bots.filter(Boolean).length }, pages.flatMap((page) => profiles.get(page) ?? []));
    const names = distinctNames(pages.map((page) => profiles.get(page) ?? bots.find((p) => p.page === page) ?? readProfile({ page })!));
    const cast: Cast = { seat, names, colors: colorsFor(plan.sides, seat, plan.mode === 'boss') };
    playing = { match, mode: plan.mode, cast, pages, endedAt: 0 };
    last = null;
    again = false;
    faces.clear();
    owed = 0;
    tapped = 0;
    lastRoute = null;
    view.reset(names, cast.colors, plan.ships, plan.mode === 'boss' ? plan.sides.indexOf(0) : -1, seat);
    hud.begin(match.now, cast, useAttack);
    tellMe();
    audio.startRound(4, 'versus');
    hidePanel();
  };

  const endMatch = (title: string, body: string, won: boolean | null = null) => {
    playing = null;
    last = { title, body, ...(won !== null && { tone: won ? 'good' : 'bad' }) };
    hud.end();
    tellMe();
    showLobby();
  };

  const useAttack = (id: AttackId) => {
    const boss = playing?.match.now;
    if (!(boss instanceof Boss)) return;
    tapped |= id === 'cannon' ? BTN.fire : id === 'charge' ? BTN.dash : id === 'past' ? BTN.ultimate
      : withSlot(0, boss.extras.indexOf(id) + 1);
  };

  const openMenu = () => {
    if (!playing || !link) return;
    const { onlyServer } = link;
    screen = 'menu';
    showPanel('Menu', 'The match goes on while you are here.', [
      { label: 'Back to the match', back: true, action: hidePanel },
      {
        label: onlyServer ? 'Allow direct connection' : 'Go through the server', quiet: true,
        action: () => {
          link!.onlyServer = !onlyServer;
          hidePanel();
        },
      },
      { label: 'Leave', quiet: true, action: leave },
    ], { showSettings: true, note: 'If a friend’s ship jumps around, try going through the server. The top left corner shows which way is in use.' });
  };
  el('menu-open').addEventListener('click', openMenu);
  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || !link || el('panel').inert) return;
    const which = EMOTES.findIndex((m) => m.code === e.code);
    if (which >= 0 && e.code !== loadFireKey()?.code) emote(which);
    else if (playing && /^(Digit|Numpad)[123]$/.test(e.code)) tap(Number(e.code.at(-1)));
  });
  /** One of the boss's attacks, or an upgrade. */
  const tap = (slot: number) => {
    if (screen === 'pick' && performance.now() < pickFrom) return;
    tapped |= withSlot(0, slot);
  };

  const command = (f: Fight, seat: number): number => {
    const you = f.ships[seat]!;
    const { speed, range } = f instanceof Boss && f.boss === seat ? BOSS.cannon : BULLET;
    const taps = tapped;
    tapped = 0;
    if (!input.enabled) return packCommand(0, you.aim) | taps;
    const assist = (aim: number) => nudge(aim, you, f.targets(seat), range, (d) => d / speed);
    return (ONLINE_BITS & input.command(you.x, you.y, view.camera, assist)) | taps;
  };

  const hear = (f: Fight, events: readonly FightEvent[], seat: number) => {
    const isBoss = f instanceof Boss && f.boss === seat;
    const sounds = events.flatMap((e): GameEvent[] => {
      const own = e.seat === seat;
      const { x, y } = e;
      switch (e.type) {
        case 'shot': return [{ type: 'shot', x, y, aim: 0, hostile: !own }];
        case 'dash': return own ? [{ type: 'dash', x, y }] : [];
        // The boss should hear that it got somebody.
        case 'hit': return isBoss && !own ? [{ type: 'ghostHit', x, y, round: 1 }, { type: 'coreSmashed', x, y }] : own ? [{ type: 'playerHit', x, y }] : [{ type: 'ghostHit', x, y, round: 1 }];
        case 'bodyHit': return [{ type: 'ghostHit', x, y, round: 1 }];
        case 'weak': return [{ type: 'coreHit', x, y }];
        case 'down': case 'bodyDown': return [{ type: 'ghostKilled', x, y, round: 1, worth: 0 }];
        case 'back': case 'enter': return [{ type: 'swap', x, y, fromX: x, fromY: y }];
        case 'blast': return [{ type: 'explosion', x, y, radius: e.size, hostile: !own }];
        case 'blocked': return [{ type: 'shieldBroken', x, y, round: 0 }];
        case 'shield': return own ? [{ type: 'shieldBack', x, y, round: 0 }] : [];
        case 'ult': return [{ type: 'ultimate', kind: ultimateOf(f, e.seat), x, y }];
        case 'bounce': return [{ type: 'bounce', x, y }];
        case 'gold': return [{ type: 'quotaMet' }];
        case 'core': return own ? [{ type: 'grabbed', x, y }] : [];
        case 'bank': return [{ type: 'coreSmashed', x, y }];
        case 'steal': return [{ type: 'stolen', x, y }];
        case 'warn': return [{ type: 'charging', x, y }];
        case 'ring': return [{ type: 'bossRam', x, y }];
        case 'stun': return [{ type: 'bossStunned', x, y }];
        case 'dark': return [{ type: 'strike', x, y }];
        case 'half': return [{ type: 'bossExposed', x, y }];
        case 'go': return [{ type: 'quotaMet' }];
        case 'count': case 'pick': case 'won': case 'lost': return [];
      }
    });
    audio.onEvents({ progress: 4 }, sounds);
    if (events.some((e) => e.type === 'count')) audio.countdownBeep();
    if (touch.active && events.some((e) => e.seat === seat && (e.type === 'hit' || e.type === 'down'))) navigator.vibrate?.(60);
    else if (touch.active && isBoss && events.some((e) => e.type === 'hit')) navigator.vibrate?.(20);
  };

  /** Between rounds the upgrades come up, and go away once you have one. */
  const followPhase = (f: Fight, seat: number) => {
    const ship = f.ships[seat]!;
    if (ship.offers.length && screen === 'none') {
      screen = 'pick';
      pickFrom = performance.now() + PICK_GUARD_MS;
      showPanel('Choose an upgrade', '', [], {
        content: offerCards(ship, (slot) => {
          tap(slot);
          audio.menu('pick');
        }),
        afterPlay: true,
      });
    } else if (!ship.offers.length && screen === 'pick') hidePanel();
    if (screen === 'pick') setText('panel-title', `Choose an upgrade: ${Math.max(0, Math.ceil(f.left / TICK_RATE))}`);
  };

  /** Friends who have been gone for too long are left behind. */
  const checkFriends = ({ match, pages }: Playing, now: number) => {
    if (link!.state !== 'online') return;
    for (const seat of match.others) {
      const left = !here.some((p) => p.page === pages[seat]);
      if (match.silence(seat, now) > (left ? NET.leftMs : NET.lostMs)) match.lose(seat);
    }
  };

  const message = ({ match, cast }: Playing, now: number): string => {
    const missing = match.missing.find((seat) => match.silence(seat, now) > SILENT_MS);
    return missing === undefined ? '' : status() || `Waiting for ${cast.names[missing]}…`;
  };

  const step = (p: Playing, dt: number, now: number) => {
    const { match: m, cast } = p;
    checkFriends(p, now);
    const { events, jumps } = m.settle();
    view.jumped(jumps, cast.seat);
    // Your own shots and dashes were shown the moment you made them.
    const later = events.filter((e) => e.seat !== cast.seat || (e.type !== 'shot' && e.type !== 'dash'));
    view.show(later);
    hear(m.now, later, cast.seat);

    owed = Math.min(owed + dt * m.pace, 0.1);
    let latest = sentInput;
    while (owed >= TICK && !m.waiting) {
      owed -= TICK;
      latest = command(m.now, cast.seat);
      const own = m.advance(latest);
      view.show(own);
      hear(m.now, own, cast.seat);
    }
    if (m.waiting) owed = Math.min(owed, TICK);

    const { route } = link!;
    if (route !== lastRoute) m.forgetPing();
    lastRoute = route;
    // Changes go out at once. Also while waiting: somebody may have missed something.
    const changed = (latest ^ sentInput) & ~(1023 << 6);
    if (changed || now - sentAt >= NET.sendEveryMs) {
      sentAt = now;
      sentInput = latest;
      link!.send(encode(m.packet(now)));
    }
  };

  const cover = new Cover(() => [...el('score').children, el('route'), el('power'), el('menu-open'), el('emote-open')] as HTMLElement[]);
  let pingShownAt = 0;
  const frame = (now: number, dt: number) => {
    if (screen === 'lobby' && link?.state === 'offline') setText('panel-body', status());
    const p = playing;
    if (!p) return;
    step(p, dt, now);
    const { match, cast } = p;
    const f = match.now;
    view.draw(f, cast.seat, Math.min(1, owed / TICK), dt);
    hud.draw(f, cast, message(p, now), touch.active);
    followPhase(f, cast.seat);
    const you = f.ships[cast.seat]!;
    if (f instanceof Boss && f.boss === cast.seat) touch.show(f.past === 'ready' ? 1 : 0, f.canStart('charge'));
    else touch.show(you.charge / ULTS.charge, you.dashCooldown === 0 && !you.gold);
    touch.uncover(() => [...f.ships.filter((s) => s.in), ...(f instanceof Heist ? f.cores : [])], view.camera);
    cover.update(() => [you], view.camera);
    if (now - pingShownAt > 500) {
      pingShownAt = now;
      const { ping } = match;
      setText('route', match.others.length ? `${lastRoute === 'direct' ? 'Direct' : 'Through the server'}${ping === null ? '' : ` · ${Math.round(ping)} ms`}` : '');
    }
    if (match.out) endMatch('You were away for too long', 'The match went on without you. You can join the next one.');
    else if (match.differs) {
      crashed('Online match differed', p.mode);
      endMatch('The match had to stop', 'The phones no longer agreed on what happened. That should never happen: please tell us.');
    } else if (match.over) {
      p.endedAt ||= now;
      if (now - p.endedAt < ENDING_MS) return;
      const { title, body, won } = verdict(f, cast);
      count(`online/${p.mode}/finished`);
      endMatch(title, body, won);
    }
  };

  // The first screen

  const open = () => {
    const invited = invitedTo();
    screen = 'start';
    document.body.classList.add('online');
    const field = make('input', 'name-field') as HTMLInputElement;
    field.id = 'name';
    field.maxLength = MOST_NAME;
    field.value = loadName();
    field.autocomplete = 'off';
    field.enterKeyHint = 'go';
    const label = make('label', '', 'Your name ') as HTMLLabelElement;
    label.htmlFor = 'name';
    const go = () => {
      saveName(tidyName(field.value));
      field.blur();
      enter(invited ?? newCode());
    };
    field.addEventListener('keydown', (e) => {
      // M is a letter here, not the mute key.
      if (e.key !== 'Escape') e.stopPropagation();
      if (e.key === 'Enter') go();
    });
    showPanel(
      invited ? 'Your friend is waiting' : 'Play with friends',
      invited ? 'Up to four players in one arena, each on their own phone or computer.'
        : 'Up to four players in one arena, each on their own phone or computer. Make a room and send the link. The computer can fill empty places.',
      [
        { label: invited ? 'Join' : 'Make a room', action: go },
        { label: 'Back', quiet: true, back: true, action: leave },
      ],
      { content: make('div', 'name-row', label, field), note: 'Your friends see this name above your ship.' },
    );
  };
  if (import.meta.env.DEV) Object.assign(window, { debugMatch: () => playing?.match });
  return {
    open, frame, menu: openMenu,
    escape: () => {
      if (screen === 'none') openMenu();
      else if (screen === 'menu') hidePanel();
    },
  };
}
