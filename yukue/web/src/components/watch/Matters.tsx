/** 追っている案件：1行に1件（MatterRow）。そのあとに、ほかに動いている案件（とじておき、押すと足せる行が8件ずつ出る） */
import { useRef, useState } from 'react';
import type { OptionalKey } from '../../data/load.ts';
import type { MatterView } from '../../lib/watch.ts';
import { useApp } from '../../state/context.ts';
import type { Matter } from '../../types.ts';
import { FileNote } from '../FileNote.tsx';
import { P, Rows, Section } from '../Kit.tsx';
import { focusAdded } from '../viewFocus.ts';
import { goneOf, GoneRow } from './bits.tsx';
import { LaterMatter, LostMatter, MatterRow } from './MatterRow.tsx';
import { CandidateRow } from './Start.tsx';
import type { WatchPart } from './types.ts';

/** 「ほかに動いている案件」に、1度に足す数 */
const MORE_LIMIT = 8;

/** ほかに動いている案件。ボタンは、ほんとうの数を言う。押すと、1回押すだけで足せる行が8件ずつ出る */
function Others({ list, onAdd }: { list: readonly Matter[]; onAdd: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(MORE_LIMIT);
  const box = useRef<HTMLDivElement>(null);
  const rest = list.length - page;
  if (!list.length) return null;
  return (
    <div className="k-rest w-others w-screen">
      <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls="w-others" onClick={() => setOpen(!open)}>
        {open ? 'ほかに動いている案件をとじる' : `ほかに動いている案件を見る（${list.length}件）`}
      </button>
      <div id="w-others" hidden={!open} ref={box}>
        {open && (
          <Rows label="ほかに動いている案件">
            {list.slice(0, page).map(m => (
              <CandidateRow key={m.id} m={m} onAdd={onAdd} />
            ))}
          </Rows>
        )}
        {open && rest > 0 && (
          <p className="k-rest">
            <button
              className="btn btn-ghost"
              type="button"
              onClick={e => {
                const byKey = e.detail === 0;
                setPage(page + MORE_LIMIT);
                requestAnimationFrame(() => focusAdded(box.current?.querySelectorAll('.k-row')[page], Math.min(rest, MORE_LIMIT), byKey));
              }}
            >
              {rest > MORE_LIMIT ? `次の${MORE_LIMIT}件も見る（のこり${rest}件）` : `ほかの${rest}件も見る`}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

interface Props extends WatchPart {
  /** 外した行も入れた並び */
  views: readonly MatterView[];
  /** いま追っている数 */
  n: number;
  seen: string;
  /** 案件のファイル：届いた・待っている・読めなかった */
  file: 'ready' | 'waiting' | 'missing';
  /** この節で「読み込んでいます」「読み込めませんでした」を言うファイル */
  notes: OptionalKey[];
  /** ほかに動いている案件。上の「はじめに」が候補を出しているときは、渡さない（null） */
  others: readonly Matter[] | null;
  onAdd: (id: string) => void;
}

export function Matters({ views, n, seen, file, notes, others, onAdd, undo, focusLater }: Props) {
  const { model } = useApp();
  // 未定の点の付いた段階があるときだけ、その下線の読み方も言う（読み上げでは、点が1つずつ自分で言う）
  const points = views.some(v => v.m?.open?.length && !goneOf(undo, 'matter', v.w.id));
  return (
    <Section
      id="w-m"
      headId="w-mh"
      title="追っている案件"
      n={n || undefined}
      live
      note={n ? '線は、どこまで進んだかです。' : undefined}
      side={
        points && (
          <P className="k-note w-legend" aria-hidden="true">
            {'まだ決まっていないことの下線は、'}
            <span className="qchip">実線</span>
            {'が発表で「未定」とされたこと、'}
            <span className="qchip silent">点線</span>
            {'が発表に書かれていないことです。'}
          </P>
        )
      }
    >
      {views.length > 0 && (
        <Rows label="追っている案件">
          {views.map(v => {
            const gone = goneOf(undo, 'matter', v.w.id);
            if (gone) return <GoneRow key={v.w.id} r={gone} undo={undo} name={(v.m && model.nameOf(v.m)) || v.w.title || v.w.id} />;
            if (v.m) return <MatterRow key={v.w.id} v={{ ...v, m: v.m }} seen={seen} undo={undo} focusLater={focusLater} />;
            return file === 'ready' ? <LostMatter key={v.w.id} w={v.w} undo={undo} /> : <LaterMatter key={v.w.id} w={v.w} failed={file === 'missing'} />;
          })}
        </Rows>
      )}
      {!views.length && (
        <>
          <P className="k-empty">いま追っている案件はありません。</P>
          <P className="k-text">
            {others ? '「政策の動き」で項目を開き、「ウォッチする」を押すと、ここに並びます。' : '上の候補からえらぶか、「政策の動き」で「ウォッチする」を押してください。'}
          </P>
        </>
      )}
      <FileNote keys={notes} what="ほかに動いている案件" className="k-after" />
      {others && <Others list={others} onAdd={onAdd} />}
    </Section>
  );
}
