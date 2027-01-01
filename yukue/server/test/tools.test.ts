import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Matter } from '../../shared/types.ts';
import { ACTION_LABEL_RULE, CABINET_PROMULGATION, CALL_UNKNOWN, inputJsonSchema, MCP_TOOLS, NEXT_PAST, NOT_LOADED, RATE_UNRECONCILED, RS_CAVEATS, SCREEN_KINDS, SCREEN_VIEWS, searchLabel, STOPPED, TOOL_BY_NAME, TOOL_FAILED, TOOLS } from '../src/tools.ts';
import { ctx, store, tempData } from './helpers.ts';

const data = store();

/** 道具を呼び、成功したことを確かめて結果を返す */
// 結果の中身は道具ごとにちがうので、テストでは形を決めずに読む
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function call(name: string, input: unknown, d = data, today?: string): Record<string, any> {
  const t = TOOL_BY_NAME.get(name);
  assert.ok(t, `道具 ${name} がある`);
  const r = t.run(input, ctx(d, today));
  assert.ok(r.ok, `${name} が成功する：${r.ok ? '' : r.error}`);
  // どの結果も、そのまま JSON にでき、出典の並びを持つ
  assert.doesNotThrow(() => JSON.stringify(r.result));
  assert.ok(Array.isArray(r.result.sources));
  for (const s of r.result.sources) assert.match(s.url, /^https:\/\//);
  return r.result;
}

/** 任意のファイルを消したデータで呼ぶ */
function withoutOptional<T>(fn: (d: ReturnType<typeof store>) => T): T {
  const { dir, cleanup } = tempData(['matters.json', 'rs', 'catalog', 'runs/datasets.json']);
  try {
    return fn(store(dir));
  } finally {
    cleanup();
  }
}

/** テスト用データを書きかえた一時フォルダーで試す */
function withData<T>(edit: (file: (rel: string, change: (o: { items: Record<string, unknown>[] }) => void) => void) => void, fn: (d: ReturnType<typeof store>) => T): T {
  const { dir, cleanup } = tempData();
  try {
    edit((rel, change) => {
      const path = join(dir, rel);
      const o = JSON.parse(readFileSync(path, 'utf8')) as { items: Record<string, unknown>[] };
      change(o);
      writeFileSync(path, JSON.stringify(o));
    });
    return fn(store(dir));
  } finally {
    cleanup();
  }
}

describe('道具の定義', () => {
  test('名前は重ならず、説明は日本語、入力の形は object の JSON Schema', () => {
    assert.equal(new Set(TOOLS.map(t => t.name)).size, TOOLS.length);
    for (const t of TOOLS) {
      assert.match(t.description, /[ぁ-ん]/);
      assert.match(t.title, /[ぁ-んァ-ン一-龠]/);
      const s = inputJsonSchema(t);
      assert.equal(s.type, 'object');
      assert.equal('$schema' in s, false);
    }
    // web アプリが案内している道具がそろっている
    for (const n of ['show_flow', 'get_budget_item', 'list_updates', 'get_update', 'find_programs', 'search']) assert.ok(TOOL_BY_NAME.has(n));
    assert.deepEqual(
      MCP_TOOLS.map(t => t.name),
      TOOLS.filter(t => t.name !== 'show_on_screen').map(t => t.name)
    );
  });

  test('入力の形が合わないときは、例外ではなく失敗を返す', () => {
    const r = TOOL_BY_NAME.get('get_project')!.run({ id: '12' }, ctx(data));
    assert.equal(r.ok, false);
    assert.match(r.ok ? '' : r.error, /入力の形が合いません/);
    const r2 = TOOL_BY_NAME.get('list_updates')!.run({ type: '法律' }, ctx(data));
    assert.equal(r2.ok, false);
  });
});

describe('show_flow', () => {
  test('全体：財源と使いみち、画面の操作、出典', () => {
    const r = call('show_flow', {});
    assert.equal(r.unit, '兆円');
    assert.equal(r.total.text, '122.3兆円');
    assert.equal(r.revenue.length, 6);
    assert.equal(r.spending.length, 8);
    assert.equal(r.spending[0].id, 'social', '大きい順');
    assert.deepEqual(r.screen, { label: 'お金の流れを表示', action: { kind: 'view', view: 'flow' } });
    assert.deepEqual(r.sources, [{ name: '財務省', url: 'https://www.mof.go.jp/' }]);
    assert.ok(r.dataNote, '数字の注意を渡す');
  });

  test('使いみち：内訳と、使いみちのページを開く操作', () => {
    const r = call('show_flow', { id: 'defense' });
    assert.equal(r.kind, '使いみち（主要経費）');
    assert.equal(r.breakdown.length, 4);
    assert.deepEqual(r.screen.action, { kind: 'flow', id: 'defense', drill: true });
    assert.deepEqual(call('show_flow', { id: 'bond' }).screen.action, { kind: 'flow', id: 'bond', drill: false }, '財源には内訳が無い');
  });

  test('内訳：主要経費のひも付けから、関係する事業を返す', () => {
    const r = call('show_flow', { id: 'o-admin' });
    assert.equal(r.kind, '内訳');
    assert.equal(r.parent.id, 'other');
    assert.equal(r.projects.total, 2);
    assert.equal(r.projects.top[0].id, '000031', '予算の大きい順');
    assert.deepEqual(r.projects.caveats, RS_CAVEATS);
    assert.match(r.screen.label, /その他 › 国の行政の運営など/);
    assert.ok(r.sources.some((s: { url: string }) => s.url === 'https://rssystem.go.jp'));
  });

  test('ない項目・予算のファイルがないとき', () => {
    assert.equal(call('show_flow', { id: 'nope' }).found, false);
    const { dir, cleanup } = tempData(['budget']);
    try {
      const r = call('show_flow', {}, store(dir));
      assert.equal(r.available, false);
      assert.match(r.note, new RegExp(NOT_LOADED));
    } finally {
      cleanup();
    }
  });
});

describe('get_budget_item', () => {
  test('名前で：金額、割合、1人あたり、親の項目', () => {
    const r = call('get_budget_item', { name: '年金' });
    assert.equal(r.id, 's-pension');
    assert.equal(r.amount.text, '13.9兆円');
    assert.equal(r.amount.shareOfTotal, '11.4%');
    assert.equal(r.amount.perPerson, '約11.4万円');
    assert.equal(r.parent.name, '社会保障');
  });

  test('財源・使いみち（推移つき）・事業ID', () => {
    const src = call('get_budget_item', { id: 'consumption' });
    assert.equal(src.kind, '財源');
    assert.equal(src.tax, true);
    const use = call('get_budget_item', { id: 'social' });
    assert.equal(use.trend.length, 10);
    assert.equal(use.trend.at(-1).year, 2026);
    const p = call('get_budget_item', { id: '000031' });
    assert.equal(p.kind, '事業（行政事業レビュー）');
    assert.equal(p.budget, '1.5億円');
  });

  test('「〇〇費」の言い方でも見つける（防衛費 → 防衛、社会保障費 → 社会保障）', () => {
    assert.equal(call('get_budget_item', { name: '防衛費' }).id, 'defense');
    assert.equal(call('get_budget_item', { name: '社会保障費' }).id, 'social');
    // そのままの名前で合うものがあれば、ゆるめない
    assert.equal(call('get_budget_item', { name: '国債費' }).id, 'debt');
    assert.ok(call('search', { query: '防衛費' }).groups.budget.items.some((b: { id: string }) => b.id === 'defense'));
    assert.equal(call('search_projects', { query: '研修費' }).items[0].id, '000001');
  });

  test('空白だけの名前では、いちばん大きい項目を返したりしない', () => {
    assert.equal(call('get_budget_item', { name: '   ' }).found, false);
  });

  test('見つからないとき・事業のデータがないとき', () => {
    assert.equal(call('get_budget_item', { name: 'まったくない項目' }).found, false);
    const r = withoutOptional(d => call('get_budget_item', { id: '000031' }, d));
    assert.equal(r.found, false);
    assert.match(r.note, new RegExp(NOT_LOADED));
  });
});

describe('前年度の当初予算からの増減（実際の予算のファイル yukue/data/budget/fy2026.json）', () => {
  const real = fileURLToPath(new URL('../../data/budget/fy2026.json', import.meta.url));
  /** テスト用のデータの予算だけを、実際のファイルにかえて呼ぶ */
  function withReal<T>(fn: (d: ReturnType<typeof store>) => T): T {
    const { dir, cleanup } = tempData();
    try {
      copyFileSync(real, join(dir, 'budget/fy2026.json'));
      return fn(store(dir));
    } finally {
      cleanup();
    }
  }

  test('資料の正確な金額の差と率。公表の増減（歳入歳出概算 1・3ページの「比較増△減額」）と同じ', { skip: !existsSync(real) }, () => {
    withReal(d => {
      const item = (id: string) => call('get_budget_item', { id }, d).changeFromPreviousYear;
      assert.deepEqual(
        { ...item('defense'), where: undefined },
        { base: '前年度の当初予算', previous: '8兆6,691億円', current: '8兆9,843億円', change: '+3,153億円', rate: '+3.6%', where: undefined }
      );
      // どの資料の、どこの行か
      assert.equal(item('defense').where, '財務省「令和８年度予算及び財政投融資計画の説明」 11ページ「歳出予算主要経費別対前年度比較表」の「防衛関係費」の行（千円）');
      // 歳入歳出概算（億円）の前年度・今年度・比較増△減額・伸率
      const published: [string, string, string, string, string][] = [
        ['debt', '28兆2,179億円', '31兆2,758億円', '+3兆579億円', '+10.8%'],
        ['social', '38兆2,938億円', '39兆559億円', '+7,621億円', '+2.0%'],
        ['edu', '5兆6,560億円', '6兆406億円', '+3,846億円', '+6.8%'],
        ['infra', '6兆858億円', '6兆1,078億円', '+220億円', '+0.4%'],
        ['local', '18兆8,728億円', '20兆8,778億円', '+2兆50億円', '+10.6%'],
        ['bond', '28兆6,471億円', '29兆5,840億円', '+9,369億円', '+3.3%'],
        ['otherrev', '8兆7,318億円', '8兆9,902億円', '+2,585億円', '+3.0%'],
        ['o-pension', '623億円', '493億円', '−130億円', '−20.8%'],
        ['n-energy', '8,111億円', '8,001億円', '−110億円', '−1.4%'],
        ['o-reserve', '7,395億円', '1兆円', '+2,605億円', '+35.2%'],
        ['e-science', '1兆4,221億円', '1兆4,378億円', '+156億円', '+1.1%']
      ];
      for (const [id, previous, current, change, rate] of published) assert.deepEqual([id, item(id).previous, item(id).current, item(id).change, item(id).rate], [id, previous, current, change, rate]);
      // 1億円に満たない率は 0 と書かない
      assert.deepEqual([item('f-gsdf').change, item('f-gsdf').rate], ['−8億円', '0.1%未満']);
      // 使いみちが法律で決まっている財源：決まりの文は説明に続け、その法律を出典に挙げる
      const vat = call('get_budget_item', { id: 'consumption' }, d);
      assert.match(vat.desc, /国の分は、地方交付税にまわすお金のほかは、年金・医療・介護と、子ども・子育て（少子化対策）に使うと、法律で決まっています。$/);
      assert.ok(vat.sources.some((x: { name: string; url: string }) => x.name.startsWith('「消費税法」') && x.url === 'https://laws.e-gov.go.jp/law/363AC0000000108'));
      // 税率は、きょうの率で（画面と同じ決まり：yukue/shared/vatRate.ts）
      const vatOn = (today: string): string[] => ['get_budget_item', 'show_flow'].map(name => call(name, { id: 'consumption' }, d, today).desc);
      for (const text of vatOn('2027-03-31')) assert.match(text, /飲食料品などは8%で、2027年4月1日から2029年3月31日までの2年間は、飲食料品が1%に下がります。/);
      for (const text of vatOn('2027-04-01')) assert.match(text, /飲食料品は、2027年4月1日から2029年3月31日までの2年間、1%です。/);
      // 全体と一覧の行
      const whole = call('show_flow', {}, d);
      assert.equal(whole.total.changeFromPreviousYear.change, '+7兆1,114億円');
      assert.equal(whole.total.changeFromPreviousYear.rate, '+6.2%');
      assert.equal(whole.spending.find((u: { id: string }) => u.id === 'defense').change, '+3,153億円（+3.6%）');
      assert.equal(whole.revenue.find((s: { id: string }) => s.id === 'consumption').change, '+1兆7,800億円（+7.1%）');
      const defense = call('show_flow', { id: 'defense' }, d);
      assert.equal(defense.breakdown.find((x: { id: string }) => x.id === 'f-gsdf').change, '−8億円（0.1%未満）');
      // どの項目にも増減があり、正確な金額の資料を出典に挙げる
      const ids = d.budget()!.entries.map(e => e.item.id);
      for (const id of ids) {
        const r = call('get_budget_item', { id }, d);
        assert.ok(r.changeFromPreviousYear, id);
        assert.ok(r.sources.some((x: { name: string }) => r.changeFromPreviousYear.where.startsWith(x.name)), id);
      }
    });
  });

  test('金額の文字は、公表の正確な金額を億円に四捨五入したもの（0.01兆円に丸めた v からは出さない）。画面と同じ書き方', { skip: !existsSync(real) }, () => {
    withReal(d => {
      const b = d.budget()!;
      /** 公表の金額（億円）を、画面の決まりで書いたもの：億円に四捨五入し、1兆円からは兆円の小数1桁 */
      const official = (oku: number): string => {
        const r = Math.round(oku);
        return r >= 1e4 ? `${(Math.round(r / 1000) / 10).toFixed(1)}兆円` : `${r.toLocaleString('ja-JP')}億円`;
      };
      let n = 0;
      for (const e of b.entries) {
        const node = e.item.kind === 'src' ? e.item.src : e.item.kind === 'use' ? e.item.use : e.item.item;
        assert.ok(node.exact, `${e.item.id}：正確な金額がある`);
        const want = official(node.exact.oku);
        assert.equal(call('get_budget_item', { id: e.item.id }, d).amount.text, want, e.item.id);
        n++;
      }
      assert.equal(n, b.src.length + b.use.length + b.use.reduce((s, u) => s + (u.drill?.items.length ?? 0), 0));
      // 内訳の一覧・全体の一覧・さがす の金額も同じ
      for (const u of b.use) {
        const r = call('show_flow', { id: u.id }, d);
        for (const x of r.breakdown) assert.equal(x.text, official(u.drill!.items.find(i => i.id === x.id)!.exact!.oku), x.id);
      }
      const whole = call('show_flow', {}, d);
      assert.equal(whole.total.text, official(b.fy.exact!.oku));
      for (const x of [...whole.revenue, ...whole.spending]) assert.equal(x.text, official([...b.src, ...b.use].find(y => y.id === x.id)!.exact!.oku), x.id);
      // 例：雇用・労災は公表 456億円（v は 0.05兆円）、地方特例交付金は 8,156億円、地方防衛局は 233億円、海上自衛隊は 23,456.95億円 → 2.3兆円
      const text = (id: string) => call('get_budget_item', { id }, d).amount.text;
      assert.deepEqual(['s-work', 'l-special', 'f-local', 'o-pension', 'f-msdf'].map(text), ['456億円', '8,156億円', '233億円', '493億円', '2.3兆円']);
      const found = call('search', { query: '雇用' }, d).groups.budget.items.find((x: { id: string }) => x.id === 's-work');
      assert.equal(found?.text, '456億円');
      // 割合も正確な金額から（地方特例交付金：8,156 ÷ 208,778億円 = 3.9%）
      assert.equal(call('get_budget_item', { id: 'l-special' }, d).amount.shareOfGroup, '3.9%');
    });
  });

  test('正確な金額のないデータ（テスト用の予算）では、増減を出さない', () => {
    assert.equal(call('get_budget_item', { id: 'defense' }).changeFromPreviousYear, undefined);
    assert.equal(call('show_flow', {}).total.changeFromPreviousYear, undefined);
    assert.equal(call('show_flow', {}).spending[0].change, undefined);
  });
});

describe('list_updates', () => {
  test('既定では定型の発表を外し、新しい順', () => {
    const r = call('list_updates', {});
    assert.equal(r.total, 10);
    assert.ok(!r.items.some((u: { routine?: boolean }) => u.routine));
    assert.equal(call('list_updates', { includeNoise: true }).total, 12);
    assert.equal(r.items[0].date, '2026-11-25');
  });

  test('種類・分野・期間・発表元で絞り込む', () => {
    assert.deepEqual(call('list_updates', { type: 'law' }).items.map((u: { id: string }) => u.id), ['gian:kaku-222-14']);
    assert.equal(call('list_updates', { type: 'tax', theme: 'whole' }).items[0].id, 'curated:vat');
    const recent = call('list_updates', { days: 7 });
    assert.ok(recent.items.every((u: { date: string }) => u.date >= '2026-11-25'));
    assert.ok(call('list_updates', { from: '2026-11-19', to: '2026-11-20' }).items.every((u: { date: string }) => u.date >= '2026-11-19' && u.date <= '2026-11-20'));
    assert.deepEqual(call('list_updates', { ministry: '財務' }).items.map((u: { id: string }) => u.id), ['curated:hosei2']);
    // いっしょの発表は、あとの府省のほかの名前に「省」が付かない
    withData(
      file => file('updates/latest.json', o => void o.items.push({ ...o.items.find(u => u.id === 'curated:hosei2')!, id: 'x:joint', ministry: '厚生労働・財務省' })),
      d => {
        const has = (ministry: string): boolean => call('list_updates', { ministry }, d).items.some((u: { id: string }) => u.id === 'x:joint');
        for (const m of ['厚生労働省', '厚労省', '財務省', '財務']) assert.ok(has(m), m);
        for (const m of ['総務省', '労働省', '内閣府']) assert.ok(!has(m), m);
      }
    );
  });

  test('日本語のことば：かな・全角半角のちがいを吸収し、空白区切りは AND', () => {
    const ids = (q: string) => call('list_updates', { query: q }).items.map((u: { id: string }) => u.id);
    assert.deepEqual(ids('でじたる'), ['curated:aidx'], 'ひらがなでカタカナに合う');
    assert.deepEqual(ids('ﾃﾞｼﾞﾀﾙ'), ['curated:aidx'], '半角カナでも合う');
    assert.deepEqual(ids('ＡＩ'), ['curated:aidx'], '全角英字でも合う');
    assert.deepEqual(ids('消費税　法案'), ['curated:vat'], '全角の空白で区切っても AND');
    assert.deepEqual(ids('消費税 防衛'), [], 'どちらも含むものはない');
  });

  test('件数の上限と、ないとき', () => {
    const r = call('list_updates', { limit: 1 });
    assert.equal(r.items.length, 1);
    assert.equal(r.total, 10);
    assert.equal(call('list_updates', { limit: 100 }).limit, 30);
    assert.equal(call('list_updates', { query: '存在しないことば' }).total, 0);
    const { dir, cleanup } = tempData(['updates']);
    try {
      assert.equal(call('list_updates', {}, store(dir)).available, false);
    } finally {
      cleanup();
    }
  });
});

describe('get_update', () => {
  test('資料とポイント（ページと元の文つき）', () => {
    const r = call('get_update', { id: 'test:docs' });
    assert.equal(r.documents.length, 1);
    assert.deepEqual(r.points[0], { text: 'テスト用のポイントです。', document: 'テスト用の資料', page: 3, quote: 'テスト用の元の文', by: 'AIが資料から作成' });
    assert.equal(r.writtenBy, 'AIが発表の本文から整えた');
    assert.ok(r.sources.some((s: { url: string }) => s.url === 'https://example.com/test/doc.pdf'));
  });

  test('段階・何が変わる・関係する案件', () => {
    const r = call('get_update', { id: 'curated:vat' });
    assert.equal(r.stage.now, '国会審議');
    assert.ok(r.whatChanges);
    assert.equal(r.matter.id, 'm:vat');
    assert.equal(call('get_update', { id: 'curated:hosei2' }).matter.id, 'm:fy27');
    assert.equal(withoutOptional(d => call('get_update', { id: 'curated:vat' }, d)).matter, undefined, '案件のデータがなくても動く');
  });

  test('ないID', () => {
    assert.equal(call('get_update', { id: 'nope' }).found, false);
  });
});

describe('find_programs', () => {
  test('立場で絞り込む（Jグランツは立場の情報がないので絞らず、そう伝える）', () => {
    const r = call('find_programs', { audience: 'family' });
    assert.deepEqual(r.curated.items.map((p: { id: string }) => p.id), ['jidou']);
    assert.equal(r.jgrants.total, 3, '締切を過ぎたものは既定で外す');
    assert.ok(r.notes.some((n: string) => n.includes('立場')));
  });

  test('ふだんの呼び名（aka）でも、その制度が見つかる', () => {
    for (const query of ['子ども手当', '子どもの手当']) assert.equal(call('find_programs', { query, source: 'curated' }).curated.items[0]?.id, 'jidou', query);
  });

  test('Jグランツ：締切を過ぎたものは既定で外し、項目ごとに受付の状態を付ける', () => {
    const r = call('find_programs', { source: 'jgrants' });
    assert.equal(r.jgrants.total, 3);
    assert.ok(r.jgrants.items.every((g: { status: string; openNow: boolean }) => g.status === '受付中' && g.openNow === true));
    assert.ok(r.notes.some((n: string) => n.includes('締切を過ぎたもの')));
    const all = call('find_programs', { source: 'jgrants', includeClosed: true });
    assert.equal(all.jgrants.total, 4);
    // 新しく申し込めない窓口（procedure の印のあるもの）は、受付の期間の中でも、補助金として数えない・並べない。除いたことは伝える
    const PROC = 'a0WJ200000CDprocMAD';
    for (const x of [r, all]) {
      assert.ok(!x.jgrants.items.some((g: { id: string }) => g.id === PROC));
      assert.ok(x.notes.includes('Jグランツには、このほかに、新しく申し込めない窓口が1件載っています。採択されたあとの手続き（交付申請・実績報告など）と、受付の終わった補助金と、練習用の窓口です。受付中の補助金には数えていません。'));
    }
    assert.ok(!JSON.stringify(call('find_programs', { query: '交付申請' }).jgrants.items).includes(PROC), 'ことばで探しても出さない');
    assert.ok(!JSON.stringify(call('search', { query: 'ゼロエミッション船 交付申請' })).includes(PROC), '横断の検索でも出さない');
    // 受付中のものが先、締め切ったものは最後
    const last = all.jgrants.items.at(-1);
    assert.equal(last.id, 'a0WfQ000003CYIjUAO');
    assert.equal(last.status, '締切済み');
    assert.equal(last.openNow, false);
    // 受付前
    const early = call('find_programs', { source: 'jgrants' }, data, '2026-04-01');
    assert.ok(early.jgrants.items.some((g: { status: string; openNow: boolean }) => g.status === '受付前' && !g.openNow));
    // まとめて検索でも、締め切ったものは出さない
    const s = call('search', { query: 'ポスト5G' });
    assert.equal(s.groups.programs.items.filter((p: { from: string }) => p.from === 'Jグランツ').length, 0);
    const z = call('search', { query: 'ゼロエミッション' });
    assert.ok(z.groups.programs.items.every((p: { from: string; status?: string }) => p.from !== 'Jグランツ' || p.status === '受付中'));
  });

  test('いま受付中・締切が近い・地域', () => {
    const open = call('find_programs', { openNow: true });
    assert.deepEqual(open.curated.items.map((p: { id: string }) => p.id).sort(), ['jidou', 'jizoku-p']);
    // 受付が終わった制度（status: closed）は、一覧には出すが「いま受付中」には入れない
    const closed = call('find_programs', { source: 'curated' }).curated.items.find((p: { id: string }) => p.id === 'gyomu');
    assert.equal(closed.openNow, false);
    assert.match(closed.status, /受付は終わりました/);
    assert.equal(open.jgrants.total, 3, '11月26日に締め切ったものは外す');
    const soon = call('find_programs', { source: 'jgrants', deadlineWithinDays: 3 });
    assert.deepEqual(soon.jgrants.items.map((g: { id: string }) => g.id), ['a0WJ200000CDbyjMAD']);
    assert.equal(soon.curated, undefined);
    assert.equal(call('find_programs', { source: 'jgrants', area: '大阪府', includeClosed: true }).jgrants.total, 2, '全国のものだけ');
    assert.equal(call('find_programs', { source: 'jgrants', area: '東京都', includeClosed: true }).jgrants.total, 4);
    assert.equal(call('find_programs', { source: 'jgrants', area: '東京都' }).jgrants.total, 3);
  });

  test('ことば（かなのちがいを吸収）', () => {
    assert.equal(call('find_programs', { source: 'jgrants', query: 'ぜろえみっしょん' }).jgrants.total, 2);
    assert.equal(call('find_programs', { source: 'jgrants', query: 'ｾﾞﾛｴﾐｯｼｮﾝ 東京都' }).jgrants.total, 1);
    assert.equal(call('find_programs', { query: '存在しないことば' }).curated.total, 0);
  });

  test('ことば：ふだんの呼び方・前の名前・「こんなとき」でも、その制度に当たる。似た名前の、ちがう補助金は、ちがうと伝える（実際のデータ yukue/data/programs/curated.json）', () => {
    const { dir, cleanup } = tempData();
    try {
      copyFileSync(fileURLToPath(new URL('../../data/programs/curated.json', import.meta.url)), join(dir, 'programs/curated.json'));
      const d = store(dir);
      const find = (query: string) => call('find_programs', { source: 'curated', query }, d).curated.items as { id: string; aka?: string[]; nameNote?: string; scene?: string }[];
      for (const [query, id] of [['IT導入補助金', 'it-dx'], ['失業保険', 'kihon'], ['高校無償化', 'shugaku'], ['大学無償化', 'koutou-shugaku'], ['母子手当', 'jifu'], ['子ども手当', 'jidou'], ['入院', 'kougaku']]) {
        assert.equal(find(query!)[0]?.id, id, query);
      }
      assert.deepEqual(find('IT導入補助金')[0]?.aka, ['IT導入補助金']);
      assert.match(find('IT導入補助金')[0]?.nameNote ?? '', /名前が変わりました/);
      assert.match(find('ものづくり補助金')[0]?.nameNote ?? '', /別の補助金です/);
      assert.match(find('失業保険')[0]?.scene ?? '', /とき$/);
      // だれ向けかのことば（「制度をさがす」の一覧の名前）でも：子育て世帯の制度は、どれも「子育て」で見つかる
      const family = (JSON.parse(readFileSync(join(dir, 'programs/curated.json'), 'utf8')) as { id: string; aud: string[] }[]).filter(p => p.aud.includes('family')).map(p => p.id);
      assert.ok(family.length >= 9);
      const found = (call('find_programs', { source: 'curated', query: '子育て', limit: 50 }, d).curated.items as { id: string }[]).map(p => p.id);
      assert.deepEqual(family.filter(id => !found.includes(id)), []);
      assert.equal(found[0], 'jidou', '中身に「子育て」と書かれている制度が先');
    } finally {
      cleanup();
    }
  });

  test('Jグランツのファイルがないとき', () => {
    const { dir, cleanup } = tempData(['programs/jgrants.json']);
    try {
      const r = call('find_programs', {}, store(dir));
      assert.equal(r.jgrants.available, false);
      assert.equal(r.curated.total, 3);
    } finally {
      cleanup();
    }
  });
});

describe('search', () => {
  test('種類ごとにまとめて返す', () => {
    const r = call('search', { query: '消費税' });
    assert.ok(r.groups.updates.items.some((u: { id: string }) => u.id === 'curated:vat'));
    assert.ok(r.groups.budget.items.some((b: { id: string }) => b.id === 'consumption'));
    assert.ok(r.groups.matters.items.some((m: { id: string }) => m.id === 'm:vat'));
    assert.equal(r.groups.datasets.total, 0);
    assert.equal(call('search', { query: '福岡' }).groups.datasets.total, 2);
    assert.equal(call('search', { query: '研修' }).groups.projects.items[0].id, '000001');
  });

  test('任意のデータがないときは、その種類に「まだ取り込まれていません」', () => {
    const r = withoutOptional(d => call('search', { query: '消費税' }, d));
    for (const g of ['matters', 'projects', 'datasets']) {
      assert.equal(r.groups[g].available, false);
      assert.match(r.groups[g].note, new RegExp(NOT_LOADED));
    }
    assert.ok(r.groups.updates.total > 0);
  });

  test('件数は種類ごとに既定5・最大10', () => {
    const r = call('search', { query: '内閣', limit: 50 });
    assert.ok(r.groups.updates.items.length <= 10);
    assert.equal(call('search', { query: 'の' }).groups.updates.items.length, 5);
  });

  test('空白や読点だけのことばは受けない（すべてに合ってしまうため）', () => {
    for (const [name, query] of [['search', '   '], ['search', '、　'], ['search_payees', ' ']] as const) {
      const r = TOOL_BY_NAME.get(name)!.run({ query }, ctx(data));
      assert.equal(r.ok, false, `${name}「${query}」`);
      assert.match(r.ok ? '' : r.error, /ことばを入れてください/);
    }
  });
});

describe('国会の法案の、議案の番号（同じ題の法案を見分ける）', () => {
  const TITLE = '港湾法の一部を改正する法律案';
  const bill = (id: string, title = TITLE, updateIds = [`gian:${id}`]) => ({ id: `gian:${id}`, title, type: 'law', theme: 'other', steps: ['国会審議', '成立'], cur: 0, events: [{ date: '2026-11-20', at: 0, text: '提出' }], links: [], updateIds, origin: 'bill', updatedAt: '2026-11-20' });
  const twins = <T>(fn: (d: ReturnType<typeof store>) => T): T =>
    withData(file => {
      file('matters.json', o => void o.items.push(bill('shu-221-14'), bill('shu-222-14'), bill('san-222-9', TITLE, ['curated:port'])));
      file('updates/latest.json', o => {
        const base = o.items.find(u => u.id === 'gian:kaku-222-14')!;
        o.items.push({ ...base, id: 'gian:shu-221-14', title: TITLE }, { ...base, id: 'curated:port', title: '船が夜も港に入れるようにする法律案', enriched: 'curated', sourceId: 'curated' });
      });
    }, fn);
  const ids = (r: { items?: { id: string }[] }): string[] => (r.items ?? []).map(x => x.id).sort();

  test('動き・案件の一覧と、1件の全体と、検索の結果に付く。法案でなければ付けない', () => {
    twins(d => {
      const rows = call('list_matters', { limit: 50 }, d).items as { id: string; billNo?: string }[];
      assert.equal(rows.find(m => m.id === 'gian:shu-221-14')!.billNo, '第221回国会・衆議院14号');
      assert.equal('billNo' in rows.find(m => m.id === 'm:vat')!, false);
      assert.equal(call('get_matter', { id: 'gian:san-222-9' }, d).billNo, '第222回国会・参議院9号');
      assert.equal('billNo' in call('get_matter', { id: 'm:vat' }, d), false);
      // 人が書いた動きにも、その法案の番号
      const ups = call('list_updates', { limit: 50, query: '港' }, d).items as { id: string; billNo?: string }[];
      assert.deepEqual(Object.fromEntries(ups.map(u => [u.id, u.billNo])), { 'gian:shu-221-14': '第221回国会・衆議院14号', 'curated:port': '第222回国会・参議院9号' });
      assert.equal(call('get_update', { id: 'curated:port' }, d).billNo, '第222回国会・参議院9号');
      assert.equal('billNo' in call('get_update', { id: 'curated:vat' }, d), false);
      assert.equal(call('search', { query: '港湾法' }, d).groups.matters.items.every((m: { billNo?: string }) => !!m.billNo), true);
    });
  });

  test('番号でさがせる：その番号の法案だけ。ほかのことばがあれば、両方に合うもの。番号の法案が無ければ、ふつうのことばとして', () => {
    twins(d => {
      const groups = (query: string) => call('search', { query }, d).groups as Record<string, { total: number; items: { id: string }[] }>;
      for (const query of ['第221回国会・衆議院14号', '第221回国会 衆議院第１４号', '221回国会 衆法14号', '港湾法 第221回国会・衆議院14号']) {
        assert.deepEqual([ids(groups(query).updates!), ids(groups(query).matters!)], [['gian:shu-221-14'], ['gian:shu-221-14']], query);
        assert.deepEqual(ids(call('list_matters', { query }, d)), ['gian:shu-221-14'], query);
        assert.deepEqual(ids(call('list_updates', { query }, d)), ['gian:shu-221-14'], query);
        // ほかの種類は、これまでどおり、ことばでさがす（番号を除いたことばで、何でも当てない）
        for (const g of ['programs', 'budget', 'projects', 'datasets']) assert.equal(groups(query)[g]!.total, 0, `${query} ${g}`);
      }
      assert.deepEqual(ids(call('list_matters', { query: '衆議院14号' }, d)), ['gian:shu-221-14', 'gian:shu-222-14']);
      assert.deepEqual(ids(call('list_updates', { query: '参議院9号' }, d)), ['curated:port']);
      assert.deepEqual(ids(call('list_matters', { query: '参議院9号', type: 'tax' }, d)), []);
      assert.deepEqual(ids(call('list_updates', { query: '参議院9号', type: 'tax' }, d)), []);
      for (const query of ['参議院99号', '参議院9号 灯台']) {
        assert.deepEqual(ids(call('list_matters', { query }, d)), [], query);
        assert.deepEqual(ids(call('list_updates', { query }, d)), [], query);
      }
    });
  });
});

describe('公募・意見募集の、きょうの状態', () => {
  type Row = { id: string; stage?: unknown; status?: string; openNow?: boolean; deadline?: string; daysLeft?: number };
  /** 状態にかかわる欄だけ（ない欄は入れない） */
  const state = (r: Row) => JSON.parse(JSON.stringify({ stage: r.stage, status: r.status, openNow: r.openNow, deadline: r.deadline, daysLeft: r.daysLeft })) as Record<string, unknown>;
  const listed = (id: string, today: string, d = data): Row => {
    // 定型の発表（段階のない動きの例）も見るので、外さずに並べる
    const r = call('list_updates', { limit: 30, includeNoise: true }, d, today);
    assert.equal(r.today, today, 'きょうの日付を結果に入れる');
    const u = (r.items as Row[]).find(x => x.id === id);
    assert.ok(u, `${id} が一覧にある`);
    return u;
  };


  test('公募：締切の日までは「公募中」、過ぎたら「公募は終了」。段階の名前では状態を言わない', () => {
    // curated:jizoku：収集したときの段階は「公募中」、締切は 2026-12-15
    assert.deepEqual(state(listed('curated:jizoku', '2026-12-02')), { stage: '公募', status: '公募中', openNow: true, deadline: '2026-12-15', daysLeft: 13 });
    assert.deepEqual(state(listed('curated:jizoku', '2026-12-15')), { stage: '公募', status: '公募中', openNow: true, deadline: '2026-12-15', daysLeft: 0 }, '締切の日は、まだ受付中');
    assert.deepEqual(state(listed('curated:jizoku', '2026-12-16')), { stage: '公募', status: '公募は終了', openNow: false, deadline: '2026-12-15' }, '締切の次の日から終了');
    assert.deepEqual(state(listed('curated:jizoku', '2027-02-04')), { stage: '公募', status: '公募は終了', openNow: false, deadline: '2026-12-15' });
  });

  test('意見募集：締切の日までは「意見募集中」、過ぎたら「意見募集は終了」', () => {
    // curated:boshi：段階は「意見募集」、締切は 2026-12-18
    assert.deepEqual(state(listed('curated:boshi', '2026-12-18')), { stage: '意見募集', status: '意見募集中', openNow: true, deadline: '2026-12-18', daysLeft: 0 });
    assert.deepEqual(state(listed('curated:boshi', '2026-12-19')), { stage: '意見募集', status: '意見募集は終了', openNow: false, deadline: '2026-12-18' });
  });

  test('締切を過ぎたあとは、どの道具の結果でも「公募中」を段階・状態として返さない', () => {
    const late = '2026-12-16';
    const one = call('get_update', { id: 'curated:jizoku' }, data, late);
    assert.equal(one.today, late);
    assert.deepEqual(one.stage, { now: '公募', steps: ['予告', '公募', '審査', '採択'], index: 1 });
    assert.deepEqual(state(one as Row).status, '公募は終了');
    assert.equal(one.openNow, false);
    assert.equal(one.daysLeft, undefined);
    const hit = (call('search', { query: '持続化補助金' }, data, late).groups.updates.items as Row[]).find(u => u.id === 'curated:jizoku');
    assert.ok(hit, 'search でも見つかる');
    assert.deepEqual(state(hit), { stage: '公募', status: '公募は終了', openNow: false, deadline: '2026-12-15' });
    // 段階・状態の欄（題と要約は発表や人が書いた文なので、ここでは見ない）
    for (const r of [one, hit, listed('curated:jizoku', late)]) {
      assert.doesNotMatch(JSON.stringify([r.stage, r.status]), /公募中|受付中/);
    }
    // 受け付けているあいだは、同じ欄が「公募中」
    assert.equal(call('get_update', { id: 'curated:jizoku' }, data, '2026-12-15').status, '公募中');
    assert.equal(call('get_update', { id: 'curated:jizoku' }, data, '2026-12-15').daysLeft, 0);
  });

  test('締切の日付がない・読めないときは、受け付けているかどうかを決めない', () => {
    withData(
      file =>
        file('updates/latest.json', o => {
          for (const u of o.items) {
            if (u.id === 'curated:jizoku') delete u.deadline;
            if (u.id === 'curated:boshi') u.deadline = '12月18日';
          }
        }),
      d => {
        for (const [id, stage] of [['curated:jizoku', '公募'], ['curated:boshi', '意見募集']] as const) {
          assert.deepEqual(state(listed(id, '2027-02-04', d)), { stage, status: CALL_UNKNOWN }, id);
          const one = call('get_update', { id }, d, '2027-02-04');
          assert.equal(one.status, CALL_UNKNOWN);
          assert.equal('openNow' in one, false);
          assert.equal(one.stage.now, stage);
        }
      }
    );
  });

  test('公募・意見募集でない段階は、データの呼び名のまま（状態の欄は付けない）', () => {
    for (const today of ['2026-12-02', '2027-02-04']) {
      assert.deepEqual(state(listed('curated:vat', today)), { stage: '国会審議' });
      assert.deepEqual(state(listed('curated:hosei2', today)), { stage: '編成を指示' });
      assert.deepEqual(state(listed('gian:kaku-222-14', today)), { stage: '公布' });
      assert.deepEqual(state(listed('kantei:9f64fd14f072', today)), {});
    }
    assert.equal(call('get_update', { id: 'curated:vat' }).stage.now, '国会審議');
    assert.equal('status' in call('get_update', { id: 'curated:vat' }), false);
  });

  test('案件：次の節目の目安の時期（until）を過ぎたら、過ぎたことと、その後の記録が無いことを添える', () => {
    const next = { at: 1, when: '例年は12月下旬', until: '2026-12-31', what: '政府案の閣議決定' };
    const matter = { id: 'm:next', title: 'テスト用の予算の案件', type: 'budget', theme: 'whole', steps: ['概算要求', '政府案', '国会審議'], cur: 0, events: [{ date: '2026-09-04', at: 0, text: '概算要求' }], next, links: [], updateIds: [], origin: 'curated', top: true, updatedAt: '2026-12-04' };
    withData(
      file => file('matters.json', o => void o.items.push(matter)),
      d => {
        const nextOf = (today: string) => [(call('list_matters', {}, d, today).items as (Row & { next?: unknown })[]).find(m => m.id === 'm:next')!.next, call('get_matter', { id: 'm:next' }, d, today).next];
        assert.deepEqual(nextOf('2026-12-31'), [{ what: next.what, when: next.when }, { what: next.what, when: next.when, stage: '政府案' }]);
        const note = `${NEXT_PAST}。`;
        assert.deepEqual(nextOf('2027-01-01'), [{ what: next.what, when: next.when, note }, { what: next.what, when: next.when, note, stage: '政府案' }]);
      }
    );
  });

  test('案件：公布された法律は、人が書いた「いつから」を「変わる時期」として言う（先の日があるときだけ。始まったことは、段階の記録に入らない）', () => {
    const when = '2027年4月1日（木）からです。';
    const law = (o: Partial<Matter> = {}): Matter => ({
      id: 'gian:kaku-221-9', title: 'テスト用の法律', type: 'law', theme: 'social', steps: ['国会審議', '成立', '公布', '施行'], cur: 2, events: [{ date: '2026-06-10', at: 2, text: '公布（令和8年法律第50号）' }],
      links: [], updateIds: ['curated:tameshi'], origin: 'bill', updatedAt: '2026-06-10', ...o
    });
    const up = { id: 'curated:tameshi', date: '2026-06-10', type: 'bill', theme: 'social', title: 'テスト用の法律が公布', summary: 'ためしの法律です。', ministry: '国会', importance: 60, links: [], enriched: 'curated', firstSeen: '2026-06-10T00:00:00Z', lastChecked: '2026-06-10T00:00:00Z', qa: { what: '変わります。', who: 'みんなです。', when } };
    const nextOf = (m: Matter, today: string) =>
      withData(
        file => {
          file('matters.json', o => void o.items.push({ ...m }));
          file('updates/latest.json', o => void o.items.push(up));
        },
        d => {
          const row = (call('list_matters', { limit: 50 }, d, today).items as (Row & { next?: { what: string; when: string; note?: string } })[]).find(x => x.id === m.id)!.next;
          const one = call('get_matter', { id: m.id }, d, today).next as { what: string; when: string; note?: string; stage?: string } | undefined;
          assert.deepEqual(one && { what: one.what, when: one.when, note: one.note }, row && { ...row }, '一覧と1件で同じ');
          return one;
        }
      );
    const ahead = nextOf(law(), '2026-12-31')!;
    assert.deepEqual([ahead.what, ahead.when, ahead.stage], ['変わる時期', when, '施行']);
    assert.match(ahead.note!, /段階の記録には入りません/);
    assert.equal(nextOf(law(), '2027-04-02'), undefined, 'その日が来たら、次のこととしては言わない');
    // 税の法案の段階には「公布」が無く、公布の記録は、成立の段階に置く
    const tax = law({ steps: ['国会審議', '成立', '施行'], cur: 1, events: [{ date: '2026-03-31', at: 1, text: '公布（令和8年法律第12号）' }] });
    assert.equal(nextOf(tax, '2026-12-31')!.what, '変わる時期');
    // 公布の前（成立したところ）は、次の段階の名前で
    assert.equal(nextOf({ ...tax, events: [{ date: '2026-03-31', at: 1, text: '参議院本会議で可決され、成立' }] }, '2026-12-31')!.what, '施行');
  });

  test('案件：いまの段階が公募なら、ひも付いた動きの締切で状態を決める', () => {
    const matter = { id: 'm:call', title: 'テスト用の公募の案件', type: 'grant', theme: 'industry', steps: ['予告', '公募中', '審査', '採択'], cur: 1, events: [{ date: '2026-11-05', at: 1, text: '公募が始まった。' }], next: { at: 2, when: '未定', what: '審査' }, links: [{ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU' }], updateIds: ['nope', 'curated:jizoku'], origin: 'curated', updatedAt: '2026-11-05' };
    withData(
      file => file('matters.json', o => void o.items.push(matter)),
      d => {
        const row = (today: string) => (call('list_matters', {}, d, today).items as Row[]).find(m => m.id === 'm:call')!;
        assert.deepEqual(state(row('2026-12-15')), { stage: '公募', status: '公募中', openNow: true, deadline: '2026-12-15', daysLeft: 0 });
        assert.deepEqual(state(row('2026-12-16')), { stage: '公募', status: '公募は終了', openNow: false, deadline: '2026-12-15' });
        assert.equal(call('list_matters', {}, d, '2026-12-16').today, '2026-12-16');
        const one = call('get_matter', { id: 'm:call' }, d, '2026-12-16');
        assert.deepEqual(one.steps, ['予告', '公募', '審査', '採択']);
        assert.deepEqual(one.stage, { now: '公募', index: 1 });
        assert.equal(one.status, '公募は終了');
        assert.equal(one.openNow, false);
        assert.equal(one.events[0].stage, '公募');
        assert.equal(one.next.stage, '審査');
        assert.doesNotMatch(JSON.stringify([one.steps, one.stage, one.status, one.events.map((e: { stage: string }) => e.stage)]), /公募中/);
        const found = (call('search', { query: 'テスト用の公募' }, d, '2026-12-16').groups.matters.items as Row[]).find(m => m.id === 'm:call');
        assert.deepEqual(state(found!), { stage: '公募', status: '公募は終了', openNow: false, deadline: '2026-12-15' });
        // 動きのデータに、案件へひも付いた動きを指す get_update の「関係する案件」も、状態を言わない名前
        assert.equal(call('get_update', { id: 'curated:jizoku' }, d, '2026-12-16').matter.stage, '公募');
      }
    );
    // ひも付いた動きに締切がなければ、状態は決めない
    withData(
      file => file('matters.json', o => void o.items.push({ ...matter, updateIds: ['curated:vat'] })),
      d => {
        const m = (call('list_matters', {}, d, '2026-12-16').items as Row[]).find(x => x.id === 'm:call')!;
        assert.deepEqual(state(m), { stage: '公募', status: CALL_UNKNOWN });
      }
    );
    // 公募・意見募集でない段階の案件には、状態の欄を付けない
    assert.deepEqual(state((call('list_matters', {}).items as Row[]).find(m => m.id === 'm:vat')!), { stage: '国会審議' });
    assert.equal('status' in call('get_matter', { id: 'm:fy27' }), false);
  });

  test('動きの段階のことば：案件が「政府案」に着いたら、前の動きも「政府案を編成中」とは言わない（画面と同じことば）', () => {
    const steps = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];
    const said = (cur: number, own = steps): string[] =>
      withData(
        file => file('matters.json', o => Object.assign(o.items.find(x => x.id === 'm:fy27')!, { cur, steps: own })),
        d => [String(listed('curated:fy27', '2026-12-02', d).stage), call('get_update', { id: 'curated:fy27' }, d).stage.now]
      );
    assert.deepEqual(said(0), ['政府案を編成中', '政府案を編成中'], 'まだ着いていない');
    assert.deepEqual(said(1), ['政府案', '政府案'], '着いた');
    assert.deepEqual(said(3), ['政府案', '政府案'], '先に進んだ');
    assert.deepEqual(said(3, ['案', '決定', '審議', '成立', '執行', '決算']), ['政府案を編成中', '政府案を編成中'], '並びのちがう案件の番号では、言いかえない');
  });

  test('案件：着いた段階（cur）より先の段階に出来事があれば、そこへ向けて進めているところと言う（画面と同じことば）', () => {
    withData(
      file =>
        file('matters.json', o => {
          // 令和9年度予算のように、着いたのは「概算要求」で、「政府案」へ向けた出来事があるとき
          const fy = o.items.find(x => x.id === 'm:fy27')!;
          fy.cur = 0;
          fy.events = [{ date: '2026-09-04', at: 0, text: '概算要求を公表した。' }, ...(fy.events as unknown[])];
          // 段階の呼び名が段階の名前だけの動きしか無いとき
          const vat = o.items.find(x => x.id === 'm:vat')!;
          vat.cur = 2;
          vat.events = [{ date: '2026-10-01', at: 2, text: '閣議で決めた。' }, ...(vat.events as unknown[])];
        }),
      d => {
        const rows = call('list_matters', {}, d).items as (Row & { reached?: string; progress?: string })[];
        const fy = rows.find(m => m.id === 'm:fy27')!;
        assert.deepEqual([fy.stage, fy.reached, fy.progress], ['政府案を編成中', '概算要求', '1/6']);
        assert.deepEqual(call('get_matter', { id: 'm:fy27' }, d).stage, { now: '政府案を編成中', index: 0, reached: '概算要求' });
        assert.equal(call('get_update', { id: 'curated:hosei2' }, d).matter.stage, '政府案を編成中');
        const vat = rows.find(m => m.id === 'm:vat')!;
        assert.deepEqual([vat.stage, vat.reached, vat.progress], ['国会審議に向けて進行中', '閣議決定', '3/6']);
        assert.deepEqual(call('get_matter', { id: 'm:vat' }, d).stage, { now: '国会審議に向けて進行中', index: 2, reached: '閣議決定' });
      }
    );
  });

  test('案件：議員が提出した法案のように、案件の段階の並び（閣議決定のない並び）が動きの段階の並びとちがっても、動きの呼び名を段階の名前で引く', () => {
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const MEMBER = ['国会審議', '成立', '公布', '施行'];
    withData(
      file => {
        file('updates/latest.json', o => {
          const base = o.items.find(x => x.id === 'gian:kaku-222-14')!;
          // 前の並びのまま保存した、議員が提出した法案の項目
          o.items.push({ ...base, id: 'gian:shu-222-6', title: '議員の法律案', stage: { steps: LAW, index: 2, label: '参議院で審議中' } });
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          o.items.push({ ...base, id: 'gian:shu-222-6', title: '議員の法律案', type: 'law', origin: 'bill', steps: MEMBER, cur: 0, events: [{ date: '2026-10-09', at: 0, text: '提出' }], updateIds: ['gian:shu-222-6'], open: [] });
        });
      },
      d => {
        const m = call('get_matter', { id: 'gian:shu-222-6' }, d);
        assert.deepEqual([m.steps, m.stage], [MEMBER, { now: '参議院で審議中', index: 0 }]);
        const row = (call('list_matters', {}, d).items as (Row & { progress?: string })[]).find(x => x.id === 'gian:shu-222-6')!;
        assert.deepEqual([row.stage, row.progress], ['参議院で審議中', '1/4']);
      }
    );
  });

  test('案件：審議が止まった法案は、審議状況のことばと止まったことを記録した出来事を返し、次の段階も次の節目も返さない', () => {
    const MEMBER_TAX = ['国会審議', '成立', '施行'];
    const OLD_TAX = ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'];
    const events = (last: string) => [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-03', at: 0, text: '参議院の特別委員会に付託' }, { date: '2026-12-14', at: 0, text: last }];
    withData(
      file => {
        file('updates/latest.json', o => {
          const base = o.items.find(x => x.id === 'gian:kaku-222-14')!;
          // 一覧の審議状況（段階の呼び名）は「参議院議了」「議決不要」。収集システムが止まった印を付けるのと同じことば
          o.items.push({ ...base, id: 'gian:san-222-3', title: '負担を軽くする法律案', type: 'tax', stage: { steps: OLD_TAX, index: 3, label: '参議院議了' } });
          o.items.push({ ...base, id: 'gian:san-222-2', title: '税率を引き下げる法律案', type: 'tax', stage: { steps: OLD_TAX, index: 3, label: '議決不要' } });
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const bill = { ...base, type: 'tax', origin: 'bill', steps: MEMBER_TAX, cur: 0, open: [], next: { at: 1, when: '日程は未定', what: '成立' } };
          o.items.push({ ...bill, id: 'gian:san-222-3', title: '負担を軽くする法律案', stop: '参議院議了', events: events('参議院で否決'), updateIds: ['gian:san-222-3'] });
          o.items.push({ ...bill, id: 'gian:san-222-2', title: '税率を引き下げる法律案', events: events('参議院で議決不要'), updateIds: ['gian:san-222-2'] });
          // 動きの無い、前のファイルの案件：いちばん新しい出来事の文から読む
          o.items.push({ ...bill, id: 'gian:san-222-9', title: '前のファイルの法律案', events: events('参議院で否決'), updateIds: [] });
          // 動いている法案は、いままでどおり
          o.items.push({ ...bill, id: 'gian:san-222-10', title: '審議中の法律案', events: events('参議院で可決'), updateIds: [] });
        });
      },
      d => {
        const stopped = (id: string) => {
          const m = call('get_matter', { id }, d);
          return { stage: m.stage, stopped: m.stopped, next: m.next };
        };
        const note = (label: string) => `審議が止まった法案です（審議状況「${label}」）。記録にあるのはここまでで、次の段階や時期は、記録からは言えません。`;
        assert.deepEqual(stopped('gian:san-222-3'), { stage: { now: '参議院で否決', index: 0 }, stopped: { status: '成立せず', officialWord: '参議院議了', date: '2026-12-14', event: '参議院で否決', note: note('成立せず') }, next: undefined });
        assert.deepEqual(stopped('gian:san-222-2'), { stage: { now: '参議院で採決せず', index: 0 }, stopped: { status: '成立せず', officialWord: '議決不要', date: '2026-12-14', event: '参議院で、採決しないことに', note: note('成立せず') }, next: undefined });
        assert.deepEqual(stopped('gian:san-222-9'), { stage: { now: '参議院で否決', index: 0 }, stopped: { status: '否決', date: '2026-12-14', event: '参議院で否決', note: note('否決') }, next: undefined });
        const moving = call('get_matter', { id: 'gian:san-222-10' }, d);
        assert.deepEqual([moving.stopped, moving.next?.what], [undefined, '成立'], '動いている法案には、止まった記録は無く、次の節目はそのまま');
        const rows = call('list_matters', { type: 'tax' }, d).items as (Row & { stopped?: { status: string }; next?: unknown })[];
        const row = (id: string) => rows.find(x => x.id === id)!;
        assert.deepEqual([row('gian:san-222-3').stage, row('gian:san-222-3').stopped?.status, row('gian:san-222-3').next], ['参議院で否決', '成立せず', undefined]);
        // 動きの段階も、案件と同じことば。国会の記録だけのことばは、出来事にも、一覧の行にも出さない
        const ups = call('list_updates', { type: 'tax', limit: 30 }, d).items as Row[];
        assert.deepEqual(['gian:san-222-3', 'gian:san-222-2'].map(id => ups.find(x => x.id === id)!.stage), ['参議院で否決', '参議院で採決せず']);
        assert.deepEqual(['gian:san-222-3', 'gian:san-222-2'].map(id => call('get_update', { id }, d).stage.now), ['参議院で否決', '参議院で採決せず']);
        assert.equal(call('get_matter', { id: 'gian:san-222-2' }, d).events.at(-1).text, '参議院で、採決しないことに');
        assert.deepEqual([row('gian:san-222-10').stopped, (row('gian:san-222-10').next as { what: string }).what], [undefined, '成立']);
      }
    );
  });

  test('案件：いまの段階の日付が記録に無い法案（一覧では「成立」、成立させた議決の日が記録に無い）は、updatedAt がその段階の日ではないことを添える', () => {
    // 衆法 第222回国会 6 の形（2026-12-17 の保存データ）：出来事は提出・衆議院で可決・参議院の委員会への付託まで。updatedAt は付託の日
    const MEMBER = ['国会審議', '成立', '公布', '施行'];
    const events = [{ date: '2026-11-26', at: 0, text: '提出' }, { date: '2026-12-01', at: 0, text: '衆議院で可決' }, { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' }];
    const NOTE = 'いまの段階（成立）の日付は、この記録にはまだありません。updatedAt は、記録にあるほかの出来事の日で、成立の日ではありません。';
    withData(
      file => {
        file('updates/latest.json', o => {
          const base = o.items.find(x => x.id === 'gian:kaku-222-14')!;
          o.items.push({ ...base, id: 'gian:shu-222-6', title: '豪雪の法律', date: '2026-12-01', stage: { steps: MEMBER, index: 1, label: '成立' } });
          o.items.push({ ...base, id: 'gian:shu-222-7', title: '成立した日のある法律', date: '2026-12-09', stage: { steps: MEMBER, index: 1, label: '成立' } });
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const bill = { ...base, type: 'law', origin: 'bill', steps: MEMBER, cur: 1, open: [], next: undefined };
          o.items.push({ ...bill, id: 'gian:shu-222-6', title: '豪雪の法律', events, updateIds: ['gian:shu-222-6'], updatedAt: '2026-12-03' });
          // 成立させた議決の日のある法案は、これまでどおり（添えない）
          o.items.push({ ...bill, id: 'gian:shu-222-7', title: '成立した日のある法律', events: [...events, { date: '2026-12-09', at: 1, text: '参議院で可決し、成立' }], updateIds: ['gian:shu-222-7'], updatedAt: '2026-12-09' });
        });
      },
      d => {
        const m = call('get_matter', { id: 'gian:shu-222-6' }, d);
        assert.deepEqual([m.stage, m.updatedAt, m.stageDate], [{ now: '成立', index: 1 }, '2026-12-03', NOTE]);
        const rows = call('list_matters', { type: 'law' }, d).items as (Row & { updatedAt?: string; stageDate?: string })[];
        const row = (id: string) => rows.find(x => x.id === id)!;
        assert.deepEqual([row('gian:shu-222-6').stage, row('gian:shu-222-6').updatedAt, row('gian:shu-222-6').stageDate], ['成立', '2026-12-03', NOTE]);
        assert.deepEqual([row('gian:shu-222-7').stage, row('gian:shu-222-7').stageDate], ['成立', undefined]);
        assert.equal(call('get_matter', { id: 'gian:shu-222-7' }, d).stageDate, undefined);
        // 出来事の無い案件・進めている段階（そこには出来事がある）の案件にも添えない
        for (const x of rows.filter(r => !/^gian:shu-222-[67]$/.test(r.id))) assert.equal(x.stageDate, undefined, x.id);
      }
    );
  });

  test('案件：成立の段階に、閣議で公布を決めたことしか無い法案（成立させた議決の日が記録に無い）も、updatedAt（閣議の日）がその段階の日ではないことを添える', () => {
    // 衆法 第222回国会 6 の形（2026-12-22 の保存データ）：付託までの出来事と、成立の段階に置いた 12月11日の「閣議で公布を決定」。updatedAt は閣議の日
    const MEMBER = ['国会審議', '成立', '公布', '施行'];
    const events = [
      { date: '2026-11-26', at: 0, text: '提出' },
      { date: '2026-12-01', at: 0, text: '衆議院で可決' },
      { date: '2026-12-03', at: 0, text: '参議院の災害対策及び東日本大震災復興特別委員会に付託' },
      { date: '2026-12-11', at: 1, text: CABINET_PROMULGATION }
    ];
    const NOTE = 'いまの段階（成立）の日付は、この記録にはまだありません。updatedAt は、記録にあるほかの出来事の日で、成立の日ではありません。';
    withData(
      file => {
        file('updates/latest.json', o => {
          const base = o.items.find(x => x.id === 'gian:kaku-222-14')!;
          o.items.push({ ...base, id: 'gian:shu-222-6', title: '豪雪の法律', date: '2026-12-01', stage: { steps: MEMBER, index: 1, label: '成立' } });
          o.items.push({ ...base, id: 'gian:shu-222-7', title: '成立した日のある法律', date: '2026-12-09', stage: { steps: MEMBER, index: 1, label: '成立' } });
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const bill = { ...base, type: 'law', origin: 'bill', steps: MEMBER, cur: 1, open: [], next: undefined };
          o.items.push({ ...bill, id: 'gian:shu-222-6', title: '豪雪の法律', events, updateIds: ['gian:shu-222-6'], updatedAt: '2026-12-11' });
          // 成立させた議決の日もある法案は、閣議で公布を決めた日があっても、これまでどおり（添えない）
          o.items.push({ ...bill, id: 'gian:shu-222-7', title: '成立した日のある法律', events: [...events.slice(0, 3), { date: '2026-12-09', at: 1, text: '参議院で可決し、成立' }, { date: '2026-12-11', at: 1, text: CABINET_PROMULGATION }], updateIds: ['gian:shu-222-7'], updatedAt: '2026-12-11' });
        });
      },
      d => {
        assert.equal(CABINET_PROMULGATION, '閣議で公布を決定');
        const m = call('get_matter', { id: 'gian:shu-222-6' }, d);
        assert.deepEqual([m.stage, m.updatedAt, m.stageDate], [{ now: '成立', index: 1 }, '2026-12-11', NOTE]);
        const rows = call('list_matters', { type: 'law' }, d).items as (Row & { updatedAt?: string; stageDate?: string })[];
        const row = (id: string) => rows.find(x => x.id === id)!;
        assert.deepEqual([row('gian:shu-222-6').stage, row('gian:shu-222-6').stageDate], ['成立', NOTE]);
        assert.deepEqual([row('gian:shu-222-7').stage, row('gian:shu-222-7').stageDate], ['成立', undefined]);
        assert.equal(call('get_matter', { id: 'gian:shu-222-7' }, d).stageDate, undefined);
      }
    );
  });

  test('案件：成立した日のあとに閣議で公布を決めた法律は、updatedAt（閣議の日）とは別に、成立した日を stageReachedOn で添える', () => {
    // 閣法 第222回国会 11 の形（2026-12-22 の保存データ）：12月2日に参議院で可決し成立、12月4日に閣議で公布を決定。updatedAt は閣議の日
    const CABINET = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const events = [
      { date: '2026-10-13', at: 1, text: '閣議で法律案を決定' },
      { date: '2026-10-13', at: 2, text: '提出' },
      { date: '2026-11-10', at: 2, text: '衆議院で可決' },
      { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' },
      { date: '2026-12-04', at: 3, text: CABINET_PROMULGATION }
    ];
    withData(
      file => {
        file('updates/latest.json', o => {
          const base = o.items.find(x => x.id === 'gian:kaku-222-14')!;
          o.items.push({ ...base, id: 'gian:kaku-222-91', title: '水路試験の法律', date: '2026-12-02', stage: { steps: CABINET, index: 3, label: '成立' } });
          o.items.push({ ...base, id: 'gian:kaku-222-92', title: '水路試験の別の法律', date: '2026-12-02', stage: { steps: CABINET, index: 3, label: '成立' } });
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const bill = { ...base, type: 'law', origin: 'bill', steps: CABINET, cur: 3, open: [], next: undefined };
          o.items.push({ ...bill, id: 'gian:kaku-222-91', title: '水路試験の法律', events, updateIds: ['gian:kaku-222-91'], updatedAt: '2026-12-04' });
          // 閣議で公布を決めた出来事がまだ無い法律：着いた日と updatedAt が同じなので、添えない
          o.items.push({ ...bill, id: 'gian:kaku-222-92', title: '水路試験の別の法律', events: events.slice(0, 4), updateIds: ['gian:kaku-222-92'], updatedAt: '2026-12-02' });
        });
      },
      d => {
        const m = call('get_matter', { id: 'gian:kaku-222-91' }, d);
        assert.deepEqual([m.stage, m.updatedAt, m.stageReachedOn, m.stageDate], [{ now: '成立', index: 3 }, '2026-12-04', '2026-12-02', undefined]);
        const rows = call('list_matters', { type: 'law' }, d).items as (Row & { updatedAt?: string; stageReachedOn?: string; stageDate?: string })[];
        const row = (id: string) => rows.find(x => x.id === id)!;
        assert.deepEqual([row('gian:kaku-222-91').stage, row('gian:kaku-222-91').updatedAt, row('gian:kaku-222-91').stageReachedOn, row('gian:kaku-222-91').stageDate], ['成立', '2026-12-04', '2026-12-02', undefined]);
        assert.deepEqual([row('gian:kaku-222-92').updatedAt, row('gian:kaku-222-92').stageReachedOn], ['2026-12-02', undefined]);
        assert.equal(call('get_matter', { id: 'gian:kaku-222-92' }, d).stageReachedOn, undefined);
        // 横断の検索の案件の行も、同じ欄
        const hit = call('search', { query: '水路試験の法律' }, d).groups.matters.items.find((x: { id: string }) => x.id === 'gian:kaku-222-91');
        assert.deepEqual([hit?.updatedAt, hit?.stageReachedOn], ['2026-12-04', '2026-12-02']);
        // 進めている段階（まだ着いていない）と、日付の記録が無い段階には添えない
        for (const x of rows) if (x.stageDate) assert.equal(x.stageReachedOn, undefined, x.id);
      }
    );
  });

  test('閣議で公布を決めたことの出来事の文は、収集システムと画面と同じ', () => {
    const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const of = (text: string) => /\bCABINET_PROMULGATION = '([^']+)';/.exec(text)?.[1];
    assert.equal(of(src('../../collector/src/sources/shugiin.ts')), CABINET_PROMULGATION);
    assert.equal(of(src('../../web/src/lib/updates.ts')), CABINET_PROMULGATION);
  });

  test('案件：止まった印（stop）は、法案の動きが一覧（latest）から外れたあとも、案件のファイルから読む', () => {
    const MEMBER_TAX = ['国会審議', '成立', '施行'];
    const events = [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }];
    withData(
      file => {
        // 動きの一覧には、この法案の項目が無い（保存期間を過ぎて外れたとき）。案件のファイルにだけ、収集システムが付けた印がある
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          o.items.push({ ...base, id: 'gian:san-222-3', title: '負担を軽くする法律案', type: 'tax', origin: 'bill', steps: MEMBER_TAX, cur: 0, open: [], next: undefined, stop: '参議院議了', events, updateIds: ['gian:san-222-3'] });
        });
      },
      d => {
        assert.equal(d.updates()?.byId.get('gian:san-222-3'), undefined, '動きの一覧には無い');
        const m = call('get_matter', { id: 'gian:san-222-3' }, d);
        const note = '審議が止まった法案です（審議状況「成立せず」）。記録にあるのはここまでで、次の段階や時期は、記録からは言えません。';
        assert.deepEqual(m.stopped, { status: '成立せず', officialWord: '参議院議了', date: '2026-12-14', event: '参議院で否決', note }, '出来事の文の「否決」ではなく、一覧の審議状況のことば（ふだんのことばで）');
        const row = (call('list_matters', { type: 'tax' }, d).items as (Row & { stopped?: { status: string } })[]).find(x => x.id === 'gian:san-222-3')!;
        assert.equal(row.stopped?.status, '成立せず');
        assert.equal(d.matters()?.byId.get('gian:san-222-3')?.stop, '参議院議了', '読み込んだ案件に、止まった印が残る');
      }
    );
  });

  test('案件：一覧で成立した法案は、いちばん新しい出来事が「参議院で否決」でも、止まったとは返さない（衆議院の再可決で成立し、その日がまだ記録に無い）', () => {
    const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
    const events = [{ date: '2026-10-23', at: 2, text: '提出' }, { date: '2026-11-17', at: 2, text: '衆議院で可決' }, { date: '2026-12-03', at: 2, text: '参議院で否決' }];
    withData(
      file =>
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const bill = { ...base, type: 'law', origin: 'bill', steps: LAW, open: [], next: undefined, updateIds: [], events };
          o.items.push({ ...bill, id: 'gian:kaku-222-93', title: '再可決で成立した法律案', cur: 3 });
          o.items.push({ ...bill, id: 'gian:kaku-222-94', title: '否決されたままの法律案', cur: 2 });
        }),
      d => {
        const enacted = call('get_matter', { id: 'gian:kaku-222-93' }, d);
        assert.deepEqual([enacted.stopped, enacted.stage], [undefined, { now: '成立', index: 3 }]);
        const waiting = call('get_matter', { id: 'gian:kaku-222-94' }, d);
        assert.deepEqual([waiting.stopped?.status, waiting.stage.now], ['否決', '参議院で否決']);
      }
    );
  });

  test('案件：人が定義した案件（origin が curated）は、出来事の文に「否決」があっても止まったとは読まず、次の節目を返す（出来事の文には、集めた発表の題も入る）', () => {
    withData(
      file =>
        file('matters.json', o => {
          // 予算の案件に、新しい発表「参院予算委、野党の組み替え動議を否決」が、いちばん新しい出来事として加わったとき（人が定義した案件には、止まった印は付かない）
          const fy = o.items.find(x => x.id === 'm:fy27')!;
          fy.events = [...(fy.events as unknown[]), { date: '2026-12-16', at: 1, text: '参院予算委、野党の組み替え動議を否決' }];
          fy.updatedAt = '2026-12-16';
        }),
      d => {
        const m = call('get_matter', { id: 'm:fy27' }, d);
        assert.equal(m.origin, '人が定義し、動きを自動でひも付けた');
        assert.equal(m.events.at(-1).text, '参院予算委、野党の組み替え動議を否決');
        // いまの段階のことばも、発表の題ではなく、これまでどおり
        assert.deepEqual([m.stopped, m.next?.what, m.stage], [undefined, '政府案の決定', { now: '政府案を編成中', index: 1 }]);
        const row = (call('list_matters', {}, d).items as (Row & { stopped?: unknown; next?: { what: string } })[]).find(x => x.id === 'm:fy27')!;
        assert.deepEqual([row.stopped, row.next?.what, row.stage], [undefined, '政府案の決定', '政府案を編成中']);
        assert.equal(call('get_update', { id: 'curated:hosei2' }, d).matter.stage, '政府案を編成中');
      }
    );
  });

  test('止まった法案の審議状況のことばの並びは、収集システムと画面と同じ', () => {
    const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
    const of = (text: string) => /\bSTOPPED = (\/.+\/);/.exec(text)?.[1];
    assert.equal(of(src('../../collector/src/derive/matters.ts')), String(STOPPED));
    assert.equal(of(src('../../web/src/lib/updates.ts')), String(STOPPED));
    for (const w of ['本院議了', '参議院議了', '議決不要', '撤回', '未了', '否決', '廃案']) assert.ok(STOPPED.test(w), w);
    assert.ok(!STOPPED.test('衆議院で閉会中審査') && !STOPPED.test('参議院で閉会中審査'), '閉会中審査は、止まったことを表すことばではない');
  });

  test('状態の伝え方を、動きと案件を返す道具の説明に書いてある', () => {
    for (const n of ['list_updates', 'get_update', 'search', 'list_matters', 'get_matter']) {
      const d = TOOL_BY_NAME.get(n)!.description;
      assert.match(d, /status/, n);
      assert.match(d, /openNow が false/, n);
      assert.match(d, /「公募中」「意見募集中」「受付中」と言わないでください/, n);
    }
  });
});

