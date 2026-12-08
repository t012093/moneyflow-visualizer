import { describe, expect, it } from 'vitest';
import { fakeStorage } from '../test/fixtures.ts';
import { wipeSiteKeys } from './wipe.ts';

describe('すべて消す', () => {
  it('このサイトのキー（yukue.）だけを、すべて消す。ほかのサイトのものは残す', () => {
    const ls = fakeStorage();
    for (const k of ['profile', 'apps', 'watch', 'dock', 'login', 'restored']) ls.setItem(`yukue.${k}`, '1');
    ls.setItem('other.app', 'x');
    expect(wipeSiteKeys(ls).sort()).toEqual(['apps', 'dock', 'login', 'profile', 'restored', 'watch']);
    expect([...ls.data.keys()]).toEqual(['other.app']);
    expect(wipeSiteKeys(ls)).toEqual([]);
  });

  it('保存を使えないブラウザーでも、止まらない', () => {
    const broken = {
      get length(): number {
        throw new Error('denied');
      }
    } as unknown as Storage;
    expect(wipeSiteKeys(broken)).toEqual([]);
  });
});
