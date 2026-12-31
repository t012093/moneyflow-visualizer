import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { radicalSpots } from '../src/store.ts';

/**
 * 手で動かす derive の命令（attachments・points・matters）も、書き出す文の部首の字（「⼩」「⾦」）を、ふつうの漢字にしてから書く
 * （collect と同じ text.ts の plainStrings で）。資料の名前や、AIが写した文、人が定義した案件の題に部首の字が混じっていても、
 * 保存したファイルに残さない。通信はしない（fixtures/derive/radicals.ts が、府省のページ・PDF・AI の答えを返す）
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const OFFLINE = fileURLToPath(new URL('./fixtures/derive/radicals.ts', import.meta.url));
const PDF_URL = 'https://www.mof.go.jp/x/gaiyo.pdf';

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-12-01', type: 'budget', theme: 'whole', title: '令和8年度補正予算の概要', summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: 'https://www.mof.go.jp/x.html' }], sourceId: 'mof', firstSeen: '2026-12-01T00:00:00.000Z', importance: 70, enriched: 'rules',
    ...over
  };
}

function setup(items: UpdateItem[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-derive-'));
  mkdirSync(join(dir, 'updates'), { recursive: true });
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify({ generatedAt: '2026-12-01T00:00:00.000Z', items } satisfies UpdatesFile));
  return dir;
}

const run = (dir: string, args: string[], env: Record<string, string> = {}) => spawnSync(process.execPath, ['--import', OFFLINE, CLI, ...args], {
  encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '', ...env }
});

/** 書き出したファイルの、部首の字を持つ文の場所 */
const spots = (dir: string, file: string) => radicalSpots(JSON.parse(readFileSync(join(dir, file), 'utf8'))).map(s => s.where);

test('attachments：資料の名前に部首の字があっても、一覧と保管用ファイルには、ふつうの漢字で書く', () => {
  const dir = setup([item({ id: 'mof:a' })]);
  const r = run(dir, ['attachments', '--limit', '5']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(latest.items[0].docs, [{ title: '小規模事業者持続化補助金の概要', url: 'https://www.mof.go.jp/gaiyo.pdf', kind: 'pdf' }]);
  assert.deepEqual(spots(dir, 'updates/latest.json'), []);
  assert.deepEqual(spots(dir, 'updates/archive/2026-12.json'), []);
});

test('points：AIが写した文と引用に部首の字があっても、一覧と保管用ファイルには、ふつうの漢字で書く', () => {
  const dir = setup([item({ id: 'mof:a', docs: [{ title: '概要', url: PDF_URL, kind: 'pdf' }] })]);
  const r = run(dir, ['points', '--limit', '1'], { ANTHROPIC_API_KEY: 'test-key' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.deepEqual(latest.items[0].points, [{ text: '小規模の事業者に、補助金を出します。', doc: 0, page: 1, quote: '小規模事業者への補助金' }]);
  assert.deepEqual(spots(dir, 'updates/latest.json'), []);
  assert.deepEqual(spots(dir, 'updates/archive/2026-12.json'), []);
});

test('matters：人が定義した案件の題や要約に部首の字があっても、案件の一覧には、ふつうの漢字で書く', () => {
  const dir = setup([item({ id: 'mof:a', title: '小規模事業者持続化補助金の公募', type: 'grant' })]);
  mkdirSync(join(dir, 'matters'), { recursive: true });
  writeFileSync(join(dir, 'matters/curated.json'), JSON.stringify({ items: [{ id: 'm:x', title: '⼩規模事業者持続化補助⾦', summary: '⼩規模の事業者を支える補助⾦です。', type: 'grant', theme: 'industry', steps: ['予告', '公募中', '審査', '採択'], cur: 1, links: [], match: { any: ['持続化補助金'] } }] }));
  const r = run(dir, ['matters']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const matters = JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  assert.deepEqual(matters.items.map(m => [m.id, m.title, m.summary]), [['m:x', '小規模事業者持続化補助金', '小規模の事業者を支える補助金です。']]);
  assert.deepEqual(spots(dir, 'matters.json'), []);
});

test('matters：国会のページは読まないので、いつまでの記録か（generatedAt）は、前のまま。前のファイルが無ければ、一覧の日時', () => {
  const dir = setup([item({ id: 'mof:a' })]);
  const at = () => (JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile).generatedAt;
  for (const [before, after] of [[null, '2026-12-01T00:00:00.000Z'], ['2026-12-05T03:30:00.000Z', '2026-12-05T03:30:00.000Z'], ['', '2026-12-01T00:00:00.000Z']] as const) {
    if (before !== null) writeFileSync(join(dir, 'matters.json'), JSON.stringify({ generatedAt: before, items: [] } satisfies MattersFile));
    const r = run(dir, ['matters']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(at(), after, `前：${before}`);
  }
});
