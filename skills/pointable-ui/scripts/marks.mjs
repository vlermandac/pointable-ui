// Shared by the offline sheet and the resolver.
export function codec() {
  const digits = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function encode(rect) {
    const corner = (x, y) => {
      const n = Math.round(x * 127) * 256 + Math.round(y * 255);
      return digits[n >> 10] + digits[(n >> 5) & 31] + digits[n & 31];
    };
    return corner(...rect) + corner(...rect.slice(2));
  }
  function decode(code) {
    const d = [...code].map((c) => digits.indexOf(c));
    if (d.length !== 6 || d.includes(-1)) throw Error('Invalid crop');
    return [0, 3].flatMap((i) => {
      const n = d[i] * 1024 + d[i + 1] * 32 + d[i + 2];
      return [(n >> 8) / 127, (n & 255) / 255];
    });
  }
  // Even on tiny source images a valid rectangle covers at least one pixel.
  function pixels(rect, width, height) {
    const [a, b, c, d] = rect.map((v, i) => Math.round(v * (i % 2 ? height : width)));
    const x = Math.min(width - 1, a),
      y = Math.min(height - 1, b);
    return [x, y, Math.max(c, x + 1), Math.max(d, y + 1)];
  }
  function col(n) {
    let s = '';
    for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }
  function cell(s) {
    const m = /^([A-Z]+)([1-9]\d*)$/.exec(s);
    if (!m) throw Error('Invalid cell');
    const result = [Number(m[2]), [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)];
    if (!result.every(Number.isSafeInteger)) throw Error('Cell outside supported range');
    return result;
  }
  function time(ms) {
    return (
      Math.floor(ms / 60000) +
      ':' +
      String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
      '.' +
      String(ms % 1000).padStart(3, '0')
    );
  }
  return { encode, decode, pixels, col, cell, time };
}
