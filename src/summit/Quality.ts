// One place decides how much a device is asked to draw. Effects read the
// tier once at startup. RenderScale still adapts resolution during a run.
export type Tier = 'low' | 'medium' | 'high';

const params = () => new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

/** `?quality=low|medium|high` overrides the choice for tests and screenshots. */
export function pickTier(software: boolean): Tier {
  const asked = params().get('quality');
  if (asked === 'low' || asked === 'medium' || asked === 'high') return asked;
  if (software) return 'low';
  // Phones have the fill rate for the full materials, but not for every pass.
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches ? 'medium' : 'high';
}
