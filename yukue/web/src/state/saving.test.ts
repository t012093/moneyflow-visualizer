import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newAppRecord } from '../lib/apply.ts';
import { cleanProfile, PRESETS } from '../lib/profile.ts';
import { fakeStorage, makeModel, update } from '../test/fixtures.ts';
import { AppStore, type Env } from './store.ts';

/** 同じブラウザーの1つのタブ。知らせ（storage）は、テストが send で送る */
function tab(clock = new Date('2026-12-03T01:00:00.000Z')) {
  let listener: ((key: string | null) => void) | null = null;
  const env: Env = {
    readHash: () => 'me',
    writeHash: () => undefined,
    isOverlay: () => false,
    now: () => clock,
    onStorage: fn => {
      listener = fn;
      return () => {
        listener = null;
      };
    }
  };
  const model = makeModel({
    updates: {
      generatedAt: '',
      items: [update({ id: 'gian:a', title: '議案A' }), update({ id: 'mof:1', title: '発表' })]
    }
  });
  const store = new AppStore(model, env);
  /** ほかのタブが保存を書きかえた・消したことを知らせる（ブラウザーの storage の知らせと同じ） */
  const send = (key: string | null): void => listener?.(key);
  return { store, send, st: () => store.getState() };
}

describe('保存されていた値がこわれていても、止まらない', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('確認した日時が、画面の日付の関数で扱えないほど遠いときは、いまにする（前は画面のどこにも何も出なくなっていた）', () => {
    ls.setItem('yukue.watch', JSON.stringify({ matters: [{ id: 'gian:a', cur: 0, title: '議案A' }], conds: [], deadlines: [], follow: [], seen: '+275760-09-13T00:00:00.000Z' }));
    const { store, st } = tab();
    expect(st().watch.seen).toBe('2026-12-03T01:00:00.000Z');
    expect(st().watch.matters.map(m => m.id)).toEqual(['gian:a']);
    expect(() => store.watchSummary()).not.toThrow();
  });

  it('読めない日付の締切は捨て、ほかは残す', () => {
    ls.setItem(
      'yukue.watch',
      JSON.stringify({
        matters: [],
        conds: [],
        deadlines: [
          { key: 'prog:a', title: 'A', date: '2026-13-45' },
          { key: 'prog:b', title: 'B', date: '2026-12-15' }
        ],
        follow: [],
        seen: '2026-12-01T00:00:00.000Z'
      })
    );
    const { store, st } = tab();
    expect(st().watch.deadlines.map(d => d.key)).toEqual(['prog:b']);
    expect(() => store.watchSummary()).not.toThrow();
  });

  it('JSON でない・形のちがう値は、何も保存されていないのと同じ', () => {
    ls.setItem('yukue.profile', '{こわれた');
    ls.setItem('yukue.apps', '[1,2]');
    ls.setItem('yukue.watch', '"x"');
    const { st } = tab();
    expect(st().pf).toEqual(cleanProfile(null));
    expect(st().apps).toEqual({});
    expect(st().watch.matters).toEqual([]);
    expect(st().unsaved).toEqual([]);
  });
});

