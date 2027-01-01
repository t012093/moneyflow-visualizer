/**
 * 「政策の動き」のふだんのページ（ChangesPage）を、文書として描いて確かめる：見出しの順、行のボタンの名前と行き先、
 * 開いた中（段階の線・何が変わる・公式のページ）、古いことの文。中身の選び方は lib/changes.test.ts、見た目は scripts の browser-check
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ChatController } from '../../chat/controller.ts';
import type { AppData } from '../../data/load.ts';
import { buildModel, type Model } from '../../data/model.ts';
import { changesPage } from '../../lib/changes.ts';
import { AppContext } from '../../state/context.ts';
import { AppStore } from '../../state/store.ts';
import { appData, matter, update } from '../../test/fixtures.ts';
import * as real from '../../test/realData.ts';
import type { Change, Matter, MatterEvent, UpdateItem } from '../../types.ts';
import { PlainLinks } from './CallList.tsx';
import { ChangesPage } from './ChangesPage.tsx';
import { ListPage } from './ListPage.tsx';

const NOW = '2026-12-31T03:00:00Z';
const storeOf = (m: Model, hash = 'updates', now = NOW): AppStore =>
  new AppStore(m, { readHash: () => hash, writeHash: () => undefined, isOverlay: () => false, now: () => new Date(now) });
const html = (m: Model, store = storeOf(m)): string =>
  renderToStaticMarkup(createElement(AppContext.Provider, { value: { store, model: m, chat: {} as ChatController } }, createElement(ChangesPage)));
/** 目に見える文と、読み上げの文（タグと、文節の切れ目の印を外す。絵の中は読まない） */
const textOf = (h: string): string => h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const heads = (h: string, tag = 'h[1-6]'): string[] => [...h.matchAll(new RegExp(`<(${tag})[^>]*>([\\s\\S]*?)</\\1>`, 'g'))].map(m => `${m[1]} ${textOf(m[2]!)}`);
const between = (h: string, from: string, to: string): string => h.slice(h.indexOf(from), h.indexOf(to, h.indexOf(from)));
/** 行を開いた中 */
const opened = (h: string, key: string): string => /^([\s\S]*?)<\/li><li class="chg|^([\s\S]*)$/.exec(h.slice(h.indexOf(`id="upb-${key}"`)))![0];

const ev = (list: string): MatterEvent[] =>
  list.split('|').map(x => {
    const [date = '', at = '0', ...text] = x.split(' ');
    return { date, at: Number(at), text: text.join(' ') };
  });
const KAKU = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
const MEMBER = ['国会審議', '成立', '公布', '施行'];
const bill = (id: string, cur: number, events: string, over: Partial<Matter> = {}): Matter => {
  const list = ev(events);
  return matter({ id: `gian:${id}`, title: `${id}の正式な名前`, type: 'law', steps: /^kaku/.test(id) ? KAKU : MEMBER, cur, events: list, updatedAt: list.at(-1)!.date, origin: 'bill', ...over });
};
const change = (over: Partial<Change> & { name: string }): Change => ({ to: '変える', checked: '2026-12-31', ...over });
const hand = (id: string, date: string, changes: Change[] | undefined, over: Partial<UpdateItem> = {}): UpdateItem =>
  update({ id: `curated:${id}`, sourceId: 'curated', type: 'law', title: `${id}の題`, date, stage: { steps: KAKU, index: 4, label: '公布' }, ...(changes ? { changes } : {}), ...over });

