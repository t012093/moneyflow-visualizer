import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { UpdateItem } from '../types.ts';
import { update } from './fixtures.ts';
import { handCopyView, showsBillText } from './handCopies.ts';

/**
 * 人が書いた動きの写しの決まり（handCopies.ts）を、作った写しで確かめる。実データ（lib/updates.real.test.ts）には、
 * いま、議案の文を出す写し（人が書いた段階が、議案の実際の経過より前のまま）が無いことがあるので、どちらの写しもここで試す
 */
const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
const hand = update({
  id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', theme: 'whole', importance: 92, ministry: '財務省',
  date: '2026-11-06', title: '消費税率を下げる法案、参議院で審議中', summary: '人が書いた説明です。', amount: '年5兆円', deadline: '2026-12-18',
  qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' }, stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 3, label: '国会審議' },
  links: [{ name: '衆議院 議案経過', url: PAGE }]
});
const enacted = { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 4, label: '成立' };
/** 議案に並んでいる写し：段階だけが、議案の実際の経過 */
const level: UpdateItem = { ...hand, stage: { ...enacted, index: 3, label: '参議院で審議中' } };
/** 議案より前のままの写し（collector の liveHand が作る形）：議案の題・日付・説明・段階・書き手の印。前の状態を前提に書いた欄は無い */
const behind: UpdateItem = (() => {
  const { qa: _qa, amount: _amount, deadline: _deadline, ...rest } = hand;
  return { ...rest, title: '消費税法', originalTitle: '消費税法案', date: '2026-12-14', summary: '内閣提出の法案です。12月14日に参議院で可決し、成立しました。', stage: enacted, enriched: 'rules' };
})();
const fits = (copy: UpdateItem): boolean => {
  const { got, want } = handCopyView(hand, copy);
  return isDeepStrictEqual(got, want);
};

describe('人が書いた動きの写しの決まり', () => {
  it('議案に並んでいる写し・人が書いたままの写しは、段階のほかは人が書いたまま', () => {
    expect(showsBillText(level)).toBe(false);
    expect(fits(hand)).toBe(true);
    expect(fits(level)).toBe(true);
    // 段階のほかが1つでもちがえば、合わない（題・説明・質問と答え・金額・重要度）
    for (const wrong of [{ title: '直した題' }, { summary: '直した説明' }, { qa: { what: '何が', who: 'だれに', when: '来年から' } }, { amount: '年6兆円' }, { importance: 80 }]) {
      expect(fits({ ...level, ...wrong }), JSON.stringify(wrong)).toBe(false);
    }
    const { qa: _qa, ...noQa } = level;
    expect(fits(noQa), '人が書いた欄を落とした').toBe(false);
  });

  it('議案より前のままの写しは、題・日付・説明・もとの題・書き手の印が議案のものでよく、前の状態を前提に書いた欄は持たない', () => {
    expect(showsBillText(behind)).toBe(true);
    expect(fits(behind)).toBe(true);
    const { originalTitle: _o, ...noOriginal } = behind;
    expect(fits(noOriginal), '議案の題がもとの題のまま').toBe(true);
    // 前の状態を前提に書いた欄が残っている
    for (const left of [{ qa: hand.qa }, { amount: '年5兆円' }, { deadline: '2026-12-18' }, { points: [] }, { pointsChecked: '2026-11-08T00:00:00.000Z' }, { docs: [] }, { docsChecked: '2026-11-07T00:00:00.000Z' }]) {
      expect(fits({ ...behind, ...left }), JSON.stringify(left)).toBe(false);
    }
    // ID・リンク・種類・分野・重要度・発表元・収集元・最初に見つけた日時は、人が書いたまま
    for (const wrong of [{ links: [{ name: '衆議院 議案経過', url: `${PAGE}#x` }] }, { type: 'law' as const }, { theme: 'social' as const }, { importance: 80 }, { ministry: '内閣提出の法案' }, { sourceId: 'shugiin' }, { firstSeen: '2026-12-14T00:00:00.000Z' }]) {
      expect(fits({ ...behind, ...wrong }), JSON.stringify(wrong)).toBe(false);
    }
  });
});
