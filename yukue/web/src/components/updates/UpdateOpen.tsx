/**
 * 動きを開いた中。上から、AIの札の説明、3つの答え（何が変わる・だれに関係・いつから）、変わることの並び（2つ以上ある動き）、まだ決まっていないこと、
 * 段階、できること（ウォッチ・お金の流れ・AIに聞く）、資料、正式な名前、同じ件の知らせ、公式ページ。どれも、記録があるものだけを出す
 */
import { changeSay, keyFor, rowKey, startWords } from '../../lib/changes.ts';
import { aiWritten, isStopped, safeLinks, type RowStage, type Twin } from '../../lib/updates.ts';
import { useApp } from '../../state/context.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { changesOf } from '../../state/updatesPage.ts';
import type { UpdateItem } from '../../types.ts';
import { SrcLinks } from '../Bits.tsx';
import { FileNote } from '../FileNote.tsx';
import { Ja, P } from '../Kit.tsx';
import { StaleRecord } from '../StaleLine.tsx';
import { AiHelp, StageLine, TwinLine } from '../UpdateBits.tsx';
import { OpenPoints } from '../WatchBits.tsx';
import { Acts } from './Acts.tsx';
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

/**
 * 法律や案の中身：変わることが2つ以上あれば、1つずつ（名前・いくらから、いくらに・いつから）。くわしいことは「政策の動き」のページの行にあるので、
 * その行へのリンクにする（行が無ければ、名前だけ）。1つだけなら、上の3つの答えが言っているので、ページの行へのリンクだけ
 */
function Changes({ u, today }: { u: UpdateItem; today: string }) {
  const { model } = useApp();
  const list = u.changes ?? [];
  if (!list.length) return null;
  const page = changesOf(model, today);
  const at = (i: number): string | null => (keyFor(page, model, rowKey(u, i)) === rowKey(u, i) ? routeHref('updates', textArg(rowKey(u, i))) : null);
  const go = at(0);
  if (list.length === 1)
    return go ? (
      <p className="src">
        <a className="lnk" href={go}>
          「政策の動き」のページで、くわしく見る
        </a>
      </p>
    ) : null;
  return (
    <OpenPart label={isStopped(u, model.matterOf(u.id)) ? '案の中身' : '変わること'}>
      <ul className="up-chg">
        {list.map((c, i) => {
          const href = at(i);
          const when = startWords(c, today);
          return (
            <li key={c.name}>
              {href ? (
                <a className="lnk" href={href}>
                  <Ja text={c.name} title />
                </a>
              ) : (
                <b>
                  <Ja text={c.name} title />
                </b>
              )}
              <span>
                <Ja text={`${changeSay(c)}${when && `（${when}）`}`} />
              </span>
            </li>
          );
        })}
      </ul>
    </OpenPart>
  );
}

interface Props {
  /** 行のボタンが指す id。変わることのページの行では、外の入れ物に付ける */
  id?: string;
  u: UpdateItem;
  st: RowStage | null;
  twin: Twin | null;
  /** 締切が、同じ件の知らせの記録か */
  borrowed: boolean;
  today: string;
  /** 行の名前（いくつもの行を同時に開けるページでだけ渡す。Acts へ） */
  of?: string;
}

export function UpdateOpen({ id, u, st, twin, borrowed, today, of }: Props) {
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
      {!of && <Changes u={u} today={today} />}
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
      <Acts u={u} matterId={matterId} today={today} of={of} />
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
