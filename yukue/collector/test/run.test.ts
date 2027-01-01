import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { buildMatters, rewordMatters } from '../src/derive/matters.ts';
import { billNosOf, billUrlsOf } from '../src/derive/run.ts';
import { PoliteClient } from '../src/http.ts';
import { jgrantsSource } from '../src/sources/jgrants.ts';
import { kakugiSource } from '../src/sources/kakugi.ts';
import { rssSource } from '../src/sources/rss.ts';
import { billProgress, billProgressFromEvents, followUpBills, GONE_AFTER_DAYS, parseKeika, shugiinSource, UNDATED } from '../src/sources/shugiin.ts';
import type { BillState, CollectorState, Ctx } from '../src/sources/types.ts';
import { lawName } from '../src/text.ts';

/**
 * 情報源を、にせの通信相手に向けて最初から最後まで走らせる。
 * 2回目以降に「変わったところだけ取りに行く」ことを、ここで確かめる。
 */

const bytes = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const NOW = new Date('2026-11-24T16:00:00Z'); // 日本時間 11月25日 1時

type Handler = (url: string, headers: Record<string, string>) => Response | undefined;

function site(handler: Handler) {
  const calls: string[] = [];
  const logs: string[] = [];
  const state: CollectorState = { http: {}, seen: {}, gian: {} };
  /** 通信した時刻（state/http.json の fetchedAt）になる時計。ctx.now と同じ時刻から始める。回の時刻を進めるテストは、これも進める */
  const clock = { now: NOW };
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)',
    minIntervalMs: 1500,
    timeoutMs: 5000,
    state: state.http,
    sleep: async () => {},
    now: () => clock.now.getTime(),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      return handler(url, (init?.headers ?? {}) as Record<string, string>) ?? new Response('not found', { status: 404 });
    }) as typeof fetch
  });
  const ctx: Ctx = { http, now: NOW, state, log: msg => logs.push(msg) };
  return { ctx, calls, logs, state, clock };
}

test('RSS：2回目は条件付きで取りに行き、変わっていなければ読み込みを省く', async () => {
  const source = rssSource({ id: 'mof', name: '財務省 新着情報', url: 'https://www.mof.go.jp/news.rss', ministry: '財務省' });
  const seenHeaders: Record<string, string>[] = [];
  const { ctx } = site((_url, headers) => {
    seenHeaders.push(headers);
    if (headers['if-none-match'] === '"v1"') return new Response(null, { status: 304 });
    return new Response(bytes('mof.rss'), { headers: { 'content-type': 'application/rss+xml', etag: '"v1"' } });
  });
  const first = await source.run(ctx);
  assert.equal(first.fetched, 8);
  assert.ok(first.items.length > 0 && first.items.every(i => i.sourceId === 'mof' && i.ministry === '財務省'));
  assert.equal(first.unchanged, undefined);
  const second = await source.run(ctx);
  assert.deepEqual(second, { items: [], fetched: 0, unchanged: true });
  assert.equal(seenHeaders[1]['if-none-match'], '"v1"');
});

test('RSS：フィードとして読めない返事は、その情報源の失敗として投げる', async () => {
  const source = rssSource({ id: 'x', name: 'こわれたフィード', url: 'https://example.go.jp/news.rss', ministry: '◯◯省' });
  const { ctx } = site(() => new Response('<html><body>メンテナンス中</body></html>', { headers: { 'content-type': 'text/html' } }));
  await assert.rejects(source.run(ctx), /フィードとして読めません/);
});

