import { Direct } from './direct';
import { forSeats, type ClientMessage, type Player, type ServerMessage } from './messages';
import type { Signal, Talk } from './talk';

const BEAT_MS = 10_000;
const DEAD_MS = 25_000;
/** Back from another app the connection is often dead, so an answer has to come sooner. */
const PROBE_MS = 3000;

export type Route = 'direct' | 'server';
/** offline: not connected to the server, and trying. */
export type LinkState = 'offline' | 'online' | 'full';

export interface LinkEvents {
  onState(state: LinkState): void;
  /** Someone has come, gone or reloaded the page. Everyone in the room, you included. */
  onPlayers(players: readonly Player[]): void;
  onTalk(talk: Talk): void;
  onBytes(bytes: ArrayBuffer): void;
}

/**
 * The connection to your friends. The server brings everybody together. After that each two talk
 * directly if their networks allow it, and through the server if not.
 */
export class Link {
  readonly page = crypto.getRandomValues(new Uint32Array(1))[0]!;
  seat: number | null = null;
  state: LinkState = 'offline';
  /** For comparing the two ways: skip the direct one. */
  onlyServer = false;
  private socket: WebSocket | null = null;
  private heardServerAt = 0;
  private tries = 0;
  private reconnect = 0;
  private closed = false;
  /** Everybody else, as last heard from the server, and the way straight to them. */
  private readonly friends = new Map<number, { seat: number; here: boolean; direct: Direct }>();
  private readonly beat: number;
  private readonly wake = () => {
    if (document.hidden) return;
    if (!this.socket) this.connect();
    else this.checkServer(PROBE_MS);
  };

  constructor(
    private readonly server: string, private readonly code: string, private readonly id: string,
    wantedSeat: number | null, private readonly events: LinkEvents,
  ) {
    this.seat = wantedSeat;
    this.connect();
    this.beat = window.setInterval(() => this.checkServer(), BEAT_MS);
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
  }

  /** How the slowest of your friends is reached. */
  get route(): Route {
    return !this.onlyServer && [...this.friends.values()].every((f) => !f.here || f.direct.works) ? 'direct' : 'server';
  }

  /** Until the direct way has proved itself, everything goes both ways. Getting it twice does no harm. */
  send(bytes: Uint8Array<ArrayBuffer>): void {
    const around: number[] = [];
    for (const { seat, direct } of this.friends.values()) {
      if (!this.onlyServer) direct.send(bytes);
      if (this.onlyServer || !direct.works) around.push(seat);
    }
    if (around.length && this.socket?.readyState === WebSocket.OPEN) this.socket.send(forSeats(around, bytes));
  }

  /** To everyone, for certain and in order, as long as the server is there. */
  talk(data: Talk): void {
    this.tell({ t: 'talk', data });
  }

  close(): void {
    this.closed = true;
    clearInterval(this.beat);
    clearTimeout(this.reconnect);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    for (const { direct } of this.friends.values()) direct.close();
    this.socket?.close();
    this.socket = null;
  }

  private setState(state: LinkState): void {
    this.state = state;
    this.events.onState(state);
  }

  private connect(): void {
    if (this.closed || this.state === 'full') return;
    clearTimeout(this.reconnect);
    const query = new URLSearchParams({ code: this.code, id: this.id, page: String(this.page) });
    if (this.seat !== null) query.set('seat', String(this.seat));
    const socket = new WebSocket(`${this.server}/room?${query}`);
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.heardServerAt = performance.now();
    socket.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (this.socket !== socket) return;
      this.heardServerAt = performance.now();
      if (typeof e.data === 'string') this.onServer(JSON.parse(e.data) as ServerMessage);
      else this.events.onBytes(e.data);
    };
    socket.onclose = () => {
      if (this.socket === socket) this.lost();
    };
  }

  private lost(): void {
    this.socket = null;
    if (this.closed || this.state === 'full') return;
    this.setState('offline');
    this.reconnect = window.setTimeout(() => this.connect(), Math.min(5000, 500 * 2 ** this.tries++));
  }

  /** A phone that changed networks often still thinks its old connection is fine. */
  private checkServer(answerWithin = 0): void {
    const { socket } = this;
    if (socket?.readyState !== WebSocket.OPEN) return;
    const giveUp = () => {
      this.lost();
      socket.close();
    };
    if (!answerWithin && performance.now() - this.heardServerAt > DEAD_MS) {
      giveUp();
      return;
    }
    this.tell({ t: 'beat' });
    if (!answerWithin) return;
    const askedAt = performance.now();
    setTimeout(() => {
      if (this.socket === socket && this.heardServerAt < askedAt) giveUp();
    }, answerWithin);
  }

  private tell(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private onServer(message: ServerMessage): void {
    switch (message.t) {
      case 'welcome':
        this.tries = 0;
        this.seat = message.seat;
        this.setState('online');
        break;
      case 'full':
        this.setState('full');
        break;
      case 'players':
        this.meet(message.players);
        this.events.onPlayers(message.players);
        break;
      case 'talk':
        this.events.onTalk(message.data as Talk);
        break;
      case 'signal': {
        const signal = message.data as Signal;
        if (signal.to !== this.page) return;
        void this.friends.get(signal.from)?.direct.onSignal(signal).catch((err: unknown) => console.warn('No direct connection', err));
      }
    }
  }

  /** Whoever dropped out only for a moment keeps their direct connection. */
  private meet(players: readonly Player[]): void {
    for (const [page, friend] of this.friends) {
      const player = players.find((p) => p.page === page);
      friend.here = !!player;
      if (player) friend.seat = player.seat;
    }
    for (const { page, seat } of players) {
      if (page === this.page || this.friends.has(page)) continue;
      // Whoever had this seat before is not coming back to it.
      for (const [old, friend] of this.friends) {
        if (friend.seat !== seat) continue;
        friend.direct.close();
        this.friends.delete(old);
      }
      // The lower seat calls the higher one.
      const direct = new Direct(this.page, page, this.seat! < seat, (data) => this.tell({ t: 'signal', data }), (bytes) => this.events.onBytes(bytes));
      this.friends.set(page, { seat, here: true, direct });
    }
  }
}
