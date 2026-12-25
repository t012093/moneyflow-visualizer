/**
 * 受付中の補助金の帯：きょうから右へ流れる線の束から、締切の日に、その日の件数だけ線が落ちる。
 * 2週間以内に締切のものは、そのまま下へつづいて、近い締切の列（名前の並び）へ入る。
 * 補助金の日付だけから、広い画面と細い画面の線・数の札・月の目盛り・列の組を決める（画面は測らない）。
 */
import { dayCompact, dayText, daysBetween, monthText } from '../dates.ts';
import { besidePath, besidePoints, clamp, lineGap, minRadius, placeApart, r1, shades, type Cubic, type Pt, type Stroke } from './curve.ts';

/** 帯が描く日数。これより先の締切と、締切の日が無いものは「それ以降」 */
export const FALL_DAYS = 100;
/** もうすぐ（朱）とする日数 */
export const SOON_DAYS = 14;
/** これより少ないときは、線を描かない（列だけにする） */
export const FALL_MIN = 10;
/** 線の数の上限。これより多いときは、1本で何件かを表す */
export const FALL_MAX = 370;

export interface FallGrant {
  id: string;
  /** 締切の日（YYYY-MM-DD）。無ければ null */
  end: string | null;
}
/** 同じ日に締切の補助金 */
export interface FallDay {
  end: string;
  /** きょうからの日数 */
  left: number;
  ids: string[];
}
/** 近い締切の1列（1日、またはとなり合う何日か） */
export interface FallGroup {
  key: string;
  days: FallDay[];
  ids: string[];
  /** 「きょう」「あした」「あと2日」「あと5日・6日」「あと7日〜10日」 */
  head: string;
  /** 締切の日（2日までは全部、3日より多ければ、はじめとおわり） */
  dates: string[];
  /** dates の間に置く字 */
  joint: '・' | '〜';
}
/** 帯の下の、件数の札 */
export interface FallLabel {
  end: string;
  count: number;
  /** 日付の書き方と、その書き方で出す幅の段。どの段でも、書き方は1つ（場所があれば「1月29日（金）」、無ければ短い形） */
  dates: { text: string; steps: number[] }[];
  /** 左からの割合（%） */
  x: number;
  /** 出す幅の段（その段の幅で、ほかの札とも線とも重ならない）。段の番号 */
  steps: number[];
}
export interface FallTick {
  text: string;
  /** 左からの割合（%） */
  x: number;
}
/** 広い画面・細い画面の、それぞれの絵 */
export interface FallArt {
  /** viewBox の幅と高さ */
  w: number;
  h: number;
  /** 落ちた線がそろう高さ（札は、この下） */
  ground: number;
  /** それ以降の束の、下の端の高さ */
  under: number;
  rest: Stroke[];
  soon: Stroke[];
  labels: FallLabel[];
  ticks: FallTick[];
  /** 線の太さ（px）：先の締切・もうすぐ */
  sw: number;
}
export interface FallNarrow extends FallArt {
  /** 右の幹の、線ごとの場所（near の順） */
  trunk: { id: string; k: number; x: number }[];
  /** 幹の線の間 */
  pitch: number;
  /** もうすぐの線の太さの割合（線が多いほど細い。ふつうは1） */
  hot: number;
  /** 名前の並びの、右のあき（%） */
  pad: number;
}
export interface FallLayout {
  total: number;
  /** 線1本が表す件数（ふつうは1） */
  per: number;
  /** 2週間以内に締切の件数 */
  soon: number;
  /** 帯より先に締切のもの、締切の日が無いものの件数 */
  later: number;
  /** 帯に入る日（近い順） */
  days: FallDay[];
  /** 近い締切の列（5つまで） */
  near: FallGroup[];
  /** 線を描くだけの数が無ければ null */
  wide: FallArt | null;
  narrow: FallNarrow | null;
}

/** 札を出すかを決める幅の段（px）。それぞれ、その段のいちばん狭い幅 */
export const WIDE_STEPS = [1024, 1140, 1241, 1440] as const;
export const NARROW_STEPS = [320, 375, 480, 720] as const;

const W = 1440;
const N = 390;
const SHADE = [0.17, 0.22, 0.25, 0.2, 0.1, 0.06];

