/**
 * 待ち受けの下書き：入れたことばを、どう読んだか（条件の札。押すとはずせる）と、いまいくつ合うか。保存するまでは、何も足さない。
 * 読み方は lib/watch.ts の readCond、ことばは lib/standText.ts
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { chipName, condValue, draftCapText, draftMatterText, orWithPrev, wordRelNote } from '../../lib/standText.ts';
import { COND_FIELDS, COND_LABELS, dropFromCond, dropWords, hitsOf, isSavable, mattersFor, swapOf, wordMissesOf, type CondField, type Condition } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Ic } from '../Icons.tsx';
import { P, Rows } from '../Kit.tsx';
import { CandidateRow } from './Start.tsx';
import type { GrantsUnsure } from './types.ts';
import { WordMissRows } from './WordMissRows.tsx';

interface Props {
  draft: Condition;
  grants: GrantsUnsure;
  onChange: (c: Condition) => void;
  onSave: () => void;
  onCancel: () => void;
  /** 条件を保存する代わりに、もう記録のある案件をウォッチする */
  onMatter: (id: string) => void;
}

/** 案件の行を並べる数（ほかは数で言う） */
const MATTER_ROWS = 3;

export function Draft({ draft, grants, onChange, onSave, onCancel, onMatter }: Props) {
  const { model } = useApp();
  const { today, watch } = useUi();
  const box = useRef<HTMLDivElement>(null);
  /** 条件をはずした回数（はずすたびに、残りの条件の札へフォーカスを移す） */
  const [drops, setDrops] = useState(0);
  const { hits, noAud, withoutArea } = useMemo(() => {
    const list = hitsOf(draft, model.watchIndex, today, model.themeName);
    return {
      hits: list.length,
      noAud: list.filter(h => h.noAud).length,
      // 地域の条件をはずしたら合うものの数（地域だけで外れているときに、そう伝える）
      withoutArea: !list.length && draft.area.length ? hitsOf({ ...draft, area: [] }, model.watchIndex, today, model.themeName).length : 0
    };
  }, [draft, model, today]);
  const savable = isSavable(draft);
  // もう記録のある案件（「国籍法が可決されたら教えて」の国籍法）。待ち受けでは、次の段階に進んだことは分からない
  const named = useMemo(() => mattersFor(draft, model.matters), [draft, model]);
  const fresh = named.filter(m => !watch.matters.some(w => w.id === m.id));
  // 何にも合わないときの、わけになっていることば。受付中の補助金を待っている・読めなかったときは、「題にない」と言い切れないので出さない。
  // 題にそのことばがある案件を上に出しているときも（「1件あります」と「いまはありません」を並べない）
  const miss = useMemo(
    () => (draft.words.length && savable && !hits && !grants && !named.length ? wordMissesOf(draft, model.watchIndex, today, model.themeName) : null),
    [draft, savable, hits, grants, named, model, today]
  );

  // 条件をはずしたら、残りの条件（無ければ「やめる」）へ、フォーカスを移す
  useEffect(() => {
    if (!drops) return;
    (box.current?.querySelector<HTMLElement>('.chips button') ?? box.current?.querySelector<HTMLElement>('.w-draft-no'))?.focus();
  }, [drops]);
  // 名前も、残った条件から作り直す（名前が、条件より多くを約束しないように：lib/watch.ts の dropFromCond・dropWords）
  const change = (c: Condition): void => {
    onChange(c);
    setDrops(n => n + 1);
  };
  const chip = (k: CondField, v: string, i: number) => {
    const value = condValue(k, v, model.themeName);
    return (
      <button className="chip" type="button" key={`${k}:${i}`} aria-label={chipName(draft, k, i, value)} onClick={() => change(dropFromCond(draft, k, i))}>
        {/* ことばの組の中の2つ目からは「か」（どれか1つ）。組がちがえば、別の「ことば」（どれも題に要る） */}
        <small>{k === 'words' && orWithPrev(draft, i) ? 'か' : COND_LABELS[k]}</small>
        {value}
        <Ic name="x" />
      </button>
    );
  };
  const rel = wordRelNote(draft);
  return (
    <div className="w-draft" ref={box}>
      {named.length > 0 && (
        <div className="w-draft-m">
          <P className="k-text">{draftMatterText(draft.words, fresh.length, named.length - fresh.length)}</P>
          {fresh.length > 0 && (
            <Rows label="もう記録のある案件">
              {fresh.slice(0, MATTER_ROWS).map(m => (
                <CandidateRow key={m.id} m={m} onAdd={onMatter} idPre="wd" />
              ))}
            </Rows>
          )}
          {fresh.length > MATTER_ROWS && <P className="k-hint">{`ほか${fresh.length - MATTER_ROWS}件は、「さがす」で見られます。`}</P>}
        </div>
      )}
      {/* 地域のほかに何も残っていなければ、名前も数も出さず、条件が要ることを言う（保存はできない） */}
      <P className="k-h3">{savable ? `「${draft.q}」を、この条件で待ち受けます` : '待ち受ける条件がありません'}</P>
      {savable && <P className="k-hint">いらない条件は、押すと外せます</P>}
      <div className="chips">{COND_FIELDS.flatMap(k => draft[k].map((v, i) => chip(k, v, i)))}</div>
      {rel && <P className="k-hint">{rel}</P>}
      {savable && swapOf(watch.conds, draft) && <P className="k-hint">同じ名前の待ち受けを、この条件に入れかえます。</P>}
      <P className="k-text w-draft-n">{savable ? draftCapText(hits, withoutArea, grants, noAud) : '地域のほかに、種類・ことば・対象のどれか1つが要ります。上の欄に入れ直してください。'}</P>
      {miss && (miss.shown.length > 0 || miss.whole) && <WordMissRows shown={miss.shown} more={miss.more} whole={miss.whole} onDrop={w => change(dropWords(draft, w))} />}
      <div className="k-acts">
        <button className="btn w-draft-ok" type="button" disabled={!savable} onClick={onSave}>
          保存する
        </button>
        <button className="lnk w-draft-no" type="button" onClick={onCancel}>
          やめる
        </button>
      </div>
    </div>
  );
}
