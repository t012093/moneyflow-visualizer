import { describe, expect, it } from 'vitest';
import type { AppData } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { startSay } from '../lib/changes.ts';
import { AppStore, type Env } from '../state/store.ts';
import { changesOf } from '../state/updatesPage.ts';
import { addDays } from '../test/days.ts';
import { appData, matter, update } from '../test/fixtures.ts';
import { data as realData, lastDay, today as realDay } from '../test/realData.ts';
import type { Change, DietSession, Matter, UpdateItem } from '../types.ts';
import { firstLinks } from './links.ts';
import { localAnswer } from './local.ts';
import { screenLabel } from './screen.ts';
import type { ChatReply } from './types.ts';

/** 「政策の動き」のページの節を、見出しのことばで聞かれた答え（pageSays.ts）：本数・何が・いくらに・いつからが、ページと同じこと */
const DAY = '2026-12-31';
const SESSIONS: DietSession[] = [
  { no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' },
  { no: 221, kind: '特別会', from: '2026-02-18', to: '2026-07-25' }
];
const STEPS = ['国会審議', '成立', '公布', '施行'];
const change = (name: string, over: Partial<Change> = {}): Change => ({ name, to: '新しくする', start: { none: '記載なし' }, checked: DAY, ...over });

interface Made {
  u: UpdateItem;
  m: Matter | null;
}
/** 法案1本。label は、成立した法律なら「公布」、止まったものなら、国会の記録のことば */
function bill(id: string, title: string, label: string, changes: Change[], over: Partial<UpdateItem> = {}, sent = '2026-10-20'): Made {
  const [cur, stop] = [label === '公布' ? 2 : 0, /未了|議了|不要/.test(label)];
  const u = update({
    id: `curated:${id}`,
    sourceId: 'curated',
    title,
    type: 'law',
    date: '2026-12-18',
    importance: 60,
    summary: `${title}の説明です。`,
    stage: { steps: STEPS, index: cur, label },
    links: [{ name: '衆議院の記録', url: `https://example.go.jp/${id}` }],
    ...(changes.length ? { changes } : {}),
    ...over
  });
  const events = [{ date: sent, at: 0, text: '提出' }, ...(cur ? [{ date: '2026-12-14', at: 1, text: '参議院で可決し、成立' }, { date: u.date, at: 2, text: '公布（法律第1号）' }] : stop ? [{ date: '2026-12-14', at: 0, text: label === '参議院議了' ? '参議院で否決' : label }] : [])];
  return { u, m: matter({ id: `gian:${id}`, title: over.originalTitle ?? `${title}の法律`, type: 'law', origin: 'bill', steps: STEPS, cur, events, updateIds: [u.id], updatedAt: events.at(-1)!.date, ...(stop ? { stop: label } : {}) }) };
}
/** 閣議で決めた、政府の案 */
const plan = (id: string, title: string, changes: Change[]): Made => ({
  u: update({ id: `curated:${id}`, sourceId: 'curated', title, type: 'budget', date: '2026-12-25', importance: 70, summary: `${title}の説明です。`, stage: { steps: ['要望', '閣議決定', '国会審議', '成立', '施行'], index: 1, label: '閣議決定' }, links: [{ name: '財務省', url: `https://example.go.jp/${id}` }], changes }),
  m: null
});

const VAT = bill('kaku-222-1', '飲食料品の消費税率を下げる法律が公布', '公布', [change('飲食料品の消費税', { from: '8%', to: '1%', start: { on: '2027-04-01' } }), change('働く人への支援金', { to: '最大2.7万円', start: { fy: 2027 } })], { importance: 92 });
const SEATS = bill('shu-222-3', '衆議院の議員を減らす法律が公布', '公布', [change('衆議院の議員の数', { from: '465人', to: '434人', start: { none: '未定' } })], { importance: 78 });
const PAY = bill('kaku-222-8', '検察官の給料を変える法律が公布', '公布', [change('検察官', { group: '公務員の給料', to: '給料の額を変える' })]);
const PORT = bill('kaku-222-9', '港の法律が公布', '公布', []);
const LAWS = [VAT, SEATS, PAY, PORT];

interface Set {
  day?: string;
  sessions?: DietSession[];
}
function asker(made: readonly Made[], { day = DAY, sessions = SESSIONS }: Set = {}): (q: string) => ChatReply {
  const generatedAt = `${day}T01:00:00.000Z`;
  return askOn(appData({ updates: { generatedAt, items: made.map(x => x.u) }, matters: { generatedAt, sessions, items: made.flatMap(x => (x.m ? [x.m] : [])) } }), day);
}
function askOn(data: AppData, day: string): (q: string) => ChatReply {
  const now = new Date(`${day}T12:00:00+09:00`);
  const model = buildModel(data, undefined, now.getTime());
  const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now };
  const store = new AppStore(model, env);
  return q => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: day });
}

