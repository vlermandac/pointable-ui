import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';

export const hash = (data) => createHash('sha256').update(data).digest('hex');
export const text = (v) => typeof v === 'string' && v.trim().length > 0;
export function check(ok, what) {
  if (!ok) throw Error(what);
}
// A part of something counted from 1: the pages of a PDF, the cells of a notebook, the lines of a file.
export function part(name, range, count) {
  const [first, last] = Array.isArray(range) && range.length === 2 ? range : [];
  check([first, last].every(Number.isSafeInteger) && first > 0 && first <= last && last <= count, name + ' must be [first, last] within 1–' + count);
  return range;
}

// Does the work for every entry at once. The first mistake in reading order is the one reported.
export async function all(list, work) {
  const done = await Promise.allSettled(list.map(async (...entry) => work(...entry)));
  const wrong = done.find((d) => d.status === 'rejected');
  if (wrong) throw wrong.reason;
  return done.map((d) => d.value);
}
// Lets a few jobs run at a time. The others wait for their turn.
export function limit(free) {
  const waiting = [];
  return async (work) => {
    if (free) free--;
    else await new Promise((go) => waiting.push(go));
    try {
      return await work();
    } finally {
      if (waiting.length) waiting.shift()();
      else free++;
    }
  };
}

// Preparing a sheet asks other programs many small things. Half the cores answer side by side.
const turn = limit(Math.max(2, availableParallelism() >> 1));
const options = { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 };
export const run = (command, args, { input, ...more } = {}) =>
  turn(
    () =>
      new Promise((done, fail) => {
        const child = execFile(command, args.map(String), { ...options, ...more }, (e, out) => (e ? fail(e) : done(out)));
        child.stdin.on('error', () => {}); // It may end before it has read everything.
        child.stdin.end(input);
      }),
  );
// Resolving one mark asks one thing after another.
export const runNow = (command, args) =>
  execFileSync(command, args.map(String), { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
