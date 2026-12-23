import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asList, asMap, parseWorkflow, type YamlMap, type YamlValue } from './workflow.ts';

// 毎日の収集のワークフロー（.github/workflows/yukue-collect.yml）の、集める前のテストの段と、集めたあとの実データのテストの段（id: realdata）。
// 集める前の段は、しくみだけを確かめる（人がデータや文書を直しただけで、収集が止まらないように）。集めたあとの段は、落ちても固まっても、
// 集めたデータのパッチとコミットを止めない。GitHub で動かさないと確かめられないので、ファイルの形を読み、段の行を取り出して動かす。
const WORKFLOWS = fileURLToPath(new URL('../../../.github/workflows/', import.meta.url));
const TESTS = fileURLToPath(new URL('./', import.meta.url));
const WEB_SCRIPTS = fileURLToPath(new URL('../../web/scripts/', import.meta.url));

const stepsOf = (file: string, job: string): YamlMap[] => {
  const j = asMap(asMap(parseWorkflow(readFileSync(join(WORKFLOWS, file), 'utf8')).jobs, 'jobs')[job], `jobs.${job}`);
  return asList(j.steps, `jobs.${job}.steps`).map((s, i) => asMap(s, `jobs.${job}.steps[${i}]`));
};
const collectJob = asMap(asMap(parseWorkflow(readFileSync(join(WORKFLOWS, 'yukue-collect.yml'), 'utf8')).jobs, 'jobs').collect, 'jobs.collect');
const collectSteps = stepsOf('yukue-collect.yml', 'collect');
const realdata = collectSteps.find(s => s.id === 'realdata');

/** ソースの中の、関数 name を呼んでいる所の、かっこの中身（文字列の中のかっこは、対になっているものとして数える） */
function callsOf(text: string, name: string): string[] {
  return [...text.matchAll(new RegExp(`\\b${name}\\(`, 'g'))].map(m => {
    const from = m.index + m[0].length;
    let depth = 1;
    let at = from;
    for (; at < text.length && depth; at++) depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
    return text.slice(from, at - 1);
  });
}

test('集める前のテスト：毎日の収集と毎週の目録は、しくみのテストだけ（npm run test:collect）を、集める前に走らせる', () => {
  for (const [file, job] of [['yukue-collect.yml', 'collect'], ['yukue-datasets.yml', 'datasets']] as const) {
    const runs = stepsOf(file, job).map(s => String(s.run ?? ''));
    const first = runs.findIndex(r => r.includes('node src/cli.ts'));
    const tests = runs.flatMap((r, i) => (/\bnpm (?:test|run test)\b/.test(r) && i < first ? [r.trim()] : []));
    assert.deepEqual([first > 0, tests], [true, ['npm run test:collect']], file);
  }
});

