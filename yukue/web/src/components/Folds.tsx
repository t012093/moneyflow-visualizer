/**
 * 1行の見出しを押すと、くわしい文が開く行の並び（このサイトについて・AIとつなぐ）。
 * 開け閉めはブラウザーの details（閉じていても、ページの中の検索で見つかる。印刷では styles/folds.css が開く）。
 * mark は、行のはじめのことば（だれが作るか）。end は、見出しの後ろの、小さなことば（道具の名前）。
 * deep：節へのリンク（#about/<節の id>）で来たときに、開いて見せる行（components/aboutSection.ts）。
 * 「このサイトについて」は、どの文が開いているかを履歴の項目に覚える（useFoldMemory）：「戻る」・読み込み直しのあとも、同じ文が同じ高さに見えるように
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { aboutSectionOf, openFoldsOf, withOpenFolds } from '../lib/about.ts';
import { currentEntry, updateEntry } from '../lib/entryState.ts';
import { argText } from '../state/route.ts';
import '../styles/folds.css';
import { Ja } from './Kit.tsx';

/** たたんだ本文の、はじめの開き方と、開いた・たたんだことの覚え方。渡さない画面（AIとつなぐ）では、どれもたたんで始め、覚えない */
interface FoldMemory {
  startsOpen: (name: string, deep: boolean) => boolean;
  note: (name: string, open: boolean) => void;
}
export const FoldMemoryContext = createContext<FoldMemory | null>(null);

/**
 * どの本文が開いているかを、履歴の項目に覚える（lib/about.ts の openFoldsOf）。「戻る」・読み込み直しで来たときは、離れたときに開いていた本文を、
 * はじめから開いて描く（あとから開くと、読んでいた文が無くなり、下の節がそこへ来る）。はじめて来たときは、アドレスが指す節（#about/節）の本文を開いて描く
 */
export function useFoldMemory(arg: string): FoldMemory {
  const [first] = useState(() => ({ kept: openFoldsOf(currentEntry()), section: aboutSectionOf(argText(arg)) }));
  const open = useRef(new Set(first.kept ?? []));
  const write = (): void => {
    const names = [...open.current];
    const was = openFoldsOf(currentEntry()) ?? [];
    if (names.length !== was.length || names.some(n => !was.includes(n))) updateEntry(state => withOpenFolds(state, names));
  };
  // 画面の中で節から節へ移ると、履歴の項目が変わる。新しい項目にも、いま開いている本文を書く
  useEffect(write, [arg]);
  const [memory] = useState<FoldMemory>(() => ({
    startsOpen: (name, deep) => open.current.has(name) || (!first.kept && deep && !!first.section && name.startsWith(`${first.section}/`)),
    note: (name, isOpen) => {
      if (isOpen) open.current.add(name);
      else open.current.delete(name);
      write();
    }
  }));
  return memory;
}

/** たたんだ本文1つ。name は、画面の中でひとつだけの名前（節の id から始める） */
export function Fold({ name, deep = false, className, id, children }: { name: string; deep?: boolean; className: string; id?: string; children: ReactNode }) {
  const memory = useContext(FoldMemoryContext);
  const [open] = useState(() => memory?.startsOpen(name, deep) ?? false);
  return (
    <details className={className} id={id} data-deep={deep ? 'true' : undefined} open={open} onToggle={e => memory?.note(name, e.currentTarget.open)}>
      {children}
    </details>
  );
}

export function Folds({ children, marked = false, label }: { children: ReactNode; marked?: boolean; label?: string }) {
  return (
    <ul className={marked ? 'fold-rows is-marked' : 'fold-rows'} aria-label={label}>
      {children}
    </ul>
  );
}

export function FoldRow({ head, name = head, mark, end, deep = false, children }: { head: string; name?: string; mark?: string | undefined; end?: ReactNode; deep?: boolean; children: ReactNode }) {
  return (
    <li>
      <Fold className="fold-row" name={name} deep={deep}>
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
      </Fold>
    </li>
  );
}
