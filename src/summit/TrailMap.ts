import { TRAILS, activeTrail, courseFor, LENGTH, sprint, type TrailId } from './course';
import { goals, starCount, type Logbook } from './Progress';

export function stars(mask: number) {
  return goals.ridge.map((_, i) => '<i class="star ' + (mask & (1 << i) ? 'earned' : '') + '"></i>').join('');
}

export const formatTime = (sec: number) => {
  const hundredths = Math.round(sec * 100);
  return Math.floor(hundredths / 6000) + ':' + ((hundredths % 6000) / 100).toFixed(2).padStart(5, '0');
};

// The trail ribbon plots the fall line from left to right. The vertical
// displacement exaggerates lateral turns so tight bends are visible on a phone.
function map(id: TrailId) {
  const course = courseFor(id);
  const coord = (d: number) => [12 + (d * 316) / LENGTH, 24 + course.center(d) * 1.1 + (d * 34) / LENGTH];
  const point = (d: number) => coord(d).join(' ');
  const trace = Array.from({ length: LENGTH / 10 + 1 }, (_, i) => point(i * 10)).join(' L ');
  const contours = Array.from({ length: 13 }, (_, i) => {
    const x = -35 + 34 * i;
    return '<path d="M ' + x + ' 0 q -51 31 9 48 t 0 55" />';
  }).join('');
  return `<svg viewBox="0 0 340 88" aria-hidden="true">
 <g fill="none" stroke="currentColor" opacity=".16">${contours}</g>
 <path d="M ${trace}" fill="none" stroke="currentColor" stroke-width="15" opacity=".13"/>
 <path d="M ${trace}" fill="none" stroke="currentColor" stroke-width="3"/>
 ${course.lips
   .map((l) => {
     const [x, y] = coord(l.d);
     return `<path d="M ${x} ${y - 6} l 5 6 -5 6 -5 -6 z" fill="white" stroke="#123047" stroke-width="1.5"/>`;
   })
   .join('')}
 ${[0, LENGTH]
   .map((d) => {
     const [x, y] = coord(d);
     return `<circle cx="${x}" cy="${y}" r="6" fill="#112535" stroke="currentColor" stroke-width="3"/>`;
   })
   .join('')}</svg>`;
}

export function trailLink(id: TrailId, seed: number) {
  const url = new URL(location.href);
  url.searchParams.delete('summit');
  url.searchParams.delete('classic');
  url.searchParams.set('trail', id);
  url.searchParams.set('seed', String(seed));
  return url.href;
}

export function switchDistance(seed: number) {
  const url = new URL(trailLink(activeTrail.id, seed));
  url.searchParams.set('distance', sprint ? 'full' : 'sprint');
  location.assign(url.href);
}

export function showTrails(dialog: HTMLDialogElement, book: Logbook, seed: number) {
  const total = starCount(book);
  dialog.innerHTML = `<header><div><small>${sprint ? 'Sprint · 1.2 km' : 'Full run · 3.6 km'} &nbsp; / &nbsp; ${total} of 9 stars</small>
 <h2 id="trailheading">Trail map</h2></div><div class="actions"><button id="distanceMode">Switch to ${sprint ? '3.6 km' : '1.2 km'}</button><button id="closeTrails">Back</button></div></header>
 <div class="trail-list">${TRAILS.map((t, i) => {
   const record = book[t.id],
     course = courseFor(t.id);
   return `<button class="trail ${t.id}" data-trail="${t.id}" aria-pressed="${t.id === activeTrail.id}">
   <span class="trackrow"><span>0${i + 1} &nbsp; / &nbsp; ${t.difficulty}</span><span class="stars">${stars(record.stars)}</span></span>
   <strong>${t.name}</strong>${map(t.id)}
   <span class="facts">${Math.round(-course.elevation(LENGTH))} m drop &nbsp; · &nbsp; ${course.gates.length} gates &nbsp; · &nbsp; ${course.lips.length} jumps</span>
   <span class="goals">${goals[t.id].map((goal, n) => `<span class="${record.stars & (1 << n) ? 'done' : ''}"><i class="star"></i>${goal.label}</span>`).join('')}</span>
   <span class="choice"><span>${t.id === activeTrail.id ? 'Selected' : 'Choose trail'}</span><span>${record.time ? formatTime(record.time) : record.priorTime ? 'Prior ' + formatTime(record.priorTime) : '›'}</span></span>
   </button>`;
 }).join('')}</div><footer>Earn stars across runs. White diamonds mark jumps and rails.</footer>`;
  dialog.querySelector<HTMLButtonElement>('#distanceMode')!.onclick = () => switchDistance(seed);
  const close = present(dialog, '#map');
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-trail]')) {
    const id = button.dataset.trail as TrailId;
    button.onclick = () => {
      if (id === activeTrail.id) close();
      else location.assign(trailLink(id, seed));
    };
  }
  dialog.querySelector<HTMLButtonElement>('[aria-pressed=true]')!.focus();
}

