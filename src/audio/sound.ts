/** Sound effects made from oscillators and noise. No samples, so nothing has to be loaded. */
export type SoundName =
  | "click"
  | "build"
  | "zone"
  | "dig"
  | "zap"
  | "water"
  | "crash"
  | "error"
  | "cash"
  | "alarm"
  | "fanfare"
  | "land"
  | "trees";

export class Sound {
  enabled = true;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastAt = new Map<SoundName, number>();

  /** Browsers only allow audio after a user action, so this runs on the first click or key. */
  unlock(): AudioContext {
    if (!this.context) {
      const c = new AudioContext();
      this.context = c;
      this.master = new GainNode(c, { gain: 0.32 });
      this.master.connect(new DynamicsCompressorNode(c)).connect(c.destination);
      this.noise = new AudioBuffer({ length: c.sampleRate, sampleRate: c.sampleRate });
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.context.state === "suspended") void this.context.resume();
    return this.context;
  }

  play(name: SoundName): void {
    const c = this.context;
    if (!this.enabled || !c || c.state !== "running") return;
    if (c.currentTime - (this.lastAt.get(name) ?? -1) < 0.06) return;
    this.lastAt.set(name, c.currentTime);
    switch (name) {
      case "click":
        this.tone(900, 0.04, "sine", 0.12);
        break;
      case "build":
        this.hiss(0.07, 1400, 0.4);
        this.tone(170, 0.12, "triangle", 0.5, 90);
        break;
      case "zone":
        this.tone(523, 0.12, "sine", 0.25);
        this.tone(784, 0.16, "sine", 0.22, 784, 0.07);
        break;
      case "dig":
        this.hiss(0.22, 420, 0.7);
        this.tone(95, 0.2, "square", 0.12, 55);
        break;
      case "zap":
        for (let i = 0; i < 4; i++) this.tone(1200 + Math.random() * 1600, 0.035, "sawtooth", 0.12, 400, i * 0.035);
        break;
      case "water":
        for (let i = 0; i < 3; i++) this.tone(420 + i * 130, 0.09, "sine", 0.25, 900 + i * 100, i * 0.07);
        break;
      case "land":
        this.hiss(0.28, 260, 0.9);
        break;
      case "trees":
        this.hiss(0.16, 3200, 0.22);
        break;
      case "crash":
        this.hiss(0.9, 320, 1.4);
        this.tone(70, 0.7, "sawtooth", 0.5, 30);
        break;
      case "error":
        this.tone(196, 0.12, "square", 0.12);
        this.tone(147, 0.18, "square", 0.12, 147, 0.11);
        break;
      case "cash":
        this.tone(1320, 0.09, "sine", 0.22);
        this.tone(1760, 0.22, "sine", 0.22, 1760, 0.08);
        break;
      case "alarm":
        for (let i = 0; i < 3; i++) {
          this.tone(622, 0.26, "triangle", 0.4, 622, i * 0.56);
          this.tone(466, 0.26, "triangle", 0.4, 466, i * 0.56 + 0.28);
        }
        break;
      case "fanfare":
        [523, 659, 784, 1047].forEach((f, i) => {
          this.tone(f, i === 3 ? 0.5 : 0.14, "triangle", 0.35, f, i * 0.12);
        });
        break;
    }
  }

  private tone(from: number, length: number, type: OscillatorType, volume: number, to = from, delay = 0): void {
    const c = this.context!;
    const t = c.currentTime + delay;
    const o = new OscillatorNode(c, { type, frequency: from });
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = new GainNode(c, { gain: 0 });
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  private hiss(length: number, frequency: number, volume: number): void {
    const c = this.context!;
    const t = c.currentTime;
    const n = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true });
    const f = new BiquadFilterNode(c, { type: "bandpass", frequency, Q: 0.8 });
    const g = new GainNode(c, { gain: volume });
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    n.connect(f).connect(g).connect(this.master!);
    n.start(t, Math.random() * 0.5);
    n.stop(t + length);
  }
}
