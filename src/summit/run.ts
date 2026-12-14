import { Contact, shoulderCheck, brushes } from './Contact';
import { Butter } from './Butter';
import { takeoff, launch, advanceFlight, canBrace, land, type Landing } from './Flight';
import { Freestyle } from './Freestyle';
import { Carving } from './Carving';
import { stepRail, type Grind } from './railsModel';
import { center, clamp, gates, grade, hazardsFor, height, LENGTH, lips, smooth } from './course';
import { steerRival, rivalForce, checkTarget, windup } from './Rivals';
import { RIVALS } from '../progression/cup';
import type { SoundKind } from '../audio/effects';
import type { ContactSound } from '../audio/SnowAudio';

export const STEP = 1 / 120;
export interface Command {
  steer: number;
  jump: boolean;
  hit: boolean;
  flip?: boolean;
  boost: boolean;
  brake: boolean;
}
export const neutral = (): Command => ({
  steer: 0,
  jump: false,
  hit: false,
  flip: false,
  boost: false,
  brake: false
});
export type Cue = {
  sound: SoundKind;
  text?: string;
  hint?: string;
  points?: number;
  hit?: boolean;
  impact?: ContactSound;
  knockdown?: boolean;
  power?: number;
  pan?: number;
};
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
  braking = false;
  braceLoad = 0;
  readonly contact = new Contact();
  readonly butter = new Butter();
  switch = false;
  freestyle = new Freestyle();
  air = 0;
  braceAt = 0;
  popAt = 0;
  popLead = 0;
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
  grind: Grind | null = null;
  extraPop = false;
  surge = 0;
  reserve = 0;
  spinAt = 0;
  brace = false;
  get canBrace() {
    return canBrace(this);
  }
  swingSide = 1;
  constructor(readonly id: number) {
    this.reserve = [0, 0.3, 0.7, 0.1, 1][id];
    this.d = [0, 4, 0.28, 7, 6][id];
    this.x = [0, -3.3, 1.12, 6.6, -7][id];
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
  knockdowns = 0;
  saves = 0;
  lastCheck = -10;
  checkedId = 0;
  lastPower = 0;
  topSpeed = 0;
  readonly events: Cue[] = [];
  stomps = 0;
  counters = 0;
  spins = 0;
  grinds = 0;
  railPops = 0;
  carvedGates = 0;
  readonly carving = new Carving();
  private freshOllie = true;
  readonly grabTypes = new Set<string>();
  perfects = 0;
  flips = 0;
  bestTrick = '';
  trickPoints = 0;
  maxAir = 0;
  readonly splits: number[] = [];
  readonly passed = new Set<number>();
  threat: Racer | null = null;
  warning = 0;
  safe = 3;
  constructor(readonly seed: number) {
    this.hazards = hazardsFor(seed);
  }
  get rank() {
    let rank = 1;
    for (const r of this.racers) if (r.id && (r.finish > 0 || r.d > this.player.d)) rank++;
    return rank;
  }
  get target(): Racer | null {
    return this.player.grind ? null : checkTarget(this);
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
    const event: Cue = { text, points, sound };
    this.events.push(event);
    return event;
  }
  private wreck(p: Racer, side: number) {
    if (p.immune > 0) return;
    p.stun = 0.74;
    p.immune = 1.5;
    p.speed *= 0.43;
    p.vx = side * 3;
    p.edge = 0;
    p.spinDir = 0;
    p.grab = false;
    p.brace = false;
    p.butter.cancel();
    if (!p.id) {
      this.combo = 0;
      this.safe = 4;
      this.meter = Math.max(0, this.meter - 10);
      this.events.push({
        text: 'Wipeout',
        sound: 'rockHit',
        hit: true
      });
    }
  }

  private touchDown(r: Racer, landing: Landing) {
    const { quality, impact } = landing;
    const show = r.freestyle;
    const effect = { impact: 'landing' as const, power: clamp(impact / 10, 0.18, 1), pan: r.edge * 0.4 };
    this.maxAir = Math.max(this.maxAir, r.air);
    if (!show.complete) {
      // An unfinished rotation catches an edge. No trick credit, but keep the race moving.
      r.load = 1;
      r.speed *= 0.83;
      r.stun = 0.28;
      this.combo = 0;
      this.events.push({ sound: 'land', ...effect, text: 'Edge catch', hint: 'Start the rotation earlier' });
      return;
    }
    if (show.switches) r.switch = !r.switch;
    if (r.brace) this.stomps++;
    if (quality === 'perfect') this.perfects++;
    if (r.grab) this.grabs++;
    for (const hold of show.holds) this.grabTypes.add(hold);
    const trick = show.shortName;
    if (r.flight < 1 && show.moves && !this.freshOllie) {
      this.score += 25;
      this.events.push({
        sound: 'land',
        ...effect,
        text: show.switches ? 'Repeat 180°' : 'Repeat grab',
        points: 25,
        hint: 'Take a gate, rail or ramp'
      });
      return;
    }
    if (show.turns) this.spins++;
    if (show.flipped) this.flips++;
    if (!show.moves && !r.brace) {
      this.events.push({
        sound: 'land',
        ...effect,
        text: quality === 'rough' ? 'Hard landing' : undefined,
        hint: 'Bend your knees before contact'
      });
      return;
    }
    const flat = r.flight < 1;
    if (flat) this.freshOllie = false;
    const bonus = (r.extraPop ? 225 : 0) + (quality === 'perfect' ? 540 : r.brace ? 260 : 0);
    const label =
      quality === 'perfect'
        ? 'Perfect landing'
        : r.brace
          ? 'Stomped'
          : quality === 'rough'
            ? 'Hard landing'
            : 'Landed';
    const event = this.reward(
      trick || label,
      flat ? (show.switches && r.grab ? 280 : 160) : show.points + bonus,
      flat ? 8 : (show.turns || show.flipped ? 27 : r.grab ? 16 : 0) + (r.brace ? 9 : 0),
      'trickLand'
    );
    Object.assign(event, effect);
    if (!flat) {
      event.hint = [
        trick ? label : '',
        r.air.toFixed(2) + ' s air',
        show.holds.length > 1 ? show.holds.length + ' grabs' : ''
      ]
        .filter(Boolean)
        .join('  ·  ');
    }
    if (trick && event.points! > this.trickPoints) {
      this.trickPoints = event.points!;
      this.bestTrick = trick;
    }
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
    const steer = r.stun ? 0 : human ? input.steer : steerRival(this, r);
    const brake = human && input.brake && !r.air && !r.grind;
    r.braking = brake;
    const tuck =
      !r.stun &&
      !r.air &&
      !r.grind &&
      !brake &&
      (human ? input.boost : r.id === 4 || r.surge > 0 || this.player.d - r.d > 9);
    r.tuck = damp(r.tuck, tuck ? 1 : 0, 5.2);
    const snow = smooth(9, 13, Math.abs(u));
    r.powder = snow > 0.22 && !r.air;
    if (human) {
      const trick = r.butter.step(r, input, STEP);
      if (trick) this.reward(trick, trick === 'Tail press' ? 110 : 220, 5, 'trickLand');
    }
    const response = (r.switch ? 0.9 : 1) * (1 - r.butter.press * 0.5);
    r.edge = damp(r.edge, steer, r.air ? 3 : (8 - snow * 3) * response);
    const cross = (center(d0 + 1) - center(d0 - 1)) * 0.5;
    const bank = Math.sign(u) * smooth(10.8, 14.5, Math.abs(u));
    const lateral = clamp(steer * 0.54 + cross - bank * 0.95, -0.72, 0.72);
    // On release the edge unloads over ~0.2s. Air keeps launch momentum.
    if (!r.stun && !r.air && !r.grind) r.vx = damp(r.vx, v * lateral, (6 - 2.2 * snow) * response);
    if (r.air) r.vx = damp(r.vx, v * lateral, 0.72);
    const slope = grade(d0);
    const pace = human ? 1 : [1, 0.998, 1.018, 0.975, 1.015][r.id];
    const drag = ((0.0079 - 0.00085 * r.tuck) * v * v) / pace;
    const scrub = 1.25 * Math.abs(r.edge) + 4.6 * snow + Number(brake) * 8;
    const force =
      (9.81 * slope) / Math.hypot(1, slope) -
      drag -
      (r.air || r.grind ? 0 : scrub) +
      (human ? (this.boosting ? 4.85 : 0) + this.draft * 0.85 : rivalForce(this, r, STEP));
    r.speed = clamp(r.speed + STEP * force, brake ? 5 : Math.min(8, v + STEP * 1.4), 31);
    r.x += r.vx * STEP;
    r.d += STEP * Math.sqrt(Math.max(r.speed * r.speed * 0.6, r.speed * r.speed - r.vx * r.vx));
    const mid = center(r.d);
    if (Math.abs(r.x - mid) > 14.3) {
      r.x = mid + Math.sign(r.x - mid) * 14.3;
      r.vx = -Math.sign(r.x - mid) * 2;
    }
    if (human) {
      const rail = stepRail(r, d0, input.steer, input.jump);
      if (rail) {
        r.butter.cancel();
        this.carving.step(r, STEP, true);
        if (rail === 'lock') {
          this.threat = null;
          this.safe = 1.3;
          this.events.push({ sound: 'railLock' });
        } else if (rail === 'pop' || rail === 'clean') {
          if (rail === 'pop') {
            r.freestyle = new Freestyle();
            r.braceAt = 0;
          }
          this.grinds++;
          this.freshOllie = true;
          if (rail === 'pop') this.railPops++;
          this.reward(rail === 'pop' ? 'Rail pop' : 'Clean slide', rail === 'pop' ? 750 : 600, 25, 'railExit');
        } else if (rail === 'slip') {
          this.combo = 0;
          this.events.push({ text: 'Slipped off', hint: 'Tap against the lean', sound: 'railSlip' });
        } else if (rail === 'early') {
          r.freestyle = new Freestyle();
          r.braceAt = 0;
          this.events.push({
            sound: 'jump',
            impact: 'takeoff',
            power: 0.42,
            text: 'Early exit',
            hint: 'Jump when the end turns gold'
          });
        }
        return;
      }
    }
    if (!r.air) {
      const { kicker, pop } = takeoff(r, d0, human && input.jump);
      if ((pop || kicker) && !r.stun) {
        r.butter.cancel();
        if (human && kicker) this.freshOllie = true;
        r.freestyle = new Freestyle();
        launch(r, kicker, pop);
        if (human)
          this.events.push({
            sound: 'jump',
            text: r.extraPop ? 'Big air' : undefined,
            impact: 'takeoff',
            power: r.extraPop ? 1 : r.flight > 1 ? 0.72 : 0.4,
            pan: r.edge * 0.5
          });
      } else {
        r.y = height(r.x, r.d);
        r.vy = (r.y - y0) / STEP;
      }
    }
    if (r.air) {
      const landed = advanceFlight(r, STEP);
      if (human) r.freestyle.pose(r);
      else if (r.id === 4 && r.progress > 0.32) {
        r.grab = true;
        r.spinDir = 1;
        r.spin = smooth(0.28, 0.93, r.progress);
      }
      if (landed) {
        const landing = land(r);
        if (human && !r.stun) this.touchDown(r, landing);
        r.air = r.spin = r.spinDir = r.clearance = 0;
        r.grab = r.brace = false;
      }
    }
    for (const h of this.hazards) {
      if (h.d < d0 - 3) continue;
      if (h.d > r.d + 3) break;
      const dx = r.x - h.x;
      if (h.kind === 'rock' && r.clearance > h.r * 1.1) continue;
      if (!r.immune && Math.hypot(dx, r.d - h.d) < h.r + 0.32) this.wreck(r, dx >= 0 ? 1 : -1);
      else if (human && !r.immune && !r.air && h.d >= d0 && h.d < r.d && Math.abs(dx) < h.r + 1.35) {
        this.reward('Close call', 120, 8, 'nearMiss');
      }
    }
    if (human) {
      const charge = this.carving.step(r, STEP, input.brake || !!r.butter.elapsed);
      if (charge) {
        this.meter = Math.min(100, this.meter + charge);
        this.events.push({ sound: 'carveLink' });
      }
      for (const g of gates) {
        if (g.d < d0 || g.d >= r.d) continue;
        if (!r.stun && Math.abs(g.x - r.x) < g.half) {
          this.passed.add(g.d);
          this.gateCount++;
          this.freshOllie = true;
          if (this.carving.gate(r.x - g.x)) {
            this.carvedGates++;
            this.reward('Carved gate', 300, 17, 'pickupWax');
          } else this.reward('Gate ' + this.gateCount, 150, 12, 'pickupWax');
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
    if (input.jump && !p.stun && !p.brace && p.canBrace) {
      p.brace = true;
      p.braceAt = p.air;
    }
    if (p.air && !p.stun && p.freestyle.step(p, input)) this.events.push({ sound: 'flowStep' });
    if (input.hit && !p.air && !p.stun && !p.grind && !p.cooldown) {
      const r = this.target;
      if (r) {
        p.cooldown = 1.1;
        const counter = r === this.threat;
        const impact = shoulderCheck(p, r, counter);
        this.lastCheck = this.time;
        this.lastPower = impact.power;
        this.checkedId = r.id;
        this.checks++;
        if (impact.knockdown) this.knockdowns++;
        if (counter) this.counters++;
        const event = this.reward(
          impact.label,
          counter ? 400 : Math.round(140 + impact.power * 150),
          18,
          counter ? 'counter' : 'shove'
        );
        event.impact = 'check';
        event.knockdown = impact.knockdown;
        event.power = impact.power;
        event.pan = impact.side * 0.7;
        event.hint = r.name + (impact.knockdown ? '  ·  Caught an edge' : '');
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
      input.boost &&
      !input.brake &&
      !p.stun &&
      !p.air &&
      !p.grind &&
      this.meter > 0 &&
      (wasBoost || this.meter >= 12);
    if (!wasBoost && this.boosting) this.events.push({ sound: 'boostStart' });
    const slip =
      !p.stun &&
      !p.air &&
      !p.grind &&
      this.racers.some(
        (r) => r.id && !r.finish && !r.stun && r.d - p.d > 1.3 && r.d - p.d < 11 && Math.abs(p.x - r.x) < 1.55
      );
    this.draft = damp(this.draft, slip ? 1 : 0, 4);
    this.meter = clamp(this.meter + STEP * (this.boosting ? -36 : this.draft * 8), 0, 100);
    for (const r of this.racers) if (!r.finish) this.move(r, input);
    const brush = brushes(this, STEP, input.steer);
    p.braceLoad = damp(p.braceLoad, p.contact.bracing ? 1 : 0, p.contact.bracing ? 19 : 9);
    if (brush) this.events.push({ sound: 'land', impact: 'brush', power: brush, pan: -p.contact.kick });
    if (p.d >= (this.splits.length + 1) * 1200) this.splits.push(this.time);
    this.topSpeed = Math.max(this.topSpeed, p.speed);
    if (!this.safe && !this.threat && p.cooldown < 0.3 && !p.stun && !p.air && !p.immune && this.target) {
      this.threat = this.target;
      this.warning = windup(this.threat);
      this.events.push({ sound: 'rivalWarning' });
    }
    if (this.threat) {
      this.warning = dec(this.warning);
      const r = this.threat;
      if (r.stun || r.finish || r.immune) {
        this.threat = null;
        p.contact.clearBrace();
        this.safe = 3;
      } else if (!this.warning) {
        if (!p.air && !p.stun && !r.air && this.target === r && r.contact.inRange >= 0.26) {
          const impact = shoulderCheck(r, p, false);
          p.butter.cancel();
          const contact = {
            impact: 'check' as const,
            knockdown: impact.knockdown,
            power: impact.power,
            pan: -impact.side * 0.7
          };
          if (impact.braced) {
            this.saves++;
            const event = this.reward('Held line', 80, 4, 'evade');
            Object.assign(event, contact, { hint: 'Braced against ' + r.name });
          } else {
            this.combo = 0;
            this.meter = Math.max(0, this.meter - 10);
            this.events.push({
              ...contact, sound: 'takeHit', hit: true,
              text: impact.knockdown ? 'Caught an edge' : 'Body check',
              hint: r.name
            });
          }
        } else if (!p.stun) this.reward('Evade', 100, 5, 'evade');
        this.threat = null;
        p.contact.clearBrace();
        this.safe = 4;
      }
    }
  }
}
