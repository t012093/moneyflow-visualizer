import { describe, expect, it } from 'vitest';
import type { DraftRequest, DraftResponse } from '../../../shared/chat.ts';
import { apiBase, isDraftResponse, readErrorBody, requestDraft, retryAfter } from './api.ts';

const usage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, turns: 1 };
const REQ: DraftRequest = { programId: 'jizoku', answers: { q1: '店の改装' } };
const DONE: DraftResponse = {
  stop: 'end',
  programId: 'jizoku',
  sections: [{ id: 'p1', name: '事業の概要', text: '【要記入：売上】' }],
  note: 'これは下書きです。',
  usage
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('apiBase：サーバーの場所', () => {
  it('入れていなければ null', () => {
    expect(apiBase('')).toBeNull();
    expect(apiBase('   ')).toBeNull();
    expect(apiBase(undefined)).toBeNull();
  });

  it('https の場所を、末尾の / を除いて返す', () => {
    expect(apiBase('https://api.example.jp')).toBe('https://api.example.jp');
    expect(apiBase(' https://api.example.jp/ ')).toBe('https://api.example.jp');
    expect(apiBase('https://example.jp/yukue//')).toBe('https://example.jp/yukue');
  });

  it('http は、手元で試すときだけ', () => {
    expect(apiBase('http://localhost:8787')).toBe('http://localhost:8787');
    expect(apiBase('http://127.0.0.1:8787/')).toBe('http://127.0.0.1:8787');
    expect(apiBase('http://api.example.jp')).toBeNull();
  });

  it('URL として読めないもの、鍵や ? の付いたものは使わない', () => {
    expect(apiBase('api.example.jp')).toBeNull();
    expect(apiBase('javascript:alert(1)')).toBeNull();
    expect(apiBase('https://user:pass@api.example.jp')).toBeNull();
    expect(apiBase('https://api.example.jp/?key=1')).toBeNull();
    expect(apiBase('https://api.example.jp/#x')).toBeNull();
  });
});

describe('答えの読み方', () => {
  it('下書きの答えの形を確かめる', () => {
    expect(isDraftResponse(DONE)).toBe(true);
    expect(isDraftResponse({ stop: 'refusal', programId: 'jizoku', message: '控えました', usage })).toBe(true);
    expect(isDraftResponse({ stop: 'limit', programId: 'jizoku', message: '長すぎました', usage })).toBe(true);
    expect(isDraftResponse({ stop: 'end', programId: 'jizoku', sections: [{ id: 'p1', name: 'x' }], note: '' })).toBe(false);
    expect(isDraftResponse({ stop: 'end', programId: 'jizoku', sections: 'x', note: '' })).toBe(false);
    expect(isDraftResponse({ stop: 'error', programId: 'jizoku', message: '' })).toBe(false);
    expect(isDraftResponse(null)).toBe(false);
    expect(isDraftResponse([DONE])).toBe(false);
  });

  it('断ったときの本文から、理由と文を読む', () => {
    expect(readErrorBody({ error: { code: 'rate_limited', message: '少し待ってください' } })).toEqual({ code: 'rate_limited', message: '少し待ってください' });
    expect(readErrorBody({ error: { code: 'not_configured' } })).toEqual({ code: 'not_configured', message: '' });
    // サーバーが返すはずのない理由や、形のちがうものは読まない
    expect(readErrorBody({ error: { code: 'network', message: 'x' } })).toBeNull();
    expect(readErrorBody({ error: { code: 'something_else', message: 'x' } })).toBeNull();
    expect(readErrorBody({ error: 'x' })).toBeNull();
    expect(readErrorBody('x')).toBeNull();
  });

  it('Retry-After は、秒の数字だけを読む', () => {
    expect(retryAfter(new Headers({ 'Retry-After': '30' }))).toBe(30);
    expect(retryAfter(new Headers({ 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' }))).toBeUndefined();
    expect(retryAfter(new Headers())).toBeUndefined();
  });
});

describe('requestDraft：申請の下書きを頼む', () => {
  it('サーバーの場所がなければ、何も送らない', async () => {
    let called = 0;
    const r = await requestDraft(REQ, { base: null, fetchImpl: async () => (called++, json(200, DONE)) });
    expect(r).toMatchObject({ ok: false, code: 'no_server' });
    expect(called).toBe(0);
  });

  it('決まった入口に、JSON で、Cookie を付けずに送る', async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    const r = await requestDraft(REQ, {
      base: 'https://api.example.jp',
      fetchImpl: async (url, init) => {
        seen.push({ url: String(url), init });
        return json(200, DONE);
      }
    });
    expect(r).toEqual({ ok: true, response: DONE });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.url).toBe('https://api.example.jp/api/draft');
    expect(seen[0]?.init?.method).toBe('POST');
    expect(seen[0]?.init?.credentials).toBe('omit');
    expect(JSON.parse(String(seen[0]?.init?.body))).toEqual(REQ);
  });

  it('控えた・書き終えられなかった、という答えも、答えとして返す', async () => {
    const refused: DraftResponse = { stop: 'refusal', programId: 'jizoku', message: '控えました', usage };
    const r = await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: async () => json(200, refused) });
    expect(r).toEqual({ ok: true, response: refused });
  });

  it('断られたときは、サーバーの理由と文、待つ秒数を返す', async () => {
    const r = await requestDraft(REQ, {
      base: 'https://api.example.jp',
      fetchImpl: async () => json(429, { error: { code: 'daily_limit', message: 'きょうの上限です' } }, { 'Retry-After': '120' })
    });
    expect(r).toEqual({ ok: false, code: 'daily_limit', message: 'きょうの上限です', retryAfterSec: 120 });
  });

  it('鍵のないサーバー（503 not_configured）は、その理由で返す。文がなければ、こちらの文を出す', async () => {
    const r = await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: async () => json(503, { error: { code: 'not_configured', message: '' } }) });
    expect(r).toMatchObject({ ok: false, code: 'not_configured' });
    expect(r.ok ? '' : r.message).toMatch(/設定がありません/);
  });

  it('約束の形でない答えは、失敗として扱う', async () => {
    const html = async (): Promise<Response> => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: html })).toMatchObject({ ok: false, code: 'bad_response' });
    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: async () => json(200, { stop: 'end' }) })).toMatchObject({ ok: false, code: 'bad_response' });
    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: async () => new Response('x', { status: 502 }) })).toMatchObject({ ok: false, code: 'upstream' });
    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: async () => new Response('x', { status: 429 }) })).toMatchObject({ ok: false, code: 'rate_limited' });
  });

  it('つながらなかったときは network、利用者がやめたときは aborted、長すぎたときは timeout', async () => {
    const down = async (): Promise<Response> => {
      throw new TypeError('Failed to fetch');
    };
    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: down })).toMatchObject({ ok: false, code: 'network' });

    const hang = (_url: unknown, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const stop = new AbortController();
    const pending = requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: hang as typeof fetch, signal: stop.signal });
    stop.abort();
    expect(await pending).toMatchObject({ ok: false, code: 'aborted' });

    expect(await requestDraft(REQ, { base: 'https://api.example.jp', fetchImpl: hang as typeof fetch, timeoutMs: 5 })).toMatchObject({ ok: false, code: 'timeout' });
  });
});
