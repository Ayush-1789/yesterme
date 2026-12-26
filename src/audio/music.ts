import type { Synth } from './synth';

/** Rounds and menus, bosses, and playing with friends. */
export type SongId = 'main' | 'boss' | 'versus';

/** Seconds in a sixteenth note. */
const stepOf = (bpm: number): number => 60 / bpm / 4;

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
 */
function playMain(synth: Synth, out: MusicOut, step: number, at: number, ghosts: number): void {
  const inLoop = step % (CHORDS.length * 16);
  const inBar = inLoop % 16;
  const chord = CHORDS[Math.floor(inLoop / 16)]!;
  const S = SONGS.main.step;

  if (inBar % 4 === 0) {
    synth.note(out.dry, { at, midi: 57, slideTo: 24, length: 0.2, gain: 0.5, wave: 'sine' });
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

/** E Phrygian: the flat second and the tritone are what make it threatening. */
const DARK = [
  [28, 52, 55, 59], [28, 52, 55, 59], [29, 53, 57, 60], [28, 52, 55, 59], // Em Em F Em
  [28, 52, 55, 59], [34, 53, 58, 62], [33, 52, 57, 60], [35, 54, 57, 63], // Em Bb Am B7
] as const;
const DARK_LEAD: Record<number, readonly [number, number]> = {
  0: [76, 5], 6: [77, 2], 8: [76, 8], 22: [71, 2], 24: [70, 8], 32: [72, 5], 38: [74, 2], 40: [77, 8], 48: [76, 12],
  64: [79, 5], 70: [77, 2], 72: [76, 8], 80: [82, 6], 86: [81, 2], 88: [77, 8], 96: [76, 6], 102: [72, 2], 104: [69, 8], 112: [75, 8], 120: [78, 8],
};
/** A gallop: long, short, short. */
const GALLOP = [1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1] as const;

/** Bosses: a galloping bass under half-time drums and a drone that never lets go. */
function playBoss(synth: Synth, out: MusicOut, step: number, at: number): void {
  const inLoop = step % (DARK.length * 16);
  const inBar = inLoop % 16;
  const bar = Math.floor(inLoop / 16);
  const chord = DARK[bar]!;
  const S = SONGS.boss.step;
  if (inBar === 0 || inBar === 6 || inBar === 11 || (bar % 4 === 3 && inBar === 14)) {
    synth.note(out.dry, { at, midi: 59, slideTo: 22, length: 0.26, gain: 0.52, wave: 'sine' });
  }
  if (inBar === 8) {
    synth.hiss(out.wet, { at, length: 0.3, gain: 0.5, type: 'bandpass', freq: 1400, sweepTo: 700 });
    synth.note(out.dry, { at, midi: 57, slideTo: 43, length: 0.16, gain: 0.22, wave: 'triangle' });
  }
  // Drums tumble down into the next half of the loop.
  if (bar % 4 === 3 && inBar >= 12) {
    synth.note(out.wet, { at, midi: 60 - (inBar - 12) * 4, slideTo: 36 - (inBar - 12) * 2, length: 0.2, gain: 0.26, wave: 'sine' });
  }
  synth.hiss(out.dry, { at, length: inBar % 4 === 2 ? 0.07 : 0.025, gain: inBar % 4 === 2 ? 0.1 : 0.05, type: 'highpass', freq: 9000 });
  if (GALLOP[inBar]) {
    // The low E is out of reach for a phone, so the octave above carries it.
    synth.note(out.dry, { at, midi: chord[0], length: S * 1.1, gain: 0.17, bright: 600 });
    synth.note(out.dry, { at, midi: chord[0] + 12, length: S * 1.1, gain: 0.12, bright: inBar % 4 === 0 ? 2600 : 1300 });
  }
  if (inBar === 0) {
    for (const [midi, detune] of [[28, -12], [40, 12], [chord[1], -9], [chord[2], 9], [chord[3], -6]] as const) {
      synth.note(out.wet, { at, midi, length: S * 16, gain: 0.034, bright: 850, attack: 0.3, detune });
    }
  }
  const lead = DARK_LEAD[inLoop];
  if (lead) {
    for (const detune of [-10, 10]) synth.note(out.wet, { at, midi: lead[0] - 12, length: S * lead[1], gain: 0.07, bright: 3000, attack: 0.015, detune });
    synth.note(out.wet, { at, midi: lead[0], length: S * lead[1], gain: 0.05, wave: 'triangle' });
  }
}

const BRIGHT = [
  [28, 59, 64, 67], [36, 60, 64, 67], [31, 59, 62, 67], [38, 57, 62, 66], // Em C G D
  [28, 59, 64, 67], [36, 60, 64, 67], [33, 60, 64, 69], [35, 59, 63, 66], // Em C Am B
] as const;
const HOOK: Record<number, readonly [number, number]> = {
  0: [76, 3], 3: [79, 3], 6: [83, 4], 12: [81, 2], 14: [79, 2], 16: [79, 6], 22: [76, 2], 24: [72, 6],
  32: [74, 3], 35: [79, 3], 38: [83, 4], 44: [81, 2], 46: [79, 2], 48: [81, 6], 54: [78, 2], 56: [74, 6],
  64: [76, 3], 67: [79, 3], 70: [83, 4], 76: [84, 2], 78: [83, 2], 80: [79, 6], 86: [76, 2], 88: [79, 6],
  96: [81, 3], 99: [84, 3], 102: [88, 6], 112: [87, 6], 118: [83, 2], 120: [78, 6],
};

/** Playing with friends: a kick on every beat, a bass between them, and a hook that keeps climbing. */
function playVersus(synth: Synth, out: MusicOut, step: number, at: number): void {
  const inLoop = step % (BRIGHT.length * 16);
  const inBar = inLoop % 16;
  const chord = BRIGHT[Math.floor(inLoop / 16)]!;
  const S = SONGS.versus.step;
  if (inBar % 4 === 0) synth.note(out.dry, { at, midi: 58, slideTo: 25, length: 0.16, gain: 0.5, wave: 'sine' });
  if (inBar % 8 === 4) synth.hiss(out.wet, { at, length: 0.14, gain: 0.42, type: 'bandpass', freq: 2000 });
  if (inLoop >= 120 && inBar >= 8) synth.hiss(out.dry, { at, length: 0.07, gain: 0.12 + (inBar - 8) * 0.035, type: 'bandpass', freq: 1600 });
  const open = inBar % 4 === 2;
  synth.hiss(out.dry, { at, length: open ? 0.1 : 0.025, gain: open ? 0.15 : 0.06, type: 'highpass', freq: 8500 });
  if (inBar % 4 !== 0) {
    const midi = chord[0] + (inBar % 4 === 2 ? 12 : 0);
    synth.note(out.dry, { at, midi, length: S * 1.2, gain: 0.17, bright: 900 });
    synth.note(out.dry, { at, midi: midi + 12, length: S, gain: 0.07, bright: 1600, wave: 'square' });
  }
  if (inBar === 0 || inBar === 6 || inBar === 12) {
    for (const midi of chord.slice(1)) synth.note(out.wet, { at, midi, length: S * 2.5, gain: 0.04, bright: 2600, detune: midi % 2 ? 7 : -7 });
  }
  synth.note(out.wet, { at, midi: chord[1 + ((inBar * 2) % 3) as 1 | 2 | 3] + (inBar % 2 ? 24 : 12), length: S * 0.9, gain: 0.042, bright: 3600, wave: 'square' });
  const lead = HOOK[inLoop];
  if (lead) for (const detune of [-7, 7]) synth.note(out.wet, { at, midi: lead[0], length: S * lead[1], gain: 0.075, bright: 4600, attack: 0.01, detune });
}

export interface Song {
  /** Seconds in a sixteenth note. */
  step: number;
  /** Plays one of them. Only the main song minds how many ghosts there are. */
  play: (synth: Synth, out: MusicOut, step: number, at: number, ghosts: number) => void;
}

export const SONGS: Readonly<Record<SongId, Song>> = {
  main: { step: stepOf(122), play: playMain },
  boss: { step: stepOf(136), play: playBoss },
  versus: { step: stepOf(150), play: playVersus },
};
