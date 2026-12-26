import { TICK_RATE } from '../config/balance';
import type { WeaponId } from '../config/weapons';
import type { Game, GameEvent } from '../sim/game';
import { loadSettings, saveSettings } from '../ui/storage';
import { SONGS, type MusicOut, type SongId } from './music';
import { Synth } from './synth';

const LOOKAHEAD = 0.15;
const MUSIC_LEVEL = 0.95;
const PENTATONIC = [0, 3, 5, 7, 10];
/** Smashing cores climbs this scale, so you hear yourself approach the quota. */
const climb = (n: number): number => 69 + PENTATONIC[n % 5]! + 12 * Math.min(2, Math.floor(n / 5));

export interface MixOut {
  music: GainNode;
  sfx: GainNode;
  master: GainNode;
  tone: BiquadFilterNode;
  musicOut: MusicOut;
  /** Seconds until the echo comes back: three sixteenths of the song. */
  echo: AudioParam;
}

/** Shared by the live game and by offline measuring. */
export function createMix(ctx: BaseAudioContext): MixOut {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  const master = ctx.createGain();
  // Volume comes after the limiter, so turning it down never changes the balance.
  limiter.connect(master).connect(ctx.destination);

  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 18000;
  const music = ctx.createGain();
  music.gain.value = MUSIC_LEVEL;
  music.connect(tone).connect(limiter);
  const sfx = ctx.createGain();
  sfx.gain.value = 2.4;
  sfx.connect(limiter);

  const wet = ctx.createGain();
  const delay = ctx.createDelay(1);
  delay.delayTime.value = SONGS.main.step * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.35;
  wet.connect(music);
  wet.connect(delay).connect(feedback).connect(delay);
  feedback.connect(music);
  return { music, sfx, master, tone, musicOut: { dry: music, wet }, echo: delay.delayTime };
}

export class Audio {
  private ctx: AudioContext | null = null;
  private synth!: Synth;
  private mix!: MixOut;
  private step = 0;
  private nextStepAt = 0;
  private ghosts = 0;
  private song: SongId = 'main';
  private lastBeep = 0;
  private lastPlayed = new Map<string, number>();
  private settings = loadSettings();

  get volume(): number {
    return this.settings.volume;
  }
  get muted(): boolean {
    return this.settings.muted;
  }
  get music(): boolean {
    return this.settings.music;
  }

  /** Browsers only allow sound after a click or key press, so call this from one. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return; // no audio device: the game plays on in silence
    }
    this.synth = new Synth(this.ctx);
    this.mix = createMix(this.ctx);
    this.mix.echo.value = SONGS[this.song].step * 3;
    this.applyVolume();
    this.nextStepAt = this.ctx.currentTime + 0.05;
    setInterval(() => this.schedule(), 30);
    document.addEventListener('visibilitychange', () => {
      void (document.hidden ? this.ctx!.suspend() : this.ctx!.resume());
    });
  }

  setVolume(volume: number): void {
    this.settings = { ...this.settings, volume, muted: false };
    this.applyVolume();
    saveSettings(this.settings);
  }

  toggleMute(): void {
    this.settings = { ...this.settings, muted: !this.settings.muted };
    this.applyVolume();
    saveSettings(this.settings);
  }

  toggleMusic(): void {
    this.settings = { ...this.settings, music: !this.settings.music };
    this.applyVolume();
    saveSettings(this.settings);
  }

  startRound(ghosts: number, song: SongId = 'main'): void {
    this.ghosts = ghosts;
    this.lastBeep = 0;
    this.play(song);
  }

  /** From its start, unless it is on already. */
  play(song: SongId): void {
    if (this.song === song) return;
    this.song = song;
    this.step = 0;
    if (this.ctx) this.mix.echo.setValueAtTime(SONGS[song].step * 3, this.ctx.currentTime);
  }

  /** Muffles the music in menus and during bullet time. */
  setMood(mood: 'play' | 'menu' | 'slow'): void {
    if (!this.ctx) return;
    const freq = { play: 18000, menu: 650, slow: 900 }[mood];
    this.mix.tone.frequency.setTargetAtTime(freq, this.ctx.currentTime, mood === 'slow' ? 0.04 : 0.12);
  }

  /** Beeps through the last seconds of a round. */
  tick(game: Game): void {
    const left = Math.ceil((game.roundTicks - game.tick) / TICK_RATE);
    if (left > 5 || left < 1 || left === this.lastBeep) return;
    this.lastBeep = left;
    const urgent = game.boss ? !game.boss.defeated : !game.laws.reversed && game.progress < game.quota;
    this.blip(urgent ? 84 : 72, 0.07, urgent ? 0.08 : 0.04, 'square');
  }

