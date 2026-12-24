/** このサイトについての「数字と情報の出どころ」で言う、数とことば（画面の部品は Sources.tsx） */
import { FETCH_KIND } from '../../content.ts';
import type { RunRecords } from '../../data/runs.ts';
import type { CollectionStatus } from '../../lib/about.ts';
import { pieces } from '../../lib/format.ts';
import type { SourceStatus } from '../../types.ts';

const count = (n: number): string => n.toLocaleString('ja-JP');
const KINDS = Object.keys(FETCH_KIND) as SourceStatus['kind'][];
/** 1つの情報源の「集め方：新着の配信」 */
export const kindText = (kind: SourceStatus['kind']): string => `集め方：${FETCH_KIND[kind]}`;

/** 「集め方：新着の配信 13・データの提供口 2」。何の数かを、はじめに言う（どの種類も0なら空）。数は、前のことばから離さない（折り返さない空き） */
export function kindsText(kinds: Record<SourceStatus['kind'], number>): string {
  const list = KINDS.filter(k => kinds[k] > 0).map(k => `${FETCH_KIND[k]}\u00a0${kinds[k]}`);
  return list.length ? `集め方：${list.join('・')}` : '';
}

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

/** 情報源ごとの表の、押すと開く見出し（SourceLog.tsx）。表は、押すまで見えないので、「下の表」とは言わない */
export const LOG_LABEL = '情報源ごとの記録を見る';
const LOG_NAME = `「${LOG_LABEL}」`;

/** 集められなかった情報源があるか、の1文 */
export function failText(status: CollectionStatus, routineSay: string | null, names: readonly string[] = []): string {
  // 3つまでは、名前を言う
  const who = names.length > 0 && names.length <= 3 ? `（${names.join('、')}）` : '';
  if (status.failing > 0) return `${status.failing < 10 ? pieces(status.failing) : `${count(status.failing)}個`}${who}。わけと、発表元のページは、下の${LOG_NAME}を開くと出ます。${routineSay ? `ほかに${routineSay}。` : ''}`;
  if (status.loading) return 'もう1つの記録を読み込んでいます…';
  if (routineSay) return `${routineSay}（くわしくは、下の${LOG_NAME}）。`;
  return status.unread.length ? '読めた記録の中では、どれも集められています。' : 'どれも集められています。';
}