describe('決まったこと', () => {
  const MAIN = ['・飲食料品の消費税：8%から1%に（2027年4月1日（木）から）', '・働く人への支援金：最大2.7万円（2027年度から。「飲食料品の消費税」と同じ法律）', '・衆議院の議員の数：465人から434人に（始まる日は、まだ決まっていません）'];

  it('どの国会で何本できたかと、変わることを大事な順に（同じ法律のものは、そう言う）。中身をまだ書いていない法律は、題で。1行だけの小さな法律は、残りの数に', () => {
    const a = asker(LAWS)('国会で何が決まった？');
    expect(a.text).toBe(['12月23日（水）に閉じた国会で、4本の法律ができました。', 'おもなものは、次のとおりです。', ...MAIN, '・港の法律が公布', 'ほかの1本も、「政策の動き」のページで見られます。'].join('\n'));
    // ボタンは、はじめの2つの行（1つの動きに2つあれば、2つめの行も）と、ページ
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'update', id: 'curated:kaku-222-1' }, { kind: 'update', id: 'curated:kaku-222-1~2' }, { kind: 'updates', type: 'all', theme: 'all' }]);
    // 出典の番号は、並べた行の順
    expect(a.sources).toEqual([{ name: '衆議院の記録（1件目）', url: 'https://example.go.jp/kaku-222-1' }, { name: '衆議院の記録（3件目）', url: 'https://example.go.jp/shu-222-3' }]);
    for (const q of ['成立した法律は？', '決まった法律は？', '成立した法律は何本？', '臨時国会で何が決まった？', '第222回国会で成立した法律は？']) expect(asker(LAWS)(q), q).toEqual(a);
  });

  it('1本の法律で変わることが多くても、おもなものに並べるのは、その法律からは2つまで。ほかの法律で足りなければ、残りからも', () => {
    const many = bill('kaku-222-10', '税制改正の法律が公布', '公布', ['年収の壁', '会社の減税', '暗号資産の税', '海外の通販の税', '電子データの調べ'].map(name => change(name)), { importance: 99 });
    const shown = (made: readonly Made[]): string[] => asker(made)('国会で何が決まった？').text.split('\n').flatMap(l => /^・(.+?)[：が]/.exec(l)?.[1] ?? []);
    const own = (made: readonly Made[]): number => shown(made).filter(n => many.u.changes!.some(c => c.name === n)).length;
    const others = ['橋', '道', '川'].map((w, i) => bill(`kaku-222-2${i}`, `${w}の法律が公布`, '公布', [change(`${w}の利用料`)], { importance: 50 }));
    expect(shown([many, ...others])).toEqual(['年収の壁', '会社の減税', '橋の利用料', '道の利用料', '川の利用料']);
    // ほかに1本しか無ければ、その法律の残りからも
    expect(own([many, others[0]!])).toBe(shown([many, others[0]!]).length - 1);
  });

  it('「前の国会で」：閉じたばかりの国会の本数と、その前の国会の法律。その前の国会の記録が無ければ、そう言う', () => {
    const before = bill('kaku-221-5', '港の利用料の法律が公布', '公布', [change('港の利用料', { to: '無料' })], { date: '2026-06-10' }, '2026-04-02');
    const past = { ...before, m: { ...before.m!, events: before.m!.events.map(e => (e.at === 1 ? { ...e, date: '2026-06-03' } : e)) } };
    for (const q of ['前の国会で決まった法律は？', '前の国会で何が決まった？', 'その前の国会で成立した法律は？', '前の国会は何本の法律ができた？']) {
      expect(asker([...LAWS, past])(q).text, q).toBe(['12月23日（水）に閉じた国会で、4本の法律ができました。', 'その前の特別国会（第221回）でできた法律は、1本です。', '・港の利用料：無料（始まる日は、書かれていません）'].join('\n'));
    }
    expect(asker(LAWS)('前の国会で決まった法律は？').text).toMatch(/^その前の国会でできた法律は、記録にありません。載せているのは、臨時国会（第222回）のものです。\n/);
  });

  it('小さな法律だけなら、それを並べる。全部並べたら、「おもなもの」と言わない', () => {
    expect(asker([PAY])('国会で何が決まった？').text).toBe('12月23日（水）に閉じた国会で、1本の法律ができました。\n・検察官：給料の額を変える（始まる日は、書かれていません）');
  });

  it('言われた国会の記録が無ければ、無いことと、どの国会のものを載せているか', () => {
    const [head, ...rest] = asker(LAWS)('特別国会で決まったことは？').text.split('\n');
    expect(head).toBe('特別国会でできた法律は、記録にありません。載せているのは、臨時国会（第222回）のものです。');
    expect(rest.join('\n')).toBe(asker(LAWS)('国会で何が決まった？').text);
    expect(asker(LAWS)('第220回国会で成立した法律は？').text).toMatch(/^第220回国会でできた法律は、記録にありません。/);
    // 会期の記録が無くても、本数は、その国会のものだけ
    expect(asker(LAWS, { sessions: [] })('国会で何が決まった？').text).toMatch(/^第222回国会でできた法律は、4本です。\n/);
  });

  describe('新しい国会が始まったあと', () => {
    const later = { day: '2027-02-01', sessions: [{ no: 223, kind: '常会' as const, from: '2027-01-20', to: '2027-06-18' }, ...SESSIONS] };
    const talk = bill('kaku-223-2', '道の法律案', '衆議院で審議中', [], {}, '2027-01-25');

    it('まだ1本もできていなければ、そのことと、その前の国会のもの', () => {
      const lines = asker([...LAWS, talk], later)('国会で何が決まった？').text.split('\n');
      expect(lines.slice(0, 4)).toEqual(['1月20日（水）に始まった国会で、2月1日（月）までに、できた法律はありません。', 'その前の臨時国会（第222回）でできた法律は、4本です。', 'おもなものは、次のとおりです。', '・飲食料品の消費税：8%から1%に（4月1日（木）から）']);
      expect(lines.at(-1)).toBe('ほかの1本も、「政策の動き」のページで見られます。');
    });
    it('できた法律の中身をまだ書いていなければ、その題と、その前の国会のもの', () => {
      const made = bill('kaku-223-1', '新しい国会の法律が成立', '公布', [], { date: '2027-01-30' }, '2027-01-21');
      const text = asker([...LAWS, made, talk], later)('国会で何が決まった？').text;
      expect(text).toMatch(/^1月20日（水）に始まった国会で、2月1日（月）までに、1本の法律ができました。\n・新しい国会の法律が成立\nその前の臨時国会（第222回）でできた法律は、4本です。\nおもなものは、次のとおりです。\n・飲食料品の消費税：/);
      expect(text).toMatch(/\nほかに1本あります。$/);
    });
  });

  it('前の国会から引き継いで、いまの国会で成立した法律は、いまの国会のもの', () => {
    const over = bill('shu-221-7', '森の法律が公布', '公布', [change('森の手入れの補助', { to: '最大30万円', start: { on: '2027-04-01' } })], { importance: 95 }, '2026-04-02');
    const text = asker([...LAWS, over])('国会で何が決まった？').text;
    expect(text.split('\n').slice(0, 3)).toEqual(['12月23日（水）に閉じた国会で、5本の法律ができました。', 'おもなものは、次のとおりです。', '・森の手入れの補助：最大30万円（2027年4月1日（木）から）']);
    expect(asker([...LAWS, over])('特別国会で決まったことは？').text).toMatch(/^特別国会でできた法律は、記録にありません。/);
  });

  it('時期を言っていれば、その時期に成立した法律（bills.ts）。中身を書いた法律が1本も無ければ、これまでどおり、新しい順の動き', () => {
    expect(asker(LAWS)('12月に成立した法律は？').text).toBe(
      ['12月31日（木）までの記録で、12月に成立した法律は4件です。', '・飲食料品の消費税と、働く人への支援金：12月14日（月）に成立', '・衆議院の議員の数：12月14日（月）に成立', '・検察官：12月14日（月）に成立', '・港の法律が公布の法律：12月14日（月）に成立'].join('\n')
    );
    // 会期の記録があるいちばん前の国会より前のことなら、どの国会からのものを載せているかも
    expect(asker(LAWS)('1月に成立した法律は？').text).toBe(['12月31日（木）までの記録で、1月に成立した法律はありません。', 'いちばん新しく成立したのは、次の法律です。', '・飲食料品の消費税と、働く人への支援金：12月14日（月）に成立', 'このサイトに載せている法律は、10月5日（月）に始まった国会からのものです。それより前のものは、入っていません。'].join('\n'));
    // 会期の記録が無ければ、いつからの動きを載せているか
    expect(asker(LAWS, { sessions: [] })('12月に成立した法律は？').text).toMatch(/\nこのサイトに載せているのは、12月18日（金）からの動きです。それより前のものは、入っていないことがあります。$/);
    expect(asker([PORT])('国会で何が決まった？').text).toBe('12月31日（木）までの記録で、成立した法律は1件です。\n最近、成立・公布された法律です。\n・12月18日（金） 港の法律が公布（法律・公布）');
  });

  it('国会とも政府とも言っていなければ、法律と、閣議で決まったこと', () => {
    const text = asker([...LAWS, plan('yosan', '令和9年度予算の政府案を閣議決定', [change('2027年度の国の予算', { to: '151.7兆円' })])])('何が決まった？').text;
    expect(text).toBe(['12月23日（水）に閉じた国会で、4本の法律ができました。', 'おもなものは、次のとおりです。', ...MAIN, '閣議で決まったこと', '・12月25日（金） 令和9年度予算の政府案を閣議決定（予算・閣議決定）'].join('\n'));
  });
});

