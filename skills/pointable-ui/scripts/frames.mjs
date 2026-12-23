import { join } from 'node:path';
import { codec } from './marks.mjs';
import { run } from './tools.mjs';

// When each frame is shown, in µs from the start. The index of the file knows it without decoding
// anything. A file with gaps in its index is decoded instead, which takes about a hundred times longer.
// Without a dependable timeline the video still takes time ranges.
export async function frameTimes(file) {
  for (const [part, field] of [['packet', 'pts_time'], ['frame', 'best_effort_timestamp_time']]) {
    const show = part + '=flags,dts_time,' + field + ':stream=has_b_frames:format=start_time';
    const found = JSON.parse(await run('ffprobe', ['-v', 'error', '-select_streams', 'V:0', '-show_entries', show, '-of', 'json', file]));
    const list = found[part + 's'] ?? [],
      start = Number(found.format?.start_time) || 0;
    // Frames stored in another order than they are shown, by an index that does not say so.
    if (part === 'packet' && found.streams?.[0]?.has_b_frames && list.every((f) => f.pts_time === f.dts_time)) continue;
    const times = list
      .filter((f) => !f.flags?.includes('D')) // Left out by an edit list, such as the start of a trimmed clip.
      .map((f) => Math.round((Number(f[field]) - start) * 1e6));
    if (part === 'packet') times.sort((a, b) => a - b); // They are stored in the order they are decoded.
    if (times.length && times.every((t, i) => Number.isSafeInteger(t) && t >= 0 && !(times[i - 1] >= t))) return times;
  }
}

// A frame can depend on others long before it, even across a point where a player may start.
const BEFORE = 300;
export function inspectFrame({ code, dir, id, snapshot, run }, { frameTimes: times }) {
  const [, number, area] = /^F([1-9]\d*)(?:R([A-Z0-9]{6}))?$/.exec(code) ?? [];
  const index = number - 1,
    timeUs = times?.[index];
  if (!Number.isSafeInteger(timeUs)) throw Error('Unknown video frame');
  const { decode, pixels, time } = codec();
  const rect = area && decode(area);
  if (rect && (rect[0] >= rect[2] || rect[1] >= rect[3])) throw Error('Invalid frame crop');
  const file = join(dir, id.split('.')[0] + '.F' + number + '.png');
  // Half way from the frame before, so rounding cannot reach another one.
  const at = (i) => (i > 0 ? (times[i - 1] + times[i]) / 2e6 : 0);
  const from = at(index - BEFORE);
  // FFmpeg applies display rotation.
  run('ffmpeg', [
    '-v', 'error', '-nostdin', '-y', '-ss', from, '-i', snapshot, '-map', '0:V:0', '-vf', 'select=gte(t\\,' + (at(index) - from) + ')',
    '-frames:v', 1, '-fps_mode', 'passthrough', '-abort_on', 'empty_output', file,
  ]);
  const [width, height] = run('magick', ['identify', '-format', '%w %h', file]).split(' ').map(Number);
  return { rect, frame: { number: index + 1, index, timeUs, time: time(Math.round(timeUs / 1000)), width, height, file } };
}
