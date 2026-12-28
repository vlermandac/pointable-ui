// A strip of thumbnails under a video, over the shape of its sound. A drag chooses a range, a tap goes
// to that moment and each edge can be moved by itself. The player shows the frame at the edge that moves,
// and goes to the start of a new range.
export function timeline(video, { film, wave }, { duration, frameTimes }, from, to, wake) {
  const add = (parent, tag, name) => {
    const el = document.createElement(tag);
    if (name) el.className = name;
    parent.append(el);
    return el;
  };
  const strip = document.createElement('div');
  strip.className = 'strip';
  strip.setAttribute('aria-hidden', 'true');
  const pictures = add(strip, 'div', 'film');
  for (const src of film) Object.assign(add(pictures, 'img'), { src, alt: '', draggable: false });
  if (wave) {
    const sound = add(strip, 'div', 'sound');
    // The sound can end before the picture does.
    sound.style.width = Math.min(100, (wave.seconds * 100000) / duration) + '%';
    for (const peak of wave.peaks) add(sound, 'i').style.height = Math.max(3, peak) + '%';
  }
  const before = add(strip, 'div', 'shade'),
    after = add(strip, 'div', 'shade'),
    chosen = add(strip, 'div', 'chosen'),
    head = add(strip, 'span');

  // Where a cut can fall, in ms: where each frame starts, and the end. Rounded down, so a tool that
  // cuts there keeps the frame that starts at that point and leaves it out before it.
  const cuts = frameTimes && [0, ...frameTimes.slice(1).map((us) => Math.floor(us / 1000)).filter((ms) => ms < duration), duration];
  const ms = (field) => Math.round(field.valueAsNumber * 1000);
  const percent = (value) => Math.max(0, Math.min(100, (value / duration) * 100)) || 0;
  function snap(value) {
    if (!cuts) return Math.round(value / 10) * 10 >= duration ? duration : Math.round(value / 10) * 10;
    let lo = 0,
      hi = cuts.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cuts[mid] <= value) lo = mid;
      else hi = mid;
    }
    return value - cuts[lo] < cuts[hi] - value ? cuts[lo] : cuts[hi];
  }
  function draw() {
    const a = percent(ms(from)),
      b = Math.max(a, percent(ms(to)));
    before.style.width = chosen.style.left = a + '%';
    after.style.left = b + '%';
    chosen.style.width = b - a + '%';
    chosen.hidden = whole();
    seek();
  }
  const whole = () => ms(from) <= 0 && ms(to) >= duration;
  function seek() {
    const t = video.currentTime * 1000,
      [a, b] = [ms(from), ms(to)];
    // Within the range it runs between the two edges of the frame around it, not over them.
    const inset = !whole() && t >= a - 1 && t <= b && b > a ? 1 - (2 * Math.max(0, t - a)) / (b - a) : 0;
    head.style.left = `calc(${percent(t)}% + ${inset} * min(7px, ${percent(b - a) / 2 || 0}%))`;
  }

  // Seeks take a while. Only the newest one waits for the one under way.
  let wanted = null;
  function flush() {
    if (wanted == null || video.seeking) return;
    const next = wanted;
    wanted = null;
    video.currentTime = next;
    seek();
  }
  // Inside a frame rather than on its border, where players may show the one before.
  function show(value, last) {
    if (cuts) {
      let i = cuts.findIndex((cut) => cut > value) - 1;
      if (i < 0) i = cuts.length - 2;
      if (last && cuts[i] === value && i) i--;
      if (value >= duration) i = cuts.length - 2;
      const start = frameTimes[i] / 1000;
      wanted = (start + Math.max(0, Math.min(5, (cuts[i + 1] - start) / 2))) / 1000;
    } else wanted = Math.max(0, last ? value - 20 : value) / 1000;
    flush();
  }
  video.onseeked = flush;

  let drag;
  function move(e) {
    const { left, width } = strip.getBoundingClientRect();
    const t = snap(Math.max(0, Math.min(duration, ((e.clientX + drag.offset - left) / width) * duration)));
    from.value = Math.min(t, drag.anchor) / 1000;
    to.value = Math.max(t, drag.anchor) / 1000;
    draw();
    show(t, t > drag.anchor);
  }
  // Keep a touch drag from swallowing the next tap on Mark range.
  strip.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && e.cancelable) e.preventDefault();
  }, { passive: false });
  strip.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    strip.setPointerCapture(e.pointerId);
    video.pause();
    const { left, width } = strip.getBoundingClientRect();
    const [a, b] = [ms(from), ms(to)],
      [start, end] = [a, b].map((value) => left + (value / duration) * width);
    drag = { id: e.pointerId, x: e.clientX, from: from.value, to: to.value, offset: 0 };
    // A finger needs more room than a mouse to take an edge.
    const reach = e.pointerType === 'mouse' ? 8 : 22;
    const [toStart, toEnd] = [Math.abs(e.clientX - start), Math.abs(e.clientX - end)];
    if (!whole() && b > a && Math.min(toStart, toEnd) <= reach) {
      const first = toStart === toEnd ? e.clientX < start : toStart < toEnd;
      drag.anchor = first ? b : a;
      drag.offset = (first ? start : end) - e.clientX;
      drag.edge = true;
    } else drag.anchor = snap(Math.max(0, Math.min(duration, ((e.clientX - left) / width) * duration)));
  };
  strip.onpointermove = (e) => {
    if (e.pointerId !== drag?.id) return;
    // A finger rolls a little as it taps.
    drag.moved ||= Math.abs(e.clientX - drag.x) >= (e.pointerType === 'mouse' ? 4 : 10);
    if (drag.moved) move(e);
  };
  function restore() {
    from.value = drag.from;
    to.value = drag.to;
    drag = null;
    draw();
  }
  strip.onlostpointercapture = strip.onpointercancel = (e) => {
    if (e.pointerId === drag?.id) restore();
  };
  strip.onpointerup = (e) => {
    if (e.pointerId !== drag?.id) return;
    strip.onpointermove(e);
    if (drag.moved && ms(to) > ms(from)) {
      const { edge } = drag;
      drag = null;
      from.oninput();
      if (!edge) show(ms(from));
      return;
    }
    const { left, width } = strip.getBoundingClientRect();
    const tapped = !drag.moved;
    restore();
    if (tapped) {
      show(Math.max(0, Math.min(duration, ((e.clientX - left) / width) * duration)));
      wake();
    }
  };

  // The buttons beside a time move that edge by one frame, and never past the other one.
  function step(field, way) {
    const value = ms(field);
    const next = way > 0 ? cuts.find((cut) => cut > value) : cuts.filter((cut) => cut < value).at(-1);
    if (next == null || (field === from ? next >= ms(to) : next <= ms(from))) return;
    video.pause();
    field.value = next / 1000;
    field.oninput();
    show(next, field === to);
  }
  video.after(strip);
  draw();
  // After playing a range, rest on its last picture.
  return { draw, seek, step: cuts && step, rest: () => show(ms(to), true) };
}
