import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Sure, SURE_WAIT, surePress } from './Sure.tsx';

describe('もとに戻せないことの前の確かめ（Sure）', () => {
  it('1回めの続きの押し（ダブルクリック・すぐの2度押し）では動かず、読んでからの1回で動く', () => {
    expect(surePress(2, 150)).toBe(false); // ダブルクリックの2回め
    expect(surePress(3, SURE_WAIT + 1)).toBe(false); // つづけて押している
    expect(surePress(1, 400)).toBe(false); // ふるえて、少しずれて押した
    expect(surePress(0, 50)).toBe(false); // キーボードの2度押し
    expect(surePress(1, SURE_WAIT)).toBe(true);
    expect(surePress(0, 2000)).toBe(true);
  });

  it('何が起きるかの1行が、2つのボタンの説明になる。お知らせの欄にはしない（1回だけ読まれるように）', () => {
    const line = 'ウォッチを、すべて消します。もとに戻せません。';
    const out = renderToStaticMarkup(createElement(Sure, { line, yes: 'すべて消す', label: '消す前の確認', back: 'b', onYes: () => {}, onNo: () => {} }));
    const id = /<p[^>]* id="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain('role="group" aria-label="消す前の確認"');
    expect(out.split(`aria-describedby="${id}"`)).toHaveLength(3);
    expect(out).not.toMatch(/role="(?:status|alert)|aria-live/);
    expect(out.replace(/<[^>]+>/g, '')).toBe(`${line}すべて消すやめる`);
  });
});
