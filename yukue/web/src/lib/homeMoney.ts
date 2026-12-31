/**
 * ホームの「お金の流れ」の図に渡すもの（画面を持たない部分）。予算のファイルから、川の束（出どころ・使いみち）、えらんだ使いみちの内訳と
 * 10年、3つの数（1万円のうち・1人あたり・前年度から）を作る。金額は、公表の正確な金額があればそれから（lib/format.ts）
 */
import type { BudgetFile } from '../types.ts';
import { amountParts, amountText, choOf, makeFormatters, pieces, totalOf, type AmountParts } from './format.ts';
import { changeOf, changeText, trendOf, type ChangeText } from './flowDetail.ts';
import type { AmountOf, FlowItem } from './flow/lines.ts';
import { fyLabel } from './dates.ts';
import { shareText } from './home.ts';

export interface MoneyModel {
  /** 出どころ・使いみち（ファイルの順）と、総額（億円） */
  sources: FlowItem[];
  uses: FlowItem[];
  total: number;
  /** 金額の書き方（公表の金額が無い項目は、丸めた兆円のまま） */
  amount: AmountOf;
  /** いちばん大きい使いみち（はじめに選んでおく） */
  largest: string | null;
  /** 何を集めたお金か（「税金や国債など」） */
  from: string;
}

const CHO = 1e4;

export function moneyModel(budget: BudgetFile): MoneyModel {
  const words = new Map<string, AmountParts>();
  const item = (x: { id: string; name: string; v: number; exact?: { oku: number } | null }, name = x.name): FlowItem => {
    words.set(x.id, amountParts(x));
    return { id: x.id, name, oku: choOf(x) * CHO };
  };
  const sources = budget.src.map(s => item(s, s.short ?? s.name)).filter(x => x.oku > 0);
  const uses = budget.use.map(u => item(u)).filter(x => x.oku > 0);
  for (const u of budget.use) for (const p of u.drill?.items ?? []) words.set(p.id, amountParts(p));
  return {
    sources,
    uses,
    total: totalOf(budget.fy) * CHO,
    amount: i => words.get(i.id) ?? amountParts({ v: i.oku / CHO }),
    largest: uses.reduce<FlowItem | null>((a, b) => (a && a.oku >= b.oku ? a : b), null)?.id ?? null,
    from: budget.src.some(s => s.name.includes('国債')) ? '税金や国債など' : '税金など'
  };
}

/** 説明の1つめの文。おわりのかっこ書き（資料の中の費目の名前）は外す：「国の負担（年金給付費）。…」→「国の負担。」 */
export function firstSentence(text: string): string {
  let depth = 0;
  let end = text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '（' || c === '「') depth++;
    else if (c === '）' || c === '」') depth = Math.max(0, depth - 1);
    else if (c === '。' && !depth) {
      end = i;
      break;
    }
  }
  const s = text.slice(0, end).trim();
  if (!s) return '';
  let open = -1;
  if (s.endsWith('）')) {
    let d = 0;
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i] === '）') d++;
      else if (s[i] === '（' && --d === 0) {
        open = i;
        break;
      }
    }
  }
  return `${open > 0 ? s.slice(0, open) : s}。`;
}

export interface UseDetail {
  id: string;
  name: string;
  /** 「39.1兆円」 */
  amount: string;
  parts: FlowItem[];
  /** 内訳の id → 1文の説明 */
  desc: ReadonlyMap<string, string>;
  /** 国の予算1万円のうち（「3,193円」）・国民1人あたり（「約31.9万円」）・全体の中の割合 */
  man: string;
  perCapita: string;
  share: string;
  change: ChangeText | null;
  /** 年度（「平成29年度」）と金額（兆円）、古い順。2年ぶん無ければ null */
  years: { names: string[]; values: number[] } | null;
}

export function detailOf(budget: BudgetFile, id: string | null): UseDetail | null {
  const u = budget.use.find(x => x.id === id);
  if (!u) return null;
  const cho = choOf(u);
  const total = totalOf(budget.fy);
  const f = makeFormatters(total, budget.fy.pop);
  const c = changeOf(budget, { id: u.id, kind: 'use' });
  const items = (u.drill?.items ?? []).map(p => ({ p, oku: choOf(p) * CHO })).filter(x => x.oku > 0);
  // 年度の数と合わない推移は、終わり（いちばん新しい年度）からそろえる
  const trend = trendOf(budget, { id: u.id, kind: 'use' });
  const n = trend ? Math.min(trend.length, budget.fy.years.length) : 0;
  return {
    id: u.id,
    name: u.name,
    amount: amountText(u),
    parts: items.map(({ p, oku }) => ({ id: p.id, name: p.name, oku })),
    desc: new Map(items.map(({ p }) => [p.id, firstSentence(p.desc)])),
    man: f.man(cho),
    perCapita: budget.fy.pop > 0 ? f.pc(cho) : '',
    share: shareText(total > 0 ? cho / total : 0),
    change: c ? changeText(c) : null,
    years: trend && n > 1 ? { names: budget.fy.years.slice(-n).map(fyLabel), values: trend.slice(-n) } : null
  };
}

/** 内訳の見出し：「社会保障の39.1兆円は、7つに分かれます。」 */
export const splitHeading = (d: Pick<UseDetail, 'name' | 'amount' | 'parts'>): string =>
  d.parts.length > 1 ? `${d.name}の${d.amount}は、${pieces(d.parts.length)}に分かれます。` : `${d.name}は、${d.amount}です。`;
