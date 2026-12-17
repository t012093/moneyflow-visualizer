/**
 * 流れ図（層になったサンキー図）の配置を計算する。
 * DOM には触れない純粋な関数で、入力（図の内容・入れ物の幅・オプション）から、
 * 項目の四角、帯の形、ラベルの位置、横スクロールが要るかどうかを返す。
 *
 * 決まりはデザインのファイル（design/yukue-sample/index.html の renderFlow）と同じ：
 * ・幅が 560px 以上なら、両端の列のラベルは図の外に置く。それより狭ければ、すべて図の内側に置く
 * ・列のあいだの幅は、内側に置くラベルの長さから決める（最低 64px）
 * ・必要な幅が入れ物の幅 + 8px を超えたら、図は必要な幅で描き、横スクロールにする
 * ・400px より狭いときは、短い名前と「兆」を使う
 * ・同じ列のラベルは、15px 以上はなして重ならないようにする
 *
 * 内訳の図（model.endLabels。分野 → 内訳の2列）は、内訳の名前を省かずに出すため、決まりを変える：
 * ・内訳のラベル（名前・金額・分野の中の割合）は、幅にかかわらず内訳の柱の右（図の外側）に置く
 * ・560px より狭いときは、分野の柱にラベルを付けない（分野の名前と金額は、図の上の見出しにある）。列のあいだは 40px から
 * ・1行で入りきらなければ、名前と金額を2行に分けて置く。それでも入らなければ、入らない名前だけを2行に折り返し、
 *   金額をその下の3行目に置く（splitName：かっこの前や「・」のあとなど、切れ目のよいところで分ける）。それでも入らなければ横スクロール
 * ・ラベルが右の外側にあるので、横スクロールにするのは、必要な幅が入れ物の幅 + 6px を超えたとき
 * ・ラベルはいつも自分の柱の真横（柱の中心の高さ）に置く。細い項目が続くところは、ラベルをずらすのではなく、
 *   柱のあいだを広げる（そのぶん図が高くなる）。1つの項目の「わく」（1行のラベルなら 22px、2行なら 30px、3行なら 44px、
 *   指で押す画面なら 44px 以上で、柱がそれより高ければ柱の高さ）が、となりの項目のわくに重ならないようにする
 *
 * 押せる範囲（どの図のどの列も同じ決まり。hitOf）：項目のわく（内訳の列は上のわく。ほかの列は柱とラベルをおおう高さ）を、
 * となりのわくとのすきまの真ん中まで広げたもの。となりの項目の押せる範囲とは重ならず、あいだに押しても何も当たらないすきまを残さない。
 * 列のはしの項目は、外側があいていれば 44px になるまで広げる。44px に足りない項目は、すきまの向こうのとなりが 44px 以上を保てるぶんだけ、
 * すきまを多くもらう（44px まで）
 */
import { textWidth } from './format.ts';
import type { FlowLink, FlowModel, FlowNode } from './flowModel.ts';

export interface LayoutOptions {
  /** 金額の書き方（単位の切り替えで変わる） */
  fmt: (v: number) => string;
  /** ホームや会話の中に置く、低めの図 */
  compact?: boolean;
  /** 文字幅の見積もり。指定しなければ textWidth */
  measure?: (s: string, fontSize?: number) => number;
  /** 指で押す画面（pointer: coarse）。内訳の図で、1つの項目の押せる高さを 44px 以上にする */
  coarse?: boolean;
}

export type Side = 'L' | 'R';
export type Anchor = 'start' | 'middle' | 'end';

