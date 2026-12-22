import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { byNewest } from '../src/store.ts';

/*
 * collect が書く一覧（updates/latest.json）の並び。AIによる整形の段は、項目の重要度を AI の答えに変える（enrich.ts の applyEnrichment）。
 * そのあとも、一覧は collect の並べ方（日付の新しい順、同じ日は重要度の高い順、同じなら id の順：store.ts の byNewest）で書き、
 * きょうの3件もその並びから選ぶ。reclassify --check は、その並びで保存した一覧と比べるので、並べ直さずに書くと、
 * AIで整えた回のあとの CI（reclassify --check）が通らない。
 * 通信はしない（fixtures/derive/ai-enrich.ts が、府省と衆議院のページ、AI の答えを返す）
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const AI = fileURLToPath(new URL('./fixtures/derive/ai-enrich.ts', import.meta.url));
// collect は、集めた日（いまの日本の日付）から数えて一覧に残す項目を決めるので、前回までの項目は、その日の発表にする
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: today, type: 'budget', theme: 'whole', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id.replace(':', '-')}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 60, enriched: 'rules', ...over
  };
}

function setup(): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-collect-order-'));
  for (const d of ['updates', 'matters', 'state']) mkdirSync(join(dir, d), { recursive: true });
  // 前回までの項目は、いまの分類の規則が付けるとおりの種類と重要度にしておく（collect は毎回、規則を当て直す）。
  // 補正予算の概要（重要度72）は、同じ日の窓口の知らせ（重要度30）より上にある
  const a = item({ id: 'mof:a', title: '令和8年度補正予算（第2号）の概要', importance: 72 });
  const b = item({ id: 'mof:b', title: '財務局の窓口の受付時間について', type: 'news', theme: 'other', importance: 30 });
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify({ generatedAt: '', items: [a, b] } satisfies UpdatesFile));
  return dir;
}

// AIによる整形は1件だけ（いちばん新しい日の、重要度のいちばん高い項目：補正予算の概要）。資料とポイントの段は止める
const run = (dir: string) => spawnSync(process.execPath, ['--import', AI, CLI, 'collect', '--only', 'shugiin'], {
  encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: 'test-key', YUKUE_ENRICH_LIMIT: '1', YUKUE_ATTACH_LIMIT: '0', YUKUE_POINTS_LIMIT: '0', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '' }
});

test('collect：AIによる整形で重要度が下がった項目も、一覧は collect の並べ方で書く。そのあとの reclassify --check も通る', () => {
  const dir = setup();
  const r = run(dir);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /○ AIによる整形: 1件/);
  const items = (JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile).items;
  const a = items.find(i => i.id === 'mof:a')!;
  const b = items.find(i => i.id === 'mof:b')!;
  // AIの答えで、補正予算の概要の重要度は、同じ日の窓口の知らせより下になった
  assert.deepEqual([a.enriched, a.importance, a.originalTitle, a.date], ['ai', 10, '令和8年度補正予算（第2号）の概要', b.date]);
  assert.ok(a.importance < b.importance);
  assert.deepEqual(items.map(i => i.id), [...items].sort(byNewest).map(i => i.id), '一覧は byNewest の並び');
  assert.ok(items.findIndex(i => i.id === 'mof:b') < items.findIndex(i => i.id === 'mof:a'), '窓口の知らせが、補正予算の概要より上');
  // CI と同じ確かめ：保存した一覧（その並び）と、きょうの3件（その並びから選び直したもの）が、いまの規則で当て直したものと同じ
  const check = spawnSync(process.execPath, [CLI, 'reclassify', '--check'], { encoding: 'utf8', env: { ...process.env, YUKUE_DATA_DIR: dir } });
  assert.equal(check.status, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /いまの分類の規則と合っています/);
  assert.doesNotMatch(check.stdout, /並びを、すぐ上の項目より前に/);
});