test('閣議案件：まだ見ていない回だけを読み、一覧が変わらなければ何も取りに行かない', async () => {
  const INDEX = 'https://www.kantei.go.jp/jp/kakugi/index.html';
  let index = bytes('kakugi-index.html').toString('utf8');
  const { ctx, calls, state } = site(url => {
    if (url === INDEX) return new Response(index, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (/\/kakugi-\d{10}\.html$/.test(url)) return new Response(bytes('kakugi-meeting.html'), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    return undefined;
  });
  const source = kakugiSource(2);
  const first = await source.run(ctx);
  // 新しい順に2回分だけ
  assert.deepEqual(calls.slice(1), ['https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112401.html', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112001.html']);
  assert.ok(first.items.length > 0 && first.fetched > 0);
  assert.deepEqual(Object.keys(state.seen).sort(), ['kakugi:2026112001', 'kakugi:2026112401']);
  assert.ok(first.items.every(i => i.links[0].url.startsWith('https://www.kantei.go.jp/jp/kakugi/2026/kakugi-20261')));

  // 読み残しがあるうちは、一覧が変わっていなくても、古いほうへ順に続きを読む
  calls.length = 0;
  const second = await source.run(ctx);
  assert.deepEqual(calls.slice(1), ['https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026111701.html', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026111301.html']);
  assert.equal(second.unchanged, undefined);
  await source.run(ctx);
  assert.equal(Object.keys(state.seen).length, 6);

  // すべて読み終えたら、一覧が変わるまでは一覧だけを確かめる
  calls.length = 0;
  assert.deepEqual(await source.run(ctx), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [INDEX]);

  // 新しい回が載ったら、その回だけを読む
  index = index.replace('kakugi-2026112401.html', 'kakugi-2026112701.html');
  calls.length = 0;
  const fresh = await source.run(ctx);
  assert.deepEqual(calls.slice(1), ['https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026112701.html']);
  assert.ok(fresh.items.every(i => i.date === '2026-11-27'));
});

/**
 * 議案の経過のページの写し。一覧（fixtures/shugiin-list.html）で「成立」の法案（衆法 222-2・閣法 222-2）には、公布まで載ったページを、
 * ほかの法案には審議中のページを返す（成立した法案は、公布を記録するまで経過を読み直しつづけるので：sources/shugiin.ts の followUpBills）
 */
const keikaFixture = (url: string) => bytes(/\/keika\/(?:1DE374A|1DE3442)\.htm$/.test(url) ? 'shugiin-keika-promulgated.html' : 'shugiin-keika-pending.html');

test('議案：審議状況が変わった法案の経過だけを取りに行く', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const sjis = { headers: { 'content-type': 'text/html; charset=Shift_JIS' } };
  let extra = '';
  const { ctx, calls, state, logs } = site(url => {
    if (url === LIST) return new Response(Buffer.concat([bytes('shugiin-list.html'), Buffer.from(extra)]), sjis);
    if (url.includes('/keika/')) return new Response(keikaFixture(url), sjis);
    return undefined;
  });
  const source = shugiinSource();
  const first = await source.run(ctx);
  const keika = (list: string[]) => list.filter(u => u.includes('/keika/'));
  assert.equal(first.fetched, 8, '一覧の行数（同じ法案が2か所に載っている分も数える）');
  assert.equal(keika(calls).length, 6, '同じ法案は1回だけ取りに行く');
  assert.equal(first.items.length, 6);
  assert.equal(Object.keys(state.gian).length, 6);

  calls.length = 0;
  assert.deepEqual(await source.run(ctx), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);

  // 一覧は変わったが、どの法案も審議状況が同じなら、経過は取りに行かない
  extra = '<!-- 1 -->';
  calls.length = 0;
  assert.equal((await source.run(ctx)).items.length, 0);
  assert.equal(keika(calls).length, 0);

  // 1本だけ審議状況が進んだ
  extra = '<!-- 2 -->';
  state.gian['gian:kaku-222-1'] = { status: '衆議院で審議中' };
  calls.length = 0;
  const moved = await source.run(ctx);
  assert.deepEqual(keika(calls), ['https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm']);
  assert.deepEqual(moved.items.map(i => i.id), ['gian:kaku-222-1']);
  assert.equal(state.gian['gian:kaku-222-1'].status, '参議院で審議中');
  assert.deepEqual(logs, []);
});

test('議案：1回に読むページ数の上限を超えた分は、次の回に回す', async () => {
  const sjis = { headers: { 'content-type': 'text/html; charset=Shift_JIS' } };
  let extra = '';
  const { ctx, state, logs } = site(url => (url.includes('/keika/') ? new Response(keikaFixture(url), sjis) : new Response(Buffer.concat([bytes('shugiin-list.html'), Buffer.from(extra)]), sjis)));
  const source = shugiinSource(4);
  assert.equal((await source.run(ctx)).items.length, 4);
  assert.match(logs[0], /上限（4ページ）/);
  // 一覧が変わっていなくても、読み残しは次の回に続ける
  assert.equal((await source.run(ctx)).items.length, 2);
  assert.equal(Object.keys(state.gian).length, 6);
  assert.deepEqual(await source.run(ctx), { items: [], fetched: 0, unchanged: true });
  extra = '<!-- 次の日 -->';
  assert.equal((await source.run(ctx)).items.length, 0);
});

test('議案：経過のページが1本取れなくても、ほかの法案は続ける', async () => {
  const sjis = { headers: { 'content-type': 'text/html; charset=Shift_JIS' } };
  let down = true;
  const { ctx, state, logs, calls } = site(url => {
    if (down && url.endsWith('/keika/1DE342E.htm')) return new Response('gone', { status: 404 });
    return url.includes('/keika/') ? new Response(keikaFixture(url), sjis) : new Response(bytes('shugiin-list.html'), sjis);
  });
  const source = shugiinSource();
  const r = await source.run(ctx);
  assert.equal(r.items.length, 5);
  assert.equal(state.gian['gian:kaku-222-1'], undefined);
  assert.match(logs.join('\n'), /gian:kaku-222-1 の経過を取得できませんでした/);
  // 取れなかった法案は、一覧が変わっていなくても、次の回にもう一度試す
  down = false;
  calls.length = 0;
  const again = await source.run(ctx);
  assert.deepEqual(again.items.map(i => i.id), ['gian:kaku-222-1']);
  assert.equal(calls.filter(u => u.includes('/keika/')).length, 1);
});

test('議案：一覧が「成立」になったのを初めて見た日を、議案の記録に残す。すでに「成立」と記録していた法案には付けず、ほかの審議状況になったら外す', async () => {
  const sjis = { headers: { 'content-type': 'text/html; charset=Shift_JIS' } };
  const { ctx, state } = site(url => (url.includes('/keika/') ? new Response(keikaFixture(url), sjis) : new Response(bytes('shugiin-list.html'), sjis)));
  const voted = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' }];
  // 一覧（fixtures/shugiin-list.html）では、閣法 222-2 と衆法 222-2 が「成立」、閣法 222-1 は「参議院で審議中」
  state.gian['gian:kaku-222-2'] = { status: '参議院で審議中', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE3442.htm', events: voted.slice(0, 2) };
  // この欄を持つ前に「成立」と記録した法案（公布をまだ記録していないので、経過を読み直す）
  state.gian['gian:shu-222-2'] = { status: '成立', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE374A.htm', events: voted };
  // 「成立」と記録したあとで、一覧がほかの審議状況になった法案
  state.gian['gian:kaku-222-1'] = { status: '成立', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm', events: voted, passedSeen: '2026-11-20' };
  await shugiinSource().run(ctx);
  assert.deepEqual([state.gian['gian:kaku-222-2'].status, state.gian['gian:kaku-222-2'].passedSeen], ['成立', '2026-11-25'], '今回「成立」になった：きょう（日本時間）');
  assert.deepEqual([state.gian['gian:shu-222-2'].status, 'passedSeen' in state.gian['gian:shu-222-2']], ['成立', false], '前から「成立」：初めて見た日は分からないので、付けない');
  assert.ok(state.gian['gian:shu-222-2'].events?.some(e => /^公布/.test(e.text)), '読み直して、公布を記録した');
  assert.deepEqual([state.gian['gian:kaku-222-1'].status, 'passedSeen' in state.gian['gian:kaku-222-1']], ['参議院で審議中', false]);
  assert.equal(state.gian['gian:san-222-1'].passedSeen, undefined, '成立していない法案には付けない');
});

test('議案：経過を読み直しつづけている法案が一覧に見当たらなくても、1日は読み直す法案のままにし、それでも見当たらなければ、記録に1行書いて、読み直すのをやめる（一覧を毎回、条件なしで受け取りつづけない）', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const sjis = { 'content-type': 'text/html; charset=Shift_JIS' };
  const conditional: boolean[] = [];
  const { ctx, calls, state, logs } = site((url, headers) => {
    if (url.includes('/keika/')) return new Response(keikaFixture(url), { headers: sjis });
    conditional.push('if-none-match' in headers);
    return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjis, etag: '"v1"' } });
  });
  await shugiinSource().run(ctx);
  // 前の国会で成立し、公布をまだ記録していない法案が2本（成立させた議決まで記録した法案と、それも無い法案）。いまの一覧（fixtures/shugiin-list.html）には載っていない
  const gone = (no: number, events: BillState['events']): BillState => ({ status: '成立', url: `${KEIKA}1DE2E0${no}.htm`, events, passedSeen: '2026-11-20' });
  state.gian['gian:kaku-221-61'] = gone(1, [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-18', at: 3, text: '参議院で可決し、成立' }]);
  state.gian['gian:kaku-221-62'] = gone(2, [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }]);
  assert.equal(followUpBills(state.gian, '2026-11-25', state.seen).size, 2);
  const pages = [`${KEIKA}1DE2E01.htm`, `${KEIKA}1DE2E02.htm`];
  const marks = (kind: 'missing' | 'gone') => Object.keys(state.seen).filter(k => k.startsWith(`gian-${kind}:`)).sort();
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  const run = (days: number) => {
    calls.length = 0;
    conditional.length = 0;
    return shugiinSource().run({ ...ctx, now: at(days) });
  };
  // 初めて見当たらなかった回：見当たらなかった印を付け、記録に1行書く。一覧のページが欠けて届いただけかもしれないので、読み直す法案のまま
  const r = await run(0);
  assert.deepEqual([calls, conditional], [[LIST], [false]], '読み直す法案があるので、一覧は条件なしで受け取る。一覧にない法案の経過は、取りに行かない');
  assert.deepEqual(r.items, []);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^議案: .*2件（gian:kaku-221-61、gian:kaku-221-62）が、一覧にありませんでした。.*次の回にもう一度探します（1日たっても無ければ、この法案の経過は、もう読み直しません）$/);
  assert.deepEqual([marks('missing'), marks('gone')], [pages.map(u => `gian-missing:${u}`), []], '前は、1回見当たらなかっただけで外れた印を付け、一覧に戻っても読み直さなかった');
  assert.equal(state.seen[`gian-missing:${pages[0]}`], NOW.toISOString());
  assert.equal(followUpBills(state.gian, '2026-11-25', state.seen).size, 2, '読み直す法案のまま');
  // 半日後の回：まだ1日たっていないので、読み直す法案のまま（一覧を条件なしで受け取り、もう一度探す。同じことを、もう一度は書かない）
  await run(0.5);
  assert.deepEqual([calls, conditional, logs.length], [[LIST], [false], 1]);
  assert.deepEqual([marks('missing'), marks('gone')], [pages.map(u => `gian-missing:${u}`), []]);
  assert.equal(state.seen[`gian-missing:${pages[0]}`], NOW.toISOString(), '初めて見当たらなかった日時のまま');
  // 初めて見当たらなかったときから1日たった回：まだ見当たらない。外れたとして記録に1行書き、読み直すのをやめる
  assert.equal(GONE_AFTER_DAYS, 1);
  await run(GONE_AFTER_DAYS);
  assert.deepEqual([calls, conditional], [[LIST], [false]]);
  assert.equal(logs.length, 2);
  assert.match(logs[1], /^議案: .*2件（gian:kaku-221-61、gian:kaku-221-62）が、一覧にありません。.*もう読み直しません$/);
  assert.deepEqual([marks('missing'), marks('gone')], [[], pages.map(u => `gian-gone:${u}`)]);
  assert.equal(state.seen[`gian-gone:${pages[0]}`], at(GONE_AFTER_DAYS).toISOString());
  assert.equal(followUpBills(state.gian, '2026-11-26', state.seen).size, 0);
  // 次の回からは、ふだんどおり（一覧は条件付きで確かめ、変わっていなければ何もしない。同じことを、もう一度は書かない）
  assert.deepEqual(await run(1.5), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual([calls, conditional, logs.length], [[LIST], [true], 2]);
});

/** 議案の一覧のページの形（種類ごとの表）の HTML。行は、回次・番号・件名・審議状況・経過のページの名前 */
const listPage = (kind: string, rows: [kaiji: string, no: string, title: string, status: string, keika: string][]): string =>
  `<html><body><table><caption>${kind}の一覧</caption>${rows.map(([kaiji, no, title, status, keika]) => `<tr><td>${kaiji}</td><td>${no}</td><td>${title}</td><td>${status}</td><td><a href="./keika/${keika}.htm">経過</a></td><td></td></tr>`).join('')}</table></body></html>`;
/** 経過のページの形（項目と内容の2列の表）の HTML */
const keikaPage = (keika: Record<string, string>): string => `<html><body><table>${Object.entries(keika).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></body></html>`;

test('議案：同じ議案の行が一覧に2つ載っているとき（参議院が修正して回付した法案など）は、「成立」の行だけを読み、記録は1つ', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  // 第189回国会の議案の一覧（kaiji189.htm。2026-12-20 に読んだ）の行の形。閣法 43 は「成立」と「参議院回付案（同意）」の2行、
  // 参法 12 は「議決不要」と「参議院議了」の2行（どちらも「成立」でないので、最初の行を読む）。行の順を逆にした一覧も見る
  const haken = '労働者派遣事業の適正な運営の確保及び派遣労働者の保護等に関する法律等の一部を改正する法律案';
  const cabinet: Parameters<typeof listPage>[1] = [['189', '43', haken, '成立', '48C6'], ['189', '43', haken, '参議院回付案（同意）', '4A86']];
  const member: Parameters<typeof listPage>[1] = [['189', '12', '公職選挙法の一部を改正する法律案', '議決不要', '4A12'], ['189', '12', '公職選挙法の一部を改正する法律案', '参議院議了', '4A1A']];
  // 「成立」の行の経過のページの欄（48C6.htm。2026-12-20 に読んだ）：参議院が修正し、公布まで載っている。成立させた議決（衆議院の同意）は、もう1つの行のページにある
  const enacted = {
    衆議院議案受理年月日: '平成27年 3月13日', '衆議院付託年月日／衆議院付託委員会': '平成27年 5月12日 ／ 厚生労働', '衆議院審議終了年月日／衆議院審議結果': '平成27年 6月19日 ／ 可決',
    参議院議案受理年月日: '平成27年 6月19日', '参議院付託年月日／参議院付託委員会': '平成27年 7月 8日 ／ 厚生労働', '参議院審議終了年月日／参議院審議結果': '平成27年 9月 9日 ／ 修正',
    '公布年月日／法律番号': '平成27年 9月18日 ／ 73'
  };
  for (const reversed of [false, true]) {
    const order = <T>(rows: T[]) => (reversed ? [...rows].reverse() : rows);
    const { ctx, calls, state, logs } = site((url, headers) => {
      if (url === LIST) return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(listPage('閣法', order(cabinet)) + listPage('参法', member), { headers: { ...html, etag: '"v1"' } });
      if (url === `${KEIKA}48C6.htm`) return new Response(keikaPage(enacted), { headers: html });
      return new Response(keikaPage({ 参議院議案受理年月日: '平成27年 7月23日' }), { headers: html });
    });
    const keika = () => calls.filter(u => u.includes('/keika/')).map(u => u.slice(KEIKA.length));
    const first = await shugiinSource().run(ctx);
    assert.deepEqual(keika(), ['48C6.htm', '4A12.htm'], '「成立」の行と、「成立」の行が無い法案の最初の行だけを読む（前は、4つのページをどれも読んだ）');
    assert.deepEqual([first.fetched, first.items.map(i => i.id)], [4, ['gian:kaku-189-43', 'gian:san-189-12']], '一覧の行数は、そのまま数える');
    assert.deepEqual(Object.keys(state.gian).sort(), ['gian:kaku-189-43', 'gian:san-189-12']);
    assert.deepEqual([state.gian['gian:kaku-189-43'].status, state.gian['gian:kaku-189-43'].url], ['成立', `${KEIKA}48C6.htm`], '前は、あとの行の審議状況とURLで上書きした');
    assert.deepEqual([state.gian['gian:san-189-12'].status, state.gian['gian:san-189-12'].url], ['議決不要', `${KEIKA}4A12.htm`]);
    // 成立させた議決の日は、この記録には無いまま（説明がそう言う）
    assert.deepEqual(state.gian['gian:kaku-189-43'].events?.slice(-2).map(e => e.text), ['参議院で修正', '公布（法律第73号）']);
    assert.match(first.items[0].summary, /成立した日は、この記録にはまだありません/);
    // 次の回：もう1つの行があっても、審議状況が変わったことにしない。読むのは、公布を記録するまで読み直す「成立」の行だけ
    // （成立させた議決が記録に無いあいだは、読み直しつづける：45日まで）
    calls.length = 0;
    await shugiinSource().run(ctx);
    assert.deepEqual(keika(), ['48C6.htm']);
    assert.equal(state.gian['gian:kaku-189-43'].status, '成立');
    // 読み直す日数を過ぎたら、どのページも読まない（一覧が変わっていなければ、一覧を確かめるだけ）
    calls.length = 0;
    assert.deepEqual(await shugiinSource().run({ ...ctx, now: new Date('2027-01-10T16:00:00Z') }), { items: [], fetched: 0, unchanged: true });
    assert.deepEqual([calls, logs], [[LIST], []]);
  }
});

test('議案：経過を記録した法案のページに日付が1つも無いとき（保守のお知らせなど）は、記録をそのまま残し、項目は出さず、次の回にもう一度読む', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const sjis = { 'content-type': 'text/html; charset=Shift_JIS' };
  const html = { 'content-type': 'text/html; charset=utf-8' };
  // 一覧（fixtures/shugiin-list.html）で「成立」の衆法 222-2 の経過のページ：両院の議決まで載り、公布はまだ（公布を記録するまで読み直しつづける）
  const voted = { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決' };
  // 日付の無い 200 の返事（保守のお知らせのページ）
  const notice = keikaPage({ お知らせ: 'ただいまシステムの保守作業中です。しばらくしてから、もう一度お試しください' });
  const down = new Set<string>();
  const { ctx, calls, state, logs, clock } = site((url, headers) => {
    if (url === LIST) return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjis, etag: '"v1"' } });
    if (down.has(url)) return new Response(notice, { headers: html });
    if (url === `${KEIKA}1DE374A.htm`) return new Response(keikaPage(voted), { headers: html });
    return url.includes('/keika/') ? new Response(keikaFixture(url), { headers: sjis }) : undefined;
  });
  const SHU = 'gian:shu-222-2';
  const at = (days: number) => (clock.now = new Date(NOW.getTime() + days * 86_400_000));
  await shugiinSource().run(ctx);
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], [SHU]);
  const followed = structuredClone(state.gian[SHU]);
  assert.deepEqual([followed.status, followed.events?.length, followed.passedSeen], ['成立', 3, '2026-11-25']);
  // 閣法 222-1（一覧は「参議院で審議中」）は、前の回まで「衆議院で審議中」だった（審議状況が変わったので、経過を読む）
  state.gian['gian:kaku-222-1'] = { ...state.gian['gian:kaku-222-1']!, status: '衆議院で審議中' };
  const moving = structuredClone(state.gian['gian:kaku-222-1']);
  assert.ok(moving.events?.length);
  // 参法 222-2（一覧は「参議院で審議中」）は、経過の出来事を記録していない法案（前の国会から持ち越した法案の、日付の無いページなど）
  state.gian['gian:san-222-2'] = { status: '衆議院で審議中', url: `${KEIKA}1DE3762.htm`, events: [] };

  // 1日あとの回（公布だけを待つ衆法 222-2 の経過は、1日に1回読む：dueBills）：3本の経過のページが、日付の無いお知らせのページになった
  for (const page of ['1DE374A', '1DE342E', '1DE3762']) down.add(`${KEIKA}${page}.htm`);
  calls.length = 0;
  const r = await shugiinSource().run({ ...ctx, now: at(1) });
  assert.deepEqual(calls.filter(u => u.includes('/keika/')), [`${KEIKA}1DE374A.htm`, `${KEIKA}1DE3762.htm`, `${KEIKA}1DE342E.htm`]);
  assert.deepEqual(r.items, [], '日付の無いページからは、項目を出さない');
  assert.deepEqual(state.gian[SHU], followed, '記録はそのまま（前は、経過の出来事を空で上書きし、案件が消え、読み直すのもやめた）');
  assert.deepEqual(state.gian['gian:kaku-222-1'], moving, '審議状況も前のまま（次の回に、もう一度読む）');
  assert.deepEqual(state.gian['gian:san-222-2'], { status: '参議院で審議中', url: `${KEIKA}1DE3762.htm`, events: [] }, '経過を記録していない法案は、いままでどおり審議状況を記録する（毎回は読みに行かない）');
  assert.equal(logs.length, 2);
  assert.match(logs[0], /^議案 gian:shu-222-2 の経過のページに、日付が1つもありませんでした。.*次の回にもう一度読みます$/);
  assert.match(logs[1], /^議案 gian:kaku-222-1 の経過のページに、日付が1つもありませんでした。/);
  assert.equal(state.http[LIST], undefined, '一覧も、変わっていなくても次の回にもう一度見る');
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], [SHU], '読み直しつづける');

  // その半日あとの回：ページが戻った。2本の経過を読み、記録を進める（日付の無いページを読んだ衆法 222-2 は、前に読んでから1日たっていなくても読む）。
  // 経過を記録していない法案（審議状況は記録ずみ）は、読まない
  down.clear();
  calls.length = 0;
  const back = await shugiinSource().run({ ...ctx, now: at(1.5) });
  assert.deepEqual(calls.filter(u => u.includes('/keika/')), [`${KEIKA}1DE374A.htm`, `${KEIKA}1DE342E.htm`]);
  assert.deepEqual(back.items.map(i => i.id), [SHU, 'gian:kaku-222-1']);
  assert.equal(state.gian['gian:kaku-222-1'].status, '参議院で審議中');
  assert.deepEqual(state.gian[SHU], followed);
});

