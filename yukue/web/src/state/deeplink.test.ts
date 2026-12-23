import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE } from '../content.ts';
import { fakeStorage, jgrant, makeModel, matter, update } from '../test/fixtures.ts';
import type { AppData } from '../data/load.ts';
import { AppStore, type Env } from './store.ts';

/** 1件を指すアドレス（#flow/…、#updates/…、#find/…、#watch/…、#apply/…）で開いたときと、画面の中から開いたとき */

const updates = Array.from({ length: PAGE_SIZE + 5 }, (_, i) => update({ id: `u${i}`, date: '2026-11-24', importance: 90 - i }));
const noisy = update({ id: 'u-noise', noise: true });

const DATA: Partial<AppData> = {
  updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [...updates, noisy] },
  jgrants: { generatedAt: '2026-11-24T09:00:00.000Z', items: [jgrant({ id: 'a0W1' }), jgrant({ id: 'a0W2' })] },
  matters: { generatedAt: '2026-11-24T09:00:00.000Z', items: [matter({ id: 'm:hosei' }), matter({ id: 'm:budget' })] }
};

function setup(hash = '') {
  const env: Env & { hash: string; writes: string[] } = {
    hash,
    writes: [],
    readHash() {
      return this.hash;
    },
    writeHash(path: string) {
      this.hash = path;
      this.writes.push(path);
    },
    isOverlay: () => false,
    now: () => new Date('2026-12-02T03:00:00Z')
  };
  const store = new AppStore(makeModel(DATA), env);
  return { store, env };
}

