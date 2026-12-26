/** What the phones send each other about 30 times a second. Small, and never needed twice: the next one has it all again. */
export interface Packet {
  /** Which match this belongs to. */
  match: number;
  /** Who sent it: their place in the match. */
  from: number;
  /** How far the sender has played. */
  tick: number;
  /** Milliseconds on the sender's clock. */
  sentAt: number;
  /** The sender's state at a tick everybody has settled, to notice if they ever differ. */
  checkTick: number;
  checkHash: number;
  /** One bit for each player the sender has given up on. */
  lost: number;
  /** What the sender has from each player, itself included. */
  peers: Heard[];
  /** The sender's own inputs, and those of lost players that somebody else still needs. */
  streams: Stream[];
}

export interface Heard {
  /** How many inputs. */
  got: number;
  /** The last 16 bits of the newest sentAt, and how long ago it came. held is NEVER if nothing has. */
  echo: number;
  held: number;
}

export interface Stream {
  seat: number;
  /** Number of the first input. */
  first: number;
  inputs: number[];
}

export const NEVER = 0xffff;
export const MOST_INPUTS = 120;
const HEAD = 24;
const PEER = 8;
const STREAM = 6;
const INPUT = 3;

export function encode(p: Packet): Uint8Array<ArrayBuffer> {
  const streams = p.streams.map((s) => ({ ...s, inputs: s.inputs.slice(0, MOST_INPUTS) }));
  const size = HEAD + p.peers.length * PEER + streams.reduce((n, s) => n + STREAM + s.inputs.length * INPUT, 0);
  const view = new DataView(new ArrayBuffer(size));
  [p.match, p.tick, p.sentAt, p.checkTick, p.checkHash].forEach((n, i) => view.setUint32(i * 4, n));
  [p.from, p.lost, p.peers.length, streams.length].forEach((n, i) => view.setUint8(20 + i, n));
  let at = HEAD;
  for (const { got, echo, held } of p.peers) {
    view.setUint32(at, got);
    view.setUint16(at + 4, echo);
    view.setUint16(at + 6, held);
    at += PEER;
  }
  for (const { seat, first, inputs } of streams) {
    view.setUint8(at, seat);
    view.setUint8(at + 1, inputs.length);
    view.setUint32(at + 2, first);
    at += STREAM;
    for (const n of inputs) {
      view.setUint8(at, n >> 16);
      view.setUint16(at + 1, n & 0xffff);
      at += INPUT;
    }
  }
  return new Uint8Array(view.buffer);
}

/** Null for anything that is not a whole packet. */
export function decode(buffer: ArrayBuffer): Packet | null {
  if (buffer.byteLength < HEAD) return null;
  const view = new DataView(buffer);
  const long = (i: number) => view.getUint32(i * 4);
  const [from, lost, peerCount, streamCount] = [20, 21, 22, 23].map((i) => view.getUint8(i)) as [number, number, number, number];
  let at = HEAD;
  const peers: Heard[] = [];
  const streams: Stream[] = [];
  if (from >= peerCount || buffer.byteLength < at + peerCount * PEER) return null;
  for (let i = 0; i < peerCount; i++, at += PEER) {
    peers.push({ got: view.getUint32(at), echo: view.getUint16(at + 4), held: view.getUint16(at + 6) });
  }
  for (let i = 0; i < streamCount; i++) {
    if (buffer.byteLength < at + STREAM) return null;
    const [seat, count, first] = [view.getUint8(at), view.getUint8(at + 1), view.getUint32(at + 2)];
    at += STREAM;
    if (seat >= peerCount || buffer.byteLength < at + count * INPUT) return null;
    const inputs = Array.from({ length: count }, (_, n) => (view.getUint8(at + n * INPUT) << 16) | view.getUint16(at + n * INPUT + 1));
    streams.push({ seat, first, inputs });
    at += count * INPUT;
  }
  if (at !== buffer.byteLength) return null;
  return { match: long(0), from, tick: long(1), sentAt: long(2), checkTick: long(3), checkHash: long(4), lost, peers, streams };
}
