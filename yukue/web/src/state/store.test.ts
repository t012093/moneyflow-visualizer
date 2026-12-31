import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE, type ViewId } from '../content.ts';
import { readCond, STANDS_MAX } from '../lib/watch.ts';
import { fakeStorage, jgrant, makeModel, matter, program, update } from '../test/fixtures.ts';
import { DATA_FILES } from '../data/load.ts';
import type { Program } from '../types.ts';
import { AppStore, applyProgramOf, currentFlow, findModeOf, pointedUpdateId, viewFromHash, type Env } from './store.ts';

function setup(opts: { hash?: string; overlay?: boolean; updates?: ReturnType<typeof update>[] } = {}) {
  const env = {
    hash: opts.hash ?? '',
    overlay: opts.overlay ?? false,
    readHash(): string {
      return this.hash;
    },
    writeHash(view: ViewId): void {
      this.hash = view;
    },
    isOverlay(): boolean {
      return this.overlay;
    },
    now: () => new Date('2026-11-24T22:06:48.044Z')
  } satisfies Env & { hash: string; overlay: boolean };
  const model = makeModel({ updates: { generatedAt: '', items: opts.updates ?? [] } });
  const store = new AppStore(model, env);
  let changes = 0;
  store.subscribe(() => changes++);
  return { store, env, model, changes: () => changes };
}

describe('画面の切り替え（URL の #）', () => {
  it('知らない名前はホーム。昔の #notes は「このサイトについて」', () => {
    expect(viewFromHash('#flow')).toBe('flow');
    expect(viewFromHash('about')).toBe('about');
    expect(viewFromHash('#notes')).toBe('about');
    expect(viewFromHash('')).toBe('home');
    expect(viewFromHash('#なにか')).toBe('home');
    expect(setup({ hash: 'updates' }).store.getState().view).toBe('updates');
  });

  it('go は画面と # の両方を変える。# が変わったら、その画面にする', () => {
    const { store, env, changes } = setup();
    store.go('find');
    expect(store.getState().view).toBe('find');
    expect(env.hash).toBe('find');
    store.show('#me');
    expect(store.getState().view).toBe('me');
    const before = changes();
    store.show('#me');
    expect(changes()).toBe(before);
  });
});

describe('お金の流れ', () => {
  it('アドレスに項目が無いときは、全体（どの項目もえらんでいない）', () => {
    const { store, model } = setup();
    expect(currentFlow(model, store.getState())).toEqual({ kind: 'whole' });
    store.go('flow');
    expect(currentFlow(model, store.getState())).toEqual({ kind: 'whole' });
  });

  it('ほかの画面から項目を指して開く（使いみち・財源・内訳の項目）。アドレスは、その項目そのもの', () => {
    const { store, model, env } = setup({ hash: 'home' });
    store.selectFlow('defense');
    expect(store.getState()).toMatchObject({ view: 'flow', arg: 'defense' });
    expect(env.hash).toBe('flow/defense');
    expect(currentFlow(model, store.getState())).toMatchObject({ kind: 'use', use: { id: 'defense' } });
    store.selectFlow('bond');
    expect(currentFlow(model, store.getState())).toMatchObject({ kind: 'src', source: { id: 'bond' } });
    // 内訳のページは、親の使いみちも言う
    store.selectFlow('s-care');
    expect(currentFlow(model, store.getState())).toMatchObject({ kind: 'item', use: { id: 'social' }, item: { id: 's-care' } });
    // 知らないIDなら、全体
    store.selectFlow('nothing');
    expect(store.getState()).toMatchObject({ view: 'flow', arg: '' });
    expect(currentFlow(model, store.getState())).toEqual({ kind: 'whole' });
  });

  it('ページの中の所を指して開ける（「防衛の事業を見る」）。次に開くページには、持ちこさない', () => {
    const { store } = setup();
    store.selectFlow('defense', 'fl-pj-defense-h');
    expect(store.getState()).toMatchObject({ arg: 'defense', reveal: { kind: 'watch', id: 'fl-pj-defense-h' } });
    store.selectFlow('social');
    expect(store.getState().reveal).toBeNull();
    store.selectFlow('defense', 'fl-pj-defense-h');
    store.show('#flow/f-equip');
    expect(store.getState().reveal).toBeNull();
    // 知らない項目では、指さない
    store.selectFlow('nothing', 'fl-pj-defense-h');
    expect(store.getState().reveal).toBeNull();
  });

  it('ほかの画面にいるときは、その画面のアドレスをお金の流れの項目と読まない', () => {
    const { store, model } = setup();
    store.selectFlow('defense');
    store.go('updates');
    expect(currentFlow(model, store.getState())).toEqual({ kind: 'whole' });
  });
});

