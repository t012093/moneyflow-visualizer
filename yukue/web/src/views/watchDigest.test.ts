import { describe, expect, it } from 'vitest';
import { digestNews, type DigestShown } from './WatchView.tsx';

/** 締切の行（lib/watch.ts の summarizeWatch が作る形のうち、読み上げを決めるのに見るところ） */
const row = (key: string, text: string, of = `「${key}」の締切`) => ({ key, text, of });
/** 読む人が置いたもの。中身は見ず、置いたものが変わった（別の配列になった）かだけを見る */
const w = { matters: [], conds: [], deadlines: [] };
const shown = (rows: DigestShown['rows'], over: Partial<DigestShown> = {}): DigestShown => ({ rows, unsure: false, w, ...over });

describe('「前回からの変化」に、読み上げることが起きたか（digestNews）', () => {
  it('日付が変わって、行がふえた', () => {
    expect(digestNews(shown([]), shown([row('a', '締切が近づいています（あと14日）')]))).toBe(true);
  });

  it('数は同じでも、行の文が変わった（「あと1日」が「きょうが締切です」になった）', () => {
    expect(digestNews(shown([row('a', '締切が近づいています（あと1日）')]), shown([row('a', 'きょうが締切です')]))).toBe(true);
    // 2行目（どの締切・案件のことか）が変わったときも
    expect(digestNews(shown([row('a', 'きょうが締切です', '前の題')]), shown([row('a', 'きょうが締切です', '新しい題')]))).toBe(true);
  });

  it('数は同じでも、1つ消えて、別の1つがふえた（締切が過ぎ、ほかの締切が14日以内に入った）', () => {
    expect(digestNews(shown([row('a', 'きょうが締切です')]), shown([row('b', '締切が近づいています（あと14日）')]))).toBe(true);
  });

  it('行が減っただけ・並びが変わっただけ・何も変わらないときは、言わない', () => {
    const a = row('a', 'きょうが締切です');
    const b = row('b', '締切が近づいています（あと3日）');
    expect(digestNews(shown([a, b]), shown([b]))).toBe(false);
    expect(digestNews(shown([a]), shown([]))).toBe(false);
    expect(digestNews(shown([a, b]), shown([{ ...b }, { ...a }]))).toBe(false);
    expect(digestNews(shown([a]), shown([{ ...a }]))).toBe(false);
  });

  it('読む人が置いたものが変わったとき（足した・やめた・ほかのタブで変えた）は、行が変わっても言わない', () => {
    const rows = [row('a', 'きょうが締切です')];
    for (const key of ['matters', 'conds', 'deadlines'] as const) expect(digestNews(shown([]), shown(rows, { w: { ...w, [key]: [] } }))).toBe(false);
  });

  it('要るファイルが届いて、言い切れるようになったら、変化が無くても言う。まだ言い切れないあいだは言わない', () => {
    expect(digestNews(shown([], { unsure: true }), shown([]))).toBe(true);
    expect(digestNews(shown([], { unsure: true }), shown([row('a', 'きょうが締切です')]))).toBe(true);
    expect(digestNews(shown([], { unsure: true }), shown([row('a', 'きょうが締切です')], { unsure: true }))).toBe(false);
    expect(digestNews(shown([]), shown([row('a', 'きょうが締切です')], { unsure: true }))).toBe(false);
  });
});
