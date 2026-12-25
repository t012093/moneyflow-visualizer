/**
 * 制度をさがすの「受付中の補助金」：Jグランツの公開APIから集めたもの。帯に、ことばでさがす欄（GrantSearch）、下に、都道府県と規模の札と、締切の近い順の一覧。
 * 一覧のファイルは起動のあとに届くので、まだ・読めなかった・集めたが受付中のものが無い、を分けて言う（lib/jgrantsFile.ts）
 */
import { useEffect, useId, useMemo } from 'react';
import { PAGE_SIZE, PREFS } from '../content.ts';
import { DATA_FILES, fileStatus } from '../data/load.ts';
import { dataName } from '../lib/about.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { collectedText } from '../lib/dates.ts';
import { grantAmt, grantSub, grantWhen } from '../lib/grantRow.ts';
import { fieldLabel } from '../lib/find.ts';
import { areaName, areaNow, areaPref, filterJGrants, isListedGrant, jgrantPhase, jgrantProcedureCount, nearArea, OWN_AREA } from '../lib/jgrants.ts';
import { jgrantsState, type JGrantsState } from '../lib/jgrantsFile.ts';
import { staffOf } from '../lib/match.ts';
import { isHttps } from '../lib/updates.ts';
import { jgrantKey } from '../lib/watch.ts';
import type { KindId } from '../lib/profile.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText, routeHref, textArg } from '../state/route.ts';
import type { UiState } from '../state/store.ts';
import type { JGrant, JGrantsFile } from '../types.ts';
import { Chip, NewTab, OfficialLink } from './Bits.tsx';
import { CutChip, CutPast } from './CutLine.tsx';
import { LoadFailed } from './FileNote.tsx';
import { Ext } from './Icons.tsx';
import { dueRow, Fold, Ja, jumpTo, P, Row, Rows, Section } from './Kit.tsx';
import { BOOT_WAIT, LongWaitNote } from './LongWait.tsx';
import { LINE_NOTE } from './ProgramLists.tsx';
import { sideRow } from './sideRow.ts';
import { NoResults } from './States.tsx';
import { focusAdded } from './viewFocus.ts';
import { DeadlineButton } from './WatchBits.tsx';

/** Jグランツの案内のページ（出典） */
const JG_SOURCE = { name: 'Jグランツ（補助金の電子申請システム）', url: 'https://www.jgrants-portal.go.jp/' };

export interface Grants {
  state: JGrantsState;
  file: JGrantsFile;
  /** 受付中の補助金ぜんぶ（絞りこむ前） */
  open: readonly JGrant[];
}

/** 受付中の補助金のファイルのようすと、絞りこむ前の一覧 */
export function useGrants(): Grants {
  const { model } = useApp();
  const { today } = useUi();
  // 一覧は、起動のあとに届いたり、読み直したりすると、ここに入る（App.tsx が model を作り直す）
  const file = model.data.jgrants;
  const open = useMemo(() => filterJGrants(file.items, { query: '', area: '' }, today), [file.items, today]);
  return { file, open, state: jgrantsState(file, fileStatus(model.data, 'jgrants'), open.length) };
}

/**
 * アドレスの補助金（#find/補助金）を見せるために、ストアが一覧を深くした分（store の jgrantPatch が、その補助金まで jgLimit をふやす）。
 * その補助金は一覧の上の「この補助金」に出すので、一覧はいつもどおり上から並べる（何百件も並べて、そこまで動かさない）。
 * 「もっと見る」で足した分だけ深くする。絞り込みを変えて浅くなったら（setJgQuery・setJgArea・setJgSize）、ストアの数のまま。
 * ほかの画面へ行って戻っても、同じ「指した」あいだは覚えておく
 */
