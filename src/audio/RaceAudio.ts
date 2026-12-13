import { FEEL } from '../config';
import { getStoredValue, setStoredValue, STORAGE_KEYS } from '../platform/storage';
import { SOUNDS, type PlayOptions, type SoundKind } from './effects';
import { buildMasterChain, type MasterChain } from './graph';
import { RideLayers, type RideState } from './ride';
import { RailGrind } from './RailGrind';
import { SnowLayers, contactSound, type ContactSound } from './SnowAudio';
import { createNoiseBuffer, Voice } from './voice';

export type { SoundKind, PlayOptions } from './effects';

/** Never let a burst of events build an unbounded number of live sources. */
const MAX_EFFECT_SOURCES = 90;

/** Gesture-unlocked effects, wind and board noise. Backgrounding
 * discards pending sounds until the player resumes with a gesture. */
export class RaceAudio {
  private context: AudioContext | null = null;
  private chain: MasterChain | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private rideLayers: RideLayers | null = null;
  private rail: RailGrind | null = null;
  private snowLayers: SnowLayers | null = null;
  private active = true;
  private resumeAttempt: Promise<void> = Promise.resolve();
  /** Diagnostics for browser checks: how many effects have actually been started, and the last one. */
  soundsPlayed = 0;
  lastSound: SoundKind | null = null;
  private readonly effects = new Set<AudioScheduledSourceNode>();
  private readonly rideState: RideState = { speed01: 0, airborne: false, carving: false, boosting: false };

  constructor() {
    this.muted = getStoredValue(STORAGE_KEYS.muted) === '1';
  }

  get isMuted(): boolean { return this.muted; }
  /** Combined level of the wind, board and edge layers; near zero when the ride sound is silent. */
  get rideLevel(): number { return (this.rideLayers?.level ?? 0) + (this.snowLayers?.level ?? 0); }
  get isRunning(): boolean { return this.context?.state === 'running'; }

  private get masterLevel(): number { return this.muted || !this.active ? 0 : FEEL.MASTER_GAIN; }

  unlock(): void {
    if (!this.active) return;
    try {
      // A closed context cannot resume. Rebuild only on a fresh gesture.
      if (this.context?.state === 'closed') this.destroy();
      if (!this.context) {
        const context = new AudioContext();
        this.context = context;
        this.chain = buildMasterChain(context, this.masterLevel);
        this.noiseBuffer = createNoiseBuffer(context);
        this.rideLayers = new RideLayers(context, this.noiseBuffer, this.chain.ride);
      }
      this.chain!.master.gain.setValueAtTime(this.masterLevel, this.context.currentTime);
      // iOS Safari/WKWebView reports "interrupted" after phone calls and
      // system UI. Test for any resumable non-running state, including that
      // WebKit state even with older TypeScript DOM declarations.
      if (this.context.state !== 'running') {
        const context = this.context;
        this.resumeAttempt = context.resume().then(() => {
          // Backgrounding can race an in-flight resume request.
          if (!this.active && context.state !== 'closed') return context.suspend();
        }).catch(() => {});
      }
    } catch { /* Audio is enhancement; unsupported browsers remain playable. */ }
  }

  /** Resolves once the last resume attempt has settled (a first gesture needs this before it can play). */
  ready(): Promise<void> { return this.resumeAttempt; }

  /** Becoming active never produces audio by itself. The next user gesture
   * recovers the context, and the race still requires explicit Resume. */
  setActive(active: boolean): void {
    this.active = active;
    if (active || !this.context) return;
    const context = this.context;
    try {
      // Suspending freezes audio time. Discard pending effects
      // so nothing from before the call can play when the next gesture resumes it.
      this.stopEffects();
      this.rideLayers?.silence(context.currentTime);
      this.rail?.silence(context.currentTime);
      this.snowLayers?.silence(context.currentTime);
      this.chain?.master.gain.cancelScheduledValues(context.currentTime);
      this.chain?.master.gain.setValueAtTime(0, context.currentTime);
      if (context.state !== 'closed' && context.state !== 'suspended') void context.suspend().catch(() => {});
    } catch { /* Interruptions must not prevent pausing gameplay. */ }
  }

  toggle(): boolean {
    this.muted = !this.muted;
    if (this.muted && this.context) {
      this.rail?.silence(this.context.currentTime);
      this.snowLayers?.silence(this.context.currentTime);
    }
    if (this.chain && this.context) this.chain.master.gain.setTargetAtTime(this.masterLevel, this.context.currentTime, 0.02);
    setStoredValue(STORAGE_KEYS.muted, this.muted ? '1' : '0');
    this.unlock();
    return this.muted;
  }

