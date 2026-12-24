/**
 * 政策の動きの帯。答え（何件あるか）、えらんでいる条件の札（押すと外す）、集めた日時。左に種類の切りかえ、右に絞り込みを開くボタン。
 * 種類の数は、その種類をえらんだら何件出るか（ほかの条件はそのまま）
 */
import { useLayoutEffect } from 'react';
import { TYPES, TYPE_IDS } from '../../content.ts';
import { typeCounts } from '../../lib/updates.ts';
import { collectedText } from '../../lib/dates.ts';
import { useApp, useUi } from '../../state/context.ts';
import { Ic } from '../Icons.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Band, Local } from '../Kit.tsx';
import type { UpdateCond } from './conds.ts';

/** 集めた日時と、その古さ、集めている所。ことばのまとまりの途中では折らない。日時が読めなければ、集めている所だけ */
function Collected({ today }: { today: string }) {
  const { model } = useApp();
  const at = collectedText(model.data.updates.generatedAt, today);
  return (
    <p className="eyebrow">
      {at && (
        <>
          <span className="up-at">
            <span className="up-nw">集めた日時</span> <KeepDates text={at} />
          </span>
          {' ・ '}
        </>
      )}
      <span className="up-nw">各府省・</span>
      <span className="up-nw">国会・</span>
      <span className="up-nw">Jグランツから</span>
    </p>
  );
}

/** 種類の列が横に流れる幅で、えらんでいる種類が列の外に隠れないようにする（列の中だけを動かす） */
function useKindInSight(type: string): void {
  useLayoutEffect(() => {
    const on = document.querySelector('.up-types [aria-pressed="true"]');
    const row = on?.closest('ul');
    if (!on || !row) return;
    const [b, r] = [on.getBoundingClientRect(), row.getBoundingClientRect()];
    const by = b.right > r.right ? b.right - r.right + KIND_EDGE : b.left < r.left ? b.left - r.left - KIND_EDGE : 0;
    if (by) row.scrollTo({ left: row.scrollLeft + by, behavior: 'instant' });
  }, [type]);
}
/** えらんだ種類のとなりに見せておく幅（まだ続きがあると分かるように） */
const KIND_EDGE = 40;

interface Props {
  /** 一覧の件数 */
  n: number;
  /** えらんでいる条件 */
  conds: readonly UpdateCond[];
  /** 絞り込みの欄を開いているか */
  open: boolean;
  onOpen: () => void;
}

export function UpdatesBand({ n, conds, open, onOpen }: Props) {
  const { store, model } = useApp();
  const st = useUi();
  useKindInSight(st.upType);
  const counts = typeCounts(model.updates, { type: 'all', theme: st.upTheme, query: st.upQuery, showAll: st.upAll });
  const kinds = [{ k: 'all' as const, label: 'すべて' }, ...TYPE_IDS.map(k => ({ k, label: TYPES[k].n }))];
  /** 一覧を減らす条件があるか（「すべての発表」は、増やす条件） */
  const narrowed = conds.some(c => c.key !== 'all');
  // 札は消えるので、フォーカスは絞り込みのボタンへ
  const drop = (c: UpdateCond): void => {
    document.getElementById('upF')?.focus({ preventScroll: true });
    c.clear();
  };
  return (
    <Band
      className="up-band"
      title="政策の動き"
      local={<Local className="chips up-types" label="種類" items={kinds.map(({ k, label }) => ({ label, n: counts.get(k) ?? 0, on: st.upType === k, go: () => store.setUpType(k) }))} />}
      answer={
        <>
          {narrowed ? '条件に合う動きは、' : '載せている動きは、'}
          {/* 0件は、大きな数にしない */}
          <span className="up-cnt nb">
            <b className={n ? 'n' : undefined}>{n.toLocaleString('ja-JP')}</b>件
          </span>
          {n ? '。' : 'です。'}
        </>
      }
      support={
        <>
          {conds.length > 0 && (
            <div className="chips up-conds" role="group" aria-label="えらんでいる条件">
              {conds.map(c => (
                <button key={c.key} className="chip" type="button" aria-label={c.label} onClick={() => drop(c)}>
                  {c.text}
                  <Ic name="x" />
                </button>
              ))}
            </div>
          )}
          <Collected today={st.today} />
        </>
      }
      action={
        <button className="btn" id="upF" type="button" aria-expanded={open} aria-controls={open ? 'upFP' : undefined} onClick={onOpen}>
          絞り込む
          <Ic name="chev" />
        </button>
      }
    />
  );
}
