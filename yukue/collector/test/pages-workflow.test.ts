import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { asList, asMap, parseWorkflow } from './workflow.ts';

// 公開のワークフロー（.github/workflows/yukue-pages.yml）は、main に入るまで GitHub で動かせない。
// そこで、ファイルの形を読み、Pages のサイトがあるかを決める行を、このファイルから取り出して、にせの gh で答えごとに動かす。

const FILE = fileURLToPath(new URL('../../../.github/workflows/yukue-pages.yml', import.meta.url));
const workflow = parseWorkflow(readFileSync(FILE, 'utf8'));
const jobs = asMap(workflow.jobs, 'jobs');
const MAIN = "github.ref == 'refs/heads/main'";

test('公開のワークフロー：サイトがあるかを聞く段は、Pages を読む権限だけで、取り出しも依存の導入もしない', () => {
  assert.deepEqual(Object.keys(jobs), ['check', 'build', 'deploy']);
  const check = asMap(jobs.check, 'jobs.check');
  // 段に書いた権限は、ワークフローの既定に代わる。書かなかったもの（contents など）は none になる
  assert.deepEqual(check.permissions, { pages: 'read' });
  assert.equal(check.if, MAIN);
  assert.equal(typeof check['timeout-minutes'], 'number');
  assert.deepEqual(check.outputs, { publish: '${{ steps.ask.outputs.publish }}' });
  const steps = asList(check.steps, 'jobs.check.steps');
  assert.equal(steps.length, 1, '聞く1歩だけ（取り出し・依存の導入をしない）');
  const ask = asMap(steps[0], 'jobs.check.steps[0]');
  assert.equal(ask.id, 'ask');
  assert.equal(ask.uses, undefined);
  // shell を書かないので、GitHub は「bash -e {0}」で動かす。テストも同じ形で動かす
  assert.equal(ask.shell, undefined);
  assert.equal(check.defaults, undefined);
  assert.deepEqual(ask.env, { GH_TOKEN: '${{ github.token }}' });
});

test('公開のワークフロー：ビルドは聞く段を待ち、「公開しない」と決まったときと main 以外では動かない。公開の段・権限・同時実行は前のまま', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.deepEqual(workflow.concurrency, { group: 'yukue-pages', 'cancel-in-progress': true });
  const on = asMap(workflow.on, 'on');
  assert.deepEqual(asMap(on.push, 'on.push').branches, ['main']);
  assert.ok(Object.hasOwn(on, 'workflow_dispatch'));

  const build = asMap(jobs.build, 'jobs.build');
  assert.equal(build.needs, 'check');
  assert.equal(build.if, `${MAIN} && needs.check.outputs.publish != 'false'`);
  assert.equal(build.permissions, undefined, 'ビルドはワークフローの既定（contents: read）のまま');
  const upload = asList(build.steps, 'jobs.build.steps').map((s) => asMap(s, 'step')).find((s) => s.uses === 'actions/upload-pages-artifact@v4');
  assert.deepEqual(upload?.with, { path: 'yukue/web/dist' });

  const deploy = asMap(jobs.deploy, 'jobs.deploy');
  assert.equal(deploy.needs, 'build');
  // 条件を持たないので、ビルドが飛ばされれば公開も飛ばされ、ビルドが成功すればこれまでどおり公開する
  assert.equal(deploy.if, undefined);
  assert.deepEqual(deploy.permissions, { pages: 'write', 'id-token': 'write' });
  assert.deepEqual(deploy.environment, { name: 'github-pages', url: '${{ steps.deployment.outputs.page_url }}' });
  assert.deepEqual(deploy.steps, [{ name: 'Deploy', id: 'deployment', uses: 'actions/deploy-pages@v4' }]);
});

test('公開のワークフロー：main 以外では、どの段も動かない', () => {
  // どの段も、自分の条件に main を持つか、main を条件に持つ段だけを待つ（always() などで待ちを越えない）
  const guarded = new Set<string>();
  for (const [id, value] of Object.entries(jobs)) {
    const job = asMap(value, id);
    const cond = typeof job.if === 'string' ? job.if : '';
    assert.doesNotMatch(cond, /always\(\)|cancelled\(\)|failure\(\)/, `${id} は、待つ段が飛ばされても動く条件を持たない`);
    const needs = job.needs === undefined ? [] : typeof job.needs === 'string' ? [job.needs] : asList(job.needs, `${id}.needs`).map(String);
    const own = cond === MAIN || cond.startsWith(`${MAIN} && `);
    assert.ok(own || (needs.length > 0 && needs.every((n) => guarded.has(n))), `${id} は main だけで動く`);
    guarded.add(id);
  }
  assert.deepEqual([...guarded], ['check', 'build', 'deploy']);
});