describe('保存に届いたかを知っている', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('空きがない（書くと断られる）：書いたものは unsaved に入る。画面の中身は、このタブの中に残る', () => {
    const ls = fakeStorage();
    ls.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    vi.stubGlobal('localStorage', ls);
    const { store, st } = tab();
    expect(st().unsaved).toEqual([]);
    store.usePreset('biz');
    expect(st().unsaved).toEqual(['profile']);
    expect(st().pf.kind).toBe('biz');
    expect(store.watchMatter('gian:a')).toBe(true);
    expect(st().unsaved).toEqual(['profile', 'watch']);
    store.startApply('x');
    expect(st().unsaved).toEqual(['profile', 'watch', 'apps']);
    // 保存できていないあいだも、このタブの中身をもとに変える（保存の古い中身にもどさない）
    store.setProfileField('pref', '大阪府');
    expect(st().pf).toMatchObject({ kind: 'biz', pref: '大阪府' });
    expect(store.hasUnsaved()).toBe(true);
  });

  it('保存を止める設定（読むことも書くこともできない）でも、止まらずに unsaved に入る', () => {
    vi.stubGlobal('localStorage', undefined);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      }
    });
    const { store, st } = tab();
    store.toggleKind('person');
    expect(st().pf.kind).toBe('person');
    expect(st().unsaved).toEqual(['profile']);
    // @ts-expect-error テストのために置いたものを消す
    delete globalThis.localStorage;
  });

  it('もう一度書いて届けば、unsaved から外れる', () => {
    const ls = fakeStorage();
    const real = ls.setItem;
    let full = true;
    ls.setItem = (k, v) => {
      if (full) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      real(k, v);
    };
    vi.stubGlobal('localStorage', ls);
    const { store, st } = tab();
    store.toggleKind('person');
    expect(st().unsaved).toEqual(['profile']);
    full = false;
    store.setProfileField('pref', '東京都');
    expect(st().unsaved).toEqual([]);
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toMatchObject({ kind: 'person', pref: '東京都' });
  });

  it('ファイルから読み込んで保存に届かないときは、書いた分を前にもどし、画面も変えずに false', () => {
    const ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
    const { store, st } = tab();
    store.toggleKind('person');
    const before = ls.getItem('yukue.profile');
    const real = ls.setItem;
    // 設定は書けて、申請の記録で空きがなくなる
    ls.setItem = (k, v) => {
      if (k === 'yukue.apps') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      real(k, v);
    };
    const ok = store.restore({ pf: cleanProfile(PRESETS.biz), apps: { x: newAppRecord() }, watch: st().watch });
    expect(ok).toBe(false);
    expect(ls.getItem('yukue.profile')).toBe(before);
    expect(ls.data.has('yukue.apps')).toBe(false);
    expect(st().pf.kind).toBe('person');
  });
});