let deepened: { n: number; at: number } | null = null;
function jgLimitOf(st: UiState): number {
  const r = st.reveal?.kind === 'jg' ? st.reveal : null;
  if (r && deepened?.n !== r.n) deepened = { n: r.n, at: st.jgLimit };
  if (deepened && (!r || r.n !== deepened.n || st.jgLimit < deepened.at)) deepened = null;
  return deepened ? PAGE_SIZE + st.jgLimit - deepened.at : st.jgLimit;
}

/** 帯の中の、ことばでさがす欄。打つたびに一覧が変わる。「さがす」（と Enter）は、見つかった補助金の一覧へ移る */
export function GrantSearch() {
  const { store } = useApp();
  const st = useUi();
  return (
    <form
      className="k-ask"
      role="search"
      aria-label="受付中の補助金をさがす"
      onSubmit={e => {
        e.preventDefault();
        jumpTo('fd-grants');
      }}
    >
      <label className="sr" htmlFor="jgQ">
        キーワードでさがす
      </label>
      <input className="inp" id="jgQ" type="search" placeholder="例：省エネ" autoComplete="off" value={st.jgQuery} onChange={e => store.setJgQuery(e.target.value)} />
      <button className="btn" type="submit">
        さがす
      </button>
    </form>
  );
}

/**
 * 補助金の行。同じ公募の、人が確かめた制度があれば、締切より前の手順の期限を制度の行と同じ文で言い、その制度のくわしい内容へのリンクを添える。
 * anchor が false なら、アドレスで指す id（jg-ID）を付けない（同じ補助金を「この補助金」に出しているとき、一覧の側の行）
 */
function GrantRow({ g, anchor = true }: { g: JGrant; anchor?: boolean }) {
  const { model } = useApp();
  const { today } = useUi();
  const nameId = `${useId()}-n`;
  const prog = grantProgram(g, model);
  return (
    <Row
      {...dueRow(grantWhen(g, today, prog))}
      id={anchor ? `jg-${g.id}` : undefined}
      className="fd-row fd-jg"
      tabIndex={-1}
      nameId={nameId}
      name={g.title}
      sub={grantSub(g, today).map(t => (
        <span key={t} className="fd-part">
          <Ja text={t} />
        </span>
      ))}
      amount={grantAmt(g)}
      noAmount="上限額の記載なし"
      mid={
        prog && (
          <>
            <CutChip p={prog} today={today} />
            <CutPast p={prog} today={today} />
            <a className="lnk fd-same" href={routeHref('find', textArg(prog.id))} aria-describedby={nameId}>
              制度のくわしい内容を見る
            </a>
          </>
        )
      }
      act={
        <>
          {isHttps(g.url) && (
            <a className="btn btn-ghost" href={g.url} target="_blank" rel="noopener">
              公式ページを開く
              <Ext />
              <span className="sr">：{g.title}</span>
              <NewTab />
            </a>
          )}
          {g.end && jgrantPhase(g, today, prog) !== 'closed' && <DeadlineButton dkey={jgrantKey(g.id)} name={nameId} word="ウォッチする" />}
        </>
      }
    />
  );
}

/**
 * ほかの画面・検索から、この補助金を指して来たとき、一覧の上に、それだけを出す。
 * App.tsx が見せたとき（しばらく付ける枠 w-hi。「戻る」「進む」で前の位置へ戻したときは付かない）に、行へフォーカスを移す
 */