/* ---------- 日ごとの組と、近い締切の列 ---------- */

const headOf = (days: readonly FallDay[]): string => {
  const a = days[0]?.left ?? 0;
  const b = days.at(-1)?.left ?? 0;
  const one = (n: number): string => (n === 0 ? 'きょう' : n === 1 ? 'あした' : `あと${n}日`);
  if (days.length === 1) return one(a);
  if (a <= 1) return `${one(a)}〜${b === 1 ? 'あした' : `${b}日後`}`;
  return days.length === 2 ? `あと${a}日・${b}日` : `あと${a}日〜${b}日`;
};

/**
 * 近い締切の日を、max 個までの列に分ける。となり合う日を、間の短いものから、先の日のほうからまとめる。
 * きょうとあしたは、できるだけ1日で1列にする
 */
export function nearGroups(days: readonly FallDay[], today: string, max = 5): FallGroup[] {
  const g = days.filter(d => d.left <= SOON_DAYS).map(d => [d]);
  while (g.length > max) {
    let at = 1;
    let best = Infinity;
    for (let i = 1; i < g.length; i++) {
      const a = g[i - 1]?.[0]?.left ?? 0;
      const cost = (g[i]?.at(-1)?.left ?? 0) - a + (a === 0 ? 4 : a === 1 ? 1.5 : 0);
      if (cost <= best) {
        best = cost;
        at = i;
      }
    }
    g.splice(at - 1, 2, [...(g[at - 1] ?? []), ...(g[at] ?? [])]);
  }
  return g.map(ds => {
    const shown = ds.length > 2 ? [ds[0], ds.at(-1)] : ds;
    return { key: ds[0]?.end ?? '', days: ds, ids: ds.flatMap(d => d.ids), head: headOf(ds), dates: shown.map(d => dayText(d?.end ?? '', today)), joint: ds.length > 2 ? '〜' : '・' };
  });
}

/* ---------- 札と目盛り ---------- */

/** 札の幅の見こみ（px）。数は太い書体の大きさ、日付は短い形 */
const labelWidth = (count: number, date: string, wide: boolean): number => Math.max(String(count).length * (wide ? 18 : 14.5) + 17, date.length * (wide ? 8.6 : 8.1) + 4);

/** 長い形の日付（「1月29日（金）」「2027年1月29日（金）」）の幅の見こみ（px） */
const dayWidth = (text: string, wide: boolean): number => (wide ? 16 : 15) * (4.7 + (text.includes('年') ? 1 : 0) + text.replace(/\D/g, '').length * 0.6);

/**
 * 1つの段に出す札（左から）の、日付の書き方。左右の札とも線とも、左右の端とも重ならなければ、長い形。重なるときだけ、短い形。
 * 長い形の年は、上の月の目盛りと同じく、はじめの1つと、年が変わる所にだけ付ける（短い形は、きょうと年がちがう日に、いつも付ける）
 */
function dateForms(row: readonly FallLabel[], today: string, w: number, margin: number, wide: boolean, ok: (l: number, r: number, w: number) => boolean): string[] {
  const half = row.map(l => labelWidth(l.count, dayCompact(l.end, today), wide) / 2);
  const at = row.map((l, i) => Math.min((l.x / 100) * w, w - margin - (half[i] ?? 0)));
  let said = today;
  let left = 0;
  return row.map((l, i) => {
    const c = (l.x / 100) * w;
    const long = dayText(l.end, said);
    const h = Math.max(half[i] ?? 0, dayWidth(long, wide) / 2);
    const right = i + 1 < row.length ? (at[i + 1] ?? 0) - (half[i + 1] ?? 0) - 14 : w - margin;
    const fits = c - h >= Math.max(margin, left) && c + h <= right && ok(c - h, c + h, w);
    left = (at[i] ?? 0) + (fits ? h : (half[i] ?? 0)) + 14;
    said = l.end;
    return fits ? long : dayCompact(l.end, today);
  });
}

/**
 * 件数の多い日から、ほかの札と重ならないものを選ぶ。ok は、線と重ならないかの確かめ（左の端・右の端の px と幅）。
 * 1件だけの日には付けない（線が1本見えていれば分かる）。ほかに無いときは1件の日にも付ける
 */
