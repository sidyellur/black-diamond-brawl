import { center, clamp, gates, grade, hazardsFor, height, LENGTH, lips, smooth } from './course';
import { RIVALS } from '../progression/cup';
import type { SoundKind } from '../audio/effects';

export const STEP = 1 / 120;
export interface Command {
  steer: number;
  jump: boolean;
  hit: boolean;
  boost: boolean;
  brake: boolean;
}
export const neutral = (): Command => ({ steer: 0, jump: false, hit: false, boost: false, brake: false });
export type Cue = { sound: SoundKind; text?: string; hint?: string; points?: number; hit?: boolean };
const damp = (a: number, b: number, rate: number) => a + (b - a) * (1 - Math.exp(-STEP * rate));
const dec = (t: number) => Math.max(0, t - STEP);

export class Racer {
  x: number;
  d: number;
  y: number;
  speed = 9;
  vx = 0;
  vy = 0;
  edge = 0;
  tuck = 0;
  load = 0;
  air = 0;
  flight = 0;
  clearance = 0;
  spin = 0;
  grab = false;
  spinDir = 0;
  stun = 0;
  immune = 0;
  swing = 0;
  cooldown = 0;
  finish = 0;
  powder = false;
  extraPop = false;
  surge = 0;
  reserve = 0;
  spinAt = 0;
  brace = false;
  get canBrace() {
    // The remaining drop is relative to the slope, not the horizon.
    const closing = -this.vy - this.speed * grade(this.d);
    return this.flight > 1 && this.air > 0.62 && closing > 0 && this.clearance < closing * 0.42 + 0.86;
  }
  swingSide = 1;
  constructor(readonly id: number) {
    this.reserve = [0, 0.3, 0.7, 0.1, 1][id];
    this.d = [0, 4, 2, 7, 6][id];
    this.x = [0, -3.3, 2.5, 6.6, -7][id];
    this.y = height(this.x, this.d);
  }
  get name() {
    return this.id === 0 ? 'YOU' : RIVALS[this.id - 1].name;
  }
  get u() {
    return this.x - center(this.d);
  }
  get progress() {
    return this.air ? clamp(this.air / this.flight, 0, 1) : 0;
  }
}

export class SummitRun {
  readonly racers = [0, 1, 2, 3, 4].map((id) => new Racer(id));
  readonly player = this.racers[0];
  readonly hazards;
  time = 0;
  score = 0;
  meter = 32;
  boosting = false;
  draft = 0;
  combo = 0;
  best = 0;
  comboTime = 0;
  gateCount = 0;
  grabs = 0;
  checks = 0;
  topSpeed = 0;
  readonly events: Cue[] = [];
  stomps = 0;
  private freshOllie = true;
  private grabBuffer = 0;
  private grabDirection = 0;
  readonly passed = new Set<number>();
  threat: Racer | null = null;
  warning = 0;
  safe = 3;
  constructor(readonly seed: number) {
    this.hazards = hazardsFor(seed);
  }
  get rank() {
    return 1 + this.racers.filter((r) => r.id && (r.finish > 0 || r.d > this.player.d)).length;
  }
  get target() {
    const p = this.player;
    let nearest: Racer | null = null,
      best = 3.45;
    for (const r of this.racers) {
      if (!r.id || r.finish || r.immune || r.air || r.stun) continue;
      const dist = Math.hypot((r.x - p.x) * 1.1, r.d - p.d);
      if (dist < best) {
        nearest = r;
        best = dist;
      }
    }
    return nearest;
  }
  get nextGate() {
    return gates.find((g) => g.d > this.player.d);
  }
  get nextLip() {
    return lips.find((g) => g.d > this.player.d);
  }
  private reward(text: string, base: number, energy: number, sound: SoundKind) {
    this.combo++;
    this.comboTime = 5.5;
    this.best = Math.max(this.best, this.combo);
    const points = Math.round(base * (1 + Math.min(5, this.combo - 1) * 0.2));
    this.score += points;
    this.meter = Math.min(100, this.meter + energy);
    this.events.push({ text, points, sound });
  }
  private wreck(p: Racer, side: number, solid: boolean) {
    if (p.immune > 0) return;
    p.stun = solid ? 0.74 : 0.36;
    p.immune = 1.5;
    p.speed *= solid ? 0.43 : 0.76;
    p.vx = side * (solid ? 3 : 6);
    p.edge = 0;
    p.spinDir = 0;
    p.grab = false;
    p.brace = false;
    if (!p.id) {
      this.combo = 0;
      this.safe = 4;
      this.meter = Math.max(0, this.meter - 10);
      this.events.push({
        text: solid ? 'Wipeout' : 'Body check',
        sound: solid ? 'rockHit' : 'takeHit',
        hit: true
      });
    }
  }