test('しくみのテスト（test:collect）：外すのは、保存したデータ・人が書いたもの・文書のテストの3つだけで、残りは、そのどれも読まない', () => {
  const { scripts } = JSON.parse(readFileSync(join(TESTS, '../package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(scripts.test, 'node --test "test/*.test.ts"', 'npm test（Yukue CI）は、すべて');
  const left = /^node --test "test\/!\((.+)\)\.test\.ts"$/.exec(scripts['test:collect'] ?? '')?.[1].split('|') ?? [];
  assert.deepEqual(left, ['real', 'hands', 'docs']);
  // ほかのテストが、保存したデータ（yukue/data）や文書を読むと、その手直しで収集が止まる。読むテストは、上の3つのどれかに書く。
  // config.ts の DATA_DIR も、ふだんの実行では yukue/data のこと（場所を書かずに読めてしまう）なので、これも数える。
  // 収集のコマンド（src/cli.ts）を、データの場所（YUKUE_DATA_DIR）を渡さずに動かすのも、同じ
  const reads = readdirSync(TESTS).filter(f => {
    if (!f.endsWith('.test.ts')) return false;
    const text = readFileSync(join(TESTS, f), 'utf8');
    const named = /'(?:\.\.\/){2}(?:data|docs|README\.md)?(?:\/[^']*)?'/.test(text.replace(/^import .*$/gm, ''));
    const config = /^import [^;]*(?:\bDATA_DIR\b|\* as )[^;]*from '\.\.\/src\/config\.ts'/m.test(text) || /\bimport\(\s*'\.\.\/src\/config\.ts'/.test(text);
    return named || config || callsOf(text, 'spawnSync').some(call => /\bcli\b/i.test(call) && !call.includes('YUKUE_DATA_DIR'));
  });
  assert.deepEqual(reads.sort(), left.map(n => `${n}.test.ts`).sort());
});

test('収集のワークフロー：実データのテストの段は、落ちても固まっても、集めたデータのパッチとコミットへ進み、落ちたことを report の段へ渡す', () => {
  const at = collectSteps.findIndex(s => s.id === 'realdata');
  const pack = collectSteps.findIndex(s => s.id === 'package');
  assert.ok(at >= 0, '実データのテストの段（id: realdata）がある');
  assert.ok(pack > at, '実データのテストの段は、データのパッチの段（id: package）より前');
  const step = collectSteps[at]!;
  assert.equal(step['continue-on-error'], true, '落ちても先へ進む');
  // 段の時間切れは段の失敗になり、continue-on-error で先へ進む。段に上限が無いと、固まったときにジョブの時間切れで
  // ジョブごと止まり、パッチもコミットも動かない。上限は、ジョブの上限の3分の1まで（集めることに時間を残す）
  const own = step['timeout-minutes'];
  const all = collectJob['timeout-minutes'];
  assert.equal(typeof own, 'number', '段に時間の上限（timeout-minutes）がある');
  assert.equal(typeof all, 'number', 'ジョブに時間の上限がある');
  assert.ok((own as number) * 3 <= (all as number), `段の上限 ${String(own)} 分は、ジョブの上限 ${String(all)} 分の3分の1まで`);
  // 落ちた・時間切れ（outcome が failure）は、realdata を false にして report の段へ渡す
  assert.match(String(asMap(collectJob.outputs, 'jobs.collect.outputs').realdata), /steps\.realdata\.outcome == 'failure' && 'false'/);
});

test('知らせる段（report）：情報源の調子が悪いとき・実データのテストが落ちたとき・取り込みに失敗したときに、データのコミットのあとで、実行を失敗にする', () => {
  const report = (file: string) => asMap(asMap(parseWorkflow(readFileSync(join(WORKFLOWS, file), 'utf8')).jobs, 'jobs').report, `${file} の jobs.report`);
  for (const [file, needs, when] of [
    ['yukue-collect.yml', ['collect', 'commit'], ["needs.collect.outputs.healthy == 'false'", "needs.collect.outputs.realdata == 'false'"]],
    ['yukue-datasets.yml', ['datasets', 'commit'], ["needs.datasets.outputs.rs == 'failure'", "needs.datasets.outputs.catalog == 'failure'"]]
  ] as const) {
    const job = report(file);
    assert.deepEqual(asList(job.needs, `${file} の needs`), needs, `${file}：コミットを待ってから知らせる`);
    // always() が無いと、変化がなく commit を飛ばした回に、知らせる段も飛ぶ。どれか1つでも当てはまれば知らせる
    assert.equal(String(job.if), `always() && (${when.join(' || ')})`, file);
  }
  // 段の行を動かす：どちらのわけでも失敗で終わり、わけを1行で言う
  const run = String(asMap(asList(report('yukue-collect.yml').steps, 'steps')[0]!, 'steps[0]').run);
  const said = (env: Record<string, string>) => {
    const r = spawnSync('bash', ['-e', '-c', run], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, HEALTHY: 'true', REALDATA: 'true', REALDATA_FAILED: '', ...env } });
    return { code: r.status, notes: r.stdout.split('\n').filter(l => l.startsWith('::error::')) };
  };
  const sick = said({ HEALTHY: 'false' });
  assert.deepEqual([sick.code, sick.notes.length], [1, 1]);
  assert.match(sick.notes[0]!, /情報源/);
  const bad = said({ REALDATA: 'false', REALDATA_FAILED: 'collector「実際のデータ：部首の字」' });
  assert.deepEqual([bad.code, bad.notes.length], [1, 1]);
  assert.ok(bad.notes[0]!.includes('collector「実際のデータ：部首の字」'), bad.notes[0]);
  assert.match(said({ REALDATA: 'false' }).notes[0]!, /途中で止まりました/, '名前が無くても、黙らない');
  assert.equal(said({ HEALTHY: 'false', REALDATA: 'false' }).notes.length, 2);
});

test('連絡先・名乗り・AIの鍵：外へ取りに行く段・AIを呼ぶ段・画面をつくる段にだけ渡す（導入・テスト・まとめる段や、ジョブの全体には渡さない）', () => {
  const has = (v: YamlValue | undefined, name: string): boolean =>
    typeof v === 'string' ? v.includes(name) : v !== null && typeof v === 'object' && Object.values(v).some(x => has(x, name));
  const given: Record<string, string[]> = {};
  for (const file of readdirSync(WORKFLOWS).filter(f => /^yukue-.*\.yml$/.test(f)).sort()) {
    const { jobs, ...top } = parseWorkflow(readFileSync(join(WORKFLOWS, file), 'utf8'));
    for (const name of ['vars.YUKUE_CONTACT_URL', 'vars.YUKUE_USER_AGENT', 'secrets.']) {
      const at = has(top, name) ? ['（ジョブの外）'] : [];
      for (const [id, j] of Object.entries(asMap(jobs, `${file} の jobs`))) {
        const { steps, ...rest } = asMap(j, id);
        if (has(rest, name)) at.push(`${id}（段の外）`);
        for (const s of asList(steps, `${id}.steps`)) if (has(s, name)) at.push(String(asMap(s, id).name));
      }
      if (at.length) (given[name] ??= []).push(...at.map(s => `${file} ${s}`));
    }
  }
  const FETCH = ['yukue-collect.yml Collect', 'yukue-compare.yml Compare', 'yukue-datasets.yml Review sheets (rs)', 'yukue-datasets.yml Data catalogue (catalog --full)'];
  assert.deepEqual(given, {
    'vars.YUKUE_CONTACT_URL': [...FETCH, 'yukue-pages.yml Build'],
    'vars.YUKUE_USER_AGENT': FETCH,
    'secrets.': ['yukue-collect.yml Collect', 'yukue-compare.yml Compare']
  });
});