describe('政策の動き', () => {
  const many = [
    ...Array.from({ length: 150 }, (_, i) => update({ id: `u${i}`, date: '2026-11-24', importance: 200 - i, type: i % 2 ? 'law' : 'news' })),
    update({ id: 'noise', date: '2026-11-23', noise: true })
  ];

  /** 履歴に積んだアドレス（pushed）と、積まずに書きかえたアドレス（replaced）を覚える */
  function track(hash = 'updates') {
    const s = setup({ updates: many, hash });
    const pushed: string[] = [];
    const replaced: string[] = [];
    Object.assign(s.env, {
      writeHash(path: string) {
        s.env.hash = path;
        pushed.push(path);
      },
      replaceHash(path: string) {
        s.env.hash = path;
        replaced.push(path);
      }
    });
    return { ...s, pushed, replaced };
  }

  it('1件を開くと、絞り込みを外し、その件を「この動き」に開いて見せる。一覧は最初の60件から（うしろのほうまで描かない）', () => {
    const { store, model } = setup({ updates: many });
    store.setUpType('law');
    store.setUpQuery('なにか');
    expect(store.getState().upLimit).toBe(PAGE_SIZE);
    store.openUpdate('u130');
    expect(store.getState()).toMatchObject({
      view: 'updates',
      arg: 'u130',
      upType: 'all',
      upTheme: 'all',
      upQuery: '',
      upAll: false,
      openUp: 'u130',
      upLimit: PAGE_SIZE
    });
    expect(pointedUpdateId(model, store.getState())).toBe('u130');
    expect(store.getState().reveal).toMatchObject({ kind: 'up', id: 'u130' });
    const n = store.getState().reveal!.n;
    store.openUpdate('u130');
    expect(store.getState().reveal!.n).toBe(n + 1);
  });

  it('ふだん外している発表を開いても、一覧はふだんのまま（その発表は「この動き」の節に出す）', () => {
    const { store, model } = setup({ updates: many });
    store.openUpdate('noise');
    expect(store.getState()).toMatchObject({ upAll: false, openUp: 'noise', upLimit: PAGE_SIZE });
    expect(pointedUpdateId(model, store.getState())).toBe('noise');
  });

  it('絞り込みを変えると、件数は最初の60件に戻る', () => {
    const { store } = setup({ updates: many });
    store.moreUpdates();
    expect(store.getState().upLimit).toBe(PAGE_SIZE * 2);
    store.setUpTheme('social');
    expect(store.getState()).toMatchObject({ upTheme: 'social', upLimit: PAGE_SIZE, openUp: null });
    store.showUpdates('law', 'なにか');
    expect(store.getState()).toMatchObject({ view: 'updates', upType: 'law', upTheme: 'all' });
    store.toggleUp('u1');
    store.toggleUp('u1');
    expect(store.getState().openUp).toBeNull();
  });

  it('押してえらんだ条件（種類・分野・定例の発表・条件を外す）は、アドレスに書いて履歴に積む', () => {
    const { store, env, pushed, replaced } = track();
    store.setUpType('law');
    expect(env.hash).toBe('updates/type=law');
    store.setUpTheme('social');
    expect(env.hash).toBe('updates/type=law&theme=social');
    store.setUpAll(true);
    expect(env.hash).toBe('updates/type=law&theme=social&all=1');
    store.setUpType('all');
    expect(env.hash).toBe('updates/theme=social&all=1');
    store.clearUpConds();
    expect(env.hash).toBe('updates/all=1');
    store.setUpAll(false);
    expect(env.hash).toBe('updates/list');
    expect(pushed).toEqual(['updates/type=law', 'updates/type=law&theme=social', 'updates/type=law&theme=social&all=1', 'updates/theme=social&all=1', 'updates/all=1', 'updates/list']);
    expect(replaced).toEqual([]);
    // ホームのテーマ・AIの答えの「政策の動きを表示」も、条件の形のアドレス。条件が無ければ、変わることのページ
    store.go('home');
    store.showUpdates('law', 'social');
    expect(env.hash).toBe('updates/type=law&theme=social');
    store.showUpdates('all', 'all');
    expect(env.hash).toBe('updates');
    expect(store.getState()).toMatchObject({ upType: 'all', upTheme: 'all', openUp: null });
  });

  it('打ったことばと、一覧の行の開け閉めは、履歴を積まずに書きかえる。ことばの「×」は、えらんで外すので積む', () => {
    const { store, env, pushed, replaced } = track();
    const q = 'q=' + encodeURIComponent('子育て');
    store.setUpQuery('子育て');
    expect(env.hash).toBe('updates/' + q);
    store.toggleUp('u3');
    expect(env.hash).toBe(`updates/${q}&open=u3`);
    store.toggleUp('u3');
    expect(env.hash).toBe('updates/' + q);
    // 空白だけのことばは書かない
    store.setUpQuery('  ');
    expect(env.hash).toBe('updates/list');
    store.setUpQuery('子育て');
    store.clearUpQuery();
    expect(env.hash).toBe('updates/list');
    expect(replaced).toEqual(['updates/' + q, `updates/${q}&open=u3`, 'updates/' + q, 'updates/list', 'updates/' + q]);
    expect(pushed).toEqual(['updates/list']);
    expect(store.getState()).toMatchObject({ upQuery: '', openUp: null });
  });

  it('アドレスの条件で来ると、同じ条件と開いている動きになる（読み直し・共有・「戻る」「進む」）', () => {
    const { store, model } = setup({ updates: many, hash: 'updates/type=law&theme=social&q=%E5%AD%90&all=1&open=u5' });
    expect(store.getState()).toMatchObject({ view: 'updates', upType: 'law', upTheme: 'social', upQuery: '子', upAll: true, openUp: 'u5', upLimit: PAGE_SIZE });
    expect(pointedUpdateId(model, store.getState())).toBeNull();
    store.show('#updates');
    expect(store.getState()).toMatchObject({ upType: 'all', upTheme: 'all', upQuery: '', upAll: false, openUp: null, upLimit: PAGE_SIZE });
    // 開いている動きが一覧のうしろのほうなら、そこまで出して、そこまで動かす（法律だけの一覧で、u131 は66件目）
    store.show('#updates/type=law&open=u131');
    expect(store.getState()).toMatchObject({ upType: 'law', openUp: 'u131', upLimit: PAGE_SIZE * 2 });
    expect(store.getState().reveal).toMatchObject({ kind: 'up', id: 'u131' });
    // 知らない種類・分野は外す。知らない動きは開かない（画面が「いまの一覧にありません」の1行）
    store.show('#updates/type=zzz&theme=yyy&open=nothing');
    expect(store.getState()).toMatchObject({ upType: 'all', upTheme: 'all', openUp: 'nothing' });
  });

  it('画面だけのアドレス（#updates）で開くと、前の絞り込みを残さない（AIの答えの「政策の動き」の画面を開く操作も）', () => {
    const { store, env } = track();
    store.setUpType('law');
    store.setUpQuery('子育て');
    store.toggleUp('u1');
    store.go('home');
    store.go('updates');
    expect(env.hash).toBe('updates');
    expect(store.getState()).toMatchObject({ upType: 'all', upTheme: 'all', upQuery: '', upAll: false, openUp: null, upLimit: PAGE_SIZE });
  });

  it('1件を指す形から、一覧の行を開いたり条件を変えたりすると、条件の形になる（「この動き」の節は消える）', () => {
    const { store, env, model, pushed, replaced } = track('updates/u130');
    expect(pointedUpdateId(model, store.getState())).toBe('u130');
    // 節の行の開け閉めは、アドレスを変えない
    store.toggleHere('u130');
    expect(store.getState().openUp).toBeNull();
    store.toggleHere('u130');
    expect(store.getState().openUp).toBe('u130');
    expect(env.hash).toBe('updates/u130');
    // 一覧の行を押すと、その行を開く（節で開いていた動きでも、一覧のほうで開く）
    store.toggleUp('u2');
    expect(env.hash).toBe('updates/open=u2');
    expect(store.getState().openUp).toBe('u2');
    expect(pointedUpdateId(model, store.getState())).toBeNull();
    expect(replaced).toEqual(['updates/open=u2']);
    store.show('#updates/u130');
    store.setUpType('law');
    expect(env.hash).toBe('updates/type=law');
    expect(pushed).toEqual(['updates/type=law']);
    expect(pointedUpdateId(model, store.getState())).toBeNull();
    // 打ったことば・「定例の発表も出す」でも、節で開いていた動きは持ち越さない（アドレスに open= が付かない）
    store.show('#updates/u130');
    store.setUpQuery('子');
    expect(env.hash).toBe('updates/q=%E5%AD%90');
    expect(store.getState().openUp).toBeNull();
    store.show('#updates/u130');
    store.setUpAll(true);
    expect(env.hash).toBe('updates/all=1');
    expect(store.getState().openUp).toBeNull();
    // 条件の形では、開いている行は、条件を足しても開いたまま（一覧に残れば）
    store.toggleUp('u2');
    store.setUpAll(false);
    expect(env.hash).toBe('updates/open=u2');
  });
});

