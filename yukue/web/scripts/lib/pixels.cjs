/*
 * 画面の絵（PNG）を、点の色として読む。文字のうしろの地の色は、CSS をさかのぼっても分からない（帯や池は、うしろに描いた図の塗り。
 * 線が文字の下を通ることもある）ので、描かれた絵から読むための道具。Playwright の screenshot の形（8ビットの RGB・RGBA、飛び越しなし）だけを読む。
 */
const zlib = require('zlib');

/** PNG → { w, h, ch（1点のバイト数）, px（左上から、行ごとに） } */
function readPng(buf) {
  let at = 8;
  let w = 0;
  let h = 0;
  let ch = 4;
  const parts = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR') {
      w = buf.readUInt32BE(at + 8);
      h = buf.readUInt32BE(at + 12);
      const [bits, kind, , , lace] = buf.subarray(at + 16, at + 21);
      if (bits !== 8 || (kind !== 2 && kind !== 6) || lace) throw new Error(`読めない PNG（${bits}ビット・種類${kind}）`);
      ch = kind === 6 ? 4 : 3;
    } else if (type === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const row = w * ch;
  const px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)];
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? px[to + i - ch] : 0;
      const b = y ? px[to + i - row] : 0;
      let v = raw[from + i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const c = y && i >= ch ? px[to + i - row - ch] : 0;
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[to + i] = v;
    }
  }
  return { w, h, ch, px };
}

const lin = v => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const LIN = Array.from({ length: 256 }, (_, i) => lin(i));
const lum = (r, g, b) => 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b];
/** 2つの色 [r,g,b] の濃さの差（WCAG のコントラスト比） */
const contrast = (a, b) => {
  const x = lum(...a);
  const y = lum(...b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** 透けた色 f（[r,g,b,a]）を、地 b に重ねた色 */
const over = (f, b) => [0, 1, 2].map(i => Math.round(f[i] * f[3] + b[i] * (1 - f[3])));

/** 絵の中の四角（左・上・右・下）にある色と、その点の数。多い順の [[r,g,b], 数] */
function coloursIn(img, [l, t, r, b]) {
  const seen = new Map();
  const [x0, x1] = [Math.max(0, Math.floor(l)), Math.min(img.w, Math.ceil(r))];
  const [y0, y1] = [Math.max(0, Math.floor(t)), Math.min(img.h, Math.ceil(b))];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * img.w + x) * img.ch;
      const k = (img.px[i] << 16) | (img.px[i + 1] << 8) | img.px[i + 2];
      seen.set(k, (seen.get(k) || 0) + 1);
    }
  }
  return [...seen].sort((a, b) => b[1] - a[1]).map(([k, n]) => [[k >> 16, (k >> 8) & 255, k & 255], n]);
}

module.exports = { readPng, contrast, over, coloursIn };
