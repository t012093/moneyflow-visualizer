import { describe, expect, it } from 'vitest';
import type { Lazy } from '../data/lazy.ts';
import { TERMS, heldFailure, isCut, termText } from './RsBits.tsx';

describe('たたんだ名前が切れているか（isCut）', () => {
  it('字の形が行の箱から数pxはみ出すだけ（1行・2行・3行の名前）では、切れていない', () => {
    // 実際に測った値：390px の1行（33 / 31）、2行（64 / 62）、1440px の2行（85 / 83）、3行（95 / 94）。行の高さは 31.2px と 41.6px
    expect(isCut(33, 31, 31.2)).toBe(false);
    expect(isCut(64, 62, 31.2)).toBe(false);
    expect(isCut(85, 83, 41.6)).toBe(false);
    expect(isCut(95, 94, 31.2)).toBe(false);
  });

  it('4行目からが隠れている（こえる分が1行の高さ）なら、切れている', () => {
    expect(isCut(126, 94, 31.2)).toBe(true);
    expect(isCut(94 + 16, 94, 31.2)).toBe(true);
  });

  it('こえる分がちょうど行の高さの半分なら、まだ切れていないとする', () => {
    expect(isCut(94 + 15.6, 94, 31.2)).toBe(false);
  });

  it('行の高さが読めないとき（0・NaN）は、1px より多くこえたら切れているとする', () => {
    expect(isCut(33, 31, Number.NaN)).toBe(true);
    expect(isCut(32, 31, 0)).toBe(false);
  });
});

describe('公式のことばの説明（termText）', () => {
  it('主要経費・予算事業IDは、決まった1つの説明', () => {
    expect(termText('mainCost')).toBe(TERMS.mainCost.text);
    expect(termText('mainCost')).toContain('主要経費別分類');
    expect(termText('projectId')).toContain('年度をまたいで同じ事業をつなぐ');
  });

  it('実施方法は、この事業にあてはまる値の説明だけを、シートの欄の名前のあとに続ける', () => {
    const t = termText('methods', ['直接実施', '補助']);
    expect(t.startsWith('レビューシートの「実施方法」の欄です。')).toBe(true);
    expect(t).toContain('直接実施：府省が自ら行う事業です（直轄の事業や調査・研究など。委託や請負の契約で行うものも含みます）。');
    expect(t).toContain('補助：補助金や交付金を出す事業です。');
    expect(t).not.toContain('負担：');
    expect(t.indexOf('直接実施：')).toBeLessThan(t.indexOf('補助：'));
  });

  it('データにある実施方法の値には、どれも説明がある', () => {
    for (const m of ['直接実施', '補助', '負担', '交付', '分担金・拠出金', 'その他']) expect(termText('methods', [m])).toContain(`${m}：`);
  });

  it('事業区分は、3つの値それぞれの説明', () => {
    expect(termText('kind', ['前年度事業'])).toContain('前年度事業：シートの年度より前からの事業');
    expect(termText('kind', ['新規開始事業'])).toContain('予備費');
    expect(termText('kind', ['新規要求事業'])).toContain('概算要求');
  });

  it('説明の無い値は、名前も説明も足さない（作った説明を出さない）', () => {
    expect(termText('methods', ['よく分からない方法'])).toBe(TERMS.methods.text);
    expect(termText('kind', ['継続'])).toBe(TERMS.kind.text);
    expect(termText('methods', [])).toBe(TERMS.methods.text);
  });
});

describe('読み直しているあいだも、読めなかった箱のまま（heldFailure）', () => {
  const failed = (): Extract<Lazy<unknown>, { status: 'error' }> => ({ status: 'error', kind: 'failed', message: 'x', retry: () => undefined });
  const loading: Lazy<unknown> = { status: 'loading' };
  const ready: Lazy<unknown> = { status: 'ready', value: 1 };

  it('読めなかったら覚え、「もう一度読み込む」のあと（同じ読み込みの読み込み中）も覚えたまま', () => {
    const f = failed();
    const a = heldFailure(null, f, 'rs/index');
    expect(a).toEqual({ key: 'rs/index', failed: f });
    expect(heldFailure(a, loading, 'rs/index')).toBe(a);
    // 同じ失敗のまま描き直しても、同じものを返す（覚え直さない）
    expect(heldFailure(a, f, 'rs/index')).toBe(a);
  });

  it('読めたら忘れる。また読めなかったら、新しい失敗を覚える', () => {
    const a = heldFailure(null, failed(), 'rs/index');
    expect(heldFailure(a, ready, 'rs/index')).toBeNull();
    const f2 = failed();
    expect(heldFailure(a, f2, 'rs/index')).toEqual({ key: 'rs/index', failed: f2 });
  });

  it('ほかのもの（別の事業）の読み込みが始まったら忘れる（前の事業の「読み込めませんでした」を出さない）', () => {
    const a = heldFailure(null, failed(), 'project:001732');
    expect(heldFailure(a, loading, 'project:001733')).toBeNull();
    // はじめての読み込みは、何も覚えていない
    expect(heldFailure(null, loading, 'rs/index')).toBeNull();
  });
});
