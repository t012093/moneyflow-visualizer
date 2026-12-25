import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLOSED_WINDOWS, EARLIER_ENDS } from '../src/sources/jgrants.ts';
import { allSources } from '../src/sources/registry.ts';

// 文書（README.md・docs・web/README.md）が、いまのコードと設定に合っているか：
//   ・文書どうしのリンクと、節へのリンクが、どれも開ける
//   ・集め先の利用の条件（docs/data-terms.md）に、登録してあるどの情報源も書いてある
//   ・ワークフローの名前と、ワークフローが読む設定の名前が、どれも公開の手順（docs/publish.md）に書いてある
//   ・受付が終わったと確かめたJグランツの窓口に、どれも公式の文の引用がある（docs/programs-sources.md）
//   ・画面のどのファイルも web/README.md の「中身」に、プログラムが読むどの設定も、どれかの文書に書いてある
const YUKUE = fileURLToPath(new URL('../../', import.meta.url));
const WORKFLOWS = fileURLToPath(new URL('../../../.github/workflows/', import.meta.url));
const read = (p: string): string => readFileSync(p, 'utf8');
const DOCS = [`${YUKUE}README.md`, `${YUKUE}web/README.md`, ...readdirSync(`${YUKUE}docs`).filter(f => f.endsWith('.md')).sort().map(f => `${YUKUE}docs/${f}`)];
const short = (p: string): string => p.slice(YUKUE.length);

/** ``` で囲んだところは、文書の文ではない（コマンドの例） */
const prose = (md: string): string => md.replace(/^```[\s\S]*?^```$/gm, '');

/** 見出しの番地（GitHub の決まり：小文字にして、字・数字・_・- と空白のほかを落とし、空白を - にする。同じ名前は、2つめから -1、-2） */
function anchorsOf(md: string): Set<string> {
  const out = new Set<string>();
  const seen = new Map<string, number>();
  for (const line of prose(md).split('\n')) {
    for (const m of line.matchAll(/<a id="([^"]+)"><\/a>/g)) out.add(m[1]);
    const h = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (!h) continue;
    const text = h[1].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '');
    const slug = text.toLowerCase().replace(/[^\p{L}\p{M}\p{Nd}\p{Pc}\- ]/gu, '').replace(/ /g, '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    out.add(n ? `${slug}-${n}` : slug);
  }
  return out;
}

test('文書：ほかの文書・ファイル・節へのリンクは、どれも開ける', () => {
  const anchors = new Map<string, Set<string>>();
  const anchorsIn = (file: string): Set<string> => {
    const have = anchors.get(file) ?? anchorsOf(read(file));
    anchors.set(file, have);
    return have;
  };
  let links = 0;
  const bad: string[] = [];
  for (const doc of DOCS) {
    for (const m of prose(read(doc)).matchAll(/\]\(([^)\s]+)\)/g)) {
      const to = m[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(to)) continue;
      links++;
      const [path, hash] = to.split('#');
      const file = path ? resolve(dirname(doc), decodeURI(path)) : doc;
      if (!existsSync(file)) bad.push(`${short(doc)} → ${to}（ファイルがない）`);
      else if (hash && !(file.endsWith('.md') && statSync(file).isFile() && anchorsIn(file).has(decodeURIComponent(hash)))) bad.push(`${short(doc)} → ${to}（その節がない）`);
    }
  }
  assert.ok(links >= 60, `リンクを読めている（${links}件）`);
  assert.deepEqual(bad, []);
});

test('文書：README の一覧に、docs の文書が1つ残らずある', () => {
  const readme = read(`${YUKUE}README.md`);
  for (const f of readdirSync(`${YUKUE}docs`)) assert.ok(readme.includes(`](docs/${f})`), `README.md から docs/${f} へのリンクがある`);
});

