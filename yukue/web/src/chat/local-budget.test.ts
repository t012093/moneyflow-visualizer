import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAT_FOOTNOTE, CHAT_MODE_LABEL } from '../content.ts';
import { pageLead } from '../lib/flowPage.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { budgetNamesIn, createLocalProvider, localAnswer } from './local.ts';
import { screenLabel, suggestions } from './screen.ts';
import type { ChatContext } from './types.ts';

/* かんたん応答のお金の流れの答えが、実際の予算データ（yukue/data/budget/fy2026.json）のとおりになっているか */
const file = fileURLToPath(new URL('../../../data/budget/fy2026.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

function ctx(): ChatContext {
  const model = makeModel({ budget: real! });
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
    expect(a.text).toContain('防衛関係費は9.0兆円で、国の予算の7.3%にあたります。人口1人あたりにすると約7.3万円です。');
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
    expect(one.text).toMatch(/^消費税は26\.7兆円で、国の予算の財源の21\.8%です。前年度の当初予算と比べると、1兆7,800億円の増（\+7\.1%）です。/);
    // 使いみちを決めた法律（データの rule）も言うので、その法律も出典に
    expect(one.text).toContain(real!.src.find(s => s.id === 'consumption')!.rule!.text);
    expect(one.sources?.map(s => s.url)).toEqual([url('mof-point'), url('mof-yosetsu'), url('egov-shouhizei')]);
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
    expect(debt.text).toMatch(/^国債費は31\.3兆円で、国の予算の25\.6%にあたります。/);
    expect(debt.text).not.toContain('国債（借金）は');
    expect(debt.action?.run).toEqual({ kind: 'flow', id: 'debt', drill: true });
    const defense = localAnswer('防衛費は全体のどれくらい？', c);
    expect(defense.text).toMatch(/^防衛関係費は9\.0兆円で、国の予算の7\.3%にあたります。/);
    expect(defense.action?.run).toEqual({ kind: 'flow', id: 'defense', drill: true });
    const social = localAnswer('社会保障は全体のどれくらい？', c);
    expect(social.text).toMatch(/^社会保障関係費は39\.1兆円で、国の予算の31\.9%にあたります。/);
    expect(social.action?.run).toEqual({ kind: 'flow', id: 'social', drill: true });
    // 財源の名前なら財源で答える
    const bond = localAnswer('国債（借金）は全体のどれくらい？', c);
    expect(bond.text).toMatch(/^国債（借金）は29\.6兆円で、国の予算の財源の24\.2%です。/);
    expect(bond.action?.run).toEqual({ kind: 'flow', id: 'bond', drill: false });
    // 借金の返済・利払いは、財源の国債ではなく使いみちの国債費
    for (const q of ['国の借金の返済にいくら使っている？', '国債の利払いはいくら？']) expect(localAnswer(q, c).action?.run, q).toEqual({ kind: 'flow', id: 'debt', drill: true });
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
        // 何のお金かの説明を先に、そのあとに額
        expect(a.text.startsWith(`${pageLead({ kind: 'use', use: u }, '2026-12-03')}\n${u.long}は`), where).toBe(true);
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
