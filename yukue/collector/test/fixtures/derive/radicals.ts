// 手で動かす derive の命令（attachments・points）を、ネットワークにつながずに動かすための差し替え（node --import で読み込む）。
// 返す文には、どれも部首の字（「⾦」U+2FA6、「⼩」U+2F29）を混ぜる。PDF から写った資料の名前や、AIが写した文に混じる形。
// 府省の発表ページは資料のリンクが1つあるページ、資料は文字の少ないPDF（そのまま AI に渡る）、AI の答えは引用の付いた1文。
import dns from 'node:dns';

/** 1ページの、文字の少ないPDF（文字として読めないので、PDF そのものを渡す道に進む） */
function tinyPdf(): Uint8Array {
  const objs: string[] = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  objs[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>';
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let k = 1; k < objs.length; k++) { offsets[k] = out.length; out += `${k} 0 obj\n${objs[k]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

dns.promises.lookup = (async () => [{ address: '203.0.113.10', family: 4 }]) as unknown as typeof dns.promises.lookup;

globalThis.fetch = (async (input: RequestInfo | URL) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow:\n');
  if (url.hostname === 'api.anthropic.com' && url.pathname === '/v1/messages') {
    return Response.json({
      id: 'msg_test', type: 'message', role: 'assistant', model: 'test', stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      content: [{ type: 'text', text: '⼩規模の事業者に、補助⾦を出します。', citations: [{ type: 'page_location', cited_text: '⼩規模事業者への補助⾦', document_index: 0, document_title: '概要', start_page_number: 1, end_page_number: 2 }] }]
    });
  }
  if (url.hostname.endsWith('.go.jp') && url.pathname.endsWith('.pdf')) return new Response(Buffer.from(tinyPdf()), { headers: { 'content-type': 'application/pdf' } });
  if (url.hostname.endsWith('.go.jp') && url.pathname.endsWith('.html')) {
    return new Response('<html><body><main><h1>発表</h1><a href="./gaiyo.pdf">⼩規模事業者持続化補助⾦の概要（PDF：100KB）</a></main></body></html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response('not found', { status: 404 });
}) as typeof fetch;
