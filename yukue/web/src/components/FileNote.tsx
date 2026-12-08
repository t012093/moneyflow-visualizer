/**
 * 起動のあとに届くファイル（data/load.ts の waiting。必須でないもの）を、その部品が待っているあいだと、読めなかったときの1行。
 *   待っているあいだ：「〜を読み込んでいます…」（静かに。届けば消え、中身が入る。what があれば、その部品の名前で言う）
 *   読めなかった　　：「〜を読み込めませんでした。」と「もう一度読み込む」（そのファイルだけを読み直す：store.retryFile）
 * まだ集めていない（置かれていない）ものと、読めたものには何も出さない（まだ無いことは、それぞれの部品が言う）。
 * 届いても読めなくても、画面のほかの所（スクロール・開いているもの・打った文字）は変えない。
 */
import { fileNames, fileWaits } from '../data/fileState.ts';
import type { OptionalKey } from '../data/load.ts';
import { useApp } from '../state/context.ts';

// 待っている・読めなかったの決まりは data/fileState.ts（チャットの答えも、同じものを読む）。画面の部品は、これまでどおりここから読める
export { fileNames, fileUnsure, fileWaits, watchNeeds } from '../data/fileState.ts';

export function FileNote({ keys, what, className }: { keys: readonly OptionalKey[]; what?: string; className?: string }) {
  const { store, model } = useApp();
  const { waiting, failed } = fileWaits(model.data, keys);
  if (!waiting.length && !failed.length) return null;
  const cls = className ? `file-note ${className}` : 'file-note';
  return (
    <p className={cls} role="status" tabIndex={-1} data-state={failed.length ? 'failed' : 'waiting'}>
      {failed.length > 0 && (
        <>
          <span>{`${fileNames(failed)}を読み込めませんでした。`}</span>
          <button
            className="lnk"
            type="button"
            onClick={e => {
              // ボタンは読み直しているあいだ消えるので、フォーカスはこの行に残す
              e.currentTarget.parentElement?.focus();
              for (const k of failed) store.retryFile(k);
            }}
          >
            もう一度読み込む
          </button>
        </>
      )}
      {waiting.length > 0 && <span>{`${what ?? fileNames(waiting)}を読み込んでいます…`}</span>}
    </p>
  );
}
