import { describe, expect, it } from 'vitest';
import { makeDoc, searchAll, type Corpora } from './engine.ts';
import { distinctWords, fewerWords } from './fewer.ts';
import { ALL_READY, tallies, totalOf } from './view.ts';

const corporaOf = (...titles: string[]): Corpora => ({
  updates: {
    kind: 'updates',
    fields: [{ key: 't', w: 30, name: true }],
    docs: titles.map(t => makeDoc([t], 0, { noise: t.includes('人事') })),
    raw: i => [titles[i] ?? ''],
    hit: i => ({ kind: 'updates', id: String(i), title: titles[i] ?? '', context: '', href: '#', external: false })
  }
});

describe('ことばを1つ減らす（fewerWords）', () => {
  const data = corporaOf('子ども手当の見直し', '子どもの手当', '横浜市の人事 手当', '横浜市の子ども', '介護 保育 防衛 年金', '介護 保育 防衛 年金 2', '介護 保育 防衛 教育');

  it('残りのことばで見つかるものだけを、打った順に。件数は、押した先の画面の数と同じ', () => {
    const got = fewerWords('横浜市　子ども 手当', data);
    expect(got).toEqual({ drop: true, tries: [{ text: '子ども 手当', hits: 2 }, { text: '横浜市 子ども', hits: 1 }] });
    for (const t of got!.tries) expect(totalOf(tallies(searchAll(data, t.text), ALL_READY))).toBe(t.hits);
  });
  it('1語だけのとき・何も見つからないときは無い', () => {
    expect(fewerWords('手当て', data)).toBeNull();
    expect(fewerWords('手当 手当', data)).toBeNull();
    expect(fewerWords('ぬぬぬ ねねね', data)).toBeNull();
  });
  it('5語以上なら、見つかる数の多い4つまで（打った順）', () => {
    const got = fewerWords('ぬぬぬ 介護 保育 防衛 年金', data);
    expect(got).toEqual({ drop: true, tries: [{ text: '介護 保育 防衛 年金', hits: 2 }] });
    const parts = corporaOf('い う え お', 'あ う え お', 'あ う え お 2', 'あ い え お', 'あ い え お 2', 'あ い う お', 'あ い う お 2', 'あ い う え', 'あ い う え 2');
    expect(fewerWords('あ い う え お', parts)!.tries.map(t => t.text)).toEqual(['あ う え お', 'あ い え お', 'あ い う お', 'あ い う え']);
  });
  it('どれを1つ減らしても見つからなければ、1つずつのことば', () => {
    expect(fewerWords('ぬぬぬ ねねね 介護', data)).toEqual({ drop: false, tries: [{ text: '介護', hits: 3 }] });
  });
  it('さがすときに同じ字になるものは、1つに数える（はじめに打った形を残す）', () => {
    expect(distinctWords('モニター ぬぬぬ モニタ')).toEqual(['モニター', 'ぬぬぬ']);
    expect(distinctWords('データー データ でーた')).toEqual(['データー']);
    expect(distinctWords('モニター モニタ もにた 介護 保育 防衛 年金')).toEqual(['モニター', '介護', '保育', '防衛', '年金']);
  });
});