// ---- 決める行を、答えごとに動かす ----

const askScript = String(asMap(asList(asMap(jobs.check, 'jobs.check').steps, 'steps')[0], 'ask').run);
const REPO = 'owner/repo';

/** 決める行が使う道具。GitHub のサーバーには、どれも入っている */
const TOOLS = ['cat', 'head', 'sed', 'awk', 'jq', 'timeout'];
const whereIs = (name: string): string => (spawnSync('bash', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout ?? '').trim();
const missingTools = ['bash', ...TOOLS].filter((name) => !whereIs(name).startsWith('/'));
/**
 * 手元のコンピューターに道具がないとき（たとえば timeout や jq のない環境）は、決める行を動かす確かめだけを、理由を出して飛ばす。
 * GitHub の上（GITHUB_ACTIONS）では飛ばさない：道具がなければ、下の toolsDir が失敗にする
 */
const skipRun: string | false = missingTools.length > 0 && process.env.GITHUB_ACTIONS !== 'true'
  ? `このコンピューターに ${missingTools.join('・')} がないので、決める行を動かす確かめを飛ばします（GitHub の上では、飛ばさずに確かめます）`
  : false;

/** 行が使う道具だけを入れたフォルダー（にせの gh は別に置く）。本物の gh が PATH に入らないようにする */
function toolsDir(root: string, without: string[] = []): string {
  const dir = join(root, 'tools');
  mkdirSync(dir);
  for (const name of TOOLS) {
    if (without.includes(name)) continue;
    const found = whereIs(name);
    assert.ok(found.startsWith('/'), `${name} がこのコンピューターにありません`);
    symlinkSync(found, join(dir, name));
  }
  return dir;
}

interface Answer {
  /** gh が標準出力に出すもの（gh api -i：1行目が状態、見出しは CRLF、空行のあとに本文） */
  stdout?: string;
  stderr?: string;
  exit?: number;
  /** gh を置かない */
  noGh?: boolean;
  /** jq を置かない */
  noJq?: boolean;
  token?: string;
}

/** 本物の gh api -i と同じ形の答え（状態の行は LF、見出しは CRLF） */
function http(statusLine: string, body: string, contentType = 'application/json; charset=utf-8'): string {
  return `${statusLine}\nContent-Type: ${contentType}\r\nX-Github-Request-Id: 0000:0000\r\n\r\n${body}`;
}

function runAsk(answer: Answer) {
  const root = mkdtempSync(join(tmpdir(), 'yukue-pages-'));
  const tools = toolsDir(root, answer.noJq ? ['jq'] : []);
  const fake = join(root, 'fake');
  mkdirSync(fake);
  const calls = join(root, 'calls.txt');
  writeFileSync(calls, '');
  if (!answer.noGh) {
    writeFileSync(join(root, 'stdout.txt'), answer.stdout ?? '');
    writeFileSync(join(root, 'stderr.txt'), answer.stderr ?? '');
    // 本物の gh と同じく、GH_TOKEN が空なら何も聞かずに終了コード 4 で終わる
    writeFileSync(join(fake, 'gh'), [
      '#!/bin/bash',
      `printf '%s\\n' "$*" >> '${calls}'`,
      'if [ -z "$GH_TOKEN" ]; then echo "gh: To use GitHub CLI in a GitHub Actions workflow, set the GH_TOKEN environment variable." >&2; exit 4; fi',
      `cat '${join(root, 'stdout.txt')}'`,
      `cat '${join(root, 'stderr.txt')}' >&2`,
      `exit ${answer.exit ?? 0}`,
      ''
    ].join('\n'));
    chmodSync(join(fake, 'gh'), 0o755);
  }
  const temp = join(root, 'runner-temp');
  mkdirSync(temp);
  const output = join(root, 'output.txt');
  const summary = join(root, 'summary.md');
  writeFileSync(output, '');
  writeFileSync(summary, '');
  const script = join(root, 'ask.sh');
  writeFileSync(script, askScript);
  // GitHub が shell を書かない run の行を動かすときと同じ「bash -e」で動かす
  const r = spawnSync('/bin/bash', ['--noprofile', '--norc', '-e', script], {
    encoding: 'utf8',
    env: { PATH: [fake, tools].join(delimiter), GH_TOKEN: answer.token ?? 'token', GITHUB_REPOSITORY: REPO, RUNNER_TEMP: temp, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary, LC_ALL: 'C.UTF-8' }
  });
  const out = r.stdout;
  return {
    code: r.status,
    out,
    err: r.stderr,
    output: readFileSync(output, 'utf8'),
    summary: readFileSync(summary, 'utf8'),
    calls: readFileSync(calls, 'utf8'),
    notices: out.split('\n').filter((l) => l.startsWith('::notice')),
    warnings: out.split('\n').filter((l) => l.startsWith('::warning')),
    errors: out.split('\n').filter((l) => l.startsWith('::error'))
  };
}

const NOT_FOUND = '{"message":"Not Found","documentation_url":"https://docs.github.com/rest/pages/pages#get-a-apiname-pages-site","status":"404"}';
const site = (buildType: string | null, source: object | null) => JSON.stringify({ url: `https://api.github.com/repos/${REPO}/pages`, status: 'built', cname: null, custom_404: false, html_url: 'https://owner.github.io/repo/', build_type: buildType, source, public: true, https_enforced: true });

/** 進むとき：publish=true が1つだけ、知らせ（notice）とまとめはなし、警告は warnings 個 */
function assertGo(r: ReturnType<typeof runAsk>, warnings: number) {
  assert.equal(r.code, 0, r.out + r.err);
  assert.equal(r.output, 'publish=true\n');
  assert.equal(r.notices.length, 0);
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, warnings, r.out);
  assert.equal(r.summary, '');
}

