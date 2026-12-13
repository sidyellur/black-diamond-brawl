import { seededRandom, type Voice } from './voice';

export type ContactSound = 'takeoff' | 'landing' | 'check' | 'slam' | 'brush';

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/**
 * A board crosses small ripples of compressed snow, with individual hard
 * grains breaking loose along its edge. Bake the pressure changes once and
 * play them back by distance travelled. No sources are spawned per grain.
 */
function snowStrip(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const strip = ctx.createBuffer(1, Math.floor(3.7 * rate), rate);
  const data = strip.getChannelData(0);
  const rand = seededRandom(8796);
  const decay = Math.exp(-1 / (0.0018 * rate));
  let grain = 0;
  for (let start = 0; start < data.length; ) {
    const span = Math.round((0.018 + rand() * 0.08) * rate);
    const width = Math.round(span * (0.38 + rand() * 0.62));
    const pressure = 0.18 + 0.54 * rand();
    for (let n = 0; n < span && start + n < data.length; n++) {
      // A ragged wash of powder underneath the much sharper ice crystals.
      const t = Math.min(n / width, 1);
      const wash = pressure * 4 * t * (1 - t);
      if (rand() < (90 + 270 * wash) / rate) grain = 0.3 + 0.66 * rand();
      data[start + n] = (2 * rand() - 1) * (0.18 + wash + grain);
      grain *= decay;
    }
    start += span;
  }
  return strip;
}

/**
 * Wind still comes from RideLayers. Summit replaces the flat board hiss
 * with the same granules sounding through the board and the engaged edge.
 * Both share a speed clock, so slowing down also spaces out the chatter.
 */
export class SnowLayers {
  private readonly strip: AudioBufferSourceNode;
  private readonly pan?: StereoPannerNode;
  private readonly base: BiquadFilterNode;
  private readonly baseGain: GainNode;
  private readonly edge: BiquadFilterNode;
  private readonly edgeGain: GainNode;

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.strip = ctx.createBufferSource();
    this.strip.buffer = snowStrip(ctx);
    this.strip.loop = true;
    this.base = ctx.createBiquadFilter();
    this.base.type = 'lowpass';
    this.base.Q.value = 0.9;
    this.baseGain = ctx.createGain();
    this.baseGain.gain.value = 0;
    this.strip.connect(this.base);
    this.base.connect(this.baseGain);
    this.baseGain.connect(out);
    this.edge = ctx.createBiquadFilter();
    this.edge.type = 'bandpass';
    this.edge.Q.value = 0.8;
    this.edgeGain = ctx.createGain();
    this.edgeGain.gain.value = 0;
    this.pan = ctx.createStereoPanner?.();
    this.strip.connect(this.edge);
    this.edge.connect(this.edgeGain);
    this.edgeGain.connect(this.pan ?? out);
    this.pan?.connect(out);
    this.strip.start();
  }

  set(speed01: number, edge: number, braking: boolean, powder: boolean, now: number, skid = 0): void {
    const speed = Math.max(0, Math.min(1.35, speed01));
    // A skidding board chatters across the fall line even as the rider slows
    // and releases the edge. Bring back carving smoothly as the skid clears.
    const slide = clamp(Math.abs(skid));
    const angle = Math.max(-1, Math.min(1, edge * (1 - slide) + skid));
    const pressure = Math.max(braking ? 1.22 : angle * angle, slide * 1.2);
    const rate = 0.33 + speed * 0.67 + 0.19 * slide;
    const body = speed * (0.65 + pressure * 0.64 + slide * 0.52) * (powder ? 1.24 : 1);
    const bite = (0.09 + 1.24 * pressure) * speed * (powder ? 0.24 : 1);
    this.strip.playbackRate.setTargetAtTime(rate, now, 0.036);
    this.pan?.pan.setTargetAtTime(0.74 * angle, now, 0.024);
    this.base.frequency.setTargetAtTime((460 + speed * 690) * (powder ? 0.59 : 1), now, 0.05);
    const edgeHz = 1450 + 1170 * speed + pressure * (1390 - 760 * slide);
    this.edge.frequency.setTargetAtTime(edgeHz * (powder ? 0.45 : 1), now, 0.03);
    // Unload promptly at a lip. Carving and braking build pressure more slowly.
    this.baseGain.gain.setTargetAtTime(body, now, speed ? 0.055 : 0.012);
    this.edgeGain.gain.setTargetAtTime(bite, now, speed ? 0.031 : 0.009);
  }

  get level(): number {
    return this.baseGain.gain.value + this.edgeGain.gain.value;
  }

  silence(now: number): void {
    for (const { gain } of [this.baseGain, this.edgeGain]) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(0, now);
    }
  }

  dispose(): void {
    this.strip.stop();
    for (const node of [this.strip, this.base, this.baseGain, this.edge, this.edgeGain, this.pan])
      node?.disconnect();
  }
}

