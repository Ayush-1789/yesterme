import '../style.css';
import './online.css';
import { Audio } from '../audio/audio';
import { ARENA, BULLET, TICK_RATE } from '../config/balance';
import { ONLINE } from '../config/duel';
import { Input } from '../input/input';
import { TouchControls, aimOf } from '../input/touch';
import { Link, type Route } from '../net/link';
import { Match } from '../net/match';
import { CODE_LETTERS, ROOM_CODE, type Player } from '../net/messages';
import { decode, encode } from '../net/packet';
import type { DuelEvent } from '../sim/duel';
import type { GameEvent } from '../sim/game';
import { copyText, el } from '../ui/dom';
import { goFullscreen } from '../ui/fullscreen';
import { DuelView } from './view';

const TICK = 1 / TICK_RATE;
/** A server that has to wake up takes about a minute. Say so once it is clear that this one does. */
const WAKING_AFTER_MS = 4000;
const SILENT_MS = 1000;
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

function saveRoom(room: Saved): void {
  try {
    sessionStorage.setItem(SAVED, JSON.stringify(room));
  } catch {
    // Private windows may refuse. Then a reload simply joins again.
  }
}

const newCode = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => CODE_LETTERS[n % CODE_LETTERS.length]).join('');

interface Button {
  label: string;
  quiet?: boolean;
  action: (button: HTMLButtonElement) => void;
}