function PointedGrant({ g }: { g: JGrant }) {
  useEffect(() => {
    const el = document.getElementById(`jg-${g.id}`);
    if (!el) return;
    const mo = new MutationObserver(() => {
      if (el.classList.contains('w-hi') && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [g.id]);
  return (
    <Section id="fd-here" title="この補助金">
      <Rows>
        <GrantRow g={g} />
      </Rows>
    </Section>
  );
}

/**
 * 都道府県をえらぶ欄と、地域の札。えらぶと「全国と〈県〉」（全国の補助金も、その県で使えるので）になり、「〈県〉だけ」にも絞れる。
 * えらんでいなければ、設定の都道府県の札を出しておく。そのあとに、規模の札（SizeFilter）
 */
function Filters({ area }: { area: string }) {
  const { store } = useApp();
  const { pf } = useUi();
  const pref = areaPref(area) || pf.pref;
  const near = (p: string): string => (p === pf.pref ? OWN_AREA : nearArea(p));
  const pills: [value: string, text: string, on: boolean][] = [
    ['', 'すべての地域', area === ''],
    ...(pref ? [near(pref), pref].map((v): [string, string, boolean] => [v, areaName(areaNow(v, pf.pref)), area === areaNow(v, pf.pref)]) : []),
    ['全国', '全国だけ', area === '全国']
  ];
  return (
    <div className="k-filter fd-area">
      <p className="fd-other">
        <label htmlFor="jgArea">都道府県</label>
        <select className="sel" id="jgArea" value={areaPref(area)} onChange={e => store.setJgArea(e.target.value && near(e.target.value))}>
          <option value="">えらばない</option>
          {PREFS.map(p => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </p>
      <div className="chips" role="group" aria-label="地域" ref={sideRow}>
        {pills.map(([v, text, on]) => (
          <Chip key={v} value={v || 'all'} pressed={on} onClick={() => store.setJgArea(v)}>
            {text}
          </Chip>
        ))}
      </div>
      <SizeFilter />
    </div>
  );
}

/** 「従業員4人で申し込めるもの」（団体は「職員4人で…」） */
const sizeName = (kind: KindId | '', n: number): string => `${kind === 'npo' ? '職員' : '従業員'}${n}人で申し込めるもの`;

/** 規模の札：設定の従業員（職員）の数で絞る。数がまだなら、入れると絞れることを1行で（事業者と団体だけ） */
function SizeFilter() {
  const { store } = useApp();
  const { pf, jgSize } = useUi();
  if (pf.kind !== 'biz' && pf.kind !== 'npo') return null;
  const n = staffOf(pf);
  if (n !== null)
    return (
      <div className="chips">
        <Chip value="size" pressed={jgSize} onClick={() => store.setJgSize(!jgSize)}>
          {sizeName(pf.kind, n)}
        </Chip>
      </div>
    );
  return (
    <p className="fd-size">
      <a className="lnk" href={routeHref('me', 'staff')}>{`${fieldLabel('staff', pf.kind)}を設定に入れる`}</a>
      <Ja text="と、規模の合わないものを外せます。" />
    </p>
  );
}

/** 一覧の終わり：どこから集めたか・いつの内容か・除いたもの */
function GrantEnd({ asOf, procedures }: { asOf: string; procedures: number }) {
  const n = procedures.toLocaleString('ja-JP');
  return (
    <div className="fd-end">
      <P>{`デジタル庁の補助金の申請システム「Jグランツ」から集めた、受付中の補助金です${asOf ? `（${asOf} 時点）` : ''}。申請の前に、Jグランツで最新の条件を確認してください。`}</P>
      {procedures > 0 && (
        <Fold label={`除いたもの：新しく申し込めない窓口 ${n}件`} className="fd-jg-proc">
          <P>{`Jグランツには、このほかに、新しく申し込めない窓口が${n}件載っています。採択されたあとの手続き（交付申請・実績報告など）と、受付の終わった補助金と、練習用の窓口です。受付中の補助金には数えていません。`}</P>
        </Fold>
      )}
    </div>
  );
}

function Found({ file }: { file: JGrantsFile }) {
  const { store } = useApp();
  const st = useUi();
  const { today } = st;
  const area = areaNow(st.jgArea, st.pf.pref);
  // 規模で絞るのは、設定に数があるあいだだけ（数を消したら、札も絞りも無くなる）
  const staff = st.jgSize ? staffOf(st.pf) : null;
  const list = useMemo(() => filterJGrants(file.items, { query: st.jgQuery, area, staff }, today), [file.items, st.jgQuery, area, staff, today]);
  const shown = list.slice(0, jgLimitOf(st));
  // アドレスが指している補助金（#find/補助金。一覧に並ぶもの）
  const argId = st.arg ? argText(st.arg) : '';
  const pointed = argId ? (file.items.find(g => g.id === argId && isListedGrant(g, today)) ?? null) : null;
  const asOf = collectedText(file.generatedAt, today);
  const more = (byKey: boolean): void => {
    const from = shown.length;
    store.moreJGrants();
    requestAnimationFrame(() => {
      const rows = document.querySelectorAll('#fd-grants .k-rows > li');
      focusAdded(rows[from], rows.length - from, byKey);
    });
  };
  return (
    <>
      {pointed && <PointedGrant g={pointed} />}
      <Section id="fd-grants" title={st.jgQuery.trim() || area || staff !== null ? '見つかった補助金' : '受付中の補助金'} n={list.length} live note={LINE_NOTE}>
        <Filters area={area} />
        {shown.length ? (
          <Rows ordered>
            {shown.map(g => (
              <GrantRow key={g.id} g={g} anchor={g !== pointed} />
            ))}
          </Rows>
        ) : (
          <NoResults
            conds={[st.jgQuery.trim(), areaName(area), staff === null ? '' : sizeName(st.pf.kind, staff)]}
            typed={st.jgQuery.trim()}
            what="受付中の補助金"
            className="fd-none"
            onClear={() => {
              // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、ことばの欄へ
              document.getElementById('jgQ')?.focus();
              store.setJgQuery('');
              store.setJgArea('');
              store.setJgSize(false);
            }}
          />
        )}
        {list.length > shown.length && (
          <div className="k-after fd-more">
            <button className="btn btn-ghost" type="button" onClick={e => more(e.detail === 0)}>
              もっと見る
            </button>
            <P>{`${list.length.toLocaleString('ja-JP')}件のうち、${shown.length.toLocaleString('ja-JP')}件を表示しています`}</P>
          </div>
        )}
        <GrantEnd asOf={asOf ?? ''} procedures={jgrantProcedureCount(file.items, today)} />
      </Section>
    </>
  );
}

/** 集めたが、受付中のものが無いとき */
function NoneOpen({ state }: { state: Extract<JGrantsState, { kind: 'empty' | 'none-open' }> }) {
  const { today } = useUi();
  const asOf = collectedText(state.file.generatedAt, today);
  const when = asOf ? `集めた日時は${asOf}です。` : '';
  return (
    <div className="k-strip fd-jg-none">
      <P className="k-text">
        {state.kind === 'empty'
          ? `Jグランツから集めた補助金は、0件でした。${when}`
          : `Jグランツから集めた補助金${state.total.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません。${when}`}
      </P>
      <p>
        <OfficialLink link={JG_SOURCE} />
      </p>
    </div>
  );
}

export function GrantList({ state }: { state: JGrantsState }) {
  const { store } = useApp();
  if (state.kind === 'ok') return <Found file={state.file} />;
  if (state.kind === 'empty' || state.kind === 'none-open') return <NoneOpen state={state} />;
  // まだ届いていない・読めなかった、を同じ箱の中で言いかえる（「もう一度読み込む」を押すと、フォーカスは箱に残る）。
  // 置かれていない（404・ページが返った）ときも同じ。ファイルの名前も応答の番号も出さない
  return (
    <LoadFailed
      what="Jグランツの補助金"
      size="section"
      className="fd-jg-state"
      note="受付中の補助金は、Jグランツで直接さがせます。"
      onRetry={() => store.retryFile('jgrants')}
      waiting={
        state.kind === 'waiting' ? (
          <>
            <p>{`${dataName(DATA_FILES.jgrants)}の一覧を読み込んでいます…`}</p>
            <LongWaitNote text={BOOT_WAIT} />
          </>
        ) : null
      }
    >
      <OfficialLink link={JG_SOURCE} />
    </LoadFailed>
  );
}
