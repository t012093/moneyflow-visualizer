import { describe, expect, it } from 'vitest';
import { DATA_FILES, LOAD_TEXT } from '../data/load.ts';
import { buildModel, type Model } from '../data/model.ts';
import { dayText, eventDateLabel, jstDayOf } from '../lib/dates.ts';
import { billShort } from '../lib/flow2/bills.ts';
import { AppStore, type Env } from '../state/store.ts';
import { addDays } from '../test/days.ts';
import { sessionOf } from '../../../shared/session.ts';
import { appData, matter, update } from '../test/fixtures.ts';
import { data as realData, lastDay, today as realDay } from '../test/realData.ts';
import { worked } from '../test/worked.ts';
import type { AppData } from '../data/load.ts';
import type { Matter, UpdateItem } from '../types.ts';
import { AGO, billAsk, billBy, billContent, billMentioned, billTopic, lawOnly, lawTimeAsk, outcomeTopic } from './bills.ts';
import { changeSaid } from './changeSaid.ts';
import { localAnswer } from './local.ts';
import { exampleParts, screenLabel, suggestions } from './screen.ts';
import type { ChatContext, ChatReply } from './types.ts';

const DAY = '2026-12-18';
/** 行の名前：人が書いた「変わること」の名前の、はじめのもの。無ければ、法律の短い名前 */
const calledAs = (m: Matter): string => realData.updates.items.find(u => m.updateIds.includes(u.id) && u.changes?.length)?.changes![0]!.name ?? billShort(m.title);
/** 実際のデータの、いつまでの記録か（画面の日から見た書き方。年がちがえば、年から） */
const upTo = (on: string): string => dayText(jstDayOf(realData.matters.generatedAt)!, on);

function asker(data: AppData, today: string): (q: string) => ChatReply {
  const now = new Date(`${today}T10:00:00+09:00`);
  const model = buildModel(data, undefined, now.getTime());
  const env: Env = { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now };
  const store = new AppStore(model, env);
  return q => localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today });
}

const STEPS = ['国会審議', '成立', '公布', '施行'];
/** 国会の議案1件（案件と、同じ id の動き。段階のことばは、動きの呼び名から） */
const bill = (id: string, title: string, label: string, over: Partial<Matter>): { m: Matter; u: ReturnType<typeof update> } => {
  const m = matter({ id: `gian:${id}`, title, type: 'law', steps: STEPS, cur: 0, origin: 'bill', updateIds: [`gian:${id}`], updatedAt: over.events?.at(-1)?.date ?? '2026-12-01', ...over });
  return { m, u: update({ id: m.id, title, type: 'law', date: m.updatedAt, stage: { steps: STEPS, index: m.cur, label } }) };
};
const BILLS = [
  bill('kaku-222-1', '港の法律', '成立', { cur: 1, events: [{ date: '2026-11-20', at: 0, text: '提出' }, { date: '2026-12-15', at: 1, text: '参議院で可決し、成立' }] }),
  bill('san-222-2', '否決された法律案', '参議院議了', { stop: '参議院議了', events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }] }),
  bill('san-222-3', '議決不要の法律案', '議決不要', { stop: '議決不要', events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で議決不要' }] }),
  bill('shu-222-4', '選挙の法律案', '衆議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
  bill('shu-222-5', 'スポーツの法律案', '参議院で審議中', { events: [{ date: '2026-12-01', at: 0, text: '提出' }, { date: '2026-12-02', at: 0, text: '衆議院で可決' }] }),
  bill('san-222-6', '国籍の法律案', '参議院で審議中', { events: [{ date: '2026-12-04', at: 0, text: '提出' }] })
];
const DATA = appData({
  matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: [...BILLS.map(b => b.m), matter({ id: 'm:budget', type: 'budget', title: '令和9年度予算', steps: ['概算要求', '国会審議', '成立'], cur: 1, origin: 'curated' })] },
  updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: BILLS.map(b => b.u) }
});

describe('法案を、段階で聞いているか', () => {
  const want = (q: string): string | undefined => billAsk(q)?.want;

  it('審議中・止まった・可決された・段階を言わない', () => {
    for (const q of ['審議中の法案は？', 'いま国会で審議中の法案は？', '国会で審議されている法案を教えて', '提出中の法案は？', '検討中の法案は？', 'まだ成立していない法案は？', '審議中の法律案は何件ある？', 'いま国会で何を審議している？', '国会でいま何が話し合われている？', '審議中の法律は？', '決まりそうな法案は？']) expect(want(q), q).toBe('now');
    for (const q of ['否決された法案は？', '廃案になった法案は？', '撤回された法案は？', '成立しなかった法案は？', '否決された法律はある？']) expect(want(q), q).toBe('stopped');
    for (const q of ['可決された法案は？', '可決した法案は？', '成立した法案は？', '最近成立した法案は？', '今国会で成立した法案は？', '国会を通った法案は？']) expect(want(q), q).toBe('passed');
    // 数を聞く言い方
    for (const q of ['審議中の法律はいくつ？', '審議中の法律は何本ありますか', '審議中の法案はいくつある？']) expect(want(q), q).toBe(want('審議中の法案は？'));
    expect(want('成立しなかった法律は何件？')).toBe('stopped');
    for (const q of ['法案は？', '法案の一覧は？', '今国会の法案は？', '国会に提出された法案は？', '話題の法案は？', '法案の審議状況は？', '国会に出ている法案の一覧を見せて']) expect(want(q), q).toBe('all');
    expect(billAsk('参議院で審議中の法案は？')?.house).toBe('参議院');
    expect(billAsk('衆院で審議している法案は？')?.house).toBe('衆議院');
  });

  it('「法案」と言わずに、ほかに審議中のもの・一覧を聞く言い方と、「このあと」', () => {
    for (const q of ['ほかに審議中のやつは？', 'ほかに審議中の法案ってどれくらいある？', '審議中のものを全部見せて', '審議中の一覧が見たい', '審議中の案件は？']) expect(want(q), q).toBe('now');
    for (const q of ['審議中のまちの計画は？', '審議中の条例は？', '審議会のもの', 'ほかにやつは？']) expect(billAsk(q), q).toBeNull();
    expect(billAsk('このあと成立しそうな法案は？')?.ahead).toBeTruthy();
  });

  it('「いつ成立する？」の「成立」は、これからのこと（成立した法案を聞いているのではない）', () => {
    for (const q of ['法案はいつ成立する？', '法案はいつ成立しますか？', '法案はいつ通る？', '法案はいつごろ可決される？', '法案はいつ決まる？']) expect(billAsk(q), q).toMatchObject({ want: 'all', ahead: true });
    for (const q of ['法案はいつ成立した？', '成立した法案はいつ公布される？']) expect(billAsk(q)?.ahead, q).toBeFalsy();
  });

  it('話題・名前・ウォッチの頼みがあれば、答えない。成立した法律は、これまでの答え（local.ts）', () => {
    for (const q of ['消費税の法案は？', '公職選挙法の法案は審議中？', '子育ての法案は？', '審議中の法案をウォッチして', '法案が成立したら教えて', '法案の動きは？', '法案とは？', '法案って何？', '法案の賛否は？', '成立した法律は？', '最近成立した法律は？', '通常国会の法案は？', '審議会の予定は？', '補助金の審査は？'])
      expect(billAsk(q), q).toBeNull();
  });
});

describe('答え', () => {
  const ask = asker(DATA, DAY);

  it('審議中の法案：審議中のものだけを、院といっしょに。先に可決した院と日も。否決・成立・予算は入れない', () => {
    const a = ask('審議中の法案は？');
    expect(a.text).toBe(
      ['12月17日（木）までの記録で、審議中の法案は3件です。', '・選挙の法律案：衆議院で審議中', '・国籍の法律案：参議院で審議中', '・スポーツの法律案：参議院で審議中。衆議院では12月2日（水）に可決'].join('\n')
    );
    // 並べたものがすべてなので、画面は動かさず、ボタンだけ
    expect(a.action).toBeUndefined();
    expect(a.actions?.map(x => x.run)).toEqual([{ kind: 'search', query: '審議中' }, { kind: 'updates', type: 'law', theme: 'all' }]);
    expect(ask('衆議院で審議中の法案は？').text).toBe('12月17日（木）までの記録で、衆議院で審議中の法案は1件です。\n・選挙の法律案：衆議院で審議中');
  });

  it('出した人だけを言った質問：その人たちが出したものだけを。どの党が出したかは、記録に無いと先に言う', () => {
    const [vote, nation, sports] = ['・選挙の法律案：衆議院で審議中', '・国籍の法律案：参議院で審議中', '・スポーツの法律案：参議院で審議中。衆議院では12月2日（水）に可決'];
    const head = '12月17日（木）までの記録で、';
    const members = `${head}議員が出した、審議中の法案は3件です。\n${vote}\n${nation}\n${sports}\nこのほか、法律にならなかった法案が2件あります。`;
    for (const q of ['議員立法は？', '議員立法の法案は？', '議員立法は何件？', '議員が出した法案は？', '国会議員が提出した法案は？', '国会に出ている議員立法は？']) expect(ask(q).text, q).toBe(members);
    for (const q of ['野党の法案は？', '野党が出した法案は何がある？']) expect(ask(q).text, q).toBe(`どの党が出した法案かは、記録にありません。\n${members}`);
    expect(ask('衆議院議員が出した法案は？').text).toBe(`${head}衆議院議員が出した、審議中の法案は2件です。\n${vote}\n${sports}`);
    expect(ask('参議院議員提出の法案は？').text).toBe(`${head}参議院議員が出した、審議中の法案は1件です。\n${nation}\nこのほか、法律にならなかった法案が2件あります。`);
    for (const q of ['政府が出した法案は？', '内閣提出の法案は？']) expect(ask(q).text, q).toBe(`${head}内閣が出した、審議中の法案はありません。\nこのほか、成立した法律が1件あります。`);
    // 段階を言っていれば、その段階のものだけ。出した人は、前にも、あとにも
    expect(ask('審議中の議員立法は？').text).toBe(members.replace(/\n[^\n]*$/, ''));
    expect(ask('参議院で審議中の議員立法は？').text).toBe(`${head}議員が出した、参議院で審議中の法案は2件です。\n${nation}\n${sports}`);
    for (const q of ['政府が出した法律は？', '内閣が出して成立した法案は？', '内閣が出した法案で成立したものは？']) expect(ask(q).text, q).toBe(`${head}内閣が出した法案のうち、成立したものは1件です。\n・港の法律：12月15日（火）成立`);
    expect(ask('成立した議員立法は？').text).toBe(`${head}議員が出した法案のうち、成立したものはありません。`);
    expect(ask('衆議院で可決された議員立法は？').text).toBe(`${head}議員が出した、衆議院で可決され、成立していない法案は1件です。\n${sports}`);
    expect(ask('野党が出して否決された法案は？').text).toBe(
      ['どの党が出した法案かは、記録にありません。', `${head}議員が出した、否決された法案は1件です。`, '・否決された法律案：12月14日（月）に参議院で否決', 'このほか、採決しないことになった法案が1件あります。'].join('\n')
    );
    expect(ask('内閣が出して否決された法案は？').text).toContain('内閣が出した、否決された法案はありません。');
    // 話題も言っていれば、その話題の法案（下の「出した人のことば」）。議員という人のことや、ことばの意味は、法案の並びではない
    expect(ask('議員が出したスポーツの法案は？')).toEqual(ask('スポーツの法案は？'));
    for (const q of ['国会議員の給料は？', '議員立法とは？', '議員の数は？']) expect(ask(q).text, q).not.toContain('法案は');
  });

  it('否決された法案：否決されたものだけと、その日。ほかの止まり方は、数とことばだけ', () => {
    expect(ask('否決された法案は？').text).toBe(['12月17日（木）までの記録で、否決された法案は1件です。', '・否決された法律案：12月14日（月）に参議院で否決', 'このほか、採決しないことになった法案が1件あります。'].join('\n'));
    expect(ask('成立しなかった法案は？').text).toBe(['12月17日（木）までの記録で、法律にならなかった法案は2件です。', '・否決された法律案：12月14日（月）に参議院で否決', '・議決不要の法律案：12月14日（月）に参議院で、採決しないことに'].join('\n'));
    // 記録に無い止まり方を聞かれたら、無いと言う
    expect(ask('廃案になった法案は？').text.split('\n').slice(0, 2)).toEqual(['12月17日（木）までの記録で、廃案になった法案はありません。', '法律にならなかった法案は2件です。']);
    expect(ask('衆議院で否決された法案は？').text).toBe('12月17日（木）までの記録で、衆議院で否決された法案はありません。');
  });

  it('「未了」：国会が閉じるまでに、話し合いが終わらなかったこと。「廃案」「審議未了」で聞かれても、その法案。答えでは、国会だけのことばを使わない。同じ名前の法案が2件あれば、出した院と日で見分ける', () => {
    const left = (id: string, title: string, date: string) => bill(id, title, '未了', { stop: '未了', events: [{ date, at: 0, text: '提出' }] });
    const items = [...BILLS, left('san-222-7', '手当の法律の一部を改正する法律案', '2026-11-18'), left('san-222-8', '手当の法律の一部を改正する法律案', '2026-12-04')];
    const say = asker(appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: items.map(b => b.m) }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: items.map(b => b.u) } }), DAY);
    const rows = ['12月4日（金）', '11月18日（水）'].map(d => `・手当の法律の改正（参議院に${d}に提出）：話し合いが終わらず、成立せず`);
    for (const q of ['廃案になった法案は？', '審議未了の法案は？'])
      expect(say(q).text, q).toBe(['12月17日（木）までの記録で、話し合いが終わらず、廃案になった法案は2件です。', ...rows, 'このほか、否決された法案が1件、採決しないことになった法案が1件あります。'].join('\n'));
    expect(say('成立しなかった法案は？').text.split('\n')).toEqual(expect.arrayContaining(['12月17日（木）までの記録で、法律にならなかった法案は4件です。', ...rows]));
    // 名前がちがえば、名前だけ
    expect(say('成立しなかった法案は？').text).toContain('・否決された法律案：12月14日（月）に参議院で否決');
  });

  it('行の名前は、ふだんの呼び方（人が書いた「変わること」の名前）。短い法律の名前を添える。聞いたことばが呼び方に無ければ、長い名前も', () => {
    const named = (id: string, title: string, date: string, name?: string) => {
      const b = bill(id, title, '参議院で審議中', { events: [{ date, at: 0, text: '提出' }] });
      return { m: b.m, u: name ? { ...b.u, changes: [{ name, to: '新しくする', checked: DAY }] } : b.u };
    };
    const long = '特別児童扶養手当等の支給に関する法律';
    const items = [
      named('san-222-1', '児童扶養手当法の一部を改正する法律案', '2026-12-04', 'ひとり親の手当'),
      named('san-222-2', `${long}の一部を改正する法律案`, '2026-11-18', '障害のある子どもの手当'),
      named('san-222-3', `${long}の一部を改正する法律案`, '2026-12-04', '障害のある子どもの手当'),
      named('san-222-4', '森の法律案', '2026-12-05')
    ];
    const say = asker(appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: items.map(b => b.m) }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: items.map(b => b.u) } }), DAY);
    const rows = (q: string): string[] => say(q).text.split('\n').filter(l => l.startsWith('・')).sort();
    expect(rows('審議中の法案は？')).toEqual(
      ['・ひとり親の手当（児童扶養手当法の改正）：参議院で審議中', '・障害のある子どもの手当（参議院に11月18日（水）に提出）：参議院で審議中', '・障害のある子どもの手当（参議院に12月4日（金）に提出）：参議院で審議中', '・森の法律案：参議院で審議中'].sort()
    );
    expect(rows('特別児童扶養手当の法案は？')).toEqual(['11月18日（水）', '12月4日（金）'].map(d => `・障害のある子どもの手当（${long}の改正。参議院に${d}に提出）：参議院で審議中`));
  });

  it('可決された・成立した法案：成立した法律だけ。一方の院だけで可決されたものは、そう言う', () => {
    const { text } = ask('可決された法案は？');
    // ぜんぶで何件かが先。すべて並べているので、「のうち、新しい4件」とは言わない
    expect(text).toContain('12月17日（木）までの記録で、成立した法律は1件です。\n最近、成立・公布された法律です。\n・12月15日（火） 港の法律（法律・成立）');
    expect(text).toContain('\nこのほか、衆議院で可決され、参議院で審議中の法案が1件あります。');
    expect(text).not.toMatch(/否決|選挙の法律案/);
    // 院を言っていれば、その院で可決されて、まだ成立していないものを先に
    expect(ask('衆議院で可決された法案は？').text).toBe(
      ['12月17日（木）までの記録で、衆議院で可決され、成立していない法案は1件です。', '・スポーツの法律案：参議院で審議中。衆議院では12月2日（水）に可決', 'このほか、成立した法律が1件あります。'].join('\n')
    );
    expect(ask('参議院で可決された法案は？').text).toContain('最近、成立・公布された法律です。');
  });

  it('成立した法律は、ぜんぶで何件かを先に言い、並べたのが新しいものだけなら、そう言う。案件のデータが無いときは、数を言わない', () => {
    const more = [1, 2, 3, 4].map(n => bill(`kaku-223-${n}`, `${n}番めの法律`, '公布', { cur: 2, events: [{ date: `2026-11-0${n}`, at: 1, text: '成立' }, { date: `2026-11-1${n}`, at: 2, text: '公布' }] }));
    const all = [...BILLS, ...more];
    const matters = { generatedAt: '2026-12-16T19:30:00.000Z', items: all.map(b => b.m) };
    const updates = { generatedAt: '2026-12-16T19:30:00.000Z', items: all.map(b => b.u) };
    const five = asker(appData({ matters, updates }), DAY);
    for (const q of ['成立した法案は？', '成立した法律は？', '成立した法律は何件？', '最近、成立した法律は？', '法律の数は？']) {
      const [count, head, ...rows] = five(q).text.split('\n');
      expect([count, head], q).toEqual(['12月17日（木）までの記録で、成立した法律は5件です。', '最近、成立・公布された法律のうち、新しい4件です。']);
      expect(rows.filter(r => r.startsWith('・')).slice(0, 4), q).toHaveLength(4);
    }
    // 「注目の」を言っていれば、ぜんぶの数は言わない（注目のものの数ではない）。時期を言っていれば、その時期の数（下の「時期を言って聞かれた法律」）
    expect(five('注目の法律は？').text.split('\n')[0]).toBe('最近、成立・公布された法律のうち、新しい4件です。');
    for (const q of ['去年成立した法律は？', '先月成立した法律は？', '2025年の法律は？', '注目の法律は？']) expect(five(q).text, q).not.toContain('成立した法律は5件');
    // 見つからない話題のかわりに並べるときは、見出しを重ねない
    expect(five('宇宙人の法律は？').text.split('\n').slice(0, 2)).toEqual(['「宇宙人」ということばは、このサイトのデータには見つかりませんでした。かわりに、最近、成立・公布された法律を並べます。', '・12月15日（火） 港の法律（法律・成立）']);
    const lost = asker(appData({ updates, missing: [{ path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow }] }), DAY);
    expect(lost('成立した法律は？').text).toMatch(/^最近、成立・公布された法律のうち、新しい4件です。\n・/);
    // 実際のデータでも、案件の数と同じ（中身を書いた法律があるので、国会ごとの本数で：pageSays.ts）
    const newest = realData.matters.items.filter(m => m.origin === 'bill' && !m.stop && m.cur >= m.steps.indexOf('成立'));
    const no = Math.max(...newest.map(m => sessionOf(m, realData.matters.sessions)!));
    expect(asker(realData, realDay)('成立した法律は何件？').text).toMatch(new RegExp(`、${newest.filter(m => sessionOf(m, realData.matters.sessions) === no).length}本(?:の法律ができました|です)。`));
  });

  it('この先を聞かれたら（「どうなる？」「いつ成立する？」）、見通しは載せていないと言ってから、審議中の法案。成立した法律を並べない', () => {
    for (const q of ['審議中の法案はどうなる？', '法案はどうなる？', '国会審議中の法案はこの先どうなる？', '審議中の法案はいつ成立する？', '審議中の法案の今後の見通しは？', '法案はいつ成立する？', '法案はいつ通る？']) {
      const [head, count, ...rows] = ask(q).text.split('\n');
      expect([head, count], q).toEqual(['この先の見通しは、載せていません。', '12月17日（木）までの記録で、審議中の法案は3件です。']);
      expect(rows.join('\n'), q).toContain('・選挙の法律案：衆議院で審議中');
      expect(rows.join('\n'), q).not.toContain('港の法律');
    }
    // いまのこと・止まった法案なら、言わない
    for (const q of ['審議中の法案はどうなった？', '審議中の法案は？', '廃案になった法案はどうなる？']) expect(ask(q).text, q).not.toContain('見通し');
    expect(ask('廃案になった法案はどうなる？').text).toBe(ask('廃案になった法案は？').text);
  });

  it('継続審議：国会が閉じているあいだの、閉会中審査の法案。無ければ、無いことと、審議中の法案', () => {
    const none = ask('継続審議の法案は？').text.split('\n');
    expect(none.slice(0, 2)).toEqual(['12月17日（木）までの記録で、継続審議となった法案はありません。', '審議中の法案は3件です。']);
    expect(none).toContain('・国籍の法律案：参議院で審議中');
    const kept = [...BILLS, bill('san-222-7', '森の法律案', '参議院で閉会中審査', { events: [{ date: '2026-12-10', at: 0, text: '提出' }] })];
    const later = asker(appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: kept.map(x => x.m) }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: kept.map(x => x.u) } }), DAY);
    for (const q of ['継続審議の法案は？', '継続審議になった法案は？', '閉会中審査の法案は？', '継続審査になっている法案は？'])
      expect(later(q).text, q).toBe('12月17日（木）までの記録で、継続審議の法案は1件です。\n・森の法律案：参議院で継続審議');
    // 審議中のうちなので、審議中の法案にも入る
    expect(later('審議中の法案は？').text).toContain('審議中の法案は4件です。');
  });

  it('「法案は？」：審議中のものと、ほかの法案の数', () => {
    const { text, action } = ask('法案は？');
    expect(text.split('\n')[0]).toBe('12月17日（木）までの記録で、審議中の法案は3件です。');
    expect(text.split('\n').at(-1)).toBe('このほか、成立した法律が1件、法律にならなかった法案が2件あります。');
    expect(action?.run).toEqual({ kind: 'updates', type: 'law', theme: 'all' });
  });

  it('古いデータなら、いつまでの情報かを先に。案件のファイルが無ければ、無いとは言い切らない', () => {
    expect(asker(DATA, '2026-12-25')('審議中の法案は？').text.split('\n').slice(0, 2)).toEqual(['載せている情報は、12月17日（木）までのものです（8日前）。そのあとの動きや補助金は、入っていません。', 'この記録で、審議中の法案は3件です。']);
    // 1件の答えは、その文が、いつまでの記録かを言う（同じことを、はじめにもう一度は言わない）
    const one = asker(DATA, '2026-12-25')('国籍の法案は？').text.split('\n');
    expect(one).toContain('「国籍の法律案」は、12月17日（木）までの記録では、「参議院で審議中」の段階です。そのあとの動きは、入っていません。');
    expect(one.filter(l => l.includes('12月17日（木）まで'))).toHaveLength(1);
    const none = appData({ ...DATA, matters: { generatedAt: '', items: [] } });
    const wait = asker({ ...none, waiting: [DATA_FILES.matters] }, DAY)('審議中の法案は？');
    expect(wait.text).toBe('法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。');
    const failed = asker({ ...none, missing: [{ path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow }] }, DAY)('審議中の法案は？');
    expect(failed.text).toBe('法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。');
    expect(failed.actions?.at(-1)?.run).toEqual({ kind: 'retry', file: 'matters' });
  });

  it('実際のデータで：審議中と言う法案は、成立も否決もしていない国会の議案だけで、そのすべて', () => {
    for (const day of [realDay, addDays(realDay, 8)]) {
      const real = asker(realData, day);
      const items = realData.matters.items.filter(m => m.id.startsWith('gian:'));
      const text = (m: Matter): string => m.events.map(e => e.text).join('｜');
      const passed = items.filter(m => /成立|公布/.test(text(m)) || ['成立', '公布', '施行'].includes(m.steps[m.cur] ?? ''));
      const stopped = items.filter(m => !passed.includes(m) && (m.stop || /否決|撤回|廃案|未了|議決不要/.test(text(m))));
      const open = items.filter(m => !passed.includes(m) && !stopped.includes(m));
      const a = real('いま国会で審議中の法案は？').text;
      expect(a).toContain(open.length ? `審議中の法案は${open.length}件です。` : '審議中の法案はありません。');
      expect(a.split('\n').filter(l => l.startsWith('・')).length).toBe(Math.min(open.length, 8));
      // 名前は、「政策の動き」のページと同じ呼び方（書いていなければ、ホームの「法案のゆくえ」と同じ短い名前）。同じ名前の法案がほかにもあれば、出した院と日を添える
      const twin = (m: Matter): boolean => items.some(x => x.id !== m.id && calledAs(x) === calledAs(m));
      const sent = (m: Matter): string => `${m.id.includes(':san-') ? '参議院' : m.id.includes(':shu-') ? '衆議院' : '国会'}に${eventDateLabel(m.events.find(e => e.text === '提出')!.date, day)}に提出）`;
      const has = (said: string, m: Matter): boolean => said.split('\n').some(l => l.startsWith(`・${calledAs(m)}`) && (!twin(m) || l.includes(sent(m))));
      for (const m of [...passed, ...stopped]) expect(has(a, m), m.title).toBe(false);
      for (const m of open.length <= 8 ? open : []) expect(has(a, m), m.title).toBe(true);
      for (const l of a.split('\n').filter(x => x.startsWith('・'))) expect(l).toMatch(/：[衆参]議院で(?:審議中|継続審議)/);
      const no = real('否決された法案は？').text;
      for (const m of [...passed, ...open]) expect(has(no, m), m.title).toBe(false);
      for (const m of stopped.filter(x => /否決/.test(text(x)))) expect(has(no, m), m.title).toBe(true);
    }
  });
});