  onEvents(game: Pick<Game, 'progress'> & { weapon?: WeaponId }, events: readonly GameEvent[]): void {
    if (!this.ctx) return;
    const { synth } = this;
    const out = this.mix.sfx;
    const at = this.ctx.currentTime;
    for (const e of events) {
      if (!this.allow(e.type === 'shot' && e.hostile ? 'ghostShot' : e.type, at)) continue;
      switch (e.type) {
        case 'shot':
          if (e.hostile) this.ghostShot(e.weapon, at);
          else this.ownShot(e.weapon, at);
          break;
        case 'dash':
          synth.hiss(out, { at, length: 0.22, gain: 0.7, type: 'bandpass', freq: 500, sweepTo: 3500 });
          break;
        case 'bounce':
          this.blip(91, 0.05, 0.1, 'triangle');
          break;
        case 'arrived':
          synth.note(out, { at, midi: 45, slideTo: 57, length: 0.2, gain: 0.14, wave: 'triangle' });
          break;
        case 'grabbed':
        case 'stolen':
          synth.note(out, { at, midi: 76, slideTo: 60, length: 0.18, gain: 0.14, wave: 'square', bright: 2500 });
          break;
        case 'coreLost':
        case 'coreTaken':
          synth.note(out, { at, midi: 64, slideTo: 48, length: 0.16, gain: 0.12, wave: 'triangle' });
          break;
        case 'stunned':
          synth.note(out, { at, midi: 40, slideTo: 70, length: 0.3, gain: 0.2, wave: 'triangle' });
          break;
        case 'caught':
          this.blip(88, 0.06, 0.14, 'triangle');
          break;
        case 'reach':
          synth.hiss(out, { at, length: 0.14, gain: 0.35, type: 'bandpass', freq: 900, sweepTo: 2400 });
          break;
        case 'caughtBullet':
          synth.note(out, { at, midi: 60, slideTo: 84, length: 0.12, gain: 0.22, wave: 'triangle' });
          break;
        case 'thrown':
          synth.note(out, { at, midi: 79, slideTo: 43, length: 0.22, gain: 0.24, bright: 4000 });
          synth.hiss(out, { at, length: 0.2, gain: 0.4, type: 'bandpass', freq: 3000, sweepTo: 700 });
          break;
        case 'turned':
          [64, 71, 76, 83].forEach((m, i) => this.blip(m, 0.26, 0.13, 'triangle', i * 0.07));
          break;
        case 'surprise':
          [69, 63, 69, 63].forEach((m, i) => this.blip(m, 0.12, 0.11, 'square', i * 0.1));
          break;
        case 'bounty':
          [76, 81, 88].forEach((m, i) => this.blip(m, 0.22, 0.13, 'triangle', i * 0.06));
          break;
        case 'flip':
          synth.note(out, { at, midi: 40, slideTo: 64, length: 0.5, gain: 0.2, wave: 'sine' });
          break;
        case 'lightning':
          synth.hiss(out, { at, length: 0.12, gain: 0.35, type: 'bandpass', freq: 5000, sweepTo: 1500 });
          synth.hiss(out, { at: at + 0.12, length: 1, gain: 0.4, type: 'lowpass', freq: 420, sweepTo: 60 });
          break;
        case 'coreBurst':
          synth.note(out, { at, midi: 72, slideTo: 40, length: 0.2, gain: 0.18, wave: 'triangle' });
          break;
        case 'mineDropped':
          this.blip(48, 0.1, 0.12, 'triangle');
          break;
        case 'beam':
          if (e.charged) {
            // Two saws a little apart, so that it buzzes, over a thump.
            const gain = e.hostile ? 0.07 : 0.13;
            for (const detune of [-18, 18]) synth.note(out, { at, midi: 91, slideTo: 50, length: 0.24, gain, bright: 6500, detune });
            synth.hiss(out, { at, length: 0.16, gain: gain * 1.8, type: 'bandpass', freq: 6000, sweepTo: 1300 });
            if (!e.hostile) synth.note(out, { at, midi: 50, slideTo: 26, length: 0.2, gain: 0.3, wave: 'sine' });
            break;
          }
          synth.note(out, { at, midi: 93, slideTo: 40, length: 0.3, gain: 0.2, bright: 6000 });
          synth.hiss(out, { at, length: 0.25, gain: 0.35, type: 'bandpass', freq: 6000, sweepTo: 800 });
          break;
        case 'swap':
          synth.note(out, { at, midi: 52, slideTo: 88, length: 0.18, gain: 0.2, wave: 'sine' });
          break;
        case 'shieldBack':
          synth.note(out, { at, midi: 74, slideTo: 86, length: 0.2, gain: 0.1, wave: 'triangle' });
          break;
        case 'charging':
        case 'mineTriggered':
          this.blip(88, 0.05, 0.12, 'square');
          this.blip(88, 0.05, 0.12, 'square', 0.1);
          break;
        case 'explosion':
          synth.hiss(out, { at, length: 0.4, gain: 0.45, type: 'lowpass', freq: 1800, sweepTo: 90 });
          synth.note(out, { at, midi: 45, slideTo: 21, length: 0.35, gain: 0.35, wave: 'sine' });
          break;
        case 'coreHit':
          this.blip(81, 0.06, 0.1, 'triangle');
          this.impact(game.weapon, at, 0.6);
          break;
        case 'coreSmashed': {
          const midi = climb(game.progress);
          this.blip(midi, 0.16, 0.2, 'triangle');
          this.blip(midi + 12, 0.22, 0.09, 'sine', 0.04);
          break;
        }
        case 'ghostHit':
          this.impact(game.weapon, at, 1);
          break;
        case 'ghostKilled':
          synth.note(out, { at, midi: 81, slideTo: 33, length: 0.5, gain: 0.2, bright: 5000 });
          synth.hiss(out, { at, length: 0.3, gain: 0.25, type: 'lowpass', freq: 4000, sweepTo: 200 });
          break;
        case 'playerHit':
          synth.note(out, { at, midi: 52, slideTo: 28, length: 0.4, gain: 0.4, bright: 1800 });
          synth.hiss(out, { at, length: 0.2, gain: 0.35, type: 'lowpass', freq: 2500 });
          break;
        case 'nearMiss':
          synth.hiss(out, { at, length: 0.12, gain: 0.6, type: 'bandpass', freq: 5000, sweepTo: 2200 });
          break;
        case 'blocked':
          this.blip(98, 0.03, 0.05, 'triangle');
          break;
        case 'shieldWorn':
          // Sounds more brittle the less of it is left.
          this.blip(100 - Math.round(e.left * 20), 0.07, 0.13, 'square');
          break;
        case 'dropped':
          [81, 86, 81].forEach((m, i) => this.blip(m, 0.12, 0.1, 'sine', i * 0.09));
          break;
        case 'powerUp':
          [57, 64, 69, 76, 81].forEach((m, i) => this.blip(m, 0.3, 0.12, 'sawtooth', i * 0.05));
          synth.hiss(out, { at, length: 0.5, gain: 0.35, type: 'bandpass', freq: 600, sweepTo: 6000 });
          break;
        case 'powerOver':
          synth.note(out, { at, midi: 76, slideTo: 45, length: 0.35, gain: 0.14, wave: 'triangle' });
          break;
        case 'shieldBroken':
          synth.note(out, { at, midi: 93, slideTo: 74, length: 0.25, gain: 0.16, wave: 'triangle' });
          synth.hiss(out, { at, length: 0.15, gain: 0.35, type: 'highpass', freq: 4000 });
          break;
        case 'ultimateReady':
          [76, 83, 88].forEach((m, i) => this.blip(m, 0.18, 0.12, 'triangle', i * 0.06));
          break;
        case 'ultimateOver':
          synth.note(out, { at, midi: 81, slideTo: 57, length: 0.2, gain: 0.14, wave: 'triangle' });
          break;
        case 'streak':
          // Higher with each step, like cores on the way to a quota.
          [0, 7].forEach((up, i) => this.blip(74 + Math.round(e.bonus * 10) + up, 0.14, 0.13, 'triangle', i * 0.05));
          break;
        case 'pressure':
          [52, 53].forEach((m, i) => this.blip(m, 0.22, 0.12, 'sawtooth', i * 0.16));
          break;
        case 'ultimate':
          if (e.kind === 'stop') {
            synth.note(out, { at, midi: 81, slideTo: 21, length: 0.7, gain: 0.26, wave: 'sine' });
            break;
          }
          if (e.kind !== 'nova') {
            [64, 71, 76].forEach((m, i) => this.blip(m, 0.24, 0.13, 'triangle', i * 0.07));
            break;
          }
          synth.note(out, { at, midi: 33, slideTo: 69, length: 0.25, gain: 0.2, bright: 3000 });
          synth.note(out, { at, midi: 57, slideTo: 21, length: 0.8, gain: 0.28, wave: 'sine' });
          synth.hiss(out, { at, length: 0.7, gain: 0.3, type: 'lowpass', freq: 6000, sweepTo: 120 });
          break;
        case 'bossMove':
          if (e.move === 'turns' || e.move === 'rings') break;
          [64, 70].forEach((m, i) => this.blip(m, 0.16, 0.09, 'sawtooth', i * 0.13));
          break;
        case 'bossRam':
          synth.hiss(out, { at, length: 0.5, gain: 0.5, type: 'bandpass', freq: 300, sweepTo: 2600 });
          synth.note(out, { at, midi: 33, slideTo: 52, length: 0.45, gain: 0.18, bright: 1500 });
          break;
        case 'bossStunned':
          synth.note(out, { at, midi: 50, slideTo: 21, length: 0.45, gain: 0.32, wave: 'sine' });
          synth.hiss(out, { at, length: 0.35, gain: 0.35, type: 'lowpass', freq: 3000, sweepTo: 150 });
          break;
        case 'shadowRises':
          [57, 60, 63, 69].forEach((m, i) => this.blip(m, 1.1, 0.08, 'triangle', i * 0.18));
          synth.note(out, { at, midi: 21, slideTo: 45, length: 1.2, gain: 0.2, bright: 900 });
          break;
        case 'bossPiece':
          synth.note(out, { at, midi: 69, slideTo: 28, length: 0.45, gain: 0.26, bright: 4000 });
          synth.hiss(out, { at, length: 0.35, gain: 0.35, type: 'lowpass', freq: 5000, sweepTo: 150 });
          break;
        case 'strike':
          // A bell, with the overtones of one.
          [57, 69, 72, 76, 81].forEach((m, i) => this.blip(m, 1.2 - i * 0.18, 0.13 - i * 0.02, 'sine'));
          break;
        case 'bossExposed':
          [45, 51, 57].forEach((m, i) => this.blip(m, 0.5, 0.12, 'sawtooth', i * 0.05));
          break;
        case 'bossKilled':
          synth.note(out, { at, midi: 69, slideTo: 16, length: 1.7, gain: 0.3, bright: 5000 });
          synth.note(out, { at, midi: 45, slideTo: 14, length: 1.5, gain: 0.4, wave: 'sine' });
          synth.hiss(out, { at, length: 1.5, gain: 0.34, type: 'lowpass', freq: 7000, sweepTo: 70 });
          // One for each blast, and the biggest at the end.
          [0.16, 0.32, 0.5, 0.72, 0.95].forEach((late, i) => {
            const last = i === 4;
            synth.hiss(out, { at: at + late, length: last ? 0.9 : 0.3, gain: last ? 0.5 : 0.28, type: 'lowpass', freq: 2600, sweepTo: 80 });
            synth.note(out, { at: at + late, midi: 50 - i * 2, slideTo: 20, length: last ? 0.8 : 0.28, gain: last ? 0.42 : 0.24, wave: 'sine' });
          });
          [69, 73, 76, 81, 85, 88].forEach((m, i) => this.blip(m, 0.6, 0.1, 'triangle', 1.15 + i * 0.09));
          break;
        case 'bulletTime':
          synth.note(out, { at, midi: 69, slideTo: 45, length: 0.45, gain: 0.18, wave: 'sine' });
          break;
        case 'quotaMet':
          [69, 72, 76, 81].forEach((m, i) => this.blip(m, 0.2, 0.09, 'square', i * 0.07));
          break;
        case 'quotaMissed':
          [64, 60, 57].forEach((m, i) => this.blip(m, 0.28, 0.1, 'square', i * 0.14));
          break;
      }
    }
  }

