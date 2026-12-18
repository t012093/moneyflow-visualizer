/*
 * 実データのテスト（npm run test:real）の結果のファイル（vitest の json の書き出し）から、落ちたテストを1行で言う。
 * 毎日の収集（.github/workflows/yukue-collect.yml の「Real-data tests」）が、その行を report の段に渡して知らせる。
 *
 *   node scripts/real-test-failures.cjs <結果のファイル>
 *
 * 落ちたテストごとに「ファイル「テストの名前」」を「 ／ 」でつなぐ。読み込めずに1つも走らなかったファイルは、そのわけの1行めを添える。
 * ファイルが無い・読めないとき（テストが走る前に止まったとき）も、そう言う。行は改行を含まず、長すぎれば切る
 */
const fs = require('fs');
const path = require('path');

const MAX = 900;
const file = process.argv[2];
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();

function failures(json) {
  const out = [];
  for (const f of json.testResults || []) {
    const name = path.relative(process.cwd(), f.name || '') || f.name || '（名前の無いファイル）';
    const bad = (f.assertionResults || []).filter(a => a.status === 'failed');
    for (const a of bad) out.push(`${name}「${oneLine(a.fullName || a.title)}」`);
    if (!bad.length && f.status === 'failed') out.push(`${name}（読み込めませんでした：${oneLine(String(f.message || '').split('\n')[0]) || 'わけは、ログを見てください'}）`);
  }
  return out;
}

let line;
try {
  const list = failures(JSON.parse(fs.readFileSync(file, 'utf8')));
  line = list.length ? list.join(' ／ ') : '（落ちたテストの名前が、結果のファイルにありません。ログを見てください）';
} catch {
  line = '（テストが走る前に止まりました。依存の導入か、テストの読み込みのところで止まっています。ログを見てください）';
}
console.log(line.length > MAX ? line.slice(0, MAX - 1) + '…' : line);
