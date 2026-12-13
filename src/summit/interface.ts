import css from './style.css?inline';
import { timeToLand } from './Flight';
import { windup } from './Rivals';
import { rails } from './railsModel';
import { stars, formatTime } from './TrailMap';
import { goals, readBook } from './Progress';
import { activeTrail, gates, LENGTH, sprint, section } from './course';
import type { SummitRun, Racer } from './run';
import { Vector3, type Camera } from 'three';

const points = (n: number) => Math.round(n).toLocaleString('en-US');
export const touch = matchMedia('(pointer:coarse),(max-width:700px)').matches;
const str = (el: HTMLElement, t: string) => {
  if (el.textContent !== t) el.textContent = t;
};
const markup = `
  <canvas aria-label="Summit 3D snowboard race"></canvas>
  <div class="hud" hidden>
    <div class="racebar">
      <div class="clockbox glass"><div class="rank"><b id="place">5</b><span> / 5</span></div>
        <div><small>Time</small><div class="time"></div></div></div>
      <div class="trackbox glass"><div class="trackrow"><span id="section"></span><span id="distance"></span></div>
        <div class="bar"><div class="fill" id="progress"></div>
          ${sprint ? '<i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i>' : '<i style="left:33.333%"></i><i style="left:66.666%"></i>'}</div></div>
      <div class="stats"><div class="clockbox glass"><div><small id="gates"></small>
        <div class="points"></div></div></div><button id="pause" aria-label="Pause"></button></div>
    </div>
    <div class="balance glass" hidden>
      <div class="trackrow"><span id="balanceLabel"></span><span id="railLength"></span></div>
      <div class="balance-track"><i></i></div>
      <div class="rail-progress"><i></i></div>
    </div>
    <div class="air-panel glass" hidden>
      <div class="trackrow"><span id="comboName"></span><span id="altimeter"></span></div>
      <div class="touchdown"><i></i></div>
    </div>
    <div id="split" class="glass" hidden></div>
    <div id="ghostGap"  class="glass" hidden></div>
    <div class="pace glass"><strong id="speed"></strong> KM/H
      <div class="trackrow"><span id="energy">Boost</span><span id="percent"></span></div>
      <div class="bar"><div class="fill" id="charge"></div></div></div>
    <div class="callout" hidden><span></span> <b></b><small></small></div>
    <div class="tip" hidden><span></span><i></i></div><div class="count"></div><div class="target" hidden></div>
    <div class="touch">
      <div class="actions"><button data-key="left" class="arrow" aria-label="Carve left">‹</button><button data-key="right" class="arrow" aria-label="Carve right">›</button></div>
      <div class="actions"><button data-key="boost">Boost</button>
        <button data-key="jump">Jump</button><button data-key="hit">Hit</button></div>
    </div>
    <div class="flash"></div>
  </div>
  <div class="screening" hidden>
    <div class="glass"><small>Slow motion</small><span id="moment"></span></div>
    <button id="return">Results</button>
  </div>
  <div class="pane">
    <div class="top">
      <div class="mark"><i></i>Black Diamond Brawl</div>
      <div class="actions"><button id="manual" aria-haspopup="dialog">Tricks</button><button id="sound"></button><button id="music"></button><button id="back">Base camp</button></div>
    </div>
    <div class="pitch">
      <small id="eyebrow"></small><h1></h1>
      <button id="map" aria-haspopup="dialog"><span></span><span class="stars"></span><b>Trail map ›</b></button>
      <p></p>
      <div class="buttons"><button class="primary"></button><button id="retry" hidden>Restart</button><button id="replay" hidden>Best moment</button></div>
      <div class="repeat"></div>
      <button id="ghostMode" hidden></button>
    </div>
    <div class="hintbar"></div>
  </div>
  <dialog aria-labelledby="trailheading" id="trailMap" role="dialog" aria-modal="true"></dialog>`;