  /** Each weapon has a voice of its own. The pitch wanders a little, so that it never becomes a drone. */
  private ownShot(weapon: WeaponId = 'blaster', at: number): void {
    const { synth } = this;
    const out = this.mix.sfx;
    const off = Math.random() * 1.6 - 0.8;
    if (weapon === 'shotgun') {
      // A boom, and the pump after it.
      synth.hiss(out, { at, length: 0.28, gain: 0.6, type: 'lowpass', freq: 4200, sweepTo: 160 });
      synth.note(out, { at, midi: 50 + off, slideTo: 24, length: 0.22, gain: 0.32, wave: 'square', bright: 1800 });
      for (const late of [0.2, 0.27]) synth.hiss(out, { at: at + late, length: 0.035, gain: 0.16, type: 'bandpass', freq: 2600 });
    } else if (weapon === 'blade') {
      synth.hiss(out, { at, length: 0.3, gain: 0.5, type: 'bandpass', freq: 1200, sweepTo: 5000 });
      synth.note(out, { at, midi: 88 + off, slideTo: 95 + off, length: 0.28, gain: 0.05, wave: 'triangle' });
    } else {
      synth.note(out, { at, midi: 86 + off, slideTo: 57, length: 0.09, gain: 0.13, wave: 'square', bright: 5200 });
      synth.hiss(out, { at, length: 0.025, gain: 0.12, type: 'highpass', freq: 5000 });
    }
  }

