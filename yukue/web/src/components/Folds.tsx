/**
 * 1行の見出しを押すと、くわしい文が開く行の並び（このサイトについて・AIとつなぐ）。
 * 開け閉めはブラウザーの details（閉じていても、ページの中の検索で見つかる。印刷では styles/folds.css が開く）。
 * mark は、行のはじめのことば（だれが作るか）。end は、見出しの後ろの、小さなことば（道具の名前）。
 * deep：節へのリンク（#about/<節の id>）で来たときに、開いて見せる行（components/aboutSection.ts）
 */
import type { ReactNode } from 'react';
import '../styles/folds.css';
import { Ja } from './Kit.tsx';

export function Folds({ children, marked = false, label }: { children: ReactNode; marked?: boolean; label?: string }) {
  return (
    <ul className={marked ? 'fold-rows is-marked' : 'fold-rows'} aria-label={label}>
      {children}
    </ul>
  );
}

export function FoldRow({ head, mark, end, deep = false, children }: { head: string; mark?: string | undefined; end?: ReactNode; deep?: boolean; children: ReactNode }) {
  return (
    <li>
      <details className="fold-row" data-deep={deep ? 'true' : undefined}>
        <summary>
          {mark !== undefined && (
            <span className="fold-m">
              {mark}
              {mark && <span className="sr">：</span>}
            </span>
          )}
          <span className="fold-h ja">
            <Ja text={head} />
          </span>
          {end}
        </summary>
        <div className="fold-b">{children}</div>
      </details>
    </li>
  );
}