function pickLabels(days: readonly { day: FallDay; x: number }[], today: string, box: number, steps: readonly number[], margin: (w: number) => number, wide: boolean, ok: (l: number, r: number, w: number) => boolean): FallLabel[] {
  const least = days.some(d => d.day.ids.length > 1) ? 2 : 1;
  const all = days
    .filter(d => d.day.ids.length >= least)
    .map(({ day, x }): FallLabel => ({ end: day.end, count: day.ids.length, dates: [], x: r1((x / box) * 1000) / 10, steps: [] }))
    .sort((a, b) => b.count - a.count || (a.end < b.end ? -1 : 1));
  steps.forEach((w, s) => {
    const taken: [number, number][] = [];
    for (const l of all) {
      const half = labelWidth(l.count, dayCompact(l.end, today), wide) / 2;
      const c = Math.min((l.x / 100) * w, w - margin(w) - half);
      if (taken.length >= 7 || c - half < margin(w) || taken.some(([a, b]) => c - half < b + 14 && c + half > a - 14) || !ok(c - half, c + half, w)) continue;
      taken.push([c - half, c + half]);
      l.steps.push(s);
    }
    const row = all.filter(l => l.steps.includes(s)).sort((a, b) => a.x - b.x);
    dateForms(row, today, w, margin(w), wide, ok).forEach((text, i) => {
      const dates = row[i]?.dates;
      const same = dates?.find(d => d.text === text);
      if (same) same.steps.push(s);
      else dates?.push({ text, steps: [s] });
    });
  });
  return all.filter(l => l.steps.length).sort((a, b) => a.x - b.x);
}