  private ghostShot(weapon: WeaponId = 'blaster', at: number): void {
    const { synth } = this;
    const out = this.mix.sfx;
    if (weapon === 'shotgun') synth.hiss(out, { at, length: 0.12, gain: 0.16, type: 'lowpass', freq: 1500, sweepTo: 200 });
    else if (weapon === 'blade') synth.hiss(out, { at, length: 0.18, gain: 0.14, type: 'bandpass', freq: 900, sweepTo: 2200 });
    else synth.note(out, { at, midi: 62, slideTo: 45, length: 0.07, gain: 0.08, wave: 'triangle' });
  }

  /** What you shot at takes the hit. loud: 1 for an enemy, less for a core. */
  private impact(weapon: WeaponId = 'blaster', at: number, loud: number): void {
    const { synth } = this;
    const out = this.mix.sfx;
    if (weapon === 'shotgun') {
      synth.note(out, { at, midi: 47, slideTo: 31, length: 0.12, gain: 0.34 * loud, wave: 'triangle' });
      synth.hiss(out, { at, length: 0.08, gain: 0.3 * loud, type: 'lowpass', freq: 2400, sweepTo: 400 });
    } else if (weapon === 'beam') {
      synth.hiss(out, { at, length: 0.16, gain: 0.3 * loud, type: 'bandpass', freq: 3800, sweepTo: 7000 });
      synth.note(out, { at, midi: 69, slideTo: 62, length: 0.12, gain: 0.16 * loud, bright: 4500 });
    } else if (weapon === 'blade') {
      // Metal: overtones that do not belong together.
      for (const [midi, gain] of [[84, 0.12], [90.6, 0.09], [95.3, 0.06]] as const) synth.note(out, { at, midi, length: 0.2, gain: gain * loud, wave: 'triangle' });
      synth.hiss(out, { at, length: 0.05, gain: 0.3 * loud, type: 'highpass', freq: 4500 });
    } else synth.note(out, { at, midi: 57, slideTo: 50, length: 0.1, gain: 0.3 * loud, bright: 3500 });
  }