describe('政府の案と、まだ決まっていないこと', () => {
  const BUDGET = plan('yosan', '令和9年度予算の政府案を閣議決定', [change('2027年度の国の予算', { from: '122.3兆円', to: '151.7兆円', start: { month: '2027-04' } }), change('2歳児の保育料', { to: '無料', label: 'これから', start: { fy: 2027 } })]);
  const VOTE = bill('shu-222-8', '選挙運動の年齢を下げる法律案', '衆議院で審議中', [change('選挙運動をしてよい年齢', { to: '15歳から' })], {}, '2026-12-08');
  const same = (id: string, sent: string, label: string): Made => bill(id, `障害のある子どもの手当の法律案（${id}）、成立せず`, label, [change('障害のある子どもの手当', { to: '所得の制限をなくす' })], { originalTitle: '手当の法律の一部を改正する法律案' }, sent);
  // 国会に出た日の順とは、ちがう順に入れておく
  const LOST = [same('san-222-10', '2026-12-04', '未了'), same('san-222-5', '2026-11-18', '未了'), bill('san-222-2', '消費税を下げる法律案、成立せず', '議決不要', [change('消費税を、一律5%に', { to: 'インボイスもやめる' })], {}, '2026-10-30')];
  const GONE = ['・消費税を、一律5%に：インボイスもやめる（国会で、採決しないことに）', '・障害のある子どもの手当（11月18日に出た案）：所得の制限をなくす（話し合いが終わらず）', '・障害のある子どもの手当（12月4日に出た案）：所得の制限をなくす（話し合いが終わらず）'];
  const ask = asker([...LAWS, BUDGET, VOTE, ...LOST]);

  it('「政府の案は？」：いつ閣議で決めたかと、まだ決まりではないこと。無ければ、無いこと', () => {
    const a = ask('政府の案は？');
    expect(a.text).toBe(['政府の案は、2件です。12月25日（金）に、閣議で決めたものです。まだ決まりではありません。国会で可決されると、決まります。', '・2027年度の国の予算：122.3兆円から151.7兆円に（2027年4月から）', '・2歳児の保育料：無料に（2027年度から）'].join('\n'));
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'update', id: 'curated:yosan' }, { kind: 'update', id: 'curated:yosan~2' }, { kind: 'updates', type: 'all', theme: 'all' }]);
    expect(asker(LAWS)('政府の案は？').text).toBe('政府が決めて、国会でまだ決まっていない案は、記録にありません。');
  });

  it('「法律にならなかった案は？」：国会に出た日の順に、どうなったかを、ふだんのことばで', () => {
    expect(ask('法律にならなかった案は？').text).toBe(['12月23日（水）に閉じた国会で、法律にならなかった案は、3件です。', ...GONE].join('\n'));
    for (const q of ['成立しなかった法案は？', '通らなかった法律は？']) expect(ask(q), q).toEqual(ask('法律にならなかった案は？'));
    // 何をする案かを書いた記録が1つも無ければ、止まった日の並び（bills.ts）
    expect(asker([PORT, bill('san-222-4', '森の法律案、成立せず', '未了', [])])('成立しなかった法案は？').text).toBe('12月31日（木）までの記録で、法律にならなかった法案は1件です。\n・森の法律案、成立せずの法律：話し合いが終わらず、成立せず');
  });

  it('中身をまだ書いていない法律案は、題で。AIが書いた題には、印', () => {
    const own = bill('kaku-222-20', '川の法律案', '衆議院で審議中', [], {}, '2026-12-01');
    const ai = bill('shu-222-20', 'AIが書いた題', '衆議院で審議中', [], { enriched: 'ai', originalTitle: '港湾法の一部を改正する法律案' }, '2026-12-01');
    const asked = asker([...LAWS, BUDGET, own, ai]);
    // 国会に出した法律案があれば、「12月25日に決めた」とまとめて言わない
    expect(asked('政府の案は？').text.split('\n')).toEqual(['政府の案は、3件です。まだ決まりではありません。国会で可決されると、決まります。', '・2027年度の国の予算：122.3兆円から151.7兆円に（2027年4月から）', '・2歳児の保育料：無料に（2027年度から）', '・川の法律案']);
    expect(asked('まだ決まっていないことは？').text.split('\n').slice(0, 2)).toEqual(['国会で話し合いが続いている、議員の案は、1件です。', '・［AI要約］AIが書いた題']);
  });

  it('「まだ決まっていないことは？」：話し合いが続いている案、政府の案があること、法律にならなかった案。「これから決まることは？」には、もう成立しない案を並べない', () => {
    const TALK = ['国会で話し合いが続いている、議員の案は、1件です。', '・選挙運動をしてよい年齢：15歳から'];
    expect(ask('まだ決まっていないことは？').text).toBe([...TALK, '政府の案（2件）も、まだ決まりではありません。「政府の案は？」と聞くと見られます。', '12月23日（水）に閉じた国会で、法律にならなかった案は、3件です。', ...GONE].join('\n'));
    expect(ask('これから決まることは？').text).toBe(['この先の見通しは、載せていません。', ask('政府の案は？').text, ...TALK].join('\n'));
    expect(asker(LAWS)('まだ決まっていないことは？').text).toBe('国会で話し合いが続いている、議員の案は、記録にありません。');
  });
});

