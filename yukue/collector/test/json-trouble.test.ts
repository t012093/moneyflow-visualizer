import assert from 'node:assert/strict';
import { test } from 'node:test';
import { jsonErrorAt, jsonTrouble } from '../../shared/jsonTrouble.ts';

// データの JSON の書きまちがいの場所（shared/jsonTrouble.ts）。人が書いたファイルの知らせと、公開の前の確かめ（web/scripts/sync-data.mjs）が使う
const bad = (text: string): boolean => {
  try { JSON.parse(text); return false; } catch { return true; }
};

test('書きまちがいの場所を、行で言う：残ったカンマ・抜けたカンマ・閉じていないかっこ・全角の記号など', () => {
  const cases: [string, string, string][] = [
    ['最後の要素の後ろのカンマ', '{\n  "items": [\n    { "id": "a" },\n  ]\n}\n', '4行めの「]」のところ。'],
    ['最後の欄の後ろのカンマ', '{\n  "items": [\n    { "id": "a", }\n  ]\n}\n', '3行めの「}」のところ。'],
    ['行のあいだのカンマが無い', '{\n  "a": 1\n  "b": 2\n}\n', '3行めの「"b": 2」のところ。'],
    ['同じ行のカンマが無い', '[\n  { "a": 1 } { "b": 2 }\n]', '2行めの「{ "b": 2 }」のところ。'],
    ['「"」を閉じ忘れた', '{\n  "a": "あいう,\n  "b": 2\n}\n', '2行めの「"あいう,」のところ。'],
    ['全角の「"」', '{\n  “a”: 1\n}', '2行めの「“a”: 1」のところ。'],
    ['全角のカンマ', '{ "a": 1、\n "b": 2 }', '1行めの「、」のところ。'],
    ['「:」が無い', '{\n "a" 1 }', '2行めの「1 }」のところ。'],
    ['余ったかっこ', '{ "a": 1 }\n}', '2行めの「}」のところ。'],
    ['0から始まる数', '{ "a": 08 }', '1行めの「8 }」のところ。'],
    ['改行の混じった文', '{ "a": "一行め\n二行め" }', '1行めの「"一行め」のところ。'],
    ['かっこを閉じ忘れた', '{\n  "a": [1, 2]\n', '終わり（3行め）まで読んでも、かっこか「"」が閉じていません'],
    ['空のファイル', ' \n', 'ファイルが空です'],
    ['BOM', '\uFEFF{ "a": 1 }', 'ファイルのはじめに、見えない字（BOM）があります。']
  ];
  for (const [name, text, want] of cases) {
    assert.ok(bad(text), `${name}：JSON.parse でも読めない`);
    assert.ok(jsonTrouble(text).startsWith(want), `${name}：${jsonTrouble(text)}`);
  }
});

test('JSON.parse と同じものを読む：読めるものは、まちがいなし（-1）。1字を消した・足したものは、JSON.parse が読めないときだけ、場所を返す', () => {
  for (const text of ['{}', '[]', ' [ 1 , -2.5e+3 , true, null, "\\u3042\\n" ] ', '"a"', '0', '{"a":{"b":[{}]}}', '"\u2028"', '-0', '1e5']) assert.equal(jsonErrorAt(text), -1, text);
  for (const text of ['-', '01', '1.', '.5', '+1', '1e', 'nul', 'True', "'a'", '{a:1}', '[1,,2]', '[,1]', '{"a":1,}', '"\\x"', '"\\u12"', '"\t"', '\u3000{}', '[1]]', '{}{}']) assert.ok(bad(text) && jsonErrorAt(text) >= 0, text);
  const text = JSON.stringify({ items: [{ id: 'curated:a', date: '2026-12-25', n: [0, -1.5, 12e3], ok: true, none: null, title: '「二重の\\かっこ"」', stage: { steps: ['検討', '決定'], index: 1 } }, {}, []] }, null, 2);
  assert.equal(jsonErrorAt(text), -1);
  let broken = 0;
  for (let i = 0; i <= text.length; i++) {
    for (const [name, one] of [['消した', text.slice(0, i) + text.slice(i + 1)], ['「,」を足した', `${text.slice(0, i)},${text.slice(i)}`], ['「"」を足した', `${text.slice(0, i)}"${text.slice(i)}`]] as const) {
      assert.equal(jsonErrorAt(one) >= 0, bad(one), `${i}字めの${name}もの`);
      broken += bad(one) ? 1 : 0;
    }
  }
  assert.ok(broken > 300);
});
