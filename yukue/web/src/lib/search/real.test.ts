import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cleanCatalog, cleanRsIndex, cleanRsPayees } from '../../data/lazy.ts';
import files from '../../data/files.json';
import lazyFiles from '../../data/lazy-files.json';
import { cleanJGrants, cleanMatters, cleanPrograms, cleanUpdates, isBudget, type AppData } from '../../data/load.ts';
import { buildModel, type Model } from '../../data/model.ts';
import { routeHref, textArg } from '../../state/route.ts';
import { updatesPageOf } from '../../state/updatesPage.ts';
import { rowKey } from '../changes.ts';
import { filterJGrants } from '../jgrants.ts';
import { corpRows, filterCorps, filterProjects, ministryNames, projectRows } from '../projects.ts';
import { namesTown } from '../place.ts';
import { foldText } from '../text.ts';
import { SHORT_NAMES } from '../../../../shared/offices.ts';
import type { JGrant } from '../../types.ts';
import { makeModel, matter, update } from '../../test/fixtures.ts';
import { canonicalKey, jgrantIdOfUrl, programKey } from '../watch.ts';
import { datasetsCorpus, modelCorpora, payeesCorpus, projectsCorpus } from './corpora.ts';
import { clipQuery, FIRST_LIMIT, orderKinds, parseQuery, QUERY_MAX, QUOTE_MAX, quoteText, scoreDoc, searchAll, searchCorpus, type Corpora } from './engine.ts';
import { candidateWords, exampleWords } from './examples.ts';
import { SEARCH_KINDS, type Corpus, type Doc, type SearchKind } from './types.ts';
import { fewerWords } from './fewer.ts';
import { ALL_READY, announce, bandSay, rowsMaxYen, shortSay, tallies, totalOf } from './view.ts';

/**
 * 実際のデータ（yukue/data）で「さがす」を確かめる：大きなファイルを1回だけそろえること、
 * すべての種類を1回さがす仕事の量、いくつかの本物のことばでの並び。
 * データが集め直されると件数は変わるので、件数そのものではなく、決まり（並び・形・仕事の量）を見る。
 * 速さは、時計ではなく仕事の量（項目を何回見たか、行を何件作ったか、作り直したか）で確かめる。
 * 時計で測ると、ほかの仕事で混んだ機械（CI など）では、中身が同じでも落ちることがあるため。
 */
const dataFile = (p: string): string => fileURLToPath(new URL(`../../../../data/${p}`, import.meta.url));
const read = (p: string): unknown => JSON.parse(readFileSync(dataFile(p), 'utf8'));
const lazyPath = (name: string): string => {
  const p = lazyFiles.files.find(f => f.endsWith(name));
  if (!p) throw new Error(`lazy-files.json に ${name} がありません`);
  return p;
};

const budget = read(files.budget);
if (!isBudget(budget)) throw new Error('予算のファイルが読めません');
const data: AppData = {
  budget,
  updates: cleanUpdates(read(files.updates)) ?? { generatedAt: '', items: [] },
  programs: cleanPrograms(read(files.programs)) ?? [],
  briefing: null,
  calendar: [],
  jgrants: cleanJGrants(read(files.jgrants)) ?? { generatedAt: '', items: [] },
  run: null,
  matters: cleanMatters(read(files.matters)) ?? { generatedAt: '', items: [] },
  missing: [],
  waiting: []
};
const model = buildModel(data);
const TODAY = '2026-12-02';

const index = cleanRsIndex(read(lazyPath('rs/index.json')))!;
const payees = cleanRsPayees(read(lazyPath('rs/payees.json')))!;
const catalog = cleanCatalog(read(lazyPath('catalog/datasets.json')))!;

const corpora: Corpora = { ...modelCorpora(model, TODAY), projects: projectsCorpus(index), payees: payeesCorpus(payees), datasets: datasetsCorpus(catalog) };

/** ある日の、ある種類の項目の、さがすもとの字（項目のIDごと） */
const rawOn = (day: string, kind: 'updates' | 'matters' | 'budget'): Map<string, string> => {
  const c = modelCorpora(model, day)[kind]!;
  return new Map(c.docs.map((_, i) => [c.hit(i).id, c.raw(i).join('\n')]));
};

const kindsOf = (q: string): SearchKind[] => orderKinds(Object.values(searchAll(corpora, q).kinds));

/** 1つの種類で数えた仕事：項目を見た回数、結果の行を作った回数、抜き出しのもとの欄を読んだ回数 */
interface Work {
  docs: number;
  hits: number;
  raws: number;
}

/** 仕事を数えながらさがせる Corpus（中身は同じ。項目の読み出しと、行・欄を作る呼び出しを数える） */
function counted(c: Corpus, w: Work): Corpus {
  const docs = new Proxy(c.docs as Doc[], {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) w.docs++;
      return Reflect.get(target, key, receiver);
    }
  });
  return { ...c, docs, hit: i => (w.hits++, c.hit(i)), raw: i => (w.raws++, c.raw(i)) };
}

/** すべての種類を、仕事を数えながらさがせる形にする */
function countedAll(cs: Corpora): { corpora: Corpora; work: Record<SearchKind, Work> } {
  const work = Object.fromEntries(SEARCH_KINDS.map(k => [k, { docs: 0, hits: 0, raws: 0 }])) as Record<SearchKind, Work>;
  const out: Corpora = {};
  for (const k of SEARCH_KINDS) if (cs[k]) out[k] = counted(cs[k]!, work[k]);
  return { corpora: out, work };
}

