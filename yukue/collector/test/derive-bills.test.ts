import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { UpdateItem } from '../../shared/types.ts';
import { MEMBER_STAGES, STAGES, stageOf } from '../src/classify.ts';
import { rememberBills } from '../src/derive/run.ts';
import { PoliteClient } from '../src/http.ts';
import { billEventsAgain, billEventsFromSummary, billEventsOn, billProgress, billStageAgain, billSteps, billStepsAgain, billSummaryAgain, billToItem, markPassed, parseKeika, passingVote, shugiinSource, UNDATED, undatedBills, unpromulgatedBills, type BillRow } from '../src/sources/shugiin.ts';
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
      // 一覧で成立した法案の経過は、両院の議決のそろったページ（成立させた議決の日を読めていない法案は、読み直しつづけるため）
      return new Response(bytes(url === VAT ? 'shugiin-keika-pending.html' : 'shugiin-keika-promulgated.html'), { headers: sjisHtml });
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

test('重ね合わせ：人が書いた法案の動きは、段階を実際の経過に合わせる。人が書いた段階が同じなら文はそのまま、前のままなら文も法案のものにする', () => {
  const KEIKA = 'https://www.shugiin.go.jp/keika/1DE342E.htm';
  const hand = item({
    id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, date: '2026-11-06', title: '人が書いた題', summary: '人が書いた要約',
    amount: '人が書いた金額', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' }, stage: stageOf('tax', 3, '国会審議'), links: [{ name: '衆議院 議案経過', url: KEIKA }]
  });
  const other = item({ id: 'curated:other', sourceId: 'curated', enriched: 'curated', importance: 70, stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }, { name: '関連の法案', url: 'https://www.shugiin.go.jp/keika/2.htm' }] });
  // 法案はまだ国会審議の段階（ことばだけがちがう）：人が書いた文のまま、段階だけを合わせる
  const moving = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', title: '消費税法案', summary: '集めた要約（審議中）', date: '2026-11-20', stage: stageOf('tax', 3, '参議院で審議中'), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const bill2 = item({ id: 'gian:kaku-222-2', sourceId: 'shugiin', type: 'law', stage: stageOf('law', 3, '成立'), links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/keika/2.htm' }] });
  const same = mergeUpdates([], [hand, other], [moving, bill2], NOW);
  assert.deepEqual(same.items.map(i => i.id).sort(), ['curated:other', 'curated:vat'], '法案そのものは一覧に出さない');
  assert.deepEqual(same.items.find(i => i.id === 'curated:vat'), { ...hand, stage: moving.stage }, '人が書いた段階と同じ段階なら、文はそのまま');
  assert.equal(same.items.find(i => i.id === 'curated:other')!.stage?.label, '政府案', '2つ目以降のリンクが法案なだけなら、段階は変えない');
  assert.deepEqual(same.shadowed.map(s => [s.bill.id, s.curatedId]).sort(), [['gian:kaku-222-1', 'curated:vat'], ['gian:kaku-222-2', 'curated:other']]);

  // 法案が成立した（人が書いた「国会審議」より先）：人が書いた題と要約は前の状態のことなので、法案の集めた題・日付・要約を出す
  const bill = { ...moving, title: '消費税法', originalTitle: '消費税法案', summary: '集めた要約（成立）', date: '2026-12-05', stage: stageOf('tax', 4, '成立') };
  const r = mergeUpdates([], [hand, other], [bill, bill2], NOW);
  const vat = r.items.find(i => i.id === 'curated:vat')!;
  assert.deepEqual([vat.id, vat.sourceId, vat.title, vat.originalTitle, vat.date, vat.summary, vat.stage?.label, vat.stage?.index, vat.enriched], ['curated:vat', 'curated', '消費税法', '消費税法案', '2026-12-05', '集めた要約（成立）', '成立', 4, 'rules']);
  assert.deepEqual([vat.links, vat.type, vat.importance, 'qa' in vat, 'amount' in vat], [hand.links, 'tax', 92, false, false], 'IDとリンク・種類・重要度は人が書いたまま。前の状態を前提にした「いつから」と金額は出さない');
  // 法案の審議が止まった（否決など）のに、人が書いた段階はそう言っていない：前のままとして扱う
  const stopped = { ...moving, summary: '集めた要約（否決）', stage: stageOf('tax', 3, '本院議了') };
  assert.equal(mergeUpdates([], [hand], [stopped], NOW).items.find(i => i.id === 'curated:vat')!.summary, '集めた要約（否決）');
  // 人が curated.json を書き直して追いついたら、人が書いた文に戻る
  const caughtUp = { ...hand, title: '成立した', stage: stageOf('tax', 4, '成立') };
  assert.equal(mergeUpdates([], [caughtUp], [bill], NOW).items.find(i => i.id === 'curated:vat')!.title, '成立した');

  // 次の実行：法案の経過が変わらず、収集分に来なくても、記録しておいた法案の項目から段階と文を合わせる
  const gian: Record<string, BillState> = { 'gian:kaku-222-1': { status: '成立' }, 'gian:kaku-222-2': { status: '成立' }, 'gian:kaku-222-3': { status: '成立', item: bill2 } };
  rememberBills(gian, r.items, r.shadowed);
  assert.equal(gian['gian:kaku-222-1'].item, bill);
  const hidden = Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
  const next = mergeUpdates([...r.items, ...hidden], [hand, other], [], NOW);
  assert.deepEqual([next.items.find(i => i.id === 'curated:vat')!.stage?.label, next.items.find(i => i.id === 'curated:vat')!.title], ['成立', '消費税法']);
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

