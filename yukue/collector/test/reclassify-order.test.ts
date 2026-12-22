import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { stageOf } from '../src/classify.ts';
import { classifyDefs } from '../src/sources/registry.ts';
import { mergeUpdates, reclassify } from '../src/store.ts';

/*
 * reclassify コマンドが書く一覧（updates/latest.json）の並び。collect が書くのと同じ並べ方（日付の新しい順、同じ日は重要度の高い順、
 * 同じなら id の順：store.ts の byNewest。collect は mergeUpdates で重ね、AIの段のあとにも並べ直して書く：collect-order.test.ts）にする。--check も、その並びで比べる。
 * 当て直しで重要度が変わった項目を、もとの位置のまま書くと、一覧の並びが collect の並びからずれる
 * （地域銀行の決算の概要は、前の決まりで予算の決算として重要度63。いまの決まりでは発表として25になったが、一覧では、同じ日の重要度63の
 *  項目より上に残っていた）
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const NOW = new Date('2026-12-16T22:00:00.000Z'); // 日本時間 12月17日 7時

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-12-16', type: 'news', theme: 'other', title: over.id, summary: '', ministry: '総務省',
    links: [{ name: '総務省', url: `https://www.soumu.go.jp/${over.id}.html` }], sourceId: 'soumu',
    firstSeen: '2026-12-16T00:00:00.000Z', importance: 30, enriched: 'ai', ...over
  };
}

/** 一時フォルダーをデータの置き場にして、reclassify を動かす（通信はしない） */
function setup(latest: UpdatesFile): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-order-'));
  mkdirSync(join(dir, 'updates'), { recursive: true });
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify(latest));
  return dir;
}
const run = (dir: string, ...args: string[]) => {
  const r = spawnSync(process.execPath, [CLI, 'reclassify', ...args], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  return { code: r.status, out: r.stdout + r.stderr };
};
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
const ids = (dir: string) => (JSON.parse(read(dir, 'updates/latest.json')) as UpdatesFile).items.map(i => i.id);
/** collect が書く並び：前回までの一覧に規則を当て直し（reclassify）、mergeUpdates で重ねたもの */
const collectOrder = (items: UpdateItem[]) => mergeUpdates(reclassify(items, classifyDefs()).items, [], [], NOW).items.map(i => i.id);

test('reclassify：一覧は collect と同じ並びで書く。--check は並びのずれも知らせる。2回目は同じバイトを書く', () => {
  // 並びだけがずれている一覧（分類は、どれもいまの決まりのまま。AIが整えた項目は当て直さない）
  const items = [
    item({ id: 'soumu:b', importance: 25 }),
    item({ id: 'soumu:c', importance: 44 }),
    item({ id: 'soumu:z', date: '2026-12-15', importance: 63 }),
    item({ id: 'soumu:a', date: '2026-12-15', importance: 63 }),
    item({ id: 'soumu:old', date: '2026-12-14', importance: 92 }),
    item({ id: 'soumu:new', date: '2026-12-17', importance: 10 })
  ];
  const latest: UpdatesFile = { generatedAt: NOW.toISOString(), items };
  const dir = setup(latest);
  const check = run(dir, '--check');
  assert.equal(check.code, 1, check.out);
  assert.match(check.out, /並び/);
  assert.equal(read(dir, 'updates/latest.json'), JSON.stringify(latest), '--check では書き出さない');
  assert.equal(run(dir).code, 0);
  const want = ['soumu:new', 'soumu:c', 'soumu:b', 'soumu:a', 'soumu:z', 'soumu:old'];
  assert.deepEqual(collectOrder(items), want, 'collect の並び');
  assert.deepEqual(ids(dir), want, 'reclassify も同じ並びで書く');
  // 2回目は何も変わらない（同じバイト）。--check も通る
  const files = ['updates/latest.json', 'briefing.json'].map(f => read(dir, f));
  const again = run(dir);
  assert.equal(again.code, 0, again.out);
  assert.deepEqual(['updates/latest.json', 'briefing.json'].map(f => read(dir, f)), files, '2回目は同じバイト');
  const ok = run(dir, '--check');
  assert.equal(ok.code, 0, ok.out);
});

test('reclassify：当て直しで重要度が下がった項目は、同じ日の重要度の高い項目の下へ移る（collect の並びと同じ）', () => {
  // 前の決まりで予算の決算（重要度63）と読んだ、地域銀行の決算の概要。いまの決まりでは発表（金融庁の発表として25）
  const results = item({
    id: 'fsa:cdbd55e2e95c', sourceId: 'fsa', ministry: '金融庁', enriched: 'rules', type: 'budget', theme: 'whole', stage: stageOf('budget', 5), importance: 63,
    title: '地域銀行の令和8年9月期決算の概要について公表しました。', links: [{ name: '金融庁', url: 'https://www.fsa.go.jp/x.html' }]
  });
  const consult = item({ id: 'soumu:consult', importance: 44 });
  const items = [results, consult];
  const fixed = reclassify(items, classifyDefs());
  assert.deepEqual(fixed.changed.map(i => [i.id, i.type, i.importance < consult.importance]), [[results.id, 'news', true]], '当て直すと、重要度が意見募集より下になる');
  const dir = setup({ generatedAt: NOW.toISOString(), items });
  assert.equal(run(dir).code, 0);
  assert.deepEqual(ids(dir), [consult.id, results.id]);
  assert.deepEqual(ids(dir), collectOrder(items));
  assert.equal(run(dir, '--check').code, 0);
});