export interface LaidLabel {
  /** 文字の基準点（text の x） */
  x: number;
  /** ラベルの中心の高さ。text の y は、これに 4 を足す */
  y: number;
  anchor: 'start' | 'end';
  name: string;
  /** 名前の行（3行のラベルでは、名前を2行に折り返したもの。ほかは name だけ） */
  nameLines: string[];
  value: string;
  /** 分野の中に占める割合（内訳の図だけ。「35.6%」）。なければ null */
  share: string | null;
  /** 1：名前と金額を1行に並べる ／ 2：名前の下の行に金額を置く ／ 3：名前を2行に折り返し、その下の行に金額を置く */
  lines: 1 | 2 | 3;
  /** 見積もった幅（1行なら 名前 + すきま 7px + 金額（+ すきま + 割合）。2行・3行なら いちばん長い行） */
  width: number;
  /** 帯の上に重なるので、文字にふちを付ける */
  halo: boolean;
}

export interface LaidNode {
  node: FlowNode;
  col: number;
  idx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  side: Side;
  /** 一般会計の柱にはラベルがない */
  label: LaidLabel | null;
  /** 押せる範囲（四角とラベルをおおい、となりの項目の押せる範囲とのすきままで。ふつうは真ん中で接する。hitOf） */
  hit: { x: number; y: number; w: number; h: number };
  /** 「内訳に進める」しるしの path。なければ null */
  chevron: string | null;
}

export interface LaidRibbon {
  link: FlowLink;
  /** model.links での位置 */
  index: number;
  /** 太さ */
  th: number;
  /** 出どころ側・行き先側の上端 */
  sy: number;
  ty: number;
  d: string;
}

export interface LaidHeader {
  col: number;
  x: number;
  y: number;
  anchor: Anchor;
  text: string;
}

export interface FlowLayout {
  /** viewBox の幅と高さ */
  width: number;
  height: number;
  /** 計算に使った入れ物の幅（260px を下回らない） */
  available: number;
  /** ラベルまで入れるのに必要な幅 */
  need: number;
  /** 入れ物に入りきらず、図だけ横スクロールにする */
  scrolled: boolean;
  /** 両端のラベルを図の外に置いている */
  outside: boolean;
  /** 短い名前を使っている */
  narrow: boolean;
  nodeW: number;
  /** 1兆円あたりの高さ（px） */
  scale: number;
  nodes: LaidNode[];
  ribbons: LaidRibbon[];
  headers: LaidHeader[];
}

export const MIN_WIDTH = 260;
export const LABEL_GAP = 15;
/** 2行のラベルのあいだ */
export const LABEL_GAP_2 = 28;
/** 内訳の図の、1つの項目のわくの高さ（柱がそれより低いとき）：1行のラベル・2行のラベル・3行のラベル・指で押す画面 */
export const SLOT_1 = 22;
export const SLOT_2 = 30;
export const SLOT_3 = 44;
export const SLOT_TOUCH = 44;
/** ラベルの縦の半分の高さ（1行・2行・3行。行の間は 14px） */
export const labelHalfOf = (lines: 1 | 2 | 3): number => (lines === 3 ? 21 : lines === 2 ? 14 : 11);
const TOP = 26;
const BOTTOM = 8;
/** 押せる範囲の上のはし（列の見出しの文字より下） */
export const HIT_TOP = 16;
/** 指で押すのに足りる高さ。列のはしの項目は、外側があいていれば、この高さになるまで外へ広げる */
export const HIT_TOUCH = 44;

/**
 * 項目の押せる範囲（縦）。同じ列のわく（slots：並び順の、上端と下端）から、列のすべての項目の分をまとめて決める。
 *   ・となりのわくとのあいだにすきまがあれば、すきまの真ん中まで広げる（となりの押せる範囲とは、そこで接して、重ならない）
 *   ・わくどうしが重なっていれば（細い項目が続くところで、ラベルの高さが柱のあいだより大きいとき）、自分のわくのまま
 *     （柱とラベルは、いつも自分の押せる範囲に入る。重なったところは、あとに描く項目が上になる）
 *   ・列のはし（いちばん上と下）は、外側があいていれば、高さが HIT_TOUCH になるまで外へ広げる（lo と hi は越えない）
 *   ・そのうえで、HIT_TOUCH に足りない項目は、すきまの向こうのとなりが HIT_TOUCH 以上のままでいられるぶんだけ、
 *     接するところを相手の側へずらして、すきまを多くもらう（HIT_TOUCH まで。相手のわくには入らない）。
 *     どちらも足りないときは、真ん中のまま。上のすきまから順に決める
 */
