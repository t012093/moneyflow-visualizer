import { describe, expect, it } from 'vitest';
import { AppStore, type Env } from '../state/store.ts';
import { budget, makeModel } from '../test/fixtures.ts';
import type { FlowUse } from '../types.ts';
import { ansChanged, ansLeast, ansOverYears, asksMost, asksTopYear, overYears, topYear, type Money } from './moneyMost.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext } from './types.ts';

/** 使いみちだけを、ここで決めた額にした予算（年度は、fixtures の 2017〜2026） */
function ctx(use: FlowUse[]): ChatContext {
  const model = makeModel({ budget: { ...budget, use } });
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-17T03:00:00Z') };
  const state = new AppStore(model, env).getState();
  return { model, state, screen: screenLabel(model, state), today: '2026-12-17' };
}
/** 額 now（億円）、前年度の額 prev（億円）、推移のはじめと終わり（兆円） */
const spend = (id: string, name: string, now: number, prev: number | null, ends: [number, number] | null = null): FlowUse => ({
  id,
  name,
  long: `${name}費`,
  v: now / 10000,
  theme: 'other',
  desc: '',
  ...(prev == null ? {} : { exact: { oku: now, okuPrev: prev, src: 'mof-gaisan', where: '' } }),
  ...(ends ? { trend: [ends[0], ...Array<number>(8).fill(ends[0]), ends[1]] } : {})
});
const as = (us: readonly FlowUse[]): Money[] => us.map(x => ({ kind: 'use', x, theme: x.theme }));

describe('順位と、いちばん多かった年の聞き方', () => {
  it('いちばん増えた・減った・小さい。何が増えたかを聞くときも。順位でない質問と、いちばん大きいものは、読まない', () => {
    for (const q of ['いちばん増えた予算は？', '去年から最も伸びたのは？', '何の予算が増えた？', 'どの分野が増えた？', '増やされた予算は？']) expect(asksMost(q), q).toBe('up');
    for (const q of ['いちばん減った予算は？', '一番削られたのは？', '減った予算はある？', 'どの予算が減った？']) expect(asksMost(q), q).toBe('down');
    for (const q of ['一番少ない予算は？', 'いちばん小さいのは？', '最小の予算は？']) expect(asksMost(q), q).toBe('least');
    for (const q of ['防衛費は増えた？', '予算は順調に増えた？', '予算はいくら？', '一番大きい予算は？']) expect(asksMost(q), q).toBeNull();
  });

  it('10年ほどの推移で聞いているか', () => {
    for (const q of ['この10年で一番増えたのは？', '１０年前から増えたのは？', '十年間で減ったのは？', 'ここ数年で増えたのは？', 'これまでで一番増えたのは？']) expect(overYears(q), q).toBe(true);
    for (const q of ['去年から一番増えたのは？', '前年度から増えたのは？', '令和8年度に増えたのは？']) expect(overYears(q), q).toBe(false);
  });

  it('いちばん多かった年・少なかった年', () => {
    for (const q of ['税収が一番多かった年は？', '防衛費は過去最大？', '国債のピークは？', 'いちばん高かったのはいつ？']) expect(asksTopYear(q), q).toBe('max');
    for (const q of ['税収が一番少なかった年は？', '過去最低は？']) expect(asksTopYear(q), q).toBe('min');
    for (const q of ['一番多い予算は？', '防衛費が増えた年は？', '税収はいくら？']) expect(asksTopYear(q), q).toBeNull();
  });
});

