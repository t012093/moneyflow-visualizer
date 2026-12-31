/**
 * 法案の線が、四つの節目を通って、いまある所で止まる絵。
 * 広い画面では、右から来た線が下へ曲がり、節目の横線を通る。名前は、線の先に縦書きで続く。
 * 細い画面では、左の幹から、節目ごとに右へ分かれて、名前の行の下の線になる。
 */
import { clamp, r1, shades, type Stroke } from './curve.ts';
import { foldName, uprightLength, type BillLine, type Gate } from './bills.ts';

/** 描く法案の数の上限（これより多いときは、いちばん新しく動いたものから） */
export const GATES_MAX = 30;

export interface GateRow {
  gate: Gate;
  /** 「提出」「衆議院で可決」「成立」「公布」 */
  name: string;
  /** この節目まで着いた法案の数（描いていないものも入れて数える） */
  n: number;
  /** 横線の高さ */
  y: number;
  /** 横線の右の端 */
  x1: number;
}
export interface GateBill {
  bill: BillLine;
  /** 濃さ */
  k: number;
  /** 広い画面：線の場所（%）、線の終わりの高さ、名前（1行のとき・2行のとき） */
  x: number;
  end: number;
  one: string;
  /** 1行のときの字を、小さくするか（小さくすれば、名前が全部入る） */
  small: boolean;
  two: string[] | null;
  /** 細い画面：幹の中の場所（390分の） */
  trunk: number;
}
export interface GatesLayout {
  /** 載せている法案の数 */
  total: number;
  gates: GateRow[];
  /** 線を引いた法案。左（先まで進んだもの）から */
  bills: GateBill[];
  /** 描かなかった法案（新しく動いた順） */
  rest: BillLine[];
  /** 線を引いたもののうち、止まった法案の数 */
  stopped: number;
  wide: { w: number; h: number; lines: Stroke[]; stops: Stroke[]; /** 名前を2行にできる、いちばん狭い本文の幅。できなければ null */ twoFrom: 1241 | 1440 | null };
  narrow: {
    /** 節目ごとの、上から並べる順（幹の右の線から） */
    lists: GateBill[][];
    enter: { h: number; lines: Stroke[] };
    pitch: number;
  };
}

const W = 1440;
/** いちばん左の線の場所。これより左は、節目の名前と、えらんだ法案の経過 */
export const GATES_X0 = 300;
const TOP = 6;
const PITCH = 3.7;
const RX = 300;
const GATE_Y = [222, 304, 386, 468] as const;
const TAIL = 30;
/** 名前が使える高さ（いちばん下の節目から） */
const ZONE = 510;
/** 縦書きの1字の高さ：ふつうの字（17px）と、小さい字（15px） */
const EM = 17.4;
const EM_S = 15.4;

const order = (a: BillLine, b: BillLine): number =>
  b.gate - a.gate || Number(!!a.stop) - Number(!!b.stop) || Number(a.house === '参議院') - Number(b.house === '参議院') || (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1);

/** はじめにえらぶ法案：いちばん新しく動いたもの（同じ日なら、先まで進んだもの） */
export const latestBill = (bills: readonly BillLine[]): BillLine | null => [...bills].sort((a, b) => (a.movedAt < b.movedAt ? 1 : a.movedAt > b.movedAt ? -1 : order(a, b)))[0] ?? null;

/** 名前を、行ごとの字の数に収める。同じ題の法案を見分ける番号（BillLine.no）は、名前のほうを「…」にしてでも、終わりに残す */
function foldBill({ name, no }: Pick<BillLine, 'name' | 'no'>, caps: readonly number[]): string[] {
  if (!no) return foldName(name, caps);
  const last = caps.length - 1;
  const lines = foldName(name.slice(0, -no.length), caps.map((c, i) => (i === last ? c - uprightLength(no) : c)));
  return lines.map((l, i) => (i === last ? l + no : l)).concat(lines.length <= last ? no : []);
}

/** 小さい字で2行にした名前。2行の長さ（日付を入れて）が、できるだけそろう所で折る */
function twoLines(bill: BillLine, room: number, date: number): string[] {
  const caps = [Math.floor(room / EM_S), Math.floor((room - date) / EM_S)] as const;
  for (let c = Math.ceil((uprightLength(bill.name) + date / EM_S) / 2); c < caps[0]; c++) {
    const lines = foldBill(bill, [c, caps[1]]);
    if (!lines.at(-1)?.slice(0, -bill.no.length || undefined).endsWith('…')) return lines;
  }
  return foldBill(bill, caps);
}

/** 図の説明：載せている法案の数と、線にした数（描ききれないときは、2つの数を分けて言う） */
export const drawnText = (l: Pick<GatesLayout, 'total' | 'bills' | 'rest'>): string =>
  l.rest.length
    ? `国会に出た法案のうち、${l.total}件を載せています。図にしたのは${l.bills.length}件です。線1本が1件で、いまの段階まで延びています。`
    : `国会に出た法案のうち、この${l.total}件を載せています。線1本が1件で、いまの段階まで延びています。`;

/**
 * lead は、細い画面で節目のはじめの1件として出す法案（はじめにえらんでいるもの）。描く数が限られるときも、必ず入れる。
 */
