import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Matter, MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { MEMBER_STAGES, STAGES, stageOf } from '../src/classify.ts';
import { BUDGET_SETTLEMENT, BUDGET_UNDERWAY, buildMatters, loadCuratedMatters, matterChanges, rewordMatters, syncCuratedMatters, type CuratedMatterDef } from '../src/derive/matters.ts';
import type { BillState } from '../src/sources/types.ts';
import { CABINET_BILL, CABINET_PROMULGATION, cabinetEvents } from '../src/sources/shugiin.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 30, enriched: 'rules', ...over
  };
}

const bill = (over: Partial<UpdateItem> & { id: string }) => item({
  sourceId: 'shugiin', type: 'law', theme: 'social', ministry: '内閣提出の法案', importance: 63,
  links: [{ name: '衆議院 議案経過', url: `https://www.shugiin.go.jp/keika/${over.id}.htm` }, { name: '法案の本文', url: `https://www.shugiin.go.jp/honbun/${over.id}.htm` }],
  ...over
});

const hosei: CuratedMatterDef = {
  id: 'm:hosei2', title: '第2次補正予算', type: 'budget', theme: 'whole',
  steps: ['編成を指示', '政府案を決定', '国会に提出', '成立', '執行', '決算'], cur: 0, top: true,
  links: [{ name: '首相官邸', url: 'https://www.kantei.go.jp/a.html' }],
  open: [{ q: '規模', s: '規模', at: 1, basis: 'silent' }],
  events: [{ date: '2026-11-24', at: 0, text: '編成を指示', updateId: 'curated:hosei2' }],
  match: { any: ['第[2２]次補正', '補正予算[（(]第[2２]号'], not: ['補助金'] },
  stageRules: [{ when: '成立', at: 3, advance: true }, { when: '国会に提出', at: 2, advance: true }, { when: '閣議決定', at: 1, advance: true }]
};

test('案件：国会の議案は、項目と同じIDで、段階・出来事・リンクを議案から組み立てる', () => {
  const pending = bill({ id: 'gian:kaku-222-21', date: '2026-11-16', stage: stageOf('law', 2, '参議院で審議中'), importance: 75, summary: '内閣提出の法案。10月23日に提出、11月10日に衆議院で可決。いまは参議院で審議中。' });
  const done = bill({ id: 'gian:kaku-222-14', date: '2026-11-20', importance: 78, stage: stageOf('law', 4, '公布'), summary: '内閣提出の法案。10月13日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布（法律第87号）。' });
  const quiet = bill({ id: 'gian:kaku-222-30', date: '2026-11-01', stage: stageOf('law', 2, '衆議院で審議中'), summary: '' });
  const gian: Record<string, BillState> = { 'gian:kaku-222-21': { status: '参議院で審議中', events: [{ date: '2026-10-23', at: 2, text: '提出' }, { date: '2026-11-16', at: 2, text: '参議院の法務委員会に付託' }] } };
  const { matters } = buildMatters({ items: [pending, done, quiet], hidden: [], defs: [], gian, prev: [] });
  assert.deepEqual(matters.map(m => m.id), ['gian:kaku-222-14', 'gian:kaku-222-21'], '出来事のない議案は出さない。新しい順');
  const [law, moving] = matters;
  assert.deepEqual([law.origin, law.cur, law.steps[law.cur], law.updatedAt, law.top], ['bill', 4, '公布', '2026-11-20', undefined]);
  assert.deepEqual(law.events.map(e => [e.date, e.at, e.text]), [['2026-10-13', 2, '提出'], ['2026-11-06', 2, '衆議院で可決'], ['2026-11-13', 3, '参議院で可決し、成立'], ['2026-11-20', 4, '公布（法律第87号）']], '記録がなければ、要約の文から読み戻す');
  assert.deepEqual([moving.top, moving.updateIds, moving.summary, moving.links.length], [true, ['gian:kaku-222-21'], pending.summary, 2]);
  assert.equal(moving.events[1].text, '参議院の法務委員会に付託', '記録があれば、そちらを使う');
});

