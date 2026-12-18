import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { MEMBER_STAGES, STAGES, stageOf } from '../src/classify.ts';
import { rememberBills } from '../src/derive/run.ts';
import { PoliteClient } from '../src/http.ts';
import { billEventsFromSummary, billEventsOn, billProgress, billStageAgain, billSteps, billStepsAgain, billSummaryAgain, billToItem, parseKeika, shugiinSource, type BillRow } from '../src/sources/shugiin.ts';
import type { BillState, CollectorState, Ctx } from '../src/sources/types.ts';
import { mergeUpdates } from '../src/store.ts';

const NOW = new Date('2026-11-24T16:00:00Z');
const bytes = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const sjis = (name: string) => new TextDecoder('shift_jis').decode(bytes(name));
const row = (over: Partial<BillRow>): BillRow => ({ kind: '閣法', kaiji: '222', no: '1', title: '', status: '', keikaUrl: 'https://www.shugiin.go.jp/k.htm', honbunUrl: 'https://www.shugiin.go.jp/h.htm', ...over });

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 30, enriched: 'rules', ...over
  };
}
/** 収集システムが作った議案の項目 */
const bill = (over: Partial<UpdateItem> & { id: string }) => item({ sourceId: 'shugiin', type: 'law', ministry: '衆議院議員提出の法案', ...over });

