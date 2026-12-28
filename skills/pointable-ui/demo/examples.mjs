import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const docs = new URL('../references/', import.meta.url);
const samples = fileURLToPath(new URL('./samples/', import.meta.url));
// The guide of each kind already carries a working example.
const documented = (kind, n = 1) => {
  const guide = readFileSync(new URL('kinds/' + kind + '.md', docs), 'utf8');
  return JSON.parse([...guide.matchAll(/```json\n([\s\S]*?)```/g)][n - 1][1]);
};

const rows = [
  ['nebula', 'Nebula', 18, 20, 22, 'Deep sky', 'Stack exposures to reveal faint structures.'],
  ['moon', 'Moon', 8, 7, 9, 'Solar system', 'Keep detail in the sunlit craters.'],
  ['galaxy', 'Galaxy', 32, 36, 28, 'Deep sky', 'Align the stars before stacking the frames.'],
  ['saturn', 'Saturn', 12, 16, 14, 'Solar system', 'Separate the planet from its rings.'],
];
const signals = rows.map(([ref, label, a, b, c, group]) => ({ ref, label, group, inputs: { frames: (a + b + c) / 3 } }));
const linked = {
  layout: 'linked',
  pages: [
    {
      kind: 'chart',
      title: 'Average shots per night',
      unit: 'shots',
      items: signals.map(({ ref, label, inputs }) => ({ ref, label, value: inputs.frames })),
    },
    {
      kind: 'table',
      title: 'Shots per night',
      columns: ['Object', 'Night 1', 'Night 2', 'Night 3'],
      start: 'A2',
      keys: rows.map((r) => r[0]),
      rows: rows.map((r) => r.slice(1, 5)),
    },
    {
      kind: 'items',
      title: 'Editing notes',
      items: rows.map(([ref, label, , , , , detail]) => ({ ref, label, detail })),
    },
  ],
};
const time = ['mul', 'frames', 'seconds'];
const simulator = {
  kind: 'explorer',
  title: 'Capture plan',
  question: 'How long does the session take?',
  evidence: 'simulated',
  controls: [
    { key: 'seconds', label: 'Exposure per shot', unit: 's', values: [5, 10, 15, 20, 30, 45, 60], start: 15 },
    { key: 'size', label: 'Size per shot', unit: 'MB', values: [5, 10, 15, 20, 25, 30, 35, 40], start: 20 },
  ],
  metrics: [
    { label: 'Total time', unit: 's', aggregate: 'sum', expected: 1110, expression: time },
    { label: 'Storage', unit: 'MB', aggregate: 'sum', expected: 1480, expression: ['mul', 'frames', 'size'] },
    { label: 'Average data rate', unit: 'MB/s', aggregate: 'mean', expression: ['div', 'size', 'seconds'] },
  ],
  records: signals,
};
const figure = {
  kind: 'guide',
  title: 'Distance between two stars',
  diagram: {
    bounds: [0, 0, 10, 6],
    controls: ['x', 'y'].map((key, i) => ({
      key, label: key, values: Array.from({ length: i ? 7 : 11 }, (_, j) => j), start: i ? 5 : 6,
    })),
    derived: [
      { key: 'dx', expression: ['sub', 'x', 2] },
      { key: 'dy', expression: ['sub', 'y', 2] },
      { key: 'dist', expression: ['pow', ['add', ['pow', 'dx', 2], ['pow', 'dy', 2]], 0.5] },
    ],
    points: [
      { key: 'a', label: 'A', ref: 'fixed-star', x: 2, y: 2 },
      { key: 'b', label: 'B', ref: 'moving-star', x: 'x', y: 'y', drag: 'xy' },
      { key: 'c', label: 'C', ref: 'right-angle', x: 'x', y: 2, since: 2 },
    ],
    edges: [
      { key: 'd', label: 'Distance AB', ref: 'separation', from: 'a', to: 'b' },
      { key: 'h', label: 'Horizontal', ref: 'horizontal', style: 'dashed', from: 'a', to: 'c', since: 2 },
      { key: 'v', label: 'Vertical', ref: 'vertical', style: 'dashed', from: 'c', to: 'b', since: 2 },
    ],
  },
  steps: [
    {
      label: 'Find two stars',
      detail: 'A stays at (2, 2). Drag B to change the distance between the stars.',
      ref: 'locate',
      values: [{ label: 'x', expression: 'x' }, { label: 'y', expression: 'y' }],
    },
    {
      label: 'Measure the offsets',
      detail: 'C shares the x-coordinate of B and the y-coordinate of A. Drag B past A to see the signs change.',
      ref: 'offset',
      values: [{ label: 'Δx', expression: 'dx' }, { label: 'Δy', expression: 'dy' }],
    },
    {
      label: 'Calculate the distance',
      detail: 'The distance is √(Δx² + Δy²). Find two positions for B at a distance of 5 pixels.',
      ref: 'distance',
      values: [{ label: 'Distance (px)', expression: 'dist' }],
    },
  ],
};
const eclipse = {
  kind: 'image',
  title: 'Atacama eclipse',
  file: 'atacama.jpg',
  zones: [
    { rect: [0.48, 0.12, 0.835, 0.59], label: 'Eclipse', ref: 'totality' },
    { rect: [0.06, 0.52, 0.414, 0.77], label: 'Observatory', ref: 'observatory' },
    { rect: [0.035, 0.045, 0.397, 0.185], label: 'Title', ref: 'masthead' },
    { rect: [0.034, 0.892, 0.963, 0.96], label: 'Coordinates', ref: 'footer' },
  ],
};