test('案件：人が書いた動きの陰の法案は、実際の経過から組み立て、人が書いた動きも関係する動きに入れる（最初のリンクがその法案の経過のページの動きだけ）', () => {
  // 経過のページは、実際のリンクの形（人が書いた動きが法案そのものを書いたものかは、最初のリンクがこの形かで見る：store.ts の billPageOf）
  const KEIKA = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
  const hand = item({ id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, date: '2026-11-06', title: '人が書いた題', links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  const hidden = bill({ id: 'gian:kaku-222-1', type: 'tax', date: '2026-11-11', importance: 63, title: '消費税の法律案', stage: stageOf('tax', 3, '参議院で審議中'), summary: '内閣提出の法案。10月9日に提出、11月6日に衆議院で可決。いまは参議院で審議中。', links: [{ name: '衆議院 議案経過', url: KEIKA }] });
  // 2つ目のリンクで法案に触れているだけの動き（補正予算の動きが、関連の法案として経過のページを挙げる）
  const cites = item({ id: 'curated:hosei', sourceId: 'curated', enriched: 'curated', type: 'budget', importance: 99, date: '2026-11-24', title: '補正予算と、関連の法案', links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei.html' }, { name: '関連の法案', url: KEIKA }] });
  const { matters } = buildMatters({ items: [cites, hand], hidden: [hidden], defs: [], gian: {}, prev: [] });
  assert.equal(matters.length, 1);
  const m = matters[0];
  assert.deepEqual([m.id, m.title, m.type, m.steps[m.cur], m.top], ['gian:kaku-222-1', '消費税の法律案', 'tax', '国会審議', true], '重要度は人が書いた動きのほうも見る');
  assert.deepEqual(m.updateIds, ['gian:kaku-222-1', 'curated:vat'], '触れているだけの動きは入れない（前は、どのリンクで触れていても入れ、画面ではその動きから法案の案件を開いた）');
  assert.deepEqual(m.events.map(e => [e.at, e.text]), [[3, '提出'], [3, '衆議院で可決']]);
  // 触れているだけの動きの重要度は、案件の重要度に入れない（人が書いた動きが無ければ、法案の重要度だけで決める）
  assert.equal(buildMatters({ items: [cites], hidden: [hidden], defs: [], gian: {}, prev: [] }).matters[0]?.top, undefined);
  // 触れているだけの動きしか無ければ、収集（store.ts の mergeUpdates）は法案を陰にせず、一覧に出す（同じ法案の項目を、一覧の項目として渡す）。
  // 案件の関係する動きは、一覧にある法案の行（画面は、この行から案件を開く）。ここで確かめるのは buildMatters の動きの選び方だけで、
  // 法案を一覧に出すことは、derive-bills.test.ts の「重ね合わせと案件」が確かめる（前は法案を隠したので、updateIds には一覧に無い法案の id しか残らなかった）
  const [listed] = buildMatters({ items: [cites, hidden], hidden: [], defs: [], gian: {}, prev: [] }).matters;
  assert.deepEqual([listed?.id, listed?.updateIds, listed?.top], ['gian:kaku-222-1', ['gian:kaku-222-1'], undefined]);
});

test('案件：国会の議案の案件の説明は、議案の項目と同じいまの書き方にそろえ、その文から出来事を読み戻す（結果のことばが「可決」などでない法案、撤回した法案も）', () => {
  const m = (id: string, summary: string): Matter => ({ id, title: '〇〇法の一部を改正する法律案', type: 'law', theme: 'other', steps: stageOf('law', 2).steps, cur: 2, summary, events: [{ date: '2026-10-09', at: 2, text: '提出' }], links: [], updateIds: [id], origin: 'bill', updatedAt: '2026-11-06' });
  // です・ますにそろえた最初の書き方（どのことばにも「されました」「いまは…です。」）と、その前の書き方
  const closed = m('gian:kaku-222-5', '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査されました。いまは衆議院で閉会中審査です。');
  const withdrawn = m('gian:shu-221-28', '衆議院議員提出の法案。10月9日に提出。いまは撤回。');
  const fine = m('gian:kaku-222-1', '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決されました。いまは参議院で審議中です。');
  const { items, changed } = rewordMatters([closed, withdrawn, fine], [], {});
  assert.deepEqual(items.map(i => i.summary), [
    '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。',
    '衆議院議員提出の法案です。2026年10月9日（金）に提出されました。いまの状況は「撤回」です。',
    fine.summary
  ]);
  assert.deepEqual(changed.map(c => c.id), [closed.id, withdrawn.id], '書き方が変わった案件だけ');
  assert.deepEqual(rewordMatters(items, [], {}).changed, [], '2回かけても変わらない');
  // 記録がない議案は、いまの書き方の文から出来事を読み戻して案件を組み立てる
  const pending = bill({ id: 'gian:kaku-222-5', date: '2026-11-06', stage: stageOf('law', 2, '衆議院で閉会中審査'), summary: items[0].summary! });
  const { matters } = buildMatters({ items: [pending], hidden: [], defs: [], gian: {}, prev: [] });
  assert.deepEqual(matters.map(x => [x.id, x.summary, x.events.map(e => [e.date, e.at, e.text])]), [[pending.id, pending.summary, [['2026-10-09', 2, '提出'], ['2026-11-06', 2, '衆議院で閉会中審査']]]]);
});

test('案件：審議が止まった法案（否決して「本院議了」など）には、一覧の審議状況のことばを止まった印（stop）として付ける。動いている法案には付けない', () => {
  const rejected = bill({ id: 'gian:kaku-222-40', type: 'tax', date: '2026-11-06', importance: 80, stage: stageOf('tax', 3, '本院議了'), summary: '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で否決されました。いまの状況は「本院議了」です。' });
  const moving = bill({ id: 'gian:kaku-222-41', date: '2026-11-06', importance: 80, stage: stageOf('law', 2, '参議院で審議中'), summary: '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決されました。いまは参議院で審議中です。' });
  const done = bill({ id: 'gian:kaku-222-42', date: '2026-11-20', stage: stageOf('law', 4, '公布'), summary: '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決、11月13日（金）に参議院で可決、11月20日（金）に公布されました（法律第99号）。' });
  const { matters } = buildMatters({ items: [rejected, moving, done], hidden: [], defs: [], gian: {}, prev: [] });
  const by = new Map(matters.map(m => [m.id, m] as const));
  assert.deepEqual([by.get(rejected.id)?.stop, by.get(rejected.id)?.top], ['本院議了', undefined], '止まった法案は、ことばをそのまま。大事な動きにも入れない');
  assert.deepEqual(by.get(rejected.id)?.events.map(e => [e.at, e.text]), [[3, '提出'], [3, '衆議院で否決']]);
  assert.ok(!('stop' in by.get(moving.id)!), '動いている法案には印が無い');
  assert.ok(!('stop' in by.get(done.id)!), '公布した法律にも印が無い');
  for (const label of ['撤回', '審議未了', '否決', '廃案']) {
    const [m] = buildMatters({ items: [{ ...rejected, stage: stageOf('tax', 3, label) }], hidden: [], defs: [], gian: {}, prev: [] }).matters;
    assert.equal(m.stop, label, label);
  }
});

test('案件：参議院で審議を終えた「参議院議了」と「議決不要」も、止まった印。閉会中審査には、止まった印を付けない', () => {
  const at = (id: string, label: string, summary: string) => bill({ id, type: 'tax', ministry: '参議院議員提出の法案', date: '2026-12-14', importance: 80, stage: stageOf('tax', 3, label), summary });
  const rejected = at('gian:san-222-3', '参議院議了', '参議院議員提出の法案です。2026年11月11日（水）に提出、12月14日（月）に参議院で否決されました。いまの状況は「参議院議了」です。');
  const needless = at('gian:san-222-2', '議決不要', '参議院議員提出の法案です。2026年10月30日（金）に提出、12月14日（月）に参議院で議決不要となりました。いまの状況は「議決不要」です。');
  const shuClosed = at('gian:kaku-222-5', '衆議院で閉会中審査', '内閣提出の法案です。2026年10月9日（金）に提出、12月14日（月）に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。');
  const sanClosed = at('gian:kaku-222-6', '参議院で閉会中審査', '内閣提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で可決、12月14日（月）に参議院で閉会中審査となりました。いまの状況は「参議院で閉会中審査」です。');
  const by = new Map(buildMatters({ items: [rejected, needless, shuClosed, sanClosed], hidden: [], defs: [], gian: {}, prev: [] }).matters.map(m => [m.id, m] as const));
  assert.deepEqual([by.get(rejected.id)?.stop, by.get(rejected.id)?.top], ['参議院議了', undefined]);
  assert.deepEqual([by.get(needless.id)?.stop, by.get(needless.id)?.top], ['議決不要', undefined]);
  assert.deepEqual(by.get(needless.id)?.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '参議院で議決不要']], '議員の法案の並びの上に');
  for (const closed of [shuClosed, sanClosed]) assert.deepEqual([by.get(closed.id)?.stop, by.get(closed.id)?.top], [undefined, true], `${closed.stage?.label}：動いている`);
  // reclassify も、議案の記録の審議状況から同じ印を付ける（止まった法案の注目の印は外す）
  const stored = (id: string, top: boolean): Matter => ({ id, title: '法律案', type: 'tax', theme: 'other', steps: MEMBER_STAGES.tax, cur: 0, events: [{ date: '2026-11-11', at: 0, text: '提出' }], links: [], updateIds: [id], origin: 'bill', updatedAt: '2026-11-11', ...(top ? { top: true } : {}) });
  const gian: Record<string, BillState> = { 'gian:san-222-3': { status: '参議院議了', events: [] }, 'gian:san-222-2': { status: '議決不要', events: [] }, 'gian:kaku-222-5': { status: '衆議院で閉会中審査', events: [] }, 'gian:kaku-222-6': { status: '参議院で閉会中審査', events: [] } };
  const again = rewordMatters([stored('gian:san-222-3', true), stored('gian:san-222-2', false), { ...stored('gian:kaku-222-5', true), steps: STAGES.tax, cur: 3, events: [{ date: '2026-10-09', at: 3, text: '提出' }] }, { ...stored('gian:kaku-222-6', true), steps: STAGES.tax, cur: 3, events: [{ date: '2026-10-09', at: 3, text: '提出' }] }], [], gian);
  assert.deepEqual(again.items.map(m => [m.id, m.stop, m.top]), [['gian:san-222-3', '参議院議了', undefined], ['gian:san-222-2', '議決不要', undefined], ['gian:kaku-222-5', undefined, true], ['gian:kaku-222-6', undefined, true]]);
  assert.deepEqual(again.changed.map(m => m.id), ['gian:san-222-3', 'gian:san-222-2']);
});

test('案件：reclassify で変わった案件の、変わった欄の名前（コマンドの出力で言う）', () => {
  const base: Matter = { id: 'gian:san-222-3', title: '法律案', type: 'tax', theme: 'other', steps: STAGES.tax, cur: 3, summary: '説明です。', events: [{ date: '2026-11-11', at: 3, text: '提出' }], links: [], updateIds: [], origin: 'bill', updatedAt: '2026-11-11', top: true };
  assert.deepEqual(matterChanges(base, base), []);
  assert.deepEqual(matterChanges(base, { ...base, steps: MEMBER_STAGES.tax, cur: 0, events: [{ ...base.events[0]!, at: 0 }] }), ['段階の並び', '出来事の段階']);
  const { top: _top, ...untop } = base;
  assert.deepEqual(matterChanges(base, { ...untop, stop: '参議院議了' }), ['止まった印', '注目の印']);
  assert.deepEqual(matterChanges({ ...base, stop: '本院議了' }, base), ['止まった印'], '印を外したときも');
  assert.deepEqual(matterChanges(base, { ...base, summary: '説明が変わりました。' }), ['説明']);
  assert.deepEqual(matterChanges(base, { ...base, qa: { what: '何がです。', who: 'だれにです。', when: 'いつです。' } }), ['説明']);
  assert.deepEqual(matterChanges(base, { ...base, updatedAt: '2026-11-12' }), ['そのほかの欄']);
});

test('案件：議員が提出した法案（衆法・参法）は、閣議決定のない並び。前の並びのまま保存した項目や記録からも、いまの並びで組み立てる', () => {
  const member = bill({ id: 'gian:shu-222-1', type: 'tax', ministry: '衆議院議員提出の法案', date: '2026-11-06', stage: stageOf('tax', 3, '本院議了'), summary: '衆議院議員提出の法案です。2026年10月9日（金）に提出、11月6日（金）に衆議院で否決されました。いまの状況は「本院議了」です。' });
  const gian: Record<string, BillState> = { 'gian:shu-222-1': { status: '本院議了', events: [{ date: '2026-10-09', at: 3, text: '提出' }, { date: '2026-11-06', at: 3, text: '衆議院で否決' }] } };
  const [m] = buildMatters({ items: [member], hidden: [], defs: [], gian, prev: [] }).matters;
  assert.deepEqual([m.steps, m.cur, m.stop], [MEMBER_STAGES.tax, 0, '本院議了']);
  assert.ok(!m.steps.includes('閣議決定'));
  assert.deepEqual(m.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '衆議院で否決']]);
  const promulgated = bill({ id: 'gian:san-222-20', date: '2026-11-20', ministry: '参議院議員提出の法案', stage: stageOf('law', 4, '公布'), summary: '参議院議員提出の法案です。2026年10月9日（金）に提出、11月6日（金）に参議院で可決、11月13日（金）に衆議院で可決、11月20日（金）に公布されました（法律第99号）。' });
  const [law] = buildMatters({ items: [promulgated], hidden: [], defs: [], gian: {}, prev: [] }).matters;
  assert.deepEqual([law.steps, law.cur, law.events.map(e => e.at)], [MEMBER_STAGES.law, 2, [0, 0, 1, 2]]);
});

