import type { Synth } from './synth';

export const BPM = 122;
export const STEP_SECONDS = 60 / BPM / 4;

/** One chord per bar: bass root, then the three notes the other parts draw from. */
const CHORDS = [
  [33, 57, 60, 64], [29, 57, 60, 65], [36, 55, 60, 64], [31, 55, 59, 62], // Am F C G
  [33, 57, 60, 64], [29, 57, 60, 65], [38, 57, 62, 65], [28, 56, 59, 64], // Am F Dm E
] as const;

const ARP = [1, 2, 3, 2, 1, 3, 2, 3, 1, 2, 3, 2, 3, 2, 1, 2] as const;

/** Lead line, as step in the 8-bar loop: [note, length in steps]. */
const LEAD: Record<number, readonly [number, number]> = {
  0: [76, 6], 6: [74, 2], 8: [72, 8], 16: [72, 4], 20: [74, 4], 24: [69, 8],
  32: [72, 6], 38: [74, 2], 40: [76, 8], 48: [74, 8], 56: [71, 8],
  64: [81, 6], 70: [79, 2], 72: [76, 8], 80: [77, 6], 86: [76, 2], 88: [72, 8],
  96: [74, 6], 102: [76, 2], 104: [77, 8], 112: [76, 8], 120: [80, 8],
};

export interface MusicOut {
  dry: AudioNode;
  /** Feeds the echo. */
  wet: AudioNode;
}

/**
 * Plays one sixteenth note. Every ghost in the arena adds a part:
 * 0 is kick, bass and pad; 1 adds an arpeggio; 2 adds drums; 3 adds the lead.
 * Bosses play all of it, over a drone and a faster kick.
 */
export function playStep(
  synth: Synth, out: MusicOut, step: number, at: number, ghosts: number, boss = false,
): void {
  const inLoop = step % (CHORDS.length * 16);
  const inBar = inLoop % 16;
  const chord = CHORDS[Math.floor(inLoop / 16)]!;
  const S = STEP_SECONDS;

  if (inBar % 4 === 0) {
    synth.note(out.dry, { at, midi: 57, slideTo: 24, length: 0.2, gain: 0.5, wave: 'sine' });
  }
  if (boss) {
    if (inBar === 10 || inBar === 14) {
      synth.note(out.dry, { at, midi: 52, slideTo: 24, length: 0.14, gain: 0.35, wave: 'sine' });
    }
    if (inBar === 0) {
      for (const [midi, detune] of [[33, -12], [33, 12], [39, 0]] as const) {
        synth.note(out.dry, { at, midi, length: S * 15, gain: 0.07, bright: 900, attack: 0.3, detune });
      }
    }
  }
  if (inBar === 0) {
    for (const midi of chord.slice(1)) {
      for (const detune of [-8, 8]) {
        synth.note(out.wet, { at, midi, length: S * 16, gain: 0.022, bright: 1100, attack: 0.25, detune });
      }
    }
  }
  // The bass leaves room for the kick, and doubles its pace at three ghosts.
  if (inBar % 4 !== 0 && (inBar % 2 === 0 || ghosts >= 3)) {
    const midi = chord[0] + (inBar % 8 === 6 ? 12 : 0);
    synth.note(out.dry, { at, midi, length: S * 1.5, gain: 0.2, bright: 700 });
    synth.note(out.dry, { at, midi: midi + 12, length: S * 1.2, gain: 0.06, bright: 1200, wave: 'square' });
  }

  if (ghosts >= 1) {
    const midi = chord[ARP[inBar]! as 1 | 2 | 3] + (inBar % 8 >= 4 ? 12 : 0);
    synth.note(out.wet, { at, midi, length: S * 1.4, gain: 0.085, bright: 3000, wave: 'square' });
  }
  if (ghosts >= 2) {
    if (inBar % 8 === 4) {
      synth.hiss(out.wet, { at, length: 0.18, gain: 0.45, type: 'bandpass', freq: 1800 });
    }
    synth.hiss(out.dry, {
      at, length: inBar % 4 === 2 ? 0.09 : 0.03, gain: inBar % 4 === 2 ? 0.13 : 0.06,
      type: 'highpass', freq: 8000,
    });
  }
  if (ghosts >= 3) {
    const lead = LEAD[inLoop];
    if (lead) {
      for (const detune of [-6, 6]) {
        synth.note(out.wet, {
          at, midi: lead[0], length: S * lead[1], gain: 0.085, bright: 4200, attack: 0.02, detune,
        });
      }
    }
  }
}
