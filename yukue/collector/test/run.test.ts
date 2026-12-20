import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PoliteClient } from '../src/http.ts';
import { jgrantsSource } from '../src/sources/jgrants.ts';
import { kakugiSource } from '../src/sources/kakugi.ts';
import { rssSource } from '../src/sources/rss.ts';
import { followUpBills, shugiinSource } from '../src/sources/shugiin.ts';
import type { BillState, CollectorState, Ctx } from '../src/sources/types.ts';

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
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)',
    minIntervalMs: 1500,
    timeoutMs: 5000,
    state: state.http,
    sleep: async () => {},
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      return handler(url, (init?.headers ?? {}) as Record<string, string>) ?? new Response('not found', { status: 404 });
    }) as typeof fetch
  });
  const ctx: Ctx = { http, now: NOW, state, log: msg => logs.push(msg) };
  return { ctx, calls, logs, state };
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

test('議案：経過を読み直しつづけている法案が一覧から外れたら、記録に1行書いて、読み直すのをやめる（一覧を毎回、条件なしで受け取りつづけない）', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const sjis = { 'content-type': 'text/html; charset=Shift_JIS' };
  const conditional: boolean[] = [];
  const { ctx, calls, state, logs } = site((url, headers) => {
    if (url.includes('/keika/')) return new Response(keikaFixture(url), { headers: sjis });
    conditional.push('if-none-match' in headers);
    return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjis, etag: '"v1"' } });
  });
  await shugiinSource().run(ctx);
  // 前の国会で成立し、公布をまだ記録していない法案が2本（成立させた議決まで記録した法案と、それも無い法案）。いまの一覧（fixtures/shugiin-list.html）には載っていない
  const gone = (no: number, events: BillState['events']): BillState => ({ status: '成立', url: `https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE2E0${no}.htm`, events, passedSeen: '2026-11-20' });
  state.gian['gian:kaku-221-61'] = gone(1, [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-18', at: 3, text: '参議院で可決し、成立' }]);
  state.gian['gian:kaku-221-62'] = gone(2, [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }]);
  assert.equal(followUpBills(state.gian, '2026-11-25', state.seen).size, 2);
  calls.length = 0;
  conditional.length = 0;
  const r = await shugiinSource().run(ctx);
  assert.deepEqual([calls, conditional], [[LIST], [false]], '読み直す法案があるので、一覧は条件なしで受け取る。一覧にない法案の経過は、取りに行かない');
  assert.deepEqual(r.items, []);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^議案: .*2件（gian:kaku-221-61、gian:kaku-221-62）が、一覧にありません。.*もう読み直しません$/);
  assert.deepEqual(Object.keys(state.seen).filter(k => k.startsWith('gian-gone:')).sort(), ['gian-gone:https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE2E01.htm', 'gian-gone:https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE2E02.htm']);
  assert.equal(followUpBills(state.gian, '2026-11-25', state.seen).size, 0);
  // 次の回からは、ふだんどおり（一覧は条件付きで確かめ、変わっていなければ何もしない。同じことを、もう一度は書かない）
  calls.length = 0;
  conditional.length = 0;
  assert.deepEqual(await shugiinSource().run(ctx), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual([calls, conditional, logs.length], [[LIST], [true], 1]);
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
  assert.equal(r.items[0].summary, 'Jグランツに掲載された補助金です。締切は2031年1月21日です。対象地域は全国です。');
});