export function gatesLayout(all: readonly BillLine[], lead: string | null = null, max = GATES_MAX): GatesLayout {
  const moved = [...all].sort((a, b) => Number(b.id === lead) - Number(a.id === lead) || (a.movedAt < b.movedAt ? 1 : a.movedAt > b.movedAt ? -1 : order(a, b)));
  // 数が限られるときも、節目ごとに1件は描く（着いた法案があるのに、線が1本も無い節目を作らない）
  const firsts = new Set(([0, 1, 2, 3] as const).map(g => moved.find(b => b.gate === g)?.id));
  const newest = moved.length > max ? [...moved].sort((a, b) => Number(b.id === lead) - Number(a.id === lead) || Number(firsts.has(b.id)) - Number(firsts.has(a.id))) : moved;
  const drawn = newest.slice(0, max).sort(order);
  const n = drawn.length;
  const step = n > 1 ? Math.min(72, (W - 48 - GATES_X0) / (n - 1)) : 0;
  const xb = (j: number): number => GATES_X0 + j * step;
  const sh = shades(n, 23);
  // 参議院が先に可決した法案があるときは、2つめの節目を「衆議院で可決」と呼べない
  const names = ['提出', all.some(b => b.first === '参議院') ? '一方の院で可決' : '衆議院で可決', '成立', '公布'];
  const gates = ([0, 1, 2, 3] as const).map((g): GateRow => {
    const here = drawn.filter(b => b.gate >= g).length;
    return { gate: g, name: names[g] ?? '', n: all.filter(b => b.gate >= g).length, y: GATE_Y[g], x1: r1(here ? xb(here - 1) + 14 : GATES_X0 - 40) };
  });

  // 2行の名前（35px）が、となりの2行の名前と、はっきり分かれる間
  const need = 39.5 / (step || 72);
  const twoFrom = need * W <= 1241 ? 1241 : need <= 1 ? 1440 : null;
  let h = GATE_Y[3] + TAIL + 40;
  const trunkStep = Math.min(2.2, 62 / Math.max(1, n - 1));
  const bills = drawn.map((bill, j): GateBill => {
    const end = GATE_Y[bill.gate] + TAIL;
    const room = GATE_Y[3] + TAIL + 10 + ZONE - end - 10;
    const date = uprightLength(bill.brief) * 15 + 12;
    const len = uprightLength(bill.name);
    const small = len * EM + date > room && len * EM_S + date <= room;
    const one = small ? bill.name : (foldBill(bill, [Math.floor((room - date) / EM)])[0] ?? '');
    const two = one !== bill.name && twoFrom ? twoLines(bill, room, date) : null;
    const size = Math.max(uprightLength(one) * (small ? EM_S : EM) + date, ...(two ?? []).map((l, i) => uprightLength(l) * EM_S + (i ? date : 0)));
    h = Math.max(h, end + 10 + size + 6);
    return { bill, k: sh[j] ?? 0, x: r1((xb(j) / W) * 1000) / 10, end, one, small, two, trunk: 0 };
  });

  const k = 0.5523; // 四分の一の円を、3次曲線で書くときの持ち手
  const base = GATE_Y[0] - 8; // どの線も、この高さでまっすぐ下を向く
  const lines = bills.map((b, j): Stroke => {
    const y = TOP + j * PITCH;
    const x = xb(j);
    const ry = base - y;
    return { id: b.bill.id, k: b.k, d: `M3000 ${r1(y)}H${r1(x + RX)}C${r1(x + RX * (1 - k))} ${r1(y)} ${r1(x)} ${r1(y + ry * (1 - k))} ${r1(x)} ${r1(base)}V${b.end}` };
  });
  const stops = bills.flatMap((b, j): Stroke[] => (b.bill.stop ? [{ id: b.bill.id, k: 0, d: `M${r1(xb(j) - 9)} ${b.end}h18` }] : []));

  // 細い画面：幹の右の線から順に、提出 → 公布 の行へ分かれる
  const lists = ([0, 1, 2, 3] as const).map(g => bills.filter(b => b.bill.gate === g).sort((a, b) => Number(b.bill.id === lead) - Number(a.bill.id === lead)));
  const right = 16 + (n - 1) * trunkStep;
  lists.flat().forEach((b, i) => {
    b.trunk = Math.round((right - i * trunkStep) * 100) / 100;
  });
  const eh = Math.ceil((right - 16 + 12) / 2) * 2;
  const enter = lists.flat().map((b): Stroke => {
    const r = r1(10 + right - b.trunk);
    return { id: b.bill.id, k: b.k, d: `M400 ${r1(b.trunk - 15)}H${r1(b.trunk + r)}a${r} ${r} 0 0 0 -${r} ${r}V${eh + 0.5}` };
  });
  return {
    total: all.length,
    gates,
    bills,
    rest: newest.slice(max),
    stopped: drawn.filter(b => b.stop).length,
    wide: { w: W, h: Math.ceil(clamp(h, 0, GATE_Y[3] + TAIL + 10 + ZONE + 8)), lines, stops, twoFrom },
    narrow: { lists, enter: { h: eh, lines: enter }, pitch: trunkStep }
  };
}