describe('時期を言って聞かれた法律（「先月成立した法律は？」）', () => {
  const past = [1, 2, 3, 4].map(n => bill(`kaku-223-${n}`, `${n}番めの法律`, '公布', { cur: 2, events: [{ date: `2026-11-0${n}`, at: 1, text: '参議院で可決し、成立' }, { date: `2026-11-1${n}`, at: 2, text: '公布（法律第1号）' }] }));
  // 成立した日の記録が無いもの：前と後の出来事のあいだ
  const between = bill('shu-223-5', '雪の法律', '成立', { cur: 1, events: [{ date: '2026-11-24', at: 0, text: '衆議院で可決' }, { date: '2026-12-04', at: 1, text: '閣議で公布を決定' }] });
  const files = (bs: readonly { m: Matter; u: ReturnType<typeof update> }[]): AppData => appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: bs.map(x => x.m) }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: bs.map(x => x.u) } });
  const ALL = files([...BILLS, ...past, between]);
  const ask = asker(ALL, DAY);
  const TO = '12月17日（木）までの記録で、';
  const START = 'このサイトに載せているのは、11月11日（水）からの動きです。それより前のものは、入っていないことがあります。';

  it('見分け：時期と、成立・公布した法律だけのとき。これからのこと・ほかの話題・法案は、読まない', () => {
    const read = (q: string): unknown => {
      const a = lawTimeAsk(q, DAY);
      return a === 'ahead' ? a : a && [a.past.from, a.past.to, a.promulgated];
    };
    for (const q of ['先月成立した法律は？', '先月の法律は？', '先月、国会で成立した法律は何件？', '11月に決まった法律は？', '11月中に成立した法案は？', '先月できた法律を教えて', '先月新しくできた法律は？', '先月に成立した法律の数は？']) expect(read(q), q).toEqual(['2026-11-01', '2026-11-30', false]);
    for (const q of ['今年公布された法律は？', '今年公布された法律は何件？']) expect(read(q), q).toEqual(['2026-01-01', DAY, true]);
    for (const q of ['成立した法律は？', '最近成立した法律は？', '法律は？', '今年成立する法律は？', '今月成立しそうな法律は？', '来年成立する法律は？', '今年の法案は？', '11月の動きは？', '去年の予算は？', '去年の消費税の法律は？', '先月成立した防衛の法律は？', '先月成立した法律をウォッチして', '法律が成立したら教えて', '13月に成立した法律は？'])
      expect(lawTimeAsk(q, DAY), q).toBeNull();
  });

  it('これから来る時期の法律は、見通しを載せていないと言って、審議中の法案', () => {
    for (const q of ['来年の法律は？', '2027年の法律は？', '今後の法律は？']) expect(lawTimeAsk(q, DAY), q).toBe('ahead');
    for (const q of ['来年成立する法律は？', '来年の法律は？', '2027年の法律は？', '今後の法律は？']) {
      const a = ask(q).text.split('\n');
      expect(a[0], q).toBe('この先の見通しは、載せていません。');
      expect(a[1], q).toMatch(/審議中の法案は\d+件です。$/);
    }
  });

  it('はじめと終わりを言った間・漢数字の年', () => {
    expect(ask('11月1日から11月3日までに成立した法律は？').text.split('\n')[0]).toBe(`${TO}11月1日（日）から11月3日（火）までに成立した法律は3件です。`);
    expect(ask('二年前に成立した法律は？').text.split('\n')[0]).toBe(`${TO}2年前（2024年）に成立した法律はありません。`);
  });

  it('その間に成立した数と、新しいものから、日といっしょに。記録より前の時期が入っていれば、そう言う', () => {
    expect(ask('先月成立した法律は？').text).toBe([`${TO}先月（11月）に成立した法律は4件です。`, ...[4, 3, 2, 1].map(n => `・${n}番めの法律：11月${n}日（${'日月火水'[n - 1]}）に成立`), START].join('\n'));
    expect(ask('12月に成立した法律は何件？').text).toBe(`${TO}12月に成立した法律は1件です。\n・港の法律：12月15日（火）に成立`);
    // 日の記録が無いものは、いつからいつまでのあいだかを言う。その間がおさまる時期にだけ数える
    const year = ask('今年成立した法律は？').text.split('\n');
    expect(year[0]).toBe(`${TO}今年（2026年）に成立した法律は6件です。`);
    expect(year).toContain('・雪の法律：11月24日（火）から12月4日（金）までのあいだに成立');
    expect(ask('11月までに成立した法律は？').text.split('\n')[0]).toBe(`${TO}11月までに成立した法律は4件です。`);
    expect(ask('11月から成立した法律は？').text.split('\n')[0]).toBe(`${TO}11月からきょうまでに成立した法律は6件です。`);
    expect(ask('今年成立した法律は？').actions?.map(a => a.run)).toEqual([{ kind: 'updates', type: 'law', theme: 'all' }]);
  });

  it('無ければ、無いことと、いちばん新しいもの。多ければ、残りの数', () => {
    expect(ask('去年成立した法律は？').text).toBe([`${TO}去年（2025年）に成立した法律はありません。`, 'いちばん新しく成立したのは、次の法律です。', '・港の法律：12月15日（火）に成立', START].join('\n'));
    // 年が明ければ、「今年」は新しい年
    expect(asker(ALL, '2027-01-01')('今年成立した法律は？').text).toContain('今年（2027年）に成立した法律はありません。');
    expect(asker(ALL, '2027-01-01')('去年成立した法律は？').text).toContain('去年（2026年）に成立した法律は6件です。');
    const many = Array.from({ length: 10 }, (_, i) => bill(`kaku-224-${i + 1}`, `法律その${i + 1}`, '成立', { cur: 1, events: [{ date: `2026-12-${String(i + 1).padStart(2, '0')}`, at: 1, text: '成立' }] }));
    const lines = asker(files(many), DAY)('今月成立した法律は？').text.split('\n');
    expect(lines[0]).toBe(`${TO}今月（12月）に成立した法律は10件です。`);
    expect(lines.filter(l => l.startsWith('・'))).toHaveLength(8);
    expect(lines[1]).toBe('・法律その10：12月10日（木）に成立');
    expect(lines).toContain('ほかに2件あります。');
  });

  it('公布：公布の日で数え、公布された日の記録がまだない法律の数も。可決：一方の院で可決された法案も', () => {
    const p = ask('先月公布された法律は？').text.split('\n');
    expect(p[0]).toBe(`${TO}先月（11月）に公布された法律は4件です。`);
    expect(p[1]).toBe('・4番めの法律：11月14日（土）に公布');
    expect(p).toContain('成立していて、公布された日の記録がまだない法律が、ほかに2件あります。');
    const half = ask('12月に可決された法案は？').text;
    expect(half).toContain('12月に成立した法律は1件です。');
    expect(half).toContain('このほか、一方の院で可決され、成立していない法案が1件あります。\n・スポーツの法律案：参議院で審議中。衆議院では12月2日（水）に可決');
    expect(ask('先月可決された法案は？').text).not.toContain('一方の院で可決');
  });

  it('古いデータなら、いつまでの情報かを先に。成立した日が1つも分からないファイルなら、無いとは言わず、政策の動きから', () => {
    const old = asker(ALL, '2026-12-30')('先月成立した法律は？').text.split('\n');
    expect(old[0]).toMatch(/^載せている情報は、12月17日（木）までのものです/);
    expect(old[1]).toBe('この記録で、先月（11月）に成立した法律は4件です。');
    // 日の記録が無いものだけが残っていれば、その数
    const lost = bill('shu-223-6', '日の無い法律', '成立', { cur: 1, events: [{ date: '2026-12-10', at: 1, text: '閣議の案件' }] });
    expect(asker(files([...past, lost]), DAY)('先月成立した法律は？').text).toContain('\n成立した日の記録がない法律が、ほかに1件あります。');
    const none = asker(appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: [] }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: past.map(x => x.u) } }), DAY);
    expect(none('先月成立した法律は？').text).toMatch(/^最近、成立・公布された法律/);
  });

  it('実際のデータで：年と月の数は、案件の記録と同じ', () => {
    // 法案の記録は、動きを集めた日より後のことがある（「12月」は、見ている日まで）
    const real = asker(realData, lastDay);
    const laws = realData.matters.items.filter(m => m.origin === 'bill' && !m.stop && m.cur >= m.steps.indexOf('成立'));
    const days = laws.flatMap(m => m.events.filter(e => /し、成立$|^成立/.test(e.text)).slice(0, 1).map(e => e.date));
    const [newest = ''] = [...days].sort().reverse();
    const ym = newest.slice(0, 7);
    const said = `${Number(ym.slice(0, 4))}年${Number(ym.slice(5))}月`;
    // 日の記録が無いものは、前と後の出来事がその月におさまれば、入る
    const n = Number(/に成立した法律は(\d+)件です。/.exec(real(`${said}に成立した法律は？`).text)?.[1]);
    const exact = days.filter(d => d.startsWith(ym)).length;
    expect(n).toBeGreaterThanOrEqual(exact);
    expect(n).toBeLessThanOrEqual(exact + laws.length - days.length);
    expect(real('2019年に成立した法律は？').text).toMatch(/2019年に成立した法律はありません。\nいちばん新しく成立したのは、次の法律です。\n・.+に成立/);
  });
});