test('議案：経過のページに日付が無いまま7日たったら、記録した経過は残して審議状況を記録し、項目は記録した経過と一覧の行から出し直して、一覧とページを毎回読みに行くのをやめる', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  let status = '衆議院で審議中';
  let page = keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日' });
  const { ctx, calls, state, logs } = site((url, headers) => {
    if (url === LIST) {
      const etag = `"v${['衆議院で審議中', '参議院で審議中', '成立'].indexOf(status)}"`; // ETag には ASCII しか書けない
      return headers['if-none-match'] === etag ? new Response(null, { status: 304 }) : new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', status, 'AAA1']]), { headers: { ...html, etag } });
    }
    return url === `${KEIKA}AAA1.htm` ? new Response(page, { headers: html }) : undefined;
  });
  const K = 'gian:kaku-222-7';
  const MARK = `gian-dateless:${K}:参議院で審議中`;
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  await shugiinSource().run(ctx);
  const before = structuredClone(state.gian[K]);
  assert.deepEqual([before.status, before.events?.length], ['衆議院で審議中', 1]);

  // 一覧の審議状況が変わったのに、経過のページが日付の無いお知らせになった：7日までは、記録をそのまま残して読み直す
  status = '参議院で審議中';
  page = keikaPage({ お知らせ: 'ただいまシステムの保守作業中です' });
  for (const days of [0, 6]) {
    calls.length = 0;
    logs.length = 0;
    const r = await shugiinSource().run({ ...ctx, now: at(days) });
    assert.deepEqual([calls, r.items], [[LIST, `${KEIKA}AAA1.htm`], []]);
    assert.deepEqual(state.gian[K], before);
    assert.equal(state.seen[MARK], NOW.toISOString(), '日付の無いページを初めて見た日時のまま');
    assert.match(logs.join('\n'), /^議案 gian:kaku-222-7 の経過のページに、日付が1つもありませんでした。.*次の回にもう一度読みます$/);
    assert.equal(state.http[LIST], undefined);
  }
  // 7日を過ぎた：記録した経過は残し、審議状況を記録する。項目は、記録した経過と一覧の行から出し直す（段階の呼び名は、公布を記録していなければ、記録する審議状況と同じ。
  // 前は項目を出さず、一覧と案件は、前の段階「衆議院で審議中」のまま止まった）。一覧の印（ETag）も記録する
  calls.length = 0;
  logs.length = 0;
  const r = await shugiinSource().run({ ...ctx, now: at(7.01) });
  assert.deepEqual(calls, [LIST, `${KEIKA}AAA1.htm`]);
  assert.deepEqual(r.items.map(i => [i.id, i.date, i.stage?.label, i.summary]), [[K, '2026-10-09', '参議院で審議中', '内閣提出の法案です。10月9日に提出されました。いまは参議院で審議中です。']]);
  assert.deepEqual(state.gian[K], { ...before, status: '参議院で審議中' });
  assert.deepEqual(logs, ['議案 gian:kaku-222-7 の経過のページに、7日のあいだ日付が1つもありませんでした。記録した経過は残して審議状況（参議院で審議中）を記録し、項目は記録した経過から出し直します']);
  assert.ok(state.http[LIST], '前は、一覧とページを、日付が戻るまで毎回読みつづけた');
  // 次の回：一覧が変わっていないので、ページは読まない
  calls.length = 0;
  assert.deepEqual(await shugiinSource().run({ ...ctx, now: at(8) }), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
  // 審議状況がまた変わったとき、ページがたまたま日付の無いお知らせだった：7日は、審議状況が変わったときから数え直す（次の回にもう一度読む）
  // （前は、印を議案ごとに1つだけ持ち、前に見た日から数えたので、すぐにあきらめて、経過を読まずに審議状況だけを記録し、そのあとは読まなかった）
  status = '成立';
  logs.length = 0;
  assert.deepEqual((await shugiinSource().run({ ...ctx, now: at(9) })).items, []);
  assert.deepEqual(state.gian[K], { ...before, status: '参議院で審議中' });
  assert.match(logs.join('\n'), /次の回にもう一度読みます$/);
  assert.equal(state.seen[`gian-dateless:${K}:成立`], at(9).toISOString());
  // ページが戻った：ページを読んで経過を進め、この議案の印をすべて消す
  page = keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決' });
  const back = await shugiinSource().run({ ...ctx, now: at(10) });
  assert.deepEqual(back.items.map(i => i.id), [K]);
  assert.equal(state.gian[K].events?.at(-1)?.text, '参議院で可決し、成立');
  assert.deepEqual(Object.keys(state.seen).filter(k => k.startsWith('gian-dateless:')), []);
});

