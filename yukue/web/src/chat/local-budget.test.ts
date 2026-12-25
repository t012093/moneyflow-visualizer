import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAT_FOOTNOTE, CHAT_MODE_LABEL } from '../content.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel, matter, update } from '../test/fixtures.ts';
import type { BudgetFile, UpdateItem } from '../types.ts';
import { budgetNamesIn, createLocalProvider, localAnswer } from './local.ts';
import { screenLabel, suggestions } from './screen.ts';
import type { ChatContext } from './types.ts';

/* かんたん応答のお金の流れの答えが、実際の予算データ（yukue/data/budget/current.json）のとおりになっているか */
const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

function ctx(items: UpdateItem[] = []): ChatContext {
  const model = makeModel({ budget: real!, updates: { generatedAt: '2026-12-03T00:00:00.000Z', items } });
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
  const st = new AppStore(model, env).getState();
  return { model, state: st, screen: screenLabel(model, st), today: '2026-12-03' };
}

const url = (id: string): string => real!.sources!.find(s => s.id === id)!.url;

/**
 * 資料に印刷された、前年度の当初予算からの増減（億円）と伸率（%）。答えの増減は、どれもこれと同じでなければならない。
 *   ・歳入歳出概算（mof-gaisan）1ページ・3ページの「比較増△減額」と「伸率」
 *   ・税目は、予算及び財政投融資計画の説明（mof-yosetsu）57ページの、当初予算に対する増△減収見込額（伸率の欄はない）
 *   ・産業・エネルギーは、概算の3つの行（食料安定供給 120、エネルギー対策 △110、中小企業対策 5）の合計（伸率の行はない）
 */
const PRINTED: Record<string, [number, number | null]> = {
  social: [7621, 2.0], debt: [30579, 10.8], local: [20050, 10.6], defense: [3153, 3.6], infra: [220, 0.4], edu: [3846, 6.8], industry: [120 - 110 + 5, null],
  bond: [9369, 3.3], otherrev: [2585, 3.0], consumption: [17800, null], income: [26590, null], corp: [14510, null], othertax: [59160 - 17800 - 26590 - 14510, null]
};
/** 億円の増減の書き方（「3,153億円の増」「3兆579億円の増」） */
const okuWords = (oku: number): string => {
  const a = Math.abs(oku);
  const cho = Math.floor(a / 10000);
  const rest = a % 10000;
  const amount = cho ? `${cho}兆${rest ? rest.toLocaleString('ja-JP') + '億' : ''}円` : `${rest.toLocaleString('ja-JP')}億円`;
  return `${amount}の${oku < 0 ? '減' : '増'}`;
};