describe('制度をさがす・申請の準備', () => {
  it('設定がまだなら「すべての制度」。Jグランツは設定がなくても出せる', () => {
    const { store } = setup();
    expect(findModeOf(store.getState())).toBe('all');
    store.setFindMode('jgrants');
    expect(store.getState().view).toBe('find');
    expect(findModeOf(store.getState())).toBe('jgrants');
    store.usePreset('person');
    expect(store.getState().findMode).toBe('match');
    expect(findModeOf(store.getState())).toBe('match');
    store.showPrograms('biz');
    expect(store.getState()).toMatchObject({ aud: 'biz', findMode: 'all' });
    store.showPrograms('だれか', true);
    expect(store.getState()).toMatchObject({ aud: 'all', findMode: 'match' });
  });

  it('受付中の補助金（Jグランツ）：読む人が入れたことばと地域は、画面の切りかえでは残る。チャットの答えのボタン（showJGrantList）で開くと外れる', () => {
    const { store, env } = setup();
    store.setFindMode('jgrants');
    store.setJgQuery('省エネ');
    store.setJgArea('東京都');
    store.setJgSize(true);
    store.moreJGrants();
    store.go('home');
    store.setFindMode('jgrants');
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants', jgQuery: '省エネ', jgArea: '東京都', jgSize: true });
    store.go('home');
    store.showJGrantList();
    expect(env.hash).toBe('find');
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants', jgQuery: '', jgArea: '', jgSize: false, jgLimit: PAGE_SIZE });
  });

  it('申請の準備：記録を作り、段階と入力を残す', () => {
    const { store, model } = setup();
    // 制度をえらぶ前は、どの制度でもない（最初の制度を代わりに出さない）。一覧にない制度・申請の準備ができない制度も同じ
    expect(applyProgramOf(model, store.getState())).toBeNull();
    expect(applyProgramOf(model, { applyId: 'nope' })).toBeNull();
    expect(applyProgramOf(model, { applyId: 'juten' })).toBeNull();
    store.startApply('jidou');
    expect(store.getState()).toMatchObject({ view: 'apply', applyId: 'jidou' });
    expect(applyProgramOf(model, store.getState())?.id).toBe('jidou');
    expect(store.getState().apps.jidou).toEqual({ step: 0, checks: {}, q1: '', q2: '', draft: {}, done: '' });
    store.setStep('jidou', 1);
    store.setCheck('jidou', 'id', true);
    store.setStep('jidou', 9);
    expect(store.getState().apps.jidou).toMatchObject({ step: 3, checks: { id: true } });
    // 提出した日は、日本時間の日付（UTC では 11月24日 22時）。日付のまま残し、画面で日付の決まりの形に書く（lib/apply.ts の doneText）
    store.setDone('jidou', true);
    expect(store.getState().apps.jidou?.done).toBe('2026-11-25');
    store.setDone('jidou', false);
    expect(store.getState().apps.jidou?.done).toBe('');
    // 下書きの質問がない制度では、下書きは作らない
    expect(store.makeDraft('jidou')).toBe('none');
  });

  it('提出した日：受付が終わった回では、いつ出したかを作らない。締切の日のうちは、時刻を過ぎていても、その日', () => {
    const at = (over: Partial<Program>): string | undefined => {
      const { env } = setup();
      const store = new AppStore(makeModel({ programs: [program({ id: 'x', status: 'open', ...over })] }), env);
      store.startApply('x');
      store.setDone('x', true);
      return store.getState().apps.x?.done;
    };
    expect(at({ deadline: '2026-12-25' })).toBe('2026-11-25');
    expect(at({ deadline: '2026-11-25', timeUp: true })).toBe('2026-11-25');
    expect(at({ deadline: '2026-11-24' })).toBe('日は記録していません');
    expect(at({ status: 'closed' })).toBe('日は記録していません');
  });

  it('申請の準備を開いただけ（条件を確かめる）・段階を見ただけでは、記録を作らない。はじめの印か答えで作る', () => {
    const { store, env } = setup();
    store.openApply('jidou');
    expect(store.getState()).toMatchObject({ view: 'apply', applyId: 'jidou', apps: {}, unsaved: [] });
    expect(env.hash).toBe('apply/jidou');
    // 段階を見るのは、しなかったことにしない（true）。記録が無いので、何も書かない
    expect(store.setStep('jidou', 1)).toBe(true);
    expect(store.getState().apps).toEqual({});
    store.setCheck('jidou', 'id', true);
    store.setStep('jidou', 1);
    expect(store.getState().apps.jidou).toMatchObject({ step: 1, checks: { id: true } });
    store.openApply('it-dx');
    store.setAnswer('it-dx', 'q1', '答');
    expect(store.getState().apps['it-dx']?.q1).toBe('答');
    // 段階を先へ進めてから書きはじめたら、その段階を覚える
    store.takeOut('app', 'it-dx');
    store.go('apply', { applyId: 'it-dx', arg: 'it-dx/draft' });
    store.setAnswer('it-dx', 'q1', '答');
    expect(store.getState().apps['it-dx']).toMatchObject({ step: 2, q1: '答' });
    // もう記録のある制度は、そのまま
    store.openApply('jidou');
    expect(store.getState().apps.jidou).toMatchObject({ step: 1, checks: { id: true } });
  });

  it('申請の準備をやめる・もどす：答えも印も下書きも、やめる前のまま。やめたあとで新しく始めていたら、新しいほうを残す', () => {
    const { store } = setup();
    store.startApply('it-dx');
    store.setAnswer('it-dx', 'q1', '答え');
    store.setCheck('it-dx', 'n1', true);
    const before = store.getState().apps['it-dx'];
    const r = store.takeOut('app', 'it-dx')!;
    expect(store.getState().apps).toEqual({});
    expect(store.putBack(r)).toBe(true);
    expect(store.getState().apps['it-dx']).toEqual(before);
    const again = store.takeOut('app', 'it-dx')!;
    expect(store.takeOut('app', 'it-dx')).toBeNull();
    store.startApply('it-dx');
    expect(store.putBack(again)).toBe(false);
    expect(store.getState().apps['it-dx']?.q1).toBe('');
  });

  it('設定を消すと、申請の記録も消える', () => {
    const { store } = setup();
    store.usePreset('biz');
    store.startApply('jidou');
    store.wipe();
    expect(store.getState().pf.kind).toBe('');
    expect(store.getState().apps).toEqual({});
  });

  it('項目は、値が変わったときだけ保存する', () => {
    const { store, changes } = setup();
    expect(store.setProfileField('pref', '東京都')).toBe(true);
    const before = changes();
    expect(store.setProfileField('pref', '東京都')).toBe(false);
    expect(changes()).toBe(before);
    store.toggleKind('person');
    store.toggleKid('pre');
    store.toggleKid('none');
    expect(store.getState().pf).toMatchObject({ kind: 'person', pref: '東京都', kids: ['none'] });
    store.toggleKind('person');
    expect(store.getState().pf.kind).toBe('');
  });
});

