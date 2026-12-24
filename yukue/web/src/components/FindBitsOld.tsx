/**
 * 前の形の画面（申請の準備・マイページ・ウォッチ）が、まだ使っている部品。
 * その画面が新しい形になったら、このファイルと、FindBits.tsx のいちばん下の1行ごと消す
 */
import { LV, type MatchLevel } from '../content.ts';
import { CHECK_WORD, deadlineTime, dueOf, LEVELS, statusWord, tickLevel, type CardCheck } from '../lib/find.ts';
import { dayText } from '../lib/dates.ts';
import { NEAR_DAYS } from '../lib/watch.ts';
import { routeHref } from '../state/route.ts';
import type { Program } from '../types.ts';
import { Ic, type IconName } from './Icons.tsx';

export { OfficialLink } from './Bits.tsx';
export { CutChip, CutPast } from './CutLine.tsx';
export { Fold } from './Kit.tsx';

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

/** 締切の札：「あと12日 12月15日 17時まで」。過ぎていれば「締切を過ぎました」。締切がなければ受付の状態 */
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
        <b>{due.left === 0 ? 'きょうまで' : `あと${due.left}日`}</b>
        {`${dayText(due.date, today)}${deadlineTime(p)}まで`}
      </span>
    );
  return <span className={`st ${p.status}`}>{statusWord(p, today)}</span>;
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
