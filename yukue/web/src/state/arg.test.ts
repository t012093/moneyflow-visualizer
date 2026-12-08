import { describe, expect, it } from 'vitest';
import { makeModel } from '../test/fixtures.ts';
import { paramsArg, textArg } from './route.ts';
import { AppStore, type Env } from './store.ts';

function setup(hash = '', withReplace = true) {
  const log: string[] = [];
  const env: Env & { hash: string } = {
    hash,
    readHash() {
      return this.hash;
    },
    writeHash(path: string) {
      this.hash = path;
      log.push('write ' + path);
    },
    isOverlay: () => false,
    now: () => new Date('2026-12-02T03:00:00Z')
  };
  if (withReplace) {
    env.replaceHash = function (this: typeof env, path: string) {
      this.hash = path;
      log.push('replace ' + path);
    };
  }
  const store = new AppStore(makeModel(), env);
  let changes = 0;
  store.subscribe(() => changes++);
  return { store, env, log, changes: () => changes };
}

describe('URL の「そのさき」（arg）', () => {
  it('最初の URL から読む', () => {
    const { store } = setup('project/001234');
    expect(store.getState().view).toBe('project');
    expect(store.getState().arg).toBe('001234');
  });

  it('# が変わったら、画面が同じでも、そのさきが変われば知らせる', () => {
    const { store, changes } = setup('project/001234');
    store.show('#project/001235');
    expect(store.getState().arg).toBe('001235');
    const before = changes();
    store.show('#project/001235');
    expect(changes()).toBe(before);
    store.show('#flow');
    expect(store.getState()).toMatchObject({ view: 'flow', arg: '' });
  });

  it('go：そのさきを入れなければ、画面だけの URL になる', () => {
    const { store, env } = setup('project/001234');
    store.go('projects', { arg: paramsArg({ m: 'm24' }) });
    expect(env.hash).toBe('projects/m=m24');
    expect(store.getState().arg).toBe('m=m24');
    store.go('find');
    expect(env.hash).toBe('find');
    expect(store.getState().arg).toBe('');
  });

  it('setArg：画面はそのまま、履歴を積まずに書きかえる', () => {
    const { store, env, log, changes } = setup('search');
    store.setArg(textArg('省エネ'));
    expect(store.getState()).toMatchObject({ view: 'search', arg: '%E7%9C%81%E3%82%A8%E3%83%8D' });
    expect(env.hash).toBe('search/%E7%9C%81%E3%82%A8%E3%83%8D');
    expect(log).toEqual(['replace search/%E7%9C%81%E3%82%A8%E3%83%8D']);
    const before = changes();
    store.setArg(textArg('省エネ'));
    expect(changes()).toBe(before);
    store.setArg('');
    expect(env.hash).toBe('search');
  });

  it('setArg：履歴を積まずに書く手段がない環境では、ふつうに書く', () => {
    const { store, log } = setup('search', false);
    store.setArg('a');
    expect(log).toEqual(['write search/a']);
  });
});
