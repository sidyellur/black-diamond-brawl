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
    description: 'Steep drops and big jumps above the treeline.'
  }
] as const;

export type TrailId = (typeof TRAILS)[number]['id'];
export function trailFor(search: string) {
  const id = new URLSearchParams(search).get('trail');
  return TRAILS.find((trail) => trail.id === id) ?? TRAILS[0];
}
const query = typeof location === 'undefined' ? '?distance=sprint' : location.search;
export const activeTrail = trailFor(query);
export const sprint = new URLSearchParams(query).get('distance') === 'sprint';
export const SPRINT_LENGTH = 1200;
export const LENGTH = sprint ? SPRINT_LENGTH : 3600;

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

// Below the sprint finish, every takeoff has a straight approach, a fall
// line for landing, and a hand-set pitch. Turns between jumps are banked.
type Continuation = {
  sections: string[];
  jumps: [metres: number, line: number, offset: number, height: number, slope: number][];
  gates: Layout['gates'];
  turns: [metres: number, line: number][];
};
// prettier-ignore
const lowerMountain: Record<TrailId, Continuation> = {
  ridge: {
    sections: ['Gondola Run', 'High Meadow', 'Rock Garden', 'Bear Creek',
      'Sun Bowl', 'Kestrel Pass', 'The Shoulder', 'Home Stretch'],
    jumps: [
      [1308, 11, 3, 1.64, .34], [1470, -8, -2, 2.35, .385],
      [1685, 10, 0, 2.15, .295], [1840, -7, 4, 1.77, .32],
      [2013, 8, -4, 2.24, .36], [2215, -6, 3, 1.81, .28],
      [2380, 11, -2, 2.54, .39], [2550, -8, 0, 2.62, .405],
      [2687, 4, 4, 2.14, .35], [2878, 9, -4, 1.65, .26],
      [3032, -9, -2, 2.05, .36], [3226, 11, 3, 2.52, .39],
      [3372, -4, -3, 1.77, .34], [3510, 6, 0, 2.88, .3]
    ],
    gates: [
      [1248, -4], [1388, -3], [1429, 4], [1550, 4], [1596, -3], [1640, 3],
      [1764, -5], [1801, 2], [1926, 4], [1972, -4], [2094, -3], [2135, 4],
      [2176, -4], [2301, 3], [2340, -4], [2462, -4], [2508, 3], [2634, -3],
      [2766, 4], [2824, -4], [2958, 3], [2995, -2], [3114, -5], [3167, 4],
      [3307, 2], [3452, -4], [3590, 0]
    ],
    turns: [[1605, 6], [2140, -5], [2808, -7], [3154, 2]]
  },
  timber: {
    sections: ['Log Bridge', 'Double Bend', 'The Orchard', 'Fern Gully',
      'Sawtooth', 'Canyon Run', 'Chalet Row', 'Pine Needle'],
    jumps: [
      [1336, -9, -3, 1.62, .315], [1544, 8, 3, 2.02, .345],
      [1780, -8, 4, 1.67, .285], [1992, 9, -3, 2.35, .375],
      [2237, -7, 3, 1.5, .285], [2446, 9, -4, 1.86, .325],
      [2658, -11, -3, 1.52, .305], [2850, 8, 4, 2.33, .385],
      [3050, -9, 3, 2.49, .34], [3288, 7, -3, 1.6, .27],
      [3502, -5, 3, 2.54, .345]
    ],
    gates: [
      [1213, -4], [1252, 3], [1295, -4], [1418, 4], [1457, -4], [1501, 3],
      [1623, 3], [1661, -4], [1699, 3], [1738, -4], [1862, -3], [1907, 4],
      [1949, -4], [2073, 4], [2112, -4], [2152, 3], [2194, -3], [2318, -4],
      [2361, 4], [2401, -3], [2527, 3], [2574, -4], [2617, 4], [2738, -3],
      [2774, 3], [2810, -4], [2930, 4], [2969, -4], [3008, 3], [3131, -4],
      [3168, 4], [3204, -3], [3246, 4], [3370, 3], [3410, -4], [3453, 4], [3584, -2]
    ],
    turns: [
      [1250, -8], [1290, 1], [1447, 4], [1503, -1],
      [1657, -7], [1710, 6], [1887, 5], [1933, -4],
      [2107, -6], [2166, 10], [2345, 7], [2388, -4],
      [2555, -5], [2605, 0], [2763, 2], [2960, -6], [3002, 0],
      [3166, 4], [3217, -8], [3399, -6], [3450, 5]
    ]
  },
  glacier: {
    sections: ['The Headwall', 'Blue Ice', 'Eagle Gap', 'Snowfield',
      'Hanging Valley', 'High Traverse', 'The Plunge', 'Last Flight'],
    jumps: [
      [1286, 10, 3, 2.64, .48], [1435, -9, -4, 2.97, .505],
      [1582, 10, 3, 2.24, .4], [1733, -11, -2, 2.55, .365],
      [1888, 12, 4, 3.16, .465], [2028, -6, -3, 2.85, .5],
      [2181, 9, -4, 2.26, .37], [2348, -12, 3, 2.62, .41],
      [2490, 7, 4, 2.98, .465], [2630, -12, -4, 3.14, .48],
      [2794, 8, 3, 2.48, .365], [2950, -7, 2, 2.73, .435],
      [3093, 11, -4, 3.21, .51], [3231, -6, 3, 2.86, .49],
      [3375, 13, -3, 2.76, .44], [3507, -3, 0, 3.35, .395]
    ],
    gates: [
      [1234, -3], [1373, 4], [1523, -3], [1663, 3], [1699, -4], [1814, -2],
      [1851, 4], [1974, 3], [2109, -3], [2145, 3], [2265, 4], [2307, -4],
      [2434, -3], [2575, 3], [2716, -4], [2759, 3], [2877, -3], [2915, 4],
      [3036, 3], [3178, -3], [3314, 4], [3454, -4], [3590, 0]
    ],
    turns: []
  }
};

