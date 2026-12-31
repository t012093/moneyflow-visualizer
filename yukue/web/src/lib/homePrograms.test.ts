import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanPrograms } from '../data/load.ts';
import { program } from '../test/fixtures.ts';
import type { ProgramHome } from '../types.ts';
import { amountPieces, checkedUntil, HOME_EACH, HOME_GROUPS, homePrograms, programLines } from './homePrograms.ts';

const TODAY = '2026-12-24';
const raw = JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${files.programs}`, import.meta.url)), 'utf8')) as { id: string; home?: ProgramHome }[];
const p = (id: string, o: number, over = {}) => program({ id, status: 'always', home: { g: 'life', o }, ...over });

describe('homePrograms（使える制度をさがす）', () => {
  it('組ごとに、えらんだ順に4つ。終わった・まだ始まっていない制度は外れ、次が上がる', () => {
    const list = [p('e', 5), p('a', 1), p('b', 2, { status: 'closed' }), p('c', 3, { status: 'soon' }), p('d', 4), p('f', 6, { status: 'open', deadline: '2026-12-23' }), p('g', 7, { status: 'open', deadline: '2026-12-24' }), p('h', 8), program({ id: 'none', status: 'always' })];
    expect(homePrograms(list, TODAY).map(g => [g.id, g.programs.map(x => x.id)])).toEqual([['life', ['a', 'd', 'e', 'g']]]);
  });

  it('先に済ませる手順の期限を過ぎた制度は、新しく申し込めないので出さない', () => {
    const list = [p('cut', 1, { status: 'open', deadline: '2026-12-30', cutoffs: [{ date: '2026-12-20', what: '様式4の発行依頼' }] })];
    expect(homePrograms(list, TODAY)).toEqual([]);
    expect(homePrograms(list, '2026-12-20')).toHaveLength(1);
  });

  it('いつまでに確かめたか：えらんだ中で、いちばん新しい日', () => {
    expect(checkedUntil(homePrograms([p('a', 1, { checkedAt: '2026-12-02' }), p('b', 2, { checkedAt: '2026-12-17' })], TODAY))).toBe('2026-12-17');
    expect(checkedUntil([])).toBeNull();
  });

  it('実際のデータ：印の付いた制度は、組の名前が正しく、同じ組の中で順が重ならず、読み込んでも残る。どの組も4つ以上', () => {
    const marked = raw.filter(x => x.home);
    const cleaned = new Map((cleanPrograms(raw) ?? []).map(x => [x.id, x.home]));
    expect(cleaned.size).toBe(raw.length);
    for (const x of marked) expect(cleaned.get(x.id), x.id).toEqual(x.home);
    for (const g of HOME_GROUPS) {
      const order = marked.filter(x => x.home?.g === g.id).map(x => x.home?.o);
      expect(order.length, g.id).toBeGreaterThanOrEqual(HOME_EACH);
      expect(new Set(order).size, g.id).toBe(order.length);
    }
    expect(marked.every(x => HOME_GROUPS.some(g => g.id === x.home?.g))).toBe(true);
  });
});

describe('amountPieces（数だけを大きく）', () => {
  it('数と、そのほかに分ける。数が無ければ1つのまま', () => {
    const big = (t: string) => amountPieces(t).filter(x => x.big).map(x => x.t);
    expect(big('月1万〜3万円')).toEqual(['1', '3']);
    expect(big('月4万8,050円まで')).toEqual(['4', '8,050']);
    expect(amountPieces('事業ごとに設定')).toEqual([{ t: '事業ごとに設定', big: false }]);
    expect(amountPieces('賃金の67%').map(x => x.t).join('')).toBe('賃金の67%');
    expect(amountPieces('')).toEqual([]);
  });
});

describe('programLines（線1本が1つの制度）', () => {
  it('束の中の高さは、どの線も別。列の中では、上の行ほど右を通る', () => {
    const lines = programLines([4, 3, 4]);
    const ys = lines.flat().map(l => l.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys.map((_, i) => i));
    expect(lines[0]?.map(l => l.j)).toEqual([3, 2, 1, 0]);
    // 右の列へ行く線ほど上：左の列が先に下りるので、交わらない
    expect(Math.min(...(lines[0] ?? []).map(l => l.y))).toBeGreaterThan(Math.max(...(lines[1] ?? []).map(l => l.y)));
    expect(programLines([])).toEqual([]);
    expect(programLines([0, 1])[0]).toEqual([]);
  });
});
