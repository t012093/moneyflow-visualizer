/**
 * 動きの一覧の帯。答え（何件あるか）、えらんでいる条件の札（押すと外す）、数に入れていない発表の件数、「法律」に入っていない税の法律のありか、集めた日時。左に種類の切りかえ、右に絞り込みを開くボタンと、ふだんの「政策の動き」のページへ戻るリンク。
 * 種類の数は、その種類をえらんだら何件出るか（ほかの条件はそのまま）
 */
import { MOVES_LIST, TYPES, TYPE_IDS } from '../../content.ts';
import { routineLeft, taxLaws, typeCounts } from '../../lib/updates.ts';
import { collectedText } from '../../lib/dates.ts';
import { useStacked } from '../../lib/hooks.ts';
import { staleOf } from '../../lib/stale.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { Ic } from '../Icons.tsx';
import { KeepDates } from '../KeepDates.tsx';
import { Band, Ja, Local, P } from '../Kit.tsx';
import { StaleLine } from '../StaleLine.tsx';
import type { UpdateCond } from './conds.ts';

/** 集めた日時と、その古さ、集めている所。ことばのまとまりの途中では折らない。日時が読めなければ、集めている所だけ */
function Collected({ today }: { today: string }) {
  const { model } = useApp();
  const at = collectedText(model.data.updates.generatedAt, today);
  return (
    <p className="eyebrow">
      {at && (
        <span className="up-at">
          <span className="up-nw">集めた日時</span> <KeepDates text={at} />{' '}
        </span>
      )}
      <span>
        <span className="up-nw">各府省・</span>
        <span className="up-nw">国会・</span>
        <span className="up-nw">補助金の</span>
        {/* 電話の幅では、1行に収める（「補助金の「Jグランツ」から」） */}
        <span className="up-nw k-long">申請システム</span>
        <span className="up-nw">「Jグランツ」から</span>
      </span>
    </p>
  );
}

interface Props {
  /** 一覧の件数 */
  n: number;
  /** えらんでいる条件 */
  conds: readonly UpdateCond[];
  /** 絞り込みの欄を開いているか */
  open: boolean;
  onOpen: () => void;
}

export function ListBand({ n, conds, open, onOpen }: Props) {
  const { store, model } = useApp();
  const st = useUi();
  const stacked = useStacked();
  const counts = typeCounts(model.updates, { type: 'all', theme: st.upTheme, query: st.upQuery, showAll: st.upAll });
  /** 出していない、定例の発表（人事・入札・会見など。帯の件数にも、種類の数にも入れていない） */
  const left = routineLeft(model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll });
  /** 種類「法律」の一覧に入っていない、税の法律と法案（種類は「税」） */
  const taxed = st.upType === 'law' ? taxLaws(model.updates, { type: 'tax', theme: st.upTheme, query: st.upQuery, showAll: st.upAll }) : 0;
  const kinds = [{ k: 'all' as const, label: 'すべて' }, ...TYPE_IDS.map(k => ({ k, label: TYPES[k].n }))];
  /** 一覧を減らす条件があるか（「定例の発表も」は、増やす条件） */
  const narrowed = conds.some(c => c.key !== 'all');
  // 札（と、「税」へのボタン）は消えるので、フォーカスは絞り込みのボタンへ
  const change = (go: () => void): void => {
    document.getElementById('upF')?.focus({ preventScroll: true });
    go();
  };
  return (
    <Band
      className="up-band"
      title={MOVES_LIST}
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
                <button key={c.key} className="chip" type="button" aria-label={c.label} onClick={() => change(c.clear)}>
                  {c.text}
                  <Ic name="x" />
                </button>
              ))}
            </div>
          )}
          {left > 0 && <P className="k-sup up-left">{`定例の発表（人事・入札・会見など）${left.toLocaleString('ja-JP')}件は、数に入れていません。`}</P>}
          {taxed > 0 && (
            <P className="k-sup up-tax">
              {`税の法律と法案${taxed.toLocaleString('ja-JP')}件は、`}
              {/* 電話の幅では、1行に収める（「税の法律と法案5件は、「税」を見る」） */}
              <span className="k-long">
                <Ja text="種類の「税」に入れています。" />
              </span>
              <button className="lnk" type="button" onClick={() => change(() => store.setUpType('tax'))}>
                「税」を見る
              </button>
            </P>
          )}
          {/* 古くなったら、いつまでの情報かの1行に替える（同じ日付を2回言わない）。電話の幅では短く（1件めの題を、最初の画面に） */}
          {staleOf(model.data.updates.generatedAt, st.today) ? <StaleLine short={stacked} /> : <Collected today={st.today} />}
        </>
      }
      action={
        <>
          <button className="btn" id="upF" type="button" aria-expanded={open} aria-controls={open ? 'upFP' : undefined} onClick={onOpen}>
            絞り込む
            <Ic name="chev" />
          </button>
          <a className="lnk" href={routeHref('updates')}>
            {/* 電話の幅では、「政策の動きへ」（絞り込みのボタンと、1行にならべる） */}
            政策の動き<span className="k-long">のページ</span>へ
          </a>
        </>
      }
    />
  );
}
