import { describe, expect, it, vi } from 'vitest';
import { siteAnswers } from './siteAnswers.ts';

const HERE = 'https://example.jp/yukue/?v=2#watch/abc';
type Get = typeof fetch;

describe('サイトそのものが、いま答えるか（siteAnswers）', () => {
  it('ページが答えたら true。取りに行くのは # より前で、ブラウザーに残った古いページは使わない', async () => {
    const get = vi.fn(async () => new Response('<!doctype html>', { status: 200 }));
    expect(await siteAnswers(HERE, get as unknown as Get)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    const [url, init] = get.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.jp/yukue/?v=2');
    expect(init.cache).toBe('no-store');
  });

  it('通信の失敗・サーバーの断り・その場で投げるもの（つなぐ先を止めているページ、ファイルとして開いたページ）は false。エラーは投げない', async () => {
    expect(await siteAnswers(HERE, (() => Promise.reject(new TypeError('Failed to fetch'))) as Get)).toBe(false);
    expect(await siteAnswers(HERE, (async () => new Response('', { status: 503 })) as Get)).toBe(false);
    expect(await siteAnswers(HERE, (async () => new Response('', { status: 404 })) as Get)).toBe(false);
    expect(
      await siteAnswers('about:srcdoc', (() => {
        throw new TypeError('not allowed');
      }) as Get)
    ).toBe(false);
  });

  it('答えが来ないままなら、決まった時間で false。止まった通信は残さない', async () => {
    let signal: AbortSignal | null | undefined;
    const get = ((_: string, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>(() => undefined);
    }) as unknown as Get;
    expect(await siteAnswers(HERE, get, 20)).toBe(false);
    expect(signal?.aborted).toBe(true);
  });
});