test('議案：日付の無いページを読み直しているうちに、一覧が記録と同じ審議状況に戻ったら、読み直していた印を消す。一覧が成立になった日は、日付の無いページを初めて見た日', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const STATUSES = ['衆議院で審議中', '参議院で審議中', '成立'];
  let status = '衆議院で審議中';
  const sent = keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' });
  const notice = keikaPage({ お知らせ: 'ただいまシステムの保守作業中です' });
  let page = keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日' });
  const { ctx, state, logs } = site((url, headers) => {
    if (url === LIST) {
      const etag = `"v${STATUSES.indexOf(status)}"`; // ETag には ASCII しか書けない
      return headers['if-none-match'] === etag ? new Response(null, { status: 304 }) : new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', status, 'AAA1']]), { headers: { ...html, etag } });
    }
    return url === `${KEIKA}AAA1.htm` ? new Response(page, { headers: html }) : undefined;
  });
  const K = 'gian:kaku-222-7';
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  const marks = () => Object.keys(state.seen).filter(n => n.startsWith('gian-dateless:'));
  await shugiinSource().run(ctx);
  const before = structuredClone(state.gian[K]);
  // 1日目：一覧が「参議院で審議中」に。ページは日付の無いお知らせ（読み直す）
  status = '参議院で審議中';
  page = notice;
  await shugiinSource().run({ ...ctx, now: at(1) });
  assert.deepEqual([state.gian[K], marks()], [before, [`gian-dateless:${K}:参議院で審議中`]]);
  // 2日目：一覧が、記録と同じ「衆議院で審議中」に戻った。ページは読まず、印を消す
  status = '衆議院で審議中';
  await shugiinSource().run({ ...ctx, now: at(2) });
  assert.deepEqual([state.gian[K], marks()], [before, []]);
  // 30日目：また「参議院で審議中」に。ページは、たまたま日付の無いお知らせ：7日は、いまから数える（前は、1日目の印から数えて、すぐにあきらめ、
  // 経過を読まずに審議状況だけを記録し、次の日にページが戻っても、一覧が変わっていないので、読まなかった）
  status = '参議院で審議中';
  logs.length = 0;
  await shugiinSource().run({ ...ctx, now: at(30) });
  assert.deepEqual(state.gian[K], before);
  assert.match(logs.join('\n'), /次の回にもう一度読みます$/);
  // 31日目：ページが戻った。経過を読み、項目を出す
  page = sent;
  assert.deepEqual((await shugiinSource().run({ ...ctx, now: at(31) })).items.map(i => i.id), [K]);
  assert.deepEqual([state.gian[K].status, state.gian[K].events?.at(-1)?.text, marks()], ['参議院で審議中', '衆議院で可決', []]);

  // 40日目：一覧が「成立」に。ページは日付の無いお知らせ。42日目にページが戻った：一覧が成立になったのを初めて見た日は、40日目
  // （前は、記録した日（42日目）とし、成立したあと経過を読み直す45日を、遅れて数えはじめた）
  status = '成立';
  page = notice;
  await shugiinSource().run({ ...ctx, now: at(40) });
  page = keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日', '参議院審議終了年月日／参議院審議結果': '令和 9年 1月 1日／可決' });
  await shugiinSource().run({ ...ctx, now: at(42) });
  assert.deepEqual([state.gian[K].status, state.gian[K].passedSeen], ['成立', '2027-01-04']);
});

