import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { matter, update } from '../test/fixtures.ts';
import type { Matter, UpdateItem } from '../types.ts';
import { buildMatterIndex, CABINET_PROMULGATION, deriveMatters, hasStages, isDeciding, isMoving, matterFromUpdate, matterQa, NEXT_DUE, NEXT_DUE_SHORT, NEXT_PAST, NEXT_UNDATED, NEXT_UNDATED_SHORT, nextPassed, nextSentence, nextStepName, nextWord, plainTitle, PROMULGATION_UNDATED, PROMULGATION_UNDATED_SHORT } from './matters.ts';
import { matterStop } from './updates.ts';

/** 審議が止まった案件の、その状態のことば。動いている案件は null */
const stoppedWord = (m: Pick<Matter, 'stop' | 'events' | 'origin'>): string | null => matterStop(m)?.label ?? null;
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
    expect(idx.matters).toBe(file);
    expect(idx.matterIdOf('curated:hosei2')).toBe('m:hosei2');
    expect(idx.matterIdOf('curated:vat')).toBe('gian:kaku-222-21');
    expect(idx.matterIdOf('gian:kaku-222-21')).toBe('gian:kaku-222-21');
    expect(idx.matterOf('m:hosei2')?.title).toBe('令和8年度 第2次補正予算');
    // ファイルに無い動きは、その動きだけの案件
    expect(idx.matterOf('gian:san-222-4')?.origin).toBe('bill');
  });
});