/**
 * 衆法 第222回国会 6（豪雪地帯対策特別措置法の一部を改正する法律案）の経過のページ（2026-12-18 に読んだ写し：fixtures/shugiin-keika-member-enacted.html）。
 * 収集システムがこの法案の経過を記録したときは、一覧の審議状況が「成立」なのに、ページの参議院の審議終了と公布の欄がまだ空だった
 * （記録した出来事は、提出・衆議院で可決・参議院の委員会に付託まで）。その形を、同じ欄の名前と値で作る
 */
const ENACTED = parseKeika(sjis('shugiin-keika-member-enacted.html'));
const ENACTED_AS_RECORDED: Record<string, string> = { ...ENACTED, '参議院審査終了年月日／参議院審査結果': ' ／', '参議院審議終了年月日／参議院審議結果': ' ／', '公布年月日／法律番号': ' ／' };

test('議案の成立の日：成立の印は、成立させた議決にだけ。もう一方の院へ送られる前の議決には付けず、その日が経過のページに無ければ、説明でそう言う', () => {
  // 経過のページの欄（2026-12-18 の写し）：衆議院で可決したあと、参議院の委員会に付託し、参議院で可決、公布
  assert.deepEqual(
    [ENACTED['衆議院審議終了年月日／衆議院審議結果'], ENACTED['参議院付託年月日／参議院付託委員会'], ENACTED['参議院審議終了年月日／参議院審議結果'], ENACTED['公布年月日／法律番号']],
    ['令和 8年12月 1日 ／ 可決', '令和 8年12月 3日 ／ 災害対策及び東日本大震災復興特別', '令和 8年12月 9日 ／ 可決', '令和 8年12月16日 ／ 95']
  );
  const r = row({ kind: '衆法', no: '6', title: ENACTED['議案件名'], status: '成立' });
  // 記録したときの形：一覧は「成立」、ページには参議院の議決がまだ無い
  const recorded = billProgress(r, ENACTED_AS_RECORDED, NOW);
  assert.deepEqual(recorded.events, [
    { date: '2026-11-26', at: 0, text: '提出' },
    { date: '2026-12-01', at: 0, text: '衆議院で可決' },
    { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }
  ], '衆議院の議決は、成立させた議決ではない（そのあと参議院の委員会に付託）。どの出来事にも成立の印を付けない');
  assert.deepEqual([recorded.item.stage?.steps, recorded.item.stage?.index, recorded.item.stage?.label], [MEMBER_STAGES.law, 1, '成立'], '段階は一覧のとおり「成立」');
  assert.equal(recorded.item.summary, `衆議院議員提出の法案です。11月26日に提出、12月1日に衆議院で可決されました。${UNDATED}`);
  // 文が言うのは、この記録に無いことと、確かめられる所だけ（経過のページは、あとから参議院の議決と公布が書き足された：いまのページ）
  assert.equal(UNDATED, '成立した日は、この記録にはまだありません（衆議院の議案経過で確かめられます）。');
  assert.doesNotMatch(UNDATED, /載っていません/);
  // いまのページ：参議院の可決が成立させた議決。公布も
  const now = billProgress(r, ENACTED, NOW);
  assert.deepEqual(now.events.map(e => [e.date, e.at, e.text]), [
    ['2026-11-26', 0, '提出'],
    ['2026-12-01', 0, '衆議院で可決'],
    ['2026-12-03', 0, '参議院の災害対策及び東日本大震災復興特別委員会に付託'],
    ['2026-12-09', 1, '参議院で可決し、成立'],
    ['2026-12-16', 2, '公布（法律第95号）']
  ]);
  assert.equal(now.item.summary, '衆議院議員提出の法案です。11月26日に提出、12月1日に衆議院で可決、12月9日に参議院で可決、12月16日に公布されました（法律第95号）。');
  assert.doesNotMatch(now.item.summary, /成立した日は/);
  // 記録したときの文からも、同じ出来事を読み戻す（成立の印は付けない）
  assert.deepEqual(billEventsFromSummary(recorded.item).map(e => e.text), ['提出', '衆議院で可決']);
});

