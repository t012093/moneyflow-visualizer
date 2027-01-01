import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Stage, UpdateItem } from '../../shared/types.ts';
import { MEMBER_STAGES, STAGES, stageOf } from '../src/classify.ts';
import { buildMatters, hiddenBills } from '../src/derive/matters.ts';
import { rememberBills } from '../src/derive/run.ts';
import { PoliteClient } from '../src/http.ts';
import { billEventsAgain, billEventsFromSummary, billEventsOn, billProgress, billStageAgain, billSteps, billStepsAgain, billSummaryAgain, billToItem, dueBills, FOLLOW_UP_DAYS, followUpBills, markPassed, parseKeika, passingVote, PROMULGATION_RECHECK_HOURS, shugiinSource, UNDATED, upperHouseFirst, type BillRow } from '../src/sources/shugiin.ts';
import type { BillState, CollectorState, Ctx } from '../src/sources/types.ts';
import { billNoOf, handBehind, handGap, handsBehind, liveHand, mergeUpdates, stagePosition, syncCurated, votedHouses } from '../src/store.ts';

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
  // 参法は参議院から先に審議するので、参法として読む公布した法律のページは、衆議院と参議院の欄を入れかえた形にする
  // （衆議院から先に審議した法案のページのままだと、参議院の受理の日が、衆議院から送られてきた日になる）
  const other = (name: string) => name.replace(/衆議院|参議院/g, house => (house === '衆議院' ? '参議院' : '衆議院'));
  const sanFirst = Object.fromEntries(Object.entries(promulgated).map(([k, v]) => [other(k), v]));
  for (const kind of ['衆法', '参法']) {
    const law = billProgress(row({ kind, no: '9', title: promulgated['議案件名'], status: '成立' }), kind === '参法' ? sanFirst : promulgated, NOW);
    assert.deepEqual([law.item.stage?.steps, law.item.stage?.index, law.item.stage?.label], [MEMBER_STAGES.law, 2, '公布'], `${kind}：公布した法律`);
    assert.ok(!law.item.stage?.steps.includes('閣議決定'));
    const events = [[0, '提出'], [0, '衆議院の厚生労働委員会に付託'], [0, '衆議院で可決'], [0, '参議院の厚生労働委員会に付託'], [1, '参議院で可決し、成立'], [2, '公布（法律第88号）']] as const;
    assert.deepEqual(law.events.map(e => [e.at, e.text]), kind === '参法' ? events.map(([at, text]) => [at, other(text)]) : events);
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
      // 一覧で成立した法案の経過は、公布まで載ったページ（公布を記録していない成立した法案は、経過を読み直しつづけるため：followUpBills）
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
  // 経過のページのリンクは、実際の形（…/gian/keika/….htm）にする。人が書いた動きの法案は、最初のリンクが経過のページのときに、そのページで選ぶ（store.ts の billOfHand）
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const KEIKA2 = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE3442.htm';
  const hand = item({
    id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, date: '2026-11-06', title: '人が書いた題', summary: '人が書いた要約',
    amount: '人が書いた金額', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' }, stage: stageOf('tax', 3, '国会審議'), links: [{ name: '衆議院 議案経過', url: KEIKA }]
  });
  const other = item({ id: 'curated:other', sourceId: 'curated', enriched: 'curated', importance: 70, stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }, { name: '関連の法案', url: KEIKA2 }] });
  // 法案はまだ国会審議の段階（ことばだけがちがう）：人が書いた文のまま、段階だけを合わせる
  const moving = item({ id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', title: '消費税法案', summary: '集めた要約（審議中）', date: '2026-11-20', stage: stageOf('tax', 3, '参議院で審議中'), links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  // curated:other が2つ目のリンクで触れているだけの法案（日付は、一覧に残す期間のうち）
  const bill2 = item({ id: 'gian:kaku-222-2', sourceId: 'shugiin', type: 'law', date: '2026-11-24', stage: stageOf('law', 3, '成立'), links: [{ name: '衆議院 議案経過', url: KEIKA2 }] });
  const same = mergeUpdates([], [hand, other], [moving, bill2], NOW);
  assert.deepEqual(same.items.map(i => i.id).sort(), ['curated:other', 'curated:vat', 'gian:kaku-222-2'], '法案そのもの（人が書いた動きの最初のリンクが、その経過のページ）は一覧に出さない。2つ目以降のリンクで触れているだけの法案は、一覧に出す');
  assert.deepEqual(same.items.find(i => i.id === 'curated:vat'), { ...hand, stage: moving.stage }, '人が書いた段階と同じ段階なら、文はそのまま');
  assert.equal(same.items.find(i => i.id === 'curated:other')!.stage?.label, '政府案', '2つ目以降のリンクが法案なだけなら、段階は変えない');
  assert.deepEqual(same.shadowed.map(s => [s.bill.id, s.curatedId]), [['gian:kaku-222-1', 'curated:vat']], '前は、触れているだけの法案（gian:kaku-222-2）も陰にし、一覧にも、どの写しにも、案件の動きにも無かった');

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

  // 次の実行：法案の経過が変わらず、収集分に来なくても、記録しておいた法案の項目から段階と文を合わせる。
  // gian:kaku-222-2 の項目は、前の決まりで、触れているだけの動きのために陰にして記録に残したもの
  const gian: Record<string, BillState> = { 'gian:kaku-222-1': { status: '成立' }, 'gian:kaku-222-2': { status: '成立', item: bill2 }, 'gian:kaku-222-3': { status: '成立', item: bill2 } };
  rememberBills(gian, r.items, r.shadowed);
  assert.equal(gian['gian:kaku-222-1'].item, bill);
  assert.deepEqual([gian['gian:kaku-222-2'].item, gian['gian:kaku-222-3'].item], [undefined, undefined], '一覧に出した法案と、もう陰でない法案の項目は、記録に残さない');
  const hidden = Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i);
  const next = mergeUpdates([...r.items, ...hidden], [hand, other], [], NOW);
  assert.deepEqual([next.items.find(i => i.id === 'curated:vat')!.stage?.label, next.items.find(i => i.id === 'curated:vat')!.title], ['成立', '消費税法']);
  assert.deepEqual([next.items.some(i => i.id === 'gian:kaku-222-2'), next.shadowed.map(s => s.bill.id)], [true, ['gian:kaku-222-1']], '触れているだけの法案は、次の回も一覧に');
});

/* ---------- 人が書いた動きと、指している法案の実際の経過 ---------- */

/** 法案の経過のページ（実際のリンクの形） */
const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
/** 人が書いた動き。最初のリンクは法案の経過のページ（PAGE）、段階は税の並びの「国会審議」 */
const handOn = (over: Partial<UpdateItem> = {}): UpdateItem => item({
  id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, date: '2026-11-06', title: '消費税率を下げる法案', summary: '人が書いた要約です。',
  stage: stageOf('tax', 3), links: [{ name: '衆議院 議案経過', url: PAGE }], ...over
});
/** その経過のページの法案の項目（収集システムが作るもの）。段階 stage が、実際の経過 */
const billOn = (stage: Stage, over: Partial<UpdateItem> = {}): UpdateItem => item({
  id: 'gian:kaku-222-1', sourceId: 'shugiin', type: 'tax', ministry: '内閣提出の法案', importance: 80, date: '2026-11-20', title: '消費税法案', summary: '内閣提出の法案です。集めた要約です。',
  stage, links: [{ name: '衆議院 議案経過', url: PAGE }, { name: '法案の本文', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/honbun/houan/g22209001.htm' }], ...over
});
/** 議員が提出した法案の並び（国会審議から始まる）の上の段階 */
const memberStage = (type: 'law' | 'tax', index: number, label?: string): Stage => ({ steps: MEMBER_STAGES[type], index, label: label ?? MEMBER_STAGES[type][index]! });

test('段階の位置：並びによらない位置で言う（国会に出る前 0・国会審議 1・成立 2・公布 3・施行 4）。税の並びの公布は、呼び名から読む', () => {
  assert.deepEqual(STAGES.law.map((_, i) => stagePosition(stageOf('law', i))), [0, 0, 1, 2, 3, 4], '検討・閣議決定・国会審議・成立・公布・施行');
  assert.deepEqual(STAGES.tax.map((_, i) => stagePosition(stageOf('tax', i))), [0, 0, 0, 1, 2, 4], '要望・与党大綱・閣議決定・国会審議・成立・施行');
  assert.deepEqual(MEMBER_STAGES.law.map((_, i) => stagePosition(memberStage('law', i))), [1, 2, 3, 4]);
  assert.deepEqual(MEMBER_STAGES.tax.map((_, i) => stagePosition(memberStage('tax', i))), [1, 2, 4]);
  // 税の並びには「公布」が無い。収集システムは、公布を「成立」の位置に、呼び名「公布」で置く（billProgress）：呼び名の位置も見て、後ろのほうを取る
  const promulgated = billProgress(row({ no: '9', title: '消費税法の一部を改正する法律案', status: '成立' }), parseKeika(sjis('shugiin-keika-promulgated.html')), NOW).item.stage!;
  assert.deepEqual([promulgated.steps, promulgated.steps[promulgated.index], promulgated.label], [STAGES.tax, '成立', '公布']);
  assert.equal(stagePosition(promulgated), 3);
  assert.equal(stagePosition(memberStage('tax', 1, '公布')), 3);
  // 呼び名が審議状況のことば（表に無い）のときは、段階の名前の位置
  assert.deepEqual([stagePosition(stageOf('tax', 3, '参議院で審議中')), stagePosition(stageOf('law', 2, '撤回')), stagePosition(memberStage('law', 0, '衆議院で閉会中審査'))], [1, 1, 1]);
  // 表に無い名前は、自分の並びで「成立」より後ろなら 4（予算の執行・決算）。ほかの名前、並びに無い番号、段階なしは 0
  assert.deepEqual(STAGES.budget.map((_, i) => stagePosition(stageOf('budget', i))), [0, 0, 1, 2, 4, 4], '概算要求・政府案・国会審議・成立・執行・決算');
  assert.deepEqual(STAGES.system.map((_, i) => stagePosition(stageOf('system', i))), [0, 0, 0, 0], '「成立」の無い並びの名前は、どれも 0');
  assert.deepEqual([stagePosition(undefined), stagePosition({ steps: STAGES.law, index: 9, label: '' }), stagePosition({ steps: ['constructor'], index: 0, label: 'constructor' })], [0, 0, 0]);
});

test('人が書いた動きと法案の関係（handGap）：段階の位置で、前のまま・並んでいる・先に進んでいるを決める。並びがちがっても比べられる', () => {
  const gap = (hand: Partial<UpdateItem>, live: Stage) => handGap(handOn(hand), live);
  const inSan = stageOf('tax', 3, '参議院で審議中');
  // 人が書いた段階が、法案の段階より手前：前のまま
  assert.equal(gap({ stage: stageOf('tax', 3) }, stageOf('tax', 4)), 'behind', '国会審議と書いた法案が成立した');
  assert.equal(gap({ stage: stageOf('tax', 0) }, inSan), 'behind', '要望と書いた法案が、国会で審議されている');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 2) }, stageOf('law', 4)), 'behind', '国会審議と書いた法案が公布された');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 2) }, stageOf('tax', 4, '公布')), 'behind', '税の並びの公布（成立の位置、呼び名「公布」）でも');
  assert.equal(gap({ stage: undefined }, inSan), 'behind', '段階を書いていない');
  // 人が「成立」と書いた法案が公布された：並んでいる（成立したと言う題は、公布されても、まちがいにならない）。法律の並びでも、税の並びでも
  assert.equal(gap({ type: 'law', stage: stageOf('law', 3) }, stageOf('law', 4)), 'level', '法律の並び：前は、番号で比べて、前のままとしていた');
  assert.equal(gap({ stage: stageOf('tax', 4) }, stageOf('tax', 4, '公布')), 'level', '税の並び');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 3) }, memberStage('law', 2)), 'level', '議員の法案の並び');
  // 人が法律の並びで「公布」と書いた動きが、税の並びの法案（公布は「成立」の位置、呼び名「公布」）を指す：並んでいる
  assert.equal(gap({ type: 'law', stage: stageOf('law', 4) }, stageOf('tax', 4, '公布')), 'level', '前は、税の並びに「公布」の名前が無いので、前のままとしていた');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 4) }, memberStage('tax', 1, '公布')), 'level');
  // 並びがちがっても、同じ段階なら並んでいる
  assert.equal(gap({ type: 'law', stage: stageOf('law', 2) }, memberStage('law', 0, '参議院で審議中')), 'level');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 3) }, stageOf('tax', 4)), 'level');
  assert.equal(gap({ stage: stageOf('tax', 3) }, inSan), 'level', 'ことばだけがちがう（「国会審議」と「参議院で審議中」）');
  // 人が書いた段階が、法案の段階より後ろ：先に進んでいる
  assert.equal(gap({ type: 'law', stage: stageOf('law', 5) }, stageOf('law', 4)), 'ahead', '人が「施行」と書いた（収集システムは、施行を記録しない）');
  assert.equal(gap({ stage: stageOf('tax', 5) }, stageOf('tax', 4, '公布')), 'ahead');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 5) }, memberStage('tax', 1)), 'ahead', '議員の税の法案の並びでは「施行」は3番め。番号では比べられない');
  assert.equal(gap({ stage: stageOf('tax', 4) }, inSan), 'ahead', '人が「成立」と書いたが、集めた経過はまだ審議中（収集が遅れている）');
  assert.equal(gap({ type: 'law', stage: stageOf('law', 4) }, stageOf('law', 3)), 'ahead');
  // 前のままかどうかだけを言う形（handBehind）も、同じ決まり
  assert.deepEqual([handBehind(handOn(), stageOf('tax', 4)), handBehind(handOn(), inSan), handBehind(handOn({ stage: stageOf('tax', 5) }), stageOf('tax', 4))], [true, false, false]);
});

