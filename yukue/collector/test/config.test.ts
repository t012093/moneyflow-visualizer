import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SettingError, userAgentOf } from '../src/config.ts';

test('名乗り：連絡先を入れなければ、名前と「公開データを集めるもの」だけ', () => {
  assert.equal(userAgentOf(), 'yukue-collector/0.1 (public-data aggregator)');
  assert.equal(userAgentOf(undefined, undefined), 'yukue-collector/0.1 (public-data aggregator)');
});

test('名乗り：連絡先のページ（YUKUE_CONTACT_URL）を入れると、その URL を添える', () => {
  assert.equal(userAgentOf(undefined, 'https://example.org/contact'), 'yukue-collector/0.1 (+https://example.org/contact)');
  // 名前に日本語のある場所でも、ヘッダーに入れられる字だけになる
  assert.match(userAgentOf(undefined, 'https://example.org/連絡先'), /^yukue-collector\/0\.1 \(\+https:\/\/example\.org\/%[0-9A-F%]+\)$/);
});

test('名乗り：全体を決めたとき（YUKUE_USER_AGENT）は、そのまま使う', () => {
  assert.equal(userAgentOf('my-collector/2.0', 'https://example.org/contact'), 'my-collector/2.0');
  assert.equal(userAgentOf('my-collector/2.0', 'まちがった値'), 'my-collector/2.0');
});

test('名乗り：連絡先が https の URL でなければ止め、入れた値は出さない', () => {
  for (const raw of ['example.org/contact', 'http://example.org/contact', 'mailto:someone@example.org', 'someone@example.org', 'https://user:pass@example.org/']) {
    assert.throws(() => userAgentOf(undefined, raw), (e: Error) => e instanceof SettingError && e.message.includes('YUKUE_CONTACT_URL') && !e.message.includes(raw) && !e.message.includes('example.org'), raw);
  }
});

test('連絡先をまちがえて入れたとき：取りに行くコマンドは、取りに行く前に、わけを1行で言って止まる。取りに行かないコマンドは、そのまま動く', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-config-'));
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const offline = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));
  const run = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, ['--import', offline, cli, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: dir, YUKUE_USER_AGENT: '', YUKUE_CONTACT_URL: 'someone@example.org', ANTHROPIC_API_KEY: '', GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '', ...env } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  for (const args of [['collect', '--only', 'shugiin'], ['catalog']]) {
    const r = run(args);
    assert.equal(r.code, 1, `${args.join(' ')}\n${r.out}`);
    assert.ok(r.out.includes('YUKUE_CONTACT_URL は、連絡先のページの https の URL で指定してください'), r.out);
    assert.doesNotMatch(r.out, /someone@|件を取得|\n\s+at |::error/, args.join(' '));
  }
  assert.deepEqual(readdirSync(dir), [], '何も書き出さない');
  assert.match(run(['collect', '--only', 'shugiin'], { GITHUB_ACTIONS: 'true' }).out, /^::error title=設定を使えません::YUKUE_CONTACT_URL は/m);
  const listed = run(['sources']);
  assert.equal(listed.code, 0, listed.out);
  assert.match(listed.out, /^shugiin /m);
});

test('数の設定をまちがえて入れたときも、同じ：取りに行く前に、わけを1行で言って止まる。取りに行かないコマンドは、そのまま動く', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yukue-config-'));
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const offline = fileURLToPath(new URL('./fixtures/derive/offline.ts', import.meta.url));
  const run = (args: string[], env: Record<string, string>) => {
    const r = spawnSync(process.execPath, ['--import', offline, cli, ...args], { encoding: 'utf8', timeout: 60_000, env: { ...process.env, YUKUE_DATA_DIR: dir, YUKUE_USER_AGENT: '', YUKUE_CONTACT_URL: '', ANTHROPIC_API_KEY: '', GITHUB_ACTIONS: 'true', GITHUB_STEP_SUMMARY: '', ...env } });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  for (const [name, value, want] of [
    ['YUKUE_ENRICH_LIMIT', 'abc', 'YUKUE_ENRICH_LIMIT は、0 以上の数を半角で指定してください（いまの値：abc）'],
    ['YUKUE_POINTS_LIMIT', '５', 'YUKUE_POINTS_LIMIT は、0 以上の数を半角で指定してください（いまの値：５）'],
    ['YUKUE_MIN_INTERVAL_MS', '10', 'YUKUE_MIN_INTERVAL_MS は、500 以上の数を半角で指定してください（いまの値：10）']
  ] as const) {
    const r = run(['collect', '--only', 'shugiin'], { [name]: value });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`::error title=設定を使えません::${want}`), r.out);
    assert.doesNotMatch(r.out, /件を取得|\n\s+at /);
    assert.equal(run(['sources'], { [name]: value }).code, 0);
  }
  assert.deepEqual(readdirSync(dir), [], '何も書き出さない');
});
