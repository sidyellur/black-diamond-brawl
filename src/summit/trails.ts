// A trail remains fixed for the lifetime of a run and its replay. Changing
// trails loads the new URL, so every system sees the same geometry.
export const TRAILS = [
  {
    id: 'ridge',
    name: 'Summit Ridge',
    difficulty: 'All levels',
    altitude: 3120,
    description: 'Open turns, rolling jumps and room to pass.'
  },
  {
    id: 'timber',
    name: 'Timber Run',
    difficulty: 'Medium',
    altitude: 2680,
    description: 'Link tight slalom gates through the pines.'
  },
  {
    id: 'glacier',
    name: 'Glacier Rush',
    difficulty: 'Expert',
    altitude: 3640,
    description: 'Steep drops and eight big jumps above the treeline.'
  }
] as const;

export type TrailId = (typeof TRAILS)[number]['id'];
export function trailFor(search: string) {
  const id = new URLSearchParams(search).get('trail');
  return TRAILS.find((trail) => trail.id === id) ?? TRAILS[0];
}
export const activeTrail = trailFor(typeof location === 'undefined' ? '' : location.search);

interface Layout {
  center: (d: number) => number;
  grade: (d: number) => number;
  elevation: (d: number) => number;
  sections: [string, string, string, string];
  ramps: [distance: number, offset: number, height: number][];
  gates: [distance: number, offset: number][];
  gateHalf: number;
}

// Join corners with a continuous tangent. Repeated offsets leave a straight
// takeoff and landing lane on the two more technical trails.
function bends(points: [number, number][]) {
  return (d: number) => {
    if (d <= 0) return 0;
    for (let i = 1; i < points.length; i++) {
      const [end, x] = points[i];
      if (d > end) continue;
      const [start, prev] = points[i - 1];
      const t = (d - start) / (end - start);
      return prev + (x - prev) * t * t * (3 - 2 * t);
    }
    return points[points.length - 1][1];
  };
}

// Grade is the negative derivative of elevation, including on the runout.
const layouts: Record<TrailId, Layout> = {
  ridge: {
    center: (d) => 9 * Math.sin(d / 61) - 3.8 * Math.sin(d / 30),
    grade: (d) => 0.324 - 0.083 * Math.cos(d / 64) + 0.055 * Math.sin(d / 18),
    elevation: (d) => -0.324 * d + 5.312 * Math.sin(d / 64) + 0.99 * (Math.cos(d / 18) - 1),
    sections: ['Summit Ridge', 'The Narrows', 'Glacier Bowl', 'Last Light Pass'],
    ramps: [
      [122, 0, 1.25],
      [264, -4, 1.7],
      [478, 3, 1.4],
      [648, 0, 2.1],
      [822, -4, 1.65],
      [1000, 4, 1.5],
      [1130, 0, 2.1]
    ],
    gates: [
      [38, 0],
      [84, 4],
      [200, -5],
      [331, 4],
      [388, -4],
      [432, 3],
      [548, -5],
      [592, 1],
      [723, 5],
      [766, -3],
      [900, 4],
      [951, -3],
      [1069, 5],
      [1182, 0]
    ],
    gateHalf: 3.4
  },
  timber: {
    center: bends([
      [0, 0],
      [64, -8],
      [145, 9],
      [200, 9],
      [275, -10],
      [330, 4],
      [382, -7],
      [434, -7],
      [514, 11],
      [596, -7],
      [651, -7],
      [721, 9],
      [781, -6],
      [844, 7],
      [896, 7],
      [964, -10],
      [1022, 4],
      [1080, -7],
      [1132, -7],
      [1200, 3]
    ]),
    grade: (d) => 0.31 - 0.065 * Math.cos(d / 39) + 0.035 * Math.sin(d / 16),
    elevation: (d) => -0.31 * d + 2.535 * Math.sin(d / 39) + 0.56 * (Math.cos(d / 16) - 1),
    sections: ['Timber Run', 'Cedar Chute', 'Switchbacks', 'Pine Hollow'],
    ramps: [
      [158, -2, 1.4],
      [392, -4, 1.65],
      [610, 3, 1.5],
      [854, 3, 1.75],
      [1090, -3, 1.6]
    ],
    gates: [
      [40, -2],
      [92, 4],
      [232, 3],
      [268, -4],
      [311, 3],
      [350, -3],
      [469, 4],
      [510, -4],
      [556, 3],
      [685, -3],
      [724, 4],
      [763, -3],
      [809, 3],
      [927, -3],
      [963, 4],
      [1006, -3],
      [1043, 3],
      [1172, 3]
    ],
    gateHalf: 2.75
  },
  glacier: {
    center: bends([
      [0, 0],
      [100, 11],
      [164, 11],
      [241, -10],
      [305, -10],
      [386, 9],
      [450, 9],
      [528, -12],
      [592, -12],
      [672, 9],
      [736, 9],
      [813, -10],
      [877, -10],
      [955, 11],
      [1019, 11],
      [1103, -9],
      [1167, -9],
      [1200, -6]
    ]),
    grade: (d) => 0.428 - 0.077 * Math.cos(d / 56) + 0.044 * Math.sin(d / 22),
    elevation: (d) => -0.428 * d + 4.312 * Math.sin(d / 56) + 0.968 * (Math.cos(d / 22) - 1),
    sections: ['Glacier Rush', 'Icefall', 'Serac Valley', 'Avalanche Pass'],
    ramps: [
      [110, -3, 1.8],
      [251, 4, 2.45],
      [396, -3, 2.18],
      [538, 4, 2.7],
      [682, -4, 2.05],
      [823, 4, 2.55],
      [965, -3, 2.34],
      [1113, 3, 2.82]
    ],
    gates: [
      [37, 1],
      [73, -4],
      [192, -2],
      [330, 3],
      [469, -4],
      [507, 3],
      [623, 1],
      [754, -2],
      [789, 4],
      [905, 3],
      [1046, -1],
      [1184, 3]
    ],
    gateHalf: 3.15
  }
};
export function courseFor(id: TrailId) {
  const layout = layouts[id];
  const { center, elevation, grade } = layout;
  const districts = [0, 300, 605, 925].map((d, i) => ({ d, label: layout.sections[i] }));
  const lips = layout.ramps.map(([d, u, height]) => ({ d, x: center(d) + u, height }));
  const gates = layout.gates.map(([d, u]) => ({ d, x: center(d) + u, half: layout.gateHalf }));
  return { center, elevation, grade, districts, lips, gates };
}