  private drive(r: Racer): number {
    // Rivals steer toward a line several board lengths ahead. They can miss
    // a turn after a check and recover under the same drag and grip as you.
    const ahead = r.d + 13;
    const preference = [0, -4, 1, 5, -1][r.id];
    let target = preference + 2.9 * Math.sin(ahead / 23 + r.id * 1.9);
    if (r.id === 2 && Math.abs(this.player.d - r.d) < 8) target = this.player.u + 1.65;
    if (r.id === 4) {
      const ramp = lips.find((l) => l.d - r.d > 0 && l.d - r.d < 38);
      if (ramp) target = ramp.x - center(ramp.d);
    }
    for (const o of this.hazards) {
      if (o.d < r.d - 1 || o.d > r.d + 30) continue;
      const u = o.x - center(o.d);
      if (Math.abs(target - u) < o.r + 2.15) target = u + (target > u ? 1 : -1) * (o.r + 2.3);
    }
    for (const other of this.racers) {
      if (other === r || Math.abs(other.d - r.d) > 3.5) continue;
      const dx = r.x - other.x;
      if (Math.abs(dx) < 2.2) target += Math.sign(dx || 1) * (2.2 - Math.abs(dx));
    }
    return clamp((clamp(target, -10, 10) - r.u) * 0.42 - r.vx * 0.08, -1, 1);
  }