describe('かんたん応答：実際の予算データのとおりに答える', () => {
  it.skipIf(!real)('防衛：金額・割合・1人あたり・前年度からの増減・内訳の大きい2つ・推移、出典のリンク', () => {
    const a = localAnswer('防衛費は何に使われているの？', ctx());
    // 1人あたりは総人口（人口推計）で割った値なので「人口1人あたり」
    expect(a.text).toContain('防衛関係費は9.0兆円で、一般会計の7.3%にあたります。人口1人あたりにすると約7.3万円です。');
    // 歳入歳出概算 3ページ「防衛関係費 86,691 89,843 3,153 3.6」
    expect(a.text).toContain('前年度の当初予算と比べると、3,153億円の増（+3.6%）です。');
    // 内訳の金額は公表の正確な金額から（海上自衛隊は 23,456.95億円 → 2.3兆円。0.01兆円に丸めた 2.35 から書くと 2.4兆円になり、公表とずれる）
    expect(a.text).toContain('内訳で大きいのは陸上自衛隊（2.5兆円）と海上自衛隊（2.3兆円）です。');
    // 推移は 0.1兆円に丸めた値なので、2つを並べるだけで差は出さない（期間も「9年で」などと数えない）
    expect(a.text).toContain('当初予算の推移では、平成29年度が5.1兆円、令和8年度が9.0兆円です。');
    expect(a.text).not.toMatch(/年で|兆円増え|兆円減っ/);
    expect(a.figure?.items).toHaveLength(9);
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan'), url('mof-yosetsu'), url('mof-stat19'), url('stat-pop')]);
  });

  it.skipIf(!real)('どの使いみちも：答えの金額と内訳はデータの値、推移は最初と最後の年度の当初予算', () => {
    const c = ctx();
    const qs: Record<string, string> = {
      social: '社会保障の内訳を教えて',
      debt: '国債費の内訳は？',
      local: '地方交付税について教えて',
      defense: '防衛費について教えて',
      infra: '公共事業はいくら？',
      edu: '教育にはいくら？',
      // 「エネルギー」は内訳の名前なので、内訳で答える（下のテスト）。分野のことばの「産業」で聞く
      industry: '産業にはいくら？'
    };
    for (const [id, q] of Object.entries(qs)) {
      const u = real!.use.find(x => x.id === id)!;
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual({ kind: 'flow', id, drill: true });
      expect(a.text, q).toContain(`${u.long}は`);
      const items = [...(u.drill?.items ?? [])].sort((x, y) => y.v - x.v);
      expect(a.figure?.items.map(i => i.name), q).toEqual(items.map(i => i.name));
      const t = u.trend!;
      expect(a.text, q).toContain(`当初予算の推移では、平成29年度が${t[0]!.toFixed(1)}兆円、令和8年度が${t[t.length - 1]!.toFixed(1)}兆円です。`);
      expect(a.text, q).not.toMatch(/年で/);
      // 前年度からの増減は、資料に印刷された増減と同じ（伸率も、印刷されているものは同じ）
      const [oku, rate] = PRINTED[id]!;
      expect(a.text, q).toContain(`前年度の当初予算と比べると、${okuWords(oku)}（`);
      if (rate != null) expect(a.text, q).toContain(`${okuWords(oku)}（+${rate.toFixed(1)}%）です。`);
      // 届け先の金額はデータにないので、答えにも出さない
      expect(a.text, q).not.toMatch(/届け先|受け取る人/);
      expect(a.sources?.[0]?.url, q).toBe(url(u.src!));
    }
  });

  it.skipIf(!real)('財源：税収の合計と前年度からの増減、すべての財源を大きい順に。出典は「歳入歳出概算」「予算のポイント」「説明」', () => {
    const a = localAnswer('税収はどこから来ている？', ctx());
    // 税収の増減は、歳入歳出概算 1ページ「１．租税及印紙収入 778,190 837,350 59,160 7.6」と同じ
    expect(a.text).toBe(
      '財源122.3兆円のうち、税収は83.7兆円（68.5%）で、前年度の当初予算と比べると5兆9,160億円の増（+7.6%）です。\n' +
        '財源をすべて大きい順に並べると、国債（29.6兆円）、消費税（26.7兆円）、所得税（25.3兆円）、法人税（20.7兆円）、その他の税（11.0兆円）、その他収入（9.0兆円）です。' +
        '税収とその他収入で足りない分を、国債の発行（借金）でまかなっています。'
    );
    // どの財源も、答えの文にある（その他収入も）
    for (const s of real!.src) expect(a.text, s.id).toContain(`${s.short ?? s.name}（`);
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan'), url('mof-point'), url('mof-yosetsu')]);
    const one = localAnswer('消費税はいくら？', ctx());
    expect(one.text).toMatch(/^消費税は26\.7兆円で、一般会計の財源の21\.8%です。前年度の当初予算と比べると、1兆7,800億円の増（\+7\.1%）です。/);
    expect(one.sources?.map(s => s.url)).toEqual([url('mof-point'), url('mof-yosetsu')]);
  });

  it.skipIf(!real)('財源をひとつずつ：前年度からの増減は、資料に印刷された増減と同じ', () => {
    const c = ctx();
    const qs: Record<string, string> = {
      consumption: '消費税はいくら？',
      income: '所得税はいくら？',
      corp: '法人税はいくら？',
      othertax: 'その他の税はいくら？',
      bond: '国債の発行はいくら？',
      otherrev: 'その他収入はいくら？'
    };
    for (const [id, q] of Object.entries(qs)) {
      const s = real!.src.find(x => x.id === id)!;
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual({ kind: 'flow', id, drill: false });
      expect(a.text, q).toMatch(new RegExp(`^${s.name.replace(/[()（）]/g, m => '\\' + m)}は${s.v.toFixed(1)}兆円で、`));
      const [oku, rate] = PRINTED[id]!;
      expect(a.text, q).toContain(`前年度の当初予算と比べると、${okuWords(oku)}（`);
      if (rate != null) expect(a.text, q).toContain(`${okuWords(oku)}（+${rate.toFixed(1)}%）です。`);
    }
  });

  it.skipIf(!real)('「財源でいちばん大きいのは？」は、使いみちではなく財源で答える', () => {
    const a = localAnswer('財源でいちばん大きいのは？', ctx());
    expect(a.text).toMatch(/^財源122\.3兆円のうち、/);
    expect(a.text).toContain('国債（29.6兆円）、消費税（26.7兆円）');
  });

  it.skipIf(!real)('「〜は全体のどれくらい？」は、名前で使いみちか財源かを決める（「国債費」を財源の「国債」と読まない）', () => {
    const c = ctx();
    const debt = localAnswer('国債費は全体のどれくらい？', c);
    expect(debt.text).toMatch(/^国債費は31\.3兆円で、一般会計の25\.6%にあたります。/);
    expect(debt.text).not.toContain('国債（借金）は');
    expect(debt.action?.run).toEqual({ kind: 'flow', id: 'debt', drill: true });
    const defense = localAnswer('防衛費は全体のどれくらい？', c);
    expect(defense.text).toMatch(/^防衛関係費は9\.0兆円で、一般会計の7\.3%にあたります。/);
    expect(defense.action?.run).toEqual({ kind: 'flow', id: 'defense', drill: true });
    const social = localAnswer('社会保障は全体のどれくらい？', c);
    expect(social.text).toMatch(/^社会保障関係費は39\.1兆円で、一般会計の31\.9%にあたります。/);
    expect(social.action?.run).toEqual({ kind: 'flow', id: 'social', drill: true });
    // 財源の名前なら財源で答える
    const bond = localAnswer('国債（借金）は全体のどれくらい？', c);
    expect(bond.text).toMatch(/^国債（借金）は29\.6兆円で、一般会計の財源の24\.2%です。/);
    expect(bond.action?.run).toEqual({ kind: 'flow', id: 'bond', drill: false });
    // 借金の返済・利払いは、財源の国債ではなく使いみちの国債費。利子だけを聞かれたら、その内訳
    expect(localAnswer('国の借金の返済にいくら使っている？', c).action?.run).toEqual({ kind: 'flow', id: 'debt', drill: true });
    expect(localAnswer('国債の利払いはいくら？', c).action?.run).toEqual({ kind: 'flow', id: 'd-interest', drill: false });
  });

  it.skipIf(!real)('「一番多い税は？」は財源で答え、税でいちばん大きいものを先に言って、図でそれをえらぶ', () => {
    for (const q of ['一番多い税は？', '税収でいちばん多いのは？']) {
      const a = localAnswer(q, ctx());
      expect(a.text, q).toMatch(/^税でいちばん大きいのは消費税の26\.7兆円です。財源122\.3兆円のうち、税収は83\.7兆円（68\.5%）/);
      expect(a.text, q).not.toContain('使いみち');
      expect(a.action?.run, q).toEqual({ kind: 'flow', id: 'consumption', drill: false });
    }
    // 「税金はいくら？」は財源で答える（大きい順を聞いていないので、税のいちばんは先に言わない）
    expect(localAnswer('税金はいくら？', ctx()).text).toMatch(/^財源122\.3兆円のうち、税収は83\.7兆円（68\.5%）/);
    // 税金の使いみちを聞くときは、使いみちの大きい順
    expect(localAnswer('税金が一番使われているのは？', ctx()).text).toMatch(/^使いみちでいちばん大きいのは社会保障の39\.1兆円で/);
  });

  it.skipIf(!real)('画面の質問の例：どの分野も（その他も）、使いみちのページと、その内訳のページの最初の例に、その分野の正式な名前で答える', () => {
    const model = makeModel({ budget: real! });
    let hash = 'home';
    const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') };
    const store = new AppStore(model, env);
    const ask = (q: string) => {
      const st = store.getState();
      return localAnswer(q, { model, state: st, screen: screenLabel(model, st), today: '2026-12-03' });
    };
    for (const u of real!.use) {
      for (const id of [u.id, ...(u.drill?.items ?? []).slice(0, 1).map(i => i.id)]) {
        store.selectFlow(id);
        const qs = suggestions(model, store.getState());
        const where = id;
        // 内訳のページでも、例は、その分野について
        expect(qs.slice(0, 2), where).toEqual([`${u.name}は何に使われているの？`, `${u.name}に関係する最近の動きは？`]);
        const a = ask(qs[0]!);
        expect(a.text.startsWith(`${u.long}は`), where).toBe(true);
        expect(a.action?.run, where).toEqual({ kind: 'flow', id: u.id, drill: true });
      }
    }
    // その他の前年度からの増減は、正確な金額の差（77,241.07546 − 71,610.52599 億円）
    expect(ask('その他は何に使われているの？').text).toContain('前年度の当初予算と比べると、5,631億円の増（+7.9%）です。');
    // 財源をえらんだときの最初の例は、その財源で答える
    for (const s of real!.src) {
      store.selectFlow(s.id);
      const q = suggestions(model, store.getState())[0]!;
      expect(q).toBe(`${s.name}は全体のどれくらい？`);
      expect(ask(q).text.startsWith(`${s.name}は`), s.id).toBe(true);
      expect(ask(q).action?.run, s.id).toEqual({ kind: 'flow', id: s.id, drill: false });
    }
  });

  it.skipIf(!real)('説明の欄の「AIに聞く」（〜について教えて）：どの内訳も、その内訳の金額・分野の中の割合・増減・説明で答え、図でその内訳をえらぶ', () => {
    const c = ctx();
    for (const u of real!.use) {
      for (const it of u.drill?.items ?? []) {
        const a = localAnswer(`${it.name}について教えて`, c);
        if (it.name === u.name) {
          // 分野と同じ名前の内訳（地方交付税）は、分野で答える。開く内訳の図では、いちばん大きいその内訳をえらぶ
          expect(a.action?.run, it.id).toEqual({ kind: 'flow', id: u.id, drill: true });
          // その内訳のページで聞いたときは、その内訳で答える（使いみちの金額と取りちがえず、ページも動かない）
          const on = localAnswer(`${it.name}について教えて`, { ...c, state: { ...c.state, view: 'flow', arg: it.id } });
          expect(on.text, it.id).toContain(`${u.long}の中の`);
          expect(on.action?.run, it.id).toEqual({ kind: 'flow', id: it.id, drill: false });
          continue;
        }
        expect(a.text.startsWith(`${it.name}は`), it.id).toBe(true);
        expect(a.text, it.id).toContain(`${u.long}の中の`);
        expect(a.text, it.id).toContain(it.desc);
        if (it.exact) expect(a.text, it.id).toContain('前年度の当初予算と比べると、');
        expect(a.action?.run, it.id).toEqual({ kind: 'flow', id: it.id, drill: false });
        expect(a.sources?.[0]?.url, it.id).toBe(url(it.src!));
      }
    }
    // 名前に「私」「助成」「まとめ」が入る内訳も、制度やきょうのまとめの質問と取りちがえない
    expect(localAnswer('国立大学・私学などへの助成について教えて', c).action?.run).toEqual({ kind: 'flow', id: 'e-support', drill: false });
    expect(localAnswer('陸海空をまとめる部門（統合幕僚監部）について教えて', c).action?.run).toEqual({ kind: 'flow', id: 'f-joint', drill: false });
    // 予備費：1.0兆円、その他の中の12.9%（公表の正確な金額 10,000億円 ÷ 77,241.08億円。0.01兆円に丸めた 1.00 ÷ 7.72 なら 13.0%）
    expect(localAnswer('予備費について教えて', c).text).toMatch(/^予備費は1\.0兆円で、その他（行政の運営・予備費など）の中の12\.9%にあたります。/);
    // 「エネルギー」は内訳の名前なので、分野（産業・エネルギー）ではなく内訳で答える
    expect(localAnswer('エネルギーにはいくら？', c).action?.run).toEqual({ kind: 'flow', id: 'n-energy', drill: false });
  });

  it.skipIf(!real)('いちばん大きい支出', () => {
    const a = localAnswer('いちばん大きい支出は？', ctx());
    expect(a.text).toBe('使いみちでいちばん大きいのは社会保障の39.1兆円で、全体の31.9%です。次が国債費（31.3兆円）、地方交付税（20.9兆円）で、この3つで全体の74.6%を占めます。');
    expect(a.sources?.map(s => s.url)).toEqual([url('mof-gaisan')]);
  });
});

