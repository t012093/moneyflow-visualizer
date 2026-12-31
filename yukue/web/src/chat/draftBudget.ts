/**
 * まだ始まっていない年度の、国の予算の案（「来年度の予算はいくら？」「令和9年度の防衛費は？」）。
 * 総額は、その年度の予算の案件（data/matters/curated.json の「令和N年度予算」。amount が「総額 151兆6,587億円」）から。
 * 使いみちごとの額は、同じ案件に属する、人が書いた動きの「使うお金」「入るお金」（data/updates/curated.json の changes の more。
 * 「9.0兆円 → 13.3兆円」：いまの予算データの年度の当初予算と、案の額）から。どちらも、財務省の資料で確かめて書いたもの
 */
import { dayText } from '../lib/dates.ts';
import type { UpdateItem } from '../types.ts';
import { oldRecord } from './asOf.ts';
import type { ChatContext } from './types.ts';
import { budgetRows } from './watch.ts';

/** 予算データの項目（使いみち・財源の id。税収の合計は tax）と、動きに書いた、ふだんのことばの名前 */
export const DRAFT_NAMES: Readonly<Record<string, string>> = {
  social: '社会保障',
  debt: '国債の返済と利子',
  local: '自治体に配るお金',
  defense: '防衛',
  infra: '公共事業',
  edu: '教育と科学',
  tax: '税金',
  bond: '国の借金'
};

export interface DraftBudget {
  /** 中身を書いた動き（あれば、開くボタンを出す） */
  u?: UpdateItem;
  /** 文に入れる名前：「政府案」。成立したら '' */
  kind: string;
  /** 「総額151兆6,587億円」 */
  total: string;
  /** かっこに入れる日：「12月25日（金）に閣議決定」 */
  day: string;
  /** そのあとのこと：「国会で可決されると、決まります。」。記録が古ければ、いつまでの記録かを。成立していれば '' */
  then: string;
  /** その項目の額：[いまの予算データの年度の当初予算, 案] */
  item: (id: string) => readonly [string, string] | null;
}

/** その年度の予算の案。概算要求しか無い（政府案がまだ決まっていない）年度や、記録の無い年度は null */
export function draftBudget(fy: number, ctx: ChatContext): DraftBudget | null {
  const { model, today } = ctx;
  const m = budgetRows(ctx).find(r => r.kind === '予算' && r.fy === fy)?.m;
  const total = /^総額[\s　]*(.+)$/.exec(m?.amount ?? '')?.[1];
  const [drafted, passed] = ['政府案', '成立'].map(s => m?.steps.indexOf(s) ?? -1);
  if (!m || !total || drafted! < 0 || m.cur < drafted!) return null;
  const done = passed! >= 0 && m.cur >= passed!;
  const date = m.events.filter(e => e.at === (done ? passed : drafted)).map(e => e.date).sort().at(-1);
  if (!date) return null;
  const u = m.updateIds.flatMap(id => model.upById.get(id) ?? []).find(x => x.changes?.some(c => c.more?.some(f => f.k === '使うお金')));
  const list = u?.changes?.flatMap(c => (c.more ?? []).filter(f => f.k === '使うお金' || f.k === '入るお金').flatMap(f => f.list ?? [])) ?? [];
  return {
    u,
    kind: done ? '' : '政府案',
    total: `総額${total}`,
    day: `${dayText(date, today)}に${done ? '成立' : '閣議決定'}`,
    then: done ? '' : (oldRecord(ctx, m)[0] ?? '国会で可決されると、決まります。'),
    item: id => {
      const v = list.find(x => x.name === DRAFT_NAMES[id])?.v.split(' → ');
      return v?.length === 2 ? [v[0]!, v[1]!] : null;
    }
  };
}