export function hitRangesOf(slots: readonly { top: number; bottom: number }[], lo: number, hi: number): { y: number; h: number }[] {
  const n = slots.length;
  const tops = slots.map((s, j) => (j > 0 ? Math.min(s.top, (slots[j - 1]!.bottom + s.top) / 2) : s.top));
  const bottoms = slots.map((s, j) => (j < n - 1 ? Math.max(s.bottom, (s.bottom + slots[j + 1]!.top) / 2) : s.bottom));
  // 列のはし：外へ広げる。列に1つだけなら、上下に半分ずつ。はしに着いたら、のこりは反対の側へ
  for (const j of n === 1 ? [0] : n > 1 ? [0, n - 1] : []) {
    const first = j === 0;
    const last = j === n - 1;
    let short = Math.max(0, HIT_TOUCH - (bottoms[j]! - tops[j]!));
    if (short > 0 && first && last) {
      const up = Math.min(short / 2, Math.max(0, tops[j]! - lo));
      tops[j] = tops[j]! - up;
      short -= up;
    }
    if (short > 0 && last) {
      const down = Math.min(short, Math.max(0, hi - bottoms[j]!));
      bottoms[j] = bottoms[j]! + down;
      short -= down;
    }
    if (short > 0 && first) tops[j] = tops[j]! - Math.min(short, Math.max(0, tops[j]! - lo));
  }
  // すきまの譲り合い：足りない側へ、接するところをずらす
  for (let j = 0; j + 1 < n; j++) {
    const a = slots[j]!;
    const b = slots[j + 1]!;
    if (a.bottom >= b.top) continue;
    const cut = bottoms[j]!;
    const ha = cut - tops[j]!;
    const hb = bottoms[j + 1]! - cut;
    let moved = cut;
    if (ha < HIT_TOUCH && hb > HIT_TOUCH) moved = cut + Math.min(HIT_TOUCH - ha, hb - HIT_TOUCH, b.top - cut);
    else if (hb < HIT_TOUCH && ha > HIT_TOUCH) moved = cut - Math.min(HIT_TOUCH - hb, ha - HIT_TOUCH, cut - a.bottom);
    bottoms[j] = moved;
    tops[j + 1] = moved;
  }
  return slots.map((_, j) => ({ y: tops[j]!, h: bottoms[j]! - tops[j]! }));
}

/** 1つの項目の押せる範囲（縦）。hitRangesOf の j 番目 */
export function hitOf(slots: readonly { top: number; bottom: number }[], j: number, lo: number, hi: number): { y: number; h: number } {
  return hitRangesOf(slots, lo, hi)[j] ?? { y: 0, h: 0 };
}

/** 帯の形。太さが 4px を超える帯は、上下に 0.75px のすきまを空ける */
export function ribbonPath(xa: number, ya: number, xb: number, yb: number, th: number): string {
  const g = th > 4 ? 0.75 : 0;
  const t = Math.max(th - 2 * g, 0.8);
  const y0 = ya + g;
  const y1 = yb + g;
  const mx = (xa + xb) / 2;
  const f = (n: number): string => n.toFixed(1);
  return `M${f(xa)},${f(y0)}C${f(mx)},${f(y0)} ${f(mx)},${f(y1)} ${f(xb)},${f(y1)}L${f(xb)},${f(y1 + t)}C${f(mx)},${f(y1 + t)} ${f(mx)},${f(y0 + t)} ${f(xa)},${f(y0 + t)}Z`;
}

/** 割合（0〜1）を「35.6%」の形に */
export const sharePct = (share: number): string => (Number.isFinite(share) ? (share * 100).toFixed(1) : '0.0') + '%';

