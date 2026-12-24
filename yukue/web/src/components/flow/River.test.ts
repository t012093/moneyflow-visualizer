import { createElement as h } from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { budget } from '../../test/fixtures.ts';
import { moneyModel } from '../../lib/homeMoney.ts';
import { River } from './River.tsx';

const m = moneyModel(budget);
const river = html(h(River, { sources: m.sources, uses: m.uses, total: m.total, chosen: m.largest, onPick: () => undefined, idOf: id => `hu-${id}` }, h('h1', null, '見出し')));

describe('River（川の絵）', () => {
  it('見出しと文は、金額や使いみちのボタンより先に読まれる', () => {
    const at = river.indexOf('見出し');
    expect(at).toBeGreaterThan(-1);
    for (const later of ['class="fl-total"', 'id="hu-', 'aria-label="お金の出どころ"']) expect(river.indexOf(later), later).toBeGreaterThan(at);
  });

  it('使いみちのボタンには、もどったときにフォーカスを返せる id がある。えらんだものだけが押された形', () => {
    const buttons = [...river.matchAll(/<button[^>]*class="fl-use"[^>]*>/g)].map(x => x[0]);
    expect(buttons.map(b => /id="([^"]+)"/.exec(b)?.[1])).toEqual(m.uses.map(u => `hu-${u.id}`));
    expect(buttons.filter(b => b.includes('aria-pressed="true"'))).toHaveLength(1);
  });
});
