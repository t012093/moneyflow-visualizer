/*
 * page.pdf() で刷った紙を読む小さな道具：どの色の字・線が、何枚目にあるか（inkOf）。
 * print の確かめは、画面の要素に1つずつちがう色を付けてから刷り、この道具で「この要素は、何枚目と何枚目にあるか」を知る。
 * 読むのは、ブラウザー（Skia）の書き出す形だけ：圧縮は FlateDecode、色は rg・RG・g・G、重なりは Form XObject。
 */
const zlib = require('zlib');

/** 番号 → 中身（辞書の字と、解いた中身） */
function objectsOf(buf) {
  const text = buf.toString('latin1');
  const objects = new Map();
  const head = /(\d+) 0 obj\b/g;
  for (let m = head.exec(text); m; m = head.exec(text)) {
    const from = head.lastIndex;
    const end = text.indexOf('endobj', from);
    const at = text.indexOf('stream', from);
    if (at < 0 || at > end) {
      objects.set(Number(m[1]), { dict: text.slice(from, end) });
      continue;
    }
    const dict = text.slice(from, at);
    const start = at + (text[at + 6] === '\r' ? 8 : 7);
    const len = /\/Length (\d+)(?! 0 R)/.exec(dict);
    const stop = len ? start + Number(len[1]) : text.indexOf('endstream', start);
    objects.set(Number(m[1]), { dict, raw: buf.subarray(start, stop) });
    head.lastIndex = stop;
  }
  return objects;
}

const refs = (dict, key) => ((new RegExp(`/${key}\\s*(\\[[^\\]]*\\]|\\d+ 0 R)`).exec(dict) || [])[1] || '').match(/\d+(?= 0 R)/g) || [];
const bodyOf = o => (o && o.raw ? (/FlateDecode/.test(o.dict) ? zlib.inflateSync(o.raw) : o.raw).toString('latin1') : '');

/**
 * 紙の1枚ずつに、描いてある色：[{ text: 字の色の集まり, line: 線の色の集まり, area: 塗りの色の集まり }]。色は「r,g,b」（0〜255）
 */
function inkOf(buf) {
  const objects = objectsOf(buf);
  const pages = [];
  const walk = (n, inherited) => {
    const o = objects.get(Number(n));
    if (!o) return;
    const own = /\/Resources/.test(o.dict) ? o.dict : inherited;
    if (/\/Type\s*\/Pages\b/.test(o.dict)) for (const k of refs(o.dict, 'Kids')) walk(k, own);
    else pages.push({ o, res: own });
  };
  const root = [...objects.values()].find(o => /\/Type\s*\/Catalog/.test(o.dict));
  for (const n of refs(root.dict, 'Pages')) walk(n, '');

  const formsOf = dict => {
    const [res] = refs(dict, 'Resources');
    const d = res ? objects.get(Number(res)).dict : dict;
    const [x] = refs(d, 'XObject');
    const list = x ? objects.get(Number(x)).dict : (/\/XObject\s*<<([^>]*)>>/.exec(d) || ['', ''])[1];
    return new Map([...list.matchAll(/\/(\w+) (\d+) 0 R/g)].map(m => [m[1], Number(m[2])]));
  };
  const run = (body, dict, ink, fill, stroke, depth) => {
    const forms = formsOf(dict);
    const stack = [];
    const args = [];
    const rgb = list => list.map(v => Math.round(Number(v) * 255)).join();
    // 字（<…>・(…)）と、数・名前・命令
    const token = /<[0-9A-Fa-f\s]*>|\((?:\\.|[^\\)])*\)|\/[^\s/[\]<>()]+|[^\s/[\]<>()]+/g;
    for (let m = token.exec(body); m; m = token.exec(body)) {
      const t = m[0];
      if (/^[-+.\d<(/]/.test(t)) {
        args.push(t);
        continue;
      }
      if (t === 'q') stack.push([fill, stroke]);
      else if (t === 'Q') [fill, stroke] = stack.pop() || [fill, stroke];
      else if (t === 'rg') fill = rgb(args.slice(-3));
      else if (t === 'RG') stroke = rgb(args.slice(-3));
      else if (t === 'g') fill = rgb(Array(3).fill(args.at(-1)));
      else if (t === 'G') stroke = rgb(Array(3).fill(args.at(-1)));
      else if (t === 'Tj' || t === 'TJ') ink.text.add(fill);
      else if (/^(?:S|s)$/.test(t)) ink.line.add(stroke);
      else if (/^(?:f\*?|F)$/.test(t)) ink.area.add(fill);
      else if (/^(?:B\*?|b\*?)$/.test(t)) {
        ink.area.add(fill);
        ink.line.add(stroke);
      } else if (t === 'Do' && depth < 8) {
        const o = objects.get(forms.get(String(args.at(-1)).slice(1)));
        if (o && /\/Subtype\s*\/Form/.test(o.dict)) run(bodyOf(o), o.dict, ink, fill, stroke, depth + 1);
      }
      args.length = 0;
    }
  };
  return pages.map(({ o, res }) => {
    const ink = { text: new Set(), line: new Set(), area: new Set() };
    run(refs(o.dict, 'Contents').map(n => bodyOf(objects.get(Number(n)))).join('\n'), res, ink, '0,0,0', '0,0,0', 0);
    return ink;
  });
}

module.exports = { inkOf };
