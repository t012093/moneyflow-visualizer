import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calendarEndDate as serverCalendarEnd, calendarWhenText as serverCalendarWhen, dayText as serverDayText } from '../../../server/src/text.ts';
import { addDays } from '../test/days.ts';
import {
  ageText,
  calendarEnd,
  calendarWhen,
  collectedParts,
  collectedText,
  dateTimeText,
  dayCompact,
  dayParts,
  dayPlain,
  dayText,
  daysBetween,
  daysLeft,
  deadlineLabel,
  eventDateLabel,
  fyFull,
  fyLabel,
  fyOf,
  fyWest,
  isUsableIso,
  isUsableTime,
  jstDayOf,
  leftText,
  monthCompact,
  monthText,
  parseYmd,
  spanAhead,
  stampJst,
  timeText,
  todayJst,
  spokenDay,
  trackDate,
  untilLabel
} from './dates.ts';

/*
 * 日付の書き方の決まり（yukue/docs/dates.md）の確かめ。
 * 時計は、データを集めた時刻（2026-12-04T22:05Z ＝ 日本時間 12月5日（土）7:05）と、その3日あと・40日あとに止めて、
 * 画面の日（todayJst）から書いた形を見る。書き方の関数は、きょうを引数でもらい、時計は読まない
 */
const COLLECTED = '2026-12-04T22:05:00.000Z';

