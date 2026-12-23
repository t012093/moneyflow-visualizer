import { describe, expect, it } from 'vitest';
import { NAV_MAIN, NAV_PROJECTS, NAV_SEARCH, SITE_TITLE, VIEWS } from '../content.ts';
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
    expect(navCurrent('search', NAV_PROJECTS.view)).toBeUndefined();
    expect(navChain('search')).toEqual(['search']);
  });

  it('申請の準備は「制度をさがす」の下。ほかの画面は自分だけ', () => {
    expect(navCurrent('apply', 'find')).toBe('true');
    expect(navCurrent('watch', 'watch')).toBe('page');
    expect(navCurrent('watch', 'home')).toBeUndefined();
    expect(navChain('project')).toEqual(['project', 'projects', 'flow']);
  });

  it('どの画面も、ナビ（上の文字・下のタブ・ヘッダーの右）のどこかに印が付くか、さがす画面である', () => {
    const marked = new Set([...NAV_MAIN.map(n => n.view), NAV_PROJECTS.view, 'about', 'me', 'apply']);
    for (const v of VIEWS) {
      const chain = navChain(v);
      expect(v === NAV_SEARCH.view || chain.some(c => marked.has(c)), v).toBe(true);
    }
  });
});

describe('ナビの文言', () => {
  it('さがすは「さがす」と虫めがね。制度のタブはプレゼントの印（虫めがねと重ねない）', () => {
    expect(NAV_SEARCH).toEqual({ view: 'search', label: 'さがす', icon: 'search' });
    const find = NAV_MAIN.find(n => n.view === 'find');
    expect(find?.icon).toBe('gift');
    expect(NAV_MAIN.filter(n => n.icon === 'search')).toHaveLength(0);
    expect(NAV_MAIN.filter(n => n.tab).map(n => n.tab)).toEqual(['ホーム', '流れ', '動き', '制度']);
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
    expect(slashAction(key('/'), { tagName: 'TEXTAREA' }, 'home', true)).toBeNull();
  });

  it('さがす画面とホームではその画面の欄へ、ヘッダーに欄が見えていればその欄へ、ほかはさがす画面を開く', () => {
    expect(slashAction(key('/'), { tagName: 'BODY' }, 'search', true)).toBe('box');
    expect(slashAction(key('/'), { tagName: 'BODY' }, 'home', false)).toBe('box');
    expect(slashAction(key('/'), { tagName: 'A' }, 'updates', true)).toBe('header');
    expect(slashAction(key('/'), null, 'flow', false)).toBe('open');
    expect(localBoxId('search')).toBe('sxQ');
    expect(localBoxId('home')).toBe('homeQ');
    expect(localBoxId('projects')).toBeNull();
  });

  it('ほかのキー、修飾キーつき、変換中は何もしない', () => {
    expect(slashAction(key('a'), null, 'home', true)).toBeNull();
    expect(slashAction(key('/', { shiftKey: true }), null, 'flow', false)).toBe('open');
    expect(slashAction(key('/', { ctrlKey: true }), null, 'home', true)).toBeNull();
    expect(slashAction(key('/', { metaKey: true }), null, 'home', true)).toBeNull();
    expect(slashAction(key('/', { altKey: true }), null, 'home', true)).toBeNull();
    expect(slashAction(key('/', { isComposing: true }), null, 'home', true)).toBeNull();
    expect(slashAction(key('/', { defaultPrevented: true }), null, 'home', true)).toBeNull();
  });
});
