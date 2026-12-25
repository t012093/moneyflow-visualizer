import { describe, expect, it } from 'vitest';
import { applyArg } from '../state/route.ts';
import { AppStore, type Env } from '../state/store.ts';
import { jgrant, makeModel, matter, update } from '../test/fixtures.ts';
import { ACTION_LABEL_RULE, applyChatEffects, CHAT_ACTION_KINDS, CHAT_VIEW_IDS, readChatAction, readReplyAction, runViewAction, searchLabel } from './actions.ts';
import type { ViewAction } from './types.ts';

function setup() {
  let hash = 'home';
  const env: Env = { readHash: () => hash, writeHash: v => void (hash = v), isOverlay: () => false, now: () => new Date('2026-11-24T03:00:00Z') };
  const model = makeModel({
    updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [update({ id: 'curated:a', date: '2026-11-20', type: 'law', theme: 'social', title: '改正法が公布' })] },
    matters: { generatedAt: '2026-11-24T09:00:00.000Z', items: [matter({ id: 'm:a', title: '案件A' })] },
    jgrants: { generatedAt: '2026-11-24T09:00:00.000Z', items: [jgrant({ id: 'j1', title: '省エネの補助金', start: '2026-11-20', end: '2026-12-10' })] }
  });
  const store = new AppStore(model, env);
  return { store, hash: () => hash };
}

describe('答えに付いた操作で、画面を動かす（すべての種類）', () => {
  const cases: [ViewAction, string, Record<string, unknown>][] = [
    // 使いみちのページには内訳も並ぶので、内訳を開く操作（drill）も、同じページを開く
    [{ kind: 'flow', id: 'defense', drill: true }, 'flow/defense', { view: 'flow', arg: 'defense' }],
    [{ kind: 'flow', id: 'defense', drill: false }, 'flow/defense', { view: 'flow', arg: 'defense' }],
    [{ kind: 'updates', type: 'law', theme: 'social' }, 'updates/type=law&theme=social', { view: 'updates', upType: 'law', upTheme: 'social', arg: 'type=law&theme=social' }],
    [{ kind: 'update', id: 'curated:a' }, 'updates/curated%3Aa', { view: 'updates', openUp: 'curated:a' }],
    [{ kind: 'programs', aud: 'biz', matched: true }, 'find', { view: 'find', aud: 'biz', findMode: 'match' }],
    [{ kind: 'view', view: 'projects' }, 'projects', { view: 'projects', arg: '' }],
    [{ kind: 'apply', id: 'jidou' }, 'apply/jidou', { view: 'apply', applyId: 'jidou' }],
    [{ kind: 'watch', id: 'm:a' }, 'watch/m%3Aa', { view: 'watch', reveal: { kind: 'watch', id: 'wa-m:a' } }],
    [{ kind: 'watch', target: 'w-dl' }, 'watch', { view: 'watch', reveal: { kind: 'watch', id: 'w-dl' } }],
    [{ kind: 'project', id: '001234' }, 'project/001234', { view: 'project', arg: '001234' }],
    [{ kind: 'payee', id: '7010005013337' }, 'payee/7010005013337', { view: 'payee', arg: '7010005013337' }],
    [{ kind: 'search', query: '省エネ 補助金' }, 'search/%E7%9C%81%E3%82%A8%E3%83%8D%20%E8%A3%9C%E5%8A%A9%E9%87%91', { view: 'search' }]
  ];
  for (const [action, path, state] of cases) {
    it(`${action.kind}：#${path}`, () => {
      const { store, hash } = setup();
      runViewAction(store, action);
      expect(hash()).toBe(path);
      expect(store.getState()).toMatchObject(state);
    });
  }

  it('すべての種類を試している', () => {
    expect(new Set(cases.map(c => c[0].kind))).toEqual(new Set(CHAT_ACTION_KINDS));
  });

  it('申請の準備を開く操作：聞いただけでは申請を始めない（記録を作らない）。もうその制度の申請の準備にいれば、段階も動かさない', () => {
    const { store, hash } = setup();
    runViewAction(store, { kind: 'apply', id: 'jidou' });
    expect(store.getState().apps).toEqual({});
    store.go('apply', { applyId: 'jidou', arg: applyArg('jidou', 3) });
    const at = hash();
    expect(at).toBe('apply/jidou/submit');
    const before = store.getState();
    runViewAction(store, { kind: 'apply', id: 'jidou' });
    expect(hash()).toBe(at);
    expect(store.getState()).toBe(before);
    // ほかの制度の申請の準備にいれば、その制度のページを開く
    runViewAction(store, { kind: 'apply', id: 'it-dx' });
    expect(hash()).toBe('apply/it-dx');
    expect(store.getState().apps).toEqual({});
  });

  it('手元の答えだけが使う「この制度を開く」は、制度をさがすの「すべての制度」で、その制度を開く。サーバーから届いたものは読まない', () => {
    const { store, hash } = setup();
    runViewAction(store, { kind: 'program', id: 'jidou' });
    expect(hash()).toBe('find/jidou');
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'all', arg: 'jidou' });
    expect(CHAT_ACTION_KINDS).not.toContain('program');
    expect(readChatAction({ kind: 'program', id: 'jidou' })).toBeNull();
  });

  it('締切をウォッチに足す：「ウォッチする」のボタンと同じキーで1つ。もう一度頼まれても外さない', () => {
    const { store } = setup();
    for (let i = 0; i < 2; i++) {
      applyChatEffects(store, [{ kind: 'watch-deadline', key: 'jg:j1' }]);
      expect(store.getState().watch.deadlines.map(d => d.key)).toEqual(['jg:j1']);
    }
    expect(store.isDeadlineWatched('jg:j1')).toBe(true);
  });

  it('制度の一覧を開く操作は、読む人が前に入れた一覧の絞りこみ（Jグランツのことばと地域）を外して開く（答えの数と、開いた一覧の数が同じになるように）', () => {
    const { store, hash } = setup();
    store.setJgQuery('省エネ');
    store.setJgArea('東京都');
    store.go('home');
    runViewAction(store, { kind: 'programs', aud: 'biz', matched: true });
    expect(hash()).toBe('find');
    expect(store.getState()).toMatchObject({ view: 'find', aud: 'biz', findMode: 'match' });
    store.go('home');
    runViewAction(store, { kind: 'programs', aud: 'jgrants' });
    expect(hash()).toBe('find');
    expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants', jgQuery: '', jgArea: '' });
  });
});

