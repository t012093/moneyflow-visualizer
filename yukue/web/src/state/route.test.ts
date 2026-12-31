import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyArg,
  applyArgOf,
  applyStepText,
  argParams,
  argText,
  paramsArg,
  parseRoute,
  routeHref,
  routePath,
  textArg,
  unknownView,
  UPDATES_LIST,
  updatesArg,
  updatesCondsOf
} from './route.ts';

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

  it('知らない画面の名前は、unknownView が返す（ホームの上に、その画面は無いと出すため）。知っている画面・空・#notes は null', () => {
    expect(unknownView('#なにか/1')).toBe('なにか');
    expect(unknownView('#%E3%81%AA%E3%81%AB')).toBe('なに');
    expect(unknownView('#updatez')).toBe('updatez');
    for (const h of ['', '#', '#home', '#flow/social', '#notes', '#/flow', '#apply/x/y']) expect(unknownView(h), h).toBeNull();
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

describe('申請の準備のアドレス（#apply/制度/段階）', () => {
  it('段階を渡さなければ、前からの #apply/制度。渡せば、段階の名前を「/」のあとに書く', () => {
    expect(routeHref('apply', applyArg('jizoku-p'))).toBe('#apply/jizoku-p');
    expect(routeHref('apply', applyArg('jizoku-p', 0))).toBe('#apply/jizoku-p/check');
    expect(routeHref('apply', applyArg('jizoku-p', 1))).toBe('#apply/jizoku-p/needs');
    expect(routeHref('apply', applyArg('jizoku-p', 2))).toBe('#apply/jizoku-p/draft');
    expect(routeHref('apply', applyArg('jizoku-p', 3))).toBe('#apply/jizoku-p/submit');
    // 知らない段階の番号は、書かない
    expect(applyArg('jizoku-p', 9)).toBe('jizoku-p');
  });

  it('読むと、制度のIDと段階に分かれる。段階のない形・知らない名前は、段階なし（null）', () => {
    expect(applyArgOf('jizoku-p')).toEqual({ id: 'jizoku-p', step: null });
    expect(applyArgOf('jizoku-p/needs')).toEqual({ id: 'jizoku-p', step: 1 });
    expect(applyArgOf('jizoku-p/submit')).toEqual({ id: 'jizoku-p', step: 3 });
    expect(applyArgOf('jizoku-p/zzz')).toEqual({ id: 'jizoku-p', step: null });
    expect(applyArgOf('')).toEqual({ id: '', step: null });
  });

  it('知らない段階の名前は、applyStepText が返す（その上に、その段階は無いと出すため）。段階なし・知っている段階は null', () => {
    expect(applyStepText('jizoku-p/zzz')).toBe('zzz');
    expect(applyStepText('jizoku-p/%E4%B8%8B%E6%9B%B8%E3%81%8D')).toBe('下書き');
    for (const a of ['', 'jizoku-p', 'jizoku-p/check', 'jizoku-p/needs', 'jizoku-p/draft', 'jizoku-p/submit']) expect(applyStepText(a), a).toBeNull();
  });

  it('IDに「/」や日本語が入っていても、行って帰ってこられる（IDの「/」は %2F になるので、段階の区切りとまざらない）', () => {
    for (const id of ['a/b', '制度', '100%', 'x y']) {
      for (const step of [null, 0, 1, 2, 3]) {
        const r = parseRoute(routeHref('apply', applyArg(id, step)));
        expect(r.view).toBe('apply');
        expect(applyArgOf(r.arg)).toEqual({ id, step });
      }
    }
  });
});

describe('政策の動きのアドレス（#updates/list・#updates/条件 と #updates/動き）', () => {
  it('条件の無い一覧は #updates/list。画面だけのアドレス（#updates）は、一覧ではない', () => {
    expect(updatesArg()).toBe(UPDATES_LIST);
    expect(updatesArg({ type: '', theme: '', q: '', all: false, open: '' })).toBe(UPDATES_LIST);
    expect(updatesCondsOf(UPDATES_LIST)).toEqual({ type: '', theme: '', q: '', all: false, open: '' });
    expect(updatesCondsOf('')).toBeNull();
  });

  it('条件は、あるものだけを決まった順に書き、読み戻すと同じ', () => {
    const arg = updatesArg({ open: 'mhlw:a1', all: true, q: '子育て 支援', theme: 'social', type: 'law' });
    expect(arg).toBe('type=law&theme=social&q=' + new URLSearchParams({ q: '子育て 支援' }).toString().slice(2) + '&all=1&open=mhlw%3Aa1');
    expect(updatesCondsOf(arg)).toEqual({ type: 'law', theme: 'social', q: '子育て 支援', all: true, open: 'mhlw:a1' });
    // & や = や % の入ったことばも壊れない
    const odd = updatesArg({ q: 'a&b=c%d' });
    expect(updatesCondsOf(odd)).toEqual({ type: '', theme: '', q: 'a&b=c%d', all: false, open: '' });
    // 空白だけのことばは書かない
    expect(updatesArg({ q: '   ' })).toBe(UPDATES_LIST);
  });

  it('知っている名前=値だけのときに条件と読む。ほかは1件の動きのID（null）', () => {
    expect(updatesCondsOf('u1')).toBeNull();
    expect(updatesCondsOf('mhlw%3Aa1')).toBeNull();
    expect(updatesCondsOf('type=law&page=2')).toBeNull();
    expect(updatesCondsOf('type=law&type=tax')).toBeNull();
    expect(updatesCondsOf('=law')).toBeNull();
    expect(updatesCondsOf('type')).toBeNull();
    expect(updatesCondsOf('all=1')).toEqual({ type: '', theme: '', q: '', all: true, open: '' });
    expect(updatesCondsOf('all=0')).toMatchObject({ all: false });
    expect(updatesCondsOf('open=')).toMatchObject({ open: '' });
  });

  it('集めたどの動きのIDも、1件を指すアドレス（そのままでも、textArg でも）を条件と読みちがえない（実データ）', () => {
    const at = (rel: string): string => fileURLToPath(new URL(`../../../data/${rel}`, import.meta.url));
    const items = (rel: string): { id: string }[] => (JSON.parse(readFileSync(at(rel), 'utf8')) as { items: { id: string }[] }).items;
    const ids = new Set<string>();
    for (const rel of ['updates/latest.json', 'updates/curated.json', ...readdirSync(at('updates/archive')).map(f => `updates/archive/${f}`)]) for (const u of items(rel)) ids.add(u.id);
    for (const m of JSON.parse(readFileSync(at('matters.json'), 'utf8')).items as { updateIds?: string[]; events?: { updateId?: string }[] }[]) {
      for (const id of m.updateIds ?? []) ids.add(id);
      for (const e of m.events ?? []) if (e.updateId) ids.add(e.updateId);
    }
    expect(ids.size).toBeGreaterThan(500);
    const mistaken = [...ids].filter(id => updatesCondsOf(id) !== null || updatesCondsOf(textArg(id)) !== null);
    expect(mistaken).toEqual([]);
    // 開いている動きとして条件に書いても、同じIDに読み戻せる
    const lost = [...ids].filter(id => updatesCondsOf(updatesArg({ open: id }))?.open !== id);
    expect(lost).toEqual([]);
  });
});
