/**
 * 締切：近い順の行。左の数は、動く日（締切より前に済ませる手順の期限があれば、その期限）まで。下の線は残りの日数（30日で右はしまで）。
 * ボタンは、確かめた制度なら申請の準備（ProgramAct。どの画面でも同じ）、ほかは公式ページ。規則は lib/watch.ts の deadlineTiles、ことばは lib/watchRow.ts
 */
import { useMemo } from 'react';
import { AI_MARK_TEXT } from '../../lib/aiMark.ts';
import { withDeadline } from '../../lib/find.ts';
import { endLabel, type DeadlineTile } from '../../lib/watch.ts';
import { progAct } from '../../lib/prep.ts';
import { isHttps } from '../../lib/updates.ts';
import { orderTiles, tileDue, tileText } from '../../lib/watchRow.ts';
import { useApp, useUi } from '../../state/context.ts';
import { NewTab } from '../Bits.tsx';
import { CutChip, CutPast } from '../CutLine.tsx';
import { Ext } from '../Icons.tsx';
import { dueRow, Ja, P, Row, Rows, Section, When } from '../Kit.tsx';
import { ProgramAct } from '../ProgramAct.tsx';
import type { Undo } from '../Undo.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { DropButton, goneOf, GoneRow, openCandidate } from './bits.tsx';
import type { WatchPart } from './types.ts';

/** 公式ページへのボタン。of は、読み上げで添える行の名前（AIが書いた題なら、［AI要約］「題」） */
function OfficialButton({ url, name, of }: { url: string; name: string; of: string }) {
  return (
    <a className="btn btn-ghost" href={url} target="_blank" rel="noopener">
      公式ページを開く
      <Ext />
      <span className="sr">{`：${of}、${name}`}</span>
      <NewTab />
    </a>
  );
}

function DeadlineRow({ d, undo }: { d: DeadlineTile; undo: Undo }) {
  const { store, model } = useApp();
  const st = useUi();
  const { today } = st;
  const c = d.c;
  const p = c?.prog ?? null;
  // 手順の期限は、この行の締切で読む
  const facts = p && withDeadline(p, d.end);
  const t = tileText(d, c?.src === 'update' ? model.upById.get(c.id)?.ministry : undefined);
  const due = tileDue(d, today);
  // 人が整えた制度があれば、その行（手順の期限の説明がある）を開く。
  // 受付の終わったJグランツの補助金は「制度をさがす」の一覧に出ないので、画面の中へは開かない（公式ページだけ）
  const open = p ? () => store.showProgram(p.id) : c && !(c.src === 'jgrant' && d.left < 0) ? () => openCandidate(store, c) : null;
  const official = c && isHttps(c.url) ? { url: c.url, name: c.urlName || '公式ページ' } : d.shut?.url ? { url: d.shut.url, name: 'Jグランツ' } : null;
  // 制度のボタンが公式ページでなければ、公式ページへは、名前の下の小さなリンクで
  const small = p && official && progAct(p, st.apps[p.id], today, { chosen: true }).do !== 'site' ? official : null;
  const nameId = `wdt-${d.key}`;
  const marked = `${d.ai ? AI_MARK_TEXT : ''}「${t.name}」`;
  return (
    <Row
      {...dueRow(due)}
      {...(d.step ? { when: <When word={due.word} n={due.n} day={due.day} date={due.date} rest={<>{due.rest}<span className="sr">{`（${d.step.what}の期限）`}</span></>} /> } : {})}
      id={`wd-${d.key}`}
      tabIndex={-1}
      className={due.over ? 'wd is-over' : 'wd'}
      nameId={nameId}
      name={
        open ? (
          <button className="k-go" type="button" onClick={open}>
            <Ja text={t.name} title />
            {d.ai && <AiTag />}
          </button>
        ) : (
          <>
            {t.name}
            {d.ai && <AiTag link />}
          </>
        )
      }
      sub={t.who}
      amount={t.amount || undefined}
      noAmount={t.noAmount}
      mid={
        <div className="w-mid">
          {/* 過ぎた手順の期限を先に、まだの手順の期限はそのあとに（制度の受付の文、チャットのことばと同じ順） */}
          {d.stepPast && facts && <CutPast p={facts} today={today} />}
          {d.step && facts && (
            <>
              <CutChip p={facts} today={today} counted />
              <p className="k-sub">
                {'締切 '}
                <span className="nb">{endLabel(d, today)}</span>
              </p>
            </>
          )}
          {small && (
            <a className="srcl" href={small.url} target="_blank" rel="noopener" aria-describedby={nameId}>
              <Ja text="公式ページ" tail={<Ext />} />
              <NewTab />
            </a>
          )}
        </div>
      }
      act={
        <>
          {p ? <ProgramAct p={p} chosen /> : official && <OfficialButton url={official.url} name={official.name} of={d.ai ? marked : t.name} />}
          <DropButton undo={undo} kind="deadline" id={d.key} what={`${marked}の締切のウォッチをやめる`} />
        </>
      }
    />
  );
}

/** 節の説明：線が出ている行があるときだけ、線のことを言う */
function Note({ line }: { line: boolean }) {
  if (!line) return <Ja text="締切が近い順。" />;
  return (
    <>
      <span className="k-long">
        <Ja text="締切が近い順。下の線は、残りの日数です（右はしで30日）。" />
      </span>
      <span className="k-local-s">
        <Ja text="近い順。線は残りの日数（右はしで30日）。" />
      </span>
    </>
  );
}

/** tiles は、外した行も入れた並び。n は、いまウォッチしている数 */
export function Deadlines({ tiles, n, undo }: { tiles: readonly DeadlineTile[]; n: number } & Pick<WatchPart, 'undo'>) {
  const { today } = useUi();
  const list = useMemo(() => orderTiles(tiles, today), [tiles, today]);
  return (
    <Section id="w-dl" headId="w-dh" title="締切" n={n || undefined} live note={n ? <Note line={tiles.some(d => tileDue(d, today).line !== undefined)} /> : undefined}>
      {/* 「ウォッチする」を押した人は、締切の前に知らせが来ると思う。来ないことを、行の前に言う */}
      {n > 0 && <P className="k-text w-alone">締切が近づいても、お知らせは届きません。このページを開いて確かめてください。</P>}
      {tiles.length > 0 && (
        <Rows ordered label="ウォッチ中の締切">
          {list.map(d => {
            const gone = goneOf(undo, 'deadline', d.key);
            return gone ? <GoneRow key={d.key} r={gone} undo={undo} name={tileText(d).name} /> : <DeadlineRow key={d.key} d={d} undo={undo} />;
          })}
        </Rows>
      )}
      {!n && !tiles.length && (
        <>
          <P className="k-empty">ウォッチ中の締切は、ありません。</P>
          <P className="k-text">
            「制度をさがす」の「ウォッチする」や、「政策の動き」の「締切をウォッチ」を押すと、ここに並びます。
          </P>
          <a className="lnk" href="#find">
            制度をさがす
          </a>
        </>
      )}
    </Section>
  );
}
