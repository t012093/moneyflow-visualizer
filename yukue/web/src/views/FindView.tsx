/**
 * 制度をさがす：設定に合う制度（制度のデータの条件で判定）、すべての制度、Jグランツで受付中の補助金。
 * 前の2つは人が整えた制度（programs/curated.json）、3つめは Jグランツの公開APIから集めたもの。
 * 合う制度は、段階 → 締切の近い順（受付が終わったもの・締切を過ぎたものは、その段階の後ろ） → データの順に並べる（lib/find.ts）。
 */
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chip, Seg } from '../components/Bits.tsx';
import { FileNote, fileUnsure, LoadFailed } from '../components/FileNote.tsx';
import { AskLinks, CheckLegend, CutChip, CutPast, Fold, LevelFilter, OfficialLink, PresetButtons, ProgramCard } from '../components/FindBits.tsx';
import { Ic } from '../components/Icons.tsx';
import { KeepDates } from '../components/KeepDates.tsx';
import { NoResults, NotHereLine } from '../components/States.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { DeadlineButton } from '../components/WatchBits.tsx';
import { AUD, LV, PAGE_SIZE, type AudId } from '../content.ts';
import { dataName } from '../lib/about.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { collectedText, farDeadline } from '../lib/dates.ts';
import { askFields, levelCounts, orderMatches, programsFor } from '../lib/find.ts';
import { fmtYen } from '../lib/format.ts';
import { useMediaQuery } from '../lib/hooks.ts';
import { areaLabel, filterJGrants, grantUntil, isListedGrant, jgrantAreas, jgrantProcedureCount, jgrantStatus, toldText } from '../lib/jgrants.ts';
import { matchPrograms, type ProgramMatch } from '../lib/match.ts';
import { profileSummary } from '../lib/profile.ts';
import { jgrantsState } from '../lib/jgrantsFile.ts';
import { jgrantKey } from '../lib/watch.ts';
import { BOOT_WAIT, LongWaitNote } from '../components/LongWait.tsx';
import { DATA_FILES, fileStatus } from '../data/load.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText, routeHref, textArg } from '../state/route.ts';
import { findModeOf, type FindMode, type UiState } from '../state/store.ts';
import { findTarget } from '../state/target.ts';
import type { JGrant, Program } from '../types.ts';
import '../styles/find.css';
import '../styles/updates.css';

const AUD_IDS = Object.keys(AUD) as AudId[];
/** 設定の要約（lib/profile.ts の profileSummary）の、項目のあいだの区切り */
const PF_SEP = ' ・ ';

/** 一覧の上に1回だけ出す、めやすであることの1行 */
const MATCH_NOTE = 'くらべた結果は、公式の条件を設定で分かる範囲に簡単にした、めやすです。対象かどうかは、担当の窓口が決めます。';
const ALL_NOTE = '金額と条件は、公式ページで確かめた日の内容です。申請の前に、公式ページで最新の条件を確かめてください。';

/** たたむのは、狭い画面（760px 未満。find.css の、指で押す画面の形と同じ境目）だけ */
const WIDE = '(min-width:760px)';

/**
 * 1行にたたむ案内の、開いているか。狭い画面でははじめはたたみ、広い画面でははじめから開いておく（押せば閉じる。
 * 押したあとは、その形のまま）。設定の案内（Invite）と、狭い画面の、めやすの1行と印の見かた（MatchNote）
 */
function useFold(): [boolean, () => void] {
  const wide = useMediaQuery(WIDE);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? wide;
  return [open, () => setChosen(!open)];
}

/**
 * 設定があるときの、めやすであることの1行と、理由の印の見かた。狭い画面では、最初の画面に制度のカードが見えるように、
 * 何を開くかを言う1行にたたむ（設定の案内と同じ形。押すと開く）。広い画面では、たたまずにそのまま出す
 * （開け閉めのボタンを置くと、同じ印の付いた、めやすの1行とまぎれるので）
 */
