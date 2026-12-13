import { initializeStorage } from './platform/storage';

// The root, seeded runs and trail links all launch the 3D game. Only
// download Phaser for a compatibility link, old daily challenge or lab.
const params = new URLSearchParams(location.search);
const fallback = !params.has('summit') && (
  params.get('classic') === '1' || params.has('daily') || params.has('spritelab') || params.has('soundcheck')
);
const game = fallback ? import('./classic') : import('./summit/app');
void Promise.all([initializeStorage(), game]).then(([, module]) => module.start()).catch(error => {
  console.error(error);
  const loader = document.getElementById('loading');
  if (!loader) return;
  const back = new URL(location.href);
  back.searchParams.delete('summit');
  if (!fallback) back.searchParams.set('classic', '1');
  loader.textContent = fallback
    ? 'The mountain could not load.'
    : 'The 3D game could not load. It needs WebGL 2.';
  const link = document.createElement('a');
  link.href = back.href;
  link.textContent = fallback ? 'Try again' : 'Play in compatibility mode';
  link.style.color = '#ffb840';
  loader.appendChild(document.createElement('span')).append(link);
});
