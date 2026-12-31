import { describe, expect, it } from 'vitest';
import { matterStop, STOPPED } from '../lib/updates.ts';
import { appData, makeModel, matter, update } from '../test/fixtures.ts';
import { ask, ctxOf, lastDay, model as real, open } from '../test/realData.ts';
import type { Change, UpdateItem } from '../types.ts';
import { localAnswer } from './local.ts';

/** かんたん応答の「4月から何が変わる？」「来年から何が変わる？」：人が確かめて書いた「変わること」の、始まる日で答える */
const DAY = '2026-12-31';
const law = (id: string, importance: number, changes: Change[] | undefined, over: Partial<UpdateItem> = {}): UpdateItem =>
  update({ id, title: `${id}の法律が成立`, type: 'law', importance, date: '2026-12-10', stage: { steps: ['国会審議', '成立', '公布', '施行'], index: 1, label: '成立' }, ...(changes ? { changes } : {}), ...over });
const change = (over: Partial<Change> & Pick<Change, 'name' | 'to'>): Change => ({ who: '', checked: '2026-12-31', ...over });
const ITEMS: UpdateItem[] = [
  law('small', 50, [change({ name: '小さな決まり', to: '手続きを変える', start: { on: '2027-04-01' } })], { date: '2026-12-20' }),
  law('vat', 92, [
    change({ name: '食べ物の税', from: '8%', to: '1%', start: { on: '2027-04-01', until: '2029-03-31' } }),
    change({ name: '支援金', to: '最大2.7万円', start: { fy: 2027 } })
  ]),
  law('later', 70, [change({ name: '土地の決まり', to: '許可が要る区域をつくる', start: { by: '2027-06-17' } })]),
  // 「変わること」が書かれていないものは、「いつから」の文や、題の日付で
  law('old', 60, undefined, { qa: { what: 'x', who: 'x', when: '2027年4月10日（土）からです。' } }),
  update({ id: 'news', title: '橋の料金を令和9年4月から変更します', type: 'news', importance: 25, date: '2026-12-01' }),
  // まだ案のもの
  update({ id: 'plan', title: '来年度の予算案', type: 'budget', importance: 94, date: '2026-12-25', stage: { steps: ['概算要求', '政府案', '成立'], index: 1, label: '政府案を閣議決定' }, changes: [change({ name: '国の予算', from: '100兆円', to: '110兆円', start: { month: '2027-04', note: '1年間' } })] }),
  // 成立しなかった法案と、日の決まっていない法律は、並べない
  update({ id: 'dead', title: '一律の税率にする法律案、成立せず', type: 'tax', importance: 99, date: '2026-12-23', stage: { steps: ['国会審議', '成立'], index: 0, label: '未了' }, qa: { what: 'x', who: 'x', when: '2027年4月1日からとする案でした。' }, changes: [change({ name: '一律の税率', to: '5%', start: { on: '2027-04-01' } })] }),
  law('someday', 80, [change({ name: '議員の数', from: '465人', to: '434人', start: { none: '未定' } })])
];
const answer = (q: string, items: UpdateItem[] = ITEMS, day = DAY, matters = [] as ReturnType<typeof matter>[]) =>
  localAnswer(q, { ...ctxOf(open(), day), model: makeModel(appData({ updates: { generatedAt: `${day}T04:30:00+09:00`, items }, matters: { generatedAt: `${day}T04:30:00+09:00`, items: matters } })) });
const ONLY = '日付まで書いてある記録だけを見ています。ほかにも変わることがあるかもしれません。';

