import { describe, expect, it } from 'vitest';
import { NAV_FOOT, NAV_HOME, NAV_MAIN, NAV_SEARCH, SITE_TITLE, VIEWS } from '../content.ts';
import { countLabel, docTitle, isTypingTarget, localBoxId, navChain, navCurrent, slashAction } from './nav.ts';

describe('navCurrent', () => {
  it('事業と支出先・事業・支出先は「お金の流れ」の下に印を付ける', () => {
    expect(navCurrent('flow', 'flow')).toBe('page');
    expect(navCurrent('projects', 'flow')).toBe('true');
    expect(navCurrent('project', 'flow')).toBe('true');
    expect(navCurrent('payee', 'flow')).toBe('true');
    expect(navCurrent('projects', 'projects')).toBe('page');
    expect(navCurrent('project', 'projects')).toBe('true');
    expect(navCurrent('payee', 'projects')).toBe('true');
    expect(navCurrent('flow', 'projects')).toBeUndefined();
  });

  it('さがす画面は、ナビのどれにも印を付けない', () => {
    for (const n of NAV_MAIN) expect(navCurrent('search', n.view)).toBeUndefined();
    expect(navCurrent('search', 'projects')).toBeUndefined();
    expect(navChain('search')).toEqual(['search']);
  });

  it('申請の準備は「マイページ」の下（準備している申請の一覧がある）。ほかの画面は自分だけ', () => {
    expect(navCurrent('apply', 'me')).toBe('true');
    expect(navCurrent('apply', 'find')).toBeUndefined();
    expect(navCurrent('watch', 'watch')).toBe('page');
    expect(navCurrent('watch', 'home')).toBeUndefined();
    expect(navChain('project')).toEqual(['project', 'projects', 'flow']);
  });

  it('どの画面も、上のメニュー・下のメニュー・ページの終わりのどこかに印が付くか、さがす画面である', () => {
    const marked = new Set([NAV_HOME, ...NAV_MAIN, ...NAV_FOOT].map(n => n.view));
    for (const v of VIEWS) expect(v === NAV_SEARCH.view || navChain(v).some(c => marked.has(c)), v).toBe(true);
  });

  it('どの画面へも、どの画面からでも1回で行ける（1件を指す画面と、制度から開く申請の準備のほか）', () => {
    const linked = new Set([NAV_HOME, ...NAV_MAIN, ...NAV_FOOT, NAV_SEARCH].map(n => n.view));
    expect(VIEWS.filter(v => !linked.has(v))).toEqual(['apply', 'project', 'payee']);
  });
});

describe('メニューのことば', () => {
  it('上のメニューは、ことばだけ。せまい幅で隠すのは、名前のはじめか終わり', () => {
    expect(NAV_MAIN.map(n => n.label)).toEqual(['お金の流れ', '政策の動き', '制度をさがす', 'ウォッチ', 'マイページ']);
    const short = NAV_MAIN.map(n => n.label.slice(n.long?.before?.length ?? 0, n.label.length - (n.long?.after?.length ?? 0)));
    expect(short).toEqual(['流れ', '動き', '制度', 'ウォッチ', 'マイページ']);
    for (const n of NAV_MAIN) {
      expect(n.label.startsWith(n.long?.before ?? '')).toBe(true);
      expect(n.label.endsWith(n.long?.after ?? '')).toBe(true);
    }
  });

  it('下のメニューは、ホーム・流れ・動き・制度。無いもの（ウォッチ・マイページ）は、電話の幅でも上に出す', () => {
    expect([NAV_HOME, ...NAV_MAIN].filter(n => n.tab).map(n => n.tab?.name)).toEqual(['ホーム', '流れ', '動き', '制度']);
    expect(NAV_MAIN.filter(n => !n.tab).map(n => n.view)).toEqual(['watch', 'me']);
  });
});

describe('countLabel', () => {
  it('99 までは数字、100 からは 99+', () => {
    expect(countLabel(0)).toBe('0');
    expect(countLabel(9)).toBe('9');
    expect(countLabel(99)).toBe('99');
    expect(countLabel(100)).toBe('99+');
    expect(countLabel(1234)).toBe('99+');
  });
});

describe('docTitle', () => {
  it('ホームはサイトの名前だけ、ほかは画面の名前を前に付ける', () => {
    expect(docTitle('home')).toBe(SITE_TITLE);
    expect(docTitle('projects')).toBe(`事業と支出先 ・ ${SITE_TITLE}`);
    expect(docTitle('search')).toBe(`さがす ・ ${SITE_TITLE}`);
  });

  it('事業・支出先は、名前が読めたら名前を前に。読めるまでは画面の名前だけ', () => {
    expect(docTitle('project')).toBe(`事業 ・ ${SITE_TITLE}`);
    expect(docTitle('project', null)).toBe(`事業 ・ ${SITE_TITLE}`);
    expect(docTitle('project', '  子ども・子育て  支援 ')).toBe(`子ども・子育て 支援 ・ 事業 ・ ${SITE_TITLE}`);
    expect(docTitle('payee', '支出先の名前')).toBe(`支出先の名前 ・ 支出先 ・ ${SITE_TITLE}`);
  });

  it('長い名前は60字で切る', () => {
    const t = docTitle('project', 'あ'.repeat(80));
    expect(t.startsWith('あ'.repeat(59) + '…')).toBe(true);
  });
});

describe('「/」のキー', () => {
  const key = (k: string, more: object = {}) => ({ key: k, ...more });
  it('文字を打つ欄の中では横取りしない', () => {
    expect(isTypingTarget({ tagName: 'INPUT', type: 'search' })).toBe(true);
    expect(isTypingTarget({ tagName: 'input' })).toBe(true);
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isTypingTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(slashAction(key('/'), { tagName: 'TEXTAREA' }, 'home')).toBeNull();
  });

  it('さがす画面ではその画面の欄へ、ほかはさがす画面を開く', () => {
    expect(slashAction(key('/'), { tagName: 'BODY' }, 'search')).toBe('box');
    expect(slashAction(key('/'), { tagName: 'BODY' }, 'home')).toBe('open');
    expect(slashAction(key('/'), { tagName: 'A' }, 'updates')).toBe('open');
    expect(slashAction(key('/'), null, 'flow')).toBe('open');
    expect(localBoxId('search')).toBe('sxQ');
    expect(localBoxId('home')).toBeNull();
    expect(localBoxId('projects')).toBeNull();
  });

  it('ほかのキー、修飾キーつき、変換中は何もしない', () => {
    expect(slashAction(key('a'), null, 'home')).toBeNull();
    expect(slashAction(key('/', { shiftKey: true }), null, 'flow')).toBe('open');
    expect(slashAction(key('/', { ctrlKey: true }), null, 'home')).toBeNull();
    expect(slashAction(key('/', { metaKey: true }), null, 'home')).toBeNull();
    expect(slashAction(key('/', { altKey: true }), null, 'home')).toBeNull();
    expect(slashAction(key('/', { isComposing: true }), null, 'home')).toBeNull();
    expect(slashAction(key('/', { defaultPrevented: true }), null, 'home')).toBeNull();
  });
});
