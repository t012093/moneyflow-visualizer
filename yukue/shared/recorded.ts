/**
 * 動き・案件の記録が、いつまでのものか。
 *
 * 動きと補助金は、毎日まとめて集める（updates/latest.json の generatedAt）。それより新しいことがあるのは、次の2つ：
 * - 国会の法律・法案：議案の記録を読んだ日時（matters.json の generatedAt）
 * - 人が書いた動き（data/updates/curated.json）：公式の資料で確かめた日（変わること changes の checked）と、その動きの日付
 * 集めるしくみが止まっているあいだに、人が公式の資料で確かめて足した記録を、「12月17日までの記録です」と言わないため。
 * 画面（web/src/data/model.ts）と、AIのサーバー（server/src/tools.ts）が、同じものを使う。
 */
import type { Matter, UpdateItem } from './types.ts';

/** 集めた日時 */
export interface CollectedAt {
  updatesAt: string;
  mattersAt: string;
}

/** いちばん新しい日時（読めないものは数えない。どれも読めなければ、はじめのもの） */
export function newestAt(...isos: readonly (string | undefined)[]): string {
  let out = isos[0] ?? '';
  for (const iso of isos) if (iso && Date.parse(iso) > (Number.isNaN(Date.parse(out)) ? -Infinity : Date.parse(out))) out = iso;
  return out;
}

/** その日（日本時間）のはじめ。日だけが分かっている記録（人が資料で確かめた日・動きの日付）を、日時とくらべるための形 */
const dayStart = (ymd: string): string => `${ymd}T00:00:00+09:00`;
/** 日だけが分かっている記録の日時か（上の dayStart の形）。画面には、時刻を書かない（「0:00 に集めた」と言わない：web/src/lib/dates.ts） */
export const isDayOnly = (iso: string | null | undefined): boolean => !!iso && /^\d{4}-\d{2}-\d{2}T00:00:00\+09:00$/.test(iso);
/** その日時の、日本時間の日。読めなければ '' */
const dayOf = (iso: string): string => (Number.isNaN(Date.parse(iso)) ? '' : new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10));

/** 動き1件の記録が、いつまでのものか。bill は、国会の議案の案件に属する動き（議案そのものと、それを人が書いた動き） */
export function updateRecordedAt(u: Pick<UpdateItem, 'sourceId' | 'date' | 'changes'>, bill: boolean, { updatesAt, mattersAt }: CollectedAt): string {
  const hand = u.sourceId === 'curated' ? [u.date, ...(u.changes ?? []).map(c => c.checked)].map(dayStart) : [];
  return newestAt(updatesAt, bill ? mattersAt : undefined, ...hand);
}

/** 案件1件の記録が、いつまでのものか。人が定義した案件（予算）は、属する動きを確かめた日と、いちばん新しい出来事の日も見る */
export function matterRecordedAt(m: Pick<Matter, 'origin' | 'updatedAt' | 'updateIds'>, updateOf: (id: string) => UpdateItem | undefined, at: CollectedAt): string {
  const bill = m.origin === 'bill';
  return newestAt(at.updatesAt, bill ? at.mattersAt : undefined, dayStart(m.updatedAt), ...m.updateIds.flatMap(id => updateOf(id) ?? []).map(u => updateRecordedAt(u, bill, at)));
}

/** 動きを集めた日よりあとの分として入っているもの */
export interface LaterRecords {
  /** いつまでの分か（日時） */
  at: string;
  /** 何が入っているか：「法律・法案と、予算・税のおもな動き」「法律・法案の動き」 */
  what: string;
}

const TYPE_WORDS: readonly (readonly [UpdateItem['type'], string])[] = [
  ['law', '法律'],
  ['budget', '予算'],
  ['tax', '税'],
  ['system', '制度'],
  ['grant', '補助金']
];

/** 動きを集めた日よりあとの分として、何が、いつまで入っているか。無ければ null（ふだんは無い。すべて同じ日に集めるため） */
export function laterRecords(updates: readonly UpdateItem[], isBill: (u: UpdateItem) => boolean, at: CollectedAt): LaterRecords | null {
  const base = dayOf(at.updatesAt);
  const newer = updates.flatMap(u => {
    // 集めただけの項目は、国会の議案のほかは、集めた日のもの（1件ずつ見るまでもない）
    if (u.sourceId !== 'curated' && u.sourceId !== 'shugiin') return [];
    const bill = isBill(u);
    const iso = updateRecordedAt(u, bill, at);
    return base && dayOf(iso) > base ? [{ iso, bill, type: u.type }] : [];
  });
  if (!newer.length) return null;
  const others = TYPE_WORDS.filter(([type]) => newer.some(x => !x.bill && x.type === type)).map(([, word]) => word);
  const rest = newer.some(x => !x.bill && !TYPE_WORDS.some(([type]) => type === x.type));
  const words = [...others, ...(rest ? ['発表'] : [])];
  const parts = [...(newer.some(x => x.bill) ? ['法律・法案'] : []), ...(words.length ? [`${words.join('・')}のおもな動き`] : [])];
  return { at: newestAt(...newer.map(x => x.iso)), what: words.length ? parts.join('と、') : `${parts[0]}の動き` };
}
