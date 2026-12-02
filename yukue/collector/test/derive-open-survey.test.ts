import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Matter, MatterEvent } from '../../shared/types.ts';
import { acceptOpenPoints, addOpenPoints, type OpenPointWriter, type RawOpenPoint } from '../src/derive/openPoints.ts';
import { PageCache } from '../src/derive/pages.ts';
import { keepKnown, mergeCandidates, navLinks, readLinks, runSurvey, surveyInput, verifyCandidate, type SourceProposal, type SurveyWriter } from '../src/derive/survey.ts';
import { PoliteClient } from '../src/http.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

/** にせの通信相手。routes にないURLは 404 */
function site(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, sleep: async () => {}, retries: 0,
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      return routes[url]?.() ?? new Response('not found', { status: 404 });
    }) as typeof fetch
  });
  return { pages: new PageCache(http), calls };
}
const html = (body: string) => () => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });

const PAGE = '<main><h1>第2次補正予算の編成について</h1><p>規模は、今後の経済状況を踏まえて決定する。</p><p>国会への提出日は追って公表する。</p></main>';

function matter(over: Partial<Matter> & { id: string }): Matter {
  return {
    title: '第2次補正予算', type: 'budget', theme: 'whole', steps: ['編成を指示', '政府案を決定', '国会に提出', '成立', '執行', '決算'], cur: 0,
    events: [], links: [], updateIds: [], origin: 'curated', updatedAt: '2026-11-24', ...over
  };
}

const raw = (over: Partial<RawOpenPoint>): RawOpenPoint => ({ q: '規模', s: '規模', at: 1, basis: 'said', quote: '', due: '', ...over });

test('まだ決まっていないこと：引用は本文にそのまま見つかるものだけ、said には引用が要る、s は6字まで、5つまで', () => {
  const text = '規模は、今後の経済状況を踏まえて決定する。\n国会への提出日は追って公表する。';
  const r = acceptOpenPoints([
    raw({ q: '規模（総額）', s: '規模', quote: '規模は、今後の経済状況を踏まえて決定する。', due: '政府案の決定のとき' }),
    raw({ q: '作られた引用', s: '作り話', quote: '規模は10兆円程度とする。' }),
    raw({ q: '引用のない said', s: '日付', quote: '' }),
    raw({ q: '施行の日', s: 'とても長い短い名前', basis: 'silent', at: 99 }),
    raw({ q: '規模（総額）', s: '重複' }),
    raw({ q: '国会への提出日', s: '日程', at: -3, quote: '国会への提出日は追って公表する。' }),
    raw({ q: '三', s: '三', basis: 'silent' }), raw({ q: '四', s: '四', basis: 'silent' }), raw({ q: '五', s: '五', basis: 'silent' })
  ], text, 6);
  assert.deepEqual(r.map(o => [o.q, o.s, o.at, o.basis, o.quote ?? null, o.due ?? null, o.by]), [
    ['規模（総額）', '規模', 1, 'said', '規模は、今後の経済状況を踏まえて決定する。', '政府案の決定のとき', 'ai'],
    ['施行の日', 'とても長い短', 5, 'silent', null, null, 'ai'],
    ['国会への提出日', '日程', 0, 'said', '国会への提出日は追って公表する。', null, 'ai'],
    ['三', '三', 1, 'silent', null, null, 'ai'],
    ['四', '四', 1, 'silent', null, null, 'ai']
  ]);
});

