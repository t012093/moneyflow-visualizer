// collect をネットワークにつながずに通して動かすための差し替え（node --import で読み込む）。
// 衆議院の一覧と経過は実際の応答を切り出したものを返し、府省の発表ページは資料のリンクが1つあるページを返す。
// 経過は、一覧で「成立」の法案（衆法 222-2・閣法 222-2）には公布まで載ったページを、ほかの法案には審議中のページを返す
// （成立した法案は、公布を記録するまで、一覧が変わっていなくても経過を読み直しつづけるので：src/sources/shugiin.ts の followUpBills）。
import dns from 'node:dns';
import { existsSync, readFileSync } from 'node:fs';

const fixture = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url));
const sjis = { 'content-type': 'text/html; charset=Shift_JIS' };

// 名前の解決も、外へ問い合わせない（取りに行く前に、内側のアドレスを指していないかを確かめるため）。説明用のアドレスを返す
dns.promises.lookup = (async () => [{ address: '203.0.113.10', family: 4 }]) as unknown as typeof dns.promises.lookup;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow:\n');
  if (url.hostname === 'www.shugiin.go.jp') {
    if (url.pathname.endsWith('/menu.htm')) return new Response(fixture('shugiin-list.html'), { headers: sjis });
    if (url.pathname.includes('/keika/')) return new Response(fixture(/\/keika\/(?:1DE374A|1DE3442)\.htm$/.test(url.pathname) ? 'shugiin-keika-promulgated.html' : 'shugiin-keika-pending.html'), { headers: sjis });
  }
  // 国土交通省の大臣会見のフィード（定例の発表だけを届けると登録した情報源）。2026年12月5日に読んだフィードの先頭2件を、UTF-8 にした写し
  if (url.hostname === 'www.mlit.go.jp' && url.pathname === '/index.rdf') return new Response(fixture('derive/mlit-index.rdf'), { headers: { 'content-type': 'application/xml; charset=utf-8' } });
  // 首相官邸の閣議案件の、1回分のページ（fill-kakugi が読みに行く）。写しのある回はそのページを返し、ない回は 404
  const meeting = url.hostname === 'www.kantei.go.jp' ? /\/kakugi-(\d{10})\.html$/.exec(url.pathname) : null;
  if (meeting) {
    const page = new URL(`../kakugi-sections-${meeting[1]}.html`, import.meta.url);
    return existsSync(page) ? new Response(readFileSync(page), { headers: { 'content-type': 'text/html; charset=utf-8' } }) : new Response('not found', { status: 404 });
  }
  // Jグランツの公開API：テストが OFFLINE_JGRANTS に置いたファイル（list：一覧の行、details：窓口ごとの公式の説明）のとおりに返す
  if (url.hostname === 'api.jgrants-portal.go.jp' && process.env.OFFLINE_JGRANTS) {
    const { list, details } = JSON.parse(readFileSync(process.env.OFFLINE_JGRANTS, 'utf8')) as { list: { id: string }[]; details: Record<string, string> };
    const id = /\/subsidies\/id\/(\w+)$/.exec(url.pathname)?.[1];
    if (!id) return Response.json({ result: list });
    return id in details ? Response.json({ result: [{ id, detail: details[id] }] }) : new Response('not found', { status: 404 });
  }
  if (url.hostname.endsWith('.go.jp') && url.pathname.endsWith('.html')) {
    return new Response('<html><body><nav><a href="/menu.pdf">メニュー</a></nav><main><h1>発表</h1><a href="./gaiyo.pdf">概要（PDF：100KB）</a></main></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;
