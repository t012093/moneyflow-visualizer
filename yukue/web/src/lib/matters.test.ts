import { describe, expect, it } from 'vitest';
import { matter, update } from '../test/fixtures.ts';
import type { Matter } from '../types.ts';
import { buildMatterIndex, deriveMatters, hasStages, isDeciding, isMoving, matterFromUpdate, nextStepName, stoppedWord } from './matters.ts';

const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
const BUDGET = ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'];

/** 実際のデータと同じ形の動き（議案・人が書いた動き・府省の発表） */
const updates = [
  update({
    id: 'gian:kaku-222-21',
    date: '2026-11-16',
    type: 'law',
    sourceId: 'shugiin',
    importance: 72,
    title: '商法及び国際海上物品運送法の一部を改正する法律案',
    summary: '10月13日に提出、11月6日に衆議院で可決。',
    stage: { steps: LAW, index: 2, label: '参議院で審議中' },
    links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/x.htm' }, { name: 'http', url: 'http://example.go.jp/' }]
  }),
  update({ id: 'gian:kaku-222-14', date: '2026-11-20', type: 'law', sourceId: 'shugiin', importance: 78, title: '公害健康被害の補償等に関する法律の一部を改正する法律', stage: { steps: LAW, index: 4, label: '公布' } }),
  update({ id: 'gian:shu-221-28', date: '2026-10-05', type: 'law', sourceId: 'shugiin', importance: 80, title: '衆議院議員の選挙制度改革及び定数削減に関する法律案', stage: { steps: LAW, index: 2, label: '撤回' } }),
  update({ id: 'gian:san-222-4', date: '2026-11-13', type: 'law', sourceId: 'shugiin', importance: 55, title: '街頭演説の妨害の防止に関する法律案', stage: { steps: LAW, index: 2, label: '参議院で審議中' } }),
  update({
    id: 'curated:hosei2',
    date: '2026-11-24',
    type: 'budget',
    theme: 'whole',
    sourceId: 'curated',
    enriched: 'curated',
    importance: 95,
    title: '令和8年度の第2次補正予算、首相が編成を指示',
    summary: '首相が財務相に第2次補正予算の編成を指示した。規模と日程はまだ公表されていない。',
    amount: '規模は未公表',
    qa: { what: '追加の支出が上乗せされる見通し。', who: 'まだ分からない。', when: '未公表。' },
    stage: { steps: BUDGET, index: 0, label: '編成を指示' }
  }),
  update({ id: 'curated:kessan', date: '2026-11-20', type: 'budget', sourceId: 'curated', enriched: 'curated', importance: 72, title: '令和7年度の決算を国会に提出', stage: { steps: BUDGET, index: 5, label: '決算' } }),
  update({ id: 'mhlw:1', date: '2026-11-24', type: 'system', sourceId: 'mhlw', importance: 80, title: '審議会の開催', stage: { steps: ['検討', '意見募集', '決定', '開始'], index: 0, label: '検討' } }),
  update({ id: 'mof:1', date: '2026-11-21', type: 'news', title: '年金の検討会を開催', summary: '検討会を開いた。' }),
  update({ id: 'gian:noise', date: '2026-11-21', type: 'law', sourceId: 'shugiin', noise: true, title: '雑音', stage: { steps: LAW, index: 1, label: '閣議決定' } })
];
const byId = new Map(updates.map(u => [u.id, u]));

