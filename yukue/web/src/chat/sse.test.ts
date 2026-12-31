import { describe, expect, it } from 'vitest';
import { readSse, SseParser, type SseMessage } from './sse.ts';

const enc = new TextEncoder();

/** バイトのかたまりを、本文の流れにする */
function stream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(ch);
      c.close();
    }
  });
}

/** 文字列を、n バイトずつのかたまりに切る（日本語の1文字の途中でも切る） */
function bytes(s: string, n: number): Uint8Array[] {
  const all = enc.encode(s);
  const out: Uint8Array[] = [];
  for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n));
  return out;
}

async function collect(chunks: Uint8Array[]): Promise<SseMessage[]> {
  const out: SseMessage[] = [];
  for await (const m of readSse(stream(chunks))) out.push(m);
  return out;
}

function parse(...pieces: string[]): SseMessage[] {
  const out: SseMessage[] = [];
  const p = new SseParser(m => out.push(m));
  for (const s of pieces) p.push(s);
  p.end();
  return out;
}

const BODY =
  'event: tool\ndata: {"type":"tool","name":"search","label":"データ全体からさがしています"}\n\n' +
  ': ping\n\n' +
  'event: text\ndata: {"type":"text","text":"防衛は9.0兆円です。"}\n\n' +
  'event: done\ndata: {"type":"done","stop":"end"}\n\n';

const EXPECTED: SseMessage[] = [
  { event: 'tool', data: '{"type":"tool","name":"search","label":"データ全体からさがしています"}' },
  { event: 'text', data: '{"type":"text","text":"防衛は9.0兆円です。"}' },
  { event: 'done', data: '{"type":"done","stop":"end"}' }
];

describe('SSE を読む', () => {
  it('イベントの種類と中身。注釈の行（: ping）は読み飛ばす', async () => {
    expect(await collect([enc.encode(BODY)])).toEqual(EXPECTED);
  });

  it('どこで切れたかたまりでも、同じに読む（行の途中・日本語の1文字の途中）', async () => {
    for (const n of [1, 2, 3, 5, 7, 64]) expect(await collect(bytes(BODY, n)), `${n}バイトずつ`).toEqual(EXPECTED);
  });

  it('行の終わりは CRLF・CR でもよい。CR と LF がかたまりの境目で分かれても、空行をふやさない', async () => {
    const crlf = BODY.replace(/\n/g, '\r\n');
    expect(await collect([enc.encode(crlf)])).toEqual(EXPECTED);
    for (const n of [1, 2, 3]) expect(await collect(bytes(crlf, n))).toEqual(EXPECTED);
    expect(await collect([enc.encode(BODY.replace(/\n/g, '\r'))])).toEqual(EXPECTED);
    // 「data: a\r」「\n\r\n」：CR のあとの LF は同じ行の終わり
    expect(parse('data: a\r', '\n\r\n')).toEqual([{ event: 'message', data: 'a' }]);
    expect(parse('data: a\r', '', '\n\r\n')).toEqual([{ event: 'message', data: 'a' }]);
  });

  it('何行もの data は改行でつなぐ。event がなければ message。コロンの後ろの空白は1つだけ外す', () => {
    expect(parse('data: 1行目\ndata:2行目\ndata:  字下げ\n\n')).toEqual([{ event: 'message', data: '1行目\n2行目\n 字下げ' }]);
    expect(parse('data\n\n')).toEqual([{ event: 'message', data: '' }]);
  });

  it('data のないイベント・知らない項目は数えない。注釈はイベントの途中にあってもよい', () => {
    expect(parse('event: text\n\n', 'id: 1\nretry: 10\n\n')).toEqual([]);
    expect(parse('event: text\n: ping\ndata: x\n\n')).toEqual([{ event: 'text', data: 'x' }]);
    expect(parse(': ping\n\n: ping\n\n')).toEqual([]);
  });

  it('空行で閉じないまま終わったイベントは捨てる（それまでに閉じたものは読む）', async () => {
    const cut = BODY.slice(0, BODY.indexOf('event: done')) + 'event: done\ndata: {"type":"done"';
    expect(await collect([enc.encode(cut)])).toEqual(EXPECTED.slice(0, 2));
    expect(await collect([enc.encode('data: x\n')])).toEqual([]);
    expect(await collect([])).toEqual([]);
  });

  it('読む側が途中でやめたら、本文の読み取りを取り消す', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('data: 1\n\n'));
      },
      cancel() {
        cancelled = true;
      }
    });
    for await (const m of readSse(body)) {
      expect(m.data).toBe('1');
      break;
    }
    expect(cancelled).toBe(true);
  });
});
