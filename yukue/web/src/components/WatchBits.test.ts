import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { matter } from '../test/fixtures.ts';
import { AI_ARRANGED, AI_ARRANGED_TEXT } from '../lib/aiMark.ts';
import { AiTag } from './UpdateBits.tsx';
import { OpenPoints } from './WatchBits.tsx';

describe('まだ決まっていないことの一覧（OpenPoints）の、AIが整理した点の札', () => {
  const m = matter({
    id: 'm:test',
    open: [
      { q: '人が整理した点', s: '人の点', at: 1, basis: 'said', quote: '未定とした', by: 'curated' },
      { q: 'AIが整理した点', s: 'AIの点', at: 1, basis: 'silent', by: 'ai' }
    ]
  });
  // 文節の切れ目（components/Kit.tsx の Ja が置く <wbr> と <ja-t>）は、くらべる前に外す
  const items = (): string[] => renderToStaticMarkup(createElement(OpenPoints, { m })).replace(/<wbr\/?>|<\/?ja-t>/g, '').split('</li>');

  it('札は、段階の線と同じ共通の札（AiTag の arranged）。ことばは1つの定数（AI_ARRANGED）から。点の名前のすぐあとで、札の説明へのリンク', () => {
    const shared = renderToStaticMarkup(createElement(AiTag, { arranged: true, link: true }));
    expect(shared).toBe(
      `<a class="up-ai up-ai-l" href="#about/about-rules" title="AIが、発表のページと資料から整理した点です" aria-label="${AI_ARRANGED}：AIが、発表のページと資料から整理した点です。札の説明を開きます">${AI_ARRANGED}</a>`
    );
    const [human, ai] = items();
    expect(ai).toContain(`<b>AIが整理した点</b>${shared}`);
    // 人が整理した点には、札を付けない
    expect(human).not.toContain('up-ai');
    expect(human).not.toContain(AI_ARRANGED);
  });

  it('文の中で添える形（チャットの行、段階の線の札の押す前に出る文と読み上げの名前）も、同じ定数から', () => {
    expect(AI_ARRANGED).toBe('AIが整理');
    expect(AI_ARRANGED_TEXT).toBe(`（${AI_ARRANGED}）`);
  });
});
