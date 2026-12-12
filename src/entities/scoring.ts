import {
  COLLISION_LANE_FRACTION,
  JUMP_AIRTIME_EXTENDED_MS,
  JUMP_AIRTIME_MS,
  MAX_SPEED,
  ICE_NEAR_MISS_MULTIPLIER,
  NEAR_MISS_MAX_LANE_DISTANCE,
  NEAR_MISS_MIN_SPEED_FACTOR,
  PAR_TIME,
  POINTS
} from '../config';
import { AIRider } from './aiRider';
import { CollisionSystem } from './collision';
import { CombatSystem } from './combat';
import { Obstacle, obstacleLaneFraction } from './obstacle';
import type { GrudgeTracker } from '../progression/grudge';
import { Player } from './player';
import type { Surface } from '../track/segment';

/** Full score breakdown for the Result screen (design-spec §4.7). */
export interface ScoreBreakdown {
  combatHitCount: number;
  combatHitPoints: number;
  knockoutCount: number;
  knockoutPoints: number;
  /** Cup only: one-time bonus for knocking down a rival you had a score to settle with. */
  settledCount: number;
  settledPoints: number;
  brushCount: number;
  brushPoints: number;
  /** Directional shoves (G / L): 100 each, plus any knockout they cause. */
  pushCount: number;
  pushPoints: number;
  nearMissCount: number;
  nearMissPoints: number;
  perfectGrabs?: number;
  trickJumpCount: number;
  trickJumpPoints: number;
  /** Sum of the event categories above — the running total shown live on
   *  the race HUD before the run ends. */
  eventTotal: number;
  chainBonusPoints: number;
  maxChain: number;
  /** True if the run ended by crossing the finish line; false if wiped out. */
  finished: boolean;
  completionBonus: number;
  finishTimeSeconds: number;
  timeBonus: number;
  /** 1st-5th among the player + 4 rivals (§4.7) — computed and shown even on
   *  a wipeout, just unrewarded there. */
  position: number;
  positionBonus: number;
  total: number;
}

const POSITION_BONUS_BY_PLACE: Record<number, number> = {
  1: POINTS.POSITION_BONUS_FIRST,
  2: POINTS.POSITION_BONUS_SECOND,
  3: POINTS.POSITION_BONUS_THIRD,
  4: POINTS.POSITION_BONUS_FOURTH,
  5: POINTS.POSITION_BONUS_FIFTH
};

/**
 * Tracks running event score (combat, near-miss, trick jumps — §4.7) during
 * a race and computes the full breakdown, including the finish-only
 * completion/time/position bonuses, once the run ends.
 *
 * Owns two kinds of one-shot detection state per §4.7's precise rules:
 *  - Near-miss is evaluated EXACTLY ONCE per obstacle/rider, at the moment
 *    its world-Z crosses the player's — never a continuous per-frame check,
 *    so a dense obstacle row or a rival lingering nearby can't re-trigger it.
 *  - Trick-jump points are awarded once per landing, on the airborne→grounded
 *    transition, for extended launches and grabs over rocks or moguls.
 */
export interface ScoreEvent {
  label: string;
  points: number;
  kind: 'hit' | 'brush' | 'push' | 'knockout' | 'near' | 'trick' | 'settled';
}

const FLOW_WINDOW_MS = 4200;

export class ScoreTracker {
  readonly feedback: ScoreEvent[] = [];
  private chainCount = 0;
  private chainMs = 0;
  private bestChain = 0;
  private chainBonus = 0;
  private combatHitCount = 0;
  private knockoutCount = 0;
  private settledCount = 0;
  private brushCount = 0;
  private pushCount = 0;
  private nearMissCount = 0;
  private nearMissPointsTotal = 0;
  /** Surface under the player this step: a near miss is judged by where the
   *  player is as the obstacle or rival crosses, which on an obstacle is its own
   *  segment's surface. */
  private surface: Surface | undefined;
  private trickJumpCount = 0;
  private clearedFeature = false;
  private interrupted = false;
  landingBoost = 0;
  perfectGrabs = 0;
  private trickJumpPoints = 0;
  private eventPoints = 0;

  private readonly evaluatedObstacles = new Set<Obstacle>();
  private readonly evaluatedRiders = new Set<AIRider>();
  private readonly previousRiderZ = new Map<AIRider, number>();
  private previousPlayerZ: number;
  private previousAirborne: boolean;

