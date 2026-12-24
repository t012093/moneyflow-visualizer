/** 池の帯（藍の面）の、上と下のふちの形と、締切の線の置き場所。 */
import { f1 } from './lines.ts';

/** ふちの絵の横と縦の大きさ */
export const RIM = { w: 1440, h: 96 } as const;
/** ふちの線：濃さ・太さ・色の強さ。いちばん外の線から */
const LINES: readonly (readonly [number, number, number])[] = [[3, 2.2, 1], [4, 1.4, 1], [2, 2, 1], [5, 1.3, 0.8], [2, 1.9, 0.9], [4, 1.3, 0.6], [2, 1.6, 0.8], [3, 1.2, 0.5]];
const EDGE = 46, CENTRE = 4;
const curve = (e: number, c: number): string => `0 ${f1(e)}Q720 ${f1(2 * c - e)} 1440 ${f1(e)}`;

/** 地の色で切りぬく形（帯の角を、まんなかが高い曲線にする） */
export const rimGround = `M1440 -9H0V${curve(EDGE, CENTRE).slice(2)}z`;
export const rimLines = LINES.map(([k, w, o], i) => ({ k, w, o, d: `M${curve(EDGE + i * 6.4, CENTRE + i * 4.2)}` }));

/** 線をずらして置ける行の数。これより遠い締切は、いちばん左の線を共にする（重なって太く見えないように） */
const APART = 14;
/**
 * i 番目（0 から、近い順）の締切の線の、左からの位置（0〜1）。近いものほど右。上のふちから下りて、自分の行で右へ曲がるので交わらない
 */
export const pondLine = (i: number, count: number): number => {
  const n = Math.min(APART, count);
  return n < 2 ? 0 : Math.max(0, n - 1 - i) / (n - 1);
};
/** 線をずらす幅の合わせた大きさ（px）。行が少ないときは、10px ずつ */
export const pondSpread = (count: number, wide: boolean): number => Math.min((wide ? 10 : 7) * Math.max(0, Math.min(APART, count) - 1), wide ? 40 : 21);
