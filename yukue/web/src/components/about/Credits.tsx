/** このサイトについての「出典と利用の条件」。文は、リポジトリの文書とデータの source から写したもの（lib/about.ts） */
import type { ReactNode } from 'react';
import { DATA_CREDIT_RULE, DATA_CREDITS, FONT_CREDITS, FONT_LICENSE, humanPage, JGRANTS_PORTAL, PHRASE_CREDIT, plainCiteName, type DataCredit } from '../../lib/about.ts';
import phraseLicense from '../../lib/phrase/LICENSE-budoux.txt?url';
import { useApp } from '../../state/context.ts';
import { NewTab, SrcLink } from '../Bits.tsx';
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

/** たたんでおく、くわしいこと。節へのリンクで来たときは開く（data-deep）。of は、同じことばが並ぶときの、何のものか（読み上げで言う） */
function More({ label, of, children }: { label: string; of?: string; children: ReactNode }) {
  return (
    <details className="k-det ab-more" data-deep="true">
      <summary>
        {label}
        {of && <span className="sr">：{of}</span>}
      </summary>
      {children}
    </details>
  );
}

export function Credits() {
  const { fy, budget } = useApp().model;
  const papers = budget.sources ?? [];
  return (
    <Section id="about-credits" title="出典と利用の条件">
      <P className="k-text ja">{`行政事業レビューと国のデータの目録は、${DATA_CREDITS[0]?.license ?? ''}にしたがって使っています。${DATA_CREDIT_RULE}`}</P>
      <dl className="k-dl ab-credits">
        {DATA_CREDITS.map(c => (
          <Credit key={c.url} name={c.name}>
            <p>
              <CreditLine c={c} />
            </p>
            <More label="使う条件と、加工" of={c.name}>
              <P>{`使う条件：${c.license}`}</P>
              <P>{`ゆくえでは、${c.processed}。`}</P>
            </More>
          </Credit>
        ))}
        <Credit name="お金の流れ（予算の数字）">
          <P>財務省などが公表した資料から、人が写しています。</P>
          <More label={papers.length ? `くわしく・使った資料（${papers.length}）` : 'くわしく'}>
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
        </Credit>
        <Credit name="受付中の補助金">
          <P>Jグランツ（補助金の一覧）から集めています。</P>
          <SrcLink link={{ name: 'Jグランツ', url: JGRANTS_PORTAL }} />
        </Credit>
        <Credit name="制度">
          <P>担当の府省などの公式ページです。制度ごとに、確かめたページへのリンクを付けています。</P>
        </Credit>
        <Credit name="書体">
          {FONTS_SERVED ? (
            <>
              <P>{`${FONT_CREDITS.map(f => f.name).join('・')}。どれも ${FONT_LICENSE.name} の書体で、このサイトから配っています。`}</P>
              <More label="著作権の表示">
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
          <More label="著作権の表示と、使う条件">
            <P>{`${PHRASE_CREDIT.name}：${PHRASE_CREDIT.copyright}`}</P>
            <a className="srcl" href={phraseLicense} target="_blank" rel="noopener">
              <Ja text="使う条件の全文（英語）" tail={<Ext />} />
              <NewTab />
            </a>
          </More>
          <SrcLink link={{ name: PHRASE_CREDIT.name, url: PHRASE_CREDIT.url }} />
        </Credit>
      </dl>
    </Section>
  );
}