const UPDATES: UpdateItem[] = [
  hand('vat', '2026-12-18', [
    change({ name: '飲食料品の消費税', who: '食料品を買う、すべての人。', start: { on: '2027-04-01', until: '2029-03-31' }, from: '8%', to: '1%', note: '酒と外食は、10%のままです', lead: '食料品の消費税は、2027年4月から1%です。', more: [{ k: 'たとえば', v: '5,000円なら、400円から50円になります。' }] }),
    change({ name: '働く人への支援金', who: '給与の収入がある人。', start: { fy: 2027 }, to: '最大2.7万円', qa: { what: '支援金が出ます。', who: '給与の収入が、年480万円までの人です。', when: '2027年度からです。' } })
  ], { importance: 92, qa: { what: '税率が、8%から1%になります。', who: '食料品を買う、すべての人です。', when: '2027年4月1日（木）からです。' }, links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/1' }, { name: '衆議院 法律案の本文', url: 'https://www.shugiin.go.jp/2' }] }),
  hand('pay', '2026-11-18', [change({ name: '国の一般の職員', start: { on: '2026-11-18' }, group: '公務員などの給与' })]),
  hand('teate', '2026-12-23', [change({ name: '子どもの手当', to: '所得の制限をなくす' })], { stage: { steps: MEMBER, index: 0, label: '未了' }, importance: 45, qa: { what: '所得の制限をなくす案です。', who: '子どもを育てる人です。', when: '法律になりませんでした。' } }),
  hand('taiko', '2026-12-25', [change({ name: 'ベビーシッター', start: { on: '2028-01-01' }, to: '利用料の20%', label: '新しく' })], { type: 'tax', importance: 88, stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 2, label: '閣議決定' } }),
  hand('iken', '2026-12-08', undefined, { type: 'system', title: '介護保険の決まりへの意見募集', deadline: '2027-01-07', ministry: '厚生労働省', stage: { steps: ['意見募集', '結果公示'], index: 0, label: '意見募集' }, links: [{ name: 'e-Gov', url: 'https://public-comment.e-gov.go.jp/1' }] }),
  hand('denki', '2026-11-13', undefined, { type: 'budget', title: '冬の電気・ガス料金の支援', ministry: '経済産業省', importance: 80, qa: { what: '出します。', who: '家庭です。', when: '12月からです。' }, stage: { steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], index: 4, label: '予備費を閣議決定' }, links: [{ name: '財務省', url: 'https://www.mof.go.jp/1' }] }),
  update({ id: 'mof:1', title: '会議を開きました', date: '2026-12-16', ministry: '財務省', links: [{ name: '財務省', url: 'https://www.mof.go.jp/2' }] })
];
const MATTERS: Matter[] = [
  bill('kaku-222-1', 4, '2026-10-09 2 提出|2026-11-06 2 衆議院で可決|2026-12-14 3 参議院で可決し、成立|2026-12-18 4 公布（法律第102号）', { updateIds: ['curated:vat'] }),
  bill('kaku-222-2', 4, '2026-10-09 2 提出|2026-10-30 2 衆議院で可決|2026-11-13 3 参議院で可決し、成立|2026-11-18 4 公布（法律第84号）', { updateIds: ['curated:pay'] }),
  bill('san-222-5', 0, '2026-11-18 0 提出', { updateIds: ['curated:teate'], stop: '未了' })
];
const SESSIONS = [{ no: 222, from: '2026-10-05', to: '2026-12-23' }];
const model = buildModel(appData({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: MATTERS } }));

/** 法律の多いページ：これから始まるもの14件と、もう始まったもの8件（x0…x21） */
const LAWS = Array.from({ length: 22 }, (_, i) =>
  hand(`x${i}`, '2026-12-01', [change({ name: `こと${i}`, from: '10円', to: `${i}円`, start: { on: i < 14 ? `2027-06-${String(i + 1).padStart(2, '0')}` : `2026-11-${String(i).padStart(2, '0')}` } })], { importance: 60 })
);
const withLaws = (items: UpdateItem[], matters: Matter[]): Model => buildModel(appData({ updates: { generatedAt: '2026-12-16T19:30:00Z', items }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: matters } }));
const MANY = withLaws([...UPDATES, ...LAWS], [...MATTERS, ...LAWS.map((u, i) => bill(`kaku-222-${30 + i}`, 4, '2026-10-09 2 提出|2026-11-13 3 参議院で可決し、成立|2026-11-18 4 公布（法律第84号）', { updateIds: [u.id] }))]);
/** これから始まる法律だけのページ */
const FEW = withLaws(UPDATES.filter(u => u.id !== 'curated:pay'), MATTERS.filter(m => m.id !== 'gian:kaku-222-2'));
/** 節1つ */
const sect = (h: string, id: string): string => /^[\s\S]*?<\/section>/.exec(h.slice(h.search(new RegExp(`<section[^>]* id="${id}"`))))![0];

