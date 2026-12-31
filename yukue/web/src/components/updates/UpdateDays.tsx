/** 政策の動きの一覧：1日ごとの節。左に日付とその日の件数、右に行。日付は、その日の行を読んでいるあいだ、左に残る */
import type { DayGroup } from '../../lib/updates.ts';
import { dayText } from '../../lib/dates.ts';
import type { UpdateItem } from '../../types.ts';
import { DayInColumn, Num, P } from '../Kit.tsx';
import { UpdateRow } from './UpdateRow.tsx';

interface Props {
  days: readonly (DayGroup & { of: number })[];
  today: string;
  /** 開いている動き。無ければ null */
  openId: string | null;
  /** 上の「この動き」の節に出している動き（id は、あちらに付ける） */
  pointedId: string | null;
  isWatched: (id: string) => boolean;
  /** 絞り込みのことば */
  query: string;
  onToggle: (u: UpdateItem, el: HTMLElement | null) => void;
}

/** 一覧の中に2つ以上ある題（同じ題の意見募集を、府省と e-Gov が別の日に出したとき、毎月同じ題で出る発表） */
function sameTitles(days: Props['days']): ReadonlySet<string> {
  const seen = new Set<string>();
  const out = new Set<string>();
  for (const g of days) for (const u of g.items) (seen.has(u.title) ? out : seen).add(u.title);
  return out;
}

export function UpdateDays({ days, today, openId, pointedId, isWatched, query, onToggle }: Props) {
  /** 段階の点の読み方は、点のある最初の日に1回だけ */
  const first = days.findIndex(g => g.items.some(u => u.stage?.steps.length));
  const same = sameTitles(days);
  // 節に id を付けない（「戻る」で同じ所を見せるための目印は、行に付ける：App.tsx の topAnchor）
  return days.map((g, i) => (
    <section className="k-sec is-stick up-day" key={g.date}>
      <div className="k-g">
        <div className="k-side">
          <h2 className="day-h">
            {g.date === today && <span className="up-today">きょう</span>} <DayInColumn text={dayText(g.date, today)} />
          </h2>
          <p className="k-cnt">
            <Num n={g.of} after="件" />
          </p>
          {i === first && <P className="k-note up-key">点は、どこまで進んだかです。</P>}
        </div>
        <div className="k-b">
          {g.items.map(u => (
            <UpdateRow key={u.id} u={u} open={openId === u.id} anchor={u.id !== pointedId} today={today} watched={isWatched(u.id)} query={query} same={same.has(u.title)} onToggle={el => onToggle(u, el)} />
          ))}
        </div>
      </div>
    </section>
  ));
}