test('議案の成立の日：参議院から先に審議する法案（参法）と、衆議院の再可決も、同じ決まりで読む', () => {
  // 参法：参議院で可決し、衆議院で可決して成立
  const sanFirst = { 参議院議案受理年月日: '令和 8年11月 4日', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決', '衆議院付託年月日／衆議院付託委員会': '令和 8年11月25日／内閣', '衆議院審議終了年月日／衆議院審議結果': '令和 8年12月 4日／可決' };
  const san = billProgress(row({ kind: '参法', title: '〇〇法の一部を改正する法律案', status: '成立' }), sanFirst, NOW);
  assert.deepEqual(san.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '参議院で可決'], [0, '衆議院の内閣委員会に付託'], [1, '衆議院で可決し、成立']]);
  assert.doesNotMatch(san.item.summary, /成立した日は/);
  // 参法で、衆議院の議決がまだページに無い：衆議院で可決したことにはしない
  const sanOnly = { ...sanFirst, '衆議院審議終了年月日／衆議院審議結果': '／' };
  const waiting = billProgress(row({ kind: '参法', title: '〇〇法の一部を改正する法律案', status: '成立' }), sanOnly, NOW);
  assert.deepEqual(waiting.events.map(e => e.text), ['提出', '参議院で可決', '衆議院の内閣委員会に付託']);
  assert.ok(waiting.item.summary.endsWith(UNDATED));
  // 参議院で否決されたあとの衆議院の議決：結果が「再可決」なら、それが成立させた議決。参議院の否決までしか無ければ、成立の日は分からない
  assert.equal(passingVote(['提出', '衆議院で可決', '参議院で否決', '衆議院で再可決']), 3);
  assert.equal(passingVote(['提出', '衆議院で可決', '参議院の内閣委員会に付託', '参議院で否決']), -1);
  // 参議院で修正した議決は、成立させた議決ではない（参議院の修正のあとの衆議院の議決の欄が無い）
  assert.equal(passingVote(['提出', '衆議院で可決', '参議院で修正']), -1);
  // ふつうの閣法：参議院の可決が成立させた議決。同じ日の議決でも、衆議院のあとの参議院
  assert.equal(passingVote(['提出', '衆議院の財務金融委員会に付託', '衆議院で可決', '参議院の特別委員会に付託', '参議院で可決']), 4);
  assert.equal(passingVote(['提出', '衆議院で可決', '参議院で可決', '公布（法律第1号）']), 2);
  assert.equal(passingVote(['提出', '衆議院で可決']), -1);
  assert.equal(passingVote([]), -1);
  // 成立した法案でなければ、印を付けない。前の決まりの印は外す
  assert.deepEqual(markPassed([{ text: '衆議院で可決し、成立' }, { text: '参議院で可決' }], false).map(e => e.text), ['衆議院で可決', '参議院で可決']);
});

