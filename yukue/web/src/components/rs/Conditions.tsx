/** 事業の一覧の条件：府省・主要経費の選択、並べ方の札、えらんでいる条件（押すと外れる）。データを待つあいだも、読めないときも、場所は変えない */
import { useId, type ReactNode } from 'react';
import { SORTS, rankCategories, rankMinistries, type ProjectsQuery } from '../../lib/projects.ts';
import type { RsIndexFile } from '../../types.ts';
import { Seg } from '../Bits.tsx';
import { Ic } from '../Icons.tsx';
import { TERMS, Term } from '../RsBits.tsx';

interface ConditionsProps {
  index: RsIndexFile | null;
  /** 読めなかった（待っているのではない） */
  failed: boolean;
  names: Map<string, string>;
  query: ProjectsQuery;
  set: (patch: Partial<ProjectsQuery>) => void;
  /** 一覧へ移る（全体の姿の下に一覧があるときだけ）。読めるまでは押せない形で場所をとっておき、読めたときに下の中身を動かさない */
  onList: (() => void) | null;
}

export function Conditions({ index, failed, names, query, set, onList }: ConditionsProps) {
  const id = useId();
  const ministries = index ? rankMinistries(index.ministries).map(({ m }) => ({ value: m.id, label: names.get(m.id) ?? m.name })) : [];
  const cats = index ? rankCategories(index.categories).map(c => ({ value: c.name, label: c.name })) : [];
  /** アドレスにあって、選択肢に無い値も、そのまま見せる（待っているあいだは、まだ分からない） */
  const unknown = (value: string, what: string): string => (index ? `${value}（いまのデータにない${what}）` : failed ? value : '読み込んでいます…');
  return (
    <div className="k-g pj-ctrl" role="group" aria-label="条件と並べ方">
      <div className="pj-ctrl-b">
        <div className="pj-sels">
          <Pick label="府省" all="すべての府省" value={query.m} options={ministries} unknown={unknown(query.m, '府省')} disabled={!index} onChange={m => set({ m })} />
          {/* 主要経費は公式のことば。名前を押すと短い説明が出る（ボタンを label の中に置けないので、欄の名前は aria-label で付ける）。説明は、読み上げでは欄の説明として読む */}
          <Pick label={<Term term="mainCost" />} name={TERMS.mainCost.word} describedBy={`${id}-c`} all="すべての区分" value={query.c} options={cats} unknown={unknown(query.c, '区分')} disabled={!index} onChange={c => set({ c })} />
          <span id={`${id}-c`} hidden>
            {TERMS.mainCost.text}
          </span>
        </div>
        <div className="pj-sort">
          <span className="pj-f-l" id={`${id}-s`}>
            並べ方
          </span>
          <Seg value={query.sort} options={SORTS} onChange={sort => set({ sort })} labelledBy={`${id}-s`} wrap />
          {onList && (
            <button className="lnk pj-tolist" type="button" disabled={!index} onClick={onList}>
              一覧へ
            </button>
          )}
        </div>
        {index && (query.m || query.c) && (
          <div className="chips pj-conds" role="group" aria-label="えらんでいる条件">
            {query.m && <Off label={names.get(query.m) ?? query.m} kind="府省" onClick={() => set({ m: '' })} />}
            {query.c && <Off label={query.c} kind="主要経費" onClick={() => set({ c: '' })} />}
          </div>
        )}
      </div>
    </div>
  );
}

interface PickProps {
  label: ReactNode;
  /** 欄の名前（label が文字でないとき） */
  name?: string;
  describedBy?: string;
  all: string;
  value: string;
  options: readonly { value: string; label: string }[];
  /** value が選択肢に無いときの言い方 */
  unknown: string;
  disabled: boolean;
  onChange: (value: string) => void;
}

function Pick({ label, name, describedBy, all, value, options, unknown, disabled, onChange }: PickProps) {
  const id = useId();
  return (
    <div className="pj-field">
      {name ? (
        <span className="pj-f-l">{label}</span>
      ) : (
        <label className="pj-f-l" htmlFor={id}>
          {label}
        </label>
      )}
      <select className="sel" id={id} aria-label={name} aria-describedby={describedBy} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(o => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {value && !options.some(o => o.value === value) && <option value={value}>{unknown}</option>}
      </select>
    </div>
  );
}

function Off({ label, kind, onClick }: { label: string; kind: string; onClick: () => void }) {
  return (
    <button className="chip" type="button" onClick={onClick} aria-label={`${kind}「${label}」の条件を外す`}>
      {label}
      <Ic name="x" />
    </button>
  );
}