  private pursuit(r: Racer) {
    const gap = this.player.d - r.d;
    const runout = 1 - smooth(LENGTH - 140, LENGTH - 30, r.d);
    const draft = clamp((gap - 4) / 14, -0.72, 2.55);
    // The fast two spend their reserve to get alongside a leader. The line
    // defenders wait for a bigger gap. A check cancels a burst mid-charge.
    if (r.stun) r.surge = 0;
    if (r.surge === 0) {
      const recharge = [0, 0.095, 0.21, 0.075, 0.25][r.id];
      r.reserve = Math.min(1, r.reserve + STEP * recharge);
      if (!r.stun && !r.air && r.reserve === 1 && gap > [0, 17, 6, 23, 4.5][r.id]) {
        r.reserve = 0;
        r.surge = [0, 1.1, 2, 0.9, 2.1][r.id];
      }
    }
    r.surge = dec(r.surge);
    return runout * (r.surge > 0 ? 4.85 : draft);
  }
  private move(r: Racer, input: Command) {
    const human = r.id === 0,
      d0 = r.d,
      y0 = r.y,
      v = r.speed,
      u = r.u;
    r.immune = dec(r.immune);
    r.stun = dec(r.stun);
    r.swing = dec(r.swing);
    r.cooldown = dec(r.cooldown);
    r.load = damp(r.load, 0, 6);
    const steer = r.stun ? 0 : human ? input.steer : this.drive(r);
    const brake = human && input.brake && !r.air;
    const tuck =
      !r.stun && !r.air && !brake && (human ? input.boost : r.id === 4 || r.surge > 0 || this.player.d - r.d > 9);
    r.tuck = damp(r.tuck, tuck ? 1 : 0, 5.2);
    const snow = smooth(9, 13, Math.abs(u));
    r.powder = snow > 0.22 && !r.air;
    r.edge = damp(r.edge, steer, r.air ? 3 : 8 - snow * 3);
    const cross = (center(d0 + 1) - center(d0 - 1)) * 0.5;
    const bank = Math.sign(u) * smooth(10.8, 14.5, Math.abs(u));
    const lateral = clamp(steer * 0.54 + cross - bank * 0.95, -0.72, 0.72);
    // On release the edge unloads over ~0.2s. Air keeps launch momentum.
    if (!r.stun && !r.air) r.vx = damp(r.vx, v * lateral, 6 - 2.2 * snow);
    if (r.air) r.vx = damp(r.vx, v * lateral, 0.72);
    const slope = grade(d0);
    const pace = human ? 1 : [1, 0.998, 1.018, 0.975, 1.015][r.id];
    const drag = ((0.0079 - 0.00085 * r.tuck) * v * v) / pace;
    const scrub = 1.25 * Math.abs(r.edge) + 4.6 * snow + Number(brake) * 8;
    const force =
      (9.81 * slope) / Math.hypot(1, slope) -
      drag -
      (r.air ? 0 : scrub) +
      (human ? (this.boosting ? 4.85 : 0) + this.draft * 0.85 : this.pursuit(r));
    r.speed = clamp(v + STEP * force, brake ? 5 : Math.min(8, v + STEP * 1.4), 31);
    r.x += r.vx * STEP;
    r.d += STEP * Math.sqrt(Math.max(r.speed * r.speed * 0.6, r.speed * r.speed - r.vx * r.vx));
    const mid = center(r.d);
    if (Math.abs(r.x - mid) > 14.3) {
      r.x = mid + Math.sign(r.x - mid) * 14.3;
      r.vx = -Math.sign(r.x - mid) * 2;
    }
    const ground = height(r.x, r.d);
    if (!r.air) {
      const lip = lips.find((l) => l.d >= d0 && l.d < r.d && Math.abs(l.x - r.x) < 3.25);
      const pop = human && input.jump && !r.stun;
      const kicker =
        lip || (pop ? lips.find((l) => l.d > d0 && l.d < d0 + 3.8 && Math.abs(l.x - r.x) < 3.25) : undefined);
      if ((pop || lip) && !r.stun) {
        r.extraPop = !!kicker && pop;
        // Popping off flat snow takes a little forward momentum. A ramp
        // provides the lift and resets the flat-ground trick bonus.
        if (human && kicker) this.freshOllie = true;
        if (!kicker) r.speed *= 0.97;
        const lift = kicker ? clamp(3.55 + v * kicker.height * 0.092 + (pop ? 1.25 : 0), 4, 9.2) : 3.85;
        r.vy = lift - v * slope;
        r.air = STEP;
        r.flight = (lift + Math.sqrt(lift * lift + 19.62 * (kicker?.height ?? 0))) / 9.81;
        r.grab = false;
        r.spin = 0;
        r.spinDir = 0;
        r.brace = false;
        if (human) this.events.push({ sound: 'jump', text: r.extraPop ? 'Big air' : undefined });
      } else {
        r.y = ground;
        r.vy = (ground - y0) / STEP;
      }
    }
    if (r.air) {
      r.air += STEP;
      r.vy -= 9.81 * STEP;
      r.y += r.vy * STEP;
      r.clearance = Math.max(0, r.y - ground);
      if (!human && r.id === 4 && r.progress > 0.32) {
        r.grab = true;
        r.spinDir = 1;
      }
      if (r.spinDir) r.spin = r.spinDir * smooth(r.spinAt, 0.93, r.progress);
      if ((r.y <= ground && r.air > 0.13) || r.air > 2.8) {
        r.y = ground;
        const impact = Math.max(0, -r.vy - r.speed * slope);
        r.load = clamp(impact / 8, 0.36, 1);
        // Absorb a hard landing by timing a second jump press over the snow.
        // Unassisted landings still count and preserve the trick.
        if (impact > 5 && !r.brace) r.speed *= 0.966;
        if (human && !r.stun) {
          if (r.brace) {
            this.stomps++;
            r.speed = Math.min(31, r.speed + 1.25);
          }
          if (r.grab || r.brace) {
            const full = Math.abs(r.spin) > 0.88;
            if (r.grab) this.grabs++;
            const trick = full ? '360  /  Tail grab' : r.grab ? 'Indy grab' : '';
            const bonus = (r.extraPop ? 150 : 0) + (r.brace ? 200 : 0);
            const label = r.brace ? (trick ? trick + '  ·  Stomped' : 'Stomped') : trick;
            if (r.flight < 1) {
              if (this.freshOllie) this.reward(label, 160, 8, 'trickLand');
              else {
                this.score += 25;
                this.events.push({
                  sound: 'land',
                  text: 'Repeat grab',
                  points: 25,
                  hint: 'Ride a gate or ramp to refresh'
                });
              }
              this.freshOllie = false;
            } else
              this.reward(
                label,
                (full ? 620 : r.grab ? 320 : 0) + bonus,
                (full ? 27 : r.grab ? 16 : 0) + (r.brace ? 9 : 0),
                'trickLand'
              );
          } else this.events.push({ sound: 'land' });
        }
        r.air = r.spin = r.spinDir = r.clearance = 0;
        r.grab = r.brace = false;
      }
    }
    for (const h of this.hazards) {
      if (h.d < d0 - 3) continue;
      if (h.d > r.d + 3) break;
      const dx = r.x - h.x;
      if (h.kind === 'rock' && r.clearance > h.r * 1.1) continue;
      if (!r.immune && Math.hypot(dx, r.d - h.d) < h.r + 0.32) this.wreck(r, dx >= 0 ? 1 : -1, true);
      else if (human && !r.immune && !r.air && h.d >= d0 && h.d < r.d && Math.abs(dx) < h.r + 1.35) {
        this.reward('Close call', 120, 8, 'nearMiss');
      }
    }
    if (human) {
      for (const g of gates) {
        if (g.d < d0 || g.d >= r.d) continue;
        if (!r.stun && Math.abs(g.x - r.x) < g.half) {
          this.passed.add(g.d);
          this.gateCount++;
          this.freshOllie = true;
          this.reward('Gate ' + this.gateCount, 150, 12, 'pickupWax');
        }
      }
    }
    if (r.d >= LENGTH) r.finish = this.time;
  }

