import type { ClientMessage, Player, ServerMessage } from './messages';

/** Tells each phone its own address on the internet, so that the two can find each other. Free and public. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/** The direct way counts as working while something came through it this recently. */
const DIRECT_FRESH_MS = 600;
const BEAT_MS = 10_000;
const DEAD_MS = 25_000;
/** Back from another app the connection is often dead, so an answer has to come sooner. */
const PROBE_MS = 3000;
/** How long to wait before another try at a direct connection. */
const RETRY_MS = [2000, 5000, 15_000, 30_000];

export type Route = 'direct' | 'server';
/** offline: not connected to the server, and trying. */
export type LinkState = 'offline' | 'online' | 'full';

type Signal =
  | { attempt: number; to: number; offer: string }
  | { attempt: number; to: number; answer: string }
  | { attempt: number; to: number; candidate: RTCIceCandidateInit };

export interface LinkEvents {
  onState(state: LinkState): void;
  /** Your friend has come, gone or reloaded the page. Null: not connected to the server right now. */
  onFriend(friend: Player | null, seat: number): void;
  onBytes(bytes: ArrayBuffer): void;
}

const random = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

/**
 * The connection to a friend. The server brings the two together. After that they talk directly
 * if their networks allow it, and through the server if not.
 */
export class Link {
  readonly page = random();
  seat: number | null = null;
  state: LinkState = 'offline';
  /** For comparing the two ways: skip the direct one. */
  onlyServer = false;
  private socket: WebSocket | null = null;
  private heardServerAt = 0;
  private tries = 0;
  private reconnect = 0;
  private friend: Player | null = null;
  private closed = false;

  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private attempt = 0;
  private failures = 0;
  private retry = 0;
  private early: RTCIceCandidateInit[] = [];
  private directAt = -Infinity;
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

  get route(): Route {
    return !this.onlyServer && performance.now() - this.directAt < DIRECT_FRESH_MS ? 'direct' : 'server';
  }

  /** Until the direct way has proved itself, everything goes both ways. Getting it twice does no harm. */
  send(bytes: Uint8Array<ArrayBuffer>): void {
    if (!this.onlyServer && this.channel?.readyState === 'open') {
      try {
        this.channel.send(bytes);
      } catch {
        // Closed this very moment. The next packet goes through the server.
      }
    }
    if (this.route === 'server' && this.socket?.readyState === WebSocket.OPEN) this.socket.send(bytes);
  }

  close(): void {
    this.closed = true;
    clearInterval(this.beat);
    clearTimeout(this.reconnect);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    this.dropPeer();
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
      case 'players': {
        const friend = message.players.find((p) => p.seat !== this.seat) ?? null;
        const isNew = !!friend && friend.page !== this.friend?.page;
        if (friend) this.friend = friend;
        this.events.onFriend(friend, this.seat!);
        if (isNew) {
          this.failures = 0;
          this.dropPeer();
          this.offer();
        }
        break;
      }
      case 'signal':
        void this.onSignal(message.data as Signal).catch((err: unknown) => console.warn('No direct connection', err));
        break;
    }
  }

  private dropPeer(): void {
    clearTimeout(this.retry);
    const { peer } = this;
    this.peer = null;
    this.channel = null;
    this.early = [];
    peer?.close();
  }

  private openPeer(attempt: number): RTCPeerConnection {
    this.dropPeer();
    this.attempt = attempt;
    const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peer = peer;
    // Late packets are worthless here, so nothing is sent again or put back in order.
    const channel = peer.createDataChannel('match', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    channel.binaryType = 'arraybuffer';
    this.channel = channel;
    channel.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (this.peer !== peer) return;
      this.directAt = performance.now();
      this.events.onBytes(e.data);
    };
    peer.onicecandidate = (e) => {
      if (e.candidate && this.peer === peer) this.signal({ attempt, to: this.friend!.page, candidate: e.candidate.toJSON() });
    };
    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === 'connected') this.failures = 0;
      // The match goes on through the server meanwhile.
      if (peer.connectionState === 'failed' && this.seat === 0) {
        this.retry = window.setTimeout(() => this.offer(), RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
      }
    };
    return peer;
  }

  /** Always done by the first player, so the two never talk at the same time. */
  private offer(): void {
    if (this.seat !== 0 || !this.friend) return;
    const attempt = random();
    const { page } = this.friend;
    const peer = this.openPeer(attempt);
    void (async () => {
      await peer.setLocalDescription(await peer.createOffer());
      if (this.peer === peer) this.signal({ attempt, to: page, offer: peer.localDescription!.sdp });
    })().catch((err: unknown) => console.warn('No direct connection', err));
  }

  private signal(data: Signal): void {
    this.tell({ t: 'signal', data });
  }

  private async onSignal(signal: Signal): Promise<void> {
    if (signal.to !== this.page) return;
    if ('offer' in signal) {
      if (this.seat === 0 || !this.friend) return;
      const { page } = this.friend;
      const peer = this.openPeer(signal.attempt);
      await peer.setRemoteDescription({ type: 'offer', sdp: signal.offer });
      await this.addEarly(peer);
      await peer.setLocalDescription(await peer.createAnswer());
      if (this.peer === peer) this.signal({ attempt: signal.attempt, to: page, answer: peer.localDescription!.sdp });
      return;
    }
    const { peer } = this;
    if (!peer || signal.attempt !== this.attempt) return;
    if ('answer' in signal) {
      await peer.setRemoteDescription({ type: 'answer', sdp: signal.answer });
      await this.addEarly(peer);
    } else if (peer.remoteDescription) await peer.addIceCandidate(signal.candidate);
    else this.early.push(signal.candidate);
  }

  private async addEarly(peer: RTCPeerConnection): Promise<void> {
    if (this.peer !== peer) return;
    for (const candidate of this.early.splice(0)) await peer.addIceCandidate(candidate);
  }
}