test('議案の出来事：公布された法律。提出・付託・各院の議決・成立・公布を、段階の線の上に置く', () => {
  const keika = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const { item: it, events } = billProgress(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW);
  assert.equal(it.stage?.label, '公布');
  assert.deepEqual(events, [
    { date: '2026-10-09', at: 2, text: '提出' },
    { date: '2026-10-27', at: 2, text: '衆議院の厚生労働委員会に付託' },
    { date: '2026-11-06', at: 2, text: '衆議院で可決' },
    { date: '2026-11-09', at: 2, text: '参議院の厚生労働委員会に付託' },
    { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' },
    { date: '2026-11-20', at: 4, text: '公布（法律第88号）' }
  ]);
  assert.equal(it.summary, billToItem(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW).summary);
});

test('議案の出来事：税の法案は、税の段階の並び（国会審議は4番目）に置く', () => {
  const keika = parseKeika(sjis('shugiin-keika-pending.html'));
  const { item: it, events } = billProgress(row({ title: keika['議案件名'], status: '参議院で審議中' }), keika, NOW);
  assert.equal(it.type, 'tax');
  assert.deepEqual(events.map(e => [e.date, e.at, e.text]), [
    ['2026-10-09', 3, '提出'],
    ['2026-10-20', 3, '衆議院の財務金融委員会に付託'],
    ['2026-11-06', 3, '衆議院で可決'],
    ['2026-11-11', 3, '参議院の消費税・支援金法案に関する特別委員会に付託']
  ]);
});

test('議案の段階：議員が提出した法案（衆法・参法）は閣議を通らないので、提出（国会審議）から始まる並び。内閣が提出した法案（閣法）は種類ごとの並び', () => {
  const promulgated = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const pending = parseKeika(sjis('shugiin-keika-pending.html'));
  for (const kind of ['衆法', '参法']) {
    const law = billProgress(row({ kind, no: '9', title: promulgated['議案件名'], status: '成立' }), promulgated, NOW);
    assert.deepEqual([law.item.stage?.steps, law.item.stage?.index, law.item.stage?.label], [MEMBER_STAGES.law, 2, '公布'], `${kind}：公布した法律`);
    assert.ok(!law.item.stage?.steps.includes('閣議決定'));
    assert.deepEqual(law.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '衆議院の厚生労働委員会に付託'], [0, '衆議院で可決'], [0, '参議院の厚生労働委員会に付託'], [1, '参議院で可決し、成立'], [2, '公布（法律第88号）']]);
    const tax = billProgress(row({ kind, title: pending['議案件名'], status: '参議院で審議中' }), pending, NOW);
    assert.deepEqual([tax.item.type, tax.item.stage?.steps, tax.item.stage?.index], ['tax', MEMBER_STAGES.tax, 0], `${kind}：審議中の税の法案`);
    assert.ok(tax.events.every(e => e.at === 0));
    const passed = billProgress(row({ kind, no: '9', title: promulgated['議案件名'], status: '成立' }), pending, NOW);
    assert.deepEqual([passed.item.stage?.steps[passed.item.stage.index], passed.item.stage?.index], ['成立', 1], `${kind}：公布の日がまだない成立した法案`);
    const rejected = billProgress(row({ kind, title: '〇〇法の一部を改正する法律案', status: '本院議了' }), { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年11月 6日／否決' }, NOW);
    assert.deepEqual([rejected.item.stage?.steps[rejected.item.stage.index], rejected.item.stage?.label], ['国会審議', '本院議了'], `${kind}：否決された法案`);
  }
  // 閣法は、いままでどおり（閣議決定のある並び）
  const cabinet = billProgress(row({ no: '9', title: promulgated['議案件名'], status: '成立' }), promulgated, NOW);
  assert.deepEqual([cabinet.item.stage?.steps, cabinet.item.stage?.index], [STAGES.law, 4]);
  const cabinetTax = billProgress(row({ title: pending['議案件名'], status: '参議院で審議中' }), pending, NOW);
  assert.deepEqual([cabinetTax.item.stage?.steps, cabinetTax.item.stage?.index], [STAGES.tax, 3]);
  assert.deepEqual([billSteps('shu', 'law'), billSteps('san', 'tax'), billSteps('kaku', 'law'), billSteps('etc', 'tax')], [MEMBER_STAGES.law, MEMBER_STAGES.tax, STAGES.law, STAGES.tax]);
});

test('議案の段階：前の並び（閣議決定のある並び）のまま保存した議員の法案は、段階の名前と出来事の文から、いまの並びに置き直す。閣法はそのまま', () => {
  const old = bill({ id: 'gian:shu-222-2', stage: stageOf('law', 4, '公布'), summary: '衆議院議員提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布されました（法律第81号）。' });
  assert.deepEqual(billStageAgain(old), { steps: MEMBER_STAGES.law, index: 2, label: '公布' });
  // 要約の文から読み戻す出来事は、項目の並びの上に置き、案件を組み立てるときに、いまの並びへ置き直す
  const told = billEventsFromSummary(old);
  assert.deepEqual(told.map(e => [e.at, e.text]), [[2, '提出'], [2, '衆議院で可決'], [3, '参議院で可決し、成立'], [4, '公布（法律第81号）']]);
  assert.deepEqual(billEventsOn(told, MEMBER_STAGES.law).map(e => [e.at, e.text]), [[0, '提出'], [0, '衆議院で可決'], [1, '参議院で可決し、成立'], [2, '公布（法律第81号）']]);
  assert.deepEqual(billEventsFromSummary({ ...old, stage: billStageAgain(old) }).map(e => e.at), [0, 0, 1, 2], 'いまの並びの項目なら、その並びの上に');
  const stopped = bill({ id: 'gian:shu-222-1', type: 'tax', stage: stageOf('tax', 3, '本院議了') });
  assert.deepEqual(billStageAgain(stopped), { steps: MEMBER_STAGES.tax, index: 0, label: '本院議了' });
  assert.equal(billStepsAgain('gian:shu-222-1', 'tax', MEMBER_STAGES.tax, 0), null, 'いまの並びなら変えない');
  const cabinet = bill({ id: 'gian:kaku-222-14', stage: stageOf('law', 4, '公布') });
  assert.equal(billStageAgain(cabinet), cabinet.stage, '閣法は変えない');
  assert.deepEqual(billEventsOn([{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' }, { date: '2026-11-20', at: 4, text: '公布（法律第81号）' }], MEMBER_STAGES.law).map(e => e.at), [0, 1, 2]);
  assert.deepEqual(billEventsOn([{ date: '2026-11-13', at: 3, text: '参議院で可決し、成立' }], MEMBER_STAGES.tax).map(e => e.at), [1]);
});

test('議案の出来事：記録する前に集めた法案は、収集システムが書いた要約の文から読み戻す', () => {
  const keika = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const it = billToItem(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW);
  assert.deepEqual(billEventsFromSummary(it), [
    { date: '2026-10-09', at: 2, text: '提出' },
    { date: '2026-11-06', at: 2, text: '衆議院で可決' },
    { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' },
    { date: '2026-11-20', at: 4, text: '公布（法律第88号）' }
  ]);
  // 年は、項目の日付（いちばん新しい出来事）からさかのぼって決める
  const acrossYear = item({ id: 'gian:kaku-223-1', sourceId: 'shugiin', type: 'law', date: '2027-01-20', stage: stageOf('law', 2, '参議院で審議中'), summary: '内閣提出の法案。12月10日に提出、1月20日に衆議院で可決。いまは参議院で審議中。' });
  assert.deepEqual(billEventsFromSummary(acrossYear), [{ date: '2026-12-10', at: 2, text: '提出' }, { date: '2027-01-20', at: 2, text: '衆議院で可決' }]);
  const carried = item({ id: 'gian:shu-221-1', sourceId: 'shugiin', type: 'law', date: '2026-10-05', stage: stageOf('law', 2, '衆議院で審議中'), summary: '衆議院議員提出の法案。10月5日に政治改革に関する特別委員会に付託。いまは衆議院で審議中。' });
  assert.deepEqual(billEventsFromSummary(carried), [{ date: '2026-10-05', at: 2, text: '政治改革に関する特別委員会に付託' }]);
  // です・ますの書き方（いまの billSummary）からも、同じ出来事を読み戻す
  assert.deepEqual(billEventsFromSummary({ ...acrossYear, summary: '内閣提出の法案です。12月10日に提出、1月20日に衆議院で可決されました。いまは参議院で審議中です。' }), billEventsFromSummary(acrossYear));
  assert.deepEqual(billEventsFromSummary({ ...carried, summary: '衆議院議員提出の法案です。10月5日に政治改革に関する特別委員会に付託されました。いまは衆議院で審議中です。' }), billEventsFromSummary(carried));
  // 結果の欄のことばが「可決」などでない法案の形（「…となりました。」「いまの状況は「…」です。」）と、です・ますにそろえた最初の書き方からも、同じ出来事を読み戻す
  const closed = item({ id: 'gian:kaku-222-5', sourceId: 'shugiin', type: 'law', date: '2026-11-06', stage: stageOf('law', 2, '衆議院で閉会中審査'), summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。' });
  assert.deepEqual(billEventsFromSummary(closed), [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で閉会中審査' }]);
  assert.deepEqual(billEventsFromSummary({ ...closed, summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査されました。いまは衆議院で閉会中審査です。' }), billEventsFromSummary(closed));
  assert.deepEqual(billEventsFromSummary({ ...closed, summary: '内閣提出の法案。10月9日に提出、11月6日に衆議院で閉会中審査。いまは衆議院で閉会中審査。' }), billEventsFromSummary(closed));
  // 撤回した法案
  const withdrawn = item({ id: 'gian:shu-221-28', sourceId: 'shugiin', type: 'law', date: '2026-10-20', stage: stageOf('law', 2, '撤回'), summary: '衆議院議員提出の法案です。10月9日に提出、10月20日に衆議院で撤回となりました。いまの状況は「撤回」です。' });
  assert.deepEqual(billEventsFromSummary(withdrawn), [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-10-20', at: 2, text: '衆議院で撤回' }]);
  // 経過のページから作った出来事と、その文から読み戻した出来事は同じ
  for (const [note, status] of [['閉会中審査', '衆議院で閉会中審査'], ['否決', '本院議了'], ['撤回', '撤回']]) {
    const keika = { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': `令和 8年11月 6日／${note}` };
    const p = billProgress(row({ title: '〇〇法の一部を改正する法律案', status }), keika, NOW);
    assert.deepEqual(billEventsFromSummary(p.item), p.events, `${note}／${status}`);
  }
  // AIが書き直した要約は読まない
  assert.deepEqual(billEventsFromSummary({ ...acrossYear, enriched: 'ai' }), []);
});

test('議案の説明：前の書き方（です・ますでない）は、出来事といまの状態を変えずに、です・ますの書き方にする。ほかの形の説明はそのまま', () => {
  const keika = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const it = billToItem(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW);
  assert.equal(it.summary, '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布されました（法律第88号）。');
  assert.equal(billSummaryAgain('内閣提出の法案。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布（法律第88号）。'), it.summary);
  assert.equal(billSummaryAgain(it.summary), it.summary, '2回かけても変わらない');
  assert.equal(billSummaryAgain('内閣提出の法案。12月10日に提出、1月20日に衆議院で可決。いまは参議院で審議中。'), '内閣提出の法案です。12月10日に提出、1月20日に衆議院で可決されました。いまは参議院で審議中です。');
  assert.equal(billSummaryAgain('衆議院議員提出の法案。いまは衆議院で審議中。'), '衆議院議員提出の法案です。いまは衆議院で審議中です。');
  // 結果の欄のことばや、いまの状態が「可決」「審議中」でない法案：収集システムが書いた3つの書き方（です・ますでない形、どのことばにも
  // 「されました」「いまは…です。」を付けた、です・ますにそろえた最初の形、いまの形）を、どれもいまの形にする
  const CLOSED = '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。';
  for (const s of ['内閣提出の法案。10月9日に提出、11月6日に衆議院で閉会中審査。いまは衆議院で閉会中審査。', '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査されました。いまは衆議院で閉会中審査です。', CLOSED]) assert.equal(billSummaryAgain(s), CLOSED, s);
  // 撤回した法案（data/state/gian.json の3件の状態）
  const WITHDRAWN = '衆議院議員提出の法案です。10月9日に提出されました。いまの状況は「撤回」です。';
  for (const s of ['衆議院議員提出の法案。10月9日に提出。いまは撤回。', '衆議院議員提出の法案です。10月9日に提出されました。いまは撤回です。', WITHDRAWN]) assert.equal(billSummaryAgain(s), WITHDRAWN, s);
  const rejected = '内閣提出の法案です。10月9日に提出、11月6日に衆議院で否決されました。いまの状況は「本院議了」です。';
  assert.equal(billSummaryAgain('内閣提出の法案です。10月9日に提出、11月6日に衆議院で否決されました。いまは本院議了です。'), rejected);
  // 一覧の状態の欄が空だった法案（「いまは。」「いまはです。」）は、状態の文のない形にする
  for (const s of ['内閣提出の法案。10月9日に提出。いまは。', '内閣提出の法案です。10月9日に提出されました。いまはです。']) assert.equal(billSummaryAgain(s), '内閣提出の法案です。10月9日に提出されました。', s);
  // 経過のページから作った文は、そのまま
  for (const [note, status] of [['閉会中審査', '衆議院で閉会中審査'], ['審議未了', '未了'], ['撤回', '撤回']]) {
    const s = billToItem(row({ title: '〇〇法の一部を改正する法律案', status }), { 衆議院議案受理年月日: '令和 8年10月 9日', '衆議院審議終了年月日／衆議院審議結果': `令和 8年11月 6日／${note}` }, NOW).summary;
    assert.equal(billSummaryAgain(s), s, s);
  }
  // 人やAIが書いた文は、形が合わないので変えない
  for (const other of ['所得税法の改正案が成立した。', '消費税の軽減税率を見直す法案です。国会で審議されています。', '']) assert.equal(billSummaryAgain(other), other);
});

test('議案：人が書いた動きが指す法案は、経過を記録していなければ、一覧が変わっていなくても1回だけ読む', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const VAT = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const sjisHtml = { 'content-type': 'text/html; charset=Shift_JIS' };
  const calls: string[] = [];
  const state: CollectorState = { http: {}, seen: {}, gian: {} };
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 5000, state: state.http, sleep: async () => {},
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url === LIST) return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjisHtml, etag: '"v1"' } });
      return new Response(bytes('shugiin-keika-pending.html'), { headers: sjisHtml });
    }) as typeof fetch
  });
  const ctx: Ctx = { http, now: NOW, state, log: () => {} };
  await shugiinSource().run(ctx);
  assert.ok(state.gian['gian:kaku-222-1'].events?.length, '経過を読んだ法案は、出来事を記録する');
  assert.equal(state.gian['gian:kaku-222-1'].url, VAT);

  // 出来事を記録する前の形の記録（審議状況だけ）に戻し、人が書いた動きがこの法案を指しているとする
  state.gian['gian:kaku-222-1'] = { status: state.gian['gian:kaku-222-1'].status };
  calls.length = 0;
  const wanted = await shugiinSource().run({ ...ctx, wantBills: new Set([VAT, 'https://www.shugiin.go.jp/gone.htm']) });
  assert.deepEqual(calls, [LIST, VAT], '一覧は条件なしで受け取り、その法案の経過だけを読む');
  assert.deepEqual(wanted.items.map(i => i.id), ['gian:kaku-222-1']);
  assert.ok(state.gian['gian:kaku-222-1'].events?.length);
  assert.ok(state.seen['gian-want:https://www.shugiin.go.jp/gone.htm'], '一覧にない法案は、探しつづけない');

  // 記録できたら、ふだんどおり（一覧が変わっていなければ何もしない）
  calls.length = 0;
  assert.deepEqual(await shugiinSource().run({ ...ctx, wantBills: new Set([VAT, 'https://www.shugiin.go.jp/gone.htm']) }), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
});

test('重ね合わせ：資料とポイントは、段階や題が変わっても前の項目から引き継ぐ', () => {
  const derived = { docs: [{ title: '概要', url: 'https://www.mof.go.jp/a.pdf', kind: 'pdf' as const }], docsChecked: '2026-11-20T00:00:00.000Z', points: [{ text: '点', doc: 0, page: 1, quote: '元の文' }], pointsChecked: '2026-11-21T00:00:00.000Z' };
  const old = item({ id: 'mof:a', importance: 60, ...derived });
  const same = mergeUpdates([old], [], [item({ id: 'mof:a', importance: 60 })], NOW).items[0];
  assert.deepEqual([same.docs, same.docsChecked, same.points, same.pointsChecked], [derived.docs, derived.docsChecked, derived.points, derived.pointsChecked]);
  const moved = mergeUpdates([old], [], [item({ id: 'mof:a', importance: 60, title: '新しい題' })], NOW);
  assert.deepEqual([moved.items[0].title, moved.items[0].docs, moved.items[0].pointsChecked], ['新しい題', derived.docs, derived.pointsChecked]);
  assert.deepEqual(moved.touched[0].docs, derived.docs, '保管用ファイルに書く項目にも引き継ぐ');
});

test('重ね合わせ：人が書いた法案の動きは、文はそのままに、段階だけを実際の経過に合わせる', () => {
  const KEIKA = 'https://www.shugiin.go.jp/keika/1DE342E.htm';
  const hand = item({ id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, title: '人が書いた題', summary: '人が書いた要約', stage: stageOf('tax', 3, '国会審議'), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const other = item({ id: 'curated:other', sourceId: 'curated', enriched: 'curated', importance: 70, stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }, { name: '関連の法案', url: 'https://www.shugiin.go.jp/keika/2.htm' }] });
  const bill = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', title: '消費税法案', date: '2026-12-05', stage: stageOf('tax', 4, '成立'), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const bill2 = item({ id: 'gian:kaku-222-2', sourceId: 'shugiin', type: 'law', stage: stageOf('law', 3, '成立'), links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/keika/2.htm' }] });
  const r = mergeUpdates([], [hand, other], [bill, bill2], NOW);
  assert.deepEqual(r.items.map(i => i.id).sort(), ['curated:other', 'curated:vat'], '法案そのものは一覧に出さない');
  const vat = r.items.find(i => i.id === 'curated:vat')!;
  assert.deepEqual([vat.title, vat.summary, vat.stage?.label, vat.stage?.index], ['人が書いた題', '人が書いた要約', '成立', 4]);
  assert.equal(r.items.find(i => i.id === 'curated:other')!.stage?.label, '政府案', '2つ目以降のリンクが法案なだけなら、段階は変えない');
  assert.deepEqual(r.shadowed.map(s => [s.bill.id, s.curatedId]).sort(), [['gian:kaku-222-1', 'curated:vat'], ['gian:kaku-222-2', 'curated:other']]);

  // 次の実行：法案の経過が変わらず、収集分に来なくても、記録しておいた法案の項目から段階を合わせる
  const gian: Record<string, BillState> = { 'gian:kaku-222-1': { status: '成立' }, 'gian:kaku-222-2': { status: '成立' }, 'gian:kaku-222-3': { status: '成立', item: bill2 } };
  rememberBills(gian, r.items, r.shadowed);
  assert.equal(gian['gian:kaku-222-1'].item, bill);
  const hidden = Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
  const next = mergeUpdates([...r.items, ...hidden], [hand, other], [], NOW);
  assert.equal(next.items.find(i => i.id === 'curated:vat')!.stage?.label, '成立');
});

test('議案の記録：隠れた法案の項目を残し、出来事のない記録には要約から読み戻した出来事を1回だけ入れる', () => {
  const keika = parseKeika(sjis('shugiin-keika-promulgated.html'));
  const bill = billToItem(row({ no: '9', title: keika['議案件名'], status: '成立' }), keika, NOW);
  const gian: Record<string, BillState> = { [bill.id]: { status: '成立' }, 'gian:old': { status: '成立', item: item({ id: 'gian:old', sourceId: 'shugiin' }) } };
  rememberBills(gian, [bill], []);
  assert.equal(gian['gian:old'].item, undefined, 'もう隠れていない法案の項目は消す');
  assert.equal(gian[bill.id].events?.length, 4);
  gian[bill.id].events = [{ date: '2026-11-20', at: 4, text: '記録ずみ' }];
  rememberBills(gian, [bill], []);
  assert.equal(gian[bill.id].events![0].text, '記録ずみ', '記録があれば上書きしない');
});
