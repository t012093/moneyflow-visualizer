import assert from 'node:assert/strict';
import { test } from 'node:test';
import { looselyIncludes } from '../src/data.ts';
import { addDays, amountText, calendarWhenText, capLimit, choOf, dayText, dedupeSources, field, fmtCho, fmtOku, fmtYen, looserTerms, norm, perPerson, score, terms, todayJst } from '../src/text.ts';

test('文字合わせ：全角・半角、大文字・小文字、カタカナ・ひらがなをそろえる', () => {
  assert.equal(norm('ﾎｼﾞｮｷﾝ'), norm('ほじょきん'));
  assert.equal(norm('ホジョキン'), 'ほじょきん');
  assert.equal(norm('ＡＩ・デジタル'), 'ai・でじたる');
  assert.equal(norm('１２３'), '123');
  // 長音や記号はそのまま
  assert.equal(norm('ゼロエミッション'), 'ぜろえみっしょん');
});

test('検索のことば：空白（全角も）と読点で区切り、重なりを除く', () => {
  assert.deepEqual(terms('子育て　補助金'), ['子育て', '補助金']);
  assert.deepEqual(terms('消費税、法案 消費税'), ['消費税', '法案']);
  assert.deepEqual(terms('  '), []);
  assert.deepEqual(terms(undefined), []);
});

test('合い方の点数：すべてのことばを含むときだけ点が付き、重い欄ほど高い', () => {
  const fields = [field('飲食料品の消費税率を1%に下げる法案', 3), field('内閣提出の法案', 1)];
  assert.ok(score(fields, terms('消費税 法案')) > 0);
  assert.equal(score(fields, terms('消費税 存在しないことば')), 0);
  assert.ok(score([field('消費税', 3)], ['消費税']) > score([field('消費税', 1)], ['消費税']));
  // ことばがなければ、すべて合う
  assert.equal(score(fields, []), 1);
});

test('同じことばの、ほかの書き方（「子供」「こども」「子ども」、「手当て」、呼び名の中の「の」）でも合う', () => {
  const at = (text: string, query: string) => score([field(text, 2)], terms(query));
  for (const q of ['子供', 'こども', '子ども']) for (const t of ['子供の医療', 'こども家庭庁', '子ども・子育て']) assert.ok(at(t, q) > 0, `${q}：${t}`);
  assert.equal(at('子ども手当、こども手当', '子供手当て'), at('子ども手当、こども手当', '子ども手当'));
  // カタカナの入った呼び名も（くらべるときは、ひらがなにそろえてある）
  for (const q of ['政治とカネ', '政治とお金']) assert.ok(at('政治資金規正法の一部を改正する法律案', q) > 0, q);
  assert.ok(at('高校無償化', '高校の無償化') > 0);
  assert.equal(at('東京大学', '東京の大学'), 0);
  // ひらがなで打った、制度と予算のことば
  assert.ok(at('児童手当の支給', 'じどうてあて') > 0);
  assert.ok(at('令和9年度予算', 'よさん') > 0);
  assert.equal(at('離婚の相談', 'もりこんで'), 0);
  assert.ok(looselyIncludes('こども家庭庁', '子ども家庭庁'));
});

test('3文字までの英字のことば（「IT」「EV」）は、ほかの英字のことばの一部には合わない', () => {
  const at = (text: string, query: string) => score([field(text, 2)], terms(query));
  assert.equal(at('INPITの公募', 'IT'), 0);
  assert.equal(at('Development', 'ＥＶ'), 0);
  assert.ok(at('中小企業のIT導入', 'it') > 0);
  // 欄のはじめに書いてあれば、少し上げる
  assert.ok(at('IT導入補助金', 'IT') > at('中小企業のIT導入', 'IT'));
  assert.equal(at('Item と IT', 'IT'), at('中小企業のIT導入', 'IT'));
  assert.ok(looselyIncludes('IT総合戦略本部', 'IT'));
  assert.ok(!looselyIncludes('INPIT', 'IT'));
});

test('府省や団体の略した名前（「国交省」「JICA」）は、正式な名前にも合う', () => {
  const at = (text: string, query: string) => score([field(text, 2)], terms(query));
  assert.equal(at('国土交通省', '国交省'), at('国土交通省', '国土交通省'));
  assert.ok(at('独立行政法人国際協力機構', 'ＪＩＣＡ') > 0);
  assert.ok(at('国交省の写し', '国交省') > 0, '略した名前のままで書いてあるものにも合う');
  assert.equal(at('国土交通省の道路', '国交省 農水省'), 0);
  assert.equal(at('国土の交通', '国交省'), 0);
  // 府省で絞るとき（list_updates・search_projects の ministry）
  assert.ok(looselyIncludes('国土交通省　海上保安庁', '国交省'));
  assert.ok(looselyIncludes('国土交通省　海上保安庁', '海保'));
  assert.ok(!looselyIncludes('農林水産省', '国交省'));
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
  assert.equal(fmtYen(null), null);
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

test('ゆるめた探し直し：終わりの「費」を外す', () => {
  assert.deepEqual(looserTerms(['防衛費']), ['防衛']);
  assert.deepEqual(looserTerms(['社会保障費', '年金']), ['社会保障', '年金']);
  assert.equal(looserTerms(['年金']), null, 'ゆるめられることばがない');
  assert.equal(looserTerms(['経費'.slice(1)]), null, '「費」だけは外さない');
  assert.equal(looserTerms(['旅費']), null, '外すと1字になるものは外さない');
});
