import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { budget } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { cleanBriefing, cleanCalendar, cleanChanges, cleanDocs, cleanJGrants, cleanMatters, cleanPrograms, cleanRun, cleanUpdates, isBudget, okuToCentiCho } from './load.ts';

describe('読み込んだデータの形を確かめる', () => {
  it('収集の記録：情報源ごとの新しい項目（変化なし・確認の日時・続けて失敗した回数・最後の成功）を残す', () => {
    const run = cleanRun({
      startedAt: '2026-11-24T22:38:54.219Z',
      finishedAt: '2026-11-24T22:38:55.789Z',
      sources: [
        { id: 'mof', name: '財務省 新着情報', kind: 'rss', url: 'https://www.mof.go.jp/news.rss', ok: true, fetched: 0, added: 0, unchanged: true, ms: 1724, checkedAt: '2026-11-24T22:35:43.761Z', failures: 0, lastOk: '2026-11-24T22:35:43.761Z' },
        { id: 'env', name: '環境省 報道発表', kind: 'html', url: 'https://www.env.go.jp/press/index.html', ok: false, fetched: 0, added: 0, error: 'HTTP 503', ms: 30000, checkedAt: '2026-11-24T22:35:43.761Z', failures: 3, lastOk: '2026-11-23T09:17:00.000Z' },
        { id: 'jgrants', name: 'Jグランツ', kind: 'api', url: '', ok: true, fetched: 624, added: 0, ms: 7243, routine: 'yes' },
        { id: 'mlit', name: '国土交通省 大臣会見', kind: 'rss', url: 'https://www.mlit.go.jp/index.rdf', ok: true, fetched: 15, added: 0, ms: 2142, routine: true },
        { name: 'IDのない情報源', kind: 'なにか', ok: 'yes', fetched: '3' },
        'こわれた行'
      ],
      totals: { fetched: 145, added: 27, items: 466 }
    });
    expect(run?.sources).toHaveLength(5);
    expect(run?.sources[0]).toMatchObject({ id: 'mof', ok: true, unchanged: true, checkedAt: '2026-11-24T22:35:43.761Z', lastOk: '2026-11-24T22:35:43.761Z' });
    expect(run?.sources[0]?.failures).toBeUndefined();
    expect(run?.sources[1]).toMatchObject({ id: 'env', ok: false, error: 'HTTP 503', failures: 3, lastOk: '2026-11-23T09:17:00.000Z' });
    expect(run?.sources[1]?.unchanged).toBeUndefined();
    expect(run?.sources[2]).toMatchObject({ id: 'jgrants', kind: 'api', fetched: 624 });
    expect(run?.sources[2]?.checkedAt).toBeUndefined();
    // 定例の発表だけを届けると登録した情報源の印（routine）は、true のときだけ残す
    expect(run?.sources.map(s => s.routine)).toEqual([undefined, undefined, undefined, true, undefined]);
    // 形のおかしい値は、無難な値に読みかえる
    expect(run?.sources[4]).toMatchObject({ id: 'IDのない情報源', kind: 'html', ok: false, fetched: 0, added: 0, url: '', ms: 0 });
    expect(run?.totals).toEqual({ fetched: 145, added: 27, items: 466 });
    expect(cleanRun({ sources: [] })).toEqual({ startedAt: '', finishedAt: '', sources: [], totals: { fetched: 0, added: 0, items: 0 } });
    expect(cleanRun(null)).toBeNull();
    expect(cleanRun({ totals: {} })).toBeNull();
  });

  it('政策の動き：こわれた項目は捨て、知らない種類は「発表」、知らない分野は「その他」にする', () => {
    const file = cleanUpdates({
      generatedAt: '2026-11-24T22:06:48.044Z',
      items: [
        { id: 'a', date: '2026-11-24', type: 'law', theme: 'social', title: '題', originalTitle: '正式な名前', summary: '要約', ministry: '省', deadline: '2026-12-14', stage: { steps: ['提出', '成立'], index: 1, label: '成立' }, qa: { what: 'w', who: 'h', when: 'n' }, links: [{ name: 'x', url: 'https://example.go.jp/#:~:text=a' }, { name: 1 }], sourceId: 's', firstSeen: 't', importance: 70, noise: false, enriched: 'ai' },
        { id: 'b', date: '2026-11-24', type: 'mystery', theme: 'unknown', title: '最小の項目' },
        { id: 'a', date: '2026-11-24', type: 'news', theme: 'other', title: '同じIDの2つめ' },
        { id: 'c', date: 'きのう', type: 'news', theme: 'other', title: '日付が読めない' },
        { id: 'd', date: '2026-11-24', type: 'news', theme: 'other', title: '形のおかしい項目', stage: { steps: [], index: 0 }, qa: { what: 'だけ' }, deadline: '12月中', amount: '', links: 'なし', importance: '高い', enriched: 'なにか' },
        { title: 'IDがない' },
        null
      ]
    });
    expect(file?.items.map(u => u.id)).toEqual(['a', 'b', 'd']);
    expect(file?.items[0]).toMatchObject({ type: 'law', theme: 'social', originalTitle: '正式な名前', deadline: '2026-12-14', enriched: 'ai', noise: false });
    // リンクは形の合うものだけ。URLは書きかえない
    expect(file?.items[0]?.links).toEqual([{ name: 'x', url: 'https://example.go.jp/#:~:text=a' }]);
    expect(file?.items[1]).toEqual({
      id: 'b',
      date: '2026-11-24',
      type: 'news',
      theme: 'other',
      title: '最小の項目',
      originalTitle: undefined,
      summary: '',
      ministry: '',
      amount: undefined,
      stage: undefined,
      deadline: undefined,
      qa: undefined,
      links: [],
      sourceId: '',
      firstSeen: '',
      importance: 0,
      noise: false,
      enriched: 'rules'
    });
    expect(file?.items[2]).toMatchObject({ stage: undefined, qa: undefined, deadline: undefined, amount: undefined, links: [], importance: 0, enriched: 'rules' });
    expect(cleanUpdates({ items: 'ない' })).toBeNull();
  });

  it('制度・補助金・きょうの動き・予定も、形の合う項目だけを通す', () => {
    const programs = cleanPrograms([
      { id: 'p1', name: '制度', kind: '給付', aud: ['family', 'だれか'], theme: 'social', amt: '月1万円', amtNote: '', who: '', by: '', status: 'open', statusText: '受付中', link: { name: '省', url: 'https://example.go.jp/' }, apply: { where: '窓口', whereNote: '', url: 'https://example.go.jp/a', needs: [{ id: 'n', name: '書類', note: '' }, { name: 'IDなし' }], draft: { q1: 'Q1', q1ph: '', q2: 'Q2', q2ph: '', parts: [{ id: 'x', name: '概要' }] } } },
      { id: 'p2', name: '最小の制度' },
      { name: 'IDなし' }
    ]);
    expect(programs?.map(p => p.id)).toEqual(['p1', 'p2']);
    expect(programs?.[0]).toMatchObject({ aud: ['family'], status: 'open', theme: 'social' });
    expect(programs?.[0]?.apply?.needs).toEqual([{ id: 'n', name: '書類', note: '' }]);
    expect(programs?.[0]?.apply?.draft?.parts).toEqual([{ id: 'x', name: '概要' }]);
    expect(programs?.[1]).toMatchObject({ aud: [], theme: 'other', status: 'always', link: { name: '', url: '' }, apply: undefined });
    expect(cleanPrograms({})).toBeNull();

    const grants = cleanJGrants({ generatedAt: 't', items: [{ id: 'g', title: '補助金', area: '全国', maxAmount: 2000000, start: '2026-11-01', end: '2026-12-14', employees: '20名以下', url: 'https://www.jgrants-portal.go.jp/subsidy/g' }, { id: 'h', title: '最小' }, { title: 'IDなし' }] });
    expect(grants?.items).toEqual([
      { id: 'g', title: '補助金', area: '全国', maxAmount: 2000000, start: '2026-11-01', end: '2026-12-14', employees: '20名以下', url: 'https://www.jgrants-portal.go.jp/subsidy/g' },
      { id: 'h', title: '最小', area: '', maxAmount: null, start: null, end: null, employees: null, url: '' }
    ]);
    // 採択のあとの手続き・練習用の窓口の印（収集システムが付ける）は残す。true でなければ付けない
    const procs = cleanJGrants({ generatedAt: 't', items: [{ id: 'p', title: '［第十回］事業再構築補助金（交付申請等）', procedure: true }, { id: 'q', title: '公募', procedure: 'yes' }] });
    expect(procs?.items.map(g => g.procedure)).toEqual([true, undefined]);
    expect(procs?.items[1]).not.toHaveProperty('procedure');

    expect(cleanBriefing({ date: '2026-11-25', method: 'ai', items: [{ id: 'a', text: 'まとめ' }, { text: 'IDなし' }] })).toEqual({ date: '2026-11-25', generatedAt: '', method: 'ai', items: [{ id: 'a', text: 'まとめ' }] });
    expect(cleanBriefing({ items: [] })?.method).toBe('rules');
    expect(cleanCalendar([{ date: '2026-12-14', when: '12.14 月', title: '締切', note: 'n', updateId: 'u' }, { title: '日付なし' }])).toEqual([{ date: '2026-12-14', when: '12.14 月', title: '締切', note: 'n', updateId: 'u' }]);
    expect(cleanCalendar('x')).toBeNull();
  });

  it('制度の、ホームに出す組と順（home）：読めないものは落とし、制度そのものは残す', () => {
    const at = (home: unknown) => cleanPrograms([{ id: 'a', name: '制度', home }])?.map(p => p.home);
    expect(at({ g: 'life', o: 1 })).toEqual([{ g: 'life', o: 1 }]);
    for (const bad of [undefined, null, 'life', { g: 'other', o: 1 }, { g: 'life' }, { g: 'life', o: '1' }]) expect(at(bad), JSON.stringify(bad)).toEqual([undefined]);
  });

  it('予算：人が整えるファイルなので、形がちがえば全体を通さない', () => {
    expect(isBudget(budget)).toBe(true);
    expect(isBudget({ ...budget, use: [] })).toBe(false);
    expect(isBudget({ ...budget, fy: { ...budget.fy, total: 0 } })).toBe(false);
    expect(isBudget({ ...budget, src: [{ id: 'x', name: '名前だけ' }] })).toBe(false);
    // 内訳の項目の形がちがう（金額が数でない、主要経費が文字列の並びでない）
    expect(isBudget({ ...budget, use: [{ ...budget.use[0], drill: { items: [{ id: 'i', name: '内訳', v: '1', desc: '' }] } }] })).toBe(false);
    expect(isBudget({ ...budget, use: [{ ...budget.use[0], drill: { items: [{ id: 'i', name: '内訳', v: 1, desc: '', cats: '年金給付費' }] } }] })).toBe(false);
    expect(isBudget(null)).toBe(false);
    // 使いみちの決まり（rule）は、文と、出典の一覧にある資料の両方があるときだけ
    const law = { id: 'law', name: '「消費税法」', url: 'https://laws.e-gov.go.jp/law/363AC0000000108' };
    const ruled = (rule: unknown, sources = [...(budget.sources ?? []), law]) => ({ ...budget, sources, src: [{ ...budget.src[0], rule }, ...budget.src.slice(1)] });
    expect(isBudget(ruled({ text: '年金に使うと、法律で決まっています。', src: 'law' }))).toBe(true);
    expect(isBudget(ruled({ text: '年金に使うと、法律で決まっています。', src: 'law' }, budget.sources ?? []))).toBe(false);
    expect(isBudget(ruled({ text: '', src: 'law' }))).toBe(false);
    expect(isBudget(ruled('年金'))).toBe(false);
  });

  describe('予算：2段（分野と内訳）のファイルと、出典', () => {
    const file = fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url));
    const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>) : null;
    const withSources = {
      ...budget,
      sources: [
        { id: 'gaisan', name: '財務省「歳入歳出概算」', url: 'https://www.mof.go.jp/a.pdf', where: '3ページ' },
        { id: 'yosetsu', name: '財務省「予算の説明」', url: 'https://www.mof.go.jp/b.pdf' }
      ],
      use: budget.use.map(u => ({ ...u, src: 'gaisan', drill: u.drill ? { items: u.drill.items.map(i => ({ ...i, src: 'yosetsu', cats: ['年金給付費'] })) } : undefined }))
    };

    it.skipIf(!real)('実際のファイル（届け先のない2段の形）を通す', () => {
      expect(isBudget(real)).toBe(true);
      expect(real).not.toHaveProperty('recips');
      const uses = real!.use as { drill?: { items: Record<string, unknown>[] } }[];
      for (const u of uses) for (const i of u.drill?.items ?? []) expect(i).not.toHaveProperty('to');
    });

    it('届け先（to・recips）がなくても通す。前の形の余分な欄が残っていても、読み飛ばす', () => {
      expect(isBudget(withSources)).toBe(true);
      expect(isBudget({ ...withSources, recips: { a: 'A' } })).toBe(true);
    });

    it('使いみちや内訳が指す出典が sources にないファイルは、通さない', () => {
      expect(isBudget({ ...withSources, use: withSources.use.map((u, i) => (i === 0 ? { ...u, src: 'nothing' } : u)) })).toBe(false);
      const items = withSources.use[0]!.drill!.items;
      expect(isBudget({ ...withSources, use: [{ ...withSources.use[0]!, drill: { items: [{ ...items[0]!, src: 'nothing' }, ...items.slice(1)] } }, ...withSources.use.slice(1)] })).toBe(false);
      // sources そのものが無いのに、出典を指している
      const { sources: _drop, ...noSources } = withSources;
      expect(isBudget(noSources)).toBe(false);
      // 出典を指さないファイル（前の形）は、sources が無くても通す
      expect(isBudget(budget)).toBe(true);
    });

    it('正確な金額（億円）：丸めると兆円の値になるときだけ通す。億円に四捨五入してから、兆円の小数第2位に四捨五入する', () => {
      expect(okuToCentiCho(390558.88714)).toBe(3906);
      expect(okuToCentiCho(300.14)).toBe(3);
      // 104,994.6億円 → 104,995億円 → 10.50兆円（いちどに丸めると 10.49 になる）
      expect(okuToCentiCho(104994.6)).toBe(1050);
      const exact = (oku: number, src = 'yosetsu') => ({ oku, okuPrev: 100, src, where: '11ページ' });
      const withExact = (u0: Record<string, unknown>, i0: Record<string, unknown>) => {
        const [u, ...rest] = withSources.use;
        const items = u!.drill!.items;
        return { ...withSources, use: [{ ...u!, ...u0, drill: { items: [{ ...items[0]!, ...i0 }, ...items.slice(1)] } }, ...rest] };
      };
      const u = withSources.use[0]!;
      const i = u.drill!.items[0]!;
      expect(isBudget(withExact({ exact: exact(u.v * 10000) }, { exact: exact(i.v * 10000) }))).toBe(true);
      // 丸めても兆円の値にならない（0.01兆円ずれる）
      expect(isBudget(withExact({ exact: exact(u.v * 10000 + 100) }, {}))).toBe(false);
      expect(isBudget(withExact({}, { exact: exact(i.v * 10000 - 60) }))).toBe(false);
      // 形がちがう（前年度がない、場所がない、負の金額）
      expect(isBudget(withExact({ exact: { oku: u.v * 10000, src: 'yosetsu', where: '' } }, {}))).toBe(false);
      expect(isBudget(withExact({ exact: { oku: u.v * 10000, okuPrev: 1, src: 'yosetsu' } }, {}))).toBe(false);
      expect(isBudget(withExact({ exact: { ...exact(u.v * 10000), okuPrev: -1 } }, {}))).toBe(false);
      // 出典が sources にない
      expect(isBudget(withExact({}, { exact: exact(i.v * 10000, 'nothing') }))).toBe(false);
      // 総額と財源も同じ
      const total = withSources.fy.total;
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, exact: exact(total * 10000) } })).toBe(true);
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, exact: exact(total * 10000 + 500) } })).toBe(false);
      const s0 = withSources.src[0]!;
      expect(isBudget({ ...withSources, src: [{ ...s0, exact: exact(s0.v * 10000 + 51) }, ...withSources.src.slice(1)] })).toBe(false);
    });

    it('予算のいまの出典（fy.lifeSrc）は、どれも sources にあること', () => {
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, lifeSrc: ['gaisan', 'yosetsu'] } })).toBe(true);
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, lifeSrc: ['gaisan', 'nothing'] } })).toBe(false);
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, lifeSrc: 'gaisan' } })).toBe(false);
      expect(isBudget({ ...withSources, fy: { ...withSources.fy, lifeSrc: [''] } })).toBe(false);
    });

    it.skipIf(!real)('実際のファイル：正確な金額を1つずらすと通さない', () => {
      const r = real as unknown as BudgetFile;
      const bump = (u: number): BudgetFile => ({ ...r, use: r.use.map((x, i) => (i === u ? { ...x, exact: { ...x.exact!, oku: x.exact!.oku + 100 } } : x)) });
      expect(isBudget(bump(0))).toBe(false);
      expect(isBudget({ ...r, fy: { ...r.fy, lifeSrc: [...(r.fy.lifeSrc ?? []), 'nothing'] } })).toBe(false);
    });

    it('sources の形がちがえば通さない（http のリンク、IDのない資料、空のID）', () => {
      expect(isBudget({ ...withSources, sources: [...withSources.sources, { id: 'x', name: 'http', url: 'http://www.mof.go.jp/' }] })).toBe(false);
      expect(isBudget({ ...withSources, sources: [...withSources.sources, { name: 'IDなし', url: 'https://www.mof.go.jp/' }] })).toBe(false);
      expect(isBudget({ ...withSources, sources: 'gaisan' })).toBe(false);
      expect(isBudget({ ...withSources, use: withSources.use.map((u, i) => (i === 0 ? { ...u, src: '' } : u)) })).toBe(false);
    });
  });
});