describe('1件を指すアドレス', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('お金の流れ（#flow/項目）', () => {
    it('使いみちを指して開くと、それがえらばれている', () => {
      const { store } = setup('flow/defense');
      expect(store.getState()).toMatchObject({ view: 'flow', arg: 'defense', sel: 'defense', path: [], mode: 'flow' });
    });

    it('内訳の項目を指して開くと、親の使いみちの内訳が開く', () => {
      const { store } = setup('flow/s-medical');
      expect(store.getState()).toMatchObject({ sel: 's-medical', path: ['social'] });
    });

    it('財源を指して開ける', () => {
      const { store } = setup('home');
      store.show('#flow/bond');
      expect(store.getState()).toMatchObject({ view: 'flow', sel: 'bond', path: [] });
    });

    it('知らない項目なら、いつもの状態のまま（アドレスはそのまま）', () => {
      const { store } = setup('flow/nothing');
      const first = makeModel(DATA).firstUseId;
      expect(store.getState()).toMatchObject({ view: 'flow', arg: 'nothing', sel: first, path: [] });
    });

    it('画面の中から開くと、アドレスが #flow/項目 になる', () => {
      const { store, env } = setup('home');
      store.selectFlow('s-medical');
      expect(env.hash).toBe('flow/s-medical');
      expect(store.getState()).toMatchObject({ view: 'flow', arg: 's-medical', sel: 's-medical', path: ['social'] });
      // 内訳まで開く指定は、図の上で開いたときと同じ：いちばん大きい内訳をえらび、アドレスはその内訳。開き直しても同じ図
      store.selectFlow('defense', { drill: true });
      expect(env.hash).toBe('flow/f-equip');
      expect(store.getState()).toMatchObject({ sel: 'f-equip', path: ['defense'] });
      const again = setup('flow/f-equip').store.getState();
      expect(again).toMatchObject({ view: 'flow', sel: 'f-equip', path: ['defense'] });
      // 知らない項目は、画面だけを開く
      store.selectFlow('nothing');
      expect(env.hash).toBe('flow');
    });
  });

  describe('政策の動き（#updates/動き）', () => {
    it('1件を指して開くと、その動きが開いていて、そこまで動かす', () => {
      const { store } = setup('updates/u3');
      expect(store.getState()).toMatchObject({ view: 'updates', openUp: 'u3', upType: 'all', upTheme: 'all', upQuery: '', upLimit: PAGE_SIZE });
      expect(store.getState().reveal).toMatchObject({ kind: 'up', id: 'u3' });
    });

    it('一覧のうしろのほうの1件でも、一覧は最初の60件から（その1件は、一覧の上の「この動き」の節に出す）', () => {
      const { store } = setup('home');
      store.show('#updates/u' + (PAGE_SIZE + 2));
      expect(store.getState()).toMatchObject({ openUp: 'u' + (PAGE_SIZE + 2), upLimit: PAGE_SIZE });
    });

    it('一覧の中で開いた形（#updates/open=動き）なら、一覧のうしろのほうでも、そこまで表示をふやす', () => {
      const { store } = setup('home');
      store.show('#updates/open=u' + (PAGE_SIZE + 2));
      expect(store.getState()).toMatchObject({ openUp: 'u' + (PAGE_SIZE + 2), upLimit: PAGE_SIZE * 2 });
      expect(store.getState().reveal).toMatchObject({ kind: 'up', id: 'u' + (PAGE_SIZE + 2) });
    });

    it('ふだんは出さないお知らせを指しても、一覧はふだんのまま（そのお知らせは「この動き」の節に出す）', () => {
      const { store } = setup('updates/u-noise');
      expect(store.getState()).toMatchObject({ openUp: 'u-noise', upAll: false });
    });

    it('絞り込んだあとで別の1件のアドレスに来たら、絞り込みを外す', () => {
      const { store } = setup('updates');
      store.setUpQuery('ない言葉');
      store.setUpType('law');
      store.show('#updates/u1');
      expect(store.getState()).toMatchObject({ upQuery: '', upType: 'all', openUp: 'u1' });
    });

    it('知らない動きなら、一覧をそのまま出す', () => {
      const { store } = setup('updates/none');
      expect(store.getState()).toMatchObject({ view: 'updates', openUp: null, reveal: null });
    });

    it('画面の中から開くと、アドレスが #updates/動き になる。同じ1件をもう一度指しても動く', () => {
      const { store, env } = setup('home');
      store.openUpdate('u2');
      expect(env.hash).toBe('updates/u2');
      const n = store.getState().reveal?.n ?? 0;
      store.openUpdate('u2');
      expect(store.getState().reveal?.n).toBe(n + 1);
      // ブラウザーが hashchange を知らせてきても、同じアドレスなら何も変えない
      const before = store.getState();
      store.show('#updates/u2');
      expect(store.getState()).toBe(before);
    });

    it('IDに記号があっても、アドレスにして読み戻せる', () => {
      const { store, env } = setup('home');
      const odd = update({ id: 'gian:217/閣法 12' });
      const s2 = new AppStore(makeModel({ ...DATA, updates: { generatedAt: '', items: [odd] } }), env);
      s2.openUpdate(odd.id);
      expect(env.hash).toBe('updates/' + encodeURIComponent(odd.id));
      const s3 = new AppStore(makeModel({ ...DATA, updates: { generatedAt: '', items: [odd] } }), env);
      expect(s3.getState().openUp).toBe(odd.id);
      expect(store.getState().view).toBe('home');
    });
  });

  describe('制度をさがす（#find/制度、#find/補助金）', () => {
    it('制度を指して開くと、すべての制度の一覧で、そこまで動かす', () => {
      const { store } = setup('find/gyomu');
      expect(store.getState()).toMatchObject({ view: 'find', aud: 'all', findMode: 'all' });
      expect(store.getState().reveal).toMatchObject({ kind: 'prog', id: 'gyomu' });
    });

    it('Jグランツの補助金を指して開くと、受付中の補助金の一覧で、そこまで動かす', () => {
      const { store } = setup('find/a0W2');
      expect(store.getState()).toMatchObject({ view: 'find', findMode: 'jgrants', jgQuery: '', jgArea: '' });
      expect(store.getState().reveal).toMatchObject({ kind: 'jg', id: 'a0W2' });
    });

    it('知らない相手なら、いつもの一覧', () => {
      const { store } = setup('find/none');
      expect(store.getState()).toMatchObject({ view: 'find', findMode: 'match', reveal: null });
    });

    it('画面の中から開くと、アドレスが付く', () => {
      const { store, env } = setup('home');
      store.showProgram('kunren');
      expect(env.hash).toBe('find/kunren');
      store.showJGrant('a0W1');
      expect(env.hash).toBe('find/a0W1');
      expect(store.getState().findMode).toBe('jgrants');
    });
  });

  describe('ウォッチ（#watch/案件）', () => {
    it('ウォッチ中の案件なら、そのカードまで動かす', () => {
      const { store } = setup('home');
      store.watchMatter('m:hosei');
      store.show('#watch/' + encodeURIComponent('m:hosei'));
      expect(store.getState().view).toBe('watch');
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wm-m:hosei' });
    });

    it('まだウォッチしていない案件なら、上に出す中身のカード（wa-…）まで動かす', () => {
      const { store } = setup('watch/' + encodeURIComponent('m:budget'));
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:budget' });
    });

    it('知らない案件なら、何も指さない', () => {
      const { store } = setup('watch/none');
      expect(store.getState()).toMatchObject({ view: 'watch', reveal: null });
    });

    it('押して見せるもの（asked）だけに印を付ける：「戻る」で来たあとでも、押したものは見せる。アドレスで来たものには付けない（App.tsx）', () => {
      const { store, env } = setup('watch/' + encodeURIComponent('m:budget'));
      expect(store.getState().reveal).not.toHaveProperty('asked');
      store.show('#updates/u2');
      expect(store.getState().reveal).not.toHaveProperty('asked');
      // 同じ画面の中で押したもの（アドレスは変わらない）
      store.show('#watch');
      env.hash = 'watch';
      for (const [press, id] of [
        [() => store.showWatch('wm-m:budget'), 'wm-m:budget'],
        [() => store.showMatter('m:budget'), 'wa-m:budget'],
        [() => store.openUpdate('u2'), 'u2'],
        [() => store.showProgram('gyomu'), 'gyomu'],
        [() => store.showJGrant('a0W2'), 'a0W2']
      ] as const) {
        press();
        expect(store.getState().reveal).toMatchObject({ id, asked: true });
      }
      // 押して開いたあとに「戻る」で来たアドレスのものには、付いていない
      store.show('#watch/' + encodeURIComponent('m:budget'));
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:budget' });
      expect(store.getState().reveal).not.toHaveProperty('asked');
    });

    it('画面の中から開くと、アドレスが #watch/案件 になる', () => {
      const { store, env } = setup('home');
      store.showMatter('m:budget');
      expect(env.hash).toBe('watch/' + encodeURIComponent('m:budget'));
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:budget' });
    });
  });

  describe('申請の準備（#apply/制度）', () => {
    it('申請の準備ができる制度を指して開ける', () => {
      const { store } = setup('apply/jidou');
      expect(store.getState()).toMatchObject({ view: 'apply', applyId: 'jidou' });
    });

    it('準備の情報がない制度や、知らない制度は、えらばない', () => {
      expect(setup('apply/kunren').store.getState().applyId).toBeNull();
      expect(setup('apply/none').store.getState().applyId).toBeNull();
    });

    it('段階つきのアドレス（#apply/制度/段階）でも、制度のIDで制度をえらぶ（開いたときも、アドレスが変わったときも）', () => {
      for (const step of ['check', 'needs', 'draft', 'submit']) {
        expect(setup(`apply/jidou/${step}`).store.getState(), step).toMatchObject({ view: 'apply', applyId: 'jidou' });
        const { store } = setup('home');
        store.show(`#apply/jidou/${step}`);
        expect(store.getState(), step).toMatchObject({ view: 'apply', arg: `jidou/${step}`, applyId: 'jidou' });
      }
    });

    it('知らない制度は、段階があってもえらばない。知らない段階でも、制度はえらぶ（段階は画面が決め、その上に1行）', () => {
      expect(setup('apply/none/needs').store.getState().applyId).toBeNull();
      expect(setup('apply/kunren/needs').store.getState().applyId).toBeNull();
      expect(setup('apply/jidou/zzz').store.getState()).toMatchObject({ view: 'apply', arg: 'jidou/zzz', applyId: 'jidou' });
      // アドレスは書きかえない（読む人が、その1行を見る前に）
      const { store, env } = setup('home');
      store.show('#apply/jidou/zzz');
      expect(store.getState().applyId).toBe('jidou');
      expect(env.writes).toEqual([]);
    });

    it('画面の中から始めると、アドレスが #apply/制度 になる', () => {
      const { store, env } = setup('find');
      store.startApply('jidou');
      expect(env.hash).toBe('apply/jidou');
      expect(store.getState().applyId).toBe('jidou');
    });
  });

  it('ログインの記録は使わない。前の版が残したものは、開いたときに消す', () => {
    ls.setItem('yukue.login', 'true');
    const { store } = setup('me');
    expect('login' in store.getState()).toBe(false);
    expect(ls.getItem('yukue.login')).toBeNull();
  });
});
