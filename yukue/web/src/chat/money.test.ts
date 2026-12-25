import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { amountText } from '../lib/format.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel, program } from '../test/fixtures.ts';
import type { BudgetFile } from '../types.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatContext, ChatReply } from './types.ts';

/* お金の流れの答え（money.ts）が、額のほかのことを聞かれたときに、聞かれたことに答えたように見せないこと。額は、実際の予算データ（yukue/data/budget/current.json）から */
const file = fileURLToPath(new URL('../../../data/budget/current.json', import.meta.url));
const real = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as BudgetFile) : null;

const model = real && makeModel({ budget: real, programs: [program({ id: 'jidou', name: '児童手当', aud: ['family'] }), program({ id: 'shinmono', name: 'ものづくり補助金', aud: ['biz'] })] });
function ctx(): ChatContext {
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-12-17T03:00:00Z') };
  const state = new AppStore(model!, env).getState();
  return { model: model!, state, screen: screenLabel(model!, state), today: '2026-12-17' };
}
/** 最後の引数は、そのことばで、サイトの中をさがして当たるか。ここでは、1語なら当たり、2語を並べると当たらない */
const ask = (q: string): ChatReply => localAnswer(q, ctx(), words => !words.includes(' '));
const first = (q: string): string => ask(q).text.split('\n')[0]!;
const use = (id: string) => real!.use.find(u => u.id === id)!;
const item = (id: string, sub: string) => use(id).drill!.items.find(x => x.id === sub)!;

describe.skipIf(!real)('お金の流れの答え：額のほかのことを聞かれたとき', () => {
  it('国のお金のことと分かれば、入っていないことを先に言ってから、額', () => {
    for (const [q, line] of [
      ['防衛費の増税は？', '「増税」のことは、この答えに入っていません。'],
      ['防衛費はなぜ増えた？', '理由は、この答えに入っていません。'],
      ['防衛費は決まった？', 'この答えは、国の予算の額だけです。'],
      ['防衛費をいくら使った？', 'いくら使ったか、いくら残っているかは、このサイトのデータにありません。']
    ] as const) {
      const a = ask(q);
      expect(a.text.split('\n')[0], q).toBe(line);
      expect(a.text, q).toContain(`防衛関係費は${amountText(use('defense'))}で`);
      expect(a.action?.run, q).toMatchObject({ kind: 'flow', id: 'defense' });
    }
  });

  it('自分のお金や手続きのことなら、額では答えずに、さがすボタンと、国の予算の額だという断り', () => {
    for (const [q, words, name] of [
      ['医療費控除はいくらから？', '医療費控除', '医療'],
      ['年金の支給日は？', '年金', '年金'],
      ['私の年金はいくら？', '年金', '年金'],
      ['所得税の確定申告はいつまで？', '確定申告', '所得税']
    ] as const) {
      const a = ask(q);
      expect(a.action, q).toBeUndefined();
      expect(a.actions?.[0]?.run, q).toEqual({ kind: 'search', query: words });
      expect(a.text, q).toContain(`お金の流れにある「${name}」の数字は、国の予算の額です。`);
      expect(a.text, q).not.toMatch(/兆円|億円/);
    }
  });

  it('自分や会社の借金に、国債の額で答えない', () => {
    for (const q of ['住宅ローンの返済がきつい', '会社の借金を返せない', 'カードの借金はどうすればいい？', '住宅ローンの金利は？']) {
      const a = ask(q);
      expect(a.text, q).not.toMatch(/兆円|国債/);
      expect(a.actions?.[0]?.run.kind, q).toBe('search');
    }
    expect(first('国の借金はいくら？')).toBe('国の借金の残高（いままでに借りて、まだ返していない額の全部）は、このサイトのデータにありません。');
  });

  it('予算のデータに無い税は、それだけの額は無いと言ってから、「その他の税」か、税収の全体', () => {
    expect(first('相続税はいくら？')).toBe('「相続税」だけの額は、このサイトのデータにありません（お金の流れは、国の一般会計の予算です）。「その他の税」に入っています。');
    expect(ask('相続税はいくら？').action?.run).toMatchObject({ kind: 'flow', id: 'othertax' });
    expect(first('ガソリン税はいくら？')).toBe('「ガソリン税」だけの額は、このサイトのデータにありません（お金の流れは、国の一般会計の予算です）。');
  });

  it('補正後の額は、データに無いと言ってから、当初予算の額', () => {
    expect(first('補正後の防衛費は？')).toBe('補正予算を入れた額は、このサイトのデータにありません。下は、当初予算の額です。');
    expect(first('補正後の予算は？')).toMatch(/^補正予算を入れた額は、このサイトのデータにありません。下は、当初予算の額です。/);
  });
});

