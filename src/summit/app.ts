import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { getRaceAudio } from '../audio/RaceAudio';
import { flushStorage, getStoredValue, setStoredValue, STORAGE_KEYS } from '../platform/storage';
import { resolveSeed } from '../track/seed';
import { Interface, type Screen } from './interface';
import { STEP, SummitRun, neutral } from './run';
import { Highlights, type Replay } from './Replay';
import { View } from './View';
import { activeTrail, smooth } from './course';
import { PaceGhost, readBook, recordFinish } from './Progress';
import { showTrails, trailLink } from './TrailMap';

export function start() {
  const seed = resolveSeed();
  let run = new SummitRun(seed);
  let reel = new Highlights();
  let replay: Replay | null = null;
  const ui = new Interface();
  const view = new View(ui.canvas, run);
  const audio = getRaceAudio();
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const readProgress = () =>
    readBook(getStoredValue(STORAGE_KEYS.summitTrails), getStoredValue(STORAGE_KEYS.summit));
  ui.book = readProgress();
  const trail = activeTrail.id;
  const dialog = ui.get('#trailMap') as HTMLDialogElement;
  let ghost: PaceGhost | null = null;
  let screen: Screen = 'ready';
  let remaining = 0,
    clock = 0,
    wall = 0,
    finish = 0,
    last = 0;
  let visible = true,
    focused = true,
    native = true;
  const active = () => visible && focused && native && !document.hidden;
  const keys = new Set<string>();
  const pointers = new Map<number, string>();
  const input = neutral();
  let tapLeft = 0,
    tapRight = 0;
  const held = (name: string) => keys.has(name) || Array.from(pointers.values()).includes(name);
  function clear() {
    tapLeft = tapRight = 0;
    keys.clear();
    pointers.clear();
    Object.assign(input, neutral());
    ui.root.querySelectorAll('.held').forEach((btn) => btn.classList.remove('held'));
  }
  function menu(next: Screen) {
    clear();
    screen = next;
    ui.show(screen, run, ui.book[trail].score);
    if (next !== 'race') {
      audio.ride(0);
      audio.grind(0, 0);
      audio.stopMusic();
      audio.cutEffects();
    }
    ui.get('#sound').textContent = audio.isMuted ? 'Sound off' : 'Sound on';
    ui.get('#music').textContent = audio.isMusicOn ? 'Music on' : 'Music off';
  }
  function play(restart = false) {
    if (!active() || (screen === 'race' && !restart)) return;
    audio.unlock();
    if (restart || screen === 'result' || screen === 'ready') {
      run = new SummitRun(seed);
      reel = new Highlights();
      view.reset();
      ui.earned = 0;
      ui.faster = false;
      const previous = ui.book[trail];
      ghost = previous.time && previous.seed === seed && ui.ghostOn ? new PaceGhost(previous) : null;
      finish = 0;
      remaining = 2;
    } else if (!remaining) audio.startMusic();
    last = performance.now();
    clock = 0;
    menu('race');
  }
  function stopReplay() {
    replay = null;
    finish = 1;
    view.reset();
    menu('result');
    view.draw(run, 0, wall, 0, 1);
  }
  function watch() {
    if (screen !== 'result') return;
    replay = reel.play(seed);
    menu('replay');
    view.reset();
    ui.get('#moment').textContent = replay.title;
    last = performance.now();
  }
  function pause() {
    if (screen === 'race') menu('paused');
    else if (screen === 'replay') stopReplay();
  }
  const lifecycle = () => {
    if (!active()) {
      pause();
      clear();
      void flushStorage();
    }
    audio.setActive(active());
    last = performance.now();
  };
  window.addEventListener('blur', () => {
    focused = false;
    lifecycle();
  });
  window.addEventListener('focus', () => {
    focused = true;
    lifecycle();
  });
  window.addEventListener('pagehide', () => {
    visible = false;
    lifecycle();
  });
  window.addEventListener('pageshow', () => {
    visible = focused = true;
    lifecycle();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) focused = true;
    lifecycle();
  });
  if (Capacitor.isNativePlatform()) {
    void App.addListener('appStateChange', (state) => {
      native = state.isActive;
      if (native) focused = true;
      lifecycle();
    });
  }
  menu('ready');
  ui.get('#back').onclick = () => {
    const link = new URL(location.href);
    link.searchParams.delete('summit');
    location.assign(link.href);
  };
  ui.get('#map').onclick = () => showTrails(dialog, ui.book, seed);
  ui.get('#ghostMode').onclick = () => {
    const previous = ui.book[trail];
    if (previous.seed !== seed) location.assign(trailLink(trail, previous.seed));
    else {
      ui.ghostOn = !ui.ghostOn;
      menu(screen);
    }
  };
  ui.get('.primary').onclick = () => play();
  ui.get('#retry').onclick = () => play(true);
  ui.get('#pause').onclick = pause;
  ui.get('#replay').onclick = watch;
  ui.get('#return').onclick = stopReplay;
  ui.get('#music').onclick = () => {
    audio.toggleMusic();
    menu(screen);
  };
  ui.get('#sound').onclick = () => {
    audio.toggle();
    menu(screen);
  };

  function press(key: string) {
    if (screen !== 'race' || remaining > 0 || !active()) return;
    // A tap shorter than a render frame still sets an edge for 100 ms.
    if (key === 'left') {
      tapLeft = 0.1;
      tapRight = 0;
    }
    if (key === 'right') {
      tapRight = 0.1;
      tapLeft = 0;
    }
    if (key === 'hit') input.hit = true;
    if (key === 'jump') input.jump = true;
  }
  const map: Record<string, string> = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'jump',
    KeyW: 'jump',
    ArrowUp: 'jump',
    ShiftLeft: 'boost',
    ShiftRight: 'boost',
    KeyS: 'boost',
    ArrowDown: 'brake',
    KeyF: 'hit',
    KeyK: 'hit',
    KeyG: 'hit'
  };
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return;
    if (dialog.hasAttribute('open')) {
      if (e.code === 'Escape') {
        e.preventDefault();
        ui.get('#closeTrails').click();
        return;
      }
      const options = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-trail]'));
      const index = options.findIndex((btn) => btn === document.activeElement);
      if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
        e.preventDefault();
        options[(index + (e.code === 'ArrowRight' ? 1 : options.length - 1)) % options.length].focus();
      }
      if (['Digit1', 'Digit2', 'Digit3'].includes(e.code)) options[Number(e.code.slice(-1)) - 1].click();
      return;
    }
    if ((screen === 'ready' || screen === 'result') && e.code === 'KeyT') {
      ui.get('#map').click();
      return;
    }
    if (screen === 'replay') {
      if (['Escape', 'Space', 'Enter', 'KeyP'].includes(e.code)) {
        e.preventDefault();
        stopReplay();
      }
      return;
    }
    if (screen === 'result' && e.code === 'KeyR') {
      watch();
      return;
    }
    if (e.target instanceof HTMLButtonElement && screen !== 'race' && (e.code === 'Enter' || e.code === 'Space'))
      return;
    if (e.code === 'KeyM') {
      audio.toggle();
      if (screen !== 'race') menu(screen);
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (screen === 'race') pause();
      else if (screen === 'paused') play();
      else ui.get('#back').click();
      return;
    }
    if (screen !== 'race' && (e.code === 'Enter' || e.code === 'Space')) {
      e.preventDefault();
      play();
      return;
    }
    const key = map[e.code];
    if (!key || screen !== 'race') return;
    e.preventDefault();
    keys.add(key);
    press(key);
  });
  window.addEventListener('keyup', (e) => keys.delete(map[e.code]));
  for (const btn of ui.root.querySelectorAll<HTMLElement>('[data-key]')) {
    const key = btn.dataset.key!;
    btn.onpointerdown = (e) => {
      if (screen !== 'race' || !active()) return;
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, key);
      btn.classList.add('held');
      press(key);
    };
    if (key === 'left' || key === 'right') {
      // Pointer capture keeps a thumb live through the gap between arrows.
      btn.onpointermove = (e) => {
        const previous = pointers.get(e.pointerId);
        if (!previous) return;
        const zone = btn.parentElement!.getBoundingClientRect();
        const next = e.clientX < zone.left + zone.width / 2 ? 'left' : 'right';
        if (previous === next) return;
        pointers.set(e.pointerId, next);
        ui.get('[data-key=' + previous + ']').classList.toggle('held', held(previous));
        ui.get('[data-key=' + next + ']').classList.add('held');
        press(next);
      };
    }
    const release = (e: PointerEvent) => {
      const previous = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (previous && !held(previous)) ui.get('[data-key=' + previous + ']').classList.remove('held');
    };
    btn.onpointerup = btn.onpointercancel = btn.onlostpointercapture = release;
  }
  const resize = () => {
    view.resize();
    if (replay) view.draw(replay.run, 0, replay.run.time, 0, 0, replay.progress);
    else view.draw(run, 0, wall, screen === 'ready' ? 1 : 0, smooth(0, 1, finish));
  };
  window.addEventListener('resize', resize);
  ui.canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    pause();
  });
  ui.canvas.addEventListener('webglcontextrestored', resize);

  function frame(now: number) {
    requestAnimationFrame(frame);
    if (!active()) return;
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (screen === 'paused' || dialog.hasAttribute('open')) return;
    wall += dt;
    if (replay) {
      const delta = replay.advance(dt),
        r = replay.run,
        p = r.player;
      view.draw(r, delta, r.time, 0, 0, replay.progress);
      audio.ride(
        p.speed / 27,
        !!p.air || !!p.grind,
        Math.abs(p.edge) > 0.25,
        r.boosting,
        p.powder ? 'powder' : undefined
      );
      audio.grind(p.grind ? p.speed / 23 : 0, p.grind?.balance ?? 0);
      if (replay.progress >= 1) stopReplay();
      return;
    }
    if (screen === 'result' && finish >= 1) return;
    if (screen === 'race') {
      if (remaining > 0) {
        remaining = Math.max(0, remaining - dt);
        if (!remaining) {
          audio.startMusic();
          audio.play('go');
        }
      } else {
        const left = held('left'),
          right = held('right');
        input.boost = held('boost');
        input.brake = (left && right) || held('brake');
        clock += dt;
        while (clock >= STEP && !run.player.finish) {
          input.steer = Number(right || tapRight > 0) - Number(left || tapLeft > 0);
          tapLeft = Math.max(0, tapLeft - STEP);
          tapRight = Math.max(0, tapRight - STEP);
          clock -= STEP;
          run.step(input);
          ghost?.step();
          reel.record(input, run);
          input.hit = input.jump = false;
          ui.cue(run);
          for (const e of run.events)
            audio.play(e.sound, {
              step: run.combo,
              pan: e.sound === 'rivalWarning' && run.threat ? Math.sign(run.threat.x - run.player.x) * 0.7 : 0
            });
        }
        const p = run.player;
        audio.setFlow(run.combo);
        audio.ride(
          p.speed / 23,
          !!p.air || !!p.grind,
          Math.abs(p.edge) > 0.25,
          run.boosting,
          p.powder ? 'powder' : undefined
        );
        audio.grind(p.grind ? p.speed / 23 : 0, p.grind?.balance ?? 0);
        if (p.finish) {
          const current = readProgress();
          const saved = recordFinish(current, run, reel);
          ui.book = current;
          ui.earned = saved.earned;
          ui.faster = saved.faster;
          setStoredValue(STORAGE_KEYS.summitTrails, JSON.stringify(current));
          if (trail === 'ridge') setStoredValue(STORAGE_KEYS.summit, String(current.ridge.score));
          menu('result');
          audio.play(run.rank === 1 ? 'trickLand' : 'flowStep');
        }
      }
    }
    if (screen === 'result') finish = Math.min(1, finish + dt * 0.4);
    const intro = screen === 'ready' ? 1 : smooth(0, 2, remaining);
    const shadow = screen === 'race' ? ghost?.run.player : undefined;
    view.draw(run, screen === 'race' && !remaining ? dt : 0, wall, intro, smooth(0, 1, finish), undefined, shadow);
    if (screen === 'race') ui.update(run, view.camera, remaining, reduced, shadow);
  }
  view.draw(run, 0, 0, 1, 0);
  document.querySelector('#loading')?.remove();
  document.querySelector('#rotate-hint')?.remove();
  requestAnimationFrame(frame);
}