describe('動き1件から作る、いちばん小さい案件', () => {
  it('段階・出来事・リンクを動きから取る。議案の出来事は段階の言い方、ほかは要約の1文目', () => {
    const bill = matterFromUpdate(updates[0]!);
    expect(bill).toMatchObject({ id: 'gian:kaku-222-21', type: 'law', steps: LAW, cur: 2, origin: 'bill', updateIds: ['gian:kaku-222-21'], updatedAt: '2026-11-16' });
    expect(bill.events).toEqual([
      { date: '2026-11-16', at: 2, text: '参議院で審議中', updateId: 'gian:kaku-222-21', links: [{ name: '衆議院 議案経過', url: 'https://www.shugiin.go.jp/x.htm' }] }
    ]);
    // https でないリンクは持たない
    expect(bill.links).toHaveLength(1);
    const hosei = matterFromUpdate(byId.get('curated:hosei2')!);
    expect(hosei.events[0]?.text).toBe('首相が財務相に第2次補正予算の編成を指示した。');
    expect(hosei).toMatchObject({ origin: 'curated', amount: '規模は未公表', qa: { what: '追加の支出が上乗せされる見通し。' } });
  });

  it('段階のない発表は段階を持たない（「発表」の1段のような段階を作らない）。種類は「制度」として持つ', () => {
    const m = matterFromUpdate(byId.get('mof:1')!);
    expect(m).toMatchObject({ steps: [], cur: 0, type: 'system' });
    expect(hasStages(m)).toBe(false);
    // 最後の段階まで進んだようにも、動いているようにも読まない
    expect([isMoving(m), nextStepName(m)]).toEqual([false, null]);
    expect(m.events[0]).toMatchObject({ date: '2026-11-21', at: 0, text: '検討会を開いた。' });
    expect(hasStages(matterFromUpdate(updates[0]!))).toBe(true);
  });

  it('段階の番号が範囲の外なら、端にそろえる', () => {
    const m = matterFromUpdate(update({ id: 'x', stage: { steps: ['a', 'b'], index: 7, label: '' } }));
    expect(m.cur).toBe(1);
  });
});

describe('matters.json が無いときの案件の一覧', () => {
  const list = deriveMatters(updates);

  it('国会の議案と、人が書いた段階のある動きだけを案件にする（府省の発表や雑音は入れない）。新しい順、同じ日はIDの順', () => {
    expect(list.map(m => m.id)).toEqual(['curated:hosei2', 'curated:kessan', 'gian:kaku-222-14', 'gian:kaku-222-21', 'gian:san-222-4', 'gian:shu-221-28']);
  });

  it('top は、中身が決まっていく途中で重要度70以上のものだけ（公布のあと・最後の段階・撤回は付けない）', () => {
    expect(list.filter(m => m.top).map(m => m.id)).toEqual(['curated:hosei2', 'gian:kaku-222-21']);
  });

  it('動いているか・決まっていく途中か・撤回か', () => {
    const get = (id: string) => list.find(m => m.id === id)!;
    expect(isMoving(get('gian:kaku-222-14'))).toBe(true);
    expect(isDeciding(get('gian:kaku-222-14'))).toBe(false);
    expect(isMoving(get('curated:kessan'))).toBe(false);
    expect(stoppedWord(get('gian:shu-221-28'))).toBe('撤回');
    expect(isMoving(get('gian:shu-221-28'))).toBe(false);
    expect(isDeciding(get('curated:hosei2'))).toBe(true);
  });
});

