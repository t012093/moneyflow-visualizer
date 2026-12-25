import assert from 'node:assert/strict';
import { test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import type { MessageCreateParamsNonStreaming, BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { UpdateItem } from '../../shared/types.ts';
import { PageCache } from '../src/derive/pages.ts';
import { extractPdfText, isReadableText, pageBlocks, pointsTargets, writePoints, type MessagesClient, type PdfText } from '../src/derive/points.ts';
import { PoliteClient } from '../src/http.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const PDF_URL = 'https://www.mof.go.jp/x/gaiyo.pdf';

/** 文字だけの、小さなPDFを作る（ASCII だけ。テスト用） */
function tinyPdf(pages: string[]): Uint8Array {
  const objs: string[] = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pages.forEach((t, i) => {
    const stream = `BT /F1 12 Tf 72 720 Td (${t}) Tj ET`;
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let k = 1; k < objs.length; k++) { offsets[k] = out.length; out += `${k} 0 obj\n${objs[k]}\nendobj\n`; }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'budget', theme: 'whole', title: '補正予算の概要', summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }], sourceId: 'mof', firstSeen: '2026-11-24T00:00:00.000Z', importance: 70, enriched: 'rules',
    docs: [{ title: '集計表', url: 'https://www.mof.go.jp/x/table.xlsx', kind: 'sheet' }, { title: '概要', url: PDF_URL, kind: 'pdf' }],
    ...over
  };
}

function pdfSite(status = 200) {
  const calls: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, sleep: async () => {}, retries: 0,
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      return status === 200 ? new Response(Buffer.from(tinyPdf(['x']))) : new Response('error', { status });
    }) as typeof fetch
  });
  return { pages: new PageCache(http), calls };
}