test('議案：同じ議案の行が2つある陰の法案は、残す行が入れかわるたびに、リンクを書き直す合図を書く（人が書いた動きは、最初のリンクのURLそのもので法案を探すので）', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  let main = '参議院で審議中';
  const { ctx, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '参議院で審議中', 'KAIFU'], ['222', '7', '◯◯の整備に関する法律案', main, 'MAIN']]), { headers: html });
    return url.startsWith(KEIKA) ? new Response(keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' }), { headers: html }) : undefined;
  });
  const item = { id: 'gian:kaku-222-7', sourceId: 'shugiin', title: '◯◯の整備に関する法律案', date: '2026-10-09', url: `${KEIKA}MAIN.htm` } as unknown as NonNullable<BillState['item']>;
  state.gian['gian:kaku-222-7'] = { status: '衆議院で審議中', url: `${KEIKA}MAIN.htm`, events: [{ date: '2026-10-09', at: 2, text: '提出' }], item };
  await shugiinSource().run(ctx);
  assert.equal(state.gian['gian:kaku-222-7'].url, `${KEIKA}KAIFU.htm`, '2つの行のうち、先の行を残す（oneRowPerBill）');
  main = '成立';
  await shugiinSource().run(ctx);
  assert.equal(state.gian['gian:kaku-222-7'].url, `${KEIKA}MAIN.htm`, '「成立」の行に入れかわる');
  assert.deepEqual(logs.map(l => l.match(/keika\/(\w+)\.htm から .*keika\/(\w+)\.htm に移りました/)?.slice(1)), [['MAIN', 'KAIFU'], ['KAIFU', 'MAIN']]);
});

test('議案：人が書いた動きの陰にある法案の経過のページが、別のURLに移ったら、curated.json のリンクを書き直す合図を記録に書く', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const { ctx, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '参議院で審議中', 'BBB2'], ['222', '8', '△△の一部を改正する法律案', '参議院で審議中', 'DDD4']]), { headers: html });
    return url.startsWith(KEIKA) ? new Response(keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' }), { headers: html }) : undefined;
  });
  const events = [{ date: '2026-10-09', at: 2, text: '提出' }];
  const item = { id: 'gian:kaku-222-7', sourceId: 'shugiin', title: '◯◯の整備に関する法律案', date: '2026-10-09', url: `${KEIKA}AAA1.htm` } as unknown as NonNullable<BillState['item']>;
  // 閣法 222-7 は陰の法案（item を持つ）、閣法 222-8 は陰でない法案。どちらも経過のページのURLが変わった
  state.gian['gian:kaku-222-7'] = { status: '衆議院で審議中', url: `${KEIKA}AAA1.htm`, events, item };
  state.gian['gian:kaku-222-8'] = { status: '衆議院で審議中', url: `${KEIKA}CCC3.htm`, events };
  await shugiinSource().run(ctx);
  assert.deepEqual(logs, [`議案 gian:kaku-222-7 の経過のページが ${KEIKA}AAA1.htm から ${KEIKA}BBB2.htm に移りました。この法案を指す人が書いた動き（updates/curated.json）のリンクを書き直してください`]);
  assert.deepEqual([state.gian['gian:kaku-222-7'].url, state.gian['gian:kaku-222-8'].url], [`${KEIKA}BBB2.htm`, `${KEIKA}DDD4.htm`]);
  assert.deepEqual(state.gian['gian:kaku-222-7'].item, item, '陰の法案の項目は、前のまま');
});

test('議案：陰にしていない法案でも、人が書いた動きのリンク（2つ目以降のリンクも）が経過のページを指していれば、ページが移ったときに書き直す合図を書く', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const { ctx, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '参議院で審議中', 'BBB2'], ['222', '8', '△△の一部を改正する法律案', '参議院で審議中', 'DDD4']]), { headers: html });
    return url.startsWith(KEIKA) ? new Response(keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' }), { headers: html }) : undefined;
  });
  const events = [{ date: '2026-10-09', at: 2, text: '提出' }];
  // どちらも陰にしていない法案（item が無い）。閣法 222-7 の前のページだけを、人が書いた動きの2つ目のリンクが指している
  const hand = { id: 'curated:hosei', sourceId: 'curated', title: '補正予算の動き', links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei.html' }, { name: '関連の法案', url: `${KEIKA}AAA1.htm` }] } as unknown as UpdateItem;
  assert.deepEqual([...billUrlsOf([hand])], [`${KEIKA}AAA1.htm`], '議案の経過のページのリンクだけ');
  state.gian['gian:kaku-222-7'] = { status: '衆議院で審議中', url: `${KEIKA}AAA1.htm`, events };
  state.gian['gian:kaku-222-8'] = { status: '衆議院で審議中', url: `${KEIKA}CCC3.htm`, events };
  await shugiinSource().run({ ...ctx, wantBills: billUrlsOf([hand]) });
  assert.deepEqual(logs, [`議案 gian:kaku-222-7 の経過のページが ${KEIKA}AAA1.htm から ${KEIKA}BBB2.htm に移りました。この法案を指す人が書いた動き（updates/curated.json）のリンクを書き直してください`], '前は、陰の法案のときだけ書いた');
  assert.deepEqual([state.gian['gian:kaku-222-7'].url, state.gian['gian:kaku-222-8'].url], [`${KEIKA}BBB2.htm`, `${KEIKA}DDD4.htm`]);
});

test('議案：国会が替わって、引き継がれた法案の経過のページが変わったときは、前に記録した提出の日を残す。議案の番号でも指している動きには、リンクを書き直す合図を書かない', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const GIAN = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const title = '高額療養費等の制度の在り方に係る措置に関する法律案';
  // 引き継がれた法案の経過のページには、受理の日（提出の日）が無く、その国会での付託の日だけが入る。前の国会での議決も載らない
  const answer = (url: string) => {
    if (url === LIST) return new Response(listPage('衆法', [['221', '7', title, '衆議院で審議中', 'BBB2']]), { headers: html });
    return url === `${GIAN}keika/BBB2.htm` ? new Response(keikaPage({ 議案件名: title, 衆議院議案受理年月日: '', '衆議院付託年月日／衆議院付託委員会': '令和 9年 1月25日 ／ 厚生労働', '衆議院審議終了年月日／衆議院審議結果': ' ／' }), { headers: html }) : undefined;
  };
  const hand = { id: 'curated:kogaku', sourceId: 'curated', title: '高額療養費の決め方', links: [{ name: '審議の経過', url: `${GIAN}keika/AAA1.htm` }, { name: '法案の本文', url: `${GIAN}honbun/houan/g22105007.htm` }] } as unknown as UpdateItem;
  const cites = { id: 'curated:iryo', sourceId: 'curated', title: '医療の予算', links: [{ name: '厚生労働省', url: 'https://www.mhlw.go.jp/yosan.html' }, { name: '関連の法案', url: `${GIAN}keika/AAA1.htm` }] } as unknown as UpdateItem;
  const run = async (curated: UpdateItem[]) => {
    const { ctx, state, logs } = site(answer);
    state.gian['gian:shu-221-7'] = {
      status: '衆議院で閉会中審査', url: `${GIAN}keika/AAA1.htm`, item: { id: 'gian:shu-221-7', links: [{ name: '衆議院 議案経過', url: `${GIAN}keika/AAA1.htm` }] } as unknown as UpdateItem,
      events: [{ date: '2026-04-20', at: 0, text: '提出' }, { date: '2026-10-05', at: 0, text: '衆議院の厚生労働委員会に付託' }, { date: '2026-11-20', at: 0, text: '衆議院で否決' }]
    };
    const r = await shugiinSource().run({ ...ctx, wantBills: billUrlsOf(curated), numberedBills: billNosOf(curated) });
    return { r, g: state.gian['gian:shu-221-7']!, logs };
  };
  const { r, g, logs } = await run([hand]);
  assert.deepEqual([g.url, g.status, g.events], [`${GIAN}keika/BBB2.htm`, '衆議院で審議中', [
    { date: '2026-04-20', at: 0, text: '提出' }, { date: '2027-01-25', at: 0, text: '衆議院の厚生労働委員会に付託' }
  ]], '残すのは、提出の日だけ（前の国会での付託と議決は残さない）');
  assert.deepEqual([r.items[0]?.date, r.items[0]?.summary], ['2027-01-25', '衆議院議員提出の法案です。1月25日に厚生労働委員会に付託されました。いまは衆議院で審議中です。'], '説明の文は、ページにある日付だけで書く（年の無い日付を、前の年の日と並べない）');
  assert.deepEqual(logs, [], '番号で結びつくので、書き直さなくてよい');
  // 同じページを、番号の無い動きや、2つ目以降のリンクも指していれば、そのリンクは前のページのまま残るので、合図を書く
  assert.deepEqual([[hand], [hand, cites], [cites], [{ ...hand, links: hand.links.slice(0, 1) }]].map(c => [...billNosOf(c)]), [['gian:shu-221-7'], [], [], []]);
  assert.deepEqual((await run([hand, cites])).logs, [`議案 gian:shu-221-7 の経過のページが ${GIAN}keika/AAA1.htm から ${GIAN}keika/BBB2.htm に移りました。この法案を指す人が書いた動き（updates/curated.json）のリンクを書き直してください`]);
});

