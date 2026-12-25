import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { loadCuratedMatters } from '../src/derive/matters.ts';
import { HandFileError, readJson } from '../src/store.ts';

// 人が書いたファイル（updates/curated.json・matters/curated.json）の、書きまちがい。JSON として読めないファイルを「無いもの」として
// 続けると、人が書いた動きや案件が一覧から黙って消えるので、どのコマンドも、わけを言って止まり、何も書き出さない（store.ts の readJson）
const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const OFFLINE = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));

const hand: UpdateItem = {
  id: 'curated:a', date: '2026-11-24', type: 'system', theme: 'other', title: '人が書いた動き', summary: '説明です。', ministry: '〇〇省',
  links: [{ name: '〇〇省', url: 'https://www.example.go.jp/a.html' }], sourceId: 'curated', firstSeen: '2026-11-24T00:00:00.000Z', importance: 50, enriched: 'curated'
};
const latest: UpdatesFile = { generatedAt: '2026-11-24T22:00:00.000Z', items: [hand] };

/** 一時フォルダーに、一覧と、人が書いたファイル（中身は文字のまま）を置く */
function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-hand-'));
  for (const [name, body] of Object.entries({ 'updates/latest.json': JSON.stringify(latest), ...files })) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const listing = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort();
const run = (dir: string, args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, ['--import', OFFLINE, CLI, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
};

test('JSON を読む：人が書いたファイルは、書きまちがいがあれば、ファイルの名前と場所を言って止める。ほかのファイルは、無い・読めないときに代わりを返す', () => {
  const broken = '{\n  "items": [\n    { "id": "a" "title": "b" }\n  ]\n}\n';
  for (const name of ['updates/curated.json', 'matters/curated.json']) {
    const at = (body?: string) => join(folder(body === undefined ? {} : { [name]: body }), name);
    assert.deepEqual(readJson(at(JSON.stringify({ items: [1, 2] })), null), { items: [1, 2] });
    assert.equal(readJson(at(), null), null, '無いときは、代わりを返す');
    assert.throws(() => readJson(at(broken), null), (e: Error) => e instanceof HandFileError && e.message.includes(`${name} を読めません（JSON になっていません：3行めの「"title": "b" }」のところ。`));
    for (const body of ['{ "itmes": [] }', 'null', '[]']) assert.throws(() => readJson(at(body), { items: [] }), (e: Error) => e instanceof HandFileError && e.message.includes(`${name} を読めません（items の並びがありません）`), body);
  }
  // 案件の定義の読み手も、同じ
  assert.throws(() => loadCuratedMatters(join(folder({ 'matters/curated.json': broken }), 'matters/curated.json')), HandFileError);
  assert.deepEqual(loadCuratedMatters(join(folder({}), 'matters/curated.json')), { defs: [], errors: [] });
  // 収集システムが自分で書くファイルは、前のまま：読めなければ、無いものとして作り直す
  assert.equal(readJson(join(folder({ 'briefing.json': broken }), 'briefing.json'), null), null);
});

test('人が書いたファイルが読めないとき：集めに行く前に止まり、一覧の中の人が書いた動きを消さない。ほかのコマンドも、書き出さずに知らせる', () => {
  for (const name of ['updates/curated.json', 'matters/curated.json']) {
    const dir = folder({ [name]: '{ "items": [ { "id": "curated:a", } ] }' });
    const before = listing(dir);
    const commands = name === 'updates/curated.json' ? [['collect', '--only', 'shugiin'], ['reclassify'], ['reclassify', '--check'], ['rebuild']] : [['collect', '--only', 'shugiin']];
    for (const args of commands) {
      const r = run(dir, args);
      assert.equal(r.code, 1, `${name} ${args.join(' ')}\n${r.out}`);
      assert.ok(r.out.includes(`人が書いたファイル ${join(dir, name)} を読めません（JSON になっていません：`), r.out);
      assert.doesNotMatch(r.out, /件を取得|\n\s+at |::error/, `取りに行く前に止まり、プログラムの跡は出さない：${args.join(' ')}`);
    }
    assert.deepEqual(listing(dir), before, '何も書き出さない');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')), latest);
    // GitHub の上では、実行のまとめのページにも出る注意（::error）にする
    assert.match(run(dir, ['collect', '--only', 'shugiin'], { GITHUB_ACTIONS: 'true' }).out, /^::error title=人が書いたファイルを読めません::人が書いたファイル .*curated\.json を読めません/m);
  }
});