/** 月のはじめの目盛り。きょうの札と重なるもの、右の端に近すぎるものは出さない。年は、はじめの1つと、年が変わる所に付ける */
function monthTicks(today: string, x: (left: number) => number, box: number, least: number): FallTick[] {
  const out: FallTick[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  let said = today;
  for (;;) {
    if (++m > 12) {
      m = 1;
      y++;
    }
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    const left = daysBetween(today, `${ym}-01`);
    if (left === null || left > FALL_DAYS) return out;
    const at = x(left);
    const text = monthText(ym, said);
    if (((at - x(0)) / box) * least < 58 || ((box - at) / box) * least < 12 + text.length * 15) continue;
    out.push({ text, x: r1((at / box) * 1000) / 10 });
    said = `${ym}-01`;
  }
}

/* ---------- 線 ---------- */

/** 近い締切の束が、列へ流れるときの曲がり（はじめに下りる深さ・おわりに下りる深さ）。列が5つのときの、左から */
const BEND: readonly (readonly [number, number])[] = [
  [0.58, 0.69],
  [0.7, 0.4],
  [0.89, 0.56],
  [0.65, 0.73],
  [0.44, 0.92]
];
const bendAt = (i: number, n: number): readonly [number, number] => {
  const t = n > 1 ? (i / (n - 1)) * (BEND.length - 1) : 2;
  const a = BEND[Math.floor(t)] ?? [0.6, 0.6];
  const b = BEND[Math.ceil(t)] ?? a;
  const f = t - Math.floor(t);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
};

export interface Bundle {
  /** 上の線の場所・下の線の場所（左から） */
  xs: number[];
  xe: number[];
}
const mid = (v: readonly number[]): number => ((v[0] ?? 0) + (v.at(-1) ?? 0)) / 2;
const coreOf = (b: Bundle, y1: number, y2: number, [k0, k1]: readonly [number, number]): Cubic => [
  [mid(b.xs), y1],
  [mid(b.xs), y1 + (y2 - y1) * k0],
  [mid(b.xe), y2 - (y2 - y1) * k1],
  [mid(b.xe), y2]
];
/** 束の両端の線 */
const edges = (b: Bundle, P: Cubic): [Pt[], Pt[]] => {
  const a = mid(b.xs);
  const c = mid(b.xe);
  return [besidePoints(P, (b.xs[0] ?? 0) - a, (b.xe[0] ?? 0) - c), besidePoints(P, (b.xs.at(-1) ?? 0) - a, (b.xe.at(-1) ?? 0) - c)];
};

/**
 * 束ごとに1本の芯に沿わせたときの、芯の曲がり。束どうしの間がいちばん広くなるものを、もとの曲がりの近くからさがす
 * （もとのままで間が足りていれば、もとのまま）。束が太すぎて内がわの線が折れるとき、どうしても重なるときは null
 */
function bendBundles(bs: readonly Bundle[], y1: number, y2: number, enough = 6): Cubic[] | null {
  // ほとんど真下へ下りる束は、なだらかな曲がりにする（ほかの束の曲がりでは、ふくらんで見える）
  const home = (b: Bundle, i: number): readonly [number, number] => (Math.abs(mid(b.xe) - mid(b.xs)) < (y2 - y1) * 0.6 ? [0.5, 0.5] : bendAt(i, bs.length));
  const core = bs.map((b, i) => coreOf(b, y1, y2, home(b, i)));
  const side = bs.map((b, i) => edges(b, core[i] as Cubic));
  /** i 番の束の両どなりとの間（上のそろった所は、もともとの間なので、そこまでは求めない） */
  const gap = (i: number, me: [Pt[], Pt[]]): number => {
    const L = side[i - 1];
    const R = side[i + 1];
    const top = (p: Pt[]): Pt[] => p.slice(3);
    return Math.min(L ? Math.min(lineGap(top(L[1]), me[0]), lineGap(top(me[0]), L[1])) : 99, R ? Math.min(lineGap(top(me[1]), R[0]), lineGap(top(R[0]), me[1])) : 99);
  };
  const crossed = (i: number, me: [Pt[], Pt[]]): boolean => {
    // 右の束は、どの高さでも、左の束より右にある（左の束の右の端が、右の束の左の端をこえない）
    const over = (l: Pt[], r: Pt[]): boolean => l.some(([x, y]) => r.some(([X], q) => Math.abs(y - (r[q]?.[1] ?? 0)) < 2 && x > X));
    const L = side[i - 1];
    const R = side[i + 1];
    return (!!L && over(L[1], me[0])) || (!!R && over(me[1], R[0]));
  };
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    bs.forEach((b, i) => {
      const now = side[i];
      if (!now || (gap(i, now) >= enough && !crossed(i, now))) return;
      const at = home(b, i);
      let best = -Infinity;
      for (const k0 of [0.35, 0.44, 0.54, 0.65, 0.77, 0.89])
        for (const k1 of [0.35, 0.46, 0.58, 0.7, 0.82, 0.92]) {
          const P = coreOf(b, y1, y2, [k0, k1]);
          const e = edges(b, P);
          const s = Math.min(gap(i, e), enough + 2) - (crossed(i, e) ? 50 : 0) - (Math.abs(k0 - at[0]) + Math.abs(k1 - at[1])) * 1.5;
          if (s > best) {
            best = s;
            core[i] = P;
            side[i] = e;
          }
        }
      moved = true;
    });
    if (!moved) break;
  }
  const half = (v: readonly number[]): number => ((v.at(-1) ?? 0) - (v[0] ?? 0)) / 2;
  const fine = bs.every((b, i) => {
    const me = side[i];
    return !!me && gap(i, me) >= 2.5 && !crossed(i, me) && minRadius(core[i] as Cubic) > Math.max(half(b.xs), half(b.xe)) * 1.05;
  });
  return fine ? core : null;
}

export interface NearLines {
  /** 線ごとの path（M のあとの、C のつづき）。左の線から順に */
  paths: string[];
  /** 線ごとの、通る点（重なりを確かめるとき） */
  points: Pt[][];
}
/**
 * そろった高さ y1 から、列の頭 y2 へ下りる線。ふつうは束ごとに1本の芯に沿わせる。
 * 束が太いとき・多いときは、1本ずつを、右の線ほど早く横へ曲がり、おそく下へ曲がる曲線にする。
 * どの線も、となりの線より、いつも右で、いつも上にあるので、何本でも交わらず、折れない
 */