/** 時計を、日本時間のその時刻に止める */
const pin = (iso: string): void => {
  vi.setSystemTime(new Date(iso));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  pin(COLLECTED);
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * 2けたの年（「25.08」「26.04.07」「〜26.04」「27年」）。3つに区切った「26.04.07」と、月になりえない13以上の数で始まる「25.08」。
 * 年の無い「12.05」（12月5日）と、元号の年（「令和10年」）は含めない
 */
const TWO_DIGIT_YEAR = /(?<![\d.])(?:\d{2}\.\d{2}\.\d{2}|(?:1[3-9]|[2-9]\d)\.(?:0[1-9]|1[0-2]))(?![\d.])|(?<![\d和成元])\d{2}年(?!度)/;

describe('日付は日本時間で扱う', () => {
  it('UTC では前の日でも、日本時間の日付にする', () => {
    // 収集の時刻 2026-11-24T22:06Z は、日本では 11月25日 7:06
    expect(todayJst(new Date('2026-11-24T22:06:48.044Z'))).toBe('2026-11-25');
    expect(todayJst(new Date('2026-11-24T14:59:59Z'))).toBe('2026-11-24');
    expect(todayJst(new Date('2026-11-24T15:00:00Z'))).toBe('2026-11-25');
    expect(todayJst(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
    // 止めた時計：日本時間 12月5日 7:05
    expect(todayJst()).toBe('2026-12-05');
  });

  it('更新の日時を、日本時間の日付・曜日・時刻にする（データの形。画面にはこのまま出さない）', () => {
    expect(stampJst('2026-11-24T09:00:00.000Z')).toEqual({ ymd: '2026-11-24', date: '2026.11.24', dow: '火', time: '18:00' });
    expect(stampJst('2026-11-24T22:06:48.044Z')).toEqual({ ymd: '2026-11-25', date: '2026.11.25', dow: '水', time: '07:06' });
    expect(stampJst('2026-11-25T07:06:48+09:00')?.time).toBe('07:06');
    expect(stampJst('')).toBeNull();
    expect(stampJst('いつか')).toBeNull();
  });

  it('読めない日付は null', () => {
    expect(parseYmd('2026-13-01')).toBeNull();
    expect(parseYmd('2026/11/24')).toBeNull();
    expect(parseYmd(null)).toBeNull();
    expect(parseYmd('2026-11-24')).toEqual({ y: 2026, m: 11, d: 24 });
  });

  it('日数を数える（月や年をまたいでも）', () => {
    expect(daysBetween('2026-11-24', '2026-12-14')).toBe(20);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-11-24', '2026-11-20')).toBe(-4);
    expect(daysBetween('2026-11-24', 'x')).toBeNull();
  });
});

describe('文と一覧の日：「12月5日（土）」、年がちがえば「2027年2月1日（月）」', () => {
  it('きょうと同じ年なら、年を書かない。曜日は「（土）」', () => {
    const today = todayJst();
    expect(dayText('2026-12-05', today)).toBe('12月5日（土）');
    expect(dayText('2026-12-21', today)).toBe('12月21日（月）');
    expect(dayText('2026-11-02', today)).toBe('11月2日（月）');
  });

  it('きょうと年がちがえば、4けたの年を書く（先の年も、前の年も）', () => {
    const today = todayJst();
    expect(dayText('2027-02-01', today)).toBe('2027年2月1日（月）');
    expect(dayText('2025-12-20', today)).toBe('2025年12月20日（土）');
  });

  it('年をまたぐと、同じ日でも書き方が変わる（画面の日から決める）', () => {
    pin('2026-12-31T03:00:00Z');
    expect(dayText('2027-01-01', todayJst())).toBe('2027年1月1日（金）');
    pin('2027-01-01T03:00:00Z');
    expect(dayText('2027-01-01', todayJst())).toBe('1月1日（金）');
    expect(dayText('2026-12-31', todayJst())).toBe('2026年12月31日（木）');
  });

  it('きょうが読めないときは、年を書く（年を落とさない）。日付が読めなければ、そのまま', () => {
    expect(dayText('2026-12-05', '')).toBe('2026年12月5日（土）');
    expect(dayText('未定', '2026-12-05')).toBe('未定');
  });

  it('書き方の関数は時計を読まない（同じきょうなら、時計を動かしても同じ）', () => {
    const a = dayText('2027-02-01', '2026-12-05');
    pin('2031-06-01T00:00:00Z');
    expect(dayText('2027-02-01', '2026-12-05')).toBe(a);
  });
});

describe('「政策の動き」の日付：段階の線と、いつからの列', () => {
  it('段階の線：曜日は書かない。きょうと年がちがえば、年を付ける', () => {
    expect(dayPlain('2026-12-14', '2026-12-31')).toBe('12月14日');
    expect(dayPlain('2027-04-01', '2026-12-31')).toBe('2027年4月1日');
    expect(dayPlain('2026-12-14', '2027-01-01')).toBe('2026年12月14日');
    expect(dayPlain('未定', '2026-12-31')).toBe('未定');
  });

  it('いつからの列：年・月日・曜日を分けて返す。読めなければ null', () => {
    expect(dayParts('2027-04-01')).toEqual({ y: 2027, m: 4, d: 1, md: '4月1日', dow: '木' });
    expect(dayParts('2027-04')).toBeNull();
    expect(dayParts(undefined)).toBeNull();
  });
});

describe('短い形（線・印・表のます目だけ）：「12.05」「2026.12.05」「2026.04」「2027年」', () => {
  it('日：同じ年は「12.05」、ちがう年は「2026.12.05」（年は4けた）', () => {
    expect(dayCompact('2026-12-05', '2026-12-05')).toBe('12.05');
    expect(dayCompact('2026-12-05', '2027-01-14')).toBe('2026.12.05');
    expect(dayCompact('2027-02-01', '2026-12-05')).toBe('2027.02.01');
    expect(dayCompact('未定', '2026-12-05')).toBe('未定');
  });

  it('月はいつも年つき「2026.04」。範囲の終わりは「〜2026.04」と書けるように、月の形だけを返す', () => {
    expect(monthCompact('2026-04')).toBe('2026.04');
    expect(monthCompact('2025-08')).toBe('2025.08');
    expect(`〜${monthCompact('2026-04')}`).toBe('〜2026.04');
    expect(monthCompact('2026-13')).toBe('2026-13');
  });

  it('段階の線の日付：日は dayCompact、月は monthCompact', () => {
    expect(trackDate('2026-11-24', '2026-12-05')).toBe('11.24');
    expect(trackDate('2025-09-04', '2026-12-05')).toBe('2025.09.04');
    expect(trackDate('2026-06', '2026-12-05')).toBe('2026.06');
  });
});

describe('短い日付の読み上げ（予算のいまの段階）', () => {
  it('「2025.08」を小数のように読ませない。「〜」は「まで」', () => {
    const said = (today: string): string[] => ['2025.08', '2025.12.26', '〜2026.04', '2026.04.07'].map(d => spokenDay(d, today));
    expect(said('2026-12-17')).toEqual(['2025年8月', '2025年12月26日（金）', '4月まで', '4月7日（火）']);
    expect(said('2027-04-01')).toEqual(['2025年8月', '2025年12月26日（金）', '2026年4月まで', '2026年4月7日（火）']);
  });
  it('ことばは、そのまま', () => {
    expect(['いまここ', '2027年'].map(d => spokenDay(d, '2026-12-17'))).toEqual(['いまここ', '2027年']);
  });
});

describe('月と出来事の日付（文で）', () => {
  it('月：同じ年は「6月」、ちがう年は「2025年8月」', () => {
    expect(monthText('2026-06', '2026-12-05')).toBe('6月');
    expect(monthText('2025-08', '2026-12-05')).toBe('2025年8月');
    expect(monthText('いつか', '2026-12-05')).toBe('いつか');
  });

  it('日の分からないものは月まで。きょうと年がちがえば年も書く', () => {
    expect(eventDateLabel('2026-11-24', '2026-12-02')).toBe('11月24日（火）');
    expect(eventDateLabel('2025-12-20', '2026-12-02')).toBe('2025年12月20日（土）');
    expect(eventDateLabel('2026-06', '2026-12-02')).toBe('6月');
    expect(eventDateLabel('2025-08', '2026-12-02')).toBe('2025年8月');
    expect(eventDateLabel('12月下旬', '2026-12-02')).toBe('12月下旬');
  });

  it('予定の日付：データの短い形（「12.14 月」）が date と同じ日なら、date から「12月14日（月）」と書く', () => {
    expect(calendarWhen({ date: '2026-12-14', when: '12.14 月' }, '2026-12-05')).toEqual({ text: '12月14日（月）', exact: true });
    expect(calendarWhen({ date: '2026-12-14', when: '12.14' }, '2026-12-05')).toEqual({ text: '12月14日（月）', exact: true });
    expect(calendarWhen({ date: '2026-12-14' }, '2026-12-05')).toEqual({ text: '12月14日（月）', exact: true });
    expect(calendarWhen({ date: '2027-01-14', when: '1.14 木' }, '2026-12-05')).toEqual({ text: '2027年1月14日（木）', exact: true });
  });

  it('日の決まっていない予定（「12月下旬」）は、データのことばのまま。date の日とは言わない', () => {
    expect(calendarWhen({ date: '2026-12-25', when: '12月下旬' }, '2026-12-05')).toEqual({ text: '12月下旬', exact: false });
    // 短い形でも、date とちがう日なら、その日とは言わない（データのことばのまま）
    expect(calendarWhen({ date: '2026-12-14', when: '12.15 火' }, '2026-12-05')).toEqual({ text: '12.15 火', exact: false });
  });

  it('予定がいつまで「これから」か：日の決まった予定はその日、決まっていない予定は、ことばの時期の終わり', () => {
    for (const [date, when, end] of [
      ['2026-12-14', '12.14 月', '2026-12-14'],
      ['2026-12-14', '', '2026-12-14'],
      ['2026-12-25', '12月下旬', '2026-12-31'],
      ['2026-12-05', '12月上旬', '2026-12-10'],
      ['2026-12-15', '12月中旬', '2026-12-20'],
      ['2027-02-15', '2月', '2027-02-28'],
      ['2027-02-15', '例年は2月ごろ', '2027-02-28'],
      ['2026-12-28', '12月下旬〜1月上旬', '2027-01-10'],
      ['2027-01-03', '12月下旬', '2027-01-03'],
      ['2026-12-10', '2027年1月', '2027-01-31'],
      ['2026-12-15', '12月20日まで', '2026-12-20'],
      ['2026-12-15', '12月20日ごろ', '2026-12-31'],
      ['2027-04-10', '春', '2027-04-30'],
      ['2026-12-05', '日程は未公表', '2026-12-31'],
      // 並べ替えのための日より前にはならない
      ['2026-12-25', '12月中旬', '2026-12-25'],
      ['読めない', '12月下旬', '読めない']
    ] as const) {
      expect(calendarEnd({ date, when }), `${date} ${when}`).toBe(end);
      expect(serverCalendarEnd(date, when), `サーバー ${date} ${when}`).toBe(end);
    }
  });
});

describe('集めた日時：「12月5日（土）7:05（3日前）」', () => {
  it('時刻は「7:05」（時を0で埋めない）。日時は日のすぐうしろに時刻', () => {
    expect(timeText(COLLECTED)).toBe('7:05');
    expect(timeText('2026-12-05T08:30:00Z')).toBe('17:30');
    expect(timeText('いつか')).toBeNull();
    expect(dateTimeText('2026-11-24T22:08:39.861Z', '2026-12-05')).toBe('11月25日（水）7:08');
    expect(dateTimeText('2026-11-24T22:08:39.861Z', '2027-01-14')).toBe('2026年11月25日（水）7:08');
    expect(dateTimeText(undefined, '2026-12-05')).toBeNull();
    // 人が資料で確かめた日は、日だけ（「0:00 に集めた」とは言わない）
    expect(dateTimeText('2027-01-02T00:00:00+09:00', '2027-01-02')).toBe('1月2日（土）');
    expect(dateTimeText('2027-01-02T00:00:00+09:00', '2028-01-02')).toBe('2027年1月2日（土）');
  });

  it('古さ：きょう・きのう・N日前。先の日（端末の時計が、集めた日より前）には、古さを言わない', () => {
    expect(ageText('2026-12-05', '2026-12-05')).toBe('きょう');
    expect(ageText('2026-12-04', '2026-12-05')).toBe('きのう');
    expect(ageText('2026-12-02', '2026-12-05')).toBe('3日前');
    expect(ageText('2026-12-06', '2026-12-05')).toBeNull();
    // 集めた日時は、そのまま書く。画面の日より先の日を「きょう」とは言わない
    expect(collectedText(COLLECTED, '2026-12-04')).toBe('12月5日（土）7:05');
    expect(collectedParts(COLLECTED, '2026-12-04')).toEqual({ day: '12月5日（土）', time: '7:05', age: null });
    expect(ageText('x', '2026-12-05')).toBeNull();
  });

  it('集めたその日は「（きょう）」', () => {
    expect(collectedText(COLLECTED, todayJst())).toBe('12月5日（土）7:05（きょう）');
  });

  it('時計を3日すすめると「（3日前）」', () => {
    pin('2026-12-08T03:00:00Z');
    expect(collectedText(COLLECTED, todayJst())).toBe('12月5日（土）7:05（3日前）');
    expect(collectedParts(COLLECTED, todayJst())).toEqual({ day: '12月5日（土）', time: '7:05', age: '3日前' });
  });

  it('時計を40日すすめると、年が変わって「2026年12月5日（土）7:05（40日前）」', () => {
    pin('2027-01-14T03:00:00Z');
    expect(collectedText(COLLECTED, todayJst())).toBe('2026年12月5日（土）7:05（40日前）');
  });

  it('きのうは「（きのう）」。読めない日時は null', () => {
    pin('2026-12-06T03:00:00Z');
    expect(collectedText(COLLECTED, todayJst())).toBe('12月5日（土）7:05（きのう）');
    expect(collectedText('', todayJst())).toBeNull();
    // 日だけが分かっている記録：かっこを、2つ続けない
    expect(['2027-01-02', '2027-01-03', '2027-01-06', '2027-01-01'].map(day => collectedText('2027-01-02T00:00:00+09:00', day))).toEqual(['1月2日（土）・きょう', '1月2日（土）・きのう', '1月2日（土）・4日前', '1月2日（土）']);
    expect(collectedText('いつか', todayJst())).toBeNull();
  });
});

describe('年度：「令和8年度」、西暦を添えて「令和8年度（2026年度）」', () => {
  it('令和・平成・昭和と、元年', () => {
    expect(fyLabel(2026)).toBe('令和8年度');
    expect(fyLabel(2019)).toBe('令和元年度');
    expect(fyLabel(2018)).toBe('平成30年度');
    expect(fyLabel(2017)).toBe('平成29年度');
    expect(fyLabel(1989)).toBe('平成元年度');
    expect(fyLabel(1988)).toBe('昭和63年度');
    // 元号で書けない年・整数でない年は、西暦のまま
    expect(fyLabel(1900)).toBe('1900年度');
    expect(fyLabel(2026.5)).toBe('2026.5年度');
  });

  it('その日の年度は、4月から。読めない日は null', () => {
    const day = (d: string) => fyOf(d);
    expect(['2026-04-01', '2026-12-17', '2027-01-01', '2027-03-31'].map(day)).toEqual([2026, 2026, 2026, 2026]);
    expect(['2027-04-01', '2029-04-01'].map(day)).toEqual([2027, 2029]);
    expect([null, undefined, '', '2027-04', 'きょう'].map(x => fyOf(x))).toEqual([null, null, null, null, null]);
  });

  it('西暦を添えた形', () => {
    expect(fyFull(2026)).toBe('令和8年度（2026年度）');
    expect(fyFull(2017)).toBe('平成29年度（2017年度）');
    expect(fyWest(2026)).toBe('（2026年度）');
    // 元号の無い年は、もう西暦なので添えない
    expect(fyFull(1900)).toBe('1900年度');
    expect(fyWest(1900)).toBe('');
  });
});

describe('締切：「締切 12月21日（月）・あと16日」', () => {
  it('これからのものだけ「あとN日」で出す', () => {
    const today = todayJst();
    expect(deadlineLabel('2026-12-21', today)).toBe('締切 12月21日（月）・あと16日');
    expect(deadlineLabel('2026-12-06', today)).toBe('締切 12月6日（日）・あと1日');
    expect(deadlineLabel('2026-12-05', today)).toBe('締切 12月5日（土）・きょうまで');
    expect(deadlineLabel('2026-12-04', today)).toBeNull();
    expect(deadlineLabel(undefined, today)).toBeNull();
    expect(deadlineLabel('12月中', today)).toBeNull();
    expect(daysLeft('2026-12-04', today)).toBeNull();
    expect(daysLeft('2026-12-05', today)).toBe(0);
  });

  it('年をまたぐ締切は、年も書く', () => {
    expect(deadlineLabel('2027-01-29', '2026-11-25')).toBe('締切 2027年1月29日（金）・あと65日');
    expect(deadlineLabel('2031-01-21', '2026-11-25')).toBe('締切 2031年1月21日（火）・あと1518日');
    expect(untilLabel('2026-12-31', '2026-11-25')).toBe('12月31日（木）・あと36日');
  });

  it('残りのことば', () => {
    expect(leftText(12)).toBe('あと12日');
    expect(leftText(0)).toBe('きょうまで');
    expect(leftText(-3)).toBe('締切を過ぎました');
  });
});

describe('2けたの年を書かない', () => {
  it('どのきょう・どの日付でも、書いた形に2けたの年（「25.08」「26.04.07」「27年」）が出ない', () => {
    const days = ['2025-08-08', '2025-12-26', '2026-04-07', '2026-12-05', '2027-01-01', '2027-02-01', '2031-01-21'];
    const months = ['2025-08', '2026-04', '2027-03'];
    const todays = ['2025-12-31', '2026-12-05', '2027-01-14'];
    for (const today of todays) {
      const out = [
        ...days.flatMap(d => [dayText(d, today), dayCompact(d, today), eventDateLabel(d, today), trackDate(d, today), deadlineLabel(d, today) ?? '']),
        ...months.flatMap(m => [monthText(m, today), monthCompact(m), trackDate(m, today)]),
        collectedText(COLLECTED, today) ?? '',
        fyFull(2026),
        fyFull(2017)
      ];
      for (const s of out) expect(s, `${today}：${s}`).not.toMatch(TWO_DIGIT_YEAR);
    }
  });

  it('この確かめは、むかしの形（「25.08」「26.04.07」「〜26.04」「27年」）を見つける', () => {
    for (const s of ['25.08', '25.12.26', '〜26.04', '26.04.07', '27年']) expect(s).toMatch(TWO_DIGIT_YEAR);
    for (const s of ['12.05', '2026.12.05', '2026.04', '2027年', '令和8年度', '令和10年']) expect(s).not.toMatch(TWO_DIGIT_YEAR);
  });

  it('お金の流れの段階の線（data/budget/fy2026.json の life。手で書いた日付）は、決まりの短い形（「2025.08」「2025.12.26」「〜2026.04」「2027年」）か、ことば', () => {
    // 日付は財務省「令和８年度予算」のページ（概算要求 令和7年8月、政府案 令和7年12月26日、成立 令和8年4月7日）と docs/budget-sources.md による
    const file = JSON.parse(readFileSync(new URL('../../../data/budget/fy2026.json', import.meta.url), 'utf8')) as { life: { k: string; d: string }[] };
    expect(file.life.length).toBeGreaterThan(0);
    for (const s of file.life) {
      expect(s.d, s.k).not.toMatch(TWO_DIGIT_YEAR);
      expect(s.d, s.k).toMatch(/^〜?\d{4}\.(?:0[1-9]|1[0-2])(?:\.(?:0[1-9]|[12]\d|3[01]))?$|^\d{4}年$|^[^\d]+$/);
    }
    expect(file.life.map(s => s.d)).toContain('2026.04.07');
  });
});

describe('AIのサーバーの文も同じ形', () => {
  it('サーバーの文の日付（server/src/text.ts の dayText・calendarWhenText）は、画面の dayText・calendarWhen と同じ文字', () => {
    const days = ['2025-12-26', '2026-01-01', '2026-02-28', '2026-12-05', '2026-12-31', '2027-01-07', '2027-02-01', '2028-02-29'];
    for (const today of ['2026-12-05', '2027-01-14', '']) {
      for (const d of days) expect(serverDayText(d, today), `${today}：${d}`).toBe(dayText(d, today));
      for (const c of [
        { date: '2026-12-14', when: '12.14 月' },
        { date: '2026-12-15', when: '12/15' },
        { date: '2027-01-05', when: '' },
        { date: '2026-12-25', when: '12月下旬' }
      ])
        expect(serverCalendarWhen(c.date, c.when, today), `${today}：${c.when}`).toBe(calendarWhen(c, today).text);
    }
  });
});

describe('文が言っている期間が、まだ終わっていないか', () => {
  it('終わりの日まで。終わりの日に年が無ければ、始まりの日のあとの、その日', () => {
    const T = '申請の受付は2027年1月15日から3月31日までです';
    expect(['2026-12-30', '2027-01-15', '2027-03-31', '2027-04-01'].map(d => spanAhead(T, d))).toEqual([true, true, true, false]);
    expect(['2027-02-10', '2027-02-11'].map(d => spanAhead('2026年12月1日（火）から2月10日（水）まで', d))).toEqual([true, false]);
    expect(['2029-03-31', '2029-04-01'].map(d => spanAhead('2027年4月1日から2029年3月31日までは1%', d))).toEqual([true, false]);
  });

  it('始まりの日や、終わりの日だけの文は、期間に数えない', () => {
    for (const t of ['2027年1月7日17時までに出せるか', '2027年4月1日から', '2025年10月から2026年9月までのうち3か月', '']) expect(spanAhead(t, '2025-01-01'), t).toBe(false);
  });
});

describe('ウォッチで使う日付', () => {
  it('n日あと・前（月と年をまたぐ）', () => {
    expect(addDays('2026-12-10', -14)).toBe('2026-11-26');
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('未定', 1)).toBe('未定');
  });

  it('日時が日本時間で何日か', () => {
    expect(jstDayOf('2026-11-24T23:00:00.000Z')).toBe('2026-11-25');
    expect(jstDayOf('2026-11-24T14:59:59.000Z')).toBe('2026-11-24');
    expect(jstDayOf('きのう')).toBeNull();
    expect(jstDayOf(null)).toBeNull();
  });

  it('扱えない遠い日時（保存の値がこわれた・手で書きかえた）は、止まらずに「読めない」とする', () => {
    // JavaScript の日時のいちばん遠い時刻。日本時間に直すと日時の外に出る
    const edge = '+275760-09-13T00:00:00.000Z';
    expect(Date.parse(edge)).toBe(8.64e15);
    expect(isUsableIso(edge)).toBe(false);
    expect(jstDayOf(edge)).toBeNull();
    expect(stampJst(edge)).toBeNull();
    expect(dateTimeText(edge, '2026-12-05')).toBeNull();
    expect(collectedText(edge, '2026-12-05')).toBeNull();
    expect(jstDayOf('-271821-04-20T00:00:00.000Z')).toBeNull();
    // 年が4けたでない日時は、ほかの日付と文字でくらべられないので、扱わない
    expect(isUsableIso('+010000-01-01T00:00:00.000Z')).toBe(false);
    expect(jstDayOf('+010000-01-01T00:00:00.000Z')).toBeNull();
    expect(isUsableIso('9999-12-31T14:59:59.999Z')).toBe(true);
    expect(jstDayOf('9999-12-31T14:59:59.999Z')).toBe('9999-12-31');
    expect(isUsableIso('9999-12-31T15:00:00.000Z')).toBe(false);
    expect(isUsableIso('2026-12-03T01:00:00.000Z')).toBe(true);
    expect(isUsableIso('')).toBe(false);
    expect(isUsableIso('いつか')).toBe(false);
    expect(isUsableTime(Number.NaN)).toBe(false);
    expect(isUsableTime(Number.POSITIVE_INFINITY)).toBe(false);
    // 日数を足して範囲の外に出るときは、そのまま返す（止まらない）
    expect(addDays('9999-12-31', 1)).toBe('9999-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-03', 1e12)).toBe('2026-12-03');
  });
});
