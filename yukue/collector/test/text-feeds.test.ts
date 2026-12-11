import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findFeedLinks, parseFeed } from '../src/feeds.ts';
import { decodeBody } from '../src/http.ts';
import { canonicalUrl, cleanTitle, extractAmount, jstDate, lawName, parseDate, parseJaDate, plainKanji, plainRadical, plainStrings, RADICALS, stripTags, toHalfWidth } from '../src/text.ts';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

test('和暦と西暦の日付を読む', () => {
  assert.equal(parseJaDate('令和 8年11月 6日'), '2026-11-06');
  assert.equal(parseJaDate('令和８年１１月２０日（金）'), '2026-11-20');
  assert.equal(parseJaDate('令和元年5月1日'), '2019-05-01');
  assert.equal(parseJaDate('2026/12/21 23:59'), '2026-12-21');
  assert.equal(parseJaDate('／'), null);
});

test('秒が抜けた日時や、曜日のない日時も読める', () => {
  assert.equal(parseDate('2026-11-20T15:00:Z')?.toISOString(), '2026-11-20T15:00:00.000Z');
  assert.equal(jstDate(parseDate('2026-11-20T15:00:Z')!), '2026-11-21');
  assert.equal(jstDate(parseDate('25 Nov 2026 02:30:00 +0900')!), '2026-11-25');
  assert.equal(parseDate('Tue, 24 Nov 2026 17:00:00 JST')?.toISOString(), '2026-11-24T08:00:00.000Z');
  assert.equal(parseDate('きのう'), null);
});

test('金額を取り出す', () => {
  assert.equal(extractAmount('予備費から6,519億円を使う'), '6,519億円');
  assert.equal(extractAmount('１兆１，４８１億円'.replace('，', ',')), '1兆1,481億円');
  assert.equal(extractAmount('上限は200万円、補助率は3分の2'), '200万円');
  assert.equal(extractAmount('約2万4,000件を掲載'), undefined);
});

test('全角の英数字だけを半角にし、かっこは残す', () => {
  assert.equal(toHalfWidth('令和８年第１７回（ＩＣＣ）'), '令和8年第17回（ICC）');
  assert.equal(cleanTitle('  法律案\n  － 概要 －  '), '法律案 － 概要 －');
});

test('部首の字（康熙部首・CJK部首補助）を、ふつうの漢字にする。全角の記号やかっこ・英数字は、そのまま', () => {
  // Jグランツに載っていた題（a0WfQ000003tCA5UAM）。「⼩」「⾦」「⼀」「⼯」は康熙部首の字
  const title = '⼩規模事業者持続化補助⾦＜⼀般型 災害支援枠（令和8年熊本地震）＞2次公募【商⼯会地区】';
  const plain = '小規模事業者持続化補助金＜一般型 災害支援枠（令和8年熊本地震）＞2次公募【商工会地区】';
  assert.equal(plainKanji(title), plain);
  assert.equal(cleanTitle(title), plain, '題を整えるときに、ふつうの漢字にする');
  assert.equal(stripTags(`<p>${title}</p>`), plain, 'フィードの説明文も');
  assert.doesNotMatch(plainKanji(title), RADICALS);
  // 行政事業レビューの文に出た、互換分解を持たない CJK部首補助の字（「国⺠」「成⻑」）
  assert.equal(plainKanji('官公⺠連携・成⻑志向'), '官公民連携・成長志向');
  assert.equal(plainKanji('⺟子'), '母子', '互換分解を持つ CJK部首補助の字は、NFKC のとおり');
  // ふつうの漢字の分からない字は作らず、そのまま残す
  assert.equal(plainRadical('\u2E80'), null);
  assert.equal(plainKanji('\u2E80'), '\u2E80');
  // 全角の記号・かっこ・英数字・半角カナには触らない（文字列全体の NFKC はしない）
  assert.equal(plainKanji('（ＩＣＣ）＜１＞【ｱ】〜'), '（ＩＣＣ）＜１＞【ｱ】〜');
});

test('JSON にする値の文字列（オブジェクトの名前も）を、ふつうの漢字にする。変わるところが無ければ、同じものを返す', () => {
  const v = { items: [{ id: 'a', title: '補助⾦', by: { '⽂部科学省': 1 }, n: 3, ok: true, none: null }] };
  assert.deepEqual(plainStrings(v), { items: [{ id: 'a', title: '補助金', by: { 文部科学省: 1 }, n: 3, ok: true, none: null }] });
  assert.equal(v.items[0].title, '補助⾦', 'もとの値は変えない');
  const same = { items: [{ id: 'b', title: '補助金' }] };
  assert.equal(plainStrings(same), same);
});

