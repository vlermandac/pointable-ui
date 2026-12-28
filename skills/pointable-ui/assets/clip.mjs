// The video page. A drag on the strip marks a range at once and a drag on the picture marks an area,
// of one frame or of the range in hand. The strip comes closer to a range, so a finger can move an edge
// by frames. The note, the list of marks and sending belong to the sheet.
export function renderClip({ video, page, screen, add, select, change, marks, getMark, encode, decode, time, reload }) {
  const { duration, strip: { film, wave } } = page;
  // Where a cut can fall, in ms: where each frame starts, and the end. Rounded down, so a tool that
  // cuts there keeps the frame that starts at that point and leaves it out before it.
  const times = page.frameTimes,
    starts = times ? times.map((us) => Math.floor(us / 1000)) : Array.from({ length: Math.ceil(duration / 40) }, (_, i) => i * 40),
    cuts = [0, ...starts.slice(1).filter((ms) => ms < duration), duration],
    last = cuts.length - 2;
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  function frameAt(ms) {
    let lo = 0,
      hi = last + 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cuts[mid] <= ms) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  const cutAt = (ms) => {
    const i = frameAt(ms);
    return ms - cuts[i] < cuts[i + 1] - ms ? i : i + 1;
  };
  // Inside a frame rather than on its border, where players may show the one before.
  const within = (i) => {
    const start = times ? times[i] / 1000 : cuts[i];
    return start + clamp((cuts[i + 1] - start) / 2, 0, 5);
  };

  const events = new AbortController(),
    { signal } = events;
  const on = (type, fn, el = video) => el.addEventListener(type, fn, { signal });
  const make = (parent, tag, attrs = {}, before) => {
    const el = add(parent, tag);
    for (const [key, v] of Object.entries(attrs)) el.setAttribute(key, v);
    if (before) parent.insertBefore(el, before);
    return el;
  };
  const icons = {
    play: '<path d="M7 4.500v15l12-7.500z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3.400"/>',
    sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="M15.500 9a4 4 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>',
    muted: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z" fill="currentColor"/><path d="m16 10 5 5M21 10l-5 5"/>',
    full: '<path d="M14 4h6v6M20 4l-6.500 6.500M10 20H4v-6M4 20l6.500-6.500"/>',
  };
  function icon(el, name, label) {
    if (el.dataset.icon !== name) el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[name] + '</svg>';
    el.dataset.icon = name;
    if (label) el.setAttribute('aria-label', (el.title = label));
  }
  const slider = { role: 'slider', tabindex: 0, 'aria-valuemin': 0, 'aria-valuemax': duration };

  const pane = make(screen, 'div.pane', {
    tabindex: 0, role: 'group',
    'aria-label': 'Picture. Space plays or pauses. ' + (times ? 'The arrow keys draw and move an area, and with Shift they resize it.' : ''),
  });
  const area = make(pane, 'div.area');
  for (const corner of ['nw', 'ne', 'sw', 'se']) make(area, 'i.' + corner);
  const start = make(screen, 'div.start', { 'aria-hidden': 'true' });
  icon(start, 'play');
  const over = make(screen, 'div.over'),
    sound = make(over, 'button'),
    whole = make(over, 'button');
  icon(whole, 'full', 'Full screen');
  whole.hidden = !(document.fullscreenEnabled || video.webkitSupportsFullscreen);

  const root = make(screen.parentElement, 'div.editor', {}, screen.nextSibling);
  const strip = make(root, 'div.strip', { ...slider, 'aria-label': 'Position in the clip. I sets the start of a range and O its end.' }),
    inner = make(strip, 'div.inner'),
    canvas = make(inner, 'canvas'),
    before = make(inner, 'div.shade'),
    after = make(inner, 'div.shade'),
    pins = make(inner, 'div'),
    chosen = make(inner, 'div.chosen'),
    handles = {
      a: make(strip, 'div.handle.first', { ...slider, 'aria-label': 'Start of the range' }),
      b: make(strip, 'div.handle.last', { ...slider, 'aria-label': 'End of the range' }),
    },
    head = make(strip, 'div.head');
  const row = make(root, 'div.whole'),
    map = make(row, 'div.map', { 'aria-hidden': 'true' }),
    all = make(row, 'button');
  all.textContent = 'All';
  all.setAttribute('aria-label', 'Show the whole clip');
  const jog = make(root, 'div.jog'),
    play = make(jog, 'button.play'),
    dial = make(jog, 'div.dial', slider),
    ruler = make(dial, 'canvas'),
    reading = make(dial, 'span'),
    shot = make(jog, 'button.shot', { 'aria-label': 'Mark this frame' });
  shot.textContent = 'Frame';
  shot.hidden = !times;

  let edge = null, // The edge in hand: the dial and the arrow keys move it
    live = null, // A range while it is drawn or changed
    view = [0, duration],
    drag = null;
  const isFrame = (m) => m?.frame != null && m.a == null;
  const current = () => live ?? (getMark()?.a != null ? getMark() : null);

  // ---- What a mark says ----
  function range(a, b, { rect, frame } = {}) {
    const crop = rect && encode(rect);
    return {
      a, b,
      ...(crop && { rect: decode(crop), frame }),
      code: '.' + (crop ? 'F' + (frame + 1) + 'R' + crop + '-' : '') + a.toString(36).toUpperCase() + '-' + b.toString(36).toUpperCase(),
      summary: time(a) + ' – ' + time(b) + (crop ? ' · area on frame ' + (frame + 1) : ''),
    };
  }
  function still(frame, rect) {
    const crop = rect && encode(rect);
    return {
      frame,
      ...(crop && { rect: decode(crop) }),
      code: '.F' + (frame + 1) + (crop ? 'R' + crop : ''),
      summary: 'Frame ' + (frame + 1) + ' · ' + time(starts[frame]) + (crop ? ' · area' : ''),
    };
  }

  // ---- The player. The line goes where the reader asked at once, and the picture catches up. ----
  let target = null,
    asked = null,
    spot = 0, // Where to go back to if the player loses its place
    stopAt = null,
    following,
    watch,
    waking = false,
    silenced = false,
    tries = 0;
  const now = () => target ?? video.currentTime * 1000;
  const paused = () => video.paused || waking;
  function ask() {
    asked = target;
    video.currentTime = target / 1000;
    clearTimeout(watch);
    // Safari can leave a seek unfinished.
    watch = setTimeout(() => target != null && video.seeking && ask(), 900);
  }
  function seek(frame) {
    spot = target = within(clamp(frame, 0, last));
    if (!video.seeking) ask();
    tick();
  }
  on('seeked', () => {
    if (target != null && target !== asked) return ask();
    target = null;
    clearTimeout(watch);
    tick();
  });
  function tick() {
    if (target == null && video.readyState && !video.error && !waking) spot = video.currentTime * 1000;
    if (stopAt != null && !video.seeking && !video.paused && now() >= stopAt) {
      halt(cutAt(stopAt) - 1);
    }
    drawHead();
  }
  on('timeupdate', tick);
  // Players report their time a few times a second at best. While it plays, follow it on every frame.
  function follow() {
    cancelAnimationFrame(following);
    if (video.paused || signal.aborted) return;
    following = requestAnimationFrame(follow);
    tick();
  }
  on('play', () => {
    if (waking) return;
    follow();
    draw();
  });
  for (const type of ['pause', 'ended', 'volumechange']) on(type, () => waking || draw());
  function halt(frame) {
    waking = false;
    stopAt = null;
    if (video.paused) return;
    video.pause();
    // The clock can be ahead of the picture. Rest inside the frame that a mark would name.
    seek(frame ?? frameAt(video.currentTime * 1000));
  }
  // Safari may load no picture until a clip plays. After a tap it can play for an instant, in silence.
  async function rouse() {
    if (video.error) return reload();
    if (waking || video.readyState >= 2 || !video.paused) return;
    const mine = ++tries;
    waking = true;
    silenced ||= !video.muted;
    video.muted = true;
    await video.play().catch(() => {});
    if (mine !== tries) return; // A later tap is waking it
    if (silenced) video.muted = silenced = false;
    if (signal.aborted) return;
    if (waking) {
      video.pause();
      target = spot;
      ask();
    }
    waking = false;
    draw();
  }
  async function toggle() {
    if (!paused()) return halt();
    waking = false;
    if (video.error) reload();
    const r = current();
    // After a pause it goes on from there.
    if (r && (now() < r.a - 1 || frameAt(now()) >= cutAt(r.b) - 1)) seek(cutAt(r.a));
    else if (!r && frameAt(now()) >= last) seek(0);
    stopAt = r ? r.b : null;
    try {
      await video.play();
    } catch {
      draw();
    }
  }

  // ---- Drawing ----
  const pictures = film.map((src) => {
    const image = new Image();
    image.onload = () => signal.aborted || drawFilm();
    image.src = src;
    return image;
  });
  const zoomed = () => view[1] - view[0] < duration - 1;
  const percent = (ms) => ((ms - view[0]) / (view[1] - view[0])) * 100;
  function surface(el, width, height) {
    const scale = devicePixelRatio || 1;
    if (el.width !== Math.round(width * scale)) {
      el.width = Math.round(width * scale);
      el.height = Math.round(height * scale);
    }
    const pen = el.getContext('2d');
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.fillStyle = getComputedStyle(el).color;
    return pen;
  }
  function drawFilm() {
    const width = strip.clientWidth;
    if (!width) return;
    const pen = surface(canvas, width, 80),
      each = (view[1] - view[0]) / width, // ms in a pixel
      size = 42,
      tall = wave ? 56 : 80;
    for (let i = Math.floor(view[0] / each / size); i * size * each < view[1]; i++) {
      const image = pictures[clamp(Math.floor(((i + 0.5) * size * each * film.length) / duration), 0, film.length - 1)];
      if (!image?.naturalWidth) continue;
      const cut = Math.min(image.naturalWidth, (image.naturalHeight * size) / tall);
      pen.drawImage(image, (image.naturalWidth - cut) / 2, 0, cut, image.naturalHeight, i * size - view[0] / each, 0, size + 0.5, tall);
    }
    if (!wave) return;
    pen.globalAlpha = 0.55;
    // The sound can end before the picture does.
    const peak = (x) => Math.floor(((view[0] + x * each) / (wave.seconds * 1000)) * wave.peaks.length);
    for (let x = 0; x < width; x += 3) {
      const loud = Math.max(0, ...wave.peaks.slice(peak(x), Math.max(peak(x) + 1, peak(x + 3))));
      const h = Math.max(1, (loud / 100) * 21);
      if (peak(x) < wave.peaks.length) pen.fillRect(x, 68 - h / 2, 1.7, h);
    }
  }
  function drawStrip() {
    drawFilm();
    const r = current(),
      mark = getMark();
    for (const el of [before, after, chosen]) el.hidden = !r;
    if (r) {
      const [a, b] = [percent(r.a), percent(r.b)];
      before.style.width = clamp(a, 0, 100) + '%';
      after.style.left = clamp(b, 0, 100) + '%';
      Object.assign(chosen.style, { left: a + '%', width: b - a + '%' });
    }
    for (const [key, el] of Object.entries(handles)) {
      const x = r && percent(r[key]);
      el.hidden = !r || x < -0.01 || x > 100.01;
      if (!r) continue;
      el.style.left = x + '%';
      el.classList.toggle('on', edge === key);
      el.setAttribute('aria-valuenow', r[key]);
      el.setAttribute('aria-valuetext', time(r[key]));
    }
    pins.replaceChildren();
    for (const el of map.querySelectorAll('i')) el.remove();
    const place = (m) => (isFrame(m) ? [starts[m.frame], starts[m.frame]] : [m.a, m.b]);
    for (const { mark: m, n } of marks()) {
      if (m.code === mark?.code && r) continue;
      const [a, b] = place(m),
        pin = add(pins, 'div.kept' + (a === b ? '.one' : ''));
      Object.assign(pin.style, { left: percent(a) + '%', width: a === b ? '' : percent(b) - percent(a) + '%' });
      add(pin, 'b', n);
    }
    for (const m of [...marks().map((k) => k.mark), r ?? mark].filter(Boolean)) {
      const [a, b] = place(m);
      Object.assign(add(map, 'i').style, { left: (a / duration) * 100 + '%', width: ((b - a) / duration) * 100 + '%' });
    }
  }
  const windowed = make(map, 'span'),
    here = make(map, 'b');
  const held = () => (edge && current() ? current()[edge] : paused() ? cuts[frameAt(now())] : clamp(Math.round(now()), 0, duration));
  function drawHead() {
    const t = clamp(now(), 0, duration);
    // While it plays, the closer view turns the page.
    if (!paused() && !drag && (t < view[0] || t > view[1])) setView(t, t + view[1] - view[0]);
    const r = current(),
      inset = r && t >= r.a - 1 && t <= r.b ? 1 - (2 * Math.max(0, t - r.a)) / (r.b - r.a) : 0;
    head.hidden = t < view[0] - 1 || t > view[1] + 1;
    // Within the range it runs between its edges, not over them.
    head.style.left = `calc(${percent(t)}% + ${inset * 2.5}px)`;
    here.style.left = (t / duration) * 100 + '%';
    windowed.hidden = !zoomed();
    all.style.visibility = zoomed() ? '' : 'hidden';
    Object.assign(windowed.style, { left: (view[0] / duration) * 100 + '%', width: ((view[1] - view[0]) / duration) * 100 + '%' });
    strip.setAttribute('aria-valuenow', Math.round(t));
    strip.setAttribute('aria-valuetext', time(Math.round(t)));
    drawArea();
    drawDial(t);
  }
  function drawDial(t) {
    const width = dial.clientWidth;
    if (!width) return;
    const pen = surface(ruler, width, 48),
      value = held(),
      gap = 9,
      index = edge && current() ? cutAt(value) : frameAt(t),
      middle = edge || paused() ? index : index + (t - cuts[index]) / (cuts[index + 1] - cuts[index]);
    const reach = width / 2 / gap;
    for (let i = Math.max(0, Math.ceil(middle - reach)); i <= Math.min(last + 1, middle + reach); i++) {
      const x = width / 2 + (i - middle) * gap,
        tall = i % 10 === 0 ? 15 : i % 5 === 0 ? 11 : 7;
      pen.globalAlpha = (i % 5 ? 0.4 : 0.75) * (1 - Math.abs(x - width / 2) / (width / 2)) ** 0.6 || 0;
      pen.fillRect(x - 0.75, 43 - tall, 1.5, tall);
    }
    const name = (edge && current() && { a: 'Start', b: 'End' }[edge]) || '';
    reading.textContent = (name && name + ' ') + time(value);
    dial.setAttribute('aria-label', (name ? name + ' of the range' : 'Position') + ', by frame');
    dial.setAttribute('aria-valuenow', value);
    dial.setAttribute('aria-valuetext', time(value));
  }
  function draw() {
    drawStrip();
    drawHead();
    const playing = !paused();
    icon(play, playing ? 'pause' : 'play', playing ? 'Pause' : current() ? 'Play range' : 'Play');
    icon(sound, video.muted ? 'muted' : 'sound', video.muted ? 'Turn the sound on' : 'Mute');
    if (playing || now() > 0 || getMark()) start.hidden = true;
  }
  let gliding;
  function setView(a, b) {
    const size = Math.min(duration, b - a);
    a = clamp(a, 0, duration - size);
    view = [a, a + size];
    drawStrip();
  }
  const closest = Math.min(duration, 1000);
  function glide(a, b) {
    cancelAnimationFrame(gliding);
    const size = clamp(b - a, closest, duration);
    a = clamp(a, 0, duration - size);
    const from = view,
      to = [a, a + size],
      begun = performance.now(),
      quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (from.every((v, i) => Math.abs(v - to[i]) < 1)) return;
    (function go() {
      const k = quick ? 1 : clamp((performance.now() - begun) / 220),
        done = 1 - (1 - k) ** 3;
      if (drag || pinch || signal.aborted) return;
      const [x, y] = from.map((v, i) => v + (to[i] - v) * done);
      setView(x, y);
      drawHead();
      if (k < 1) gliding = requestAnimationFrame(go);
    })();
  }
  function approach({ a, b }) {
    const room = Math.max((b - a) * 0.35, 400);
    glide(a - room, b + room);
  }

  // ---- Marking ----
  // A range in hand changes and keeps its note. A new one takes the place of a mark without a note.
  function put(a, b) {
    const mark = getMark();
    live = null;
    if (mark?.a != null) change(range(a, b, mark));
    else select(range(a, b));
    draw();
  }
  function move(key, cut) {
    const r = current(),
      t = cuts[clamp(cut, 0, last + 1)];
    if (!r || (key === 'a' ? t >= r.b : t <= r.a)) return;
    live = { ...r, [key]: t };
    edge = key;
    seek(key === 'a' ? cut : cut - 1);
    draw();
  }
  let turned = false; // A frame in hand follows the dial
  function settle() {
    if (live) put(live.a, live.b);
    if (turned) change(still(frameAt(now()), getMark().rect));
    turned = false;
  }
  function nudge(by) {
    const r = current();
    if (!video.paused) halt();
    if (edge && r) return move(edge, cutAt(r[edge]) + by);
    turned ||= isFrame(getMark()) && covers(getMark());
    seek(frameAt(now()) + by);
  }

  // ---- The strip ----
  const fingers = new Map();
  let pinch = null;
  const spotAt = (x) => {
    const { left, width } = strip.getBoundingClientRect();
    return cutAt(clamp(view[0] + ((x - left) / width) * (view[1] - view[0]), 0, duration));
  };
  const capture = (el, e) => {
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* The pointer is already gone. */
    }
  };
  strip.addEventListener('touchmove', (e) => e.cancelable && e.preventDefault(), { passive: false });
  strip.onpointerdown = (e) => {
    if (e.button) return;
    capture(strip, e);
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, e.clientX);
      if (fingers.size === 2) {
        const [x, y] = fingers.values();
        live = drag = null;
        pinch = { apart: Math.max(20, Math.abs(x - y)), view, x: (x + y) / 2 };
        return draw();
      }
    }
    if (!e.isPrimary) return;
    halt();
    cancelAnimationFrame(gliding);
    const touch = e.pointerType !== 'mouse',
      r = current();
    drag = { id: e.pointerId, x: e.clientX, at: e.clientX, offset: 0, least: touch ? 10 : 4, anchor: spotAt(e.clientX) };
    if (r) {
      // On the handle of an edge a tap takes it. Near one only a drag does, so a tap still moves the line.
      const { left, width } = strip.getBoundingClientRect(),
        [xa, xb] = [r.a, r.b].map((ms) => left + (percent(ms) / 100) * width),
        inside = Math.min(touch ? 14 : 4, (xb - xa) / 3),
        outside = touch ? 28 : 16,
        x = e.clientX;
      const nearA = !handles.a.hidden && x > xa - outside && x < xa + inside,
        nearB = !handles.b.hidden && x < xb + outside && x > xb - inside;
      if (nearA || nearB) {
        drag.edge = nearA && nearB ? (Math.abs(x - xa) < Math.abs(x - xb) ? 'a' : 'b') : nearA ? 'a' : 'b';
        drag.offset = (drag.edge === 'a' ? xa : xb) - x;
        drag.handle = drag.edge === 'a' ? x < xa + 1 && x > xa - 16 : x > xb - 1 && x < xb + 16;
      }
    }
    // The line answers the finger, whatever the gesture turns into.
    if (!drag.edge) seek(drag.anchor);
  };
  function pull() {
    const cut = spotAt(drag.at + drag.offset);
    if (drag.edge) return move(drag.edge, cut);
    if (cut === drag.anchor) return;
    edge = null;
    live = { a: cuts[Math.min(cut, drag.anchor)], b: cuts[Math.max(cut, drag.anchor)] };
    seek(cut > drag.anchor ? cut - 1 : cut);
    draw();
  }
  // Up close, holding a drag at one side brings more of the clip.
  function creep() {
    if (!drag?.moved || !zoomed() || signal.aborted) return;
    requestAnimationFrame(creep);
    const { left, width } = strip.getBoundingClientRect(),
      x = drag.at - left,
      by = (x > width - 12) - (x < 12);
    if (!by) return;
    const far = by * (view[1] - view[0]) * 0.012;
    setView(view[0] + far, view[1] + far);
    pull();
  }
  strip.onpointermove = (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e.clientX);
    if (pinch) {
      if (fingers.size < 2) return;
      const [x, y] = fingers.values(),
        { left, width } = strip.getBoundingClientRect(),
        was = pinch.view[1] - pinch.view[0],
        size = clamp((was * pinch.apart) / Math.max(20, Math.abs(x - y)), closest, duration),
        a = pinch.view[0] + ((pinch.x - left) / width) * was - (((x + y) / 2 - left) / width) * size;
      setView(a, a + size);
      return drawHead();
    }
    if (e.pointerId !== drag?.id) return;
    drag.at = e.clientX;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x) < drag.least) return;
      drag.moved = true;
      creep();
    }
    pull();
  };
  strip.onpointerup = (e) => {
    fingers.delete(e.pointerId);
    if (pinch) {
      if (!fingers.size) pinch = null;
      return;
    }
    if (e.pointerId !== drag?.id) return;
    const { edge: key, moved, handle, anchor, x, least } = drag;
    drag = null;
    if (key && moved) {
      settle();
      if (current()) approach(current());
    } else if (moved && live && Math.abs(e.clientX - x) >= least) {
      const { a, b } = live;
      live = null;
      seek(cutAt(a)); // Ready to play from its start
      select(range(a, b));
      approach({ a, b });
    } else {
      // A tap, also from a finger that rolled and came back
      live = null;
      edge = handle ? key : null;
      const r = current();
      if (edge) seek(edge === 'a' ? cutAt(r.a) : cutAt(r.b) - 1);
      else {
        seek(anchor);
        // Moving on lets a frame go, unless it has a note or was set aside.
        if (isFrame(getMark()) && getMark().frame !== frameAt(now())) select(null);
      }
    }
    draw();
    rouse();
  };
  strip.onpointercancel = (e) => {
    fingers.delete(e.pointerId);
    if (!fingers.size) pinch = null;
    if (e.pointerId !== drag?.id) return;
    live = drag = null;
    draw();
  };
  strip.onwheel = (e) => {
    if (!e.ctrlKey && !e.deltaX) return;
    e.preventDefault();
    const { left, width } = strip.getBoundingClientRect(),
      size = view[1] - view[0];
    if (e.ctrlKey) {
      const k = (e.clientX - left) / width,
        next = clamp(size * Math.exp(e.deltaY * 0.01), closest, duration),
        a = view[0] + k * size - k * next;
      setView(a, a + next);
    } else setView(view[0] + (e.deltaX * size) / width, view[1] + (e.deltaX * size) / width);
    drawHead();
  };
  const arrows = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
  function keys(e, by) {
    if (!arrows[e.key]) return;
    e.preventDefault();
    e.stopPropagation();
    by(arrows[e.key] * (e.shiftKey ? 10 : 1));
    settle();
  }
  strip.onkeydown = (e) => {
    if (e.target !== strip) return;
    keys(e, (by) => {
      edge = null;
      nudge(by);
    });
    if (e.key === ' ') {
      e.preventDefault();
      toggle();
    }
    const at = frameAt(now()),
      r = current();
    if (e.key === 'i') put(cuts[at], r?.b > cuts[at] ? r.b : duration);
    if (e.key === 'o') put(r && r.a < cuts[at + 1] ? r.a : 0, cuts[at + 1]);
  };
  for (const [key, el] of Object.entries(handles)) {
    el.onfocus = () => {
      if (!el.matches(':focus-visible')) return;
      edge = key;
      draw();
    };
    el.onkeydown = (e) => keys(e, (by) => ((edge = key), nudge(by)));
  }

  // The whole clip in one line, to go elsewhere while the strip is close.
  let roaming = false;
  function roam(e) {
    const { left, width } = map.getBoundingClientRect(),
      t = clamp((e.clientX - left) / width) * duration,
      half = (view[1] - view[0]) / 2;
    seek(frameAt(t));
    setView(t - half, t + half);
    drawHead();
  }
  map.addEventListener('touchmove', (e) => e.cancelable && e.preventDefault(), { passive: false });
  map.onpointerdown = (e) => {
    capture(map, e);
    halt();
    cancelAnimationFrame(gliding);
    edge = null;
    roaming = true;
    roam(e);
  };
  map.onpointermove = (e) => roaming && roam(e);
  map.onpointerup = map.onpointercancel = () => {
    roaming = false;
    draw();
    rouse();
  };
  all.onclick = () => glide(0, duration);

  // ---- The dial: one frame in each notch ----
  let turn = null;
  dial.addEventListener('touchmove', (e) => e.cancelable && e.preventDefault(), { passive: false });
  dial.onpointerdown = (e) => {
    capture(dial, e);
    halt();
    turn = { x: e.clientX, from: e.clientX };
  };
  dial.onpointermove = (e) => {
    if (!turn || (!turn.moved && Math.abs(e.clientX - turn.from) < 6)) return;
    turn.moved = true;
    const by = Math.trunc((turn.x - e.clientX) / 9);
    if (!by) return;
    turn.x -= by * 9;
    nudge(by);
  };
  dial.onpointerup = dial.onpointercancel = (e) => {
    if (turn && !turn.moved && e.type === 'pointerup') {
      const { left, width } = dial.getBoundingClientRect(),
        side = e.clientX - left - width / 2;
      if (Math.abs(side) > 14) nudge(Math.sign(side));
    }
    turn = null;
    settle();
    rouse();
  };
  dial.onkeydown = (e) => keys(e, nudge);

  // ---- The picture ----
  // An area is drawn as on a photo: hold still and drag, or drag sideways. An upright swipe scrolls the chat.
  let touch = null,
    drawing = null; // [left, top, right, bottom] while the finger is down
  const covers = (m) => (isFrame(m) ? frameAt(now()) === m.frame : now() >= m.a - 1 && now() < m.b);
  function shown() {
    if (drawing) return drawing;
    const mark = getMark();
    return !live && mark?.rect && (paused() || !isFrame(mark)) && covers(mark) ? mark.rect : null;
  }
  function drawArea() {
    const rect = shown();
    area.hidden = !rect;
    over.hidden = !!rect;
    if (!rect) return;
    const [x, y, u, v] = rect;
    Object.assign(area.style, { left: x * 100 + '%', top: y * 100 + '%', width: (u - x) * 100 + '%', height: (v - y) * 100 + '%' });
  }
  function putArea(rect, same) {
    const mark = getMark(),
      frame = frameAt(now());
    edge = null;
    if (mark?.a != null && covers(mark)) change(range(mark.a, mark.b, { rect, frame }));
    else if (same) change(still(frame, rect));
    else select(still(frame, rect));
  }
  // While a note is written the picture is there to look at. A tap plays it and the mark stays as it is.
  const looking = () => !!screen.closest('.noting');
  const at = (e) => {
    const { left, top, width, height } = pane.getBoundingClientRect();
    return [clamp((e.clientX - left) / width), clamp((e.clientY - top) / height)];
  };
  const box = ([x, y], [u, v]) => {
    const w = Math.max(0.03, Math.abs(u - x)),
      h = Math.max(0.05, Math.abs(v - y)),
      a = clamp(u < x ? x - w : x, 0, 1 - w),
      b = clamp(v < y ? y - h : y, 0, 1 - h);
    return [a, b, a + w, b + h];
  };
  pane.addEventListener('touchmove', (e) => touch?.owned && e.cancelable && e.preventDefault(), { passive: false });
  // Letting an area go brings back the buttons under it. The same tap must not press one.
  pane.addEventListener('touchend', (e) => e.cancelable && e.preventDefault(), { passive: false });
  pane.oncontextmenu = (e) => touch && e.preventDefault();
  pane.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return;
    capture(pane, e);
    const from = at(e),
      finger = e.pointerType === 'touch',
      { width, height } = pane.getBoundingClientRect(),
      rect = shown();
    const mine = (touch = { id: e.pointerId, from, x: e.clientX, y: e.clientY, finger });
    if (!times || looking()) return;
    if (rect) {
      const [x, y, u, v] = rect;
      const [corner, away] = [[x, y], [u, y], [x, v], [u, v]]
        .map((c) => [c, Math.hypot((c[0] - from[0]) * width, (c[1] - from[1]) * height)])
        .sort((m, n) => m[1] - n[1])[0];
      if (away < (finger ? 22 : 12)) {
        touch.fixed = [corner[0] === x ? u : x, corner[1] === y ? v : y];
        touch.offset = corner.map((c, i) => c - from[i]);
      } else if (from[0] > x && from[0] < u && from[1] > y && from[1] < v) touch.carried = rect;
      touch.owned = !!(touch.fixed || touch.carried);
    }
    if (!finger || touch.owned) return;
    touch.hold = setTimeout(() => {
      if (touch !== mine || mine.swiped) return;
      mine.owned = mine.held = true;
      halt();
      const [w, h] = [Math.min(1, 90 / width), Math.min(1, 90 / height)],
        a = clamp(from[0] - w / 2, 0, 1 - w),
        b = clamp(from[1] - h / 2, 0, 1 - h);
      drawing = [a, b, a + w, b + h];
      draw();
    }, 400);
  };
  pane.onpointermove = (e) => {
    if (e.pointerId !== touch?.id || !times || touch.swiped || looking()) return;
    if (!touch.moved) {
      const [dx, dy] = [Math.abs(e.clientX - touch.x), Math.abs(e.clientY - touch.y)];
      if (Math.hypot(dx, dy) < (touch.finger ? 8 : 4)) return;
      clearTimeout(touch.hold);
      if (touch.finger && !touch.owned && dy > dx * 1.2) return void (touch.swiped = true);
      touch.moved = touch.owned = true;
      halt();
    }
    const to = at(e),
      { carried, fixed, offset, from } = touch;
    if (carried) {
      const [x, y, u, v] = carried,
        [w, h] = [u - x, v - y],
        a = clamp(x + to[0] - from[0], 0, 1 - w),
        b = clamp(y + to[1] - from[1], 0, 1 - h);
      drawing = [a, b, a + w, b + h];
    } else drawing = fixed ? box(fixed, to.map((v, i) => clamp(v + offset[i]))) : box(from, to);
    drawArea();
  };
  pane.onpointerup = (e) => {
    if (e.pointerId !== touch?.id) return;
    clearTimeout(touch.hold);
    const { swiped, carried, fixed } = touch,
      rect = drawing;
    touch = drawing = null;
    if (rect) putArea(rect, !!(carried || fixed));
    else if (swiped || carried || fixed) return;
    else if (shown() && paused() && !looking()) {
      // A tap beside an area lets it go.
      const mark = getMark();
      if (isFrame(mark)) select(null);
      else change(range(mark.a, mark.b));
    } else return toggle();
    draw();
    rouse();
  };
  pane.onpointercancel = (e) => {
    if (e.pointerId !== touch?.id) return;
    clearTimeout(touch.hold);
    touch = drawing = null;
    draw();
  };
  pane.onkeydown = (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      return toggle();
    }
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!by || !times) return;
    e.preventDefault();
    halt();
    const same = !!shown();
    let [x, y, u, v] = shown() ?? [0.35, 0.35, 0.65, 0.65];
    const [w, h] = [u - x, v - y],
      [dx, dy] = by.map((n) => n * 0.02);
    if (e.shiftKey) [u, v] = [clamp(u + dx, x + 0.03), clamp(v + dy, y + 0.05)];
    else {
      [x, y] = [clamp(x + dx, 0, 1 - w), clamp(y + dy, 0, 1 - h)];
      [u, v] = [x + w, y + h];
    }
    putArea([x, y, u, v], same);
    draw();
  };

  // ---- Buttons ----
  play.onclick = toggle;
  shot.onclick = () => {
    halt();
    const frame = frameAt(now()),
      mark = getMark();
    edge = null;
    if (!isFrame(mark) || mark.frame !== frame) select(still(frame));
    draw();
    rouse();
  };
  sound.onclick = () => (video.muted = !video.muted);
  whole.onclick = () => (video.requestFullscreen ? video.requestFullscreen().catch(() => {}) : video.webkitEnterFullscreen());
  on('fullscreenchange', () => (video.controls = document.fullscreenElement === video), document);
  const shape = () => video.videoWidth && screen.style.setProperty('--ratio', video.videoWidth / video.videoHeight);
  on('loadedmetadata', () => {
    shape();
    if (spot > 0) {
      target = spot;
      ask();
    }
  });
  const sized = new ResizeObserver(draw);
  sized.observe(strip);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw, { signal });
  draw();

  function show(mark) {
    halt();
    edge = null;
    if (isFrame(mark)) seek(mark.frame);
    else {
      seek(cutAt(mark.a));
      approach(mark);
    }
  }
  return {
    hint: times ? 'Drag across the strip to mark a part, or on the picture to mark an area.' : 'Drag across the strip to mark a part.',
    mark(mark) {
      live = null;
      if (!mark) {
        edge = null;
        glide(0, duration);
      }
      draw();
    },
    list: draw,
    pick(mark) {
      select(mark);
      show(mark);
      draw();
      rouse();
    },
    show,
    dispose() {
      events.abort();
      sized.disconnect();
      clearTimeout(watch);
      clearTimeout(touch?.hold);
      cancelAnimationFrame(following);
      cancelAnimationFrame(gliding);
      video.controls = false;
      screen.style.removeProperty('--ratio');
      for (const el of [pane, start, over, root]) el.remove();
    },
  };
}