describe('AIに聞く の開閉', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('最初は、どの幅でも閉じておく。前に開いたままにしていれば、広い画面では開いて始める（狭い画面では本文にかぶさるので、閉じて始める）', () => {
    expect(setup({ overlay: false }).store.getState().dock).toBe(false);
    expect(setup({ overlay: true }).store.getState().dock).toBe(false);
    vi.stubGlobal('localStorage', fakeStorage());
    setup({ overlay: false }).store.setDock(true);
    expect(setup({ overlay: false }).store.getState().dock).toBe(true);
    expect(setup({ overlay: true }).store.getState().dock).toBe(false);
    setup({ overlay: false }).store.setDock(false);
    expect(setup({ overlay: false }).store.getState().dock).toBe(false);
  });

  it('ボタンで開いたときだけ、入力欄にフォーカスを移す', () => {
    const { store } = setup({ overlay: true });
    store.setDock(true);
    expect(store.getState()).toMatchObject({ dock: true, focusAsk: 0 });
    store.setDock(false);
    store.setDock(true, true);
    expect(store.getState()).toMatchObject({ dock: true, focusAsk: 1 });
  });

  it('中のボタンやリンクで画面を開いたとき：本文にかぶさっていれば、閉じて、開いた所へフォーカスを移すよう知らせる（ほかの閉じ方では、知らせない）。となりに並んでいれば、開いたまま', () => {
    const { store } = setup({ overlay: true });
    store.setDock(true, true);
    store.setDock(false);
    expect(store.getState().dockLeft).toBe(0);
    store.setDock(true, true);
    store.leaveDock();
    expect(store.getState()).toMatchObject({ dock: false, dockLeft: 1 });
    vi.stubGlobal('localStorage', fakeStorage());
    const wide = setup({ overlay: false }).store;
    wide.setDock(true);
    wide.leaveDock();
    expect(wide.getState()).toMatchObject({ dock: true, dockLeft: 0 });
  });
});

