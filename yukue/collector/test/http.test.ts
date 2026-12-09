import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError, isInsideAddress, MAX_REDIRECTS, PoliteClient, RefusedUrl, refuseReason, RobotsDisallowed, ROBOTS_MAX_BYTES, type HttpState } from '../src/http.ts';
import { isAllowed, parseRobots } from '../src/robots.ts';

/** 時計と待ち時間を手で進める、テスト用の通信相手。 */
function harness(handler: (url: string, init: RequestInit) => Response | Promise<Response>, state: HttpState = {}, resolve?: (host: string) => Promise<string[]>) {
  let clock = 1_000_000;
  const calls: { url: string; at: number; headers: Record<string, string> }[] = [];
  const sleeps: number[] = [];
  const client = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)',
    minIntervalMs: 1500,
    timeoutMs: 5000,
    state,
    ...(resolve ? { resolve } : {}),
    now: () => clock,
    sleep: async ms => { sleeps.push(ms); clock += ms; },
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, at: clock, headers: (init?.headers ?? {}) as Record<string, string> });
      return handler(url, init ?? {});
    }) as typeof fetch
  });
  return { client, calls, sleeps, state };
}

const robotsOk = (url: string) => (url.endsWith('/robots.txt') ? new Response('User-agent: *\nDisallow: /private/\n') : null);

test('robots.txt：自分の名前のグループを優先し、長く一致した規則に従う', () => {
  const txt = 'User-agent: *\nDisallow: /\n\nUser-agent: yukue-collector\nDisallow: /search\nAllow: /search/public\nCrawl-delay: 5\n';
  const mine = parseRobots(txt, 'yukue-collector');
  assert.equal(mine.crawlDelay, 5);
  assert.equal(isAllowed(mine, '/news.rss'), true);
  assert.equal(isAllowed(mine, '/search?q=a'), false);
  assert.equal(isAllowed(mine, '/search/public/1'), true);
  const others = parseRobots(txt, 'somebot');
  assert.equal(isAllowed(others, '/news.rss'), false);
});

test('robots.txt：* と行末の $ を解釈する', () => {
  const r = parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow: /tmp*/x\n', 'yukue-collector');
  assert.equal(isAllowed(r, '/a/b.pdf'), false);
  assert.equal(isAllowed(r, '/a/b.pdf?x=1'), true);
  assert.equal(isAllowed(r, '/tmp123/x'), false);
});

test('同じホストには間隔をあけて取りに行く', async () => {
  const h = harness(url => robotsOk(url) ?? new Response('ok'));
  await h.client.get('https://a.example/1');
  await h.client.get('https://a.example/2');
  await h.client.get('https://b.example/1');
  const a = h.calls.filter(c => c.url.startsWith('https://a.example'));
  assert.equal(a.length, 3, 'robots.txt と2ページ');
  assert.ok(a[1].at - a[0].at >= 1500 && a[2].at - a[1].at >= 1500);
  assert.equal(h.calls.find(c => c.url === 'https://b.example/1')!.headers['user-agent'], 'yukue-collector/0.1 (test)');
});

test('robots.txt の Crawl-delay が長ければ、そちらに合わせる', async () => {
  const h = harness(url => (url.endsWith('/robots.txt') ? new Response('User-agent: *\nCrawl-delay: 4\n') : new Response('ok')));
  await h.client.get('https://a.example/1');
  await h.client.get('https://a.example/2');
  const pages = h.calls.filter(c => !c.url.endsWith('/robots.txt'));
  assert.ok(pages[1].at - pages[0].at >= 4000);
});

test('Disallow のページは取りに行かない', async () => {
  const h = harness(url => robotsOk(url) ?? new Response('ok'));
  await assert.rejects(h.client.get('https://a.example/private/x'), RobotsDisallowed);
  assert.equal(h.calls.filter(c => c.url.includes('/private/')).length, 0);
});

test('robots.txt が 5xx のときは、取得を見送る。404 なら制限なしとして進む', async () => {
  const down = harness(url => (url.endsWith('/robots.txt') ? new Response('', { status: 503 }) : new Response('ok')));
  await assert.rejects(down.client.get('https://a.example/1'), RobotsDisallowed);
  const none = harness(url => (url.endsWith('/robots.txt') ? new Response('', { status: 404 }) : new Response('ok')));
  assert.equal((await none.client.get('https://a.example/1')).text, 'ok');
});