test('まだ決まっていないこと：新しい出来事が加わった案件だけ尋ね、人が書いた点には触れない', async () => {
  const { pages, calls } = site({
    'https://www.kantei.go.jp/new.html': html(PAGE),
    'https://www.shugiin.go.jp/honbun/1.htm': html('<main><p>この法律の施行の日は、政令で定める。</p></main>')
  });
  const curatedPoint = { q: '規模', s: '規模', at: 1, basis: 'silent' as const, by: 'curated' as const };
  const oldAi = { q: '古い点', s: '古い', at: 1, basis: 'silent' as const, by: 'ai' as const };
  const ev = (date: string, url?: string): MatterEvent => ({ date, at: 0, text: `出来事 ${date}`, ...(url ? { links: [{ name: '官邸', url }] } : {}) });
  const matters = [
    matter({ id: 'm:hosei2', open: [curatedPoint, oldAi], events: [ev('2026-11-24', 'https://www.kantei.go.jp/new.html')] }),
    matter({ id: 'gian:kaku-222-1', origin: 'bill', top: true, links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/keika/1.htm' }, { name: '法案の本文', url: 'https://www.shugiin.go.jp/honbun/1.htm' }], events: [ev('2026-11-20')] }),
    matter({ id: 'gian:kaku-222-2', origin: 'bill', events: [ev('2026-11-20')] }),
    matter({ id: 'm:quiet', events: [ev('2026-11-01', 'https://www.kantei.go.jp/old.html')] })
  ];
  const fresh = new Map(matters.filter(m => m.id !== 'm:quiet').map(m => [m.id, m.events] as const));
  const asked: string[] = [];
  const writer: OpenPointWriter = {
    async openPoints(m, _e, text) {
      asked.push(`${m.id}|${text}`);
      if (m.id === 'm:hosei2') return [raw({ q: '規模（AI）', s: '規模' }), raw({ q: '国会への提出日', s: '日程', at: 2, quote: '国会への提出日は追って公表する。' })];
      return [raw({ q: '施行の日', s: '施行日', at: 5, quote: 'この法律の施行の日は、政令で定める。' })];
    }
  };
  const r = await addOpenPoints(matters, fresh, writer, pages, { log: () => {} });
  assert.deepEqual(asked.map(a => a.split('|')[0]), ['m:hosei2', 'gian:kaku-222-1'], '人が定義した案件と、いま動いている重要な法案だけ');
  assert.equal(asked[0].split('|')[1], '第2次補正予算の編成について\n規模は、今後の経済状況を踏まえて決定する。\n国会への提出日は追って公表する。');
  assert.deepEqual(calls, ['https://www.kantei.go.jp/new.html', 'https://www.shugiin.go.jp/honbun/1.htm'], '議案は経過の表でなく、法案の本文を読む');
  const hosei = r.matters[0];
  assert.deepEqual(hosei.open, [curatedPoint, { q: '国会への提出日', s: '日程', at: 2, basis: 'said', quote: '国会への提出日は追って公表する。', by: 'ai' }], '人が書いた点はそのまま、同じ短い名前のAIの点は足さない、古いAIの点は置きかえる');
  assert.deepEqual(r.matters[1].open?.map(o => o.s), ['施行日']);
  assert.equal(r.matters[2], matters[2]);
  assert.deepEqual([r.asked, r.added], [2, 2]);
  const limited = await addOpenPoints(matters, fresh, writer, site({}).pages, { log: () => {}, limit: 1 });
  assert.equal(limited.asked, 1, '1回に尋ねる案件の数には上限がある');
});

const SURVEY_HOME = `<html><head><title>◯◯省</title><link rel="alternate" type="application/rss+xml" href="/news.rss"></head><body>
  <header><a href="/about/">省の紹介</a></header>
  <nav class="gnav"><ul>
    <li><a href="/policy/">政策</a></li><li><a href="https://other.go.jp/x/">よそのサイト</a></li>
    <li><a href="/budget/list.pdf">予算の資料（PDF）</a></li><li><a href="/">トップ</a></li>
  </ul></nav>
  <main><h2>予算・決算</h2><a href="/budget/">予算の資料</a><a href="/data/stat.csv">統計の一括ファイル</a>
  <h3>新着</h3><a href="javascript:void(0)">開く</a><a href="/press/">報道発表</a></main></body></html>`;

test('情報源さがし：ナビゲーションの同じサイトのページを選び、リンクを近くの見出しといっしょに並べる', () => {
  const base = 'https://www.example.go.jp/';
  assert.deepEqual(navLinks(SURVEY_HOME, base, 8), ['https://www.example.go.jp/about/', 'https://www.example.go.jp/policy/']);
  assert.deepEqual(navLinks(SURVEY_HOME, base, 1), ['https://www.example.go.jp/about/']);
  const page = readLinks(SURVEY_HOME, base);
  assert.equal(page.title, '◯◯省');
  assert.deepEqual(page.feeds, ['https://www.example.go.jp/news.rss']);
  assert.deepEqual(page.links.find(l => l.text === '統計の一括ファイル'), { url: 'https://www.example.go.jp/data/stat.csv', text: '統計の一括ファイル', heading: '予算・決算' });
  assert.equal(page.links.find(l => l.text === '報道発表')?.heading, '新着');
  assert.ok(!page.links.some(l => l.url.startsWith('javascript')));
  const input = surveyInput([page]);
  assert.ok(input.urls.has('https://www.example.go.jp/news.rss') && input.urls.has('https://www.example.go.jp/budget/'));
  assert.match(input.text, /- \[予算・決算\] 予算の資料 https:\/\/www\.example\.go\.jp\/budget\//);
});

test('情報源さがし：AIの候補は、入力に出てきたURLだけを残す', () => {
  const urls = new Set(['https://www.example.go.jp/budget/', 'https://www.example.go.jp/news.rss']);
  const p = (url: string): SourceProposal => ({ url, title: 't', kind: 'list', category: '予算・決算', why: 'w' });
  assert.deepEqual(keepKnown([p('https://www.example.go.jp/budget/'), p('https://www.example.go.jp/budget/#top'), p('https://www.example.go.jp/made-up/'), p('https://www.example.go.jp/news.rss'), p('not a url')], urls).map(c => c.url), ['https://www.example.go.jp/budget/', 'https://www.example.go.jp/news.rss']);
});

test('情報源さがし：候補を、AIを使わずに確かめる（フィード・一覧・API・ファイル）', async () => {
  const { pages } = site({
    'https://www.example.go.jp/news.rss': () => new Response(fixture('mof.rss'), { headers: { 'content-type': 'application/rss+xml' } }),
    'https://www.env.go.jp/press/index.html': () => new Response(fixture('list-env.html'), { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    'https://www.example.go.jp/api': () => new Response('{"result":[]}'),
    'https://www.example.go.jp/data/stat.csv': () => new Response('a,b\n1,2\n'),
    'https://www.example.go.jp/broken.rss': html('<html>メンテナンス中</html>')
  });
  const c = (url: string, kind: SourceProposal['kind']): SourceProposal => ({ url, kind, title: 't', category: 'その他', why: 'w' });
  const feed = await verifyCandidate(c('https://www.example.go.jp/news.rss', 'feed'), pages, NOW);
  assert.deepEqual([feed.ok, feed.entries], [true, 8]);
  assert.match(feed.newest ?? '', /^\d{4}-\d{2}-\d{2}$/);
  const list = await verifyCandidate(c('https://www.env.go.jp/press/index.html', 'list'), pages, NOW);
  assert.deepEqual([list.ok, list.entries], [true, 5], '新着ページの巡回と同じ読み方で、日付つきのリンクを数える');
  assert.deepEqual(await verifyCandidate(c('https://www.example.go.jp/api', 'api'), pages, NOW), { ok: true, json: true });
  assert.deepEqual(await verifyCandidate(c('https://www.example.go.jp/data/stat.csv', 'file'), pages, NOW), { ok: true, bytes: 8 });
  assert.equal((await verifyCandidate(c('https://www.example.go.jp/broken.rss', 'feed'), pages, NOW)).ok, false);
  assert.match((await verifyCandidate(c('https://www.example.go.jp/missing', 'list'), pages, NOW)).error ?? '', /404/);
});

test('情報源さがし：go.jp の https でない候補は、取りに行かずに「確かめていない」とする', async () => {
  const { pages, calls } = site({});
  const c = (url: string): SourceProposal => ({ url, kind: 'list', title: 't', category: 'その他', why: 'w' });
  for (const url of ['http://www.example.go.jp/list.html', 'https://www.example.com/list.html', 'https://localhost/list.html', 'https://www.example.go.jp:8443/list.html', 'https://user@www.example.go.jp/list.html']) {
    const r = await verifyCandidate(c(url), pages, NOW);
    assert.deepEqual([r.ok, r.error], [false, '国の機関のサイト（go.jp）の https のURLではないため、確かめていません'], url);
  }
  assert.deepEqual(calls, [], '1件も取りに行かない');
});

test('情報源さがし：通して動かすと、読んだページにないURLは捨て、確かめた数字つきの候補になる', async () => {
  const { pages, calls } = site({
    'https://www.example.go.jp/': html(SURVEY_HOME),
    'https://www.example.go.jp/about/': html('<main><h2>白書</h2><a href="/hakusho/">白書の一覧</a></main>'),
    'https://www.example.go.jp/policy/': html('<main><a href="/shingi/">審議会</a></main>'),
    'https://www.example.go.jp/news.rss': () => new Response(fixture('mof.rss'), { headers: { 'content-type': 'application/rss+xml' } })
  });
  let input = '';
  const writer: SurveyWriter = {
    async propose(text) {
      input = text;
      return [
        { url: 'https://www.example.go.jp/news.rss', title: '新着', kind: 'feed', category: 'その他', why: 'フィードがある' },
        { url: 'https://www.example.go.jp/hakusho/', title: '白書', kind: 'list', category: '白書・報告', why: '白書の一覧' },
        { url: 'https://www.example.go.jp/invented-feed.xml', title: '作られたURL', kind: 'feed', category: 'その他', why: '-' }
      ];
    }
  };
  const r = await runSurvey('https://www.example.go.jp/', { http: pages, writer, now: NOW, log: () => {}, limit: 8 });
  assert.match(input, /白書の一覧 https:\/\/www\.example\.go\.jp\/hakusho\//, 'ナビゲーション先のページのリンクも渡す');
  assert.deepEqual([r.pages, r.proposed, r.unknown], [3, 3, 1]);
  assert.deepEqual(r.candidates.map(c => [c.url, c.status, c.check.ok, c.from]), [
    ['https://www.example.go.jp/news.rss', 'candidate', true, 'https://www.example.go.jp/'],
    ['https://www.example.go.jp/hakusho/', 'candidate', false, 'https://www.example.go.jp/']
  ]);
  assert.ok(!calls.includes('https://www.example.go.jp/invented-feed.xml'), '作られたURLは確かめにも行かない');
  const merged = mergeCandidates({ generatedAt: '', items: [{ ...r.candidates[0], from: 'https://www.a.go.jp/', url: 'https://www.a.go.jp/rss' }, { ...r.candidates[1], title: '古い結果' }] }, r.candidates, NOW);
  assert.deepEqual(merged.items.map(c => [c.url, c.title]), [['https://www.a.go.jp/rss', '新着'], ['https://www.example.go.jp/hakusho/', '白書'], ['https://www.example.go.jp/news.rss', '新着']]);
});

test('AIを使うコマンドは、鍵がなければ理由を示して終了コード2で終わる（通信はしない）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-nokey-'));
  const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '' } });
  const survey = run(['survey', 'https://www.example.go.jp/']);
  assert.equal(survey.status, 2);
  assert.match(survey.stderr, /ANTHROPIC_API_KEY が設定されていません/);
  assert.match(survey.stderr, /discover/);
  const points = run(['points']);
  assert.equal(points.status, 2);
  assert.match(points.stderr, /ANTHROPIC_API_KEY が設定されていません/);
  assert.equal(run(['attachments', '--limit', 'たくさん']).status, 2);
  assert.match(run(['--help']).stdout, /node src\/cli\.ts survey <URL>/);
});