describe('実際のデータ：そろえるのは1回だけ', () => {
  it('7種類すべてがそろい、件数は元のデータと同じ（事業は形のおかしい項目を除く）', () => {
    expect(Object.keys(corpora).sort()).toEqual([...SEARCH_KINDS].sort());
    expect(corpora.projects!.docs.length).toBe(index.projects.filter(p => p.id && p.n).length);
    expect(corpora.payees!.docs.length).toBe(payees.items.length);
    expect(corpora.datasets!.docs.length).toBe(catalog.items.length);
    expect(corpora.matters!.docs.length).toBe(model.matters.length);
    // 変わることが2つ以上ある動きは、2つめから、それぞれ1行
    expect(corpora.updates!.docs.length).toBe(model.updates.reduce((n, u) => n + Math.max(1, u.changes?.length ?? 0), 0));
    // 何千件もある：遅さを確かめる意味がある大きさ
    expect(corpora.projects!.docs.length + corpora.payees!.docs.length + corpora.datasets!.docs.length).toBeGreaterThan(20000);
  });

  it('同じファイルなら、2回目は作り直さない（そろえた文字を覚えておく）', () => {
    expect(projectsCorpus(index)).toBe(corpora.projects);
    expect(payeesCorpus(payees)).toBe(corpora.payees);
    expect(datasetsCorpus(catalog)).toBe(corpora.datasets);
    // 作るときは、ファイルの項目の並び（items）を読む。読んだ回数を数える
    let reads = 0;
    const file = { ...payees };
    Object.defineProperty(file, 'items', {
      get: () => {
        reads++;
        return payees.items;
      }
    });
    // はじめて見るファイル：1回だけ作る（読み込んだときに1回だけ）
    const made = payeesCorpus(file);
    expect(reads).toBe(1);
    expect(made.docs.length).toBe(payees.items.length);
    // 同じファイルで50回呼んでも、もう読まない（作り直さず、同じものを返す）
    for (let i = 0; i < 50; i++) expect(payeesCorpus(file)).toBe(made);
    expect(reads).toBe(1);
  });
});

describe('実際のデータ：仕事の量', () => {
  it('すべての種類を1回さがすのに、どの項目も1回だけ見て、行は出す件数だけ作る（打つたびにさがしても、入力を止めない）', () => {
    const words = ['医療', '国債', '防衛', 'デジタル', '子育て', 'ＧＸ', '7010005013337', '厚生労働省', 'エネルギー 補助金', '株式会社', 'の', '税', '介護', '保育', 'あいうえおかきくけこ'];
    for (const w of words) {
      const { corpora: cs, work } = countedAll(corpora);
      const r = searchAll(cs, w);
      for (const k of SEARCH_KINDS) {
        const c = corpora[k]!;
        // 項目は前から1回ずつ見て点数をつけ、出す行の項目だけをもう1回見る（並べかえたり、見直したりしない）
        expect(work[k].docs, `${w} ${k}`).toBe(c.docs.length + r.kinds[k]!.hits.length);
        // 結果の行と抜き出しは、出す件数（はじめは5件）だけ作る。当たった件数がいくら多くても同じ
        expect(work[k].hits, `${w} ${k}`).toBe(r.kinds[k]!.hits.length);
        expect(work[k].hits, `${w} ${k}`).toBeLessThanOrEqual(FIRST_LIMIT);
        expect(work[k].raws, `${w} ${k}`).toBeLessThanOrEqual(r.kinds[k]!.hits.length);
      }
    }
  });

  it('「もっと見る」で件数をふやしても、重くならない（上位だけを手元に置き、行は出す分だけ作る）', () => {
    const { corpora: cs, work } = countedAll(corpora);
    const r = searchAll(cs, 'の', { limits: { datasets: 95, projects: 95, payees: 95 } });
    expect(r.kinds.datasets!.hits).toHaveLength(95);
    for (const k of ['datasets', 'projects', 'payees'] as const) {
      // 何千件も当たるが、行を作るのは出す95件だけ。項目を見るのは1回ずつ（と、出す行の項目をもう1回）
      expect(r.kinds[k]!.total, k).toBeGreaterThan(95);
      expect(work[k].hits, k).toBe(r.kinds[k]!.hits.length);
      expect(work[k].hits, k).toBeLessThanOrEqual(95);
      expect(work[k].docs, k).toBe(corpora[k]!.docs.length + r.kinds[k]!.hits.length);
    }
  });
});