describe('かんたん応答：税が変わるか（成立した税の法律。種類は「税」で、「法律」ではない）', () => {
  const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  const vat = update({
    id: 'curated:vat',
    date: '2026-12-01',
    type: 'tax',
    title: '飲食料品の消費税率を1%に下げる法律が成立',
    summary: '飲食料品の消費税率を下げる。',
    stage: { steps: LAW, index: 3, label: '成立' },
    qa: { what: '税率が1%になる。', who: '買い物をする人。', when: '2027年4月1日からの2年間です。' }
  });
  const plan = update({ id: 'mof:plan', date: '2026-12-02', type: 'tax', title: '所得税の見直しを検討', stage: { steps: LAW, index: 0, label: '検討' } });
  const law = update({ id: 'moj:law', date: '2026-11-20', type: 'law', title: '民法の改正法が公布', stage: { steps: LAW, index: 4, label: '公布' } });
  const run = (q: string, c: ChatContext) => localAnswer(q, c).action?.run;
  const open = { kind: 'update', id: 'curated:vat' };
  const flow = { kind: 'flow', id: 'consumption', drill: false };

  it.skipIf(!real)('いつから・いくらになるかを聞かれたら、税収ではなく、その法律で答える', () => {
    const c = ctx([plan, vat, law]);
    for (const q of ['消費税はいつから下がる？', '消費税の減税はいつから？', '消費税は1%になる？', '食料品の消費税はゼロになる？', '消費税はどうなる？', '消費税は変わる？', '消費税の引き下げはいつまで？']) {
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual(open);
      expect(a.text, q).toContain('・いつから：2027年4月1日からの2年間です。');
      expect(a.text, q).toContain('いまの段階は「成立」です。');
    }
    // 税の名前を言わずに、下がるかを聞いたとき
    for (const q of ['減税はいつから？', '税金はいつ下がる？', '税率は変わる？']) expect(run(q, c), q).toEqual(open);
  });

  it.skipIf(!real)('税の額・説明を聞かれたら、税の答えに、その法律の1行とボタンを足す', () => {
    const c = ctx([plan, vat, law]);
    for (const q of ['消費税はいくら？', '消費税の税収は？', '消費税の税収は変わった？', '消費税とは？']) {
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual(flow);
      expect(a.text, q).toMatch(/^消費税は26\.7兆円で、/);
      expect(a.text, q).toContain('関連する法律は「飲食料品の消費税率を1%に下げる法律が成立」（成立）です。2027年4月1日からの2年間です。');
      expect(a.actions, q).toEqual([{ label: 'この動きを開く', run: open }]);
    }
    // いつ払うか・いつからある税かは、予算のデータに無い。額では答えず、お金の流れへのボタンを2つめに
    for (const q of ['消費税はいつ払う？', '消費税はいつからある？']) {
      const a = localAnswer(q, c);
      expect(a.action, q).toBeUndefined();
      expect(a.text, q).toMatch(/^この質問には、決まった規則では答えられません。/);
      expect(a.actions?.map(x => x.run), q).toContainEqual(flow);
    }
  });

  it.skipIf(!real)('成立していなければ、検討中の見直しで答えない。ほかの税・ほかの話題・増税を聞かれたら、この法律で答えない', () => {
    const none = ctx([plan, law]);
    // 税収の額でも答えない（お金の流れへのボタンだけ）
    expect(run('消費税はいつから下がる？', none)).toBeUndefined();
    expect(localAnswer('消費税はいつから下がる？', none).actions?.map(x => x.run)).toContainEqual(flow);
    expect(localAnswer('消費税はいくら？', none).text).not.toContain('関連する法律');
    const c = ctx([plan, vat, law]);
    for (const x of [none, c]) {
      expect(run('所得税は下がる？', x)).toBeUndefined();
      expect(localAnswer('所得税は下がる？', x).actions?.map(y => y.run)).toContainEqual({ kind: 'flow', id: 'income', drill: false });
    }
    for (const q of ['ガソリン税はいつ下がる？', '相続税は変わる？', '電気代の減税はいつ？', '増税はある？', '税率が上がるのはいつ？']) expect(run(q, c), q).not.toEqual(open);
  });

  it.skipIf(!real)('成立した法律の一覧に、税の法律も並ぶ。開くのは、それも並ぶ一覧', () => {
    const a = localAnswer('最近成立した法律は？', ctx([plan, vat, law]));
    expect(a.text.split('\n').slice(1).map(l => l.replace(/^・\S+ /, ''))).toEqual(['飲食料品の消費税率を1%に下げる法律が成立（税・成立）', '民法の改正法が公布（法律・公布）']);
    expect(a.action?.run).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    // 「法律」だけなら、「法律」で絞った一覧
    expect(run('最近成立した法律は？', ctx([plan, law]))).toEqual({ kind: 'updates', type: 'law', theme: 'all' });
  });
});

