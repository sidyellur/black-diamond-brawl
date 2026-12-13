import { FEEL } from '../config';

/** Wind, board and effect sounds share a compressor and soft clipper.
 * A burst of simultaneous impacts stays below full scale. */
export interface MasterChain {
  master: GainNode;
  ride: GainNode;
  sfx: GainNode;
}

const CLIP_CEILING = 0.97;

function softClipCurve(): Float32Array<ArrayBuffer> {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = 1.15;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = (Math.tanh(k * x) / Math.tanh(k)) * CLIP_CEILING;
  }
  return curve;
}

export function buildMasterChain(ctx: BaseAudioContext, masterLevel: number = FEEL.MASTER_GAIN): MasterChain {
  const master = ctx.createGain();
  master.gain.value = masterLevel;
  const ride = ctx.createGain();
  ride.gain.value = FEEL.WIND_GAIN;
  const sfx = ctx.createGain();
  sfx.gain.value = 1;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 10;
  compressor.ratio.value = 8;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.2;
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.oversample = '2x';
  ride.connect(master); sfx.connect(master);
  master.connect(compressor); compressor.connect(clip); clip.connect(ctx.destination);
  return { master, ride, sfx };
}
