import { describe, expect, it } from 'vitest';
import { ABOUT_SECTIONS, COLLECT_RULE } from '../lib/about.ts';
import { collectedText, dayText, fyFull, fyLabel, jstDayOf } from '../lib/dates.ts';
import { laterText, staleOf, staleText } from '../lib/stale.ts';
import { matterStageWord, matterStop } from '../lib/updates.ts';
import { vatRates } from '../../../shared/vatRate.ts';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { AppStore } from '../state/store.ts';
import { addDays } from '../test/days.ts';
import { appData, budget, makeModel, matter, update } from '../test/fixtures.ts';
import { acts, ask, data, model, nextBudgetLine, open, today } from '../test/realData.ts';
import { grantsNow } from './asOf.ts';
import { budgetAsk, dataAsk, latestAsk, spanSaid, vatAsk, yearsSaid } from './asks.ts';
import { localAnswer } from './local.ts';
import type { ChatReply } from './types.ts';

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
    expect(fys('令和元年度と平成30年度の予算は？', '2026-12-17')).toEqual([2019, 2018]);
    expect(fys('令和8年度と令和9年度の予算は？', '2026-12-17')).toEqual([2026, 2027]);
  });
  it('くらべる相手の年・ほかのことばは、聞かれた年ではない', () => {
    for (const q of ['防衛費は去年より増えた？', '防衛費は令和7年度より増えた？', '前年度の当初予算と比べると？', '防衛費は？', '2027年度から始まる制度は？', '予算の推移は？']) expect(yearsSaid(q, '2026-12-17'), q).toEqual([]);
  });
  it('1月から3月の「去年」は、前の年度か、いまの年度の前半か、決められない', () => {
    // 1〜3月の「去年」は、前の年度のことか、いまの年度のことかが分からない。「一昨年」は、どちらにしても、いまの年度ではない
    expect(['去年の予算は？', '去年度の予算は？', '一昨年の予算は？'].map(q => yearsSaid(q, '2027-02-01')[0]!.loose)).toEqual([true, false, false]);
  });
});