  constructor(
    private readonly player: Player,
    private readonly riders: AIRider[],
    private readonly obstacles: Obstacle[],
    private readonly playerCollisions: CollisionSystem,
    private readonly combat: CombatSystem,
    /** Cup only. Absent in Drop In, Daily and Practice, so those never change. */
    private readonly grudge?: GrudgeTracker
  ) {
    this.previousPlayerZ = player.worldZ;
    this.previousAirborne = player.airborne;
    riders.forEach((rider) => this.previousRiderZ.set(rider, rider.worldZ));
  }

  /** Running event-only total (combat + near-miss + trick), for the live HUD
   *  before the run ends — completion/time/position bonuses only exist once
   *  `finalize()` runs. */
  get runningScore(): number {
    return this.eventPoints;
  }

  /**
   * Call once per frame, AFTER this frame's combat resolution, obstacle
   * collision, and pickup collection have all settled (so `wasHit`/combat
   * events reflect final per-frame state).
   */
  get chain(): number { return this.chainCount; }
  get chainRemaining(): number { return this.chainMs / FLOW_WINDOW_MS; }

  update(deltaMs = 1000 / 60, surface?: Surface): void {
    this.feedback.length = 0;
    this.landingBoost = 0;
    if (this.player.airborne && !this.cleanRiding) this.interrupted = true;
    this.surface = surface;
    this.chainMs = Math.max(0, this.chainMs - deltaMs);
    if (this.chainMs === 0 || !this.cleanRiding) {
      this.chainCount = 0;
      this.chainMs = 0;
    }
    this.drainCombatEvents();
    this.checkNearMisses();
    this.checkTrickJumpLanding();
    this.previousPlayerZ = this.player.worldZ;
    for (const rider of this.riders) {
      this.previousRiderZ.set(rider, rider.worldZ);
    }
  }

  /**
   * Deliberate attack = 250, directional shove = 100, passive body check = 50, knockout = 500 ON TOP
   * of whichever caused it (§4.7). All three arrive as separate events from
   * `CombatSystem`, so summing them is all that is needed.
   *
   * Note the explicit `brush` branch. This used to be `if (hit) … else
   * { knockout }`, so adding a third event type without restructuring would
   * have silently scored every body check as a 500-point knockout.
   */
  private drainCombatEvents(): void {
    for (const event of this.combat.events) {
      const rivalId = `rival-${this.riders.indexOf(event.rider)}`;
      if (event.type === 'hit') {
        this.grudge?.hit(rivalId);
        this.combatHitCount++;
        this.award('hit', 'CLEAN HIT', POINTS.COMBAT_HIT);
      } else if (event.type === 'push') {
        this.pushCount++;
        this.award('push', 'SHOVE', POINTS.PUSH);
      } else if (event.type === 'brush') {
        this.brushCount++;
        this.award('brush', 'BODY CHECK', POINTS.COMBAT_BRUSH);
      } else {
        this.knockoutCount++;
        const name = (event.rider.params.name ?? event.rider.personalityName).toUpperCase();
        const settled = this.grudge?.knockdown(rivalId) ?? false;
        this.award('knockout', `KNOCKOUT · ${name}`, POINTS.KNOCKOUT);
        if (settled) {
          // Flat bonus: no flow bonus on top and it does not extend the chain.
          this.settledCount++;
          this.eventPoints += POINTS.SETTLED;
          this.feedback.push({ kind: 'settled', label: `SETTLED · ${name}`, points: POINTS.SETTLED });
        }
      }
    }
    this.combat.events.length = 0;
  }