/** 行のはじめに来てはいけない文字（閉じかっこ・句読点・のばす音・小さい仮名） */
const NO_START = new Set([...'）)」』】〕、。，．,.・ー〜：:%ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ']);
/** 行の終わりに来てはいけない文字（開きかっこ） */
const NO_END = new Set([...'（(「『【〔']);
const asciiWord = (c: string): boolean => /[0-9A-Za-z,.]/.test(c);

/**
 * 名前を2行に分ける。どの行も limit（px）に収まる切れ目のうち、かっこの前・閉じかっこのあと・「・」「、」のあと（切れ目のよいところ）を先にえらび、
 * 2行の長さがなるべくそろうところで分ける。切れ目のよいところで収まらなければ、ほかの文字のあいだ（閉じかっこの前・開きかっこのあと・
 * 数字や英字の中はのぞく）で分ける。どこで分けても収まらなければ、長いほうの行がいちばん短くなるところで分ける。分けられなければ null
 */
export function splitName(name: string, limit: number, measure: (s: string) => number = textWidth): [string, string] | null {
  const cs = [...name];
  const cuts: { a: string; b: string; w: number; good: boolean }[] = [];
  for (let i = 1; i < cs.length; i++) {
    const prev = cs[i - 1] ?? '';
    const next = cs[i] ?? '';
    if (NO_START.has(next) || NO_END.has(prev) || (asciiWord(prev) && asciiWord(next))) continue;
    const a = cs.slice(0, i).join('');
    const b = cs.slice(i).join('');
    const good = next === '（' || next === '(' || prev === '）' || prev === ')' || prev === '・' || prev === '、';
    cuts.push({ a, b, w: Math.max(measure(a), measure(b)), good });
  }
  if (!cuts.length) return null;
  const best = (xs: typeof cuts) => xs.reduce((x, y) => (y.w < x.w ? y : x));
  const fit = cuts.filter(c => c.w <= limit);
  const goodFit = fit.filter(c => c.good);
  const pick = goodFit.length ? best(goodFit) : fit.length ? best(fit) : best(cuts);
  return [pick.a, pick.b];
}

/** ラベルを上から順に minGap 以上はなす。下にはみ出したら、下から詰め直す */
export function spreadLabels<T extends { y: number }>(labs: T[], minGap: number, lo: number, hi: number): void {
  labs.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labs.length; i++) {
    const cur = labs[i];
    const prev = labs[i - 1];
    if (cur && prev && cur.y - prev.y < minGap) cur.y = prev.y + minGap;
  }
  const last = labs[labs.length - 1];
  if (last && last.y > hi) {
    last.y = hi;
    for (let i = labs.length - 2; i >= 0; i--) {
      const cur = labs[i];
      const next = labs[i + 1];
      if (cur && next && next.y - cur.y < minGap) cur.y = next.y - minGap;
    }
  }
  const first = labs[0];
  if (first && first.y < lo) first.y = lo;
}

interface Pos {
  x: number;
  y: number;
  h: number;
  col: number;
  idx: number;
  /** わくの高さ（柱の中心が、わくの中心） */
  slot: number;
}