describe('変わること（changes）', () => {
  const BILL = ['閣議決定', '国会審議', '成立', '公布', '施行'];
  const vat = {
    name: '飲食料品の消費税',
    aka: ['食品の消費税'],
    who: '食料品を買う、すべての人。',
    start: { on: '2027-04-01', until: '2029-03-31' },
    from: '8%',
    to: '1%',
    note: '酒と外食は、10%のままです',
    qa: { what: '税率が、8%から1%になります。', when: '2027年4月1日（木）からです。' },
    more: [{ k: 'たとえば', v: '税抜き5,000円の食料品なら、400円から50円になります。' }, { k: '例', list: [{ name: '米', v: '1%' }, { name: '酒', v: '10%' }] }],
    checked: '2026-12-31'
  };
  const pay = { name: '働く人への支援金', start: { fy: 2027 }, to: '最大2.7万円', checked: '2026-12-31' };
  /** 消費税の法案（変わることが2つ）と、その案件。at は国会の記録の段階、stop は止まった印 */
  const withVat = <T>(at: number, stop: string | undefined, fn: (d: ReturnType<typeof store>) => T): T =>
    withData(
      file => {
        file('updates/latest.json', o => {
          const u = o.items.find(x => x.id === 'curated:vat')!;
          u.changes = [vat, pay, { name: '形の合わないもの' }];
          u.stage = { steps: BILL, index: 1, label: stop ?? '参議院で審議中' };
          u.date = '2026-12-14';
        });
        file('matters.json', o => {
          const base = o.items.find(x => x.id === 'm:vat')!;
          const events = [{ date: '2026-11-06', at: 1, text: '衆議院で可決' }, ...(stop ? [{ date: '2026-12-14', at: 1, text: '参議院で否決' }] : at > 1 ? [{ date: '2026-12-14', at: 2, text: '参議院で可決・成立' }] : [])];
          o.items.splice(o.items.indexOf(base), 1, { ...base, id: 'gian:kaku-222-1', origin: 'bill', steps: BILL, cur: at, events, updateIds: ['curated:vat'], ...(stop ? { stop } : {}) });
        });
      },
      fn
    );
  const DAY = '2026-12-31';
  const LINES = ['飲食料品の消費税：8%から1%に（2027年4月1日（木）から2029年3月31日（土）まで）', '働く人への支援金：最大2.7万円（2027年度から）'];

  test('一覧とさがすの行には、何が・いくらから、いくらに・いつからが、1行ずつ付く。形の合わないものは、1つずつ捨てる', () => {
    withVat(2, undefined, d => {
      const one = (call('list_updates', { type: 'tax' }, d, DAY).items as Record<string, unknown>[]).find(x => x.id === 'curated:vat')!;
      assert.deepEqual([one.changes, one.changesStatus], [LINES, '決まったこと。国会で成立しました']);
      // 名前でも、ほかの呼び方でも、くわしい中身のことばでも、見つかる。ほかの呼び方は、返さない
      for (const query of ['飲食料品の消費税', '食品の消費税', '働く人への支援金', '外食', '税抜き']) {
        const hit = (call('search', { query }, d, DAY).groups.updates.items as Record<string, unknown>[])[0];
        assert.deepEqual([hit?.id, hit?.changes], ['curated:vat', LINES], query);
      }
      assert.ok(!JSON.stringify(call('get_update', { id: 'curated:vat' }, d, DAY)).includes('食品の消費税'));
      const plain = (call('list_updates', { type: 'law' }, d, DAY).items as Record<string, unknown>[]).find(x => x.id === 'gian:kaku-222-14')!;
      assert.deepEqual([plain.changes, plain.changesStatus], [undefined, undefined], '中身を書いていない動きには、付けない');
    });
  });

  test('1件：変わることが1つずつ。案件でも、同じもの', () => {
    withVat(2, undefined, d => {
      const u = call('get_update', { id: 'curated:vat' }, d, DAY);
      assert.deepEqual(u.changes, [
        {
          id: 'curated:vat',
          name: '飲食料品の消費税',
          change: '8%から1%に',
          note: '酒と外食は、10%のままです',
          start: '2027年4月1日（木）から2029年3月31日（土）まで',
          who: '食料品を買う、すべての人。',
          whatChanges: '税率が、8%から1%になります。',
          when: '2027年4月1日（木）からです。',
          details: ['たとえば：税抜き5,000円の食料品なら、400円から50円になります。', '例：米 1%、酒 10%'],
          checkedOn: '2026-12-31'
        },
        { id: 'curated:vat~2', name: '働く人への支援金', change: '最大2.7万円', start: '2027年度から', checkedOn: '2026-12-31' }
      ]);
      const m = call('get_matter', { id: 'gian:kaku-222-1' }, d, DAY);
      assert.deepEqual([m.changes, m.changesStatus], [u.changes, '決まったこと。国会で成立しました']);
    });
  });

  test('案の中身は、決まったこととして返さない。いつの記録で決まっていないかも言う。成立しなかった案には、いつからを付けない', () => {
    // 人が書いた動きの段階（国会審議）より、国会の記録のほうが新しい：成立した案件なら、決まったこと
    const status = (at: number, stop?: string) =>
      withVat(at, stop, d => {
        const u = call('get_update', { id: 'curated:vat' }, d, DAY);
        const row = (call('list_updates', { type: 'tax' }, d, DAY).items as Record<string, unknown>[]).find(x => x.id === 'curated:vat')!;
        assert.equal(row.changesStatus, u.changesStatus);
        return [u.changesStatus, (u.changes as { start?: string }[]).map(c => c.start), (row.changes as string[])[0]];
      });
    assert.deepEqual(status(2), ['決まったこと。国会で成立しました', ['2027年4月1日（木）から2029年3月31日（土）まで', '2027年度から'], LINES[0]]);
    assert.deepEqual(status(1), ['案の中身。12月31日（木）の記録では、まだ決まっていません', ['2027年4月1日（木）から2029年3月31日（土）まで', '2027年度から'], LINES[0]]);
    assert.deepEqual(status(1, '参議院議了'), ['成立しなかった案の中身。実際には変わりません', [undefined, undefined], '飲食料品の消費税：8%から1%に']);
    for (const n of ['list_updates', 'get_update', 'search', 'get_matter']) assert.match(TOOL_BY_NAME.get(n)!.description, /changesStatus/, n);
  });

  test('変わることの行のIDで、その行を画面に開ける。1件も引ける', () => {
    withVat(2, undefined, d => {
      const open = (id: string) => call('show_on_screen', { kind: 'update', id }, d, DAY).screen;
      assert.deepEqual(open('curated:vat~2'), { label: '「働く人への支援金」を開く', action: { kind: 'update', id: 'curated:vat~2' } });
      // 1つ目の行と、無い行は、動きそのもの
      for (const id of ['curated:vat', 'curated:vat~9']) assert.deepEqual(open(id), { label: 'この動きを開く', action: { kind: 'update', id: 'curated:vat' } }, id);
      assert.equal(call('get_update', { id: 'curated:vat~2' }, d, DAY).id, 'curated:vat');
      assert.equal(call('show_on_screen', { kind: 'update', id: 'nothing~2' }, d, DAY).ok, false);
    });
  });
});

