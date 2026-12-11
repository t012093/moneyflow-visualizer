import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { attachDocs, attachTargets, cleanDocTitle, docKind, extractDocLinks } from '../src/derive/attachments.ts';
import { PageCache } from '../src/derive/pages.ts';
import { enrichItems, type Enricher } from '../src/enrich.ts';
import { PoliteClient } from '../src/http.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const fixture = (name: string) => readFileSync(new URL(`./fixtures/derive/${name}`, import.meta.url), 'utf8');

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'budget', theme: 'whole', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id.replace(':', '-')}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 60, enriched: 'rules', ...over
  };
}

/** にせの通信相手。robots.txt は許可、それ以外は handler に聞く。取りに来たURLを数える */
function site(handler: (url: string) => Response | undefined) {
  const calls: string[] = [];
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 1000, state: {}, sleep: async () => {},
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      return handler(url) ?? new Response('not found', { status: 404 });
    }) as typeof fetch
  });
  return { http, calls };
}

test('資料：財務省の実際のページから、本文の資料のリンクを、題を整えて取り出す', () => {
  const docs = extractDocLinks(fixture('mof-hosei.html'), 'https://www.mof.go.jp/policy/budget/budger_workflow/budget/fy2026/20260603.html');
  assert.deepEqual(docs.map(d => d.title), [
    '令和８年度一般会計補正予算（第１号）フレーム',
    '令和８年度一般会計補正予算（第１号）等について',
    '令和８年度補正予算（第１号）の概要',
    '令和８年度補正後予算フレーム'
  ]);
  assert.deepEqual(docs.map(d => d.kind), ['pdf', 'pdf', 'pdf', 'pdf']);
  assert.equal(docs[1].url, 'https://www.mof.go.jp/policy/budget/budger_workflow/budget/fy2026/hosei260603b.pdf');
});

test('資料：ナビゲーション・フッター・決まり文句のリンクは外し、同じURLは1つに、https だけ、先頭から12件まで', () => {
  const files = Array.from({ length: 15 }, (_, i) => `<li><a href="/doc/f${i}.xlsx">表${i}（Excel：12KB）</a></li>`).join('');
  const html = `<html><body>
    <header><a href="/head.pdf">ヘッダーの資料</a></header>
    <nav><a href="/menu.pdf">メニューの資料</a></nav>
    <main>
      <p><a href="./a.pdf"><img src="/icon_pdf.gif" alt="PDF">概要 (PDF/1.2MB)</a></p>
      <p><a href="./a.pdf#page=2">概要（同じ資料）</a></p>
      <p><a href="http://www.example.go.jp/b.pdf">http の資料</a></p>
      <p><a href="./c.docx"> 様式第1号　（ワード：30KB） </a></p>
      <p><a href="./d.csv">PDF</a></p>
      <p><a href="https://get.adobe.com/jp/reader/">Adobe Acrobat Reader のダウンロード</a></p>
      <p><a href="./reader.pdf">Adobe Reader をお持ちでない方は</a></p>
      <p><a href="./page.html">ふつうのページ</a></p>
      <ul>${files}</ul>
    </main>
    <aside><a href="/side.zip">サイドの資料</a></aside>
    <footer><a href="/foot.pdf">フッターの資料</a></footer>
  </body></html>`;
  const docs = extractDocLinks(html, 'https://www.example.go.jp/press/1.html');
  assert.equal(docs.length, 12);
  assert.deepEqual(docs.slice(0, 4).map(d => [d.title, d.kind, d.url]), [
    ['概要', 'pdf', 'https://www.example.go.jp/press/a.pdf'],
    ['様式第1号', 'doc', 'https://www.example.go.jp/press/c.docx'],
    ['d.csv', 'csv', 'https://www.example.go.jp/press/d.csv'],
    ['表0', 'sheet', 'https://www.example.go.jp/doc/f0.xlsx']
  ]);
  assert.ok(!docs.some(d => /head|menu|side|foot|reader|b\.pdf/.test(d.url)));
});

test('資料：題の整え方と、拡張子からの種類', () => {
  assert.equal(cleanDocTitle('資料1　概要（PDF：123KB）', 'https://x.go.jp/a.pdf'), '資料1 概要');
  assert.equal(cleanDocTitle('別紙［PDF形式：300KB］', 'https://x.go.jp/a.pdf'), '別紙');
  assert.equal(cleanDocTitle('参考資料 PDF 1.5MB', 'https://x.go.jp/a.pdf'), '参考資料');
  assert.equal(cleanDocTitle('【エクセル】集計表', 'https://x.go.jp/a.xlsx'), '集計表');
  assert.equal(cleanDocTitle('（別添）令和8年度の計画（PDF:64KB）', 'https://x.go.jp/a.pdf'), '（別添）令和8年度の計画');
  assert.equal(cleanDocTitle('こちら', 'https://x.go.jp/files/%E8%B3%87%E6%96%99.pdf'), '資料.pdf');
  assert.deepEqual(['a.PDF', 'a.xlsm', 'a.pptx', 'a.zip', 'a.html', 'a.pdf.html'].map(n => docKind(`https://x.go.jp/${n}`)), ['pdf', 'sheet', 'slide', 'zip', null, null]);
});

