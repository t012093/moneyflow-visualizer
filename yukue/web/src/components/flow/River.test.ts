import { createElement as h } from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('River（電話の幅）', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('えらんだ使いみちの内訳：名前（h3）の前に、読み上げだけの見出し（h2）がある', () => {
    vi.stubGlobal('window', { innerWidth: 390 });
    const parts = [{ id: 'p1', name: '年金', oku: 139_000 }, { id: 'p2', name: '医療', oku: 127_000 }];
    const narrow = html(h(River, { sources: m.sources, uses: m.uses, total: m.total, chosen: m.largest, onPick: () => undefined, parts, partsTitle: '社会保障の内訳' }, h('h1', null, '見出し')));
    expect([...narrow.matchAll(/<(h[1-6])[^>]*>([^<]*)/g)].map(x => `${x[1]} ${x[2]}`)).toEqual(['h1 見出し', 'h2 社会保障の内訳', 'h3 年金', 'h3 医療']);
    expect(narrow).toContain('<h2 class="sr">');
  });
});