describe('話題や名前を言った法案', () => {
  it('見分け：話題のことば。段階だけ・ウォッチの頼み・「どうなった？」・ほかのことは、読まない', () => {
    for (const [q, w] of [['国籍法の改正は？', '国籍法'], ['水俣病の法案は？', '水俣病'], ['選挙に関する法案は？', '選挙'], ['公職選挙法の改正は審議中？', '公職選挙法'], ['国籍法の改正案はどこまで進んだ？', '国籍法'], ['豪雪地帯の法改正は？', '豪雪地帯'], ['国籍法の改正について教えて', '国籍法'], ['いま国会に出ている選挙の法案は？', '選挙'], ['国籍法の改正は成立した？', '国籍法'], ['審議中の選挙の法案は？', '選挙'], ['参議院で審議中の選挙の法案は？', '選挙'], ['否決された消費税の法案は？', '消費税'], ['成立した選挙の法案は？', '選挙'], ['公職選挙法改正案は？', '公職選挙法'], ['憲法改正は？', '憲法'], ['水俣病の法律は？', '水俣病'], ['国籍法の改正はいつ成立する？', '国籍法'], ['国籍法の改正はいつから？', '国籍法']] as const)
      expect(billTopic(q), q).toBe(w);
    for (const q of ['審議中の法案は？', '法案は？', '国籍法の改正はどうなった？', '国籍法の改正は、その後どうなった？', '国籍法の改正が成立したら教えて', '国籍法の改正をウォッチして', '国籍法は？', '国籍法の改正の予算は？', '国籍法の改正の内容は？', '改正は？', '法改正は？', '法律は？', '無料の法律相談は？'])
      expect(billTopic(q), q).toBeNull();
    // どの法律の題にもあることば・出し手だけなら、話題ではない（「法律の改正は？」に、「法律」の入った題を全部並べない）
    for (const q of ['法律の改正は？', '制度の改正は？', '国の改正は？', '措置の改正は？', '特別措置法の改正は？', '規制の改正は？', '関係の改正は？', '等の改正は？', '主な改正は？', '議員の法案は？', '政府の法案は？', '野党の法案は？', '国の法律は？', 'この法律は？', '税の法律は？', '税法の改正は？', '最近の法改正は？', '主な法改正は？', '今月成立した法律は？'])
      expect(billTopic(q), q).toBeNull();
  });

  const ask = asker(DATA, DAY);
  it('1件なら、その法案の「その後どうなった？」と同じ答え', () => {
    const now = ask('「スポーツの法律案」は、その後どうなった？');
    expect(now.text).toContain('いま「参議院で審議中」の段階です');
    for (const q of ['スポーツの法案は？', 'スポーツの法案は審議中？', 'スポーツの法案はどこまで進んだ？', 'スポーツの法案について教えて']) expect(ask(q), q).toEqual(now);
    // 題に無いことばは、これまでどおり、ほかの規則が答える
    expect(ask('医療の法案は？').text).not.toContain('段階です');
  });

  it('実際のデータで：段階で聞いた答えの行の名前で、そのまま聞ける。同じことばの法案が2件以上なら、どれも、段階といっしょに', () => {
    for (const day of [realDay, addDays(lastDay, 8)]) {
      const real = asker(realData, day);
      const items = realData.matters.items.filter(m => m.id.startsWith('gian:'));
      for (const l of real('審議中の法案は？').text.split('\n').filter(x => x.startsWith('・'))) {
        const name = l.slice(1, l.lastIndexOf('：')).replace(/（[^）]*(?:（.）[^）]*)*）$/, '');
        const a = real(`${name}は？`).text;
        // 人が書いた「変わること」の名前なら、その中身（chat/changeSaid.ts）
        const own = realData.updates.items.flatMap(u => (u.changes ?? []).map(c => ({ u, c }))).find(x => x.c.name === name);
        if (own) {
          expect(a, name).toContain((own.c.qa ?? own.u.qa)!.what);
          continue;
        }
        const m = items.find(x => billShort(x.title) === name)!;
        const same = items.filter(x => /の改正$/.test(name) && x.title.includes(name.replace(/の改正$/, '')));
        if (same.length > 1) expect(a, name).toContain('件です。');
        else expect(a, name).toContain(day === realDay ? `「${m.title}」は、いま「` : `「${m.title}」は、${upTo(day)}までの記録では、「`);
        expect(a, name).toContain(same.length > 1 ? l : 'これまでの動き');
      }
      const many = ['選挙', '給付金', '消費税', '手当'].filter(w => items.filter(m => m.title.includes(w)).length > 1);
      for (const w of many) {
        const mine = items.filter(m => m.title.includes(w));
        const a = real(`${w}の法案は？`);
        // 呼び方だけにそのことばのある法案は、そのあとに分けて並べる
        const [own = '', also = ''] = a.text.split(`\nこのほか、呼び方に「${w}」が入った`);
        const rows = own.split('\n').filter(x => x.startsWith('・'));
        const more = also.split('\n').filter(x => x.startsWith('・'));
        for (const x of more) expect(rows, w).not.toContain(x);
        // 成立したものは、法律と言う（題の終わりが「案」でないもの）
        const bills = mine.filter(m => /案$/.test(m.title)).length;
        expect(a.text, w).toContain(`名前に「${w}」が入った${bills === mine.length ? '法案' : bills ? '法案と法律' : '法律'}は、${mine.length}件です。`);
        expect(rows.length, w).toBe(Math.min(8, mine.length));
        // 行のどこかに、聞いたことばがある（ふだんの呼び方に無ければ、法律の名前を添える）
        for (const x of rows) expect(x, w).toContain(w);
        for (const x of rows) expect(x, w).toMatch(/：(?:[衆参]議院で(?:審議中|継続審議)|(?:\d{4}年)?\d+月\d+日（.）(?:成立|公布|に[衆参]議院で(?:否決|、採決しないことに))|撤回|話し合いが終わらず、成立せず)/);
        expect(a.action, w).toBeUndefined();
        expect(a.actions?.[0]?.run, w).toEqual({ kind: 'search', query: w });
      }
      // 分野の名前の中のことば（「産業・エネルギー」）なら、その分野の動きのあとに、名前にそのことばのある法案
      const field = items.filter(m => m.title.includes('エネルギー')).length;
      if (field > 1) {
        const [own = '', also = ''] = real('エネルギーの法案は？').text.split('\nこのほか、');
        expect(own).toMatch(/産業・エネルギーに関係する、法律と法案の動きです。\n・/);
        expect(also).toMatch(new RegExp(`^(?:${upTo(day)}までの|この)記録で、名前に「エネルギー」が入った(?:法案|法律|法案と法律)が${field}件あります。\\n・`));
        expect(also.split('\n').filter(x => x.startsWith('・'))).toHaveLength(Math.min(3, field));
      }
    }
  });

  it('実際のデータで：題をそのまま。題の途中のことばなら、何でさがしたかを先に。「…法」の名前の法案が無ければ、「法」のない名前で', () => {
    const real = asker(realData, realDay);
    const items = realData.matters.items.filter(m => m.id.startsWith('gian:'));
    const now = (m: Matter): string => real(`「${m.title}」は、その後どうなった？`).text;
    for (const m of items) {
      // 同じ題の法案が2件以上なら、どれのことかを決めずに並べる
      if (items.filter(x => x.title === m.title).length > 1) {
        expect(real(`${m.title}は？`).text, m.title).toMatch(/という題の案件が、\d+件あります。|は、\d+件です。/);
        continue;
      }
      expect(real(`${m.title}は？`).text, m.title).toBe(now(m));
      // かぎかっこで引いた題は、これまでどおり、その動きの説明（local.ts の ansUpdate）。動きの題が、人が書いた別の題なら、題そのままと同じ
      const quoted = real(`「${m.title}」は？`).text;
      if (realData.updates.items.some(u => u.title === m.title)) expect(quoted, m.title).toContain('いまの段階は「');
      else expect(quoted, m.title).toBe(now(m));
    }
    // 「警察」のような短いことばも、題のはじめにあるだけでは、その法律の名前ではない
    const inside = ['水俣病', '給与', 'タンカー', '土地', '警察'].flatMap(w => {
      const mine = items.filter(m => m.title.includes(w));
      return mine.length === 1 ? [{ w, m: mine[0]! }] : [];
    });
    for (const { w, m } of inside) {
      const text = real(`${w}の法案は？`).text;
      // 人が書いた「変わること」の、ほかの呼び方にあることば（「水俣病」）なら、題で数えずに、その中身（chat/changeSaid.ts）
      const said = changeSaid(`${w}の法案は？`, realData.updates.items);
      if (said) expect(text, w).toContain((said.u.changes![said.i]!.qa ?? said.u.qa)!.what);
      // 呼び方だけにそのことばのある法案は、そのあとに分けて並べる
      else expect(text.split(`\nこのほか、呼び方に「${w}」が入った`)[0], w).toBe(`${upTo(realDay)}までの記録で、名前に「${w}」が入った${/案$/.test(m.title) ? '法案' : '法律'}は、1件です。\n${now(m)}`);
    }
    // 「エネルギー法の改正は？」は、分野のことではなく、「エネルギー」が名前に入った法案
    const field = items.filter(m => m.title.includes('エネルギー'));
    if (field.length > 1 && !items.some(m => m.title.includes('エネルギー法'))) {
      const [head, ...rows] = real('エネルギー法の改正は？').text.split('\n');
      expect(head).toMatch(new RegExp(`^${upTo(realDay)}までの記録で、名前に「エネルギー」が入った(?:法案|法律|法案と法律)は、${field.length}件です。$`));
      expect(real('エネルギーの法案は？').text.endsWith(rows.slice(0, 3).join('\n') + (field.length > 3 ? `\nほかに${field.length - 3}件あります。` : ''))).toBe(true);
    }
  });

  it('実際のデータで：いつ成立するかは、1件なら次の段階といっしょに。法律の名前が、どの題にも無ければ、そう言う（予算や制度の説明で答えない）', () => {
    const real = asker(realData, realDay);
    const items = realData.matters.items.filter(m => m.id.startsWith('gian:'));
    const one = items.find(m => !m.stop && /^[^の]{2,10}法の一部を改正する法律案$/.test(m.title) && items.filter(x => x.title.includes(m.title.split('の')[0]!)).length === 1);
    const law = one?.title.split('の')[0];
    for (const q of law ? [`${law}の改正はいつ成立する？`, `${law}の改正はいつから？`] : []) expect(real(q).text, q).toMatch(/次の段階：成立（/);
    // 終わりの1つは、作った名前（集めたデータが変わっても、記録に無い）
    const recorded = (name: string): boolean => [...realData.updates.items, ...items].some(x => x.title.includes(name));
    for (const name of ['道路交通法', '生活保護法', '憲法', '月面旅行法'].filter(n => !recorded(n))) {
      const a = real(`${name}の改正は？`);
      expect(a.text, name).toBe(`名前に「${name}」が入った法案と法律は、このサイトの記録（${upTo(realDay)}まで）にはありません。正式な名前とちがうと、見つからないことがあります。`);
      expect(a.action, name).toBeUndefined();
      expect(a.actions?.at(-1)?.run, name).toEqual({ kind: 'updates', type: 'law', theme: 'all' });
    }
    // 動きの題にあれば、無いとは言わない
    const known = realData.updates.items.map(u => /([\p{Script=Han}ー]{3,}法)(?:第|施行)/u.exec(u.title)?.[1]).find(n => n && !items.some(m => m.title.includes(n)));
    if (known) expect(real(`${known}の改正は？`).text).not.toContain('にはありません');
  });

  it('「変わる？」「改正案の動きは？」「改正でどうなる？」も、「…の改正は？」と同じ答え。税の法律と、法律の名前の無いものは、ちがう', () => {
    const real = asker(realData, realDay);
    for (const [name, qs] of [
      ['国籍法', ['国籍法は変わる？', '国籍法はいつ変わる？', '国籍法はもう変わったの？', '国籍法の改正案の動きは？', '国籍法改正案の最新の動きは？', '国籍法改正で二重国籍はどうなる？']],
      ['道路交通法', ['道路交通法は変わる？', '道交法は変わった？', '道路交通法の改正の情報は？', '道路交通法の改正で自転車はどうなる？']]
    ] as const) {
      for (const q of qs) expect(real(q), q).toEqual(real(`${name}の改正は？`));
    }
    for (const q of ['消費税法は変わった？', '方法は変わる？', '法律は変わる？', '働き方は変わる？', '国籍法は変わっていますか、それとも同じですか？']) expect(billTopic(q), q).toBeNull();
  });

  it('略した名前は、題の中の法律の名前で。2字の名前（「民法」）は、略した名前とみない', () => {
    const real = asker(realData, realDay);
    expect(real('公選法の改正は？')).toEqual(real('公職選挙法の改正は？'));
    const has = (name: string): boolean => realData.matters.items.some(m => m.title.includes(name));
    if (has('警察官職務執行法')) for (const rest of ['の改正は？', 'の改正の内容は？', 'はその後どうなった？', 'をウォッチして']) expect(real(`警職法${rest}`), rest).toEqual(real(`警察官職務執行法${rest}`));
    // 制度の名前の法律は、略した名前ではない（「児童手当法」は、題にある「児童扶養手当法」のことではない）
    if (!has('児童手当法')) expect(real('児童手当法の改正は？').text).toMatch(/^名前に「児童手当法」が入った法案と法律は、このサイトの記録/);
    const own = [
      bill('kaku-1', '個人情報の保護に関する法律の一部を改正する法律案', '衆議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
      bill('kaku-2', '民間資金等の活用に関する法律の一部を改正する法律案', '衆議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] })
    ];
    const few = asker(appData({ matters: { generatedAt: '2026-12-16T19:30:00.000Z', items: own.map(b => b.m) }, updates: { generatedAt: '2026-12-16T19:30:00.000Z', items: own.map(b => b.u) } }), DAY);
    expect(few('個人情報保護法の改正は？').text).toMatch(/^「個人情報の保護に関する法律の一部を改正する法律案」は、いま「/);
    expect(few('民法の改正は？').text).toMatch(/^名前に「民法」が入った法案と法律は、このサイトの記録/);
    // 字が同じ順にあるだけの名前は、近い名前だと言う（「警察法」は、「警察官職務執行法」とは別の法律）
    expect(few('民間資金法の改正は？').text).toMatch(/名前が「民間資金法」に近い法案は、1件です。\n「民間資金等の活用に関する法律の一部を改正する法律案」は、/);
    expect(few('民間資金法の改正の内容は？').text).toMatch(/^名前の近い法案は、「民間資金等の活用に関する法律の一部を改正する法律案」です。/);
    // 「…法案」と言われた短い名前も。記号が入っていても、止まらない
    expect(few('民間資金活用法案は？').text).toMatch(/名前が「民間資金活用法」に近い法案は、1件です。|^「民間資金等の活用に関する法律の一部を改正する法律案」は、/);
    for (const q of ['民(間+資*金法案は？', '[資金法律案の内容は？', '民\\法の改正は？']) expect(few(q).text.length, q).toBeGreaterThan(0);
    if (has('消費税の税率を当分の間の措置として引き下げる')) for (const q of ['消費税の引き下げ法案は？', '消費税下げる法案の続報は？']) expect(real(q).text, q).not.toContain('に近い');
    // 「等」「の支給に関する」を除いただけなら、近い名前ではなく、その法律
    const teate = realData.matters.items.filter(m => m.id.startsWith('gian:') && m.title.includes('特別児童扶養手当等の支給に関する法律')).length;
    if (teate) expect(real('特別児童扶養手当法の改正は？').text).toMatch(teate > 1 ? new RegExp(`名前に「特別児童扶養手当等の支給に関する法律」が入った[^「」]*は、${teate}件です。`) : /^「特別児童扶養手当等の支給に関する法律[^」]*」は、/);
    if (has('防衛省の職員の給与等に関する法律')) expect(real('防衛省職員給与法は？').text).toMatch(/^「防衛省の職員の給与等に関する法律[^」]*」は、/);
  });

  it('法律の名前だけでも、その法案か法律が記録にあれば答える。無ければ、ほかの答え（制度・予算・さがすボタン）のまま', () => {
    const real = asker(realData, realDay);
    for (const q of ['国籍法は？', '国籍法', '国籍法について教えて', '国籍法って？']) expect(real(q), q).toEqual(real('国籍法の改正は？'));
    for (const q of ['公職選挙法', '公選法', '公選法は？']) expect(real(q), q).toEqual(real('公職選挙法の改正は？'));
    if (realData.matters.items.some(m => m.title.includes('警察官職務執行法'))) expect(real('警職法は？')).toEqual(real('警察官職務執行法の改正は？'));
    expect(real('児童手当法は？').text).toMatch(/^児童手当は、/);
    expect(real('生活保護法は？').text).toMatch(/^生活保護は、/);
    expect(real('消費税法は？').text).toMatch(/^消費税は26\.7兆円/);
    for (const q of ['民法は？', '憲法']) expect(real(q).text, q).not.toContain('にはありません');
    for (const q of ['補助金の申請方法は？', '司法', '方法は？', '国籍法はいつできた', '国籍法は憲法に反する？', '方法は成立した？']) expect(lawOnly(q), q).toBeNull();
    // 進み具合を聞くことばが付いても、名前だけの質問と同じ
    expect(['国籍法のことを教えてください', '民法', '国籍法は成立した？', '国籍法はいつ成立しましたか？', '国籍法はどうなった？'].map(lawOnly)).toEqual(['国籍法', '民法', '国籍法', '国籍法', null]);
    for (const q of ['公職選挙法は成立した？', '公選法はいつ成立した？', '公職選挙法の改正はいつ？']) expect(real(q), q).toEqual(real('公職選挙法の改正は？'));
  });

  it('実際のデータで：分野の法案は、その分野の法律と法案だけ（府省の発表を並べない）。分野の法律は、これまでどおり成立した法律の並び', () => {
    const real = asker(realData, realDay);
    const written = new Set(realData.updates.items.filter(u => u.changes?.length).map(u => u.id));
    /** 人が書いた題か呼び方に、そのことばのある法案があるか */
    const called = (word: string): boolean =>
      realData.matters.items.some(m => m.id.startsWith('gian:') && realData.updates.items.some(u => m.updateIds.includes(u.id) && u.changes?.length && [u.title, ...u.changes.flatMap(c => [c.name, ...(c.aka ?? [])])].some(t => t.includes(word))));
    for (const [q, name] of [['教育の法案は？', '教育・科学'], ['子育ての法案は？', '社会保障'], ['年金の法案は？', '社会保障'], ['医療の法案はいつ成立する？', '社会保障']] as const) {
      const all = real(q).text.split('\n');
      // いつ成立するかを聞かれたら、先の見通しは載せていないことを、はじめに言う
      const [head, ...lines] = q.includes('いつ') && all[0] === 'この先の見通しは、載せていません。' ? all.slice(1) : all;
      // 分野より狭いことば（「医療」）が題にある法案の中身が書いてあれば、分野の動きではなく、その法案のこと
      const word = q.split('の法案')[0]!;
      if (!name.split('・').includes(word) && realData.matters.items.some(m => m.id.startsWith('gian:') && m.title.includes(word) && m.updateIds.some(id => written.has(id)))) {
        expect(head, q).toMatch(new RegExp(`までの記録で、名前(?:や呼び方)?に「${word}」が入った(?:法案|法律|法案と法律)は、\\d+件です。$`));
        continue;
      }
      // 題には無くても、呼び方にあれば（「年金」：遺族への年金の法律）、それを
      if (!name.split('・').includes(word) && called(word)) {
        expect(head, q).toMatch(new RegExp(`までの記録で、名前や呼び方に「${word}」が入った(?:法案|法律|法案と法律)は、\\d+件です。$`));
        continue;
      }
      // どちらも無ければ、分野の動き。「子育て」のことだけに見せない
      expect(head, q).toBe(`${name}に関係する、法律と法案の動きです。`);
      // 名前にそのことばがあるだけの、題だけの法案は、そのあとに短く
      const at = lines.findIndex(l => l.startsWith('このほか、'));
      const rows = at < 0 ? lines : lines.slice(0, at);
      expect(rows.length, q).toBeGreaterThan(0);
      for (const l of rows) expect(l, q).toMatch(/（法律・[^（）]+）$/);
      if (at >= 0) expect(lines.slice(at).join('\n'), q).toMatch(/^このほか、.+までの記録で、名前に「[^」]+」が入った(?:法案|法律|法案と法律)が\d+件あります。\n・/);
    }
    for (const q of ['子育ての法律は？', '子育ての成立した法案は？']) expect(real(q).text, q).toMatch(/^最近、成立・公布された、社会保障に関係する法律(?:のうち、新しい4件)?です。\n・/);
    const laws = realData.updates.items.filter(u => u.type === 'law' && u.theme === 'defense' && /^(?:成立|公布)$/.test(u.stage?.label ?? '')).length;
    if (laws) expect(real('防衛の法律は？').text).toMatch(laws > 1 ? /^最近、成立・公布された、防衛に関係する法律(?:のうち、新しい4件)?です。\n・.+\n・/ : /^最近、成立・公布された、防衛に関係する法律です。\n・/);
    if (realData.matters.items.some(m => m.id.startsWith('gian:') && m.title.includes('防衛'))) expect(real('防衛の法案は？').text.startsWith(`${upTo(realDay)}までの記録で、名前に「防衛」が入った`)).toBe(true);
  });
});

describe('名前や話題を言って、中身・出し手・審議を聞かれた法案', () => {
  it('見分け：中身を聞くことばだけが続くときの、名前や話題。出し手のことばは、名前に入れない', () => {
    for (const [q, w] of [
      ['国籍法の改正案の内容は？', '国籍法'], ['国籍法の改正案は何が変わるの？', '国籍法'], ['商法の改正案は何を変えるの？', '商法'], ['国籍法の改正案のポイントは？', '国籍法'], ['選挙の法案は誰に関係ある？', '選挙'],
      ['参議院議員が出した国籍法の改正案の内容は？', '国籍法'], ['野党の衆議院議員が提出した豪雪地帯の法案の中身は？', '豪雪地帯'], ['内閣提出の警察官職務執行法の改正の内容は？', '警察官職務執行法'], ['議員立法の水俣病の法律は何が変わる？', '水俣病']
    ] as const) expect(billContent(q), q).toBe(w);
    // 名前が無い・ほかのことも聞いている
    for (const q of ['法案の中身は？', '参議院議員が出した法案の内容は？', '成立した法律の内容は？', '国籍法の改正案の内容と予算は？', '国籍法の改正案をウォッチして', '国籍法の改正案はどうなった？', '補助金の申請の内容は？']) expect(billContent(q), q).toBeNull();
    // 進み具合の質問でも、出し手のことばは名前に入れない。「内閣府設置法」の「内閣」は、名前の一部
    for (const [q, w] of [['参議院議員が出した国籍法の改正案は？', '国籍法'], ['立憲民主党が出した国籍法の改正は？', '国籍法'], ['内閣府設置法の改正は？', '内閣府設置法'], ['政党助成法の改正は？', '政党助成法'], ['国会議員の歳費の法律は？', '議員の歳費']] as const) expect(billTopic(q), q).toBe(w);
    for (const q of ['参議院議員が出した法案は？', '内閣提出の法案は？']) expect(billTopic(q), q).toBeNull();
  });

  const ask = asker(DATA, DAY);
  it('中身は、その法案を開いて聞いたときと同じ答え。どの法案かと、載せていないことを先に言う', () => {
    const [name, lack] = ask('スポーツの法案は何が変わるの？').text.split('\n');
    expect(name).toBe('名前の合う法案は、「スポーツの法律案」です。');
    expect(lack).toMatch(/^この法案で何が変わるか、だれに関係するかの説明は、載せていません。/);
    for (const q of ['スポーツの法案の内容は？', 'スポーツの法案のポイントは？', '衆議院議員が出したスポーツの法案の中身は？']) expect(ask(q), q).toEqual(ask('スポーツの法案は何が変わるの？'));
    // 2件以上なら、並べる
    const two = asker(appData({ matters: { ...DATA.matters, items: [...DATA.matters.items, matter({ id: 'gian:shu-222-9', title: 'スポーツの場所の法律案', type: 'law', steps: STEPS, cur: 0, origin: 'bill', updateIds: [] })] }, updates: DATA.updates }), DAY);
    expect(two('スポーツの法案は何が変わるの？').text).toMatch(/名前に「スポーツ」が入った法案は、2件です。/);
    expect(two('内閣が出したスポーツの法案は何が変わるの？').text).toMatch(/^内閣が出した法案で、名前に「スポーツ」が入ったものは、記録にありません。\n.*名前に「スポーツ」が入った法案は、2件です。/s);
  });

  it('題をそのまま言われたら、その1本。題のはじめが同じ、ほかの法律（「…の施行に伴う…」）は並べない', () => {
    const [own, side] = ['海の記録の保存に関する法律', '海の記録の保存に関する法律の施行に伴う関係法律の整備に関する法律'];
    const laws = [bill('kaku-222-31', own, '公布', { cur: 2 }), bill('kaku-222-32', side, '公布', { cur: 2 })];
    const sea = asker(appData({ matters: { ...DATA.matters, items: laws.map(b => b.m) }, updates: { ...DATA.updates, items: laws.map(b => b.u) } }), DAY);
    for (const title of [own, side]) {
      for (const q of [`「${title}」をわかりやすく説明して`, `${title}の内容は？`, `「${title}」で何が変わる？`]) {
        const a = sea(q);
        expect(a.text.split('\n')[0], q).toContain(title);
        expect(a.action?.run, q).toEqual({ kind: 'update', id: `gian:kaku-222-${title === own ? 31 : 32}` });
      }
    }
    // 名前の一部だけなら、並べる
    expect(sea('海の記録の法律の内容は？').text).toMatch(/2件です。/);
  });

  it('言われた出し手のものが無ければ、そう言ってから、名前の合うもの。党の名前は、記録に無いので、そのとおりだとは言わない', () => {
    const other = (who: string): string => `${who}が出した法案で、名前に「スポーツ」が入ったものは、記録にありません。`;
    for (const [said, who] of [['内閣', '内閣'], ['政府', '内閣'], ['参議院議員', '参議院議員'], ['参院議員', '参議院議員']] as const) {
      expect(ask(`${said}が出したスポーツの法案の内容は？`).text.split('\n').slice(0, 2), said).toEqual([other(who), '名前の合う法案は、「スポーツの法律案」です。']);
      expect(ask(`${said}が出したスポーツの法案は？`).text, said).toBe(`${other(who)}\n${ask('スポーツの法案は？').text}`);
    }
    // 「参政党」の「参」は、参議院のことではない
    for (const q of ['衆議院議員が出したスポーツの法案は？', '議員立法のスポーツの法案は？']) expect(ask(q), q).toEqual(ask('スポーツの法案は？'));
    const party = 'どの党が出した法案かは、記録にありません。\n';
    for (const q of ['国民民主党が出したスポーツの法案は？', '参政党が出したスポーツの法案は？', '野党のスポーツの法案は？']) expect(ask(q), q).toEqual({ ...ask('スポーツの法案は？'), text: party + ask('スポーツの法案は？').text });
    expect(ask('参政党が出したスポーツの法案の中身は？').text).toBe(party + ask('スポーツの法案の中身は？').text);
  });

  it('法案とは言わずに、主題だけを言って、いまのことを聞く質問：その名前の入った、中身のちがう法案がいくつも国会に出ていれば、どれも同じ形で', () => {
    const open = (id: string, title: string, name: string, to: string) => {
      const b = bill(id, title, '参議院で審議中', { events: [{ date: '2026-12-04', at: 0, text: '提出' }] });
      return { m: b.m, u: { ...b.u, changes: [{ name, to, checked: DAY }] } };
    };
    const items = [
      open('san-222-41', '漁業資金規正法の一部を改正する法律案', '漁の会社の寄附', '額を制限する'),
      open('shu-222-42', '漁業資金規正法の一部を改正する法律案', '漁の寄附と、券', '禁止する'),
      open('shu-222-43', '漁業団体の漁業資金の収入に関する制度の在り方に係る措置に関する法律案', '漁のお金の集め方', '検討する')
    ];
    const at = (list: typeof items) => asker(appData({ matters: { generatedAt: DATA.matters.generatedAt, items: list.map(b => b.m) }, updates: { generatedAt: DATA.updates.generatedAt, items: list.map(b => b.u) } }), DAY);
    const say = at(items);
    for (const q of ['漁業資金はどうなった？', '漁業資金の問題は、その後どうなった？', '漁業資金はこれからどうなる？', '漁業資金のルールは変わる？', '漁業資金の法律は変わりますか']) {
      const rows = say(q).text.split('\n');
      expect(rows[0], q).toBe('「漁業資金」のことで国会に出ている法案は、12月17日（木）までの記録で、3件です。');
      expect(rows.filter(l => l.startsWith('　')).sort(), q).toEqual(['　何が変わる：検討する', '　何が変わる：禁止する', '　何が変わる：額を制限する']);
    }
    // 法律の名前を言っていれば、同じ題の2件のうち、どれのことかを聞く（chat/watch.ts）
    expect(say('漁業資金規正法はどうなった？').text).toContain('という題の案件が、2件あります。');
    // どれかが成立していれば、これまでどおり
    const law = { ...items[2]!, m: { ...items[2]!.m, cur: 1, events: [{ date: '2026-12-15', at: 1, text: '参議院で可決し、成立' }] } };
    expect(at([items[0]!, items[1]!, law])('漁業資金はどうなった？').text).not.toContain('のことで国会に出ている法案');
  });

  it('議員や党が出した「…を下げる案」に、内閣が出した、同じ話題の法律で答えない', () => {
    const tax = [
      bill('san-222-31', '漁業税の税率を引き下げる措置に関する法律案', '参議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
      bill('kaku-222-32', '漁業税の税率の特例に関する法律案', '参議院で審議中', { events: [{ date: '2026-12-09', at: 0, text: '提出' }] })
    ];
    const a = asker(appData({ matters: { generatedAt: DATA.matters.generatedAt, items: tax.map(b => b.m) }, updates: { generatedAt: DATA.updates.generatedAt, items: tax.map(b => b.u) } }), DAY);
    const mine = a('野党が出した漁業税の法案は？');
    // 2件のうち、どれのことを答えたかを、先に言う
    expect(mine.text).toMatch(/^どの党が出した法案かは、記録にありません。\n.*名前に「漁業税」が入った法案のうち、議員が出したものは、1件です。\n「漁業税の税率を引き下げる措置に関する法律案」は、/);
    for (const q of ['野党が出してた漁業税を下げる案は、結局どうなった？', '野党の漁業税の案はどうなった？', '野党が提出した漁業税の税率を引き下げる法案はどうなった？']) expect(a(q).text, q).toBe(mine.text);
    expect(a('参議院議員が出した漁業税の減税案は？').text).toMatch(/^.*名前に「漁業税」が入った法案のうち、参議院議員が出したものは、1件です。\n「漁業税の税率を引き下げる措置に関する法律案」は、/);
    expect(a('内閣が出した漁業税の法案の内容は？').text).toMatch(/^名前の合う法案は、「漁業税の税率の特例に関する法律案」です。\n/);
    // 内閣の案・話題が題に無いもの・話題を言わないものは、そのまま
    const model = buildModel(realData, undefined, Date.parse(`${realDay}T10:00:00+09:00`));
    const state = new AppStore(model, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => new Date(`${realDay}T10:00:00+09:00`) }).getState();
    for (const q of ['政府が出した消費税を下げる案は？', '野党が出した釣りの案は？', '野党が出した案は？', '野党の議員の案は？', '消費税を下げる案は？']) expect(billBy(q, { model, state, screen: '', today: realDay }), q).toBeNull();
  });

  it('同じ題の法案が2件あって、出し手を言っていれば、その出し手のもの', () => {
    const twins = [
      bill('shu-222-11', '森の税の法律案', '衆議院で否決', { stop: '本院議了', events: [{ date: '2026-12-08', at: 0, text: '提出' }, { date: '2026-12-11', at: 0, text: '衆議院で否決' }] }),
      bill('san-222-12', '森の税の法律案', '参議院で審議中', { events: [{ date: '2026-12-09', at: 0, text: '提出' }] })
    ];
    const two = asker(appData({ matters: { generatedAt: DATA.matters.generatedAt, items: twins.map(b => b.m) }, updates: { generatedAt: DATA.updates.generatedAt, items: twins.map(b => ({ ...b.u, ministry: b.m.id.startsWith('gian:shu-') ? '衆議院議員提出の法案' : '参議院議員提出の法案' })) } }), DAY);
    for (const q of ['参議院議員が出した森の税の法案は？', '参議院議員提出の「森の税の法律案」はどこまで進んだ？', '参議院議員提出の「森の税の法律案」について教えて']) expect(two(q).text, q).toContain('いま「参議院で審議中」の段階です');
    for (const q of ['衆議院議員が出した森の税の法案は？', '衆議院議員提出の「森の税の法律案」はいつ否決された？']) expect(two(q).text, q).toContain('12月11日（金）に衆議院で否決されました');
    // 出し手を言っていなければ、どちらかに決めない
    expect(two('森の税の法案は？').text).toContain('2件');
  });

  it('実際のデータで：法律の短い名前と、出し手・審議のことばで聞いても、同じ法案の答え', () => {
    const real = asker(realData, realDay);
    const items = realData.matters.items.filter(m => m.id.startsWith('gian:'));
    // （その形の法案が、記録に1件も無い時期もある。作った法案での確かめは、下の「法律の名前と、まぎらわしい言い方」）
    const mine = items.filter(m => /^[^のに及]{1,9}法の一部を改正する法律案?$/.test(m.title) && items.filter(x => x.title.includes(m.title.split('の一部')[0]!)).length === 1);
    for (const m of mine) {
      const law = m.title.split('の一部')[0]!;
      const who = m.id.startsWith('gian:kaku-') ? '内閣' : m.id.startsWith('gian:san-') ? '参議院議員' : '衆議院議員';
      const state = real(`${law}の改正は？`);
      for (const q of [`${who}が出した${law}の改正案は？`, `${law}の審議は？`, `${law}の改正案の審議はいつ？`, `${law}の改正案の審議状況は？`, `${law}の改正の審議はどうなってる？`]) expect(real(q), q).toEqual(state);
      const inside = real(`${law}の改正案は何が変わるの？`);
      expect(inside.text, law).toContain(`「${m.title}」です。`);
      expect(inside.text, law).not.toContain('見つかりませんでした');
      for (const q of [`${who}が出した${law}の改正案の内容は？`, `${who}が提出した${law}の改正案は何を変えるの？`, `${law}の改正案のポイントは？`]) expect(real(q), q).toEqual(inside);
    }
  });

  it('名前の前の「今年の」「2026年の」は、名前に入れない。前の改正や、その法律ができたときのことなら、載せていないと言ってから', () => {
    const port = [
      bill('san-222-21', '港湾法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-04', at: 0, text: '提出' }] }),
      bill('kaku-222-22', '灯台法の一部を改正する法律', '成立', { cur: 1, events: [{ date: '2026-11-20', at: 0, text: '提出' }, { date: '2026-12-11', at: 1, text: '参議院で可決し、成立' }] }),
      bill('kaku-222-23', '商法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
      bill('san-222-24', '児童手当法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] })
    ];
    const data = appData({ matters: { generatedAt: DATA.matters.generatedAt, items: port.map(b => b.m) }, updates: { generatedAt: DATA.updates.generatedAt, items: port.map(b => b.u) } });
    const a = asker(data, DAY);
    const state = a('港湾法の改正は？').text;
    const inside = a('港湾法の改正案の内容は？').text;
    expect(state).toMatch(/^「港湾法の一部を改正する法律案」は、/);
    for (const w of ['今年の', '今年度の', '2026年の', '令和8年の', '12月の', '2026年12月の', '今月の', '先月の', '今度の', '今回の', 'この前の', '次の', '来年の']) {
      expect(a(`${w}港湾法の改正は？`).text, w).toBe(state);
      expect(a(`${w}港湾法の改正は何が変わる？`).text, w).toBe(inside);
    }
    // 前の年・前の改正・その法律ができたとき・もう変わったあとのこと（港湾法の法案は、まだ成立していない）
    for (const w of ['去年の', 'おととしの', '2022年の', '令和4年の', '昭和59年の', '前回の', '前の', '以前の']) expect(a(`${w}港湾法の改正は？`).text, w).toBe(`${AGO}\n${state}`);
    for (const q of ['港湾法の成立は昭和何年？', '港湾法の成立した年は？']) expect(a(q).text, q).toBe(`${AGO}\n${state}`);
    for (const q of ['港湾法の改正で、夜も船が入れるようになったのはいつ？', '港湾法の改正で小さな船が解禁されたのはいつ？']) expect(a(q).text, q).toBe(`${AGO}\n${inside}`);
    // もう成立した法律なら、変わったあとのことを聞かれても、その法律のこと。年を越したら、去年の改正も
    for (const q of ['灯台法の改正で、夜も明るくできるようになったのはいつ？', '灯台法が改正されたのはいつ？', '港湾法が変わったら、昭和生まれの船乗りはどうなる？']) expect(a(q).text, q).not.toContain(AGO);
    expect(asker(data, '2027-01-08')('去年の灯台法の改正は？').text).not.toContain(AGO);
    // 制度の名前の法律で、前の改正のことなら、その制度の答え（まだ成立していない法案では答えない）
    expect(a('児童手当法の改正は？').text).toMatch(/^「児童手当法の一部を改正する法律案」は、/);
    for (const q of ['児童手当法の改正のお知らせが市役所から届いた。何をすればいい？', '児童手当法の改正前の金額はいくら？', '児童手当法の改正で、2024年10月から所得制限がなくなったって本当？']) expect(a(q).text, q).toMatch(/^児童手当は、/);
    // 「商法」は、売り方のことも言う
    for (const q of ['悪質な商法は、国会で規制される？', 'お年寄りをだます商法は、法案で規制される？', 'こういう商法は見直しされるの？']) expect(a(q).text, q).not.toMatch(/^(?:名前の合う法案は、)?「商法の一部/);
    for (const q of ['今年の商法の改正はいつ成立しそう？', '商法って変わるの？']) expect(a(q).text, q).toContain('「商法の一部を改正する法律案」は、');
    // 審議会・審査請求・変更届は、国会のことではない
    for (const q of ['港湾法の審議会のメンバーは？', '港湾法の審査請求のやり方は？', '港湾法の変更届はどこに出す？']) expect(a(q).text, q).not.toContain('港湾法の一部を改正する');
  });

  it('決まった形では読めなくても、法律の名前と、国会や改正のことばがあれば、その法案の答え', () => {
    const bills = [bill('san-222-21', '港湾法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-04', at: 0, text: '提出' }] }), bill('kaku-222-22', '下水道法の一部を改正する法律案', '衆議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] })];
    const data = appData({ matters: { ...DATA.matters, items: [...DATA.matters.items, ...bills.map(b => b.m)] }, updates: { ...DATA.updates, items: [...DATA.updates.items, ...bills.map(b => b.u)] } });
    const a = asker(data, DAY);
    // 「成立しそう」は、見通しのことなので、載せていないと言ってから
    expect(a('港湾法の改正案は、いつ成立しそう？').text).toBe(`成立するかどうかの見通しは、載せていません。\n${a('港湾法の改正は？').text}`);
    for (const q of ['港湾法の改正案の審議は進んでる？', '港湾法の審議、いまどこ？', 'ニュースで見たけど港湾法って変わるの？', '参議院で港湾法の改正案はいつ採決される？', '港湾法の改正が成立したらメールして']) expect(a(q), q).toEqual(a('港湾法の改正は？'));
    expect(a('港湾法の改正は？').text).toContain('「港湾法の一部を改正する法律案」は、いま「参議院で審議中」の段階です');
    // 変わったあとのことは、中身の答え（説明は載せていない、と言う）
    for (const q of ['港湾法が変わったら、うちの倉庫はどうなる？', '港湾法の改正で船は止められる？', '港湾法の改正の中身を小学生にも分かるように教えて', '港湾法の改正案って私に影響ある？', '港湾法改正案を出したのは誰？', '港湾法改正案の提出者は？', '港湾法の改正はなぜ？']) expect(a(q), q).toEqual(a('港湾法の改正案の内容は？'));
    expect(a('港湾法の改正案の内容は？').text).toContain('の説明は、載せていません');
    for (const q of ['港湾法は、国会でどうなってる？', '港湾法、変わるの？', 'テレビで港湾法が変わるって言ってた。いつから？', '港湾法の改正はいつ？倉庫の人はどうなる？']) expect(a(q), q).toEqual(a('港湾法の改正は？'));
    // 記録に無い法律・ほかの法律の名前の一部・2つの法律・国会のことを聞いていないとき・「憲法」は、読みかえない
    const reader = (from: AppData, today: string): ((q: string) => string | null) => {
      const now = new Date(`${today}T10:00:00+09:00`);
      const model = buildModel(from, undefined, now.getTime());
      const state = new AppStore(model, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now }).getState();
      return q => billMentioned(q, { model, state, screen: '', today });
    };
    const read = reader(data, DAY);
    for (const q of ['水道法の改正は進んでる？', '民法の改正はいつ成立しそう？', '港湾法と下水道法の改正はどっちが先？', '港湾法に違反するとどうなる？', '港湾法違反で捕まった人は？', '憲法改正の審議は進んでる？', '申請方法は変わる？']) expect(read(q), q).toBeNull();
    expect(read('参議院議員が出した港湾法の改正案は、いつ成立しそう？')).toBe('参議院議員が出した港湾法の改正は？');
    // ほかのことも並べて聞いているとき・施行令や施行規則・手続きや違反のこと・その法律ができたときのことは、法案のことにしない
    for (const q of [
      '児童手当の金額と、港湾法の改正と、電気代の補助は？', '電気代の補助と港湾法の改正はいつ決まる？', '港湾法の改正と、消費税の減税は、いつ決まる？', '給付金はいつもらえる？港湾法の審議も気になる',
      '港湾法施行令の改正は？', '港湾法施行規則の改正はいつ？', '港湾法で決まっている届け出は、どこに提出すればいい？', '港湾法に違反した国会議員はどうなる？', '港湾法で、料金が変わったのはいつ？', '港湾法にもとづく使用料は、改正で変わった？'
    ]) {
      expect(read(q), q).toBeNull();
      if (!/改正と|と港湾法|審議も/.test(q)) expect(a(q).text, q).not.toContain('港湾法の一部を改正する');
    }
    // 「現行法」「関係法案」「重要法案」は、題にそのことばがある法律のことではない
    const law = reader(realData, realDay);
    const real = asker(realData, realDay);
    for (const q of ['現行法だと、消費税はいつから変わる？', '生活保護は現行法で何か変わった？', '現行法の改正はいつ？', '重要法案は、国会でいつ審議される？', '子育ての関係法案は、いつ成立しそう？', '海洋法の見直しは国会で審議された？', '特別措置法の改正は？']) {
      expect(law(q), q).toBeNull();
      expect(real(q).text, q).not.toMatch(/^.*「(?:現行の|重要施設|海洋鉱物)[^」]*法律案?」は、/m);
    }
    expect(real('重要法案は？')).toEqual(real('法案は？'));
    // 議員という人のことは、議員が出した法案ではない
    for (const q of ['国会議員の給与の法律は？', '議員の手当の法案は？', '国会議員の不正の法案は？']) expect(real(q).text, q).not.toMatch(/名前に「(?:給与|手当|不正)」が入った/);
    // 「消費税法」は、「消費税の税率を…引き下げる…法律案」の略ではない（税の答え：taxes.ts）
    expect(reader(realData, realDay)('消費税法は変わった？')).toBeNull();
  });

  it('法案は無くても、題にその法律の名前がある動きがあれば、その数と、さがすボタン。「地方交付税法」は、税金の法律として読まない', () => {
    const items = [update({ id: 'kakugi:1', title: '地方交付税法施行令の一部を改正する政令', type: 'system' }), update({ id: 'pc:1', title: '港湾法施行規則の改正案に関する意見募集', type: 'system' })];
    const other = asker(appData({ matters: DATA.matters, updates: { ...DATA.updates, items: [...DATA.updates.items, ...items] } }), DAY);
    for (const law of ['地方交付税法', '港湾法'])
      for (const q of [`${law}の改正は？`, `${law}は変わる？`, `${law}は何が変わった？`, `${law}の改正の内容は？`]) {
        expect(other(q).text, q).toBe(`題に「${law}」がある動きは、1件です。下のボタンで見られます。`);
        expect(other(q).actions?.[0]?.run, q).toEqual({ kind: 'search', query: law });
      }
    // 「水道法」は、「下水道法」のことではない
    const titles = ['下水道法施行令の改正案に関する意見募集', '「灯台法別表第八号の法律を定める政令」の公布', '改正灯台法の説明会', '国立灯台大学法人の財務'];
    const water = asker(appData({ matters: DATA.matters, updates: { ...DATA.updates, items: [...DATA.updates.items, ...titles.map((title, i) => update({ id: `pc:2${i}`, title, type: 'system' }))] } }), DAY);
    expect(water('下水道法の改正は？').text).toMatch(/^題に「下水道法」がある動きは、1件です。/);
    expect(water('灯台法の改正は？').text).toMatch(/^題に「灯台法」がある動きは、2件です。/);
    for (const law of ['水道法', '灯台大学法']) expect(water(`${law}の改正は？`).text, law).toMatch(new RegExp(`^名前に「${law}」が入った法案と法律は、このサイトの記録`));
    expect(other('所得税法は変わる？').text).not.toContain('がある動きは');
  });

  it('実際のデータで：法案は無くても、題にその法律の名前がある動きがあれば、その数と、さがすボタン', () => {
    const real = asker(realData, realDay);
    // 税金の法律（「所得税法は変わる？」）は、税金の答え（taxes.ts）が先
    // （「石油コンビナート等災害防止法施行令」のように、名前の途中から始まるものは、使わない）
    const known = realData.updates.items.map(u => /(?:^|[^\p{Script=Han}\p{Script=Katakana}ー\p{Script=Hiragana}])([\p{Script=Han}ー]{3,}法)(?:施行|第)/u.exec(u.title)?.[1]).find(n => n && !/(?<!交付)税法$/.test(n) && !realData.matters.items.some(m => m.title.includes(n)));
    if (!known) return;
    const n = realData.updates.items.filter(u => u.title.includes(known)).length;
    for (const q of [`${known}の改正は？`, `${known}の改正の内容は？`, `${known}は変わる？`]) {
      const a = real(q);
      expect(a.text, q).toBe(`題に「${known}」がある動きは、${n}件です。下のボタンで見られます。`);
      expect(a.actions?.[0]?.run, q).toEqual({ kind: 'search', query: known });
    }
  });
});

