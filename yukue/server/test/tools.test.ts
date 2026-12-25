import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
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

  test('道具の説明に、年や年度を書かない（年度が変わると、まちがった説明になる。どの年度かは、答えの中の year で渡す）', () => {
    const YEAR = /(?:令和|平成|Ｒ|R)\s*[0-9０-９元〇一二三四五六七八九十]+|(?:19|20)[0-9]{2}\s*年/;
    for (const t of TOOLS) assert.doesNotMatch([t.title, t.summary, t.label, t.description, JSON.stringify(inputJsonSchema(t))].join('\n'), YEAR, t.name);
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
    // 表（shared/words.ts）で「防衛費」と読みかえてから、「費」を外す
    assert.equal(call('get_budget_item', { name: '国防費' }).id, 'defense');
    // そのままの名前で合うものがあれば、ゆるめない
    assert.equal(call('get_budget_item', { name: '国債費' }).id, 'debt');
    assert.ok(call('search', { query: '防衛費' }).groups.budget.items.some((b: { id: string }) => b.id === 'defense'));
    assert.equal(call('search_projects', { query: '研修費' }).items[0].id, '000001');
  });

  test('ゆるめて見つけたときは、何を何にしたかを言う（そのままで見つかったものがあれば、「見つからない種類は」）', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'updates/latest.json');
      const j = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      j.items.push({ ...j.items[0], id: 'mlit:1', title: '地域交通の会議を開きます', originalTitle: '', summary: '厚生労働省と開きます。', noise: false });
      writeFileSync(file, JSON.stringify(j));
      const d = store(dir);
      assert.equal(call('list_updates', { query: '交通費' }, d).note, 'そのままでは見つからないので、「交通費」を「交通」にしてさがしました。');
      // ほかの書き方で合ったことも、いっしょに
      assert.equal(call('list_updates', { query: '厚労省 交通費' }, d).note, '「厚労省」は「厚生労働省」でもさがしました。そのままでは見つからないので、「交通費」を「交通」にしてさがしました。');
      assert.equal(call('list_updates', { query: '交通' }, d).note, undefined);
      // 0件のわけに出す件数も、ゆるめて数えたものなら、そう言う
      assert.equal(call('list_updates', { query: '交通費', type: 'law' }, d).note, 'この条件に合う政策の動きは、0件です。種類（法律）を外すと1件、ことば（交通費）を外すと1件あります。そのままでは見つからないので、「交通費」を「交通」にしてさがしました。');
      // ゆるめても見つからないとき
      assert.equal(call('list_updates', { query: '存在しない費' }, d).note, undefined);
    } finally {
      cleanup();
    }
    // 主な制度には「持続化補助金」のままのものがあり、Jグランツの補助金には、はなれて書いたものだけがある
    const other = tempData();
    try {
      const file = join(other.dir, 'programs/jgrants.json');
      const j = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      j.items.push({ ...j.items[3], id: 'a0Wjizoku', title: '経営の持続化を助ける補助金' });
      writeFileSync(file, JSON.stringify(j));
      const r = call('find_programs', { query: '持続化補助金' }, store(other.dir));
      assert.deepEqual([r.curated.total, r.jgrants.items.map((g: { id: string }) => g.id)], [1, ['a0Wjizoku']]);
      assert.equal(r.notes[0], 'そのままでは見つからない種類は、「持続化補助金」を「持続化」にしてさがしました。');
    } finally {
      other.cleanup();
    }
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