// Join the upper mountain at its exact position and velocity. The same
// piecewise cubic models lateral bends and pitch. Its analytic integral
// keeps the rendered height, acceleration and takeoff tangent in sync.
function profile(before: (d: number) => number, knots: [number, number][]) {
  let start = SPRINT_LENGTH,
    value = before(start),
    area = 0;
  let slope = (value - before(start - 0.001)) / 0.001;
  const spans = knots.map(([end, next]) => {
    const width = end - start;
    const a = ((3 * (next - value)) / width - 2 * slope) / width;
    const b = (slope - (2 * (next - value)) / width) / (width * width);
    const span = { start, value, slope, a, b, area, width };
    area += width * (value + width * (slope / 2 + width * (a / 3 + (width * b) / 4)));
    start = end;
    value = next;
    slope = 0;
    return span;
  });
  // Use a metre index so querying the snow mesh and all five riders
  // costs the same near the finish as it does near the first switchback.
  const lookup = new Uint8Array(start - SPRINT_LENGTH);
  spans.forEach((span, i) => lookup.fill(i, span.start - SPRINT_LENGTH, span.start - SPRINT_LENGTH + span.width));
  const at = (d: number) => spans[lookup[Math.floor(d - SPRINT_LENGTH)]];
  return {
    sample(d: number) {
      if (d <= SPRINT_LENGTH) return before(d);
      if (d >= start) return value;
      const s = at(d),
        t = d - s.start;
      return s.value + t * (s.slope + t * (s.a + t * s.b));
    },
    integral(d: number) {
      if (d >= start) return area + (d - start) * value;
      const s = at(d),
        t = d - s.start;
      return s.area + t * (s.value + t * (s.slope / 2 + t * (s.a / 3 + (t * s.b) / 4)));
    },
    bank(d: number) {
      if (d <= SPRINT_LENGTH || d >= start) return 0;
      const s = at(d),
        t = (d - s.start) / s.width;
      // Raise the outside of the turn. Ease the bank to zero on every
      // straight, including the takeoff and the landing of each jump.
      return -Math.max(-0.082, Math.min(0.082, 6 * s.a)) * Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t);
    }
  };
}

function extend(id: TrailId, upper: Layout) {
  const { turns, jumps, gates, sections } = lowerMountain[id];
  const line = [...turns];
  const pitch: [number, number][] = [];
  for (const [d, x, , , slope] of jumps) {
    line.push([d - 10, x], [d + 54, x]);
    pitch.push([d - 10, slope], [d + 54, slope + 0.018]);
  }
  line.push([3600, 0]);
  pitch.push([3600, 0.22]);
  const bend = profile(
    upper.center,
    line.sort(([a], [b]) => a - b)
  );
  const fall = profile(upper.grade, pitch);
  const seam = upper.elevation(SPRINT_LENGTH);
  return {
    center: bend.sample,
    bank: bend.bank,
    elevation: (d: number) => (d <= SPRINT_LENGTH ? upper.elevation(d) : seam - fall.integral(d)),
    grade: fall.sample,
    sections: [...upper.sections, ...sections],
    ramps: [...upper.ramps, ...jumps.map(([d, , u, h]): Layout['ramps'][number] => [d, u, h])],
    gates: [...upper.gates, ...gates],
    gateHalf: upper.gateHalf
  };
}

export function courseFor(id: TrailId) {
  const layout = sprint ? { ...layouts[id], bank: () => 0 } : extend(id, layouts[id]);
  const { center, elevation, grade, bank } = layout;
  const districts = layout.sections.map((label, i) => ({ d: [0, 300, 605, 925][i] ?? i * 300, label }));
  const lips = layout.ramps.map(([d, u, height]) => ({ d, x: center(d) + u, height }));
  const gates = layout.gates.map(([d, u]) => ({ d, x: center(d) + u, half: layout.gateHalf }));
  return { center, elevation, grade, districts, lips, gates, bank };
}
