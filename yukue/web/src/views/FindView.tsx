/**
 * 制度をさがす：設定に合う制度（制度のデータの条件で判定）、すべての制度、Jグランツで受付中の補助金。
 * 前の2つは人が整えた制度（programs/curated.json）、3つめは Jグランツの公開APIから集めたもの。
 * 合う制度は、段階 → 締切の近い順（受付が終わったもの・締切を過ぎたものは、その段階の後ろ） → データの順に並べる（lib/find.ts）。
 */
import { useMemo, useState } from 'react';
import { Chip, Seg, SrcLink } from '../components/Bits.tsx';
import { AskLinks, CheckLegend, LevelFilter, PresetButtons, ProgramCard } from '../components/FindBits.tsx';
import { Ic } from '../components/Icons.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { DeadlineButton } from '../components/WatchBits.tsx';
import { AUD, LV, type AudId, type MatchLevel } from '../content.ts';
import { dateTimeLabel, todayJst, untilLabel } from '../lib/dates.ts';
import { askFields, levelCounts, orderMatches } from '../lib/find.ts';
import { fmtYen } from '../lib/format.ts';
import { areaLabel, filterJGrants, jgrantAreas, jgrantStatus } from '../lib/jgrants.ts';
import { matchPrograms, type ProgramMatch } from '../lib/match.ts';
import { profileSummary } from '../lib/profile.ts';
import { fetchJGrants, isAbsentReason, jgrantsState } from '../lib/jgrantsFile.ts';
import { jgrantKey } from '../lib/watch.ts';
import { DATA_FILES } from '../data/load.ts';
import { useApp, useUi } from '../state/context.ts';
import { findModeOf, type FindMode } from '../state/store.ts';
import type { JGrant, JGrantsFile } from '../types.ts';
import '../styles/find.css';

const AUD_IDS = Object.keys(AUD) as AudId[];

/** 一覧の上に1回だけ出す、めやすであることの1行 */
const MATCH_NOTE = 'くらべた結果は、公式の条件を設定で分かる範囲に簡単にした、めやすです。対象かどうかは、担当の窓口が決めます。';
const ALL_NOTE = '金額と条件は、公式ページで確かめた日の内容です。申請の前に、公式ページで最新の条件を確かめてください。';

function Cards({ list, today }: { list: readonly ProgramMatch[]; today: string }) {
  return (
    <div className="progs">
      {list.map(x => (
        <ProgramCard key={x.p.id} p={x.p} m={x.m} today={today} />
      ))}
    </div>
  );
}

/** 段階の絞りこみ。ほかの画面へ行って戻っても（戻るボタンでも）、このタブを開いているあいだは覚えておく */
let lastLevel: MatchLevel | '' = '';

/** Jグランツの案内のページ（出典） */
const JG_SOURCE = { name: 'Jグランツ（補助金の電子申請システム）', url: 'https://www.jgrants-portal.go.jp/' };