describe('実際のデータ：長すぎることば', () => {
  const longest = Math.max(...SEARCH_KINDS.flatMap(k => corpora[k]!.docs.map(d => [...(d.f[0] ?? '')].length)));

  it('上限は、いちばん長い題の倍よりも長い（ふつうに打つ・貼ることばは切らない）', () => {
    expect(longest).toBeGreaterThan(0);
    expect(QUERY_MAX).toBeGreaterThan(longest * 2);
  });

  it('いちばん長い題をそのまま貼っても切らずに、その項目に当たる', () => {
    const kind = SEARCH_KINDS.find(k => corpora[k]!.docs.some(d => [...(d.f[0] ?? '')].length === longest))!;
    const i = corpora[kind]!.docs.findIndex(d => [...(d.f[0] ?? '')].length === longest);
    const title = corpora[kind]!.hit(i).title;
    const q = parseQuery(title);
    expect(q.clipped).toBe(false);
    expect(searchCorpus(corpora[kind]!, q, 50).hits.map(h => h.id)).toContain(corpora[kind]!.hit(i).id);
  });

  it('何万字のことばも、はじめの上限の文字数でさがす。仕事の量は、ふつうのことばと同じ', () => {
    for (const text of ['あ'.repeat(100_000), 'の'.repeat(20_000), '事業'.repeat(10_000), '医療 '.repeat(30_000), '𠮷'.repeat(QUERY_MAX + 1)]) {
      const q = parseQuery(text);
      expect(q.clipped, text.slice(0, 4)).toBe(true);
      expect([...q.text].length, text.slice(0, 4)).toBeLessThanOrEqual(QUERY_MAX);
      expect(text.startsWith(q.text), text.slice(0, 4)).toBe(true);
      const { corpora: cs, work } = countedAll(corpora);
      const r = searchAll(cs, text);
      expect(r.query.clipped).toBe(true);
      expect(r.query.text).toBe(q.text);
      for (const k of SEARCH_KINDS) {
        expect(work[k].docs, k).toBe(corpora[k]!.docs.length + r.kinds[k]!.hits.length);
        expect(work[k].hits, k).toBeLessThanOrEqual(FIRST_LIMIT);
      }
    }
    // 同じことばを並べただけなら、切っても同じものに当たる（「医療 医療 …」は「医療」と同じ）
    expect(searchAll(corpora, '医療 '.repeat(30_000)).kinds.budget!.total).toBe(searchAll(corpora, '医療').kinds.budget!.total);
  });

  it('切るのは文字の数で数えて上限を超えたときだけ。文字の途中（サロゲートペア）では切らない', () => {
    expect(clipQuery('  医療  ')).toEqual({ text: '医療', clipped: false });
    expect(clipQuery('あ'.repeat(QUERY_MAX))).toEqual({ text: 'あ'.repeat(QUERY_MAX), clipped: false });
    expect(clipQuery('あ'.repeat(QUERY_MAX + 1))).toEqual({ text: 'あ'.repeat(QUERY_MAX), clipped: true });
    // 2つの UTF-16 で1文字の字は、上限の数まで切らない（長さ（UTF-16 の数）は上限の倍）
    expect(clipQuery('𠮷'.repeat(QUERY_MAX))).toEqual({ text: '𠮷'.repeat(QUERY_MAX), clipped: false });
    expect(clipQuery('𠮷'.repeat(QUERY_MAX + 1))).toEqual({ text: '𠮷'.repeat(QUERY_MAX), clipped: true });
    // 切った所が空白なら、その空白は残さない
    expect(clipQuery('あ'.repeat(QUERY_MAX - 1) + ' い')).toEqual({ text: 'あ'.repeat(QUERY_MAX - 1), clipped: true });
    expect(clipQuery('ab', 1)).toEqual({ text: 'a', clipped: true });
  });

  it('見出しと読み上げに引くことばは、はじめの QUOTE_MAX 文字と「…」まで（さがしたことばの全部は、箱にだけ残す）', () => {
    expect(quoteText('医療')).toBe('医療');
    expect(quoteText('あ'.repeat(QUOTE_MAX))).toBe('あ'.repeat(QUOTE_MAX));
    expect(quoteText('あ'.repeat(QUOTE_MAX + 1))).toBe('あ'.repeat(QUOTE_MAX) + '…');
    expect(quoteText('𠮷'.repeat(QUOTE_MAX + 1))).toBe('𠮷'.repeat(QUOTE_MAX) + '…');
    // 切った所が空白なら、空白を残さずに「…」
    expect(quoteText('あ'.repeat(QUOTE_MAX - 1) + ' いう')).toBe('あ'.repeat(QUOTE_MAX - 1) + '…');
    // 事業の名前のほとんど（9割より多く）は、切らずにそのまま引く
    const names = corpora.projects!.docs.map(d => d.f[0] ?? '');
    expect(names.filter(n => quoteText(n) === n.trim()).length / names.length).toBeGreaterThan(0.9);
    // 10万字のことば：さがすのは QUERY_MAX 文字、見出しと読み上げに引くのは QUOTE_MAX 文字と「…」
    const r = searchAll(corpora, 'あ'.repeat(100_000));
    expect(r.query.text).toBe('あ'.repeat(QUERY_MAX));
    const quoted = { ...r.query, text: quoteText(r.query.text) };
    const short = 'あ'.repeat(QUOTE_MAX) + '…';
    expect(announce(quoted, tallies(r, ALL_READY))).toBe(`${short}：見つかりませんでした。`);
    expect(bandSay(r.query.text, tallies(r, ALL_READY))).toEqual({ lead: '合うものは、ありませんでした。', sup: [`「${short}」でさがしました。`] });
  });
});