// What each result looks like, how to mark it and something the user might then ask.
export const examples = [
  ['Numbers', 'Tap a bar, drag across several, or tap a name above the chart.', 'Why does this one take so long?', documented('chart', 2)],
  ['Web page', 'Tap any part of the page.', 'Make this button wider.', documented('web')],
  ['Options', 'Enlarge an image, then pick one.', 'Use this one, with a darker sky.', documented('choices')],
  ['Document', 'Tap a paragraph. “Extend” takes in the next ones.', 'This is out of date. Rewrite it.', { pages: [documented('text'), documented('pdf')] }],
  ['Notebook', 'Tap a line, an output or a table value. “Crop” points at one detail of a plot.', 'How much did the star dim here?', { kind: 'notebook', title: 'Transit', file: 'transit.ipynb' }, samples],
  ['Process', 'Tap a step or an arrow.', 'Could this charge the card twice?', documented('diagram')],
  ['Checks', 'Tap a finding to see its output.', 'Fix this one and leave the rest.', documented('items')],
  ['Image', 'Tap the title, the observatory or the eclipse. Drag to crop anything else. On a phone, hold first.', 'Move this a little higher.', eclipse, samples],
  ['Linked data', 'Tap a bar to see the measurements behind it.', 'Leave this night out of the average.', linked],
  ['What if', 'Move a slider. A mark keeps the settings you see.', 'Plan the session with these settings.', simulator],
  ['Figure', 'Drag B. Mark a point, a line or a whole step.', 'Why is this offset negative?', figure],
  ['Versions', 'See what changed, then move the threshold.', 'Keep this line as it was.', 'threshold/review.json'],
  ['Sound', 'Drag across the wave, listen, then mark the range.', 'Fade out here.', { kind: 'audio', title: 'Twelve chimes', file: 'chimes.mp3' }, samples],
  ['Video', 'Drag on the picture to mark part of it, or on the strip to mark a stretch.', 'Make the planet smaller from here on.', { kind: 'video', title: 'Planetary transit', file: 'transit.mp4' }, samples],
].map(([label, tip, ask, spec, base = fileURLToPath(docs)]) => ({ label, tip, ask, spec, base }));
