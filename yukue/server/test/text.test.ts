import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, amountText, calendarWhenText, capLimit, choOf, dayText, dedupeSources, field, fmtCho, fmtOku, fmtYen, looserTerms, norm, paidText, perPerson, saidWays, score, terms, todayJst, waysIn, type Term } from '../src/text.ts';

const texts = (ts: readonly Term[] | null): string[] | null => ts && ts.map(t => t.text);

test('文字合わせ：全角・半角、大文字・小文字、カタカナ・ひらがなをそろえる', () => {
  assert.equal(norm('ﾎｼﾞｮｷﾝ'), norm('ほじょきん'));
  assert.equal(norm('ホジョキン'), 'ほじょきん');
  assert.equal(norm('ＡＩ・デジタル'), 'ai・でじたる');
  assert.equal(norm('１２３'), '123');
  // 長音や記号はそのまま
  assert.equal(norm('ゼロエミッション'), 'ぜろえみっしょん');
});

test('検索のことば：空白（全角も）と読点で区切り、重なりを除く', () => {
  assert.deepEqual(texts(terms('子育て　補助金')), ['子育て', '補助金']);
  assert.deepEqual(texts(terms('消費税、法案 消費税')), ['消費税', '法案']);
  assert.deepEqual(terms('  '), []);
  assert.deepEqual(terms(undefined), []);
});

test('合い方の点数：すべてのことばを含むときだけ点が付き、重い欄ほど高い', () => {
  const fields = [field('飲食料品の消費税率を1%に下げる法案', 3), field('内閣提出の法案', 1)];
  assert.ok(score(fields, terms('消費税 法案')) > 0);
  assert.equal(score(fields, terms('消費税 存在しないことば')), 0);
  assert.ok(score([field('消費税', 3)], terms('消費税')) > score([field('消費税', 1)], terms('消費税')));
  // ことばがなければ、すべて合う
  assert.equal(score(fields, []), 1);
});

test('ほかの書き方（画面の「さがす」と同じ表）でも合い、点数は同じ。そのままのことばが無いときだけ、その書き方を言う', () => {
  const mhlw = [field('手引きの改定について', 3), field('厚生労働省', 1.2)];
  const both = [field('厚労省と厚生労働省', 3)];
  const ts = terms('厚労省');
  assert.equal(score(mhlw, ts), score(mhlw, terms('厚生労働省')));
  assert.ok(score(mhlw, ts) > 0);
  assert.equal(saidWays('厚労省', ts, new Set(waysIn(mhlw, ts))), '「厚労省」は「厚生労働省」でもさがしました。');
  assert.deepEqual(waysIn(both, ts), []);
  assert.equal(saidWays('厚労省', ts, new Set()), '');
  // 英字は、英字の続きの途中には当てない（「電気自動車」の「EV」を「EVENT」に）
  assert.equal(score([field('EVENT 2026', 3)], terms('電気自動車')), 0);
  assert.ok(score([field('EV の充電', 3)], terms('電気自動車')) > 0);
});

test('関係のない語の途中に、たまたま同じ字が入っているだけのものには合わない（「京都」の「東京都」、「EV」の「EVENT」）', () => {
  assert.equal(score([field('東京都の施設', 3)], terms('京都')), 0);
  assert.equal(score([field('EVENT 2026', 3)], terms('EV')), 0);
  assert.equal(score([field('東京都と京都府', 3)], terms('京都')), score([field('大阪府と京都府', 3)], terms('京都')));
  // 大文字ではじまる所は、語の切れ目
  assert.ok(score([field('株式会社OpenAI', 3)], terms('ai')) > 0);
  // 打ったままのことばが、関係のない語の途中にしか無いときは、ほかの書き方で合ったものとして言う
  const ts = terms('国保');
  assert.deepEqual(waysIn([field('全国保険医団体と国民健康保険', 3)], ts).map(w => w.text), ['国民健康保険']);
});

test('件数の上限：既定10、最大30、1より小さくしない', () => {
  assert.equal(capLimit(undefined), 10);
  assert.equal(capLimit(100), 30);
  assert.equal(capLimit(0), 1);
  assert.equal(capLimit(7.6), 8);
});

