/**
 * 制度をさがす・マイページ・申請の準備で使う部品：段階の印、段階ごとの数、答えると分かること、制度のカード。
 * 判定（段階と理由）は lib/match.ts が制度のデータの条件（rules）で決める。ここは見せ方だけ。
 */
import { useId, useState, type ReactNode } from 'react';
import { LV, type MatchLevel } from '../content.ts';
import {
  CARD_TICKS,
  CHECK_WORD,
  CUT_PAST_NOTE,
  cardChecks,
  cutoffOf,
  cutPastText,
  deadlineTime,
  dueOf,
  isOver,
  LEVELS,
  statusLine,
  statusWord,
  tickLevel,
  type AskField,
  type CardCheck
} from '../lib/find.ts';
import { confirmFor, type Match } from '../lib/match.ts';
import type { PresetId } from '../lib/profile.ts';
import { dayText, deadlineDayLabel, leftText } from '../lib/dates.ts';
import { NEAR_DAYS, programKey } from '../lib/watch.ts';
import { isHttps } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { Program, SourceLink } from '../types.ts';
import { Dot } from './Bits.tsx';
import { Ic, type IconName } from './Icons.tsx';
import { KeepDates } from './KeepDates.tsx';
import { DeadlineButton } from './WatchBits.tsx';

/** 段階の印の形 */
export const LEVEL_ICON: Record<MatchLevel, IconName> = { high: 'check', when: 'clock', later: 'arrow', maybe: 'flag', no: 'x' };
/** 条件の結果の印の形 */
const CHECK_ICON: Record<CardCheck['state'], IconName> = { ok: 'check', ng: 'x', ask: 'user', cap: 'search' };

/** 「条件しだい」の形：半分だけぬった丸（旗の形は、文字の「P」に見えることがあるので使わない） */
function HalfIcon() {
  return (
    <svg className="ic fd-half" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M12 5a7 7 0 0 1 0 14z" />
    </svg>
  );
}

/** 段階の形（印の中身） */
export function LevelIcon({ lv }: { lv: MatchLevel }) {
  return lv === 'maybe' ? <HalfIcon /> : <Ic name={LEVEL_ICON[lv]} />;
}

/** 段階の印（丸の中の形と色）。名前は、となりにかならず文字で出す */
export function LevelMark({ lv, small }: { lv: MatchLevel; small?: boolean }) {
  return (
    <span className={`fd-mk ${lv}${small ? ' sm' : ''}`} aria-hidden="true">
      <LevelIcon lv={lv} />
    </span>
  );
}

/** 「例でためす」のボタン（設定がまだのときに出す） */
export function PresetButtons({ onUse }: { onUse?: () => void }) {
  const { store } = useApp();
  const use = (id: PresetId): void => {
    store.usePreset(id);
    onUse?.();
  };
  return (
    <>
      <button className="btn btn-ghost" type="button" onClick={() => use('person')}>
        例でためす：子育て中の会社員
      </button>
      <button className="btn btn-ghost" type="button" onClick={() => use('biz')}>
        例でためす：創業2年の個人事業主
      </button>
    </>
  );
}

/** 段階ごとの数の帯（飾り。数は、となりの札に文字で出す） */
export function LevelBar({ counts }: { counts: Record<MatchLevel, number> }) {
  const total = LEVELS.reduce((n, lv) => n + counts[lv], 0);
  if (!total) return null;
  return (
    <div className="fd-bar" aria-hidden="true">
      {LEVELS.filter(lv => counts[lv] > 0).map(lv => (
        <i key={lv} className={lv} style={{ flexGrow: counts[lv], flexBasis: 0 }} />
      ))}
    </div>
  );
}

