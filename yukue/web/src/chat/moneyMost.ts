/**
 * かんたん応答：国の予算の、順位とくらべ方の答え（money.ts の moneyAnswer から）。
 *   ・いちばん増えた・減った・小さい（「去年から一番増えたのは何の予算？」「一番少ないのは？」「この10年で一番増えた予算は？」）
 *   ・いちばん多かった年（「税収が一番多かった年は？」）
 *   ・名前を並べてくらべる（「所得税と消費税はどっちが多い？」）
 * 前年度からの増減は、公表の正確な額から。10年の推移は 0.1兆円に丸めた額なので、差がはっきりしているときだけ、いちばんを言う。
 */
import { fyLabel } from '../lib/dates.ts';
import { changeOf, changeSentence, type Change } from '../lib/flowDetail.ts';
import { amountText, choOf, fmtCho, sharePct } from '../lib/format.ts';
import type { DrillItem, FlowSource, FlowUse, ThemeId } from '../types.ts';
import type { ChatContext, ChatReply, FigureItem } from './types.ts';

/** くらべるもののひとつ：使いみち・内訳・財源 */
export interface Money {
  kind: 'use' | 'item' | 'src';
  x: FlowUse | DrillItem | FlowSource;
  theme?: ThemeId;
}
const trendOf = (m: Money): readonly number[] => ('trend' in m.x && m.x.trend) || [];

const TOP = /一番|いちばん|最も|もっとも|最大|最小|最多|最少|順(?!番|調)|トップ/;
const UP = /増え|増や|増加|増額|伸び|伸ば|上が|膨ら|増(?=え|し)/;
const DOWN = /減[っりらる]|減少|減額|下が|削[らっりる]|削減|カット/;
const LEAST = /少な|小さ|低[いく]|最小|最少/;
/** 何が増えた・減ったかを聞くことば（「何の予算が増えた？」「減った予算はある？」） */
const WHICH = /(?:何|なに|どれ(?!だけ|くらい|ぐらい|ほど)|どの(?:分野|予算|使いみち|費用|項目))[^?？。]*(?:増|減|伸び|削)|(?:増え|増やさ|伸び|減[っらり]|削ら)[^?？。、]{0,6}(?:予算|分野|使いみち|支出|費用|もの|項目|の)(?:は|って|が)/;

export type Most = 'up' | 'down' | 'least';
/** 順位の聞き方：いちばん増えた（up）・減った（down）・小さい（least）。いちばん大きいもの（money.ts の ansBiggest）と、順位でない質問は null */
export function asksMost(rest: string): Most | null {
  const top = TOP.test(rest);
  if (!top && !WHICH.test(rest)) return null;
  if (UP.test(rest)) return 'up';
  if (DOWN.test(rest)) return 'down';
  return top && LEAST.test(rest) ? 'least' : null;
}
/** 10年ほどの推移で聞いているか（「この10年で」「10年前から」「ここ数年で」）。去年から・前年度からなら false */
export const overYears = (q: string): boolean => /(?:\d+|[一二三四五六七八九十数]+)年(?:間|前|で|の)|長期|これまで/.test(q.normalize('NFKC'));

const figure = (title: string, items: FigureItem[]): ChatReply['figure'] => (items.length > 1 ? { title, items } : undefined);
const nameOf = (m: Money): string => m.x.name;