describe('ウォッチ', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const LAW = ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'];
  const updates = [
    update({ id: 'gian:a', date: '2026-11-20', type: 'law', sourceId: 'shugiin', importance: 75, title: '議案A', stage: { steps: LAW, index: 2, label: '衆議院で審議中' } }),
    update({ id: 'mof:1', date: '2026-11-21', type: 'news', title: '発表', deadline: '2026-12-10' }),
    update({ id: 'curated:hosei2', date: '2026-11-24', type: 'budget', title: '補正予算の編成を指示', sourceId: 'curated', enriched: 'curated' })
  ];
  let clock = new Date('2026-12-02T03:00:00.000Z');
  function make(over: Parameters<typeof makeModel>[0] = {}) {
    const env: Env = { readHash: () => '', writeHash: () => undefined, isOverlay: () => false, now: () => clock };
    const model = makeModel({
      updates: { generatedAt: '', items: updates },
      jgrants: { generatedAt: '', items: [jgrant({ id: 'j1', title: '省エネ補助金', start: '2026-11-20', end: '2026-12-10' }), jgrant({ id: 'j2', title: '受付の終わった補助金', end: '2026-11-30' })] },
      ...over
    });
    return { store: new AppStore(model, env), model };
  }

  /** 見せたものの控え（shown）を除いた中身（控えは「前回からの動き」のテストで見る） */
  const bare = (list: readonly object[]): object[] => list.map(x => ({ ...x, shown: undefined }));

  it('はじめての人は、何もウォッチしていない。前回見た日時は、はじめて開いた日時', () => {
    clock = new Date('2026-12-02T03:00:00.000Z');
    const { store } = make();
    expect(store.getState().watch).toEqual({ matters: [], conds: [], deadlines: [], follow: [], seen: '2026-12-02T03:00:00.000Z' });
    expect(store.watchSummary().changes).toEqual([]);
    // 何もしなければ、保存もしない
    expect(ls.data.has('yukue.watch')).toBe(false);
  });

  it('案件を足す・やめる。動きのIDでも、その動きだけの案件として足せる。段階の控え（番号と段階の名前）も残す', () => {
    const { store } = make();
    expect(store.toggleMatter('gian:a')).toBe(true);
    expect(store.watchMatter('gian:a')).toBe(false);
    expect(store.watchMatter('mof:1')).toBe(true);
    expect(store.watchMatter('どこにもない')).toBe(false);
    // 段階の無い発表（mof:1）には、段階の名前は無い
    expect(bare(store.getState().watch.matters)).toEqual([
      { id: 'gian:a', cur: 2, step: '国会審議', title: '議案A' },
      { id: 'mof:1', cur: 0, title: '発表' }
    ]);
    expect(store.isWatching('gian:a')).toBe(true);
    expect(store.toggleMatter('gian:a')).toBe(false);
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['mof:1']);
    expect(bare(JSON.parse(ls.data.get('yukue.watch')!).matters)).toEqual([{ id: 'mof:1', cur: 0, title: '発表' }]);
  });

  it('待ち受けを足す。同じ条件がすでにあれば、足さずにそれを返す。消せる', () => {
    const { store } = make();
    const a = store.addCondition(readCond('生成AIの補助金'))!;
    expect(store.addCondition(readCond('生成ＡＩの補助金'))).toBe(a);
    const c = store.addCondition(readCond('省エネの補助金'))!;
    expect(store.getState().watch.conds.map(x => x.q)).toEqual(['省エネの補助金', '生成AIの補助金']);
    store.removeCondition(c.id);
    expect(store.getState().watch.conds.map(x => x.q)).toEqual(['生成AIの補助金']);
  });

  it('待ち受け：同じことばで、条件のちがうもの（都道府県を変えたあと）は、その場所で入れかえる', () => {
    const { store } = make();
    const at = (pref: string) => readCond('省エネの補助金', { kind: '', pref });
    store.addCondition(at('東京都'));
    store.addCondition(readCond('住宅の補助金'));
    expect(store.addCondition(at('大阪府'))?.area).toEqual(['大阪府（マイページから）']);
    expect(store.getState().watch.conds.map(c => [c.q, c.area[0]])).toEqual([['住宅の補助金', '全国'], ['省エネの補助金', '大阪府（マイページから）']]);
    expect(make().store.getState().watch).toEqual(store.getState().watch);
  });

  it('待ち受け：足せる数まで来たら、足さずにウォッチの「待ち受け」へ動く。足したものは、開き直してもどれも残る', () => {
    const { store } = make();
    for (let i = 0; i < STANDS_MAX; i++) expect(store.addCondition(readCond(`語${i}の補助金`)), String(i)).not.toBeNull();
    store.go('home');
    expect(store.addCondition(readCond('省エネの補助金'))).toBeNull();
    expect(store.getState()).toMatchObject({ view: 'watch', reveal: { kind: 'watch', id: 'w-sh' } });
    expect(store.getState().watch.conds).toHaveLength(STANDS_MAX);
    // すでにあるもの・同じことばのものは、いつでも
    expect(store.addCondition(readCond('語0の補助金'))?.q).toBe('語0の補助金');
    expect(store.addCondition(readCond('語0の補助金', { kind: '', pref: '東京都' }))?.area).toEqual(['東京都（マイページから）']);
    // 外して、ほかを足したあとで「もどす」。1つ多くなっても、次に開いたときに消えない
    const gone = store.takeOut('cond', store.getState().watch.conds[3]!.id)!;
    expect(store.addCondition(readCond('省エネの補助金'))).not.toBeNull();
    expect(store.putBack(gone)).toBe(true);
    expect(make().store.getState().watch.conds).toHaveLength(STANDS_MAX + 1);
  });

  it('足しただけでは、変化は増えない。開いたままのタブで「確認ずみにする」を押しても、見せていないものは次に開いたときに知らせる', () => {
    clock = new Date('2026-11-25T00:00:00.000Z');
    // 前回は 11月25日。そのあとの出来事・受付開始・近い締切があるものを、12月2日に足す
    make().store.toggleFollow('social');
    clock = new Date('2026-12-02T03:00:00.000Z');
    const grant = jgrant({ id: 'n1', title: '省エネ機器の補助', start: '2026-11-28', end: '2026-12-10' });
    const bill = (n: number) => matter({ id: 'm:x', title: '議案', cur: 0, events: [{ date: '2026-11-28', at: 0, text: '付託' }, { date: '2026-12-01', at: 0, text: '可決' }].slice(0, n) });
    const data = (n: number, more: Parameters<typeof jgrant>[0][] = []) => ({ matters: { generatedAt: '', items: [bill(n)] }, jgrants: { generatedAt: '', items: [grant, ...more.map(jgrant)] } });
    const tab = make(data(1)).store;
    expect(tab.getState().watch.seen).toBe('2026-11-25T00:00:00.000Z');
    tab.watchMatter('m:x');
    tab.addCondition(readCond('省エネの補助金'));
    tab.toggleDeadline('jg:n1');
    expect(tab.watchSummary().changes).toEqual([]);
    // 次の日の昼、開いたままのタブで押す。そのあいだに集まった、12月1日の議決と、11月30日に受付の始まった補助金は、このタブには見えていない
    clock = new Date('2026-12-03T03:00:00.000Z');
    tab.checkDay();
    tab.markSeen();
    const next = make(data(2, [{ id: 'n2', title: '省エネ改修の補助', start: '2026-11-30', end: '2027-02-28' }])).store;
    expect(next.watchSummary().changes.map(c => [c.date, c.text])).toEqual([['2026-12-01', '可決'], ['2026-11-30', '「省エネ改修の補助」の受付が始まりました']]);
    next.markSeen();
    expect(next.watchSummary().changes).toEqual([]);
  });

  it('案件のファイルが届く前に案件を足した：届いたあとで、前からの出来事を、新しいとは言わない', () => {
    clock = new Date('2026-12-17T00:00:00.000Z');
    // 動きだけから組み立てる代わりの案件には、出来事が1つしか無い
    const bill = matter({ id: 'gian:a', title: '法案', steps: ['提出', '審議', '成立'], cur: 1, events: [{ date: '2026-11-24', at: 1, text: '衆議院で可決' }, { date: '2026-12-02', at: 1, text: '参議院の委員会に付託' }, { date: '2026-12-15', at: 1, text: '閣議で公布を決定' }] });
    const real = { matters: { generatedAt: '', items: [bill] } };
    for (const over of [{ waiting: [DATA_FILES.matters] }, { missing: [{ path: DATA_FILES.matters, kind: 'failed' as const, reason: '' }] }]) {
      ls.data.clear();
      const early = make({ matters: { generatedAt: '', items: [] }, ...over }).store;
      expect(early.watchMatter('gian:a')).toBe(true);
      expect(early.getState().watch.matters[0]?.shown).toEqual({ at: clock.toISOString() });
      expect(make(real).store.watchSummary().changes).toEqual([]);
    }
    // そろっていれば、見せた出来事を控える
    ls.data.clear();
    const { store } = make(real);
    store.watchMatter('gian:a');
    expect(store.getState().watch.matters[0]?.shown?.keys).toHaveLength(3);
  });

  it('時計が進んでいた端末で付いた、先の日時の控えは、いまのこととして読み、保存も直す', () => {
    clock = new Date('2027-01-08T00:00:00.000Z');
    const at = '2028-12-17T00:00:00.000Z';
    ls.data.set('yukue.watch', JSON.stringify({ matters: [{ id: 'gian:a', cur: 1, title: '法案', shown: { at, keys: [] } }], conds: [], deadlines: [], follow: [], seen: at }));
    const now = clock.toISOString();
    expect(make().store.getState().watch.seen).toBe(now);
    const saved = JSON.parse(ls.data.get('yukue.watch')!);
    expect([saved.seen, saved.matters[0].shown.at]).toEqual([now, now]);
    // 次に開いたとき、数えはじめは動かない
    clock = new Date('2027-01-20T00:00:00.000Z');
    expect(make().store.getState().watch.seen).toBe(now);
  });

  it('補助金のファイルが届く前に足した・確かめた：届いても、前からあった補助金を新しいとは言わない', () => {
    clock = new Date('2026-12-02T03:00:00.000Z');
    const early = make({ jgrants: { generatedAt: '', items: [] }, waiting: [DATA_FILES.jgrants] }).store;
    const c = early.addCondition(readCond('省エネの補助金'))!;
    expect(c.shown).toEqual({ at: clock.toISOString() });
    const { store } = make();
    expect(store.watchSummary()).toMatchObject({ changes: [], conds: [{ hits: [{ c: { key: 'jg:j1' } }] }] });
    store.markSeen();
    expect(store.getState().watch.conds[0]?.shown?.keys).toEqual(['jg:j1']);
    // 読めなかったときに押しても、前の控えは残る
    const broken = make({ jgrants: { generatedAt: '', items: [] }, missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: '' }] }).store;
    broken.markSeen();
    expect(broken.getState().watch.conds[0]?.shown?.keys).toEqual(['jg:j1']);
    expect(make().store.watchSummary().changes).toEqual([]);
  });

  it('締切：締切のあるものだけ足せる。名前と日付の控えを持つ', () => {
    const { store } = make();
    expect(store.toggleDeadline('jg:j1')).toBe(true);
    expect(store.toggleDeadline('up:mof:1')).toBe(true);
    expect(store.toggleDeadline('up:gian:a')).toBe(false);
    expect(store.toggleDeadline('jg:nothing')).toBe(false);
    const shown = { at: clock.toISOString() };
    expect(store.getState().watch.deadlines).toEqual([
      { key: 'jg:j1', title: '省エネ補助金', date: '2026-12-10', shown },
      { key: 'up:mof:1', title: '発表', date: '2026-12-10', shown }
    ]);
    expect(store.isDeadlineWatched('jg:j1')).toBe(true);
    expect(store.toggleDeadline('jg:j1')).toBe(false);
    expect(store.getState().watch.deadlines.map(d => d.key)).toEqual(['up:mof:1']);
  });

  it('締切：同じ補助金は、Jグランツ・制度・動きのどの入口から押しても1つ。どこでも「ウォッチ中」になる', () => {
    const JG = 'https://www.jgrants-portal.go.jp/subsidy/j1';
    const { store } = make({
      updates: { generatedAt: '', items: [...updates, update({ id: 'curated:j1', type: 'grant', title: '省エネ補助金、受付中', deadline: '2026-12-10', links: [{ name: 'Jグランツ', url: JG }] })] },
      programs: [program({ id: 'p1', name: '省エネ補助金', deadline: '2026-12-10', link: { name: 'Jグランツ', url: JG } })]
    });
    expect(store.toggleDeadline('up:curated:j1')).toBe(true);
    expect(bare(store.getState().watch.deadlines)).toEqual([{ key: 'jg:j1', title: '省エネ補助金', date: '2026-12-10' }]);
    for (const k of ['jg:j1', 'prog:p1', 'up:curated:j1']) expect(store.isDeadlineWatched(k), k).toBe(true);
    // 別の入口から押すと、やめる
    expect(store.toggleDeadline('prog:p1')).toBe(false);
    expect(store.getState().watch.deadlines).toEqual([]);
    // 前に、ちがう入口から二度置いていたもの：画面では1行なので、外すと両方なくなり、もどすと両方もどる
    const twice = [{ key: 'prog:p1', title: '省エネ補助金', date: '2026-12-10' }, { key: 'up:mof:1', title: '発表', date: '2026-12-20' }, { key: 'jg:j1', title: '省エネ補助金', date: '2026-12-10' }];
    store.restore({ pf: store.getState().pf, apps: {}, watch: { ...store.getState().watch, deadlines: twice } });
    const r = store.takeOut('deadline', 'jg:j1')!;
    expect(store.getState().watch.deadlines.map(d => d.key)).toEqual(['up:mof:1']);
    expect(store.isIn(r)).toBe(false);
    expect(store.putBack(r)).toBe(true);
    expect(store.getState().watch.deadlines).toEqual(twice);
  });

  it('控えの題がAIの題なら、足したとき・「確認しました」のときに印（ai）も書く。データから消えても、締切の札と案件の札がその印を使う', () => {
    const AI = update({ id: 'pc:ai', date: '2026-12-01', type: 'system', title: 'AIの題：省令の改正案、意見を募集', enriched: 'ai', deadline: '2026-12-19', stage: { steps: ['検討', '意見募集', '決定'], index: 1, label: '意見募集' } });
    const { store } = make({ updates: { generatedAt: '', items: [...updates, AI] } });
    expect(store.watchMatter('pc:ai')).toBe(true);
    expect(store.toggleDeadline('up:pc:ai')).toBe(true);
    expect(store.watchMatter('mof:1')).toBe(true);
    const saved = JSON.parse(ls.data.get('yukue.watch')!) as { matters: object[]; deadlines: object[] };
    expect(bare(saved.matters)).toEqual([
      { id: 'pc:ai', cur: 1, step: '意見募集', title: AI.title, ai: true },
      { id: 'mof:1', cur: 0, title: '発表' }
    ]);
    expect(bare(saved.deadlines)).toEqual([{ key: 'up:pc:ai', title: AI.title, date: '2026-12-19', ai: true }]);
    // 印の無い前の控えも、データにあるうちに「確認しました」を押せば、印が付く（段階の名前も）
    ls.data.set('yukue.watch', JSON.stringify({ matters: [{ id: 'pc:ai', cur: 0, title: AI.title }], conds: [], deadlines: [], follow: [], seen: clock.toISOString() }));
    const again = make({ updates: { generatedAt: '', items: [...updates, AI] } }).store;
    again.markSeen();
    expect(bare(again.getState().watch.matters)).toEqual([{ id: 'pc:ai', cur: 1, step: '意見募集', title: AI.title, ai: true }]);
    // 動きが一覧から消えたあと：締切の札は控えの題と印で
    const gone = make().store;
    expect(bare(gone.getState().watch.matters)).toEqual([{ id: 'pc:ai', cur: 1, step: '意見募集', title: AI.title, ai: true }]);
    ls.data.set('yukue.watch', JSON.stringify({ ...JSON.parse(ls.data.get('yukue.watch')!), deadlines: saved.deadlines }));
    const tiles = make().store.watchSummary().deadlines;
    expect(tiles.map(t => [t.title, t.c, t.ai])).toEqual([[AI.title, null, true]]);
  });

  it('外す・もどす：控え（前回見たときの段階）も場所も、外す前とまったく同じにもどる。同じものがまた足されていたら、それを残す', () => {
    clock = new Date('2026-12-02T03:00:00.000Z');
    const { store } = make();
    store.watchMatter('gian:a');
    store.watchMatter('mof:1');
    store.addCondition(readCond('GX'));
    store.addCondition(readCond('住宅の補助金'));
    store.toggleDeadline('jg:j1');
    store.toggleDeadline('up:mof:1');
    // 前に見たときは、まだ閣議決定だった（いまの段階で足し直すと、「動きました」が消えてしまう）
    const watch = store.getState().watch;
    store.restore({ pf: store.getState().pf, apps: {}, watch: { ...watch, matters: watch.matters.map(m => (m.id === 'gian:a' ? { ...m, cur: 1, step: '閣議決定' } : m)) } });
    const before = store.getState().watch;
    const saved = ls.data.get('yukue.watch');
    const moved = store.watchSummary().changes.length;
    for (const [kind, id] of [['matter', 'gian:a'], ['cond', before.conds[1]!.id], ['deadline', 'jg:j1']] as const) {
      const r = store.takeOut(kind, id)!;
      expect(store.isIn(r)).toBe(false);
      expect(store.getState().watch).not.toEqual(before);
      expect(store.putBack(r)).toBe(true);
      expect(store.isIn(r)).toBe(true);
      expect(store.getState().watch).toEqual(before);
      expect(ls.data.get('yukue.watch')).toBe(saved);
      // すでにあるものは、もう一度もどせない（2つにならない）
      expect(store.putBack(r)).toBe(false);
    }
    expect(store.watchSummary().changes.length).toBe(moved);
    // 外したあとで、また足した：いまの控えを残す
    const old = store.takeOut('matter', 'gian:a')!;
    store.watchMatter('gian:a');
    expect(store.putBack(old)).toBe(false);
    expect(store.getState().watch.matters.find(m => m.id === 'gian:a')?.step).toBe('国会審議');
    // 無いものは外せない（保存もしない）
    const raw = ls.data.get('yukue.watch');
    expect([store.takeOut('matter', 'どこにもない'), store.takeOut('cond', 'x'), store.takeOut('deadline', 'jg:j2')]).toEqual([null, null, null]);
    expect(ls.data.get('yukue.watch')).toBe(raw);
  });

  it('外す：ほかのタブが変えていたら、画面をそれにするだけで外さない。もどす：いまの中身に足す', () => {
    const { store } = make();
    store.watchMatter('gian:a');
    store.watchMatter('mof:1');
    const other = JSON.parse(ls.data.get('yukue.watch')!) as { matters: { id: string }[] };
    ls.data.set('yukue.watch', JSON.stringify({ ...other, matters: other.matters.filter(m => m.id !== 'mof:1') }));
    expect(store.takeOut('matter', 'gian:a')).toBeNull();
    expect(store.getState().stale).toBeGreaterThan(0);
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['gian:a']);
    const r = store.takeOut('matter', 'gian:a')!;
    // ほかのタブで、分野を足した
    ls.data.set('yukue.watch', JSON.stringify({ ...store.getState().watch, follow: ['edu'] }));
    expect(store.putBack(r)).toBe(true);
    expect(store.getState().watch).toMatchObject({ follow: ['edu'], matters: [{ id: 'gian:a' }] });
  });

  it('案件の一覧ができる前に動きのIDでウォッチしたものは、読み込むときに、その動きを含む案件にそろえる', () => {
    ls.data.set('yukue.watch', JSON.stringify({ matters: [{ id: 'curated:hosei2', cur: 0, title: '補正予算の編成を指示' }], conds: [], deadlines: [], follow: [], seen: clock.toISOString() }));
    const hosei = matter({ id: 'm:hosei2', title: '令和8年度 第2次補正予算', updateIds: ['curated:hosei2'] });
    const { store, model } = make({ matters: { generatedAt: '', items: [hosei] } });
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
    expect(store.isWatching(model.matterIdOf('curated:hosei2'))).toBe(true);
    // 動きのIDで引いても、その案件
    expect(model.matterOf('curated:hosei2')?.id).toBe('m:hosei2');
    expect(store.watchSummary().matters.map(v => v.m?.id)).toEqual(['m:hosei2']);
  });

  it('読み込み直しても残る。保存された値がこわれていれば、空から始める', () => {
    const first = make();
    first.store.watchMatter('gian:a');
    first.store.addCondition(readCond('省エネの補助金'));
    first.store.toggleDeadline('jg:j1');
    first.store.toggleFollow('social');
    first.store.toggleFollow('industry');
    first.store.toggleFollow('social');
    const again = make().store.getState().watch;
    expect(again).toEqual(first.store.getState().watch);
    expect(again.follow).toEqual(['industry']);
    ls.data.set('yukue.watch', '{こわれた');
    expect(make().store.getState().watch.matters).toEqual([]);
    ls.data.set('yukue.watch', JSON.stringify({ matters: 'x', conds: [{ q: 3 }], deadlines: null, follow: 'social', seen: 1 }));
    expect(make().store.getState().watch).toEqual({ matters: [], conds: [], deadlines: [], follow: [], seen: clock.toISOString() });
  });

  it('変化：前回より後の出来事と、近づいた締切。「確認しました」で0件にし、段階の控えもそろえる', () => {
    clock = new Date('2026-11-10T00:00:00.000Z');
    const events = [{ date: '2026-11-24', at: 0, text: '編成を指示' }, { date: '2026-11-28', at: 1, text: '政府案を決定' }];
    const data = (n: number) => ({ matters: { generatedAt: '', items: [matter({ id: 'm:hosei2', title: '第2次補正予算', cur: Math.max(0, n - 1), updateIds: ['curated:hosei2'], events: events.slice(0, n) })] } });
    const first = make(data(0)).store;
    first.watchMatter('m:hosei2');
    first.toggleDeadline('jg:j1');
    // 3週間あとに、新しいデータで開く
    clock = new Date('2026-12-02T03:00:00.000Z');
    const { store } = make(data(2));
    const sum = store.watchSummary();
    // もう起きたことを新しい順に（政府案の決定 11/28、編成の指示 11/24）、そのあとに、近づいた締切（12/10）
    expect(sum.changes.map(c => [c.key, c.date])).toEqual([
      ['ev:m:hosei2:1', '2026-11-28'],
      ['ev:m:hosei2:0', '2026-11-24'],
      ['dl:jg:j1', '2026-12-10']
    ]);
    expect(store.watchSummary()).toBe(sum);
    store.markSeen();
    expect(store.watchSummary().changes).toEqual([]);
    expect(store.getState().watch).toMatchObject({ seen: '2026-12-02T03:00:00.000Z', matters: [{ id: 'm:hosei2', cur: 1, step: '政府案を決定' }] });
  });

  it('前の段階の並びで保存した、議員の法案の番号だけの控えも、段階が進んだことを言う。「確認しました」で、いまの番号と段階の名前を書き、読み込み直しても残る', () => {
    clock = new Date('2026-12-02T03:00:00.000Z');
    // 衆法の段階の並びは、前は法律の並び（国会審議は番号2）で、いまは提出から始まる並び（国会審議は0、成立は1）。
    // 控えは国会審議のころに足したもの。議決の日の無いまま、一覧の審議状況が「成立」になった（新しい出来事は無い）
    ls.data.set('yukue.watch', JSON.stringify({ matters: [{ id: 'gian:shu-222-6', cur: 2, title: '議員の法律案' }], conds: [], deadlines: [], follow: [], seen: '2026-11-25T00:00:00.000Z' }));
    const bill = matter({ id: 'gian:shu-222-6', title: '議員の法律案', type: 'law', origin: 'bill', steps: ['国会審議', '成立', '公布', '施行'], cur: 1, events: [{ date: '2026-11-06', at: 0, text: '提出' }], updatedAt: '2026-11-06' });
    const data = { matters: { generatedAt: '', items: [bill] } };
    const { store } = make(data);
    expect(store.watchSummary().changes.map(c => [c.key, c.text])).toEqual([['stage:gian:shu-222-6', '段階が「成立」に進みました']]);
    store.markSeen();
    expect(bare(store.getState().watch.matters)).toEqual([{ id: 'gian:shu-222-6', cur: 1, step: '成立', title: '議員の法律案' }]);
    expect(store.watchSummary().changes).toEqual([]);
    expect(make(data).store.getState().watch.matters).toEqual(store.getState().watch.matters);
  });

  it('動きのIDから、それが属する案件を引いて足す', () => {
    const { store, model } = make({ matters: { generatedAt: '', items: [matter({ id: 'm:hosei2', title: '第2次補正予算', updateIds: ['curated:hosei2'] })] } });
    expect(model.matterIdOf('curated:hosei2')).toBe('m:hosei2');
    store.toggleMatter(model.matterIdOf('curated:hosei2'));
    expect(store.getState().watch.matters.map(m => m.id)).toEqual(['m:hosei2']);
  });

  it('すべて消す', () => {
    const { store } = make();
    store.watchMatter('gian:a');
    store.toggleFollow('social');
    store.clearWatch();
    expect(store.getState().watch).toMatchObject({ matters: [], conds: [], deadlines: [], follow: [] });
    expect(ls.data.has('yukue.watch')).toBe(false);
  });

  it('ウォッチの画面を開き、指した相手まで動かす。Jグランツの1件は、受付中の一覧で見せる', () => {
    const { store } = make();
    store.showWatch('wm-gian:a');
    expect(store.getState()).toMatchObject({ view: 'watch', reveal: { kind: 'watch', id: 'wm-gian:a' } });
    store.showJGrant('j1');
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants', jgQuery: '', reveal: { kind: 'jg', id: 'j1' } });
  });
});

