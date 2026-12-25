import { describe, expect, it } from 'vitest';
import { data } from '../test/realData.ts';
import { vatDescOn, vatPhase, vatRates } from '../../../shared/vatRate.ts';

const DESC = '買い物のときに払う税です。税率は10%です。飲食料品などは8%で、2027年4月1日から2029年3月31日までの2年間は、飲食料品が1%に下がります。国の税収でいちばん大きな税です。';

describe('消費税の率：予算データの説明の文から、その日の率を読む', () => {
  it('いまのデータの説明を読める（文の形を変えたら、yukue/shared/vatRate.ts の読み方も合わせる）', () => {
    const src = data.budget.src.filter(s => vatRates(s.desc));
    expect(src.map(s => s.name)).toEqual(['消費税']);
    expect(vatRates(src[0]!.desc)).toMatchObject({ base: 10, low: 8, lowOf: '飲食料品など', cut: 1, cutOf: '飲食料品', from: '2027-04-01', to: '2029-03-31', span: '2027年4月1日から2029年3月31日までの2年間' });
  });
  it('始まる日の前の日まで・始まった日から終わる日まで・そのあと', () => {
    const r = vatRates(DESC)!;
    expect(['2026-12-17', '2027-03-31'].map(d => vatPhase(r, d))).toEqual(['before', 'before']);
    expect(['2027-04-01', '2028-01-01', '2029-03-31'].map(d => vatPhase(r, d))).toEqual(['during', 'during', 'during']);
    expect(['2029-04-01', '2030-01-01'].map(d => vatPhase(r, d))).toEqual(['after', 'after']);
  });
  it('説明の文：始まる前は、そのまま。始まったあとは、いまの率を先に。終わったあとは、もとの率', () => {
    expect(vatDescOn(DESC, '2027-03-31')).toBe(DESC);
    expect(vatDescOn(DESC, '2027-04-01')).toBe('買い物のときに払う税です。税率は10%です。飲食料品は、2027年4月1日から2029年3月31日までの2年間、1%です。ほかに8%のものもあります。国の税収でいちばん大きな税です。');
    expect(vatDescOn(DESC, '2029-03-31')).toBe(vatDescOn(DESC, '2027-04-01'));
    expect(vatDescOn(DESC, '2029-04-01')).toBe('買い物のときに払う税です。税率は10%です。飲食料品などは8%です。飲食料品は、2027年4月1日から2029年3月31日までの2年間、1%でした。国の税収でいちばん大きな税です。');
  });
  it('読めない文・ほかの財源の説明は、どの日でも、そのまま', () => {
    for (const d of ['税率は10%です。', '買い物のときに払う税。', '税率は10%です。飲食料品などは8%で、2029年4月1日から2027年3月31日までの2年間は、飲食料品が1%に下がります。', '']) {
      expect(vatRates(d), d).toBeNull();
      expect(vatDescOn(d, '2028-01-01'), d).toBe(d);
    }
    for (const s of data.budget.src.filter(s => s.name !== '消費税')) expect(vatDescOn(s.desc, '2028-01-01'), s.name).toBe(s.desc);
  });
});