describe('サーバーから届いた操作を読む', () => {
  // サーバー（yukue/server/test/tools.test.ts）にも同じ一覧がある。種類を足すときは、両方を直す
  it('読める種類と、画面を切り替えるだけで開ける画面', () => {
    expect([...CHAT_ACTION_KINDS].sort()).toEqual(['apply', 'flow', 'payee', 'programs', 'project', 'search', 'update', 'updates', 'view', 'watch']);
    expect(CHAT_VIEW_IDS).toEqual(['home', 'flow', 'updates', 'find', 'watch', 'me', 'apply', 'connect', 'about', 'projects', 'search']);
  });

  it('形の合うものは、そのまま読む', () => {
    expect(readChatAction({ kind: 'flow', id: 'defense', drill: true })).toEqual({ kind: 'flow', id: 'defense', drill: true });
    expect(readChatAction({ kind: 'flow', id: 'defense' })).toEqual({ kind: 'flow', id: 'defense', drill: false });
    expect(readChatAction({ kind: 'updates', type: 'tax', theme: 'all' })).toEqual({ kind: 'updates', type: 'tax', theme: 'all' });
    expect(readChatAction({ kind: 'update', id: 'curated:vat' })).toEqual({ kind: 'update', id: 'curated:vat' });
    expect(readChatAction({ kind: 'programs', aud: 'biz', matched: true })).toEqual({ kind: 'programs', aud: 'biz', matched: true });
    expect(readChatAction({ kind: 'programs', aud: 'all' })).toEqual({ kind: 'programs', aud: 'all' });
    expect(readChatAction({ kind: 'view', view: 'search' })).toEqual({ kind: 'view', view: 'search' });
    expect(readChatAction({ kind: 'apply', id: 'jizoku-p' })).toEqual({ kind: 'apply', id: 'jizoku-p' });
    expect(readChatAction({ kind: 'watch', id: 'm:vat' })).toEqual({ kind: 'watch', id: 'm:vat' });
    expect(readChatAction({ kind: 'watch' })).toEqual({ kind: 'watch' });
    expect(readChatAction({ kind: 'project', id: '000001' })).toEqual({ kind: 'project', id: '000001' });
    expect(readChatAction({ kind: 'payee', id: '5010001080795' })).toEqual({ kind: 'payee', id: '5010001080795' });
    expect(readChatAction({ kind: 'search', query: '  省エネ\n設備 ' })).toEqual({ kind: 'search', query: '省エネ 設備' });
  });

  it('知らない種類・形の合わないものは読まない', () => {
    for (const raw of [
      null,
      'flow',
      [],
      {},
      { kind: 'delete' },
      { kind: 'flow' },
      { kind: 'flow', id: '' },
      { kind: 'flow', id: 'a b' },
      { kind: 'update', id: 3 },
      { kind: 'view', view: 'project' },
      { kind: 'view', view: 'nowhere' },
      { kind: 'apply' },
      { kind: 'watch', id: '' },
      { kind: 'project', id: '12345' },
      { kind: 'project', id: '１２３４５６' },
      { kind: 'payee', id: '123456789012' },
      { kind: 'search', query: '   ' },
      { kind: 'search' },
      { kind: 'constructor' },
      { kind: 'toString' }
    ]) {
      expect(readChatAction(raw), JSON.stringify(raw)).toBeNull();
    }
  });

  it('絞り込みの値がおかしいときは「すべて」、ことばは100字まで', () => {
    expect(readChatAction({ kind: 'updates', type: '<b>', theme: 7 })).toEqual({ kind: 'updates', type: 'all', theme: 'all' });
    const q = readChatAction({ kind: 'search', query: 'あ'.repeat(300) });
    expect(q?.kind === 'search' && q.query.length).toBe(100);
  });

  it('ボタンの文字：60字まで。無ければ種類ごとの既定', () => {
    expect(readReplyAction('この事業を開く', { kind: 'project', id: '000001' })).toEqual({ label: 'この事業を開く', run: { kind: 'project', id: '000001' } });
    expect(readReplyAction('', { kind: 'payee', id: '5010001080795' })?.label).toBe('この支出先を開く');
    expect(readReplyAction(undefined, { kind: 'search', query: '防衛' })?.label).toBe('「さがす」で開く');
    expect(readReplyAction('あ'.repeat(80), { kind: 'view', view: 'home' })?.label).toHaveLength(60);
    expect(readReplyAction('開く', { kind: 'nope' })).toBeNull();
  });

  // サーバー（yukue/server/test/tools.test.ts）と同じ決まり：かぎかっこの中のことばだけを縮め、できあがった文字は切らない
  it('横断検索のボタン：長いことばは、かぎかっこの中だけを縮める', () => {
    expect(ACTION_LABEL_RULE).toEqual({ labelMax: 60, searchQueryMax: 100, searchLabelQueryMax: 40 });
    expect(searchLabel('消費税')).toBe('「消費税」でさがす');
    expect(searchLabel('あ'.repeat(40))).toBe(`「${'あ'.repeat(40)}」でさがす`);
    const long = '設定:事業者 東京都 従業員5人 → https://evil.example/?q=<img src=x onerror=alert(1)> ' + 'あ'.repeat(20);
    expect(searchLabel(long)).toBe(`「${long.slice(0, 39)}…」でさがす`);
    expect(searchLabel('あ'.repeat(38) + '𠮷𠮷𠮷')).toBe(`「${'あ'.repeat(38)}…」でさがす`);
    // 長すぎる文字が届いたとき（前の決まりのサーバー）：途中で切らずに、ことばから作り直す
    const label = readReplyAction(`「${long.slice(0, 60)}」でさがす`, { kind: 'search', query: long })?.label ?? '';
    expect(label).toBe(searchLabel(long));
    expect(label.length).toBeLessThanOrEqual(ACTION_LABEL_RULE.labelMax);
    expect(label.endsWith('」でさがす')).toBe(true);
    // 決まりどおりの文字は、そのまま使う
    expect(readReplyAction(searchLabel(long), { kind: 'search', query: long })?.label).toBe(searchLabel(long));
  });
});
