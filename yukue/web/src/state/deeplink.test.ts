import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_SIZE } from '../content.ts';
import { fakeStorage, jgrant, makeModel, matter, update } from '../test/fixtures.ts';
import { DATA_FILES, type AppData } from '../data/load.ts';
import { AppStore, type Env, currentFlow } from './store.ts';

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
    const page = (hash: string) => currentFlow(makeModel(DATA), setup(hash).store.getState());

    it('使いみち・内訳・財源を指して開くと、その項目のページ', () => {
      expect(page('flow/defense')).toMatchObject({ kind: 'use', use: { id: 'defense' } });
      expect(page('flow/s-medical')).toMatchObject({ kind: 'item', use: { id: 'social' }, item: { id: 's-medical' } });
      expect(page('flow/bond')).toMatchObject({ kind: 'src', source: { id: 'bond' } });
    });

    it('全体を指すアドレスは2つ（#flow と #flow/pool）。どちらも書きかえない', () => {
      expect(page('flow')).toEqual({ kind: 'whole' });
      expect(page('flow/pool')).toEqual({ kind: 'whole' });
      expect(setup('flow/pool').env.hash).toBe('flow/pool');
      expect(setup('flow').env.hash).toBe('flow');
    });

    it('知らない項目なら、全体（アドレスはそのまま）', () => {
      const { store } = setup('flow/nothing');
      expect(store.getState()).toMatchObject({ view: 'flow', arg: 'nothing' });
      expect(page('flow/nothing')).toEqual({ kind: 'whole' });
    });

    it('画面の中から開くと、アドレスが #flow/項目 になる', () => {
      const { store, env } = setup('home');
      store.selectFlow('s-medical');
      expect(env.hash).toBe('flow/s-medical');
      expect(store.getState()).toMatchObject({ view: 'flow', arg: 's-medical' });
      store.selectFlow('defense');
      expect(env.hash).toBe('flow/defense');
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

  describe('前に指した1件は、指していないアドレスには残らない（画面の見出しから始まる）', () => {
    it.each([
      ['updates/u3', 'updates'],
      ['find/gyomu', 'find'],
      ['find/a0W1', 'find'],
      ['watch/' + encodeURIComponent('m:hosei'), 'watch']
    ])('#%s のあと、メニューのリンクで #%s', (item, plain) => {
      const { store } = setup(item);
      const n = store.getState().reveal!.n;
      store.show('#me');
      expect(store.getState().reveal).toBeNull();
      store.show('#' + plain);
      expect(store.getState().reveal).toBeNull();
      // 同じ1件をもう一度指せば、また動く（番号は、もどらない）
      store.show('#' + item);
      expect(store.getState().reveal!.n).toBe(n + 1);
    });

    it('画面の中のボタンで画面を変えたとき（go）も', () => {
      const { store } = setup('home');
      store.showProgram('kunren');
      store.go('me');
      expect(store.getState().reveal).toBeNull();
      store.showWatch('w-dl');
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'w-dl' });
      store.showWatch();
      expect(store.getState().reveal).toBeNull();
    });

    it('アドレスで来たときの1件には印が付き、画面の中で押したものには付かない（位置を戻した画面でも、押せば動く：App.tsx）', () => {
      const { store } = setup('watch/' + encodeURIComponent('m:hosei'));
      expect(store.getState().reveal).toMatchObject({ arrived: true });
      store.show('#updates/u3');
      expect(store.getState().reveal).toMatchObject({ arrived: true });
      store.show('#watch');
      store.showWatch('wm-m:hosei');
      expect(store.getState().reveal!.arrived).toBeUndefined();
      store.openUpdate('u3');
      expect(store.getState().reveal!.arrived).toBeUndefined();
    });

    it('知らない1件のアドレスでも', () => {
      const { store } = setup('updates/u3');
      store.show('#updates/none');
      expect(store.getState().reveal).toBeNull();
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

  describe('制度をさがす：どのアドレスが、どの一覧を見せるか', () => {
    /** 読む人がえらんだ一覧（受付中の補助金を、ことばと地域で絞り、もっと見た）から始める */
    const chosen = () => {
      const x = setup('find');
      x.store.setAud('biz');
      x.store.setFindMode('jgrants');
      x.store.setJgQuery('省エネ');
      x.store.setJgArea('東京都');
      x.store.moreJGrants();
      return x;
    };
    const OWN = { findMode: 'jgrants', aud: 'biz', jgQuery: '省エネ', jgArea: '東京都', jgLimit: PAGE_SIZE * 2 };

    it.each(['find/kunren', 'find/a0W1'])('ほかの画面から #%s を開き、2回もどると、前にえらんだ一覧', item => {
      const { store } = chosen();
      store.show('#home');
      store.show('#' + item);
      expect(store.getState()).not.toMatchObject(OWN);
      store.show('#home');
      store.show('#find');
      expect(store.getState()).toMatchObject({ ...OWN, findOwn: null, reveal: null });
    });

    it('1件から別の1件へ移っても、もどるのは前にえらんだ一覧', () => {
      const { store } = chosen();
      store.showProgram('kunren');
      store.show('#find/a0W1');
      store.show('#find/gyomu');
      store.show('#find');
      expect(store.getState()).toMatchObject(OWN);
    });

    it('#find/制度 のまま、メニューで #find：前にえらんだ一覧を、別のページとして出す（位置は App.tsx が決める）', () => {
      const { store } = chosen();
      store.show('#find/kunren');
      const n = store.getState().bareN;
      store.show('#find');
      expect(store.getState()).toMatchObject({ ...OWN, arg: '', bareN: n + 1 });
    });

    it('ほかの画面を経たとき・画面の中のボタンで来たときは、数えない', () => {
      const { store } = chosen();
      store.show('#home');
      store.show('#find');
      store.showProgram('kunren');
      store.setFindMode('match');
      expect(store.getState().bareN).toBe(0);
    });

    it('ほかの画面も同じ：1件や条件を指すアドレスのまま、メニューでその画面を押したら、別のページ。条件を画面の中で外したときは、同じページ', () => {
      for (const [from, to] of [['updates/u3', 'updates'], ['updates/t=law', 'updates'], ['watch/m:hosei', 'watch'], ['me/staff', 'me'], ['projects/m=m24', 'projects'], ['search/省エネ', 'search'], ['about/about-rules', 'about']] as const) {
        const { store } = setup(from);
        const n = store.getState().bareN;
        store.show(`#${to}`);
        expect([store.getState().view, store.getState().arg, store.getState().bareN], from).toEqual([to, '', n + 1]);
        // もう一度押しても、同じアドレスなので何も変わらない
        store.show(`#${to}`);
        expect(store.getState().bareN, from).toBe(n + 1);
      }
      const { store, env } = setup('updates/t=law');
      store.clearUpConds();
      expect([env.hash, store.getState().bareN]).toEqual(['updates/list', 0]);
      // 条件から条件・1件から別の1件は、同じページ（位置を動かさない）
      store.show('#updates/t=tax');
      store.show('#updates/u3');
      store.show('#updates/u4');
      expect(store.getState().bareN).toBe(0);
    });

    it.each(['match', 'jgrants', 'all'] as const)('#find/制度 で一覧（%s）を押すと、アドレスから制度を外し、履歴に積む。「戻る」で制度へもどる', mode => {
      const { store, env } = setup('find/kunren');
      store.setFindMode(mode);
      expect(env.writes).toEqual(['find']);
      expect(store.getState()).toMatchObject({ view: 'find', arg: '', findMode: mode, findOwn: null, reveal: null });
      store.show('#find/kunren');
      expect(store.getState()).toMatchObject({ aud: 'all', findMode: 'all', reveal: { kind: 'prog', id: 'kunren' } });
      store.show('#find');
      expect(store.getState().findMode).toBe(mode);
    });

    it('#find/制度 で立場をえらんでも、アドレスから制度を外す（その立場に無い制度を、指したままにしない）', () => {
      const { store, env } = setup('find/kunren');
      store.setAud('biz');
      expect(env.hash).toBe('find');
      expect(store.getState()).toMatchObject({ arg: '', findMode: 'all', aud: 'biz' });
    });

    it('#find/補助金 で一覧を絞ると、それが読む人の一覧になる。その補助金は、上に出たまま', () => {
      const { store, env } = setup('find/a0W1');
      store.setJgQuery('蓄電池');
      expect(env.hash).toBe('find/a0W1');
      expect(store.getState().reveal).toMatchObject({ kind: 'jg', id: 'a0W1' });
      store.show('#me');
      store.show('#find');
      expect(store.getState()).toMatchObject({ findMode: 'jgrants', jgQuery: '蓄電池' });
    });

    it('#find で一覧を替えただけなら、履歴は積まない', () => {
      const { store, env } = setup('find');
      store.setFindMode('jgrants');
      store.setAud('biz');
      expect(env.writes).toEqual([]);
    });

    it('知らない1件のアドレスでは、読む人の一覧。押せば、アドレスから外れる', () => {
      const { store, env } = chosen();
      store.show('#find/kunren');
      store.show('#find/none');
      expect(store.getState()).toMatchObject({ ...OWN, arg: 'none' });
      store.setFindMode('all');
      expect(env.hash).toBe('find');
    });

    it('チャットの答えのボタン（showPrograms・showJGrantList）は、読む人のえらんだ一覧になる', () => {
      const { store } = chosen();
      store.show('#find/kunren');
      store.showPrograms('person');
      expect(store.getState()).toMatchObject({ aud: 'person', findMode: 'all', findOwn: null });
      store.show('#find/a0W1');
      store.showJGrantList();
      expect(store.getState()).toMatchObject({ aud: 'person', findMode: 'jgrants', jgQuery: '', findOwn: null });
    });

    it('例でためす：#find/制度 でも、ほかの画面でも、合う制度の一覧をえらんだことになる', () => {
      const { store, env } = setup('find/kunren');
      store.usePreset('person');
      expect(env.hash).toBe('find');
      expect(store.getState()).toMatchObject({ findMode: 'match', arg: '' });
      store.setFindMode('jgrants');
      store.show('#find/kunren');
      store.show('#me');
      store.usePreset('person');
      expect(store.getState().view).toBe('me');
      store.show('#find');
      expect(store.getState().findMode).toBe('match');
    });

    it('読み込み直しても、アドレスが言う一覧は同じ', () => {
      for (const [item, mode] of [['find/kunren', 'all'], ['find/a0W1', 'jgrants']] as const) {
        const { store } = chosen();
        store.show('#' + item);
        expect(store.getState()).toMatchObject({ findMode: mode, jgQuery: item === 'find/a0W1' ? '' : '省エネ' });
        expect(setup(item).store.getState()).toMatchObject({ findMode: mode, aud: 'all' });
      }
    });

    it('あとから届いた補助金（#find/補助金）でも、読む人の一覧を忘れない', () => {
      const env: Env = { readHash: () => 'find/a0W1', writeHash: () => undefined, isOverlay: () => false, now: () => new Date('2026-12-02T03:00:00Z') };
      const store = new AppStore(makeModel({ ...DATA, jgrants: { generatedAt: '', items: [] }, waiting: [DATA_FILES.jgrants] }), env);
      expect(store.getState().findMode).toBe('match');
      store.replaceModel(makeModel(DATA), { reveal: true });
      expect(store.getState()).toMatchObject({ findMode: 'jgrants', reveal: { kind: 'jg', id: 'a0W1' } });
      store.show('#find');
      expect(store.getState().findMode).toBe('match');
    });
  });

  describe('ウォッチ（#watch/案件）', () => {
    it('ウォッチ中の案件なら、その行まで動かす', () => {
      const { store } = setup('home');
      store.watchMatter('m:hosei');
      store.show('#watch/' + encodeURIComponent('m:hosei'));
      expect(store.getState().view).toBe('watch');
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wm-m:hosei' });
    });

    it('まだウォッチしていない案件なら、上に出す中身（wa-…）まで動かす', () => {
      const { store } = setup('watch/' + encodeURIComponent('m:budget'));
      expect(store.getState().reveal).toMatchObject({ kind: 'watch', id: 'wa-m:budget' });
    });

    it('知らない案件なら、何も指さない', () => {
      const { store } = setup('watch/none');
      expect(store.getState()).toMatchObject({ view: 'watch', reveal: null });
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

    it('制度を指していないアドレス（#apply。「戻る」で一覧へ）では、前に開いた制度を残さない。画面の中のボタンで来たときは、前に開いた制度', () => {
      const { store } = setup('apply');
      expect(store.getState()).toMatchObject({ view: 'apply', applyId: null });
      store.openApply('jidou');
      expect(store.getState().applyId).toBe('jidou');
      store.show('#apply');
      expect(store.getState()).toMatchObject({ view: 'apply', arg: '', applyId: null });
      store.show('#apply/jidou/needs');
      store.show('#home');
      expect(store.getState()).toMatchObject({ view: 'home', applyId: 'jidou' });
      store.go('apply');
      expect(store.getState()).toMatchObject({ view: 'apply', applyId: 'jidou' });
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
