import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';

describe('YUKUE_ALLOWED_ORIGINS（ブラウザーから呼べる画面の場所）', () => {
  const of = (raw?: string) => loadConfig(raw === undefined ? {} : { YUKUE_ALLOWED_ORIGINS: raw }).allowedOrigins;

  it('入れていなければ、空（ブラウザーからの呼び出しを、すべて断る）', () => {
    assert.deepEqual(of(), []);
    assert.deepEqual(of(''), []);
    assert.deepEqual(of(' , '), []);
  });

  it('最初の / の前までにする。アドレス欄のものを、リポジトリの名前や最後の / ごと入れても、ブラウザーの送る Origin と合う', () => {
    assert.deepEqual(of('https://example.github.io'), ['https://example.github.io']);
    assert.deepEqual(of('https://example.github.io/moneyflow/'), ['https://example.github.io']);
    assert.deepEqual(of('https://example.github.io/moneyflow/#home'), ['https://example.github.io']);
    assert.deepEqual(of('HTTPS://Example.GitHub.io:443/'), ['https://example.github.io']);
    assert.deepEqual(of('http://127.0.0.1:5173'), ['http://127.0.0.1:5173']);
  });

  it('カンマ区切りで、いくつでも。同じ場所は1つに', () => {
    assert.deepEqual(of('https://a.example, http://localhost:5173/,https://a.example/x'), ['https://a.example', 'http://localhost:5173']);
  });

  it('場所として読めないものは、起動のときに言って止める', () => {
    for (const bad of ['*', 'example.github.io', 'localhost:5173', 'mailto:someone@example.org', 'https://a.example,b.example'])
      assert.throws(() => of(bad), /YUKUE_ALLOWED_ORIGINS は、画面の場所を https:\/\/ から書いてください/, bad);
  });
});
