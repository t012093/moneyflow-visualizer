import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asList, asMap, parseWorkflow } from './workflow.ts';

// 画面の確かめ（yukue/web/scripts/browser-check*.cjs）は、どれも npm のスクリプトになっていて、CI（.github/workflows/yukue-ci.yml の
// browser のジョブ）がそのスクリプトを回す。新しい確かめを足しても、スクリプトか CI の段を足し忘れると、だれも回さないまま古びる。
const WEB = fileURLToPath(new URL('../../web/', import.meta.url));
const CI = fileURLToPath(new URL('../../../.github/workflows/yukue-ci.yml', import.meta.url));

test('CI：画面の確かめのファイルは、どれも npm のスクリプトになっていて、CI の browser のジョブがそれを回す', () => {
  const files = readdirSync(`${WEB}scripts`).filter(f => /^browser-check.*\.cjs$/.test(f)).sort();
  assert.ok(files.length >= 7, `画面の確かめのファイルが見つかる（${files.join(', ')}）`);
  const scripts = (JSON.parse(readFileSync(`${WEB}package.json`, 'utf8')) as { scripts: Record<string, string> }).scripts;
  const job = asMap(asMap(parseWorkflow(readFileSync(CI, 'utf8')).jobs, 'jobs').browser, 'jobs.browser');
  const runs = asList(job.steps, 'jobs.browser.steps')
    .map((s, i) => asMap(s, `jobs.browser.steps[${i}]`).run)
    .filter((r): r is string => typeof r === 'string')
    .map(r => r.trim());
  for (const f of files) {
    const name = Object.keys(scripts).find(k => scripts[k] === `node scripts/${f}`);
    assert.ok(name, `${f} を回す npm のスクリプトがある（package.json の scripts）`);
    assert.ok(runs.includes(`npm run ${name}`), `CI の browser のジョブに「npm run ${name}」の段がある`);
  }
});

test('CI：同時に走らせる組は、全体の確かめを分けた 1/N 〜 N/N がそろっていて、どの確かめの段も、どれかの組が走らせる', () => {
  const job = asMap(asMap(parseWorkflow(readFileSync(CI, 'utf8')).jobs, 'jobs').browser, 'jobs.browser');
  const matrix = asMap(asMap(job.strategy, 'jobs.browser.strategy').matrix, 'jobs.browser.strategy.matrix');
  const parts = asList(matrix.include, 'jobs.browser.strategy.matrix.include').map((p, i) => asMap(p, `include[${i}]`));
  const shards = parts.map(p => p.shard).filter((s): s is string => typeof s === 'string').sort();
  assert.ok(shards.length >= 2, `全体の確かめを分けている（${shards.join(', ')}）`);
  assert.deepEqual(shards, shards.map((_, i) => `${i + 1}/${shards.length}`), '1/N から N/N まで、1つずつ');
  const steps = asList(job.steps, 'jobs.browser.steps').map((s, i) => asMap(s, `jobs.browser.steps[${i}]`));
  for (const s of steps.filter(s => typeof s.run === 'string' && /browser-check/.test(s.run))) {
    const key = /^matrix\.(\w+)/.exec(typeof s.if === 'string' ? s.if : '')?.[1];
    assert.ok(key, `「${String(s.name)}」は、組の印（matrix.…）で走る`);
    assert.ok(parts.some(p => p[key]), `「${String(s.name)}」を走らせる組（${key}）がある`);
  }
});
