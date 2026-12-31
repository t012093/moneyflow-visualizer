/**
 * 1つの事業（#project/）の、いちばん上に出す数字とことば。画面に依らないので、ここにまとめてテストする。
 * 数字そのものの決まり（どの年度の、どの金額か）は lib/project.ts、書き方は lib/yen.ts と lib/dates.ts
 */
import type { RsProjectLite } from '../types.ts';
import { fyLabel } from './dates.ts';
import { budgetFigure, latestSpent, rateOver, requestFigure, type BudgetFigure, type YearRow } from './project.ts';
import { fmtChange } from './projects.ts';
import { fmtRate, fmtYen } from './yen.ts';

/** 事業の画面の、いちばん上に出す数字の1つ */
export interface KeyFigure {
  key: 'budget' | 'spent' | 'request';
  /** 数字の名前（「令和8年度の当初予算」） */
  label: string;
  yen: number;
  /** 数字に添えることば（「使えたお金の92.3%（執行率）」「令和8年度より +5.6%」） */
  notes: string[];
  /** シートの数字が合わない（執行率は数で出さず、notes でそう言う） */
  doubt: boolean;
}

/** 予算の数字に添えることば：会計の内訳、特別会計だけでまかなうこと、当初予算が無いこと */
function budgetNotes(b: BudgetFigure): string[] {
  if (b.split) return [`一般会計 ${fmtYen(b.split.general)}`, `特別会計 ${fmtYen(b.split.special)}`];
  if (b.specialOnly) return [`特別会計${b.specialOnly.length ? `（${b.specialOnly.join('・')}）` : ''}だけでまかなう`];
  return b.kind === 'available' ? ['当初予算はありません'] : [];
}

/**
 * 事業の画面のいちばん上に出す数字を、大事な順に並べる：今年度の予算（当初予算。無ければ使えるお金）→ 使ったお金 → 来年度の要求。
 * 画面は、はじめの1つを大きく、のこりをその下に小さく出す。1つも無ければ空（金額の記載が無いシート）
 */
export function keyFigures(rows: readonly YearRow[], sheetYear: number, lite: Pick<RsProjectLite, 'b' | 'g'> | null, accounts: readonly string[]): KeyFigure[] {
  const out: KeyFigure[] = [];
  const budget = budgetFigure(rows, sheetYear, lite, accounts);
  if (budget)
    out.push({
      key: 'budget',
      label: budget.kind === 'initial' ? `${fyLabel(budget.year)}の当初予算` : `${fyLabel(budget.year)}に使えるお金（補正・繰越しなど）`,
      yen: budget.value,
      notes: budgetNotes(budget),
      doubt: false
    });
  const spent = latestSpent(rows);
  if (spent?.spent != null) {
    const doubt = rateOver(spent.rate);
    const note = doubt ? 'シートの数字が合いません' : spent.rate != null ? `使えたお金の${fmtRate(spent.rate)}（執行率）` : '執行率の記載なし';
    out.push({ key: 'spent', label: `${fyLabel(spent.year)}に使ったお金`, yen: spent.spent, notes: [note], doubt });
  }
  const request = requestFigure(rows, sheetYear);
  if (request) {
    const note = request.pct != null ? `${fyLabel(sheetYear)}より ${fmtChange(request.pct)}` : request.value > 0 ? `${fyLabel(sheetYear)}の当初予算はなし` : '要求なし';
    out.push({ key: 'request', label: `${fyLabel(request.year)}の要求`, yen: request.value, notes: [note], doubt: false });
  }
  return out;
}