/** 前年度からの増減の順位。of は、くらべた範囲（「使いみち」「社会保障の内訳」「税」）、inner は、減ったものが無いときに見る内訳 */
export function ansChanged(of: string, all: readonly Money[], most: 'up' | 'down', ctx: ChatContext, byRate = false, inner: readonly Money[] = []): ChatReply | null {
  const { budget } = ctx.model;
  const changes = (ms: readonly Money[]): { m: Money; c: Change }[] => {
    const out = ms.map(m => ({ m, c: changeOf(budget, { id: m.x.id, kind: m.kind }) })).filter((o): o is { m: Money; c: Change } => !!o.c);
    // 額が1つでも分からなければ、いちばんは言えない
    if (out.length !== ms.length) return [];
    const key = (c: Change): number => (byRate ? (c.rate ?? 0) : c.sen);
    return out.filter(o => (most === 'up' ? o.c.sen > 0 : o.c.sen < 0)).sort((a, b) => (most === 'up' ? key(b.c) - key(a.c) : key(a.c) - key(b.c)));
  };
  if (!all.length) return null;
  const word = most === 'up' ? '増えた' : '減った';
  let ranked = changes(all);
  let head = '';
  let scope = of;
  if (!ranked.length) {
    if (all.some(m => !changeOf(budget, { id: m.x.id, kind: m.kind }))) return null;
    head = `${of}で、前年度の当初予算より${word}ものはありません。`;
    ranked = changes(inner);
    scope = 'その内訳';
  }
  const [a, b, c] = ranked;
  const say = (o: { m: Money; c: Change }): string => `${nameOf(o.m)}の${changeSentence(o.c)}`;
  const line = a ? `${scope}で、前年度の当初予算からいちばん${word}${byRate ? '割合が大きい' : ''}のは、${nameOf(a.m)}です（${changeSentence(a.c).replace('（', '、').replace('）', '')}）。${b ? `次が${[b, ...(c ? [c] : [])].map(say).join('、')}です。` : ''}` : '';
  return {
    text: [head, line].filter(Boolean).join('\n'),
    action: a ? { label: `お金の流れ › ${nameOf(a.m)} を表示`, run: { kind: 'flow', id: a.m.x.id, drill: false } } : { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    figure: figure(`前年度から${word}額（大きい順）`, ranked.slice(0, 8).map(o => ({ name: nameOf(o.m), v: Math.abs(o.c.sen) / 1e9, theme: o.m.theme }))),
    source: `出典：${ctx.model.fy.srcChip}`
  };
}

/** 10年ほどの推移での増減：はじめと終わりの年度の額を並べる。いちばんは、丸めた額の差（0.2兆円）よりはっきり離れているときだけ言う */
export function ansOverYears(all: readonly Money[], most: 'up' | 'down', ctx: ChatContext): ChatReply | null {
  const { fy } = ctx.model;
  const rows = all.map(m => ({ m, t: trendOf(m) })).filter(o => o.t.length > 1 && o.t.length === fy.years.length);
  if (rows.length !== all.length || rows.length < 2) return null;
  const [y0, y1] = [fy.years[0]!, fy.years.at(-1)!];
  const diff = (o: { t: readonly number[] }): number => o.t.at(-1)! - o.t[0]!;
  const ranked = [...rows].sort((a, b) => (most === 'up' ? diff(b) - diff(a) : diff(a) - diff(b)));
  const [a, b] = ranked;
  const word = most === 'up' ? '増えた' : '減った';
  const none = most === 'up' ? diff(a!) <= 0.05 : diff(a!) >= -0.05;
  const sure = !none && Math.abs(diff(a!) - diff(b!)) > 0.2;
  const amt = (v: number): string => amountText({ v });
  return {
    text: [
      none
        ? `当初予算の推移（${fyLabel(y0)}と${fyLabel(y1)}）を0.1兆円の単位でくらべると、${word}分野はありません。`
        : sure
          ? `当初予算の推移（${fyLabel(y0)}と${fyLabel(y1)}）でくらべると、いちばん${word}のは${nameOf(a!.m)}です。`
          : `当初予算の推移の、${fyLabel(y0)}と${fyLabel(y1)}の額です（0.1兆円の単位）。`,
      ...ranked.map(o => `・${nameOf(o.m)}：${amt(o.t[0]!)} → ${amt(o.t.at(-1)!)}`)
    ].join('\n'),
    action: { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    source: `出典：${fy.srcChip}`
  };
}

/** いちばん小さいもの */
export function ansLeast(of: string, all: readonly Money[], ctx: ChatContext): ChatReply | null {
  const ranked = [...all].sort((a, b) => choOf(a.x) - choOf(b.x));
  const [a, b] = ranked;
  if (!a || !b) return null;
  const total = ctx.model.fmt.pct(choOf(a.x));
  return {
    text: `${of}でいちばん小さいのは${nameOf(a)}の${amountText(a.x)}で、全体の${total}です。次に小さいのは${nameOf(b)}（${amountText(b.x)}）です。`,
    action: { label: `お金の流れ › ${nameOf(a)} を表示`, run: { kind: 'flow', id: a.x.id, drill: false } },
    figure: figure(`${of}（大きい順）`, [...ranked].reverse().map(m => ({ name: nameOf(m), v: choOf(m.x), theme: m.theme }))),
    source: `出典：${ctx.model.fy.srcChip}`
  };
}

/** いちばん多かった（少なかった）年を聞いているか（「税収が一番多かった年はいつ？」「防衛費は過去最大？」） */
export const asksTopYear = (rest: string): 'max' | 'min' | null => {
  if (/過去最(?:大|高|多)|ピーク/.test(rest)) return 'max';
  if (/過去最(?:小|低|少)/.test(rest)) return 'min';
  if (!TOP.test(rest) || !/年(?:度|は|って|が|を)|何年|いつ/.test(rest)) return null;
  return /多か|大きか|高か/.test(rest) ? 'max' : /少なか|小さか|低か/.test(rest) ? 'min' : null;
};

/** 推移のうち、いちばん多い（少ない）年度と、その額。推移の無いものは null */
export function topYear(name: string, trend: readonly number[] | undefined, which: 'max' | 'min', ctx: ChatContext): { text: string; years: number[] } | null {
  const { years } = ctx.model.fy;
  if (!trend || trend.length < 2 || trend.length !== years.length) return null;
  const top = which === 'max' ? Math.max(...trend) : Math.min(...trend);
  const at = years.filter((_, i) => trend[i] === top);
  const say = which === 'max' ? '多い' : '少ない';
  return { text: `${name}の当初予算の推移（${fyLabel(years[0]!)}〜${fyLabel(years.at(-1)!)}）で、いちばん${say}のは${at.map(fyLabel).join('・')}の${amountText({ v: top })}です。`, years: at };
}

/** 名前を並べてくらべる：それぞれの額と前年度からの増減、いちばん大きい（小さい）もの。割合の元（全体）がちがうので、割合は一般会計の総額に対するもの */
export function ansCompare(ms: readonly Money[], rest: string, ctx: ChatContext): ChatReply {
  const { model } = ctx;
  const ranked = [...ms].sort((a, b) => choOf(b.x) - choOf(a.x));
  const least = LEAST.test(rest);
  const top = least ? ranked.at(-1)! : ranked[0]!;
  const total = choOf({ v: model.fy.total, exact: model.fy.exact });
  const asked = /どっち|どちら|どれ|多い|大きい|比べ|くらべ|差|順/.test(rest) || least;
  const [a, b] = ranked;
  const gap = ms.length === 2 && a && b ? `差は${fmtCho(choOf(a.x) - choOf(b.x))}です。` : '';
  const change = (m: Money): string => {
    const c = changeOf(model.budget, { id: m.x.id, kind: m.kind });
    return c ? `。前年度の当初予算と比べると${changeSentence(c)}` : '';
  };
  return {
    text: [
      asked ? `額が${least ? '小さい' : '大きい'}のは${nameOf(top)}です。${gap}` : `${model.fy.label}の予算での、${ms.map(nameOf).join('と')}の額です。`,
      ...ms.map(m => `・${nameOf(m)}：${amountText(m.x)}（全体の${sharePct(choOf(m.x) / total)}）${change(m)}`)
    ].join('\n'),
    action: { label: 'お金の流れを表示', run: { kind: 'view', view: 'flow' } },
    figure: figure('聞かれたものの額（大きい順）', ranked.map(m => ({ name: nameOf(m), v: choOf(m.x), theme: m.theme }))),
    source: `出典：${model.fy.srcChip}`
  };
}