test('2回目は条件付きで取りに行き、304 なら本文を受け取らない', async () => {
  let n = 0;
  const h = harness((url, init) => {
    const fromRobots = robotsOk(url);
    if (fromRobots) return fromRobots;
    n++;
    const hdr = init.headers as Record<string, string>;
    if (hdr['if-none-match'] === '"v1"') return new Response(null, { status: 304 });
    return new Response('<rss/>', { headers: { etag: '"v1"', 'last-modified': 'Tue, 24 Nov 2026 08:00:00 GMT' } });
  });
  const first = await h.client.get('https://a.example/news.rss');
  assert.deepEqual([first.status, first.changed, first.notModified], [200, true, false]);
  assert.equal(h.state['https://a.example/news.rss'].etag, '"v1"');
  const second = await h.client.get('https://a.example/news.rss');
  assert.deepEqual([second.status, second.changed, second.notModified], [304, false, true]);
  assert.equal(n, 2);
});

test('ETag がなくても、中身が同じなら「変更なし」と分かる', async () => {
  const h = harness(url => robotsOk(url) ?? new Response('same body'));
  assert.equal((await h.client.get('https://a.example/x')).changed, true);
  assert.equal((await h.client.get('https://a.example/x')).changed, false);
});

test('一時的な失敗（503・通信エラー）は待ってからやり直し、404 はやり直さない', async () => {
  let tries = 0;
  const flaky = harness(url => {
    const fromRobots = robotsOk(url);
    if (fromRobots) return fromRobots;
    tries++;
    if (tries === 1) return new Response('', { status: 503, headers: { 'retry-after': '2' } });
    if (tries === 2) throw new Error('socket hang up');
    return new Response('ok');
  });
  assert.equal((await flaky.client.get('https://a.example/x')).text, 'ok');
  assert.equal(tries, 3);
  assert.ok(flaky.sleeps.includes(2000), 'Retry-After に従う');

  let hits = 0;
  const missing = harness(url => robotsOk(url) ?? (hits++, new Response('', { status: 404 })));
  await assert.rejects(missing.client.get('https://a.example/none'), (e: unknown) => e instanceof HttpError && e.status === 404);
  assert.equal(hits, 1);
});

test('やり直しても 5xx なら、その情報源だけ失敗として返す', async () => {
  const h = harness(url => robotsOk(url) ?? new Response('', { status: 500 }));
  await assert.rejects(h.client.get('https://a.example/x'), (e: unknown) => e instanceof HttpError && e.status === 500);
  assert.equal(h.calls.filter(c => c.url.endsWith('/x')).length, 3);
});

test('binary を指定すると、中身をそのまま返し、大きさの上限も変えられる', async () => {
  const body = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    return new Response(body, { status: 200, headers: { 'content-type': 'application/zip', 'last-modified': 'Wed, 25 Nov 2026 05:27:13 GMT' } });
  }) as typeof fetch;
  const client = new PoliteClient({ userAgent: 'test/1.0', minIntervalMs: 0, timeoutMs: 1000, state: {}, fetchImpl, sleep: async () => {} });
  const page = await client.get('https://example.go.jp/a.zip', { binary: true });
  assert.deepEqual([...(page.bytes ?? [])], [...body]);
  assert.equal(page.text, '');
  assert.equal(page.lastModified, 'Wed, 25 Nov 2026 05:27:13 GMT');
  await assert.rejects(() => client.get('https://example.go.jp/b.zip', { binary: true, maxBytes: 4, conditional: false }), /大きすぎる/);
});

const moved = (to: string, status = 302) => new Response(null, { status, headers: { location: to } });