function MatchNote() {
  const wide = useMediaQuery(WIDE);
  const [open, toggle] = useFold();
  const id = useId();
  const note = (
    <>
      <p className="fd-note">
        <Ic name="law" />
        <span>{MATCH_NOTE}</span>
      </p>
      <CheckLegend />
    </>
  );
  if (wide)
    return (
      <div className="fd-notef">
        <div className="fd-notef-b">{note}</div>
      </div>
    );
  return (
    <div className="fd-notef">
      <button className="fd-notef-t" type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <Ic name="law" />
        <span>判定のめやすと、印の見かた</span>
        <Ic name="chev" />
      </button>
      <div className="fd-notef-b" id={id} hidden={!open}>
        {note}
      </div>
    </div>
  );
}

/**
 * 横に送る行（表示の切りかえ・立場の札）の、押してある札が、行の端で切れていたら、行の中だけを送って見せる
 * （アドレスや読み込み直しで、その札を押した状態で来たとき。ページは動かさない。なめらかに動かさない）
 */
function keepPressedInRow(row: HTMLElement): void {
  const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!on || row.scrollWidth <= row.clientWidth) return;
  const r = row.getBoundingClientRect();
  const b = on.getBoundingClientRect();
  const by = b.left < r.left ? b.left - r.left : b.right > r.right ? b.right - r.right : 0;
  if (by) row.scrollTo({ left: row.scrollLeft + by, behavior: 'instant' });
}

function Cards({ list, today }: { list: readonly ProgramMatch[]; today: string }) {
  return (
    <div className="progs">
      {list.map(x => (
        <ProgramCard key={x.p.id} p={x.p} m={x.m} today={today} />
      ))}
    </div>
  );
}

/**
 * アドレスの補助金（#find/補助金）を見せるために、ストアが一覧を深くした分（store の jgrantPatch が、その補助金まで jgLimit をふやす）。
 * その補助金は一覧の上の「この補助金」に出すので、一覧はいつもどおり上から並べる（何百枚も並べて、そこまで動かさない）。
 * 「もっと見る」で足した分だけ深くする。絞り込みを変えて浅くなったら（setJgQuery・setJgArea）、ストアの数のまま。
 * ほかの画面へ行って戻っても、同じ「指した」あいだは覚えておく
 */
let deepened: { n: number; at: number } | null = null;
function jgLimitOf(st: UiState): number {
  const r = st.reveal?.kind === 'jg' ? st.reveal : null;
  if (r && deepened?.n !== r.n) deepened = { n: r.n, at: st.jgLimit };
  if (deepened && (!r || r.n !== deepened.n || st.jgLimit < deepened.at)) deepened = null;
  return deepened ? PAGE_SIZE + st.jgLimit - deepened.at : st.jgLimit;
}

/** Jグランツの案内のページ（出典） */
const JG_SOURCE = { name: 'Jグランツ（補助金の電子申請システム）', url: 'https://www.jgrants-portal.go.jp/' };

/** あなたに合う制度：段階ごとの数（絞りこみ）、答えると分かること、カード。対象外の見込みは、たたむ */
function MatchList({ matches, today }: { matches: readonly ProgramMatch[]; today: string }) {
  const { store } = useApp();
  const st = useUi();
  // 段階の絞りこみは、ストアに置く（state.findLevel）。ほかの画面へ行って戻っても（戻るボタンでも）、このタブを開いているあいだは覚えておき、
  // チャットの答えのボタンで開いたときは、すべてにもどす（store の showPrograms）
  const lv = st.findLevel;
  const ordered = useMemo(() => orderMatches(matches, today), [matches, today]);
  const counts = useMemo(() => levelCounts(matches), [matches]);
  const asks = useMemo(() => askFields(matches, st.pf.kind), [matches, st.pf.kind]);
  // 絞った段階が、設定を変えて 0 件になったら、すべてにもどす
  const level = lv && counts[lv] ? lv : '';
  const shown = level ? ordered.filter(x => x.m.lv === level) : ordered.filter(x => x.m.lv !== 'no');
  const no = level ? [] : ordered.filter(x => x.m.lv === 'no');

  return (
    <>
      <LevelFilter counts={counts} value={level} onChange={store.setFindLevel} />
      <p className="sr" role="status">
        {level ? `${LV[level].n}の制度、${shown.length}件` : `合いそうな制度 ${shown.length}件、対象外の見込み ${no.length}件`}
      </p>
      <AskLinks asks={asks} />
      <MatchNote />
      {shown.length ? (
        <Cards list={shown} today={today} />
      ) : (
        <div className="fd-empty">
          <p>いまの設定で合いそうな制度は、この一覧にはありません。</p>
          <a className="btn btn-ghost" href="#me">
            設定を見直す
          </a>
        </div>
      )}
      {no.length > 0 && (
        <details className="more">
          <summary>{`対象外の見込みの制度（${no.length}件）`}</summary>
          <Cards list={no} today={today} />
        </details>
      )}
    </>
  );
}