test('議案：陰の法案の経過のページが、日付の無いページに移ったまま7日たったときも、新しいURLを記録するときに、リンクを書き直す合図を書く', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const { ctx, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '参議院で審議中', 'BBB2']]), { headers: html });
    return url === `${KEIKA}BBB2.htm` ? new Response(keikaPage({ お知らせ: 'ただいまシステムの保守作業中です' }), { headers: html }) : undefined;
  });
  const item = { id: 'gian:kaku-222-7', sourceId: 'shugiin', title: '◯◯の整備に関する法律案', date: '2026-10-09', url: `${KEIKA}AAA1.htm` } as unknown as NonNullable<BillState['item']>;
  state.gian['gian:kaku-222-7'] = { status: '衆議院で審議中', url: `${KEIKA}AAA1.htm`, events: [{ date: '2026-10-09', at: 2, text: '提出' }], item };
  const moved = `議案 gian:kaku-222-7 の経過のページが ${KEIKA}AAA1.htm から ${KEIKA}BBB2.htm に移りました。この法案を指す人が書いた動き（updates/curated.json）のリンクを書き直してください`;
  for (const days of [0, 6]) {
    await shugiinSource().run({ ...ctx, now: new Date(NOW.getTime() + days * 86_400_000) });
    assert.equal(state.gian['gian:kaku-222-7'].url, `${KEIKA}AAA1.htm`, '読み直しているあいだは、前のURLのまま');
  }
  assert.equal(logs.includes(moved), false);
  await shugiinSource().run({ ...ctx, now: new Date(NOW.getTime() + 7.01 * 86_400_000) });
  assert.deepEqual([state.gian['gian:kaku-222-7'].url, state.gian['gian:kaku-222-7'].status], [`${KEIKA}BBB2.htm`, '参議院で審議中']);
  assert.equal(logs.at(-1), moved, '前は、新しいURLを黙って記録し、そのあとは前のURLと比べられないので、合図を書かなかった');
});

test('議案：読み直しつづけている法案は、議案の名前で一覧から探す。経過のページのURLが変わっただけなら、新しいページを読み、URLも記録し直す', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  // 閣法 222-7 の行は、経過のページが、前に記録したもの（AAA1）と別のURL（BBB2）で載っている。そのページには公布まで載った。閣法 222-8 の行は、一覧に無い
  const { ctx, calls, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '成立', 'BBB2']]), { headers: html });
    if (url === `${KEIKA}BBB2.htm`) {
      return new Response(keikaPage({
        衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日',
        '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決', '公布年月日／法律番号': '令和 8年11月24日／101'
      }), { headers: html });
    }
    return undefined;
  });
  const voted = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-20', at: 3, text: '参議院で可決し、成立' }];
  state.gian['gian:kaku-222-7'] = { status: '成立', url: `${KEIKA}AAA1.htm`, events: voted, passedSeen: '2026-11-21' };
  state.gian['gian:kaku-222-8'] = { status: '成立', url: `${KEIKA}CCC3.htm`, events: voted, passedSeen: '2026-11-21' };
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], ['gian:kaku-222-7', 'gian:kaku-222-8']);
  const r = await shugiinSource().run(ctx);
  assert.deepEqual(calls, [LIST, `${KEIKA}BBB2.htm`], '一覧の行の、新しいページを読む（前は、一覧から外れたとして、読まなかった）');
  assert.deepEqual(r.items.map(i => [i.id, i.stage?.label]), [['gian:kaku-222-7', '公布']]);
  assert.equal(state.gian['gian:kaku-222-7'].url, `${KEIKA}BBB2.htm`);
  assert.equal(state.gian['gian:kaku-222-7'].events?.at(-1)?.text, '公布（法律第101号）');
  // 見当たらなかったとするのは、議案の名前が一覧に無い法案だけ（印は、記録していた経過のページのURLに付ける）。1回見当たらなかっただけでは、
  // 外れたとしない（次の回に、もう一度一覧で探す）
  const marks = () => Object.keys(state.seen).filter(k => /^gian-(missing|gone):/.test(k));
  assert.equal(logs.length, 1);
  assert.match(logs[0], /のうち1件（gian:kaku-222-8）が、一覧にありませんでした。/);
  assert.deepEqual(marks(), [`gian-missing:${KEIKA}CCC3.htm`]);
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], ['gian:kaku-222-8'], '公布を記録した法案は、もう読み直さない。見当たらなかった法案は、読み直す法案のまま');
  // 1日たっても一覧に無いので、外れたとする（印は、記録していた経過のページのURLに付ける）
  calls.length = 0;
  await shugiinSource().run({ ...ctx, now: new Date(NOW.getTime() + GONE_AFTER_DAYS * 86_400_000) });
  assert.deepEqual(calls, [LIST], '公布を記録した閣法 222-7 のページは、もう読まない');
  assert.equal(logs.length, 2);
  assert.match(logs[1], /のうち1件（gian:kaku-222-8）が、一覧にありません。/);
  assert.deepEqual(marks(), [`gian-gone:${KEIKA}CCC3.htm`]);
  assert.deepEqual([...followUpBills(state.gian, '2026-11-26', state.seen)], [], '公布を記録した法案と、一覧から外れた法案は、もう読み直さない');
});

test('議案：読み直しつづけている法案の行が、一覧に1回だけ無かった（一覧のページが欠けて届いた）ときは、外れたとせず、次の回に一覧で見つけたら、ページを読み直して公布を記録する', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const enacted: Parameters<typeof listPage>[1][number] = ['222', '7', '◯◯の整備に関する法律案', '成立', 'AAA1'];
  const other: Parameters<typeof listPage>[1][number] = ['222', '8', '△△の一部を改正する法律案', '参議院で審議中', 'BBB2'];
  let rows = [enacted, other];
  // 閣法 222-7 の経過のページ：両院の議決まで載り、公布はまだ（公布を記録するまで読み直しつづける）
  const voted = { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決' };
  let page: Record<string, string> = voted;
  const { ctx, calls, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', rows), { headers: html });
    if (url === `${KEIKA}AAA1.htm`) return new Response(keikaPage(page), { headers: html });
    return url === `${KEIKA}BBB2.htm` ? new Response(keikaPage({ 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' }), { headers: html }) : undefined;
  });
  const K = 'gian:kaku-222-7';
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  const marks = () => Object.keys(state.seen).filter(k => /^gian-(missing|gone):/.test(k));
  await shugiinSource().run(ctx);
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], [K]);
  // 半日後の回：一覧のページが欠けて届き、閣法 222-7 の行が無い。見当たらなかった印を付けるだけで、外れたとはしない
  rows = [other];
  calls.length = 0;
  await shugiinSource().run({ ...ctx, now: at(0.5) });
  assert.deepEqual(calls, [LIST]);
  assert.deepEqual(marks(), [`gian-missing:${KEIKA}AAA1.htm`]);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^議案: .*1件（gian:kaku-222-7）が、一覧にありませんでした。/);
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], [K], '読み直す法案のまま');
  // 1日後の回：一覧がそろって届き、ページには公布が載った。見当たらなかった印を消し、ページを読み直して公布を記録する
  rows = [enacted, other];
  page = { ...voted, '公布年月日／法律番号': '令和 8年11月25日／101' };
  calls.length = 0;
  const r = await shugiinSource().run({ ...ctx, now: at(1) });
  assert.deepEqual(calls, [LIST, `${KEIKA}AAA1.htm`]);
  assert.deepEqual(r.items.map(i => [i.id, i.stage?.label]), [[K, '公布']]);
  assert.equal(state.gian[K].events?.at(-1)?.text, '公布（法律第101号）');
  assert.deepEqual(marks(), [], '外れた印は付けない（前は、1回見当たらなかっただけで外れた印を付け、一覧に戻っても読み直さなかったので、公布を記録できなかった）');
  assert.equal(logs.length, 1, '見当たらなかった回のほかには、書かない');
  assert.deepEqual([...followUpBills(state.gian, '2026-11-26', state.seen)], [], '公布まで記録したので、もう読み直さない');
});