test('資料：対象は、定型でない・重要度45以上・フィードか新着ページの項目・まだ確かめていないもの。重要度の高い順に上限まで', () => {
  const items = [
    item({ id: 'mof:a', importance: 50 }),
    item({ id: 'mof:b', importance: 80 }),
    item({ id: 'mof:low', importance: 44 }),
    item({ id: 'mof:noise', importance: 90, noise: true }),
    item({ id: 'mof:done', importance: 90, docsChecked: '2026-11-20T00:00:00.000Z' }),
    item({ id: 'gian:kaku-222-1', importance: 90, sourceId: 'shugiin' }),
    item({ id: 'curated:x', importance: 99, sourceId: 'curated' }),
    item({ id: 'env:c', importance: 70, sourceId: 'env' })
  ];
  const sources = new Set(['mof', 'env']);
  assert.deepEqual(attachTargets(items, { limit: 10, sources }).map(i => i.id), ['mof:b', 'env:c', 'mof:a']);
  assert.deepEqual(attachTargets(items, { limit: 2, sources }).map(i => i.id), ['mof:b', 'env:c']);
  assert.deepEqual(attachTargets(items, { limit: 0, sources }), []);
});

test('資料：ページを読んで docs と docsChecked を入れる。取れなかった項目はそのまま。リンクがPDFならそれを資料に', async () => {
  const { http, calls } = site(url => {
    if (url.endsWith('/mof-ok.html')) return new Response('<main><a href="/x/1.pdf">概要（PDF:1KB）</a></main>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
    if (url.endsWith('/mof-none.html')) return new Response('<main><p>資料はありません</p></main>', { headers: { 'content-type': 'text/html' } });
    if (url.endsWith('/mof-down.html')) return new Response('error', { status: 503 });
    return undefined;
  });
  const items = [
    item({ id: 'mof:ok', importance: 80 }),
    item({ id: 'mof:none', importance: 70 }),
    item({ id: 'mof:down', importance: 65 }),
    item({ id: 'mof:pdf', importance: 60, title: '発表の題', links: [{ name: '財務省', url: 'https://www.mof.go.jp/x/notice.pdf' }] }),
    item({ id: 'mof:abroad', importance: 55, links: [{ name: 'よそ', url: 'https://example.com/a.html' }] })
  ];
  const logs: string[] = [];
  const r = await attachDocs(items, new PageCache(http), { limit: 10, sources: new Set(['mof']), now: NOW, log: m => logs.push(m) });
  const by = new Map(r.items.map(i => [i.id, i] as const));
  assert.deepEqual(by.get('mof:ok')!.docs, [{ title: '概要', url: 'https://www.mof.go.jp/x/1.pdf', kind: 'pdf' }]);
  assert.equal(by.get('mof:ok')!.docsChecked, NOW.toISOString());
  assert.equal(by.get('mof:none')!.docs, undefined, '資料がなければ docs は入れない');
  assert.equal(by.get('mof:none')!.docsChecked, NOW.toISOString(), '資料がなくても確かめた印は入れる');
  assert.equal(by.get('mof:down'), items[2], '取れなかった項目は、そのまま（次の実行でやり直す）');
  assert.deepEqual(by.get('mof:pdf')!.docs, [{ title: '発表の題', url: 'https://www.mof.go.jp/x/notice.pdf', kind: 'pdf' }]);
  assert.ok(by.get('mof:abroad')!.docsChecked && !by.get('mof:abroad')!.docs, '国の機関でないサイトは読まない');
  assert.ok(!calls.some(u => u.includes('example.com') || u.endsWith('notice.pdf')));
  assert.deepEqual([r.pages, r.withDocs, r.failed, r.changed.length], [2, 2, 1, 4]);
  assert.match(logs.join('\n'), /mof:down/);
});

test('資料とAIによる整形は、同じ発表ページを1回だけ取りに行く', async () => {
  const { http, calls } = site(() => new Response('<main><h1>発表</h1><a href="/a.pdf">資料</a></main>', { headers: { 'content-type': 'text/html' } }));
  const pages = new PageCache(http);
  const items = [item({ id: 'mof:a', importance: 80 })];
  const attached = await attachDocs(items, pages, { limit: 5, sources: new Set(['mof']), now: NOW, log: () => {} });
  const seen: string[] = [];
  const enricher: Enricher = { async enrich(_it, text) { seen.push(text); return null; } };
  await enrichItems(attached.items, enricher, pages, { limit: 5, minImportance: 50, now: NOW, log: () => {} });
  assert.deepEqual(calls, ['https://www.mof.go.jp/mof-a.html']);
  assert.equal(seen[0], '発表\n資料');
});