describe('予算の額が、何年度のものか', () => {
  const here = `下の額は、${model.fy.label}の当初予算です。`;
  it('まだ予算データに無い年度を聞かれたら、その年度の名前と、案の額か、まだ入っていないこと、下の額の年度を先に言う', () => {
    const none = (name: string) => `${name}の予算は、まだこのサイトに入っていません。${here}\n`;
    const next = fyLabel(FY + 1);
    /** 次の年度の額を聞いた答えの、はじめの行と、その続き */
    const first = (q: string, day: string, name: string): string => {
      const [head, ...rest] = at(q, day).split('\n');
      expect(head, `${day} ${q}`).toMatch(nextBudgetLine(name, FY + 1));
      return rest.join('\n');
    };
    // 予算データの年度のうちは、「今年度」は、その年度のこと
    for (const q of ['今年度の予算はいくら？', '今年の予算は？']) expect(at(q, `${FY + 1}-03-31`), q).toMatch(/^国の予算（/);
    for (const q of ['今年度の予算はいくら？', '今年の予算は？']) expect(first(q, APRIL, `今年度（${next}）`), q).toBe(at('国の予算はいくら？', APRIL));
    for (const q of ['防衛費は今年いくら？', '今年の防衛費は？']) expect(first(q, APRIL, `今年度（${next}）`).startsWith(`${DEFENSE}は`), q).toBe(true);
    for (const day of [`${FY}-12-17`, `${FY + 1}-01-15`]) expect(first('来年度の防衛費は？', day, `来年度（${next}）`).startsWith(`${DEFENSE}は`), day).toBe(true);
    expect(at('来年度の予算は？', APRIL).startsWith(none(`来年度（${fyLabel(FY + 2)}）`))).toBe(true);
    expect(at('再来年度の予算は？', `${FY}-12-17`).startsWith(none(`再来年度（${fyLabel(FY + 2)}）`))).toBe(true);
    // 書いた年度は、そのまま。西暦で聞かれたら、西暦も
    first(`${next}の予算はいくら？`, `${FY}-12-17`, next);
    first(`${FY + 1}年の防衛費は？`, `${FY}-12-17`, fyFull(FY + 1));
  });
  it('前の年度を聞かれたら、その年度の額を先に（chat/flowAsk.test.ts）。補正予算は、下の額とちがうことだけ。4月からの「去年」「昨年度」は、予算データの年度のこと', () => {
    const other = `${here}聞かれた年度や、補正予算の額ではありません。\n`;
    expect(at('防衛費の補正予算は？', `${FY}-12-17`).startsWith(`${other}${DEFENSE}は`)).toBe(true);
    for (const q of [`${fyLabel(FY - 1)}の防衛費は？`, '去年の防衛費は？']) expect(at(q, `${FY}-12-17`), q).toMatch(new RegExp(`^${fyLabel(FY - 1)}の当初予算では、${DEFENSE}は[^\\n]+です。\n${here}\n${DEFENSE}は`));
    expect(at('去年の防衛費は？', `${FY + 1}-02-01`).startsWith(`${here}\n${DEFENSE}は`)).toBe(true);
    for (const q of ['去年の防衛費は？', '昨年度の防衛費は？', `${model.fy.label}の防衛費は？`]) expect(at(q, APRIL).startsWith(`${model.fy.label}の当初予算では、${DEFENSE}は`), q).toBe(true);
  });
  it('年度を言わずに聞かれても、画面の日が別の年度なら、答えのはじめの文で、額の年度を言う', () => {
    const head = `${model.fy.label}の当初予算では、`;
    const QS = ['防衛費はいくら？', '年金の予算は？', '所得税の税収は？', '税収は？', '一番多い税は？', 'いちばん大きい支出は？', 'いちばん小さい支出は？', 'いちばん増えた支出は？', '予算がいちばん減ったのは何？'];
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

describe('質問の中の時期', () => {
  const said = (q: string, day = '2026-12-17') => {
    const w = spanSaid(q, day);
    return w && [w.from, w.to, w.on, w.said];
  };
  it('年・年度・月・日を、はじめの日と終わりの日に読む', () => {
    expect(said('2027年の消費税は？')).toEqual(['2027-01-01', '2027-12-31', false, '2027年']);
    expect(said('令和９年度の消費税は？')).toEqual(['2027-04-01', '2028-03-31', false, '令和9年度']);
    expect(said('来年の消費税は？')).toEqual(['2027-01-01', '2027-12-31', false, '来年（2027年）']);
    expect(said('来年度の消費税は？', '2027-02-01')).toEqual(['2027-04-01', '2028-03-31', false, '来年度（令和9年度）']);
    expect(said('去年の消費税は？')).toEqual(['2025-01-01', '2025-12-31', false, '去年（2025年）']);
    expect(said('2027年2月の消費税は？')).toEqual(['2027-02-01', '2027-02-28', false, '2027年2月']);
    expect(said('令和11年4月1日の消費税は？')).toEqual(['2029-04-01', '2029-04-01', false, '2029年4月1日']);
    expect(said('来年度の3月の消費税は？')).toEqual(['2028-03-01', '2028-03-31', false, '2028年3月']);
    expect(said('2年後の消費税は？')).toEqual(['2028-12-17', '2028-12-17', false, '2年後（2028年12月）']);
  });
  it('年を言わない「4月から」は、これから来る4月。4月のあいだは、その4月', () => {
    expect(said('消費税は4月からどうなる？')).toEqual(['2027-04-01', '2027-04-01', true, '2027年4月から']);
    expect(said('消費税は4月からどうなる？', '2027-04-15')).toEqual(['2027-04-01', '2027-04-01', true, '2027年4月から']);
    expect(said('消費税は4月からどうなる？', '2027-05-01')).toEqual(['2028-04-01', '2028-04-01', true, '2028年4月から']);
  });
  it('時期を言っていない・ありえない月や日なら、読まない', () => {
    for (const q of ['消費税は？', '13月の消費税は？', '2027年2月30日の消費税は？', '消費税は何%？']) expect(said(q), q).toBeNull();
  });
  it('「2027年3月」は、前の年の4月に始まった年度', () => {
    expect(yearsSaid('2027年3月の防衛費は？', '2026-12-17').map(y => y.fy)).toEqual([2026]);
    expect(yearsSaid('2027年4月の防衛費は？', '2026-12-17').map(y => y.fy)).toEqual([2027]);
  });
});

describe('消費税の率：画面の日の率を、いまの率として言う', () => {
  const src = model.budget.src.find(x => vatRates(x.desc))!;
  const r = vatRates(src.desc)!;
  const law = model.visibleUpdates.find(u => u.id === 'curated:vat')!;
  const [first, last] = [r.from, r.to];
  const [before, after] = [addDays(first, -1), addDays(last, 1)];
  const FRESH = today;
  const line = (q: string, day: string) => at(q, day).split('\n')[0];

  it('「消費税は何%？」「食料品の消費税は？」は、始まる前・そのあいだ・終わったあとで、はじめの文が変わる', () => {
    const all = ['消費税は何%？', '消費税は何％？', '消費税の税率は？', 'いまの消費税は？', '消費税いま何パーセント？', '軽減税率は？'];
    const food = ['食料品の消費税は？', '食料品の消費税いくらになる', '食べ物の消費税は何%？', '飲食料品の消費税率は？', 'お米の消費税は？', '食品の税率は？'];
    for (const day of [FRESH, before]) {
      for (const q of all) expect(line(q, day), q).toBe(`消費税は${r.base}%です。${r.lowOf}は${r.low}%で、${r.span}は、${r.cutOf}が${r.cut}%に下がります。`);
      for (const q of food) expect(line(q, day), q).toBe(`${r.cutOf}の消費税は${r.low}%です。${r.span}は、${r.cut}%に下がります。`);
    }
    for (const day of [first, last]) {
      for (const q of all) expect(line(q, day), q).toBe(`消費税は${r.base}%です。${r.cutOf}は${r.cut}%です。${r.cut}%なのは、${r.span}です。ほかに${r.low}%のものもあります。`);
      for (const q of food) expect(line(q, day), q).toBe(`${r.cutOf}の消費税は${r.cut}%です。${r.cut}%なのは、${r.span}です。`);
    }
    for (const q of all) expect(line(q, after), q).toBe(`消費税は${r.base}%です。${r.lowOf}は${r.low}%です。${r.cutOf}が${r.cut}%だったのは、${r.span}です。`);
    for (const q of food) expect(line(q, after), q).toBe(`${r.cutOf}の消費税は${r.low}%です。${r.cut}%だったのは、${r.span}です。`);
    // 税収の額は言わず、お金の流れの消費税と、率を変えた法律の動きを開ける
    const a = ask('消費税は何%？', open(), FRESH);
    expect(a.text).not.toContain('兆円');
    expect(acts(a).map(x => x.run)).toEqual([{ kind: 'flow', id: src.id, drill: false }, { kind: 'update', id: law.id }]);
  });

  it('時期を言って聞かれたら、その時期の率。先のことは「いまの法律では」、過ぎたことは「でした」', () => {
    const [y1, y2] = [Number(first.slice(0, 4)), Number(last.slice(0, 4))];
    // 下がる年の前の年に見た日（データの日が進んで、下がる年に入っても、「来年」の答えを確かめる）
    const FRESH = `${y1 - 1}-12-17`;
    const now = 'いまの法律では、';
    expect(line(`${y1}年の消費税は？`, FRESH)).toBe(`${now}${y1}年の消費税は${r.base}%です。${r.cutOf}は、3月31日まで${r.low}%、4月1日から${r.cut}%です。${r.cut}%なのは、${y2}年3月31日までです。`);
    expect(line('来年の消費税は？', FRESH)).toBe(line(`${y1}年の消費税は？`, FRESH)!.replace(`${y1}年の`, `来年（${y1}年）の`));
    for (const q of [`${y1}年4月から消費税は？`, '来年4月から消費税は？', '消費税は4月からどうなる？']) expect(line(q, FRESH), q).toBe(`${now}${y1}年4月からの消費税は${r.base}%です。${r.cutOf}は${r.cut}%です。${r.cut}%なのは、${r.span}です。`);
    expect(line(`${y2}年4月から食料品の消費税は？`, FRESH)).toBe(`${now}${y2}年4月からの${r.cutOf}の消費税は${r.low}%です。${r.cut}%なのは、${r.span}です。`);
    expect(line(`${y2}年の消費税は？`, after)).toBe(`${y2}年の消費税は${r.base}%です。${r.cutOf}は、3月31日まで${r.cut}%、4月1日から${r.low}%です。${r.cut}%だったのは、${r.span}です。`);
    expect(line(`${y1 + 1}年の食料品の消費税は？`, after)).toBe(`${y1 + 1}年の${r.cutOf}の消費税は${r.cut}%でした。${r.cut}%だったのは、${r.span}です。`);
    // 「4月から」は、4月になっても、いまのこと
    expect(line('消費税は4月からどうなる？', addDays(first, 14))).toBe(`${y1}年4月からの消費税は${r.base}%です。${r.cutOf}は${r.cut}%です。${r.cut}%なのは、${r.span}です。`);
    // 率が分からない前の年は、分からないと言って、いまの率
    for (const q of ['2019年の消費税は何%？', '去年の消費税は何%？']) expect(at(q, FRESH), q).toMatch(/^[^\n]+の税率は、このサイトのデータにはありません。\nいまの消費税は\d+%です。/);
    // 時期だけなら、税収のことかもしれないので、税収も1行。予算データの年度なら、これまでどおり税収
    expect(at(`${y1}年の消費税は？`, FRESH)).toMatch(new RegExp(`\n税収は、${model.fy.label}の当初予算で[\\d.]+兆円です。$`));
    for (const q of [`${model.fy.label}の消費税は？`, '今年度の消費税は？', '消費税は？', '消費税はいくら？', '消費税の税収は？']) expect(at(q, FRESH), q).toMatch(/^消費税は[\d.]+兆円で、/);
  });

  it('いつ・どう変わるかを聞かれたら、率と日付を先に、そのあとに成立した法律の動き。どの聞き方でも同じ答え', () => {
    const same = ['消費税いつまで1%？', '消費税はいつ下がる？', '消費税はいつから1%？', '消費税は上がる？', '消費税はゼロになる？', '消費税8%はいつまで？', '消費税が安くなるのはいつ？', '税率が変わるのはいつ？', '消費税減税の法律はいつから？'];
    for (const day of [FRESH, first, after]) {
      const [head, a] = [line('消費税は何%？', day), ask(same[0]!, open(), day)];
      expect(a.text.startsWith(`${head}\n${law.summary}`), day).toBe(true);
      expect(a.action?.run).toEqual({ kind: 'update', id: law.id });
      for (const q of same.slice(1)) expect(ask(q, open(), day), `${q} ${day}`).toEqual(a);
      for (const q of ['食料品の消費税はいつから1%になる？', '食料品の減税はいつから？']) expect(at(q, day).startsWith(`${line('食料品の消費税は？', day)}\n${law.summary}`), `${q} ${day}`).toBe(true);
    }
  });

  it('どの率かがデータに無い品目・データに無い率は、無いと言う', () => {
    const guide = model.visibleUpdates.find(u => u.title.includes('消費税率引下げ特設サイト'));
    for (const [q, name] of [['外食の消費税は？', '外食'], ['お酒の消費税は何%？', 'お酒'], ['新聞の消費税は？', '新聞'], ['お弁当の消費税はいくら？', 'お弁当']] as const) {
      const a = ask(q, open(), first);
      expect(a.text.split('\n').slice(0, 2), q).toEqual([line('消費税は何%？', first), `「${name}」がどの税率かは、このサイトのデータにはありません。${guide ? '国税庁の「消費税率引下げ特設サイト」で確かめてください。' : ''}`]);
      if (guide) expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'update', id: guide.id }]);
    }
    expect(at('消費税10%はいつから？', FRESH)).toContain(`\nいつ${r.base}%になったかは、このサイトのデータにはありません。`);
    for (const [q, n] of [['消費税12%になる？', 12], ['消費税5%だったのはいつ？', 5]] as const) expect(at(q, FRESH), q).toContain(`\n${n}%の税率のことは、このサイトのデータにはありません。`);
  });

  it('税収の答えの中の税率も、画面の日に合わせて言う', () => {
    expect(at('消費税の税収は？', before)).toContain(r.said);
    for (const day of [first, last]) expect(at('消費税の税収は？', day), day).toContain(`税率は${r.base}%です。${r.cutOf}は、${r.span}、${r.cut}%です。ほかに${r.low}%のものもあります。`);
    expect(at('消費税の税収は？', after)).toContain(`${r.lowOf}は${r.low}%です。${r.cutOf}は、${r.span}、${r.cut}%でした。`);
  });

  it('データが古いときは、いつまでの記録かを言い、「いまの法律では」とは言わない', () => {
    for (const q of ['消費税は何%？', '食料品の消費税は？', `${last.slice(0, 4)}年の消費税は？`, '外食の消費税は？']) {
      expect(at(q, FRESH), q).not.toContain('までの記録です');
      const old = at(q, before);
      expect(old, q).toMatch(/\n(?:\d+年)?\d+月\d+日（.）までの記録です。そのあとの動きは、入っていません。/);
      expect(old, q).not.toContain('いまの法律では');
    }
  });

  it('率のことではない質問・ほかの税のことは、消費税の率で答えない', () => {
    for (const q of ['消費税の使いみちは？', '消費税の内訳は？', '消費税の法案は、その後どうなった？', '消費税のインボイスはいつから？', '消費税の申告は3月31日まで？', '地方消費税の税率は？', '海外の消費税は何%？', '消費税は？', '消費税の廃止は？', '所得税の税率は？']) expect(vatAsk(q, FRESH), q).toBeNull();
    for (const q of ['所得税の税率はいつ変わる？', '消費税と所得税の税率は？', 'ガソリン税の税率はいつ下がる？']) expect(at(q, FRESH), q).not.toMatch(/^(?:飲食料品の)?消費税は\d+%/);
  });
});

describe('載せている情報が古いとき：動き・法律・補助金の答えは、いつまでのものかを先に言う', () => {
  /** 集めた日から7日あと（まだ言わない）と、8日あと */
  const [week, old] = [addDays(today, 7), addDays(today, 8)];
  const lead = staleText(data.updates.generatedAt, old, model.later)!;
  const lines = (q: string, day: string) => at(q, day).split('\n');

  it('動き・法律・税・法案の一覧：はじめに、いつまでのものか。見出しは「最近」と言わない', () => {
    // 成立した法律は、新しいものだけを並べるので、ぜんぶで何件かが先
    const n = data.matters.items.filter(m => m.origin === 'bill' && !matterStop(m) && ['成立', '公布', '施行'].includes(m.steps[m.cur]!)).length;
    /** 古いとき：動きと同じ日に読んだ記録なら「この記録で」。法案の記録のほうが新しければ、その日まで */
    const till = staleOf(data.matters.generatedAt, old) ? 'この記録で、' : `${dayText(jstDayOf(data.matters.generatedAt)!, old)}までの記録で、`;
    const heads: [string, string | string[], string | string[]][] = [
      ['今週の動きは？', '最近の動きです。', 'その時点で新しい動きです。'],
      ['新しいニュースある？', '最近の動きです。', 'その時点で新しい動きです。'],
      ['最近、成立した法律は？', [`{いつ}までの記録で、成立した法律は${n}件です。`, '最近、成立・公布された法律のうち、新しい4件です。'], [`${till}成立した法律は${n}件です。`, 'その時点までに成立・公布された法律のうち、新しい4件です。']],
      ['通常国会の法案は？', '法律と法案の動きです。', 'その時点で新しい、法律と法案の動きです。'],
      ['税の動きは？', '税の動きです。', 'その時点で新しい、税の動きです。'],
      ['税の法律は？', '最近、成立・公布された、税の法律です。', 'その時点までに成立・公布された、税の法律です。'],
      ['防衛の動きは？', `${model.themeName('defense')}に関係する動きです。`, `その時点で新しい、${model.themeName('defense')}に関係する動きです。`]
    ];
    for (const [q, fresh, stale] of heads) {
      const [now, then] = [[fresh].flat(), [stale].flat()];
      // 日付は、見る日とちがう年なら年も書く（年をまたいで見るとき）
      const said = (day: string) => now.map(t => t.replace('{いつ}', dayText(jstDayOf(data.matters.generatedAt)!, day)));
      for (const day of [today, week]) expect(lines(q, day).slice(0, now.length), `${q} ${day}`).toEqual(said(day));
      expect(lines(q, old).slice(0, 1 + then.length), q).toEqual([lead, ...then]);
      expect(lines(q, old).filter(l => l.startsWith('・')).length, q).toBe(lines(q, today).filter(l => l.startsWith('・')).length);
      expect(ask(q, open(), old).action, q).toEqual(ask(q, open(), today).action);
    }
    for (const q of ['きょうのまとめは？', '厚労省の最近の動きは？', '決まった法律は？']) expect([lines(q, week)[0] === lead, lines(q, old)[0]], q).toEqual([false, lead]);
    expect(at('厚労省は？', old)).toMatch(new RegExp(`\n${staleOf(data.updates.generatedAt, old)!.day}までに集めた動き(?:と、そのあとに確かめたおもな動き)?を、新しいものから並べます。\n`));
  });

  it('話題が見つからないときも、いつまでのものかを先に。かわりに並べるものも「最近」と言わない', () => {
    expect(lines('宇宙人の動きは？', old).slice(0, 2)).toEqual([lead, '「宇宙人」ということばは、このサイトのデータには見つかりませんでした。かわりに、その時点で新しい動きを並べます。']);
    expect(lines('宇宙人の動きは？', today)[0]).toMatch(/かわりに、最近の動きを並べます。$/);
    expect(lines('宇宙人の法律は？', old)[1]).toMatch(/かわりに、その時点までに成立・公布された法律を並べます。$/);
  });

  it('受付中の補助金（Jグランツ）の数は、いつまでに集めた分のうちかを言う。制度の説明と予算の額には付けない', () => {
    const { day } = staleOf(data.jgrants.generatedAt, old)!;
    const count = (q: string, on: string) => lines(q, on).find(l => l.includes('Jグランツ'));
    const late = 'そのあとに始まった補助金は、入っていません。';
    for (const q of ['いま受付中の補助金は？', '中小企業が申請できる補助金は？', 'レジを買いたい。補助金はある？']) {
      expect(count(q, week), q).toMatch(/^受付中の補助金（Jグランツ）は\d+件です。$/);
      expect(count(q, old), q).toMatch(new RegExp(`^${day}までに集めた補助金（Jグランツ）のうち、いま受付中は\\d+件です。${late}$`));
      expect(at(q, old), q).not.toContain(lead);
    }
    // ことばや都道府県で絞った数も同じ（chat/grants.ts）。無いと言うときも、いつまでに集めたものかを
    for (const [q, what] of [
      ['お店を始めたい', '名前に「創業」とあるのは\\d+件です。'],
      ['農業の補助金は？', '名前に「農業」とあるのは\\d+件です。'],
      ['東京都の補助金は？', '対象の地域か名前に「東京」とあるものは\\d+件です（締切の近い順）。'],
      ['愛知県のロボットの補助金は？', '名前に「ロボット」とある、愛知県か全国が対象のものは(?:\\d+件です|ありません)。'],
      ['介護の補助金は？', '名前に「介護」とあるものが\\d+件あります。おもに事業者や団体向けです。']
    ] as const) {
      expect(count(q, week), q).toMatch(new RegExp(`^受付中の補助金（Jグランツ）(?:で|には)、${what}$`));
      expect(count(q, old), q).toMatch(new RegExp(`^${day}までに集めた補助金（Jグランツ）のうち、いま受付中で、${what}${late}$`));
    }
    // 動きにはあって、補助金の名前には無いことばの例（データによって変わる）
    const none = (w: string): string => `名前や説明に「${w}」とある制度や、受付中の補助金（Jグランツ）は、いまの一覧にはありません。`;
    const word = ['宇宙', '原子力', '漁業', '航空', '水道', '鉄道'].find(w => count(`${w}の補助金は？`, week) === none(w) && count(`${w}の補助金は？`, today) === none(w))!;
    expect(count(`${word}の補助金は？`, old)).toBe(`${none(word)}補助金は、${day}までに集めたものです。`);
    // どれも締切を過ぎたら、0件とだけ言わず、そのあとのものが入っていないことも
    expect(grantsNow({ model, today: old }, 0)).toBe(`${day}までに集めた補助金（Jグランツ）のうち、いま受付中のものはありません。そのあとに始まった補助金は、入っていません。`);
    for (const q of ['防衛費はいくら？', '国の予算はいくら？', '持続化補助金は？', '雇用保険の基本手当は？']) expect(at(q, old), q).not.toMatch(/載せている情報は|関連する最近の動き/);
  });

  it('締切の近い補助金と、待ち受けに合うものの数にも、いつまでのものか', () => {
    expect(lines('締切が近いものは？', old).slice(0, 2)).toEqual([lead, lines('締切が近いものは？', today)[0]]);
    const said = (q: string, day: string) => lines(q, day).find(l => l.includes('条件に合うものが、'));
    // いま合うものがある待ち受けの例（データによって変わる）
    const wait = ['省エネの補助金が出たら教えて', 'GXの補助金が出たら教えて', 'デジタル化の補助金が出たら教えて', '中小企業の補助金が出たら教えて'].find(q => said(q, today) && said(q, old))!;
    const hit = (day: string) => said(wait, day);
    expect(hit(week)).toMatch(/^条件に合うものが、いま\d+件あります。$/);
    expect(hit(old)).toMatch(new RegExp(`^${staleOf(data.updates.generatedAt, old)!.day}までに集めた中では、条件に合うものが、いま\\d+件あります。$`));
  });
});

describe('載せている情報が古いとき：案件の段階は「いま」と言わず、いつまでの記録かを言う', () => {
  /** その記録がいつまでのものか（国会の議案と、人が確かめて書いた動きは、動きを集めた日より、後のことがある）。そこから7日あと（まだ言わない）と、8日あと */
  type Recorded = Parameters<typeof model.recordedAt>[0];
  const weekOf = (x: Recorded): string => addDays(jstDayOf(model.recordedAt(x))!, 7);
  const oldOf = (x: Recorded): string => addDays(jstDayOf(model.recordedAt(x))!, 8);
  const dayOf = (x: Recorded): string => staleOf(model.recordedAt(x), oldOf(x))!.day;
  const REST = 'そのあとの動きは、入っていません。';
  /** 同じ題の案件がほかに無い（あれば、並べて、どれのことかを聞く：下の「同じ題の案件を並べるときは」） */
  const alone = (m: { title: string }): boolean => model.matters.filter(x => x.title === m.title).length === 1;
  const bills = model.matters.filter(m => m.steps.length && !m.stop && alone(m) && /(?:審議中|閉会中審査)$/.test(matterStageWord(m, model.upById) ?? ''));
  const stopped = model.matters.filter(m => m.steps.length && m.stop && alone(m) && !/撤回|廃案/.test(m.stop));

  it('「どうなった？」：段階の文に、記録の日と、そのあとは入っていないこと。新しければ、これまでどおり「いま」', () => {
    expect(bills.length + stopped.length).toBeGreaterThan(0);
    for (const m of bills.slice(0, 5)) {
      const [q, word] = [`「${m.title}」はどうなった？`, matterStageWord(m, model.upById)];
      for (const on of [today, weekOf(m)]) expect(at(q, on).split('\n')[0], m.title).toBe(`「${m.title}」は、いま「${word}」の段階です。`);
      expect(at(q, oldOf(m)).split('\n')[0], m.title).toBe(`「${m.title}」は、${dayOf(m)}までの記録では、「${word}」の段階です。${REST}`);
    }
    for (const m of stopped) {
      const q = `「${m.title}」はどうなった？`;
      expect(at(q, today).split('\n')[0], m.title).toMatch(/いまの状況は「[^」]+」です。$/);
      // 年がちがえば、日付の書き方が「2026年12月14日（月）」になる：年は、くらべない
      const bare = (t: string): string => t.replace(/\d{4}年(?=\d+月\d+日（)/g, '');
      expect(bare(at(q, oldOf(m)).split('\n')[0]!), m.title).toBe(bare(at(q, today).split('\n')[0]!.replace('いまの状況は', `${dayOf(m)}までの記録では、状況は`) + REST));
    }
  });

  it('どの案件を聞いても、古い記録を「いま」のこととして言わない。いつまでの記録かは、1回だけ', () => {
    for (const m of model.matters) {
      for (const q of [`「${m.title}」はどうなった？`, `「${m.title}」が決まったら教えて`]) {
        const text = at(q, oldOf(m));
        expect(text, q).not.toMatch(/いまは「|いま「|いまの(?:段階|状況)/);
        if (q.endsWith('どうなった？')) expect(text.split(REST).length, q).toBe(2);
        expect(at(q, weekOf(m)), q).not.toContain(REST);
      }
    }
  });

  it('動きの説明：段階の行と、集めた文の中の「いまは…審議中です」も', () => {
    const u = model.visibleUpdates.find(x => /いまは.議院で審議中です。/.test(x.summary ?? ''));
    const q = (t: string) => `「${t}」をわかりやすく説明して`;
    if (u) {
      expect(at(q(u.title), today)).toMatch(/いまは.議院で審議中です。\nいまの段階は「/);
      expect(at(q(u.title), oldOf(u))).toContain(`${dayOf(u)}の時点では、`);
    }
    for (const x of model.visibleUpdates.filter(y => y.stage).slice(0, 40)) {
      const text = at(q(x.title), oldOf(x));
      expect(text, x.title).not.toMatch(/いまは.議院で|いまの(?:段階|状況)は/);
    }
  });

  it('同じ題の案件を並べるときは、終わりに1回だけ。ウォッチの一覧にも、いつまでの記録か', () => {
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const twin = (id: string, house: string) => ({
      m: matter({ id, title: '暮らしの法律の一部を改正する法律案', steps: LAW, cur: 2, updateIds: [id], summary: `${house}議員提出の法案です。` }),
      u: update({ id, title: '暮らしの法律の一部を改正する法律案', ministry: `${house}議員提出の法案`, sourceId: 'shugiin', type: 'law', stage: { steps: LAW, index: 2, label: `${house}で審議中` } })
    });
    const two = [twin('gian:shu-222-9', '衆議院'), twin('gian:san-222-9', '参議院')];
    const at0 = '2026-12-17T00:00:00.000Z';
    const m2 = makeModel({ updates: { generatedAt: at0, items: two.map(x => x.u) }, matters: { generatedAt: at0, items: two.map(x => x.m) } });
    const say = (q: string, on: string) => localAnswer(q, { model: m2, state: new AppStore(m2, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${on}T03:00:00Z`) }).getState(), screen: '', today: on }).text.split('\n');
    const line = (house: string, s: string) => `・${house}議員提出の法案：${s}`;
    const q = '「暮らしの法律の一部を改正する法律案」はどうなった？';
    expect(say(q, '2026-12-18').slice(1, 3)).toEqual(['衆議院', '参議院'].map(h => line(h, `いまは「${h}で審議中」の段階です。`)));
    expect(say(q, '2026-12-26').slice(1, 4)).toEqual([...['衆議院', '参議院'].map(h => line(h, `12月17日（木）までの記録では、「${h}で審議中」の段階です。`)), REST]);

    const store = open();
    store.watchMatter(model.matters[0]!.id);
    const list = (on: string) => ask('ウォッチしているものは？', store, on).text;
    const old = addDays(today, 8);
    const { day } = staleOf(data.updates.generatedAt, old)!;
    expect(list(addDays(today, 7))).not.toContain(REST);
    // 「新しい情報は、まだありません。」のときは、いつ集めたものかを、もう言っている
    expect(list(old)).toMatch(new RegExp(`${day}までの記録です。${REST}|いちばん新しい情報は、[^\\n]+に集めたものです。`));
  });
});

describe('国の予算が、どうなったか：言われた年度の案件で答え、無ければ、無いことと、いちばん新しい予算', () => {
  const STEPS = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];
  const at0 = '2026-12-17T00:00:00.000Z';
  const items = [
    matter({ id: 'm:r9', title: '令和9年度予算', steps: STEPS, open: [{ q: '予算の総額', s: '総額', at: 1, basis: 'said', by: 'curated' }], updateIds: ['curated:fy27'] }),
    matter({ id: 'm:h1', title: '令和8年度 補正予算（第1号）', cur: 4 }),
    matter({ id: 'm:h2', title: '令和8年度 第2次補正予算', updateIds: ['curated:hosei2'] }),
    matter({ id: 'kakugi:vat', title: '令和9年度及び令和10年度の飲食料品に係る消費税率の臨時的な引下げに関する政令', type: 'law', steps: ['検討', '政令', '開始'], cur: 1 }),
    matter({ id: 'cao:kihon', title: '令和9年度予算編成の基本方針', steps: [] })
  ];
  const kessan = { type: 'budget' as const, date: '2026-11-20', stage: { steps: STEPS, index: 5, label: '決算' } };
  const ups = [
    update({ id: 'curated:fy27', type: 'budget', sourceId: 'curated', title: '令和9年度予算、「編成の基本方針」を閣議決定', stage: { steps: STEPS, index: 0, label: '政府案を編成中' } }),
    update({ id: 'curated:hosei2', type: 'budget', sourceId: 'curated', title: '令和8年度の第2次補正予算、首相が編成を指示' }),
    update({ ...kessan, id: 'mhlw:kessan', ministry: '厚生労働省', title: '令和7年度決算の概要' }),
    update({ ...kessan, id: 'curated:kessan', sourceId: 'curated', title: '令和7年度の決算を国会に提出' })
  ];
  const life = [{ k: '成立', d: '2026.04.07', s: 'done' as const }, { k: '執行', d: 'いまここ', s: 'now' as const }];
  const made = makeModel({ budget: { ...budget, life }, updates: { generatedAt: at0, items: ups }, matters: { generatedAt: at0, items } });
  const say = (q: string, on: string, m = made): ChatReply =>
    localAnswer(q, { model: m, state: new AppStore(m, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${on}T03:00:00Z`) }).getState(), screen: '', today: on });
  const top = (q: string, on: string, n = 2) => say(q, on).text.split('\n').slice(0, n);
  const [DEC, APR] = ['2026-12-18', '2027-04-01'];
  const now = (title: string, word: string) => `「${title}」は、いま「${word}」の段階です。`;
  const then = (title: string, word: string) => `「${title}」は、2026年12月17日（木）までの記録では、「${word}」の段階です。そのあとの動きは、入っていません。`;
  const none = (name: string) => `${name}の予算の記録は、まだありません。`;
  const R9 = ['令和9年度予算', '政府案を編成中'] as const;
  const H2 = ['令和8年度 第2次補正予算', '編成を指示'] as const;
  const PASSED = '令和8年度の当初予算は、4月7日（火）に成立しました。';

  it('来年度の予算：4月からは、記録の無い年度。無いことを言って、いちばん新しい予算の段階だけ。画面は動かさず、ボタンだけ', () => {
    for (const q of ['来年度の予算はどうなった？', '来年の国の予算案はその後どうなった？', '国の来年度予算はどうなる？', '来年度の予算はもう決まりましたか？', '来年度の予算案は国会を通った？']) {
      expect(top(q, DEC), q).toEqual([now(...R9), 'これまでの動き']);
      expect(say(q, DEC).action, q).toEqual({ label: 'この動きを開く', run: { kind: 'update', id: 'curated:fy27' } });
      const a = say(q, APR);
      expect(a.text, q).toBe([none('来年度（令和10年度）'), then(...R9)].join('\n'));
      expect([a.action, a.actions], q).toEqual([undefined, [{ label: 'この動きを開く', run: { kind: 'update', id: 'curated:fy27' } }]]);
    }
    for (const q of ['今年度の予算はどうなった？', '今年の予算はもう成立した？', '2027年度の予算はどうなった？', '予算はもう成立した？']) expect(top(q, APR, 1), q).toEqual([then(...R9)]);
    expect(top('再来年度の予算はどうなった？', DEC, 3)).toEqual([none('再来年度（令和10年度）'), now(...R9)]);
    expect(top('2028年度の予算はどうなった？', DEC, 3)).toEqual([none('令和10年度（2028年度）'), now(...R9)]);
  });

  it('当初予算の案件が無い年度は、その年度の補正予算か決算。予算データの年度なら、当初予算が成立した日を先に', () => {
    for (const q of ['今年度の予算はどうなった？', '令和8年度予算はどうなった？', '2026年度の予算は成立した？']) expect(top(q, DEC), q).toEqual([PASSED, now(...H2)]);
    expect(top('昨年度の予算はどうなった？', APR)).toEqual([PASSED.replace('4月', '2026年4月'), then(...H2)]);
    // 1つの府省だけの決算（厚生労働省）は、国の決算ではない
    for (const q of ['去年の予算はどうなった？', '昨年度の決算はどうなった？']) expect(top(q, DEC, 1), q).toEqual([now('令和7年度の決算を国会に提出', '決算')]);
    expect(top('昨年度の決算はどうなった？', APR)).toEqual(['令和8年度の決算の記録は、まだありません。', then('令和7年度の決算を国会に提出', '決算')]);
    expect(top('令和5年度の予算はどうなった？', DEC)).toEqual(['令和5年度の予算の動きは、記録にありません。', now(...R9)]);
  });

  it('補正予算は、言われた回のもの。似た名前の、ちがう案件（政令・ほかの年度の予算）をえらばない', () => {
    for (const q of ['今年度の補正予算はどうなった？', '補正予算は成立した？', '第二次補正予算は成立した？']) expect(top(q, DEC, 1), q).toEqual([now(...H2)]);
    expect(top('今年度の第1次補正予算はどうなった？', DEC, 1)).toEqual([now('令和8年度 補正予算（第1号）', '執行')]);
    expect(top('令和9年度の補正予算はどうなった？', DEC, 3)).toEqual(['令和9年度の補正予算の記録は、まだありません。', now(...H2)]);
    for (const q of ['令和10年度の予算はどうなった？', '令和10年度予算の規模はどうなった？']) expect(top(q, DEC, 3), q).toEqual([none('令和10年度'), now(...R9)]);
    // 「予算」だけでは、どの年度のことか決められない
    expect(say('予算はどうなった？', DEC).text).not.toContain('の段階です');
  });

  it('ウォッチに足す頼み：記録の無い年度の予算は、似た名前のものを足さず、足していないことと、いつ足せるかを言う', () => {
    for (const [q, on, name] of [
      ['来年度の予算が決まったら教えて', APR, '来年度（令和10年度）'],
      ['令和10年度予算をウォッチして', DEC, '令和10年度'],
      ['令和10年度予算が出たら教えて', DEC, '令和10年度'],
      ['来年度の予算が出たら教えて', APR, '来年度（令和10年度）'],
      ['令和10年度の予算の規模が決まったら教えて', DEC, '令和10年度']
    ] as const) {
      const a = say(q, on);
      expect([a.text, a.effects], q).toEqual([`${none(name)}\nウォッチには足していません。記録ができたら、足せるようになります。`, undefined]);
    }
    expect(say('令和5年度の予算をウォッチして', DEC).text).toBe('令和5年度の予算の動きは、記録にありません。\nウォッチには足していません。');
    // 回だけを言った補正予算は、今年度のもの。題のはじめが同じだけの、ほかの案件（「第3次国土交通省…計画」）をえらばない
    for (const q of ['第3次補正予算が決まったら教えて', '第3次補正予算をウォッチして', '第三次補正予算が出たら教えて'])
      expect(say(q, DEC).text, q).toBe('今年度（令和8年度）の第3次補正予算の記録は、まだありません。\nウォッチには足していません。記録ができたら、足せるようになります。');
    expect(top('第3次補正予算はどうなった？', DEC, 1)).toEqual(['今年度（令和8年度）の第3次補正予算の記録は、まだありません。']);
    for (const [q, on, title] of [
      ['来年度の予算が決まったら教えて', DEC, R9[0]],
      ['今年度の予算をウォッチして', APR, R9[0]],
      ['今年度の補正予算が決まったら教えて', DEC, H2[0]],
      // 待ち受けは補助金と制度を待つものなので、「出たら」「発表されたら」も、予算の案件を足す。年度を言わなければ、いちばん新しいもの
      ['来年度の予算が出たら教えて', DEC, R9[0]],
      ['令和9年度の予算案が発表されたら教えて', DEC, R9[0]],
      ['来年度予算の規模が出たら教えて', DEC, R9[0]],
      ['予算が出たら教えて', DEC, R9[0]],
      ['予算をウォッチして', DEC, R9[0]],
      ['政府予算案が出たら知らせて', DEC, R9[0]],
      ['補正予算が出たら教えて', DEC, H2[0]],
      ['次の補正予算が決まったら教えて', DEC, H2[0]],
      ['第1次補正予算をウォッチして', DEC, '令和8年度 補正予算（第1号）']
    ] as const) expect(top(q, on, 1), q).toEqual([`ウォッチに足しました：「${title}」`]);
    // 予算の額や案のことでなければ、補助金の待ち受け。かぎかっこの名前は、そのことばのまま
    for (const q of ['予算の補助金が出たら教えて', '「令和10年度予算」が出たら教えて', '子育て予算が出たら教えて']) expect(top(q, DEC, 1)[0], q).toMatch(/^待ち受けに足しました：/);
    expect(top('今年度の予算が決まったら教えて', DEC)).toEqual([PASSED, `ウォッチに足しました：「${H2[0]}」`]);
  });

  it('案件のファイルが、まだ届いていない・読めなかったときは、記録が無いとは言わない', () => {
    for (const late of ['waiting', 'failed'] as const) {
      const m = makeModel({
        ...appData(),
        updates: { generatedAt: at0, items: ups },
        waiting: late === 'waiting' ? [DATA_FILES.matters] : [],
        missing: late === 'failed' ? [{ path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow }] : []
      });
      for (const q of ['来年度の予算はどうなった？', '来年度の予算が決まったら教えて']) {
        const a = say(q, APR, m);
        expect(a.text, q).toBe(late === 'waiting' ? '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。' : '法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。');
        expect([a.effects, acts(a).length], q).toEqual([undefined, late === 'failed' ? 1 : 0]);
      }
      expect(say('来年度の予算はどうなった？', DEC, m).text.split('\n')[0]).toBe(now('令和9年度予算、「編成の基本方針」を閣議決定', '政府案を編成中'));
    }
  });

  it('聞き方：予算の中のことば・頼みごと・額の質問は、ちがう', () => {
    const got = (q: string) => {
      const b = budgetAsk(q, DEC);
      return b && [b.year?.fy ?? 0, b.kind, b.nth, b.part];
    };
    expect(got('来年度の予算はどうなった？')).toEqual([2027, '予算', 0, '']);
    expect(got('令和８年度の第2次補正予算案は成立しましたか？')).toEqual([2026, '補正予算', 2, '']);
    expect(got('じゃあ、2027年の政府予算案の続報は？')).toEqual([2027, '予算', 0, '']);
    expect(got('来年度の予算の規模はまだ決まってないの？')).toEqual([2027, '予算', 0, '規模']);
    expect(got('決算はもう国会に提出された？')).toEqual([0, '決算', 0, '']);
    for (const q of ['予算はどうなった？', '来年度の予算は？', '来年度の予算はいくら？', '来年度の防衛予算はどうなった？', '来年度の予算が決まったら教えて', '予算が成立したらどうなる？', '令和9年度予算編成の基本方針はどうなった？', '来年度の税制改正はどうなった？']) expect(got(q), q).toBeNull();
  });

  it('実際のデータで：どの年度を聞いても、国の予算・決算のほかの案件では答えない', () => {
    for (const day of [today, addDays(today, 30), APRIL]) {
      for (let y = FY - 3; y <= FY + 4; y++) {
        for (const kind of ['予算', '補正予算', '決算']) {
          const [first = '', second = ''] = at(`${fyLabel(y)}の${kind}はどうなった？`, day).split('\n');
          if (/^この質問には/.test(first)) continue;
          const line = /^「/.test(first) ? first : second;
          expect(line, `${day} ${y} ${kind}`).toMatch(/^「令和\d+年度[^」]*(?:予算|決算)/);
          if (/^「/.test(first)) expect(first, `${day} ${y} ${kind}`).toContain(fyLabel(y));
          else expect(first, `${day} ${y} ${kind}`).toMatch(new RegExp(`^${fyLabel(y)}の.*(?:の記録は、まだありません|の動きは、記録にありません|に成立しました)。$`));
        }
      }
    }
  });
});

describe('載せている情報が、いつのものか（「最終更新はいつ？」「データは古くない？」）：集めた日時と、その古さ', () => {
  // 動きを集めた日より後の分（法律・法案と、人が書いた動き）があれば、何が、いつまで入っているか
  const gathered = (day: string) => `動きと補助金は、${collectedText(data.updates.generatedAt, day)}に集めたものです。${laterText(model.later, day) || 'そのあとのことは、入っていません。'}`;
  const money = `国の予算の額は、${model.fy.label}の当初予算です。`;
  const PROGRAMS = '制度の説明には、公式ページで確かめた日を、制度ごとに書いています。';
  const days = [today, addDays(today, 1), addDays(today, 8), addDays(today, 60)];

  it('集めた日時・何日前か・そのあとは入っていないこと。新しくても古くても同じ形で、「このサイトについて」のボタンだけ（画面は動かさない）', () => {
    const run = { kind: 'view', view: 'about', arg: 'about-sources' };
    expect(ABOUT_SECTIONS.map(s => s.id)).toContain(run.arg);
    for (const day of days) {
      for (const q of [
        ...['最終更新はいつ？', 'データは古くない？', 'データはいつのもの？', '情報はいつ更新された？', '更新日は？', 'いつの情報？', 'いつ時点のデータですか？', 'この情報は最新？', '最新の情報ですか？'],
        ...['情報が古いんだけど', 'データはいつ集めた？', '最後に更新したのはいつ？', 'このサイトは更新されていますか？', '何日前の情報？', '載せている情報はいつのもの？', 'この数字はいつの？', 'これは今日の情報？']
      ]) {
        const a = ask(q, open(), day);
        expect(a.text, `${q} ${day}`).toBe([gathered(day), money].join('\n'));
        expect([a.action, a.actions], q).toEqual([undefined, [{ label: '「このサイトについて」を開く', run }]]);
      }
    }
    expect([gathered(today), gathered(days[3]!)].map(s => /（(?:きょう|60日前)）/.exec(s)?.[0])).toEqual(['（きょう）', '（60日前）']);
  });

  it('何の情報かを言っていれば、それの日付。予算は年度、制度は確かめた日', () => {
    const day = days[3]!;
    for (const q of ['政策の動きはいつ更新された？', 'ニュースはいつのもの？', '法案の情報は最新？', 'いつの動き？']) expect(at(q, day), q).toBe(gathered(day));
    for (const q of ['補助金の情報はいつのもの？', '補助金のデータは古くない？', '補助金の更新日は？']) expect(at(q, day), q).toBe([gathered(day), PROGRAMS].join('\n'));
    for (const q of ['制度の情報は最新？', '制度はいつ確かめた？', '給付金の情報はいつのもの？']) expect(at(q, day), q).toBe([PROGRAMS, gathered(day)].join('\n'));
    for (const q of ['予算のデータはいつのもの？', 'いつの予算？', 'これは何年度の予算？', 'お金の流れは何年度？', 'この数字は去年のもの？']) {
      expect(at(q, today), q).toBe(money);
      expect(at(q, APRIL), q).toBe(`${money}今年度（${fyLabel(FY + 1)}）の予算は、まだこのサイトに入っていません。`);
    }
    for (const q of ['事業のデータはいつのもの？', '支出先の情報は最新？']) expect(at(q, day), q).toMatch(/^事業と支出先は、.*「このサイトについて」に書いています。$/);
    // どのくらいの間をあけて集めるか・止まっていないか
    for (const q of ['毎日更新される？', '更新頻度は？', '次の更新はいつ？', '更新が止まってる？', 'なぜ更新されない？', 'ニュースはいつ更新される？']) expect(at(q, day), q).toBe([gathered(day), COLLECT_RULE].join('\n'));
  });

  it('制度を開いていれば、その制度を公式ページで確かめた日', () => {
    const p = model.programs.find(x => x.checkedAt)!;
    for (const q of ['この情報はいつのもの？', 'この制度の情報はいつ確認した？', '最終更新はいつ？']) {
      expect(ask(q, open(`find/${p.id}`)).text, q).toBe([`${p.name}の説明は、${dayText(p.checkedAt!, today)}に公式ページで確かめた内容です。`, gathered(today)].join('\n'));
    }
  });

  it('動きと補助金を集めた日時がちがえば、分けて言う。日時が読めなければ、どこに書いてあるかだけ', () => {
    const say = (updates: string, jgrants: string) => {
      const m = makeModel({ updates: { generatedAt: updates, items: [] }, jgrants: { generatedAt: jgrants, items: [] } });
      return localAnswer('最終更新はいつ？', { model: m, state: new AppStore(m, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-20T03:00:00Z') }).getState(), screen: '', today: '2026-12-20' }).text.split('\n')[0];
    };
    const [a, b] = ['2026-12-16T19:30:13.035Z', '2026-12-10T19:30:00.000Z'];
    expect(say(a, a)).toBe('動きと補助金は、12月17日（木）4:30（3日前）に集めたものです。そのあとのことは、入っていません。');
    expect(say(a, b)).toBe('動きは、12月17日（木）4:30（3日前）に集めたものです。受付中の補助金は、12月11日（金）4:30（9日前）に集めたものです。そのあとのことは、入っていません。');
    expect(say(a, '')).toBe(say(a, a));
    expect(say('', '')).toBe('集めている情報源、集めた日時、答えの作り方は、「このサイトについて」に書いています。');
  });

  it('「最新の情報は？」は、動きの一覧。ほかの更新・最新・古いは、このサイトの情報のことではない', () => {
    for (const day of [today, days[2]!]) for (const q of ['最新の情報は？', '新着情報を教えて', '何か更新された？']) expect(ask(q, open(), day), q).toEqual(ask('最新の動きは？', open(), day));
    for (const q of [
      ...['最新の動きは？', '最新のニュースは？', '最新の補助金情報は？', '最新のまとめは？', 'きょうの動き', '動きの日付は？', '更新された制度は？', '補助金の更新は？', '補助金はいつまで？', '予算 令和8年度'],
      ...['運転免許の更新は？', '在留資格の更新はいつ？', '設備の更新の補助金は？', '古い家の補助金は？', '最新の設備の補助金は？', '古いエアコンを買い替えたい', 'データセンターの補助金は？', 'データはどこから？', 'この情報は正しい？', '更新されたら教えて']
    ]) expect(dataAsk(q), q).toBeNull();
    for (const q of ['最新の動きは？', '最新の補助金情報は？', '最新の情報ですか？', '更新された制度は？']) expect(latestAsk(q), q).toBe(false);
    for (const name of [...model.updates.map(u => u.title), ...model.matters.map(m => m.title), ...model.programs.map(p => p.name)]) expect([dataAsk(name), latestAsk(name)], name).toEqual([null, false]);
  });
});