test('金額の書き方', () => {
  assert.equal(fmtCho(39.06), '39.1兆円');
  assert.equal(fmtCho(0.6519), '6,519億円');
  // 予算の金額：公表の正確な金額（億円）を億円に四捨五入。1兆円からは兆円の小数1桁
  assert.equal(fmtOku(456.46721), '456億円');
  assert.equal(fmtOku(8156), '8,156億円');
  assert.equal(fmtOku(9999.6), '1.0兆円');
  assert.equal(fmtOku(23456.95), '2.3兆円');
  assert.equal(fmtOku(1223092.47035), '122.3兆円');
  assert.equal(fmtOku(0.3), '1億円未満');
  assert.equal(fmtOku(0), '0億円');
  // 項目の金額：正確な金額が v と合えばそれから。なければ（または合わなければ）v を兆円のまま（億円にしない）
  assert.equal(amountText({ v: 0.05, exact: { oku: 456.46721 } }), '456億円');
  assert.equal(choOf({ v: 0.05, exact: { oku: 456.46721 } }), 0.045646721);
  assert.equal(amountText({ v: 0.05 }), '0.05兆円');
  assert.equal(amountText({ v: 0.05, exact: { oku: 700 } }), '0.05兆円');
  assert.equal(choOf({ v: 0.05, exact: { oku: 700 } }), 0.05);
  assert.equal(amountText({ v: 2.35, exact: { oku: 23456.95 } }), '2.3兆円');
  assert.equal(amountText({ v: 2.35 }), '2.4兆円');
  assert.equal(fmtYen(34928000), '3,493万円');
  assert.equal(fmtYen(590000000), '5.9億円');
  assert.equal(fmtYen(153463000000), '1,535億円');
  assert.equal(fmtYen(14713709478000), '14.7兆円');
  assert.equal(fmtYen(9800), '9,800円');
  // 1兆円から10兆円は小数2桁、1億円から100億円は小数1桁（事業と支出先の画面と同じ shared/yen.ts）
  assert.equal(fmtYen(2540000000000), '2.54兆円');
  assert.equal(fmtYen(500000000), '5.0億円');
  assert.equal(fmtYen(0), '0円');
  assert.equal(fmtYen(null), null);
  // 支出先の金額の0は、書かれていないもの
  assert.equal(paidText(0), '金額の記載なし');
  assert.equal(paidText(34928000), '3,493万円');
  assert.equal(perPerson(39.06, 122430000), '約31.9万円');
});

test('日付：日本時間のきょうと、日数の足し算', () => {
  // 日本時間では、UTC の 15時から次の日になる
  assert.equal(todayJst(new Date('2026-12-01T14:59:59Z')), '2026-12-01');
  assert.equal(todayJst(new Date('2026-12-01T15:00:00Z')), '2026-12-02');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-12-02', -7), '2026-11-25');
});

test('日付：文の中の日は「12月5日（土）」、年がちがえば4けたの年から（docs/dates.md）', () => {
  assert.equal(dayText('2026-12-05', '2026-12-05'), '12月5日（土）');
  assert.equal(dayText('2027-02-01', '2026-12-05'), '2027年2月1日（月）');
  assert.equal(dayText('2026-12-15', '2027-01-14'), '2026年12月15日（火）');
  // きょうが読めなければ年も書く。読めない日付はそのまま
  assert.equal(dayText('2026-12-05', ''), '2026年12月5日（土）');
  assert.equal(dayText('未定', '2026-12-05'), '未定');
  assert.equal(dayText('2026-13-01', '2026-12-05'), '2026-13-01');
  // 予定：データの「12.14 月」は日付から書き直す。日の決まっていない予定・ちがう日を言うことばはそのまま
  assert.equal(calendarWhenText('2026-12-14', '12.14 月', '2026-12-05'), '12月14日（月）');
  assert.equal(calendarWhenText('2027-01-05', '', '2026-12-05'), '2027年1月5日（火）');
  assert.equal(calendarWhenText('2026-12-25', '12月下旬', '2026-12-05'), '12月下旬');
  assert.equal(calendarWhenText('2026-12-14', '12.15 火', '2026-12-05'), '12.15 火');
});

test('出典：同じURLは1つにまとめ、https でないものは外す', () => {
  const out = dedupeSources([
    { name: 'A', url: 'https://example.com/a' },
    { name: 'A2', url: 'https://example.com/a' },
    { name: 'B', url: 'http://example.com/b' },
    { name: '', url: 'https://example.com/c' }
  ]);
  assert.deepEqual(out, [
    { name: 'A', url: 'https://example.com/a' },
    { name: 'https://example.com/c', url: 'https://example.com/c' }
  ]);
});

test('ゆるめた探し直し：終わりの「費」と「補助金」「助成金」を外す', () => {
  assert.deepEqual(texts(looserTerms(terms('防衛費'))), ['防衛']);
  assert.deepEqual(texts(looserTerms(terms('社会保障費 年金'))), ['社会保障', '年金']);
  assert.equal(looserTerms(terms('年金')), null, 'ゆるめられることばがない');
  assert.equal(looserTerms(terms('費')), null, '「費」だけは外さない');
  assert.equal(looserTerms(terms('旅費')), null, '外すと1字になるものは外さない');
  assert.deepEqual(texts(looserTerms(terms('ものづくり補助金'))), ['ものづくり']);
  assert.deepEqual(texts(looserTerms(terms('空き家の補助金 雇用助成金'))), [norm('空き家'), '雇用']);
  for (const w of ['補助金', '助成金', '車の補助金', '補助金適正化法', '給付金']) assert.equal(looserTerms(terms(w)), null, w);
  // 同じことばになったら、1つに
  assert.deepEqual(texts(looserTerms(terms('防衛 防衛費'))), ['防衛']);
  // 人に言うときは、打ったままの字で
  assert.deepEqual(looserTerms(terms('ｵﾝﾗｲﾝ診療費'))?.map(t => t.said), ['オンライン診療']);
});
