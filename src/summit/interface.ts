import css from './style.css?inline';
import { gates, LENGTH, section, START_ALTITUDE } from './course';
import type { SummitRun } from './run';
import { Vector3, type Camera } from 'three';

const formatTime = (sec: number) => {
  const hundredths = Math.round(sec * 100);
  return Math.floor(hundredths / 6000) + ':' + ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0');
};
const points = (n: number) => Math.round(n).toLocaleString('en-US');
const touch = matchMedia('(pointer:coarse),(max-width:700px)').matches;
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
          <i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div></div>
      <div class="stats"><div class="clockbox glass"><div><small id="gates"></small>
        <div class="points"></div></div></div><button id="pause" aria-label="Pause"></button></div>
    </div>
    <div class="pace glass"><strong id="speed"></strong> KM/H
      <div class="trackrow"><span id="energy">Boost</span><span id="percent"></span></div>
      <div class="bar"><div class="fill" id="charge"></div></div></div>
    <div class="callout" hidden><span></span> <b></b><small></small></div>
    <div class="tip" hidden></div><div class="count"></div><div class="target" hidden></div>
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
      <div class="actions"><button id="sound"></button><button id="music"></button><button id="back">Base camp</button></div>
    </div>
    <div class="pitch">
      <small id="eyebrow"></small><h1></h1><p></p>
      <div class="buttons"><button class="primary"></button><button id="retry" hidden>Restart</button><button id="replay" hidden>Best moment</button></div>
      <div class="repeat"></div>
    </div>
    <div class="hintbar"></div>
  </div>`;

export type Screen = 'ready' | 'race' | 'paused' | 'result' | 'replay';
export class Interface {
  readonly root = document.createElement('div');
  readonly get = (query: string) => this.root.querySelector<HTMLElement>(query)!;
  readonly canvas: HTMLCanvasElement;
  private readonly pos = new Vector3();
  private until = 0;
  private hitAt = -5;
  private lastGate = -1;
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
    str(
      this.get('#eyebrow'),
      over
        ? formatTime(r.time) + '   /   ' + points(r.score) + ' pts'
        : pause
          ? 'Race paused'
          : points(START_ALTITUDE) + ' m   /   Alpine circuit'
    );
    this.get('h1').innerHTML = over
      ? ['', '1st', '2nd', '3rd', '4th', '5th'][r.rank] + ' <em>Place</em>'
      : pause
        ? 'Hold <em>up</em>'
        : 'Summit <em>3D</em>';
    str(
      this.get('.pitch p'),
      over
        ? r.gateCount +
            ' gates  ·  ' +
            r.grabs +
            ' grabs  ·  ' +
            r.checks +
            ' checks  ·  ' +
            Math.round(r.topSpeed * 3.6) +
            ' km/h peak'
        : pause
          ? 'Hit a nearby rival to counter. Hold a direction and grab early off a ramp to spin.'
          : 'Five riders. 1.2 km of open mountain. Thread the orange gates for boost and launch between the blue lines.'
    );
    str(this.get('.primary'), over ? 'Ride again' : pause ? 'Resume' : 'Drop in  ›');
    str(
      this.get('.repeat'),
      best ? 'Best score   /   ' + points(best) : touch ? 'Tap Drop in to race' : 'Enter to start'
    );
    if (!pause) {
      this.until = 0;
      this.hitAt = -5;
      this.lastGate = -1;
    }
  }
  cue(r: SummitRun) {
    for (const e of r.events) {
      if (e.hit) this.hitAt = r.time;
      if (!e.text) continue;
      this.until = r.time + 1.03;
      str(this.get('.callout span'), e.text);
      str(this.get('.callout b'), e.points ? '+' + points(e.points) : '');
      str(this.get('.callout small'), e.hint ?? (r.combo > 1 && e.points ? r.combo + ' × Flow' : ''));
    }
  }
  update(r: SummitRun, cam: Camera, count: number, reduced: boolean) {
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
      r.boosting ? 'Boosting' : p.tuck > 0.6 ? 'Tuck' : r.draft > 0.55 ? 'Drafting' : p.powder ? 'Powder' : 'Boost'
    );
    this.get('.pace').classList.toggle('hot', r.boosting || r.draft > 0.55);
    this.get('#charge').style.transform = 'scaleX(' + r.meter / 100 + ')';
    str(this.get('.count'), count > 0 ? String(Math.ceil(count)) : t < 0.5 ? 'Go!' : '');
    this.get('.callout').hidden = this.until < t || count > 0 || !this.until;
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
    let msg = '';
    if (count > 0) msg = 'Ride through orange gates to charge boost';
    else if (p.stun) msg = 'Recovering';
    else if (p.canBrace) msg = p.brace ? 'Knees bent  /  Ready to land' : jump + ' to stomp the landing';
    else if (p.air)
      msg = p.grab
        ? p.spinDir
          ? '360  +  Tail grab'
          : 'Indy grab'
        : p.progress < 0.79
          ? p.flight > 1 && p.progress < 0.53
            ? (touch ? 'Steer + Grab' : 'Steer + F') + ' for a 360'
            : (touch ? 'Tap Grab' : 'F') + ' in the air'
          : '';
    else if (r.threat)
      msg = (target === r.threat && !p.cooldown ? action + ' to counter' : 'Carve away') + '  /  ' + r.threat.name;
    else if (lip && lip.d - p.d < 17 && Math.abs(lip.x - p.x) < 3.2)
      msg = lip.d - p.d < 3.8 ? jump + ' now!' : 'Jump at the lip for extra air';
    else if (target && !p.cooldown && t > 0.5) msg = action + '  /  Check ' + target.name;
    else if (r.draft > 0.55) msg = 'Slipstream  /  Charging boost';
    else if (p.powder) msg = 'Deep powder  /  Carve ' + (p.u > 0 ? 'left' : 'right');
    else if (r.time < 5.3) msg = touch ? 'Hold ‹ › to carve' : 'A D  /  Carve toward the gates';
    else if (!r.boosting && r.meter >= 60) msg = touch ? 'Hold Boost' : 'Hold Shift to boost';
    const tip = this.get('.tip');
    tip.hidden = !msg;
    str(tip, msg);
    tip.classList.toggle('alert', !!r.threat && !p.air);
    str(
      this.get('[data-key=hit]'),
      p.air ? 'Grab' : r.threat && r.threat === target && !p.cooldown ? 'Counter' : 'Hit'
    );
  }
}