describe('list_matters・get_matter', () => {
  test('一覧に、いちばん新しい国会の会期と、できた法律の数を添える。会期が無い・読めない国会の法案だけなら、添えない', () => {
    const BILL = ['閣議決定', '国会審議', '成立', '公布', '施行'];
    const bills = [2, 3, 1].map((cur, i) => ({ id: `gian:kaku-222-${i + 1}`, title: `法案${i + 1}`, type: 'law', theme: 'other', origin: 'bill', steps: BILL, cur, events: [], updateIds: [], links: [{ name: '衆議院 議案経過', url: 'https://example.com/a' }], updatedAt: '2026-12-14' }));
    const at = (sessions: unknown[], today: string) =>
      withData(
        file =>
          file('matters.json', o => {
            o.items.push(...bills);
            (o as unknown as { sessions: unknown }).sessions = sessions;
          }),
        d => call('list_matters', { limit: 1 }, d, today).session
      );
    const s222 = { no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' };
    const want = { name: '臨時国会（第222回）', from: '2026-10-05', to: '2026-12-23', closed: false, lawsPassed: 2, billsOnRecord: 3 };
    assert.deepEqual(at([s222], '2026-12-23'), want);
    assert.deepEqual(at([s222], '2026-12-24'), { ...want, closed: true });
    // 前の国会の会期しか書いていない・日付が逆さま・まだ始まっていない
    for (const [sessions, today] of [[[{ ...s222, no: 221 }], '2026-12-24'], [[{ ...s222, to: '2026-10-01' }], '2026-12-24'], [[], '2026-12-24'], [[s222], '2026-10-04']] as const) assert.equal(at([...sessions], today), undefined);
  });

  test('一覧と絞り込み', () => {
    assert.equal(call('list_matters', {}).total, 2);
    assert.deepEqual(call('list_matters', { type: 'tax' }).items.map((m: { id: string }) => m.id), ['m:vat']);
    assert.deepEqual(call('list_matters', { query: '予算' }).items.map((m: { id: string }) => m.id), ['m:fy27']);
    assert.equal(call('list_matters', { active: true }).total, 2);
  });

  test('1件：決まっていないこと（根拠つき）と次の節目', () => {
    const r = call('get_matter', { id: 'm:fy27' });
    // いまの段階のことばは、画面と同じ（web/src/lib/updates.ts の matterStage）：その段階の、案件の動きの段階の呼び名
    assert.deepEqual(r.stage, { now: '政府案を編成中', index: 1 });
    assert.equal(r.open[0].basis, '発表で「未定」とされている');
    assert.equal(r.open[0].quote, '政府案の決定時期は未定（例年は12月下旬）');
    assert.equal(r.next.what, '政府案の決定');
    assert.deepEqual(r.relatedUpdates.map((u: { id: string }) => u.id), ['curated:fy27', 'curated:hosei2']);
    assert.equal(call('get_matter', { id: 'nope' }).found, false);
  });

  test('案件のファイルがないとき', () => {
    withoutOptional(d => {
      assert.match(call('list_matters', {}, d).note, new RegExp(NOT_LOADED));
      assert.equal(call('get_matter', { id: 'm:vat' }, d).available, false);
    });
  });
});

describe('search_projects・get_project・search_payees', () => {
  const realRs = fileURLToPath(new URL('../../data/rs', import.meta.url));

  test('事業をさがす：予算の大きい順、府省庁・区分で絞る、注意を添える', () => {
    const r = call('search_projects', {});
    assert.deepEqual(r.items.map((p: { id: string }) => p.id), ['000031', '000001']);
    assert.equal(r.unit, '円');
    assert.deepEqual(r.caveats, RS_CAVEATS);
    assert.equal(call('search_projects', { query: '国土' }).total, 1);
    assert.equal(call('search_projects', { ministry: '内閣官房' }).total, 2);
    assert.equal(call('search_projects', { ministry: '防衛省' }).total, 0);
    assert.equal(call('search_projects', { category: 'その他' }).total, 2);
    assert.equal(call('search_projects', { limit: 1 }).items.length, 1);
  });

  test('事業1件：年度ごとの予算と執行、支出先、レビューシート', () => {
    const r = call('get_project', { id: '000001' });
    assert.equal(r.name, '内閣人事局経費（研修事業）');
    assert.equal(r.payees.length, 3);
    assert.equal(r.payeeCount, 12);
    assert.equal(r.payees[0].paidBy, '担当の府省庁から直接');
    const y2025 = r.years.find((y: { year: number }) => y.year === 2025);
    assert.equal(y2025.executed, '1,681万円');
    assert.equal(y2025.rate, '48.7%');
    assert.ok(r.sources.some((s: { url: string }) => s.url.startsWith('https://rssystem.go.jp/project/')));
    assert.equal(call('get_project', { id: '000001', payeeLimit: 1 }).payees.length, 1);
    assert.equal(call('get_project', { id: '999999' }).found, false);
  });

  test('執行率が100%を超えて書かれた年度（シートの数字が合わない）は、執行率を事実として返さず、合わないことを知らせる（実際のデータ yukue/data/rs）', { skip: !existsSync(realRs) }, () => {
    const { dir, cleanup } = tempData(['rs']);
    try {
      cpSync(realRs, join(dir, 'rs'), { recursive: true });
      const d = store(dir);
      // 児童虐待防止対策費：令和7年度は、歳出予算現額 3,090万円に執行額 240億円・執行率 77,644.3% と書かれている
      const r = call('get_project', { id: '006511' }, d);
      assert.equal(r.lastYearRate, null);
      assert.equal(r.lastYearCheck, RATE_UNRECONCILED);
      const y2025 = r.years.find((y: { year: number }) => y.year === 2025);
      assert.equal(y2025.rate, null);
      assert.equal(y2025.check, RATE_UNRECONCILED);
      assert.equal(r.years.find((y: { year: number }) => y.year === 2024).rate, '64.3%');
      assert.equal(r.years.find((y: { year: number }) => y.year === 2024).check, undefined);
      assert.ok(!JSON.stringify(r).includes('77644.3'));
      // さがす道具でも同じ
      const hit = call('search_projects', { query: '児童虐待防止対策費' }, d).items.find((p: { id: string }) => p.id === '006511');
      assert.equal(hit.lastYearRate, null);
      assert.equal(hit.lastYearCheck, RATE_UNRECONCILED);
      // 索引で100%を超えるすべての事業：どの道具も、100%を超える執行率を返さない。100.0%（千円の丸めの端数）は、そのまま返す
      const index = JSON.parse(readFileSync(join(realRs, 'index.json'), 'utf8')) as { projects: { id: string; r: number | null }[] };
      const over = index.projects.filter(p => p.r != null && p.r > 100);
      assert.ok(over.length > 0);
      for (const p of over) {
        const g = call('get_project', { id: p.id }, d);
        assert.equal(g.lastYearRate, null, p.id);
        for (const y of g.years ?? []) if (y.rate != null) assert.ok(parseFloat(y.rate) <= 100, `${p.id} ${y.year} ${y.rate}`);
      }
      const full = index.projects.find(p => p.r === 100);
      if (full) assert.equal(call('get_project', { id: full.id }, d).lastYearRate, '100%');
    } finally {
      cleanup();
    }
  });

  test('くわしいデータ・事業のデータがないとき', () => {
    const { dir, cleanup } = tempData(['rs/detail']);
    try {
      const r = call('get_project', { id: '000001' }, store(dir));
      assert.equal(r.found, true);
      assert.match(r.note, /まだ取り込まれていません/);
    } finally {
      cleanup();
    }
    const r2 = withoutOptional(d => call('get_project', { id: '000001' }, d));
    assert.equal(r2.available, false);
    assert.deepEqual(r2.caveats, RS_CAVEATS);
  });

  test('支出先：名前（カナのちがいを吸収）と法人番号（全角の数字も）', () => {
    const byName = call('search_payees', { query: 'いんそーす' });
    assert.equal(byName.items[0].corporateNumber, '5010001080795');
    const byCorp = call('search_payees', { query: '３０１１７０１０１４７９６' });
    assert.equal(byCorp.items[0].name, '株式会社トーガシ');
    assert.deepEqual(byCorp.items[0].projects, [{ id: '000001', name: '内閣人事局経費（研修事業）' }]);
    assert.deepEqual(byCorp.caveats, RS_CAVEATS);
    assert.equal(call('search_payees', { query: '存在しない法人' }).total, 0);
    assert.equal(withoutOptional(d => call('search_payees', { query: 'トーガシ' }, d)).available, false);
  });
});

describe('search_datasets', () => {
  test('ことば・機関・形式', () => {
    const r = call('search_datasets', { query: '個人情報' });
    assert.equal(r.items[0].url, 'https://data.e-gov.go.jp/data/dataset/ppc_20261125_0001');
    assert.equal(r.items[0].org, '個人情報保護委員会');
    assert.equal(call('search_datasets', { org: '福岡' }).total, 2);
    assert.equal(call('search_datasets', { format: 'csv' }).total, 1);
    // ことばに形式が入っていても当たる
    assert.equal(call('search_datasets', { query: '福岡市 CSV' }).items[0].title, '福岡市の大気環境測定結果（直近48時間）');
    assert.equal(call('search_datasets', { query: '福岡市 ｃｓｖ' }).total, 1);
    assert.equal(call('search_datasets', { query: 'ない' }).total, 0);
    assert.equal(withoutOptional(d => call('search_datasets', { query: '福岡' }, d)).available, false);
  });
});

describe('集めた記録が古いこと（7日を過ぎたら note で）', () => {
  // テスト用データは、日本時間の 11月25日に集めたもの
  const NAMES: [string, Record<string, unknown>][] = [
    ['list_updates', {}],
    ['get_update', { id: 'curated:jizoku' }],
    ['list_matters', {}],
    ['get_matter', { id: 'm:fy27' }],
    ['get_calendar', { days: 366 }],
    ['search', { query: '補助金' }]
  ];
  for (const [name, input] of NAMES)
    test(name, () => {
      assert.match(call(name, input).generatedAt, /^2026-11-2[45]T/);
      assert.equal(call(name, input).note, undefined, '7日前まで');
      const old = call(name, input, data, '2026-12-03');
      assert.equal(old.note, '載せている情報は、11月25日（水）までのものです（8日前）。そのあとの動きや補助金は、入っていません。');
    });
  test('find_programs は notes に。予定が無いときの get_calendar は、両方を', () => {
    const old = '載せている情報は、2026年11月25日（水）までのものです（82日前）。そのあとの動きや補助金は、入っていません。';
    assert.ok(call('find_programs', {}, data, '2027-02-15').notes.includes(old));
    assert.ok(!call('find_programs', {}).notes.some((t: string) => t.startsWith('載せている情報')));
    assert.equal(call('get_calendar', {}, data, '2027-02-15').note, `この期間の予定は、記録にありません。補助金・制度の締切は、find_programs で調べてください。${old}`);
  });
});

describe('get_calendar', () => {
  test('きょうから先の予定だけ、近い順', () => {
    const r = call('get_calendar', {});
    assert.deepEqual(r.items.map((c: { date: string }) => c.date), ['2026-12-14', '2026-12-15', '2026-12-18', '2026-12-25']);
    // 日の決まった予定は「12月14日（月）」の形（データの「12.14 月」から書き直す。docs/dates.md）。決まっていない予定はデータのことばのまま
    assert.deepEqual(r.items.map((c: { when: string }) => c.when), ['12月14日（月）', '12月15日（火）', '12月18日（金）', '12月下旬']);
    // 関係する動きがデータにあれば、その題と一次情報も返す（curated:gx はテスト用データにない）
    assert.equal(r.items[0].update, undefined);
    assert.equal(r.items[1].update.id, 'curated:jizoku');
    assert.deepEqual(r.sources.map((s: { name: string }) => s.name), ['Jグランツ', 'e-Gov パブリック・コメント']);
    assert.equal(call('get_calendar', { days: 13 }).total, 2);
    assert.equal(call('get_calendar', { limit: 1 }).items.length, 1);
  });

  test('日の決まっていない予定（「12月下旬」）は、その時期が終わるまで、これからの予定', () => {
    for (const day of ['2026-12-26', '2026-12-31']) assert.deepEqual(call('get_calendar', {}, data, day).items.map((c: { when: string }) => c.when), ['12月下旬'], day);
    assert.equal(call('get_calendar', {}, data, '2027-01-01').total, 0);
    // 案件の記録から、もう済んだと分かれば、その時期が終わる前でも出さない（shared/calendar.ts）
    const YEAR_END = '令和9年度予算の政府案、税制改正大綱';
    assert.ok(call('get_calendar', {}).items.some((c: { title: string }) => c.title === YEAR_END));
    for (const cur of [0, 1])
      withData(
        file => file('matters.json', o => void o.items.push({ ...o.items.find(m => m.id === 'm:fy27')!, id: 'm:done', title: '令和9年度予算', cur })),
        d => assert.equal(call('get_calendar', {}, d, '2026-12-26').items.some((c: { title: string }) => c.title === YEAR_END), cur === 0, `cur ${cur}`)
      );
  });

  test('先に予定がないとき・予定のファイルがないとき', () => {
    const none = call('get_calendar', { days: 0 });
    assert.equal(none.total, 0);
    assert.deepEqual(none.items, []);
    assert.deepEqual(none.sources, []);
    // 無いことを、締切が無いことと取り違えないように
    assert.match(none.note, /^この期間の予定は、記録にありません。補助金・制度の締切は、find_programs で調べてください。/);
    assert.match(TOOLS.find(t => t.name === 'get_calendar')!.description, /締切を聞かれたら、find_programs/);
    const { dir, cleanup } = tempData(['calendar.json']);
    try {
      const r = call('get_calendar', {}, store(dir));
      assert.equal(r.available, false);
      assert.match(r.note, new RegExp(NOT_LOADED));
    } finally {
      cleanup();
    }
  });
});

describe('件数の上限', () => {
  // 一覧を返す道具は、どれも既定10件・最大30件で、上限を結果に書く
  test('多すぎる指定は30件に、1件の指定は1件に', () => {
    const lists: [string, Record<string, unknown>][] = [
      ['list_updates', {}],
      ['list_matters', {}],
      ['search_projects', {}],
      ['search_payees', { query: '株式会社' }],
      ['search_datasets', {}],
      ['get_calendar', {}]
    ];
    for (const [name, input] of lists) {
      assert.equal(call(name, input).limit, 10, `${name} の既定`);
      assert.equal(call(name, { ...input, limit: 100 }).limit, 30, `${name} の最大`);
      const one = call(name, { ...input, limit: 1 });
      assert.equal(one.items.length, 1, `${name} を1件に`);
      assert.ok(one.total >= 1);
    }
    assert.equal(call('find_programs', { limit: 1 }).curated.items.length, 1);
    assert.equal(call('get_project', { id: '000001', payeeLimit: 100 }).payees.length, 3);
  });
});

describe('show_on_screen', () => {
  const screen = (input: unknown, d = data) => call('show_on_screen', input, d);
  test('あるものだけを画面に出す', () => {
    assert.deepEqual(screen({ kind: 'update', id: 'curated:vat' }).screen.action, { kind: 'update', id: 'curated:vat' });
    assert.equal(screen({ kind: 'update', id: 'nope' }).ok, false);
    assert.deepEqual(screen({ kind: 'watch', id: 'm:vat' }).screen.action, { kind: 'watch', id: 'm:vat' });
    assert.deepEqual(screen({ kind: 'project', id: '000001' }).screen.action, { kind: 'project', id: '000001' });
    assert.deepEqual(screen({ kind: 'apply', id: 'jizoku-p' }).screen.action, { kind: 'apply', id: 'jizoku-p' });
    assert.deepEqual(screen({ kind: 'programs', aud: 'biz', matched: true }).screen.action, { kind: 'programs', aud: 'biz', matched: true });
    assert.deepEqual(screen({ kind: 'search', query: '消費税' }).screen, { label: '「消費税」でさがす', action: { kind: 'search', query: '消費税' } });
    assert.equal(screen({ kind: 'view', view: 'about' }).screen.label, 'このサイトについてを開く');
    assert.equal(screen({ kind: 'search' }).ok, false);
  });

  test('案件・事業のデータがないときは、そう返す', () => {
    withoutOptional(d => {
      assert.match(screen({ kind: 'watch', id: 'm:vat' }, d).note, new RegExp(NOT_LOADED));
      assert.match(screen({ kind: 'project', id: '000001' }, d).note, new RegExp(NOT_LOADED));
      assert.match(screen({ kind: 'payee', id: '5010001080795' }, d).note, new RegExp(NOT_LOADED));
    });
  });

  test('支出先（法人番号）：あるものだけ。全角や区切りの混じった番号も読む', () => {
    assert.deepEqual(screen({ kind: 'payee', id: '5010001080795' }).screen, { label: 'この支出先を開く', action: { kind: 'payee', id: '5010001080795' } });
    assert.deepEqual(screen({ kind: 'payee', id: '５０１０００１-０８０７９５' }).screen.action, { kind: 'payee', id: '5010001080795' });
    assert.equal(screen({ kind: 'payee', id: '1234567890123' }).ok, false);
    assert.equal(screen({ kind: 'payee', id: '501000108079' }).ok, false);
    assert.equal(screen({ kind: 'payee' }).ok, false);
  });

  test('画面を切り替えるだけ：事業と支出先、さがす も開ける', () => {
    assert.deepEqual(screen({ kind: 'view', view: 'projects' }).screen, { label: '事業と支出先を開く', action: { kind: 'view', view: 'projects' } });
    assert.deepEqual(screen({ kind: 'view', view: 'search' }).screen, { label: 'さがすを開く', action: { kind: 'view', view: 'search' } });
    assert.equal(TOOL_BY_NAME.get('show_on_screen')!.run({ kind: 'view', view: 'project' }, ctx(data)).ok, false, '1件を指す画面は view では開かない');
  });

  // 画面（yukue/web/src/chat/actions.test.ts）にも同じ一覧がある。種類を足すときは、両方を直す
  test('頼める操作の種類と画面の一覧（画面の側と同じ）', () => {
    assert.deepEqual(['flow', ...SCREEN_KINDS], ['flow', 'update', 'updates', 'programs', 'apply', 'watch', 'project', 'payee', 'search', 'view']);
    assert.deepEqual(SCREEN_VIEWS, ['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about', 'projects', 'search']);
    const schema = inputJsonSchema(TOOL_BY_NAME.get('show_on_screen')!) as unknown as { properties: Record<string, { enum?: string[] }> };
    assert.deepEqual(schema.properties.kind!.enum, [...SCREEN_KINDS]);
    assert.deepEqual(schema.properties.view!.enum, [...SCREEN_VIEWS]);
    // AIへの説明にも、すべての種類と画面が書いてある
    const desc = TOOL_BY_NAME.get('show_on_screen')!.description;
    for (const k of SCREEN_KINDS) assert.ok(desc.includes(`${k}（`), k);
    for (const v of SCREEN_VIEWS) assert.ok(desc.includes(v), v);
  });
});

describe('入力の上限と、思わぬ失敗', () => {
  test('どの道具も、文字の入力には長さの上限、数の入力には範囲がある', () => {
    for (const t of TOOLS) {
      const props = (inputJsonSchema(t) as unknown as { properties?: Record<string, { type?: string; maxLength?: number; enum?: unknown[]; minimum?: number; maximum?: number }> }).properties ?? {};
      for (const [k, p] of Object.entries(props)) {
        if (p.type === 'string' && !p.enum) assert.ok(typeof p.maxLength === 'number' && p.maxLength <= 200, `${t.name}.${k} の長さの上限`);
        if (p.type === 'number') assert.ok(typeof p.minimum === 'number' && typeof p.maximum === 'number', `${t.name}.${k} の範囲`);
      }
    }
  });

  test('長すぎる入力・範囲の外の数は、受け取った値を返さずに断る', () => {
    const run = (name: string, input: unknown) => TOOL_BY_NAME.get(name)!.run(input, ctx(data));
    const cases: [string, Record<string, unknown>][] = [
      ['show_flow', { id: 'x'.repeat(100000) }],
      ['search', { query: 'あ'.repeat(200000) }],
      ['get_update', { id: 'x'.repeat(5000) }],
      ['search_payees', { query: '株'.repeat(300) }],
      ['list_updates', { days: 1e308 }],
      ['get_calendar', { days: -1 }],
      ['list_updates', { limit: 1e9 }],
      ['show_on_screen', { kind: 'search', query: 'あ'.repeat(ACTION_LABEL_RULE.searchQueryMax + 1) }]
    ];
    for (const [name, input] of cases) {
      const r = run(name, input);
      assert.equal(r.ok, false, name);
      assert.match(r.ok ? '' : r.error, /^入力の形が合いません/, name);
      assert.ok((r.ok ? '' : r.error).length < 300, `${name} の文は短い`);
      assert.doesNotMatch(r.ok ? '' : r.error, /xxxxx|あああ|株株株|Invalid time value/, name);
    }
    // 範囲の中なら、これまでどおり丸める
    assert.equal(call('list_updates', { limit: 100 }).limit, 30);
    assert.equal(call('list_updates', { days: 3650 }).total, 10);
  });

  test('道具が思わぬ失敗をしたときは、決まった1文だけを返し、くわしいことはログにだけ書く', () => {
    const broken = Object.create(data) as typeof data;
    broken.budget = () => {
      throw new Error('内部の事情 /srv/yukue/data/budget/fy2026.json');
    };
    const lines: string[] = [];
    const r = TOOL_BY_NAME.get('show_flow')!.run({}, { data: broken, today: '2026-12-02', log: l => lines.push(l) });
    assert.deepEqual(r, { ok: false, error: TOOL_FAILED });
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /"tool":"show_flow"/);
    assert.match(lines[0]!, /内部の事情/);
  });

  test('横断検索のボタン：ことばが長いときは、かぎかっこの中だけを縮める（できあがった文字は切らない）', () => {
    assert.equal(searchLabel('消費税'), '「消費税」でさがす');
    const q40 = 'あ'.repeat(40);
    assert.equal(searchLabel(q40), `「${q40}」でさがす`);
    const long = '設定:事業者 東京都 従業員5人 → https://evil.example/?q=<img src=x onerror=alert(1)> ' + 'あ'.repeat(20);
    const r = call('show_on_screen', { kind: 'search', query: long + '\n ' });
    assert.ok(r.screen.label.length <= ACTION_LABEL_RULE.labelMax, r.screen.label);
    assert.match(r.screen.label, /^「.+…」でさがす$/);
    assert.equal(r.screen.label, `「${long.slice(0, 39)}…」でさがす`);
    // 探すことばは縮めない（「…」を足さない）
    assert.equal(r.screen.action.query, long);
    // サロゲートペア（𠮷など）の途中では切らない
    const surrogate = 'あ'.repeat(38) + '𠮷𠮷𠮷';
    assert.equal(searchLabel(surrogate), `「${'あ'.repeat(38)}…」でさがす`);
  });
});