/** 段階ごとの数。押すと、その段階だけにする（'' はすべて） */
export function LevelFilter(props: { counts: Record<MatchLevel, number>; value: MatchLevel | ''; onChange: (lv: MatchLevel | '') => void }) {
  const total = LEVELS.reduce((n, lv) => n + props.counts[lv], 0);
  return (
    <div className="fd-sum">
      <LevelBar counts={props.counts} />
      <div className="chips fd-chips" role="group" aria-label="段階で絞る">
        <button className="chip fd-chip all" type="button" aria-pressed={props.value === ''} onClick={() => props.onChange('')}>
          すべて <b>{total}</b>
        </button>
        {LEVELS.map(lv => (
          <button
            key={lv}
            className="chip fd-chip"
            type="button"
            aria-pressed={props.value === lv}
            disabled={!props.counts[lv]}
            onClick={() => props.onChange(props.value === lv ? '' : lv)}
          >
            <LevelMark lv={lv} small />
            {LV[lv].n} <b>{props.counts[lv]}</b>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 理由の印の見かた（一覧の上に1回だけ）。どの項目も、印と言葉を同じ形で並べる */
export function CheckLegend() {
  return (
    <p className="fd-legend">
      {(['ok', 'ng', 'ask', 'cap'] as const).map(s => (
        <span key={s} className={`fd-t ${s}`}>
          <Ic name={CHECK_ICON[s]} />
          {CHECK_WORD[s]}
        </span>
      ))}
      <span className="fd-t lv-maybe">
        <HalfIcon />
        {LV.maybe.n}
      </span>
    </p>
  );
}

/** 設定で答えると判定がはっきりする項目。押すと、マイページのその項目へ */
export function AskLinks({ asks }: { asks: readonly AskField[] }) {
  if (!asks.length) return null;
  return (
    <section className="fd-asks" aria-labelledby="fd-asks-h">
      <h2 className="fd-asks-h" id="fd-asks-h">
        <Ic name="user" />
        答えると分かること
      </h2>
      <div className="chips">
        {asks.map(a => (
          <a key={a.field} className="chip fd-ask" href={routeHref('me', a.field)} title={a.programs.join('、')}>
            {a.label}
            <small>{`${a.programs.length}制度`}</small>
            <Ic name="chev" />
          </a>
        ))}
      </div>
    </section>
  );
}

/** 条件の結果1つ。合わなかった条件でも「対象外の見込み」でないもの（条件しだい・これから）は、×ではなく、その段階の印と名前で示す */
export function Tick({ c }: { c: CardCheck }) {
  const lv = tickLevel(c);
  return (
    <li className={`fd-t ${lv ? `lv-${lv}` : c.state}`}>
      {lv ? <LevelIcon lv={lv} /> : <Ic name={CHECK_ICON[c.state]} />}
      <span>
        <span className="sr">{`${lv ? LV[lv].n : CHECK_WORD[c.state]}：`}</span>
        {c.text}
        {c.state === 'ask' && c.field && (
          <>
            {' '}
            <a href={routeHref('me', c.field)}>設定で答える</a>
          </>
        )}
      </span>
    </li>
  );
}

type PaneId = 'crit' | 'confirm' | 'src' | 'how';

const uniqLinks = (list: readonly SourceLink[]): SourceLink[] => {
  const seen = new Set<string>();
  return list.filter(l => isHttps(l.url) && !seen.has(l.url) && seen.add(l.url));
};

/**
 * 公式のページへのリンク（新しいタブで開く）。形は components/Bits.tsx の SrcLink と同じで、新しいタブで開くことを
 * お金の流れ・さがす・AIとつなぐと同じことば（.sr の「（新しいタブで開きます）」）で読み上げる。name は、カードの名前の要素のID
 * （読み上げで、どの補助金・制度のリンクかが分かるように、説明に添える）。https でなければ出さない
 */
export function OfficialLink({ link, name }: { link: SourceLink; name?: string }) {
  if (!isHttps(link.url)) return null;
  return (
    <a className="srcl" href={link.url} target="_blank" rel="noopener" aria-describedby={name}>
      {link.name}
      <Ic name="ext" />
      <span className="sr">（新しいタブで開きます）</span>
    </a>
  );
}

/**
 * 締切の札：大きな数の「あと12日」と、その横に「締切 12月15日（火）17時」（「あとN日」を別に大きく出す所の締切の形。
 * lib/dates.ts の deadlineDayLabel。docs/dates.md）。過ぎていれば「締切を過ぎました」。締切がなければ受付の状態
 */
export function DueChip({ p, today }: { p: Program; today: string }) {
  const due = dueOf(p, today);
  if (p.status === 'closed')
    return (
      <span className="fd-due closed">
        <b>受付終了</b>
      </span>
    );
  if (due?.past)
    return (
      <span className="fd-due past">
        <b>締切を過ぎました</b>
      </span>
    );
  if (due && due.left !== null)
    return (
      <span className={`fd-due${due.left <= NEAR_DAYS ? ' near' : ''}`}>
        <b>{leftText(due.left)}</b>
        {deadlineDayLabel(due.date, today, deadlineTime(p))}
      </span>
    );
  return <span className={`st ${p.status}`}>{statusWord(p, today)}</span>;
}

/**
 * 締切より前に済ませる手順の期限。
 * 期限の前：締切の札のとなりに、色のついた札（「事業支援計画書（様式4）の発行依頼 あと1日・12月4日（金）まで」。日付は lib/dates.ts の dayText）。
 * 期限を過ぎて締切の前：ふつうの注意の文（「…は12月4日（金）で締め切られました」）と、すでに依頼した人だけが申請できること
 */
export function CutChip({ p, today }: { p: Program; today: string }) {
  const { next } = cutoffOf(p, today);
  if (!next) return null;
  return (
    <span className={`fd-cut${next.left <= NEAR_DAYS ? ' near' : ''}`}>
      <Ic name="clock" />
      <span>
        {`${next.what} `}
        <b>{next.left === 0 ? 'きょうまで' : `あと${next.left}日`}</b>
        {`・${dayText(next.date, today)}まで`}
      </span>
    </span>
  );
}

/**
 * ウォッチの締切の札でも使う（その札の締切で読むので、受付の事実だけを受け取る）。
 * 狭い画面でも、日付と短いかっこ書き（「12月4日」「（様式4）」）は途中で折らない（KeepDates）
 */
export function CutPast({ p, today }: { p: Pick<Program, 'status' | 'deadline' | 'cutoffs'>; today: string }) {
  const { passed } = cutoffOf(p, today);
  if (!passed) return null;
  return (
    <p className="fd-cutpast">
      <Ic name="clock" />
      <span>
        <b>
          <KeepDates text={`${cutPastText(passed, today)}。`} />
        </b>
        {CUT_PAST_NOTE}
      </span>
    </p>
  );
}

/**
 * 制度のカード。上から：分野と締切 → 段階 → 名前 → 金額 → 理由（3つまで、残りは開く） → 動作 → たたんだ中身。
 * m が null（設定がまだ）のときは、段階と理由を出さない
 */
export function ProgramCard({ p, m, today }: { p: Program; m: Match | null; today: string }) {
  const { store, chat, model } = useApp();
  const { pf } = useUi();
  const uid = useId();
  const [allTicks, setAllTicks] = useState(false);
  const [pane, setPane] = useState<PaneId | null>(null);
  const over = isOver(p, today);
  // 先に済ませる手順の期限を過ぎた（すでに済ませた人だけが申請できる）
  const cutPast = !over && !!cutoffOf(p, today).passed;
  const status = statusLine(p, today);
  const checks = m ? cardChecks(m, p) : [];
  const ticks = allTicks ? checks : checks.slice(0, CARD_TICKS);
  // 自分で確かめること：設定があれば、その人に出すものだけ（ほかの立場の人に向けたもの・設定で答えが出ているものは除く。lib/match.ts の confirmFor）
  const confirm = confirmFor(p, pf);
  const sources = uniqLinks([...(p.sources ?? []), p.link]);
  const ap = p.apply;
  const PANE_NAME: Record<PaneId, string> = { crit: 'くわしい条件', confirm: '自分で確かめること', src: '公式ページ', how: '申請のしかた' };
  const panes: [PaneId, ReactNode][] = [
    ['crit', PANE_NAME.crit],
    ...(confirm.length ? [['confirm', <>{PANE_NAME.confirm} <small>{confirm.length}</small></>] as [PaneId, ReactNode]] : []),
    ['src', <>{PANE_NAME.src} <small>{sources.length}</small></>],
    ['how', PANE_NAME.how]
  ];
  const paneId = (k: PaneId): string => `${uid}-${k}`;
  // 読み上げで、どの制度のボタンかが分かるように、制度の名前を添える
  const nameId = `${uid}-n`;
  const cls = ['panel', 'prog', 'fd-card', m ? m.lv : '', over ? 'over' : '', cutPast ? 'cutpast' : ''].filter(Boolean).join(' ');

  let body: ReactNode = null;
  if (pane === 'crit') {
    body = (
      <>
        <dl className="fd-dl">
          <div>
            <dt>対象</dt>
            <dd>{p.who}</dd>
          </div>
          <div>
            <dt>金額</dt>
            <dd>
              {p.amt}
              {p.amtNote && `（${p.amtNote}）`}
            </dd>
          </div>
          <div>
            <dt>受付</dt>
            <dd>{status}</dd>
          </div>
          <div>
            <dt>担当</dt>
            <dd>{p.by}</dd>
          </div>
        </dl>
        {p.criteria && p.criteria.length > 0 && (
          <>
            <h3>公式ページに書かれている条件</h3>
            <ul>
              {p.criteria.map(c => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </>
        )}
      </>
    );
  } else if (pane === 'confirm') {
    body = (
      <>
        <h3>設定では分からないので、自分で確かめること</h3>
        <ul>
          {confirm.map(c => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </>
    );
  } else if (pane === 'src') {
    body = (
      <>
        <div className="fd-srcs">
          {sources.map(l => (
            <OfficialLink key={l.url} link={l} name={nameId} />
          ))}
        </div>
        {p.checkedAt && (
          <p className="fd-checked">
            公式ページで確かめた日：<b>{dayText(p.checkedAt, today)}</b>
          </p>
        )}
      </>
    );
  } else if (pane === 'how') {
    // 「申請の準備をする」と案内するページは、カードの上にあるので、ここには出さない（提出先のページが別のときだけ出す）
    body = ap ? (
      <>
        <p>
          <b>{`提出先：${ap.where}`}</b>
        </p>
        {ap.whereNote && <p>{ap.whereNote}</p>}
        <p>{`受付：${status}`}</p>
        {ap.url !== p.link.url && (
          <div className="fd-acts">
            <OfficialLink link={{ name: ap.urlName || ap.where, url: ap.url }} name={nameId} />
          </div>
        )}
      </>
    ) : (
      <>
        <p>{`受付：${status}`}</p>
        <p>申請のしかたは、上の公式ページで確かめてください。</p>
      </>
    );
  }

  return (
    <article className={cls} id={`prog-${p.id}`} tabIndex={-1} aria-labelledby={`${uid}-n`}>
      <div className="prog-top">
        <span className="prog-kind">
          <Dot color={model.themeVar(p.theme)} />
          {`${p.kind} ・ ${model.themeName(p.theme)}`}
        </span>
        <span className="fd-dues">
          <CutChip p={p} today={today} />
          <DueChip p={p} today={today} />
        </span>
      </div>
      <CutPast p={p} today={today} />
      {m && (
        <p className={`fd-lv ${m.lv}`}>
          <LevelMark lv={m.lv} />
          {LV[m.lv].n}
        </p>
      )}
      <h2 className="prog-name" id={nameId}>
        {p.name}
      </h2>
      <p className="prog-amt fd-amt">
        {p.amt}
        {p.amtNote && <small>{p.amtNote}</small>}
      </p>
      {m?.lv === 'when' && p.whenNote && (
        <p className="fd-when">
          <Ic name="clock" />
          <span>{p.whenNote}</span>
        </p>
      )}
      {ticks.length > 0 && (
        <ul className="fd-ticks" aria-label="判定の理由" id={`${uid}-t`}>
          {ticks.map((c, i) => (
            <Tick key={`${i}:${c.text}`} c={c} />
          ))}
        </ul>
      )}
      {checks.length > CARD_TICKS && (
        <button className="mini fd-tmore" type="button" aria-expanded={allTicks} aria-controls={`${uid}-t`} aria-describedby={nameId} onClick={() => setAllTicks(!allTicks)}>
          {allTicks ? '理由をしまう' : `理由をすべて見る（ほか${checks.length - CARD_TICKS}件）`}
          <Ic name="chev" />
        </button>
      )}
      <div className="prog-act">
        {ap && !over && (
          // 期限を過ぎたあとは、すでに依頼した人のためのボタン（目立たせない）
          <button className={`btn ${cutPast ? 'btn-ghost' : 'btn-solid'}`} type="button" aria-describedby={nameId} onClick={() => store.startApply(p.id)}>
            {cutPast ? '申請の準備をする（依頼済みの人）' : '申請の準備をする'}
          </button>
        )}
        {p.deadline && p.deadline >= today && <DeadlineButton dkey={programKey(p.id)} name={nameId} />}
        <button className="btn btn-ghost" type="button" aria-describedby={nameId} onClick={() => void chat.ask(`「${p.name}」の対象になる条件を教えて`)}>
          <Ic name="spark" />
          条件をAIに確認
        </button>
        <OfficialLink link={p.link} name={nameId} />
      </div>
      <div className="fd-tabs">
        {panes.map(([k, label]) => (
          <button
            key={k}
            className="mini"
            type="button"
            aria-expanded={pane === k}
            aria-controls={pane === k ? paneId(k) : undefined}
            aria-describedby={nameId}
            onClick={() => setPane(pane === k ? null : k)}
          >
            {label}
            <Ic name="chev" />
          </button>
        ))}
      </div>
      {pane && (
        <div className="fd-pane" id={paneId(pane)} role="region" aria-label={`${p.name}：${PANE_NAME[pane]}`}>
          {body}
        </div>
      )}
    </article>
  );
}

/** 長い説明を1行にして、残りをたたむ */
export function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button className="mini fd-fold" type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {label}
        <Ic name="chev" />
      </button>
      <div className="fd-pane" id={id} hidden={!open}>
        {children}
      </div>
    </>
  );
}

/** マイページ：段階ごとの数（設定を変えると、すぐ変わる） */
export function LevelTally({ counts }: { counts: Record<MatchLevel, number> }) {
  const max = Math.max(1, ...LEVELS.map(lv => counts[lv]));
  return (
    <ul className="fd-tally">
      {LEVELS.map(lv => (
        <li key={lv}>
          <LevelMark lv={lv} />
          <span>{LV[lv].n}</span>
          <b>{counts[lv]}</b>
          <span className="fd-tb" aria-hidden="true">
            <i className={lv} style={{ width: `${(counts[lv] / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