test('成立した法律の名前：議案の題の終わりの「案」だけを取る（「法律案」も「…法案」も）', () => {
  assert.equal(lawName('消費税法の一部を改正する法律案'), '消費税法の一部を改正する法律');
  assert.equal(lawName('特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法案'), '特定貨物保険契約及び特定船舶保険契約の履行の確保に関する特別措置法');
  assert.equal(lawName('こども基本法'), 'こども基本法', '「案」で終わらない題はそのまま');
  assert.equal(lawName('法律案の概要について'), '法律案の概要について', '終わり以外の「法律案」には触らない');
  assert.equal(lawName('令和9年度予算編成の基本方針の原案'), '令和9年度予算編成の基本方針の原案', '法律でないものの「案」は取らない');
  assert.equal(lawName(lawName('裁判官の報酬等に関する法律の一部を改正する法律案')), '裁判官の報酬等に関する法律の一部を改正する法律', '2度かけても変わらない');
});

test('二重にエスケープされた説明文をテキストにする', () => {
  assert.equal(stripTags('案の公示日：2026/11/21&lt;br/&gt;受付締切日時：2026/12/21 23:59'), '案の公示日：2026/11/21\n受付締切日時：2026/12/21 23:59');
});

test('重複判定用のURLにそろえる', () => {
  assert.equal(canonicalUrl('http://www.mof.go.jp/a.html?utm_source=x&id=1#top'), 'https://www.mof.go.jp/a.html?id=1');
  assert.equal(canonicalUrl('/rss/news.xml', 'https://www.digital.go.jp/'), 'https://www.digital.go.jp/rss/news.xml');
});

test('RSS 2.0（財務省）を読む', () => {
  const feed = parseFeed(fixture('mof.rss').toString('utf8'));
  assert.equal(feed.title, '財務省：新着RSS');
  assert.equal(feed.entries.length, 8);
  const first = feed.entries[0];
  assert.equal(first.title, '国債市場特別参加者会合（第122回）開催日程');
  assert.equal(first.link, 'https://www.mof.go.jp/about_mof/councils/meeting_of_jgbsp/press_release/261124.html');
  assert.equal(jstDate(first.date!), '2026-11-24');
});

test('RSS 1.0（厚生労働省、CDATAの題）を読む', () => {
  const feed = parseFeed(fixture('mhlw.rdf').toString('utf8'));
  assert.equal(feed.entries.length, 6);
  assert.equal(feed.entries[0].title, '第134回労働政策審議会労働条件分科会労災保険部会資料');
  assert.equal(feed.entries[0].author, '厚生労働省');
  assert.equal(jstDate(feed.entries[0].date!), '2026-11-24');
});

test('Shift_JIS のフィード（総務省）を、XML宣言から文字コードを判断して読む', () => {
  const xml = decodeBody(fixture('soumu.rdf'), 'text/xml');
  const feed = parseFeed(xml);
  assert.equal(feed.entries.length, 5);
  assert.equal(feed.entries[0].title, '令和8年熊本地震による被災地方公共団体における職員採用情報');
});

test('Atom を読み、rel=alternate のリンクを使う', () => {
  const feed = parseFeed(`<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>お知らせ</title>
    <entry><title>制度を見直しました</title><link rel="self" href="https://example.go.jp/a.atom"/><link rel="alternate" href="https://example.go.jp/a.html"/>
    <updated>2026-11-24T10:00:00+09:00</updated><summary type="html">&lt;p&gt;概要です&lt;/p&gt;</summary><category term="制度"/></entry></feed>`);
  assert.deepEqual(feed.entries.map(e => [e.title, e.link, e.summary, e.categories[0]]), [['制度を見直しました', 'https://example.go.jp/a.html', '概要です', '制度']]);
});

test('項目のリンクが省略して書かれたフィード（防衛省）は、フィードのURLをもとに補う', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" ?><rss version="2.0"><channel><title>防衛省・自衛隊</title>
    <item><title>多軌道観測実証衛星の打上げについて</title><link>/j/press/news/2026/11/24c.html</link><guid isPermaLink="true">/j/press/news/2026/11/24c.html</guid><pubDate>Tue, 24 Nov 2026 18:00:36 +0900</pubDate></item></channel></rss>`;
  assert.equal(parseFeed(xml, 'https://www.mod.go.jp/j/rss/news.xml').entries[0].link, 'https://www.mod.go.jp/j/press/news/2026/11/24c.html');
  assert.equal(parseFeed(xml).entries[0].link, '/j/press/news/2026/11/24c.html', 'もとのURLが分からなければ、そのまま返す（あとで https でないものとして落ちる）');
});

test('フィードでないものは、分かる言葉で失敗する', () => {
  assert.throws(() => parseFeed('<html><body>403</body></html>'), /フィードとして読めません/);
});

test('ページからフィードのURLを見つける', () => {
  const html = '<head><link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" title="新着" href="/rss/news.xml"></head>';
  assert.deepEqual(findFeedLinks(html, 'https://www.digital.go.jp/'), ['https://www.digital.go.jp/rss/news.xml']);
});