test('案件：reclassify は、議案の案件の止まった印を議案の記録の審議状況から付け直し、議員の法案の段階をいまの並びに置き直す（2回かけても変わらない）', () => {
  const m = (id: string, type: 'law' | 'tax', cur: number, events: Matter['events'], over: Partial<Matter> = {}): Matter => ({ id, title: '〇〇法の一部を改正する法律案', type, theme: 'other', steps: stageOf(type, cur).steps, cur, events, links: [], updateIds: [id], origin: 'bill', updatedAt: events[events.length - 1]!.date, ...over });
  const stopped = m('gian:shu-222-1', 'tax', 3, [{ date: '2026-10-09', at: 3, text: '提出' }, { date: '2026-11-06', at: 3, text: '衆議院で否決' }]);
  // 成立の印は、先に衆議院で可決したあとの、参議院の可決にだけ付く（片方の院の議決だけでは成立しない）
  const enacted = m('gian:shu-222-2', 'law', 4, [{ date: '2026-10-09', at: 2, text: '提出' }, { date: '2026-11-06', at: 2, text: '衆議院で可決' }, { date: '2026-11-13', at: 3, text: '参議院で可決し、成立' }, { date: '2026-11-20', at: 4, text: '公布（法律第81号）' }]);
  const cabinet = m('gian:kaku-222-8', 'law', 2, [{ date: '2026-10-09', at: 2, text: '提出' }], { stop: '撤回' });
  const unknown = m('gian:kaku-222-9', 'law', 2, [{ date: '2026-10-09', at: 2, text: '提出' }], { stop: '撤回' });
  const curated = { ...m('m:x', 'law', 2, [{ date: '2026-10-09', at: 2, text: '提出' }]), origin: 'curated' as const };
  const gian: Record<string, BillState> = { 'gian:shu-222-1': { status: '本院議了', events: [] }, 'gian:shu-222-2': { status: '成立', events: [] }, 'gian:kaku-222-8': { status: '参議院で審議中', events: [] } };
  const { items, changed } = rewordMatters([stopped, enacted, cabinet, unknown, curated], [], gian);
  const [s, e, c, u, k] = items;
  assert.deepEqual([s.steps, s.cur, s.stop, s.events.map(x => x.at)], [MEMBER_STAGES.tax, 0, '本院議了', [0, 0]]);
  assert.deepEqual([e.steps, e.cur, 'stop' in e, e.events.map(x => x.at)], [MEMBER_STAGES.law, 2, false, [0, 0, 1, 2]]);
  assert.deepEqual([c.steps, c.cur, 'stop' in c], [STAGES.law, 2, false], '閣法の並びはそのまま。動き出した法案の印は外す');
  assert.equal(u, unknown, '記録の無い議案の印には触らない');
  assert.equal(k, curated, '人が定義した案件には触らない');
  assert.deepEqual(changed.map(x => x.id), ['gian:shu-222-1', 'gian:shu-222-2', 'gian:kaku-222-8']);
  assert.deepEqual(rewordMatters(items, [], gian).changed, [], '2回かけても変わらない');
});

