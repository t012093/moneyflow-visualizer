/**
 * 待ち受けの下書き：入れたことばを、どう読んだか（条件の札。押すとはずせる）と、いまいくつ合うか。保存するまでは、何も足さない。
 * 読み方は lib/watch.ts の readCond、ことばは lib/standText.ts
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { chipName, condValue, draftCapText, orWithPrev, wordRelNote } from '../../lib/standText.ts';
import { COND_FIELDS, COND_LABELS, dropFromCond, dropWords, hitsOf, isSavable, swapOf, wordMissesOf, type CondField, type Condition } from '../../lib/watch.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Ic } from '../Icons.tsx';
import { P } from '../Kit.tsx';
import type { GrantsUnsure } from './types.ts';
import { WordMissRows } from './WordMissRows.tsx';

interface Props {
  draft: Condition;
  grants: GrantsUnsure;
  onChange: (c: Condition) => void;
  onSave: () => void;
  onCancel: () => void;
}

export function Draft({ draft, grants, onChange, onSave, onCancel }: Props) {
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
  // 何にも合わないときの、わけになっていることば。受付中の補助金を待っている・読めなかったときは、「題にない」と言い切れないので出さない
  const miss = useMemo(
    () => (draft.words.length && savable && !hits && !grants ? wordMissesOf(draft, model.watchIndex, today, model.themeName) : null),
    [draft, savable, hits, grants, model, today]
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
      {/* 地域のほかに何も残っていなければ、名前も数も出さず、条件が要ることを言う（保存はできない） */}
      <P className="k-h3">{savable ? `「${draft.q}」を、この条件で待ち受けます` : '待ち受ける条件がありません'}</P>
      {savable && <P className="k-hint">いらない条件は、押すとはずせます</P>}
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
