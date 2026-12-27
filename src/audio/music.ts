/**
 * One slow generative piece: soft electric piano chords, a walking bass and sparse melody notes.
 * Notes are scheduled a little ahead of time so that a busy frame cannot make it stumble.
 */
const BEAT = 60 / 76;
/** Chords as semitones above A2 (110 Hz). */
const CHORDS = [
  { root: 0, notes: [12, 15, 19, 22, 26] },
  { root: 5, notes: [17, 21, 24, 27] },
  { root: 10, notes: [14, 17, 22, 26] },
  { root: 3, notes: [15, 19, 22, 26] },
  { root: 8, notes: [15, 20, 24, 27] },
  { root: 2, notes: [14, 17, 20, 24] },
  { root: 7, notes: [17, 19, 23, 26] },
  { root: 0, notes: [12, 15, 19, 22] },
] as const;
const SCALE = [24, 26, 27, 29, 31, 34, 36] as const;

export class Music {
  private timer = 0;
  private next = 0;
  private beat = 0;
  private output: GainNode | null = null;
  private degree = 3;

  start(c: AudioContext): void {
    if (this.timer) return;
    this.output = new GainNode(c, { gain: 0.11 });
    this.output.connect(new BiquadFilterNode(c, { type: "lowpass", frequency: 2400 })).connect(c.destination);
    this.next = c.currentTime + 0.2;
    this.timer = window.setInterval(() => {
      while (this.next < c.currentTime + 0.6) {
        this.schedule(c, this.next, this.beat++);
        this.next += BEAT;
      }
      // After a pause of the tab, do not play everything that was missed.
      if (this.next < c.currentTime) this.next = c.currentTime + 0.1;
    }, 150);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = 0;
    this.output?.disconnect();
    this.output = null;
  }

  private schedule(c: AudioContext, t: number, beat: number): void {
    const chord = CHORDS[Math.floor(beat / 4) % CHORDS.length];
    const inBar = beat % 4;
    if (inBar === 0) for (const [i, n] of chord.notes.entries()) this.piano(c, n, t + i * 0.018, BEAT * 3.4, 0.3);
    if (inBar === 2 && Math.random() < 0.55)
      for (const n of chord.notes.slice(1)) this.piano(c, n, t + BEAT * 0.5, BEAT, 0.17);
    const walk = [0, 7, 12, 10][inBar] + chord.root;
    this.bass(c, walk > 12 ? walk - 12 : walk, t);
    if (Math.floor(beat / 16) % 2 === 1 && Math.random() < 0.6) {
      this.degree = Math.min(SCALE.length - 1, Math.max(0, this.degree + Math.floor(Math.random() * 5) - 2));
      this.piano(c, SCALE[this.degree], t + (Math.random() < 0.5 ? 0 : BEAT * 0.66), BEAT * 1.6, 0.34);
    }
  }

  /** Two-operator FM, close to an electric piano. */
  private piano(c: AudioContext, semitones: number, t: number, length: number, volume: number): void {
    const f = 110 * 2 ** (semitones / 12);
    const carrier = new OscillatorNode(c, { frequency: f });
    const modulator = new OscillatorNode(c, { frequency: f * 2 });
    const depth = new GainNode(c, { gain: f * 1.4 });
    depth.gain.setValueAtTime(f * 1.4, t);
    depth.gain.exponentialRampToValueAtTime(f * 0.08, t + length * 0.5);
    modulator.connect(depth).connect(carrier.frequency);
    this.voice(c, carrier, t, length, volume);
    modulator.start(t);
    modulator.stop(t + length);
  }

  private bass(c: AudioContext, semitones: number, t: number): void {
    this.voice(
      c,
      new OscillatorNode(c, { type: "triangle", frequency: 55 * 2 ** (semitones / 12) }),
      t,
      BEAT * 0.95,
      0.75,
    );
  }

  private voice(c: AudioContext, o: OscillatorNode, t: number, length: number, volume: number): void {
    if (!this.output) return;
    const g = new GainNode(c, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.output);
    o.start(t);
    o.stop(t + length + 0.02);
  }
}