describe('次の節目・次の段階の言い方（nextWord）：ウォッチの案件・かんたん応答・「これからのこと」の行で同じ', () => {
  const TODAY = '2026-12-17';
  // 成立して、公布を待つ法律（gian:kaku-222-11 と同じ形）
  const enacted = matter({
    id: 'gian:kaku-222-11',
    type: 'law',
    steps: LAW,
    cur: 3,
    origin: 'bill',
    events: [
      { date: '2026-10-13', at: 2, text: '提出' },
      { date: '2026-12-02', at: 3, text: '参議院で可決し、成立' }
    ]
  });

  it('公布を待つ法律で、閣議で公布を決めた記録が無ければ、公布の日の記録が無いことだけを言う（「示されていない」「日程」とは言わない）', () => {
    expect(PROMULGATION_UNDATED).toBe('公布の日の記録は、まだありません');
    expect(PROMULGATION_UNDATED_SHORT).toBe('日付は未記録');
    expect(nextWord(enacted, TODAY)).toEqual({ kind: 'step', what: '公布', note: `${PROMULGATION_UNDATED}。`, short: PROMULGATION_UNDATED_SHORT });
  });

  it('閣議で公布を決めた記録があれば、その日（いちばん新しいもの）を言う。公布の日とは言わない。開いた中は2つの文（どちらも「。」で終わる）、行とかっこの中は1つの句', () => {
    const decided = matter({ ...enacted, events: [...enacted.events, { date: '2026-12-04', at: 3, text: CABINET_PROMULGATION }] });
    expect(CABINET_PROMULGATION).toBe('閣議で公布を決定');
    expect(nextWord(decided, TODAY)).toEqual({
      kind: 'step',
      what: '公布',
      note: `${PROMULGATION_UNDATED}。12月4日（金）の閣議で、公布が決定されました。`,
      short: '日付は未記録・12月4日（金）に閣議で公布を決定'
    });
    const twice = matter({ ...decided, events: [...decided.events, { date: '2026-12-11', at: 3, text: CABINET_PROMULGATION }] });
    expect(nextWord(twice, TODAY)).toMatchObject({ note: expect.stringMatching(/。12月11日（金）の閣議で、公布が決定されました。$/) });
    // 年がちがえば年も書く（日付の書き方は lib/dates.ts の dayText。docs/dates.md の「文と一覧の日」）
    expect(nextWord(decided, '2027-01-05')).toMatchObject({ note: expect.stringMatching(/。2026年12月4日（金）の閣議で/) });
    expect(nextWord(decided, '2027-01-05')).toMatchObject({ short: '日付は未記録・2026年12月4日（金）に閣議で公布を決定' });
  });

  it('行とかっこの中の短い言い方（short）は、文にしない：「。」もかっこも無い。開いた中の文（note）は、どの文も「。」で終わる', () => {
    const decided = matter({ ...enacted, events: [...enacted.events, { date: '2026-12-04', at: 3, text: CABINET_PROMULGATION }] });
    const moving = matter({ ...enacted, cur: 2, events: enacted.events.slice(0, 1) });
    for (const m of [enacted, decided, moving]) {
      const w = nextWord(m, TODAY);
      if (w?.kind !== 'step') throw new Error('次の段階の言い方がありません');
      // 曜日の「（金）」は、日付の決まりの形（docs/dates.md）。それを除いて、文の「。」も、かっこ書きも無い
      expect(w.short.replace(/（[月火水木金土日]）/g, '')).not.toMatch(/[。（）()]/);
      expect(w.note).toMatch(/。$/);
      expect(w.note.split('。').filter(Boolean).every(x => !/^[、・]/.test(x))).toBe(true);
    }
  });

  it('公布ではない次の段階は、時期の記録が無いことだけを言う', () => {
    expect(NEXT_UNDATED).toBe('時期の記録は、まだありません');
    expect(NEXT_UNDATED_SHORT).toBe('時期は未記録');
    const moving = matter({ ...enacted, cur: 2, events: enacted.events.slice(0, 1) });
    expect(nextWord(moving, TODAY)).toEqual({ kind: 'step', what: '成立', note: `${NEXT_UNDATED}。`, short: NEXT_UNDATED_SHORT });
  });

  it('次の節目（Matter.next）があれば、その名前と時期の目安と添える一文（執行中の予算の、決算）', () => {
    const running = matter({
      id: 'm:r8-hosei1',
      cur: 4,
      events: [{ date: '2026-06-05', at: 3, text: '政府案どおり成立' }, { date: '2026-06-05', at: 4, text: '成立し、執行の段階に入りました' }],
      next: { at: 5, when: '年度の終了後', what: '決算', note: '決算は、会計検査院の検査を経て、翌年度の常会（通常国会）に出すのが常例です（財政法）。' }
    });
    expect(nextWord(running, TODAY)).toEqual({ kind: 'next', what: '決算', when: '年度の終了後', note: '決算は、会計検査院の検査を経て、翌年度の常会（通常国会）に出すのが常例です（財政法）。' });
    expect(nextWord(matter({ ...running, next: { at: 5, when: '未定', what: '決算' } }), TODAY)).toEqual({ kind: 'next', what: '決算', when: '未定', note: null });
  });

  it('目安の時期（until）を過ぎた次の節目は、過ぎたことと、その後の記録が無いことを言う（起きたとも、まだとも言わない）', () => {
    const next = { at: 1, when: '例年は12月下旬（令和8年度予算は令和7年12月26日）', until: '2026-12-31', what: '政府案の閣議決定' };
    const budget = matter({ id: 'm:r9', type: 'budget', steps: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'], cur: 0, next });
    expect(nextWord(budget, '2026-12-31')).toEqual({ kind: 'next', what: next.what, when: next.when, note: null });
    expect(nextWord(budget, '2027-01-01')).toEqual({ kind: 'next', what: next.what, when: next.when, note: `${NEXT_PAST}。`, past: true });
    expect(nextWord({ ...budget, next: { ...next, note: '日程は未定です。' } }, '2027-01-01')).toMatchObject({ note: `日程は未定です。${NEXT_PAST}。` });
    expect(nextSentence(budget, '2026-12-31')).toBe(`次の節目は「政府案の閣議決定」です。${next.when}。`);
    expect(nextSentence(budget, '2027-01-01')).toBe(`次の節目は「政府案の閣議決定」です。${next.when}。${NEXT_PAST}。`);
    // 終わりの日の無い節目（「日程は未公表」）は、いつまでも、次の節目のまま
    expect(nextPassed({ next: { at: 1, when: '日程は未公表', what: '政府案の閣議決定' } }, '2030-01-01')).toBe(false);
    // サーバーの答えにも同じ文を添える
    expect(readFileSync(fileURLToPath(new URL('../../../server/src/tools.ts', import.meta.url)), 'utf8')).toContain(`export const NEXT_PAST = '${NEXT_PAST}';`);
  });

  it('止まった案件・最後の段階まで進んだ案件・段階の無い案件は null（言い方は呼ぶ側）', () => {
    expect(nextWord(matter({ ...enacted, stop: '参議院議了' }), TODAY)).toBeNull();
    expect(nextWord(matter({ ...enacted, cur: LAW.length - 1 }), TODAY)).toBeNull();
    expect(nextWord(matter({ id: 'x', steps: [], cur: 0 }), TODAY)).toBeNull();
  });
});

describe('ウォッチの行の1文（この先のこと）', () => {
  const TODAY = '2026-12-02';
  const at = (index: number, label: string): Matter => matterFromUpdate(update({ id: 'gian:x', date: '2026-11-20', type: 'law', sourceId: 'shugiin', title: 'X法案', stage: { steps: LAW, index, label } }));
  it('次の節目が分かれば名前と時期、分からなければ次の段階と、時期の記録が無いこと', () => {
    expect(nextSentence({ ...at(2, '参議院で審議中'), next: { what: '成立', when: '例年12月下旬' } } as Matter, TODAY)).toBe('次の節目は「成立」です。例年12月下旬。');
    expect(nextSentence(at(2, '参議院で審議中'), TODAY)).toBe(`次の段階は「成立」です。${NEXT_UNDATED}。`);
  });
  it('最後まで進んだもの、審議が止まったもの、段階の無い発表', () => {
    expect(nextSentence(at(5, '施行'), TODAY)).toBe('最後の段階まで進んでいます。');
    expect(nextSentence(at(2, '撤回'), TODAY)).toBe('この先の段階の記録はありません。');
    const plain = matterFromUpdate(update({ id: 'mhlw:2', date: '2026-11-24', type: 'system', sourceId: 'mhlw', title: '通知' }));
    expect(nextSentence(plain, TODAY)).toContain('11月24日');
    expect(nextSentence(plain, TODAY)).not.toContain('次の');
  });
});

describe('人が書いた動きから引くもの：3つの答え・次の段階の時期・分かりやすい題', () => {
  const TODAY = '2026-12-24';
  const qa = (when: string) => ({ what: '税率が1%になります。', who: '買うすべての人です。', when });
  const FUTURE = '税率の引き下げは、2027年4月1日から2029年3月31日までの2年間です。';
  const law = matterFromUpdate(update({ id: 'gian:vat', date: '2026-12-14', type: 'tax', sourceId: 'shugiin', title: '負担の軽減のための法律', stage: { steps: ['国会審議', '成立', '施行'], index: 1, label: '成立' } }));
  const hand = (id: string, date: string, when: string, more: Partial<UpdateItem> = {}) => update({ id, date, enriched: 'curated', sourceId: 'curated', title: `${date}の題`, qa: qa(when), ...more });
  const withHand = (...us: UpdateItem[]) => ({ m: { ...law, updateIds: ['gian:vat', ...us.map(u => u.id)] } as Matter, by: new Map(us.map(u => [u.id, u])) });

  it('案件が3つの答えを持たなければ、人が書いた、いちばん新しい動きのもの。持っていれば自分のもの', () => {
    const { m, by } = withHand(hand('curated:a', '2026-11-20', '11月20日に公布されました。'), hand('curated:b', '2026-12-14', FUTURE));
    expect(matterQa(m, by)).toMatchObject({ qa: qa(FUTURE), from: { id: 'curated:b' } });
    expect(matterQa({ ...m, qa: qa('自分の文です。') }, by)).toEqual({ qa: qa('自分の文です。'), from: null });
    // 法案の経過より前の状態のままで、印の外れた写し（enriched が rules）と、AIが書いた動きは引かない
    for (const enriched of ['rules', 'ai'] as const) {
      const off = withHand(hand('curated:b', '2026-12-14', FUTURE, { enriched }));
      expect(matterQa(off.m, off.by)).toBeNull();
      expect(plainTitle(off.m, off.by)).toBeNull();
      expect(nextSentence(off.m, TODAY, off.by)).toBe(`次の段階は「施行」です。${NEXT_UNDATED}。`);
    }
  });

  it('時期の記録の無い次の段階は、先の日か月を言う「いつから」の文のまま。過ぎた日・年の無い日だけの文なら、記録が無いと言う', () => {
    const say = (when: string, today = TODAY) => {
      const { m, by } = withHand(hand('curated:b', '2026-12-14', when));
      return nextSentence(m, today, by);
    };
    expect(say(FUTURE)).toBe(`次の段階は「施行」です。${FUTURE}`);
    expect(say('2027年1月末に公布の予定です。')).toBe('次の段階は「施行」です。2027年1月末に公布の予定です。');
    for (const past of ['11月13日に成立、11月20日に公布されました。', '2026年12月14日に成立しました。', '2026年12月からです。', '12月からです。', '来年からです。']) expect(say(past), past).toBe(`次の段階は「施行」です。${NEXT_UNDATED}。`);
    // 書いた日には先だった日が来たら、その日のことは「これから」とも、記録が無いとも言わない。期間は、始まりの日で決める
    expect(say(FUTURE, '2027-03-31')).toBe(`次の段階は「施行」です。${FUTURE}`);
    for (const day of ['2027-04-01', '2029-03-31', '2029-04-01']) expect(say(FUTURE, day), day).toBe(`次の段階は「施行」です。${NEXT_DUE}。`);
    expect(say('2026年12月24日からです。')).toBe(`次の段階は「施行」です。${NEXT_DUE}。`);
    // 日が2つある文（公布と施行）は、あとの日が来るまで、そのまま
    const TWO = '2027年1月末に公布、2027年4月1日に施行の予定です。';
    expect([say(TWO, '2027-03-31'), say(TWO, '2027-04-01')]).toEqual([`次の段階は「施行」です。${TWO}`, `次の段階は「施行」です。${NEXT_DUE}。`]);
    // 行とかっこの中の、短い言い方（文の終わりの「。」だけを取る）
    const { m, by } = withHand(hand('curated:b', '2026-12-14', FUTURE));
    expect(nextWord(m, TODAY, by)).toEqual({ kind: 'step', dated: true, what: '施行', note: FUTURE, short: FUTURE.slice(0, -1) });
    expect(nextWord(m, '2027-04-01', by)).toEqual({ kind: 'step', what: '施行', note: `${NEXT_DUE}。`, short: NEXT_DUE_SHORT });
    // 文が2つ以上あれば、短い言い方は、はじめの1つ
    const LONG = '可決されると、公布の日に始まります。結論は、2027年9月30日までに出します。';
    const two = withHand(hand('curated:b', '2026-12-14', LONG));
    expect(nextWord(two.m, TODAY, two.by)).toMatchObject({ note: LONG, short: '可決されると、公布の日に始まります' });
    // 次の節目があれば、それを先に。公布を待つ法律は、いままでどおり、公布の日の記録のこと
    expect(nextWord({ ...m, next: { at: 2, when: '未定', what: '施行' } }, TODAY, by)).toMatchObject({ kind: 'next', when: '未定' });
    expect(nextWord({ ...m, steps: ['国会審議', '成立', '公布', '施行'] }, TODAY, by)).toMatchObject({ what: '公布', note: `${PROMULGATION_UNDATED}。` });
  });

  it('公布された法律は、次の段階（施行）ではなく、書いてある「いつから」を言う。始まったこと（施行）は、記録に入らないので', () => {
    const { m: law, by } = withHand(hand('curated:b', '2026-12-18', FUTURE));
    const m = { ...law, steps: ['国会審議', '成立', '公布', '施行'], cur: 2 } as Matter;
    expect(nextSentence(m, TODAY, by)).toBe(`いつから：${FUTURE}`);
    expect(nextWord(m, TODAY, by)).toEqual({ kind: 'start', when: FUTURE, short: FUTURE.slice(0, -1), ahead: true });
    // もう始まった日の文も、そのまま。先のことではないと分かるように、印で言う
    expect(nextWord(m, '2029-04-01', by)).toMatchObject({ kind: 'start', when: FUTURE, ahead: false });
    // 税の法案の段階には「公布」が無い。公布の記録があれば、同じに扱う
    const tax = { ...law, steps: ['国会審議', '成立', '施行'], cur: 1 } as Matter;
    expect(nextWord(tax, TODAY, by)).toMatchObject({ kind: 'step', what: '施行' });
    expect(nextWord({ ...tax, events: [...tax.events, { date: '2026-12-18', at: 1, text: '公布（法律第102号）' }] }, TODAY, by)).toMatchObject({ kind: 'start', when: FUTURE });
    // 人が書いた動きが無ければ、いままでどおり。次の節目があれば、それを先に
    expect(nextWord(m, TODAY)).toMatchObject({ kind: 'step', what: '施行', note: `${NEXT_UNDATED}。` });
    expect(nextWord({ ...m, next: { at: 3, when: '未定', what: '施行' } }, TODAY, by)).toMatchObject({ kind: 'next' });
  });

  it('分かりやすい題は、国会の議案の案件だけ。同じ題なら出さない', () => {
    const { m, by } = withHand(hand('curated:b', '2026-12-14', FUTURE, { title: '税率を1%に下げる法律が成立' }));
    expect(plainTitle(m, by)).toBe('税率を1%に下げる法律が成立');
    expect(plainTitle({ ...m, title: '税率を1%に下げる法律が成立' }, by)).toBeNull();
    expect(plainTitle({ ...m, origin: 'curated' }, by)).toBeNull();
    expect(plainTitle(law, by)).toBeNull();
  });
});
