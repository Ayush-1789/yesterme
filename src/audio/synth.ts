/** Small synth voices. Works on live and offline contexts, so music can be rendered and measured. */
const hz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export interface Note {
  at: number;
  midi: number;
  length: number;
  gain: number;
  wave?: OscillatorType;
  /** Low-pass filter start, in Hz. It closes over the note. */
  bright?: number;
  /** Slide to this pitch over the note. */
  slideTo?: number;
  attack?: number;
  detune?: number;
}

export class Synth {
  private readonly noise: AudioBuffer;

  constructor(readonly ctx: BaseAudioContext) {
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  note(out: AudioNode, n: Note): void {
    const { ctx } = this;
    const end = n.at + n.length;
    const osc = ctx.createOscillator();
    osc.type = n.wave ?? 'sawtooth';
    osc.detune.value = n.detune ?? 0;
    osc.frequency.setValueAtTime(hz(n.midi), n.at);
    if (n.slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(hz(n.slideTo), end);

    let tail: AudioNode = osc;
    if (n.bright) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 2;
      filter.frequency.setValueAtTime(n.bright, n.at);
      filter.frequency.exponentialRampToValueAtTime(Math.max(80, n.bright * 0.2), end);
      tail = osc.connect(filter);
    }
    tail.connect(this.envelope(n.at, end, n.gain, n.attack ?? 0.004)).connect(out);
    osc.start(n.at);
    osc.stop(end + 0.02);
  }

  hiss(
    out: AudioNode,
    h: { at: number; length: number; gain: number; type: BiquadFilterType; freq: number; sweepTo?: number },
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = h.type;
    filter.frequency.setValueAtTime(h.freq, h.at);
    if (h.sweepTo) filter.frequency.exponentialRampToValueAtTime(h.sweepTo, h.at + h.length);
    src.connect(filter).connect(this.envelope(h.at, h.at + h.length, h.gain, 0.002)).connect(out);
    src.start(h.at, Math.random() * 0.5);
    src.stop(h.at + h.length + 0.02);
  }

  private envelope(at: number, end: number, gain: number, attack: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, Math.max(end, at + attack + 0.01));
    return g;
  }
}
