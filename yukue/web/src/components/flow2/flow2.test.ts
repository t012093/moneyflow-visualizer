import { readFileSync } from 'node:fs';
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { MattersFile } from '../../types.ts';
import { addDays } from '../../test/days.ts';
import { billLines, type Gate } from '../../lib/flow2/bills.ts';
import { fallLayout } from '../../lib/flow2/fall.ts';
import { gatesLayout } from '../../lib/flow2/gates.ts';
import { Fall } from './Fall.tsx';
import { Gates } from './Gates.tsx';
import { Turn } from './Turn.tsx';
import { Waves } from './Waves.tsx';

const T = '2026-12-23';
const file = JSON.parse(readFileSync(new URL('../../../../data/matters.json', import.meta.url), 'utf8')) as MattersFile;
const bills = billLines(file.items, T);
const none = (): void => undefined;
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;
const grants = (n: number): { id: string; end: string }[] => Array.from({ length: n }, (_, i) => ({ id: `g${i}`, end: addDays(T, i % 90) }));
const fall = (n: number, open = false): string => html(h(Fall, { layout: fallLayout(grants(n), T), open, onOpen: none, children: (g): ReactNode => h('ul', null, g.ids.map(id => h('li', { key: id }, id))) }));
const gates = (list: typeof bills, chosen: string | null, open: readonly Gate[] = []): string =>
  html(h(Gates, { layout: gatesLayout(list, chosen), chosen, onChoose: none, open: new Set(open), onOpen: none, children: b => h('a', { href: b.link?.url }, '経過を見る') }));

describe('ホームの線の絵', () => {
  it('何も無いときは、何も描かない', () => {
    expect(fall(0)).toBe('');
    expect(gates([], null)).toBe('');
    expect(html(h(Turn, { items: [], today: T }))).toBe('');
    expect(html(h(Waves, { sources: [] }))).toBe('');
  });

  it('絵は読み上げに出さず、色の値も style 要素も書かない', () => {
    const all = [fall(200), gates(bills, bills[0]?.id ?? null), html(h(Turn, { items: [{ id: 'a', date: '2026-12-14', name: '題' }], today: T })), html(h(Waves, { sources: [{ id: 'a', ok: true }] }))].join('');
    expect(count(all, /<svg /g)).toBe(count(all, /<svg [^>]*aria-hidden="true"/g));
    expect(all).not.toMatch(/<style|(?:stroke|fill)="|#[0-9a-f]{6}|rgb\(|NaN|undefined/);
  });

  it('補助金：どの列の中身も、開く前から本文の中にある', () => {
    const near = fallLayout(grants(200), T).near;
    const s = fall(200);
    for (const id of near.flatMap(g => g.ids)) expect(s).toContain(`<li>${id}</li>`);
    expect(s).toContain('件を見る</button>');
    expect(fall(200, true)).toContain('is-open');
  });

  it('法案：どの法案も押せて、えらんだ1件だけが押された形になり、経過が出る', () => {
    const b = bills.find(x => x.events.length > 2);
    if (!b) throw new Error('経過のある法案が無い');
    const s = gates(bills, b.id, [0, 1, 2, 3]);
    expect(count(s, /class="f2-bill"/g)).toBe(bills.length);
    expect(count(s, /aria-pressed="true"/g)).toBe(2); // 広い画面と細い画面に1つずつ
    expect(count(s, /経過を見る/g)).toBe(2);
    for (const x of bills) expect(s).toContain(`${x.title}：`);
    expect(gates(bills, null)).not.toContain('経過を見る');
  });

  it('法案：ボタンの id は、広い画面の名前と細い画面の行で別（どちらも、もどったときにフォーカスを返せる）', () => {
    const s = html(h(Gates, { layout: gatesLayout(bills, null), chosen: null, onChoose: none, idOf: (id, wide) => `${wide ? 'w' : 'n'}-${id}`, open: new Set<Gate>([0, 1, 2, 3]), onOpen: none }));
    const ids = [...s.matchAll(/<button[^>]* id="([^"]+)"/g)].map(x => x[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of bills) expect(ids).toEqual(expect.arrayContaining([`w-${b.id}`, `n-${b.id}`]));
  });

  it('色を強制する表示では、縦書きの名前の色を自動で置きかえさせない（Chromium が落ちるため）', () => {
    const css = readFileSync(new URL('../../styles/drawings2.css', import.meta.url), 'utf8');
    const forced = css.slice(css.indexOf('@media (forced-colors:active)'));
    expect(css).toContain('text-combine-upright');
    expect(forced).toContain('.f2-bill{forced-color-adjust:none}');
  });

  it('新しい動き：日付は1つの time で、年が違えば年も出す', () => {
    const s = html(h(Turn, { today: T, items: [{ id: 'a', date: '2026-12-14', name: '題', sub: '説明' }, { id: 'b', date: '2025-01-08', name: '前の年' }] }));
    const text = [...s.matchAll(/<time dateTime="[^"]+">(.*?)<\/time>/gi)].map(m => (m[1] ?? '').replace(/<[^>]+>/g, ''));
    expect(text).toEqual(['12月14日（月）', '2025年1月8日（水）']);
    expect(count(s, /<p>/g)).toBe(1);
  });

  it('波：情報源ごとに1本、取れなかったものは点線', () => {
    const s = html(h(Waves, { sources: Array.from({ length: 22 }, (_, i) => ({ id: `s${i}`, ok: i !== 14 })), chosen: 's3' }));
    expect([count(s, /<path /g), count(s, /is-off/g), count(s, /is-on/g)]).toEqual([22, 1, 1]);
  });
});
