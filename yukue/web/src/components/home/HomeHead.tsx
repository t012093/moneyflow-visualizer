/** ホームの節の見出しの段：左に大きな見出し（数の入った文）、右に1〜3行の説明 */
import type { ReactNode } from 'react';
import { P } from '../Kit.tsx';

export function HomeHead({ id, title, className, children }: { id: string; title: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <div className={className ? `hm-hd ${className}` : 'hm-hd'}>
      <h2 id={id}>{title}</h2>
      <div className="hm-hd-p">{children}</div>
    </div>
  );
}

/** 説明の1段落。文節で折る */
export const HomeText = ({ children }: { children: ReactNode }) => <P className="hm-p">{children}</P>;

/** 見出しの中の、とても大きな数 */
export const Big = ({ n }: { n: number }) => <span className="n hm-big">{n.toLocaleString('ja-JP')}</span>;
