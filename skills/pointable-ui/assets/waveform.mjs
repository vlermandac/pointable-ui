// Plot a compact envelope. The numeric fields retain millisecond precision.
export function waveform(audio, { peaks, seconds }, from, to) {
  const wrap = document.createElement('div');
  wrap.className = 'wave';
  wrap.setAttribute('aria-hidden', 'true');
  const bars = peaks.map((value) => {
    const bar = document.createElement('i');
    bar.style.height = Math.max(3, value) + '%';
    wrap.append(bar);
    return bar;
  });
  const head = document.createElement('span');
  wrap.append(head);
  // Use round steps for dragging. The last bar always reaches the end.
  const scale = seconds >= 10 ? 10 : seconds >= 1 ? 100 : 1000;
  const timeAt = (i) => i === bars.length ? seconds : Math.round((i * seconds * scale) / bars.length) / scale;
  function draw() {
    const a = from.valueAsNumber, b = to.valueAsNumber;
    bars.forEach((bar, i) => {
      const time = timeAt(i);
      bar.classList.toggle('on', time >= a && time < b);
    });
  }
  function seek() {
    head.style.left = Math.min(100, (audio.currentTime / seconds) * 100) + '%';
  }
  function at(e) {
    const rect = wrap.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    return timeAt(Math.round(fraction * bars.length));
  }
  // Keep a touch drag from swallowing the next tap on Mark range.
  wrap.addEventListener('touchmove', (e) => {
    if (e.touches.length === 1 && e.cancelable) e.preventDefault();
  }, { passive: false });
  let start;
  wrap.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    wrap.setPointerCapture(e.pointerId);
    audio.pause();
    start = { id: e.pointerId, time: at(e), a: from.value, b: to.value };
  };
  wrap.onpointermove = (e) => {
    if (e.pointerId !== start?.id) return;
    const t = at(e);
    from.value = Math.min(t, start.time);
    to.value = Math.max(t, start.time);
    draw();
  };
  wrap.onlostpointercapture = wrap.onpointercancel = (e) => {
    if (e.pointerId !== start?.id) return;
    from.value = start.a;
    to.value = start.b;
    start = null;
    draw();
  };
  wrap.onpointerup = (e) => {
    if (e.pointerId !== start?.id) return;
    if (at(e) === start.time) {
      audio.currentTime = start.time;
      wrap.onpointercancel(e);
    } else {
      wrap.onpointermove(e);
      start = null;
      from.oninput();
      audio.currentTime = from.valueAsNumber;
    }
  };
  audio.before(wrap);
  seek();
  return { draw, seek };
}