test('案件：人が定義した案件に、決まりに合う動きを出来事としてひも付け、段階を進める', () => {
  const items = [
    item({ id: 'curated:hosei2', sourceId: 'curated', enriched: 'curated', title: '第2次補正予算、首相が編成を指示', date: '2026-11-24' }),
    item({ id: 'mof:frame', title: '令和8年度補正予算（第2号）の概要', summary: '補正予算案を閣議決定しました。', date: '2026-12-10' }),
    item({ id: 'kantei:speech', title: '第2次補正予算について財政演説', summary: '国会に提出しました。', date: '2026-12-12' }),
    item({ id: 'mof:dup', title: '第2次補正予算の参考資料', date: '2026-12-12' }),
    item({ id: 'mof:dup2', title: '第2次補正予算の参考資料', date: '2026-12-12', links: [{ name: '財務省', url: 'https://www.mof.go.jp/other.html' }] }),
    item({ id: 'mof:noise', title: '第2次補正予算 説明会の開催', date: '2026-12-11', noise: true }),
    item({ id: 'jgrants:x', title: '第2次補正予算 ものづくり補助金', date: '2026-12-13' }),
    item({ id: 'mof:other', title: '令和9年度予算の建議', date: '2026-11-20' })
  ];
  const prevAi = { q: 'AIが書いた点', s: '点', at: 1, basis: 'silent' as const, by: 'ai' as const };
  const prev: Matter[] = [{ id: 'm:hosei2', title: '', type: 'budget', theme: 'whole', steps: hosei.steps, cur: 0, events: [{ date: '2026-11-24', at: 0, text: '編成を指示', updateId: 'curated:hosei2' }], open: [prevAi], links: [], updateIds: [], origin: 'curated', updatedAt: '2026-11-24' }];
  const { matters, fresh } = buildMatters({ items, hidden: [], defs: [hosei], gian: {}, prev });
  const m = matters[0];
  assert.equal(m.cur, 2, '「国会に提出」の決まりに合ったので、段階が進む');
  assert.deepEqual(m.events.map(e => [e.date, e.at, e.text, e.updateId]), [
    ['2026-11-24', 0, '編成を指示', 'curated:hosei2'],
    ['2026-12-10', 1, '令和8年度補正予算（第2号）の概要', 'mof:frame'],
    ['2026-12-12', 2, '第2次補正予算について財政演説', 'kantei:speech'],
    ['2026-12-12', 2, '第2次補正予算の参考資料', 'mof:dup']
  ], '人が書いた出来事と同じ動きは重ねない。同じ日の同じ題は1つに。定型の発表と「補助金」は入れない');
  assert.deepEqual(m.events[1].links, [{ name: '財務省', url: 'https://www.mof.go.jp/mof:frame.html' }]);
  assert.deepEqual(m.updateIds, ['kantei:speech', 'mof:dup', 'mof:dup2', 'mof:frame', 'curated:hosei2'], '新しい順、同じ日はIDの順');
  assert.deepEqual(m.open, [{ q: '規模', s: '規模', at: 1, basis: 'silent', by: 'curated' }, prevAi], '人が書いた点は by: curated。AIが書いた点は前回から引き継ぐ');
  assert.deepEqual([m.updatedAt, m.top, m.origin], ['2026-12-12', true, 'curated']);
  assert.deepEqual(fresh.get('m:hosei2')?.map(e => e.updateId), ['mof:frame', 'kantei:speech', 'mof:dup'], '前回なかった出来事');
});

