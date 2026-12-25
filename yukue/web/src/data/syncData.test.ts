// データを写すところ（scripts/sync-data.mjs。dev と build の前に動く）を、作ったデータのフォルダーで確かめる。
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import files from './files.json';
import lazy from './lazy-files.json';

const WEB = fileURLToPath(new URL('../../', import.meta.url));
let root = '';

/** データのファイルを1つ書く（data の下の場所） */
const put = (path: string, text = '{}'): void => {
  const to = join(root, 'data', path);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, text);
};
const run = (env: Record<string, string> = {}) => {
  const { GITHUB_ACTIONS: _, ...rest } = process.env;
  const r = spawnSync(process.execPath, [join(root, 'web/scripts/sync-data.mjs')], { encoding: 'utf8', env: { ...rest, ...env } });
  return { code: r.status, said: r.stdout + r.stderr };
};
const copied = (path: string): boolean => existsSync(join(root, 'web/public/data', path));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yukue-sync-'));
  for (const f of ['scripts/sync-data.mjs', 'src/data/files.json', 'src/data/lazy-files.json']) {
    mkdirSync(dirname(join(root, 'web', f)), { recursive: true });
    copyFileSync(join(WEB, f), join(root, 'web', f));
  }
  // 書きまちがいの行を数える、収集システムと共通の部品
  mkdirSync(join(root, 'shared'));
  for (const f of ['jsonTrouble.ts', 'package.json']) copyFileSync(join(WEB, '../shared', f), join(root, 'shared', f));
  for (const f of [...Object.values(files), ...lazy.files, ...lazy.dirs.map(d => `${d}/a.json`)]) put(f);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('データを写す（sync-data）', () => {
  it('画面が読むファイルだけを写す', () => {
    put('state/memory.json');
    expect(run()).toMatchObject({ code: 0 });
    for (const f of [...Object.values(files), ...lazy.files, ...lazy.dirs.map(d => `${d}/a.json`)]) expect(copied(f)).toBe(true);
    expect(copied('state/memory.json')).toBe(false);
  });

  it('必須でないファイルが無くても写し、必須のファイルが無ければ止める', () => {
    rmSync(join(root, 'data', files.calendar));
    expect(run()).toMatchObject({ code: 0, said: expect.stringContaining('見つかりません') as string });
    rmSync(join(root, 'data', files.programs));
    expect(run()).toMatchObject({ code: 1, said: expect.stringContaining('必須のデータが足りません') as string });
  });

  it('JSON になっていないファイルが1つでもあれば、ファイルの名前と行を言って止める（画面が読めないものを公開しない）', () => {
    for (const f of [files.programs, files.calendar, lazy.files[0]!, `${lazy.dirs[0]}/b.json`]) {
      put(f, '[\n  { "id": 1 },\n]\n');
      const r = run();
      expect(r.code).toBe(1);
      expect(r.said).toContain(`data/${f}（3行めの「]」のところ。`);
      expect(copied(f)).toBe(false);
      put(f);
      expect(run().code).toBe(0);
    }
  });

  it('GitHub の上では、実行のまとめのページに出る1行の形で言う', () => {
    put(files.calendar, '[\n  { "date": "2026-12-25" "when": "12.25 金" }\n]\n');
    const { code, said } = run({ GITHUB_ACTIONS: 'true' });
    expect(code).toBe(1);
    expect(said.split('\n').filter(l => l.startsWith('::error title='))).toHaveLength(1);
    expect(said).toMatch(/::error title=[^:]+::.*data\/calendar\.json（2行めの「"when": .*」のところ。.*）。公開した画面は、前の版のままです/);
  });
});
