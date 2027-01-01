/**
 * 追っている案件の、開いた中身：ほかの画面への道、内容、まだ決まっていないこと、次の節目（止まった案件は、審議の記録）、これまでの経過、一次情報。
 * どれも「見出しと中身」の1つの表に並べる
 */
import type { ReactNode } from 'react';
import { plainRecord } from '../../../../shared/dietWords.ts';
import { typeInfo } from '../../content.ts';
import { aiMarked } from '../../lib/aiMark.ts';
import { dayText, eventDateLabel } from '../../lib/dates.ts';
import { hasStages, matterQa, nextWord } from '../../lib/matters.ts';
import { asRecorded } from '../../lib/stale.ts';
import { eventAi, matterAi, matterAiTitle, safeLinks } from '../../lib/updates.ts';
import { stoppedState } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { SrcLinks } from '../Bits.tsx';
import { DayInColumn, P } from '../Kit.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { StaleRecord } from '../StaleLine.tsx';
import { AiTag } from '../UpdateBits.tsx';
import { OpenPoints } from '../WatchBits.tsx';
import { NewMark } from './bits.tsx';

const Item = ({ title, id, children }: { title: ReactNode; id?: string; children: ReactNode }) => (
  <div id={id} tabIndex={id ? -1 : undefined}>
    <dt>{title}</dt>
    <dd>{children}</dd>
  </div>
);

/** 「その後は？」（AIに聞く）と、同じ件をほかの画面で見る道 */
function Ways({ m, ai }: { m: Matter; ai: boolean }) {
  const { store, chat, model } = useApp();
  /** 案件をいくつも開いているとき、どの案件のボタンかを、読み上げの名前で言う */
  const of = `：${aiMarked(model.nameOf(m), matterAiTitle(m, model.upById))}`;
  const u = m.updateIds.map(id => model.upById.get(id)).find(x => x != null);
  const ask = (): void => {
    // AIが書いた題は、聞いた文（自分の吹き出し）に引かない（札を付けられない）。人が書いた題の答えが動かすのと同じく、
    // この案件を指してウォッチの画面を開き（#watch/案件 を履歴に積むので、「戻る」で押す前の場所に戻る）、「この件」で聞く。
    // 答えを待っているあいだは、人の題と同じく何もしない。同じ題の法案がほかにもあるときも、題ではどれのことか分からないので、「この件」で聞く
    if (!ai && !model.twinNo(m.id)) return void chat.ask(`「${m.title}」は、その後どうなった？`);
    if (chat.getState().busy) return;
    store.showMatter(m.id);
    void chat.ask('この件は、その後どうなった？');
  };
  return (
    <p className="w-ways">
      <button className="lnk" type="button" onClick={ask}>
        その後は？<span className="sr">（AIに聞く）{of}</span>
      </button>
      {u && (
        <button className="lnk" type="button" onClick={() => store.openUpdate(u.id)}>
          政策の動きで読む<span className="sr">{of}</span>
        </button>
      )}
      {model.useById.has(m.theme) && (
        <button className="lnk" type="button" onClick={() => store.selectFlow(m.theme)}>
          お金の流れで見る<span className="sr">{of}</span>
        </button>
      )}
    </p>
  );
}

/**
 * 次の節目。審議が止まった案件は、代わりに記録にある審議の状況：止まったことを記録した日、いまの状況（「成立せず」）、
 * その出来事（「参議院で否決」）。この先のことは言わず、先の段階の記録が無いことだけを言う
 */
function NextItem({ m, stopped }: { m: Matter; stopped: ReturnType<typeof stoppedState> }) {
  const { model } = useApp();
  const { today } = useUi();
  if (stopped)
    return (
      <Item title="審議の状況">
        {stopped.date && stopped.day && <time dateTime={stopped.date}>{`${stopped.day}　`}</time>}
        <b>{stopped.label}</b>
        <br />
        {`${stopped.event ? `${stopped.event}。` : ''}この先の段階の記録はありません。`}
      </Item>
    );
  const nw = nextWord(m, today, model.upById);
  // 公布された法律の「いつから」は、上の「何が変わる・だれに関係・いつから」にある
  if (nw?.kind === 'start') return null;
  if (!nw) return <Item title="次の節目">最後の段階まで進んでいます。</Item>;
  return (
    <Item title="次の節目">
      <b>{nw.what}</b>
      <br />
      {/* 時期は、記録から言えることだけ */}
      {nw.kind === 'next' ? (
        <>
          <span>{nw.when}</span>
          {nw.note && (
            <>
              <br />
              <KeepDates text={nw.note} />
            </>
          )}
        </>
      ) : (
        <KeepDates text={`次の段階です。${nw.note}`} />
      )}
    </Item>
  );
}