describe('案件（matters.json）', () => {
  const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  const good = {
    id: 'gian:kaku-222-21',
    title: '商法及び国際海上物品運送法の一部を改正する法律案',
    type: 'law',
    theme: 'other',
    steps: LAW,
    cur: 2,
    summary: '10月13日に提出、11月6日に衆議院で可決。',
    events: [
      { date: '2026-11-06', at: 2, text: '衆議院で可決', updateId: 'gian:kaku-222-21', links: [{ name: '衆議院', url: 'https://www.shugiin.go.jp/x' }, { name: 1 }] },
      { date: '2026-10-13', at: 1, text: '提出' },
      { date: '10月', at: 1, text: '日付の読めない出来事' },
      { date: '2026-11', at: 99, text: '月だけの出来事（段階は端にそろえる）' },
      { date: '2026-11-07', text: '   ' }
    ],
    open: [
      { q: '施行日（いつから）', s: '施行日', at: 5, basis: 'silent', due: '公布のとき', by: 'ai' },
      { q: '規模', at: 7, basis: 'said', quote: '規模は未定', by: 'curated' },
      { q: '根拠のない点', basis: 'たぶん' },
      { s: '問いのない点', basis: 'said' }
    ],
    next: { at: 3, when: '日程は未定', s: '日程未定', what: '参議院での採決' },
    links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/x' }],
    updateIds: ['gian:kaku-222-21', 'curated:vat', 'gian:kaku-222-21', 3],
    origin: 'bill',
    top: true,
    updatedAt: '2026-11-06'
  };

  it('形のおかしい出来事・未定の点は1件ずつ捨て、出来事は古い順に並べ直す', () => {
    const file = cleanMatters({ generatedAt: '2026-12-01T21:00:00.000Z', items: [good] });
    const m = file?.items[0];
    expect(file?.generatedAt).toBe('2026-12-01T21:00:00.000Z');
    expect(m).toMatchObject({ id: 'gian:kaku-222-21', type: 'law', cur: 2, origin: 'bill', top: true, updatedAt: '2026-11-06', updateIds: ['gian:kaku-222-21', 'curated:vat'] });
    expect(m?.events.map(e => [e.date, e.at, e.text])).toEqual([
      ['2026-10-13', 1, '提出'],
      ['2026-11', 5, '月だけの出来事（段階は端にそろえる）'],
      ['2026-11-06', 2, '衆議院で可決']
    ]);
    expect(m?.events[2]?.links).toEqual([{ name: '衆議院', url: 'https://www.shugiin.go.jp/x' }]);
    expect(m?.open).toEqual([
      { q: '施行日（いつから）', s: '施行日', at: 5, basis: 'silent', quote: undefined, due: '公布のとき', by: 'ai' },
      { q: '規模', s: '規模', at: 5, basis: 'said', quote: '規模は未定', due: undefined, by: 'curated' }
    ]);
    expect(m?.next).toEqual({ at: 3, when: '日程は未定', s: '日程未定', what: '参議院での採決', note: undefined });
  });

  it('審議が止まった法案の止まった印（stop：公式の審議状況のことば）を渡す。無い・空・文字でない印は、無いものとする（画面は出来事の文から読む）', () => {
    const MEMBER = ['国会審議', '成立', '公布', '施行'];
    const stopped = { ...good, id: 'gian:san-222-8', steps: MEMBER, cur: 0, top: undefined, next: undefined, events: [{ date: '2026-11-24', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }], stop: '参議院議了' };
    const file = cleanMatters({
      items: [stopped, { ...stopped, id: 'gian:san-222-2', stop: ' 議決不要 ' }, { ...good, id: 'a' }, { ...good, id: 'b', stop: '  ' }, { ...good, id: 'c', stop: 1 }]
    });
    expect(file?.items.map(m => [m.id, m.stop])).toEqual([
      ['gian:san-222-8', '参議院議了'],
      ['gian:san-222-2', '議決不要'],
      ['a', undefined],
      ['b', undefined],
      ['c', undefined]
    ]);
  });

  it('こわれた案件は捨て、同じIDは最初のものを使う。知らない種類は「制度」、知らない分野は「その他」', () => {
    const file = cleanMatters({
      items: [
        good,
        { ...good, title: '同じID' },
        { id: 'm:x', title: '段階のない案件', cur: 0, steps: [] },
        { id: 'm:y', title: '今の段階のない案件', steps: ['a', 'b'] },
        { id: '', title: 'IDなし', steps: ['a'], cur: 0 },
        { id: 'm:z', title: '最小の案件', steps: ['検討', '決定'], cur: 9, type: 'news', theme: 'mars', events: 'x', open: 'x' },
        'もじれつ',
        null
      ]
    });
    expect(file?.items.map(m => m.id)).toEqual(['gian:kaku-222-21', 'm:z']);
    expect(file?.items[1]).toMatchObject({ type: 'system', theme: 'other', cur: 1, events: [], links: [], updateIds: [], origin: 'curated', updatedAt: '' });
    expect(file?.items[1]?.open).toBeUndefined();
    expect(cleanMatters({ items: 'x' })).toBeNull();
    expect(cleanMatters([])).toBeNull();
  });

  it('国会の会期は、回次と、暦にある2つの日が書いてあるものだけを、新しい順で渡す。1つも無ければ、欄ごと無い（画面は会期を言わない）', () => {
    const file = cleanMatters({
      items: [],
      sessions: [
        { no: 221, kind: 'なぞの会', from: '2026-02-18', to: '2026-07-25' },
        { no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' },
        { no: '223', from: '2027-01-20', to: '2027-06-18' },
        { no: 224, from: '2027-02-30', to: '2027-06-18' },
        { no: 225, from: '2027-06-18', to: '2027-01-20' },
        { no: 226, from: '2027-01-20' },
        'もじれつ',
        null
      ]
    });
    // 国会の種類は、一覧の3つのどれでもなければ、その印だけを捨てる
    expect(file?.sessions).toEqual([
      { no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' },
      { no: 221, from: '2026-02-18', to: '2026-07-25' }
    ]);
    for (const sessions of [undefined, [], 'x', [{ no: 222 }]]) expect(cleanMatters({ items: [], sessions })).not.toHaveProperty('sessions');
  });
});

describe('発表に付いていた資料と、資料のポイント', () => {
  it('資料は https だけ。ポイントは残った資料を指し直し、元の文のないもの・指す資料のないものは捨てる', () => {
    const r = cleanDocs(
      [
        { title: '概要（PDF：1.2MB）', url: 'https://www.mof.go.jp/a.pdf', kind: 'pdf' },
        { title: 'http の資料', url: 'http://example.go.jp/b.pdf', kind: 'pdf' },
        { title: '', url: 'https://www.mof.go.jp/data/c.xlsx', kind: 'sheet' },
        { title: '知らない種類', url: 'https://www.mof.go.jp/d.bin', kind: 'mystery' },
        'もじれつ'
      ],
      [
        { text: '総額は3兆円', doc: 0, page: 3, quote: '総額は3兆円とする。' },
        { text: '捨てた資料を指す', doc: 1, page: 1, quote: '…' },
        { text: '表のポイント', doc: 2, page: null, quote: '表の1行目' },
        { text: '元の文がない', doc: 0, page: 1, quote: '' },
        { text: 'ページの読めない点', doc: 3, page: 0, quote: '元の文' },
        { text: '範囲の外', doc: 9, page: 1, quote: '元の文' }
      ]
    );
    expect(r.docs).toEqual([
      { title: '概要（PDF：1.2MB）', url: 'https://www.mof.go.jp/a.pdf', kind: 'pdf' },
      { title: 'c.xlsx', url: 'https://www.mof.go.jp/data/c.xlsx', kind: 'sheet' },
      { title: '知らない種類', url: 'https://www.mof.go.jp/d.bin', kind: 'other' }
    ]);
    expect(r.points).toEqual([
      { text: '総額は3兆円', doc: 0, page: 3, quote: '総額は3兆円とする。' },
      { text: '表のポイント', doc: 1, page: null, quote: '表の1行目' },
      { text: 'ページの読めない点', doc: 2, page: null, quote: '元の文' }
    ]);
    expect(cleanDocs(undefined, undefined)).toEqual({ docs: undefined, points: undefined });
    // 資料が無ければ、ポイントも残らない
    expect(cleanDocs([], [{ text: 'a', doc: 0, page: 1, quote: 'b' }]).points).toBeUndefined();
  });

  it('政策の動きの項目に、資料・ポイントと、確かめた日時を残す（今のデータには無い項目）', () => {
    const file = cleanUpdates({
      items: [
        {
          id: 'mof:1',
          date: '2026-11-24',
          type: 'budget',
          theme: 'whole',
          title: '補正予算の概要',
          docs: [{ title: '概要', url: 'https://www.mof.go.jp/a.pdf', kind: 'pdf' }],
          docsChecked: '2026-11-25T00:00:00.000Z',
          points: [{ text: '総額', doc: 0, page: 2, quote: '総額は…' }],
          pointsChecked: '2026-11-25T00:01:00.000Z'
        },
        { id: 'mof:2', date: '2026-11-24', type: 'news', theme: 'other', title: '資料なし', docs: 'x', points: [{}] }
      ]
    });
    expect(file?.items[0]).toMatchObject({
      docs: [{ title: '概要', url: 'https://www.mof.go.jp/a.pdf', kind: 'pdf' }],
      docsChecked: '2026-11-25T00:00:00.000Z',
      points: [{ text: '総額', doc: 0, page: 2, quote: '総額は…' }],
      pointsChecked: '2026-11-25T00:01:00.000Z'
    });
    expect(file?.items[1]?.docs).toBeUndefined();
    expect(file?.items[1]?.points).toBeUndefined();
  });

  it('制度の条件・公式の文・出典は、形の合うものだけを通す', () => {
    const rules = [
      { field: 'kids', anyOf: ['pre', 'school'], yes: '子どもがいる', no: '子育て世帯が対象', ask: '子どもの年齢' },
      { field: 'staff', min: 1, max: 20, yes: '1〜20人', no: '1〜20人の事業者が対象', ask: '従業員の数', otherwise: 'maybe' },
      { field: 'staff', anyOf: [], yes: '', no: '設定では分からない条件', ask: '', otherwise: 'maybe' }
    ];
    const list = cleanPrograms([
      {
        id: 'a',
        name: '制度',
        status: 'closed',
        criteria: ['対象の文', '', 3],
        confirm: ['たしかめること'],
        whenNote: '必要なとき',
        aka: ['呼び方', ' ', 4],
        nameNote: '「前の名前」から、名前が変わりました。',
        scene: '困ったとき',
        checkedAt: '2026-12-02',
        sources: [{ name: '省', url: 'https://example.go.jp/a' }, { name: 'ちがう形', url: 'javascript:alert(1)' }, { name: 'http', url: 'http://example.go.jp/' }, { name: 'URLなし' }],
        rules
      },
      { id: 'b', name: '条件の書かれていない制度', checkedAt: '12月2日', whenNote: ' ', aka: '呼び方', nameNote: '', scene: 3 }
    ]);
    expect(list?.[0]).toMatchObject({ aka: ['呼び方'], nameNote: '「前の名前」から、名前が変わりました。', scene: '困ったとき' });
    expect([list?.[1]?.aka, list?.[1]?.nameNote, list?.[1]?.scene]).toEqual([undefined, undefined, undefined]);
    expect(list?.[0]).toMatchObject({
      status: 'closed',
      criteria: ['対象の文'],
      confirm: ['たしかめること'],
      whenNote: '必要なとき',
      checkedAt: '2026-12-02',
      sources: [{ name: '省', url: 'https://example.go.jp/a' }]
    });
    expect(list?.[0]?.rules).toEqual(rules);
    expect(list?.[1]).toMatchObject({ rules: undefined, criteria: undefined, confirm: undefined, sources: undefined, checkedAt: undefined, whenNote: undefined });
  });

  it('一覧の行に出す短い言い方（short）は、文字のものだけを通す。空・ほかの形は、無いことにする（元の文を出す）', () => {
    const list = cleanPrograms([
      { id: 'a', name: '制度', short: { name: ' 短い名前 ', amt: '上限50万円', who: '', when: '通年', whenText: 15, other: 'x' } },
      { id: 'b', name: '制度', short: { who: ' ' } },
      { id: 'c', name: '制度', short: '短い' },
      { id: 'd', name: '制度' }
    ]);
    expect(list?.map(p => p.short)).toEqual([{ name: '短い名前', amt: '上限50万円', when: '通年' }, undefined, undefined, undefined]);
  });

  it('条件を1つでも読めない制度は、出さない（条件を落としたまま判定しない）', () => {
    const ok = { field: 'kids', anyOf: ['pre'], yes: 'y', no: 'n', ask: 'a' };
    const bad: unknown[] = [
      { ...ok, field: 'pets' },
      { field: 'kids', yes: 'y', no: 'n', ask: 'a' },
      { ...ok, anyOf: 'pre' },
      { ...ok, anyOf: ['pre', 3] },
      { field: 'kids', anyOf: ['pre'], yes: 'y', no: 'n' },
      { ...ok, otherwise: 'yes' },
      { ...ok, max: 3 },
      { field: 'staff', anyOf: ['3'], yes: 'y', no: 'n', ask: 'a' },
      { field: 'staff', max: '20', yes: 'y', no: 'n', ask: 'a' },
      { field: 'staff', min: 5, max: 1, yes: 'y', no: 'n', ask: 'a' },
      { field: 'years', min: Number.NaN, yes: 'y', no: 'n', ask: 'a' },
      '条件ではないもの'
    ];
    for (const r of bad) expect(cleanPrograms([{ id: 'a', name: '制度', rules: [ok, r] }]), JSON.stringify(r)).toEqual([]);
    expect(cleanPrograms([{ id: 'a', name: '制度', rules: '条件' }])).toEqual([]);
    // ほかの制度は、そのまま出す
    expect(cleanPrograms([{ id: 'a', name: '制度', rules: [bad[0]] }, { id: 'b', name: '別の制度', rules: [ok] }])?.map(p => p.id)).toEqual(['b']);
  });

  it('制度の締切は、日付の形のときだけ残す（締切をウォッチできる）', () => {
    const list = cleanPrograms([
      { id: 'a', name: '締切のある制度', deadline: '2026-12-15' },
      { id: 'b', name: '形のちがう締切', deadline: '12月15日' }
    ]);
    expect(list?.[0]?.deadline).toBe('2026-12-15');
    expect(list?.[1]?.deadline).toBeUndefined();
  });
});

describe('変わること（人が書いた動きの changes）', () => {
  const base = { name: '飲食料品の消費税', to: '1%', checked: '2026-12-31' };
  const one = (over: Record<string, unknown>) => cleanChanges([{ ...base, ...over }])?.[0];

  it('書いてある欄を、そのまま残す。動きを読むときも', () => {
    const full = {
      ...base, from: '8%', who: '食料品を買う、すべての人。', label: '上乗せ', note: '酒と外食は、10%のままです', group: 'まとまり', lead: '食料品の消費税は、4月から1%です。',
      start: { on: '2027-04-01', until: '2029-03-31', note: '2年間' },
      qa: { what: '税率が変わります。', who: 'すべての人です。', when: '4月からです。' },
      more: [{ k: 'たとえば', v: '1万円の買い物なら、700円安くなります。' }, { k: '使うお金', list: [{ name: '防衛', v: '9.0兆円→13.3兆円' }] }]
    };
    expect(cleanChanges([full])).toEqual([full]);
    const u = { id: 'curated:a', date: '2026-12-25', type: 'tax', theme: 'other', title: '題', sourceId: 'curated', links: [] };
    expect(cleanUpdates({ generatedAt: '', items: [{ ...u, changes: [full] }] })?.items[0]?.changes).toEqual([full]);
    for (const changes of [undefined, [], 'なし', [{ name: '名前だけ' }]]) expect(cleanUpdates({ generatedAt: '', items: [{ ...u, changes }] })?.items[0]?.changes).toBeUndefined();
  });

  it('名前・変わったあと・確かめた日の、どれかが無いか読めないものは、出さない', () => {
    for (const over of [{ name: '' }, { name: 3 }, { to: ' ' }, { to: undefined }, { checked: undefined }, { checked: '12月31日' }, { checked: '2026-13-40' }]) expect(one(over), JSON.stringify(over)).toBeUndefined();
    expect(cleanChanges([null, 'x', base])).toHaveLength(1);
    expect(cleanChanges({ ...base })).toBeUndefined();
  });

  it('いつから：日・月・年度・この日まで・日付が無い理由の、どれか1つだけ', () => {
    for (const start of [{ on: '2027-04-11', and: '2027-04-25' }, { month: '2027-10' }, { fy: 2027 }, { by: '2028-06-17' }, { none: '未定', note: '別の法律で決めます' }, { none: '記載なし' }]) expect(one({ start })?.start, JSON.stringify(start)).toEqual(start);
    // 2つ以上・読めない日・決まっていないことば
    for (const start of [{ on: '2027-04-01', fy: 2027 }, { on: '4月1日' }, { month: '2027-13' }, { fy: '2027' }, { none: 'たぶん春' }, {}, '4月から', null]) expect(one({ start })?.start, JSON.stringify(start)).toBeUndefined();
    expect(one({ start: { on: '2027-04-01', and: 'いつか', until: '再来年', note: 5 } })?.start).toEqual({ on: '2027-04-01' });
  });

  it('開いたときに読む項目：見出しと、文か並びのどちらか。読めない行だけを落とす', () => {
    expect(one({ more: [{ k: 'a', v: '文' }, { k: '', v: '見出しなし' }, { k: '文なし' }, { k: 'b', list: [{ name: '防衛', v: '13.3兆円' }, { name: '額なし' }] }, 'x'] })?.more).toEqual([{ k: 'a', v: '文' }, { k: 'b', list: [{ name: '防衛', v: '13.3兆円' }] }]);
    expect(one({ more: [] })?.more).toBeUndefined();
    // 3つの答えは、「何が変わる」と「いつから」がそろうときだけ
    expect(one({ qa: { what: '税率。', when: '4月。' } })?.qa).toEqual({ what: '税率。', when: '4月。' });
    expect(one({ qa: { what: '税率。' } })?.qa).toBeUndefined();
  });
});
