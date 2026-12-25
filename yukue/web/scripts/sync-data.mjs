// yukue/data のうち、画面が読むファイルだけを public/data に写す。
// 正本は ../data（収集システムが書きかえる）。public/data は git に入れない。
// 収集システムの内部の記録（data/state など）や過去分（data/updates/archive）は、公開する側には写さない。
// JSON として読めないファイルがあれば、ここで止める（ビルドも止まるので、公開した画面は前の版のまま残る）。
// 使い方： npm run sync-data   （dev と build の前に自動で動く）
import { cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonTrouble } from '../../shared/jsonTrouble.ts';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '../../data');
const dest = resolve(here, '../public/data');
/** 画面が読むファイルの一覧（src/data/load.ts と共通） */
const files = JSON.parse(await readFile(resolve(here, '../src/data/files.json'), 'utf8'));
/** 要るときに読む、大きなファイル（src/data/lazy.ts と共通）。無くても画面は出る */
const lazy = JSON.parse(await readFile(resolve(here, '../src/data/lazy-files.json'), 'utf8'));
/** これが無いと、画面は読み込みの失敗として扱う */
const REQUIRED = ['budget', 'updates', 'programs'];

const exists = async p => {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
};

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });

let copied = 0;
const missing = [];
/** JSON として読めなかったファイルと、そのわけ（何行めか：shared/jsonTrouble.ts） */
const broken = [];

/** 1つ写す。JSON として読めないものは、写さずに控える */
async function copy(path) {
  const from = join(src, path);
  const text = await readFile(from, 'utf8');
  try {
    JSON.parse(text);
  } catch {
    broken.push(`data/${path}（${jsonTrouble(text)}）`);
    return;
  }
  await mkdir(dirname(join(dest, path)), { recursive: true });
  await cp(from, join(dest, path));
  copied++;
}

for (const [key, path] of Object.entries(files)) {
  if (await exists(join(src, path))) await copy(path);
  else missing.push({ key, path });
}

// 要るときに読むファイル：1つずつのファイルと、フォルダーの中の .json
const lazyMissing = [];
for (const path of lazy.files) {
  if (await exists(join(src, path))) await copy(path);
  else lazyMissing.push(path);
}
for (const dir of lazy.dirs) {
  let names = [];
  try {
    names = (await readdir(join(src, dir))).filter(n => /^[\w.-]+\.json$/.test(n));
  } catch {
    names = [];
  }
  if (!names.length) {
    lazyMissing.push(dir + '/');
    continue;
  }
  for (const name of names) await copy(`${dir}/${name}`);
}

console.log(`[sync-data] ${copied} 件を ${relative(process.cwd(), dest) || dest} に写しました`);
if (lazyMissing.length) console.warn(`[sync-data] まだ取り込まれていないデータ（無くても動きます）: ${lazyMissing.join('、')}`);
for (const m of missing) console.warn(`[sync-data] 見つかりません: ${join(relative(process.cwd(), src), m.path)}`);
if (missing.some(m => REQUIRED.includes(m.key))) {
  console.error('[sync-data] 必須のデータが足りません（budget / updates / programs）');
  process.exit(1);
}
if (broken.length) {
  // GitHub の上では、実行のまとめのページにも出す
  const onGitHub = process.env.GITHUB_ACTIONS === 'true';
  for (const b of broken) {
    const said = `JSON になっていないファイルがあるので、ビルドを止めます：${b.replace(/\s+/g, ' ')}`;
    console.error(onGitHub ? `::error title=データを読めません::${said}。公開した画面は、前の版のままです` : `[sync-data] ${said}`);
  }
  process.exit(1);
}