/** Short, separately spatialized events. The mids carry the impact on phone speakers. */
export function contactSound(v: Voice, kind: ContactSound, power: number, knockdown = false): void {
  const p = clamp(power);
  v.level = 0.28 + 0.72 * p;
  switch (kind) {
    case 'takeoff':
      // The last scrape at the lip followed by the camber springing back.
      v.hit('bandpass', 970, 0, 0.25, 0.58, { attack: 0.026, f1: 5200, q: 0.63 });
      v.tone('triangle', 225, 360, 0.029, 0.085, 0.25, { lowpass: 960 });
      v.hit('highpass', 3600, 0.033, 0.054, 0.2);
      break;
    case 'landing': {
      // Rear binding, front binding, then snow shearing under the full board.
      const gap = 0.028 - p * 0.015;
      v.hit('lowpass', 2400, 0, 0.185, 0.8, { f1: 470 });
      v.tone('sine', 144 - 33 * p, 49, 0.003, 0.17 + p * 0.11, 0.48);
      v.tone('triangle', 390, 177, gap, 0.13, 0.31, { lowpass: 1300 });
      v.hit('bandpass', 2370 + 1350 * p, gap, 0.28 + 0.21 * p, 0.53, { attack: 0.013, f1: 680, q: 0.62 });
      for (let i = 0; i < 4; i++) {
        v.hit('highpass', 5200, gap + i * 0.019 + v.rand() * 0.01, 0.039, 0.18 * (1 - i * 0.18));
      }
      break;
    }
    case 'brush':
      // Coats passing close by and a brief scrape as the boards separate.
      v.level = 0.1 + 0.7 * p;
      v.hit('bandpass', 1780, 0, 0.21, 0.44, { attack: 0.014, f1: 2900, q: 0.55 });
      v.hit('lowpass', 2100, 0.032, 0.15, 0.57, { attack: 0.008, f1: 810 });
      break;
    case 'check': {
      // A glancing contact is mostly fabric. More weight compresses the
      // jackets together and drives the broad side of the board into snow.
      v.level = 0.08 + 0.92 * p;
      const delay = 0.021 - 0.013 * p + 0.004 * v.rand();
      v.hit('bandpass', 2480, 0, 0.17, 0.48, { attack: 0.006, f1: 1210, q: 0.53 });
      v.hit('lowpass', 1140, delay, 0.23, 0.66 + 0.64 * p, { attack: 0.004, f1: 340 });
      v.hit('bandpass', 255, delay, 0.2 + p * 0.14, 1.6 * p, { attack: 0.009, f1: 122, q: 0.62 });
      const slip = 0.036 + 0.018 * v.rand();
      v.hit('bandpass', 1830, slip, 0.32 + 0.14 * p, 0.52, { attack: 0.024, f1: 690, q: 0.5 });
      // An upright rider sets an edge again. A fall continues into a separate
      // snow contact event timed by the simulation.
      if (!knockdown) {
        v.hit('bandpass', 2920, slip + 0.044 * p, 0.21, 0.38 * p, { attack: 0.016, f1: 1340 });
      }
      break;
    }
    case 'slam': {
      // The shoulder sinks into snow first, then the board drags through
      // softer patches as the rider slides. The source follows the fall.
      v.level = p;
      v.hit('lowpass', 940, 0, 0.32, 1.4, { attack: 0.008, f1: 315 });
      v.hit('bandpass', 245, 0.006, 0.35, 1.64, { attack: 0.014, f1: 118, q: 0.6 });
      v.hit('bandpass', 1560, 0.018, 0.72, 0.54, { attack: 0.045, f1: 550, q: 0.49 });
      for (let i = 0; i < 3; i++) {
        const skip = 0.067 + i * 0.071 + 0.042 * v.rand();
        v.hit('bandpass', 2630 - 560 * i, skip, 0.25, 0.31 - 0.054 * i, { attack: 0.018, q: 0.57 });
      }
      break;
    }
  }
}