describe('審議が止まった法案（否決して「本院議了」など）', () => {
  const TAX = ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'];
  const MEMBER_TAX = ['国会審議', '成立', '施行'];
  // 消費税の法律案（gian:shu-222-1）と同じ形：議員が提出し、衆議院で否決（一覧の審議状況は「本院議了」）
  const rejected = matter({
    id: 'gian:shu-222-1',
    type: 'tax',
    steps: MEMBER_TAX,
    cur: 0,
    origin: 'bill',
    stop: '本院議了',
    events: [
      { date: '2026-10-09', at: 0, text: '提出' },
      { date: '2026-11-06', at: 0, text: '衆議院で否決' }
    ]
  });

  it('止まった印（stop）があれば、動いていない・決まっていく途中でもない。次の段階はあっても、止まった案件として扱う', () => {
    expect([isMoving(rejected), isDeciding(rejected), stoppedWord(rejected)]).toEqual([false, false, '本院議了']);
    // 印の無い前の matters.json でも、いちばん新しい出来事の文の同じことば（「否決」）で読む
    const old: Matter = { ...rejected };
    delete old.stop;
    expect([isMoving(old), stoppedWord(old)]).toEqual([false, '否決']);
    // 前の院で否決されても、いちばん新しい出来事がそのあとの動き（再可決して成立）なら、止まったとは読まない
    const passed = matter({ ...old, id: 'x', steps: ['国会審議', '成立', '施行'], cur: 1, events: [{ date: '2026-11-06', at: 0, text: '参議院で否決' }, { date: '2026-11-20', at: 1, text: '衆議院で再可決し、成立' }] });
    expect([isMoving(passed), stoppedWord(passed)]).toEqual([true, null]);
  });

  it('参議院議了・議決不要の法案も止まった案件。閉会中審査の法案は動いている', () => {
    const at = (over: Partial<Matter>): Matter => matter({ ...rejected, ...over });
    const needless = at({ id: 'gian:san-222-2', stop: '議決不要', events: [{ date: '2026-10-30', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で議決不要' }] });
    const sanRejected = at({ id: 'gian:san-222-3', stop: '参議院議了', events: [{ date: '2026-11-11', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '参議院で否決' }] });
    expect([needless, sanRejected].map(m => [isMoving(m), isDeciding(m), stoppedWord(m)])).toEqual([
      [false, false, '議決不要'],
      [false, false, '参議院議了']
    ]);
    // 印の無い前の matters.json でも、出来事の文の同じことばで読む（「議決不要」は前は読めず、動いている案件にしていた）
    const { stop: _n, ...oldNeedless } = needless;
    expect([isMoving(oldNeedless), stoppedWord(oldNeedless)]).toEqual([false, '議決不要']);
    const closed = at({ id: 'gian:kaku-222-5', stop: undefined, events: [{ date: '2026-10-09', at: 0, text: '提出' }, { date: '2026-12-14', at: 0, text: '衆議院で閉会中審査' }] });
    expect([isMoving(closed), stoppedWord(closed)]).toEqual([true, null]);
    for (const label of ['参議院議了', '議決不要']) {
      const u = update({ id: 'gian:san-222-9', date: '2026-12-14', type: 'tax', sourceId: 'shugiin', importance: 90, title: '法律案', stage: { steps: TAX, index: 3, label } });
      expect([matterFromUpdate(u).stop, deriveMatters([u])[0]?.top], label).toEqual([label, undefined]);
    }
    const closedUp = update({ id: 'gian:kaku-222-5', date: '2026-12-14', type: 'tax', sourceId: 'shugiin', importance: 90, title: '法律案', stage: { steps: TAX, index: 3, label: '参議院で閉会中審査' } });
    expect(['stop' in matterFromUpdate(closedUp), deriveMatters([closedUp])[0]?.top]).toEqual([false, true]);
  });

  it('人が定義した案件（origin が curated）は、出来事の文に「否決」「未了」があっても動いている（出来事の文には、集めた発表の題も入る。収集システムは止まった印を付けない）', () => {
    // 第2次補正予算と同じ形：国会に提出したあと、野党の組み替え動議が否決されたという発表が、いちばん新しい出来事として加わった
    const hosei = matter({
      id: 'm:r8-hosei2',
      cur: 2,
      events: [
        { date: '2026-11-24', at: 0, text: '首相が編成を指示' },
        { date: '2026-12-09', at: 2, text: '第2次補正予算案を国会に提出' },
        { date: '2026-12-16', at: 2, text: '参院予算委、野党の組み替え動議を否決' }
      ]
    });
    expect([hosei.origin, stoppedWord(hosei), isMoving(hosei), isDeciding(hosei)]).toEqual(['curated', null, true, true]);
    // 審議未了の発表も同じ
    const unfinished: Matter = { ...hosei, events: [...hosei.events, { date: '2026-12-17', at: 2, text: '第2次補正予算の組み替えを求める野党の法案、審議未了に' }] };
    expect([stoppedWord(unfinished), isMoving(unfinished), isDeciding(unfinished)]).toEqual([null, true, true]);
    // 同じ出来事の並びでも、国会の議案の案件なら、印の無い前のファイルとして、いちばん新しい出来事の文で読む
    expect(stoppedWord({ ...hosei, origin: 'bill' })).toBe('否決');
  });

  it('matters.json が無いときも、審議状況が止まったことばの議案は、止まった印を付け、top を付けない', () => {
    const u = update({ id: 'gian:shu-222-1', date: '2026-11-06', type: 'tax', sourceId: 'shugiin', importance: 90, title: '消費税の法律案', stage: { steps: TAX, index: 3, label: '本院議了' } });
    const m = matterFromUpdate(u);
    expect([m.stop, isMoving(m), isDeciding(m)]).toEqual(['本院議了', false, false]);
    expect(deriveMatters([u])[0]?.top).toBeUndefined();
    // 動いている議案・議案でない動きには、印を付けない
    expect('stop' in matterFromUpdate(updates[0]!)).toBe(false);
    expect('stop' in matterFromUpdate(update({ id: 'mof:2', stage: { steps: ['検討', '決定'], index: 0, label: '否決' } }))).toBe(false);
  });

  it('議員が提出した法案の案件は、閣議決定のない4段階（データの並びのまま）', () => {
    const MEMBER_LAW = ['国会審議', '成立', '公布', '施行'];
    const m = matter({ id: 'gian:shu-222-6', type: 'law', steps: MEMBER_LAW, cur: 0, origin: 'bill', events: [{ date: '2026-10-09', at: 0, text: '提出' }] });
    expect([hasStages(m), m.steps.length, m.steps.includes('閣議決定'), nextStepName(m), isMoving(m), isDeciding(m)]).toEqual([true, 4, false, '成立', true, true]);
  });
});

describe('案件の索引', () => {
  it('ファイルが無ければ動きから組み立て、一覧に無い動きも小さな案件として引ける（同じものを返す）', () => {
    const idx = buildMatterIndex([], updates, byId);
    expect(idx.fromFile).toBe(false);
    expect(idx.matters.length).toBe(6);
    const a = idx.matterOf('mof:1');
    expect(a?.title).toBe('年金の検討会を開催');
    expect(idx.matterOf('mof:1')).toBe(a);
    expect(idx.matterOf('どこにもない')).toBeNull();
    expect(idx.matterIdOf('mof:1')).toBe('mof:1');
  });

  it('ファイルがあればそれを使い、動きのIDを、それが属する案件のIDに読みかえる', () => {
    const file = [
      matter({ id: 'm:hosei2', title: '令和8年度 第2次補正予算', updateIds: ['curated:hosei2'], top: true }),
      matter({ id: 'gian:kaku-222-21', type: 'law', steps: LAW, cur: 2, origin: 'bill', updateIds: ['gian:kaku-222-21', 'curated:vat'] })
    ];
    const idx = buildMatterIndex(file, updates, byId);
    expect(idx.fromFile).toBe(true);
    expect(idx.matters).toBe(file);
    expect(idx.matterIdOf('curated:hosei2')).toBe('m:hosei2');
    expect(idx.matterIdOf('curated:vat')).toBe('gian:kaku-222-21');
    expect(idx.matterIdOf('gian:kaku-222-21')).toBe('gian:kaku-222-21');
    expect(idx.matterOf('m:hosei2')?.title).toBe('令和8年度 第2次補正予算');
    // ファイルに無い動きは、その動きだけの案件
    expect(idx.matterOf('gian:san-222-4')?.origin).toBe('bill');
  });
});