describe('部品', () => {
  it('いつからか：始まる日が決まっていない・書かれていないなら、そのこと', () => {
    const say = (start?: Change['start']): string => startSay(change('手当', start ? { start } : {}), DAY);
    expect([say({ on: '2027-04-01' }), say({ none: '未定' }), say({ none: '記載なし' })]).toEqual(['2027年4月1日（木）から', '始まる日は、まだ決まっていません', '始まる日は、書かれていません']);
    expect(startSay({}, DAY)).toBe('');
  });
  it('出典は、1件に1つずつ、4つまで。名前が同じなら、並べた順の番号', () => {
    const u = (id: string, ...names: string[]): UpdateItem => update({ id, links: names.map((name, i) => ({ name, url: `https://example.go.jp/${id}/${i}` })) });
    const [a, b, c] = [u('a', '厚生労働省', '本文'), u('b', '厚生労働省'), u('c', '財務省')];
    expect(firstLinks([a, a, b, c])?.map(l => l.name)).toEqual(['厚生労働省（1件目）', '厚生労働省（3件目）', '財務省']);
    expect(firstLinks([a, u('d', '法務省'), u('e', '環境省'), u('f', '総務省'), c])).toHaveLength(4);
    expect(firstLinks([u('g')])).toBeUndefined();
  });
});