async function start(): Promise<void> {
  const arena = el('arena');
  const view = new DuelView();
  await view.init(arena);
  const touch = new TouchControls(() => openMenu());
  const input = new Input(arena, touch);
  const audio = new Audio();

  let link: Link | null = null;
  let match: Match | null = null;
  let friend: Player | null = null;
  let code = '';
  /** You have pressed Start or Join, so the match may begin as soon as your friend is there. */
  let ready = false;
  let connectingSince = 0;
  let owed = 0;
  let sentAt = 0;
  let lastRoute: Route | null = null;

  const showPanel = (title: string, body: string, buttons: Button[], more: { link?: string; note?: string } = {}) => {
    el('panel-title').textContent = title;
    el('panel-body').textContent = body;
    el('panel-link').textContent = more.link ?? '';
    el('panel-link').hidden = !more.link;
    el('panel-note').textContent = more.note ?? '';
    el('buttons').replaceChildren(...buttons.map(({ label, quiet, action }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = quiet ? 'action quiet' : 'action';
      b.textContent = label;
      b.addEventListener('click', () => action(b));
      return b;
    }));
    el('panel').hidden = false;
    setPlaying(false);
  };
  const setPlaying = (on: boolean) => {
    input.enabled = on;
    input.clear();
    document.body.classList.toggle('in-play', on);
    audio.setMood(on ? 'play' : 'menu');
  };
  const play = () => {
    ready = true;
    el('panel').hidden = true;
    setPlaying(true);
    meet();
  };

  /** Starts a match once both are there. A friend who reloaded the page gets a new one. */
  const meet = () => {
    if (!ready || !friend || !link || link.seat === null) return;
    // Both phones come to the same number without having to agree on it.
    const id = (link.page ^ friend.page) >>> 0;
    if (match?.id === id && match.seat === link.seat) return;
    match = new Match(id, link.seat);
    owed = 0;
    view.reset();
    audio.startRound(2, false);
  };

  const enter = (roomCode: string) => {
    audio.unlock();
    code = roomCode;
    const saved = savedRoom();
    const mine: Saved = saved?.code === code ? saved : { code, id: crypto.randomUUID(), seat: null };
    saveRoom(mine);
    history.replaceState(null, '', `?room=${code}`);
    connectingSince = performance.now();
    link = new Link(location.origin.replace(/^http/, 'ws'), code, mine.id, mine.seat, {
      onState: (state) => {
        if (state === 'offline') connectingSince ||= performance.now();
        else connectingSince = 0;
        if (state === 'full') {
          showPanel('This match is full', 'Two players are in it already. You can start one of your own.', [{ label: 'New match', action: leave }]);
        } else if (state === 'online') saveRoom({ ...mine, seat: link!.seat });
        if (!ready) lobby();
      },
      onFriend: (next) => {
        if (next) friend = next;
        meet();
        if (!ready) lobby(!!next);
      },
      onBytes: (bytes) => {
        const packet = decode(bytes);
        if (packet) match?.receive(packet, performance.now());
      },
    });
  };

  const leave = () => {
    link?.close();
    try {
      sessionStorage.removeItem(SAVED);
    } catch {
      // Nothing was saved then.
    }
    location.href = location.pathname;
  };

  const inviteLink = () => `${location.origin}${location.pathname}?room=${code}`;

  /** Where the one who made the match waits for the other. */
  const lobby = (here = false) => {
    if (link?.state === 'full') return;
    if (here) {
      if (el('panel-title').textContent === 'Your friend is here') return;
      audio.menu('pick');
      showPanel('Your friend is here', 'Press Start when you are ready.', [{ label: 'Start', action: begin }]);
      return;
    }
    const url = inviteLink();
    showPanel('Invite a friend', status() || 'Send this link to your friend, then come back to this page.', [
      ...('share' in navigator ? [{
        label: 'Share link',
        action: () => void navigator.share({ title: 'Yesterme', text: 'Fly against me in Yesterme', url }).catch(() => {}),
      }] : []),
      {
        label: 'Copy link', quiet: 'share' in navigator,
        action: (b) => void copyText(url).then((ok) => (b.textContent = ok ? 'Copied! Now send it' : 'Could not copy')),
      },
      { label: 'Cancel', quiet: true, action: leave },
    ], { link: url });
  };

  const begin = () => {
    audio.unlock();
    if (touch.active) void goFullscreen();
    play();
  };

  const openMenu = () => {
    if (!ready || !link) return;
    const { onlyServer } = link;
    showPanel('Menu', 'The match goes on while you are here.', [
      { label: 'Back to the match', action: begin },
      {
        label: onlyServer ? 'Allow direct connection' : 'Go through the server', quiet: true,
        action: () => {
          link!.onlyServer = !onlyServer;
          begin();
        },
      },
      { label: 'Leave', quiet: true, action: leave },
    ], { note: 'To compare the two ways, switch on both phones. The top left corner shows which one is in use.' });
  };
  el('menu-open').addEventListener('click', openMenu);
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.repeat || !ready || link?.state === 'full') return;
    if (el('panel').hidden) openMenu();
    else begin();
  });

  /** What is in the way, or nothing. */
  const status = (): string => {
    if (!link || link.state !== 'offline') return '';
    return performance.now() - connectingSince > WAKING_AFTER_MS
      ? 'Waking up the server. This can take about a minute.' : 'Connecting…';
  };

  const news = (now: number): string => {
    if (!ready) return '';
    if (!match) return status() || 'Waiting for your friend…';
    if (match.differs) return 'The two phones no longer agree. Reload the page on one of them.';
    if (match.silence(now) > SILENT_MS) return status() || 'Waiting for your friend…';
    return '';
  };

  const autoAim = (): number | null => {
    const [you, them] = [match!.now.fighters[match!.seat]!, match!.now.fighters[match!.friend]!];
    if (them.down > 0) return null;
    const ticks = Math.min(Math.hypot(them.x - you.x, them.y - you.y), BULLET.range) / BULLET.speed;
    return aimOf(them.x + (them.x - them.fromX) * ticks - you.x, them.y + (them.y - them.fromY) * ticks - you.y);
  };

  const hear = (events: readonly DuelEvent[], m: Match) => {
    const sounds = events.flatMap((e): GameEvent[] => {
      const own = e.seat === m.seat;
      const { x, y } = e;
      switch (e.type) {
        case 'shot': return [{ type: 'shot', x, y, aim: 0, hostile: !own }];
        case 'dash': return own ? [{ type: 'dash', x, y }] : [];
        case 'hit': return own ? [{ type: 'playerHit', x, y }] : [{ type: 'ghostHit', x, y, round: 1 }];
        case 'down': return [{ type: 'ghostKilled', x, y, round: 1, worth: 0 }];
        case 'back': return [];
      }
    });
    audio.onEvents({ progress: 0 }, sounds);
    if (touch.active && events.some((e) => e.seat === m.seat && (e.type === 'hit' || e.type === 'down'))) navigator.vibrate?.(60);
  };

  const step = (m: Match, dt: number, now: number) => {
    const { events, jumpX, jumpY } = m.settle();
    view.jumped(jumpX, jumpY);
    // Your own shots and dashes were shown the moment you made them.
    const later = events.filter((e) => e.seat !== m.seat || (e.type !== 'shot' && e.type !== 'dash'));
    view.show(later, m.seat);
    hear(later, m);

    owed = Math.min(owed + dt * m.pace, 0.1);
    while (owed >= TICK && !m.waiting) {
      owed -= TICK;
      const you = m.now.fighters[m.seat]!;
      const own = m.advance(input.enabled ? input.command(you.x, you.y, ARENA.w, autoAim) : you.aim << 6);
      view.show(own, m.seat);
      hear(own, m);
    }
    if (m.waiting) owed = Math.min(owed, TICK);

    const route = link!.route;
    if (route !== lastRoute) m.forgetPing();
    lastRoute = route;
    // Also while waiting: the other phone may have missed something.
    if (now - sentAt >= ONLINE.sendEveryMs) {
      sentAt = now;
      link!.send(encode(m.packet(now)));
    }
  };

  const setText = (id: string, text: string) => {
    if (el(id).textContent !== text) el(id).textContent = text;
  };

  let last = performance.now();
  let pingShownAt = 0;
  const frame = () => {
    requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    setText('news', news(now));
    if (!ready && link?.state === 'offline') setText('panel-body', status());
    if (!match) return;
    step(match, dt, now);
    view.draw(match.now, match.seat, Math.min(1, owed / TICK), dt);
    const [you, them] = [match.now.fighters[match.seat]!, match.now.fighters[match.friend]!];
    touch.show(0, you.dashCooldown === 0);
    el('score').hidden = false;
    setText('score-points', `${you.wins} : ${them.wins}`);
    if (now - pingShownAt > 500) {
      pingShownAt = now;
      const { ping } = match;
      setText('route', `${lastRoute === 'direct' ? 'Direct' : 'Through the server'}${ping === null ? '' : ` · ${Math.round(ping)} ms`}`);
    }
  };
  requestAnimationFrame(frame);

  const invited = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  if (ROOM_CODE.test(invited)) {
    showPanel('Fly against your friend', 'Seven hits bring a ship down. Stay out of trouble for five seconds and you heal.', [
      {
        label: 'Join', action: () => {
          enter(invited);
          begin();
        },
      },
    ], { note: 'An early test of playing together.' });
  } else {
    showPanel('Play a friend', 'Two phones, one arena. Seven hits bring a ship down. Stay out of trouble for five seconds and you heal.', [
      {
        label: 'Make a match', action: () => {
          enter(newCode());
          lobby();
        },
      },
    ], { note: 'An early test of playing together.' });
  }
}

start().catch((err: unknown) => {
  console.error(err);
  el('panel-title').textContent = 'The game could not start';
  el('panel-body').textContent = 'It needs WebGL. Try updating your browser or turning on hardware acceleration.';
});
