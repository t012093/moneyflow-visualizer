import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Matter, MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { MEMBER_STAGES, STAGES, stageOf } from '../src/classify.ts';
import { buildMatters, loadCuratedMatters, matterChanges, rewordMatters, type CuratedMatterDef } from '../src/derive/matters.ts';
import type { BillState } from '../src/sources/types.ts';
import { kakugiToItems } from '../src/sources/kakugi.ts';
import { plainSentence } from '../src/sources/wording.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const CURATED = fileURLToPath(new URL('../../data/matters/curated.json', import.meta.url));
const UPDATES_CURATED = fileURLToPath(new URL('../../data/updates/curated.json', import.meta.url));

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
  const fine = m('gian:kaku-222-1', '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。');
  const { items, changed } = rewordMatters([closed, withdrawn, fine], [], {});
  assert.deepEqual(items.map(i => i.summary), [
    '内閣提出の法案です。10月9日に提出、11月6日に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。',
    '衆議院議員提出の法案です。10月9日に提出されました。いまの状況は「撤回」です。',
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
  const rejected = bill({ id: 'gian:kaku-222-40', type: 'tax', date: '2026-11-06', importance: 80, stage: stageOf('tax', 3, '本院議了'), summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で否決されました。いまの状況は「本院議了」です。' });
  const moving = bill({ id: 'gian:kaku-222-41', date: '2026-11-06', importance: 80, stage: stageOf('law', 2, '参議院で審議中'), summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決されました。いまは参議院で審議中です。' });
  const done = bill({ id: 'gian:kaku-222-42', date: '2026-11-20', stage: stageOf('law', 4, '公布'), summary: '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、11月13日に参議院で可決、11月20日に公布されました（法律第99号）。' });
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
  const rejected = at('gian:san-222-3', '参議院議了', '参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「参議院議了」です。');
  const needless = at('gian:san-222-2', '議決不要', '参議院議員提出の法案です。10月30日に提出、12月14日に参議院で議決不要となりました。いまの状況は「議決不要」です。');
  const shuClosed = at('gian:kaku-222-5', '衆議院で閉会中審査', '内閣提出の法案です。10月9日に提出、12月14日に衆議院で閉会中審査となりました。いまの状況は「衆議院で閉会中審査」です。');
  const sanClosed = at('gian:kaku-222-6', '参議院で閉会中審査', '内閣提出の法案です。10月9日に提出、11月6日に衆議院で可決、12月14日に参議院で閉会中審査となりました。いまの状況は「参議院で閉会中審査」です。');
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
  const member = bill({ id: 'gian:shu-222-1', type: 'tax', ministry: '衆議院議員提出の法案', date: '2026-11-06', stage: stageOf('tax', 3, '本院議了'), summary: '衆議院議員提出の法案です。10月9日に提出、11月6日に衆議院で否決されました。いまの状況は「本院議了」です。' });
  const gian: Record<string, BillState> = { 'gian:shu-222-1': { status: '本院議了', events: [{ date: '2026-10-09', at: 3, text: '提出' }, { date: '2026-11-06', at: 3, text: '衆議院で否決' }] } };
  const [m] = buildMatters({ items: [member], hidden: [], defs: [], gian, prev: [] }).matters;
  assert.deepEqual([m.steps, m.cur, m.stop], [MEMBER_STAGES.tax, 0, '本院議了']);
  assert.ok(!m.steps.includes('閣議決定'));
  assert.deepEqual(m.events.map(e => [e.at, e.text]), [[0, '提出'], [0, '衆議院で否決']]);
  const promulgated = bill({ id: 'gian:san-222-20', date: '2026-11-20', ministry: '参議院議員提出の法案', stage: stageOf('law', 4, '公布'), summary: '参議院議員提出の法案です。10月9日に提出、11月6日に参議院で可決、11月13日に衆議院で可決、11月20日に公布されました（法律第99号）。' });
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

test('data/matters/curated.json：書きまちがいがなく、人が書いた点の引用と時期の書き方が決まりどおり', () => {
  const r = loadCuratedMatters(CURATED);
  assert.deepEqual(r.errors, []);
  assert.ok(r.defs.length >= 3);
  for (const d of r.defs) {
    assert.ok(d.links.every(l => l.url.startsWith('https://')), d.id);
    for (const o of d.open ?? []) {
      if (o.basis === 'said') assert.ok(o.quote, `${d.id}: said には引用が要る`);
      else assert.equal(o.quote, undefined, `${d.id}: silent に引用は付けない`);
      assert.ok([...o.s].length <= 6, `${d.id}: s は6字まで: ${o.s}`);
    }
    if (d.next) assert.ok(/未公表|例年は|日に|月に/.test(d.next.when), `${d.id}: next.when はページの言葉か、例年の時期と分かる書き方: ${d.next.when}`);
  }
});

test('人が書いた説明（data/updates/curated.json・data/matters/curated.json）は、説明と「何が変わる／だれに関係／いつから」のどの文も、です・ますで終える', () => {
  const updates = JSON.parse(readFileSync(UPDATES_CURATED, 'utf8')) as UpdatesFile;
  const texts: [string, string][] = [];
  for (const u of updates.items) {
    texts.push([u.id, u.summary]);
    if (u.qa) for (const [k, v] of Object.entries(u.qa)) texts.push([`${u.id} ${k}`, v]);
  }
  for (const d of loadCuratedMatters(CURATED).defs) {
    if (d.summary) texts.push([d.id, d.summary]);
    if (d.qa) for (const [k, v] of Object.entries(d.qa)) texts.push([`${d.id} ${k}`, v]);
  }
  assert.ok(texts.length >= 60, `人が書いた文を読めている（${texts.length}）`);
  // 例外として認める文（ここに足すときは、なぜ、です・ますにできないかを書く）。いまは無い
  const ALLOWED: string[] = [];
  const plain = texts.map(([where, t]) => [where, plainSentence(t)] as const).filter(([, s]) => s !== null && !ALLOWED.includes(s));
  assert.deepEqual(plain, []);
});

test('data/matters/curated.json：「成立を前提に」のような、まだ起きていないことを指す発表では、段階を進めない', () => {
  const { defs } = loadCuratedMatters(CURATED);
  const at = (title: string, summary: string) => {
    const u = item({ id: 'x:1', date: '2026-12-03', title, summary });
    const ms = buildMatters({ items: [u], hidden: [], defs, gian: {}, prev: [] }).matters;
    return Object.fromEntries(ms.filter(m => m.updateIds.includes('x:1')).map(m => [m.id, [m.cur, m.events.find(e => e.updateId === 'x:1')?.at]]));
  };
  const base = Object.fromEntries(defs.map(d => [d.id, d.cur]));
  // 進めてはいけないもの
  assert.deepEqual(at('令和8年度第2次補正予算に係る事業の公募予告', '令和8年度第2次補正予算の成立を前提に、公募の予告を行います。'), { 'm:r8-hosei2': [base['m:r8-hosei2'], base['m:r8-hosei2']] });
  assert.deepEqual(at('令和9年度予算の成立を前提とした事前着手の受付', '令和9年度予算の成立を前提とした事前の受付です。'), { 'm:r9-budget': [base['m:r9-budget'], base['m:r9-budget']] });
  assert.deepEqual(at('総合経済対策を閣議決定しました', '経済対策を閣議決定しました。第2次補正予算の編成を急ぎます。'), { 'm:r8-hosei2': [base['m:r8-hosei2'], base['m:r8-hosei2']] }, '補正予算に触れただけの閣議決定');
  assert.deepEqual(at('第2次補正予算案の閣議決定に向けた調整', '第2次補正予算案は、来週に閣議決定する予定です。'), { 'm:r8-hosei2': [base['m:r8-hosei2'], base['m:r8-hosei2']] });
  assert.deepEqual(at('第2次補正予算の成立後に始める事業', '補正予算（第2号）の成立後、速やかに受付を始めます。'), { 'm:r8-hosei2': [base['m:r8-hosei2'], base['m:r8-hosei2']] });
  assert.deepEqual(at('令和8年度補正予算（第1号）の成立を前提とした公募', ''), { 'm:r8-hosei1': [3, 3] }, '第1号はもう成立済み。出来事の段階は決まりに合わないので、いまの段階');
  // 進めてよいもの
  assert.deepEqual(at('令和8年度第2次補正予算案を閣議決定', ''), { 'm:r8-hosei2': [1, 1] });
  assert.deepEqual(at('令和8年度補正予算（第２号）を国会に提出しました', ''), { 'm:r8-hosei2': [2, 2] });
  assert.deepEqual(at('令和8年度補正予算（第2号）が成立しました', ''), { 'm:r8-hosei2': [3, 3] });
  assert.deepEqual(at('令和9年度予算の政府案を閣議決定', ''), { 'm:r9-budget': [1, 1] });
  assert.deepEqual(at('令和9年度予算が成立しました', ''), { 'm:r9-budget': [3, 3] });
  // 財務省のページの書き方（「政府案」と「どおり」の間に空白が入ることがある）
  assert.deepEqual(at('令和8年度補正予算（第2号）', '令和8年度補正予算は 政府案 どおり成立しました。'), { 'm:r8-hosei2': [3, 3] });
  assert.deepEqual(at('令和8年度第2次補正予算案閣議決定（令和８年12月10日）', ''), { 'm:r8-hosei2': [1, 1] });
});

test('data/matters/curated.json：条件や打ち消しの書き方（「成立しなかった場合」「成立した後」「成立すれば」「成立が前提」）では、段階を進めない', () => {
  const { defs } = loadCuratedMatters(CURATED);
  const at = (title: string, summary: string) => {
    const u = item({ id: 'x:1', date: '2026-12-03', title, summary });
    const ms = buildMatters({ items: [u], hidden: [], defs, gian: {}, prev: [] }).matters;
    return Object.fromEntries(ms.filter(m => m.updateIds.includes('x:1')).map(m => [m.id, m.cur]));
  };
  const base = Object.fromEntries(defs.map(d => [d.id, d.cur]));
  const r9 = '令和9年度予算に係る事業の公募';
  const h2 = '令和8年度補正予算（第2号）に係る事業の公募';
  for (const [title, summary, id] of [
    [r9, '令和9年度予算が成立しなかった場合は、採択を取り消すことがあります。', 'm:r9-budget'],
    [r9, '令和9年度予算が成立した後に、交付を決定します。', 'm:r9-budget'],
    [r9, '令和9年度予算が成立すれば、4月に交付を決定します。', 'm:r9-budget'],
    [r9, '令和9年度予算が成立しましたら、交付を決定します。', 'm:r9-budget'],
    [r9, '令和9年度予算が成立していない場合は、交付できません。', 'm:r9-budget'],
    [r9, '令和9年度予算の成立の見通しが立ち次第、お知らせします。', 'm:r9-budget'],
    ['令和9年度予算に係る事業の公募（予算の成立が前提）', '', 'm:r9-budget'],
    [r9, '令和9年度予算案が閣議決定されたら、内容をお知らせします。', 'm:r9-budget'],
    [h2, '補正予算（第2号）が成立しなかった場合は、公募を取りやめます。', 'm:r8-hosei2'],
    [h2, '本公募は、補正予算（第2号）の成立が前提です。', 'm:r8-hosei2'],
    [h2, '補正予算（第2号）が成立すれば、受付を始めます。', 'm:r8-hosei2'],
    [h2, '補正予算（第2号）が国会に提出された後に、公募を始めます。', 'm:r8-hosei2'],
    [h2, '補正予算（第2号）案が閣議決定しなかった場合は、公募を取りやめます。', 'm:r8-hosei2']
  ] as const) {
    assert.deepEqual(at(title, summary), { [id]: base[id] }, `${title} ／ ${summary}`);
  }
});

test('data/matters/curated.json：閣議案件（首相官邸）の「…補正予算（第2号）等について」「…の閣議で決定されました。」で、第2次補正は政府案の決定に進む', () => {
  const { defs } = loadCuratedMatters(CURATED);
  // 2026年6月3日の閣議案件のページ（第1号のとき）と同じ書き方で、第2号の場合を作る
  const items = kakugiToItems([
    { section: '一般案件', title: '令和8年度一般会計補正予算（第2号）等について（決定）', raw: '令和８年度一般会計補正予算（第２号）等について（決定）', ministry: '財務省' },
    { section: '一般案件', title: '令和8年度一般会計補正予算（第2号）について（決定）', raw: '令和８年度一般会計補正予算（第２号）について（決定）', ministry: '財務省' },
    { section: '一般案件', title: '令和9年度一般会計歳入歳出概算について（決定）', raw: '令和９年度一般会計歳入歳出概算について（決定）', ministry: '財務省' }
  ], '2026121001', 'https://www.kantei.go.jp/jp/kakugi/2026/kakugi-2026121001.html', new Date('2026-12-10T12:00:00Z'));
  assert.ok(items.some(u => u.summary === '12月10日の閣議で決定されました。' && !u.noise), '閣議案件の要約は「X月X日の閣議で決定されました。」');
  const ms = buildMatters({ items, hidden: [], defs, gian: {}, prev: [] }).matters;
  const h2 = ms.find(m => m.id === 'm:r8-hosei2')!;
  assert.equal(h2.cur, 1);
  assert.deepEqual(h2.events.filter(e => items.some(u => u.id === e.updateId)).map(e => e.at), [1, 1]);
  // 政府案の閣議決定（令和9年度予算）も、題に「予算」がなくてもひも付き、政府案の段階に置かれる
  const r9 = ms.find(m => m.id === 'm:r9-budget')!;
  assert.deepEqual(r9.events.filter(e => items.some(u => u.id === e.updateId)).map(e => [e.at, e.text]), [[1, '令和9年度一般会計歳入歳出概算について']]);
  assert.equal(r9.cur, 1);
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