export function nearLines(bs: readonly Bundle[], y1: number, y2: number): NearLines {
  const core = bendBundles(bs, y1, y2);
  if (core) {
    const all = bs.flatMap((b, i) => b.xs.map((x, q) => ({ P: core[i] as Cubic, a: x - mid(b.xs), b: (b.xe[q] ?? 0) - mid(b.xe) })));
    return { paths: all.map(l => besidePath(l.P, l.a, l.b)), points: all.map(l => besidePoints(l.P, l.a, l.b, 32)) };
  }
  const D = y2 - y1;
  const rank: number[] = [];
  let u = 0;
  bs.forEach((b, i) => {
    if (i) u += 5;
    b.xs.forEach(() => rank.push(u++));
  });
  const last = Math.max(1, rank.at(-1) ?? 1);
  const all = bs
    .flatMap(b => b.xs.map((x, q): [number, number] => [x, b.xe[q] ?? 0]))
    .map(([x0, x1], j): Cubic => {
      const t = (rank[j] ?? 0) / last;
      // 左へ寄せて下りるだけの線は、ほかの線と競わないので、なだらかに
      if (x1 <= x0) return [[x0, y1], [x0, y1 + D * 0.5], [x1, y2 - D * 0.5], [x1, y2]];
      return [
        [x0, y1],
        [x0, y1 + D * (0.98 - 0.64 * t)],
        [x1, y2 - D * (0.3 + 0.66 * t)],
        [x1, y2]
      ];
    });
  return { paths: all.map(P => `C${P.slice(1).map(p => `${r1(p[0])} ${r1(p[1])}`).join(' ')}`), points: all.map(P => besidePoints(P, 0, 0, 32)) };
}


interface Row {
  day: FallDay;
  n: number;
  soon: boolean;
}

function wideArt(rows: readonly Row[], near: readonly FallGroup[], laterIds: readonly string[], lines: number, today: string): FallArt {
  const pitch = lines > 231 ? 462 / lines : clamp(100 / lines, 2, 3.2);
  const drop = clamp(pitch * 0.725, 1, 2);
  const Y0 = 34.5;
  const X0 = 64;
  const day = 12.35;
  const ground = Math.round((Y0 + lines * pitch + 64) / 2) * 2;
  const sh = shades(lines, 7, SHADE);
  const xOf = (left: number): number => X0 + left * day;
  const y = (l: number): number => Y0 + (lines - 1 - l) * pitch; // l=0 が、帯のいちばん下（いちばん近い締切）
  const w = (r: Row): number => (r.n - 1) * drop;
  const last = rows.at(-1);
  // それ以降の札（右の端）の左で終わる。大きな束は、角が丸いので、少しだけ右へ出てよい
  const hi = laterIds.length ? 1304 + (last ? Math.min(32, w(last) * 0.25) : 0) : 1396;
  const xl = placeApart(
    rows.map(r => ({ want: xOf(r.day.left) - w(r) / 2, w: w(r), weight: r.n })),
    4,
    40,
    hi
  );
  const rest: Stroke[] = [];
  const soon: Stroke[] = [];
  const falls: { row: Row; x: number }[] = [];
  let l = 0;
  rows.forEach((r, i) => {
    const x0 = xl[i] ?? 0;
    falls.push({ row: r, x: x0 });
    for (let q = 0; q < r.n; q++, l++) {
      const d = `M-1300 ${r1(y(l))}H${r1(x0 - 5)}a${r1(5 + q * drop)} ${r1(7 + q * pitch)} 0 0 1 ${r1(5 + q * drop)} ${r1(7 + q * pitch)}V${r.soon ? ground + 40 : ground}`;
      (r.soon ? soon : rest).push({ id: r.day.ids[q] ?? '', k: sh[l] ?? 0, d });
    }
  });
  for (const id of laterIds) {
    rest.push({ id, k: sh[l] ?? 0, d: `M-1300 ${r1(y(l))}H2740` });
    l++;
  }
  // 近い締切：列の左の端にそろえて下りる
  let h = ground + 62;
  let top: Pt[][] = [];
  if (near.length) {
    const y1 = ground + 40;
    // 線が多いときは、曲がるところを高くして、つまらないようにする
    const y2 = (h = y1 + 200 + Math.round(clamp((soon.length - 60) * 0.8, 0, 120) / 2) * 2);
    const cols = Math.max(near.length, 3);
    const colW = (W - 80 + 26) / cols;
    const bundles = near.map((g, c): Bundle => {
      const of = falls.filter(f => g.days.includes(f.row.day));
      const count = of.reduce((s, f) => s + f.row.n, 0);
      const space = of.length > 1 ? 8 : 0;
      const step = Math.min(3.7, (colW * 0.6 - space * (of.length - 1)) / Math.max(1, count - 1));
      const xs: number[] = [];
      const xe: number[] = [];
      let x = 41 + c * colW;
      for (const f of of) {
        for (let q = 0; q < f.row.n; q++) {
          xs.push(f.x + q * drop);
          xe.push(x);
          x += step;
        }
        x += space;
      }
      return { xs, xe };
    });
    const bent = nearLines(bundles, y1, y2);
    bent.paths.forEach((d, j) => {
      const l = soon[j];
      if (l) l.d += d;
    });
    top = bent.points;
  }
  const labels = pickLabels(
    falls.filter(f => !f.row.soon).map(f => ({ day: f.row.day, x: f.x + w(f.row) / 2 })),
    today,
    W,
    WIDE_STEPS,
    v => Math.min(40, v * 0.02778),
    true,
    // 札（高さ62px）の下を、近い締切の線が通っていないか
    (a, b, v) => !top.some(line => line.some(([x, yy]) => (x / W) * v > a - 10 && (x / W) * v < b + 10 && yy < ground + 72))
  );
  return { w: W, h, ground, under: r1(Y0 + laterIds.length * pitch), rest, soon, labels, ticks: monthTicks(today, xOf, W, WIDE_STEPS[0]), sw: r1(clamp(pitch * 6.25, 8, 16)) / 10 };
}