export function showGuide(dialog: HTMLDialogElement, touch: boolean) {
  const hit = touch ? 'Grab' : 'F',
    jump = touch ? 'Jump' : 'Space',
    flip = touch ? 'Flip' : 'B';
  const moves = [
    ['Check or counter', touch ? 'Hit / Counter' : 'F',
      'Carve close for a shoulder check. Counter on red or steer away to slip past.'],
    ['Brace', touch ? 'Brace' : '↓',
      'Tap when the warning turns gold to absorb the check and keep your Flow. Steer against a skid to recover.'],
    ['Tail press', touch ? 'Press' : 'B',
      'On packed snow, release Boost and tap once to balance over the tail.'],
    ['Butter 180°', '‹ or › + ' + (touch ? 'Press' : 'B'),
      'Turn as you press to pivot on the snow and ride switch. A second butter puts your usual foot back in front.'],
    ['Takeoff', jump, 'Tap as you reach a blue lip. Ride through without tapping for a lower jump.'],
    ['Air 180°', touch ? '180°' : 'Space',
      'Tap Jump again early in the air to change stance. Add a spinning grab for 540° or 900° on a big jump.'],
    ['Indy grab', hit, 'Tap once in the air with no direction held.'],
    [
      'Nose or tail',
      '‹ or › + ' + hit,
      'Hold left for nose, right for tail. Grab early on a big jump to spin 360°.'
    ],
    [
      '720° and 1080°',
      'Hold turn + tap ' + hit,
      'Keep turning the same way and tap again. Each extra turn needs enough air.'
    ],
    [
      'Method or melon',
      'Change turn + ' + hit,
      'After a spinning grab, release the turn and grab for a method. Switch sides for a melon.'
    ],
    [
      'Backflip or frontflip',
      flip,
      'Tap early on a big jump. Hold right for a frontflip. Add a grab or spin during the flip.'
    ],
    ['Perfect landing', jump, 'Tap as the marker crosses gold to bend your knees and carry speed out.'],
    ['Hand drag', 'Hold ‹ or ›',
      'Commit to a deep carve at speed. The rider reaches for the snow. Change edges and link turns for boost.']
  ];
  dialog.innerHTML = `<header><div><small>Summit 3D &nbsp; / &nbsp; Rider guide</small><h2 id="trailheading">Tricks &amp; contact</h2></div>
    <button id="closeTrails">Back</button></header>
    <div class="moves">${moves.map(([name, key, desc]) => `<div><b>${name}</b><strong>${key}</strong><p>${desc}</p></div>`).join('')}</div>`;
  present(dialog, '#manual');
  dialog.querySelector<HTMLButtonElement>('#closeTrails')!.focus();
}

function present(dialog: HTMLDialogElement, trigger: string) {
  // WebKit on older iPhones has no native modal dialog yet.
  const nativeDialog = typeof dialog.showModal === 'function';
  const menu = dialog.parentElement!.querySelector<HTMLElement>('.pane')!;
  const close = () => {
    if (nativeDialog) dialog.close();
    else {
      dialog.removeAttribute('open');
      menu.hidden = false;
      menu.querySelector<HTMLButtonElement>(trigger)!.focus();
    }
  };
  dialog.querySelector<HTMLButtonElement>('#closeTrails')!.onclick = close;
  if (nativeDialog) dialog.showModal();
  else {
    dialog.classList.add('fallback');
    menu.hidden = true;
    dialog.setAttribute('open', '');
  }
  dialog.scrollTop = 0;
  return close;
}
