/** 事業と支出先の3つの画面（#projects・#project/・#payee/）で使う、帯と待っているときの形 */
import { Fragment, type ReactNode } from 'react';
import { routeHref } from '../../state/route.ts';
import { Ext } from '../Icons.tsx';
import { Rim } from '../Kit.tsx';
import { LongWaitNote, bigDataWait } from '../LongWait.tsx';
import { NewTab } from '../RsBits.tsx';

/** 新しいタブで開いてよいアドレスか（https だけ） */
export const isHttps = (url: string | null | undefined): url is string => !!url && /^https:\/\//.test(url);

/** 外のページを新しいタブで開くリンク。形はクラスで決める（はじめは出典のリンクの形） */
export function Out({ href, children, className = 'srcl', name, title }: { href: string; children: ReactNode; className?: string; name?: string | undefined; title?: string }) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener" title={title}>
      {children}
      {name && <span className="sr">：{name}</span>}
      <Ext />
      <NewTab />
    </a>
  );
}

export interface Crumb {
  href: string;
  label: string;
}
/** どちらの画面も、お金の流れ › 事業と支出先 から始まる */
export const CRUMBS: readonly Crumb[] = [
  { href: routeHref('flow'), label: 'お金の流れ' },
  { href: routeHref('projects'), label: '事業と支出先' }
];

/**
 * 1つの事業・1つの支出先の帯：上にいまいる場所、左にどこの・何番のものか、まん中に名前（h1）と大きな数、右にいちばんの操作。
 * 名前がこの画面の題なので、画面の名前を左に置く帯（Kit の Band）とは、中の並びだけがちがう
 */
export function SubjectBand({ crumbs = CRUMBS, side, action, children }: { crumbs?: readonly Crumb[]; side?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <header className="k-band pj-head">
      <div className="k-g">
        <nav className="pj-crumb" aria-label="現在地">
          {crumbs.map((c, i) => (
            <Fragment key={c.href}>
              {i > 0 && <span aria-hidden="true">›</span>}
              <a href={c.href}>{c.label}</a>
            </Fragment>
          ))}
        </nav>
        <div className="k-band-h">{side}</div>
        <div className={action ? 'k-band-a' : 'k-band-a is-wide'}>
          <div>{children}</div>
          {action && <div className="k-band-b">{action}</div>}
        </div>
      </div>
      <Rim />
    </header>
  );
}

/** 読み込んでいるあいだの1行。長くなったら、そのわけをもう1行 */
export function RsWait({ what }: { what: string }) {
  return (
    <div className="k-g pj-sk-wrap" role="status" aria-label={`${what}を読み込んでいます`}>
      <div className="pj-sk-b">
        <p className="k-empty">{`${what}を読み込んでいます…`}</p>
        <LongWaitNote text={bigDataWait(what)} />
      </div>
    </div>
  );
}