/** これまでの経過（新しい順）。それぞれの出来事の出典は、文のすぐあと。fresh は、まだ見せていなかった出来事（lib/watch.ts の freshEvents） */
function Events({ m, fresh }: { m: Matter; fresh: ReadonlySet<number> }) {
  const { model } = useApp();
  const { today } = useUi();
  return (
    <ul className="w-ev">
      {m.events
        .map((e, i) => ({ e, i, links: safeLinks(e.links) }))
        .reverse()
        .map(({ e, i, links }) => {
          const isNew = fresh.has(i);
          return (
            <li key={i} id={`wev-${m.id}-${i}`} tabIndex={-1}>
              <time dateTime={e.date}>
                <DayInColumn text={eventDateLabel(e.date, today)} />
              </time>
              <span>
                {isNew && <NewMark />}
                {isNew ? (
                  <b>
                    <KeepDates text={plainRecord(e.text)} />
                  </b>
                ) : (
                  <KeepDates text={plainRecord(e.text)} />
                )}
                {/* 出来事の文は、もとになった動きの題。その題をAIが書いたなら、文のすぐあとに札（札の説明へのリンク） */}
                {eventAi(e, model.upById) && <AiTag link />}
                {links.length > 0 && (
                  <span className="srcs">
                    <SrcLinks links={links} />
                  </span>
                )}
              </span>
            </li>
          );
        })}
    </ul>
  );
}

export function MatterMore({ m, fresh }: { m: Matter; fresh: ReadonlySet<number> }) {
  const { model } = useApp();
  const { today } = useUi();
  // 題・要約・「何が変わる」などを、AIが書いた動きから写した案件には、政策の動きと同じ札
  const ai = matterAi(m, model.upById);
  const got = matterQa(m, model.upById);
  const qa = got ? ([['何が変わる', got.qa.what], ['だれに関係', got.qa.who], ['いつから', got.qa.when]] as const).filter(x => x[1]) : [];
  // 段階の無い案件は、かんたん応答と同じく、止まったとは読まない
  const stopped = hasStages(m) ? stoppedState(m, today) : null;
  const links = safeLinks(m.links);
  return (
    <>
      {hasStages(m) && <StaleRecord of={m} className="life-asof" />}
      <Ways m={m} ai={ai} />
      <dl className="k-dl">
        {(m.summary || !qa.length) && <Item title={<>内容{ai && <AiTag link />}</>}><KeepDates text={m.summary ? asRecorded(m.summary, model.recordedAt(m), today) : 'この案件の要約は、まだありません。'} /></Item>}
        {qa.map(([k, v], i) => (
          <Item key={k} title={k}>
            <KeepDates text={v} />
            {/* 案件が自分で持たず、人が書いた動きから引いたとき：いつの動きのものか（読むのは、上の「政策の動きで読む」） */}
            {got?.from && i === qa.length - 1 && <P className="k-hint">{`${qa.length > 1 ? `この${qa.length}つは` : 'これは'}、${dayText(got.from.date, today)}の政策の動きに書いたものです。`}</P>}
          </Item>
        ))}
        <Item title="種類と分野">{`${typeInfo(model.upById.get(m.id)?.type ?? m.type).n}（分野：${model.themeName(m.theme)}）`}</Item>
        {/* 審議が止まった案件は、未定の点が1つも無ければ、この欄を出さない（これから決まることとしては読ませない） */}
        {!(stopped && !m.open?.length) && (
          <Item title="まだ決まっていないこと" id={`wo-${m.id}`}>
            <OpenPoints m={m} />
          </Item>
        )}
        {/* 段階の無い案件には、次の節目も最後の段階も言わない（行の1文で、段階の情報が無いと言う） */}
        {hasStages(m) && <NextItem m={m} stopped={stopped} />}
        <Item title="これまでの経過">
          <Events m={m} fresh={fresh} />
        </Item>
        {links.length > 0 && (
          <Item title="公式ページ">
            <span className="srcs">
              <SrcLinks links={links} />
            </span>
          </Item>
        )}
      </dl>
    </>
  );
}
