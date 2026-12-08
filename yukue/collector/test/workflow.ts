// テスト用の、ワークフローのファイル（.github/workflows/yukue-*.yml）の小さな読み手。
// 依存を増やさないため、ゆくえのワークフローが使う YAML の形だけを読む：字下げの対応づけと並び、
// 平文・一重引用符の値、[a, b] の並び、| と |- の複数行の文、コメント。
// それ以外の形（二重引用符、{ }、> の折りたたみ、アンカー、タグ、タブの字下げなど）が出てきたら、読み違えないように例外にする。
// on は GitHub と同じく、文字列のキー 'on' として読む。

export type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };
export type YamlMap = { [key: string]: YamlValue };

const KEY = /^([A-Za-z0-9_.-]+|'[^']*'):(?:[ ]+(.*))?$/;

export function parseWorkflow(source: string): YamlMap {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const fail = (message: string): never => {
    throw new Error(`${i + 1}行目：${message}`);
  };
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const blank = (line: string) => line.trim() === '' || line.trimStart().startsWith('#');
  const skip = () => {
    while (i < lines.length && blank(lines[i])) i++;
  };
  const isItem = (text: string) => text === '-' || text.startsWith('- ');

  function scalar(text: string): YamlValue {
    if (text.startsWith("'")) {
      if (!/^'(?:[^']|'')*'$/.test(text)) fail(`一重引用符の値が閉じていません：${text}`);
      return text.slice(1, -1).replace(/''/g, "'");
    }
    if (text.startsWith('[')) {
      const inner = text.slice(1, -1);
      if (!text.endsWith(']') || /[[\]{}'"]/.test(inner)) fail(`読めない並び：${text}`);
      return inner.trim() === '' ? [] : inner.split(',').map((part) => scalar(part.trim()));
    }
    if (/^["{>!&*%@`|]/.test(text)) fail(`読めない形の値：${text}`);
    const plain = text.replace(/[ \t]+#.*$/, '');
    if (/: |:$/.test(plain)) fail(`平文の値に「: 」があります：${text}`);
    if (plain === 'true') return true;
    if (plain === 'false') return false;
    if (plain === '' || plain === 'null' || plain === '~') return null;
    if (/^-?\d+$/.test(plain)) return Number(plain);
    return plain;
  }

  // | の複数行の文。字下げは最初の行で決まり、親のキーより浅い行で終わる。| は最後の改行を1つ残し、|- は残さない
  function literal(parent: number, header: string): string {
    if (header !== '|' && header !== '|-') fail(`読めない複数行の指定：${header}`);
    const body: string[] = [];
    let indent = -1;
    while (i < lines.length) {
      const line = lines[i];
      if (line.trim() === '') {
        body.push('');
        i++;
        continue;
      }
      const at = indentOf(line);
      if (at <= parent) break;
      if (indent < 0) indent = at;
      if (at < indent) fail('複数行の文の字下げが、最初の行より浅くなっています');
      body.push(line.slice(indent));
      i++;
    }
    while (body.length > 0 && body[body.length - 1] === '') body.pop();
    const text = body.join('\n');
    return header === '|' && text !== '' ? `${text}\n` : text;
  }

  // キーのあとの値。同じ行になければ、次の行からの字下げのかたまり（または同じ字下げの「- 」の並び）
  function valueAfter(indent: number, rest: string): YamlValue {
    if (rest === '' || rest.startsWith('#')) {
      skip();
      if (i >= lines.length) return null;
      const at = indentOf(lines[i]);
      if (at > indent) return block(at);
      if (at === indent && isItem(lines[i].trimStart())) return sequence(indent);
      return null;
    }
    if (rest.startsWith('|')) return literal(indent, rest.replace(/[ \t]+#.*$/, ''));
    return scalar(rest);
  }

  function mapping(indent: number): YamlMap {
    const out: YamlMap = {};
    for (;;) {
      skip();
      if (i >= lines.length) break;
      const line = lines[i];
      const at = indentOf(line);
      if (at < indent) break;
      if (at > indent) fail('字下げが合いません');
      if (/^[ ]*\t/.test(line)) fail('タブの字下げは読めません');
      const text = line.trimStart();
      if (isItem(text)) fail('対応づけの中に「- 」の行があります');
      const m = KEY.exec(text);
      if (!m) fail(`読めない行：${text}`);
      const key = m![1].startsWith("'") ? m![1].slice(1, -1) : m![1];
      if (Object.hasOwn(out, key)) fail(`同じキーが2つあります：${key}`);
      i++;
      out[key] = valueAfter(indent, (m![2] ?? '').trim());
    }
    return out;
  }

  function sequence(indent: number): YamlValue[] {
    const out: YamlValue[] = [];
    for (;;) {
      skip();
      if (i >= lines.length) break;
      const at = indentOf(lines[i]);
      if (at < indent) break;
      if (at > indent) fail('字下げが合いません');
      const text = lines[i].trimStart();
      if (!isItem(text)) break;
      const rest = text.slice(1).trimStart();
      if (rest === '' || rest.startsWith('#')) {
        i++;
        skip();
        out.push(i < lines.length && indentOf(lines[i]) > indent ? block(indentOf(lines[i])) : null);
      } else if (KEY.test(rest)) {
        // 「- name: …」は、その位置から始まる対応づけ。「- 」を空白に置きかえて、続く行と同じ字下げで読む
        const column = at + (text.length - rest.length);
        lines[i] = ' '.repeat(column) + rest;
        out.push(mapping(column));
      } else {
        i++;
        out.push(scalar(rest));
      }
    }
    return out;
  }

  function block(indent: number): YamlValue {
    skip();
    return isItem(lines[i].trimStart()) ? sequence(indent) : mapping(indent);
  }

  skip();
  if (i < lines.length && indentOf(lines[i]) !== 0) fail('最初の行に字下げがあります');
  const top = mapping(0);
  skip();
  if (i < lines.length) fail('読み残した行があります');
  return top;
}

/** 対応づけ（オブジェクト）であることを確かめて返す。テストで、形のちがいをはっきり失敗にするため */
export function asMap(value: YamlValue | undefined, what: string): YamlMap {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${what} が対応づけではありません`);
  return value;
}

/** 並びであることを確かめて返す */
export function asList(value: YamlValue | undefined, what: string): YamlValue[] {
  if (!Array.isArray(value)) throw new Error(`${what} が並びではありません`);
  return value;
}