describe('実際のデータ：並び', () => {
  it('「国債」：名前（別名）が「国債」の予算の項目が、いちばん上のまとまり', () => {
    const r = searchAll(corpora, '国債');
    expect(kindsOf('国債')[0]).toBe('budget');
    expect(r.kinds.budget!.hits[0]).toMatchObject({ id: 'bond', exact: true, href: '#flow/bond' });
    expect(r.kinds.updates!.total).toBeGreaterThan(0);
  });

  it('「医療」：名前が「医療」の予算の内訳が先、ほかの種類は決まった順', () => {
    const order = kindsOf('医療');
    expect(order[0]).toBe('budget');
    const rest = order.slice(1);
    const rank = (k: SearchKind): number => SEARCH_KINDS.indexOf(k);
    const r = searchAll(corpora, '医療');
    // 強さが同じものどうしは、決まった順
    for (let i = 1; i < rest.length; i++) {
      const a = r.kinds[rest[i - 1]!]!;
      const b = r.kinds[rest[i]!]!;
      if (a.strength === b.strength) expect(rank(a.kind)).toBeLessThan(rank(b.kind));
      else expect(a.strength).toBeGreaterThan(b.strength);
    }
  });

  it('法人番号は、区切りや全角で打っても、その支出先だけに当たる', () => {
    for (const q of ['7010005013337', '７０１０－００５０－１３３３７', '7010 0050 13337']) {
      const r = searchAll(corpora, q);
      expect(r.kinds.payees!.hits.map(h => h.id), q).toEqual(['7010005013337']);
      expect(r.kinds.payees!.hits[0]).toMatchObject({ exact: true, href: '#payee/7010005013337' });
      expect(kindsOf(q)[0]).toBe('payees');
    }
  });

  it('6桁の事業IDは、その事業に当たる', () => {
    const p = index.projects.find(x => x.id && x.n)!;
    const r = searchCorpus(corpora.projects!, parseQuery(p.id), 5);
    expect(r.hits[0]).toMatchObject({ id: p.id, exact: true, href: `#project/${p.id}` });
  });

  it('同じ点数の事業は、当初予算の大きい順（当初予算の無い事業は0として、いちばん下）', () => {
    const r = searchCorpus(corpora.projects!, parseQuery('防衛'), 30);
    for (let i = 1; i < r.hits.length; i++) {
      const a = r.hits[i - 1]!;
      const b = r.hits[i]!;
      if (a.score === b.score) expect(a.yen ?? 0).toBeGreaterThanOrEqual(b.yen ?? 0);
      else expect(a.score).toBeGreaterThan(b.score);
    }
    // 棒のもとは、出している行の中のいちばん大きい金額
    expect(rowsMaxYen(r.hits)).toBe(Math.max(...r.hits.map(h => h.yen ?? 0)));
  });

  it('当初予算が0の事業・支出額が0の支出先は、「0円」ではなく金額なしの言い方で返す', () => {
    // どちらも、データに無ければ、実際の事業・支出先を1つ写して金額を0にしたものを足して確かめる（id のはじめに「syn」）
    let projectsC = corpora.projects!;
    let zero = index.projects.find(p => p.id && p.n && p.b <= 0);
    if (!zero) {
      const src = index.projects.find(p => p.id && p.n)!;
      zero = { ...src, id: `syn${src.id}`, b: 0 };
      projectsC = projectsCorpus({ ...index, projects: [...index.projects, zero] });
    }
    {
      const h = searchCorpus(projectsC, parseQuery(zero.id), 1).hits[0]!;
      expect(h).toMatchObject({ id: zero.id, noYen: '当初予算なし' });
      expect(h.yen).toBeUndefined();
    }
    let payeesC = corpora.payees!;
    let none = payees.items.find(c => c.a <= 0);
    if (!none) {
      const src = payees.items[0]!;
      none = { ...src, id: `syn${src.id}`, a: 0 };
      payeesC = payeesCorpus({ ...payees, items: [...payees.items, none] });
    }
    {
      const h = searchCorpus(payeesC, parseQuery(none.id), 1).hits[0]!;
      expect(h).toMatchObject({ id: none.id, noYen: '金額の記載なし' });
    }
  });

  it('府省の名前（「国土交通省」「総務省」）：その府省の動き・事業・データが先。名前が同じ支出先1件は、事業より下', () => {
    for (const name of ['国土交通省', '総務省']) {
      const r = searchAll(corpora, name, { limits: { projects: 30 } });
      const order = kindsOf(name);
      expect(order.indexOf('projects'), name).toBeLessThan(order.indexOf('payees'));
      expect(r.kinds.projects!.strength, name).toBe(2);
      // 事業は、その府省のものが当初予算の大きい順（題が府省の名前で始まる小さな事業が先に来ない）
      const ministryId = index.ministries.find(m => m.name === name)!.id;
      const own = index.projects.filter(p => p.id && p.n && p.m === ministryId);
      const biggest = Math.max(...own.map(p => p.b));
      const hits = r.kinds.projects!.hits;
      expect(hits[0]!.yen, name).toBe(biggest);
      for (let i = 1; i < hits.length; i++) expect(hits[i - 1]!.yen ?? 0).toBeGreaterThanOrEqual(hits[i]!.yen ?? 0);
      expect(hits.every(h => h.context.startsWith(name)), name).toBe(true);
    }
  });

  it('府省の略した名前（「国交省」）でも、正式な名前と同じものが、同じ順で当たる。一覧（事業・支出先）も同じ', () => {
    for (const [short, name] of Object.entries(SHORT_NAMES)) {
      const [a, b] = [searchAll(corpora, short, { noise: true }), searchAll(corpora, name, { noise: true })];
      for (const kind of SEARCH_KINDS) {
        const [x, y] = [a.kinds[kind]!, b.kinds[kind]!];
        // 略した名前のままで書いてあるもの（支出先の「ＮＨＫ…」など）の分だけ、多いことがある
        expect(x.total, `${short}：${kind}`).toBeGreaterThanOrEqual(y.total);
        expect(x.strength, `${short}：${kind}`).toBeGreaterThanOrEqual(y.strength);
        if (x.total === y.total) expect(x.hits.map(h => h.id), `${short}：${kind}`).toEqual(y.hits.map(h => h.id));
      }
    }
    expect(kindsOf('国交省')).toEqual(kindsOf('国土交通省'));
    const rows = projectRows(index.projects, ministryNames(index));
    expect(filterProjects(rows, { q: parseQuery('厚労省'), m: '', c: '' }).length).toBe(filterProjects(rows, { q: parseQuery('厚生労働省'), m: '', c: '' }).length);
    expect(filterCorps(corpRows(payees.items), parseQuery('JICA')).map(r => r.c.n)).toEqual(['独立行政法人国際協力機構']);
  });
  it('同じことばの、ほかの書き方（「子供」「こども」「子ども」、「手当て」、呼び名の中の「の」）でも、同じものが当たる。一覧（事業・支出先）も同じ', () => {
    const found = (q: string) => {
      const r = searchAll(corpora, q, { noise: true, limits: Object.fromEntries(SEARCH_KINDS.map(k => [k, 400])) });
      return SEARCH_KINDS.map(k => [k, r.kinds[k]!.total, r.kinds[k]!.hits.map(h => h.id).sort()]);
    };
    for (const same of [['子ども', 'こども', '子供'], ['子ども手当', '子供手当', 'こどもの手当', '子どもの手当て'], ['児童手当', '児童手当て'], ['高校無償化', '高校の無償化'], ['大学無償化', '大学の無償化'], ['IT導入補助金', 'IT導入の補助金'], ['ひとり親手当', 'ひとり親の手当']]) {
      const [first, ...rest] = same;
      const want = found(first!);
      expect(want.some(([k, n]) => k === 'programs' && Number(n) > 0), first).toBe(true);
      for (const q of rest) expect(found(q), q).toEqual(want);
    }
    const rows = projectRows(index.projects, ministryNames(index));
    const n = (q: string) => filterProjects(rows, { q: parseQuery(q), m: '', c: '' }).length;
    expect(n('子供')).toBe(n('こども'));
    expect(n('子供')).toBeGreaterThan(0);
  });
  it('略した名前の表：団体の正式な名前は、事業か支出先のデータにあるとおり。正式な名前に入っている呼び方は、そのままで当たるので入れない', () => {
    const names = [corpora.projects, corpora.payees].flatMap(c => c!.docs.map(d => d.all)).join('\n');
    for (const [short, name] of Object.entries(SHORT_NAMES)) {
      // 府省の名前は、動きにだけ出てくることがある（集め直すと、無い日もある）ので、データにあるかは見ない
      if (!/(?:省|庁|委員会)$/.test(name)) expect(names.includes(foldText(name)), `「${name}」が、データに無い`).toBe(true);
      expect(foldText(name).includes(foldText(short)), `「${short}」は「${name}」に入っている`).toBe(false);
    }
  });
  it('府省の名前が支出先にもある・ないで、並びが変わらない（厚生労働省・防衛省も、事業が支出先・データより先）', () => {
    for (const name of ['厚生労働省', '防衛省', 'デジタル庁', 'こども家庭庁']) {
      const order = kindsOf(name);
      expect(order.indexOf('projects'), name).toBeLessThan(order.indexOf('datasets') < 0 ? 99 : order.indexOf('datasets'));
      if (order.includes('payees')) expect(order.indexOf('projects'), name).toBeLessThan(order.indexOf('payees'));
    }
  });

  it('長音：「コンピューター」と「コンピュータ」は同じだけ当たる', () => {
    const a = searchAll(corpora, 'コンピューター');
    const b = searchAll(corpora, 'コンピュータ');
    for (const k of SEARCH_KINDS) expect(a.kinds[k]?.total, k).toBe(b.kinds[k]?.total);
    expect(SEARCH_KINDS.reduce((n, k) => n + (a.kinds[k]?.total ?? 0), 0)).toBeGreaterThan(6);
  });

  it('「さがす」と、そこから開く一覧（事業・支出先）は、同じことばで同じ数だけ当たる', () => {
    const words = ['厚生労働省', '科学技術振興費', '厚生労働省 女性', 'モニター', 'データー', '3 介護', '2 農業', '3', '003649', '2026', '1 総合病院', '7010-0050-13337', '７０１０００５０１３３３７', '7010', 'ＩＴ 人材', 'エコカー'];
    const rows = projectRows(index.projects, ministryNames(index));
    const corps = corpRows(payees.items);
    for (const w of words) {
      const q = parseQuery(w);
      expect(filterProjects(rows, { q, m: '', c: '' }).length, `事業：${w}`).toBe(searchCorpus(corpora.projects!, q, 0).total);
      expect(filterCorps(corps, q).length, `支出先：${w}`).toBe(searchCorpus(corpora.payees!, q, 0).total);
    }
    // 府省の名前で、名前にその府省が入らない事業も出る。番号の一部では、番号に当たらない
    expect(filterProjects(rows, { q: parseQuery('厚生労働省'), m: '', c: '' }).length).toBeGreaterThan(500);
    expect(filterCorps(corps, parseQuery('7010-0050-13337')).map(r => r.c.id)).toEqual(['7010005013337']);
  });

  it('長音：「カー」「ゴー」「ツアー」は打ったとおりにさがす（そのことばを含むものだけが当たる）', () => {
    for (const w of ['カー', 'ゴー', 'ツアー']) {
      const t = foldText(w);
      const r = searchAll(corpora, w);
      for (const k of SEARCH_KINDS) {
        const want = corpora[k]!.docs.filter(d => !d.noise && d.all.includes(t)).length;
        expect(r.kinds[k]?.total, `${w} ${k}`).toBe(want);
      }
    }
  });

  it('長音：「エコカー」は「エコカンパニー」に当たらない', () => {
    const loose = searchCorpus(corpora.payees!, parseQuery('エコカ'), 200).hits.filter(h => h.title.includes('エコカンパニー'));
    const strict = searchCorpus(corpora.payees!, parseQuery('エコカー'), 200).hits.filter(h => h.title.includes('エコカンパニー'));
    expect(strict).toEqual([]);
    // データにその名前があるうちは、長音のない「エコカ」では当たる（上の確かめが空振りでないこと）
    if (corpora.payees!.docs.some(d => d.f[0]?.includes('えこかんぱにー'))) expect(loose.length).toBeGreaterThan(0);
  });

  it('同じ点数のデータセットは、更新日の新しい順', () => {
    const r = searchCorpus(corpora.datasets!, parseQuery('統計'), 30);
    for (let i = 1; i < r.hits.length; i++) {
      const a = r.hits[i - 1]!;
      const b = r.hits[i]!;
      if (a.score === b.score) expect((a.date ?? '') >= (b.date ?? '')).toBe(true);
    }
  });

  it('定例の発表（人事など）は、ことわらなければ出さず、数だけ返す', () => {
    // データの日に定例の発表が無ければ（定型の扱いで、7日で一覧から外れる）、実際の動きを1つ写して定例の発表にしたものを足したデータで確かめる
    // （制度とJグランツの補助金のまとまりの確かめと同じやり方。id は「syn:」、題は「確かめ用：」で始める）
    let updates = corpora.updates!;
    let noisy = model.updates.find(u => u.noise);
    if (!noisy) {
      const src = data.updates.items.find(u => !u.noise);
      if (!src) throw new Error('動きが、データに1つもありません');
      const item = { ...src, id: `syn:noise:${src.id}`, title: `確かめ用：${src.title}`, noise: true };
      const m = buildModel({ ...data, updates: { ...data.updates, items: [...data.updates.items, item] } });
      updates = modelCorpora(m, TODAY).updates!;
      noisy = m.updates.find(u => u.id === item.id);
    }
    expect(noisy).toBeDefined();
    const word = noisy!.title.slice(0, 8);
    const plain = searchCorpus(updates, parseQuery(word), 50);
    const all = searchCorpus(updates, parseQuery(word), 50, { noise: true });
    expect(plain.hits.some(h => h.id === noisy!.id)).toBe(false);
    expect(all.hits.some(h => h.id === noisy!.id)).toBe(true);
    expect(plain.hidden).toBeGreaterThan(0);
    expect(all.total).toBe(plain.total + plain.hidden);
  });
});