test('案件：出来事のない案件は出さず、並びは新しい順・IDの順', () => {
  const quiet: CuratedMatterDef = { ...hosei, id: 'm:quiet', events: [], match: { any: ['当てはまらない言葉'] } };
  const a: CuratedMatterDef = { ...hosei, id: 'm:b', events: [{ date: '2026-11-01', at: 0, text: 'x' }], match: { any: ['当てはまらない言葉'] } };
  const b: CuratedMatterDef = { ...a, id: 'm:a' };
  const c: CuratedMatterDef = { ...a, id: 'm:c', events: [{ date: '2026-11-05', at: 0, text: 'y' }] };
  assert.deepEqual(buildMatters({ items: [], hidden: [], defs: [quiet, a, b, c], gian: {}, prev: [] }).matters.map(m => m.id), ['m:c', 'm:a', 'm:b']);
});

test('人が定義した案件の書きまちがいは、その案件だけを外して知らせる', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-matters-'));
  const file = join(dir, 'curated.json');
  writeFileSync(file, JSON.stringify({ items: [hosei, { ...hosei, id: 'x', cur: 9, match: { any: ['(壊れた'] } }] }));
  const r = loadCuratedMatters(file);
  assert.deepEqual(r.defs.map(d => d.id), ['m:hosei2']);
  assert.match(r.errors[0], /id は m: で始めて/);
  assert.match(r.errors[0], /cur が steps の範囲にありません/);
  assert.match(r.errors[0], /正規表現として読めません/);
});

test('案件の定義を直したら、組み立て直して一覧へ映す：直した欄・足した案件・消した案件。AIの「まだ決まっていないこと」と、変わらない案件はそのまま', () => {
  const law = bill({ id: 'gian:kaku-222-14', date: '2026-11-20', importance: 78, stage: stageOf('law', 4, '公布'), summary: '内閣提出の法案。10月13日に提出、11月20日に公布（法律第87号）。' });
  const items = [law, item({ id: 'curated:hosei2', sourceId: 'curated', enriched: 'curated', title: '第2次補正予算、首相が編成を指示' })];
  const gone: CuratedMatterDef = { ...hosei, id: 'm:gone', events: [{ date: '2026-12-01', at: 0, text: '前の案件' }], match: { any: ['当たらない'] } };
  const stored = buildMatters({ items, hidden: [], defs: [hosei, gone], gian: {}, prev: [] }).matters;
  const ai = { q: 'AIが見つけたこと', s: '時期', at: 1, basis: 'silent' as const, by: 'ai' as const };
  const withAi = stored.map(m => (m.id === 'm:hosei2' ? { ...m, open: [...m.open!, ai] } : m));
  // 定義が同じなら、何も変わらない（欄の並び順だけがちがっても、保存したまま）
  const turned = withAi.map(m => Object.fromEntries(Object.entries(m).reverse()) as unknown as Matter);
  const same = syncCuratedMatters(turned, [hosei, gone], items);
  assert.deepEqual([same.changed, same.added, same.removed, same.empty, same.moved], [[], [], [], [], false]);
  assert.ok(same.items.every((m, i) => m === turned[i]), '同じ案件は、保存したままのもの');
  // 直す・足す・消す
  const edited: CuratedMatterDef = {
    ...hosei, title: '第2次補正予算（直した題）', amount: '18兆円', next: { at: 1, when: '12月中旬', what: '政府案を閣議決定' }, links: [...hosei.links, { name: '財務省', url: 'https://www.mof.go.jp/b.html' }],
    open: [{ q: '国債の額', s: '国債', at: 1, basis: 'silent' }]
  };
  const extra: CuratedMatterDef = { ...hosei, id: 'm:r10-budget', title: '令和10年度予算', events: [{ date: '2026-12-10', at: 0, text: '⾦額の⽬安を発表' }], match: { any: ['令和10年度予算'] } };
  const silent: CuratedMatterDef = { ...hosei, id: 'm:silent', events: [], match: { any: ['当たらない'] } };
  const r = syncCuratedMatters(withAi, [edited, extra, silent], items);
  assert.deepEqual([r.changed.map(m => m.id), r.added.map(m => m.id), r.removed.map(m => m.id), r.empty.map(d => d.id)], [['m:hosei2'], ['m:r10-budget'], ['m:gone'], ['m:silent']]);
  const now = r.items.find(m => m.id === 'm:hosei2')!;
  assert.deepEqual([now.title, now.amount, now.next, now.links.length, now.open?.map(o => [o.q, o.by])], [edited.title, '18兆円', edited.next, 2, [['国債の額', 'curated'], ['AIが見つけたこと', 'ai']]]);
  assert.deepEqual(matterChanges(withAi.find(m => m.id === 'm:hosei2')!, now), ['題', '金額', '次の節目', 'まだ決まっていないこと', 'リンク']);
  assert.equal(r.items.find(m => m.id === 'm:r10-budget')!.events[0]!.text, '金額の目安を発表', '部首の字は、collect と同じく、ふつうの漢字にする');
  // collect と同じもの・同じ並びになる（collect は、前の案件を prev に渡して組み立てる）
  const collected = buildMatters({ items, hidden: [], defs: [edited, extra, silent], gian: {}, prev: withAi }).matters;
  assert.deepEqual(r.items.map(m => m.id), collected.map(m => m.id));
  assert.deepEqual(now, collected.find(m => m.id === 'm:hosei2'));
  assert.equal(r.items.find(m => m.id === law.id), withAi.find(m => m.id === law.id), '国会の議案の案件には触らない');
  // 並びだけがずれていても、知らせてそろえる
  const flipped = syncCuratedMatters([...withAi].reverse(), [hosei, gone], items);
  assert.deepEqual([flipped.moved, flipped.items.map(m => m.id)], [true, withAi.map(m => m.id)]);
});