/** あなたに合う制度：段階ごとの数（絞りこみ）、答えると分かること、カード。対象外の見込みは、たたむ */
function MatchList({ matches, today }: { matches: readonly ProgramMatch[]; today: string }) {
  const st = useUi();
  const [lv, setLvState] = useState<MatchLevel | ''>(lastLevel);
  const setLv = (next: MatchLevel | ''): void => {
    lastLevel = next;
    setLvState(next);
  };
  const ordered = useMemo(() => orderMatches(matches, today), [matches, today]);
  const counts = useMemo(() => levelCounts(matches), [matches]);
  const asks = useMemo(() => askFields(matches, st.pf.kind), [matches, st.pf.kind]);
  // 絞った段階が、設定を変えて 0 件になったら、すべてにもどす
  const level = lv && counts[lv] ? lv : '';
  const shown = level ? ordered.filter(x => x.m.lv === level) : ordered.filter(x => x.m.lv !== 'no');
  const no = level ? [] : ordered.filter(x => x.m.lv === 'no');

  return (
    <>
      <LevelFilter counts={counts} value={level} onChange={setLv} />
      <p className="sr" role="status">
        {level ? `${LV[level].n}の制度、${shown.length}件` : `合いそうな制度 ${shown.length}件、対象外の見込み ${no.length}件`}
      </p>
      <AskLinks asks={asks} />
      <p className="fd-note">
        <Ic name="law" />
        <span>{MATCH_NOTE}</span>
      </p>
      <CheckLegend />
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

function JGrantCard({ g, today }: { g: JGrant; today: string }) {
  const status = jgrantStatus(g, today);
  const amount = fmtYen(g.maxAmount);
  const until = untilLabel(g.end, today);
  const area = areaLabel(g.area);
  return (
    <article className="panel prog" id={`jg-${g.id}`} tabIndex={-1}>
      <div className="prog-top">
        <span className="prog-kind wrap">補助金{area ? ` ・ ${area}` : ''}</span>
        <span className={`st ${status.cls}`}>{status.text}</span>
      </div>
      <h2 className="prog-name">{g.title}</h2>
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
          <dd>{until ?? '記載なし'}</dd>
        </div>
        {g.employees && (
          <div>
            <dt>規模</dt>
            <dd>{g.employees}</dd>
          </div>
        )}
      </dl>
      <div className="prog-act">
        {g.end && g.end >= today && <DeadlineButton dkey={jgrantKey(g.id)} />}
        <SrcLink link={{ name: 'Jグランツ', url: g.url }} />
      </div>
    </article>
  );
}

/** 「もう一度読み込む」で読めたファイル（このタブを開いているあいだ使う） */
let reloaded: JGrantsFile | null = null;

function JGrantList() {
  const { store, model } = useApp();
  const st = useUi();
  const today = todayJst(store.now());
  const [again, setAgain] = useState<{ busy: boolean; reason: string; file: JGrantsFile | null }>({ busy: false, reason: '', file: reloaded });
  const failed = again.file ? undefined : model.data.missing.find(x => x.path === DATA_FILES.jgrants);
  const file = again.file ?? model.data.jgrants;
  const areas = useMemo(() => jgrantAreas(file.items), [file.items]);
  const open = useMemo(() => filterJGrants(file.items, { query: '', area: '' }, today), [file.items, today]);
  const list = useMemo(
    () => filterJGrants(file.items, { query: st.jgQuery, area: st.jgArea }, today),
    [file.items, st.jgQuery, st.jgArea, today]
  );
  const shown = list.slice(0, st.jgLimit);
  const asOf = dateTimeLabel(file.generatedAt);
  const state = jgrantsState(file, failed, open.length);
  const retry = async (): Promise<void> => {
    setAgain({ busy: true, reason: '', file: null });
    try {
      const f = await fetchJGrants();
      reloaded = f;
      setAgain({ busy: false, reason: '', file: f });
    } catch (e) {
      setAgain({ busy: false, reason: e instanceof Error ? e.message : String(e), file: null });
    }
  };

  if (state.kind === 'missing') {
    const reason = again.reason || state.reason;
    const absent = isAbsentReason(reason);
    return (
      <div className="state fd-jg-state" role="status">
        <h2>{absent ? 'Jグランツの補助金は、まだ集めていません' : 'Jグランツの補助金を読み込めませんでした'}</h2>
        <p>
          {absent
            ? `補助金の一覧（${DATA_FILES.jgrants}）が、まだ置かれていません。`
            : `補助金の一覧（${DATA_FILES.jgrants}）を読めませんでした（${reason}）。`}
          受付中の補助金は、Jグランツで直接さがせます。
        </p>
        <div className="fd-acts">
          <button className="btn btn-ghost" type="button" disabled={again.busy} onClick={() => void retry()}>
            {again.busy ? '読み込んでいます…' : 'もう一度読み込む'}
          </button>
          <SrcLink link={JG_SOURCE} />
        </div>
      </div>
    );
  }
  if (state.kind !== 'ok') {
    return (
      <div className="fd-jg-none">
        <p className="empty">
          {state.kind === 'empty'
            ? `Jグランツの公開APIから集めた補助金は、0件でした${asOf ? `（${asOf} 時点）` : ''}。`
            : `Jグランツの公開APIから集めた補助金${state.total.toLocaleString('ja-JP')}件のうち、いま受付中のものはありません${asOf ? `（${asOf} 時点）` : ''}。`}
        </p>
        <SrcLink link={JG_SOURCE} />
      </div>
    );
  }
  return (
    <>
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
        {`デジタル庁の補助金の申請システム「Jグランツ」の公開APIから集めた、受付中の補助金です${asOf ? `（${asOf} 時点）` : ''}。申請の前に、Jグランツで最新の条件を確認してください。`}
      </p>
      {shown.length ? (
        <div className="progs">
          {shown.map(g => (
            <JGrantCard key={g.id} g={g} today={today} />
          ))}
        </div>
      ) : (
        <p className="empty">この条件に合う補助金は、いまのところありません。</p>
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

export function FindView() {
  const { store, model } = useApp();
  const st = useUi();
  const pf = st.pf;
  const has = !!pf.kind;
  const mode = findModeOf(st);
  const today = todayJst(store.now());
  const matches = useMemo(() => matchPrograms(model.programs, pf), [model.programs, pf]);
  const byId = useMemo(() => new Map(matches.map(x => [x.p.id, x.m])), [matches]);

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
    const list = model.programs.filter(p => st.aud === 'all' || p.aud.includes(st.aud));
    body = (
      <>
        <p className="fd-note">
          <Ic name="law" />
          <span>{has ? MATCH_NOTE : ALL_NOTE}</span>
        </p>
        {has && <CheckLegend />}
        {list.length ? (
          <div className="progs">
            {list.map(p => (
              <ProgramCard key={p.id} p={p} m={byId.get(p.id) ?? null} today={today} />
            ))}
          </div>
        ) : (
          <p className="empty">この立場に合う制度は、いまの一覧にはありません。</p>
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

      {has ? (
        <p className="pf-bar">
          <span className="pf-sum">
            <Ic name="user" />
            <b>あなたの設定</b>
            {profileSummary(pf)}
          </span>
          <a className="lnk" href="#me">
            変更する
          </a>
        </p>
      ) : (
        <div className="pf-invite">
          <p>
            <b>自分の状況を入れておくと、合いそうな制度が分かります。</b> 入力は任意で、このブラウザーの中にだけ保存します。
          </p>
          <div className="pf-act">
            <a className="btn btn-solid" href="#me">
              自分の設定を入れる
            </a>
            <PresetButtons />
          </div>
        </div>
      )}

      <div className="ctrl">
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
