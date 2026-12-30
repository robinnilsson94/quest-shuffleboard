import type { Hit } from '../physics/world';

type Point = { readonly x: number; readonly y: number; readonly z: number };

const VOICES = 10;

/** Alla ljud är egen syntes: stålets egentoner, filtens duns och vaxkornens brus. */
export class GameAudio {
  private context: AudioContext | null = null;
  private clacks: AudioBuffer[] = [];
  private thuds: Record<'gutter' | 'wood' | 'floor', AudioBuffer> | null = null;
  private tap: AudioBuffer | null = null;
  private chime: Record<'good' | 'bad', AudioBuffer> | null = null;
  private readonly voices: { panner: PannerNode; gain: GainNode; until: number }[] = [];
  private hiss: { gain: GainNode; filter: BiquadFilterNode; panner: PannerNode } | null = null;

  /** Webbläsaren släpper bara igenom ljud som startas av ett klick. */
  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    const context = (this.context = new AudioContext());
    const rate = context.sampleRate;
    const make = (seconds: number, f: (t: number, i: number) => number): AudioBuffer => {
      const buffer = context.createBuffer(1, Math.ceil(seconds * rate), rate);
      const data = buffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < data.length; i++) {
        data[i] = f(i / rate, i);
        peak = Math.max(peak, Math.abs(data[i]!));
      }
      // Mjuk svans så att slutet inte knäpper.
      const tail = Math.min(data.length, 200);
      for (let i = 0; i < data.length; i++) data[i] = (data[i]! / (peak || 1)) * Math.min(1, (data.length - i) / tail);
      return buffer;
    };
    const noise = (): number => Math.random() * 2 - 1;
    // Två stålskålar med plastlock: täta toner som dör ut fort, plus själva kontaktklicket.
    const modes = [[1950, 0.5, 0.028], [2870, 0.9, 0.036], [4130, 1, 0.03], [5480, 0.75, 0.022], [7350, 0.6, 0.016], [9900, 0.35, 0.01]] as const;
    this.clacks = [0.96, 1, 1.05].map((pitch) => make(0.22, (t) => {
      let s = noise() * 0.9 * Math.exp(-t / 0.0012) + 0.5 * Math.sin(2 * Math.PI * 620 * t) * Math.exp(-t / 0.008);
      for (const [f, a, d] of modes) s += a * Math.sin(2 * Math.PI * f * pitch * t) * Math.exp(-t / d);
      return s;
    }));
    const thud = (f: number, decay: number, bright: number, steel: number): AudioBuffer => {
      let low = 0;
      return make(0.35, (t) => {
        low += bright * (noise() - low);
        return Math.sin(2 * Math.PI * f * t * (1 - 0.6 * t)) * Math.exp(-t / decay) + low * 1.6 * Math.exp(-t / (decay * 0.5))
          + steel * (Math.sin(2 * Math.PI * 2870 * t) + 0.6 * Math.sin(2 * Math.PI * 4130 * t)) * Math.exp(-t / 0.02);
      });
    };
    this.thuds = { gutter: thud(118, 0.05, 0.08, 0.05), wood: thud(210, 0.045, 0.25, 0.14), floor: thud(150, 0.06, 0.3, 0.3) };
    this.tap = make(0.08, (t) => noise() * Math.exp(-t / 0.003) * 0.6 + Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t / 0.012));
    const bells = (notes: readonly number[]): AudioBuffer => make(0.9, (t) => notes.reduce((sum, f, i) => {
      const u = t - i * 0.12;
      return u < 0 ? sum : sum + Math.sin(2 * Math.PI * f * u) * Math.exp(-u / 0.18) * Math.min(1, u / 0.004);
    }, 0));
    this.chime = { good: bells([523, 659, 784]), bad: bells([392, 330]) };

    for (let i = 0; i < VOICES; i++) {
      const panner = this.panner(context), gain = context.createGain();
      gain.connect(panner).connect(context.destination);
      this.voices.push({ panner, gain, until: 0 });
    }

    // Glidljudet: brus med korn av rullande silikonkulor.
    let slow = 0;
    const loop = context.createBuffer(1, rate * 2, rate);
    const data = loop.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      slow += 0.02 * (noise() - slow);
      const grain = Math.random() < 0.012 ? noise() * 1.4 : 0;
      data[i] = noise() * (0.3 + 1.4 * Math.abs(slow)) + grain;
    }
    const source = context.createBufferSource();
    source.buffer = loop;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.55;
    const gain = context.createGain();
    gain.gain.value = 0;
    const panner = this.panner(context);
    source.connect(filter).connect(gain).connect(panner).connect(context.destination);
    source.start();
    this.hiss = { gain, filter, panner };
  }

  private panner(context: AudioContext): PannerNode {
    return new PannerNode(context, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 0.8, rolloffFactor: 0.7 });
  }

  listen(position: Point, forward: Point, up: Point): void {
    const { context } = this;
    if (!context) return;
    const { listener } = context;
    if (!listener.positionX) return;
    listener.positionX.value = position.x; listener.positionY.value = position.y; listener.positionZ.value = position.z;
    listener.forwardX.value = forward.x; listener.forwardY.value = forward.y; listener.forwardZ.value = forward.z;
    listener.upX.value = up.x; listener.upY.value = up.y; listener.upZ.value = up.z;
  }

  private play(buffer: AudioBuffer | undefined | null, at: Point, volume: number, rate = 1): void {
    const { context } = this;
    if (!context || !buffer || volume < 0.004) return;
    const voice = this.voices.reduce((a, b) => (a.until <= b.until ? a : b));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    voice.gain.gain.value = Math.min(1, volume);
    voice.panner.positionX.value = at.x; voice.panner.positionY.value = at.y; voice.panner.positionZ.value = at.z;
    source.connect(voice.gain);
    source.start();
    source.addEventListener('ended', () => source.disconnect());
    voice.until = context.currentTime + buffer.duration;
  }

  /** `at` är i rummets koordinater. */
  hit(type: Hit['type'], speed: number, at: Point): void {
    const rate = 0.97 + Math.random() * 0.06;
    if (type === 'clack') this.play(this.clacks[Math.floor(Math.random() * 3)], at, 0.9 * Math.min(1, speed / 2.2) ** 0.8, rate);
    else this.play(this.thuds?.[type], at, 0.8 * Math.min(1, speed / 2), rate);
  }

  touch(at: Point): void {
    this.play(this.tap, at, 0.12);
  }

  result(good: boolean, at: Point): void {
    this.play(this.chime?.[good ? 'good' : 'bad'], at, 0.35);
  }

  /** Glidljudet följer den snabbaste pucken. */
  slide(speed: number, at: Point): void {
    const { context, hiss } = this;
    if (!context || !hiss) return;
    const now = context.currentTime;
    hiss.gain.gain.setTargetAtTime(0.16 * Math.min(1, speed / 2.5) ** 0.9, now, 0.02);
    hiss.filter.frequency.setTargetAtTime(700 + 900 * Math.min(3, speed), now, 0.03);
    hiss.panner.positionX.value = at.x; hiss.panner.positionY.value = at.y; hiss.panner.positionZ.value = at.z;
  }
}
