/**
 * 制度をさがすの、制度の2つの一覧：
 *   FitList … あなたに合う制度。設定とくらべた結果を、することで分けて並べる（lib/find.ts の groupPrograms。名前は content.ts の GROUPS）
 *   AllList … すべての制度。立場でえらべる。受付のようすで分けて並べる（lib/find.ts の groupAll）
 */
import type { ReactNode } from 'react';
import { AUD, GROUPS, type AudId } from '../content.ts';
import { ASK_CITY } from '../lib/about.ts';
import { shortName } from '../lib/due.ts';
import { ALL_GROUPS, askFields, groupAll, type AllGroupId, type GroupId, type ProgramGroups } from '../lib/find.ts';
import { pieces } from '../lib/format.ts';
import type { Match, ProgramMatch } from '../lib/match.ts';
import type { ProfileField } from '../lib/profile.ts';
import { useApp, useUi } from '../state/context.ts';
import type { Program } from '../types.ts';
import { Chip } from './Bits.tsx';
import { Either, PagedRows, ProgramRow } from './FindBits.tsx';
import { useKept } from './kept.ts';
import { P, Row, Rows, Section } from './Kit.tsx';
import { sideRow } from './sideRow.ts';
import { useStay } from './stayRow.ts';
import { NoResults } from './States.tsx';

/** 目安であることと、だれが決めるか（設定とくらべた一覧の終わりに、1回だけ） */
const MATCH_NOTE = '公式の条件のうち、設定で分かることだけをくらべた、目安です。対象かどうかは、担当の窓口が決めます。';
const ALL_NOTE = '金額と条件は、公式ページで確かめた日の内容です。申請の前に、公式ページで最新の条件を確かめてください。';
/** 個人と子育て世帯の一覧の終わりに：市区町村だけの制度は、載せていないこと */
const CITY_NOTE = `この一覧に、市区町村が独自に行う手当や助成は入っていません。${ASK_CITY}`;
/** 締切の線の読み方（右はしは lib/due.ts の LINE_DAYS） */
export const LINE_NOTE = <Either long="締切が近い順。下の線は、残りの日数です（右はしで30日）。" short="近い順。線は残りの日数（右はしで30日）。" />;
const OVER_NOTE = '「次の回を待つ」を押すと、次の回が出たときに、ウォッチに出します。';

/** はじめに出す行の数 */
const FIRST: Record<GroupId, number> = { now: 6, cond: 5, when: 5, over: 6, no: 0 };
const FIRST_ALL = 8;

/** 節の説明：締切のある行（線のある行）があれば、線の読み方。無ければ、その組の説明 */
const noteOf = (id: GroupId, list: readonly ProgramMatch[]): ReactNode => (id === 'over' ? OVER_NOTE : id === 'now' && list.some(x => x.p.deadline) ? LINE_NOTE : id === 'now' ? '' : GROUPS[id].d);

interface ListProps {
  today: string;
  /** 設定の、その項目を開く */
  onSetting: (f: ProfileField) => void;
}

export function FitList({ groups, matches, today, onSetting }: ListProps & { groups: ProgramGroups; matches: readonly ProgramMatch[] }) {
  const fits = (['now', 'cond', 'when', 'over'] as const).filter(k => groups[k].length);
  const last = fits.at(-1);
  const { pf } = useUi();
  const end = (
    <>
      <P className="fd-end">{MATCH_NOTE}</P>
      {pf.kind === 'person' && <P className="fd-end">{CITY_NOTE}</P>}
    </>
  );
  return (
    <>
      {fits.map(k => (
        <Section key={k} id={`fd-${k}`} title={GROUPS[k].n} n={groups[k].length} note={noteOf(k, groups[k])}>
          <PagedRows id={k} list={groups[k]} limit={FIRST[k]} keyOf={x => x.p.id} row={x => <ProgramRow key={x.p.id} p={x.p} m={x.m} today={today} onSetting={onSetting} />} />
          {k === last && end}
        </Section>
      ))}
      {groups.no.length > 0 && <NotForYou list={groups.no} today={today} onSetting={onSetting} end={last ? null : end} />}
      <Asks matches={matches} onSetting={onSetting} />
    </>
  );
}