test('議案の成立の日：記録した出来事（state/gian.json）の、前の決まりで付けた印を外す。印を外した出来事は、同じ記録の国会審議の段階に置く', () => {
  // 衆法 第222回国会 6 の記録（2026-12-17 の保存データ）
  const stored = [
    { date: '2026-11-26', at: 2, text: '提出' },
    { date: '2026-12-01', at: 3, text: '衆議院で可決し、成立' },
    { date: '2026-12-03', at: 2, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }
  ];
  assert.deepEqual(billEventsAgain(stored, '成立'), [stored[0], { date: '2026-12-01', at: 2, text: '衆議院で可決' }, stored[2]]);
  // いまの決まりのとおりの記録は、同じ配列のまま
  const right = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' }, { date: '2026-11-20', at: 4, text: '公布（法律第88号）' }];
  assert.equal(billEventsAgain(right, '成立'), right);
  const pending = [{ date: '2026-10-09', at: 3, text: '提出' }, { date: '2026-11-06', at: 3, text: '衆議院で可決' }];
  assert.equal(billEventsAgain(pending, '参議院で審議中'), pending);
  // 説明の文：成立させた議決の日が無い成立した法案には、そのことを言う1文を付ける（2回かけても同じ）。成立していない法案と、日のある法案には付けない
  const OLD = '衆議院議員提出の法案です。11月26日に提出、12月1日に衆議院で可決されました。';
  assert.equal(billSummaryAgain(OLD, true), OLD + UNDATED);
  assert.equal(billSummaryAgain(OLD + UNDATED, true), OLD + UNDATED);
  assert.equal(billSummaryAgain(OLD + UNDATED), OLD + UNDATED, '成立したかを渡さなければ、その1文はそのまま');
  assert.equal(billSummaryAgain(OLD), OLD);
  assert.equal(billSummaryAgain(OLD + UNDATED, false), OLD);
  const both = '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決されました。';
  assert.equal(billSummaryAgain(both, true), both);
  assert.equal(billSummaryAgain('衆議院議員提出の法案。11月26日に提出、12月1日に衆議院で可決。', true), OLD + UNDATED, '前の書き方も、いまの書き方にしてから');
  // 前の書き方の1文（経過のページに、いまも載っていないように読めた。2026-12-18 の保存データ）も読み、いまの書き方にする
  const BEFORE = '成立した日は、衆議院の議案経過にまだ載っていません。';
  const WORDS = '成立した日は、この記録にはまだありません（衆議院の議案経過で確かめられます）。';
  assert.equal(billSummaryAgain(OLD + BEFORE, true), OLD + WORDS);
  assert.equal(billSummaryAgain(OLD + BEFORE), OLD + WORDS, '成立したかを渡さなくても、1文はいまの書き方に');
  assert.equal(billSummaryAgain(OLD + BEFORE, false), OLD);
  // 前の書き方の1文のある説明からも、出来事を読み戻す
  const item: UpdateItem = { id: 'gian:shu-222-6', date: '2026-12-01', type: 'law', theme: 'other', title: '豪雪地帯対策特別措置法の一部を改正する法律', summary: OLD + BEFORE, ministry: '衆議院議員提出の法案', stage: { steps: MEMBER_STAGES.law, index: 1, label: '成立' }, links: [], sourceId: 'shugiin', firstSeen: '2026-12-04T22:05:08.299Z', importance: 75, enriched: 'rules' };
  assert.deepEqual(billEventsFromSummary(item), [{ date: '2026-11-26', at: 0, text: '提出' }, { date: '2026-12-01', at: 0, text: '衆議院で可決' }]);
});

test('議案：一覧では成立なのに成立させた議決の日を読めていない法案は、一覧が変わっていなくても、読めるまで経過を読み直す（30日まで）', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE374A.htm';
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
      if (url === PAGE) return new Response(bytes('shugiin-keika-member-enacted.html'), { headers: sjisHtml });
      return new Response(bytes('shugiin-keika-pending.html'), { headers: sjisHtml });
    }) as typeof fetch
  });
  const at = new Date('2026-12-17T00:00:00Z');
  const ctx: Ctx = { http, now: at, state, log: () => {} };
  await shugiinSource().run(ctx);
  // 一覧の「衆法 222 2 成立」の記録を、成立させた議決の無い形にする（記録したときに、ページに参議院の議決がまだ無かった）
  const undated = { status: '成立', url: PAGE, events: [{ date: '2026-11-26', at: 0, text: '提出' }, { date: '2026-12-01', at: 0, text: '衆議院で可決' }, { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }] };
  state.gian['gian:shu-222-2'] = structuredClone(undated);
  assert.deepEqual([...undatedBills(state.gian, '2026-12-17')], [PAGE]);
  calls.length = 0;
  const r = await shugiinSource().run(ctx);
  assert.deepEqual(calls, [LIST, PAGE], '一覧は条件なしで受け取り、その法案の経過だけを読み直す');
  assert.deepEqual(state.gian['gian:shu-222-2'].events?.slice(-2).map(e => [e.date, e.text]), [['2026-12-09', '参議院で可決し、成立'], ['2026-12-16', '公布（法律第95号）']]);
  assert.deepEqual(r.items.map(i => i.id), ['gian:shu-222-2']);
  // 読めたら、ふだんどおり（一覧が変わっていなければ何もしない）
  calls.length = 0;
  assert.deepEqual(await shugiinSource().run(ctx), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
  // いちばん新しい出来事から30日を過ぎたら、読み直さない
  state.gian['gian:shu-222-2'] = structuredClone(undated);
  assert.deepEqual([...undatedBills(state.gian, '2027-01-02')], [PAGE]);
  assert.deepEqual([...undatedBills(state.gian, '2027-01-03')], []);
  assert.deepEqual([...undatedBills({ x: { ...undated, status: '参議院で審議中' } }, '2026-12-17')], [], '成立していない法案は、ふだんどおり');
});

