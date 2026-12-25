import { describe, expect, it } from 'vitest';
import { todayJst } from '../lib/dates.ts';
import { AFTER_MIDNIGHT_MS, nextJstMidnight, waitForMidnight, waitForMoment, watchDay, type DayClock } from './day.ts';

const at = (iso: string): number => Date.parse(iso);

describe('nextJstMidnight：次の日本時間の0時', () => {
  it('昼の時刻からは、その日の終わりの0時（UTC の15:00）', () => {
    expect(new Date(nextJstMidnight(at('2026-12-04T03:00:00.000Z'))).toISOString()).toBe('2026-12-04T15:00:00.000Z');
    // 日本時間の23:59:30
    expect(new Date(nextJstMidnight(at('2026-12-04T14:59:30.000Z'))).toISOString()).toBe('2026-12-04T15:00:00.000Z');
  });

  it('ちょうど0時なら、その次の日の0時', () => {
    expect(new Date(nextJstMidnight(at('2026-12-04T15:00:00.000Z'))).toISOString()).toBe('2026-12-05T15:00:00.000Z');
  });

  it('日の最後のミリ秒（23:59:59.999）からは、1ミリ秒あと', () => {
    const last = at('2026-12-04T14:59:59.999Z');
    expect(nextJstMidnight(last) - last).toBe(1);
    expect(todayJst(new Date(last))).toBe('2026-12-04');
    expect(todayJst(new Date(nextJstMidnight(last)))).toBe('2026-12-05');
  });

  it('UTC の日付が変わる時刻（日本時間の9時）は、ふつうの時刻として扱う。月・年の変わり目、うるう年も同じ', () => {
    expect(new Date(nextJstMidnight(at('2026-12-04T00:00:00.000Z'))).toISOString()).toBe('2026-12-04T15:00:00.000Z');
    expect(new Date(nextJstMidnight(at('2026-12-31T14:59:59.999Z'))).toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect(new Date(nextJstMidnight(at('2028-02-28T15:00:00.000Z'))).toISOString()).toBe('2028-02-29T15:00:00.000Z');
    // 1970年より前でも
    expect(new Date(nextJstMidnight(at('1969-12-31T20:00:00.000Z'))).toISOString()).toBe('1970-01-01T15:00:00.000Z');
  });

  it('どの時刻からでも、次の0時は必ず先にあり、1日より遠くない。その時刻の日本時間の日付は、次の日', () => {
    const start = at('2026-12-04T00:00:00.000Z');
    for (let t = start; t < start + 2 * 86400000; t += 7 * 60 * 1000 + 13) {
      const next = nextJstMidnight(t);
      expect(next).toBeGreaterThan(t);
      expect(next - t).toBeLessThanOrEqual(86400000);
      expect(todayJst(new Date(next))).not.toBe(todayJst(new Date(t)));
      expect(todayJst(new Date(next - 1))).toBe(todayJst(new Date(t)));
    }
  });

  it('タイマーは0時を少し過ぎたところに合わせる', () => {
    expect(waitForMidnight(at('2026-12-04T14:59:30.000Z'))).toBe(30000 + AFTER_MIDNIGHT_MS);
  });

  it('時刻（締切の15時など）までの待ち時間は、次の0時までを上限にする。時刻が無ければ0時まで', () => {
    const t = at('2026-12-04T05:59:30.000Z');
    expect(waitForMoment(t, at('2026-12-04T06:00:00.000Z'))).toBe(30000 + AFTER_MIDNIGHT_MS);
    expect(waitForMoment(t, at('2027-02-04T06:00:00.000Z'))).toBe(waitForMidnight(t));
    expect(waitForMoment(t, null)).toBe(waitForMidnight(t));
  });
});

/** 手で進める時計とタイマー */
function fakeClock(start: string) {
  let now = at(start);
  const timers = new Map<number, { at: number; fn: () => void }>();
  let id = 0;
  const clock: DayClock = {
    now: () => now,
    setTimer: (fn, ms) => {
      timers.set(++id, { at: now + ms, fn });
      return id;
    },
    clearTimer: t => {
      timers.delete(t as number);
    }
  };
  /** ms だけ進め、そのあいだに時刻が来たタイマーを順に動かす。late は、見えていないタブのように遅れて動かす分 */
  const advance = (ms: number, late = 0): void => {
    const until = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at + late <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = Math.max(now, due[1].at + late);
      due[1].fn();
    }
    now = until;
  };
  return { clock, advance, timers, set: (iso: string) => (now = at(iso)), day: () => todayJst(new Date(now)) };
}

