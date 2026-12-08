import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { parseFeed } from '../src/feeds.ts';
import { PoliteClient } from '../src/http.ts';
import { grantFromApi } from '../src/sources/jgrants.ts';
import { parseKakugiIndex } from '../src/sources/kakugi.ts';
import { extractList, listSource } from '../src/sources/list.ts';
import { isOfficialUrl, keepOfficialDocs, keepOfficialDocsOf, officialSites, offSiteNote, siteOf } from '../src/sources/official.ts';
import { pubcommentItems, pubcommentSource } from '../src/sources/pubcomment.ts';
import { LIST_PAGES, officialSitesOf, RSS_FEEDS } from '../src/sources/registry.ts';
import { entriesToItems, rssSource } from '../src/sources/rss.ts';
import { billListNotes, parseBillList } from '../src/sources/shugiin.ts';
import type { Ctx } from '../src/sources/types.ts';

/**
 * 項目のリンクは、情報源のサイト（と明示した公式のホスト）を指すものだけを一次情報にする。
 * 情報源の取り方ごとに、ほかのサイトを指すリンクが来たときの扱いを確かめる。
 */

const NOW = new Date('2026-12-02T00:00:00Z');
const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>${items}</channel></rss>`;
const entry = (title: string, link: string, more = '') => `<item><title>${title}</title><link>${link}</link><pubDate>Tue, 01 Dec 2026 10:00:00 +0900</pubDate>${more}</item>`;
const def = (id: string) => RSS_FEEDS.find(d => d.id === id)!;

test('情報源のサイト：go.jp の下は、go.jp のすぐ前の名前まで。その下のホストも含め、似た名前や https でないものは認めない', () => {
  assert.equal(siteOf('www.maff.go.jp'), 'maff.go.jp');
  assert.equal(siteOf('public-comment.e-gov.go.jp'), 'e-gov.go.jp');
  assert.equal(siteOf('www.example.com'), 'example.com');
  const sites = officialSites('https://www.maff.go.jp/rss.xml');
  assert.deepEqual(sites, ['maff.go.jp']);
  for (const ok of ['https://www.maff.go.jp/j/press/a.html', 'https://www.jfa.maff.go.jp/j/b.html', 'https://maff.go.jp/']) assert.equal(isOfficialUrl(ok, sites), true, ok);
  for (const ng of ['https://www.mof.go.jp/a.html', 'https://evilmaff.go.jp/a', 'https://maff.go.jp.example.com/a', 'http://www.maff.go.jp/a', 'https://user@www.maff.go.jp/a', 'https://www.maff.go.jp:8443/a', 'javascript:alert(1)', '']) {
    assert.equal(isOfficialUrl(ng, sites), false, ng);
  }
  // 明示したホストは、そのホスト（とその下）だけ
  const cao = officialSites(def('cao').url, def('cao').hosts);
  assert.equal(isOfficialUrl('https://www.fsc.go.jp/iinkai_annai/annai/annai1043.html', cao), true);
  assert.equal(isOfficialUrl('https://survey.gov-online.go.jp/', cao), true);
  assert.equal(isOfficialUrl('https://www.gov-online.go.jp/', cao), false);
  // 登録してあるどの情報源も、自分のサイトを持つ
  for (const d of [...RSS_FEEDS, ...LIST_PAGES]) assert.ok(isOfficialUrl(d.url, officialSites(d.url, d.hosts)), d.id);
});

test('RSS：ほかのサイトを指す項目は取り込まない', () => {
  const feed = parseFeed(rss(
    entry('令和9年度予算の概算要求について', 'https://evil.example/phish?x=1') +
    entry('予算の説明資料を掲載しました', 'https://www.mof.go.jp/policy/budget/a.html') +
    entry('別の府省の発表', 'https://www.mhlw.go.jp/a.html') +
    entry('スクリプト', 'javascript:alert(1)')
  ), 'https://www.mof.go.jp/news.rss');
  const items = entriesToItems(feed.entries, def('mof'), NOW);
  assert.deepEqual(items.map(i => i.links), [[{ name: '財務省', url: 'https://www.mof.go.jp/policy/budget/a.html' }]]);
  // 明示したホストの項目は取り込む
  const cao = entriesToItems(parseFeed(rss(entry('食品安全委員会（第1043回）の開催について', 'https://www.fsc.go.jp/iinkai_annai/annai/annai1043.html') + entry('よそ', 'https://www.fsc.example/a')), def('cao').url).entries, def('cao'), NOW);
  assert.deepEqual(cao.map(i => i.links[0].url), ['https://www.fsc.go.jp/iinkai_annai/annai/annai1043.html']);
});

test('新着ページ：ほかのサイトを指すリンクは、項目にしない', () => {
  const env = LIST_PAGES.find(d => d.id === 'env')!;
  const html = `<html><body><div class="p-press-release-list"><h3>2026年12月1日</h3><ul>
    <li><a href="/press/press_09999.html">環境基本計画の見直しについて</a></li>
    <li><a href="https://tohoku.env.go.jp/press/1.html">東北地方環境事務所からのお知らせ</a></li>
    <li><a href="https://www.youtube.com/watch?v=x">紹介動画を公開しました（外部サイト）</a></li>
  </ul></div></body></html>`;
  const list = extractList(html, env.url, NOW, env);
  assert.equal(list.length, 3, '読み取りの段では、すべてのリンクを拾う');
  const feed = list.map(e => ({ title: e.title, link: e.link, date: new Date(`${e.date}T00:00:00+09:00`), summary: '', categories: [], author: '' }));
  const items = entriesToItems(feed, env, NOW);
  assert.deepEqual(items.map(i => i.links[0].url), ['https://www.env.go.jp/press/press_09999.html', 'https://tohoku.env.go.jp/press/1.html']);
});

test('パブリック・コメント：e-Gov の外を指す項目は取り込まない', () => {
  const xml = rss(
    entry('意見募集（よそ）', 'https://evil.example/p?id=123', '<description>案の公示日：2026年12月1日</description>') +
    entry('意見募集（e-Gov）', 'https://public-comment.e-gov.go.jp/pcm/detail?CLASSNAME=PCMMSTDETAIL&amp;id=495260300&amp;Mode=0', '<description>案の公示日：2026年12月1日</description>')
  );
  const items = pubcommentItems(parseFeed(xml).entries, NOW);
  assert.deepEqual(items.map(i => [i.id, i.links[0].url]), [['pubcomment:495260300', 'https://public-comment.e-gov.go.jp/pcm/detail?CLASSNAME=PCMMSTDETAIL&id=495260300&Mode=0']]);
});

test('閣議案件：各回のページは、官邸のサイトの中のリンクだけを読む', () => {
  const html = '<a href="/jp/kakugi/2026/kakugi-2026120101.html">12月1日</a><a href="https://evil.example/jp/kakugi/2026/kakugi-2026120401.html">よそ</a><a href="//evil.example/jp/kakugi/2026/kakugi-2026120801.html">よそ</a>';
  assert.deepEqual(parseKakugiIndex(html, 'https://www.kantei.go.jp/jp/kakugi/index.html'), [{ key: '2026120101', url: 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120101.html' }]);
});

test('衆議院の議案：経過のページが外を指す行は読まず、本文のリンクが外を指すときは本文のリンクだけ付けない', () => {
  const tr = (no: string, keika: string, honbun: string) => `<tr><td>222</td><td>${no}</td><td>ある法律案</td><td>衆議院で審議中</td><td><a href="${keika}">経過</a><a href="${honbun}">本文</a></td></tr>`;
  const html = `<table><caption>閣法の一覧</caption>
    ${tr('1', 'keika/1.htm', 'honbun/1.htm')}
    ${tr('2', 'https://evil.example/keika/2.htm', 'honbun/2.htm')}
    ${tr('3', 'keika/3.htm', 'https://evil.example/honbun/3.htm')}
  </table>`;
  const rows = parseBillList(html, 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm');
  assert.deepEqual(rows.map(r => [r.no, r.keikaUrl, r.honbunUrl]), [
    ['1', 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1.htm', 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/honbun/1.htm'],
    ['3', 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/3.htm', '']
  ]);
  // 外を指していたリンクは、黙って落とさない：数とホストの名前を、実行の記録に書く（リンクの文字列は書かない）
  const off = { keika: [] as string[], honbun: [] as string[] };
  assert.deepEqual(parseBillList(html, 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm', off), rows);
  assert.deepEqual(off, { keika: ['https://evil.example/keika/2.htm'], honbun: ['https://evil.example/honbun/3.htm'] });
  assert.deepEqual(billListNotes(off), [
    '衆議院 議案情報: 公式のホストの一覧にないリンクの項目を1件、取り込みませんでした（evil.example）。公式のサイトなら、src/sources/shugiin.ts の SITES に足してください',
    '衆議院 議案情報: 本文のリンクが衆議院のサイトの外を指す議案が1件ありました（evil.example）。その議案には、本文のリンクを付けていません'
  ]);
  assert.deepEqual(billListNotes({ keika: [], honbun: [] }), []);
});

test('Jグランツ：リンクは補助金のIDから Jグランツのサイトの中に作る。IDにURLを入れても外には向かない', () => {
  assert.equal(grantFromApi({ id: 'https://evil.example/x', title: '補助金' }), null);
  assert.equal(grantFromApi({ id: 'a0W//evil.example', title: '補助金' }), null);
  const g = grantFromApi({ id: 'a0WJ200000CDa1bMAD', title: '補助金' })!;
  assert.equal(isOfficialUrl(g.url, officialSites('https://api.jgrants-portal.go.jp/exp/v1/public/subsidies')), true);
});

test('発表に付いた資料：情報源のサイトを指すものだけを残す', () => {
  const item: UpdateItem = {
    id: 'mof:a', date: '2026-12-01', type: 'budget', theme: 'whole', title: '予算', summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: 'https://www.mof.go.jp/a.html' }], sourceId: 'mof', firstSeen: NOW.toISOString(), importance: 60, enriched: 'rules',
    docs: [{ title: '予算のポイント', url: 'https://evil.example/a.pdf', kind: 'pdf' }, { title: '概要', url: 'https://www.mof.go.jp/b.pdf', kind: 'pdf' }]
  };
  const sites = officialSitesOf();
  assert.deepEqual(keepOfficialDocs(item, sites).docs, [{ title: '概要', url: 'https://www.mof.go.jp/b.pdf', kind: 'pdf' }]);
  const none = keepOfficialDocs({ ...item, docs: [item.docs![0]] }, sites);
  assert.equal('docs' in none, false, '残る資料がなければ、資料の欄ごと外す');
  // 資料を集める対象でない情報源（人が書いた項目など）は、そのまま
  const hand = { ...item, sourceId: 'curated' };
  assert.equal(keepOfficialDocs(hand, sites), hand);

  // 並びにかけるときは、外した資料を黙って落とさない：情報源ごとに1行、発表元の名前・件数・ホストの名前だけを記録に書く
  const logs: string[] = [];
  const other: UpdateItem = { ...item, id: 'mof:b', docs: [{ title: '動画', url: 'https://video.example/watch?v=1', kind: 'other' }, { title: '別紙', url: 'https://evil.example/b.pdf\n::error::x', kind: 'pdf' }] };
  const clean: UpdateItem = { ...item, id: 'mof:c', docs: [item.docs![1]] };
  const out = keepOfficialDocsOf([item, other, clean, hand], sites, m => logs.push(m));
  assert.deepEqual(out, [item, other, clean, hand].map(i => keepOfficialDocs(i, sites)));
  assert.equal(out[2], clean, '外すものがない項目は、そのまま');
  assert.deepEqual(logs, ['財務省: 発表に付いた資料のうち、公式のホストの一覧にないリンクのものを3件、資料として出しませんでした（evil.example、video.example）。公式のサイトなら、src/sources/registry.ts の、その情報源の hosts に足してください']);
  const quiet: string[] = [];
  keepOfficialDocsOf([clean, hand], sites, m => quiet.push(m));
  assert.deepEqual(quiet, []);
});

/** 決まった中身を返すだけの相手（robots.txt はなし）と、実行の記録を集める入れ物 */
function serve(body: string, type: string) {
  const logs: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, sleep: async () => {},
    fetchImpl: (async (input: RequestInfo | URL) => String(input).endsWith('/robots.txt') ? new Response('', { status: 404 }) : new Response(body, { headers: { 'content-type': type } })) as typeof fetch
  });
  const ctx: Ctx = { http, now: NOW, state: { http: {}, seen: {}, gian: {} }, log: msg => logs.push(msg) };
  return { ctx, logs };
}

test('出典として認めないリンクの項目を落としたときは、情報源の名前・件数・ホストを実行の記録に1行で書く', async () => {
  // 内閣府のフィードが、一覧にない政府広報のホストを指しはじめたとき
  const cao = def('cao');
  const feed = rss(
    entry('政府広報オンラインに記事を掲載しました', 'https://www.gov-online.go.jp/article/1.html') +
    entry('政府広報オンラインに記事を掲載しました（2）', 'https://www.gov-online.go.jp/article/2.html') +
    entry('食品安全委員会（第1043回）の開催について', 'https://www.fsc.go.jp/iinkai_annai/annai/annai1043.html')
  );
  const r1 = serve(feed, 'application/xml');
  const got = await rssSource(cao).run(r1.ctx);
  assert.deepEqual([got.fetched, got.items.length], [3, 1]);
  assert.deepEqual(r1.logs, [`${cao.name}: 公式のホストの一覧にないリンクの項目を2件、取り込みませんでした（www.gov-online.go.jp）。公式のサイトなら、src/sources/registry.ts の、その情報源の hosts に足してください`]);

  // 新着ページ（巡回）でも同じ
  const env = LIST_PAGES.find(d => d.id === 'env')!;
  const r2 = serve(`<html><body><div class="p-press-release-list"><h3>2026年12月1日</h3><ul>
    <li><a href="/press/press_09999.html">環境基本計画の見直しについて</a></li>
    <li><a href="https://www.youtube.com/watch?v=x">紹介動画を公開しました（外部サイト）</a></li>
  </ul></div></body></html>`, 'text/html; charset=utf-8');
  const listed = await listSource(env).run(r2.ctx);
  assert.equal(listed.items.length, 1);
  assert.equal(r2.logs.length, 1);
  assert.match(r2.logs[0], new RegExp(`^${env.name}: 公式のホストの一覧にないリンクの項目を1件、取り込みませんでした（www\\.youtube\\.com）`));

  // パブリック・コメント
  const r3 = serve(rss(
    entry('意見募集（よそ）', 'https://evil.example/p?id=123', '<description>案の公示日：2026年12月1日</description>') +
    entry('意見募集（e-Gov）', 'https://public-comment.e-gov.go.jp/pcm/detail?CLASSNAME=PCMMSTDETAIL&amp;id=495260300&amp;Mode=0', '<description>案の公示日：2026年12月1日</description>')
  ), 'application/xml');
  const pc = await pubcommentSource.run(r3.ctx);
  assert.equal(pc.items.length, 1);
  assert.deepEqual(r3.logs, ['e-Gov パブリック・コメント: 公式のホストの一覧にないリンクの項目を1件、取り込みませんでした（evil.example）。公式のサイトなら、src/sources/pubcomment.ts の SITES に足してください']);

  // 落としたものがなければ、何も書かない
  const r4 = serve(rss(entry('食品安全委員会（第1043回）の開催について', 'https://www.fsc.go.jp/iinkai_annai/annai/annai1043.html')), 'application/xml');
  await rssSource(cao).run(r4.ctx);
  assert.deepEqual(r4.logs, []);
});

test('落とした項目の記録には、リンクの文字列そのものを書かない（読めたホストの名前だけ）', () => {
  assert.equal(offSiteNote('x', []), null);
  const note = offSiteNote('x', ['javascript:alert(1)', 'not a url\n::error::x', '', 'https://a.example:8443/p', 'https://a.example:8443/q'])!;
  assert.match(note, /を5件、取り込みませんでした（読めないリンク、リンクなし、a\.example:8443）/);
  assert.doesNotMatch(note, /alert|::error::/);
});
