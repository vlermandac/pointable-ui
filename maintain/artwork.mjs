import { execFileSync } from 'node:child_process';

// Original screen-print illustration. Generate the ridgelines and sky from a fixed seed.
export function poster(path) {
  let seed = 178;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const star = 'M0 -11 L1.6 -2 10 0 1.6 2 0 11 -1.6 2 -10 0 -1.6 -2Z';
  const svg = [
    `<svg width="1440" height="1080" viewBox="0 0 1440 1080" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x2="0" y2="1">
    <stop stop-color="#101836"/><stop offset=".26" stop-color="#183d70"/><stop offset=".48" stop-color="#4a74a1"/>
    <stop offset=".61" stop-color="#d39691"/><stop offset=".75" stop-color="#ffb362"/><stop offset="1" stop-color="#ff6e42"/></linearGradient>
    <radialGradient id="heat"><stop stop-color="#ff9f48"/><stop offset=".36" stop-color="#ff9448"/><stop offset=".56" stop-color="#fe7346" stop-opacity=".65"/><stop offset="1" stop-color="#ff943c" stop-opacity="0"/></radialGradient>
    <radialGradient id="halo"><stop offset=".76" stop-color="#fff7cd"/><stop offset=".82" stop-color="#ffea9b"/><stop offset=".88" stop-color="#ff9c41" stop-opacity=".68"/><stop offset="1" stop-color="#ff8c44" stop-opacity="0"/></radialGradient>
    <linearGradient id="night" x2=".35" y2="1"><stop stop-color="#0b1532"/><stop offset="1" stop-color="#26203b"/></linearGradient>
    <radialGradient id="spark"><stop stop-color="white"/><stop offset=".25" stop-color="#fff0b0"/><stop offset="1" stop-color="#ff9945" stop-opacity="0"/></radialGradient>
  </defs>
  <path fill="url(#sky)" d="M0 0H1440V1080H0Z"/>
  <circle cx="946" cy="387" r="538" fill="url(#heat)" />
  <g fill="#fff5dd">`,
  ];
  for (let n = 0; n < 1100; n++) {
    const x = rnd() * 1440,
      y = rnd() * 670;
    if (x < 620 && y < 210) continue;
    svg.push(`<circle cx="${x}" cy="${y}" r="${0.4 + rnd() ** 5 * 2.4}" opacity="${rnd() * 0.85 + 0.1}"/>`);
  }
  for (const [x, y, s] of [
    [83, 290, 0.9],
    [455, 381, 1.3],
    [628, 146, 1],
    [1290, 189, 1.1],
    [1225, 480, 0.75],
    [277, 477, 0.85],
    [753, 592, 0.65],
  ])
    svg.push(`<path transform="translate(${x} ${y}) scale(${s})" d="${star}"/>`);
  svg.push(`</g>
  <g fill="none" stroke="#ffe9ca" stroke-width="1.8" opacity=".68">
    <path d="M-10 671Q620 272 1450 286" stroke-dasharray="6 12"/>
    <circle cx="946" cy="387" r="270" stroke-dasharray="2 9"/>
    <circle cx="946" cy="387" r="338" opacity=".55"/>
    <path d="M-40 500Q1040 681 1510 -60"/>
  </g>
  <g fill="#fff0d4"><circle cx="463" cy="529" r="5"/><circle cx="1302" cy="179" r="5"/></g>
  <circle cx="946" cy="387" r="253" fill="url(#halo)"/>
  <circle cx="946" cy="387" r="204" fill="#fff2ad"/>
  <circle cx="941" cy="380" r="201" fill="url(#night)"/>
  <circle cx="1099" cy="516" r="84" fill="url(#spark)"/>
  <path fill="#fffcef" d="M1099 432l5 78 116 6 -116 5 -5 79 -5 -79 -104 -5 104 -6Z"/>
  <g fill="#fffbdf" font-family="DejaVu Sans">
    <text x="72" y="126" font-size="70" letter-spacing="12" font-weight="bold">ATACAMA</text>
    <text x="78" y="175" font-size="22" letter-spacing="7">SOUTHERN OBSERVATORY</text>
  </g>`);
  const ridge = (ys, fill, edge, rough) => {
    const pts = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const x0 = (1440 * i) / (ys.length - 1),
        x1 = (1440 * (i + 1)) / (ys.length - 1);
      const mid = (x1, y1, x2, y2, a) => {
        if (x2 - x1 < 3) {
          pts.push([x1, y1]);
          return;
        }
        const x = (x1 + x2) / 2,
          y = (y1 + y2) / 2 + (rnd() - 0.5) * a;
        mid(x1, y1, x, y, a * 0.64);
        mid(x, y, x2, y2, a * 0.64);
      };
      mid(x0, ys[i], x1, ys[i + 1], rough);
    }
    pts.push([1440, ys.at(-1)]);
    svg.push(`<path fill="${fill}" d="M${pts.join(' L')}V1080H0Z"/>`);
    if (edge)
      for (let i = 0; i < pts.length - 1; i++) {
        const [x, y] = pts[i],
          [u, v] = pts[i + 1];
        if (y - v > 1 || rnd() < 0.2) continue;
        const length = rnd() * 60;
        svg.push(
          `<path d="M${x} ${y}L${u + 1} ${v}l${length * 0.67} ${length}Z" opacity="${0.2 + rnd() * 0.45}" fill="${edge}"/>`,
        );
      }
  };
  ridge(
    [642, 702, 621, 688, 653, 710, 665, 718, 741, 692, 704, 635, 674, 579, 644],
    '#995c78',
    '#ffb469',
    60,
  );
  ridge(
    [729, 661, 708, 658, 695, 768, 735, 804, 766, 789, 738, 702, 667, 697, 636],
    '#5a4876',
    '#ee836b',
    48,
  );
  ridge(
    [710, 755, 738, 802, 777, 776, 832, 838, 860, 804, 811, 769, 750, 686, 713],
    '#303865',
    '#a56473',
    44,
  );
  ridge(
    [807, 813, 789, 818, 848, 840, 889, 914, 895, 869, 861, 820, 806, 765, 744],
    '#15274c',
    '#5f4b69',
    37,
  );
  for (let i = 0; i < 178; i++) {
    const x = 540 + rnd() * 900,
      y = 965 - (x - 540) * 0.14 + rnd() * 60;
    svg.push(`<ellipse cx="${x}" cy="${y}" rx="${1 + rnd() * 3}" ry="1.6" fill="#ffc987"/>`);
  }
  // Observatory silhouette, illuminated shutter and access rail.
  svg.push(`<g transform="translate(327,742)">
    <path fill="#0b162c" d="M-145 46V-24H-130A130 130 0 0 1 130 -24H145V46Z"/>
    <path fill="#f69b6e" d="M-3 -154A130 130 0 0 1 130 -24H117Q104 -130 -3 -154M-138 -23H145V-17H-138Z"/>
    <path fill="#324164" d="M-8 -151Q70 -132 82 -26H96Q88 -137 -8 -151"/>
    <path fill="#0a1225" d="M-38 -159H4Q54 -130 60 -25H12Q9 -117 -38 -159"/>
    <path d="M-144 -7H144M-133 6H135M-142 -9V18M141 -9V18" fill="none" stroke-width="3" stroke="#52617a"/>
    <path fill="#ffa35f" d="M77 16H94V31H77ZM103 16H120V31H103Z"/>
    <path fill="#0a1326" d="M-224 67V6H-143V80ZM129 45H250V81H129Z"/>
    <path stroke="#0a1225" stroke-width="4" d="M-175 13V-84M-195 -54H-155M-185 -70H-165"/>
    <circle cx="-175" cy="-84" r="4.8" fill="#ff794c"/>
  </g>`);
  ridge([786, 768, 779, 779, 780, 794, 851, 886, 906, 959, 977, 986, 1002, 1032, 1045], '#0a1429', null, 21);
  ridge(
    [964, 989, 990, 1021, 1039, 1050, 1034, 1007, 979, 960, 928, 881, 863, 833, 840],
    '#081123',
    null,
    23,
  );
  svg.push(`<g fill="#fff6de" font-family="DejaVu Sans Mono" font-size="21" letter-spacing="4">
  <text x="77" y="1012">23° S   /   68° W</text><text x="1195" y="1012">No. 01</text>
  </g><path d="M394 1005H1147" stroke="#aab4c7" opacity=".6" stroke-width="1.6"/></svg>`);
  const png = execFileSync('rsvg-convert', { input: svg.join(''), maxBuffer: 10e6 });
  execFileSync(
    'magick',
    [
      'png:-',
      '-seed',
      '19',
      '-attenuate',
      '0.19',
      '+noise',
      'Gaussian',
      '-sampling-factor',
      '4:4:4',
      '-quality',
      '90',
      path,
    ],
    { input: png },
  );
}