describe('実際のデータ：結果の形', () => {
  it.each(Object.values(corpora).map(c => [c!.kind, c!] as [string, Corpus]))('%s：どの行も、題と行き先がある', (_, c) => {
    // 1文字のことばなら、ほとんどの項目に当たる
    for (const w of ['の', '事業', '法']) {
      for (const h of searchCorpus(c, parseQuery(w), 40, { noise: true }).hits) {
        expect(h.title.trim()).not.toBe('');
        expect(h.context).not.toMatch(/undefined|null|NaN/);
        // 外へのリンクは、データセットのページか、案件の公式のページ（動きの無い案件）
        if (h.external) expect(h.href).toMatch(c.kind === 'datasets' ? /^https:\/\/data\.e-gov\.go\.jp\/data\/dataset\// : /^https:\/\//);
        if (h.external) expect(['datasets', 'matters']).toContain(c.kind);
        else expect(h.href).toMatch(/^#(updates|watch|find|flow|project|payee)\/[^/\s]+$/);
        if (h.yen !== undefined) expect(Number.isFinite(h.yen) && h.yen > 0).toBe(true);
        if (h.source) expect(h.source.url).toMatch(/^https:\/\//);
        if (h.date !== undefined) expect(h.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it('ふだんの呼び方・前の名前・「こんなとき」のことばで、その制度がいちばん上に出る', () => {
    const first = (q: string) => searchAll(corpora, q).kinds.programs?.hits[0];
    const want: [string, string][] = [
      ['IT導入補助金', 'デジタル化・AI導入補助金'],
      ['高校無償化', '高等学校等就学支援金'],
      ['大学無償化', '高等教育の修学支援新制度'],
      ['失業保険', '雇用保険の基本手当'],
      ['失業手当', '雇用保険の基本手当'],
      ['母子手当', '児童扶養手当'],
      ['子ども手当', '児童手当'],
      ['高額医療費', '高額療養費制度'],
      ['医療費の上限', '高額療養費制度'],
      ['出産一時金', '出産育児一時金'],
      ['育休手当', '育児休業等給付'],
      ['雇調金', '雇用調整助成金'],
      ['入院', '高額療養費制度'],
      ['離婚', '児童扶養手当'],
      ['リスキリング', '教育訓練給付金']
    ];
    for (const [q, name] of want) expect(first(q)?.title, q).toContain(name);
    // 名前の説明にだけある名前は、説明を抜き出して見せる（似た名前の、ちがう補助金だと分かるように）
    expect(first('ものづくり補助金')?.excerpt).toMatch(/^名前について：.*ものづくり補助金/);
    expect(first('ひとり親')?.excerpt).toMatch(/^対象：ひとり親/);
    // 「子育て」で、「制度をさがす」の子育て世帯の一覧に出る制度が、どれも見つかる（名前に「子育て」が無くても）
    const family = data.programs.filter(p => p.aud.includes('family')).map(p => p.name);
    const found = new Set((searchAll(corpora, '子育て', { limits: { programs: 60 } }).kinds.programs?.hits ?? []).map(h => h.title));
    expect(family.length).toBeGreaterThan(5);
    expect(family.filter(n => !found.has(n))).toEqual([]);
  });
  it('制度と同じとされたJグランツの補助金は、制度の1行にまとまる（補助金の名前でさがしても、制度の行が出る）', () => {
    // まとまった補助金ごとに、その名前でさがすと制度の行が出て、補助金の行は出ないことを確かめ、まとまった数を返す
    const mergedIn = (m: Model, programs: Corpus): number => {
      const open = new Set(filterJGrants(m.data.jgrants.items, { query: '', area: '' }, TODAY).map(g => g.id));
      let merged = 0;
      for (const p of m.programs) {
        const key = canonicalKey(m.watchIndex, programKey(p.id));
        const gid = key.startsWith('jg:') ? key.slice(3) : null;
        const g = gid && open.has(gid) ? m.data.jgrants.items.find(x => x.id === gid) : null;
        if (!g) continue;
        merged++;
        const ids = searchCorpus(programs, parseQuery(g.title), 50).hits.map(h => h.id);
        expect(ids, g.title).toContain(p.id);
        expect(ids, g.title).not.toContain(`jgrants:${g.id}`);
      }
      return merged;
    };
    let merged = mergedIn(model, corpora.programs!);
    if (merged === 0) {
      // 制度が指す公募がどれも締め切られ、収集の一覧（programs/jgrants.json）から外れたとき（12月14・15日に締め切られた
      // GX地域共創補助金・持続化補助金＜創業型＞の公募のように）。まとめる決まりそのものは、データの日によらず見たいので、
      // 公式のページがJグランツの補助金のページである制度を1つえらび、その補助金を受付中の1件として足したデータで確かめる。
      // 題は制度の名前に無いことばにする（補助金の名前でさがして制度の行が出るのは、まとめたときだけ）
      const p = model.programs.find(x => jgrantIdOfUrl(x.link.url));
      if (!p) throw new Error('公式のページがJグランツの補助金のページである制度が、データに1つもありません');
      const id = jgrantIdOfUrl(p.link.url)!;
      const g: JGrant = { id, title: '確かめ用の公募 第1回受付締切', area: '全国', maxAmount: null, start: '2026-11-04', end: '2027-01-29', employees: null, url: `https://www.jgrants-portal.go.jp/subsidy/${id}` };
      expect(model.data.jgrants.items.some(x => x.id === id), id).toBe(false);
      const m = buildModel({ ...data, jgrants: { ...data.jgrants, items: [...data.jgrants.items, g] } });
      merged = mergedIn(m, modelCorpora(m, TODAY).programs!);
    }
    // 少なくとも1つはまとまっている（まとまるものが無いまま通ると、このテストは何も見ていない）
    expect(merged).toBeGreaterThan(0);
    const r = searchCorpus(corpora.programs!, parseQuery('補助金'), 500);
    const hrefs = r.hits.map(h => h.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});

describe('実際のデータ：法律や案の中身（人が書いた、変わること）', () => {
  const all = model.updates.flatMap(u => (u.changes ?? []).map((c, i) => ({ u, c, key: rowKey(u, i) })));

  it('どの「ほかの呼び方」でさがしても、政策の動きの先頭に、その行が出る（同じ中身の案が2つあれば、どちらも）', () => {
    expect(all.length).toBeGreaterThan(40);
    const bad: string[] = [];
    for (const { c, key } of all) {
      for (const w of c.aka ?? []) {
        const same = all.filter(x => x.c.aka?.includes(w)).length;
        const hits = searchCorpus(corpora.updates!, parseQuery(w), same).hits;
        if (!hits.some(h => h.id === key && h.exact)) bad.push(`${w}: ${hits.map(h => h.id).join(' ')}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('その行の行き先は、ページにある行（#updates/動き~番号）か、動きの一覧の、その動き', () => {
    for (const { u, key } of all) {
      const i = corpora.updates!.docs.findIndex((_, k) => corpora.updates!.hit(k).id === key);
      expect(corpora.updates!.hit(i).href, key).toBe(routeHref('updates', textArg(key)));
      const at = updatesPageOf(model, textArg(key), TODAY);
      expect(at.kind === 'changes' ? at.key !== null : at.pointed === u.id, key).toBe(true);
    }
  });
});

describe('実際のデータ：法案と予算の案件の行き先', () => {
  it('どの案件も、ウォッチの画面のその案件（#watch/<ID>）へ行く', () => {
    const r = searchCorpus(corpora.matters!, parseQuery('の'), 100);
    for (const m of model.matters) {
      const h = searchCorpus(corpora.matters!, parseQuery(m.title), 50).hits.find(x => x.id === m.id);
      if (!h) continue;
      expect(h.href, m.id).toBe('#watch/' + encodeURIComponent(m.id));
      expect(h.external, m.id).toBe(false);
    }
    expect(r.total).toBeGreaterThan(0);
  });
});

describe('実際のデータ：日によって変わる文', () => {
  it('消費税の税率は、その日の率で', () => {
    const vat = (day: string): string => rawOn(day, 'budget').get('consumption')!;
    expect(vat(TODAY)).toContain('飲食料品などは8%で、2027年4月1日から2029年3月31日までの2年間は、飲食料品が1%に下がります。');
    expect(vat('2027-04-01')).toContain('飲食料品は、2027年4月1日から2029年3月31日までの2年間、1%です。');
    expect(vat('2027-04-01')).not.toContain('下がります');
  });

  it('議案の「いまは…審議中です」は、記録を読んでから7日を過ぎたら、その日のこととして。議案の記録が、動きより新しければ、議案の日から数える', () => {
    // 集めるしくみが議案の説明に書く文（collector/src/sources/shugiin.ts）。国会が閉じているあいだは、データに無い
    const said = ['参議院議員提出の法案です。12月9日に提出されました。いまは参議院で審議中です。', '参議院議員提出の法案です。11月11日に提出、12月14日に参議院で否決されました。いまの状況は「参議院議了」です。'];
    const ids = said.map((_, i) => `gian:san-222-${i + 1}`);
    const made = (mattersAt: string): Model =>
      makeModel({
        updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: said.map((summary, i) => update({ id: ids[i]!, sourceId: 'shugiin', type: 'law', summary })) },
        matters: { generatedAt: mattersAt, items: said.map((summary, i) => matter({ id: ids[i]!, type: 'law', origin: 'bill', updateIds: [ids[i]!], summary })) }
      });
    const texts = (m: Model, day: string, kind: 'updates' | 'matters'): string => {
      const c = modelCorpora(m, day)[kind]!;
      return c.docs.map((_, i) => c.raw(i).join('\n')).join('\n');
    };
    // 動きは12月17日に集めた。議案の記録は、同じ日か、12月31日に読んだ
    for (const [mattersAt, last, old, on] of [['2026-12-16T19:30:00.000Z', '2026-12-24', '2026-12-25', '12月17日（木）'], ['2026-12-31T03:30:00.000Z', '2027-01-07', '2027-01-08', '2026年12月31日（木）']] as const) {
      const m = made(mattersAt);
      for (const kind of ['updates', 'matters'] as const) {
        const [now, then] = [texts(m, last, kind), texts(m, old, kind)];
        expect(now, `${kind} ${last}`).toMatch(/いまは参議院で審議中です。[^]*いまの状況は「/);
        expect(then, `${kind} ${old}`).not.toMatch(/いまは[^。「」]*審議中|いまの状況は/);
        expect(then, `${kind} ${old}`).toContain(`${on}の時点では、参議院で審議中です。`);
        expect(then, `${kind} ${old}`).toContain(`${on}の時点の状況は「成立せず」です。`);
      }
    }
  });
});

describe('実際のデータ：ことばの例', () => {
  it('すぐにさがせる4種類のうち3種類以上に当たることばを、予算の項目の名前からえらぶ', () => {
    const { corpora: cs, work } = countedAll(corpora);
    const small = [cs.updates!, cs.matters!, cs.programs!, cs.budget!];
    const candidates = candidateWords(model.budget);
    const ex = exampleWords(small, candidates, 6, 3);
    // 仕事の量：大きなデータ（事業・支出先・国のデータ）は見ない。行は作らない。
    // 種類ごとに「1件でも当たるか」だけを見て、当たったところでやめる（すべてを見通すより少ない）
    for (const k of ['projects', 'payees', 'datasets'] as const) expect(work[k].docs, k).toBe(0);
    const seen = (['updates', 'matters', 'programs', 'budget'] as const).reduce((n, k) => n + work[k].docs, 0);
    const smallDocs = small.reduce((n, c) => n + c.docs.length, 0);
    expect(seen).toBeGreaterThan(0);
    expect(seen).toBeLessThan(candidates.length * smallDocs);
    for (const k of SEARCH_KINDS) expect(work[k].hits + work[k].raws, k).toBe(0);
    expect(ex.length).toBeGreaterThanOrEqual(3);
    for (const e of ex) {
      const r = searchAll(corpora, e.word);
      const hitKinds = SEARCH_KINDS.filter(k => (r.kinds[k]?.total ?? 0) > 0);
      expect(hitKinds.length, e.word).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('実際のデータ：短いことば・何も見つからないとき', () => {
  it('「レジ」：機器のことを書いたデジタル化・AI導入補助金が、いちばん先。その文が見える', () => {
    const r = searchAll(corpora, 'レジ');
    expect(orderKinds(Object.values(r.kinds))[0]).toBe('programs');
    const first = r.kinds.programs!.hits[0]!;
    expect(first.id).toBe('it-dx');
    expect(first.excerpt).toContain('レジやパソコンなどの機器は、この通常枠の対象の費用に入っていません');
    expect(shortSay(r, tallies(r, ALL_READY))).toMatch(/^「レジ」だけのことばがあるのは\d+件で、先に並べています。ほかは、「/);
  });
  it('短いことばのことを言う文は、実際に見つかったもののとおり。「先に並べています」と言うときの先頭は、そのことばだけで書いてあるもの', () => {
    let said = 0;
    for (const w of ['レジ', 'トリ', 'カメラ', 'カニ', 'サル', 'クニ', 'フロ', 'ムシ', 'コメ', 'イヌ', 'ネジ', 'ドア', 'バス', 'ゴミ']) {
      const r = searchAll(corpora, w);
      const own = new RegExp(`(?<![ァ-ヶー])${w}(?![ァ-ヶー])`);
      const rows = Object.values(corpora).flatMap(c => c.docs.flatMap((d, i) => (!d.noise && scoreDoc(d, c.fields, r.query) ? [c.raw(i).join('\n').normalize('NFKC')] : [])));
      const alone = rows.filter(t => own.test(t)).length;
      expect(Object.values(r.kinds).reduce((sum, k) => sum + (k.short?.alone ?? 0), 0), w).toBe(alone);
      const say = shortSay(r, tallies(r, ALL_READY));
      if (!say) continue;
      said++;
      // 「先に並べています」：いちばん先の種類の、いちばん先の行
      const top = r.kinds[orderKinds(Object.values(r.kinds))[0]!]!;
      if (alone) expect(`${top.hits[0]!.title} ${top.hits[0]!.excerpt ?? ''}`.normalize('NFKC'), w).toMatch(own);
      // ひらがなで書いてあるもの：同じ字の並びが、カタカナで書いてある所より多い
      const times = (text: string, part: string): number => text.split(part).length - 1;
      const unsure = rows.filter(t => !own.test(t) && times(foldText(t), foldText(w)) > times(t, w)).length;
      expect(say, w).toContain(`${unsure ? 'カタカナの' : ''}「${w}」だけのことば${alone ? `があるのは${alone}件で` : 'は、見つかりませんでした。'}`);
      expect(say.includes('カタカナの'), w).toBe(unsure > 0);
      expect(say.includes('ほとんどは'), w).toBe(unsure > 0);
      expect(unsure * 10, w).toBeLessThan(rows.length);
    }
    expect(said).toBeGreaterThan(2);
  });
  it('「横浜市 子ども 手当」：1つ減らすと見つかるものだけ。件数は、押した先と同じ', () => {
    const got = fewerWords('横浜市 子ども 手当', corpora)!;
    expect(got.drop).toBe(true);
    expect(got.tries.map(t => t.text)).toContain('子ども 手当');
    for (const t of got.tries) expect(totalOf(tallies(searchAll(corpora, t.text), ALL_READY)), t.text).toBe(t.hits);
  });
  it('市・区・町・村の名前の支出先は、どれも市区町村の名前と読む', () => {
    const towns = payees.items.map(p => p.n).filter(n => /^[^\s（]{1,8}[市区町村]$/.test(n));
    expect(towns.length).toBeGreaterThan(300);
    expect(towns.filter(n => !namesTown(n))).toEqual([]);
  });
});