describe('起動のあとに届いたファイル（replaceModel）', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => vi.unstubAllGlobals());

  const env = (hash: string): Env => ({ readHash: () => hash, writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00.000Z') });
  const waiting = { waiting: [DATA_FILES.matters] };
  const landed = { matters: { generatedAt: '', items: [matter({ id: 'm:hosei2', title: '第2次補正予算' })] } };

  it('アドレスの案件（#watch/案件）がまだ届いていなければ、届いたときに見せる。読む人が何もしていなければ', () => {
    const store = new AppStore(makeModel(waiting), env('watch/m:hosei2'));
    expect(store.getState()).toMatchObject({ view: 'watch', arg: 'm:hosei2', reveal: null });
    const next = makeModel(landed);
    store.replaceModel(next, { reveal: true });
    expect(store.model).toBe(next);
    // アドレスで来たときの1件のまま（読み直して位置を戻した画面を、届いたあとで動かさない）
    expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:hosei2', arrived: true });
  });

  it('読む人が先に操作していたら（打った文字・押したもの）、届いても動かさず、打った文字もそのまま', () => {
    const store = new AppStore(makeModel(waiting), env('watch/m:hosei2'));
    store.setJgQuery('省エネ');
    store.replaceModel(makeModel(landed), { reveal: true });
    expect(store.getState()).toMatchObject({ view: 'watch', jgQuery: '省エネ', reveal: null });
    // reveal が false（画面ができてから、キー・ポインター・スクロールがあった）ときも動かさない
    const quiet = new AppStore(makeModel(waiting), env('watch/m:hosei2'));
    quiet.replaceModel(makeModel(landed), { reveal: false });
    expect(quiet.getState().reveal).toBeNull();
  });

  it('ほかの画面へ移っていたら、もどっても前のアドレスの相手には動かさない', () => {
    const store = new AppStore(makeModel(waiting), env('watch/m:hosei2'));
    store.go('home');
    store.replaceModel(makeModel(landed), { reveal: true });
    expect(store.getState()).toMatchObject({ view: 'home', reveal: null });
  });

  it('届いたあとも、変化のまとめは作り直す（前の model のまとめを使い回さない）', () => {
    // 前に追っていた案件（案件のファイルにだけあるもの）。ファイルが届くまでは、中身が分からない
    ls.setItem('yukue.watch', JSON.stringify({ matters: [{ id: 'm:hosei2', cur: 0, title: '第2次補正予算' }], conds: [], deadlines: [], follow: [], seen: '2026-12-01T00:00:00.000Z' }));
    const store = new AppStore(makeModel(waiting), env(''));
    const before = store.watchSummary();
    expect(before.matters.map(v => [v.w.id, !!v.m])).toEqual([['m:hosei2', false]]);
    store.replaceModel(makeModel(landed));
    const after = store.watchSummary();
    expect(after).not.toBe(before);
    expect(after.matters.map(v => v.m?.title)).toEqual(['第2次補正予算']);
  });

  it('「もう一度読み込む」は、App.tsx がわたした読み直しに、そのファイルの名前でたのむ', () => {
    const retryFile = vi.fn();
    const store = new AppStore(makeModel(), env(''), { retryFile });
    store.retryFile('jgrants');
    expect(retryFile).toHaveBeenCalledWith('jgrants');
    // わたされていなければ、何もしない
    expect(() => new AppStore(makeModel(), env('')).retryFile('run')).not.toThrow();
  });
});