test('集め先の利用の条件：登録してあるどの情報源も、表に1回だけある。ページは https', () => {
  const doc = read(`${YUKUE}docs/data-terms.md`);
  // 表の行：| 集め先 | `id`・`id` | https://… | …
  const rows = [...doc.matchAll(/^\| ([^|]+) \| ((?:`[a-z0-9_-]+`・?)+) \| (\S+) \|/gm)].map(m => ({ name: m[1].trim(), ids: [...m[2].matchAll(/`([^`]+)`/g)].map(x => x[1]), url: m[3] }));
  const listed = rows.flatMap(r => r.ids).sort();
  assert.deepEqual(listed, allSources().map(s => s.id).sort());
  for (const r of rows) {
    const url = new URL(r.url);
    assert.equal(url.protocol, 'https:', `${r.name}：${r.url}`);
  }
});

test('公開の手順：ワークフローが読む設定（Variables・Secrets）の名前が、どれも書いてある', () => {
  const doc = read(`${YUKUE}docs/publish.md`);
  const names = new Set<string>();
  for (const f of readdirSync(WORKFLOWS).filter(f => /^yukue-.*\.yml$/.test(f))) {
    for (const m of read(`${WORKFLOWS}${f}`).matchAll(/\b(?:vars|secrets)\.([A-Z][A-Z0-9_]*)/g)) names.add(m[1]);
  }
  names.delete('GITHUB_TOKEN');
  assert.ok(names.has('YUKUE_CONTACT_URL') && names.has('ANTHROPIC_API_KEY') && names.size >= 8, [...names].join(', '));
  for (const n of names) assert.ok(doc.includes(`\`${n}\``), `docs/publish.md に ${n} の説明がある`);
});

test('公開の手順：書いてあるワークフローの名前が、実際の名前と同じ', () => {
  const doc = read(`${YUKUE}docs/publish.md`);
  for (const f of readdirSync(WORKFLOWS).filter(f => /^yukue-.*\.yml$/.test(f))) {
    const name = /^name: (.+)$/m.exec(read(`${WORKFLOWS}${f}`))?.[1];
    assert.ok(name && doc.includes(`| ${name} |`), `${f} の名前（${name}）が、docs/publish.md の表にある`);
  }
});

/**
 * web/README.md の「中身」の木で、まとめて説明しているフォルダー：下に行の無いフォルダーの行（「home/ money/ updates/ watch/  …の節ごとの部品」）。
 * 下に行のあるフォルダー（lib/・components/ など）のファイルは、名前で書く
 */
function foldersToldWhole(doc: string): string[] {
  const block = /^## 中身$[\s\S]*?^```$\n([\s\S]*?)^```$/m.exec(doc)?.[1] ?? '';
  // 行は、字下げと名前（空白2つより前）。深い字下げは、前の行の説明の続き
  const rows = [...block.matchAll(/^( {0,8})(\S.*?)(?: {2,}.*)?$/gm)].map(m => ({ depth: m[1].length, names: m[2].split(/,? +/) }));
  const path: string[] = [];
  return rows.flatMap((r, i) => {
    path.length = r.depth / 2;
    const whole = rows[i + 1]?.depth > r.depth ? [] : r.names.filter(n => n.endsWith('/')).map(n => path.join('') + n);
    path.push(r.names[0]);
    return whole;
  });
}

test('画面の説明（web/README.md）：画面と確かめのどのファイルも（テストのほかは）、「中身」に名前があるか、まとめて説明しているフォルダーにある', () => {
  const doc = read(`${YUKUE}web/README.md`);
  const files = ['src', 'scripts'].flatMap(dir => readdirSync(`${YUKUE}web/${dir}`, { recursive: true, encoding: 'utf8' }).map(f => `${dir}/${f}`).filter(f => /\.(?:tsx?|[cm]?js|css|html)$/.test(f) && !/\.test\.tsx?$/.test(f)));
  assert.ok(files.length > 100, `${files.length}件`);
  const folders = foldersToldWhole(doc);
  assert.ok(folders.includes('src/views/') && folders.includes('scripts/lib/') && !folders.includes('src/lib/'), folders.join(' '));
  for (const f of folders) assert.ok(existsSync(`${YUKUE}web/${f}`), `${f} がある`);
  const name = (f: string): string => f.split('/').at(-1)!;
  assert.deepEqual(files.filter(f => !folders.some(d => f.startsWith(d)) && !new RegExp(`(?<![\\w.-])${name(f).replaceAll('.', '\\.')}(?![\\w-])`).test(doc)), []);
});

test('設定の名前：プログラムとワークフローが読む設定（YUKUE_…・VITE_YUKUE_…）は、どれも、どれかの文書に書いてある', () => {
  const docs = DOCS.map(read).join('\n');
  const files = [
    ...['web/src', 'web/scripts', 'server/src', 'collector/src'].flatMap(dir => readdirSync(`${YUKUE}${dir}`, { recursive: true, encoding: 'utf8' }).map(f => `${YUKUE}${dir}/${f}`)),
    `${YUKUE}web/vite.config.ts`,
    ...readdirSync(WORKFLOWS).filter(f => /^yukue-.*\.yml$/.test(f)).map(f => `${WORKFLOWS}${f}`)
  ].filter(f => /\.(?:tsx?|[cm]?js|yml)$/.test(f) && !/\.test\.tsx?$/.test(f));
  const names = new Set(files.flatMap(f => [...read(f).matchAll(/\b(?:VITE_)?YUKUE_[A-Z0-9_]*[A-Z0-9]\b/g)].map(m => m[0])));
  assert.ok(names.size > 40, `${names.size}件`);
  assert.deepEqual([...names].filter(n => !new RegExp(`\\b${n}\\b`).test(docs)), []);
});

test('文書：受付が終わったと確かめたJグランツの窓口は、どれも docs/programs-sources.md の表に、公式の文といっしょに書いてある', () => {
  const doc = read(`${YUKUE}docs/programs-sources.md`);
  const at = doc.indexOf('<a id="ended"></a>');
  assert.ok(at >= 0);
  const part = doc.slice(at, doc.indexOf('<a id="', at + 5));
  const rows = [...part.matchAll(/^\| `([A-Za-z0-9]+)` \| [^|]+ \| 「[^|]+」[^|]*\| [^|]+ \|$/gm)].map(m => m[1]);
  assert.deepEqual(rows.sort(), [...CLOSED_WINDOWS].sort());
});

test('文書：公式の説明のほうが早く締め切る補助金は、文・読んだ日・説明の締切・Jグランツの日が、docs/programs-sources.md の表と同じ', () => {
  const doc = read(`${YUKUE}docs/programs-sources.md`);
  const at = doc.indexOf('<a id="earlier"></a>');
  assert.ok(at >= 0);
  const part = doc.slice(at, doc.indexOf('<a id="', at + 5));
  const read_ = /取得 (\d{4}-\d{2}-\d{2})/.exec(part)?.[1];
  const rows = [...part.matchAll(/^\| `([A-Za-z0-9]+)` \| [^|]+ \| 「([^|]+)」 \| ([\d-]+) \| ([\d-]+) \|$/gm)].map(m => ({ id: m[1], quote: m[2], end: m[3], listed: m[4], read: read_ }));
  const kept = [...EARLIER_ENDS].map(([id, e]) => ({ id, quote: e.quote, end: e.end, listed: e.listed, read: e.read }));
  assert.ok(kept.length > 0);
  assert.deepEqual(rows, kept);
  for (const e of EARLIER_ENDS.values()) {
    assert.ok(e.end < e.listed, `${e.end} は ${e.listed} より前`);
    // 締切の日は、公式の文に書いてある日（日付の写しまちがいを見つける）
    const [y, m, d] = e.end.split('-').map(Number) as [number, number, number];
    assert.ok(e.quote.normalize('NFKC').includes(`令和${y - 2018}年${m}月${d}日`), `${e.quote} に ${e.end}`);
  }
  // 受付が終わったものの表とは重ならない
  assert.deepEqual(kept.filter(e => CLOSED_WINDOWS.has(e.id)), []);
});