describe('実際のデータで', () => {
  it('本数も、行の名前も、ページにあるもの。ボタンは、その行を開く', () => {
    for (const day of [realDay, lastDay, addDays(lastDay, 8)]) {
      const ask = askOn(realData, day);
      const model = buildModel(realData, undefined, Date.parse(`${day}T12:00:00+09:00`));
      const page = changesOf(model, day);
      const rows = (a: ChatReply): string[] => a.text.split('\n').filter(l => l.startsWith('・'));
      const laws = ask('国会で何が決まった？');
      if (page.session) expect(laws.text, day).toContain(page.session);
      const names = [...page.laws.rows.map(r => r.c.name), ...page.laws.groups.flatMap(g => g.lines.map(l => l.name))];
      expect(rows(laws).length).toBeGreaterThan(0);
      for (const r of rows(laws)) expect(names.some(n => r.startsWith(`・${n}`)) || model.updates.some(u => r === `・${u.title}`), `${day} ${r}`).toBe(true);
      expect(new Set(laws.sources?.map(l => l.url)).size).toBe(laws.sources?.length);
      const drafts = ask('政府の案は？');
      const n = page.drafts.n;
      if (n) expect(drafts.text, day).toContain(`政府の案は、${n}件です。`);
      expect(rows(drafts).length, day).toBe(n > 9 ? 8 : n);
      const gone = rows(ask('法律にならなかった案は？'));
      const stopped = page.undecided.stopped;
      if (stopped.some(l => l.c)) expect(gone.map(r => stopped.findIndex(l => r.startsWith(`・${l.name}`))), day).toEqual(gone.map((_, i) => i));
      for (const a of [laws, drafts]) {
        for (const { run } of a.actions ?? []) if (run.kind === 'update') expect(model.upById.has(run.id.replace(/~\d+$/, '')), run.id).toBe(true);
      }
    }
  });
});
