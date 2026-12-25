/*
 * 実データのテストの結果のファイルから、落ちたテストを1行で言う。
 * 毎日の収集（.github/workflows/yukue-collect.yml の「Real-data tests」）が、その行を report の段に渡して知らせる。
 *
 *   node scripts/real-test-failures.cjs <結果のファイル>…
 *
 * 結果のファイルは、.tap なら収集システム（node --test の TAP の書き出し）、ほかは画面（vitest の json の書き出し）。渡した順に言う。
 * 落ちたテストごとに「ファイル「テストの名前」」を「 ／ 」でつなぐ。読み込めずに1つも走らなかったファイルは、そのわけの1行めを添える。
 * ファイルが無い・読めないとき（テストが走る前に止まったとき）も、そう言う。行は改行を含まず、長すぎれば切る
 */
const fs = require('fs');
const path = require('path');

const MAX = 900;
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();

/** 画面（vitest の json）の、落ちたテスト */
function failuresOfWeb(text) {
  const out = [];
  for (const f of JSON.parse(text).testResults || []) {
    const name = path.relative(process.cwd(), f.name || '') || f.name || '（名前の無いファイル）';
    const bad = (f.assertionResults || []).filter(a => a.status === 'failed');
    for (const a of bad) out.push(`${name}「${oneLine(a.fullName || a.title)}」`);
    if (!bad.length && f.status === 'failed') out.push(`${name}（読み込めませんでした：${oneLine(String(f.message || '').split('\n')[0]) || 'わけは、ログを見てください'}）`);
  }
  return out;
}

/** 収集システム（node --test の TAP）の、落ちたテスト。字下げのない「not ok 3 - 名前」の行。読み込めなかったファイルは、ファイルの名前がそのまま名前になる */
function failuresOfCollector(text) {
  if (!/^1\.\.\d+$/m.test(text)) throw new Error('途中で終わった結果');
  const names = [...text.matchAll(/^not ok \d+ - (.*)$/gm)].map(m => oneLine(m[1].replace(/\\([\\#])/g, '$1')));
  return names.map(n => (/\.test\.ts$/.test(n) ? `collector の ${path.basename(n)}（読み込めませんでした。わけは、ログを見てください）` : `collector「${n}」`));
}

const all = [];
let stopped = false;
for (const file of process.argv.slice(2)) {
  const tap = file.endsWith('.tap');
  try {
    all.push(...(tap ? failuresOfCollector : failuresOfWeb)(fs.readFileSync(file, 'utf8')));
  } catch {
    stopped = true;
    all.push(`（${tap ? '収集システム' : '画面'}のテストが走る前に止まりました。依存の導入か、テストの読み込みのところで止まっています。ログを見てください）`);
  }
}
const line = all.length || stopped ? all.join(' ／ ') : '（落ちたテストの名前が、結果のファイルにありません。ログを見てください）';
console.log(line.length > MAX ? line.slice(0, MAX - 1) + '…' : line);