describe('前年度からの増減の順位（ansChanged）', () => {
  const us = [spend('a', 'あ', 1200, 1000), spend('b', 'い', 5000, 4700), spend('c', 'う', 900, 950)];
  it('額の順と、割合の順。減ったものは、減ったほうの順位だけに', () => {
    const c = ctx(us);
    const up = ansChanged('使いみち', as(us), 'up', c)!;
    expect(up.text).toBe('使いみちで、前年度の当初予算からいちばん増えたのは、いです（300億円の増、+6.4%）。次があの200億円の増（+20.0%）です。');
    expect(up.action?.run).toEqual({ kind: 'flow', id: 'b', drill: false });
    expect(up.figure?.items.map(x => x.name)).toEqual(['い', 'あ']);
    expect(ansChanged('使いみち', as(us), 'up', c, true)!.text).toMatch(/^使いみちで、前年度の当初予算からいちばん増えた割合が大きいのは、あです（200億円の増、\+20\.0%）。/);
    expect(ansChanged('使いみち', as(us), 'down', c)!.text).toBe('使いみちで、前年度の当初予算からいちばん減ったのは、うです（50億円の減、−5.3%）。');
  });

  it('減ったものが無ければ、そう言ってから、内訳の順位。額が1つでも分からなければ、いちばんを言わない', () => {
    const c = ctx(us);
    const grown = as(us.slice(0, 2));
    expect(ansChanged('使いみち', grown, 'down', c, false, as(us))!.text).toBe('使いみちで、前年度の当初予算より減ったものはありません。\nその内訳で、前年度の当初予算からいちばん減ったのは、うです（50億円の減、−5.3%）。');
    const none = ansChanged('使いみち', grown, 'down', c)!;
    expect(none.text).toBe('使いみちで、前年度の当初予算より減ったものはありません。');
    expect(none.action?.run).toEqual({ kind: 'view', view: 'flow' });
    const lost = [...us, spend('d', 'え', 9000, null)];
    expect(ansChanged('使いみち', as(lost), 'up', ctx(lost))).toBeNull();
  });
});

describe('10年ほどの推移での順位（ansOverYears）', () => {
  const said = (us: FlowUse[], most: 'up' | 'down'): string => ansOverYears(as(us), most, ctx(us))!.text;
  it('はっきり離れているときだけ、いちばんを言う。近ければ、はじめと終わりの額を並べる', () => {
    const clear = [spend('a', 'あ', 0, 0, [5, 9]), spend('b', 'い', 0, 0, [30, 32])];
    expect(said(clear, 'up')).toBe('当初予算の推移（平成29年度と令和8年度）でくらべると、いちばん増えたのはあです。\n・あ：5.0兆円 → 9.0兆円\n・い：30.0兆円 → 32.0兆円');
    // 0.1兆円に丸めた額どうしなので、差が 0.2兆円までなら、どちらが上かは分からない
    const close = [spend('a', 'あ', 0, 0, [5, 7.1]), spend('b', 'い', 0, 0, [30, 32])];
    expect(said(close, 'up').split('\n')[0]).toBe('当初予算の推移の、平成29年度と令和8年度の額です（0.1兆円の単位）。');
    expect(said(clear, 'down').split('\n')[0]).toBe('当初予算の推移（平成29年度と令和8年度）を0.1兆円の単位でくらべると、減った分野はありません。');
  });

  it('推移の無いものがあれば、答えない', () => {
    const us = [spend('a', 'あ', 0, 0, [5, 9]), spend('b', 'い', 0, 0)];
    expect(ansOverYears(as(us), 'up', ctx(us))).toBeNull();
  });
});

describe('いちばん小さいもの・いちばん多かった年', () => {
  it('小さいほうから2つ', () => {
    const us = [spend('a', 'あ', 50000, 0), spend('b', 'い', 20000, 0), spend('c', 'う', 30000, 0)];
    const a = ansLeast('使いみち', as(us), ctx(us))!;
    expect(a.text).toMatch(/^使いみちでいちばん小さいのはいの2\.0兆円で、全体の\d+\.\d%です。次に小さいのはう（3\.0兆円）です。$/);
    expect(a.figure?.items.map(x => x.name)).toEqual(['あ', 'う', 'い']);
    expect(ansLeast('使いみち', as(us.slice(0, 1)), ctx(us))).toBeNull();
  });

  it('同じ額の年度が並べば、どちらも。推移の無いものは、答えない', () => {
    const c = ctx([]);
    const trend = [5, 5, 5, 5, 8.1, 5, 8.1, 5, 5, 4.9];
    expect(topYear('防衛関係費', trend, 'max', c)).toEqual({
      text: '防衛関係費の当初予算の推移（平成29年度〜令和8年度）で、いちばん多いのは令和3年度・令和5年度の8.1兆円です。',
      years: [2021, 2023]
    });
    expect(topYear('防衛関係費', trend, 'min', c)?.years).toEqual([2026]);
    expect(topYear('防衛関係費', undefined, 'max', c)).toBeNull();
    expect(topYear('防衛関係費', [1, 2], 'max', c)).toBeNull();
  });
});