export type Screen = 'ready' | 'race' | 'paused' | 'result' | 'replay';
export class Interface {
  readonly root = document.createElement('div');
  readonly get = (query: string) => this.root.querySelector<HTMLElement>(query)!;
  readonly canvas: HTMLCanvasElement;
  private readonly pos = new Vector3();
  private until = 0;
  private trickUntil = 0;
  private hitAt = -5;
  private lastGate = -1;
  book = readBook(null, null);
  earned = 0;
  faster = false;
  ghostOn = true;
  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
    this.root.id = 'summit';
    this.root.innerHTML = markup;
    document.querySelector('#app')!.append(this.root);
    this.canvas = this.root.querySelector('canvas')!;
    this.get('.hintbar').innerHTML = touch
      ? '<span><b>Hold ‹ ›</b>Carve</span><span><b>Both</b>Brake</span><span><b>Jump</b>At the lip</span><span><b>Hit</b>Check / grab</span><span><b>Boost</b>Tuck</span>'
      : '<span><b>A D / ← →</b>Carve</span><span><b>↓</b>Brake</span><span><b>Space</b>Jump</span><span><b>F</b>Check / grab</span><span><b>Shift</b>Boost / tuck</span><span><b>Esc</b>Pause</span>';
  }
  show(screen: Screen, r: SummitRun, best: number) {
    this.get('.pane').hidden = screen === 'race' || screen === 'replay';
    this.get('.screening').hidden = screen !== 'replay';
    this.get('#replay').hidden = screen !== 'result';
    this.get('.hud').hidden = screen !== 'race';
    this.get('#retry').hidden = screen !== 'paused';
    if (screen === 'race' || screen === 'replay') return;
    const over = screen === 'result',
      pause = screen === 'paused';
    const record = this.book[activeTrail.id];
    const complete = record.stars === 7;
    const latest = goals[activeTrail.id].filter((_, i) => this.earned & (1 << i));
    this.get('.pitch').dataset.mode = screen;
    str(
      this.get('#eyebrow'),
      over
        ? formatTime(r.time) + '   /   ' + points(r.score) + ' pts' + (this.faster ? '   /   Best time' : '')
        : pause
          ? 'Race paused'
          : (sprint ? '1.2 km sprint' : '3.6 km full run') + '   /   ' + activeTrail.difficulty
    );
    this.get('h1').innerHTML = over
      ? ['', '1st', '2nd', '3rd', '4th', '5th'][r.rank] + ' <em>Place</em>'
      : pause
        ? 'Hold <em>up</em>'
        : 'Summit <em>3D</em>';
    this.get('#map').hidden = pause;
    str(this.get('#map span'), activeTrail.name);
    this.get('#map .stars').innerHTML = stars(record.stars);
    this.get('#map').setAttribute('aria-label', activeTrail.name + ', open trail map');
    const briefing = r.player.grind
      ? 'Tap against the lean. Jump in the gold zone for a rail pop.'
      : r.player.air
        ? 'Grab and flip early. Tap Jump in the gold zone to stick the landing.'
        : 'Carve into a check for more power. Dodge or counter when the warning turns red.';
    str(
      this.get('.pitch p'),
      over
        ? r.gateCount + ' gates  ·  ' + r.grinds + ' rails  ·  ' + r.grabs + ' grabs  ·  ' + r.checks + ' checks'
        : pause
          ? briefing
          : activeTrail.description + ' Ride cyan rails or take the blue jumps.'
    );
    str(this.get('.primary'), over ? 'Ride again' : pause ? 'Resume' : 'Drop in  ›');
    const goal = goals[activeTrail.id].find((_, i) => !(record.stars & (1 << i)));
    const progress = complete ? 'All three stars earned' : 'Next star   /   ' + goal?.label;
    const score = best ? 'Best score   /   ' + points(best) : '';
    const reward =
      latest.length === 1
        ? 'Star earned   /   ' + latest[0].label
        : latest.length + ' stars earned   /   ' + (complete ? 'Trail complete' : 'See trail map');
    const status = goals[activeTrail.id]
      .map((g, i) => (record.stars & (1 << i) ? '★ ' + g.label : g.progress(r)))
      .join('  ·  ');
    const recap = over && r.bestTrick ? 'Best trick  /  ' + r.bestTrick + '  +' + points(r.trickPoints) : '';
    str(this.get('.repeat'), over && latest.length ? reward : pause ? status : recap || score || progress);
    this.get('#ghostMode').hidden = !record.time || pause;
    str(
      this.get('#ghostMode'),
      (record.seed !== r.seed ? 'Race best ghost' : this.ghostOn ? 'Ghost on' : 'Ghost off') +
        '  /  ' +
        formatTime(record.time)
    );
    if (!pause) {
      this.until = 0;
      this.trickUntil = 0;
      this.hitAt = -5;
      this.lastGate = -1;
    }
  }
  cue(r: SummitRun) {
    for (const e of r.events) {
      if (e.hit) this.hitAt = r.time;
      if (!e.text) continue;
      // Keep a landed combo readable if a gate or check follows immediately.
      if (r.time < this.trickUntil && !e.hit) {
        if (e.impact === 'check')
          str(this.get('.callout small'), e.text + '  +' + points(e.points ?? 0) + '   /   ' + e.hint);
        continue;
      }
      if (e.sound === 'trickLand' && r.player.flight > 1) this.trickUntil = r.time + 0.78;
      this.until = r.time + 1.03;
      str(this.get('.callout span'), e.text);
      str(this.get('.callout b'), e.points ? '+' + points(e.points) : '');
      str(this.get('.callout small'), e.hint ?? (r.combo > 1 && e.points ? r.combo + ' × Flow' : ''));
    }
  }
  update(r: SummitRun, cam: Camera, count: number, reduced: boolean, ghost?: Racer) {
    const p = r.player,
      t = r.time;
    str(this.get('#place'), String(r.rank));
    str(this.get('.time'), formatTime(t));
    str(this.get('#section'), section(p.d).label);
    str(this.get('#distance'), Math.max(0, Math.ceil(LENGTH - p.d)) + ' m');
    this.get('#progress').style.transform = 'scaleX(' + p.d / LENGTH + ')';
    if (this.lastGate !== r.gateCount) {
      str(this.get('#gates'), r.gateCount + ' / ' + gates.length + ' gates');
      this.lastGate = r.gateCount;
    }
    str(this.get('.points'), points(r.score));
    str(this.get('#speed'), String(t ? Math.round(p.speed * 3.6) : 0));
    str(this.get('#percent'), Math.floor(r.meter) + '%');
    str(
      this.get('#energy'),
      p.grind
        ? 'Rail slide'
        : r.carving.pulse > 0
          ? 'Linked × ' + r.carving.chain
          : r.boosting
            ? 'Boosting'
            : p.tuck > 0.6
              ? 'Tuck'
              : r.draft > 0.55
                ? 'Drafting'
                : p.powder
                  ? 'Powder'
                  : 'Boost'
    );
    this.get('.pace').classList.toggle('hot', r.boosting || r.draft > 0.55 || r.carving.pulse > 0);
    this.get('#charge').style.transform = 'scaleX(' + r.meter / 100 + ')';
    str(this.get('.count'), count > 0 ? String(Math.ceil(count)) : t < 0.5 ? 'Go!' : '');
    this.get('.callout').hidden = !!p.grind || this.until < t || count > 0 || !this.until;
    if (!reduced) this.get('.flash').style.opacity = String(Math.max(0, 1 - (t - this.hitAt) * 3));
    const target = r.target,
      mark = this.get('.target');
    mark.hidden = true;
    if (target && !p.air && !p.stun && !p.cooldown && t > 0.5) {
      this.pos.set(target.x, target.y + 1.95, -target.d).project(cam);
      if (this.pos.y > -0.7 && this.pos.y < 0.62 && Math.abs(this.pos.x) < 0.83 && Math.abs(this.pos.x) > 0.095) {
        mark.hidden = false;
        mark.style.left = (1 + this.pos.x) * 50 + '%';
        mark.style.top = (1 - this.pos.y) * 50 + '%';
        str(mark, target.name);
      }
    }
    const action = touch ? 'Tap Hit' : 'F';
    const jump = touch ? 'Tap Jump' : 'Space';
    const lip = r.nextLip;
    const clock = this.get('#ghostGap');
    clock.hidden = !ghost || !!count || t < 0.7;
    if (ghost) {
      const gap = Math.round(p.d - ghost.d);
      clock.classList.toggle('ahead', gap > 0);
      str(
        clock,
        ghost.finish
          ? 'Ghost finished'
          : 'vs ghost  /  ' + (gap === 0 ? 'Even' : Math.abs(gap) + ' m ' + (gap > 0 ? 'ahead' : 'behind'))
      );
    }
    const screenTime = r.splits.length ? r.splits[r.splits.length - 1] : 0;
    const split = this.get('#split');
    split.hidden = sprint || !screenTime || t - screenTime > 2.4 || !!(p.air || p.grind || r.threat);
    if (!split.hidden) str(split, 'Split ' + r.splits.length + '  /  ' + formatTime(screenTime));
    const air = this.get('.air-panel');
    const show = p.freestyle;
    const remaining = p.air ? timeToLand(p) : 0;
    const gold = p.canBrace && remaining <= 0.25 && remaining >= 0.06 && !p.brace;
    air.hidden = !(p.air && p.flight > 1 && !p.stun);
    if (!air.hidden) {
      this.get('.callout').hidden = true;
      air.classList.toggle('gold', gold);
      str(this.get('#comboName'), show.shortName || 'Airborne');
      str(this.get('#altimeter'), p.clearance.toFixed(1) + ' m');
      const marker = this.get('.touchdown i');
      marker.style.left = 100 * Math.max(0, 1 - remaining) + '%';
    }
    const balance = this.get('.balance');
    balance.hidden = !p.grind;
    const rail = rails.find((a) => a.start > p.d);
    let msg = '';
    if (count > 0) msg = 'Ride through orange gates to charge boost';
    else if (p.grind) {
      const { progress, sweet, balance: lean } = p.grind;
      const danger = Math.abs(lean) > 0.5;
      balance.classList.toggle('sweet', sweet);
      balance.classList.toggle('danger', danger && !sweet);
      this.get('.balance-track i').style.left = 50 + 48 * lean + '%';
      this.get('.rail-progress i').style.transform = 'scaleX(' + progress + ')';
      str(this.get('#railLength'), Math.floor(progress * (p.grind.rail.end - p.grind.rail.start)) + ' m');
      str(this.get('#balanceLabel'), sweet ? 'Gold zone' : danger ? 'Balance!' : 'Boardslide');
      msg = sweet
        ? jump + ' now  /  Rail pop'
        : danger
          ? 'Tap ' + (lean > 0 ? 'left' : 'right') + ' to balance'
          : 'Keep the marker centred';
    } else if (p.stun) msg = 'Recovering';
    else if (p.air) {
      const grab = touch ? 'Grab' : 'F',
        flip = touch ? 'Flip' : 'B';
      if (p.brace) msg = 'Knees bent  /  Ready to land';
      else if (p.canBrace) msg = gold ? jump + ' now!' : jump + ' in the gold zone';
      else if (p.flight < 1) msg = p.grab ? show.shortName : (touch ? 'Tap Grab' : 'F') + ' in the air';
      else if (show.canFlip(p) && !p.grab) msg = flip + ' to flip  /  Steer + ' + grab + ' to spin';
      else if (show.canSpin(p) && show.turns)
        msg = 'Turn + ' + grab + ' again  /  ' + (show.turns + 1) * 360 + '°';
      else if (show.canGrab(p) && !p.grab) msg = (show.canSpin(p) ? 'Steer + ' : '') + grab + ' to grab';
      else if (show.canGrab(p) && p.grab && show.holds.length < 3) msg = 'Change direction + ' + grab;
      else msg = jump + ' in the gold zone';
    } else if (r.threat)
      msg = (target === r.threat && !p.cooldown ? action + ' to counter' : 'Carve away') + '  /  ' + r.threat.name;
    else if (rail && rail.start - p.d < 26 && Math.abs(rail.x - p.x) < 3.4) msg = 'Ride onto the cyan arrows';
    else if (lip && lip.d - p.d < 17 && Math.abs(lip.x - p.x) < 3.2)
      msg = p.popAt
        ? 'Loaded  /  Ready to pop'
        : lip.d - p.d < Math.max(3.8, p.speed * 0.22)
          ? jump + ' now!'
          : 'Jump at the lip for extra air';
    else if (target && !p.cooldown && t > 0.5) msg = action + '  /  Check ' + target.name;
    else if (r.draft > 0.55) msg = 'Slipstream  /  Charging boost';
    else if (p.powder) msg = 'Deep powder  /  Carve ' + (p.u > 0 ? 'left' : 'right');
    else if (rail && rail.start - p.d < 65 && rail.start - p.d > 22 && p.speed > 12)
      msg = rail.side === 1 ? 'Jump left   /   Rail right' : 'Rail left   /   Jump right';
    else if (r.time < 5.3) msg = touch ? 'Hold ‹ › to carve' : 'A D  /  Carve toward the gates';
    else if (!r.boosting && r.meter >= 60) msg = touch ? 'Hold Boost' : 'Hold Shift to boost';
    const tip = this.get('.tip');
    tip.hidden = !msg;
    str(this.get('.tip span'), msg);
    tip.classList.toggle('gold', gold || !!p.grind?.sweet);
    if (r.threat) this.get('.tip i').style.transform = 'scaleX(' + r.warning / windup(r.threat) + ')';
    this.get('[data-key=jump]').classList.toggle('gold', gold || !!p.grind?.sweet);
    str(this.get('[data-key=jump]'), p.air && p.flight > 1 ? 'Land' : 'Jump');
    const boost = this.get('[data-key=boost]');
    str(boost, p.air && p.flight > 1 ? 'Flip' : 'Boost');
    boost.classList.toggle('available', !!p.air && show.canFlip(p));
    tip.classList.toggle('alert', !!r.threat && !p.air);
    // Preserve the warning side when a rider comes from the blind spot.
    tip.classList.toggle('left', !!r.threat && r.threat.x < p.x);
    str(
      this.get('[data-key=hit]'),
      p.air
        ? show.turns && show.canSpin(p)
          ? (show.turns + 1) * 360 + '°'
          : 'Grab'
        : r.threat && r.threat === target && !p.cooldown
          ? 'Counter'
          : 'Hit'
    );
  }
}