describe('法律の名前と、まぎらわしい言い方', () => {
  const LAWS = [
    bill('san-222-21', '港湾法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-04', at: 0, text: '提出' }] }),
    bill('kaku-222-22', '灯台法の一部を改正する法律', '成立', { cur: 1, events: [{ date: '2026-11-20', at: 0, text: '提出' }, { date: '2026-12-11', at: 1, text: '参議院で可決し、成立' }] }),
    bill('kaku-222-23', '商法の一部を改正する法律案', '参議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
    bill('shu-222-24', '沿岸漁場法の一部を改正する法律案', '衆議院で審議中', { events: [{ date: '2026-12-08', at: 0, text: '提出' }] }),
    bill('san-222-25', '区割りの見直しのための沿岸漁場法の一部を改正する等の法律案', '参議院で審議中', { events: [{ date: '2026-12-09', at: 0, text: '提出' }] })
  ];
  const data = appData({ matters: { generatedAt: DATA.matters.generatedAt, items: LAWS.map(b => b.m) }, updates: { generatedAt: DATA.updates.generatedAt, items: LAWS.map(b => b.u) } });
  const a = asker(data, DAY);
  const text = (q: string): string => a(q).text;
  const state = text('港湾法の改正は？');
  const inside = text('港湾法の改正案の内容は？');
  /** 1件を開いた画面で聞く */
  const on = (id: string, q: string): ChatReply => {
    const now = new Date(`${DAY}T10:00:00+09:00`);
    const model = buildModel(data, undefined, now.getTime());
    const store = new AppStore(model, { readHash: () => `watch/gian:${id}`, writeHash: () => undefined, isOverlay: () => false, now: () => now });
    return localAnswer(q, { model, state: store.getState(), screen: screenLabel(model, store.getState()), today: DAY });
  };

  it('名前の前に、ほかの文やことばがあっても、名前の終わりだけでも、その法律。記録に無い法律は、名前をそのまま言う', () => {
    expect(state).toMatch(/^「港湾法の一部を改正する法律案」は、/);
    expect(inside).toMatch(/^名前の合う法案は、「港湾法の一部を改正する法律案」です。/);
    for (const q of ['一応、港湾法の改正は？', 'やっぱり港湾法の改正は？', 'じゃあ、港湾法の改正は？', '子どもに聞かれたんだけど、港湾法の改正は？', 'ニュースで「港湾法改正」って見たけど、いつ決まる？']) expect(text(q), q).toBe(state);
    for (const q of ['船主です。港湾法の改正で何が変わりますか？', 'テレビで見た港湾法の改正の内容は？', '改正港湾法の内容は？', '港の使用料を下げる港湾法の改正案の内容は？']) expect(text(q), q).toBe(inside);
    expect(text('漁場法の改正は？')).toMatch(/名前に「漁場法」が入った法案は、2件です。/);
    for (const [q, law] of [
      ['大家です。民法の改正の内容は？', '民法'], ['いじめ防止対策推進法の改正の内容は？', 'いじめ防止対策推進法'], ['子どもの貧困対策法の改正の内容は？', '子どもの貧困対策法'],
      ['来年子どもが生まれます。育児・介護休業法の改正の内容は？', '育児・介護休業法'], ['改正育児・介護休業法はいつ施行？', '育児・介護休業法'], ['医療法の改正は？', '医療法'], ['アメリカの港湾法の改正の内容は？', 'アメリカの港湾法']
    ] as const) expect(text(q), q).toMatch(new RegExp(`^名前に「${law}」が入った法案と法律は、`));
    // ほかのことも聞いていれば、名前を言った法案のほうだけ（「内閣の案」がどれのことかは、決められない）
    expect(a('参議院議員が出した港湾法の改正案と内閣の案のちがいは？')).toEqual(a('参議院議員が出した港湾法の改正案は？'));
    // 違反のことは、その法律を変える法案のことではない
    for (const q of ['港湾法違反で捕まった人はどうなった？', '港湾法違反の罰金はいくら？']) expect(text(q), q).not.toContain('港湾法の一部を改正する');
  });

  it('同じ法律を変える法案が2件審議中なら、どれも。院を言っていれば、その院のもの', () => {
    expect(text('沿岸漁場法の改正は？')).toMatch(/名前に「沿岸漁場法」が入った法案は、2件です。/);
    for (const [house, title] of [['衆議院', '沿岸漁場法の一部を改正する法律案'], ['参議院', '区割りの見直しのための沿岸漁場法の一部を改正する等の法律案']] as const) {
      expect(text(`${house}で審議中の沿岸漁場法の改正はどうなった？`), house).toMatch(new RegExp(`^「${title}」は、`));
      expect(a(`沿岸漁場法の改正、${house}のほうをウォッチして`).effects, house).toEqual(a(`「${title}」をウォッチして`).effects);
    }
  });

  it('法律の名前が前置きなら、聞いているほうに答える。まだその法案のことを聞いていれば、法案の答え', () => {
    const child = text('児童手当はいくら？');
    expect(child).toMatch(/児童手当/);
    for (const q of [
      '港湾法の改正のニュースを見て思ったのですが、児童手当はいくら？', '港湾法の改正とは別の話だけど、児童手当はいくら？', '港湾法の改正はもういいから、児童手当はいくら？', '港湾法の改正は置いといて、児童手当はいくら？',
      '港湾法の改正の話を聞きました。児童手当はいくら？', '港湾法の改正より、児童手当はいくら？', '港湾法の改正のついでに、児童手当はいくら？'
    ]) expect(text(q), q).toBe(child);
    // ほかの法案の並び
    for (const q of ['港湾法の改正以外の、審議中の法案は？', '港湾法のほかに、審議中の法案は？']) expect(text(q), q).toBe(text('審議中の法案は？'));
    for (const q of ['港湾法の改正は要らないと思う。いつ成立する？', '港湾法の改正ばかり聞くけど、いつ成立する？', '港湾法の改正はいいこと？']) expect(text(q), q).toBe(state);
    for (const q of ['港湾法の改正は結構大きな話だけど、誰が出したの？', '港湾法の改正が成立したら、荷主はどうなる？']) expect(text(q), q).toBe(inside);
    // 比べた、ほかの法案や法律のこと・使える補助金のことに、その法案で答えない
    for (const q of ['港湾法の改正の前に成立した法律は？', '港湾法の改正と同じ日に出た法案は？', '港湾法の改正より大事な法案は？', '港湾法の改正に対応するための補助金はある？']) expect(text(q), q).not.toMatch(/「港湾法の一部を改正する法律案」(?:は、いま|です。)/);
  });

  it('載せていないことを聞かれたら、先にそう言ってから、その法案の答え', () => {
    for (const [q, first] of [
      ['港湾法の改正に賛成した党は？', /^賛否や、議論の中身は、載せていません。/], ['野党が反対してる港湾法の改正は？', /^賛否や、議論の中身は、載せていません。/], ['港湾法の改正の議事録は？', /^賛否や、議論の中身は、載せていません。/],
      ['港湾法の改正案の新旧対照表は？', /^条文や罰則などのくわしい中身は、載せていません。/], ['港湾法の改正案の全文は？', /^条文や罰則などのくわしい中身は、載せていません。/],
      ['港湾法の改正の費用は？', /^法案にかかる費用は、載せていません。/], ['港湾法の改正の審議を傍聴したい', /^傍聴のしかたは、載せていません。/], ['港湾法の改正に意見を送りたい', /^法案への意見の送り方は、載せていません。/],
      ['港湾法の改正の問い合わせ先は？', /^法案の問い合わせ先は、載せていません。/], ['港湾法の改正は廃案になりそう？', /^成立するかどうかの見通しは、載せていません。/]
    ] as const) {
      expect(text(q), q).toMatch(first);
      expect(text(q), q).toContain('「港湾法の一部を改正する法律案」');
      expect(text(q).split('載せていません').length, q).toBeLessThan(5);
    }
    // 「否決されたら教えて」は、見通しを聞いているのではない
    for (const q of ['港湾法の改正が否決されたら教えて', '港湾法の改正案が廃案になったら知らせて']) expect(text(q), q).not.toContain('見通し');
  });

  it('「送り付け商法」は、売り方のこと。「今年の商法」は、法律', () => {
    for (const w of ['送り付け', 'あおり', 'だまし', '悪質な', '抱き合わせ']) for (const q of [`${w}商法は変わる？`, `${w}商法の改正は？`]) expect(text(q), q).not.toMatch(/「商法の一部を改正する法律案」は、|名前の合う法案は/);
    for (const q of ['今年の商法は変わる？', '日本の商法は変わる？', 'やっぱり商法の改正は？']) expect(text(q), q).toMatch(/^「商法の一部を改正する法律案」は、/);
  });

  it('ウォッチの頼み：自分のことを言ったあとでも、その法案。出し手がちがえば、足さずに、そう言う', () => {
    const add = a('港湾法の改正をウォッチして').effects;
    expect(add).toEqual([expect.objectContaining({ id: 'gian:san-222-21' })]);
    for (const q of ['母子家庭です。港湾法の改正をウォッチして', '港で働いています。港湾法の改正が成立したら教えて', '港湾法の改正案をウォッチしといて', '港湾法の改正案、ウォッチに入れといて']) expect(a(q).effects, q).toEqual(add);
    // 「まとめて」は、題でさがすことばではない
    for (const q of ['まとめて法案をウォッチして', '法案をまとめてウォッチして']) expect(a(q).effects, q).toEqual(a('法案をウォッチして').effects);
    // 開いている法案（内閣が出したもの）の説明がちがうとき
    for (const q of ['これ、参議院議員が出したほうだよね？ウォッチして', 'この法案は衆議院議員が出したんだよね？ウォッチして']) {
      expect(on('kaku-222-22', q).effects, q).toBeUndefined();
      expect(on('kaku-222-22', q).text, q).toMatch(/^いま開いているのは、内閣が出した法案です。ウォッチには、まだ足していません。\n「灯台法の一部を改正する法律」は、/);
    }
    // 出し手が合っているとき・ほかの法案の出し手を言ってから、開いているものを頼むとき
    const it = on('kaku-222-22', 'これをウォッチして').effects;
    expect(it).toEqual([expect.objectContaining({ id: 'gian:kaku-222-22' })]);
    for (const q of [
      'これ、内閣が出したほうだよね？ウォッチして', '参議院議員が出した「港湾法の一部を改正する法律案」はもう見たので、これをウォッチして', '衆議院議員が出した漁場の法案は否決されたので、これをウォッチして',
      'この法案、参議院議員提出の「港湾法の一部を改正する法律案」と同じ内容？ウォッチして'
    ]) expect(on('kaku-222-22', q).effects, q).toEqual(it);
  });

  it('案件のファイルを読み込めていないあいだは、名前の合う法案が見つかっても、記録のとおりだとは言わない', () => {
    const none = { ...data, matters: { generatedAt: '', items: [] } };
    const wait = '法案と予算の案件は、まだ読み込んでいるところです。読み込めたら、もう一度聞いてください。';
    for (const q of ['審議中の法案は？', '法案は？']) expect(asker({ ...none, waiting: [DATA_FILES.matters] }, DAY)(q).text, q).toBe(wait);
    // 一部だけ手元にあるとき（動きから作った案件）
    const some = { ...data, waiting: [DATA_FILES.matters] };
    for (const q of ['港湾法の改正は？', '港湾法の改正案の内容は？', '沿岸漁場法の改正は？']) expect(asker(some, DAY)(q).text, q).toBe(wait);
    expect(asker({ ...data, missing: [{ path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow }] }, DAY)('港湾法の改正は？').text).toBe('法案と予算の案件を読み込めませんでした。下のボタンで、もう一度読み込めます。');
  });

  it('長い文でも、すぐ答える', () => {
    const start = worked();
    for (const s of ['港湾法', '改正', '漢字', '港湾法の改正と', '商法', 'カタカナ'].map(w => w.repeat(Math.ceil(1500 / w.length)))) for (const end of ['', '法の改正は？', 'をウォッチして']) text(s + end);
    // 18文で20秒より短い（ふつうは、合わせて2秒ほど）
    expect(worked() - start).toBeLessThan(20_000);
  });
});

