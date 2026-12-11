// collect をネットワークにつながずに通して動かすための差し替え（node --import で読み込む）。
// 衆議院の一覧と経過は実際の応答を切り出したものを返し、府省の発表ページは資料のリンクが1つあるページを返す。
import dns from 'node:dns';
import { readFileSync } from 'node:fs';

const fixture = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url));
const sjis = { 'content-type': 'text/html; charset=Shift_JIS' };

// 名前の解決も、外へ問い合わせない（取りに行く前に、内側のアドレスを指していないかを確かめるため）。説明用のアドレスを返す
dns.promises.lookup = (async () => [{ address: '203.0.113.10', family: 4 }]) as unknown as typeof dns.promises.lookup;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow:\n');
  if (url.hostname === 'www.shugiin.go.jp') {
    if (url.pathname.endsWith('/menu.htm')) return new Response(fixture('shugiin-list.html'), { headers: sjis });
    if (url.pathname.includes('/keika/')) return new Response(fixture('shugiin-keika-pending.html'), { headers: sjis });
  }
  // 国土交通省の大臣会見のフィード（定例の発表だけを届けると登録した情報源）。2026年12月5日に読んだフィードの先頭2件を、UTF-8 にした写し
  if (url.hostname === 'www.mlit.go.jp' && url.pathname === '/index.rdf') return new Response(fixture('derive/mlit-index.rdf'), { headers: { 'content-type': 'application/xml; charset=utf-8' } });
  if (url.hostname.endsWith('.go.jp') && url.pathname.endsWith('.html')) {
    return new Response('<html><body><nav><a href="/menu.pdf">メニュー</a></nav><main><h1>発表</h1><a href="./gaiyo.pdf">概要（PDF：100KB）</a></main></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;
