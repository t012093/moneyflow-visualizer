/** このサイトについての「出典と利用の条件」。文は、リポジトリの文書とデータの source から写したもの（lib/about.ts） */
import type { ReactNode } from 'react';
import { SITE_NAME } from '../../content.ts';
import {
  DATA_CREDIT_RULE,
  DATA_CREDITS,
  DIET_PROCESSED,
  DIET_TERMS,
  FONT_CREDITS,
  FONT_LICENSE,
  GRANTS_PROCESSED,
  humanPage,
  JGRANTS_PORTAL,
  NEWS_PROCESSED,
  NEWS_TERMS,
  PHRASE_CREDIT,
  plainCiteName,
  PUBLIC_DATA_LICENSE,
  type DataCredit
} from '../../lib/about.ts';
import phraseLicense from '../../lib/phrase/LICENSE-budoux.txt?url';
import { useApp } from '../../state/context.ts';
import { NewTab, SrcLink } from '../Bits.tsx';
import { Fold } from '../Folds.tsx';
import { Ext } from '../Icons.tsx';
import { Ja, P, Section } from '../Kit.tsx';

/** 書体のファイルを、このサイトから配っているか（VITE_YUKUE_FONTS=none で作ったときは配らない。vite.config.ts） */
export const FONTS_SERVED = __YUKUE_FONTS__;

/** 出典の一行。文の中の URL は、折り返さないリンクにする（「data.e- / gov.go.jp」と切れないように） */
function CreditLine({ c }: { c: DataCredit }) {
  const at = c.credit.indexOf(c.url);
  if (at < 0) return <Ja text={c.credit} />;
  // かっこも、URL から離さない
  const open = c.credit[at - 1] === '（' ? at - 1 : at;
  return (
    <>
      <Ja text={c.credit.slice(0, open)} />
      <span className="ab-url">
        {c.credit.slice(open, at)}
        <a className="srcl" href={c.url} target="_blank" rel="noopener">
          {c.url}
          <NewTab />
        </a>
        {c.credit.slice(at + c.url.length)}
      </span>
    </>
  );
}

function Credit({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>
        <Ja text={name} />
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/** たたんでおく、くわしいこと。節へのリンクで来たときは開く（data-deep）。of は、何のことか（開いていることを覚える名前に使う） */
function More({ of, label, children }: { of: string; label: string; children: ReactNode }) {
  return (
    <Fold className="k-det ab-more" name={`about-credits/${of}`} deep>
      <summary>{label}</summary>
      {children}
    </Fold>
  );
}

export function Credits() {
  const { fy, budget } = useApp().model;
  const papers = budget.sources ?? [];
  return (
    <Section id="about-credits" title="出典と利用の条件">
      <P className="k-text ja">{`府省などの発表と、事業・目録のデータは、${PUBLIC_DATA_LICENSE.name}で使っています。${DATA_CREDIT_RULE}`}</P>
      <p className="srcs">
        <SrcLink link={PUBLIC_DATA_LICENSE} />
      </p>
      <dl className="k-dl ab-credits">
        {DATA_CREDITS.map(c => (
          <Credit key={c.url} name={c.name}>
            <p>
              <CreditLine c={c} />
            </p>
            <More of={c.name} label="使う条件と、加工">
              <P>{`使う条件：${c.license}`}</P>
              <P>{`${SITE_NAME}では、${c.processed}。`}</P>
            </More>
          </Credit>
        ))}
        <Credit name="お金の流れ（予算の数字）">
          <P>財務省などが公表した資料から、人が写しています。</P>
          <More of="お金の流れ" label={papers.length ? `くわしく・使った資料（${papers.length}）` : 'くわしく'}>
            <P>{fy.dataNote}</P>
            {papers.length > 0 && (
              <ul>
                {papers.map(s => {
                  const url = humanPage(s.url);
                  return <li key={s.id}>{url ? <SrcLink link={{ name: plainCiteName(s.name), url }} /> : plainCiteName(s.name)}</li>;
                })}
              </ul>
            )}
          </More>
        </Credit>
        <Credit name="政策の動き">
          <P>府省・機関などが公開している新着の発表です。動きごとに、発表元のページへのリンクを付けています。</P>
          <More of="府省の発表" label={`使う条件と、加工（${NEWS_TERMS.length}のサイト）`}>
            <P>{`${SITE_NAME}では、${NEWS_PROCESSED}。`}</P>
            <P>{`次のサイトは、どれも${PUBLIC_DATA_LICENSE.name}を使っています（それぞれの、利用の条件のページを開きます）。`}</P>
            <ul className="srcs ab-sites">
              {NEWS_TERMS.map(t => (
                <li key={t.url}>
                  <SrcLink link={t} />
                </li>
              ))}
            </ul>
            <P>府省の別のサイト（食品安全委員会・林野庁など）の発表も入ります。使う条件は、それぞれのサイトにあります。</P>
          </More>
        </Credit>
        <Credit name="国会の議案">
          <P>{`${DIET_TERMS.name}から集めています。${DIET_PROCESSED}。`}</P>
          <SrcLink link={{ name: `${DIET_TERMS.name}の決まり`, url: DIET_TERMS.url }} />
        </Credit>
        <Credit name="受付中の補助金">
          <P>Jグランツ（補助金の一覧）から集めています。</P>
          <More of="Jグランツ" label="使う条件と、加工">
            <P>使う条件は、Jグランツのサイトで確かめてください。</P>
            <P>{`${SITE_NAME}では、${GRANTS_PROCESSED}。`}</P>
          </More>
          <SrcLink link={{ name: 'Jグランツ', url: JGRANTS_PORTAL }} />
        </Credit>
        <Credit name="制度の一覧">
          <P>担当の府省などの公式ページです。制度ごとに、確かめたページへのリンクを付けています。</P>
        </Credit>
        <Credit name="書体">
          {FONTS_SERVED ? (
            <>
              <P>{`${FONT_CREDITS.map(f => f.name).join('・')}。どれも ${FONT_LICENSE.name} の書体で、このサイトから配っています。`}</P>
              <More of="書体" label="著作権の表示">
                {FONT_CREDITS.map(f => (
                  <P key={f.name}>{`${f.name}：${f.copyright}`}</P>
                ))}
              </More>
              <SrcLink link={FONT_LICENSE} />
            </>
          ) : (
            <P>書体のファイルは配っていません。お使いの端末にある書体で表示します。</P>
          )}
        </Credit>
        <Credit name="文の折り返し">
          <P>{`ことばの切れ目で行を変えるために、${PHRASE_CREDIT.name}（${PHRASE_CREDIT.license}）の日本語の表を使っています。`}</P>
          <More of="文の折り返し" label="著作権の表示と、使う条件">
            <P>{`${PHRASE_CREDIT.name}：${PHRASE_CREDIT.copyright}`}</P>
            <a className="srcl" href={phraseLicense} target="_blank" rel="noopener">
              使う条件の全文（英語）
              <NewTab />
              <Ext />
            </a>
          </More>
          <SrcLink link={{ name: PHRASE_CREDIT.name, url: PHRASE_CREDIT.url }} />
        </Credit>
      </dl>
    </Section>
  );
}