function narrowArt(rows: readonly Row[], laterIds: readonly string[], lines: number, today: string): FallNarrow {
  const pitch = clamp(240 / lines, 0.65, 2);
  const drop = pitch * 0.7;
  const NY = 32;
  const ground = Math.ceil((NY + lines * pitch + 33) / 2) * 2;
  const Q0 = 66;
  const Q1 = 26;
  const Q2 = 46;
  const s = rows.reduce((n, r) => n + (r.soon ? r.n : 0), 0);
  const m = (s - 1) / 2;
  const p0 = Math.min(0.9, 32 / Math.max(1, s - 1)); // 左を下りるときの、線の間
  const p1 = Math.min(1.9, 68 / Math.max(1, s - 1)); // 右の幹の、線の間
  const h = s ? ground + Q0 + Q1 + Q2 : ground + Q0;
  const sh = shades(lines, 7, SHADE);
  const xOf = (left: number): number => 16 + left * 3.3;
  const y = (l: number): number => NY + 0.5 + (lines - 1 - l) * pitch;
  const trunkX = (j: number): number => 374 - (s - 1 - j) * p1;
  const rest: Stroke[] = [];
  const soon: Stroke[] = [];
  const trunk: FallNarrow['trunk'] = [];
  let l = 0;
  for (const r of rows.filter(v => v.soon))
    for (let q = 0; q < r.n; q++, l++) {
      const x = 14 + l * p0;
      const o = (l - m) * p0;
      const e = (l - m) * p1;
      const rx = 3 + l * p0 * 0.55;
      const ry = 4 + l * pitch;
      const a = r1(Q1 - o);
      const b = r1(Q2 + e);
      const base = ground + Q0 + Q1;
      const x1 = x + a;
      const x2 = trunkX(l) - b;
      const xm = r1((14 + m * p0 + Q1 + (trunkX(0) + trunkX(s - 1)) / 2 - Q2) / 2);
      const id = r.day.ids[q] ?? '';
      const k = sh[l] ?? 0;
      soon.push({ id, k, d: `M-10 ${r1(y(l))}H${r1(x - rx)}a${r1(rx)} ${r1(ry)} 0 0 1 ${r1(rx)} ${r1(ry)}V${ground + Q0}a${a} ${a} 0 0 0 ${a} ${a}H${r1(x1)}C${xm} ${r1(base - o)} ${xm} ${r1(base - e)} ${r1(x2)} ${r1(base - e)}a${b} ${b} 0 0 1 ${b} ${b}V${h + 0.5}` });
      trunk.push({ id, k, x: Math.round(trunkX(l) * 100) / 100 });
    }
  const far = rows.filter(r => !r.soon);
  const w = (r: Row): number => (r.n - 1) * drop;
  const xl = placeApart(
    far.map(r => ({ want: xOf(r.day.left) - w(r) / 2, w: w(r), weight: r.n })),
    2,
    s ? 14 + (s - 1) * p0 + 6 : 14,
    374
  );
  far.forEach((r, i) => {
    const x0 = xl[i] ?? 0;
    for (let q = 0; q < r.n; q++, l++) {
      const rx = 3 + q * drop;
      const ry = 4 + q * pitch;
      rest.push({ id: r.day.ids[q] ?? '', k: sh[l] ?? 0, d: `M-10 ${r1(y(l))}H${r1(x0 - 3)}a${r1(rx)} ${r1(ry)} 0 0 1 ${r1(rx)} ${r1(ry)}V${ground}` });
    }
  });
  for (const id of laterIds) {
    rest.push({ id, k: sh[l] ?? 0, d: `M-10 ${r1(y(l))}H400` });
    l++;
  }
  const edge = s ? 14 + (s - 1) * p0 : 0;
  const labels = pickLabels(
    far.map((r, i) => ({ day: r.day, x: (xl[i] ?? 0) + w(r) / 2 })),
    today,
    N,
    NARROW_STEPS,
    v => (v < 600 ? 16 : v * 0.04103),
    false,
    (a, _b, v) => a > (edge / N) * v + 8
  );
  return { w: N, h, ground, under: r1(NY + laterIds.length * pitch), rest, soon, labels, ticks: monthTicks(today, xOf, N, NARROW_STEPS[0]), sw: r1(clamp(pitch * 6.8, 5, 14)) / 10, trunk, pitch: p1, hot: r1(clamp(p1 / 1.9, 0.35, 1) * 100) / 100, pad: s ? r1(((N - trunkX(0) + 15) / N) * 100) : 0 };
}