describe('かんたん応答：予算の額が答えにならない質問', () => {
  it.skipIf(!real)('子ども・子育ての予算は、社会保障の全体ではなく、その内訳。ほかの語になっていれば（こども家庭庁・子ども食堂）、額では答えずに名前でさがす', () => {
    const c = ctx();
    const child = real!.use.find(u => u.id === 'social')!.drill!.items.find(i => i.id === 's-child')!;
    for (const q of ['子育ての予算は？', '子どもの予算', 'こどもの予算はいくら？', '子供の予算は？', '子ども・子育ての予算は？', '少子化対策の予算は？', '子育て世帯の予算は？', '子育てにいくら使っている？']) {
      const a = localAnswer(q, c);
      expect(a.action?.run, q).toEqual({ kind: 'flow', id: 's-child', drill: false });
      expect(a.text.startsWith(`${child.name}は${child.v.toFixed(1)}兆円で、社会保障関係費の中の`), q).toBe(true);
    }
    for (const [q, w] of [
      ['こども家庭庁の予算は？', 'こども家庭庁'],
      ['子ども食堂の予算は？', '子ども食堂']
    ] as const) {
      const a = localAnswer(q, c);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
    // 児童福祉・児童虐待は、内訳の名前にないので、社会保障の全体
    expect(localAnswer('児童福祉の予算は？', c).action?.run).toEqual({ kind: 'flow', id: 'social', drill: true });
  });

  it.skipIf(!real)('年齢・保険料・条件・対象・もらえる額を聞く質問に、使いみちの額で答えない。その語でさがすボタンだけ', () => {
    const c = ctx();
    for (const [q, w] of [
      ['年金は何歳から？', '年金'],
      ['年金の対象は？', '年金'],
      ['年金はいくらもらえる？', '年金'],
      ['介護保険料はいくら？', '介護保険料'],
      ['国民健康保険料はいくら？', '国民健康保険料'],
      ['医療の条件は？', '医療']
    ] as const) {
      const a = localAnswer(q, c);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
    // 額・使いみちを聞く質問は、いままでどおり
    expect(localAnswer('年金はいくら？', c).action?.run).toEqual({ kind: 'flow', id: 's-pension', drill: false });
    expect(localAnswer('年金の対象者のための支出はいくら？', c).action?.run).toEqual({ kind: 'flow', id: 's-pension', drill: false });
  });
});

describe('かんたん応答：国の予算の全体と、ほかの年度の額', () => {
  const first = (q: string): string => localAnswer(q, ctx()).text.split('\n')[0]!;

  it.skipIf(!real)('国の予算の全体を聞かれたら、総額・前年度からの増減・推移・大きい使いみち。お金の流れの全体を開く', () => {
    for (const q of ['国の予算はいくら？', '日本の予算は？', '一般会計の総額は？', '今年度の予算はいくら？', '国の予算は全部でいくら？']) {
      const a = localAnswer(q, ctx());
      const lines = a.text.split('\n');
      expect(lines[0], q).toBe('国の予算（一般会計の総額）は122.3兆円です（令和8年度の当初予算）。前年度の当初予算と比べると、7兆1,114億円の増（+6.2%）です。');
      expect(lines[1], q).toBe('当初予算の推移では、平成29年度が97.5兆円、令和8年度が122.3兆円です。');
      expect(lines[2], q).toMatch(/^使いみちでいちばん大きいのは社会保障の39\.1兆円で/);
      expect(a.action?.run, q).toEqual({ kind: 'view', view: 'flow' });
      // 増減は正確な金額の差なので、その資料も出典に
      expect(a.sources?.map(s => s.url), q).toEqual([url('mof-gaisan'), url(real!.fy.exact!.src), url('mof-stat19')]);
    }
    // 名前を言っていれば、その使いみち
    expect(localAnswer('防衛関係費の予算はいくら？', ctx()).action?.run).toEqual({ kind: 'flow', id: 'defense', drill: true });
  });

  it.skipIf(!real)('ほかの年度の額を聞かれたら、その年度の額を先に言ってから、いまの年度の答え。いまの年度の額を、聞かれた年度の額に見せない', () => {
    for (const [q, line] of [
      ['去年の予算はいくら？', '令和7年度の国の予算（一般会計の総額）は、当初予算で115.2兆円です。'],
      ['去年の防衛費は？', '令和7年度の防衛関係費は、当初予算で8.7兆円です。'],
      ['昨年度の税収は？', '令和7年度の税収は、当初予算で77.8兆円です。'],
      ['去年の消費税の税収は？', '令和7年度の消費税は、当初予算で24.9兆円です。'],
      ['去年の年金は？', '令和7年度の年金は、当初予算で13.7兆円です。'],
      // 内訳と税目は、前の年度まで
      ['令和5年度の消費税は？', '令和5年度の消費税の額は、このサイトのデータにありません。'],
      ['来年度の防衛費はいくらになりますか', '令和9年度の防衛関係費の額は、まだこのサイトのデータにありません。']
    ] as const)
      expect(first(q), q).toBe(line);
    // 推移の額（もっと前の年度）
    const trend = real!.use.find(u => u.id === 'defense')!.trend!;
    expect(first('令和2年度の防衛費は？')).toBe(`令和2年度の防衛関係費は、当初予算で${trend.at(-7)!.toFixed(1)}兆円です。`);
    const a = localAnswer('令和2年度の防衛費は？', ctx());
    expect(a.text.split('\n')[1]).toMatch(/^令和8年度の予算では、防衛関係費は9\.0兆円で、/);
    expect(a.action?.run).toEqual({ kind: 'flow', id: 'defense', drill: true });
    expect(a.sources?.map(s => s.url)).toContain(url('mof-stat19'));
    // くらべただけなら、いまの年度の答え（前年度との差と推移が入っている）
    for (const q of ['防衛費は去年より増えた？', '防衛費は去年と比べてどう？']) expect(first(q), q).toMatch(/^防衛関係費は9\.0兆円で、/);
  });

  it.skipIf(!real)('まだ額の無い先の年度の予算は、無いと言ってから、その予算の案件がいまどの段階か', () => {
    const r9 = matter({
      id: 'm:r9',
      title: '令和9年度予算',
      type: 'budget',
      theme: 'whole',
      steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'],
      cur: 0,
      events: [
        { date: '2026-09-04', at: 0, text: '各府省の概算要求の額を公表' },
        { date: '2026-12-03', at: 1, text: '「予算編成の基本方針」を答申' }
      ]
    });
    const model = makeModel({ budget: real!, matters: { generatedAt: '', items: [r9] } });
    const st = new AppStore(model, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-03T03:00:00Z') }).getState();
    const a = localAnswer('来年度の予算はいくら？', { model, state: st, screen: 'ホーム', today: '2026-12-03' });
    expect(a.text.split('\n')[0]).toBe('令和9年度の国の予算（一般会計の総額）の額は、まだこのサイトのデータにありません。');
    // あとは「令和9年度予算はどうなった？」と同じ答え（案件の段階と、これまでの動き）
    const state = localAnswer('令和9年度予算はどうなった？', { model, state: st, screen: 'ホーム', today: '2026-12-03' });
    expect(a.text.split('\n').slice(1).join('\n')).toBe(state.text);
    expect(a.action).toEqual(state.action);
    expect(state.text).toMatch(/^「令和9年度予算」は、いま「.+」の段階です。/);
  });
});

describe('かんたん応答：借金の残高・予算のデータに無い税', () => {
  it.skipIf(!real)('残高（借金の全部）を聞かれたら、データに無いと先に言う。今年度に発行する国債の額を、残高に見せない', () => {
    const none = '国の借金の残高（いままでに借りて、まだ返していない額の全部）は、このサイトのデータにありません。';
    for (const q of ['国債の残高は？', '国の借金は全部でいくらですか', '日本の借金っていくらあるの', '借金はいくら？']) expect(localAnswer(q, ctx()).text.split('\n')[0], q).toBe(none);
    for (const q of ['国債はいくら？', '国債（借金）は全体のどれくらい？', '新しい借金はいくら？', '国債の発行はいくら？']) {
      const { text } = localAnswer(q, ctx());
      expect(text, q).not.toContain(none);
      expect(text, q).toContain('令和8年度に新しく発行する額で、借金の残高ではありません。');
    }
  });

  it.skipIf(!real)('予算のデータに無い税の額を聞かれたら、その税だけの額は無いと言い、入っている財源か、財源の全体を続ける', () => {
    const line = (name: string, inside = ''): string => `「${name}」だけの額は、このサイトのデータにありません（お金の流れは、国の一般会計の予算です）。${inside}`;
    const souzoku = localAnswer('相続税はいくら？', ctx());
    expect(souzoku.text.split('\n')[0]).toBe(line('相続税', '「その他の税」に入っています。'));
    expect(souzoku.action?.run).toEqual({ kind: 'flow', id: 'othertax', drill: false });
    for (const [q, name] of [
      ['固定資産税はいくら？', '固定資産税'],
      ['たばこ税の税収は？', 'たばこ税'],
      ['ふるさと納税の額は？', 'ふるさと納税']
    ] as const) {
      const a = localAnswer(q, ctx());
      expect(a.text.split('\n').slice(0, 2), q).toEqual([line(name), expect.stringMatching(/^財源122\.3兆円のうち、税収は83\.7兆円/)]);
      expect(a.action?.run, q).toEqual({ kind: 'view', view: 'flow' });
    }
    // 税の全体を言うことばは、財源の答え
    for (const q of ['税金はいくら？', '国税はいくら？', '税収はいくら？']) expect(localAnswer(q, ctx()).text, q).toMatch(/^財源122\.3兆円のうち、/);
  });

  it.skipIf(!real)('額のほかのこと（廃止・いつまで・金利）を聞かれたら、財源の額で答えず、その名前でさがすボタンだけ', () => {
    for (const [q, w] of [
      ['ガソリン税の廃止はどうなった', 'ガソリン税'],
      ['定額減税は今年で終わる？', '定額減税'],
      ['住宅ローン減税は来年も続きますか', '住宅ローン減税'],
      ['相続税って何？', '相続税'],
      ['金利はいくら？', '金利']
    ] as const) {
      const a = localAnswer(q, ctx());
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.map(x => x.run), q).toEqual([{ kind: 'search', query: w }]);
    }
  });
});

describe('質問に出てくる予算の名前', () => {
  it.skipIf(!real)('長い名前を取り、財源の名前のあとに「費」が続くものは財源にしない', () => {
    const names = (q: string) => budgetNamesIn(q, real!).map(n => `${n.kind}:${n.item ?? n.id}`);
    expect(names('国債費は全体のどれくらい？')).toEqual(['use:debt']);
    expect(names('その他の税はいくら？')).toEqual(['src:othertax']);
    expect(names('その他収入はいくら？')).toEqual(['src:otherrev']);
    expect(names('その他は何に使われているの？')).toEqual(['use:other']);
    expect(names('国債（借金）は全体のどれくらい？')).toEqual(['src:bond']);
    expect(names('公債費はいくら？')).toEqual([]);
    // 分野と内訳が同じ名前なら分野
    expect(names('地方交付税について教えて')).toEqual(['use:local']);
    expect(names('その他の国の経費と予備費')).toEqual(['item:o-admin', 'item:o-reserve']);
    expect(names('消費税は社会保障に使われるの？')).toEqual(['src:consumption', 'use:social']);
  });
});

describe('かんたん応答の名乗り', () => {
  it('AIではなく、決まった規則で、このサイトのデータから答えることと、答えられることを言う', () => {
    const p = createLocalProvider();
    expect(p.kind).toBe('local');
    expect(p.modeLabel).toBe(CHAT_MODE_LABEL);
    expect(CHAT_MODE_LABEL).not.toMatch(/試作/);
    expect(CHAT_FOOTNOTE).toMatch(/AIではなく/);
    expect(CHAT_FOOTNOTE).toMatch(/決まった規則/);
    expect(CHAT_FOOTNOTE).toMatch(/何も送りません/);
    expect(CHAT_FOOTNOTE).not.toMatch(/公開版|試作|サンプル/);
  });
});