test('議案：一覧から外れたとした印（前の決まりで、1回見当たらなかっただけで付けた印など）のある法案が一覧に戻っていたら、印を消し、読み直す日数のうちなら、その回から経過を読み直す', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  // 閣法 222-7 の経過のページには、公布まで載った
  const promulgated = {
    衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日',
    '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決', '公布年月日／法律番号': '令和 8年11月24日／101'
  };
  const { ctx, calls, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', '成立', 'AAA1'], ['222', '8', '△△の一部を改正する法律案', '成立', 'CCC3']]), { headers: html });
    return url === `${KEIKA}AAA1.htm` ? new Response(keikaPage(promulgated), { headers: html }) : undefined;
  });
  const voted = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-20', at: 3, text: '参議院で可決し、成立' }];
  // 閣法 222-7：成立させた議決まで記録し、公布はまだ（読み直す45日のうち）。閣法 222-8：読み直す45日を過ぎた。どちらにも、外れた印がある
  state.gian['gian:kaku-222-7'] = { status: '成立', url: `${KEIKA}AAA1.htm`, events: voted, passedSeen: '2026-11-21' };
  state.gian['gian:kaku-222-8'] = { status: '成立', url: `${KEIKA}CCC3.htm`, events: voted, passedSeen: '2026-09-01' };
  state.seen[`gian-gone:${KEIKA}AAA1.htm`] = '2026-11-22T00:00:00.000Z';
  state.seen[`gian-gone:${KEIKA}CCC3.htm`] = '2026-09-20T00:00:00.000Z';
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], []);
  const r = await shugiinSource().run(ctx);
  assert.deepEqual(calls, [LIST, `${KEIKA}AAA1.htm`], '一覧に戻った法案のページを、この回に読む（前は、一覧に戻っても読み直さなかった）');
  assert.deepEqual(r.items.map(i => [i.id, i.stage?.label]), [['gian:kaku-222-7', '公布']]);
  assert.equal(state.gian['gian:kaku-222-7'].events?.at(-1)?.text, '公布（法律第101号）');
  assert.deepEqual(Object.keys(state.seen).filter(k => /^gian-(missing|gone):/.test(k)), [], '一覧にある法案の印は消す');
  assert.deepEqual(logs, ['議案: 一覧に無いので経過を読み直すのをやめていた法案のうち1件（gian:kaku-222-7）が、一覧に戻っていました。この法案の経過を、また読み直します'], '読み直す日数を過ぎた閣法 222-8 は、印を消すだけ');
  assert.deepEqual([...followUpBills(state.gian, '2026-11-25', state.seen)], [], '公布まで記録したので、もう読み直さない');
});

/**
 * 経過を記録した閣法 222-7（記録した出来事は「提出」「衆議院で可決」、記録の審議状況は「参議院で審議中」）の一覧の審議状況が status に変わり、
 * 経過のページは、日付の無いお知らせのページのまま。日付の無いページを初めて見た日から6日目までは、記録をそのまま残して読み直し、
 * 項目は出さないことを確かめ、7日（DATELESS_RETRY_DAYS）を過ぎた回の結果と、そのときの状態を返す
 */
async function datelessPastLimit(status: string) {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/';
  const html = { 'content-type': 'text/html; charset=utf-8' };
  const { ctx, calls, state, logs } = site(url => {
    if (url === LIST) return new Response(listPage('閣法', [['222', '7', '◯◯の整備に関する法律案', status, 'AAA1']]), { headers: html });
    return url === `${KEIKA}AAA1.htm` ? new Response(keikaPage({ お知らせ: 'ただいまシステムの保守作業中です' }), { headers: html }) : undefined;
  });
  const K = 'gian:kaku-222-7';
  const events = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }];
  state.gian[K] = { status: '参議院で審議中', url: `${KEIKA}AAA1.htm`, events };
  const before = structuredClone(state.gian[K]);
  const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
  for (let days = 0; days <= 6; days++) {
    calls.length = 0;
    const r = await shugiinSource().run({ ...ctx, now: at(days) });
    assert.deepEqual([calls, r.items], [[LIST, `${KEIKA}AAA1.htm`], []], `${days}日目：ページを読み直し、項目は出さない`);
    assert.deepEqual(state.gian[K], before, `${days}日目：記録はそのまま`);
  }
  calls.length = 0;
  const r = await shugiinSource().run({ ...ctx, now: at(7.01) });
  assert.deepEqual(calls, [LIST, `${KEIKA}AAA1.htm`]);
  return { r, state, logs, K, events };
}

test('議案：経過のページに日付が無いまま7日たった法案の一覧の審議状況が「撤回」なら、項目も「撤回」で出し直し、案件の止まった印は collect と reclassify でそろう', async () => {
  const { r, state, logs, K, events } = await datelessPastLimit('撤回');
  // 項目は、記録した出来事と一覧の行から（前は項目を出さず、一覧・案件・人が書いた動きの写しは「参議院で審議中」のまま止まった）
  assert.deepEqual(r.items.map(i => [i.id, i.date, i.stage?.steps[i.stage.index], i.stage?.label]), [[K, '2026-11-06', '国会審議', '撤回']]);
  assert.equal(r.items[0]!.summary, '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまの状況は「撤回」です。');
  assert.equal(state.gian[K].status, '撤回');
  assert.deepEqual(state.gian[K].events, events, '記録した出来事は、そのまま');
  assert.equal(logs.at(-1), '議案 gian:kaku-222-7 の経過のページに、7日のあいだ日付が1つもありませんでした。記録した経過は残して審議状況（撤回）を記録し、項目は記録した経過から出し直します');
  // 案件の止まった印：collect は項目の段階の呼び名から、reclassify は議案の記録の審議状況から付ける。どちらも「撤回」
  // （前は、collect の案件に印が無く、reclassify --check が、印を付けるべきだとして落ちた。collect と reclassify のたびに、印が付いたり外れたりした）
  const { matters } = buildMatters({ items: r.items, hidden: [], defs: [], gian: state.gian, prev: [] });
  assert.deepEqual(matters.map(m => [m.id, m.stop, m.events.map(e => e.text)]), [[K, '撤回', ['提出', '衆議院で可決']]]);
  assert.deepEqual(rewordMatters(matters, [], state.gian).changed, [], 'reclassify が書き直す案件は無い');
});

test('議案：経過のページに日付が無いまま7日たった法案の一覧の審議状況が「成立」なら、法律の名前と「成立」の段階で出し直す。成立させた議決の日は記録に無いので、説明でそう言い、どの出来事にも成立の印を付けない', async () => {
  const { r, state, K, events } = await datelessPastLimit('成立');
  const item = r.items[0]!;
  assert.deepEqual([r.items.length, item.id, item.title, item.originalTitle, item.stage?.steps[item.stage.index], item.stage?.label], [1, K, lawName('◯◯の整備に関する法律案'), '◯◯の整備に関する法律案', '成立', '成立']);
  assert.equal(item.title, '◯◯の整備に関する法律');
  assert.equal(item.summary, `内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。${UNDATED}`);
  assert.equal(item.date, '2026-11-06', 'いちばん新しい議決の日');
  assert.deepEqual(state.gian[K].events, events, '衆議院の可決は、成立させた議決ではない（参議院の議決がまだ無い）ので、どの出来事にも成立の印を付けない');
  assert.ok(state.gian[K].events?.every(e => !e.text.endsWith('し、成立')));
  assert.deepEqual([state.gian[K].status, state.gian[K].passedSeen], ['成立', '2026-11-25'], '一覧が「成立」になったのを初めて見た日は、日付の無いページを初めて見た日');
  // 成立した法案なので、成立させた議決と公布を記録するまで、経過を読み直しつづける（followUpBills）
  assert.deepEqual([...followUpBills(state.gian, '2026-12-02', state.seen)], [K]);
  // 案件も「成立」の段階で、止まった印は無い。reclassify が書き直すところも無い
  const { matters } = buildMatters({ items: r.items, hidden: [], defs: [], gian: state.gian, prev: [] });
  assert.deepEqual(matters.map(m => [m.id, m.steps[m.cur], m.stop]), [[K, '成立', undefined]]);
  assert.deepEqual(rewordMatters(matters, [], state.gian).changed, []);
});

