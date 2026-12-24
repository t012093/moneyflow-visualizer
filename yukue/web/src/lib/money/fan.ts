/**
 * 「ほかの使いみち」の図：国の予算の線が左の端から入り、使いみちごとに下りる。線の数は、国の予算の川と同じ（およそ1兆円で1本）。
 * 下の線から先に下りるので、線は交わらない。広い画面は1枚の絵、細い画面は行ごとの短い束
 */
import { countLines, f1, lineUnit, shades, strokes, sum, type FlowItem, type Stroke } from '../flow/lines.ts';

/** 図の横の大きさと、列の左の端（ページの余白） */
export const FAN_W = 1440;
const EDGE = 40;
const PITCH = 1.6;
const DROP = 54;
/** 細い画面の束：横の大きさと、線の間 */
export const TUFT_W = 130;
const TUFT_PITCH = 1.13;
/** 1枚の絵にする、使いみちの数。これより多いときは、どの幅でも行にする（列がせまくて、名前が入らない） */
export const FAN_MAX = 9;

export interface FanItem {
  item: FlowItem;
  /** 広い画面の線（左の端から、列の上まで） */
  fall: Stroke[];
  /** 細い画面の束と、その高さ */
  tuft: Stroke[];
  tuftH: number;
}
export interface Fan {
  h: number;
  unit: number;
  items: FanItem[];
}

export function fanOf(uses: readonly FlowItem[], total: number): Fan {
  const unit = lineUnit(total || sum(uses.map(u => u.oku)));
  const got = countLines(uses, unit), all = sum(got.map(g => g.n)), h = Math.ceil(all * PITCH + DROP);
  const step = (FAN_W - 2 * EDGE) / Math.max(1, uses.length);
  let left = all;
  const items = got.map(({ item, n, dash }, i): FanItem => {
    const sh = shades(n, i + 11), bottom = left;
    left -= n;
    const fall = Array.from({ length: n }, (_, j) => {
      const y = 1 + (bottom - 1 - j) * PITCH, x = EDGE + 1 + i * step + j * PITCH, r = 14 + j * PITCH;
      return `M${-FAN_W} ${f1(y)}H${f1(x - r)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x)} ${f1(y + r)}V${h}`;
    });
    const tuft = Array.from({ length: n }, (_, j) => `M-10 ${f1(1.2 + j * TUFT_PITCH)}H${TUFT_W}`);
    return { item, fall: strokes(fall, sh, dash), tuft: strokes(tuft, sh, dash), tuftH: Math.max(4, Math.ceil((n * TUFT_PITCH + 2) / 2) * 2) };
  });
  return { h, unit, items };
}