describe.skipIf(!real)('お金の流れの答え：聞き方', () => {
  it('「お金の流れ」は、画面の名前：予算のこと', () => {
    for (const q of ['お金の流れは？', 'お金の流れを見せて']) {
      expect(first(q), q).toContain(`国の予算（一般会計の総額）は${amountText({ v: real!.fy.total, exact: real!.fy.exact })}です`);
      expect(ask(q).action?.run, q).toEqual({ kind: 'view', view: 'flow' });
    }
    expect(ask('防衛のお金の流れは？').action?.run).toMatchObject({ kind: 'flow', id: 'defense' });
  });

  it('予算がいくらで成立したかは、成立した法律の一覧ではなく、額', () => {
    for (const q of ['予算はいくらで成立した？', '今年度の予算はいくらに決まった？']) expect(first(q), q).toMatch(/^国の予算（一般会計の総額）は/);
    expect(first('防衛費はいくらに決まった？')).toMatch(/^防衛関係費は/);
  });

  it('支援にあてるお金は、制度の一覧ではなく、額。補助金や手当の名前もあれば、制度のほう', () => {
    for (const q of ['子育て支援の予算は？', '子育て支援にいくら使っている？']) expect(first(q), q).toMatch(new RegExp(`^${item('social', 's-child').name}は${amountText(item('social', 's-child'))}で`));
    for (const q of ['中小企業支援の予算は？', '中小企業への支援の予算は？']) expect(first(q), q).toMatch(new RegExp(`^${item('industry', 'n-sme').name}は${amountText(item('industry', 'n-sme'))}で`));
    // 予算のデータに無いものは、さがすボタン（どの制度の一覧も、答えにならない）
    expect(ask('ウクライナ支援の予算は？').actions?.[0]?.run.kind).toBe('search');
    expect(ask('子育て支援の補助金は？').text).toContain('児童手当');
  });

  it('1人あたり：使いみちは答えに入っている。内訳・財源・総額は、足す', () => {
    const per = (v: number): string => `人口1人あたりにすると${model!.fmt.pc(v)}です。`;
    expect(first('防衛費は1人あたりいくら？')).toContain(per(use('defense').v));
    expect(first('国の予算は1人あたりいくら？')).toBe(`国の予算（一般会計の総額）の${amountText({ v: real!.fy.total, exact: real!.fy.exact })}は、${per(real!.fy.exact!.oku / 10000)}`);
    expect(ask('国民一人当たりの借金は？').text.split('\n').at(-1)).toMatch(/^国債（借金）の\S+円は、人口1人あたりにすると約\S+万円です。$/);
    expect(ask('年金は国民1人あたりいくら？').text).toMatch(/人口1人あたりにすると約/);
  });

  it('名前を並べてくらべる：多いほうと差、または、並べた額。年度を並べれば、年度ごとの額', () => {
    const [d, e] = [use('defense'), use('edu')];
    expect(first('防衛と教育どっちが多い？')).toMatch(new RegExp(`^額が大きいのは${d.v > e.v ? '防衛' : '教育'}`));
    expect(first('社会保障と防衛の違いは？')).toMatch(/^令和\d+年度の予算での、社会保障と防衛の額です。$/);
    const years = ask('令和3年度と令和5年度の防衛費は？').text.split('\n');
    expect(years[0]).toMatch(/^令和3年度の防衛関係費は、当初予算で\S+兆円です。$/);
    expect(years[1]).toMatch(/^令和5年度の防衛関係費は、当初予算で\S+兆円です。$/);
  });

  it('順位：増えた・減った・小さい・いちばん多かった年', () => {
    expect(first('いちばん増えた予算は？')).toMatch(/^使いみちで、前年度の当初予算からいちばん増えたのは、\S+です（\S+円の増、\+\d+\.\d%）。/);
    expect(ask('いちばん減った予算は？').text).toMatch(/前年度の当初予算(?:からいちばん減ったのは、|より減ったものはありません。)/);
    const least = [...real!.use].sort((a, b) => a.v - b.v)[0]!;
    expect(first('一番少ない予算は？')).toContain(`いちばん小さいのは${least.name}`);
    const most = Math.max(...use('defense').trend!);
    expect(first('防衛費がいちばん多かった年は？')).toContain(`の${amountText({ v: most })}です。`);
    expect(first('10年で一番増えた予算は？')).toMatch(/^当初予算の推移（\S+と\S+）でくらべると、いちばん増えたのは\S+です。$/);
  });
});