  private checkNearMisses(): void {
    const playerZ = this.player.worldZ;
    // A collision/recoil frame cannot also be presented as clean riding.
    // Still evaluate crossings below so recovery cannot award them later.
    const speedOk = this.cleanRiding && this.player.speed >= NEAR_MISS_MIN_SPEED_FACTOR * MAX_SPEED;
    const playerLane = this.player.laneIndex;

    for (const obstacle of this.obstacles) {
      if (this.evaluatedObstacles.has(obstacle)) {
        continue;
      }
      // Obstacles are static, so crossing is one-sided: the player advances
      // from before it to at-or-past it.
      if (!(this.previousPlayerZ < obstacle.z && playerZ >= obstacle.z)) {
        continue;
      }
      this.evaluatedObstacles.add(obstacle); // evaluated now, regardless of outcome below
      if (this.player.airborne && obstacle.kind !== 'tree' && !this.playerCollisions.wasHit(obstacle) &&
          Math.abs(obstacleLaneFraction(obstacle) - this.player.laneOffsetFraction) <= COLLISION_LANE_FRACTION) {
        this.clearedFeature = true;
      }
      if (!speedOk) {
        continue;
      }
      // A tree chute's wall trees pay nothing: riding between them is not a close call, it is the
      // course (a tree every second segment would otherwise be 10-15 near misses a pass).
      if (obstacle.wall) {
        continue;
      }
      if (this.playerCollisions.wasHit(obstacle)) {
        continue; // a real hit isn't a "near" miss
      }
      if (Math.abs(obstacle.lane - playerLane) > NEAR_MISS_MAX_LANE_DISTANCE) {
        continue;
      }
      this.awardNearMiss();
    }

    for (const rider of this.riders) {
      const prevRiderZ = this.previousRiderZ.get(rider) ?? rider.worldZ;
      if (this.evaluatedRiders.has(rider)) {
        continue;
      }
      // Both entities move, so crossing is a sign change in (riderZ - playerZ).
      const prevSign = Math.sign(prevRiderZ - this.previousPlayerZ);
      const currSign = Math.sign(rider.worldZ - playerZ);
      // Reaching exact equality counts as the crossing. Skipping both a
      // current and a previous zero loses a pass spread over three frames:
      // ahead -> equal -> behind. The evaluated set keeps the tie one-shot.
      if (prevSign === 0 || prevSign === currSign) {
        continue;
      }
      this.evaluatedRiders.add(rider);
      if (!speedOk || rider.wipedOut) {
        continue;
      }
      // Same-lane rider encounters are always combat's job (§4.6), never a
      // peaceful pass — a near miss is specifically the ADJACENT-lane graze.
      if (Math.abs(rider.laneIndex - playerLane) !== NEAR_MISS_MAX_LANE_DISTANCE) {
        continue;
      }
      this.awardNearMiss();
    }
  }

  private get cleanRiding(): boolean {
    return !this.player.wipedOut && !this.player.tumbling && !this.player.heavyCrashing &&
      !this.player.stumbling && !this.player.hitReacting;
  }

  private award(kind: ScoreEvent['kind'], label: string, points: number): void {
    let bonus = 0;
    if (this.cleanRiding) {
      this.chainCount++;
      this.bestChain = Math.max(this.bestChain, this.chainCount);
      this.chainMs = FLOW_WINDOW_MS;
      // Every four clean events raises the bonus, capped at +50%. Crashes and
      // a quiet 4.2-second stretch break the chain; category math stays explicit.
      bonus = Math.round(points * Math.min(2, Math.floor((this.chainCount - 1) / 4)) * 0.25);
    }
    // Combat can deliver a legitimate delayed knockout on the same frame as
    // our own collision. Keep its base reward without reviving a broken flow.
    this.chainBonus += bonus;
    this.eventPoints += points + bonus;
    this.feedback.push({ kind, label, points: points + bonus });
  }

  private awardNearMiss(): void {
    this.nearMissCount++;
    // Ice pays double (the boost gain for a near miss stays what it was).
    const onIce = this.surface === 'ice';
    const points = POINTS.NEAR_MISS * (onIce ? ICE_NEAR_MISS_MULTIPLIER : 1);
    this.nearMissPointsTotal += points;
    this.award('near', onIce ? 'CLOSE CALL · ICE x2' : 'CLOSE CALL', points);
  }

  /** A flat jump can teach timing, but cannot farm score or extend Flow.
   * Big air still pays the original stomp bonus without a grab. */
  private checkTrickJumpLanding(): void {
    const p = this.player;
    if (this.previousAirborne && !p.airborne) {
      const grab = this.interrupted ? null : p.grab;
      if (this.cleanRiding && (p.extendedJump || (grab && this.clearedFeature))) {
        const extra = Math.floor((JUMP_AIRTIME_EXTENDED_MS - JUMP_AIRTIME_MS) / 250);
        let points = p.extendedJump ? POINTS.TRICK_JUMP + extra * POINTS.TRICK_JUMP_EXTRA_PER_QUARTER_SECOND : 0;
        let label = 'STOMPED IT';
        if (grab) {
          const perfect = p.timing === 'perfect';
          if (perfect) this.perfectGrabs++;
          points += perfect ? 200 : 100;
          this.landingBoost = perfect ? 15 : 5;
          label = (perfect ? 'PERFECT ' : '') + grab.toUpperCase() + ' GRAB';
        }
        this.trickJumpCount++;
        this.trickJumpPoints += points;
        this.award('trick', label, points);
      } else if (this.cleanRiding && grab && p.timing === 'perfect') {
        this.landingBoost = 5;
      }
      this.clearedFeature = this.interrupted = false;
    }
    this.previousAirborne = p.airborne;
  }

