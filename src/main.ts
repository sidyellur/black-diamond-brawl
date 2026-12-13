import { initializeStorage } from './platform/storage';

// Keep both engines out of each other's startup path. Hydrate native
// Preferences alongside the selected bundle, before it reads any records.
const summit = new URLSearchParams(location.search).has('summit');
const game = summit ? import('./summit/app') : import('./classic');
void Promise.all([initializeStorage(), game]).then(([, module]) => module.start()).catch(error => {
  console.error(error);
  const loader = document.getElementById('loading');
  if (!loader) return;
  const back = new URL(location.href);
  back.searchParams.delete('summit');
  loader.textContent = summit
    ? 'Summit 3D could not load. It needs WebGL 2.'
    : 'The mountain could not load.';
  const link = document.createElement('a');
  link.href = back.href;
  link.textContent = summit ? 'Play the classic races' : 'Try again';
  link.style.color = '#ffb840';
  loader.appendChild(document.createElement('span')).append(link);
});
