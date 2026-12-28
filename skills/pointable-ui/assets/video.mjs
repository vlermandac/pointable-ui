// Embedded only for indexed videos. Retain one bitmap, never one per mark.
export function videoFrames({ video, page, stage, $, select, encode, decode, time, fit, stopClip, wake }) {
  const times = page.frameTimes;
  const capture = $('captureFrame'),
    tools = $('frameTools'),
    prev = $('prevFrame'),
    next = $('nextFrame');
  const photo = document.createElement('canvas');
  photo.id = 'framePhoto';
  const events = new AbortController();
  const on = (type, fn) => video.addEventListener(type, fn, { signal: events.signal });
  let index = null,
    playhead = null,
    pending = null,
    wanted = false; // Mark frame was tapped before there was a picture to take
  function label(n) {
    return 'Frame ' + (n + 1) + ' · ' + time(Math.round(times[n] / 1000));
  }
  function mark(rect) {
    const crop = rect && encode(rect);
    select({
      frame: index,
      playhead,
      rect: crop ? decode(crop) : [0, 0, 1, 1],
      code: '.F' + (index + 1) + (crop ? 'R' + crop : ''),
      summary: label(index),
      whole: !crop,
    });
  }
  function close() {
    pending = null;
    stage.inert = false;
    index = null;
    photo.remove();
    tools.hidden = stage.hidden = true;
    $('media').hidden = false;
    if (playhead != null) {
      video.pause();
      video.currentTime = playhead;
      playhead = null;
    }
    $('frameMessage').textContent = '';
  }
  const ready = () => !video.error && !video.seeking && video.readyState >= 2;
  function findFrame(us) {
    let lo = 0,
      hi = times.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (times[mid] <= us) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  function fail() {
    close();
    select(null);
    $('error').textContent = 'Frame unavailable. Seek and try again.';
  }
  function freeze(target, restore) {
    // Prefer the timestamp of the decoded picture over the player's running clock.
    let stamp;
    if (typeof VideoFrame === 'function') {
      try {
        const sample = new VideoFrame(video);
        stamp = sample.timestamp;
        sample.close();
      } catch {
        /* Some viewers expose video only via drawImage. */
      }
    }
    const n =
      stamp == null ? (target ?? findFrame(Math.round(video.currentTime * 1e6))) : findFrame(stamp + 2);
    if (target != null && n !== target) return fail();
    photo.width = video.videoWidth;
    photo.height = video.videoHeight;
    if (!photo.width || !photo.height) return fail();
    try {
      photo.getContext('2d').drawImage(video, 0, 0, photo.width, photo.height);
    } catch {
      return fail();
    }
    pending = null;
    wanted = false;
    $('wholeFrame').disabled = stage.inert = false;
    index = n;
    $('error').textContent = '';
    $('frameMessage').textContent = '';
    $('frameNumber').textContent = label(n);
    prev.disabled = n === 0;
    next.disabled = n === times.length - 1;
    // A hidden player can lose its clock. Keep the exact position, even within a long frame.
    playhead = video.currentTime;
    $('media').hidden = true;
    tools.hidden = stage.hidden = false;
    fit(photo.width, photo.height, matchMedia('(max-width:575px)').matches ? 390 : 560, Infinity);
    stage.prepend(photo);
    if (restore) select(restore);
    else mark();
  }
  function seek(n, restore) {
    if (!Number.isInteger(n) || n < 0 || n >= times.length || pending) return;
    stopClip();
    video.pause();
    pending = { n, restore };
    prev.disabled = next.disabled = true;
    $('wholeFrame').disabled = true;
    stage.inert = true;
    $('frameMessage').textContent = 'Finding frame…';
    if (video.readyState >= 1) position();
  }
  function position() {
    if (!pending) return;
    const { n, restore } = pending;
    const end = times[n + 1] ?? video.duration * 1e6;
    // History retains the sub-frame position. Stepping targets the interior of the new frame.
    const saved = restore?.playhead * 1e6;
    video.currentTime =
      saved >= times[n] && saved < end
        ? restore.playhead
        : (times[n] + Math.max(0, Math.min(5000, (end - times[n]) / 2))) / 1e6;
  }
  on('loadedmetadata', position);
  on('error', () => {
    if (pending) fail();
  });
  const settled = () => {
    if (!(pending || wanted) || !ready()) return;
    const request = pending;
    requestAnimationFrame(() => {
      if (pending === request && (request || wanted) && ready()) freeze(request?.n, request?.restore);
    });
  };
  on('seeked', settled);
  on('loadeddata', settled);
  on('canplay', settled);
  capture.onclick = () => {
    stopClip();
    video.pause();
    if (ready()) return freeze();
    wanted = true;
    wake();
  };
  prev.onclick = () => seek(index - 1);
  next.onclick = () => seek(index + 1);
  $('wholeFrame').onclick = () => mark();
  // Leaving lets the frame go. One with a note, or set aside with Mark another, stays in the list.
  $('exitFrame').onclick = () => {
    close();
    select(null);
  };
  return {
    get index() {
      return index;
    },
    photo,
    mark,
    seek,
    dispose() {
      events.abort();
      stage.inert = false;
      pending = null;
      wanted = false;
      photo.remove();
      tools.hidden = true;
      $('frameMessage').textContent = '';
    },
  };
}
