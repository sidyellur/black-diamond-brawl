import assert from 'node:assert/strict';
import { FEEL } from '../src/config';
import { RaceAudio } from '../src/audio/RaceAudio';

class Parameter {
  value = 0;
  setValueAtTime(value: number) { this.value = value; }
  setTargetAtTime(value: number) { this.value = value; }
  exponentialRampToValueAtTime(value: number) { this.value = value; }
  linearRampToValueAtTime(value: number) { this.value = value; }
  cancelScheduledValues() {}
}
class AudioNodeMock {
  playbackRate = new Parameter();
  gain = new Parameter(); frequency = new Parameter(); Q = new Parameter(); detune = new Parameter();
  threshold = new Parameter(); knee = new Parameter(); ratio = new Parameter(); attack = new Parameter(); release = new Parameter();
  curve: unknown; oversample = 'none';
  buffer: unknown; loop = false; type = ''; onended: (() => void) | null = null;
  stops = 0; disconnects = 0;
  connect() {}
  disconnect() { this.disconnects++; }
  start() {}
  stop() { this.stops++; }
}
class AudioContextMock {
  static contexts: AudioContextMock[] = [];
  state = 'suspended'; currentTime = 0; sampleRate = 44100;
  destination = {}; gains: AudioNodeMock[] = []; sources: AudioNodeMock[] = [];
  resumes = 0; suspends = 0; closes = 0; rejectResume = false; buffers = 0;
  constructor() { AudioContextMock.contexts.push(this); }
  createGain() { const node = new AudioNodeMock(); this.gains.push(node); return node; }
  createBuffer() { this.buffers++; return { getChannelData: () => new Float32Array(8), duration: 1.5 }; }
  createDynamicsCompressor() { return new AudioNodeMock(); }
  createWaveShaper() { return new AudioNodeMock(); }
  createBufferSource() { const node = new AudioNodeMock(); this.sources.push(node); return node; }
  createBiquadFilter() { return new AudioNodeMock(); }
  createOscillator() { const node = new AudioNodeMock(); this.sources.push(node); return node; }
  async resume() { this.resumes++; if (this.rejectResume) throw Error('gesture needed'); this.state = 'running'; }
  async suspend() { this.suspends++; this.state = 'suspended'; }
  async close() { this.closes++; this.state = 'closed'; }
}
const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: AudioContextMock });
const frames = new Map<number, FrameRequestCallback>();
let nextId = 0;
const oldRequest = globalThis.requestAnimationFrame;
const oldCancel = globalThis.cancelAnimationFrame;
globalThis.requestAnimationFrame = fn => { frames.set(++nextId, fn); return nextId; };
globalThis.cancelAnimationFrame = id => { frames.delete(id); };
const settle = async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
try {
  const audio = new RaceAudio();
  assert.equal(AudioContextMock.contexts.length, 0, 'boot creates no autoplay context');
  audio.unlock(); await settle();
  const context = AudioContextMock.contexts[0];
  assert.equal(context.state, 'running'); assert.equal(context.resumes, 1);
  audio.unlock();
  assert.equal(AudioContextMock.contexts.length, 1, 'one shared context across gestures');
  assert.equal(context.resumes, 1);
  context.state = 'interrupted';
  audio.unlock(); await settle();
  assert.equal(context.state, 'running', 'Safari interrupted state resumes');
  assert.equal(context.resumes, 2);
  audio.ride(0.8); audio.play('hit');
  // Sources 0-2 are the always-on wind, board and edge layers; everything after is an effect.
  const effects = context.sources.slice(3);
  assert.ok(effects.length > 0);
  audio.setActive(false); await settle();
  assert.equal(context.state, 'suspended');
  assert.equal(context.gains[0].gain.value, 0, 'master is immediately silent on background');
  assert.ok(audio.rideLevel === 0, 'wind, board and edge cannot return from an old ride value');
  assert.ok(effects.every(source => source.stops === 2), 'old hit effects are discarded before resume');
  audio.unlock(); await settle();
  assert.equal(context.resumes, 2, 'inactive gesture cannot resume audio');
  audio.setActive(true); await settle();
  assert.equal(context.state, 'suspended', 'foreground waits for fresh gesture');
  audio.unlock(); await settle();
  assert.equal(context.state, 'running'); assert.equal(context.gains[0].gain.value, FEEL.MASTER_GAIN);
  assert.equal(audio.toggle(), true);
  assert.equal(context.gains[0].gain.value, 0);
  context.state = 'interrupted'; audio.unlock(); await settle();
  assert.equal(context.gains[0].gain.value, 0, 'mute survives interrupted recovery');
  audio.toggle(); context.state = 'suspended'; context.rejectResume = true;
  audio.unlock(); await settle();
  context.rejectResume = false; audio.unlock(); await settle();
  assert.equal(context.state, 'running', 'failed resume can retry on the next gesture');
  context.state = 'closed'; audio.unlock(); await settle();
  assert.equal(AudioContextMock.contexts.length, 2, 'closed context rebuilt only on gesture');
  const replacement = AudioContextMock.contexts[1];
  audio.destroy(); audio.destroy(); await settle();
  assert.equal(replacement.closes, 1, 'destroy is idempotent');

  // Riding uses a fixed number of continuous sources, even if the frame
  // clock jumps. No instrument buffers or timed notes should be queued.
  const ride = new RaceAudio();
  ride.unlock(); await settle();
  const rc = AudioContextMock.contexts.at(-1)!;
  ride.ride(0.5);
  const sources = rc.sources.length;
  assert.ok(sources > 0 && !frames.size, 'wind and board start without any music prewarming');
  for (const time of [0.25, 0.5, 10, 600]) {
    rc.currentTime = time;
    ride.ride(0.8);
    assert.equal(rc.sources.length, sources, 'no background notes');
  }
  ride.play('hit');
  assert.ok(rc.sources.length > sources, 'effects still play');
  ride.destroy();

  const racing = new RaceAudio(); racing.unlock(); racing.setActive(false); await settle();
  assert.equal(frames.size, 0, 'no audio callbacks pending');
  assert.equal(AudioContextMock.contexts.at(-1)!.state, 'suspended', 'in-flight resume cannot reopen background audio');
  racing.destroy();
  console.log('PASS effects-only audio recovery: gesture-only creation, interrupted/suspended/closed contexts, immediate background silence, no stale effects, explicit gesture recovery, mute, rejected resume, teardown and in-flight resume race');
} finally {
  if (oldRequest) globalThis.requestAnimationFrame = oldRequest; else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
  if (oldCancel) globalThis.cancelAnimationFrame = oldCancel; else Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  if (previous) Object.defineProperty(globalThis, 'AudioContext', previous); else Reflect.deleteProperty(globalThis, 'AudioContext');
}