test('reclassify：案件の定義を直すと --check が知らせ、動かすと一覧へ映る（matters コマンドと同じ中身）。読めない定義があるときは、案件に触らず失敗にする', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-matters-sync-'));
  mkdirSync(join(dir, 'updates'), { recursive: true });
  mkdirSync(join(dir, 'matters'), { recursive: true });
  const put = (file: string, v: unknown) => writeFileSync(join(dir, file), JSON.stringify(v));
  const matters = () => JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  put('updates/latest.json', { generatedAt: '2026-11-24T22:00:00.000Z', items: [item({ id: 'curated:hosei2', sourceId: 'curated', enriched: 'curated', title: '第2次補正予算、首相が編成を指示' })] } satisfies UpdatesFile);
  put('matters/curated.json', { items: [hosei] });
  assert.equal(run('matters').code, 0);
  assert.equal(run('reclassify').code, 0);
  assert.equal(run('reclassify', '--check').code, 0, '定義を直していなければ、合っている');
  const first = matters();
  // 題・次の節目を直し、案件を1つ足す
  const extra = { ...hosei, id: 'm:r10-budget', title: '令和10年度予算', events: [{ date: '2026-12-10', at: 0, text: '編成を指示' }], match: { any: ['令和10年度予算'] } };
  put('matters/curated.json', { items: [{ ...hosei, title: '直した題', next: { at: 1, when: '12月中旬', what: '政府案を閣議決定' } }, extra] });
  const check = run('reclassify', '--check');
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /案件の題・次の節目を、いまの定義と決まりに   直した題/);
  assert.match(check.out, /人が定義した案件（matters\/curated\.json）を、案件の一覧に足す   令和10年度予算/);
  assert.deepEqual(matters(), first, '--check では書き出さない');
  assert.equal(run('reclassify').code, 0);
  const synced = matters();
  assert.deepEqual(synced.items.map(m => [m.id, m.title]), [['m:r10-budget', '令和10年度予算'], ['m:hosei2', '直した題']]);
  assert.equal(synced.generatedAt, first.generatedAt, '一覧の作成日時は進めない');
  assert.equal(run('reclassify', '--check').code, 0);
  assert.equal(run('matters').code, 0);
  assert.deepEqual(matters().items, synced.items, 'matters コマンド（collect と同じ組み立て方）で作り直しても同じ');
  // 出来事が1つも無い定義（match に合う動きが無く、events も空）は、一覧に出ない。黙って落とさず、そう言う（書きまちがいではないので、失敗にはしない）
  put('matters/curated.json', { items: [{ ...hosei, title: '直した題', next: { at: 1, when: '12月中旬', what: '政府案を閣議決定' } }, extra, { ...extra, id: 'm:none', events: [], match: { any: ['どの動きにも無いことば'] } }] });
  const quiet = run('reclassify', '--check');
  assert.equal(quiet.code, 0, quiet.out);
  assert.match(quiet.out, /人が定義した案件 m:none は、出来事が1つも無いので、案件の一覧に出ません/);
  // 書きまちがいのある定義：人が定義した案件はどれも前のままにして、わけを言って失敗にする（読めない案件を一覧から外さず、
  // 読めた案件の題も説明も「何が変わる」も、書きかえない）
  put('matters/curated.json', { items: [{ ...hosei, title: 'もう一度直した題', summary: '直した説明。', qa: { what: '直した答え。', who: 'だれか', when: 'いつか' } }, { ...extra, cur: 9 }] });
  for (const args of [['--check'], []]) {
    const bad = run('reclassify', ...args);
    assert.equal(bad.code, 1, bad.out);
    assert.match(bad.out, /人が定義した案件（matters\/curated\.json）を読めませんでした: m:r10-budget: cur が steps の範囲にありません/);
    assert.deepEqual(matters().items, synced.items);
  }
});

test('matters コマンド：通信をせずに作り直し、--dry-run では書き出さない', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-matters-cli-'));
  mkdirSync(join(dir, 'updates'), { recursive: true });
  mkdirSync(join(dir, 'matters'), { recursive: true });
  const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [
    item({ id: 'curated:hosei2', sourceId: 'curated', enriched: 'curated', title: '第2次補正予算、首相が編成を指示' }),
    bill({ id: 'gian:kaku-222-14', date: '2026-11-20', importance: 78, stage: stageOf('law', 4, '公布'), summary: '内閣提出の法案。10月13日に提出、11月20日に公布（法律第87号）。' })
  ] };
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(latest));
  writeFileSync(join(dir, 'matters/curated.json'), JSON.stringify({ items: [hosei] }));
  const run = (args: string[]) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  const dry = run(['matters', '--dry-run']);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /案件 2件（国会の議案 1件、人が定義した案件 1件、うち注目 1件）/);
  assert.throws(() => readFileSync(join(dir, 'matters.json')));
  assert.equal(run(['matters']).status, 0);
  const written = JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  assert.deepEqual(written.items.map(m => m.id), ['m:hosei2', 'gian:kaku-222-14']);
});