  countdownBeep(): void {
    this.blip(69, 0.08, 0.07, 'square');
  }

  menu(sound: 'pick' | 'bank' | 'fall'): void {
    const notes = { pick: [69, 76], bank: [69, 73, 76, 81, 85, 88], fall: [57, 53, 50, 45] }[sound];
    const gap = { pick: 0.06, bank: 0.08, fall: 0.17 }[sound];
    notes.forEach((m, i) => this.blip(m, 0.3, 0.12, 'triangle', i * gap));
  }

  private blip(midi: number, length: number, gain: number, wave: OscillatorType, delay = 0): void {
    if (!this.ctx) return;
    this.synth.note(this.mix.sfx, { at: this.ctx.currentTime + delay, midi, length, gain, wave });
  }

  /** Stops the same sound from stacking up within a few milliseconds. */
  private allow(key: string, now: number): boolean {
    const gap = key === 'ghostShot' ? 0.05 : 0.025;
    if (now - (this.lastPlayed.get(key) ?? -1) < gap) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private applyVolume(): void {
    if (!this.ctx) return;
    // Squared, because loudness is not heard linearly.
    const v = this.settings.muted ? 0 : this.settings.volume ** 2;
    this.mix.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
    const music = this.settings.music ? MUSIC_LEVEL : 0;
    this.mix.music.gain.setTargetAtTime(music, this.ctx.currentTime, 0.05);
  }

  private schedule(): void {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') return;
    // After a stall, carry on from now rather than playing every missed note at once.
    if (this.nextStepAt < ctx.currentTime) this.nextStepAt = ctx.currentTime + 0.03;
    while (this.nextStepAt < ctx.currentTime + LOOKAHEAD) {
      const song = SONGS[this.song];
      song.play(this.synth, this.mix.musicOut, this.step, this.nextStepAt, this.ghosts);
      this.step++;
      this.nextStepAt += song.step;
    }
  }
}