/**
 * Jグランツの補助金のカード。prog は同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram。無ければ null）。
 * あれば、受付の状態は制度のカードと同じ決まりとことば（締切より前の手順の期限：まだならその札、過ぎたら「依頼済みの人だけ」と
 * 締め切られたことの文。lib/jgrants.ts の jgrantStatus と、制度のカードの CutChip・CutPast）で言い、その制度のカードへのリンクを添える。
 * anchor が false なら、アドレスで指す id（jg-ID）を付けない（同じ補助金を「この補助金」に出しているとき、一覧の側のカード）。
 * here は「この補助金」のカード：印を付け、App.tsx が見せたとき（しばらく付ける枠 w-hi。「戻る」「進む」で前の位置へ戻したときは
 * 付かない）に、このカードへフォーカスを移す（スクロールは動かさない）
 */
function JGrantCard({ g, today, prog, anchor = true, here = false }: { g: JGrant; today: string; prog: Program | null; anchor?: boolean; here?: boolean }) {
  // 遠い仮の締切（lib/dates.ts の farDeadline）は、締切の定めがないものとして扱う：「締切」の欄は「定めなし」と記載の日付
  // （あと何日かは数えない。lib/jgrants.ts の grantUntil）、締切のウォッチも置かない
  const far = farDeadline(g.end, today);
  const status = jgrantStatus(g, today, prog);
  const amount = fmtYen(g.maxAmount);
  const until = grantUntil(g.end, today);
  // 締切を、公式の説明に書いてある日にした補助金は、もとの文と、Jグランツに載っている日（開いたJグランツのページと、日付がちがって見えるので）
  const told = toldText(g, today);
  const area = areaLabel(g.area);
  // 読み上げで、どの補助金のカード・ボタン・リンクかが分かるように、補助金の名前を添える（制度のカードと同じ）
  const uid = useId();
  const nameId = `${uid}-n`;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!here || !el) return;
    const mo = new MutationObserver(() => {
      if (el.classList.contains('w-hi') && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
    mo.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [here]);
  const cls = ['panel', 'prog', 'fd-jg', status.cls === 'held' ? 'held' : '', here ? 'here' : ''].filter(Boolean).join(' ');
  return (
    <article className={cls} id={anchor ? `jg-${g.id}` : undefined} ref={ref} tabIndex={-1} aria-labelledby={nameId}>
      <div className="prog-top">
        <span className="prog-kind wrap">補助金{area ? ` ・ ${area}` : ''}</span>
        <span className={`st ${status.cls}`}>{status.text}</span>
      </div>
      {prog && (
        <div className="fd-jg-prog">
          <CutChip p={prog} today={today} />
          <CutPast p={prog} today={today} />
          <a className="lnk" href={routeHref('find', textArg(prog.id))} aria-describedby={nameId}>
            制度のくわしい内容を見る
          </a>
        </div>
      )}
      <h2 className="prog-name" id={nameId}>
        {g.title}
      </h2>
      <p className="prog-amt">
        {amount ? `上限 ${amount}` : '上限額の記載なし'}
        <small>補助率や対象の経費は、Jグランツで確認</small>
      </p>
      <dl className="prog-dl">
        <div>
          <dt>地域</dt>
          <dd>{areaLabel(g.area, 8) || '記載なし'}</dd>
        </div>
        <div>
          <dt>締切</dt>
          <dd>
            {until ? <KeepDates text={until} /> : '記載なし'}
            {told && (
              <Fold label="公式の説明にある締切">
                <p>
                  <KeepDates text={told} />
                </p>
              </Fold>
            )}
          </dd>
        </div>
        {g.employees && (
          <div>
            <dt>規模</dt>
            <dd>{g.employees}</dd>
          </div>
        )}
      </dl>
      <div className="prog-act">
        {g.end && g.end >= today && !far && <DeadlineButton dkey={jgrantKey(g.id)} name={nameId} />}
        <OfficialLink link={{ name: 'Jグランツ', url: g.url }} name={nameId} />
      </div>
    </article>
  );
}

function JGrantList() {
  const { store, model } = useApp();
  const st = useUi();
  const today = st.today;
  // 一覧は、起動のあとに届いたり、読み直したりすると、ここに入る（App.tsx が model を作り直す）
  const file = model.data.jgrants;
  const areas = useMemo(() => jgrantAreas(file.items), [file.items]);
  // 同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram）。カードの札と文を、制度のカードと同じにする。
  // 並べて数えるものは、ホーム・さがす・このサイトについて・AIのサーバーと同じ（lib/jgrants.ts の isListedGrant。手順の期限を過ぎたものも、
  // Jグランツでは受付中なので並べて数え、札が「依頼済みの人だけ」と言う）
  const progOf = useMemo(() => (g: JGrant): Program | null => grantProgram(g, model), [model]);
  const open = useMemo(() => filterJGrants(file.items, { query: '', area: '' }, today), [file.items, today]);
  const list = useMemo(() => filterJGrants(file.items, { query: st.jgQuery, area: st.jgArea }, today), [file.items, st.jgQuery, st.jgArea, today]);
  const shown = list.slice(0, jgLimitOf(st));
  // アドレスが指している補助金（#find/補助金。一覧に並ぶもの）。一覧の上の「この補助金」に、それだけを出す
  const argId = st.arg ? argText(st.arg) : '';
  const pointed = argId ? (file.items.find(g => g.id === argId && isListedGrant(g, today)) ?? null) : null;
  // Jグランツに受付中の日付で載っている、新しい申請を受け付けていない窓口（締切を過ぎていないもの）。一覧には並べず、除いたことを数で言う
  const procedures = useMemo(() => jgrantProcedureCount(file.items, today), [file.items, today]);
  // 集めた日時と、その古さ（どの画面でも同じ形：lib/dates.ts の collectedText）
  const asOf = collectedText(file.generatedAt, today);
  const state = jgrantsState(file, fileStatus(model.data, 'jgrants'), open.length);

  if (state.kind === 'missing' || state.kind === 'waiting') {
    // まだ届いていない・読めなかった、を同じ箱の中で言いかえる（「もう一度読み込む」を押すと、フォーカスは箱に残る）。
    // 読めなかったときは、どの画面とも同じ形（components/FileNote.tsx の LoadFailed）。置かれていない（404・ページが返った）ときも同じ。
    // 画面には、ファイルの名前も応答の番号も出さない（「このサイトについて」と同じ、ふつうの名前：lib/about.ts の dataName）
    const name = dataName(DATA_FILES.jgrants);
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
              <p>{`${name}の一覧を読み込んでいます…`}</p>
              <LongWaitNote text={BOOT_WAIT} />
            </>
          ) : null
        }
      >
        <OfficialLink link={JG_SOURCE} />
      </LoadFailed>
    );
  }
  if (state.kind !== 'ok') {
    return (
      <div className="fd-jg-none">
        <p className="empty">
          {state.kind === 'empty'
            ? `Jグランツから集めた補助金は、0件でした。${asOf ? `集めた日時は${asOf}です。` : ''}`
            : `Jグランツから集めた補助金${state.total.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません。${asOf ? `集めた日時は${asOf}です。` : ''}`}
        </p>
        <OfficialLink link={JG_SOURCE} />
      </div>
    );
  }
  return (
    <>
      {pointed && (
        // ほかの画面・検索から、この補助金を指して来たとき（ウォッチの「この案件」と同じ形）。一覧は、この下に、いつもどおり上から
        <section className="w-sec fd-jg-here" aria-labelledby="fd-jg-here-h">
          <h2 className="sec-h w-h" id="fd-jg-here-h">
            <Ic name="eye" />
            この補助金
          </h2>
          <div className="progs">
            <JGrantCard g={pointed} today={today} prog={progOf(pointed)} here />
          </div>
        </section>
      )}
      <div className="ctrl">
        <div className="kw">
          <label className="sr" htmlFor="jgQ">
            キーワードでさがす
          </label>
          <input
            className="inp"
            id="jgQ"
            type="search"
            placeholder="キーワードでさがす（補助金の名前・地域）"
            autoComplete="off"
            value={st.jgQuery}
            onChange={e => store.setJgQuery(e.target.value)}
          />
        </div>
        <div className="ctrl-g">
          <label className="ctrl-l" htmlFor="jgArea">
            地域
          </label>
          <select className="sel" id="jgArea" value={st.jgArea} onChange={e => store.setJgArea(e.target.value)}>
            <option value="">すべての地域</option>
            {areas.map(a => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <span className="ctrl-l" role="status">
          {list.length.toLocaleString('ja-JP')}件
        </span>
      </div>
      <p className="cap find-note">
        {`デジタル庁の補助金の申請システム「Jグランツ」から集めた、受付中の補助金です${asOf ? `（${asOf} 時点）` : ''}。申請の前に、Jグランツで最新の条件を確認してください。`}
      </p>
      {procedures > 0 && (
        // AIのサーバーの答え（server/src/tools.ts）と同じことば。数を先に、文はたたむ
        <details className="more fd-jg-proc">
          <summary>{`除いたもの：新しい申請を受け付けていない窓口 ${procedures.toLocaleString('ja-JP')}件`}</summary>
          <p className="cap">{`Jグランツには、このほかに、新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）が${procedures.toLocaleString('ja-JP')}件載っています。受付中の補助金ではないので、除いています。`}</p>
        </details>
      )}
      {shown.length ? (
        <div className="progs">
          {shown.map(g => (
            <JGrantCard key={g.id} g={g} today={today} prog={progOf(g)} anchor={g !== pointed} />
          ))}
        </div>
      ) : (
        <NoResults
          conds={[st.jgQuery.trim(), st.jgArea]}
          typed={st.jgQuery.trim()}
          what="受付中の補助金"
          onClear={() => {
            // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、ことばの欄へ
            document.getElementById('jgQ')?.focus();
            store.setJgQuery('');
            store.setJgArea('');
          }}
        />
      )}
      {list.length > shown.length && (
        <div className="feed-more more">
          <button className="btn btn-ghost" type="button" onClick={store.moreJGrants}>
            もっと見る
          </button>
          <span className="cap">
            {list.length.toLocaleString('ja-JP')}件のうち、{shown.length.toLocaleString('ja-JP')}件を表示しています
          </span>
        </div>
      )}
    </>
  );
}

/**
 * 設定がまだの人への案内。狭い画面では、最初の画面に制度のカードが見えるように、1行にたたむ（押すと開く：説明と、設定を入れる・例でためす）。
 * 広い画面では、はじめから開いておく（useFold）。
 * 例でためすを押すと、この案内は消えて設定の行になるので、フォーカスはその行の「変更する」へ移す（ページの本体に落とさない）
 */
function Invite() {
  const [open, toggle] = useFold();
  const id = useId();
  const used = (): void => {
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#v-find .pf-bar .lnk')?.focus());
  };
  return (
    <div className="pf-invite fd-invite">
      <button className="fd-invite-t" type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
        <Ic name="user" />
        <b>設定を入れると、合う制度が分かります</b>
        <Ic name="chev" />
      </button>
      <div className="fd-invite-b" id={id} hidden={!open}>
        <p>入力は任意で、このブラウザーの中にだけ保存します。</p>
        <div className="pf-act">
          <a className="btn btn-solid" href="#me">
            自分の設定を入れる
          </a>
          <PresetButtons onUse={used} />
        </div>
      </div>
    </div>
  );
}

export function FindView() {
  const { store, model } = useApp();
  const st = useUi();
  const pf = st.pf;
  const has = !!pf.kind;
  const mode = findModeOf(st);
  const today = st.today;
  const matches = useMemo(() => matchPrograms(model.programs, pf), [model.programs, pf]);
  const byId = useMemo(() => new Map(matches.map(x => [x.p.id, x.m])), [matches]);

  // アドレスが1件を指している（#find/…）のに、制度にも、読めた補助金にも無いとき。受付中の補助金の一覧が、まだ届いていない・
  // 読めなかったなら、そう上に出す（「すべての制度」だけを黙って出さない。読めなかったら、その一覧だけを読み直せる）。
  // 届いたときに、読む人がもう何かしていて、その補助金を開かなかったら（store の pendingArg）、同じ所に、その補助金を開くボタンを出す。
  // 同じ描画で入れかわるので、届いたときに読んでいる所は動かない（App.tsx の holdPlace）
  const argId = st.arg ? argText(st.arg) : '';
  const isProgram = !!argId && model.programs.some(p => p.id === argId);
  const argGrant = argId && !isProgram ? model.data.jgrants.items.find(g => g.id === argId) : undefined;
  const argWaits = !!argId && !isProgram && !argGrant && mode !== 'jgrants' && !!fileUnsure(model.data, 'jgrants');
  const waitedFor = useRef<string | null>(null);
  if (argWaits) waitedFor.current = argId;
  else if (mode === 'jgrants' || waitedFor.current !== argId) waitedFor.current = null;
  // 届いた補助金が、受付中として並ぶものでなければ（締切を過ぎた・手続き用）、開くボタンではなく「ここには無い」の1行（findTarget）
  const landed = !argWaits && mode !== 'jgrants' && waitedFor.current === argId && argGrant && isListedGrant(argGrant, today) ? argGrant : undefined;
  // アドレスが指している制度・補助金が、いまの一覧に無いとき（受付中の補助金のファイルが届いていない・読めなかったときは言い切らない）
  const target = findTarget(model, st.view === 'find' ? st.arg : '', today);

  // 表示の切りかえ・立場の行（狭い画面では横に送る行）。押してある札を、行の中で見える所へ（来たとき・切りかえたとき。書体が届いたあとも）
  const ctrl = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let live = true;
    const fix = (): void => {
      if (!live || !ctrl.current) return;
      for (const row of ctrl.current.querySelectorAll<HTMLElement>(':scope > .seg, :scope > .chips')) keepPressedInRow(row);
    };
    fix();
    void document.fonts?.ready.then(fix);
    return () => {
      live = false;
    };
  }, [mode, st.aud, has]);

  // この画面の中でアドレスが変わった（「この補助金」のカードの「制度のくわしい内容を見る」、そのあとの「戻る」「進む」）とき、押したリンクが
  // 一覧ごと消えて、フォーカスが行き場を失ったら（ページの本体に落ちた）：戻ってきたのなら、そこから行ったリンク（同じ画面にあれば）、
  // 来たのなら、アドレスが指す1件（制度のカード・「この補助金」のカード）へ移す。スクロールは動かさない（位置は App.tsx が決める）。
  // 画面が変わったときは App.tsx（useViewArrival）が決める。フォーカスがほかにあれば（打っている欄など）、動かさない
  const lastArg = useRef(st.arg);
  useEffect(() => {
    const from = lastArg.current;
    lastArg.current = st.arg;
    if (from === st.arg) return;
    const at = document.activeElement;
    if (at && at !== document.body && at.isConnected && at.id !== 'main') return;
    const view = document.getElementById('v-find');
    if (!view) return;
    const back = from ? view.querySelector<HTMLElement>(`a[href="${CSS.escape(routeHref('find', from))}"]`) : null;
    const id = st.arg ? argText(st.arg) : '';
    const to = back ?? (id ? (document.getElementById(`prog-${id}`) ?? document.getElementById(`jg-${id}`)) : null);
    to?.focus({ preventScroll: true });
  }, [st.arg]);

  const modes: (readonly [FindMode, string])[] = [
    ...(has ? [['match', 'あなたに合う制度'] as const] : []),
    ['all', 'すべての制度'],
    ['jgrants', '受付中の補助金（Jグランツ）']
  ];

  let body;
  if (mode === 'jgrants') {
    body = <JGrantList />;
  } else if (!model.programs.length) {
    body = <p className="empty">制度の一覧が、まだありません。</p>;
  } else if (mode === 'match') {
    body = <MatchList matches={matches} today={today} />;
  } else {
    // 並べ方は、合う制度の一覧の1つの段階のなかと同じ（締切の近い順から。チャットの答えも同じもの：lib/find.ts の programsFor）
    const list = programsFor(model.programs, st.aud, today);
    body = (
      <>
        {has ? (
          <MatchNote />
        ) : (
          <p className="fd-note">
            <Ic name="law" />
            <span>{ALL_NOTE}</span>
          </p>
        )}
        {list.length ? (
          <div className="progs">
            {list.map(p => (
              <ProgramCard key={p.id} p={p} m={byId.get(p.id) ?? null} today={today} />
            ))}
          </div>
        ) : (
          <NoResults
            conds={[st.aud !== 'all' ? AUD[st.aud] : '']}
            what="制度"
            onClear={() => {
              // はずすと、この知らせ（とボタン）は消えるので、フォーカスは、立場の「すべて」へ
              document.querySelector<HTMLElement>('#v-find .chips[aria-label="立場"] button')?.focus();
              store.setAud('all');
            }}
          />
        )}
      </>
    );
  }

  return (
    <section className="view fd" id="v-find" data-view="find">
      <header className="vh">
        <p className="eyebrow">給付 ・ 補助金 ・ 助成金 ・ 減税</p>
        <h1 className="vt">制度をさがす</h1>
        <p className="lead">合いそうな制度をさがして、申請の準備まで進められます。</p>
      </header>
      {/* 「例でためす」の設定と「締切をウォッチ」が、このブラウザーに保存できていないときだけ出る */}
      <SaveNote keys={['profile', 'watch']} />
      {argWaits && <FileNote keys={['jgrants']} className="fd-arg" />}
      <NotHereLine target={target} />
      {landed && (
        <p className="file-note fd-arg" role="status" data-state="ready">
          <span>{`開いたリンクの補助金：${landed.title}`}</span>
          <button className="lnk" type="button" onClick={() => store.showJGrant(landed.id)}>
            この補助金を見る
          </button>
        </p>
      )}

      {has ? (
        <p className="pf-bar">
          <span className="pf-sum">
            <Ic name="user" />
            <b>あなたの設定</b>
            {/* 項目（「創業2年」など）の途中では折り返さない。折り返すのは、項目のあいだの「・」のあとだけ */}
            <span className="fd-pf-items">
              {profileSummary(pf)
                .split(PF_SEP)
                .map((x, i, all) => (
                  <Fragment key={i}>
                    {i > 0 && ' '}
                    <span className="fd-pf-i">{i < all.length - 1 ? `${x} ・` : x}</span>
                  </Fragment>
                ))}
            </span>
          </span>
          <a className="lnk" href="#me">
            変更する
          </a>
        </p>
      ) : (
        <Invite />
      )}

      <div className="ctrl" ref={ctrl}>
        <Seg value={mode} options={modes} onChange={store.setFindMode} label="表示する制度" wrap />
        {mode === 'all' && (
          <div className="chips" role="group" aria-label="立場">
            {AUD_IDS.map(k => (
              <Chip key={k} pressed={st.aud === k} onClick={() => store.setAud(k)}>
                {AUD[k]}
              </Chip>
            ))}
          </div>
        )}
      </div>
      {body}
    </section>
  );
}
