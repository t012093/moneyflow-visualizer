import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Briefing, MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { cabinetMismatches } from '../src/sources/kakugi.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { jaDate } from '../src/sources/wording.ts';
import { buildBriefing, dataJsonFiles, radicalSpots, readArchive, reclassify, syncCurated } from '../src/store.ts';

// 集めて保存したデータ（yukue/data）が、いまの決まりに合っているか。
//
// ここが落ちるのは、集めたデータの形が変わったときや、データを直したとき。収集のしくみのこわれとは限らないので、
// 毎日の収集は、集める前にはここを見ない（npm run test:collect には入れない）。集めたあとに走らせ、落ちたら、集めた分は
// コミットしたうえで知らせる（.github/workflows/yukue-collect.yml の「Real-data tests」）。Yukue CI（npm test）でも走る。
const DATA = fileURLToPath(new URL('../../data/', import.meta.url));
const json = <T>(path: string): T => JSON.parse(readFileSync(join(DATA, path), 'utf8')) as T;

test('実際のデータ：一覧の中の人が書いた動きは、curated.json と同じ（段階のほかは1字もちがわない）', () => {
  const latest = json<UpdatesFile>('updates/latest.json');
  const curated = json<UpdatesFile>('updates/curated.json');
  // 法案を指す動きは、議案の記録に残した陰の法案に合わせる（段階と、人が書いた段階が前のままのときの文：store.ts の liveHand）
  const gian = json<Record<string, { item?: UpdateItem }>>('state/gian.json');
  const bills = reclassify(Object.values(gian).map(g => g.item).filter((i): i is UpdateItem => !!i), classifyDefs()).items;
  const r = syncCurated(latest.items, curated.items, bills);
  assert.deepEqual([r.changed.map(i => i.id), r.removed.map(i => i.id)], [[], []], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.equal(latest.items.filter(i => i.sourceId === 'curated').length, curated.items.length);
});

test('実際のデータ：閣議案件は、どれもページの欄と印を持ち、配った資料・報告に段階や「決定」がなく、決めた案件はその段階（一覧と保管用ファイル）', () => {
  const latest = json<UpdatesFile>('updates/latest.json');
  const items = [...latest.items, ...readArchive(DATA)].filter(i => i.sourceId === 'kakugi');
  assert.ok(items.length > 0);
  assert.deepEqual(items.filter(i => !i.section).map(i => i.id), [], '欄のない閣議案件（fill-kakugi で書き入れる）');
  assert.deepEqual(cabinetMismatches(items), [], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  // 配った資料は、どれも「資料として配布」と書き、段階を持たない
  const handed = items.filter(i => i.section === '配布');
  assert.ok(handed.length > 0);
  assert.deepEqual(handed.filter(i => i.stage || !i.summary.startsWith(`${jaDate(i.date)}の閣議で、資料として配布されました。`)).map(i => i.id), []);
});

test('実際のデータ：きょうの3件は、いまの決まりで、作った日のままで選び直しても同じ', () => {
  const latest = json<UpdatesFile>('updates/latest.json');
  const stored = json<Briefing>('briefing.json');
  const again = buildBriefing(latest.items, stored, new Date(stored.generatedAt));
  assert.deepEqual([again.date, again.method, again.items], [stored.date, stored.method, stored.items], 'ずれていたら、yukue/collector で `node src/cli.ts reclassify` を実行する');
  assert.ok(stored.items.every(b => latest.items.some(i => i.id === b.id)), 'まとめの項目は、どれも一覧にある');
});

test('実際のデータ：保存したファイル（yukue/data の JSON すべて）に、部首の字（U+2E80〜2EFF・U+2F00〜2FDF）が無い', () => {
  const files = dataJsonFiles(DATA);
  assert.ok(files.length > 10, `${files.length}`);
  const spots = files.flatMap(f => radicalSpots(JSON.parse(readFileSync(f, 'utf8'))).map(s => `${relative(DATA, f)} ${s.where}`));
  assert.deepEqual(spots, [], 'あれば、yukue/collector で `node src/cli.ts radicals` を実行する');
});

test('実際のデータ：予算の案件：補正予算（第1号）と、お金の流れの予算のいま（budget/current.json）は、同じ決まり（成立の日付があれば、執行がいまの段階）', () => {
  const matters = json<MattersFile>('matters.json');
  for (const m of matters.items.filter(x => x.type === 'budget')) {
    const passed = m.steps.indexOf('成立');
    const enacted = m.events.some(e => e.at === passed && /^\d{4}-\d{2}-\d{2}$/.test(e.date));
    assert.equal(m.cur > passed, enacted, `${m.id}：成立の記録${enacted ? 'がある予算は、執行より先' : 'が無い予算は、成立より前'}`);
    if (enacted) assert.equal(m.next?.what, m.cur === passed + 1 ? '決算' : m.next?.what, `${m.id}：執行中の予算の次の節目は決算`);
  }
  const life = json<{ life: { k: string; d: string; s: string }[] }>('budget/current.json').life;
  const passed = life.findIndex(l => l.k === '成立');
  assert.ok(passed >= 0 && life[passed]!.s === 'done' && /\d/.test(life[passed]!.d), '令和8年度予算は、成立の日付がある');
  assert.deepEqual([life[passed + 1]?.k, life[passed + 1]?.s], ['執行', 'now'], '成立した予算は、執行がいまの段階');
});

test('実際のデータ：国土交通省の大臣会見のフィードで集めた項目は、どれも定例の発表（一覧と保管用ファイル）', () => {
  const stored = [...json<UpdatesFile>('updates/latest.json').items, ...readArchive(DATA)].filter(i => i.sourceId === 'mlit');
  assert.ok(stored.length > 0 && stored.every(i => i.noise), stored.filter(i => !i.noise).map(i => i.id).join(' '));
});