export function layoutFlow(model: FlowModel, containerWidth: number, options: LayoutOptions): FlowLayout {
  const f = options.fmt;
  const tw = options.measure ?? textWidth;
  const W0 = Math.max(Math.round(containerWidth), MIN_WIDTH);
  const outside = W0 >= 560;
  const narrow = W0 < 400;
  const nodeW = W0 < 480 ? 8 : 10;
  const cols = model.cols.filter(c => c.nodes.length > 0);
  const nc = cols.length;
  const base = options.compact ? (W0 < 480 ? 290 : 310) : W0 < 480 ? 400 : 440;
  const maxN = Math.max(1, ...cols.map(c => c.nodes.length));
  // はじめに決める高さ。内訳の図では、細い項目のわくのぶん、あとで高くすることがある
  const height0 = Math.max(base, TOP + BOTTOM + maxN * 27);
  const innerH0 = height0 - TOP - BOTTOM;

  const firstCol = cols[0];
  const lastCol = cols[nc - 1];
  if (!firstCol || !lastCol) {
    return { width: W0, height: height0, available: W0, need: 0, scrolled: false, outside, narrow, nodeW, scale: 0, nodes: [], ribbons: [], headers: [] };
  }

  const padY = Math.max(6, Math.min(16, (innerH0 * 0.2) / Math.max(1, maxN - 1)));
  const nm = (nd: FlowNode): string => (narrow && nd.short) || nd.name;
  const val = (nd: FlowNode): string => (narrow ? f(nd.v).replace('兆円', '兆') : f(nd.v));
  const pctOf = (nd: FlowNode): string | null => (nd.share != null ? sharePct(nd.share) : null);
  // 内訳の図：狭いときは分野の柱にラベルを付けない。内訳のラベルは、1行で入らなければ2行にする
  const endLabels = !!model.endLabels && nc === 2;
  const bare = (ci: number): boolean => endLabels && !outside && ci === 0;
  const oneLine = (nd: FlowNode): number => {
    const p = pctOf(nd);
    return tw(nm(nd)) + 7 + tw(val(nd)) + (p ? 7 + tw(p) : 0);
  };
  const valLine = (nd: FlowNode): number => {
    const p = pctOf(nd);
    return tw(val(nd)) + (p ? 7 + tw(p) : 0);
  };
  const twoLine = (nd: FlowNode): number => Math.max(tw(nm(nd)), valLine(nd));
  // 3行のラベル：名前が limit に収まらないものだけ、名前を2行に折り返す（収まるものは2行のまま）
  let wrapLimit = Infinity;
  const wraps = new Map<string, [string, string] | null>();
  const wrapOf = (nd: FlowNode): [string, string] | null => {
    if (tw(nm(nd)) <= wrapLimit) return null;
    if (!wraps.has(nd.id)) wraps.set(nd.id, splitName(nm(nd), wrapLimit, s => tw(s)));
    return wraps.get(nd.id) ?? null;
  };
  const threeLine = (nd: FlowNode): number => {
    const w = wrapOf(nd);
    return w ? Math.max(tw(w[0]), tw(w[1]), valLine(nd)) : twoLine(nd);
  };

  /* ラベルの置き場所：幅があれば両端は図の外、中の列は右側。狭いときは全部を図の内側に置く（内訳の図は、内訳のラベルをいつも右の外側に） */
  const sideOf = (ci: number): Side =>
    endLabels ? (ci === 0 ? (outside ? 'L' : 'R') : 'R') : outside ? (ci === 0 && nc > 1 ? 'L' : 'R') : ci === nc - 1 && nc > 1 ? 'L' : 'R';
  /** その列のラベルが図の外側（左右の余白）に出るか */
  const outer = (ci: number): boolean => (outside && (ci === 0 || ci === nc - 1)) || (endLabels && ci === nc - 1);
  const chev = outside && !options.compact && lastCol.nodes.some(n => n.drill);
  const measureWith = (lines: 1 | 2 | 3) => {
    const labW = (nd: FlowNode, ci: number): number =>
      nd.kind === 'pool' || bare(ci) ? 0 : lines > 1 && endLabels && ci === nc - 1 ? (lines === 3 ? threeLine(nd) : twoLine(nd)) : oneLine(nd);
    const maxLab = (ci: number): number => Math.max(0, ...(cols[ci]?.nodes ?? []).map(nd => labW(nd, ci)));
    const mL = outside ? maxLab(0) + 14 : 1;
    const mR = outer(nc - 1) ? maxLab(nc - 1) + 14 + (chev ? 16 : 0) : 1;
    const gaps: number[] = [];
    for (let i = 0; i < nc - 1; i++) {
      const a = sideOf(i) === 'R' && !outer(i) ? maxLab(i) : 0;
      const b = sideOf(i + 1) === 'L' && !outer(i + 1) ? maxLab(i + 1) : 0;
      const floor = endLabels && !outside ? 40 : 64;
      gaps.push(Math.max(floor, (a ? a + 18 : 0) + (b ? b + 18 : 0)));
    }
    const need = Math.ceil(mL + mR + nodeW * nc + gaps.reduce((x, y) => x + y, 0));
    return { labW, mL, gaps, need, last: maxLab(nc - 1) };
  };
  // 入りきらないとみなす超過の幅。内訳の図はラベルが右の外側にあるので、余白（14px）の内に収まる 6px まで
  const slack = endLabels ? 6 : 8;
  let lines: 1 | 2 | 3 = 1;
  let m = measureWith(1);
  if (endLabels && m.need > W0 + slack) {
    const two = measureWith(2);
    if (two.need < m.need) {
      lines = 2;
      m = two;
    }
    // 2行でも入らなければ、内訳のラベルに使える幅（図の幅から、柱・列のあいだ・余白を引いたもの）に入らない名前を折り返す。
    // 内訳の図では、列のあいだと左の余白は内訳のラベルの長さに依らないので、使える幅は 入れ物の幅 − （必要な幅 − いちばん長いラベル）
    if (m.need > W0 + slack) {
      wrapLimit = W0 + slack - (two.need - two.last);
      const three = measureWith(3);
      if (three.need < m.need) {
        lines = 3;
        m = three;
      }
    }
  }
  const { labW, mL, gaps, need } = m;
  const scrolled = need > W0 + slack;
  const width = scrolled ? need : W0;
  const extra = Math.max(0, width - need) / Math.max(1, nc - 1);
  const xs: number[] = [mL];
  for (let i = 0; i < nc - 1; i++) xs.push((xs[i] ?? mL) + nodeW + (gaps[i] ?? 64) + extra);

  /* 高さの縮尺は、いちばん詰まる列に合わせる */
  let ky = Infinity;
  for (const c of cols) {
    const sum = c.nodes.reduce((a, b) => a + b.v, 0);
    if (sum > 0) ky = Math.min(ky, (innerH0 - padY * (c.nodes.length - 1)) / sum);
  }
  if (!Number.isFinite(ky) || ky < 0) ky = 0;

  /* 列の中の並べ方。内訳の図の内訳の列は、項目ごとのわく（ラベルの高さか、指で押す高さ）が重ならないように、柱のあいだを広げる */
  const spaced = (ci: number): boolean => endLabels && ci === nc - 1;
  /** 内訳の列の、項目ごとのラベルの行数（3行の置き方でも、名前を折り返さないものは2行） */
  const linesOf = (nd: FlowNode, ci: number): 1 | 2 | 3 => (!(endLabels && ci === nc - 1) || lines === 1 ? 1 : lines === 3 && wrapOf(nd) ? 3 : 2);
  const slotOf = (nd: FlowNode, ci: number): number => {
    const n = linesOf(nd, ci);
    return Math.max(n === 3 ? SLOT_3 : n === 2 ? SLOT_2 : SLOT_1, options.coarse ? SLOT_TOUCH : 0);
  };
  const plans = cols.map((c, ci) => {
    const hs = c.nodes.map(nd => Math.max(nd.v * ky, 2));
    const ss = hs.map((h, j) => {
      const nd = c.nodes[j];
      return spaced(ci) && nd ? Math.max(h, slotOf(nd, ci)) : h;
    });
    // となりのわくとのあいだ（柱と柱のあいだ）。わくが柱より高いぶんの半分ずつを、上下に足す
    const pads = hs.slice(1).map((h, j) => Math.max(padY, ((ss[j] ?? 0) - (hs[j] ?? 0)) / 2 + ((ss[j + 1] ?? 0) - h) / 2));
    const n = hs.length;
    const used = hs.reduce((a, b) => a + b, 0) + pads.reduce((a, b) => a + b, 0) + ((ss[0] ?? 0) - (hs[0] ?? 0)) / 2 + ((ss[n - 1] ?? 0) - (hs[n - 1] ?? 0)) / 2;
    return { hs, ss, pads, used };
  });
  // 内訳の図は、わくが入りきらなければ図を高くする（ラベルを柱からずらさないため）
  const tallest = endLabels ? Math.max(0, ...plans.map(p => p.used)) : 0;
  const height = Math.max(height0, Math.ceil(TOP + BOTTOM + tallest - 1e-6));
  const innerH = height - TOP - BOTTOM;

  const pos = new Map<string, Pos>();
  cols.forEach((c, i) => {
    const x = xs[i] ?? mL;
    const plan = plans[i];
    if (!plan) return;
    const { hs, ss, pads, used } = plan;
    let y = TOP + (innerH - used) / 2 + ((ss[0] ?? 0) - (hs[0] ?? 0)) / 2;
    c.nodes.forEach((nd, j) => {
      const h = hs[j] ?? 2;
      pos.set(nd.id, { x, y, h, col: i, idx: j, slot: ss[j] ?? h });
      y += h + (pads[j] ?? padY);
    });
  });

  /* 帯：出どころ・行き先それぞれで、相手の並び順に積む */
  interface Band {
    link: FlowLink;
    index: number;
    th: number;
    sy: number;
    ty: number;
  }
  const bands: Band[] = [];
  model.links.forEach((link, index) => {
    if (pos.has(link.s) && pos.has(link.t)) bands.push({ link, index, th: link.v * ky, sy: 0, ty: 0 });
  });
  const out = new Map<string, Band[]>();
  const inn = new Map<string, Band[]>();
  const push = (map: Map<string, Band[]>, key: string, band: Band): void => {
    const list = map.get(key);
    if (list) list.push(band);
    else map.set(key, [band]);
  };
  for (const b of bands) {
    push(out, b.link.s, b);
    push(inn, b.link.t, b);
  }
  const idxOf = (id: string): number => pos.get(id)?.idx ?? 0;
  for (const [id, list] of out) {
    list.sort((a, b) => idxOf(a.link.t) - idxOf(b.link.t));
    let off = 0;
    const y = pos.get(id)?.y ?? 0;
    for (const b of list) {
      b.sy = y + off;
      off += b.th;
    }
  }
  for (const [id, list] of inn) {
    list.sort((a, b) => idxOf(a.link.s) - idxOf(b.link.s));
    let off = 0;
    const y = pos.get(id)?.y ?? 0;
    for (const b of list) {
      b.ty = y + off;
      off += b.th;
    }
  }
  const ribbons: LaidRibbon[] = bands.map(b => {
    const a = pos.get(b.link.s);
    const z = pos.get(b.link.t);
    const d = a && z ? ribbonPath(a.x + nodeW + 1, b.sy, z.x - 1, b.ty, b.th) : '';
    return { link: b.link, index: b.index, th: b.th, sy: b.sy, ty: b.ty, d };
  });

  const headers: LaidHeader[] = [];
  const nodes: LaidNode[] = [];
  cols.forEach((c, ci) => {
    const isFirst = ci === 0;
    const isLast = ci === nc - 1;
    const head = c.nodes[0];
    const p0 = head && pos.get(head.id);
    if (!head || !p0) return;
    let hx: number;
    let anchor: Anchor;
    if (isFirst && nc > 1) {
      hx = outside ? p0.x + nodeW : p0.x;
      anchor = outside ? 'end' : 'start';
    } else if (isLast) {
      hx = outer(ci) ? p0.x : p0.x + nodeW;
      anchor = outer(ci) ? 'start' : 'end';
    } else {
      hx = p0.x + nodeW / 2;
      anchor = 'middle';
    }
    headers.push({
      col: ci,
      x: hx,
      y: 12,
      anchor,
      text: ((narrow && c.titleShort) || c.title) + ((narrow && c.headNoteShort) || c.headNote || '') + (c.showValue ? '　' + val(head) : '')
    });

    const side = sideOf(ci);
    const halo = !outer(ci) || (!isFirst && !isLast);
    const colLines: 1 | 2 | 3 = lines > 1 && endLabels && isLast ? lines : 1;
    const labs: { id: string; y: number }[] = [];
    for (const nd of c.nodes) {
      const p = pos.get(nd.id);
      if (p && nd.kind !== 'pool' && !bare(ci)) labs.push({ id: nd.id, y: p.y + p.h / 2 });
    }
    // 内訳の図の内訳の列は、わくが重ならないように並べてあるので、ラベルは柱の中心の高さのまま（ここでは動かない）
    spreadLabels(labs, colLines > 1 ? LABEL_GAP_2 : LABEL_GAP, TOP + (colLines === 3 ? 20 : colLines === 2 ? 12 : 6), height - (colLines === 3 ? 21 : colLines === 2 ? 14 : 6));
    const labelY = new Map(labs.map(l => [l.id, l.y]));

    // 位置の決まった項目だけを、並び順に。わくと押せる範囲は、この並びの番号で引く
    // （位置の無い項目が列にあっても、そのあとの項目の番号がずれないように）
    const placed = c.nodes.flatMap(nd => {
      const p = pos.get(nd.id);
      return p ? [{ nd, p }] : [];
    });
    // わくの上端と下端（並び順）。内訳の図の内訳の列は、項目ごとのわく。ほかの列は、柱とラベルをおおう高さ
    // （柱が 22px より低ければ、柱の中心から上下 11px）
    const slots = placed.map(({ nd, p }) => {
      const mid = p.y + p.h / 2;
      if (spaced(ci)) return { top: mid - p.slot / 2, bottom: mid + p.slot / 2 };
      const y = labelY.get(nd.id) ?? mid;
      const half = labelHalfOf(linesOf(nd, ci));
      return { top: Math.min(p.y, y - half, mid - 11), bottom: Math.max(p.y + p.h, y + half, mid + 11) };
    });
    const hits = hitRangesOf(slots, HIT_TOP, height);
    const slotHit = (j: number): { y: number; h: number } => hits[j] ?? { y: 0, h: 0 };

    placed.forEach(({ nd, p }, j) => {
      const isPool = nd.kind === 'pool';
      const noLabel = isPool || bare(ci);
      const lw = noLabel ? 0 : labW(nd, ci);
      const nLines = linesOf(nd, ci);
      const y = labelY.get(nd.id) ?? p.y + p.h / 2;
      const hitX = side === 'L' ? p.x - lw - 10 : p.x - 6;
      const hitV = slotHit(j);
      nodes.push({
        node: nd,
        col: ci,
        idx: p.idx,
        x: p.x,
        y: p.y,
        w: nodeW,
        h: p.h,
        side,
        label: noLabel
          ? null
          : {
              x: side === 'L' ? p.x - 8 : p.x + nodeW + 8,
              y,
              anchor: side === 'L' ? 'end' : 'start',
              name: nm(nd),
              nameLines: (nLines === 3 && wrapOf(nd)) || [nm(nd)],
              value: val(nd),
              share: pctOf(nd),
              lines: nLines,
              width: lw,
              halo
            },
        hit: { x: hitX, y: hitV.y, w: lw + nodeW + 18, h: hitV.h },
        chevron: chev && nd.drill && !isPool ? `M${width - 9},${(y - 4).toFixed(1)}l4,4l-4,4` : null
      });
    });
  });

  return { width, height, available: W0, need, scrolled, outside, narrow, nodeW, scale: ky, nodes, ribbons, headers };
}

/** 押した項目と、そこにつながる帯・となりの項目（強調して見せる範囲） */
export function neighborhood(layout: FlowLayout, nodeId: string): { nodes: Set<string>; ribbons: Set<number> } {
  const nodes = new Set<string>([nodeId]);
  const ribbons = new Set<number>();
  for (const r of layout.ribbons) {
    if (r.link.s === nodeId || r.link.t === nodeId) {
      ribbons.add(r.index);
      nodes.add(r.link.s);
      nodes.add(r.link.t);
    }
  }
  return { nodes, ribbons };
}
