import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { columns, csvFromZip, parseCsv, parseCsvTable } from '../src/datasets/csv.ts';

/** CSV の読み取り（行政事業レビューのCSVは、欄の中に改行やカンマが入る） */

test('CSV：引用符で囲んだ欄の中のカンマ・改行・二重の引用符を、そのまま読む', () => {
  const text = 'id,名前,説明\n1,"かもめ, 株式会社","１行目\n２行目"\n2,"「""ひばり""」",ふつう\n';
  assert.deepEqual(parseCsv(text), [
    ['id', '名前', '説明'],
    ['1', 'かもめ, 株式会社', '１行目\n２行目'],
    ['2', '「"ひばり"」', 'ふつう']
  ]);
});

test('CSV：先頭の BOM を読み飛ばし、CRLF の行末でも読める。引用符の中の CRLF は残す', () => {
  const text = '﻿a,b\r\n1,"x\r\ny"\r\n2,z\r\n';
  assert.deepEqual(parseCsv(text), [['a', 'b'], ['1', 'x\r\ny'], ['2', 'z']]);
  // BOM は見出しの1つ目の名前に混ざらない
  assert.deepEqual(parseCsvTable(text).header, ['a', 'b']);
});

test('CSV：うしろの空の欄を落とさない。空の欄だけの行も1行として読み、空の行は飛ばす', () => {
  assert.deepEqual(parseCsv('a,b,c,\n1,,,\n\n,,,\n'), [['a', 'b', 'c', ''], ['1', '', '', ''], ['', '', '', '']]);
  assert.deepEqual(parseCsv('a,""\n'), [['a', '']]);
  // 最後の行に改行がなくても読む
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv(''), []);
});

test('CSV：囲まれていない欄の途中の引用符や、閉じたあとに続く文字は、文字として読む（Python の csv と同じ）', () => {
  assert.deepEqual(parseCsv('ab"c,"d"e,f\n'), [['ab"c', 'de', 'f']]);
});

test('CSV：引用符が閉じないまま終わったファイルは、途中で切れたものとして止める', () => {
  assert.throws(() => parseCsv('a,b\n1,"途中で\n'), /引用符が閉じない/);
});

test('CSV：見出しの名前から列の位置を引く。足りない列は名前を添えて止める。同じ名前はうしろの列', () => {
  const table = parseCsvTable('予算事業ID,金額,金額\n1,10,20\n');
  assert.deepEqual(columns(table, '5-1', ['予算事業ID', '金額']), { 予算事業ID: 0, 金額: 2 });
  assert.throws(() => columns(table, '5-1 支出先_支出情報', ['予算事業ID', '法人番号', '契約概要']), /5-1 支出先_支出情報 に、必要な列がありません: 法人番号、契約概要/);
});

test('ZIP の中の CSV を読む。CSV が1つでないもの、ZIP でないもの、UTF-8 でないものは止める', () => {
  const csv = '﻿予算事業ID,事業名\n1,"研修\nの事業"\n';
  const table = csvFromZip(zipSync({ 'readme.txt': strToU8('説明'), '1-2_RS_2026.csv': strToU8(csv) }), '1-2');
  assert.deepEqual(table, { header: ['予算事業ID', '事業名'], rows: [['1', '研修\nの事業']] });
  assert.throws(() => csvFromZip(zipSync({ 'a.csv': strToU8('x\n'), 'b.CSV': strToU8('y\n') }), '1-2'), /CSV が1つだけ.*2個/);
  assert.throws(() => csvFromZip(zipSync({ 'a.txt': strToU8('x\n') }), '1-2'), /0個/);
  assert.throws(() => csvFromZip(strToU8('<html>メンテナンス中</html>'), '2-1 予算・執行_サマリ'), /2-1 予算・執行_サマリ の ZIP を開けません/);
  assert.throws(() => csvFromZip(zipSync({ 'a.csv': new Uint8Array([0x82, 0xa0, 0x0a]) }), '5-1'), /UTF-8 として読めません/);
  // ほどいたあとが上限を超える CSV は、ほどく前に止める（ZIP に書かれた大きさで見る）
  const big = zipSync({ 'a.csv': strToU8('見出し\n' + 'あ'.repeat(4000)) });
  assert.throws(() => csvFromZip(big, '5-1', 1000), /5-1 の CSV は、ほどくと \d+ バイトになり、上限（1000 バイト）を超えます/);
  assert.equal(csvFromZip(big, '5-1', 100_000).rows.length, 1);
});
