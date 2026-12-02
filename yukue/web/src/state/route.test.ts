import { describe, expect, it } from 'vitest';
import { argParams, argText, paramsArg, parseRoute, routeHref, routePath, textArg } from './route.ts';

describe('URL の # を、画面とそのさきに分ける', () => {
  it('「#画面」だけなら、そのさきは空', () => {
    expect(parseRoute('#flow')).toEqual({ view: 'flow', arg: '' });
    expect(parseRoute('updates')).toEqual({ view: 'updates', arg: '' });
    expect(parseRoute('')).toEqual({ view: 'home', arg: '' });
  });

  it('「/」よりあとは、書かれたまま持つ', () => {
    expect(parseRoute('#project/001234')).toEqual({ view: 'project', arg: '001234' });
    expect(parseRoute('#search/%E7%9C%81%E3%82%A8%E3%83%8D')).toEqual({ view: 'search', arg: '%E7%9C%81%E3%82%A8%E3%83%8D' });
    expect(parseRoute('#projects/q=a%26b&m=m24')).toEqual({ view: 'projects', arg: 'q=a%26b&m=m24' });
    // 「/」が2つ以上あっても、最初の1つで分ける
    expect(parseRoute('#search/a/b')).toEqual({ view: 'search', arg: 'a/b' });
    expect(parseRoute('#flow/')).toEqual({ view: 'flow', arg: '' });
  });

  it('知らない画面はホーム。昔の #notes は「このサイトについて」', () => {
    expect(parseRoute('#なにか/1')).toEqual({ view: 'home', arg: '' });
    expect(parseRoute('#notes')).toEqual({ view: 'about', arg: '' });
    expect(parseRoute('#/flow')).toEqual({ view: 'home', arg: '' });
  });
});

describe('リンクを作る', () => {
  it('そのさきがなければ、画面の名前だけ', () => {
    expect(routeHref('flow')).toBe('#flow');
    expect(routePath('project', '001234')).toBe('project/001234');
    expect(routeHref('search', textArg('省エネ 補助金'))).toBe('#search/%E7%9C%81%E3%82%A8%E3%83%8D%20%E8%A3%9C%E5%8A%A9%E9%87%91');
  });

  it('作ったものを読むと、もとに戻る', () => {
    for (const text of ['省エネ', 'a&b=c', '100%', 'x/y', '  前後の空白  ', '']) {
      const r = parseRoute(routeHref('search', textArg(text)));
      expect(r.view).toBe('search');
      expect(argText(r.arg)).toBe(text);
    }
  });
});

describe('そのさきの読み方', () => {
  it('% の形が壊れていても止まらない', () => {
    expect(argText('100%')).toBe('100%');
    expect(argText('%E7%9C%81')).toBe('省');
    // ブラウザーが日本語のまま返してくることもある
    expect(argText('省エネ')).toBe('省エネ');
  });

  it('名前つきの条件：空の値は書かず、& や = が入っても壊れない', () => {
    const arg = paramsArg({ q: 'a&b=c', m: 'm24', c: '', tab: undefined, x: null });
    expect(arg).toBe('q=a%26b%3Dc&m=m24');
    const p = argParams(arg);
    expect(p.get('q')).toBe('a&b=c');
    expect(p.get('m')).toBe('m24');
    expect(p.get('c')).toBeNull();
    expect(paramsArg({})).toBe('');
  });

  it('日本語の条件も、行って帰ってこられる', () => {
    const arg = paramsArg({ c: '医療給付費', q: '国民健康保険 負担金' });
    const r = parseRoute(routeHref('projects', arg));
    expect(argParams(r.arg).get('c')).toBe('医療給付費');
    expect(argParams(r.arg).get('q')).toBe('国民健康保険 負担金');
  });
});