describe('ページの形', () => {
  const page = html(model);

  it('見出しは、ページの名前・節・行の順に、段を飛ばさない。節には、数', () => {
    expect(heads(page)).toEqual([
      'h1 政策の動き',
      'h2 決まったこと',
      'h3 これから始まること',
      'h4 飲食料品の消費税',
      'h4 働く人への支援金',
      'h3 もう始まったこと',
      'h4 公務員などの給与',
      'h2 政府の案',
      'h3 ベビーシッター',
      'h2 決まっていないこと',
      'h3 この国会では、決まらなかった案',
      'h2 意見を出せること',
      'h3 介護保険の決まり',
      'h2 そのほかの発表',
      'h3 おもな発表',
      'h3 日ごと',
      'h4 12月16日（水）：1件'
    ]);
    const text = textOf(page);
    for (const x of ['決まったこと2本', '政府の案1件', '決まっていないこと1本', '意見を出せること1件']) expect(text, x).toContain(x);
  });

  it('いちばん上の答えの行は、はじめから開いている。ほかの行は、閉じている', () => {
    const rows = [...page.matchAll(/<button class="chg-t"[^>]*aria-expanded="(true|false)" aria-controls="([^"]+)"/g)].map(m => `${m[2]} ${m[1]}`);
    expect(rows.filter(r => r.endsWith('true'))).toEqual(['upb-curated:vat true']);
    expect(rows.length).toBeGreaterThan(5);
  });

  it('押す先の要素は、どれもある。ボタンとリンクの名前は、行き先がちがえば、ちがう', () => {
    for (const [, id] of page.matchAll(/aria-controls="([^"]+)"/g)) expect(page, id).toContain(`id="${id}"`);
    const names = new Map<string, string>();
    for (const [all, tag, attrs, inner] of page.matchAll(/<(a|button) ([^>]*)>([\s\S]*?)<\/\1>/g)) {
      const name = /aria-label="([^"]*)"/.exec(attrs!)?.[1] ?? textOf(inner!);
      const to = tag === 'a' ? /href="([^"]*)"/.exec(attrs!)![1]! : (/aria-controls="([^"]*)"/.exec(attrs!)?.[1] ?? all!);
      expect(name.trim(), all).not.toBe('');
      expect(names.get(name) ?? to, name).toBe(to);
      names.set(name, to);
    }
  });

  it('紙には「ほかの◯件を見る」のボタンを刷らないので、残りの数を文でも持つ。どの節の、どちらの分けのものかも言う', () => {
    const many = html(MANY);
    expect(many).toMatch(/これから始まる、ほかの(\d+)件を見る<\/button><span class="chg-pr">ほかに、これから始まることが、\1件あります。<\/span>/);
    expect(many).toMatch(/もう始まった、ほかの(\d+)件を見る<\/button><span class="chg-pr">ほかに、もう始まったことが、\1件あります。<\/span>/);
    expect(textOf(page)).toContain('決まらなかった1本をとじる');
  });

  it('決まったことは、これから始まることと、もう始まったことに分ける。どちらかしか無ければ、分けずに、並びを節の説明で言う', () => {
    const law = sect(html(MANY), 'chg-done');
    expect(textOf(law)).toContain('これから始まること暮らしに広くかかわるものを、始まる日が近い順に載せています。');
    expect(textOf(law)).toContain('もう始まったこと暮らしに広くかかわるものを、新しく始まった順に載せています。');
    // たたんだ中の行は、いつから・何が・どう変わるか だけの短い行
    expect(law).not.toContain('is-when');
    const [on] = sect(html(MANY, storeOf(MANY, 'updates/curated:x13')), 'chg-done').match(/<li class="chg-l" id="up-curated:x13">[\s\S]*?<\/li>/) ?? [];
    expect(textOf(on ?? '')).toMatch(/^こと132027年6月14日（月）から10円から13円にとじる/);
    // 1つの分けしか無い
    const only = sect(html(FEW), 'chg-done');
    expect(heads(only)).toEqual(['h2 決まったこと', 'h3 飲食料品の消費税', 'h3 働く人への支援金']);
    expect(textOf(only)).toContain('始まる日が近い順です。');
    expect(textOf(sect(page, 'chg-done'))).not.toContain('始まる日が近い順です。暮らし');
  });

  it('古いことは、集めた所（意見募集・そのほかの発表）の説明で言う。法律と法案の記録が新しいあいだは、帯では言わない', () => {
    expect(page).not.toContain('k-stale');
    expect(textOf(between(page, 'id="chg-say"', 'id="chg-day"'))).toContain('12月17日（木）までに集めた分です。そのあとに始まった募集は、入っていません。');
    expect(textOf(page.slice(page.indexOf('id="chg-day"')))).toContain('12月17日（木）までに集めた分です。そのあとの発表は、入っていません。');
    const later = html(model, storeOf(model, 'updates', '2027-01-08T00:00:00Z'));
    expect(later.match(/k-stale/g)).toHaveLength(1);
  });
});