/**
 * 受付中の補助金の帯。grants は、一覧と同じ「数えるもの」（lib/jgrants.ts の filterJGrants の結果）を渡す。
 * 締切を過ぎたものが混じっていても、ここで外す
 */
export function fallLayout(grants: readonly FallGrant[], today: string): FallLayout {
  const byDay = new Map<string, FallDay>();
  const laterIds: string[] = [];
  let total = 0;
  for (const g of grants) {
    const left = daysBetween(today, g.end ?? '');
    if (left !== null && left < 0) continue;
    total++;
    if (left === null || left > FALL_DAYS || !g.end) {
      laterIds.push(g.id);
      continue;
    }
    const end = g.end.slice(0, 10);
    const d = byDay.get(end) ?? { end, left, ids: [] };
    d.ids.push(g.id);
    byDay.set(end, d);
  }
  const days = [...byDay.values()].sort((a, b) => a.left - b.left);
  const near = nearGroups(days, today);
  const per = Math.max(1, Math.ceil(total / FALL_MAX));
  const cut = (n: number): number => (n ? Math.max(1, Math.round(n / per)) : 0);
  const rows = days.map((day): Row => ({ day, n: cut(day.ids.length), soon: day.left <= SOON_DAYS }));
  const laterLines = laterIds.slice(0, cut(laterIds.length));
  const lines = rows.reduce((s, r) => s + r.n, laterLines.length);
  const draw = total >= FALL_MIN;
  return {
    total,
    per,
    soon: near.reduce((s, g) => s + g.ids.length, 0),
    later: laterIds.length,
    days,
    near,
    wide: draw ? wideArt(rows, near, laterLines, lines, today) : null,
    narrow: draw ? narrowArt(rows, laterLines, lines, today) : null
  };
}

/** 読み上げと一覧のための、日ごとの件数（「それ以降」は end が null） */
export const fallList = (f: FallLayout): { end: string | null; count: number }[] => [...f.days.map(d => ({ end: d.end, count: d.ids.length })), ...(f.later ? [{ end: null, count: f.later }] : [])];