/* ---------- 題だけを載せている法案 ---------- */

describe('話題のことばで聞かれた法案（正式な名前か、人が書いた題と呼び方で）', () => {
  const DAY1 = '2027-01-01';
  const LAWS = { fund: '政治資金規正法の一部を改正する法律案', vote: '公職選挙法の一部を改正する法律案' };
  /** 中身を書いた法案。はじめの行が、変わることの名前と呼び方 */
  const told = (id: string, title: string, says: string, [name, ...aka]: string[], over: { to?: string; when?: string; events?: Matter['events']; cur?: number; stop?: string; theme?: UpdateItem['theme'] } = {}): ReturnType<typeof bill> => {
    const b = bill(id, title, over.stop ?? (over.cur ? '公布' : `${id.startsWith('san') ? '参' : '衆'}議院で閉会中審査`), { cur: over.cur ?? 0, events: over.events ?? [{ date: '2026-10-05', at: 0, text: '衆議院の委員会に付託' }], ...(over.stop ? { stop: over.stop } : {}) });
    const when = over.when ?? '可決されると、公布の日に始まります。';
    return {
      ...b,
      u: { ...b.u, title: says, sourceId: 'curated', theme: over.theme ?? 'other', qa: { what: `${says}です。`, who: 'かかわる人です。', when }, changes: [{ name: name!, aka, to: over.to ?? '新しくする', checked: DAY1 }] }
    };
  };
  const ITEMS = [
    told('shu-221-16', '自動車税の種別割の特例の廃止に関する法律案', '古い車の税の上乗せをなくす法律案', ['古い車の、自動車税の上乗せ'], { to: 'なくすことを、国に求める', when: '可決されると、公布の日に始まります。税が変わる日は、まだ決まっていません。' }),
    told('shu-221-19', '自動車盗難対策等の推進に関する法律案', '自動車の盗難を防ぐ対策を、国と自治体が進める法律案', ['自動車の盗難への対策', '車の盗難'], { to: '国と自治体の仕事にする' }),
    told('shu-221-14', LAWS.fund, '企業や団体の寄附を禁止する法律案', ['企業や団体の寄附と、パーティー券', '企業献金の禁止'], { to: '禁止する', events: [{ date: '2026-07-01', at: 0, text: '提出' }] }),
    told('shu-221-1', LAWS.fund, '企業や団体の政治への寄附を制限する法律案', ['企業や団体の、政治への寄附', '企業献金'], { to: '制限する', events: [{ date: '2026-03-02', at: 0, text: '提出' }] }),
    told('shu-221-35', LAWS.vote, '解散から投票日までの日数を決める法律案', ['解散などから投票日までの日数', '解散から投票まで'], { to: '26日以後にする', events: [{ date: '2026-07-16', at: 0, text: '提出' }] }),
    told('shu-221-24', '特別市の設置に係る制度の整備の推進に関する法律案', '大きな市が都道府県から離れる「特別市」の制度づくりを進める法律案', ['特別市'], { theme: 'local' }),
    told('shu-221-36', '非居住住宅税の創設等に関する法律案', '人の住んでいない家に税をかける法律案', ['人の住んでいない家の税', '空き家税'], { to: '税をかけることを、国に求める' }),
    told('san-222-6', '国籍法の一部を改正する法律案', '日本の国籍を取る条件を変える法律案', ['日本の国籍を取る条件'], { events: [{ date: '2026-12-04', at: 0, text: '提出' }] }),
    told('shu-222-9', LAWS.vote, '外国の国籍も持つ人が、国会議員になれないようにする法律案、成立せず', ['外国の国籍も持つ人の立候補', '二重国籍の議員'], {
      to: 'できないことにする',
      stop: '未了',
      events: [{ date: '2026-12-10', at: 0, text: '提出' }, { date: '2026-12-23', at: 0, text: '国会が閉じるまでに審議が終わらず' }]
    }),
    told('kaku-222-3', '地方公務員災害補償法の一部を改正する法律', '地方公務員の遺族への年金で、男女の差をなくす法律が公布', ['地方公務員の遺族への年金'], {
      to: '夫も、妻と同じ条件にする',
      cur: 2,
      events: [{ date: '2026-11-13', at: 1, text: '参議院で可決し、成立' }, { date: '2026-11-20', at: 2, text: '公布（法律第91号）' }]
    }),
    told('kaku-222-4', '国家公務員災害補償法の一部を改正する法律', '国家公務員の遺族への年金で、男女の差をなくす法律が公布', ['国家公務員の遺族への年金'], {
      to: '夫も、妻と同じ条件にする',
      cur: 2,
      events: [{ date: '2026-11-11', at: 1, text: '参議院で可決し、成立' }, { date: '2026-11-18', at: 2, text: '公布（法律第85号）' }]
    }),
    told('san-222-10', '特別児童扶養手当等の支給に関する法律の一部を改正する法律案', '障害のある子どもの手当の、所得の制限をなくす法律案', ['障害のある子どもの手当']),
    told('san-222-11', '児童扶養手当法の一部を改正する等の法律案', 'ひとり親の手当を増やす法律案', ['ひとり親の手当'])
  ];
  const snow = update({ id: 'curated:snow', type: 'law', theme: 'local', date: '2026-12-16', title: '雪の多い市町村の費用の法律が公布', stage: { steps: STEPS, index: 2, label: '公布' } });
  const file = <T,>(items: T[]): { generatedAt: string; items: T[] } => ({ generatedAt: '2026-12-31T19:24:00.000Z', items });
  const now = new Date(`${DAY1}T12:00:00+09:00`);
  const modelOf = (items: typeof ITEMS): Model => buildModel({ ...realData, matters: { ...realData.matters, ...file(items.map(b => b.m)) }, updates: { ...realData.updates, ...file([...items.map(b => b.u), snow]) } }, undefined, now.getTime());
  const model = modelOf(ITEMS);
  const app = (opened?: string, own: Model = model): { store: AppStore; ask: (q: string) => ChatReply; lines: (q: string) => string[] } => {
    const store = new AppStore(own, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now });
    if (opened) store.openUpdate(opened);
    const ask = (q: string): ChatReply => localAnswer(q, { model: own, state: store.getState(), screen: screenLabel(own, store.getState()), today: DAY1 });
    return { store, ask, lines: q => ask(q).text.split('\n') };
  };
  const { lines } = app();
  const TILL = '1月1日（金）までの記録で、';
  const TAX = '・古い車の、自動車税の上乗せ：衆議院で継続審議';
  const THEFT = '・自動車の盗難への対策：衆議院で継続審議';
  const FUNDS = ['・企業や団体の寄附と、パーティー券（政治資金規正法の改正）：衆議院で継続審議', '・企業や団体の、政治への寄附（政治資金規正法の改正）：衆議院で継続審議'];
  const state = (title: string, stage = '衆議院で継続審議'): string => `「${title}」は、いま「${stage}」の段階です。`;

  it('「◯◯の法案はどうなった？」の◯◯を読む。法律の名前や、どうなったかを聞いていない質問は、ちがう', () => {
    for (const [q, topic] of [['自動車の法案はどうなった？', '自動車'], ['選挙の法案は、その後どうなった？', '選挙'], ['献金の法律案はその後どう？', '献金']]) expect(outcomeTopic(q!), q).toBe(topic);
    for (const q of ['自動車の法案は？', '国籍法の改正はどうなった？', '公職選挙法の改正案はどうなった？', '児童手当はどうなった？']) expect(outcomeTopic(q), q).toBeNull();
  });

  it('その後を聞かれたら、当たる法案をどれも、いまの段階といっしょに。中身を聞かれたら「何が変わる」も、いつからかを聞かれたら「いつから」も、1件ずつ', () => {
    const head = `${TILL}名前に「自動車」が入った法案は、2件です。`;
    for (const q of ['自動車の法案は？', '自動車の法案はどうなった？', '車の法案は？', 'クルマの法案はどうなった？']) expect(lines(q), q).toEqual([head, TAX, THEFT]);
    for (const q of ['自動車の法案で何が変わる？', '自動車の法案の中身は？', '車の法案の内容は？']) expect(lines(q), q).toEqual([head, TAX, '　何が変わる：なくすことを、国に求める', THEFT, '　何が変わる：国と自治体の仕事にする']);
    expect(lines('自動車の法案はいつから？')).toEqual([head, TAX, '　いつから：可決されると、公布の日に始まります。', THEFT, '　いつから：可決されると、公布の日に始まります。']);
    // 先の見通しは言わない。どれも、もう成立していれば、そのことも言わない
    expect(lines('自動車の法案はいつ成立する？')).toEqual(['この先の見通しは、載せていません。', head, TAX, THEFT]);
    const paid = ['・地方公務員の遺族への年金（地方公務員災害補償法の改正）：2026年11月20日（金）公布', '・国家公務員の遺族への年金（国家公務員災害補償法の改正）：2026年11月18日（水）公布'];
    expect(lines('公務員の法案はいつ成立する？')).toEqual([`${TILL}名前に「公務員」が入った法律は、2件です。`, ...paid]);
  });

  it('開いているか、ウォッチしている法案があれば、その法案のことを', () => {
    const q = '自動車の法案はどうなった？';
    const own = state('自動車盗難対策等の推進に関する法律案');
    expect(app('gian:shu-221-19').lines(q)).toContain(own);
    const mine = app();
    mine.store.watchMatter('gian:shu-221-19');
    expect(mine.lines(q)).toContain(own);
  });

  it('正式な名前に無い、ふだんのことば（献金・空き家・年金）でも、人が書いた題と呼び方から', () => {
    for (const q of ['献金の法案は？', '献金の法案はどうなった？', '寄附に関する法案はある？']) {
      const word = q.slice(0, 2);
      expect(lines(q), q).toEqual([`${TILL}名前や呼び方に「${word}」が入った法案は、2件です。`, ...FUNDS]);
    }
    expect(lines('献金の法案で何が変わる？')).toEqual([`${TILL}名前や呼び方に「献金」が入った法案は、2件です。`, FUNDS[0], '　何が変わる：禁止する', FUNDS[1], '　何が変わる：制限する']);
    expect(lines('年金の法案は？')[0]).toBe(`${TILL}名前や呼び方に「年金」が入った法律は、2件です。`);
    const one = `${TILL}名前や呼び方に「空き家」が入った法案は、1件です。`;
    expect(lines('空き家の法案は？').slice(0, 4)).toEqual([one, state('非居住住宅税の創設等に関する法律案'), '何が変わる', '・人の住んでいない家の税：税をかけることを、国に求める']);
    const inside = lines('空き家の法案で何が変わる？');
    expect(inside[0]).toBe(one);
    expect(inside).toContain('・何が変わる：人の住んでいない家に税をかける法律案です。');
  });

  it('当たるのが1件で、同じ題の法案がほかにもあっても、聞き返さずに、その法案のことを', () => {
    const said = lines('解散の法案は？');
    expect(said[0]).toBe(`${TILL}名前や呼び方に「解散」が入った法案は、1件です。`);
    expect(said.join('\n')).toContain('26日以後にする');
    expect(said.join('\n')).not.toMatch(/どれのことか|立候補/);
  });

  it('正式な名前で当たる法案があれば、それを先に。呼び方だけにそのことばのある法案は、そのあとに', () => {
    for (const q of ['国籍の法案は？', '国籍の法案で何が変わる？']) {
      const said = lines(q);
      expect(said.join('\n'), q).toContain('国籍法の一部を改正する法律案');
      expect(said.slice(said.indexOf('このほか、呼び方に「国籍」が入った法案が1件あります。')).slice(0, 2), q).toEqual(['このほか、呼び方に「国籍」が入った法案が1件あります。', '・外国の国籍も持つ人の立候補（公職選挙法の改正）：話し合いが終わらず、成立せず']);
    }
    expect(lines('国籍の法案で何が変わる？').at(-1)).toBe('　案の中身：できないことにする');
    expect(lines('国籍の法案はどうなった？')).toEqual([
      `${TILL}名前や呼び方に「国籍」が入った法案は、2件です。`,
      '・日本の国籍を取る条件（国籍法の改正）：参議院で継続審議',
      '・外国の国籍も持つ人の立候補（公職選挙法の改正）：話し合いが終わらず、成立せず'
    ]);
    // 法律の名前で聞かれたら、正式な名前だけで
    expect(lines('国籍法の改正は？').join('\n')).not.toContain('立候補');
  });

  it('そのことばで始まる名前が1件で、ほかは、もっと長い名前の一部なら、その1件のこと（児童扶養手当と、特別児童扶養手当）', () => {
    for (const q of ['児童扶養手当の法案はどうなった？', '児童扶養手当の法案は、その後どうなった？']) expect(lines(q)[0], q).toBe(state('児童扶養手当法の一部を改正する等の法律案', '参議院で継続審議'));
    expect(lines('特別児童扶養手当の法案はどうなった？')[0]).toBe(state('特別児童扶養手当等の支給に関する法律の一部を改正する法律案', '参議院で継続審議'));
    // どちらの名前でも、はじめのことばではなければ、どれも
    expect(lines('手当の法案はどうなった？')).toEqual([
      `${TILL}名前に「手当」が入った法案は、2件です。`,
      '・障害のある子どもの手当：参議院で継続審議',
      '・ひとり親の手当（児童扶養手当法の改正）：参議院で継続審議'
    ]);
  });

  it('ようすのことば（「古い」「厳しい」）だけでは、話題とみなさない（「古い車の税」の法案のことではない）', () => {
    for (const q of ['古い法律は？', '古い法律はどうなった？', '厳しい法律は？']) expect(lines(q).join('\n'), q).not.toMatch(/「(?:古い|厳しい)」が入った|古い車の/);
  });

  it('「◯◯の法案をウォッチして」：◯◯で始まる法案が2件以上あれば、足さずに、どれも並べる。1件なら、足す', () => {
    const { ask } = app();
    for (const q of ['自動車の法案をウォッチして', '自動車の法律案をウォッチして', '自動車の法案が気になっているので、ウォッチして']) {
      const a = ask(q);
      expect(a.effects, q).toBeUndefined();
      expect(a.text.split('\n')[0], q).toBe(`「${/^自動車の法律?案/.exec(q)![0]}」に似た名前の案件が、2件あります。どれのことか決められないので、ウォッチには足していません。`);
      expect(a.text.split('\n').filter(l => l.startsWith('・')).sort(), q).toEqual(['・「自動車盗難対策等の推進に関する法律案」（衆議院で継続審議）', '・「自動車税の種別割の特例の廃止に関する法律案」（衆議院で継続審議）'].sort());
    }
    for (const [q, id] of [['自動車税の法案をウォッチして', 'gian:shu-221-16'], ['自動車盗難の法案をウォッチして', 'gian:shu-221-19'], ['児童扶養手当の法案をウォッチして', 'gian:san-222-11']] as const) expect(app().ask(q).effects, q).toEqual([{ kind: 'watch-matter', id }]);
  });

  it('同じ正式な名前の、ほかの法案は、人が書いた題に、言われたことばが無ければ、数えない', () => {
    // 「国籍」は、国籍法の改正（ここでは、成立しなかったことにする）と、外国の国籍も持つ人の立候補（成立せず）。題の同じ、解散の法案（継続審議）のことではない
    const lost = modelOf(ITEMS.map(b => (b.m.id === 'gian:san-222-6' ? { ...b, m: { ...b.m, stop: '未了' } } : b)));
    const a = app(undefined, lost).ask('国籍の法律案をウォッチして');
    expect(a.effects?.map(e => e.kind)).toEqual(['add-condition']);
    expect(a.text).toContain('似た名前の案件に、「国籍法の一部を改正する法律案」（成立せず）があります。');
    expect(a.text).not.toContain('どれのことか');
  });

  it('名前を言わない頼み（「…が気になっているので、ウォッチして」）で、題の「…になってから」に当てて、関係の無い法案を足さない', () => {
    const own = modelOf([...ITEMS, told('shu-221-6', '障害者及びその家族に対する支援の推進に関する法律案', '障害のある人が18歳になってからの、本人と家族への支援を進める法律案', ['障害のある人と、家族への支援'])]);
    for (const q of ['が気になっているので、ウォッチして', '年金が気になっているので、ウォッチして', 'とても気になっているので、ウォッチして']) expect(app(undefined, own).ask(q).effects?.filter(e => e.kind === 'watch-matter') ?? [], q).toEqual([]);
    expect(app(undefined, own).ask('障害者の支援が気になっているので、ウォッチして').effects).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-6' }]);
  });

  it('分野のことば（自治体）と、税のことばは、その分野の動きの並びのまま', () => {
    for (const q of ['自治体の法案は？', '自治体の法案はどうなった？']) {
      const said = lines(q);
      expect(said[0], q).toMatch(/^地方に関係する、法律と法案の動きです。$/);
      expect(said.join('\n'), q).not.toContain('自動車');
    }
    for (const q of ['税金の法案は？', '税金の法律は？']) expect(lines(q).join('\n'), q).not.toContain('呼び方に「税金」');
  });
});

