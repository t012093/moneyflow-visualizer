import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asList, asMap, parseWorkflow } from './workflow.ts';

// 毎日の収集のワークフロー（.github/workflows/yukue-collect.yml）の、実データのテストの段（id: realdata）。
// この段は、落ちても固まっても、集めたデータのパッチとコミットを止めない。GitHub で動かさないと確かめられないので、ファイルの形で確かめる。
const FILE = fileURLToPath(new URL('../../../.github/workflows/yukue-collect.yml', import.meta.url));

test('収集のワークフロー：実データのテストの段は、落ちても固まっても、集めたデータのパッチとコミットへ進み、落ちたことを report の段へ渡す', () => {
  const job = asMap(asMap(parseWorkflow(readFileSync(FILE, 'utf8')).jobs, 'jobs').collect, 'jobs.collect');
  const steps = asList(job.steps, 'jobs.collect.steps').map((s, i) => asMap(s, `jobs.collect.steps[${i}]`));
  const at = steps.findIndex(s => s.id === 'realdata');
  const pack = steps.findIndex(s => s.id === 'package');
  assert.ok(at >= 0, '実データのテストの段（id: realdata）がある');
  assert.ok(pack > at, '実データのテストの段は、データのパッチの段（id: package）より前');
  const step = steps[at];
  assert.equal(step['continue-on-error'], true, '落ちても先へ進む');
  // 段の時間切れは段の失敗になり、continue-on-error で先へ進む。段に上限が無いと、固まったときにジョブの時間切れで
  // ジョブごと止まり、パッチもコミットも動かない。上限は、ジョブの上限の3分の1まで（集めることに時間を残す）
  const own = step['timeout-minutes'];
  const all = job['timeout-minutes'];
  assert.equal(typeof own, 'number', '段に時間の上限（timeout-minutes）がある');
  assert.equal(typeof all, 'number', 'ジョブに時間の上限がある');
  assert.ok((own as number) * 3 <= (all as number), `段の上限 ${String(own)} 分は、ジョブの上限 ${String(all)} 分の3分の1まで`);
  // 落ちた・時間切れ（outcome が failure）は、realdata を false にして report の段へ渡す
  assert.match(String(asMap(job.outputs, 'jobs.collect.outputs').realdata), /steps\.realdata\.outcome == 'failure' && 'false'/);
});