test('予算の案件：成立を記録した予算は、成立した日から執行の段階。次の節目は決算（日付は作らない）', () => {
  const enacted: CuratedMatterDef = {
    ...hosei, id: 'm:hosei1', cur: 3, match: { any: ['補正予算[（(]第[1１]号'] }, stageRules: [{ when: '補正予算[（(]第[1１]号[）)]が成立', at: 3, advance: true }],
    events: [
      { date: '2026-06-03', at: 1, text: '補正予算案を閣議決定' },
      { date: '2026-06-05', at: 3, text: '政府案どおり成立', links: [{ name: '財務省', url: 'https://www.mof.go.jp/hosei1.html' }] }
    ]
  };
  const items = [
    item({ id: 'mof:after', title: '令和8年度補正予算（第1号）に係る事業の公募', date: '2026-07-01' }),
    item({ id: 'mof:before', title: '令和8年度補正予算（第1号）の説明資料', date: '2026-06-04' })
  ];
  const [m] = buildMatters({ items, hidden: [], defs: [enacted], gian: {}, prev: [] }).matters;
  assert.equal(m.steps[m.cur], '執行', '成立を記録した予算は、執行の段階');
  assert.deepEqual(m.events.map(e => [e.date, e.at, e.text]), [
    ['2026-06-03', 1, '補正予算案を閣議決定'],
    ['2026-06-04', 3, '令和8年度補正予算（第1号）の説明資料'],
    ['2026-06-05', 3, '政府案どおり成立'],
    ['2026-06-05', 4, BUDGET_UNDERWAY],
    ['2026-07-01', 4, '令和8年度補正予算（第1号）に係る事業の公募']
  ], '執行に入った日は、成立した日。決まりに合わない動きは、成立より前ならそのときの段階、成立した日より後なら執行');
  assert.deepEqual(m.events[3].links, [{ name: '財務省', url: 'https://www.mof.go.jp/hosei1.html' }], '執行に入った出来事には、成立の出来事の出典');
  assert.deepEqual(m.next, { at: 5, ...BUDGET_SETTLEMENT }, '次の節目は決算。時期は「年度の終了後」とだけ言う');
  assert.ok(!/\d/.test(`${m.next?.when}${m.next?.what}`), '決算の日付は作らない');
  // 成立の記録が無い予算・成立していない予算は、そのまま
  const pending = buildMatters({ items: [], hidden: [], defs: [hosei], gian: {}, prev: [] }).matters[0];
  assert.deepEqual([pending.cur, pending.next, pending.events.some(e => e.text === BUDGET_UNDERWAY)], [0, undefined, false]);
  const undated: CuratedMatterDef = { ...enacted, id: 'm:undated', events: [{ date: '2026-06', at: 3, text: '成立' }] };
  assert.equal(buildMatters({ items: [], hidden: [], defs: [undated], gian: {}, prev: [] }).matters[0].cur, 3, '成立の日付が分からなければ、執行に進めない');
  // 決まりで成立に進んだ予算も、その日から執行
  const byRule = buildMatters({ items: [item({ id: 'mof:pass', title: '令和8年度補正予算（第2号）が成立しました', date: '2026-12-20' })], hidden: [], defs: [hosei], gian: {}, prev: [] }).matters[0];
  assert.deepEqual([byRule.steps[byRule.cur], byRule.events.map(e => [e.date, e.at, e.text])], ['執行', [['2026-11-24', 0, '編成を指示'], ['2026-12-20', 3, '令和8年度補正予算（第2号）が成立しました'], ['2026-12-20', 4, BUDGET_UNDERWAY]]]);
  // 人が書いた次の節目が、執行より先を指していれば、そのまま
  const told = buildMatters({ items: [], hidden: [], defs: [{ ...enacted, next: { at: 5, when: '例年は翌年の11月', what: '決算を国会に提出' } }], gian: {}, prev: [] }).matters[0];
  assert.deepEqual(told.next, { at: 5, when: '例年は翌年の11月', what: '決算を国会に提出' });
});

test('予算の案件：reclassify も、成立を記録した予算を執行の段階にし、次の節目を決算にする（2回かけても変わらない）', () => {
  const stored: Matter = {
    id: 'm:r8-hosei1', title: '令和8年度 補正予算（第1号）', type: 'budget', theme: 'whole', steps: hosei.steps, cur: 3,
    events: [{ date: '2026-06-03', at: 1, text: '補正予算案を閣議決定' }, { date: '2026-06-05', at: 3, text: '政府案どおり成立' }],
    links: [], updateIds: [], origin: 'curated', updatedAt: '2026-06-05'
  };
  const { items, changed } = rewordMatters([stored], [], {});
  const [m] = items;
  assert.deepEqual([m.steps[m.cur], m.events.map(e => [e.date, e.at, e.text]), m.next, m.updatedAt], ['執行', [['2026-06-03', 1, '補正予算案を閣議決定'], ['2026-06-05', 3, '政府案どおり成立'], ['2026-06-05', 4, BUDGET_UNDERWAY]], { at: 5, ...BUDGET_SETTLEMENT }, '2026-06-05']);
  assert.deepEqual(changed.map(c => c.id), ['m:r8-hosei1']);
  assert.deepEqual(matterChanges(stored, m), ['段階の並び', '出来事の文', '出来事の段階', '次の節目']);
  assert.deepEqual(rewordMatters(items, [], {}).changed, [], '2回かけても変わらない');
  // すでに執行の段階にある案件も、次の節目を、いまの決算の言い方に付け直す（決算の言い方を直したとき、保存した案件にも行き渡る）。人が書いた先の節目があれば、それ
  const older: Matter = { ...m, next: { at: 5, when: '年度が終わったあと', what: '決算', note: BUDGET_SETTLEMENT.note } };
  const redone = rewordMatters([older], [], {});
  assert.deepEqual([redone.items[0].next, redone.changed.map(c => c.id), matterChanges(older, redone.items[0])], [{ at: 5, ...BUDGET_SETTLEMENT }, ['m:r8-hosei1'], ['次の節目']]);
  assert.equal(redone.items[0].events.filter(e => e.text === BUDGET_UNDERWAY).length, 1, '執行に入った出来事は、2つにしない');
  const toldNext = { at: 5, when: '例年は翌年の11月', what: '決算を国会に提出' };
  const toldDef: CuratedMatterDef = { ...hosei, id: 'm:r8-hosei1', cur: 3, next: toldNext, events: [{ date: '2026-06-05', at: 3, text: '政府案どおり成立' }] };
  assert.deepEqual(rewordMatters([older], [toldDef], {}).items[0].next, toldNext);
  // 手書きの定義があれば、成立した日は、定義に書いた成立の出来事か、成立の決まりに合った出来事の日（そのときの段階として成立に置いた動きの日ではない）
  const def: CuratedMatterDef = {
    ...hosei, id: 'm:r8-hosei1', cur: 3, match: { any: ['補正予算[（(]第[1１]号'] }, stageRules: [{ when: '補正予算[（(]第[1１]号[）)]が成立', at: 3, advance: true }],
    events: [{ date: '2026-06-05', at: 3, text: '政府案どおり成立' }]
  };
  const before = { date: '2026-06-04', at: 3, text: '令和8年度補正予算（第1号）の説明資料' };
  const withBefore: Matter = { ...stored, events: [stored.events[0]!, before, stored.events[1]!] };
  assert.deepEqual(rewordMatters([withBefore], [def], {}).items[0].events.filter(e => e.at === 4).map(e => e.date), ['2026-06-05'], '執行に入った日は、定義に書いた成立の日');
  const ruled: Matter = { ...withBefore, events: [stored.events[0]!, before, { date: '2026-06-06', at: 3, text: '令和8年度補正予算（第1号）が成立しました' }] };
  assert.deepEqual(rewordMatters([ruled], [{ ...def, events: [] }], {}).items[0].events.filter(e => e.at === 4).map(e => e.date), ['2026-06-06'], '決まりに合った出来事の日');
  const unknown = rewordMatters([{ ...withBefore, events: [stored.events[0]!, before] }], [{ ...def, events: [] }], {}).items[0];
  assert.equal(unknown.steps[unknown.cur], '成立', '成立した日が分からなければ、執行に進めない');
  // 成立していない予算には触らない
  const moving: Matter = { ...stored, id: 'm:r9-budget', cur: 1, events: [{ date: '2026-12-26', at: 1, text: '政府案を閣議決定' }] };
  assert.equal(rewordMatters([moving], [], {}).items[0], moving);
});

