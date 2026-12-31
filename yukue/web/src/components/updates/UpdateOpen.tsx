/**
 * 動きを開いた中。上から、AIの札の説明、3つの答え（何が変わる・だれに関係・いつから）、まだ決まっていないこと、段階、
 * できること（ウォッチ・お金の流れ・AIに聞く）、資料、正式な名前、同じ件の知らせ、公式ページ。どれも、記録があるものだけを出す
 */
import { callProgram } from '../../lib/callProgram.ts';
import { aiWritten, deadlineAhead, safeLinks, type RowStage, type Twin } from '../../lib/updates.ts';
import { updateKey } from '../../lib/watch.ts';
import { useApp } from '../../state/context.ts';
import type { UpdateItem } from '../../types.ts';
import { SrcLinks } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Ja, P } from '../Kit.tsx';
import { StaleRecord } from '../StaleLine.tsx';
import { AiHelp, StageLine, TwinLine } from '../UpdateBits.tsx';
import { DeadlineButton, OpenPoints, WatchActs, WatchButton } from '../WatchBits.tsx';
import { OpenPart } from './OpenPart.tsx';
import { DocList, DocPoints } from './UpdateDocs.tsx';

/** 3つの答え。人かAIが書いたときだけある。中身の無い答えは、見出しも出さない */
function Answers({ qa }: { qa: NonNullable<UpdateItem['qa']> }) {
  const rows = [
    ['何が変わる', qa.what],
    ['だれに関係', qa.who],
    ['いつから', qa.when]
  ] as const;
  return (
    <dl className="qa">
      {rows
        .filter(([, text]) => text.trim())
        .map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              <Ja text={text} />
            </dd>
          </div>
        ))}
    </dl>
  );
}

/** できること。締切を追うボタンは、締切を自分で記録している動きだけ（同じ件の知らせから借りた締切は、相手の動きで追う） */
function Acts({ u, matterId, today }: { u: UpdateItem; matterId: string; today: string }) {
  const { store, chat, model } = useApp();
  const dkey = deadlineAhead(u, today, callProgram(u, model)) ? updateKey(u.id) : undefined;
  // AIが書いた題は、聞いた文（自分の吹き出し）に引かない（札を付けられない）。開いているこの動きを「この件」で聞く
  // （かんたん応答は、開いている動きとして答える。AIのサーバーには、画面の1行で、この動きの題が届く）
  const ask = aiWritten(u) ? 'この件をわかりやすく説明して' : `「${u.title}」をわかりやすく説明して`;
  return (
    <WatchActs className="up-acts" matter={matterId} deadline={dkey}>
      <WatchButton id={matterId} />
      {dkey && <DeadlineButton dkey={dkey} />}
      {u.qa && model.useById.has(u.theme) && (
        <button className="lnk" type="button" onClick={() => store.selectFlow(u.theme)}>
          お金の流れで見る
        </button>
      )}
      {u.qa && (
        <button className="lnk" type="button" onClick={() => void chat.ask(ask)}>
          AIに聞く
        </button>
      )}
    </WatchActs>
  );
}

interface Props {
  id: string;
  u: UpdateItem;
  st: RowStage | null;
  twin: Twin | null;
  /** 締切が、同じ件の知らせの記録か */
  borrowed: boolean;
  today: string;
}

export function UpdateOpen({ id, u, st, twin, borrowed, today }: Props) {
  const { model } = useApp();
  const matterId = model.matterIdOf(u.id);
  const matter = model.matterOf(matterId);
  // 相手の公式ページのリンクも並ぶ（名前の終わりの「（同じ件の知らせ）」で、相手の発表元のページと分かる）
  const links = safeLinks(u.links);
  const formal = u.originalTitle && u.originalTitle !== u.title ? u.originalTitle : null;
  const docs = u.docs ?? [];
  return (
    <div className="up-body" id={id}>
      {aiWritten(u) && <AiHelp />}
      {u.qa && <Answers qa={u.qa} />}
      {matter?.open && matter.open.length > 0 && (
        <OpenPart label="まだ決まっていないこと">
          <OpenPoints m={matter} />
        </OpenPart>
      )}
      {u.stage && st && (
        <OpenPart label="段階" className="up-lifew">
          <StageLine steps={u.stage.steps} st={st} />
          <StaleRecord of={u} className="life-asof" />
          {/* 前の段階の日付と、まだ決まっていないことは、案件のファイルから。遅いとき・読めなかったときは、ここで言う */}
          <FileNote keys={['matters']} />
        </OpenPart>
      )}
      <Acts u={u} matterId={matterId} today={today} />
      <DocList docs={docs} />
      <DocPoints docs={docs} points={u.points ?? []} />
      {formal && (
        <p className="src">
          <Ja text={`正式な名前：${formal}`} title />
        </p>
      )}
      {twin && <TwinLine twin={twin} borrowed={borrowed} />}
      {links.length > 0 && (
        <OpenPart label="公式ページ">
          <p className="srcs">
            <SrcLinks links={links} />
          </p>
        </OpenPart>
      )}
      {!u.qa && !formal && !links.length && !u.stage && !docs.length && <P className="src">この発表には、公式ページのリンクがありません。</P>}
    </div>
  );
}