  /**
   * Computes the full breakdown once the run ends. `finished` = crossed the
   * finish line (completion/time/position bonuses apply); false = wiped out
   * (event points only kept — §4.7). `position` is still included either way
   * for display, just unrewarded on a wipeout. `elapsedRaceMs` MUST be
   * race-elapsed time (e.g. `time - raceStartMs`) — it's compared against the
   * fixed `PAR_TIME` constant below, so a caller passing Phaser's raw
   * `update(time, ...)` clock (shared globally across every scene, never
   * reset on a scene restart) would silently zero the time bonus after the
   * very first race.
   */
  finalize(finished: boolean, elapsedRaceMs: number, position: number): ScoreBreakdown {
    const finishTimeSeconds = elapsedRaceMs / 1000;
    const completionBonus = finished ? POINTS.COMPLETION_BONUS : 0;
    const timeBonus = finished ? Math.max(0, PAR_TIME - finishTimeSeconds) * POINTS.TIME_BONUS_PER_SECOND_UNDER_PAR : 0;
    const positionBonus = finished ? (POSITION_BONUS_BY_PLACE[position] ?? 0) : 0;
    const eventTotal = this.eventPoints;

    return {
      combatHitCount: this.combatHitCount,
      combatHitPoints: this.combatHitCount * POINTS.COMBAT_HIT,
      knockoutCount: this.knockoutCount,
      knockoutPoints: this.knockoutCount * POINTS.KNOCKOUT,
      settledCount: this.settledCount,
      settledPoints: this.settledCount * POINTS.SETTLED,
      brushCount: this.brushCount,
      brushPoints: this.brushCount * POINTS.COMBAT_BRUSH,
      pushCount: this.pushCount,
      pushPoints: this.pushCount * POINTS.PUSH,
      nearMissCount: this.nearMissCount,
      nearMissPoints: this.nearMissPointsTotal,
      perfectGrabs: this.perfectGrabs,
      trickJumpCount: this.trickJumpCount,
      trickJumpPoints: this.trickJumpPoints,
      eventTotal,
      chainBonusPoints: this.chainBonus,
      maxChain: this.bestChain,
      finished,
      completionBonus,
      finishTimeSeconds,
      timeBonus,
      position,
      positionBonus,
      total: eventTotal + completionBonus + timeBonus + positionBonus
    };
  }
}

interface StandingEntry {
  isPlayer: boolean;
  worldZ: number;
  /** null = still racing or wiped out before finishing. */
  finishTimeMs: number | null;
  wipedOut: boolean;
}

function compareStandings(a: StandingEntry, b: StandingEntry): number {
  const aFinished = a.finishTimeMs !== null;
  const bFinished = b.finishTimeMs !== null;
  if (aFinished !== bFinished) {
    return aFinished ? -1 : 1; // any finisher outranks any non-finisher
  }
  if (aFinished) {
    return a.finishTimeMs! - b.finishTimeMs!; // earlier finish = better
  }
  // Neither has finished: a still-racing entry outranks a wiped-out one
  // regardless of how far the wiped-out one got before crashing (a DNF
  // never counts as "ahead" of someone still actively racing toward the
  // line) — only compare raw world-Z within the same wipedOut/still-racing
  // tier.
  if (a.wipedOut !== b.wipedOut) {
    return a.wipedOut ? 1 : -1;
  }
  return b.worldZ - a.worldZ; // further along = better
}

/**
 * Race position (1st-5th) among the player + 4 rivals (§4.7), by actual
 * finish order for anyone who's finished; for anyone who hasn't, a
 * still-racing entry outranks a wiped-out (DNF) one, and ties within each of
 * those tiers break by raw progress (world-Z). Call this exactly once, at the
 * instant the player's own run ends (finish or wipeout) — the position is
 * "frozen" simply because nothing else in the world keeps moving after
 * `RaceScene` stops simulating.
 */
export function computePlayerPosition(player: Player, riders: AIRider[], playerFinishTimeMs: number | null): number {
  const entries: StandingEntry[] = [
    { isPlayer: true, worldZ: player.worldZ, finishTimeMs: playerFinishTimeMs, wipedOut: player.wipedOut },
    ...riders.map((rider) => ({
      isPlayer: false,
      worldZ: rider.worldZ,
      finishTimeMs: rider.finishTimeMs,
      wipedOut: rider.wipedOut
    }))
  ];
  entries.sort(compareStandings);
  return entries.findIndex((entry) => entry.isPlayer) + 1;
}