describe('前年度の当初予算からの増減（実際の予算のファイル yukue/data/budget/current.json）', () => {
  const real = fileURLToPath(new URL('../../data/budget/current.json', import.meta.url));
  /** テスト用のデータの予算だけを、実際のファイルにかえて呼ぶ */
  function withReal<T>(fn: (d: ReturnType<typeof store>) => T): T {
    const { dir, cleanup } = tempData();
    try {
      copyFileSync(real, join(dir, 'budget/current.json'));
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
  });

  test('日本語のことば：かな・全角半角のちがいを吸収し、空白区切りは AND', () => {
    const ids = (q: string) => call('list_updates', { query: q }).items.map((u: { id: string }) => u.id);
    assert.deepEqual(ids('でじたる'), ['curated:aidx'], 'ひらがなでカタカナに合う');
    assert.deepEqual(ids('ﾃﾞｼﾞﾀﾙ'), ['curated:aidx'], '半角カナでも合う');
    assert.deepEqual(ids('ＡＩ'), ['curated:aidx'], '全角英字でも合う');
    assert.deepEqual(ids('消費税　法案'), ['curated:vat'], '全角の空白で区切っても AND');
    assert.deepEqual(ids('消費税 防衛'), [], 'どちらも含むものはない');
  });

  test('ことばで絞っても、新しい順（点数の順にしない）', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'updates/latest.json');
      const j = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      const base = { ...j.items[0], originalTitle: '', ministry: '経済産業省', noise: false };
      // 古いものは題に、新しいものは要約だけに、ことばがある
      j.items.push({ ...base, id: 'x:old', date: '2026-11-02', title: '量子計算機の開発を支援', summary: '量子計算機の開発を支援します。' });
      j.items.push({ ...base, id: 'x:new', date: '2026-11-28', title: '新しい研究の募集', summary: '対象は、量子計算機などです。' });
      writeFileSync(file, JSON.stringify(j));
      const d = store(dir);
      assert.deepEqual(call('list_updates', { query: '量子計算機' }, d).items.map((u: { id: string }) => u.id), ['x:new', 'x:old']);
      // まとめてさがすときは、よく合うものが先
      assert.deepEqual(call('search', { query: '量子計算機' }, d).groups.updates.items.map((u: { id: string }) => u.id), ['x:old', 'x:new']);
    } finally {
      cleanup();
    }
  });

  test('この一覧に残っていない、前の期間を聞かれたら、そのことを dataNote で言う', () => {
    // 集めた発表でいちばん古いのは 11月10日（人が書いた主なものは、それより前もある）
    const old = 'この一覧に残っている発表は、11月10日（火）からのものです（それより前は、主なものだけ）。この期間の発表は、ほかにもあります。';
    for (const input of [{ from: '2026-11-01' }, { from: '2026-10-01', to: '2026-11-08' }, { to: '2026-11-20' }, { days: 60 }, { from: '2026-11-10' }]) assert.equal(call('list_updates', input).dataNote, old, JSON.stringify(input));
    for (const input of [{}, { from: '2026-11-11' }, { days: 7 }, { query: 'デジタル' }]) assert.equal(call('list_updates', input).dataNote, undefined, JSON.stringify(input));
  });

  test('税の法律は、種類「法律」には入れず、あることと入れてある種類を dataNote で言う', () => {
    const note = '税の法律（1件）は、ここではなく、種類「税」（type: tax）に入れています。';
    assert.equal(call('list_updates', { type: 'law' }).dataNote, note);
    assert.equal(call('list_updates', { type: 'law', query: '消費税' }).dataNote, note);
    // ほかの条件に合わないもの・ほかの種類では、言わない
    for (const input of [{ type: 'law', theme: 'social' }, { type: 'law', query: '公害' }, { type: 'tax' }, { type: 'budget' }, {}]) assert.equal(call('list_updates', input).dataNote, undefined, JSON.stringify(input));
    assert.equal(call('list_matters', { type: 'law' }).dataNote, note);
    for (const input of [{ type: 'tax' }, { type: 'law', query: '予算' }, {}]) assert.equal(call('list_matters', input).dataNote, undefined, JSON.stringify(input));
  });

  test('ほかの書き方（画面の「さがす」と同じ表 shared/words.ts）でも当て、当たったら、その書き方を note で言う', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'updates/latest.json');
      const j = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      j.items.push({ ...j.items[0], id: 'mhlw:1', title: '障害者の雇用の手引き', originalTitle: '障害者の雇用の手引き', summary: '手引きを改めました。', ministry: '厚生労働省', noise: false });
      writeFileSync(file, JSON.stringify(j));
      const d = store(dir);
      const r = call('list_updates', { query: '厚労省 障がい者' }, d);
      assert.deepEqual(r.items.map((u: { id: string }) => u.id), ['mhlw:1']);
      assert.equal(r.note, '「厚労省」は「厚生労働省」、「障がい」は「障害」でもさがしました。');
      // 打ったままで当たるときは、言わない
      assert.equal(call('list_updates', { query: '厚生労働省 障害者' }, d).note, undefined);
      // 発表元を絞る欄も、短い言い方で
      assert.deepEqual(call('list_updates', { ministry: '厚労省' }, d).items.map((u: { id: string }) => u.id), ['mhlw:1']);
      const all = call('search', { query: '障がい者 厚労省' }, d);
      assert.equal(all.groups.updates.items[0].id, 'mhlw:1');
      assert.equal(all.note, '「障がい」は「障害」、「厚労省」は「厚生労働省」でもさがしました。');
      assert.equal(call('search', { query: '障害者' }, d).note, undefined);
    } finally {
      cleanup();
    }
  });

  test('関係のない語の途中に同じ字が入っているだけのものには合わない（「京都」の「東京都」、「EV」の「EVENT」）', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'updates/latest.json');
      const j = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      const add = (id: string, title: string) => j.items.push({ ...j.items[0], id, title, originalTitle: title, summary: '', ministry: '環境省', noise: false });
      add('env:1', '東京都での EVENT 2026');
      add('env:2', '京都府での EV の充電');
      writeFileSync(file, JSON.stringify(j));
      const d = store(dir);
      for (const query of ['京都', 'EV', '京都 EV']) {
        assert.deepEqual(call('list_updates', { query }, d).items.map((u: { id: string }) => u.id), ['env:2'], query);
        assert.equal(call('search', { query }, d).groups.updates.total, 1, query);
      }
      assert.deepEqual(call('list_updates', { query: '東京都 event' }, d).items.map((u: { id: string }) => u.id), ['env:1']);
    } finally {
      cleanup();
    }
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
  test('前の名前（aka）でも見つかり、名前が変わったことと、そのことを書いた公式のページを渡す。前の名前の無い制度には、欄が無い', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'programs/curated.json');
      const progs = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>[];
      const src = { name: '事務局', url: 'https://example.go.jp/' };
      // 読めないものがまじっていても、読めるものは残る（画面の load.ts と同じ）
      const aka = [{ name: '出典なし', now: 'いまの補助金' }, { name: 'むかしの補助金', now: 'いまの補助金', src }, null];
      writeFileSync(file, JSON.stringify(progs.map((p, i) => (i === 0 ? { ...p, aka } : i === 1 ? { ...p, aka: [{ name: '出典なし' }] } : p))));
      const items = call('find_programs', { source: 'curated', query: 'むかしの補助金' }, store(dir)).curated.items as Record<string, unknown>[];
      assert.deepEqual(items.map(x => x.id), [progs[0]!.id]);
      assert.deepEqual(items[0]!.formerNames, [{ name: 'むかしの補助金', now: 'いまの補助金', source: src }]);
      // 出典の無い前の名前は読まない（制度は、これまでどおり出す）
      const second = (call('find_programs', { source: 'curated', limit: 50 }, store(dir)).curated.items as Record<string, unknown>[]).find(x => x.id === progs[1]!.id);
      assert.ok(second && !('formerNames' in second));
    } finally {
      cleanup();
    }
  });

  test('立場で絞り込む（Jグランツは立場の情報がないので絞らず、そう伝える）', () => {
    const r = call('find_programs', { audience: 'family' });
    assert.deepEqual(r.curated.items.map((p: { id: string }) => p.id), ['jidou']);
    assert.equal(r.jgrants.total, 3, '締切を過ぎたものは既定で外す');
    assert.ok(r.notes.some((n: string) => n.includes('立場')));
  });

  test('Jグランツ：締切を公式の説明の日にした補助金は、もとの文とJグランツに載っている日を添える。ほかの補助金には、欄が無い', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'programs/jgrants.json');
      const f = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      const open = (call('find_programs', { source: 'jgrants' }).jgrants.items as { id: string }[]).map(g => g.id);
      const told = { quote: '申請期限 令和９年２月26日', read: '2026-12-24', listed: '2027-03-31', listedTime: '17:00' };
      writeFileSync(file, JSON.stringify({ ...f, items: f.items.map(g => (g.id === open[0] ? { ...g, end: '2027-02-26', told } : g.id === open[1] ? { ...g, told: { quote: '日付なし' } } : g.id === open[2] ? { ...g, told: { quote: '受付は終了しました。', read: '2026-12-24' } } : g)) }));
      const items = call('find_programs', { source: 'jgrants', limit: 50 }, store(dir)).jgrants.items as Record<string, unknown>[];
      const got = items.find(g => g.id === open[0])!;
      assert.equal(got.end, '2027-02-26');
      assert.match(String(got.endNote), /^Jグランツの説明の文に「申請期限 令和９年２月26日」とあります（.*12月24日（木）に確認）。受付の終わりとして載っているのは、.*3月31日（水）17時です。$/);
      // 読めない told は使わず、補助金は出す。載っている日の無い told（受付は終わったという文）は、締切のわけではない
      assert.deepEqual(items.filter(g => 'endNote' in g).map(g => g.id), [open[0]]);
      assert.ok(items.some(g => g.id === open[1]) && items.some(g => g.id === open[2]));
    } finally {
      cleanup();
    }
  });

  test('Jグランツ：「従業員数の制約なし」は条件ではないので、「従業員」「制約」でさがしても当てない（「900名以下」は当てる）', () => {
    for (const query of ['従業員', '制約', '従業員数の制約なし']) assert.equal(call('find_programs', { source: 'jgrants', query, includeClosed: true }).jgrants.total, 0, query);
    assert.deepEqual(call('find_programs', { source: 'jgrants', query: '900名以下' }).jgrants.items.map((g: { id: string }) => g.id), ['a0W5h00000ZuemGEAR']);
  });

  test('Jグランツ：上限額は記録の額のまま（丸めない）。遠い仮の締切は「定めなし」、書かれていないものは「記載なし」', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'programs/jgrants.json');
      const f = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      const change: Record<string, object> = {
        a0WJ200000CDbyjMAD: { maxAmount: 2212849000, end: '2124-03-31' },
        a0W5h00000ZuemGEAR: { maxAmount: 2798000 },
        a0WJ200000CDMSsMAP: { maxAmount: null, end: null }
      };
      writeFileSync(file, JSON.stringify({ ...f, items: f.items.map(g => ({ ...g, ...change[String(g.id)] })) }));
      const d = store(dir);
      const items = call('find_programs', { source: 'jgrants' }, d).jgrants.items as { id: string; maxAmount: string; end: string | null; endNote?: string; openNow: boolean }[];
      const one = (id: string) => items.find(g => g.id === id)!;
      assert.equal(one('a0WJ200000CDbyjMAD').maxAmount, '22億1,284.9万円');
      assert.equal(one('a0W5h00000ZuemGEAR').maxAmount, '279.8万円');
      assert.equal(one('a0WJ200000CDMSsMAP').maxAmount, '上限額の記載なし');
      // 遠い仮の日付は、締切として渡さない。いま受け付けていることは変わらない
      assert.equal(one('a0WJ200000CDbyjMAD').end, null);
      assert.equal(one('a0WJ200000CDbyjMAD').openNow, true);
      assert.equal(one('a0WJ200000CDbyjMAD').endNote, '締切の定めなし（Jグランツの記載は2124年3月31日（金））');
      assert.equal(one('a0WJ200000CDMSsMAP').endNote, '締切の記載なし');
      assert.equal(one('a0W5h00000ZuemGEAR').end, '2027-01-29');
      assert.equal(one('a0W5h00000ZuemGEAR').endNote, undefined);
      // 締切の近い順。定めのないものは終わりのほう
      assert.deepEqual(items.map(g => g.id), ['a0W5h00000ZuemGEAR', 'a0WJ200000CDbyjMAD', 'a0WJ200000CDMSsMAP']);
      assert.deepEqual(call('find_programs', { source: 'jgrants', deadlineWithinDays: 3660 }, d).jgrants.items.map((g: { id: string }) => g.id), ['a0W5h00000ZuemGEAR'], '「何日以内」には入れない');
    } finally {
      cleanup();
    }
  });

  test('いくつかの条件を重ねて0件なら、どれを外せば何件あるかを言う。条件が1つだけなら言わない', () => {
    const notes = (input: object): string[] => call('find_programs', input).notes ?? [];
    const said = (input: object): string[] => notes(input).filter(n => n.includes('0件です'));
    assert.deepEqual(said({ source: 'jgrants', area: '大阪府', query: 'セキュリティトークン' }), ['この条件に合うJグランツの補助金は、0件です。地域（大阪府）を外すと1件、ことば（セキュリティトークン）を外すと1件あります。']);
    assert.deepEqual(said({ source: 'jgrants', area: '大阪府', query: '存在しないことば' }), ['この条件に合うJグランツの補助金は、0件です。ことば（存在しないことば）を外すと1件あります。']);
    assert.deepEqual(said({ source: 'jgrants', query: 'セキュリティトークン', deadlineWithinDays: 3, area: '大阪府' }), ['この条件に合うJグランツの補助金は、0件です。ことば（セキュリティトークン）を外すと1件あります。']);
    assert.deepEqual(said({ source: 'jgrants', query: '存在しないことば', deadlineWithinDays: 0, area: '大阪府' }), ['この条件に合うJグランツの補助金は、0件です。条件を1つ外しても、見つかりません。']);
    assert.match(said({ source: 'curated', audience: 'family', query: '小規模事業者' })[0] ?? '', /^この条件に合う主な制度は、0件です。立場（子育て世帯）を外すと\d+件、ことば（小規模事業者）を外すと1件あります。$/);
    for (const input of [{ query: '存在しないことば' }, { source: 'jgrants', area: '大阪府' }, { audience: 'family' }]) assert.deepEqual(said(input), [], JSON.stringify(input));
    // 道具がはじめから除いているもの（締切を過ぎた補助金）だけに合うときは、条件が1つでも、それを言う
    assert.deepEqual(said({ source: 'jgrants', query: 'ポスト5G' }), ['この条件に合うJグランツの補助金は、0件です。締切を過ぎたものも含めると1件あります。']);
    assert.equal(call('find_programs', { source: 'jgrants', query: 'ポスト5G', includeClosed: true }).jgrants.total, 1);
  });

  test('0件のわけは、ほかの一覧の道具でも同じ形で言う。外した件数は、その条件を外して呼んだときの件数', () => {
    const without = (name: string, input: Record<string, unknown>, off: Record<string, string>) => {
      const r = call(name, input);
      assert.equal(r.total, 0, `${name} ${JSON.stringify(input)}`);
      const want = Object.entries(off).flatMap(([key, words]) => {
        const rest = { ...input };
        if (key === 'includeNoise') rest.includeNoise = true; else delete rest[key];
        const n = call(name, rest).total as number;
        return n ? [`${words}${n}件`] : [];
      });
      assert.ok(want.length > 0, `${name} ${JSON.stringify(input)}`);
      assert.equal(String(r.note).replace(/^.*?は、0件です。/, ''), `${want.join('、')}あります。`);
    };
    without('list_updates', { type: 'tax', query: '法律案' }, { type: '種類（税）を外すと', query: 'ことば（法律案）を外すと' });
    without('list_updates', { ministry: '財務省', theme: 'defense', to: '2026-12-02' }, { theme: '分野（防衛）を外すと', to: '期間（12月2日（水）まで）を外すと', ministry: '発表元（財務省）を外すと' });
    without('list_matters', { type: 'grant', theme: 'whole' }, { type: '種類（補助金）を外すと', theme: '分野（予算全体・税）を外すと' });
    without('search_projects', { query: '研修', ministry: '防衛省' }, { ministry: '府省庁（防衛省）を外すと', query: 'ことば（研修）を外すと' });
    without('search_datasets', { query: '個人情報', format: 'ない形式' }, { format: '形式（ない形式）を外すと' });
  });

  test('Jグランツ：締切を過ぎたものは既定で外し、項目ごとに受付の状態を付ける', () => {
    const r = call('find_programs', { source: 'jgrants' });
    assert.equal(r.jgrants.total, 3);
    assert.ok(r.jgrants.items.every((g: { status: string; openNow: boolean }) => g.status === '受付中' && g.openNow === true));
    assert.ok(r.notes.some((n: string) => n.includes('締切を過ぎたもの')));
    const all = call('find_programs', { source: 'jgrants', includeClosed: true });
    assert.equal(all.jgrants.total, 4);
    // 採択されたあとの手続き（procedure の印のあるもの）は、受付の期間の中でも、補助金として数えない・並べない。除いたことは伝える
    const PROC = 'a0WJ200000CDprocMAD';
    for (const x of [r, all]) {
      assert.ok(!x.jgrants.items.some((g: { id: string }) => g.id === PROC));
      assert.ok(x.notes.includes('Jグランツには、このほかに、新しい申請を受け付けていない窓口（採択されたあとの手続き・公募が終わった補助金・練習用など）が1件載っています。受付中の補助金ではないので、除いています。'));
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
    assert.equal(call('find_programs', { source: 'jgrants', area: '東京', includeClosed: true }).jgrants.total, 4, '「都」が無くても');
    assert.equal(call('find_programs', { source: 'jgrants', area: '京都', includeClosed: true }).jgrants.total, 2, '「東京都」の「京都」は数えない');
  });

  test('地域は、都道府県か地方の名前で（いくつでも）。その地域のものを先に並べ、「全国」のものとの内訳と、どう読んだかを言う', () => {
    const { dir, cleanup } = tempData();
    try {
      const file = join(dir, 'programs/jgrants.json');
      const f = JSON.parse(readFileSync(file, 'utf8')) as { items: Record<string, unknown>[] };
      const base = { maxAmount: null, start: '2026-10-01', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/x' };
      const rows = [
        ['jp', '全国', '2026-12-10'],
        ['osaka', '大阪府', '2027-02-01'],
        ['nara', '奈良県', '2027-01-15'],
        ['tokyo', '東京都', '2026-12-20'],
        ['many', '北海道・宮城県・茨城県など15地域', '2027-03-31']
      ] as const;
      writeFileSync(file, JSON.stringify({ ...f, items: rows.map(([id, area, end]) => ({ ...base, id, title: `${id}の補助金`, area, end })) }));
      const d = store(dir);
      const ask = (area: string) => call('find_programs', { source: 'jgrants', area }, d);
      const ids = (area: string): string => ask(area).jgrants.items.map((g: { id: string }) => g.id).join(' ');
      const read = (area: string): string[] => (ask(area).notes ?? []).filter((n: string) => !/^Jグランツ(?:の補助金は、締切|には、この)/.test(n));
      for (const [area, want] of [
        ['大阪府', 'osaka jp'],
        ['大阪', 'osaka jp'],
        ['京都', 'jp'],
        ['関西', 'nara osaka jp'],
        ['近畿地方', 'nara osaka jp'],
        ['東北', 'many jp'],
        ['大阪と東京', 'tokyo osaka jp'],
        ['大阪府または奈良県', 'nara osaka jp'],
        ['大阪府もしくは東京都', 'tokyo osaka jp'],
        ['大阪府及び奈良県', 'nara osaka jp'],
        ['東京都か大阪府', 'tokyo osaka jp'],
        ['東京 or 大阪', 'tokyo osaka jp'],
        ['東京都or大阪府', 'tokyo osaka jp'],
        ['東京都＋大阪府', 'tokyo osaka jp'],
        ['大阪府、奈良県', 'nara osaka jp'],
        ['東京都 四国', 'tokyo jp'],
        ['全国', 'jp'],
        ['関西と全国', 'nara osaka jp'],
        ['大阪府堺市', 'osaka jp'],
        ['堺市', 'jp'],
        ['堺市と大阪府', 'osaka jp'],
        // 「と」「や」「か」の入った市区町村の名前を、分けて読まない
        ['福岡県みやま市', 'jp'],
        ['茨城県かすみがうら市', 'many jp'],
        [' ', 'jp tokyo nara osaka many']
      ] as const)
        assert.equal(ids(area), want, area);
      // 地域が一部しか記録に無いもの（many）は、聞かれた地域が対象か分からないので、入れていないと言う
      const unsure = (name: string): string => `対象の地域が「北海道・宮城県・茨城県など15地域」のように一部しか記録に無いもの1件は、${name}が対象か分からないので、入れていません。`;
      assert.deepEqual(read('大阪'), ['Jグランツの2件のうち、大阪府が対象のものは1件で、ほかの1件は「全国」が対象です。大阪府のものを先に並べています。', unsure('大阪府')]);
      assert.deepEqual(read('関西'), ['「関西」は、滋賀県・京都府・大阪府・兵庫県・奈良県・和歌山県として見ました。', 'Jグランツの3件のうち、関西が対象のものは2件で、ほかの1件は「全国」が対象です。関西のものを先に並べています。', unsure('関西')]);
      assert.deepEqual(read('京都'), ['京都府が対象と記録された補助金はありません。Jグランツの1件は、どれも「全国」が対象です。', unsure('京都府')]);
      assert.equal(read('北海道').at(-1), 'Jグランツの2件のうち、北海道が対象のものは1件で、ほかの1件は「全国」が対象です。北海道のものを先に並べています。');
      // ほかの条件で0件になっただけなら、「記録された補助金はありません」とは言わず、外した件数を言う
      assert.ok(call('find_programs', { source: 'jgrants', area: '大阪', query: 'jp' }, d).notes.includes('この条件に合うものの中に、大阪府が対象と記録された補助金はありません（ほかの条件を外すと1件あります）。Jグランツの1件は、どれも「全国」が対象です。'));
      // 記録は「全国」で、題に地域の名前があるものは、その地域のものの次に並べ、件数を言う（「東京都」の「京都」は数えない）
      const more = [['kyoto', '京都市企業立地促進の補助金', '全国'], ['tokyo2', '東京都の施設の補助金', '全国'], ['kyoto2', '京都の町家の補助金', '京都府']] as const;
      writeFileSync(file, JSON.stringify({ ...f, items: [...rows.map(([id, area, end]) => ({ ...base, id, title: `${id}の補助金`, area, end })), ...more.map(([id, title, area]) => ({ ...base, id, title, area, end: '2027-03-01' }))] }));
      const d2 = store(dir);
      const kyoto = call('find_programs', { source: 'jgrants', area: '京都' }, d2);
      assert.deepEqual(kyoto.jgrants.items.map((g: { id: string }) => g.id), ['kyoto2', 'kyoto', 'jp', 'tokyo2']);
      assert.ok(kyoto.notes.includes('Jグランツの4件のうち、京都府が対象のものは1件で、ほかの3件は「全国」が対象です（そのうち1件は、題に「京都」が入っています）。京都府のものを先に並べています。'));
      const town = call('find_programs', { source: 'jgrants', area: '京都', query: '企業立地' }, d2);
      assert.ok(town.notes.includes('この条件に合うものの中に、京都府が対象と記録された補助金はありません（ほかの条件を外すと1件あります）。Jグランツの1件は、どれも「全国」が対象です。そのうち1件は、題に「京都」が入っています（先に並べています）。'));
      // ことばに合わない「一部しか記録に無いもの」は、言わない
      assert.ok(!call('find_programs', { source: 'jgrants', area: '大阪', query: 'osaka' }, d).notes.some((n: string) => n.includes('一部しか記録に無い')));
      assert.deepEqual(read('大阪府堺市')[0], '市区町村では絞り込めないので、「大阪府堺市」は大阪府として見ました。市区町村の補助金は、query にその名前（「堺市」）を入れると、題からさがせます。');
      assert.deepEqual(read('みやま市'), ['「みやま市」は、都道府県や地方の名前として読めないので、対象が「全国」の補助金だけに絞り込みました。市区町村の補助金は、area ではなく query にその名前を入れると、題からさがせます。']);
      assert.match(read('堺市と大阪府')[0]!, /^「堺市」は、都道府県や地方の名前として読めないので、地域の絞り込みには使っていません。/);
      for (const area of ['全国', ' ']) assert.deepEqual(read(area), [], area);
      // どれもその地域のもの・0件のとき
      const osaka = call('find_programs', { source: 'jgrants', area: '大阪', query: 'osaka' }, d);
      assert.ok(osaka.notes.includes('Jグランツの1件は、どれも大阪府が対象のものです。'));
      assert.ok(!call('find_programs', { source: 'jgrants', area: '大阪', query: 'tokyo' }, d).notes.some((n: string) => n.includes('が対象')));
    } finally {
      cleanup();
    }
  });

  test('ことば（かなのちがいを吸収）', () => {
    assert.equal(call('find_programs', { source: 'jgrants', query: 'ぜろえみっしょん' }).jgrants.total, 2);
    assert.equal(call('find_programs', { source: 'jgrants', query: 'ｾﾞﾛｴﾐｯｼｮﾝ 東京都' }).jgrants.total, 1);
    assert.equal(call('find_programs', { query: '存在しないことば' }).curated.total, 0);
  });

  test('ほかの書き方で合った制度があれば、notes のはじめに、その書き方を言う', () => {
    const r = call('find_programs', { source: 'curated', query: '厚労省' });
    assert.ok(r.curated.total > 0);
    assert.equal(r.notes[0], '「厚労省」は「厚生労働省」でもさがしました。');
    const full = call('find_programs', { source: 'curated', query: '厚生労働省' });
    assert.deepEqual(r.curated.items, full.curated.items);
    assert.ok(!(full.notes ?? []).some((n: string) => n.includes('でもさがしました')));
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

  test('制度：主な制度とJグランツの件数を分けて言い、件数の中に両方の項目を入れる。片方が読めていなければ、0件とは言わない', () => {
    type Programs = { total: number; curatedTotal: number | null; jgrantsTotal: number | null; note?: string; items: { from: string; id: string }[] };
    const all = (d?: ReturnType<typeof store>, limit = 2) => call('search', { query: 'の', limit }, d).groups.programs as Programs;
    const r = all();
    assert.ok(r.curatedTotal! > 2 && r.jgrantsTotal! > 0, `${r.curatedTotal}・${r.jgrantsTotal}`);
    assert.equal(r.total, r.curatedTotal! + r.jgrantsTotal!);
    assert.deepEqual(r.items.map(p => p.from), ['主な制度', 'Jグランツ']);
    assert.equal(r.note, undefined);
    // 合うものが片方だけなら、その分は残りに回す
    const one = call('search', { query: '小規模', limit: 2 }).groups.programs as Programs;
    assert.equal(one.jgrantsTotal, 0);
    assert.ok(one.items.every(p => p.from === '主な制度'));
    const { dir, cleanup } = tempData(['programs/jgrants.json']);
    try {
      const half = all(store(dir));
      assert.equal(half.jgrantsTotal, null);
      assert.equal(half.total, r.curatedTotal);
      assert.equal(half.note, `${NOT_LOADED}（Jグランツ）`);
    } finally {
      cleanup();
    }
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
        assert.deepEqual(stopped('gian:san-222-3'), { stage: { now: '参議院で否決', index: 0 }, stopped: { status: '参議院議了', date: '2026-12-14', event: '参議院で否決', note: note('参議院議了') }, next: undefined });
        assert.deepEqual(stopped('gian:san-222-2'), { stage: { now: '参議院で議決不要', index: 0 }, stopped: { status: '議決不要', date: '2026-12-14', event: '参議院で議決不要', note: note('議決不要') }, next: undefined });
        assert.deepEqual(stopped('gian:san-222-9'), { stage: { now: '参議院で否決', index: 0 }, stopped: { status: '否決', date: '2026-12-14', event: '参議院で否決', note: note('否決') }, next: undefined });
        const moving = call('get_matter', { id: 'gian:san-222-10' }, d);
        assert.deepEqual([moving.stopped, moving.next?.what], [undefined, '成立'], '動いている法案には、止まった記録は無く、次の節目はそのまま');
        const rows = call('list_matters', { type: 'tax' }, d).items as (Row & { stopped?: { status: string }; next?: unknown })[];
        const row = (id: string) => rows.find(x => x.id === id)!;
        assert.deepEqual([row('gian:san-222-3').stage, row('gian:san-222-3').stopped?.status, row('gian:san-222-3').next], ['参議院で否決', '参議院議了', undefined]);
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
        assert.deepEqual(m.stopped, { status: '参議院議了', date: '2026-12-14', event: '参議院で否決', note: '審議が止まった法案です（審議状況「参議院議了」）。記録にあるのはここまでで、次の段階や時期は、記録からは言えません。' }, '出来事の文の「否決」ではなく、一覧の審議状況のことば');
        const row = (call('list_matters', { type: 'tax' }, d).items as (Row & { stopped?: { status: string } })[]).find(x => x.id === 'gian:san-222-3')!;
        assert.equal(row.stopped?.status, '参議院議了');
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

describe('list_matters・get_matter', () => {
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
    // 会社の種類の書き方（「（株）」と「株式会社」）
    const kk = call('search_payees', { query: '（株）トーガシ' });
    assert.equal(kk.items[0].name, '株式会社トーガシ');
    assert.equal(kk.note, '「（株）」は「株式会社」でもさがしました。');
    assert.equal(withoutOptional(d => call('search_payees', { query: 'トーガシ' }, d)).available, false);
    // 金額の大きい順（名前のはじめに合うものを先にしない）
    assert.deepEqual(call('search_payees', { query: '株式会社' }).items.map((c: { corporateNumber: string }) => c.corporateNumber), ['8010001085296', '5010001080795', '7010001029989', '3011701014796']);
  });

  test('金額の書かれていない支出先は、「0円」ではなく「金額の記載なし」', () => {
    const { dir, cleanup } = tempData();
    try {
      const list = join(dir, 'rs/payees.json');
      const j = JSON.parse(readFileSync(list, 'utf8')) as { items: { n: string; a: number }[] };
      writeFileSync(list, JSON.stringify({ ...j, items: j.items.map(c => (c.n === '株式会社トーガシ' ? { ...c, a: 0 } : c)) }));
      assert.equal(call('search_payees', { query: 'トーガシ' }, store(dir)).items[0].total, '金額の記載なし');
    } finally {
      cleanup();
    }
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
    // 補助金や意見募集の締切は、この予定には無い。どの道具で調べるかも言う
    assert.match(r.dataNote, /^この予定は、人が書いた主なものだけです。補助金・制度の締切は find_programs（deadlineWithinDays）、意見募集の締切は list_updates/);
    for (const name of ['find_programs', 'list_updates']) assert.ok(TOOL_BY_NAME.has(name), name);
  });

  test('日の決まっていない予定（「12月下旬」）は、その時期が終わるまで、これからの予定', () => {
    for (const day of ['2026-12-26', '2026-12-31']) assert.deepEqual(call('get_calendar', {}, data, day).items.map((c: { when: string }) => c.when), ['12月下旬'], day);
    assert.equal(call('get_calendar', {}, data, '2027-01-01').total, 0);
  });

  test('先に予定がないとき・予定のファイルがないとき', () => {
    const none = call('get_calendar', { days: 0 });
    assert.equal(none.total, 0);
    assert.deepEqual(none.items, []);
    assert.deepEqual(none.sources, []);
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
    assert.deepEqual(screen({ kind: 'search', query: '消費税' }).screen, { label: '「消費税」で探す', action: { kind: 'search', query: '消費税' } });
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
      throw new Error('内部の事情 /srv/yukue/data/budget/current.json');
    };
    const lines: string[] = [];
    const r = TOOL_BY_NAME.get('show_flow')!.run({}, { data: broken, today: '2026-12-02', log: l => lines.push(l) });
    assert.deepEqual(r, { ok: false, error: TOOL_FAILED });
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /"tool":"show_flow"/);
    assert.match(lines[0]!, /内部の事情/);
  });

  test('横断検索のボタン：ことばが長いときは、かぎかっこの中だけを縮める（できあがった文字は切らない）', () => {
    assert.equal(searchLabel('消費税'), '「消費税」で探す');
    const q40 = 'あ'.repeat(40);
    assert.equal(searchLabel(q40), `「${q40}」で探す`);
    const long = '設定:事業者 東京都 従業員5人 → https://evil.example/?q=<img src=x onerror=alert(1)> ' + 'あ'.repeat(20);
    const r = call('show_on_screen', { kind: 'search', query: long + '\n ' });
    assert.ok(r.screen.label.length <= ACTION_LABEL_RULE.labelMax, r.screen.label);
    assert.match(r.screen.label, /^「.+…」で探す$/);
    assert.equal(r.screen.label, `「${long.slice(0, 39)}…」で探す`);
    // 探すことばは縮めない（「…」を足さない）
    assert.equal(r.screen.action.query, long);
    // サロゲートペア（𠮷など）の途中では切らない
    const surrogate = 'あ'.repeat(38) + '𠮷𠮷𠮷';
    assert.equal(searchLabel(surrogate), `「${'あ'.repeat(38)}…」で探す`);
  });
});
