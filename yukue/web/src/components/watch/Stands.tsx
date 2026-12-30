/** 待ち受け：まだ出ていないものを、ことばを条件にして待つ。待ち受けの行（StandRow）、そのあとに、足す欄と下書き（Draft） */
import { useEffect, useRef, useState } from 'react';
import { exampleConditions, readCond, standPhrase, STANDS_MAX, type CondView, type Condition } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { FileNote, fileUnsure } from '../FileNote.tsx';
import { P, Rows, Section } from '../Kit.tsx';
import { goneOf, GoneRow } from './bits.tsx';
import { Draft } from './Draft.tsx';
import { StandRow } from './StandRow.tsx';
import { Examples, type Example } from './Start.tsx';
import type { WatchPart } from './types.ts';

interface Props extends WatchPart {
  /** 外した行も入れた並び */
  views: readonly CondView[];
  /** いま待ち受けている数 */
  n: number;
  examples: readonly Example[];
  /** 例を、この節にも出すか（上の「はじめに」が出しているときと、もう待ち受けているときは出さない） */
  showExamples: boolean;
}

export function Stands({ views, n, examples, showExamples, undo, focusLater }: Props) {
  const { store, model } = useApp();
  const st = useUi();
  const [input, setInput] = useState('');
  const [draft, setDraft] = useState<Condition | null>(null);
  /** 「条件にする」を押した回数（押すたびに、「保存する」へフォーカスを移す） */
  const [asked, setAsked] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  // 受付中の補助金（待ち受けに合うものの一部）を、待っている・読めなかった：数は言い切らず、「まだ出ていません」とも言わない
  const grants = fileUnsure(model.data, 'jgrants');
  const placeholder = examples[0]?.phrase ?? exampleConditions(model.watchIndex, st.today, model.themeName, undefined, [], 1)[0]?.phrase ?? 'AIの補助金';

  // 下書きができたら「保存する」（押せなければ、条件の札か「やめる」）へ。
  useEffect(() => {
    if (!asked) return;
    const find = (q: string): HTMLElement | null | undefined => boxRef.current?.querySelector<HTMLElement>(q);
    // もう記録のある案件を言った頼みなら、その案件へ（待ち受けにしても、可決や決定のことは分からない）
    (find('.w-draft-m button') ?? find('.w-draft-ok:not(:disabled)') ?? find('.chips button') ?? find('.w-draft-no'))?.focus();
  }, [asked]);
  const read = (): void => {
    const v = input.trim();
    const q = standPhrase(v) || v;
    if (!q) return void inputRef.current?.focus();
    setDraft(readCond(q, st.pf));
    setAsked(k => k + 1);
  };
  /** 足したら、その行へ。足せる数まで来ていれば足さない（この節の見出しへ動く。下の1文が、わけを言う） */
  const add = (c: Condition): boolean => {
    const saved = store.addCondition(c);
    if (saved) focusLater('ws-' + saved.id);
    return !!saved;
  };

  return (
    <Section id="w-stand" headId="w-sh" title="待ち受け" n={n || undefined} live note="まだ出ていないものを、条件で待ちます。">
      <FileNote keys={['jgrants']} className="w-first" />
      {n >= STANDS_MAX && <P className="k-text">{`待ち受けは${STANDS_MAX}件までです。足すときは、どれかを外してください。`}</P>}
      {views.length > 0 && (
        <Rows label="待ち受け">
          {views.map(cv => {
            const gone = goneOf(undo, 'cond', cv.cond.id);
            return gone ? (
              <GoneRow key={cv.cond.id} r={gone} undo={undo} name={`待ち受け「${cv.cond.q}」`} />
            ) : (
              <StandRow key={cv.cond.id} cv={cv} grants={grants} undo={undo} focusLater={focusLater} />
            );
          })}
        </Rows>
      )}
      {!views.length && (
        <>
          <P className="k-empty">待ち受けは、まだありません。</P>
          <P className="k-text">下の欄に、待ちたいものを入れてください。</P>
        </>
      )}
      <form
        className="k-form w-form"
        onSubmit={e => {
          e.preventDefault();
          read();
        }}
      >
        <label htmlFor="standInput">待ち受けたい条件</label>
        <div className="k-form-r">
          <input
            className="inp"
            id="standInput"
            ref={inputRef}
            type="text"
            maxLength={60}
            autoComplete="off"
            placeholder={`例：${placeholder}`}
            value={input}
            onChange={e => setInput(e.target.value)}
          />
          <button className="btn btn-ghost" type="submit">
            条件にする
          </button>
        </div>
      </form>
      <div aria-live="polite" ref={boxRef}>
        {draft && (
          <Draft
            draft={draft}
            grants={grants}
            onChange={setDraft}
            onSave={() => {
              if (!add(draft)) return;
              setDraft(null);
              setInput('');
            }}
            onCancel={() => {
              setDraft(null);
              inputRef.current?.focus();
            }}
            onMatter={id => {
              store.watchMatter(id);
              setDraft(null);
              setInput('');
              focusLater('wm-' + id);
            }}
          />
        )}
      </div>
      {showExamples && !n && <Examples items={examples} onAdd={add} />}
    </Section>
  );
}
