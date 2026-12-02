import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { MattersFile, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import { stageOf } from '../src/classify.ts';
import type { BillState } from '../src/sources/types.ts';

/**
 * collect を、ネットワークにつながずに最初から最後まで動かす（衆議院の議案だけ）。
 * 情報源 → 重ね合わせ → 資料 → 案件 → 書き出し の順につながっていることを確かめる。
 */

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const OFFLINE = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));
const VAT = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/keika/1DE342E.htm';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

function item(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: today, type: 'budget', theme: 'whole', title: over.id, summary: '', ministry: '財務省',
    links: [{ name: '財務省', url: `https://www.mof.go.jp/${over.id.replace(':', '-')}.html` }], sourceId: 'mof',
    firstSeen: '2026-11-24T00:00:00.000Z', importance: 60, enriched: 'rules', ...over
  };
}

function setup(): string {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-collect-'));
  for (const d of ['updates', 'matters', 'state']) mkdirSync(join(dir, d), { recursive: true });
  const vat = item({ id: 'curated:vat', sourceId: 'curated', enriched: 'curated', type: 'tax', importance: 92, title: '人が書いた題', stage: stageOf('tax', 0, '要望'), links: [{ name: '衆議院 議案経過', url: VAT }] });
  writeFileSync(join(dir, 'updates/curated.json'), JSON.stringify({ generatedAt: '', items: [vat] } satisfies UpdatesFile));
  writeFileSync(join(dir, 'updates/latest.json'), JSON.stringify({ generatedAt: '', items: [vat, item({ id: 'mof:a', importance: 70 }), item({ id: 'mof:b', importance: 30 })] } satisfies UpdatesFile));
  writeFileSync(join(dir, 'matters/curated.json'), JSON.stringify({ items: [{ id: 'm:x', title: '案件', type: 'budget', theme: 'whole', steps: ['a', 'b'], cur: 0, links: [], match: { any: ['^mof:a'] } }] }));
  return dir;
}

const run = (dir: string, args: string[]) => spawnSync(process.execPath, ['--import', OFFLINE, CLI, 'collect', '--only', 'shugiin', ...args], {
  encoding: 'utf8', timeout: 60_000,
  env: { ...process.env, YUKUE_DATA_DIR: dir, ANTHROPIC_API_KEY: '', YUKUE_MIN_INTERVAL_MS: '500', GITHUB_STEP_SUMMARY: '' }
});

test('collect：議案を集め、資料を付け、人が書いた法案の動きの段階を合わせ、案件を書き出す', () => {
  const dir = setup();
  const r = run(dir, []);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /○ 発表に付いた資料: 1件を確かめ、1件に資料/);
  assert.match(r.stdout, /資料を確かめた 1件（うち資料あり 1件）/, 'まとめの行は、この実行で確かめた数だと分かる書き方');
  assert.match(r.stdout, /－ AIによる整形: 飛ばしました（ANTHROPIC_API_KEY が設定されていません）/);
  assert.match(r.stdout, /○ 案件: \d+件（国会の議案 \d+件、人が定義した案件 1件/);
  const latest = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  const by = new Map(latest.items.map(i => [i.id, i] as const));
  assert.deepEqual(by.get('mof:a')!.docs, [{ title: '概要', url: 'https://www.mof.go.jp/gaiyo.pdf', kind: 'pdf' }]);
  assert.equal(by.get('mof:b')!.docsChecked, undefined, '重要度の低い項目は読まない');
  assert.deepEqual([by.get('curated:vat')!.title, by.get('curated:vat')!.stage?.label], ['人が書いた題', '参議院で審議中'], '文はそのまま、段階は実際の経過に');
  assert.equal(by.get('gian:kaku-222-1'), undefined, '法案そのものは一覧に出さない');
  const gian = JSON.parse(readFileSync(join(dir, 'state/gian.json'), 'utf8')) as Record<string, BillState>;
  assert.equal(gian['gian:kaku-222-1'].item?.id, 'gian:kaku-222-1', '隠れた法案の項目を、次の実行のために残す');
  assert.ok(Object.values(gian).every(g => g.events?.length));
  const matters = JSON.parse(readFileSync(join(dir, 'matters.json'), 'utf8')) as MattersFile;
  const vat = matters.items.find(m => m.id === 'gian:kaku-222-1')!;
  assert.deepEqual([vat.origin, vat.updateIds.includes('curated:vat'), vat.top], ['bill', true, true]);
  assert.ok(matters.items.some(m => m.id === 'm:x'));
  const http = JSON.parse(readFileSync(join(dir, 'state/http.json'), 'utf8')) as Record<string, unknown>;
  assert.ok(Object.keys(http).some(u => u.includes('www.shugiin.go.jp')), '情報源の取得は、変化を見る記録に残す');
  assert.deepEqual(Object.keys(http).filter(u => u.includes('www.mof.go.jp')), [], '資料を探して読んだ発表ページは、記録に残さない（ファイルが増えつづけないように）');
  const archive = readFileSync(join(dir, `updates/archive/${today.slice(0, 7)}.json`), 'utf8');
  assert.match(archive, /gaiyo\.pdf/, '資料を付けた項目は、保管用ファイルにも書く');

  // 2回目：一覧が変わらなければ議案は取りに行かないが、段階は記録した法案の項目から合わせつづける
  const again = run(dir, []);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(again.stdout, /衆議院 議案情報: 前回から変化なし/);
  assert.match(again.stdout, /○ 発表に付いた資料: 0件を確かめ/);
  const latest2 = JSON.parse(readFileSync(join(dir, 'updates/latest.json'), 'utf8')) as UpdatesFile;
  assert.equal(latest2.items.find(i => i.id === 'curated:vat')!.stage?.label, '参議院で審議中');
  assert.deepEqual(latest2.items.find(i => i.id === 'mof:a')!.docs?.length, 1, '資料は引き継ぐ');
});

test('collect --dry-run：何も書き出さない', () => {
  const dir = setup();
  const before = readFileSync(join(dir, 'updates/latest.json'), 'utf8');
  const r = run(dir, ['--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /--dry-run のため、書き出していません/);
  assert.equal(readFileSync(join(dir, 'updates/latest.json'), 'utf8'), before);
  assert.equal(existsSync(join(dir, 'matters.json')), false);
  assert.equal(existsSync(join(dir, 'state/gian.json')), false);
});