/** 記録の時点と案件を変えたページ。day は、画面を開く日 */
const pageOf = (day: string, matters: Partial<AppData['matters']>, items: UpdateItem[] = UPDATES): string => {
  const generatedAt = `${day}T03:30:00Z`;
  const m = buildModel(appData({ updates: { generatedAt, items }, matters: { generatedAt, sessions: SESSIONS, items: MATTERS, ...matters } }));
  return html(m, storeOf(m, 'updates', `${day}T04:00:00Z`));
};
/** のこりを見るボタンの名前 */
const buttons = (h: string): string[] => [...h.matchAll(/<button [^>]*aria-controls="chg-rest-[^"]*"[^>]*>([\s\S]*?)<\/button>/g)].map(m => textOf(m[1]!));

describe('題だけの案と、次の国会が始まったあと', () => {
  const open = (id: string, date: string): Matter => bill(id, /^kaku/.test(id) ? 2 : 0, `${date} ${/^kaku/.test(id) ? 2 : 0} 提出`);
  const NEXT = [{ no: 223, from: '2027-01-22', to: '2027-06-20' }, ...SESSIONS];

  it('中身をまだ書いていない案は、題だけの案として、行のあとにたたむ。何をする案かが、どこで読めるかを言う。1つだけなら、たたまない', () => {
    const talk = [hand('age', '2026-12-23', [change({ name: '選挙運動の年齢' })], { stage: { steps: MEMBER, index: 0, label: '衆議院で審議中' }, importance: 64 })];
    const items = [...UPDATES, ...talk];
    const age = bill('shu-222-8', 0, '2026-12-08 0 提出', { updateIds: ['curated:age'] });
    const more = ['2026-12-09', '2026-12-10', '2026-12-11'].map((d, i) => open(`shu-222-${20 + i}`, d));
    const yet = sect(pageOf('2026-12-31', { items: [...MATTERS, age, ...more] }, items), 'chg-yet');
    expect(heads(yet, 'h[1-6]')).toEqual(['h2 決まっていないこと', 'h3 選挙運動の年齢']);
    expect(buttons(yet)).toEqual(['話し合い中の、ほかの3本を見る', '決まらなかった1本を見る']);
    expect(textOf(yet)).toContain('話し合い中の案は、ほかに3本あります。');
    // 1つだけ
    const one = sect(pageOf('2026-12-31', { items: [...MATTERS, age, more[0]!] }, items), 'chg-yet');
    expect(heads(one, 'h[1-6]')).toEqual(['h2 決まっていないこと', 'h3 選挙運動の年齢', 'h3 題だけを載せている案']);
    expect(textOf(one)).toContain('題だけを載せている案何をする案かは、開いた中の、公式のページで読めます。shu-222-20の正式な名前');
    // 題だけの行は、題を横いっぱいに（「何が変わるか」の空の欄を作らない）。終わり方のある行には、その欄がある
    expect(one.match(/class="chg-lr[^"]*"/g)).toEqual(['class="chg-lr is-bare"']);
    expect(one).not.toMatch(/<p class="chg-w"><\/p>/);
    expect(buttons(one)).toEqual(['決まらなかった1本を見る']);
    // 行が1つも無ければ、はじめの何本かは出しておく（電話の幅では6本、広い幅では10本）
    const many = Array.from({ length: 14 }, (_, i) => open(`shu-222-${20 + i}`, '2026-12-09'));
    const only = sect(pageOf('2026-12-31', { items: [...MATTERS, ...many] }), 'chg-yet');
    expect((only.match(/class="chg-l"/g) ?? []).length).toBeGreaterThanOrEqual(6);
    expect(buttons(only)[0]).toMatch(/^話し合い中の、ほかの\d本を見る$/);
  });

  it('できた法律も、中身をまだ書いていないものは、題だけを載せている法律として、行のあとに1つにたたむ。行が無ければ、はじめの何本かは出す', () => {
    const law = (n: number): Matter => bill(`shu-222-${40 + n}`, 2, '2026-10-20 0 提出|2026-11-13 1 参議院で可決し、成立|2026-11-18 2 公布（法律第90号）');
    const more = [law(0), law(1), law(2)];
    const done = sect(pageOf('2026-12-31', { items: [...MATTERS, ...more] }), 'chg-done');
    expect(heads(done, 'h[1-3]')).toEqual(['h2 決まったこと', 'h3 これから始まること', 'h3 もう始まったこと']);
    expect(buttons(done)).toEqual(['題だけを載せている法律、3本を見る']);
    // 数には入れる。紙には、ボタンの代わりの文
    expect(textOf(done)).toContain('決まったこと5本');
    expect(textOf(done)).toContain('題だけを載せている法律が、3本あります。');
    // 行が1つも無ければ、題を出しておく。何が変わるかが、どこで読めるかを言う
    const only = sect(pageOf('2026-12-31', { items: more }, UPDATES.filter(u => !['curated:vat', 'curated:pay'].includes(u.id))), 'chg-done');
    expect(heads(only, 'h[1-3]')).toEqual(['h2 決まったこと', 'h3 題だけを載せている法律']);
    expect(textOf(only)).toContain('何が変わるかは、開いた中の、公式のページで読めます。');
    expect(buttons(only)).toEqual([]);
  });

  it('決まらなかった案も、題だけのものは分けて、あとに。何をする案かが、どこで読めるかを言う。題だけのものしか無ければ、分けない', () => {
    const gone = bill('shu-221-28', 0, '2026-10-05 0 衆議院の委員会に付託', { stop: '撤回' });
    const yetOf = (list: Matter[], hash: string, items = UPDATES): string => {
      const m = buildModel(appData({ updates: { generatedAt: NOW, items }, matters: { generatedAt: NOW, sessions: SESSIONS, items: list } }));
      return sect(html(m, storeOf(m, hash)), 'chg-yet');
    };
    const both = yetOf([...MATTERS, gone], 'updates/curated:teate');
    expect(heads(both, 'h[1-6]')).toEqual(['h2 決まっていないこと', 'h3 この国会では、決まらなかった案', 'h3 決まらなかった案のうち、題だけを載せているもの']);
    expect(textOf(both)).toMatch(/子どもの手当.*決まらなかった案のうち、題だけを載せているもの何をする案かは、開いた中の、公式のページで読めます。shu-221-28の正式な名前/);
    const only = yetOf([...MATTERS.filter(m => !m.stop), gone], 'updates/gian:shu-221-28', UPDATES.filter(u => u.id !== 'curated:teate'));
    expect(heads(only, 'h[1-6]')).toEqual(['h2 決まっていないこと', 'h3 この国会では、決まらなかった案']);
    expect(textOf(only)).toContain('shu-221-28の正式な名前');
    expect(only).not.toContain('is-bare');
  });

  it('政府の案：国会に出した法律案があれば、決めた日をまとめて言わない。題だけの案も、数に入れてたたむ', () => {
    expect(textOf(sect(html(model), 'chg-gov'))).toContain('12月25日（金）に、政府が決めた案です。');
    const gov = sect(pageOf('2027-02-01', { sessions: NEXT, items: [...MATTERS, open('kaku-223-1', '2027-01-25'), open('kaku-223-2', '2027-01-29')] }), 'chg-gov');
    expect(textOf(gov)).toContain('政府が決めた案です。まだ決まりではありません。');
    expect(textOf(gov)).not.toContain('に、政府が決めた案です。');
    expect(textOf(gov)).toContain('政府の案3件');
    expect(buttons(gov)).toEqual(['ほかの2件の案を見る']);
  });

  it('決まっていないことの説明と見出し：次の国会の案も入ったら、前の国会のこととして言わない。どの国会で決まらなかったかは、日付で', () => {
    const now = textOf(sect(html(model), 'chg-yet'));
    expect(now).toContain('12月23日（水）に閉じた国会で、法律にならなかった案です。');
    expect(now).toContain('この国会では、決まらなかった案');
    const over = [...MATTERS, open('shu-223-1', '2027-01-25'), open('san-223-1', '2027-01-26')];
    const page = html(buildModel(appData({ updates: { generatedAt: '2027-02-01T03:30:00Z', items: UPDATES }, matters: { generatedAt: '2027-02-01T03:30:00Z', sessions: NEXT, items: over } })), storeOf(model, 'updates', '2027-02-01T04:00:00Z'));
    const next = textOf(sect(page, 'chg-yet'));
    expect(next).toContain('国会に出た案のうち、法律になっていないものです。話し合いが続くものを、先に載せています。');
    expect(next).not.toContain('閉じた国会で、法律にならなかった案です。');
    expect(buttons(sect(page, 'chg-yet'))).toEqual(['決まらなかった1本を見る']);
    const m = buildModel(appData({ updates: { generatedAt: '2027-02-01T03:30:00Z', items: UPDATES }, matters: { generatedAt: '2027-02-01T03:30:00Z', sessions: NEXT, items: over } }));
    const opened = textOf(sect(html(m, storeOf(m, 'updates/curated:teate', '2027-02-01T04:00:00Z')), 'chg-yet'));
    expect(opened).toContain('2026年12月23日（水）に閉じた国会で、決まらなかった案');
  });

  it('帯が、もう次の国会のことを言っているときは、決まったことの節で、どの国会の法律かを言う', () => {
    const say = (h: string): string => textOf(sect(h, 'chg-done'));
    expect(say(html(model))).not.toContain('国会で、できた法律です。');
    const next = pageOf('2027-02-01', { sessions: NEXT, items: [...MATTERS, open('kaku-223-1', '2027-01-25')] });
    expect(textOf(next.slice(0, next.indexOf('id="chg-done"')))).toContain('1月22日（金）に始まった国会で、2月1日（月）までに、できた法律はありません。');
    expect(say(next)).toContain('2026年12月23日（水）に閉じた国会で、できた法律です。');
  });

  it('確かめた日：1つの日なら、その日。いくつかの日に分かれていれば、いちばん古い日から', () => {
    const end = (h: string): string => textOf(h.slice(h.indexOf('class="chg-end"')));
    expect(end(html(model))).toContain('法律と案の中身は、12月31日（木）に、公式の資料で確かめました。');
    const later = UPDATES.map(u => (u.id === 'curated:pay' ? { ...u, changes: u.changes!.map(c => ({ ...c, checked: '2026-12-20' })) } : u));
    expect(end(pageOf('2026-12-31', {}, later))).toContain('法律と案の中身は、12月20日（日）から12月31日（木）までのあいだに、公式の資料で確かめました。');
  });

  it('議案の記録が届いていないとき、法律の段階の線は、動きの段階から（予算の案の線で、公布の日を「政府が案を決めた日」にしない）', () => {
    const tax = UPDATES.map(u => (u.id === 'curated:vat' ? { ...u, type: 'tax' as const, stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 4, label: '公布' } } : u));
    const m = buildModel(appData({ updates: { generatedAt: '2026-12-31T03:30:00Z', items: tax }, matters: { generatedAt: '', items: [] }, missing: [{ path: 'matters.json', kind: 'failed', reason: '' }] }));
    const body = textOf(opened(html(m), 'curated:vat'));
    expect(body).not.toContain('政府の案');
    expect(body).not.toContain('国会で話し合い');
    expect(body).toContain('公布');
    // 税制改正の大綱は、政府の案の線
    expect(textOf(opened(html(m, storeOf(m, 'updates/curated:taiko')), 'curated:taiko'))).toContain('政府の案12月25日');
  });
});

describe('行を開いた中', () => {
  const at = (key: string, m = model): string => opened(html(m, storeOf(m, `updates/${key}`)), key);

  it('段階の線・何が変わる・いつから・行ごとの項目・法律の名前・公式のページ・できること', () => {
    const body = at('curated:vat');
    const order = ['どこまで進んだか', '何が変わる', 'いつから', 'たとえば', '法律の名前：kaku-222-1の正式な名前（令和8年法律第102号）', '国会での審議の記録（衆議院）', '法律の本文（国会に出たときのもの）', 'ウォッチする', 'AIに聞く'];
    const text = body.replace(/aria-label="どこまで進んだか"/, '>どこまで進んだか<').replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '');
    const found = order.map(x => text.indexOf(x));
    expect(found.every(i => i >= 0), JSON.stringify(order.map((x, i) => [x, found[i]]))).toBe(true);
    expect([...found].sort((a, b) => a - b)).toEqual(found);
    // いまの所は、1つだけ
    expect(body.match(/aria-current="step"/g)).toHaveLength(1);
  });

  it('年が明けて、段階の日付に年が付いたら、「2026年」のあとでだけ折る（月日の途中では折らない）', () => {
    const track = (now: string): string => between(opened(html(model, storeOf(model, 'updates/curated:vat', now)), 'curated:vat'), '<ol', '</ol>');
    expect(track('2027-01-04T03:00:00Z')).toContain('<span class="tk-nb">2026年</span><wbr/><span class="tk-nb">12月18日</span>');
    expect(textOf(track('2027-01-04T03:00:00Z'))).toContain('公布2026年12月18日');
    expect(textOf(track(NOW))).toContain('公布12月18日');
  });

  it('名前と額の並び：額は、折れ目を入れずに1行で。文の長さのものは、文節の切れ目で折る形にして、かっこ書きを1つのまとまりにする', () => {
    const say = '妊娠中（その可能性がある人も）や授乳中の人が、決められた薬を使うとき';
    const facts = [
      { k: 'いくら変わる？', list: [{ name: '痛み止め', v: '50円 → 70円' }] },
      { k: '別に払わなくてよい人', list: [{ name: '子ども', v: '18歳まで' }, { name: '妊娠中', v: say }] }
    ];
    const u = hand('kusuri', '2026-12-18', [change({ name: '薬代', start: { on: '2027-03-01' }, lead: '2027年3月から、薬代が変わります。', more: facts })], { importance: 95 });
    const h = opened(html(withLaws([u], [bill('kaku-222-9', 4, '2026-12-18 4 公布（法律第9号）', { updateIds: [u.id] })])), u.id);
    const [sums, texts] = [...h.matchAll(/<ul class="(chg-mm[^"]*)">([\s\S]*?)<\/ul>/g)].map(m => ({ name: m[1]!, values: [...m[2]!.matchAll(/<b>([\s\S]*?)<\/b>/g)].map(b => b[1]!) }));
    expect(sums!.name).toBe('chg-mm');
    expect(sums!.values.map(textOf)).toEqual(['50円から → 70円']);
    expect(sums!.values[0]).not.toContain('<wbr');
    expect(texts!.name).toBe('chg-mm is-text');
    expect(texts!.values.map(textOf)).toEqual(['18歳まで', say]);
    expect(textOf(/<ja-b>([\s\S]*?)<\/ja-b>/.exec(texts!.values[1]!)![1]!)).toBe('（その可能性がある人も）や');
  });

  it('「だれに関係」は、行に出ている文と同じなら、くり返さない。くわしければ、出す', () => {
    expect(at('curated:vat')).not.toContain('だれに関係');
    expect(textOf(at('curated:vat~2'))).toContain('だれに関係給与の収入が、年480万円までの人です。');
  });

  it('法律にならなかった案は、「何が変わる」と言わない（案の中身）。どうなったかを、行と段階の線で', () => {
    const page = html(model, storeOf(model, 'updates/curated:teate'));
    const body = opened(page, 'curated:teate');
    expect(textOf(body)).toContain('案の中身所得の制限をなくす案です。');
    expect(body).not.toContain('何が変わる');
    expect(textOf(body)).toContain('話し合いが終わらず');
    // 法案の記録が届いていないときも、動きの段階のことばで分かる
    const bare = buildModel(appData({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: UPDATES }, matters: { generatedAt: '', items: [] } }));
    expect(textOf(at('curated:teate', bare))).toContain('案の中身');
  });

  it('できることのボタンの名前には、行の名前が付く（読み上げで、どの行のものか分かる）', () => {
    const text = textOf(at('curated:vat~2'));
    expect(text).toContain('ウォッチする：働く人への支援金');
    expect(text).toContain('AIに聞く：働く人への支援金');
  });

  it('同じ名前の、法律にならなかった案が2つあるとき：行の名前に、国会に出た日。開いた中のボタンの名前にも', () => {
    const two = buildModel(appData({
      updates: { generatedAt: '2026-12-16T19:30:00Z', items: [...UPDATES, hand('teate2', '2026-12-23', [change({ name: '子どもの手当', to: '所得の制限をなくす' })], { stage: { steps: MEMBER, index: 0, label: '未了' }, importance: 45, qa: { what: '所得の制限をなくす案です。', who: '子どもを育てる人です。', when: '法律になりませんでした。' } })] },
      matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: [...MATTERS, bill('san-222-10', 0, '2026-12-04 0 提出', { updateIds: ['curated:teate2'], stop: '未了' })] }
    }));
    for (const [key, day] of [['curated:teate', '11月18日'], ['curated:teate2', '12月4日']] as const) {
      const text = textOf(at(key, two));
      for (const x of ['ウォッチする', 'AIに聞く']) expect(text, key).toContain(`${x}：子どもの手当（${day}に出た案）`);
    }
  });

  it('変わることの書かれていないもの（おもな発表）は、動きの一覧の行を開いた中と同じ中身', () => {
    const text = textOf(at('curated:denki'));
    for (const x of ['何が変わる', '出します。', 'だれに関係', 'いつから', '予備費を閣議決定', '公式ページ', '財務省']) expect(text, x).toContain(x);
  });

  /** 押せるものの、読み上げの名前 */
  const namesOf = (h: string): string[] => [...h.matchAll(/<(?:a|button) ([^>]*)>([\s\S]*?)<\/(?:a|button)>/g)].map(m => /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? textOf(m[2]!));

  it('AIが書いた題の短い行：題のあとに札（札の説明へのリンク）。題を引くボタンの名前にも、印', () => {
    const T = 'AIが書いた題の法律';
    const law = update({ id: 'x:law', type: 'law', title: T, originalTitle: '発表元の題', enriched: 'ai', date: '2026-12-14', qa: { what: 'AIが書いた中身', who: '', when: '' }, stage: { steps: KAKU, index: 3, label: '成立' } });
    const of = bill('kaku-222-3', 3, '2026-10-09 2 提出|2026-12-14 3 参議院で可決し、成立', { updateIds: ['x:law'] });
    const m = buildModel(appData({ updates: { generatedAt: '2026-12-16T19:30:00Z', items: [...UPDATES, law] }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: [...MATTERS, of] } }));
    const page = html(m, storeOf(m, 'updates/x:law'));
    const row = page.slice(page.indexOf('id="up-x:law"'));
    expect(row.slice(0, row.indexOf('</p>'))).toMatch(/<a class="up-ai up-ai-l" href="#about\/about-rules"/);
    const names = namesOf(page).filter(n => n.includes(T));
    for (const x of ['とじる', 'ウォッチする', 'AIに聞く']) expect(names, x).toContain(`${x}：［AI要約］${T}`);
    expect(names.filter(n => !n.includes(`［AI要約］${T}`))).toEqual([]);
    expect(textOf(opened(page, 'x:law'))).toContain('「AI要約」の札：AIが、発表のページと資料から作った文です。');
  });

  it('題のリンクの並び：AIが書いた題のリンクの名前に、印。札の説明は、並びの前に1回だけ', () => {
    const rows = (ai: boolean) => [
      { id: 'a:1', name: '会議を開きました', ai: false, url: 'https://www.mof.go.jp/1', sub: '財務省' },
      { id: 'a:2', name: '1つめの題', ai, url: 'https://www.mof.go.jp/2', sub: '財務省' },
      { id: 'a:3', name: '2つめの題', ai, url: null, sub: '' }
    ];
    const draw = (ai: boolean): string => renderToStaticMarkup(createElement(PlainLinks, { rows: rows(ai) }));
    expect(namesOf(draw(true))).toEqual(['札の説明', '会議を開きました（新しいタブで開きます）', '1つめの題 AI要約（新しいタブで開きます）', '2つめの題 AI要約']);
    expect(namesOf(draw(false))).toEqual(['会議を開きました（新しいタブで開きます）', '1つめの題（新しいタブで開きます）', '2つめの題']);
    expect(draw(true).match(/class="ai-help"/g)).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(PlainLinks, { rows: [] }))).toBe('');
  });

  it('たたんだ中の行を指すアドレスで来たら、たたんだものも開いて、その行を見せる', () => {
    const page = html(MANY, storeOf(MANY, 'updates/curated:x13'));
    expect(page).toMatch(/aria-expanded="true" aria-controls="chg-rest-done"/);
    expect(page).toMatch(/aria-expanded="false" aria-controls="chg-rest-begun"/);
    expect(textOf(opened(page, 'curated:x13'))).toContain('法律の名前：kaku-222-43の正式な名前');
  });
});

