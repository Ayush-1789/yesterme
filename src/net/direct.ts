import type { Signal } from './talk';

/** Tells each phone its own address on the internet, so that they can find each other. Free and public. */
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
/** The direct way counts as working while something came through it this recently. */
const FRESH_MS = 600;
/** How long to wait before another try. */
const RETRY_MS = [2000, 5000, 15_000, 30_000];

const random = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;
const warn = (err: unknown) => console.warn('No direct connection', err);

/** The connection straight to one other player, if their networks allow it. */
export class Direct {
  private peer: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private attempt = 0;
  private failures = 0;
  private retry = 0;
  private early: RTCIceCandidateInit[] = [];
  private heardAt = -Infinity;

  /** offers: always one of the two, so they never talk at the same time. */
  constructor(
    private readonly own: number, readonly page: number, private readonly offers: boolean,
    private readonly tell: (signal: Signal) => void, private readonly onBytes: (bytes: ArrayBuffer) => void,
  ) {
    this.offer();
  }

  get works(): boolean {
    return performance.now() - this.heardAt < FRESH_MS;
  }

  send(bytes: Uint8Array<ArrayBuffer>): void {
    if (this.channel?.readyState !== 'open') return;
    try {
      this.channel.send(bytes);
    } catch {
      // Closed this very moment. The next packet goes through the server.
    }
  }

  close(): void {
    clearTimeout(this.retry);
    const { peer } = this;
    this.peer = null;
    this.channel = null;
    this.early = [];
    peer?.close();
  }

  private open(attempt: number): RTCPeerConnection {
    this.close();
    this.attempt = attempt;
    const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peer = peer;
    // Late packets are worthless here, so nothing is sent again or put back in order.
    const channel = peer.createDataChannel('match', { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    channel.binaryType = 'arraybuffer';
    this.channel = channel;
    channel.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      if (this.peer !== peer) return;
      this.heardAt = performance.now();
      this.onBytes(e.data);
    };
    peer.onicecandidate = (e) => {
      if (e.candidate && this.peer === peer) this.signal({ candidate: e.candidate.toJSON() });
    };
    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === 'connected') this.failures = 0;
      // The match goes on through the server meanwhile.
      if (peer.connectionState === 'failed' && this.offers) {
        this.retry = window.setTimeout(() => this.offer(), RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
      }
    };
    return peer;
  }

  private offer(): void {
    if (!this.offers) return;
    const peer = this.open(random());
    void (async () => {
      await peer.setLocalDescription(await peer.createOffer());
      if (this.peer === peer) this.signal({ offer: peer.localDescription!.sdp });
    })().catch(warn);
  }

  private signal(what: { offer: string } | { answer: string } | { candidate: RTCIceCandidateInit }): void {
    this.tell({ attempt: this.attempt, to: this.page, from: this.own, ...what });
  }

  async onSignal(signal: Signal): Promise<void> {
    if ('offer' in signal) {
      if (this.offers) return;
      const peer = this.open(signal.attempt);
      await peer.setRemoteDescription({ type: 'offer', sdp: signal.offer });
      await this.addEarly(peer);
      await peer.setLocalDescription(await peer.createAnswer());
      if (this.peer === peer) this.signal({ answer: peer.localDescription!.sdp });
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