describe('開いたままのタブで日付が変わる（checkDay）', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => vi.unstubAllGlobals());

  /** 日本時間の 12月4日 23:59:30 から始まる時計と、日付の見張り（onDayCheck）の受け口 */
  function tab(hash = '') {
    const t = { now: new Date('2026-12-04T14:59:30.000Z'), check: null as (() => void) | null, stopped: 0 };
    const env: Env = {
      readHash: () => hash,
      writeHash: () => undefined,
      isOverlay: () => false,
      now: () => t.now,
      onDayCheck: fn => {
        t.check = fn;
        return () => t.stopped++;
      }
    };
    const model = makeModel({
      updates: { generatedAt: '', items: [update({ id: 'pc:1', type: 'system', deadline: '2026-12-04' })] },
      jgrants: { generatedAt: '', items: [jgrant({ id: 'j1', end: '2026-12-05' })] },
      waiting: [DATA_FILES.matters]
    });
    const store = new AppStore(model, env);
    let changes = 0;
    store.subscribe(() => changes++);
    return { store, t, changes: () => changes };
  }

  it('きょうは、開いたときの日本時間の日付。時計が進んでも、そろえるまでは同じ（1つの画面に2つの「きょう」を出さない）', () => {
    const { store, t, changes } = tab();
    expect(store.getState().today).toBe('2026-12-04');
    const sum = store.watchSummary();
    t.now = new Date('2026-12-04T15:00:01.000Z');
    expect(store.getState().today).toBe('2026-12-04');
    expect(store.watchSummary()).toBe(sum);
    expect(changes()).toBe(0);
  });

  it('日付が変わっていれば、1回の知らせで入れかえる。変わっていなければ、何もしない（描き直さない）', () => {
    const { store, t, changes } = tab();
    store.checkDay();
    expect(changes()).toBe(0);
    t.now = new Date('2026-12-04T15:00:00.000Z');
    store.checkDay();
    expect(store.getState().today).toBe('2026-12-05');
    expect(changes()).toBe(1);
    store.checkDay();
    expect(changes()).toBe(1);
  });

  it('入れかえても、開いている項目・打った文字・絞り込みはそのまま。ウォッチのまとめは、新しい日付で作り直す', () => {
    const { store, t } = tab();
    store.openUpdate('pc:1');
    store.setUpQuery('意見');
    // ことばを打つと、1件を指す形（「この動き」の節）から条件の形になり、節で開いていた動きは持ち越さない。一覧のほうで開き直す
    store.toggleUp('pc:1');
    store.setJgQuery('省エネ');
    store.toggleDeadline('jg:j1');
    const before = store.watchSummary();
    expect(before.deadlines.map(d => d.left)).toEqual([1]);
    const was = store.getState();
    t.now = new Date('2026-12-04T15:00:00.050Z');
    store.checkDay();
    const now = store.getState();
    expect(now).toMatchObject({ today: '2026-12-05', view: was.view, openUp: 'pc:1', upQuery: '意見', jgQuery: '省エネ', upLimit: was.upLimit, watch: was.watch });
    const after = store.watchSummary();
    expect(after).not.toBe(before);
    expect(after.deadlines.map(d => d.left)).toEqual([0]);
  });

  it('届くのを待っているアドレスの相手（#watch/案件）は、日付が変わっても残す（読む人の操作ではないので）', () => {
    const { store, t } = tab();
    const s = new AppStore(makeModel({ waiting: [DATA_FILES.matters] }), {
      readHash: () => 'watch/m:hosei2',
      writeHash: () => undefined,
      isOverlay: () => false,
      now: () => t.now
    });
    t.now = new Date('2026-12-05T01:00:00.000Z');
    s.checkDay();
    s.replaceModel(makeModel({ matters: { generatedAt: '', items: [matter({ id: 'm:hosei2', title: '第2次補正予算' })] } }), { reveal: true });
    expect(s.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:hosei2' });
    expect(store.getState().today).toBe('2026-12-04');
  });

  it('ブラウザーの見張り（onDayCheck）に checkDay をわたし、dispose でやめる', () => {
    const { store, t } = tab();
    t.now = new Date('2026-12-05T08:00:00.000Z');
    t.check?.();
    expect(store.getState().today).toBe('2026-12-05');
    store.dispose();
    expect(t.stopped).toBe(1);
  });
});