test('議案の閣議：議案に付いた首相官邸の閣議案件のリンクから、法律案を決めた日と、公布を決めた日を出来事にする（公布の日とはしない）', () => {
  const page = (day: string, name: string) => ({ name: '首相官邸 閣議案件', url: `https://www.kantei.go.jp/jp/kakugi/2026/kakugi-${day}01.html#:~:text=${encodeURIComponent(name)}` });
  const KEIKA = { name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE34F6.htm' };
  const law = '原油等の安定的な輸送の確保のための指定水路の利用の合理化に関する法律';
  const links = [KEIKA, page('20261204', law), page('20261013', `${law}案`), page('20261204', '別の法律'), page('20261204', `${'長'.repeat(80)}法律`)];
  assert.deepEqual(cabinetEvents({ title: law, links }, STAGES.law).map(e => [e.date, e.at, e.text, e.links[0]!.url.split('#')[0]]), [
    ['2026-10-13', 1, CABINET_BILL, 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026101301.html'],
    ['2026-12-04', 3, CABINET_PROMULGATION, 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026120401.html']
  ], '法律案の名前なら閣議決定の段階、法律の名前なら成立の段階（成立のあと、公布の前）。ほかの法律のリンク・名前が切れたリンクからは作らない');
  assert.deepEqual(cabinetEvents({ title: `${law}案`, links }, STAGES.law).map(e => e.text), [CABINET_BILL, CABINET_PROMULGATION], '成立する前の題（…法律案）でも同じ');
  assert.deepEqual(cabinetEvents({ title: law, links }, MEMBER_STAGES.law).map(e => [e.at, e.text]), [[1, CABINET_PROMULGATION]], '議員の法案には、閣議決定の段階が無い');
  // 案件を組み立てるとき（collect と matters コマンド）も、reclassify も、同じ出来事を加える
  const enacted = bill({ id: 'gian:kaku-222-11', title: law, date: '2026-12-02', stage: stageOf('law', 3, '成立'), links, summary: '内閣提出の法案です。2026年10月13日（火）に提出、11月20日（金）に衆議院で可決、12月2日（水）に参議院で可決し、成立しました。' });
  const gian: Record<string, BillState> = { 'gian:kaku-222-11': { status: '成立', events: [{ date: '2026-10-13', at: 2, text: '提出' }, { date: '2026-11-20', at: 2, text: '衆議院で可決' }, { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' }] } };
  const [m] = buildMatters({ items: [enacted], hidden: [], defs: [], gian, prev: [] }).matters;
  const expected = [['2026-10-13', 1, CABINET_BILL], ['2026-10-13', 2, '提出'], ['2026-11-20', 2, '衆議院で可決'], ['2026-12-02', 3, '参議院で可決し、成立'], ['2026-12-04', 3, CABINET_PROMULGATION]];
  assert.deepEqual(m.events.map(e => [e.date, e.at, e.text]), expected);
  assert.deepEqual([m.steps[m.cur], m.updatedAt], ['成立', '2026-12-04'], '公布を決めた閣議は、公布ではない。いまの段階は成立のまま');
  const stored: Matter = { ...m, events: m.events.filter(e => e.text !== CABINET_BILL && e.text !== CABINET_PROMULGATION), updatedAt: '2026-12-02' };
  const again = rewordMatters([stored], [], gian);
  assert.deepEqual(again.items[0].events.map(e => [e.date, e.at, e.text]), expected);
  assert.deepEqual([again.items[0].updatedAt, matterChanges(stored, again.items[0])], ['2026-12-04', ['出来事の文', '出来事の段階']]);
  assert.deepEqual(rewordMatters(again.items, [], gian).changed, [], '2回かけても変わらない');
  // 公布を記録したあとも、閣議の出来事は公布の前（成立の段階）に残る
  const promulgated = { ...gian['gian:kaku-222-11']!, events: [...(gian['gian:kaku-222-11']!.events ?? []), { date: '2026-12-09', at: 4, text: '公布（法律第92号）' }] };
  const [p] = buildMatters({ items: [{ ...enacted, stage: stageOf('law', 4, '公布') }], hidden: [], defs: [], gian: { 'gian:kaku-222-11': promulgated }, prev: [] }).matters;
  assert.deepEqual(p.events.slice(-2).map(e => [e.date, e.at, e.text]), [['2026-12-04', 3, CABINET_PROMULGATION], ['2026-12-09', 4, '公布（法律第92号）']]);
});