describe('記録が少ないとき', () => {
  it('中身の書かれた動きが無ければ、帯は、できた法律の数か、載せている動きの数。無い節は、節ごと出さない', () => {
    const laws = buildModel(appData({ updates: { generatedAt: '2026-12-31T00:00:00Z', items: [] }, matters: { generatedAt: '2026-12-31T03:30:00Z', sessions: SESSIONS, items: MATTERS } }));
    expect(textOf(/<p class="k-ans[\s\S]*?<\/p>/.exec(html(laws))![0])).toBe('載せている法律は、2本です。');
    const none = buildModel(appData({ updates: { generatedAt: '2026-12-31T00:00:00Z', items: [UPDATES.at(-1)!] }, matters: { generatedAt: '', items: [] } }));
    const page = html(none);
    expect(textOf(/<p class="k-ans[\s\S]*?<\/p>/.exec(page)![0])).toBe('載せている動きは、1件です。');
    expect(heads(page, 'h2')).toEqual(['h2 そのほかの発表']);
  });
});

describe('実際の記録で', () => {
  const now = real.now.toISOString();
  it('どの行も、開いて描ける。見出しの段は飛ばない。同じ名前のボタンが、ちがう行を指さない', () => {
    const page = changesPage(real.model, real.today);
    const acts = new Map<string, string>();
    const keys = [...page.laws.rows, ...page.drafts.rows, ...page.undecided.rows, ...page.laws.groups.flatMap(g => g.lines), ...page.undecided.lines, ...page.undecided.stopped, ...page.main].map(x => x.key);
    for (const key of keys) {
      const h = html(real.model, storeOf(real.model, `updates/${key}`, now));
      const levels = heads(h).map(x => Number(x[1]));
      expect(levels.filter(n => n === 1), key).toHaveLength(1);
      levels.forEach((n, i) => i && expect(n - levels[i - 1]!, `${key} ${i}`).toBeLessThanOrEqual(1));
      expect(h, key).toMatch(new RegExp(`aria-expanded="true" aria-controls="upb-${key.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&')}"`));
      const toggles = [...h.matchAll(/<button class="chg-t"[^>]*aria-controls="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map(m => [textOf(m[2]!), m[1]!] as const);
      expect(new Set(toggles.map(t => t[0].replace(/^(とじる|くわしく)/, ''))).size, key).toBe(toggles.length);
      // できることのボタン（開いた中の、いちばん下）
      const body = opened(h, key);
      for (const [, b] of between(body, 'up-acts', '</div>').matchAll(/<button [^>]*>([\s\S]*?)<\/button>/g)) {
        const name = textOf(b!);
        expect(acts.get(name) ?? key, name).toBe(key);
        acts.set(name, key);
      }
    }
    expect(acts.size).toBeGreaterThan(keys.length / 2);
  });
});

describe('動きの一覧の、変わることの出し方', () => {
  const list = (hash: string, m: Model = model): string =>
    renderToStaticMarkup(createElement(AppContext.Provider, { value: { store: storeOf(m, hash), model: m, chat: {} as ChatController } }, createElement(ListPage)));
  const row = (h: string, id: string): string => /^[\s\S]*?<\/article>/.exec(h.slice(h.indexOf(`<article class="up" id="up-${id}"`)))![0];

  it('変わることが2つ以上ある動きを開くと、1つずつ、いくらから、いくらに・いつから。名前は「政策の動き」のページの、その行へのリンク', () => {
    const h = row(list('updates/open=curated:vat'), 'curated:vat');
    const part = between(h, '<ul class="up-chg">', '</ul>');
    expect([...part.matchAll(/<a class="lnk" href="([^"]+)">([\s\S]*?)<\/a><span>([\s\S]*?)<\/span>/g)].map(m => [m[1], textOf(m[2]!), textOf(m[3]!)])).toEqual([
      ['#updates/curated%3Avat', '飲食料品の消費税', '8%から1%に（2027年4月1日（木）から2029年3月31日（土）まで）'],
      ['#updates/curated%3Avat~2', '働く人への支援金', '最大2.7万円（2027年度から）']
    ]);
    expect(textOf(h)).toContain('変わること');
  });

  it('変わることが1つだけの動きは、3つの答えがもう言っているので、ページへのリンクだけ。変わることの無い動きには、何も足さない', () => {
    const one = row(list('updates/open=curated:teate'), 'curated:teate');
    expect(one).not.toContain('up-chg');
    expect(one).toContain('<a class="lnk" href="#updates/curated%3Ateate">「政策の動き」のページで、くわしく見る</a>');
    expect(row(list('updates/open=curated:denki'), 'curated:denki')).not.toContain('くわしく見る');
  });

  it('絞り込みのことばが、開いた中にだけあるとき、どれに当たったかを、題の下に言う。成立しなかった案は「案の中身」', () => {
    const h = list('updates/q=支援金');
    expect([...h.matchAll(/<article class="up" id="up-([^"]+)"/g)].map(m => m[1])).toEqual(['curated:vat']);
    expect(textOf(between(h, '<p class="up-in">', '</p>'))).toBe('変わること：「働く人への支援金」');
    expect(textOf(between(list('updates/q=子どもの手当'), '<p class="up-in">', '</p>'))).toBe('案の中身：「子どもの手当」');
    // 題や発表元に当たったときは、言わない
    expect(list('updates/q=財務省')).not.toContain('up-in');
  });

  it('絞り込みのことばが、開くと出る正式な名前にだけあるときは、その名前を、題の下に。どちらにもあれば、どちらも', () => {
    const NAME = '公職選挙法の一部を改正する法律案';
    const items = [
      hand('nenrei', '2026-12-10', [change({ name: '選挙運動をしてよい年齢', to: '15歳から' })], { title: '選挙運動をしてよい年齢を下げる法律案', originalTitle: NAME }),
      hand('nissu', '2026-12-09', [change({ name: '投票日までの日数', to: '26日以後にする' })], { title: '投票日までの日数を決める法律案', originalTitle: NAME })
    ];
    const m = buildModel(appData({ updates: { generatedAt: '2026-12-31T01:00:00Z', items: [...items, ...UPDATES] } }));
    const lines = (q: string): string[] => [...list(`updates/q=${q}`, m).matchAll(/<p class="up-in">([\s\S]*?)<\/p>/g)].map(x => textOf(x[1]!));
    expect(lines('公職選挙法')).toEqual([`正式な名前：${NAME}`, `正式な名前：${NAME}`]);
    expect(lines('15歳 公職選挙法')).toEqual(['変わること：「選挙運動をしてよい年齢」', `正式な名前：${NAME}`]);
    expect(lines('投票日 法律案')).toEqual([]);
  });
});