describe('いつから何が変わるか', () => {
  it('決まっているものを大事な順に、いくらから・いくらに・いつからまで。まだ案のものは、分けて言う', () => {
    const a = answer('4月から何が変わる？');
    expect(a.text.split('\n')).toEqual([
      `2027年4月から変わることで、決まっているのは、記録に4件あります。${ONLY}`,
      '・食べ物の税：8%から1%に（2027年4月1日（木）から2029年3月31日（土）まで）',
      '・oldの法律が成立：2027年4月10日（土）からです。',
      '・小さな決まり：手続きを変える（2027年4月1日（木）から）',
      '・橋の料金を令和9年4月から変更します',
      'まだ案のものは、1件です。このとおりに決まると、変わります。',
      '・国の予算：100兆円から110兆円に（2027年4月から1年間）'
    ]);
    // ボタンは、並べた順に2つと、「政策の動き」。どれを開くかが、名前で分かる
    expect(a.actions).toEqual([
      { label: '「食べ物の税」を開く', run: { kind: 'update', id: 'vat' } },
      { label: '「oldの法律が成立」を開く', run: { kind: 'update', id: 'old' } },
      { label: '政策の動きを表示', run: { kind: 'updates', type: 'all', theme: 'all' } }
    ]);
  });

  it('1年を聞かれたら、年度や「…までに」のものも。1つの動きの2つの変わることは、1つずつ数える', () => {
    const text = answer('来年から何が変わる？').text;
    expect(text).toContain('来年（2027年）に変わることで、決まっているのは、記録に6件あります。');
    expect(text).toContain('\n・食べ物の税：8%から1%に');
    expect(text).toContain('\n・支援金：最大2.7万円（2027年度から）\n・土地の決まり：許可が要る区域をつくる（2027年6月までに始まります）\n');
    expect(text).toContain('\nほかに2件あります。\n');
  });

  it('成立しなかった法案は、題に日付があっても、変わることに入れない。案件だけが止まっているときも', () => {
    for (const q of ['4月から何が変わる？', '来年から何が変わる？']) expect(answer(q).text, q).not.toMatch(/一律/);
    const halted = [update({ id: 'x', title: '手当を足す法律案', type: 'law', importance: 80, date: '2026-12-23', stage: { steps: ['国会審議', '成立'], index: 0, label: '衆議院で審議中' }, qa: { what: 'x', who: 'x', when: '2027年4月からです。' } })];
    const m = matter({ id: 'gian:shu-222-1', title: '手当を足す法律案', origin: 'bill', steps: ['国会審議', '成立'], cur: 0, updateIds: ['x'], stop: '未了', events: [{ date: '2026-12-23', at: 0, text: '衆議院で審議未了' }] });
    expect(answer('4月から何が変わる？', halted).text).toContain('手当を足す法律案');
    expect(answer('4月から何が変わる？', halted, DAY, [m]).text).toBe(`2027年4月から変わることは、記録にありません。${ONLY}`);
  });

  it('その月に入ってから聞かれても、その月のうちに始まるものを並べる（「今月から」も）。次の月になったら、次の年の4月のこと', () => {
    const rows = (q: string, day: string): string[] => answer(q, ITEMS, day).text.split('\n').filter(l => l.startsWith('・'));
    const sure = ['・食べ物の税：8%から1%に（4月1日（木）から2029年3月31日（土）まで）', '・oldの法律が成立：2027年4月10日（土）からです。', '・小さな決まり：手続きを変える（4月1日（木）から）', '・橋の料金を令和9年4月から変更します'];
    for (const [q, day] of [['4月から何が変わる？', '2027-04-01'], ['4月から何が変わる？', '2027-04-30'], ['今月から何が変わる？', '2027-04-15']] as const) expect(rows(q, day).slice(0, 4), `${q} ${day}`).toEqual(sure);
    expect(answer('4月から何が変わる？', ITEMS, '2027-05-01').text).toMatch(/^2028年4月から変わることは、記録にありません。/);
    // もう過ぎたことが分かっている日・月は、変わることとして並べない
    expect(answer('2027年3月から何が変わる？', ITEMS, '2027-04-15').text).not.toContain('決まっているのは');
  });

  it('もう決まったものを「まだ案のもの」と言わない：成立した予算、始まった制度・政令。記録が古くて分からなくなった案は、並べない', () => {
    const steps = ['概算要求', '政府案', '成立'];
    const budget = (cur: number) => matter({ id: 'm:budget', title: '来年度の予算', type: 'budget', steps, cur, updateIds: ['plan'], events: [{ date: '2026-12-25', at: 1, text: '政府案を閣議決定' }], updatedAt: '2026-12-25' });
    const only = ITEMS.filter(u => u.id === 'plan');
    expect(answer('4月から何が変わる？', only, '2027-03-31', [budget(1)]).text).toContain('まだ案のものは、1件です。');
    const passed = answer('4月から何が変わる？', only, '2027-03-31', [budget(2)]).text;
    expect(passed.split('\n')).toEqual([`2027年4月から変わることで、決まっているのは、記録に1件あります。${ONLY}`, '・国の予算：100兆円から110兆円に（2027年4月から1年間）']);
    // 集めるしくみが止まっていて、決まったかどうかが分からない
    const old = localAnswer('4月から何が変わる？', { ...ctxOf(open(), '2027-04-15'), model: makeModel(appData({ updates: { generatedAt: '2026-12-25T04:30:00+09:00', items: only }, matters: { generatedAt: '2026-12-25T04:30:00+09:00', items: [budget(1)] } })) });
    expect(old.text).not.toContain('国の予算');
    // 法律でも予算でもないもの：段階の名前が「決定」「開始」なら、決まっている。「意見募集」は、案
    const at = (index: number): string => answer('4月から何が変わる？', [update({ id: 'rule', title: '手帳の様式', type: 'system', importance: 60, date: '2026-12-10', stage: { steps: ['検討', '意見募集', '決定', '開始'], index, label: ['検討', '意見募集', '政令を決定', '開始'][index]! }, qa: { what: 'x', who: 'x', when: '2027年4月1日（木）からです。' } })]).text;
    expect([0, 1, 2, 3].map(i => at(i).includes('まだ案のもの'))).toEqual([true, true, false, false]);
  });

  it('題の日付は「…から」と言っているものだけ。「…から…までの間の豪雨」のような、あいだのことは、変わることではない', () => {
    const titled = (title: string): string => answer('来年から何が変わる？', [update({ id: 'x', title, type: 'news', date: '2026-12-01' })]).text;
    for (const title of ['橋の料金を令和9年4月から変更します', '２０２７年４月１日（木）から、窓口の時間が変わります']) expect(titled(title), title).toContain(`・${title}`);
    for (const title of ['令和9年5月23日から9月30日までの間の豪雨による災害について', '令和9年4月の会議から：資料を公表', '2027年度の調査から分かったこと']) expect(titled(title), title).toContain('変わることは、記録にありません。');
  });

  it('決まっているものが無ければ、そう言ってから、案を並べる。どちらも無ければ、無いとだけ', () => {
    expect(answer('4月から何が変わる？', ITEMS.filter(u => u.id === 'plan')).text.split('\n')).toEqual([
      `2027年4月から変わることで、決まっているのは、記録にありません。${ONLY}`,
      'まだ案のものは、1件です。このとおりに決まると、変わります。',
      '・国の予算：100兆円から110兆円に（2027年4月から1年間）'
    ]);
    expect(answer('2030年から何が変わる？').text).toBe(`2030年に変わることは、記録にありません。${ONLY}`);
  });

  it('実際の記録で：成立しなかった法案は1つも並ばず、決まったこと・案の数は、並べた行と「ほかに」の数を足したもの', () => {
    const dead = real.visibleUpdates.filter(u => STOPPED.test(u.stage?.label ?? '') || (real.matterOf(u.id) && matterStop(real.matterOf(u.id)!)));
    const names = new Set(real.visibleUpdates.filter(u => !dead.includes(u)).flatMap(u => [u.title, ...(u.changes ?? []).map(c => c.name)]));
    const year = Number(lastDay.slice(0, 4)) + 1;
    for (const q of ['4月から何が変わる？', '来年から何が変わる？', `${year}年から何が変わる？`, '来年度から何が変わる？']) {
      const a = ask(q, open(), lastDay);
      for (const u of dead) for (const name of [u.title, ...(u.changes ?? []).map(c => c.name)]) if (!names.has(name)) expect(a.text, `${q} ${name}`).not.toContain(`・${name}：`);
      const [sure = '', plans = ''] = a.text.split('まだ案のものは、');
      const count = (part: string): number => part.split('\n').filter(l => l.startsWith('・')).length + Number(/ほかに(\d+)件あります/.exec(part)?.[1] ?? 0);
      expect(count(sure), q).toBe(Number(/記録に(\d+)件あります/.exec(sure)?.[1] ?? 0));
      if (plans) expect(count(plans), q).toBe(Number(/^(\d+)件です/.exec(plans)?.[1]));
      expect(new Set(a.actions?.map(x => x.label)).size, q).toBe(a.actions?.length);
    }
  });
});