describe('題だけを載せている法案（何が変わるかを、まだ書いていないもの）', () => {
  const DAY31 = '2026-12-31';
  /** 前の国会から引き継がれた案：記録にあるのは、委員会に付託されたことだけ */
  const carried = (no: number, title: string, stop?: string): ReturnType<typeof bill> => {
    const b = bill(`shu-221-${no}`, title, stop ?? '衆議院で閉会中審査', { events: [{ date: '2026-10-05', at: 0, text: '衆議院の委員会に付託' }], ...(stop ? { stop } : {}) });
    return { ...b, u: { ...b.u, sourceId: 'shugiin', ministry: '衆議院議員提出の法案' } };
  };
  /** 中身を書いた動き */
  const told = (b: ReturnType<typeof bill>, over: Partial<ReturnType<typeof update>>): ReturnType<typeof bill> => ({ ...b, u: { ...b.u, sourceId: 'curated', ministry: `${/san/.test(b.m.id) ? '参' : '衆'}議院議員提出の法案`, ...over } });
  const FUND = '政治資金規正法の一部を改正する法律案';
  const HIGH = '全ての国民が安心して医療を受けられる環境の整備を図るための高額療養費等の制度の在り方に係る措置に関する法律案';
  const FAMILY = '障害者及びその家族に対する福祉、教育等に係る支援に関する施策の総合的な推進に関する法律案';
  const FAMILY_ROW = '・障害者及びその家族に対する福祉、教育等に係る支援に関する施策の総合的な推進：衆議院で継続審議';
  const ITEMS = [
    told(bill('shu-222-7', 'スポーツ競技不正対策の推進に関する法律', '成立', { cur: 1, events: [{ date: '2026-12-04', at: 0, text: '提出' }, { date: '2026-12-23', at: 1, text: '参議院で可決し、成立' }] }), {
      title: 'スポーツの試合の不正を禁じる法律が成立',
      theme: 'edu',
      qa: { what: '試合の結果の操作を禁じます。', who: '選手です。', when: '公布から6か月以内です。' },
      changes: [{ name: 'スポーツの試合の不正', to: '禁じる', checked: DAY31 }]
    }),
    told(bill('san-222-9', FUND, '参議院で閉会中審査', { events: [{ date: '2026-11-25', at: 0, text: '提出' }] }), {
      title: '企業の寄附を制限する法律案',
      theme: 'other',
      qa: { what: '会社の寄附を制限する案です。', who: '政党と、会社です。', when: '可決されると、2028年1月1日に始まります。' },
      changes: [{ name: '企業の、政治への寄附', to: '制限する', checked: DAY31 }]
    }),
    carried(1, FUND),
    carried(14, FUND),
    carried(2, '令和八年度における公債の発行の特例に関する法律案'),
    carried(6, FAMILY),
    carried(7, HIGH),
    carried(30, '賃金上昇を上回る所得税の負担増加に対処するために所得税に関し講ずべき措置に関する法律案', '撤回')
  ];
  const taiko = update({
    id: 'curated:taiko',
    sourceId: 'curated',
    type: 'tax',
    date: '2026-12-25',
    title: '来年度の税の大綱を閣議決定',
    stage: { steps: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'], index: 2, label: '閣議決定' },
    qa: { what: '利用料の一部を、所得税から引きます。', who: '子どものいる人です。', when: '2028年1月1日からです。' },
    changes: [{ name: 'ベビーシッターの利用料', to: '20%', start: { on: '2028-01-01' }, checked: DAY31 }]
  });
  const file = <T,>(items: T[]): { generatedAt: string; items: T[] } => ({ generatedAt: `${DAY31}T03:30:00.000Z`, items });
  const data: AppData = { ...realData, matters: { ...realData.matters, ...file(ITEMS.map(b => b.m)) }, updates: { ...realData.updates, ...file([...ITEMS.map(b => b.u), taiko]) } };
  const now = new Date(`${DAY31}T12:00:00+09:00`);
  const model = buildModel(data, undefined, now.getTime());
  const app = (opened?: string): { store: AppStore; ask: (q: string) => ChatReply } => {
    const store = new AppStore(model, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now });
    if (opened) store.openUpdate(opened);
    const ctx = (): ChatContext => ({ model, state: store.getState(), screen: screenLabel(model, store.getState()), today: DAY31 });
    return { store, ask: q => localAnswer(q, ctx()) };
  };
  const { ask } = app();
  const lines = (q: string): string[] => ask(q).text.split('\n');
  const opens = (a: ChatReply): unknown[] => [a.action, ...(a.actions ?? [])].filter(x => !!x).map(x => (x.run.kind === 'update' || x.run.kind === 'program' ? x.run.id : x.run.kind));

  it('題の途中に、そのことばがあるだけなら、中身のある答えを先に。法案のことは、そのあとに短く添えて、開くボタンも', () => {
    const a = ask('教育の法案は？');
    expect(a.text.split('\n')).toEqual([
      '教育・科学に関係する、法律と法案の動きです。',
      '・12月23日（水） スポーツの試合の不正を禁じる法律が成立（法律・成立）',
      'このほか、12月31日（木）までの記録で、名前に「教育」が入った法案が1件あります。',
      FAMILY_ROW
    ]);
    expect(a.actions?.at(-1)).toEqual({ label: '名前の近い法案を開く', run: { kind: 'update', id: 'gian:shu-221-6' } });
    // 答えのことだけの印は、外に出さない
    expect(a).not.toHaveProperty('thin');
    // 制度の答え。「法案」と言えば、その法案のこと
    const b = ask('高額療養費の改正は？');
    expect(b.text).toMatch(/^高額療養費制度は、/);
    expect(b.text.split('\n').slice(-2)).toEqual(['このほか、12月31日（木）までの記録で、名前に「高額療養費」が入った法案が1件あります。', `・${HIGH.replace('に関する法律案', '')}：衆議院で継続審議`]);
    expect(opens(b)).toEqual(['kougaku', 'gian:shu-221-7']);
    expect(lines('高額療養費の法案は？').slice(0, 2)).toEqual(['12月31日（木）までの記録で、名前に「高額療養費」が入った法案は、1件です。', `「${HIGH}」は、いま「衆議院で継続審議」の段階です。`]);
    expect(lines('高額療養費はその後どうなった？').at(-1)).toBe(`似た名前の案件に、「${HIGH}」（衆議院で継続審議）があります。`);
  });

  it('ほかに答えが無くても、変わることの説明に出てくることばなら、それを先に。どこにも無ければ、その法案の答え', () => {
    for (const q of ['所得税の改正は？', '所得税の法律は？', '所得税法の改正は？']) {
      const a = ask(q);
      const [head, row, more, last, ...rest] = a.text.split('\n');
      expect(head, q).toBe('「所得税」ということばは、次の動きの説明に出てきます。');
      expect(row, q).toMatch(/^・ベビーシッターの利用料：20%/);
      expect([more, last, rest], q).toEqual(['このほか、12月31日（木）までの記録で、名前に「所得税」が入った法案が1件あります。', '・賃金上昇を上回る所得税の負担増加に対処するために所得税に関し講ずべき措置：撤回', []]);
      expect(opens(a), q).toEqual(['curated:taiko', 'gian:shu-221-30']);
    }
    expect(lines('障害者の法案は？').slice(0, 2)).toEqual(['12月31日（木）までの記録で、名前に「障害者」が入った法案は、1件です。', `「${FAMILY}」は、いま「衆議院で継続審議」の段階です。`]);
    expect(lines('所得税の法案は？')[1]).toBe('「賃金上昇を上回る所得税の負担増加に対処するために所得税に関し講ずべき措置に関する法律案」は、いま「撤回」の段階です。');
  });

  it('中身を書いた法案：分野の名前が題の途中にあるだけなら、分野の動きを先に。分野より狭いことばなら、その法案のことを、何が変わるかといっしょに', () => {
    const family = told(carried(6, FAMILY), {
      title: '障害のある人と家族への支援を進める法律案',
      theme: 'social',
      qa: { what: '支援を続けることを、国と自治体の仕事にする案です。', who: '障害のある人と、家族です。', when: '可決されると、公布の日に始まります。' },
      changes: [{ name: '障害のある人と、家族への支援', to: '18歳からの支援を、国と自治体の仕事にする', start: { none: '未定' }, checked: DAY31 }]
    });
    const mine = buildModel({ ...data, updates: { ...data.updates, items: data.updates.items.map(u => (u.id === family.u.id ? family.u : u)) } }, undefined, now.getTime());
    const say = (q: string, opened?: string): string[] => {
      const store = new AppStore(mine, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now });
      if (opened) store.openUpdate(opened);
      return localAnswer(q, { model: mine, state: store.getState(), screen: screenLabel(mine, store.getState()), today: DAY31 }).text.split('\n');
    };
    const row = '・障害のある人と、家族への支援（障害者及びその家族に対する福祉、教育等に係る支援に関する施策の総合的な推進）：衆議院で継続審議';
    for (const q of ['教育の法案は？', '教育の法案で何が変わる？']) {
      expect(say(q), q).toEqual([
        '教育・科学に関係する、法律と法案の動きです。',
        '・12月23日（水） スポーツの試合の不正を禁じる法律が成立（法律・成立）',
        'このほか、12月31日（木）までの記録で、名前に「教育」が入った法案が1件あります。',
        row
      ]);
    }
    const own = [`「${FAMILY}」は、いま「衆議院で継続審議」の段階です。`, '何が変わる', '・障害のある人と、家族への支援：18歳からの支援を、国と自治体の仕事にする', 'これまでの動き'];
    expect(say('福祉の法案は？').slice(0, 5)).toEqual(['12月31日（木）までの記録で、名前に「福祉」が入った法案は、1件です。', ...own]);
    expect(say(`「${FAMILY}」は、その後どうなった？`).slice(0, 4)).toEqual(own);
    expect(say('福祉の法案で何が変わる？')).toContain('・何が変わる：支援を続けることを、国と自治体の仕事にする案です。');
    // 開いていれば、その法案のこと
    expect(say('教育の法案は？', family.u.id)).toContain(own[0]);
  });

  it('その法案を開いているか、ウォッチしていれば、その法案のことを答える', () => {
    const own = `「${FAMILY}」は、いま「衆議院で継続審議」の段階です。`;
    expect(app('gian:shu-221-6').ask('教育の法案は？').text).toContain(own);
    const { store, ask: mine } = app();
    store.watchMatter('gian:shu-221-6');
    expect(mine('教育の法案は？').text).toContain(own);
  });

  it('短いことばは、話題として。「受けられる環境の整備」は、環境の法案ではない', () => {
    expect(ask('環境の法案は？').text).not.toContain('高額療養費');
    expect(ask('医療の法案は？').text).toContain('高額療養費');
  });

  it('題の年の数が漢数字でも、そのまま聞ける', () => {
    const want = '「令和八年度における公債の発行の特例に関する法律案」は、いま「衆議院で継続審議」の段階です。';
    for (const q of ['令和八年度における公債の発行の特例に関する法律案は？', '令和8年度における公債の発行の特例に関する法律案は？', '「令和八年度における公債の発行の特例に関する法律案」は、その後どうなった？']) expect(lines(q)[0], q).toBe(want);
    // ウォッチの頼みでも。似た年の、ほかの案件を足さない
    const other = update({ id: 'jgrants:x', sourceId: 'jgrants', type: 'grant', title: '令和8年度における公募の特例事業', stage: { steps: ['公募中', '締切'], index: 0, label: '公募中' } });
    const more = buildModel({ ...data, updates: { ...data.updates, items: [other, ...data.updates.items] } }, undefined, now.getTime());
    const watch = (q: string): unknown => {
      const s = new AppStore(more, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now }).getState();
      return localAnswer(q, { model: more, state: s, screen: screenLabel(more, s), today: DAY31 }).effects;
    };
    for (const n of ['八', '8']) {
      const title = `令和${n}年度における公債の発行の特例に関する法律案`;
      for (const q of [`「${title}」をウォッチして`, `${title}をウォッチして`, `${title}が決まったら教えて`]) expect(watch(q), q).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-2' }]);
    }
  });

  it('年だけがちがう法案と、題のはじめが同じ法案があっても、言われた題のもの（年の数は、どちらの書き方でも）', () => {
    const titles = {
      'shu-222-41': '令和八年度の港の支援に関する法律の施行に伴う関係法律の整備に関する法律案',
      'shu-222-42': '令和九年度の港の支援に関する法律案',
      'shu-222-43': '令和八年度の港の支援に関する法律案'
    };
    const ports = Object.entries(titles).map(([id, title]) => bill(id, title, '衆議院で審議中', {}));
    const model = buildModel(appData({ matters: { ...DATA.matters, items: ports.map(b => b.m) }, updates: { ...DATA.updates, items: ports.map(b => b.u) } }), undefined, now.getTime());
    const watch = (q: string): unknown => {
      const s = new AppStore(model, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now }).getState();
      return localAnswer(q, { model, state: s, screen: screenLabel(model, s), today: DAY31 }).effects;
    };
    for (const [id, title] of Object.entries(titles)) {
      for (const t of [title, title.replace('八', '8').replace('九', '9')]) {
        for (const q of [`「${t}」をウォッチして`, `${t}をウォッチして`]) expect(watch(q), q).toEqual([{ kind: 'watch-matter', id: `gian:${id}` }]);
      }
    }
    // 題を略していても、年のちがうものと取りちがえない
    for (const q of ['「令和九年度の港の支援の法案」をウォッチして', '「令和9年度の港の支援の法案」をウォッチして', '令和九年度の港の支援の法案をウォッチして']) expect(watch(q), q).toEqual([{ kind: 'watch-matter', id: 'gian:shu-222-42' }]);
  });

  it('同じ題の法案がいくつもあれば、どれも、番号を添えて。中身を聞かれたら、中身を書いたものを先に', () => {
    const rows = ['・参議院議員提出の法案：いまは「参議院で継続審議」の段階です。', '・衆議院議員提出の法案（第221回国会・衆議院1号）：いまは「衆議院で継続審議」の段階です。', '・衆議院議員提出の法案（第221回国会・衆議院14号）：いまは「衆議院で継続審議」の段階です。'];
    for (const q of [`「${FUND}」は？`, `「${FUND}」は、その後どうなった？`]) expect(lines(q).slice(0, 4), q).toEqual([`「${FUND}」という題の案件が、3件あります。それぞれのいまの状態です。`, ...rows]);
    const numbered = ['・政治資金規正法の改正（第221回国会・衆議院1号）：衆議院で継続審議', '・政治資金規正法の改正（第221回国会・衆議院14号）：衆議院で継続審議'];
    expect(lines('政治資金規正法の改正は？')).toEqual(['12月31日（木）までの記録で、名前に「政治資金規正法」が入った法案は、3件です。', '・企業の、政治への寄附（政治資金規正法の改正）：参議院で継続審議', ...numbered]);
    const said = lines(`「${FUND}」をわかりやすく説明して`);
    expect(said[0]).toBe(`名前の合う法案は、「${FUND}」です。`);
    expect(said.join('\n')).toContain('会社の寄附を制限する案です。');
    expect(said.slice(-3)).toEqual(['同じ題の法案が、ほかに2件あります。', ...numbered]);
    // 出し手を言えば、その出し手のもの
    expect(lines(`衆議院議員提出の「${FUND}」をわかりやすく説明して`).slice(1)).toEqual(numbered);
    // ウォッチの頼みなら、決めずに聞き返す
    const w = ask(`「${FUND}」が決まったら教えて`);
    expect(w.text).toContain('どれのことか決められないので、ウォッチには足していません。');
    expect(w.effects).toBeUndefined();
    // 開いているものがあれば、それ
    expect(app('gian:shu-221-14').ask(`「${FUND}」は？`).text).toContain('いまの段階は「衆議院で継続審議」です。');
  });

  it('題を引いて、出し手も言ったウォッチの頼みなら、足す。その出し手のものが2件あれば、足さずに、番号を聞く', () => {
    for (const r of ['をウォッチして', 'が成立したら教えて']) {
      expect(ask(`参議院議員提出の「${FUND}」${r}`).effects, r).toEqual([{ kind: 'watch-matter', id: 'gian:san-222-9' }]);
      const a = ask(`衆議院議員提出の「${FUND}」${r}`);
      expect(a.effects, r).toBeUndefined();
      expect(a.text.split('\n'), r).toEqual([
        `「${FUND}」という題の案件が、2件あります。どれのことか決められないので、ウォッチには足していません。`,
        '・衆議院議員提出の法案（第221回国会・衆議院1号）：いまは「衆議院で継続審議」の段階です。',
        '・衆議院議員提出の法案（第221回国会・衆議院14号）：いまは「衆議院で継続審議」の段階です。',
        'どれのことか、「第221回国会・衆議院1号」のように番号を入れて、もう一度聞いてください。'
      ]);
    }
  });

  describe('議案の番号で言われた法案（同じ題の法案がほかにもあると、画面と答えは、題にこの番号を添える）', () => {
    const NO14 = '第221回国会・衆議院14号';
    const NOW14 = `「${FUND}」（${NO14}）は、いま「衆議院で継続審議」の段階です。`;

    it('番号だけでも、題や出し手といっしょでも、その1本のこと', () => {
      for (const n of [
        ...[NO14, '衆議院14号', '衆法14号', '第221回国会 衆法 第14号', '第２２１回国会の衆議院１４号', '221回国会の衆議院議員提出の法案第14号', `${NO14}の法案`],
        ...[`${NO14}の「${FUND}」`, `「${FUND}」（${NO14}）`, `「${FUND}（${NO14}）」`, `${FUND}（${NO14}）`, `衆議院14号の${FUND}`, '衆議院14号の政治資金規正法の改正案', `政治資金規正法の改正（${NO14}）`, `衆議院議員提出の法案（${NO14}）`]
      ]) {
        for (const r of ['', 'は？', 'は、その後どうなった？', 'はどうなりましたか']) expect(lines(n + r)[0], n + r).toBe(NOW14);
        for (const r of ['をウォッチして', 'が成立したら教えて']) expect(ask(n + r).effects, n + r).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-14' }]);
      }
      for (const q of [`ウォッチに${NO14}を入れて`, `すみません、${NO14}の法案をウォッチして`]) expect(ask(q).effects, q).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-14' }]);
      for (const q of [`いつ成立しますか、${NO14}は`, `昨日ニュースで見た${NO14}は？`]) expect(lines(q)[0], q).toBe(NOW14);
    });

    it('同じ題の法案は、どれも、画面に出る呼び名のまま聞ける', () => {
      const twins = model.matters.filter(m => model.twinNo(m.id));
      expect(twins.map(m => m.id).sort()).toEqual(['gian:san-222-9', 'gian:shu-221-1', 'gian:shu-221-14']);
      for (const m of twins) expect(ask(`${model.nameOf(m)}をウォッチして`).effects, m.id).toEqual([{ kind: 'watch-matter', id: m.id }]);
    });

    it('ウォッチの一覧と、並べる行でも、番号で見分ける', () => {
      const w = app();
      for (const id of ['gian:shu-221-1', 'gian:shu-221-14', 'gian:shu-221-7']) w.store.watchMatter(id);
      expect(w.ask('ウォッチしている案件の一覧は？').text.split('\n').filter(l => l.startsWith('・')).sort()).toEqual([
        `・${HIGH}（衆議院で継続審議）`,
        `・${FUND}（${NO14}。衆議院で継続審議）`,
        `・${FUND}（第221回国会・衆議院1号。衆議院で継続審議）`
      ].sort());
    });

    it('「いま見ている画面」の1行と、質問の例でも、番号で見分ける。例は、押せばその1本のこと', () => {
      const label = (id: string, watch: boolean): string => {
        const { store } = app();
        if (watch) store.showMatter(id);
        else store.openUpdate(id);
        return screenLabel(model, store.getState());
      };
      expect(label('gian:shu-221-14', true)).toBe(`ウォッチ › ${FUND}（${NO14}）`);
      expect(label('gian:shu-221-14', false)).toBe(`政策の動き › ${FUND}（${NO14}）`);
      expect(label('gian:shu-221-7', true)).toBe(`ウォッチ › ${HIGH}`);
      const example = (id: string): string => {
        const { store } = app();
        store.watchMatter(id);
        store.go('watch');
        return suggestions(model, store.getState(), DAY31)[0]!;
      };
      const q = example('gian:shu-221-14');
      expect(exampleParts(q)).toEqual([`${NO14}の「${FUND}」は、`, 'その後どうなった？']);
      expect(lines(q)[0]).toBe(NOW14);
      expect(example('gian:shu-221-7')).toBe(`「${HIGH}」は、その後どうなった？`);
    });

    it('中身を聞かれたら、その法案を開いて聞いたときと同じ答え。どの法案のことかを、先に言う', () => {
      const opened = app('gian:san-222-9');
      for (const r of ['の内容は？', 'は何が変わる？', 'はだれに関係する？', 'はいつから？']) {
        expect(ask(`参議院9号${r}`).text, r).toBe(`第222回国会・参議院9号は、「${FUND}」です。\n${opened.ask(`この法案${r}`).text}`);
      }
      // 題も言っている答えなら、番号だけを。国会を言わなかったときに
      expect(lines('衆法2号は？').slice(0, 2)).toEqual(['第221回国会・衆議院2号の法案のことです。', '「令和八年度における公債の発行の特例に関する法律案」は、いま「衆議院で継続審議」の段階です。']);
      expect(lines('第221回国会・衆議院2号は？')[0]).toBe('「令和八年度における公債の発行の特例に関する法律案」は、いま「衆議院で継続審議」の段階です。');
      // 画面では開いていないので、「いま開いている」とは言わない
      for (const n of [NO14, '参議院9号', '第222回国会・衆議院7号'])
        for (const r of ['の締切は？', 'の申し込み方は？', 'はだれが出した？', 'の相談先は？', 'に反対した党は？', 'のうらばなしは？', 'あいうえお', 'をウォッチしたほうがいい？']) expect(ask(n + r).text, n + r).not.toContain('いま開いている');
      for (const q of [`いつ成立しますか、${NO14}は`, `くわしく教えて、${NO14}`, `どこで読める？ ${NO14}`]) expect(ask(q).text, q).not.toContain('いま開いている');
    });

    it('番号は国会ごとに付くので、2本に当たれば、どちらとも決めない。題も言っていれば、決まる', () => {
      const want = [
        '番号が「衆議院7号」の法案は、記録に2件あります（番号は、国会ごとに付くためです）。',
        '・第222回国会・衆議院7号：「スポーツ競技不正対策の推進に関する法律」（成立）',
        `・第221回国会・衆議院7号：「${HIGH}」（衆議院で継続審議）`
      ];
      const which = 'どれのことか、「第222回国会・衆議院7号」のように、どの国会のものかも入れて、もう一度聞いてください。';
      expect(lines('衆議院7号は？')).toEqual([...want, which]);
      const w = ask('衆議院7号をウォッチして');
      expect(w.text.split('\n')).toEqual([...want, 'ウォッチには、まだ足していません。', which]);
      expect(w.effects).toBeUndefined();
      expect(ask(`衆議院7号の「${HIGH}」をウォッチして`).effects).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-7' }]);
      expect(ask('第222回国会・衆議院7号をウォッチして').effects).toEqual([{ kind: 'watch-matter', id: 'gian:shu-222-7' }]);
    });

    it('番号が2つ以上なら、並べる。記録に無い番号と、題とちがう番号なら、そう言う。どれも、ウォッチには足さない', () => {
      const rows = [`・第221回国会・衆議院1号：「${FUND}」（衆議院で継続審議）`, `・${NO14}：「${FUND}」（衆議院で継続審議）`];
      for (const q of ['第221回国会・衆議院1号と14号をウォッチして', '第221回国会・衆議院1号と、第221回国会・衆議院14号をウォッチして']) {
        const a = ask(q);
        expect(a.text.split('\n').slice(0, 4), q).toEqual(['言われた番号の法案は、2件です。', ...rows, 'ウォッチには、まだ足していません。']);
        expect(a.effects, q).toBeUndefined();
      }
      for (const [q, no] of [['参議院99号をウォッチして', '参議院99号'], ['第220回国会・衆議院14号をウォッチして', '第220回国会・衆議院14号'], ['閣法1号をウォッチして', '内閣1号']] as const) {
        const a = ask(q);
        expect(a.text, q).toMatch(new RegExp(`^「${no}」の法案は、このサイトの記録にはありません。`));
        expect(a.text, q).toContain('ウォッチには、まだ足していません。');
        expect(a.effects, q).toBeUndefined();
      }
      // 1つだけが記録に無いとき
      const half = ask('衆議院14号と99号をウォッチして');
      expect(half.text.split('\n').slice(0, 4)).toEqual([expect.stringMatching(/^「衆議院99号」の法案は、このサイトの記録にはありません。/), '言われた番号の法案は、1件です。', rows[1], 'ウォッチには、まだ足していません。']);
      expect(half.effects).toBeUndefined();
      const other = ask(`衆議院14号の「${FAMILY}」をウォッチして`);
      expect(other.text.split('\n').slice(0, 3)).toEqual(['言われた番号の法案は、言われた題のものとは、ちがいます。', rows[1], `・第221回国会・衆議院6号：「${FAMILY}」（衆議院で継続審議）`]);
      expect(other.effects).toBeUndefined();
      const unknown = ask('衆議院14号の「灯台の光を守る法律案」をウォッチして');
      expect(unknown.text.split('\n').slice(0, 2)).toEqual(['言われた番号の法案は、言われた題のものとは、ちがいます。', rows[1]]);
      expect(unknown.effects).toBeUndefined();
    });

    it('議案の番号ではないもの。つらい気持ちの文。案件のファイルを、まだ読み込んでいないとき', () => {
      for (const q of ['衆議院14号室は？', '参議院9号会議室はどこ？', '衆議院予算委員会第14号', '内閣府令第14号は？', '政令第14号は？', '第14号台風', '衆議院14区は？']) {
        const a = ask(q);
        expect(a.text, q).not.toMatch(/の法案は、このサイトの記録|政治資金規正法/);
      }
      expect(lines('死にたい。衆議院14号は？')[0]).toBe(lines('死にたい')[0]);
      const late = buildModel({ ...data, matters: { generatedAt: '', items: [] }, waiting: [DATA_FILES.matters] }, undefined, now.getTime());
      const s = new AppStore(late, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now }).getState();
      const a = localAnswer(`${NO14}をウォッチして`, { model: late, state: s, screen: screenLabel(late, s), today: DAY31 });
      expect(a.text).toMatch(/^法案と予算の案件は、まだ読み込んでいるところです。/);
      expect(a.effects).toBeUndefined();
    });
  });

  it('撤回された法案。「取り下げられた」でも同じ', () => {
    const want = ['12月31日（木）までの記録で、撤回された法案は1件です。', '・賃金上昇を上回る所得税の負担増加に対処するために所得税に関し講ずべき措置：撤回'];
    for (const q of ['撤回された法案は？', '取り下げられた法案は？', '取り下げになった法案は？', '取下げた法律案は？']) expect(lines(q), q).toEqual(want);
  });

  it('制度の見直しを待つ頼みは、ことばの待ち受けに。似た名前の案件として、法案も言う。「法案」と言えば、その法案をウォッチ', () => {
    const a = ask('高額療養費の見直しが決まったら教えて');
    expect(a.effects?.map(e => e.kind)).toEqual(['add-condition']);
    expect(a.text).toContain(`似た名前の案件に、「${HIGH}」（衆議院で継続審議）があります。`);
    expect(ask('高額療養費の法案をウォッチして').effects).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-7' }]);
  });

  it('何が変わるかを書いた法案でも、制度の名前を言われただけなら、制度のことを先に。待つ頼みは、ことばの待ち受けに', () => {
    const high = told(carried(7, HIGH), {
      title: '高額療養費を決めるときに、家計への影響を考えることを求める法律案',
      theme: 'social',
      qa: { what: '額を決めるときに、家計への影響を考えることを、政府に求める案です。', who: '医療費が高くなる人です。', when: '可決されると、公布の日に始まります。' },
      changes: [{ name: '高額療養費の決め方', aka: ['医療費の上限の決め方'], to: '家計への影響を考えることを、国に求める', start: { none: '未定' }, checked: DAY31 }]
    });
    const mine = buildModel({ ...data, updates: { ...data.updates, items: data.updates.items.map(u => (u.id === high.u.id ? high.u : u)) } }, undefined, now.getTime());
    const say = (q: string): ChatReply => {
      const store = new AppStore(mine, { readHash: () => 'home', writeHash: () => undefined, isOverlay: () => false, now: () => now });
      return localAnswer(q, { model: mine, state: store.getState(), screen: screenLabel(mine, store.getState()), today: DAY31 });
    };
    const a = say('高額療養費の改正は？');
    expect(a.text).toMatch(/^高額療養費制度は、/);
    expect(a.text.split('\n').slice(-2)).toEqual(['このほか、12月31日（木）までの記録で、名前に「高額療養費」が入った法案が1件あります。', '・高額療養費の決め方：衆議院で継続審議']);
    expect(opens(a)).toEqual(['kougaku', 'gian:shu-221-7']);
    // 法案と言われたら、その法案のこと
    expect(say('高額療養費の法案は？').text).toContain('・高額療養費の決め方：家計への影響を考えることを、国に求める');
    for (const q of ['高額療養費の見直しが決まったら教えて', '高額療養費の上限が変わったら教えて', '高額療養費の見直しをウォッチして']) {
      expect(say(q).effects?.map(e => e.kind), q).toEqual(['add-condition']);
      expect(say(q).text, q).toContain(`似た名前の案件に、「${HIGH}」（衆議院で継続審議）があります。`);
    }
    expect(say('高額療養費の法案をウォッチして').effects).toEqual([{ kind: 'watch-matter', id: 'gian:shu-221-7' }]);
  });

  it('いつからの分を載せているかは、引き継がれた法案の日ではなく、ほかの動きの日で', () => {
    expect(lines('10月に決まったことは？').at(-1)).toBe('載せている動きは、12月25日（金）からの分です。それより前のものは、入っていません。');
  });
});

