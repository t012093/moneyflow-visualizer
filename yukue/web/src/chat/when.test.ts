import { describe, expect, it } from 'vitest';
import { fyFull, fyLabel } from '../lib/dates.ts';
import { ask, data, model, open } from '../test/realData.ts';
import { yearsSaid } from './asks.ts';

/**
 * かんたん応答が、いつのことかを知っているか：今年度・来年度がどの年度か、載せている情報がいつまでのものか、消費税の率がその日に何%か。
 * 実際のデータ（yukue/data）を、画面の日を変えて見る。データの日付・年度・題は、データから読む
 */
const FY = model.fy.years.at(-1)!;
/** 予算データの年度の次の年度のはじめの日。予算データがまだ前の年度のままの日 */
const APRIL = `${FY + 1}-04-01`;
const at = (q: string, day: string) => ask(q, open(), day).text;
const DEFENSE = data.budget.use.find(u => u.id === 'defense')!.long!;

describe('今年度・来年度・去年：画面の日の年度から数える', () => {
  it('どのことばが、どの年度か。4月から新しい年度', () => {
    const fys = (q: string, day: string) => yearsSaid(q, day).map(y => y.fy);
    for (const q of ['今年度の予算は？', '今年の予算は？', '本年度の予算は？']) expect([fys(q, '2027-03-31'), fys(q, '2027-04-01')], q).toEqual([[2026], [2027]]);
    for (const q of ['来年度の予算は？', '来年の予算は？']) expect([fys(q, '2026-12-17'), fys(q, '2027-01-15'), fys(q, '2027-04-01')], q).toEqual([[2027], [2027], [2028]]);
    expect(fys('再来年度の予算は？', '2026-12-17')).toEqual([2028]);
    for (const q of ['去年の予算は？', '昨年度の予算は？', '前年度は防衛費いくらだった？']) expect(fys(q, '2027-04-01'), q).toEqual([2026]);
    expect(fys('一昨年の予算は？', '2027-04-01')).toEqual([2025]);
    for (const q of ['令和9年度の予算は？', '令和９年の予算は？', '2027年度の予算は？', '2027年の予算は？']) expect(fys(q, '2026-12-17'), q).toEqual([2027]);
    expect(fys('令和元年度と平成30年度の予算は？', '2026-12-17')).toEqual([2018]);
    expect(fys('令和8年度と令和9年度の予算は？', '2026-12-17')).toEqual([2027]);
  });
  it('くらべる相手の年・ほかのことばは、聞かれた年ではない', () => {
    for (const q of ['防衛費は去年より増えた？', '防衛費は令和7年度より増えた？', '前年度の当初予算と比べると？', '防衛費は？', '2027年度から始まる制度は？', '予算の推移は？']) expect(yearsSaid(q, '2026-12-17'), q).toEqual([]);
  });
  it('1月から3月の「去年」は、前の年度か、いまの年度の前半か、決められない', () => {
    expect([yearsSaid('去年の予算は？', '2027-02-01'), yearsSaid('去年度の予算は？', '2027-02-01')].map(x => x[0]!.loose)).toEqual([true, false]);
  });
});

describe('予算の額が、何年度のものか', () => {
  const here = `下の額は、${model.fy.label}の当初予算です。`;
  it('まだ予算データに無い年度を聞かれたら、その年度の名前と、まだ入っていないこと、下の額の年度を先に言う', () => {
    const none = (name: string) => `${name}の予算は、まだこのサイトに入っていません。${here}\n`;
    const next = fyLabel(FY + 1);
    // 予算データの年度のうちは、「今年度」は、その年度のこと
    for (const q of ['今年度の予算はいくら？', '今年の予算は？']) expect(at(q, `${FY + 1}-03-31`), q).toMatch(/^国の予算（/);
    for (const q of ['今年度の予算はいくら？', '今年の予算は？']) expect(at(q, APRIL), q).toBe(none(`今年度（${next}）`) + at('国の予算はいくら？', APRIL));
    for (const q of ['防衛費は今年いくら？', '今年の防衛費は？']) expect(at(q, APRIL).startsWith(`${none(`今年度（${next}）`)}${DEFENSE}は`), q).toBe(true);
    for (const day of [`${FY}-12-17`, `${FY + 1}-01-15`]) expect(at('来年度の防衛費は？', day).startsWith(`${none(`来年度（${next}）`)}${DEFENSE}は`), day).toBe(true);
    expect(at('来年度の予算は？', APRIL).startsWith(none(`来年度（${fyLabel(FY + 2)}）`))).toBe(true);
    expect(at('再来年度の予算は？', `${FY}-12-17`).startsWith(none(`再来年度（${fyLabel(FY + 2)}）`))).toBe(true);
    // 書いた年度は、そのまま。西暦で聞かれたら、西暦も
    expect(at(`${next}の予算はいくら？`, `${FY}-12-17`).startsWith(none(next))).toBe(true);
    expect(at(`${FY + 1}年の防衛費は？`, `${FY}-12-17`).startsWith(none(fyFull(FY + 1)))).toBe(true);
  });
  it('前の年度・補正予算を聞かれたら、これまでどおり。4月からの「去年」「昨年度」は、予算データの年度のこと', () => {
    const other = `${here}聞かれた年度や、補正予算の額ではありません。\n`;
    for (const q of [`${fyLabel(FY - 1)}の防衛費は？`, '去年の防衛費は？', '防衛費の補正予算は？']) expect(at(q, `${FY}-12-17`).startsWith(`${other}${DEFENSE}は`), q).toBe(true);
    expect(at('去年の防衛費は？', `${FY + 1}-02-01`).startsWith(`${here}\n${DEFENSE}は`)).toBe(true);
    for (const q of ['去年の防衛費は？', '昨年度の防衛費は？', `${model.fy.label}の防衛費は？`]) expect(at(q, APRIL).startsWith(`${model.fy.label}の当初予算では、${DEFENSE}は`), q).toBe(true);
  });
  it('年度を言わずに聞かれても、画面の日が別の年度なら、答えのはじめの文で、額の年度を言う', () => {
    const head = `${model.fy.label}の当初予算では、`;
    const QS = ['防衛費はいくら？', '年金の予算は？', '消費税の税収は？', '税収は？', '一番多い税は？', 'いちばん大きい支出は？', 'いちばん小さい支出は？', 'いちばん増えた支出は？', '予算がいちばん減ったのは何？'];
    for (const q of QS) {
      const now = at(q, `${FY + 1}-03-31`);
      expect(now, q).not.toContain(head);
      expect(at(q, APRIL), q).toBe(head + now);
    }
    // もう年度を言っている答えには、重ねない
    for (const q of ['国の予算はいくら？', '防衛費と教育費はどちらが多い？']) expect(at(q, APRIL), q).toBe(at(q, `${FY + 1}-03-31`));
    expect(at('相続税はいくら？', APRIL)).toMatch(new RegExp(`^「相続税」だけの額は、お金の流れのデータにはありません。[^\\n]+\\n${head}`));
  });
});