test('議案：記録した経過の出来事から作る項目と出来事は、その出来事を読んだ経過のページから作るもの（billProgress）と同じ決まり', () => {
  const sjis = (name: string) => new TextDecoder('shift_jis').decode(bytes(name));
  const row = { kaiji: '222', no: '9', keikaUrl: 'https://www.shugiin.go.jp/k.htm', honbunUrl: 'https://www.shugiin.go.jp/h.htm' };
  // 経過のページの写し（fixtures）と、その法案の種類。審議状況は、ページを読んだときと同じものと、そのあと変わったもの
  for (const [name, kind] of [['shugiin-keika-promulgated.html', '閣法'], ['shugiin-keika-pending.html', '閣法'], ['shugiin-keika-carried.html', '衆法'], ['shugiin-keika-member-enacted.html', '衆法']] as const) {
    const keika = parseKeika(sjis(name));
    for (const status of ['衆議院で審議中', '参議院で審議中', '成立', '撤回', '本院議了', '']) {
      const r = { ...row, kind, title: keika['議案件名']!, status };
      const page = billProgress(r, keika, NOW);
      assert.deepEqual(billProgressFromEvents(r, page.events, NOW), page, `${name}／${status}`);
    }
  }
  // 審議中の法案の日付が、先に審議した院の議決の日で決まるもの（写しのページには無い形）：参議院の付託がまだの法案と、参議院の議決もある法案
  const voted = { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院付託年月日／衆議院付託委員会': '令和 8年10月20日／財務金融', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／可決', 参議院議案受理年月日: '令和 8年11月 6日' };
  const r = { ...row, kind: '閣法', title: '〇〇法の一部を改正する法律案', status: '参議院で審議中' };
  assert.equal(billProgressFromEvents(r, billProgress(r, voted, NOW).events, NOW).item.date, '2026-11-06');
  for (const keika of [voted, { ...voted, '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／修正' }]) {
    const page = billProgress(r, keika, NOW);
    assert.deepEqual(billProgressFromEvents(r, page.events, NOW), page);
  }
  // 前の決まりで、成立させた議決でない議決に付けた成立の印は、いまの決まりで付け直す（衆議院の可決のあと、参議院の委員会に付託した法案）
  const stored = [{ date: '2026-11-26', at: 2, text: '提出' }, { date: '2026-12-01', at: 3, text: '衆議院で可決し、成立' }, { date: '2026-12-03', at: 2, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }];
  const again = billProgressFromEvents({ ...row, kind: '衆法', title: '豪雪地帯対策特別措置法の一部を改正する法律案', status: '成立' }, stored, NOW);
  assert.deepEqual(again.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '衆議院で可決'], [0, '参議院の災害対策及び東日本大震災復興特別委員会に付託']]);
  assert.equal(again.item.summary, `衆議院議員提出の法案です。11月26日に提出、12月1日に衆議院で可決されました。${UNDATED}`, '説明の出来事に、各院の委員会への付託は入れない');
});

test('議案・閣議案件・Jグランツ：中身が1件も読み取れないときは、空で上書きせずに失敗として知らせる', async () => {
  const empty = () => new Response('<html><body><p>ただいまメンテナンス中です</p></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  await assert.rejects(shugiinSource().run(site(empty).ctx), /法案を1件も読み取れませんでした/);
  await assert.rejects(kakugiSource().run(site(empty).ctx), /各回のページを見つけられませんでした/);
  await assert.rejects(jgrantsSource.run(site(() => new Response('{"result":[]}', { headers: { 'content-type': 'application/json' } })).ctx), /補助金が1件も返ってきませんでした/);
  // 直ったら、次の実行でふつうに読める（「変わっていない」として飛ばさない）
  let broken = true;
  const s = site(url => (broken ? empty() : url.includes('/keika/') ? new Response(bytes('shugiin-keika-pending.html'), { headers: { 'content-type': 'text/html; charset=Shift_JIS' } }) : new Response(bytes('shugiin-list.html'), { headers: { 'content-type': 'text/html; charset=Shift_JIS' } })));
  await assert.rejects(shugiinSource().run(s.ctx));
  await assert.rejects(shugiinSource().run(s.ctx), /法案を1件も読み取れませんでした/, '同じこわれたページでも、毎回失敗として数える');
  broken = false;
  assert.equal((await shugiinSource().run(s.ctx)).items.length, 6);
});

test('閣議案件：途中の回が取れなくても、そこまでに読めた回は生かし、取れなかった回は次にもう一度試す', async () => {
  const INDEX = 'https://www.kantei.go.jp/jp/kakugi/index.html';
  const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };
  let down = true;
  const { ctx, state, logs, calls } = site(url => {
    if (url === INDEX) return new Response(bytes('kakugi-index.html'), html);
    if (down && url.endsWith('kakugi-2026112001.html')) return new Response('error', { status: 404 });
    return new Response(bytes('kakugi-meeting.html'), html);
  });
  const source = kakugiSource(3);
  const first = await source.run(ctx);
  assert.ok(first.items.length > 0);
  assert.deepEqual(Object.keys(state.seen), ['kakugi:2026112401']);
  assert.match(logs.join('\n'), /閣議 2026112001 を取得できませんでした/);
  down = false;
  calls.length = 0;
  const second = await source.run(ctx);
  assert.deepEqual(calls.slice(1).map(u => u.slice(-15, -5)), ['2026112001', '2026111701', '2026111301']);
  assert.ok(second.items.length > first.items.length);
  // 最初の回から取れないときは、情報源の失敗として投げ、次の実行でまた試す
  const dead = site(url => (url === INDEX ? new Response(bytes('kakugi-index.html'), html) : new Response('error', { status: 404 })));
  await assert.rejects(kakugiSource().run(dead.ctx), /HTTP 404/);
  await assert.rejects(kakugiSource().run(dead.ctx), /HTTP 404/);
});

test('閣議案件：案件を読み取れない回は見たことにせず、読めた回が1つも無ければ失敗として知らせる', async () => {
  const INDEX = 'https://www.kantei.go.jp/jp/kakugi/index.html';
  const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };
  const changed = '<html><body><main><p>作りの変わったページ</p></main></body></html>';
  let broken = true;
  const { ctx, state, logs } = site(url => {
    if (url === INDEX) return new Response(bytes('kakugi-index.html'), html);
    if (broken && url.endsWith('kakugi-2026112401.html')) return new Response(changed, html);
    return new Response(bytes('kakugi-meeting.html'), html);
  });
  // 読み取れない回があっても、ほかの回は読む。読み取れない回は、見たことにしない
  const first = await kakugiSource(2).run(ctx);
  assert.ok(first.items.length > 0);
  assert.deepEqual(Object.keys(state.seen), ['kakugi:2026112001']);
  assert.match(logs.join('\n'), /閣議 2026112401: 案件を読み取れませんでした/);
  // 読めるようになったら、次の実行で読む
  broken = false;
  const second = await kakugiSource(1).run(ctx);
  assert.ok(second.items.length > 0 && state.seen['kakugi:2026112401']);

  // どの回も読み取れないときは、情報源の失敗として投げ、次の実行でもまた試す
  const dead = site(url => new Response(url === INDEX ? bytes('kakugi-index.html') : changed, html));
  await assert.rejects(kakugiSource().run(dead.ctx), /案件を読み取れませんでした.*2026112401/);
  assert.deepEqual(Object.keys(dead.state.seen), []);
  await assert.rejects(kakugiSource().run(dead.ctx), /案件を読み取れませんでした/);
});

test('Jグランツ：言葉を変えて何度か尋ねた結果をまとめ、動きに出すのは初めて見た全国向けだけ', async () => {
  const { ctx, calls, state } = site(url => (url.startsWith('https://api.jgrants-portal.go.jp/exp/v1/public/subsidies?') ? new Response(bytes('jgrants.json'), { headers: { 'content-type': 'application/json' } }) : undefined));
  const first = await jgrantsSource.run(ctx);
  assert.equal(calls.length, 4);
  assert.ok(calls.every(u => /[?&]acceptance=1(&|$)/.test(u)), '受付中のものだけを尋ねる');
  assert.equal(first.grants?.length, 5, '同じ補助金は1件にまとめる');
  assert.deepEqual(first.items.map(i => i.id).sort(), ['jgrants:a0WfQ000003lu8IUAQ', 'jgrants:a0WfQ0000049swXUAQ']);
  assert.equal(Object.keys(state.seen).filter(k => k.startsWith('jgrants:')).length, 5);
  // 2回目：補助金の一覧は出し直すが、動きには足さない
  const second = await jgrantsSource.run(ctx);
  assert.equal(second.grants?.length, 5);
  assert.deepEqual(second.items, []);
});

test('Jグランツ：採択のあとの手続きは、上限額が大きくても公募として動きに出さず、一覧には印を付けて残す', async () => {
  const row = (id: string, title: string, max: number) => ({ id, title, target_area_search: '全国', subsidy_max_limit: max, acceptance_start_datetime: '2026-11-01T00:00:00.000Z', acceptance_end_datetime: '2031-01-21T08:00:00.000Z' });
  const body = JSON.stringify({ result: [row('a0WP1', '［第十回］事業再構築補助金（交付申請等）', 500_000_000), row('a0WP2', '令和7年度 救命救急センター運営費補助金（消費税報告）', 400_000_000), row('a0WC1', '令和6年度補正予算 商用車等の電動化促進事業', 100_000_000)] });
  const { ctx } = site(url => (url.startsWith('https://api.jgrants-portal.go.jp/') ? new Response(body, { headers: { 'content-type': 'application/json' } }) : undefined));
  const r = await jgrantsSource.run(ctx);
  assert.deepEqual(r.items.map(i => i.id), ['jgrants:a0WC1']);
  assert.deepEqual(r.grants?.map(g => [g.id, g.procedure ?? false]).sort(), [['a0WC1', false], ['a0WP1', true], ['a0WP2', true]]);
  assert.equal(r.items[0].summary, 'Jグランツに掲載された補助金です。締切は2031年1月21日（火）です。対象地域は全国です。');
});