describe('前の国会でできた法律も入っているとき：名前と、年の読み方', () => {
  const TODAY = '2027-01-02';
  /** できた法律1本：公布の日と、変わることの名前と呼び方 */
  const law = (id: string, title: string, on: string, [name, ...aka]: string[], theme: UpdateItem['theme'] = 'other'): { m: Matter; u: UpdateItem } => {
    const b = bill(id, title, '公布', { cur: 2, events: [{ date: on, at: 1, text: '参議院で可決し、成立' }, { date: on, at: 2, text: '公布' }] });
    return { m: b.m, u: { ...b.u, title: `${name}を見直す法律が公布`, sourceId: 'curated', theme, qa: { what: '見直しました。', who: 'かかわる人です。', when: '2027年4月1日（木）からです。' }, changes: [{ name: name!, aka, to: '新しくする', start: { on: '2027-04-01' }, checked: TODAY }] } };
  };
  const ITEMS = [
    law('shu-221-28', '医療的ケア児及びその家族に対する支援に関する法律の一部を改正する法律', '2026-07-31', ['医療的ケアが要る人への支援'], 'social'),
    law('kaku-221-46', '労働者災害補償保険法等の一部を改正する法律', '2026-06-12', ['仕事が原因で妻を亡くした夫の年金'], 'social'),
    law('kaku-221-57', 'ポリ塩化ビフェニル廃棄物の適正な処理の推進に関する特別措置法及び中間貯蔵・環境安全事業株式会社法の一部を改正する法律', '2026-06-19', ['PCBを使った機器の処分'], 'infra'),
    law('kaku-221-56', '個人情報の保護に関する法律等の一部を改正する法律', '2026-07-17', ['子どもの個人情報']),
    law('kaku-221-3', '所得税法等の一部を改正する法律', '2026-03-31', ['所得税がかからない年収', '税制改正']),
    law('kaku-221-9', '公立義務教育諸学校の学級編制及び教職員定数の標準に関する法律の一部を改正する法律', '2026-03-31', ['公立中学校の1学級の人数'], 'edu'),
    law('shu-221-22', '高等学校の定時制教育及び通信教育振興法の一部を改正する法律', '2026-07-23', ['通信制と定時制の高校'], 'edu'),
    law('kaku-222-7', 'スポーツの試合の公正の確保に関する法律', '2026-12-23', ['スポーツの試合の不正'], 'edu')
  ];
  const ask = asker(
    appData({
      matters: { generatedAt: '2026-12-31T19:24:00.000Z', sessions: [{ no: 222, kind: '臨時会', from: '2026-10-05', to: '2026-12-23' }, { no: 221, kind: '特別会', from: '2026-02-18', to: '2026-07-25' }], items: ITEMS.map(b => b.m) },
      updates: { generatedAt: '2026-12-31T19:24:00.000Z', items: ITEMS.map(b => b.u) }
    }),
    TODAY
  );
  const lines = (q: string): string[] => ask(q).text.split('\n');
  const none = (name: string): string => `名前に「${name}」が入った法案と法律は、このサイトの記録（1月1日（金）まで）にはありません。正式な名前とちがうと、見つからないことがあります。`;

  it('「医療法」「労働法」「会社法」は、それだけで、べつの法律か分野の名前。もっと長い名前の法律（医療的ケア児…・…事業株式会社法）では答えない', () => {
    for (const name of ['医療法', '労働法', '会社法']) for (const rest of ['の改正は？', 'は変わる？', 'はどうなった？']) expect(lines(`${name}${rest}`)[0], name + rest).toBe(none(name));
    // 名前そのもの・名前の終わり・略した名前なら、その法律
    expect(ask('株式会社法の改正は？').text).toContain('「ポリ塩化ビフェニル廃棄物の適正な処理の推進に関する特別措置法及び中間貯蔵・環境安全事業株式会社法の一部を改正する法律」は、いま「公布」の段階です。');
    for (const q of ['個人情報保護法の改正は？', '個人情報保護法はどうなった？']) {
      expect(lines(q).slice(0, 2), q).toEqual(['1月1日（金）までの記録で、名前が「個人情報保護法」に近い法律は、1件です。', '「個人情報の保護に関する法律等の一部を改正する法律」は、いま「公布」の段階です。']);
    }
  });

  it('記録に無い法律の名前で、どうなったか・成立したかを聞かれたら、無いと言う。名前の中のことばの予算や、分野の動きでは答えない', () => {
    for (const q of ['年金法はどうなった？', '年金法は成立した？', '年金法は？']) expect(lines(q)[0], q).toBe(none('年金法'));
    for (const q of ['国民年金法はどうなった？', '国民年金法はいつ成立した？']) expect(lines(q)[0], q).toBe(none('国民年金法'));
    for (const q of ['防衛法はどうなった？', '道路法はどうなった？', '相続税法はどうなった？']) expect(lines(q)[0], q).toBe(none(q.split('は')[0]!));
    // 法律の名前ではないことば・税の名前・同じ名前の制度は、そのままの答え
    for (const [q, said] of [['年金はどうなった？', '年金は13.9兆円で'], ['医療は？', '医療は12.7兆円で'], ['消費税法は？', '消費税は26.7兆円で'], ['児童手当法はどうなった？', '児童手当は']] as const) expect(ask(q).text, q).toContain(said);
  });

  it('税制改正：言われた年の法律が記録に無ければ、無いことと、いつからの法律が入っているかを先に。ほかの年の法律を、その年のものとして答えない', () => {
    const since = 'このサイトに載せている法律は、2026年2月18日（水）に始まった国会からのものです。それより前のものは、入っていません。';
    for (const [q, year] of [['2025年の税制改正は？', '令和7年度（2025年度）'], ['令和10年度の税制改正はどうなった？', '令和10年度']]) {
      expect(lines(q!).slice(0, 3), q).toEqual([`${year}の税制改正の法律は、このサイトの記録にはありません。`, since, '記録にあるのは、次のものです。']);
      expect(lines(q!)[3], q).toMatch(/^・所得税がかからない年収/);
    }
    for (const q of ['去年の税制改正は？', '2026年の税制改正は？', '令和8年度の税制改正は？']) expect(ask(q).text, q).toContain('「所得税法等の一部を改正する法律」は、いま「公布」の段階です。');
  });

  it('分野の名前が、題の途中にあるだけの法律がいくつもあれば、分野の動きを先に。そのあとに、名前の合うものを', () => {
    const a = lines('教育の法案は？');
    const at = a.indexOf('このほか、1月1日（金）までの記録で、名前に「教育」が入った法律が2件あります。');
    expect(at).toBeGreaterThan(1);
    expect(a[0]).toMatch(/教育・科学に関係する、法律と法案の動きです。$/);
    expect(a.slice(1, at)[0]).toBe('・2026年12月23日（水） スポーツの試合の不正を見直す法律が公布（法律・公布）');
    expect(a.slice(at + 1, at + 3).map(l => l.split('（')[0])).toEqual(['・通信制と定時制の高校', '・公立中学校の1学級の人数']);
  });
});
