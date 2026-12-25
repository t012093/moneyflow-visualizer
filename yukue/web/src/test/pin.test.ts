/** ブラウザーの確かめの「いま」（scripts/lib/pin.cjs）。集めた時刻が夕方や夜でも、締切の時刻をまたいだ日から始めない */
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

interface Files {
  updates?: { generatedAt: string; items?: { deadline?: string; deadlineTime?: string }[] } | null;
  jgrants?: { generatedAt: string; items?: { end?: string; endTime?: string }[] } | null;
  run?: { finishedAt: string } | null;
  programs?: { deadline?: string; statusText: string }[] | null;
}
const { pinOf, pinFrom } = createRequire(import.meta.url)('../../scripts/lib/pin.cjs') as {
  pinOf: (files: Files) => number | null;
  pinFrom: (read: (file: string) => unknown) => Promise<number | null>;
};

/** 日本時間で書いた形（YYYY-MM-DD HH:MM） */
const jst = (ms: number | null): string => (ms === null ? '' : new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' '));
const at = (iso: string): Files => ({ updates: { generatedAt: iso } });
const until15 = [{ deadline: '2026-12-25', statusText: '受付中 ・ 2026年12月25日 15時まで' }];

it('集めたデータのいちばん新しい日時の1分あと', () => {
  expect(jst(pinOf({ ...at('2026-12-17T04:30:00+09:00'), run: { finishedAt: '2026-12-17T04:33:10+09:00' } }))).toBe('2026-12-17 04:34');
});
it('日本時間の23時をすぎるときは、次の日の9時', () => {
  expect(jst(pinOf(at('2026-12-31T22:58:00+09:00')))).toBe('2026-12-31 22:59');
  expect(jst(pinOf(at('2026-12-31T22:59:30+09:00')))).toBe('2027-01-01 09:00');
});
it('その日が締切の制度の、締切の時刻をもう過ぎているか、1時間のうちに過ぎるときも、次の日の9時', () => {
  expect(jst(pinOf({ ...at('2026-12-25T06:17:00+09:00'), programs: until15 }))).toBe('2026-12-25 06:18');
  expect(jst(pinOf({ ...at('2026-12-25T13:58:59+09:00'), programs: until15 }))).toBe('2026-12-25 13:59');
  expect(jst(pinOf({ ...at('2026-12-25T13:59:00+09:00'), programs: until15 }))).toBe('2026-12-26 09:00');
  expect(jst(pinOf({ ...at('2026-12-25T18:20:00+09:00'), programs: until15 }))).toBe('2026-12-26 09:00');
  expect(jst(pinOf({ ...at('2026-12-24T18:20:00+09:00'), programs: until15 })), '締切の前の日の夕方は、そのまま').toBe('2026-12-24 18:21');
});
it('Jグランツの補助金（endTime）と、集めた公募（deadlineTime）の時刻も同じに見る。時刻の無い締切と、その日の終わりまでの締切では、動かさない', () => {
  const evening = '2026-12-25T18:20:00+09:00';
  const day = '2026-12-25';
  expect(jst(pinOf({ ...at(evening), jgrants: { generatedAt: evening, items: [{ end: day, endTime: '17:00' }] } }))).toBe('2026-12-26 09:00');
  expect(jst(pinOf({ updates: { generatedAt: evening, items: [{ deadline: day, deadlineTime: '12:00' }] } }))).toBe('2026-12-26 09:00');
  expect(jst(pinOf({ ...at(evening), jgrants: { generatedAt: evening, items: [{ end: day }, { end: day, endTime: '23:59' }, { end: '2026-12-28', endTime: '17:00' }] } }))).toBe('2026-12-25 18:21');
});
it('次の日の10時までに閉まるものがあれば、いちばん早いものの1時間前（日付は変わらない）', () => {
  const evening = '2026-12-25T18:20:00+09:00';
  const next = (...times: string[]): string =>
    jst(pinOf({ ...at(evening), programs: until15, jgrants: { generatedAt: evening, items: times.map(endTime => ({ end: '2026-12-26', endTime })) } }));
  expect(next('17:00')).toBe('2026-12-26 09:00');
  expect(next('17:00', '09:00')).toBe('2026-12-26 08:00');
  expect(next('00:30')).toBe('2026-12-26 00:00');
});
it('日時の書かれたデータが無ければ、決めない', () => {
  expect(pinOf({ updates: null, programs: until15 })).toBeNull();
});
it('読めないファイルがあっても、読めたものから決める', async () => {
  const pin = await pinFrom(f => {
    if (f === 'updates/latest.json') return { generatedAt: '2026-12-25T18:20:00+09:00' };
    if (f === 'programs/curated.json') return until15;
    throw new Error('読めません');
  });
  expect(jst(pin)).toBe('2026-12-26 09:00');
});
