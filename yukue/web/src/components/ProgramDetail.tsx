/**
 * 制度の行の「くわしく」で開く中身。上から：対象・名前について（あれば）・金額・受付・担当・分野 → 設定とくらべた理由 → 自分で確かめること →
 * 公式ページに書かれている条件 → 申請のしかた → 公式ページと、確かめた日。
 * 行に出す短い言い方ではなく、いつも元の文を出す
 */
import type { ReactNode } from 'react';
import { condAskLabel } from '../chat/texts.ts';
import { dayText } from '../lib/dates.ts';
import { confirmNow, fieldLabel, isOver, nameLines, reasonsOf, sourcesOf, statusLine } from '../lib/find.ts';
import type { Match } from '../lib/match.ts';
import type { ProfileField } from '../lib/profile.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Program } from '../types.ts';
import { OfficialLink } from './Bits.tsx';
import { Ja, P } from './Kit.tsx';

const List = ({ items }: { items: readonly string[] }) =>
  items.length === 1 ? (
    <P>{items[0]}</P>
  ) : (
    <ul className="fd-list">
      {items.map(x => (
        <li key={x}>
          <Ja text={x} />
        </li>
      ))}
    </ul>
  );

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt>
        <Ja text={term} />
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * 申請のしかた：提出先と、その説明。提出先のページが公式のページと別のときだけ、そのリンク。
 * 説明（「余裕をもって申請してください」など）は、受付中の回だけに（申請の準備の「提出する」と同じ）
 */
function How({ p, today, nameId }: { p: Program; today: string; nameId: string }) {
  const ap = p.apply;
  if (!ap) return <P>申請のしかたは、公式ページで確かめてください。</P>;
  return (
    <>
      <p>
        <b>
          <Ja text={`提出先：${ap.where}`} title />
        </b>
      </p>
      {ap.whereNote && !isOver(p, today) && <P>{ap.whereNote}</P>}
      {ap.url !== p.link.url && <OfficialLink link={{ name: ap.urlName || ap.where, url: ap.url }} name={nameId} />}
    </>
  );
}

export function ProgramDetail({ p, m, today, nameId, onSetting }: { p: Program; m: Match | null; today: string; nameId: string; onSetting: (f: ProfileField) => void }) {
  const { chat, model } = useApp();
  const { pf } = useUi();
  const why = reasonsOf(p, m);
  const names = nameLines(p);
  // 設定があれば、その人に出すものだけ（ほかの立場の人に向けたもの・設定で答えが出ているものは除く）。締切を過ぎたら、締切までに出せるかは聞かない
  const confirm = confirmNow(p, pf, today);
  return (
    <>
      <dl className="k-dl fd-dl">
        <Item term="対象">
          <P>{p.who}</P>
        </Item>
        {names.length > 0 && (
          <Item term="名前について">
            {names.map(x => (
              <P key={x}>{x}</P>
            ))}
          </Item>
        )}
        <Item term="金額">
          <P>{p.amt}</P>
          {p.amtNote && <P>{p.amtNote}</P>}
        </Item>
        <Item term="受付">
          <P>{statusLine(p, today)}</P>
        </Item>
        <Item term="担当">
          <P>{p.by}</P>
        </Item>
        <Item term="種類と分野">
          <P>{`${p.kind}（分野：${model.themeName(p.theme)}）`}</P>
        </Item>
        {why.ok.length > 0 && (
          <Item term="合っている点">
            <List items={why.ok} />
          </Item>
        )}
        {why.no.length > 0 && (
          <Item term="合わない点">
            <List items={why.no} />
          </Item>
        )}
        {why.cond.length > 0 && (
          <Item term="条件">
            <List items={why.cond} />
          </Item>
        )}
        {why.asks.length > 0 && (
          <Item term="設定に入れると、はっきりすること">
            <ul className="fd-list">
              {why.asks.map(a => (
                <li key={a.text}>
                  <Ja text={`${a.text} `} />
                  <button className="lnk fd-ask" type="button" onClick={() => onSetting(a.field)}>
                    設定で答える
                    <span className="sr">：{fieldLabel(a.field, pf.kind)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Item>
        )}
        {confirm.length > 0 && (
          <Item term="自分で確かめること">
            <List items={confirm} />
          </Item>
        )}
        {!!p.criteria?.length && (
          <Item term="公式ページに書かれている条件">
            <List items={p.criteria} />
          </Item>
        )}
        <Item term="申請のしかた">
          <How p={p} today={today} nameId={nameId} />
        </Item>
        <Item term="公式ページ">
          <ul className="fd-srcs">
            {sourcesOf(p).map(l => (
              <li key={l.url}>
                <OfficialLink link={l} name={nameId} />
              </li>
            ))}
          </ul>
          {p.checkedAt && <P>{`公式ページで確かめた日：${dayText(p.checkedAt, today)}`}</P>}
        </Item>
      </dl>
      <p className="fd-ai">
        <button className="lnk" type="button" aria-describedby={nameId} onClick={() => void chat.ask(`「${p.name}」の対象になる条件を教えて`)}>
          {condAskLabel()}
        </button>
      </p>
    </>
  );
}
