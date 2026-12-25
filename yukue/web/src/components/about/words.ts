/** このサイトについての「数字と情報の出どころ」で言う、数とことば（画面の部品は Sources.tsx） */
import { FETCH_KIND } from '../../content.ts';
import type { RunRecords } from '../../data/runs.ts';
import type { CollectionStatus } from '../../lib/about.ts';
import type { SourceStatus } from '../../types.ts';

const count = (n: number): string => n.toLocaleString('ja-JP');
const KINDS = Object.keys(FETCH_KIND) as SourceStatus['kind'][];
// 数は、前のことばから離さない（折り返さない空き）
export const kindsText = (kinds: Record<SourceStatus['kind'], number>): string =>
  KINDS.filter(k => kinds[k] > 0)
    .map(k => `${FETCH_KIND[k]}\u00a0${kinds[k]}`)
    .join('・');

/** 数の代わりに出す一言（読み込み中・まだない・読めなかった）と、読み直すボタン */
export interface NoFigure {
  text: string;
  retry?: (() => void) | undefined;
}
export interface Figure {
  n: number | null;
  none: NoFigure | null;
}

/**
 * 大きなデータの数。収集の記録の held（なければ、成功した回の件数）から読む（data/runs.ts の heldCount）。
 * 記録に数がないときは、そう書く（大きなファイルを読んで数えることはしない）
 */
export function heldFigure(record: RunRecords['datasets'], n: number | null): Figure {
  if (n != null) return { n, none: null };
  if (record.state === 'loading') return { n: null, none: { text: '数を読み込んでいます…' } };
  if (record.state === 'failed') return { n: null, none: { text: '数を読み込めませんでした。', retry: record.retry } };
  if (record.state === 'absent') return { n: null, none: { text: 'まだ集めていません。' } };
  return { n: null, none: { text: '数は、収集の記録にありません。' } };
}

/** 集められなかった情報源があるか、の1文 */
export function failText(status: CollectionStatus, routineSay: string | null, names: readonly string[] = []): string {
  // 3つまでは、名前を言う
  const who = names.length > 0 && names.length <= 3 ? `（${names.join('、')}）` : '';
  if (status.failing > 0) return `${count(status.failing)}件${who}。わけと、発表元のページは、下の表にあります。${routineSay ? `ほかに${routineSay}。` : ''}`;
  if (status.loading) return 'もう1つの記録を読み込んでいます…';
  if (routineSay) return `${routineSay}（下の表）。`;
  return status.unread.length ? '読めた記録の中では、どれも集められています。' : 'どれも集められています。';
}