// Twelve short synthesized bell tones.
export function bells(path) {
  const rate = 24000,
    signal = Buffer.alloc(12 * rate * 2);
  const melody = [0, 7, 12, 16, 14, 7, 4, 11, 14, 19, 16, 12];
  for (let i = 0; i < rate * 12; i++) {
    let sample = 0;
    for (let j = 0; j < melody.length; j++) {
      const t = i / rate - j;
      if (t < 0) break;
      const phase = t * 2 * Math.PI * 220 * 2 ** (melody[j] / 12);
      sample +=
        Math.min(1, t * 110) *
        Math.exp(-t * 2.5) *
        (0.49 * Math.sin(phase) + 0.095 * Math.sin(phase * 2.007) + 0.07 * Math.sin(phase * 3.99));
    }
    signal.writeInt16LE(Math.round(32000 * sample), 2 * i);
  }
  execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      's16le',
      '-ar',
      String(rate),
      '-ac',
      '1',
      '-i',
      'pipe:0',
      '-b:a',
      '68k',
      path,
    ],
    { input: signal },
  );
}

// A synthetic transit with limb darkening and a small opaque body crossing a stellar disk.
export function transit(dir) {
  const w = 720,
    h = 404,
    rate = 24,
    frames = 8 * rate;
  const pixels = Buffer.alloc(w * h * 3);
  let seed = 277;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const channel = (v) => Math.min(255, Math.max(0, Math.round(v)));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x - w / 2,
        v = y - h / 2,
        r = Math.hypot(u, v) / 142,
        angle = Math.atan2(v, u);
      const i = 3 * (y * w + x);
      const rays = 1 + 0.1 * Math.cos(33 * angle) + 0.03 * Math.cos(127 * angle) + 0.06 * Math.cos(7 * angle);
      const halo = rays * (0.5 * Math.exp(-Math.abs(r - 1) * 5) + 0.3 * Math.exp(-Math.abs(r - 1) * 23));
      const sky = rand() > 0.9991 ? rand() * 155 : 0;
      let rgb = [8 + 250 * halo + sky, 13 + 95 * halo + sky, 34 + 31 * halo + sky];
      if (r < 1) {
        const limb = 0.5 + 0.5 * Math.sqrt(1 - r * r);
        const texture =
          17 * Math.sin(0.2 * u + Math.sin(0.14 * v)) * Math.cos(0.32 * v + Math.sin(u * 0.3)) +
          (rand() - 0.5) * 52;
        const intensity = limb * (1 + 0.07 * Math.sin(0.06 * v + 0.8 * Math.sin(u * 0.047))) + texture / 550;
        rgb = [206 + 76 * intensity, 42 + 144 * intensity, 7 + 65 * intensity ** 2];
      }
      for (let c = 0; c < 3; c++) pixels[i + c] = channel(rgb[c]);
    }
  const film = Buffer.alloc(w * h * 3 * frames);
  for (let n = 0; n < frames; n++) {
    const frame = film.subarray(pixels.length * n, pixels.length * (n + 1));
    pixels.copy(frame);
    const phase = (n / frames - 0.5) * 0.6;
    const cx = w / 2 + 905 * Math.sin(phase),
      cy = h / 2 + 27 * Math.cos(phase) - 14 * Math.sin(phase);
    for (let y = Math.floor(cy - 36); y <= cy + 36; y++)
      for (let x = Math.floor(cx - 36); x <= cx + 36; x++) {
        const i = 3 * (y * w + x),
          r = Math.hypot(x - cx, y - cy),
          alpha = Math.max(0, Math.min(1, 35.5 - r));
        for (let c = 0; c < 3; c++)
          frame[i + c] = channel(frame[i + c] * (1 - alpha) + [6, 9, 20][c] * alpha);
      }
  }
  const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', w + 'x' + h, '-r', String(rate), '-i', 'pipe:0'];
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      ...raw,
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-crf',
      '19',
      '-movflags',
      '+faststart',
      dir + '/transit.mp4',
    ],
    { input: film },
  );
}