type Reply = Pick<BetaMessage, 'content' | 'stop_reason' | 'usage'>;
const usage = { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as BetaMessage['usage'];

/** API のにせもの。受け取った要求を記録し、決めた答えを返す */
function fakeClient(reply: (params: MessageCreateParamsNonStreaming) => Reply | Error) {
  const sent: MessageCreateParamsNonStreaming[] = [];
  const client: MessagesClient = {
    beta: { messages: { async create(params) { sent.push(params); const r = reply(params); if (r instanceof Error) throw r; return r; } } }
  };
  return { client, sent };
}

const text = (t: string, citations: unknown[] | null = null) => ({ type: 'text', text: t, citations }) as BetaMessage['content'][number];
const block = (cited: string, start: number, end = start + 1) => ({ type: 'content_block_location', cited_text: cited, document_index: 0, document_title: '概要', start_block_index: start, end_block_index: end, file_id: null });
const pageCite = (cited: string, page: number) => ({ type: 'page_location', cited_text: cited, document_index: 0, document_title: '概要', start_page_number: page, end_page_number: page + 1, file_id: null });

const READABLE: PdfText = {
  totalPages: 2,
  pages: [
    '令和8年度一般会計補正予算の概要\n一般会計に3兆1,135億円を追加します。財源は特例公債です。',
    '補正後の一般会計の総額は125兆4,228億円となります。重点支援地方交付金を措置します。'
  ]
};

test('ポイント：ページの文字を、つなぐと元に戻る文ごとの区切りにする', () => {
  const blocks = pageBlocks(['  前置き。本文の一文目。\n\n二文目！ 三文目', '', 'x'.repeat(900)]);
  assert.equal(blocks.filter(b => b.page === 1).map(b => b.text).join(''), '  前置き。本文の一文目。\n\n二文目！ 三文目');
  assert.ok(blocks.every(b => b.text.trim().length > 0), '空白だけの区切りは作らない');
  assert.deepEqual(blocks.filter(b => b.page === 3).map(b => b.text.length), [400, 400, 100], '長い文は400字ごとに切る');
  assert.equal(pageBlocks(Array.from({ length: 50 }, (_, i) => `ページ${i}の文。`)).at(-1)?.page, 40, '先頭の40ページまで');
});

test('ポイント：文字が読めるPDFか（字の形に文字の情報がないと、空や数字・記号だけになる）', () => {
  assert.equal(isReadableText(READABLE.pages), true);
  assert.equal(isReadableText(['126 65 10 75\n1,365 1,372 84 1,457 92', '3,495 3,487 57 232']), false, '数字だけの表');
  assert.equal(isReadableText(['', '']), false);
  assert.equal(isReadableText([' !"#$%&\'()*+,-./ ']), false);
  assert.equal(isReadableText(['The supplementary budget adds spending to the general account.']), true);
});

test('ポイント：unpdf でページごとの文字を取り出せる', async () => {
  const r = await extractPdfText(tinyPdf(['Supplementary budget overview for the general account', 'Second page about local grants']));
  assert.equal(r.totalPages, 2);
  assert.match(r.pages[0], /Supplementary budget overview/);
  assert.match(r.pages[1], /local grants/);
});

test('ポイント：引用（citations）から、資料の番号・ページ・元の文を取る。ページにない引用のポイントは捨てる', async () => {
  const blocks = pageBlocks(READABLE.pages);
  const at = (needle: string) => blocks.findIndex(b => b.text.includes(needle));
  const { client, sent } = fakeClient(() => ({
    stop_reason: 'end_turn', usage,
    content: [
      text('1. '),
      text('一般会計に3兆円あまりを追加します。', [block(blocks[at('3兆1,135億円')].text, at('3兆1,135億円'))]),
      text('\n\n2. '),
      text('財源はすべて国の借金です。', [block('財源は全額を建設国債でまかないます。', at('特例公債'))]),
      text('\n\n3. '),
      text('補正後の総額は125兆円あまりです。', [block(blocks[at('125兆')].text, at('125兆'))]),
      text('\n\n以上です。')
    ]
  }));
  const logs: string[] = [];
  const usages: number[] = [];
  const r = await writePoints([item({ id: 'mof:a' })], { client, pages: pdfSite().pages, extract: async () => READABLE, onUsage: u => usages.push(u.input) }, { limit: 5, now: NOW, log: m => logs.push(m) });
  const it = r.items[0];
  assert.deepEqual(it.points, [
    { text: '一般会計に3兆円あまりを追加します。', doc: 1, page: 1, quote: '一般会計に3兆1,135億円を追加します。' },
    { text: '補正後の総額は125兆円あまりです。', doc: 1, page: 2, quote: '補正後の一般会計の総額は125兆4,228億円となります。' }
  ]);
  assert.equal(it.pointsChecked, NOW.toISOString());
  assert.match(logs.join('\n'), /引用を確かめられなかったポイントを1件捨てました/);
  assert.deepEqual([r.tried, r.made, usages], [1, 1, [100]]);
  // 送った文書：文ごとの区切り、引用あり
  const doc = (sent[0].messages[0].content as { type: string; source?: { type: string; content?: { text: string }[] }; citations?: { enabled: boolean } }[])[0];
  assert.deepEqual([doc.type, doc.source?.type, doc.citations?.enabled, doc.source?.content?.length], ['document', 'content', true, blocks.length]);
  assert.equal(sent[0].output_config?.format, undefined, '引用は構造化出力といっしょに使えない');
});

test('ポイント：文字が読めないPDFは、100ページまでならPDFそのものを渡し、ページの引用を使う', async () => {
  const { client, sent } = fakeClient(() => ({ stop_reason: 'end_turn', usage, content: [text('総額は3兆1,135億円です。', [pageCite('3兆1,135億円', 2)])] }));
  const r = await writePoints([item({ id: 'mof:a' })], { client, pages: pdfSite().pages, extract: async () => ({ totalPages: 3, pages: ['', '', ''] }) }, { limit: 5, now: NOW, log: () => {} });
  assert.deepEqual(r.items[0].points, [{ text: '総額は3兆1,135億円です。', doc: 1, page: 2, quote: '3兆1,135億円' }]);
  const doc = (sent[0].messages[0].content as { source?: { type: string; media_type?: string } }[])[0];
  assert.deepEqual([doc.source?.type, doc.source?.media_type], ['base64', 'application/pdf']);

  const big = fakeClient(() => { throw new Error('呼ばれないはず'); });
  const skipped = await writePoints([item({ id: 'mof:b' })], { client: big.client, pages: pdfSite().pages, extract: async () => ({ totalPages: 150, pages: [] }) }, { limit: 5, now: NOW, log: () => {} });
  assert.deepEqual([skipped.items[0].pointsChecked, skipped.items[0].points, big.sent.length], [NOW.toISOString(), undefined, 0], '読めず100ページを超えるものは、試した印だけ');
});

test('ポイント：断られた・長さの上限で止まった・一時的な失敗・受け付けられない要求', async () => {
  const run = async (reply: Reply | Error, it = item({ id: 'mof:a' })) => (await writePoints([it], { client: fakeClient(() => reply).client, pages: pdfSite().pages, extract: async () => READABLE }, { limit: 5, now: NOW, log: () => {} })).items[0];
  const refused = await run({ stop_reason: 'refusal', usage, content: [] });
  assert.deepEqual([refused.pointsChecked, refused.points], [NOW.toISOString(), undefined]);
  const blocks = pageBlocks(READABLE.pages);
  const cut = await run({ stop_reason: 'max_tokens', usage, content: [text('一般会計に追加します。', [block(blocks[1].text, 1)]), text('補正後の総額は', [block(blocks[3].text, 3)])] });
  assert.deepEqual(cut.points?.map(p => p.text), ['一般会計に追加します。'], '途中で切れた最後の文は使わない');
  const original = item({ id: 'mof:a' });
  assert.equal(await run(new Error('通信が切れました'), original), original, '一時的な失敗は、そのまま残して次の実行でやり直す');
  const bad = await run(new Anthropic.BadRequestError(400, {}, '文書が大きすぎます', new Headers()));
  assert.equal(bad.pointsChecked, NOW.toISOString(), '受け付けられない要求は、やり直しても同じなので印を付ける');
});

test('ポイント：対象は、資料があり重要度60以上で、まだ試していないもの。PDFがなければ印だけ、取れなければそのまま', async () => {
  const items = [
    item({ id: 'mof:hi', importance: 90 }),
    item({ id: 'mof:low', importance: 59 }),
    item({ id: 'mof:done', importance: 95, pointsChecked: '2026-11-01T00:00:00.000Z' }),
    item({ id: 'mof:nodocs', importance: 99, docs: undefined }),
    item({ id: 'mof:sheet', importance: 80, docs: [{ title: '表', url: 'https://www.mof.go.jp/t.xlsx', kind: 'sheet' }] }),
    item({ id: 'mof:abroad', importance: 70, docs: [{ title: '外', url: 'https://example.com/a.pdf', kind: 'pdf' }] })
  ];
  assert.deepEqual(pointsTargets(items, 10).map(i => i.id), ['mof:hi', 'mof:sheet', 'mof:abroad']);
  assert.deepEqual(pointsTargets(items, 1).map(i => i.id), ['mof:hi']);
  const { client, sent } = fakeClient(() => ({ stop_reason: 'end_turn', usage, content: [] }));
  const site = pdfSite(404);
  const r = await writePoints(items, { client, pages: site.pages, extract: async () => READABLE }, { limit: 10, now: NOW, log: () => {} });
  const by = new Map(r.items.map(i => [i.id, i] as const));
  assert.equal(by.get('mof:sheet')!.pointsChecked, NOW.toISOString(), 'PDFがなければ印だけ');
  assert.equal(by.get('mof:abroad')!.pointsChecked, NOW.toISOString(), '国の機関のサイトにないPDFは読まない');
  assert.equal(by.get('mof:hi')!.pointsChecked, NOW.toISOString(), '見つからない（404）PDFは、やり直しても同じ');
  assert.deepEqual([sent.length, site.calls], [0, [PDF_URL]]);
  const down = pdfSite(503);
  const again = await writePoints([items[0]], { client, pages: down.pages, extract: async () => READABLE }, { limit: 10, now: NOW, log: () => {} });
  assert.equal(again.items[0], items[0], 'サーバーの一時的な失敗は、そのまま残す');
});

test('ポイント：人が書いた動き（の写し）は、資料があって重要度が高くても対象にしない（写しにだけポイントを付けると、reclassify --check を通らない）', async () => {
  const hand = item({ id: 'curated:hosei2', sourceId: 'curated', enriched: 'curated', importance: 95 });
  const listed = item({ id: 'mof:hi', importance: 90 });
  assert.deepEqual(pointsTargets([hand, listed], 10).map(i => i.id), ['mof:hi']);
  const { client, sent } = fakeClient(() => { throw new Error('呼ばれないはず'); });
  const site = pdfSite();
  const r = await writePoints([hand], { client, pages: site.pages, extract: async () => READABLE }, { limit: 10, now: NOW, log: () => {} });
  assert.equal(r.items[0], hand, '人が書いた動きは、そのまま');
  assert.deepEqual([r.tried, r.changed, sent.length, site.calls], [0, [], 0, []]);
});