/** 対象外の見込み：数だけを言って、たたんでおく。開くと、ほかの制度と同じ行に、対象外と見た理由を添えて */
function NotForYou({ list, today, onSetting, end }: ListProps & { list: readonly ProgramMatch[]; end: ReactNode }) {
  const [open, setOpen] = useKept('no');
  return (
    <Section id="fd-no" title={GROUPS.no.n} n={list.length}>
      <div className="k-two">
        <P className="k-text">{GROUPS.no.d}</P>
        <div className="k-two-b">
          <button className="btn btn-ghost" type="button" aria-expanded={open} aria-controls="fd-no-list" onClick={() => setOpen(!open)}>
            {open ? 'とじる' : `${list.length}件を見る`}
            <span className="sr">：{GROUPS.no.n}</span>
          </button>
        </div>
      </div>
      <div className="fd-no-list" id="fd-no-list" hidden={!open}>
        {open && (
          <Rows>
            {list.map(x => (
              <ProgramRow key={x.p.id} p={x.p} m={x.m} today={today} why={x.m.why[0]} onSetting={onSetting} />
            ))}
          </Rows>
        )}
      </div>
      {end}
    </Section>
  );
}

/** 関係する制度の名前：2つまでと、残りの数 */
const someOf = (names: readonly string[]): string => names.slice(0, 2).join('、') + (names.length > 2 ? `、ほか${names.length - 2}件` : '');

/** 設定を足すと、分かること：まだ答えていない項目のうち、答えると合うかどうかがはっきりするもの */
function Asks({ matches, onSetting }: { matches: readonly ProgramMatch[]; onSetting: (f: ProfileField) => void }) {
  const { model } = useApp();
  const { pf } = useUi();
  const asks = askFields(matches, pf.kind);
  if (!asks.length) return null;
  const short = (name: string): string => {
    const p = model.programs.find(x => x.name === name);
    return p ? shortName(p) : name;
  };
  return (
    <Section id="fd-asks" title="設定を足すと、分かること" note="答えると、合うかどうかが、もっとはっきりします。">
      <Rows>
        {asks.map(a => (
          <Row
            key={a.field}
            name={a.label}
            nameId={`fd-ask-${a.field}`}
            sub={`${pieces(a.programs.length)}の制度に関係します（${someOf(a.programs.map(short))}）。`}
            wide
            act={
              <button className="btn btn-ghost" type="button" onClick={() => onSetting(a.field)}>
                設定で答える
                <span className="sr">：{a.label}</span>
              </button>
            }
          />
        ))}
      </Rows>
    </Section>
  );
}

const AUD_IDS = Object.keys(AUD) as AudId[];

const ALL_NOTES: Record<AllGroupId, ReactNode> = {
  dated: LINE_NOTE,
  always: '決まった締切日が無い制度と、これから受付が始まる制度です。生まれた日などから数える期限や、学校・団体ごとの締切がある制度もあります。',
  held: '先に済ませる手順の期限を過ぎました。その手順を済ませた人だけが申請できます。',
  over: OVER_NOTE
};

/** すべての制度を、立場でえらぶ札（電話の幅では、横に送る1列） */
export function AudPick() {
  const { store } = useApp();
  const st = useUi();
  return (
    <div className="k-g fd-pick">
      <p className="fd-pick-l" aria-hidden="true">
        だれのための制度か
      </p>
      <div className="chips fd-aud" role="group" aria-label="だれのための制度か" ref={sideRow}>
        {AUD_IDS.map(k => (
          <Chip key={k} value={k} pressed={st.aud === k} onClick={() => store.setAud(k)}>
            {AUD[k]}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function AllList({ byId, today, onSetting }: ListProps & { byId: ReadonlyMap<string, Match> }) {
  const { store, model } = useApp();
  const st = useUi();
  const groups = groupAll(model.programs, st.aud, today, useStay());
  const shown = ALL_GROUPS.filter(g => groups[g.id].length);
  const must = st.reveal?.kind === 'prog' ? st.reveal.id : undefined;
  const row = (p: Program): ReactNode => <ProgramRow key={p.id} p={p} m={byId.get(p.id) ?? null} today={today} onSetting={onSetting} />;
  if (!shown.length) {
    return (
      <div className="k-strip">
        <NoResults
          conds={[st.aud !== 'all' ? AUD[st.aud] : '']}
          what="制度"
          onClear={() => {
            // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、立場の「すべて」へ
            document.querySelector<HTMLElement>('.fd-aud button')?.focus();
            store.setAud('all');
          }}
        />
      </div>
    );
  }
  return (
    <>
      {shown.map((g, i) => (
        <Section key={g.id} id={`fd-all-${g.id}`} title={g.name} n={groups[g.id].length} note={ALL_NOTES[g.id]}>
          <PagedRows id={`${g.id}:${st.aud}`} list={groups[g.id]} limit={FIRST_ALL} keyOf={p => p.id} row={row} {...(must ? { must } : {})} />
          {i === shown.length - 1 && (
            <>
              <P className="fd-end">{byId.size ? MATCH_NOTE : ALL_NOTE}</P>
              {(st.aud === 'person' || st.aud === 'family') && <P className="fd-end">{CITY_NOTE}</P>}
            </>
          )}
        </Section>
      ))}
    </>
  );
}