/** ストアと同じように、日付をくらべて変わったときだけ数える */
function watcher(c: ReturnType<typeof fakeClock>) {
  let today = c.day();
  const days: string[] = [];
  let calls = 0;
  let fire: (() => void) | null = null;
  const stop = watchDay(
    () => {
      calls++;
      const t = c.day();
      if (t !== today) days.push((today = t));
    },
    c.clock,
    fn => {
      fire = fn;
      return () => {
        fire = null;
      };
    }
  );
  return { days, calls: () => calls, stop, show: () => fire?.(), listening: () => fire != null };
}

describe('watchDay：日付が変わるのを見張る', () => {
  it('23:59:30 から0時を過ぎると、1回だけ知らせ、次の日の0時にまたかけ直す', () => {
    const c = fakeClock('2026-12-04T14:59:30.000Z');
    const w = watcher(c);
    c.advance(29000);
    expect(w.days).toEqual([]);
    c.advance(2000);
    expect(w.days).toEqual(['2026-12-05']);
    expect(w.calls()).toBe(1);
    expect(c.timers.size).toBe(1);
    c.advance(86400000);
    expect(w.days).toEqual(['2026-12-05', '2026-12-06']);
  });

  it('タイマーが遅れて動いても（見えていないタブ）、日付をくらべて知らせる', () => {
    const c = fakeClock('2026-12-04T14:59:30.000Z');
    const w = watcher(c);
    c.advance(5 * 60 * 1000, 4 * 60 * 1000);
    expect(w.days).toEqual(['2026-12-05']);
  });

  it('タイマーが早く動いても（0時の前）、日付は変えず、すぐあとの0時にかけ直す', () => {
    const c = fakeClock('2026-12-04T14:59:30.000Z');
    const w = watcher(c);
    // 時計が戻された（端末の時刻合わせ）ので、タイマーが動いた時刻は、まだ前の日
    const [, t] = [...c.timers.entries()][0]!;
    c.set('2026-12-04T14:59:59.000Z');
    c.timers.clear();
    t.fn();
    expect(w.days).toEqual([]);
    expect(w.calls()).toBe(1);
    expect(c.timers.size).toBe(1);
    c.advance(1000 + AFTER_MIDNIGHT_MS);
    expect(w.days).toEqual(['2026-12-05']);
  });

  it('タブがまた見えるようになったときにも、くらべる（止まっていたタイマーは、かけ直す）', () => {
    const c = fakeClock('2026-12-04T14:59:30.000Z');
    const w = watcher(c);
    // 見えないあいだにタイマーが動かなかった（止められていた）
    c.timers.clear();
    c.set('2026-12-05T01:00:00.000Z');
    w.show();
    expect(w.days).toEqual(['2026-12-05']);
    expect(c.timers.size).toBe(1);
    // 同じ日のうちに、また見えるようになっても、日付は変えない
    w.show();
    expect(w.days).toEqual(['2026-12-05']);
    expect(c.timers.size).toBe(1);
  });

  it('時刻の見張り（wait を渡す）：きょうの締切の時刻に知らせ、次はそのあとの締切の時刻か、0時に', () => {
    const c = fakeClock('2026-12-25T00:00:00.000Z');
    // 15時と17時（日本時間）
    const moments = [at('2026-12-25T06:00:00.000Z'), at('2026-12-25T08:00:00.000Z'), at('2027-01-07T08:00:00.000Z')];
    const next = (t: number): number | null => moments.find(m => m > t) ?? null;
    const told: string[] = [];
    const stop = watchDay(() => told.push(new Date(c.clock.now()).toISOString()), c.clock, () => () => {}, t => waitForMoment(t, next(t)));
    c.advance(20 * 3600 * 1000);
    expect(told).toEqual(['2026-12-25T06:00:00.050Z', '2026-12-25T08:00:00.050Z', '2026-12-25T15:00:00.050Z']);
    // 13日先の締切までも、待ち時間は1日より長くしない
    expect(c.timers.size).toBe(1);
    expect([...c.timers.values()][0]!.at).toBe(at('2026-12-26T15:00:00.050Z'));
    stop();
    expect(c.timers.size).toBe(0);
  });

  it('やめたら、タイマーも知らせも止まる', () => {
    const c = fakeClock('2026-12-04T14:59:30.000Z');
    const w = watcher(c);
    w.stop();
    expect(c.timers.size).toBe(0);
    expect(w.listening()).toBe(false);
    c.advance(86400000 * 2);
    expect(w.calls()).toBe(0);
  });
});
