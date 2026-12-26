/** What the phones send each other about 60 times a second. Small, and never needed twice: the next one has it all again. */
export interface Packet {
  /** Which match this belongs to. */
  match: number;
  /** How far the sender has played. */
  tick: number;
  /** How many of the receiver's inputs the sender has. */
  got: number;
  /** Milliseconds on the sender's clock. */
  sentAt: number;
  /** The newest sentAt the sender has seen from the receiver, and how long ago that was. */
  echo: number;
  held: number;
  /** The sender's state at a tick both have settled, to notice if they ever differ. */
  checkTick: number;
  checkHash: number;
  /** Number of the first input, then the inputs. */
  first: number;
  inputs: number[];
}

const HEAD = 38;
const MOST_INPUTS = 120;

export function encode(p: Packet): Uint8Array<ArrayBuffer> {
  const inputs = p.inputs.slice(0, MOST_INPUTS);
  const view = new DataView(new ArrayBuffer(HEAD + inputs.length * 2));
  [p.match, p.tick, p.got, p.sentAt, p.echo, p.held, p.checkTick, p.checkHash, p.first].forEach((n, i) => view.setUint32(i * 4, n));
  view.setUint16(36, inputs.length);
  inputs.forEach((n, i) => view.setUint16(HEAD + i * 2, n));
  return new Uint8Array(view.buffer);
}

/** Null for anything that is not a whole packet. */
export function decode(buffer: ArrayBuffer): Packet | null {
  if (buffer.byteLength < HEAD) return null;
  const view = new DataView(buffer);
  const count = view.getUint16(36);
  if (count > MOST_INPUTS || buffer.byteLength !== HEAD + count * 2) return null;
  const n = (i: number) => view.getUint32(i * 4);
  return {
    match: n(0), tick: n(1), got: n(2), sentAt: n(3), echo: n(4), held: n(5), checkTick: n(6), checkHash: n(7), first: n(8),
    inputs: Array.from({ length: count }, (_, i) => view.getUint16(HEAD + i * 2)),
  };
}
