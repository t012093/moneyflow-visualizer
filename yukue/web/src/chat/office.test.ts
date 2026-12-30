import { describe, expect, it } from 'vitest';
import { SHORT_NAMES } from '../../../shared/offices.ts';
import { tidyText } from '../lib/text.ts';
import { acts, ask, ctxOf, data, model, open, rsIndex } from '../test/realData.ts';
import { runViewAction } from './actions.ts';
import { localAnswer } from './local.ts';
import { isOf, OFFICE_NAMES, officeAsk, underOf } from './office.ts';

/** 府省の名前を言った質問の見分け（chat/office.ts）と、その答え（chat/local.ts の ansOffice）。数と題は、実際のデータ（yukue/data）から読む */
const read = (q: string): string => {
  const o = officeAsk(q);
  return o ? `${o.name}：${o.want}${o.body ? '：機関' : ''}` : '';
};

describe('どの府省の、何を聞いているか', () => {
  it('名前（略した名前も）と、聞いていること', () => {
    const SAID: Record<string, readonly string[]> = {
      '厚生労働省：news': ['厚労省の最近の動きは？', '厚生労働省の動き', '厚労省が決めたことは？', '厚生労働省で決まったことを教えて', '厚労省のニュースを見せて'],
      '厚生労働省：projects': ['厚生労働省の事業は？', '厚労省の予算はいくら？', '厚生労働省は何にお金を使っている？', '厚生労働省の事業で一番大きいのは？'],
      '厚生労働省：programs': ['厚生労働省の補助金は？', '厚労省の給付金を教えて'],
      '厚生労働省：about': ['厚生労働省とは？', '厚労省は何をしている？', '厚労省って何？'],
      '経済産業省：projects': ['経済産業省の支出先は？', '経産省の今年の予算は？'],
      '気象庁：projects': ['気象庁の予算は？'],
      '国際協力機構：projects：機関': ['JICAの予算は？', 'ＪＩＣＡの予算は？'],
      '日本銀行：news：機関': ['日銀の発表は？']
    };
    for (const [want, qs] of Object.entries(SAID)) for (const q of qs) expect(read(q), q).toBe(want);
  });

  it('ほかの話題・法律のことがあるとき、長い語の一部のときは、答えない', () => {
    for (const q of ['厚生労働省の年金の動きは？', '厚生労働省の法律は？', '法務省の法案は？', '経産省の半導体の補助金は？', '内閣府令は？', '総務省統計局は？', '環境大臣は？', '財務省の大臣は誰？', '東京都の補助金は？', '大阪市の動きは？', '省エネの補助金は？']) expect(read(q), q).toBe('');
  });

  it('どの名前も、略した名前も、自分の名前として読む', () => {
    for (const n of OFFICE_NAMES) expect(read(`${n}の動きは？`), n).toBe(`${n}：news`);
    for (const [short, name] of Object.entries(SHORT_NAMES)) expect(officeAsk(`${short}の動きは？`)?.name, short).toBe(name);
  });

  it('データに出てくる府省・委員会は、すべて知っている（政策の動きの発表元・行政事業レビューの府省・制度の担当）', () => {
    const known = (n: string): boolean => OFFICE_NAMES.some(x => isOf(n, x));
    const from = model.updates.map(u => u.ministry).filter(m => /[省庁府]|委員会|内閣官房|検査院|官邸/.test(m) && !/の法案$|議案情報/.test(m));
    expect([...new Set(from)].filter(m => !m.split('・').every(known))).toEqual([]);
    expect(rsIndex.ministries.map(m => tidyText(m.name).split(' ').at(-1)!).filter(n => !OFFICE_NAMES.includes(n))).toEqual([]);
    const by = model.programs.flatMap(p => p.by.split(/[・（）、。]/)).filter(x => /[省庁]$|^内閣府$/.test(x));
    expect(by.length).toBeGreaterThan(0);
    expect([...new Set(by)].filter(x => !OFFICE_NAMES.includes(x))).toEqual([]);
  });

  it('発表元の欄（「財務・総務省」「内閣府本府」）に、その府省があるか', () => {
    expect(isOf('財務・総務省', '財務省')).toBe(true);
    expect(isOf('財務・総務省', '総務省')).toBe(true);
    expect(isOf('内閣府本府', '内閣府')).toBe(true);
    expect(isOf('金融庁', '財務省')).toBe(false);
    expect(underOf('経済産業省')).toContain('中小企業庁');
  });
});