test('議案：一覧では成立のまま公布を記録していない法案は、一覧が変わっていなくても、公布を記録できるまで1日に1回経過を読み直す（成立から45日まで）', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  // 一覧（fixtures/shugiin-list.html）で「成立」の閣法 222-2 の経過のページ。写しは、閣法 222-11 の経過のページ（2026-12-18 に1回だけ読んだもの。
  // 公布年月日／法律番号は「令和 8年12月 9日／92」）と、その公布の欄を空にした、成立したときのページ（2026-12-04 に読んだときの形）
  const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE3442.htm';
  const sjisHtml = { 'content-type': 'text/html; charset=Shift_JIS' };
  const calls: string[] = [];
  let promulgated = false;
  let clock = Date.parse('2026-12-04T22:06:00Z');
  const state: CollectorState = { http: {}, seen: {}, gian: {} };
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 5000, state: state.http, sleep: async () => {}, now: () => clock,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url === LIST) return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjisHtml, etag: '"v1"' } });
      if (url === PAGE) return new Response(bytes(promulgated ? 'shugiin-keika-enacted-promulgated.html' : 'shugiin-keika-enacted.html'), { headers: sjisHtml });
      if (/\/1DE374A\.htm$/.test(url)) return new Response(bytes('shugiin-keika-member-enacted.html'), { headers: sjisHtml });
      return new Response(bytes('shugiin-keika-pending.html'), { headers: sjisHtml });
    }) as typeof fetch
  });
  const run = (at: string) => {
    clock = Date.parse(at);
    calls.length = 0;
    return shugiinSource().run({ http, now: new Date(clock), state, log: () => {} });
  };
  // 成立した日の2日あと：経過のページに、成立させた議決（参議院で可決）はあるが、公布の欄は空
  await run('2026-12-04T22:06:00Z');
  const texts = () => state.gian['gian:kaku-222-2'].events?.map(e => `${e.date} ${e.text}`);
  assert.deepEqual(texts()?.slice(-1), ['2026-12-02 参議院で可決し、成立']);
  assert.deepEqual([...unpromulgatedBills(state.gian, state.http, new Date('2026-12-05T10:06:00Z'))], [], '読んでから20時間たつまでは読み直さない');
  // 12時間あと（次の収集）：まだ読み直さない。一覧が変わっていなければ、何もしない
  assert.deepEqual(await run('2026-12-05T10:06:00Z'), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
  // 1日あと：一覧は変わっていなくても、その法案の経過だけを読み直す。公布はまだ
  assert.deepEqual([...unpromulgatedBills(state.gian, state.http, new Date('2026-12-05T22:06:00Z'))], [PAGE]);
  await run('2026-12-05T22:06:00Z');
  assert.deepEqual(calls, [LIST, PAGE], '一覧は条件なしで受け取り、公布を待つ法案の経過だけを読み直す');
  assert.equal(texts()?.some(t => t.includes('公布')), false);
  // 経過のページに公布の日が書き足された：次に読み直したときに記録する
  promulgated = true;
  const r = await run('2026-12-17T04:31:00Z');
  assert.deepEqual(calls, [LIST, PAGE]);
  assert.deepEqual(texts()?.slice(-2), ['2026-12-02 参議院で可決し、成立', '2026-12-09 公布（法律第92号）']);
  assert.deepEqual(r.items.map(i => [i.id, i.stage?.label, i.date]), [['gian:kaku-222-2', '公布', '2026-12-09']]);
  // 公布を記録したら、ふだんどおり（一覧が変わっていなければ何もしない）
  assert.deepEqual(await run('2026-12-18T04:31:00Z'), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
  // 読み直すのは、成立させた議決の日から45日まで。成立させた議決の日を読めていない法案は、ここでは読まない（undatedBills が読み直す）
  const enacted = { status: '成立', url: PAGE, events: [{ date: '2026-11-10', at: 2, text: '衆議院で可決' }, { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' }] };
  assert.deepEqual([...unpromulgatedBills({ x: enacted }, {}, new Date('2027-01-16T00:00:00Z'))], [PAGE]);
  assert.deepEqual([...unpromulgatedBills({ x: enacted }, {}, new Date('2027-01-17T00:00:00Z'))], []);
  assert.deepEqual([...unpromulgatedBills({ x: { ...enacted, events: enacted.events.slice(0, 1) } }, {}, new Date('2026-12-05T00:00:00Z'))], []);
  assert.deepEqual([...unpromulgatedBills({ x: { ...enacted, status: '参議院で審議中' } }, {}, new Date('2026-12-05T00:00:00Z'))], [], '成立していない法案は、ふだんどおり');
});
