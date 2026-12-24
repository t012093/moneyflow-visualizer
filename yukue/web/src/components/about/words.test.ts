import { describe, expect, it } from 'vitest';
import type { CollectionGroup, CollectionStatus } from '../../lib/about.ts';
import { failText, heldFigure, kindsText } from './words.ts';

const status = (over: Partial<CollectionStatus> = {}): CollectionStatus => ({ groups: [], sources: 24, failing: 0, kinds: { rss: 0, api: 0, html: 0, file: 0 } as CollectionStatus['kinds'], loading: false, unread: [], ...over });

describe('集められなかった情報源の1文', () => {
  it('1つでも集められていなければ、その数と、わけのある所', () => {
    expect(failText(status({ failing: 1 }), null)).toBe('1つ。わけと、発表元のページは、下の「情報源ごとの記録を見る」を開くと出ます。');
    expect(failText(status({ failing: 1 }), null, ['国税庁 新着情報'])).toBe('1つ（国税庁 新着情報）。わけと、発表元のページは、下の「情報源ごとの記録を見る」を開くと出ます。');
    expect(failText(status({ failing: 4 }), null, ['あ', 'い', 'う', 'え'])).toBe('4つ。わけと、発表元のページは、下の「情報源ごとの記録を見る」を開くと出ます。');
    expect(failText(status({ failing: 1200 }), 'ほかの1つは、定例の発表しか届いていません')).toContain('1,200個。');
  });
  it('読めていない記録があるあいだは、「どれも集められています」と言い切らない', () => {
    expect(failText(status(), null)).toBe('どれも集められています。');
    expect(failText(status({ loading: true }), null)).toBe('もう1つの記録を読み込んでいます…');
    expect(failText(status({ unread: [{} as CollectionGroup] }), null)).toBe('読めた記録の中では、どれも集められています。');
  });
});

describe('載せている数', () => {
  it('数が無ければ、0 と言わずに、わけを言う。読めなかったときだけ、読み直せる', () => {
    const retry = (): void => undefined;
    expect(heldFigure({ state: 'ready', report: null }, 0)).toEqual({ n: 0, none: null });
    expect(heldFigure({ state: 'loading', report: null }, null).none?.text).toBe('数を読み込んでいます…');
    expect(heldFigure({ state: 'failed', report: null, retry }, null).none).toEqual({ text: '数を読み込めませんでした。', retry });
    expect(heldFigure({ state: 'absent', report: null, retry }, null).none).toEqual({ text: 'まだ集めていません。' });
    expect(heldFigure({ state: 'ready', report: null }, null).none?.text).toBe('数は、収集の記録にありません。');
  });
});

describe('集め方ごとの数', () => {
  it('0 の集め方は言わない。数は、前のことばから離れない', () => {
    const kinds = Object.fromEntries(Object.keys(status().kinds).map((k, i) => [k, i === 0 ? 13 : i === 1 ? 2 : 0])) as CollectionStatus['kinds'];
    expect(kindsText(kinds).split('・')).toHaveLength(2);
    expect(kindsText(kinds)).toMatch(/^集め方：.+\u00a013・.+\u00a02$/);
    expect(kindsText(status().kinds)).toBe('');
  });
});