test('人が書いた動きと法案の関係（handGap）：同じ国会審議の中でも、法案がもう一方の院に移ったのに、人が書いた呼び名か題が前の院のままなら、前のまま', () => {
  const gap = (hand: Partial<UpdateItem>, label: string) => handGap(handOn(hand), stageOf('tax', 3, label));
  // 段階の呼び名が、前の院のまま（法案がもう議決した院が分からないとき。分かるときは、次のテスト）
  assert.equal(gap({ stage: stageOf('tax', 3, '衆議院で審議中') }, '参議院で審議中'), 'behind');
  assert.equal(handGap(handOn({ stage: stageOf('tax', 3, '参議院で審議中') }), stageOf('tax', 3, '衆議院で審議中'), ['参議院']), 'behind', '参議院から先に審議した法案が、参議院で可決されて衆議院へ');
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '参議院で審議中'), 'level');
  // 呼び名は院を言わず（「国会審議」）、題が前の院のまま（「衆議院で審議」「参議院で審議」「…で閉会中審査」の形）
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で審議中' }, '参議院で審議中'), 'behind', '前は、同じ「国会審議」なので、題「衆議院で審議中」のまま、呼び名「参議院で審議中」を並べていた');
  assert.equal(gap({ title: '消費税率を下げる法案が衆議院で審議入り' }, '参議院で審議中'), 'behind');
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で閉会中審査に' }, '参議院で審議中'), 'behind');
  assert.equal(gap({ title: '消費税率を下げる法案、参議院で審議中' }, '参議院で審議中'), 'level');
  // 国会が閉じているあいだの審議状況（「…で閉会中審査」）も、院を言う
  assert.equal(gap({ title: '消費税率を下げる法案、参議院で審議中' }, '衆議院で閉会中審査'), 'behind');
  assert.equal(gap({ stage: stageOf('tax', 3, '衆議院で閉会中審査') }, '衆議院で閉会中審査'), 'level');
  // 略した院の名前（「衆院」「参院」）と、「…での審議」も、院を言う（前は、「衆議院」「参議院」に「で審議」が続く形だけを数え、
  // 題「…衆院で審議入り」のまま、呼び名「参議院で審議中」を並べていた）
  assert.equal(gap({ title: '選挙制度を見直す法案、衆院で審議入り' }, '参議院で審議中'), 'behind');
  assert.equal(gap({ title: '選挙制度を見直す法案、衆議院での審議始まる' }, '参議院で審議中'), 'behind');
  assert.equal(gap({ title: '選挙制度を見直す法案、衆院での審議が続く' }, '参議院で審議中'), 'behind');
  assert.equal(gap({ title: '消費税率を下げる法案、参院で閉会中審査に' }, '衆議院で審議中'), 'behind');
  assert.equal(gap({ stage: stageOf('tax', 3, '衆院で審議中') }, '参議院で審議中'), 'behind', '呼び名でも');
  assert.equal(gap({ title: '選挙制度を見直す法案、参院で審議入り' }, '参議院で審議中'), 'level', '「参院」は参議院のこと');
  assert.equal(gap({ title: '衆院で審議を終えた法案、参院で審議入り' }, '参議院で審議中'), 'level');
  // 審議を終えた院を言う題も、法案がいまある院を言っていないので、数えない（前は、「衆院での審議」を、いまある院として数え、
  // 法案が参議院に移ったあとに書いた題を、前のままとしていた）
  for (const title of ['選挙制度を見直す法案、衆院での審議を終え参議院へ', '選挙制度を見直す法案、衆議院での審議を経て参議院へ', '選挙制度を見直す法案、衆院で審議終了、参院へ', '選挙制度を見直す法案、衆院での審議終える', '選挙制度を見直す法案、衆議院での審議が終わり参議院へ', '選挙制度を見直す法案、衆議院で審議未了',
    '選挙制度を見直す法案、衆議院での審議は終わり参議院へ', '選挙制度を見直す法案、衆院での審議は終了', '選挙制度を見直す法案、衆議院での審議も終え参議院へ',
    '選挙制度を見直す法案、衆院での審議済み', '選挙制度を見直す法案、衆議院での審議を完了',
    // 審議したと言う、過去の形やつなぎの形（前は、「審議」のすぐあとが「を／が」＋「終」などのときだけ、終わったとした）
    '選挙制度を見直す法案、衆院で審議し可決', '選挙制度を見直す法案、衆院で審議して可決', '選挙制度を見直す法案、衆院で審議・可決', '選挙制度を見直す法案、衆院で審議され可決',
    '衆院で審議された選挙制度を見直す法案、参院へ', '選挙制度を見直す法案、衆院で審議を尽くし可決', '選挙制度を見直す法案、衆議院での審議の末に可決',
    '選挙制度を見直す法案、衆院での審議を通じて修正し可決', '選挙制度を見直す法案、衆議院での審議を通過', '選挙制度を見直す法案、衆院の審議を経て参院へ',
    '選挙制度を見直す法案、衆院で審議、可決', '選挙制度を見直す法案、衆院で審議を重ね可決', '選挙制度を見直す法案、衆院での審議後、参院へ', '選挙制度を見直す法案、衆院での審議を踏まえ参院で修正',
    '選挙制度を見直す法案、衆院での審議時間は20時間', '選挙制度を見直す法案、衆院厚生労働委員会での審議で修正', '衆院で審議中だった選挙制度を見直す法案が参院へ',
    // 振り返る見出し（前の形は、「で」「での」のあとだけを読んだので、合わなかった。見出しの形を読むようにしたあとも、合わないままにする）
    '選挙制度を見直す法案、衆院審議で修正、参院へ送付', '選挙制度を見直す法案、衆院審議後に参院へ', '選挙制度を見直す法案、衆院の審議を踏まえ修正', '選挙制度を見直す法案、衆院の委員会審議で修正可決',
    '選挙制度を見直す法案、衆院の審議時間は計30時間', '選挙制度を見直す法案、衆院審議の結果、修正可決',
    // 院の名前のあとに、もう一方の院の動きが続く題（委員会の名前に、院の名前・助詞・「可決」「通過」は入らない）。前の院は、いまある院として数えない
    '選挙制度を見直す法案、衆院で可決し参院の委員会で審議入り', '選挙制度を見直す法案、衆院を通過し参院厚労委員会で審議入り', '衆院可決の選挙制度を見直す法案が参院委員会で審議入り',
    '選挙制度を見直す法案、衆院での審議を終え参院の委員会で審議入り', '衆院解散で選挙制度を見直す法案の委員会審議が中断', '衆院選後の委員会で審議へ']) {
    assert.equal(gap({ title }, '参議院で審議中'), 'level', title);
  }
  // 審議の終わりごろ（「審議終盤」）と、閉会中審査（「継続審議」）は、まだその院にあると言っている
  // 審議が終わるのはまだ先だと言う題と、続いている審議を言う題も、まだその院にあると言っている（前は、「終」が続けば、終わったとした）
  // 見出しの形（「衆院審議入り」「衆院の審議入り」「衆院本会議で審議入り」「衆院で来週審議入り」など。前は、「で」「での」の形だけを読んだ）も
  for (const title of ['選挙制度を見直す法案、衆院で審議終盤', '選挙制度を見直す法案、衆議院での審議が終盤に', '選挙制度を見直す法案、衆議院で継続審議に',
    '選挙制度を見直す法案、衆院での審議を終える見通し', '選挙制度を見直す法案、衆院で審議終了へ', '選挙制度を見直す法案、衆院での審議が終わらず',
    '選挙制度を見直す法案、衆院での審議は終わっていない', '選挙制度を見直す法案、衆院で審議している', '選挙制度を見直す法案、衆院での審議経過',
    '選挙制度を見直す法案、衆院審議入り', '選挙制度を見直す法案が衆院の審議入り', '選挙制度を見直す法案、衆院本会議で審議入り',
    '選挙制度を見直す法案、衆院政治改革特別委員会で審議入り', '選挙制度を見直す法案、衆院では審議が続く', '選挙制度を見直す法案、衆院で来週審議入り',
    '選挙制度を見直す法案、衆院厚労委で審議入り', '選挙制度を見直す法案、衆院で実質審議入り', '選挙制度を見直す法案、衆院で18日審議入り', '選挙制度を見直す法案、衆院で継続審査に',
    '選挙制度を見直す法案、衆院審議大詰め', '選挙制度を見直す法案、衆院の審議日程固まる', '選挙制度を見直す法案、衆院審議が紛糾',
    // 審議が終わっていない・まだ先だと言う、否定や見通しの形（前は、「し」「され」「・」「尽く」が続けば、終わったとした）
    '選挙制度を見直す法案、衆院で審議されず廃案の恐れ', '選挙制度を見直す法案、衆院で審議される見通し', '選挙制度を見直す法案、衆院で審議しきれず継続へ',
    '選挙制度を見直す法案、衆院で審議・採決へ', '選挙制度を見直す法案、衆院で審議を尽くすべきだ', '選挙制度を見直す法案、衆院での審議が終わらない',
    '選挙制度を見直す法案、衆院での審議を終えていない', '選挙制度を見直す法案、衆院での審議終了は来週', '選挙制度を見直す法案、衆院で審議未了の恐れ', '選挙制度を見直す法案、衆院で審議を経ずに採決']) {
    assert.equal(gap({ title }, '参議院で審議中'), 'behind', title);
    assert.equal(gap({ title }, '衆議院で審議中'), 'level', title);
  }
  // 院の名前が、選挙の名前や法案の名前の中にあるだけの題も、数えない（衆議院にある法案の、人が書いた動きを、先に進んでいるとしない）
  for (const title of ['参院選にらみ委員会審議を急ぐ', '参院選前に委員会審議を加速', '参院合区解消法案が特別委員会で審議入り', '参院審議を見据え修正協議']) {
    assert.equal(handGap(handOn({ title }), stageOf('tax', 3, '衆議院で審議中'), []), 'level', title);
  }
  // 院の名前が出てくるだけの題は、数えない（法案がいまある院を言っていない）
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院を通過' }, '参議院で審議中'), 'level');
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で可決' }, '参議院で審議中'), 'level');
  assert.equal(gap({ title: '消費税率を下げる法案を衆議院に提出' }, '参議院で審議中'), 'level');
  assert.equal(gap({ title: '選挙制度を見直す法案、衆院を通過' }, '参議院で審議中'), 'level');
  assert.equal(gap({ title: '選挙制度を見直す法案、衆院で可決' }, '参議院で審議中'), 'level');
  // 呼び名が院を言っていれば、題は見ない。両方の院を言う題は、法案のいまある院も言っているので、前のままとしない
  assert.equal(gap({ title: '衆議院で審議した消費税の法案', stage: stageOf('tax', 3, '参議院で審議中') }, '参議院で審議中'), 'level');
  assert.equal(gap({ title: '衆議院で審議を終えた消費税の法案、参議院で審議入り' }, '参議院で審議中'), 'level');
  // 法案の呼び名が院を言っていなければ、院では比べない
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で審議中' }, '国会審議'), 'level');
  assert.equal(gap({ stage: stageOf('tax', 3, '衆議院で審議中') }, '両院協議会'), 'level');
  // 院を比べるのは、どちらも国会審議のときだけ（成立した法案の題に「参議院で審議」が残っていても、段階が並んでいれば、並んでいる）
  assert.equal(handGap(handOn({ title: '参議院で審議していた法案が成立', stage: stageOf('tax', 4) }), stageOf('tax', 4)), 'level');
});