test('転送：先のホストの robots.txt も確かめ、禁止されていれば取りに行かない', async () => {
  const h = harness(url => {
    if (url === 'https://a.example/robots.txt') return new Response('User-agent: *\nDisallow:\n');
    if (url === 'https://b.example/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
    if (url === 'https://a.example/press/1.html') return moved('https://b.example/secret/');
    return new Response('ここは読まれてはいけない');
  });
  await assert.rejects(h.client.get('https://a.example/press/1.html'), RobotsDisallowed);
  assert.deepEqual(h.calls.map(c => c.url), ['https://a.example/robots.txt', 'https://a.example/press/1.html', 'https://b.example/robots.txt']);
});

test('転送：先のホストにも間隔をあけ、本文は転送の先のURLとして返す。前回の記録は頼んだURLに残す', async () => {
  const h = harness(url => {
    if (url.endsWith('/robots.txt')) return new Response('');
    if (url === 'https://a.example/old') return moved('/new', 301);
    if (url === 'https://a.example/new') return moved('https://b.example/final');
    return new Response('本文', { headers: { etag: '"b1"' } });
  });
  const page = await h.client.get('https://a.example/old');
  assert.deepEqual([page.url, page.text], ['https://b.example/final', '本文']);
  assert.deepEqual(h.calls.map(c => c.url), ['https://a.example/robots.txt', 'https://a.example/old', 'https://a.example/new', 'https://b.example/robots.txt', 'https://b.example/final']);
  const at = (u: string) => h.calls.find(c => c.url === u)!.at;
  assert.ok(at('https://a.example/new') - at('https://a.example/old') >= 1500, '同じホストへの転送も間隔をあける');
  assert.ok(at('https://b.example/final') - at('https://b.example/robots.txt') >= 1500, '先のホストにも間隔をあける');
  assert.equal(h.state['https://a.example/old'].etag, '"b1"');
  assert.equal(h.calls.every(c => c.headers['user-agent'] === 'yukue-collector/0.1 (test)'), true);
});

test('転送：https でない先、手元やネットワークの内側を指す先は、取りに行かない', async () => {
  for (const to of ['http://b.example/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://10.0.0.8/x', 'https://intranet/x', 'https://nas.local/x', 'https://user:pw@b.example/x']) {
    const h = harness(url => (url.endsWith('/robots.txt') ? new Response('') : url.startsWith('https://a.example/') ? moved(to) : new Response('内側')));
    await assert.rejects(h.client.get('https://a.example/1'), RefusedUrl, to);
    assert.deepEqual(h.calls.map(c => c.url), ['https://a.example/robots.txt', 'https://a.example/1'], to);
  }
  // 最初に頼んだURLにも、同じ決まりを当てる
  const direct = harness(() => new Response('内側'));
  await assert.rejects(direct.client.get('http://a.example/1'), RefusedUrl);
  await assert.rejects(direct.client.get('https://192.168.0.1/'), RefusedUrl);
  assert.equal(direct.calls.length, 0);
});

test('転送：名前を引いて内側のアドレスを指していれば、robots.txt も含めて取りに行かない', async () => {
  const h = harness(url => (url.endsWith('/robots.txt') ? new Response('') : url.startsWith('https://a.example/') ? moved('https://inside.example/meta') : new Response('内側')),
    {}, async host => (host === 'inside.example' ? ['10.1.2.3'] : ['203.0.113.5']));
  await assert.rejects(h.client.get('https://a.example/1'), (e: unknown) => e instanceof RefusedUrl && /内側のアドレス/.test(e.message));
  assert.deepEqual(h.calls.map(c => c.url), ['https://a.example/robots.txt', 'https://a.example/1']);
});

test('転送：たどるのは決まった回数まで', async () => {
  const h = harness((url) => {
    if (url.endsWith('/robots.txt')) return new Response('');
    const n = Number(/\/(\d+)$/.exec(url)?.[1] ?? 0);
    return moved(`https://a.example/${n + 1}`);
  });
  await assert.rejects(h.client.get('https://a.example/0'), (e: unknown) => e instanceof RefusedUrl && /転送が5回を超えました/.test(e.message));
  assert.equal(h.calls.filter(c => !c.url.endsWith('/robots.txt')).length, MAX_REDIRECTS + 1);
});

/** 1MB ずつ送る本文。何バイト送られたかを数える */
function stream(totalMb: number, declare: boolean) {
  const chunk = new Uint8Array(1024 * 1024);
  const sent = { bytes: 0 };
  let n = 0;
  const body = () => new ReadableStream<Uint8Array>({ pull(c) { if (n >= totalMb) return c.close(); n++; sent.bytes += chunk.length; c.enqueue(chunk); } });
  const headers = declare ? { 'content-length': String(totalMb * chunk.length) } : undefined;
  return { sent, response: () => new Response(body(), { headers }) };
}

test('大きさの上限：Content-Length が上限を超えていれば読み始めず、書いていなくても上限を超えたところで読むのをやめる', async () => {
  const big = stream(96, true);
  const h = harness(url => (url.endsWith('/robots.txt') ? new Response('') : big.response()));
  await assert.rejects(h.client.get('https://a.example/feed', { maxBytes: 8 * 1024 * 1024 }), /大きすぎる/);
  assert.ok(big.sent.bytes <= 2 * 1024 * 1024, `宣言で断る（送られたのは ${big.sent.bytes} バイト）`);

  const endless = stream(96, false);
  const h2 = harness(url => (url.endsWith('/robots.txt') ? new Response('') : endless.response()));
  await assert.rejects(h2.client.get('https://a.example/feed', { maxBytes: 8 * 1024 * 1024 }), /大きすぎる/);
  assert.ok(endless.sent.bytes <= 10 * 1024 * 1024, `上限の少し先で止める（送られたのは ${endless.sent.bytes} バイト）`);
});

test('大きさの上限：robots.txt は頭の部分だけを読む。そこに書かれた規則には従う', async () => {
  const rules = 'User-agent: *\nDisallow: /private/\n';
  const filler = new Uint8Array(64 * 1024).fill(0x23); // 「#」の行（コメント）。64KB ずつ、全部で 64MB
  let sent = 0;
  const h = harness(url => {
    if (!url.endsWith('/robots.txt')) return new Response('ok');
    let n = 0;
    return new Response(new ReadableStream<Uint8Array>({ pull(c) {
      if (n === 0) { c.enqueue(new TextEncoder().encode(rules)); n++; return; }
      if (n > 1024) return c.close();
      n++; sent += filler.length; c.enqueue(filler);
    } }));
  });
  await assert.rejects(h.client.get('https://a.example/private/x'), RobotsDisallowed);
  assert.equal((await h.client.get('https://a.example/open')).text, 'ok');
  // 読み手の先読みの分（数回分）だけは送られることがある
  assert.ok(sent <= ROBOTS_MAX_BYTES + 4 * filler.length, `robots.txt は上限で読むのをやめる（送られたのは ${sent} バイト）`);
});

test('内側のアドレスと、取りに行かないURLの見分け', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.5.4', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'ff02::1', 'not-an-ip']) {
    assert.equal(isInsideAddress(ip), true, ip);
  }
  for (const ip of ['203.0.113.5', '172.32.0.1', '8.8.8.8', '2001:db8::1', '2404:6800::1']) assert.equal(isInsideAddress(ip), false, ip);
  // IPv4 を中に入れた IPv6 は、書き方がちがっても中の IPv4 で決める（::ffff:7f00:1 は ::ffff:127.0.0.1 と同じ）
  for (const ip of ['::ffff:7f00:1', '[::ffff:a9fe:a9fe]', '::ffff:0:127.0.0.1', '::ffff:0:a00:1', '64:ff9b::127.0.0.1', '64:ff9b::c0a8:101', '2002:7f00:1::', '2002:a9fe:a9fe::1', '::127.0.0.1', '0:0:0:0:0:ffff:7f00:1', 'fec0::1', 'febf::1', 'fdff:ffff::1', 'FE80::1', 'ff0e::1']) {
    assert.equal(isInsideAddress(ip), true, ip);
  }
  for (const ip of ['::ffff:808:808', '64:ff9b::8.8.8.8', '2002:808:808::1', '::8.8.8.8', 'fbff::1', 'fe7f::1', '2001:4860:4860::8888']) assert.equal(isInsideAddress(ip), false, ip);
  assert.equal(refuseReason(new URL('https://www.mof.go.jp/news.rss')), null);
  assert.match(refuseReason(new URL('http://www.mof.go.jp/')) ?? '', /https/);
  assert.match(refuseReason(new URL('https://8.8.8.8/')) ?? '', /アドレス/);
  assert.match(refuseReason(new URL('https://printer.home.arpa/')) ?? '', /内側/);
});