test('サイトがない（404）：公開しない。知らせを1つ出し、まとめのページに理由と始め方を書く。実行は成功', { skip: skipRun }, () => {
  for (const status of ['HTTP/2.0 404 Not Found', 'HTTP/1.1 404 Not Found']) {
    const r = runAsk({ stdout: http(status, NOT_FOUND), stderr: 'gh: Not Found (HTTP 404)\n', exit: 1 });
    assert.equal(r.code, 0, r.out + r.err);
    assert.equal(r.calls, `api -i repos/${REPO}/pages\n`, '読むだけの問い合わせを1回');
    assert.equal(r.output, 'publish=false\n');
    assert.equal(r.notices.length, 1);
    assert.match(r.notices[0], /^::notice title=サイトは公開していません::.*GitHub Pages が使われていない/);
    assert.match(r.notices[0], /Settings → Pages → Build and deployment → Source で「GitHub Actions」を選び、このワークフローを手で実行してください/);
    assert.equal(r.warnings.length + r.errors.length, 0);
    assert.match(r.summary, /^### サイトは公開していません\n/);
    assert.match(r.summary, /GitHub Pages が使われていない（Pages のサイトがない）ので、ビルドも公開もしませんでした。/);
    assert.match(r.summary, /1\. Settings → Pages → Build and deployment → Source で「GitHub Actions」を選ぶ/);
    assert.match(r.summary, /2\. Actions の画面から、このワークフロー（Yukue pages）を手で実行する/);
    assert.ok(r.summary.split('\n').filter(Boolean).length <= 5, 'まとめは短く');
  }
});

test('サイトがあり、Source が GitHub Actions：これまでどおりビルドと公開に進む（警告なし）', { skip: skipRun }, () => {
  for (const status of ['HTTP/2.0 200 OK', 'HTTP/1.1 200 OK']) {
    const r = runAsk({ stdout: http(status, site('workflow', null)) });
    assertGo(r, 0);
    assert.match(r.out, /Pages のサイトがあります/);
  }
});

test('サイトがあり、Source がブランチ：警告を出して、ビルドと公開に進む（判断は公開の段に任せる）', { skip: skipRun }, () => {
  for (const buildType of ['legacy', null]) {
    const r = runAsk({ stdout: http('HTTP/2.0 200 OK', site(buildType, { branch: 'gh-pages', path: '/' })) });
    assertGo(r, 1);
    assert.match(r.warnings[0], /^::warning title=Pages の Source が「GitHub Actions」ではありません::/);
    assert.match(r.warnings[0], new RegExp(`build_type：${buildType}`));
  }
});

test('聞けなかった・思いがけない答え：警告を出して、ビルドと公開に進む（確かめの失敗で、公開の失敗を隠さない）', { skip: skipRun }, () => {
  const cases: [string, Answer, RegExp][] = [
    ['403', { stdout: http('HTTP/2.0 403 Forbidden', '{"message":"Resource not accessible by integration"}'), stderr: 'gh: Resource not accessible by integration (HTTP 403)\n', exit: 1 }, /GitHub の答え：HTTP 403。/],
    ['500', { stdout: http('HTTP/2.0 500 Internal Server Error', ''), stderr: 'gh: HTTP 500\n', exit: 1 }, /GitHub の答え：HTTP 500。/],
    ['転送（301）', { stdout: http('HTTP/2.0 301 Moved Permanently', '{"message":"Moved Permanently"}'), exit: 1 }, /GitHub の答え：HTTP 301。/],
    ['通信できない', { stdout: '', stderr: 'error connecting to api.github.com\n', exit: 1 }, /GitHub の答え：なし。/],
    // gh の知らせの最後に改行がなくても、何行あっても、警告は行の頭から出る
    ['知らせに改行がない', { stdout: '', stderr: 'error connecting to api.github.com', exit: 1 }, /GitHub の答え：なし。/],
    ['知らせが2行', { stdout: http('HTTP/2.0 403 Forbidden', '{}'), stderr: 'gh: Forbidden (HTTP 403)\nTry again later\n', exit: 1 }, /GitHub の答え：HTTP 403。/],
    ['答えが空', { stdout: '', exit: 0 }, /GitHub の答え：なし。/],
    ['gh がない', { noGh: true }, /GitHub の答え：なし。/],
    ['鍵が空', { stdout: http('HTTP/2.0 404 Not Found', NOT_FOUND), exit: 1, token: '' }, /GitHub の答え：なし。/],
    ['状態の行がない', { stdout: '{"message":"Not Found"}\n', exit: 1 }, /GitHub の答え：なし。/]
  ];
  for (const [name, answer, said] of cases) {
    const r = runAsk(answer);
    assertGo(r, 1);
    assert.match(r.warnings[0], /^::warning title=Pages のサイトがあるかを確かめられませんでした::/, name);
    assert.match(r.warnings[0], said, name);
  }
});

test('200 でも本文を読めない：警告を出して、ビルドと公開に進む', { skip: skipRun }, () => {
  const cases: [string, Answer][] = [
    ['本文が空', { stdout: http('HTTP/2.0 200 OK', '') }],
    ['本文が JSON でない', { stdout: http('HTTP/2.0 200 OK', '<!DOCTYPE html><html><body>Pages</body></html>', 'text/html; charset=utf-8') }],
    ['本文が JSON の並び', { stdout: http('HTTP/2.0 200 OK', '[]') }],
    ['jq がない', { stdout: http('HTTP/2.0 200 OK', site('workflow', null)), noJq: true }]
  ];
  for (const [name, answer] of cases) {
    const r = runAsk(answer);
    assertGo(r, 1);
    assert.match(r.warnings[0], /^::warning title=Pages の設定を読み取れませんでした::/, name);
  }
});

test('決める行は、GitHub の値（${{ }}）を直接は含まず、環境変数だけを使う（このテストで、そのまま動かせるように）', () => {
  assert.doesNotMatch(askScript, /\$\{\{/);
  // gh を呼ぶのは、読むだけの問い合わせの1か所だけ（コメントの行は除く）
  const calls = askScript.split('\n').filter((l) => !l.trimStart().startsWith('#') && /(^|[\s;|&(])gh\s/.test(l));
  assert.deepEqual(calls.map((l) => l.trim()), ['timeout 60 gh api -i "repos/$GITHUB_REPOSITORY/pages" > "$answer" 2> "$RUNNER_TEMP/pages-error.txt" || true']);
});