describe('同じブラウザーの、ほかのタブとそろえる', () => {
  let ls: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    ls = fakeStorage();
    vi.stubGlobal('localStorage', ls);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const watched = (): string[] => (JSON.parse(ls.getItem('yukue.watch') ?? 'null') as { matters: { id: string }[] } | null)?.matters.map(m => m.id) ?? [];

  it('ほかのタブが足したものを消さない（書く前に、いま保存されている中身を読む）', () => {
    const a = tab();
    const b = tab();
    expect(a.store.watchMatter('gian:a')).toBe(true);
    // 知らせがまだ届いていなくても
    expect(b.st().watch.matters).toEqual([]);
    expect(b.store.watchMatter('mof:1')).toBe(true);
    expect(watched()).toEqual(['gian:a', 'mof:1']);
    expect(b.st().watch.matters.map(m => m.id)).toEqual(['gian:a', 'mof:1']);
  });

  it('ほかのタブの書きかえは、知らせが届いたら画面に出る', () => {
    const a = tab();
    const b = tab();
    a.store.toggleKind('biz');
    a.store.watchMatter('gian:a');
    a.store.startApply('x');
    b.send('profile');
    b.send('watch');
    b.send('apps');
    expect(b.st().pf.kind).toBe('biz');
    expect(b.st().watch.matters.map(m => m.id)).toEqual(['gian:a']);
    expect(Object.keys(b.st().apps)).toEqual(['x']);
    // 戻る・進むでページが戻ってきたとき（key が null）も、全部を読み直す
    a.store.setProfileField('pref', '京都府');
    b.send(null);
    expect(b.st().pf.pref).toBe('京都府');
  });

  it('同じ設定の別の項目を、2つのタブで変えても、どちらも残る（知らせを取りこぼしたタブは、いまの設定を見せてから、押し直しで変える）', () => {
    const a = tab();
    const b = tab();
    a.store.toggleKind('person');
    // B は、A の書きかえを知らない：1回目は、保存されている設定を画面に出すだけで、書かない
    expect(b.store.setProfileField('pref', '大阪府')).toBe(false);
    expect(b.st().pf.kind).toBe('person');
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toMatchObject({ kind: 'person', pref: '' });
    // いまの画面で、もう一度えらぶと変わる
    expect(b.store.setProfileField('pref', '大阪府')).toBe(true);
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toMatchObject({ kind: 'person', pref: '大阪府' });
  });

  it('「すべて消す」のあと、ほかのタブが前の中身を書き戻さない（知らせが届いていても、いなくても）', () => {
    const a = tab();
    a.store.usePreset('biz');
    a.store.watchMatter('gian:a');
    a.store.startApply('x');
    const b = tab();
    const c = tab();
    expect(b.st().watch.matters.length).toBe(1);
    expect(c.st().pf.pref).toBe('大阪府');
    // タブ A で、すべて消す（views/MeView.tsx と同じ順）
    a.store.wipe();
    a.store.clearWatch();
    for (const k of [...ls.data.keys()]) if (k.startsWith('yukue.')) ls.removeItem(k);
    // タブ B には知らせが届く：画面からも消える
    b.send('watch');
    b.send('profile');
    b.send('apps');
    expect(b.st().watch.matters).toEqual([]);
    expect(b.st().pf.kind).toBe('');
    expect(b.st().apps).toEqual({});
    b.store.toggleFollow('social');
    expect(JSON.parse(ls.getItem('yukue.watch') ?? 'null')).toMatchObject({ matters: [], follow: ['social'] });
    // タブ C には、まだ届いていない：書く前に読むので、1回目は、消えたことを画面に出すだけで、何も書かない
    expect(c.store.toggleKind('person')).toBe(false);
    expect(ls.data.has('yukue.profile')).toBe(false);
    expect(c.st().pf).toEqual(cleanProfile(null));
    // いまの画面で押し直すと、その分だけ書く（前の都道府県は戻らない）
    expect(c.store.toggleKind('person')).toBe(true);
    expect(JSON.parse(ls.getItem('yukue.profile') ?? 'null')).toMatchObject({ kind: 'person', pref: '' });
    expect(ls.data.has('yukue.apps')).toBe(false);
    // タブ A を読み込み直しても、消した案件は出ない
    expect(tab().st().watch.matters).toEqual([]);
  });

  describe('「すべて消す」の知らせを取りこぼしたタブ：古い画面に向けた操作はせず、保存されている中身を見せる', () => {
    /** タブ A で、設定・ウォッチ・申請の答えを入れてから、すべて消す。B は、その前に開いて、消したことを知らない */
    const wiped = () => {
      const a = tab();
      a.store.usePreset('biz');
      a.store.watchMatter('gian:a');
      a.store.startApply('x');
      a.store.setAnswer('x', 'q1', '大阪市で雑貨店をしています。秘密の答え');
      const b = tab();
      expect(b.st().pf.kind).toBe('biz');
      expect(b.store.isWatching('gian:a')).toBe(true);
      expect(b.st().apps.x?.q1).toBe('大阪市で雑貨店をしています。秘密の答え');
      a.store.wipe();
      a.store.clearWatch();
      for (const k of [...ls.data.keys()]) if (k.startsWith('yukue.')) ls.removeItem(k);
      expect([...ls.data.keys()].filter(k => k.startsWith('yukue.'))).toEqual([]);
      return b;
    };
    const saved = (): string[] => [...ls.data.keys()].filter(k => k.startsWith('yukue.'));

    it('えらんである「事業者」を押しても（外すつもり）、設定を書き戻さない', () => {
      const b = wiped();
      expect(b.store.toggleKind('biz')).toBe(false);
      expect(saved()).toEqual([]);
      expect(b.st().pf).toEqual(cleanProfile(null));
    });

    it('「ウォッチ中」を押しても（外すつもり）、消した案件を書き戻さない。ボタンは「ウォッチする」になる', () => {
      const b = wiped();
      expect(b.store.toggleMatter('gian:a')).toBe(false);
      expect(saved()).toEqual([]);
      expect(b.store.isWatching('gian:a')).toBe(false);
      // いまの画面で押し直すと、その案件だけを足す
      expect(b.store.toggleMatter('gian:a')).toBe(true);
      expect(watched()).toEqual(['gian:a']);
    });

    it('答えの欄に1字打っても、消した答えを書き戻さない。欄は空になる', () => {
      const b = wiped();
      expect(b.store.setAnswer('x', 'q1', '大阪市で雑貨店をしています。秘密の答えx')).toBe(false);
      expect(saved()).toEqual([]);
      expect(b.st().apps).toEqual({});
      // 押し直し（打ち直し）は、打った分だけ
      expect(b.store.setAnswer('x', 'q1', 'y')).toBe(true);
      expect(JSON.parse(ls.getItem('yukue.apps') ?? 'null')).toEqual({ x: { ...newAppRecord(), q1: 'y' } });
    });

    it('ほかの切りかえ・外す・書きかえも、1回目は画面をそろえるだけ', () => {
      const acts: [string, (b: ReturnType<typeof tab>) => unknown][] = [
        ['追う分野', b => b.store.toggleFollow('social')],
        ['確認しました', b => b.store.markSeen()],
        ['待ち受けを外す', b => b.store.removeCondition('c1')],
        ['案件を外す', b => b.store.unwatchMatter('gian:a')],
        ['締切', b => b.store.toggleDeadline('prog:none')],
        ['段階', b => b.store.setStep('x', 2)],
        ['そろえたもの', b => b.store.setCheck('x', 'n1', true)],
        ['提出した', b => b.store.setDone('x', true)],
        ['下書き', b => b.store.setDraftPart('x', 'p1', 'z')],
        ['子ども', b => b.store.toggleKid('pre')],
        ['目的', b => b.store.toggleAim('sales')],
        ['例でためす', b => b.store.usePreset('person')],
        ['AIに送る', b => b.store.setSendToAi(true)]
      ];
      for (const [name, act] of acts) {
        for (const k of [...ls.data.keys()]) ls.removeItem(k);
        const b = wiped();
        const r = act(b);
        expect([name, r === true]).toEqual([name, false]);
        expect([name, saved()]).toEqual([name, []]);
        expect(b.st().watch.matters).toEqual([]);
        expect(b.st().pf).toEqual(cleanProfile(null));
        expect(b.st().apps).toEqual({});
      }
    });

    it('足すだけの操作（「AIに聞く」で頼んだウォッチ、申請の準備を始める）は、いまの中身に足す', () => {
      const b = wiped();
      expect(b.store.watchMatter('mof:1')).toBe(true);
      expect(watched()).toEqual(['mof:1']);
      b.store.startApply('y');
      expect(Object.keys(JSON.parse(ls.getItem('yukue.apps') ?? 'null') as object)).toEqual(['y']);
      expect(ls.data.has('yukue.profile')).toBe(false);
    });
  });

  it('このタブで保存できていない中身は、ほかのタブが書いても残す。ほかのタブが消したら、消す', () => {
    const a = tab();
    const real = ls.setItem;
    ls.setItem = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    a.store.toggleKind('person');
    expect(a.st().unsaved).toEqual(['profile']);
    ls.setItem = real;
    ls.setItem('yukue.profile', JSON.stringify(cleanProfile(PRESETS.biz)));
    a.send('profile');
    expect(a.st().pf.kind).toBe('person');
    expect(a.st().unsaved).toEqual(['profile']);
    ls.removeItem('yukue.profile');
    a.send('profile');
    expect(a.st().pf.kind).toBe('');
    expect(a.st().unsaved).toEqual([]);
  });

  it('同じ中身の知らせでは、画面を描き直さない。ほかのサイトのキーや「AIに聞く」の開け閉めも見ない', () => {
    const a = tab();
    a.store.toggleKind('person');
    let n = 0;
    a.store.subscribe(() => n++);
    a.send('profile');
    a.send('dock');
    a.send('other');
    a.send(null);
    expect(n).toBe(0);
  });

  it('知らせをやめられる', () => {
    const a = tab();
    const b = tab();
    b.store.dispose();
    a.store.toggleKind('npo');
    b.send('profile');
    expect(b.st().pf.kind).toBe('');
  });
});