// ---- 実データのテストの段の行を、にせの npm と、小さなテストで動かす ----

const PASS = "import { test } from 'node:test';\ntest('実際のデータ：合っている', () => {});\n";
const FAIL = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('実際のデータ：合っている', () => {});\ntest('実際のデータ：部首の字 #1 が無い', () => { assert.equal(1, 2); });\n";
const LOST = "import './nothing.ts';\n";
const vitest = (files: { name: string; status: string; message?: string; bad?: string[] }[]) => JSON.stringify({
  testResults: files.map(f => ({ name: f.name, status: f.status, message: f.message ?? '', assertionResults: (f.bad ?? []).map(n => ({ status: 'failed', fullName: n })) }))
});

/** 段の行を、GitHub と同じ「bash -e」で動かす。画面のテストは、にせの npm が、渡した中身を結果のファイルに書いて済ませる（web が null なら、導入で落ちる） */
function runStep(collector: string, web: { code: number; json: (cwd: string) => string } | null): { code: number | null; out: string; result: Record<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-realdata-'));
  for (const d of ['collector/test', 'web', 'temp', 'bin']) mkdirSync(join(dir, d), { recursive: true });
  writeFileSync(join(dir, 'collector/test/real.test.ts'), collector);
  writeFileSync(join(dir, 'collector/package.json'), '{ "type": "module" }');
  symlinkSync(WEB_SCRIPTS, join(dir, 'web/scripts'));
  const cwd = join(dir, 'web');
  if (web) writeFileSync(join(dir, 'answer.json'), web.json(cwd));
  writeFileSync(join(dir, 'bin/npm'), `#!/bin/bash
if [ "$1" = ci ]; then exit ${web ? 0 : 1}; fi
[ "$1 $2 $3" = "run test:real --" ] || exit 9
for a in "$@"; do case "$a" in --outputFile.json=*) cp "${join(dir, 'answer.json')}" "\${a#--outputFile.json=}";; esac; done
exit ${web?.code ?? 0}
`);
  chmodSync(join(dir, 'bin/npm'), 0o755);
  const script = join(dir, 'step.sh');
  writeFileSync(script, String(realdata?.run));
  writeFileSync(join(dir, 'output'), '');
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH ?? ''}`, RUNNER_TEMP: join(dir, 'temp'), GITHUB_OUTPUT: join(dir, 'output') };
  // このテスト自身も node --test の中で動いている。その印が残っていると、中の node --test は何も走らせずに終わる
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync('bash', ['-e', script], { cwd, encoding: 'utf8', timeout: 60_000, env });
  const result = Object.fromEntries(readFileSync(join(dir, 'output'), 'utf8').split('\n').filter(Boolean).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  return { code: r.status, out: r.stdout + r.stderr, result };
}

test('実データのテストの段：収集システムと画面の両方を走らせ、どちらかが落ちたら、落ちたテストの名前を1行で渡す', () => {
  const ok = { code: 0, json: () => vitest([]) };
  const bad = { code: 1, json: (cwd: string) => vitest([{ name: join(cwd, 'src/lib/updates.real.test.ts'), status: 'failed', bad: ['人が書いた動きの写し（実データ） 同じ'] }, { name: join(cwd, 'src/lib/a.real.test.ts'), status: 'failed', message: 'Error: 読めない\n  at x' }]) };
  const web = 'src/lib/updates.real.test.ts「人が書いた動きの写し（実データ） 同じ」 ／ src/lib/a.real.test.ts（読み込めませんでした：Error: 読めない）';

  const both = runStep(PASS, ok);
  assert.deepEqual([both.code, both.result], [0, { passed: 'true' }], both.out);
  assert.match(both.out, /実際のデータ：合っている/, 'ログには、走らせたテストを出す');
  // 収集システムが落ちても、画面のテストも走らせる
  const left = runStep(FAIL, ok);
  assert.deepEqual([left.code, left.result], [0, { passed: 'false', failed: 'collector「実際のデータ：部首の字 #1 が無い」' }], left.out);
  assert.deepEqual(runStep(PASS, bad).result, { passed: 'false', failed: web });
  assert.deepEqual(runStep(FAIL, bad).result, { passed: 'false', failed: `collector「実際のデータ：部首の字 #1 が無い」 ／ ${web}` });
  // テストが走る前に止まったとき（読み込めない・依存の導入で落ちた）も、黙って通さない
  assert.deepEqual(runStep(LOST, ok).result, { passed: 'false', failed: 'collector の real.test.ts（読み込めませんでした。わけは、ログを見てください）' });
  assert.deepEqual(runStep(PASS, null).result, { passed: 'false', failed: '（画面のテストが走る前に止まりました。依存の導入か、テストの読み込みのところで止まっています。ログを見てください）' });
});