  /** Continuous speed, surface and board sounds. */
  ride(speed01: number, airborne = false, carving = false, boosting = false, surface?: RideState['surface'], storm = 0): void {
    if (!this.active || !this.context || !this.rideLayers) return;
    const now = this.context.currentTime;
    if (speed01 <= 0) this.snowLayers?.silence(now);
    const state = this.rideState;
    state.speed01 = speed01; state.airborne = airborne; state.carving = carving; state.boosting = boosting; state.surface = surface; state.storm = storm;
    this.rideLayers.set(state, now);
  }

  /** Summit shares the wind layer and adds pressure-sensitive board noise. */
  snow(speed01: number, edge: number, brake: boolean, powder: boolean, air: boolean, rail: boolean, boosting: boolean, skid = 0): void {
    const speed = Math.max(0, speed01);
    this.ride(air ? speed * 1.19 : speed, true, false, boosting, powder ? 'powder' : undefined, air ? 1 : 0);
    const ctx = this.context;
    if (!this.active || this.muted || !ctx || !this.chain || !speed || ctx.state !== 'running') return;
    this.snowLayers ??= new SnowLayers(ctx, this.chain.ride);
    this.snowLayers.set(air || rail ? 0 : speed, edge, brake, powder, ctx.currentTime, skid);
  }

  /** Called during a Summit ride and its replay. Classic runs allocate no rail nodes. */
  grind(speed01: number, balance: number): void {
    const ctx = this.context;
    if (!this.active || this.muted || !ctx || !this.chain || !this.noiseBuffer) return;
    if (speed01 > 0 && ctx.state === 'running') this.rail ??= new RailGrind(ctx, this.noiseBuffer, this.chain.ride);
    this.rail?.set(ctx.state === 'running' ? speed01 : 0, balance, ctx.currentTime);
  }

  impact(kind: ContactSound, power: number, pan: number, knockdown = false): void {
    this.emit(pan * 0.6, 0, voice => contactSound(voice, kind, power, knockdown));
  }

  play(kind: SoundKind, options: PlayOptions & { delayMs?: number; pan?: number } = {}): void {
    const started = this.emit(options.pan ?? 0, options.delayMs ?? 0, voice => {
      voice.level = options.intensity ?? 1;
      SOUNDS[kind].build(voice, options);
    });
    if (started) {
      this.soundsPlayed++;
      this.lastSound = kind;
    }
  }

  /** Keep every layer of an impact together and disconnect its panner after the last note. */
  private emit(pan: number, delayMs: number, build: (voice: Voice) => void): boolean {
    const c = this.context;
    if (!this.active || !c || !this.chain || !this.noiseBuffer || this.muted || c.state !== 'running') return false;
    if (this.effects.size > MAX_EFFECT_SOURCES) return false;
    const spatial = pan ? c.createStereoPanner?.() : null;
    if (spatial) {
      spatial.pan.value = Math.max(-1, Math.min(1, pan));
      spatial.connect(this.chain.sfx);
    }
    const voice = new Voice(c, spatial ?? this.chain.sfx, this.noiseBuffer,
      c.currentTime + delayMs / 1000, Math.random, 0.05, this.effects);
    build(voice);
    voice.seal(spatial ? () => spatial.disconnect() : undefined);
    return true;
  }

  destroy(): void {
    this.stopEffects();
    this.rideLayers?.dispose();
    this.rail?.dispose();
    this.snowLayers?.dispose();
    if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {});
    this.context = null; this.chain = null; this.noiseBuffer = null;
    this.rideLayers = null; this.rail = null; this.snowLayers = null;
  }

  /** Pause: drop every effect still sounding or queued (a delayed snowball impact included). */
  cutEffects(): void {
    this.stopEffects();
    if (this.context) {
      this.rideLayers?.silence(this.context.currentTime);
      this.rail?.silence(this.context.currentTime);
      this.snowLayers?.silence(this.context.currentTime);
    }
  }

  private stopEffects(): void {
    this.effects.forEach(source => {
      try { source.stop(); source.disconnect(); } catch { /* Already ended. */ }
    });
    this.effects.clear();
  }
}

let sharedAudio: RaceAudio | null = null;
/** One audio context across menu/replay; unlock on the Drop In user gesture. */
export function getRaceAudio(): RaceAudio {
  return sharedAudio ??= new RaceAudio();
}