  step(input: Command) {
    this.events.length = 0;
    const p = this.player;
    if (p.finish) return;
    this.time += STEP;
    this.safe = dec(this.safe);
    this.comboTime = dec(this.comboTime);
    if (!this.comboTime) this.combo = 0;
    if (input.jump && !p.stun && p.canBrace) p.brace = true;
    // Remember early grabs through the takeoff animation.
    if (!p.air || p.stun || p.grab) this.grabBuffer = 0;
    else if (input.hit) {
      this.grabBuffer = 0.3;
      this.grabDirection = input.steer;
    }
    if (this.grabBuffer > 0) {
      this.grabBuffer = dec(this.grabBuffer);
      if (p.progress >= 0.13 && p.progress < 0.79) {
        p.grab = true;
        const dir = this.grabDirection || input.steer;
        if (dir && p.flight > 1 && p.progress < 0.53) {
          p.spinDir = Math.sign(dir);
          p.spinAt = p.progress;
        }
        this.events.push({ sound: 'flowStep' });
      }
    }
    if (input.hit && !p.air && !p.stun && !p.cooldown) {
      const r = this.target;
      if (r) {
        const side = r.x > p.x ? 1 : -1;
        p.swingSide = side;
        p.swing = 0.34;
        p.cooldown = 1.1;
        this.wreck(r, side, false);
        this.checks++;
        const counter = r === this.threat;
        this.reward(
          counter ? 'Counter' : 'Shoulder check',
          counter ? 400 : 220,
          18,
          counter ? 'counter' : 'shove'
        );
      } else if (!input.jump) {
        // Missing a check throws the rider off balance briefly. A deliberate
        // counter always has a longer warning than this recovery.
        p.swingSide = Math.sign(input.steer || p.edge || 1);
        p.swing = 0.34;
        p.cooldown = 0.52;
        p.speed = Math.max(5, p.speed - 0.85);
      }
    }
    const wasBoost = this.boosting;
    this.boosting =
      input.boost && !input.brake && !p.stun && !p.air && this.meter > 0 && (wasBoost || this.meter >= 12);
    if (!wasBoost && this.boosting) this.events.push({ sound: 'boostStart' });
    const slip =
      !p.stun &&
      !p.air &&
      this.racers.some(
        (r) => r.id && !r.finish && !r.stun && r.d - p.d > 1.3 && r.d - p.d < 11 && Math.abs(p.x - r.x) < 1.55
      );
    this.draft = damp(this.draft, slip ? 1 : 0, 4);
    this.meter = clamp(this.meter + STEP * (this.boosting ? -36 : this.draft * 8), 0, 100);
    for (const r of this.racers) if (!r.finish) this.move(r, input);
    this.topSpeed = Math.max(this.topSpeed, p.speed);
    if (!this.safe && !this.threat && !p.stun && !p.air && this.target) {
      this.threat = this.target;
      this.warning = 0.92;
    }
    if (this.threat) {
      this.warning = dec(this.warning);
      const r = this.threat;
      if (r.stun || r.finish || r.immune) {
        this.threat = null;
        this.safe = 3;
      } else if (!this.warning) {
        if (!p.air && !p.stun && !r.air && Math.hypot(r.x - p.x, r.d - p.d) < 3.6) {
          this.wreck(p, p.x < r.x ? -1 : 1, false);
          r.swingSide = p.x < r.x ? -1 : 1;
          r.swing = 0.32;
        } else if (!p.stun) this.reward('Evade', 100, 5, 'evade');
        this.threat = null;
        this.safe = 4;
      }
    }
  }
}
