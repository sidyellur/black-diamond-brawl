/**
 * A strip of textured steel. Crossing each weld gives two close taps from
 * the board edges. Playback rate follows travel speed, so slowing down also
 * increases the time between welds. The repeating noise has no pitch seam.
 */
function contactStrip(ctx: BaseAudioContext, noise: AudioBuffer): AudioBuffer {
  const strip = ctx.createBuffer(1, noise.length, noise.sampleRate);
  const from = noise.getChannelData(0);
  const into = strip.getChannelData(0);
  for (let i = 0; i < into.length; i++) {
    const phase = ((i * 8) / into.length) % 1;
    const edge = Math.max(0, 1 - phase * 15);
    const tail = Math.max(0, 1 - Math.abs(phase - 0.05) * 34);
    into[i] = from[i] * (0.54 + 0.46 * edge * edge + 0.33 * tail);
  }
  return strip;
}

/** The loop exists only on steel. Reuse the filters and strip between rails. */
export class RailGrind {
  private readonly strip: AudioBuffer;
  private readonly ring: BiquadFilterNode;
  private readonly scrape: BiquadFilterNode;
  private readonly pressure: GainNode;
  private readonly pan?: StereoPannerNode;
  private readonly volume: GainNode;
  private source: AudioBufferSourceNode | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    noise: AudioBuffer,
    out: AudioNode
  ) {
    this.strip = contactStrip(ctx, noise);
    this.ring = ctx.createBiquadFilter();
    this.ring.type = 'bandpass';
    this.ring.frequency.value = 724;
    this.ring.Q.value = 4.2;
    this.scrape = ctx.createBiquadFilter();
    this.scrape.type = 'bandpass';
    this.pressure = ctx.createGain();
    this.pan = ctx.createStereoPanner?.();
    this.volume = ctx.createGain();
    this.volume.gain.value = 0;
    this.ring.connect(this.pan ?? this.volume);
    this.scrape.connect(this.pressure);
    this.pressure.connect(this.pan ?? this.volume);
    this.pan?.connect(this.volume);
    this.volume.connect(out);
  }

  set(speed01: number, balance: number, now: number): void {
    if (speed01 <= 0) {
      if (!this.source) return;
      this.volume.gain.setTargetAtTime(0, now, 0.007);
      this.source.stop(now + 0.05);
      this.source = null;
      return;
    }
    const speed = Math.min(1.35, speed01);
    const lean = Math.max(-1, Math.min(1, balance));
    const load = lean * lean;
    if (!this.source) {
      const source = (this.source = this.ctx.createBufferSource());
      source.buffer = this.strip;
      source.loop = true;
      source.connect(this.ring);
      source.connect(this.scrape);
      source.onended = () => source.disconnect();
      source.start(now);
    }
    // As the edge bites on one side, shift the sound toward that foot
    // and bring up the thinner, brighter metal scrape even in mono.
    this.source.playbackRate.setTargetAtTime(speed, now, 0.027);
    this.pan?.pan.setTargetAtTime(0.63 * lean, now, 0.026);
    this.scrape.frequency.setTargetAtTime(1080 + 1260 * speed + 2450 * load, now, 0.027);
    this.scrape.Q.setTargetAtTime(1.55 + 4 * load, now, 0.027);
    this.pressure.gain.setTargetAtTime(0.8 + 0.8 * load, now, 0.018);
    this.volume.gain.setTargetAtTime(0.32 + 1.02 * speed, now, 0.012);
  }

  silence(now: number): void {
    this.volume.gain.cancelScheduledValues(now);
    this.volume.gain.setValueAtTime(0, now);
    this.source?.stop(now);
    this.source = null;
  }

  dispose(): void {
    this.silence(this.ctx.currentTime);
    for (const node of [this.ring, this.scrape, this.pressure, this.pan, this.volume]) node?.disconnect();
  }
}