test('人が書いた動きと法案の関係（handGap）：人が書いた院と法案のいまある院がちがうとき、法案がその院でもう議決していれば前のまま、まだなら先に進んでいる', () => {
  const gap = (hand: Partial<UpdateItem>, label: string, voted?: readonly string[]) => handGap(handOn(hand), stageOf('tax', 3, label), voted);
  // 衆議院から先に審議する法案が、衆議院で可決されて参議院へ：人が書いた「衆議院で審議中」は前のまま
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で審議中' }, '参議院で審議中', ['衆議院']), 'behind');
  assert.equal(gap({ stage: stageOf('tax', 3, '衆議院で審議中') }, '参議院で審議中', ['衆議院']), 'behind');
  // 衆議院から先に審議する法案が、まだ衆議院にある：人が書いた「参議院で審議」は、衆議院の議決のすぐあと、集める前に書いたもの（先に進んでいる）
  // （前は、どちらの向きでも前のままとし、人が書いた新しい文と「何が変わる／だれに／いつから」を、前の法案の文に入れかえ、△で知らせていた）
  assert.equal(gap({ title: '消費税率を下げる法案、衆議院で可決し参議院で審議入り' }, '衆議院で審議中', []), 'ahead');
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '衆議院で審議中', []), 'ahead');
  // 参議院から先に審議する法案（参法）が、まだ参議院にある：人が書いた「衆議院で審議中」も、先に進んでいる
  assert.equal(gap({ title: '旧氏を使う法案、参議院で可決し衆議院で審議中' }, '参議院で審議中', []), 'ahead');
  // 参議院から先に審議した法案が、参議院で可決されて衆議院へ：人が書いた「参議院で審議中」は前のまま
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '衆議院で審議中', ['参議院']), 'behind');
  // 参議院が修正して衆議院に回付した：どちらの院でも議決している。人が書いた「参議院で審議中」は前のまま
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '衆議院で審議中', ['衆議院', '参議院']), 'behind');
  // 議決した院が分からない（渡さない）ときは、前のまま（前の決まり）
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '衆議院で審議中'), 'behind');
  // 同じ院を言っていれば、議決した院によらず並んでいる
  assert.equal(gap({ stage: stageOf('tax', 3, '参議院で審議中') }, '参議院で審議中', ['衆議院']), 'level');
  assert.equal(handBehind(handOn({ stage: stageOf('tax', 3, '参議院で審議中') }), stageOf('tax', 3, '衆議院で審議中'), []), false);

  // 法案がもう出た院（votedHouses）：収集システムが書いた説明の、日付のある院の出来事から読む。AIが書き直した説明からは読まない
  const said = (summary: string, label: string, over: Partial<UpdateItem> = {}) => votedHouses(billOn(stageOf('tax', 3, label), { summary, ...over }));
  assert.deepEqual(said('内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。', '参議院で審議中'), ['衆議院']);
  assert.deepEqual(said('参議院議員提出の法案です。12月2日に参議院で可決、12月10日に衆議院で修正、12月14日に参議院で可決されました。いまは衆議院で審議中です。', '衆議院で審議中', { id: 'gian:san-222-2' }), ['参議院', '衆議院']);
  assert.deepEqual(said('内閣提出の法案です。10月9日に提出されました。いまは衆議院で審議中です。', '衆議院で審議中'), [], '「いまは衆議院で審議中」は議決ではない');
  assert.deepEqual(said('内閣提出の法案です。10月5日に政治改革に関する特別委員会に付託されました。いまは衆議院で閉会中審査です。', '衆議院で閉会中審査'), []);
  assert.deepEqual(said('参議院議員提出の法案です。12月1日に提出されました。いまは参議院で審議中です。', '参議院で審議中', { id: 'gian:san-222-4' }), []);
  // 経過のページが一覧より遅れて、最初の院の議決がまだ説明に無くても、一覧が「もう一方の院にある」と言うなら、最初の院はもう出ている
  // （最初の院は、法案の種類から：参法は参議院、ほかは衆議院）
  assert.deepEqual(said('内閣提出の法案です。10月9日に提出されました。いまは参議院で審議中です。', '参議院で審議中'), ['衆議院']);
  assert.deepEqual(said('参議院議員提出の法案です。12月1日に提出されました。いまは衆議院で審議中です。', '衆議院で審議中', { id: 'gian:san-222-4' }), ['参議院']);
  // AIが書き直した説明からは出来事を読まないが、一覧の言う院から、最初の院を出たことは分かる
  assert.deepEqual(said('衆議院で可決され、参議院で審議されている法案です。', '参議院で審議中', { enriched: 'ai' }), ['衆議院']);
  assert.deepEqual(said('衆議院で審議されている法案です。', '衆議院で審議中', { enriched: 'ai' }), []);

  // 一覧の写し（liveHand）と知らせ（handsBehind）は、法案の説明から読んだ院で決める
  const sent = billOn(stageOf('tax', 3, '参議院で審議中'), { summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' });
  const before = billOn(stageOf('tax', 3, '衆議院で審議中'), { summary: '内閣提出の法案です。10月9日に提出されました。いまは衆議院で審議中です。' });
  const early = handOn({ title: '消費税率を下げる法案、衆議院で可決し参議院で審議入り', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' } });
  assert.equal(liveHand(early, before), early, '先に進んでいる：人が書いたまま（段階も「衆議院で審議中」にしない）');
  assert.deepEqual(handsBehind([early], [before]), []);
  // 集めるとき（mergeUpdates）も、当て直すとき（syncCurated）も、同じ写し
  const merged = mergeUpdates([], [early], [before], NOW);
  assert.deepEqual(merged.items.find(i => i.id === 'curated:vat'), early);
  assert.deepEqual(syncCurated(merged.items, [early], merged.shadowed.map(x => x.bill)).changed, []);
  const late = handOn({ title: '消費税率を下げる法案、衆議院で審議中' });
  assert.deepEqual([liveHand(late, sent).title, liveHand(late, sent).enriched], [sent.title, 'rules']);
  assert.deepEqual(handsBehind([late], [sent]).map(h => h.id), ['curated:vat']);
  // AIが書き直した説明の法案でも、一覧の言う院（衆議院で審議中）から、衆議院をまだ出ていないと分かるので、先に進んでいる
  const aiBill = { ...before, summary: '衆議院で審議されている法案です。', enriched: 'ai' as const };
  assert.equal(liveHand(early, aiBill), early);
  // 経過のページが一覧より遅れて、衆議院の議決がまだ説明に無くても、一覧が「参議院で審議中」と言えば、人が書いた「衆議院で審議中」は前のまま
  const lagging = billOn(stageOf('tax', 3, '参議院で審議中'), { summary: '内閣提出の法案です。10月9日に提出されました。いまは参議院で審議中です。' });
  assert.equal(liveHand(late, lagging).title, lagging.title);
  assert.deepEqual(handsBehind([late], [lagging]).map(h => h.id), ['curated:vat']);
});

test('人が書いた動きと法案の関係（handGap）：法案の審議が止まったのに、人が書いた段階がそう言っていなければ、前のまま（最初に見る）', () => {
  for (const label of ['撤回', '本院議了', '参議院議了', '審議未了', '否決', '議決不要']) {
    assert.equal(handGap(handOn(), stageOf('tax', 3, label)), 'behind', label);
    assert.equal(handGap(handOn({ stage: stageOf('tax', 4) }), stageOf('tax', 3, label)), 'behind', `人が「成立」と書いていても（位置は先でも）：${label}`);
    assert.equal(handGap(handOn({ stage: stageOf('tax', 3, label) }), stageOf('tax', 3, label)), 'level', `人が書いた段階も、そう言っている：${label}`);
  }
  // 国会が閉じているあいだの「閉会中審査」は、止まったことを表すことばではない
  assert.equal(handGap(handOn(), stageOf('tax', 3, '衆議院で閉会中審査')), 'level');
});

test('人が書いた動きと法案の関係（handGap）：人が、審議が止まったと書いたのに、法案はもう成立・公布・施行まで進んだなら、前のまま', () => {
  for (const label of ['撤回', '審議未了', '否決']) {
    const stopped = handOn({ title: `選挙制度を見直す法案、${label}`, stage: stageOf('law', 2, label) });
    for (const live of [stageOf('law', 3), stageOf('law', 4), stageOf('law', 5)]) {
      // 前は、人が「止まった」と書けば、法案がどこまで進んでも先に進んでいるとし、成立した法案を「否決」のまま並べていた
      assert.equal(handGap(stopped, live), 'behind', `${label}／${live.label}`);
      assert.equal(liveHand(stopped, billOn(live)).title, billOn(live).title, `${label}／${live.label}`);
    }
  }
});

test('人が書いた動きと法案の関係（handGap）：人が、審議が止まったと書いたのに、法案の集めた経過はまだ止まっていなければ、先に進んでいる（人が書いたまま）', () => {
  for (const label of ['撤回', '本院議了', '参議院議了', '審議未了', '否決', '議決不要']) {
    const stopped = handOn({ title: `選挙制度を見直す法案、${label}`, stage: stageOf('tax', 3, label), qa: { what: '何が', who: 'だれに', when: 'いつから' } });
    for (const live of [stageOf('tax', 3, '衆議院で審議中'), stageOf('tax', 3, '参議院で閉会中審査'), stageOf('tax', 3)]) {
      assert.equal(handGap(stopped, live), 'ahead', `${label}／${live.label}`);
      // 前は、並んでいるとして、題が「撤回」と言うのに、段階を「衆議院で審議中」にしていた
      assert.equal(liveHand(stopped, billOn(live)), stopped, `${label}／${live.label}`);
    }
    assert.deepEqual(handsBehind([stopped], [billOn(stageOf('tax', 3, '衆議院で審議中'))]), [], label);
  }
});

test('人が書いた動きの写し（liveHand）：並んでいれば段階だけを合わせ、先に進んでいれば人が書いたまま、前のままなら法案の文にして、前の状態のために書いた欄を外す', () => {
  // 人が、前の状態（国会で審議中）を前提に書いた欄をすべて持つ動き
  const earlier = {
    amount: '年5兆円', deadline: '2026-12-18', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' },
    docs: [{ title: '法律案の概要', url: 'https://www.mof.go.jp/gaiyo.pdf', kind: 'pdf' as const }], docsChecked: '2026-11-07T00:00:00.000Z',
    points: [{ text: '点', doc: 0, page: 1, quote: '元の文' }], pointsChecked: '2026-11-08T00:00:00.000Z'
  };
  const hand = handOn(earlier);
  // 並んでいる：人が書いた文と欄はそのまま、段階だけを法案の実際の経過に（法案は、衆議院で可決されて参議院へ）
  const moving = billOn(stageOf('tax', 3, '参議院で審議中'), { summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' });
  assert.deepEqual(liveHand(hand, moving), { ...hand, stage: moving.stage });
  // 人が「成立」と書いた法案が公布された：人が書いた文と欄は残り、段階は公布に
  const enacted = handOn({ ...earlier, title: '消費税率を下げる法律が成立', stage: stageOf('tax', 4) });
  const promulgated = billOn(stageOf('tax', 4, '公布'), { title: '消費税法', originalTitle: '消費税法案', date: '2026-12-21', summary: '内閣提出の法案です。12月21日に公布されました（法律第99号）。' });
  assert.deepEqual(liveHand(enacted, promulgated), { ...enacted, stage: promulgated.stage });
  // 先に進んでいる：人が書いたまま。段階も、法案の手前の段階にしない（前は、題「…が施行」に、段階「公布」を付けていた）
  const inForce = handOn({ ...earlier, title: '消費税率を下げる法律が施行', stage: stageOf('tax', 5) });
  assert.equal(liveHand(inForce, promulgated), inForce);
  assert.equal(liveHand(enacted, moving), enacted, '収集が遅れているあいだも、人が書いた「成立」のまま（前は、題「…が成立」に、段階「参議院で審議中」を付けていた）');
  // 前のまま：法案の集めた題・日付・説明・段階と、その書き手の印。ID・リンク・種類・分野・重要度・発表元・最初に見つけた日時は、人が書いたまま。
  // 前の状態のために書いた欄（何が／だれに／いつから・金額・締切・資料・ポイントと、それを確かめた日時）は、どれも出さない
  const done = billOn(stageOf('tax', 4), { title: '消費税法', originalTitle: '消費税法案', date: '2026-12-14', summary: '内閣提出の法案です。12月14日に参議院で可決されました。' });
  assert.deepEqual(liveHand(hand, done), {
    id: 'curated:vat', sourceId: 'curated', type: 'tax', theme: 'other', importance: 92, ministry: '財務省', firstSeen: hand.firstSeen, links: hand.links,
    title: '消費税法', originalTitle: '消費税法案', date: '2026-12-14', summary: done.summary, stage: done.stage, enriched: 'rules'
  });
  // 同じ国会審議の中で、院が前のままのときも、法案の文に
  const stale = handOn({ ...earlier, title: '消費税率を下げる法案、衆議院で審議中' });
  assert.deepEqual([liveHand(stale, moving).title, liveHand(stale, moving).summary, liveHand(stale, moving).stage, 'qa' in liveHand(stale, moving), 'deadline' in liveHand(stale, moving)], [moving.title, moving.summary, moving.stage, false, false]);
  // 法案の題がもとの題のまま（originalTitle が無い）なら、人が書いた動きの originalTitle も残さない
  assert.equal('originalTitle' in liveHand(handOn({ originalTitle: '人が控えたもとの題' }), billOn(stageOf('tax', 4))), false);
  // 法案の項目が無い・法案に段階が無いときは、人が書いたまま
  assert.equal(liveHand(hand, undefined), hand);
  assert.equal(liveHand(hand, { ...done, stage: undefined }), hand);
});

test('人が書いた動きの知らせ（handsBehind）：挙げるのは、前のままの動きだけ。並んでいる動き・先に進んでいる動きは挙げない', () => {
  const page = (n: string) => `https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/${n}.htm`;
  const on = (n: string, over: Partial<UpdateItem>) => handOn({ id: `curated:${n}`, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  const billAt = (n: string, stage: Stage, over: Partial<UpdateItem> = {}) => billOn(stage, { id: `gian:kaku-222-${n}`, links: [{ name: '衆議院 議案経過', url: page(n) }], ...over });
  /** 衆議院で可決されて、参議院で審議中の法案の説明 */
  const sent = { summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' };
  const curated = [
    on('1', { title: '国会審議と書いた法案', stage: stageOf('tax', 3) }),
    on('2', { title: '衆議院で審議中と書いた法案' }),
    on('3', { title: '成立と書いた法律', type: 'law', stage: stageOf('law', 3) }),
    on('4', { title: '施行と書いた法律', type: 'law', stage: stageOf('law', 5) }),
    on('5', { title: '法律の並びで公布と書いた、税の法律', type: 'law', stage: stageOf('law', 4) }),
    on('6', { title: '撤回された法案', stage: stageOf('tax', 3) }),
    on('7', { title: '国会審議と書いた、審議中の法案' }),
    // 最初のリンクが経過のページでない動き（2つ目のリンクで触れているだけ）と、法案の項目が無い動きは、比べない
    on('8', { title: '関連の法案に触れた動き', stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }, { name: '関連の法案', url: page('1') }] }),
    on('9', { title: '法案の項目が無い動き' })
  ];
  const bills = [
    billAt('1', stageOf('tax', 4)),
    billAt('2', stageOf('tax', 3, '参議院で審議中'), sent),
    billAt('3', stageOf('law', 4)),
    billAt('4', stageOf('law', 4)),
    billAt('5', stageOf('tax', 4, '公布')),
    billAt('6', stageOf('tax', 3, '撤回')),
    billAt('7', stageOf('tax', 3, '参議院で審議中'), sent)
  ];
  // 題の言う院のために前のままとした動き（2）は、段階の呼び名に、その院を添えて言う（「国会審議」は、法案の「参議院で審議中」より前ではないので、
  // そう言わないと、書き直すのが題だと分からない）
  assert.deepEqual(handsBehind(curated, bills), [
    { id: 'curated:1', title: '国会審議と書いた法案', own: '国会審議', live: '成立', bill: 'gian:kaku-222-1' },
    { id: 'curated:2', title: '衆議院で審議中と書いた法案', own: '国会審議・衆議院', live: '参議院で審議中', bill: 'gian:kaku-222-2' },
    { id: 'curated:6', title: '撤回された法案', own: '国会審議', live: '撤回', bill: 'gian:kaku-222-6' }
  ], '前は、同じ国会審議の中の院のちがい（2）を挙げず、成立と書いて公布された法律（3）と、法律の並びで公布と書いた税の法律（5）を挙げていた');
  // 呼び名が院を言うときは、呼び名だけ（呼び名そのものが、前の院を言っている）。略した院の名前の題も、院を添える
  const named = on('2', { title: '消費税の法案', stage: stageOf('tax', 3, '衆議院で審議中') });
  const short = on('2', { title: '消費税の法案、衆院で審議入り' });
  assert.deepEqual(handsBehind([named, short], [bills[1]!]).map(h => h.own), ['衆議院で審議中', '国会審議・衆議院']);
  // 挙げた動きだけが、一覧の写しで法案の文になる（知らせと写しは、同じ決まり）
  const copies = syncCurated([], curated, bills).items;
  assert.deepEqual(copies.filter(c => c.enriched === 'rules').map(c => c.id), ['curated:1', 'curated:2', 'curated:6']);
  assert.deepEqual(copies.filter(c => c.enriched === 'curated').map(c => [c.id, c.title, c.stage?.label]), [
    ['curated:3', '成立と書いた法律', '公布'], ['curated:4', '施行と書いた法律', '施行'], ['curated:5', '法律の並びで公布と書いた、税の法律', '公布'],
    ['curated:7', '国会審議と書いた、審議中の法案', '参議院で審議中'], ['curated:8', '関連の法案に触れた動き', '政府案'], ['curated:9', '法案の項目が無い動き', '国会審議']
  ]);
});

test('重ね合わせと当て直し：法案は、人が書いた動きごとに、最初のリンクで選ぶ。集めたばかりの一覧を当て直しても、写しは変わらない', () => {
  const bill = billOn(stageOf('tax', 4), { title: '消費税法', originalTitle: '消費税法案', date: '2026-11-24', summary: '内閣提出の法案です。11月24日に参議院で可決されました。' });
  const listed = item({ id: 'mof:a', date: '2026-11-24' });
  /** 集めて（mergeUpdates）、その一覧を、陰にした法案で当て直す（syncCurated。reclassify と同じ） */
  const collect = (curated: UpdateItem[]) => {
    const merged = mergeUpdates([], curated, [bill, listed], NOW);
    assert.deepEqual(merged.shadowed.map(s => s.bill.id), ['gian:kaku-222-1'], '法案そのものは、一覧に出さない');
    const again = syncCurated(merged.items, curated, merged.shadowed.map(s => s.bill));
    assert.deepEqual([again.changed.map(i => i.id), again.removed.map(i => i.id)], [[], []], '当て直しても、写しは変わらない（reclassify --check を通る）');
    assert.equal(again.items, merged.items);
    return new Map(merged.items.map(i => [i.id, i] as const));
  };
  // 同じ経過のページを最初のリンクにした動きが2つ：どちらも、法案の実際の経過に合わせる（前は、1つ目だけ）
  const first = handOn({ id: 'curated:vat', title: '消費税率を下げる法案、参議院で審議中', qa: { what: '何が', who: 'だれに', when: '成立すれば来年から' } });
  const second = handOn({ id: 'curated:vat-shien', title: '就業者への支援金の法案を審議', date: '2026-11-10' });
  const two = collect([first, second]);
  assert.deepEqual([two.get('curated:vat')!.title, two.get('curated:vat')!.stage?.label, 'qa' in two.get('curated:vat')!], ['消費税法', '成立', false]);
  assert.deepEqual([two.get('curated:vat-shien')!.title, two.get('curated:vat-shien')!.stage?.label], ['消費税法', '成立'], '前は、人が書いた「国会審議」のまま残り、当て直すと変わった');
  assert.deepEqual(handsBehind([first, second], [bill]).map(h => h.id), ['curated:vat', 'curated:vat-shien'], '知らせも、どちらも挙げる');
  // 並んでいる動きと、前のままの動きが、同じページを指す：それぞれの関係で決める
  const caughtUp = handOn({ id: 'curated:vat-shien', title: '支援金の法律が成立', stage: stageOf('tax', 4, '成立（12月公布の見込み）') });
  const mixed = collect([first, caughtUp]);
  assert.deepEqual([mixed.get('curated:vat')!.title, mixed.get('curated:vat-shien')!.title, mixed.get('curated:vat-shien')!.stage], ['消費税法', '支援金の法律が成立', bill.stage]);
  // 前に並ぶ動きが、同じページに2つ目のリンクで触れている：法案そのものを書いた動き（最初のリンクが経過のページ）を合わせ、触れているだけの動きは合わせない
  // （前は、法案を、触れているだけの動きのものと決めて、どの動きも合わせなかった）
  const cites = item({ id: 'curated:hosei', sourceId: 'curated', enriched: 'curated', type: 'budget', importance: 70, title: '補正予算と、関連の法案', stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei.html' }, { name: '関連の法案', url: PAGE }] });
  const cited = collect([cites, first]);
  assert.deepEqual(cited.get('curated:hosei'), cites, '触れているだけの動きは、人が書いたまま');
  assert.deepEqual([cited.get('curated:vat')!.title, cited.get('curated:vat')!.stage?.label], ['消費税法', '成立']);
  assert.equal(cited.has('gian:kaku-222-1'), false, '法案そのものを書いた動き（curated:vat）があるので、法案は一覧に出さない');
  assert.deepEqual(mergeUpdates([], [cites, first], [bill, listed], NOW).shadowed.map(s => [s.bill.id, s.curatedId]), [['gian:kaku-222-1', 'curated:vat']], '陰にした法案は、法案そのものを書いた動きのもの（前は、curated.json で先に並ぶ、触れているだけの動きのものとした）');
  // 先に進んでいる動き：集めても、当て直しても、人が書いたまま
  const ahead = handOn({ title: '消費税率を下げる法律が施行', stage: stageOf('tax', 5) });
  assert.deepEqual(collect([ahead]).get('curated:vat'), ahead);
  // 同じページを指す法案の項目が2つあれば、どちらの段でも、日付の新しいほう
  const older = billOn(stageOf('tax', 3, '参議院で審議中'), { id: 'gian:kaku-221-9', date: '2026-06-01' });
  const both = mergeUpdates([], [first], [older, bill], NOW);
  assert.equal(both.items.find(i => i.id === 'curated:vat')!.stage?.label, '成立');
  assert.deepEqual(syncCurated(both.items, [first], both.shadowed.map(s => s.bill)).changed, []);
});

test('重ね合わせと当て直し：国会が替わって、経過のページのアドレスが変わった法案は、人が書いた動きの本文のリンクの番号で結ぶ。写しのリンクは、新しいページにする', () => {
  // 引き継がれた法案（第221回国会の衆法第7号）の経過のページは、前の国会の一覧と、次の国会の一覧で、アドレスがちがう。本文のページの番号（g22105007）は同じ。
  // 前は、アドレスだけで探していたので、人が書いた中身が法案の記録と離れ、同じ法案が、題だけの行としてもう1つ並んだ
  const GIAN = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/';
  const [OLD, NEW] = [`${GIAN}keika/1DE2DBE.htm`, `${GIAN}keika/1DE9999.htm`];
  const hand = handOn({
    id: 'curated:kogaku', type: 'law', title: '高額療養費の決め方の法律案', stage: memberStage('law', 0, '衆議院で閉会中審査'), qa: { what: '何が', who: 'だれに', when: 'いつから' },
    links: [{ name: '審議の経過', url: OLD }, { name: '法案の本文', url: `${GIAN}honbun/houan/g22105007.htm` }]
  });
  const billAt = (page: string, no: string, stage: Stage, over: Partial<UpdateItem> = {}) => billOn(stage, {
    id: `gian:shu-221-${no}`, type: 'law', ministry: '衆議院議員提出の法案', title: `第${no}号の法律案`, date: '2027-01-25', summary: '衆議院議員提出の法案です。1月25日に厚生労働委員会に付託されました。いまは衆議院で審議中です。',
    links: [{ name: '衆議院 議案経過', url: page }, { name: '法案の本文', url: `${GIAN}honbun/g22105${no.padStart(3, '0')}.htm` }], ...over
  });
  const debating = memberStage('law', 0, '衆議院で審議中');
  const [seven, seventy] = [billAt(NEW, '7', debating), billAt(`${GIAN}keika/1DE9998.htm`, '70', debating)];

  // 番号の読み方：回次（3桁）・種類（05 衆法・06 参法・09 閣法）・番号（3桁）。本文のリンクが無い動きと、最初のリンクが経過のページでない動きには、番号は無い
  const textAt = (text: string) => billNoOf(handOn({ links: [{ name: '審議の経過', url: OLD }, { name: '要綱', url: 'https://www.mhlw.go.jp/youkou.pdf' }, { name: '法案の本文', url: `${GIAN}honbun/${text}.htm` }] }));
  assert.deepEqual(['houan/g22105007', 'g22206009', 'houan/g22209005', 'houan/g22107001', 'youkou/g22105007'].map(textAt), ['gian:shu-221-7', 'gian:san-222-9', 'gian:kaku-222-5', undefined, undefined]);
  assert.deepEqual([handOn(), { ...hand, links: hand.links.slice(1) }].map(billNoOf), [undefined, undefined]);

  // 集めた回：法案は一覧に出さず、人が書いた文のまま、段階と、最初のリンクのアドレスを、いまのものにする（リンクの名前と、ほかのリンクは、書いたまま）
  const merged = mergeUpdates([], [hand], [seven, seventy], NOW);
  assert.deepEqual(merged.items.map(i => i.id).sort(), ['curated:kogaku', 'gian:shu-221-70'], '番号の似た法案（第70号）には結ばない');
  assert.deepEqual(merged.shadowed.map(s => [s.bill.id, s.curatedId]), [['gian:shu-221-7', 'curated:kogaku']]);
  const copy = merged.items.find(i => i.id === 'curated:kogaku')!;
  assert.deepEqual(copy, { ...hand, stage: debating, links: [{ name: '審議の経過', url: NEW }, hand.links[1]] });
  // 当て直し（reclassify）も、知らせ（handsBehind）も、案件も、同じ法案に結ぶ
  const hidden = merged.shadowed.map(s => s.bill);
  assert.deepEqual(syncCurated(merged.items, [hand], hidden).changed, []);
  assert.deepEqual(handsBehind([hand], hidden), []);
  const events = [{ date: '2026-04-20', at: 0, text: '提出' }, { date: '2027-01-25', at: 0, text: '衆議院の厚生労働委員会に付託' }];
  const gian: Record<string, BillState> = { 'gian:shu-221-7': { status: '衆議院で審議中', url: NEW, events, item: seven } };
  const matter = buildMatters({ items: merged.items, hidden: hiddenBills(gian), defs: [], gian, prev: [] }).matters.find(m => m.id === 'gian:shu-221-7')!;
  assert.deepEqual([matter.updateIds, matter.events.map(e => e.text)], [['gian:shu-221-7', 'curated:kogaku'], ['提出', '衆議院の厚生労働委員会に付託']]);

  // 成立したら、いままでどおり、集めた文にする（リンクは新しいページ）
  const passed = billAt(NEW, '7', memberStage('law', 1), { title: '第7号の法律', originalTitle: '第7号の法律案', date: '2027-04-09' });
  const done = mergeUpdates(merged.items, [hand], [passed], NOW).items.find(i => i.id === 'curated:kogaku')!;
  assert.deepEqual([done.title, done.stage?.label, done.qa, done.links[0]], ['第7号の法律', '成立', undefined, { name: '審議の経過', url: NEW }]);
  assert.deepEqual(handsBehind([hand], [passed]).map(h => [h.id, h.bill]), [['curated:kogaku', 'gian:shu-221-7']]);
  // 人が書いた段階が先に進んでいるときは、段階は書いたまま。リンクだけ、新しいページにする
  assert.deepEqual(liveHand({ ...hand, stage: memberStage('law', 3) }, seven), { ...hand, stage: memberStage('law', 3), links: copy.links });
  // 同じページのままなら、書いたまま（リンクも、もとのもの）
  assert.equal(liveHand({ ...hand, stage: memberStage('law', 3) }, billAt(OLD, '7', debating)).links, hand.links);

  // 本文のリンクが無い動きは、アドレスだけで探す（前と同じ：アドレスが変われば、法案は一覧に並ぶ）
  const bare = { ...hand, links: hand.links.slice(0, 1) };
  const apart = mergeUpdates([], [bare], [seven], NOW);
  assert.deepEqual([apart.items.map(i => i.id).sort(), apart.shadowed], [['curated:kogaku', 'gian:shu-221-7'], []]);
  // アドレスが合う法案があれば、番号より先に、それに結ぶ
  const both = mergeUpdates([], [hand], [seven, billAt(OLD, '70', debating)], NOW);
  assert.deepEqual(both.shadowed.map(s => s.bill.id), ['gian:shu-221-70']);
});

test('重ね合わせと案件：人が書いた動きが2つ目以降のリンクで法案の経過のページに触れているだけなら、法案はほかの法案と同じに扱い（残す期間のうちは一覧に出す）、議案の記録に項目を残さず、法案の案件は一覧の法案の行からたどれる', () => {
  // 人が書いた予算の動きが、参考として、関連の法案の経過のページを2つ目のリンクに付ける。前は、その法案を一覧から隠し（陰の法案）、
  // 法案の案件の関係する動きには、触れているだけの動きを入れないので、案件の updateIds には一覧に無い法案の id しか残らず、
  // 政策の動きの一覧にも、さがすの動きの項目にも、法案の行が無く、一覧のどの行からも法案の案件を開けなかった
  const budget = item({
    id: 'curated:hosei', sourceId: 'curated', enriched: 'curated', type: 'budget', importance: 95, date: '2026-11-21', title: '第2次補正予算案を閣議決定', summary: '人が書いた要約です。',
    stage: stageOf('budget', 1), links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei.html' }, { name: '関連の法案', url: PAGE }]
  });
  const bill = billOn(stageOf('tax', 3, '参議院で審議中'), { summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' });
  const events = [{ date: '2026-10-09', at: 3, text: '提出' }, { date: '2026-11-06', at: 3, text: '衆議院で可決' }];
  /** 法案の案件（議案の記録に残した陰の法案も渡す：derive/run.ts の makeMatters と同じ） */
  const matterOf = (items: UpdateItem[], gian: Record<string, BillState>) => buildMatters({ items, hidden: hiddenBills(gian), defs: [], gian, prev: [] }).matters.find(m => m.id === bill.id);

  // 法案を集めた回：法案は一覧に出し（新しく加わったものに数え、保管用ファイルにも書く）、陰にしない。人が書いた動きは、人が書いたまま
  const merged = mergeUpdates([], [budget], [bill], NOW);
  assert.deepEqual(merged.items.map(i => i.id), ['curated:hosei', 'gian:kaku-222-1']);
  assert.equal(merged.items.find(i => i.id === 'curated:hosei'), budget);
  assert.deepEqual([merged.shadowed, merged.addedIds, merged.touched.map(t => t.id)], [[], ['gian:kaku-222-1'], ['gian:kaku-222-1']]);
  // 議案の記録には、法案の項目を残さない（陰の法案ではない）
  const gian: Record<string, BillState> = { [bill.id]: { status: '参議院で審議中', url: PAGE, events } };
  rememberBills(gian, merged.items, merged.shadowed);
  assert.equal(gian[bill.id]!.item, undefined);
  // 法案の案件の関係する動きは、一覧にある法案の行（触れているだけの動きは入れない）。画面は、一覧の行から案件を開く
  const m = matterOf(merged.items, gian)!;
  assert.deepEqual(m.updateIds, ['gian:kaku-222-1']);
  assert.ok(m.updateIds.every(id => merged.items.some(i => i.id === id)), '案件の関係する動きは、どれも一覧にある');
  // 当て直しても（reclassify）写しは変わらず、△の知らせにも挙げない（触れているだけの動きは、法案と比べない）
  assert.deepEqual(syncCurated(merged.items, [budget], [bill]).changed, []);
  assert.deepEqual(handsBehind([budget], [bill]), []);

  // 前の決まりで陰にして、議案の記録に項目を残した法案（前の回の一覧には無い）。collect は、記録の項目のうち一覧に無いものを、前回の分として重ねる
  // （cli.ts の hiddenBills）。法案の経過が変わらず収集分に来なくても、残す期間のうちなら、次の回に一覧へ戻し、記録の項目は消す（経過の出来事は残す）
  const before: Record<string, BillState> = { [bill.id]: { status: '参議院で審議中', url: PAGE, events, item: bill } };
  const latest = [budget];
  const held = hiddenBills(before).filter(h => !latest.some(i => i.id === h.id));
  const back = mergeUpdates([...latest, ...held], [budget], [], NOW);
  assert.deepEqual([back.items.map(i => i.id), back.shadowed], [['curated:hosei', 'gian:kaku-222-1'], []]);
  rememberBills(before, back.items, back.shadowed);
  assert.deepEqual([before[bill.id]!.item, before[bill.id]!.events], [undefined, events]);
  assert.deepEqual(matterOf(back.items, before)?.updateIds, ['gian:kaku-222-1']);

  // 残す期間（400日：KEEP_DAYS_BILL）を過ぎた法案は、前の決まりで陰にしていても、ほかの法案と同じに一覧へ戻さない。触れているだけの動きは、
  // 法案を残す理由にならない（陰の法案を、残す期間を過ぎても渡すのは、法案そのものを書いた動きの写しが、その法案に合わせるため）。
  // shadowed にも入らないので、記録の項目は消え（経過の出来事は残す）、法案の案件も、一覧から外れたほかの法案と同じに、もう組み立てない
  const old = { ...bill, date: '2025-10-01' };
  const stale: Record<string, BillState> = { [bill.id]: { status: '参議院で審議中', url: PAGE, events, item: old } };
  const gone = mergeUpdates([...latest, ...hiddenBills(stale)], [budget], [], NOW);
  assert.deepEqual([gone.items.map(i => i.id), gone.shadowed], [['curated:hosei'], []]);
  const plain = { ...budget, links: budget.links.slice(0, 1) };
  assert.deepEqual(mergeUpdates([plain, old], [plain], [], NOW).items.map(i => i.id), ['curated:hosei'], '法案に触れていない動きのときと同じ');
  assert.deepEqual(mergeUpdates([old], [handOn()], [], NOW).shadowed.map(s => s.bill.id), [bill.id], '法案そのものを書いた動きの陰の法案は、残す期間を過ぎても渡す');
  rememberBills(stale, gone.items, gone.shadowed);
  assert.deepEqual([stale[bill.id]!.item, stale[bill.id]!.events], [undefined, events]);
  assert.equal(matterOf(gone.items, stale), undefined);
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

/** 経過のページの形（項目と内容の2列の表）の HTML。欄の名前と値は、渡したもの */
const keikaPage = (keika: Record<string, string>): string => `<html><body><table>${Object.entries(keika).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table></body></html>`;

test('議案の成立の日：内閣が提出した法案でも、参議院に先に出したもの（参議院先議）は、参議院から先に審議した法案として読む', () => {
  // 参議院先議の閣法の経過のページの欄の形：参議院の受理の日が提出の日。衆議院の受理の日は、参議院の議決のあとに送られてきた日
  // （ふつうの閣法の、衆議院と参議院を入れかえた形。日付と委員会は、ここで仮に入れたもの）
  const sanFirst = {
    参議院議案受理年月日: '令和 8年11月 4日', '参議院付託年月日／参議院付託委員会': '令和 8年11月 6日／内閣', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決',
    衆議院議案受理年月日: '令和 8年11月20日', '衆議院付託年月日／衆議院付託委員会': '令和 8年11月24日／内閣', '衆議院審議終了年月日／衆議院審議結果': '令和 8年12月 4日／可決'
  };
  const cabinet = (keika: Record<string, string>, status: string) => billProgress(row({ title: '〇〇法の一部を改正する法律案', status }), keika, NOW);
  // 説明は、議決を日付の順に（参議院、衆議院）。成立させた議決は、あとから審議した衆議院の可決（前は「12月4日に衆議院で可決、11月20日に参議院で可決」）
  const done = cabinet(sanFirst, '成立');
  assert.deepEqual(done.events.map(e => [e.date, e.at, e.text]), [
    ['2026-11-04', 2, '提出'],
    ['2026-11-06', 2, '参議院の内閣委員会に付託'],
    ['2026-11-20', 2, '参議院で可決'],
    ['2026-11-24', 2, '衆議院の内閣委員会に付託'],
    ['2026-12-04', 3, '衆議院で可決し、成立']
  ]);
  assert.equal(done.item.summary, '内閣提出の法案です。11月4日に提出、11月20日に参議院で可決、12月4日に衆議院で可決されました。');
  assert.equal(done.item.date, '2026-12-04');
  // 両院が同じ日に議決したとき：成立の印は、あとから審議した衆議院の議決に付ける（前は、参議院の議決に付いた）
  const sameDay = { 参議院議案受理年月日: '令和 8年11月 4日', '参議院審議終了年月日／参議院審議結果': '令和 8年12月 4日／可決', 衆議院議案受理年月日: '令和 8年12月 4日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年12月 4日／可決' };
  assert.deepEqual(cabinet(sameDay, '成立').events.map(e => e.text), ['提出', '参議院で可決', '衆議院で可決し、成立']);
  // ふつうの閣法（衆議院から先）が同じ日に議決したときは、参議院の議決に
  const shuSameDay = { 衆議院議案受理年月日: '令和 8年11月 4日', '衆議院審議終了年月日／衆議院審議結果': '令和 8年12月 4日／可決', 参議院議案受理年月日: '令和 8年12月 4日', '参議院審議終了年月日／参議院審議結果': '令和 8年12月 4日／可決' };
  assert.deepEqual(cabinet(shuSameDay, '成立').events.map(e => e.text), ['提出', '衆議院で可決', '参議院で可決し、成立']);
  // 衆議院で審議しているあいだ：項目の日付は、参議院の議決の日（前は、参議院の議決を見ずに、付託の日の11月6日）
  const inLower = { 参議院議案受理年月日: '令和 8年11月 4日', '参議院付託年月日／参議院付託委員会': '令和 8年11月 6日／内閣', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決', 衆議院議案受理年月日: '令和 8年11月20日' };
  const moving = cabinet(inLower, '衆議院で審議中');
  assert.equal(moving.item.date, '2026-11-20');
  assert.equal(moving.item.summary, '内閣提出の法案です。11月4日に提出、11月20日に参議院で可決されました。いまは衆議院で審議中です。');
  assert.deepEqual(moving.events.map(e => e.text), ['提出', '参議院の内閣委員会に付託', '参議院で可決']);

  // 先に審議した院の読み方。参法は参議院、衆法は衆議院。閣法と、種類の分からない法案は、各院の受理の日と審議終了の日から
  const c = (date: string | null) => ({ date, note: '' });
  const first = (kind: string, shuRecv: string | null, shuEnd: string | null, sanRecv: string | null, sanEnd: string | null) => (upperHouseFirst(kind, { shuRecv: c(shuRecv), shuEnd: c(shuEnd), sanRecv: c(sanRecv), sanEnd: c(sanEnd) }) ? '参議院' : '衆議院');
  assert.deepEqual([first('参法', '2026-11-20', '2026-12-04', '2026-11-04', '2026-11-20'), first('衆法', '2026-11-04', '2026-11-20', '2026-11-20', '2026-12-04')], ['参議院', '衆議院']);
  assert.deepEqual([first('参法', null, null, null, null), first('衆法', null, null, '2026-11-04', null)], ['参議院', '衆議院'], '参法と衆法は、欄を見ない');
  for (const kind of ['閣法', '']) {
    // 閣法 第222回国会 1 の経過のページの欄（2026-12-18 の写し）：衆議院が10月9日に受理し11月6日に可決、参議院は11月6日に受理し12月14日に可決
    assert.equal(first(kind, '2026-10-09', '2026-11-06', '2026-11-06', '2026-12-14'), '衆議院', kind);
    assert.equal(first(kind, '2026-10-09', '2026-11-06', '2026-11-06', null), '衆議院', '参議院の受理の日は、衆議院から送られてきた日');
    assert.equal(first(kind, '2026-10-09', null, null, null), '衆議院', '衆議院だけが受理している');
    assert.equal(first(kind, '2026-11-20', '2026-12-04', '2026-11-04', '2026-11-20'), '参議院', '衆議院の受理の日は、参議院から送られてきた日');
    assert.equal(first(kind, '2026-11-20', null, '2026-11-04', '2026-11-20'), '参議院');
    assert.equal(first(kind, null, null, '2026-11-04', null), '参議院', '参議院だけが受理している');
    assert.equal(first(kind, '2026-11-10', null, '2026-11-04', null), '参議院', '受理の日の早いほう');
    assert.equal(first(kind, '2026-11-04', null, '2026-11-10', null), '衆議院');
    // 前の国会から持ち越した法案（どちらの院の受理の日も空）：審議終了の日から
    assert.equal(first(kind, null, null, null, '2026-11-20'), '参議院');
    assert.equal(first(kind, null, '2026-12-04', null, '2026-11-20'), '参議院');
    assert.equal(first(kind, null, '2026-11-20', null, '2026-12-04'), '衆議院');
    assert.equal(first(kind, null, '2026-11-20', null, null), '衆議院');
    assert.equal(first(kind, null, null, null, null), '衆議院');
    // 持ち越した法案を衆議院が可決し、参議院が受理した（参議院の受理の日は、送られてきた日）
    assert.equal(first(kind, null, '2026-11-20', '2026-11-20', null), '衆議院');
    // 持ち越した法案を参議院が可決し、衆議院が受理した（参議院の受理の日は前の国会のことで空。衆議院の受理の日は、参議院から送られてきた日）
    assert.equal(first(kind, '2026-11-20', null, null, '2026-11-20'), '参議院', '前は、衆議院');
    assert.equal(first(kind, '2026-11-25', '2026-12-04', null, '2026-11-20'), '参議院', '前は、衆議院');
    // 衆議院の受理の日が、参議院の議決より前なら、送られてきた日ではない（衆議院が先に受理した法案）
    assert.equal(first(kind, '2026-11-04', null, null, '2026-11-20'), '衆議院');
  }
});

test('議案の成立の日：前の国会から持ち越した閣法で、参議院に先に出したもの（参議院の受理の日が空で、衆議院の受理の日は参議院から送られてきた日）も、参議院から先に読む', () => {
  // 経過のページの欄の形（前の国会から持ち越した法案を、参議院が可決して衆議院へ送った。日付と委員会は、ここで仮に入れたもの）。
  // ふつうの閣法を持ち越したとき（衆議院の受理の日が空で、参議院の受理の日は衆議院から送られてきた日）の、衆議院と参議院を入れかえた形
  const carried = {
    '参議院付託年月日／参議院付託委員会': '令和 8年10月 5日／内閣', '参議院審議終了年月日／参議院審議結果': '令和 8年11月20日／可決',
    衆議院議案受理年月日: '令和 8年11月20日', '衆議院付託年月日／衆議院付託委員会': '令和 8年11月24日／内閣', '衆議院審議終了年月日／衆議院審議結果': '令和 8年12月 4日／可決'
  };
  const cabinet = (keika: Record<string, string>, status: string) => billProgress(row({ kaiji: '221', title: '〇〇法の一部を改正する法律案', status }), keika, NOW);
  // 前は、衆議院から先に審議した法案として読み、説明が「12月4日に衆議院で可決、11月20日に参議院で可決」と、日付の順にならなかった
  const done = cabinet(carried, '成立');
  assert.deepEqual(done.events.map(e => [e.date, e.text]), [
    ['2026-10-05', '内閣委員会に付託'],
    ['2026-11-20', '参議院で可決'],
    ['2026-11-24', '衆議院の内閣委員会に付託'],
    ['2026-12-04', '衆議院で可決し、成立']
  ]);
  assert.equal(done.item.summary, '内閣提出の法案です。10月5日に内閣委員会に付託、11月20日に参議院で可決、12月4日に衆議院で可決されました。');
  assert.equal(done.item.date, '2026-12-04');
  // 衆議院で審議しているあいだ：説明は参議院の可決まで
  const { '衆議院審議終了年月日／衆議院審議結果': _end, ...inLower } = carried;
  assert.equal(cabinet(inLower, '衆議院で審議中').item.summary, '内閣提出の法案です。10月5日に内閣委員会に付託、11月20日に参議院で可決されました。いまは衆議院で審議中です。');
  // 衆議院から先に審議した法案を持ち越したとき（衆議院の受理の日が空で、参議院の受理の日は衆議院から送られてきた日）は、いままでどおり衆議院から
  const other = (name: string) => name.replace(/衆議院|参議院/g, house => (house === '衆議院' ? '参議院' : '衆議院'));
  const lowerFirst = Object.fromEntries(Object.entries(carried).map(([k, v]) => [other(k), v]));
  const mirror = cabinet(lowerFirst, '成立');
  assert.deepEqual(mirror.events.map(e => [e.date, e.text]), [
    ['2026-10-05', '内閣委員会に付託'],
    ['2026-11-20', '衆議院で可決'],
    ['2026-11-24', '参議院の内閣委員会に付託'],
    ['2026-12-04', '参議院で可決し、成立']
  ]);
});

test('議案：成立した法案は、一覧が変わっていなくても、公布を記録するまで経過を読み直す。成立させた議決の日が載ったら、項目の日付もその日にする', async () => {
  const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
  const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE374A.htm';
  const ID = 'gian:shu-222-2';
  const sjisHtml = { 'content-type': 'text/html; charset=Shift_JIS' };
  const calls: string[] = [];
  const state: CollectorState = { http: {}, seen: {}, gian: {} };
  // 一覧の「衆法 222 2 成立」の経過のページ。あとから書き足される（はじめは、衆議院の議決と参議院の委員会への付託まで：記録したときの形）
  let page = ENACTED_AS_RECORDED;
  let clock = Date.parse('2026-12-04T00:00:00Z');
  const http = new PoliteClient({
    userAgent: 'yukue-collector/0.1 (test)', minIntervalMs: 0, timeoutMs: 5000, state: state.http, sleep: async () => {}, now: () => clock,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) return new Response('User-agent: *\nDisallow:\n');
      calls.push(url);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url === LIST) return headers['if-none-match'] === '"v1"' ? new Response(null, { status: 304 }) : new Response(bytes('shugiin-list.html'), { headers: { ...sjisHtml, etag: '"v1"' } });
      if (url === PAGE) return new Response(keikaPage(page), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      // 一覧のもう1本の成立した法案（閣法 222 2）は、公布まで載ったページ。ほかの法案は、審議中のページ
      return new Response(bytes(url.endsWith('/keika/1DE3442.htm') ? 'shugiin-keika-promulgated.html' : 'shugiin-keika-pending.html'), { headers: sjisHtml });
    }) as typeof fetch
  });
  /** その日（日本時間の朝）に集める */
  const collect = (day: string) => {
    calls.length = 0;
    const now = new Date(`${day}T00:00:00Z`);
    clock = now.getTime();
    return shugiinSource().run({ http, now, state, log: () => {} }).then(r => ({ r, now }));
  };
  const mine = (items: UpdateItem[]) => items.find(i => i.id === ID)!;

  // 12月4日：一覧は「成立」、経過のページには参議院の議決がまだ無い。項目の日付は衆議院の議決の日で、説明は、成立した日が記録に無いと言う
  const first = await collect('2026-12-04');
  const stored = mergeUpdates([], [], first.r.items, first.now).items;
  assert.deepEqual([mine(stored).date, mine(stored).stage?.label, mine(stored).summary.endsWith(UNDATED)], ['2026-12-01', '成立', true]);
  assert.equal(state.gian[ID].passedSeen, '2026-12-04', '一覧が「成立」になったのを初めて見た日を記録する');
  assert.deepEqual([...followUpBills(state.gian, '2026-12-04')], [ID], '公布まで載っている法案（閣法 222 2）は、読み直さない');

  // 12月10日：経過のページに参議院の議決（12月9日）が載った。公布はまだ
  page = { ...ENACTED, '公布年月日／法律番号': ' ／' };
  const second = await collect('2026-12-10');
  assert.deepEqual(calls, [LIST, PAGE], '一覧は条件なしで受け取り、その法案の経過だけを読み直す');
  assert.deepEqual(second.r.items.map(i => i.id), [ID]);
  assert.deepEqual(state.gian[ID].events?.slice(-2).map(e => [e.date, e.text]), [['2026-12-03', '参議院の災害対策及び東日本大震災復興特別委員会に付託'], ['2026-12-09', '参議院で可決し、成立']]);
  const merged = mergeUpdates(stored, [], second.r.items, second.now);
  assert.deepEqual([mine(merged.items).date, mine(merged.items).stage?.label], ['2026-12-09', '成立'], '題と段階は同じでも、項目の日付は、成立させた議決の日になる（前は、衆議院の議決の日のまま）');
  assert.equal(mine(merged.items).summary, '衆議院議員提出の法案です。11月26日に提出、12月1日に衆議院で可決、12月9日に参議院で可決されました。');
  assert.deepEqual(merged.touched.map(t => t.id), [ID], '保管用ファイルにも書く');
  // AIが整えた項目でも、日付が変わったら、集め直した項目に入れかえる（AIの文は、衆議院の議決までのことを言っている）
  const ai: UpdateItem = { ...mine(stored), title: 'やさしい題', summary: 'AIが書いた説明です。', enriched: 'ai' };
  const rewritten = mine(mergeUpdates(stored.map(i => (i.id === ID ? ai : i)), [], second.r.items, second.now).items);
  assert.deepEqual([rewritten.date, rewritten.enriched, rewritten.summary], ['2026-12-09', 'rules', mine(merged.items).summary]);
  // 成立の日を記録できても、公布を記録するまでは読み直しつづける（前は、ここで読み直すのをやめ、公布の日と法律の番号を記録しなかった）
  assert.deepEqual([...followUpBills(state.gian, '2026-12-10')], [ID]);
  assert.equal(state.gian[ID].passedSeen, '2026-12-04', '初めて見た日は、読み直しても変えない');

  // 12月11日：ページは変わっていない。読み直すが、項目は前のまま（触った項目にも入れない）
  const third = await collect('2026-12-11');
  assert.deepEqual(calls, [LIST, PAGE]);
  const kept = mergeUpdates(merged.items, [], third.r.items, third.now);
  assert.deepEqual([mine(kept.items).date, kept.touched.length], ['2026-12-09', 0]);

  // 12月17日：公布（12月16日、法律第95号）が載った。公布を記録したら、読み直すのをやめる
  page = ENACTED;
  const fourth = await collect('2026-12-17');
  assert.deepEqual(calls, [LIST, PAGE]);
  assert.deepEqual(state.gian[ID].events?.slice(-2).map(e => [e.date, e.text]), [['2026-12-09', '参議院で可決し、成立'], ['2026-12-16', '公布（法律第95号）']]);
  const promulgated = mine(mergeUpdates(kept.items, [], fourth.r.items, fourth.now).items);
  assert.deepEqual([promulgated.date, promulgated.stage?.label], ['2026-12-16', '公布']);
  assert.match(promulgated.summary, /12月16日に公布されました（法律第95号）。$/);
  assert.deepEqual([...followUpBills(state.gian, '2026-12-17')], []);
  // そのあとは、ふだんどおり（一覧が変わっていなければ何もしない）
  assert.deepEqual((await collect('2026-12-18')).r, { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
});

test('議案：成立した法案の経過を読み直すのは、一覧が「成立」になったのを初めて見た日から45日まで（その日を持たない記録は、いちばん新しい出来事の日から）', () => {
  const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  assert.equal(FOLLOW_UP_DAYS, 45);
  // 閣法 第222回国会 1 の記録（2026-12-18 の保存データ）：成立させた議決（12月14日）まで。公布はまだ
  const voted = [
    { date: '2026-10-09', at: 3, text: '提出' },
    { date: '2026-10-20', at: 3, text: '衆議院の財務金融委員会に付託' },
    { date: '2026-11-06', at: 3, text: '衆議院で可決' },
    { date: '2026-11-11', at: 3, text: '参議院の消費税・支援金法案に関する特別委員会に付託' },
    { date: '2026-12-14', at: 4, text: '参議院で可決し、成立' }
  ];
  const followed = (g: Partial<BillState>, today: string, seen?: Record<string, string>) => [...followUpBills({ x: { status: '成立', url: PAGE, events: voted, ...g } }, today, seen)].length === 1;
  // いちばん新しい出来事（12月14日）から40日・60日たっていても、「成立」を初めて見たのが5日前なら、読み直す
  assert.equal(followed({ passedSeen: '2027-01-18' }, '2027-01-23'), true);
  assert.equal(followed({ passedSeen: '2027-02-07' }, '2027-02-12'), true, 'いちばん新しい出来事から45日を過ぎていても');
  // 初めて見た日から45日まで。46日めからは読み直さない（いちばん新しい出来事が、まだ新しくても）
  assert.equal(followed({ passedSeen: '2026-12-15' }, '2027-01-29'), true);
  assert.equal(followed({ passedSeen: '2026-12-15' }, '2027-01-30'), false);
  assert.equal(followed({ passedSeen: '2026-11-01' }, '2026-12-17'), false, 'いちばん新しい出来事（12月14日）は3日前でも、初めて見た日から46日');
  // 初めて見た日を持たない記録（この欄を持つ前に「成立」と記録した法案）：いちばん新しい出来事の日（12月14日）から45日まで
  assert.equal(followed({}, '2027-01-28'), true);
  assert.equal(followed({}, '2027-01-29'), false);
  // 読み直すのは、成立した法案で、公布か、成立させた議決が、記録に無いもの
  const day = '2026-12-20';
  const promulgated = [...voted, { date: '2026-12-18', at: 4, text: '公布（法律第96号）' }];
  assert.equal(followed({}, day), true, '成立させた議決はあるが、公布が無い');
  assert.equal(followed({ events: voted.slice(0, 4) }, day), true, '成立させた議決が無い');
  assert.equal(followed({ events: promulgated }, day), false, '公布まで記録した');
  // 公布はあるが、成立させた議決が無い（参議院が修正して回付した法案の「成立」の行。衆議院の同意は、もう1つの行の経過のページにある）
  assert.equal(followed({ events: [...voted.slice(0, 4), { date: '2026-12-14', at: 3, text: '参議院で修正' }, { date: '2026-12-18', at: 4, text: '公布（法律第96号）' }] }, day), true);
  assert.equal(followed({ status: '参議院で審議中', events: voted.slice(0, 4) }, day), false, '成立していない法案は、ふだんどおり');
  assert.equal(followed({ events: [] }, day), false, '出来事を1つも記録していない法案は、読み直さない');
  assert.equal(followed({ events: [], passedSeen: day }, day), false, '「成立」を初めて見たのがきょうでも、出来事を1つも記録していなければ読み直さない');
  const { url: _url, ...noUrl } = { status: '成立', url: PAGE, events: voted };
  assert.deepEqual([...followUpBills({ x: noUrl }, day)], [], '経過のページのURLを記録していない法案は、読み直せない');
  // 一覧から外れた印（gian-gone）のある法案は、読み直さない
  assert.equal(followed({}, day, { [`gian-gone:${PAGE}`]: '2026-12-19T00:00:00.000Z' }), false);
  assert.equal(followed({}, day, { 'gian-gone:https://www.shugiin.go.jp/other.htm': '2026-12-19T00:00:00.000Z' }), true);
});

test('議案：一覧では成立のまま公布を記録していない法案は、一覧が変わっていなくても、公布を記録できるまで1日に1回経過を読み直す（45日まで）', async () => {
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
  /** その時刻に集めるとしたら、経過を読む法案（読み直しつづける法案のうち、その回に読むもの） */
  const due = (at: string) => [...dueBills(followUpBills(state.gian, '2026-12-06', state.seen), state, new Date(at))];
  assert.deepEqual(texts()?.slice(-1), ['2026-12-02 参議院で可決し、成立']);
  assert.deepEqual(due('2026-12-05T10:06:00Z'), [], '読んでから20時間たつまでは読み直さない');
  // 12時間あと（次の収集）：まだ読み直さない。一覧が変わっていなければ、何もしない
  assert.deepEqual(await run('2026-12-05T10:06:00Z'), { items: [], fetched: 0, unchanged: true });
  assert.deepEqual(calls, [LIST]);
  // 一覧の行を1つずつ見直す回（前の回にほかの法案の経過を読めず、一覧の記録を消したあとなど）でも、同じ：公布だけを待つ法案は、まだ読まない
  delete state.http[LIST];
  await run('2026-12-05T10:06:00Z');
  assert.deepEqual(calls, [LIST]);
  // 1日あと：一覧は変わっていなくても、その法案の経過だけを読み直す。公布はまだ
  assert.deepEqual(due('2026-12-05T22:06:00Z'), ['gian:kaku-222-2']);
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
});

test('議案：読み直しつづける法案のうち、この回に経過を読むもの（dueBills）：公布だけを待つ法案は、前に読んでから20時間たっていれば。成立させた議決がまだ無い・前のページに日付が無かった・一覧に見当たらなかった法案は、実行のたびに', () => {
  const PAGE = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE3442.htm';
  const K = 'gian:kaku-222-2';
  const events = [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-10', at: 2, text: '衆議院で可決' }, { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' }];
  const READ = '2026-12-05T21:17:00.000Z';
  const due = (now: string, opts: { events?: BillState['events']; seen?: Record<string, string>; fetchedAt?: string | null } = {}) => {
    const http: CollectorState['http'] = opts.fetchedAt === null ? {} : { [PAGE]: { fetchedAt: opts.fetchedAt ?? READ } };
    return dueBills(new Set([K]), { gian: { [K]: { status: '成立', url: PAGE, events: opts.events ?? events } }, http, seen: opts.seen ?? {} }, new Date(now)).has(K);
  };
  assert.equal(PROMULGATION_RECHECK_HOURS, 20);
  // 定時の収集は1日に2回（世界時の21時17分と9時17分）：半日あとの回は読まず、1日あとの回に読む。始まりが前の日より少し早くても読む
  assert.equal(due('2026-12-06T09:17:00Z'), false);
  assert.equal(due('2026-12-06T17:16:59Z'), false);
  assert.equal(due('2026-12-06T17:17:00Z'), true);
  assert.equal(due('2026-12-06T21:05:00Z'), true);
  // 前に読んだ時刻の記録が無い・読めないときは読む
  assert.equal(due('2026-12-06T09:17:00Z', { fetchedAt: null }), true);
  assert.equal(due('2026-12-06T09:17:00Z', { fetchedAt: '読めない' }), true);
  // 成立させた議決を記録していない法案は、実行のたびに（成立の日を、なるべく早く記録する）
  assert.equal(due('2026-12-06T09:17:00Z', { events: events.slice(0, 2) }), true);
  // 前に読んだページに日付が1つも無かった法案と、前の回の一覧に見当たらなかった法案も、次の回にすぐ。ほかの法案・ほかのページの印では読まない
  assert.equal(due('2026-12-06T09:17:00Z', { seen: { [`gian-dateless:${K}:成立`]: READ } }), true);
  assert.equal(due('2026-12-06T09:17:00Z', { seen: { [`gian-missing:${PAGE}`]: READ } }), true);
  assert.equal(due('2026-12-06T09:17:00Z', { seen: { 'gian-dateless:gian:kaku-222-22:成立': READ, 'gian-missing:https://www.shugiin.go.jp/other.htm': READ } }), false);
  // 読み直しつづける法案でなければ、読まない
  assert.deepEqual([...dueBills(new Set(), { gian: { [K]: { status: '成立', url: PAGE, events } }, http: {}, seen: {} }, new Date('2026-12-06T09:17:00Z'))], []);
});
