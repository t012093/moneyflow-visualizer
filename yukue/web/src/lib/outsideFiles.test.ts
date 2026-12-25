/**
 * 画面が web のフォルダーの外から読むファイル（サイトの名前・型・コネクターの道具の一覧）。
 * 外のファイルは、公開のきっかけ（yukue-pages.yml の paths）と、手元で動かすときに読ませてよい場所（vite.config.ts の fs.allow）の
 * 両方に入れておかないと、変えても公開が動かない・手元の画面が 403 になる。どちらも、入れ忘れても何も落ちないので、ここで確かめる。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]$/, '');
const REPO = resolve(WEB, '../..');
const read = (f: string): string => readFileSync(f, 'utf8');
/** リポジトリのいちばん上から見た場所 */
const place = (f: string): string => relative(REPO, f).replaceAll('\\', '/');

/** 画面の部品とビルドの設定が、web の外から読むファイル → それを読んでいるファイル。types は、型だけを読むもの（ビルドで消える） */
function outside(): { path: string; from: string; types: boolean }[] {
  const files = ['vite.config.ts', ...readdirSync(resolve(WEB, 'src'), { recursive: true, encoding: 'utf8' }).map(f => `src/${f}`)].filter(f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
  expect(files.length).toBeGreaterThan(100);
  return files.flatMap(f => {
    const file = resolve(WEB, f);
    // import … from '…'・export … from '…'・import '…'（名前を受け取らない形）・import('…')・new URL('…', import.meta.url)
    const REACH = /^\s*(?:import|export)\s+(type\s)?[^'"`;]*?\bfrom\s+'(\.[^']+)'|^\s*import\s+'(\.[^']+)'|\bimport\(\s*'(\.[^']+)'\s*\)|\bnew URL\(\s*'(\.[^']+)'\s*,\s*import\.meta\.url\s*\)/gm;
    return [...read(file).matchAll(REACH)]
      .map(m => ({ path: resolve(dirname(file), m[2] ?? m[3] ?? m[4] ?? m[5] ?? '.'), from: f, types: !!m[1] }))
      .filter(x => !x.path.startsWith(WEB))
      .map(x => ({ ...x, path: place(x.path) }));
  });
}

describe('画面が web の外から読むファイル', () => {
  it('変えて main に送ると、公開が動く（yukue-pages.yml の paths に入っている）', () => {
    const yml = read(resolve(REPO, '.github/workflows/yukue-pages.yml'));
    const list = /^ {4}paths:\n((?: {6}(?:- |#).+\n)+)/m.exec(yml)?.[1] ?? '';
    const paths = [...list.matchAll(/^ {6}- (\S+)/gm)].map(m => m[1] ?? '');
    const starts = (p: string): boolean => paths.some(x => (x.endsWith('/**') ? p.startsWith(x.slice(0, -2)) : p === x));
    // 画面とデータそのもの
    for (const p of ['yukue/web/index.html', 'yukue/web/src/App.tsx', 'yukue/data/updates/latest.json']) expect(starts(p), p).toBe(true);
    const all = outside();
    expect(all.map(x => x.path)).toEqual(expect.arrayContaining(['yukue/shared/site.ts', 'yukue/server/connector-tools.json']));
    expect(all.filter(x => !starts(x.path))).toEqual([]);
  });

  it('手元で動かすときに読ませてよい場所（vite.config.ts の fs.allow）に入っている。型だけを読むものは、ビルドで消えるので要らない', () => {
    const allow = /fs: \{ allow: \[(.+)\] \}/.exec(read(resolve(WEB, 'vite.config.ts')))?.[1] ?? '';
    const allowed = [...allow.matchAll(/resolve\(here, '([^']+)'\)/g)].map(m => place(resolve(WEB, m[1] ?? '.')));
    const needed = [...new Set(outside().filter(x => !x.types && x.from !== 'vite.config.ts').map(x => x.path))].sort();
    expect(allowed.sort()).toEqual(needed);
  });
});
