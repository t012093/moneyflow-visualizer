import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { matter } from '../test/fixtures.ts';
import { AI_ARRANGED, AI_ARRANGED_TEXT, AiTag } from './UpdateBits.tsx';
import { OpenPoints } from './WatchBits.tsx';

describe('まだ決まっていないことの一覧（OpenPoints）の、AIが整理した点の札', () => {
  const m = matter({
    id: 'm:test',
    open: [
      { q: '人が整理した点', s: '人の点', at: 1, basis: 'said', quote: '未定とした', by: 'curated' },
      { q: 'AIが整理した点', s: 'AIの点', at: 1, basis: 'silent', by: 'ai' }
    ]
  });
  const items = (): string[] => renderToStaticMarkup(createElement(OpenPoints, { m })).split('</li>');

  it('札は、段階の線と同じ共通の札（AiTag の arranged）。ことばは1つの定数（AI_ARRANGED）から', () => {
    const shared = renderToStaticMarkup(createElement(AiTag, { arranged: true }));
    expect(shared).toBe(`<span class="tag up-ai" title="AIが、発表のページと資料から整理した点です">${AI_ARRANGED}</span>`);
    const [human, ai] = items();
    expect(ai).toContain(shared);
    // 人が整理した点には、札を付けない
    expect(human).not.toContain('up-ai');
    expect(human).not.toContain(AI_ARRANGED);
  });

  it('文の中で添える形（チャットの行、段階の線の札の押す前に出る文と読み上げの名前）も、同じ定数から', () => {
    expect(AI_ARRANGED).toBe('AIが整理');
    expect(AI_ARRANGED_TEXT).toBe(`（${AI_ARRANGED}）`);
  });
});