describe('府省の答え（実際のデータ）', () => {
  const newsOf = (name: string) => model.visibleUpdates.filter(u => isOf(u.ministry, name));

  it('動き：その府省の数と、新しいもの。どの行も、その府省の動きの題', () => {
    for (const name of OFFICE_NAMES) {
      const news = newsOf(name);
      const a = ask(`${name}の動きは？`);
      if (!news.length) {
        expect(a.text, name).not.toMatch(/件を載せています。新しいものから/);
        continue;
      }
      expect(a.text.split('\n')[0], name).toBe(`${name}の動きは、${news.length}件を載せています。新しいものから、次のとおりです。`);
      const rows = a.text.split('\n').slice(1).filter(l => l.startsWith('・'));
      expect(rows.length, name).toBe(Math.min(news.length, 4));
      for (const [i, r] of rows.entries()) expect(r, name).toContain(news[i]!.title);
      expect(acts(a)[0]?.run, name).toEqual({ kind: 'search', query: name });
    }
  });

  it('予算・事業：事業の数と当初予算の合計は、「事業と支出先」と同じ。防衛省の予算は、予算の分野の答え。ボタンは、その府省にしぼった一覧を開く', () => {
    for (const m of rsIndex.ministries) {
      const name = tidyText(m.name).split(' ').at(-1)!;
      const a = ask(`${name}の事業は？`);
      expect(a.text.split('\n')[0], name).toContain(`${name}の事業は、${m.projects.toLocaleString('ja-JP')}件を載せています。`);
      expect(a.action?.run, name).toEqual({ kind: 'projects', ministry: m.id });
    }
    const m = rsIndex.ministries.find(x => x.name === '厚生労働省')!;
    const store = open();
    runViewAction(store, ask('厚労省の予算は？').action!.run);
    expect([store.getState().view, store.getState().arg]).toEqual(['projects', `m=${m.id}`]);
    expect(ask('防衛省の予算は？').action?.run.kind).toBe('flow');
  });

  it('予算・事業：一覧をまだ読んでいない・読めなかったときは、数を言わずに、見られる所を言う', () => {
    const q = '厚生労働省の予算は？';
    const wait = localAnswer(q, ctxOf(open()), undefined, { index: () => undefined, page: () => undefined });
    const fail = localAnswer(q, ctxOf(open()), undefined, { index: () => null, page: () => null });
    expect(wait.text).toBe('府省ごとの事業と予算は、「事業と支出先」で見られます。');
    expect(fail.text).toBe('事業の一覧を読み込めませんでした。府省ごとの事業と予算は、「事業と支出先」で見られます。');
    expect(wait.actions?.[0]?.run).toEqual({ kind: 'view', view: 'projects' });
  });

  it('制度：担当がその府省の制度の数と名前。無ければ、無いと言う', () => {
    const NAMES = ['厚生労働省', '経済産業省', '文部科学省', '内閣府', 'こども家庭庁', 'デジタル庁', '環境省'];
    for (const name of NAMES) {
      const list = data.programs.filter(p => underOf(name).some(x => p.by.includes(x)));
      const head = ask(`${name}の補助金は？`).text.split('\n')[0]!;
      if (list.length) expect(head, name).toMatch(new RegExp(`^${name}が担当の制度は、${list.length}件です`));
      else expect(head, name).toBe(`${name}が担当の制度は、このサイトの制度の一覧にはありません。`);
    }
    expect(NAMES.some(n => !data.programs.some(p => p.by.includes(n)))).toBe(true);
  });

  it('府省ではない機関は、その名前でさがす', () => {
    // 事業や支出先のデータに、その名前があるとき（読みこむ前は、分からないので、同じ答え）
    for (const hit of [true, null]) expect(acts(localAnswer('JICAの事業は？', ctxOf(open()), () => hit))[0]?.run).toMatchObject({ kind: 'search' });
  });
});
