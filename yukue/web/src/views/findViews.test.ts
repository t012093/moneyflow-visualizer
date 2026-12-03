import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import { applyTarget } from './ApplyView.tsx';
import { digitsOnly } from './MeView.tsx';

const APPLY = { where: '窓口', whereNote: '', url: 'https://example.go.jp/', needs: [], draft: null };
const programs = [program({ id: 'jidou' }), program({ id: 'jizoku-p', apply: APPLY }), program({ id: 'gyomu', apply: APPLY })];

describe('申請の準備：どの制度を出すか', () => {
  it('アドレスのIDが、申請の準備ができる制度なら、それを出す', () => {
    expect(applyTarget(programs, 'jizoku-p', null).p?.id).toBe('jizoku-p');
    expect(applyTarget(programs, 'gyomu', 'jizoku-p').p?.id).toBe('gyomu');
  });

  it('知らないID・こわれた % の形・申請の準備ができない制度は、ほかの制度を出さない', () => {
    expect(applyTarget(programs, 'nope', 'jizoku-p')).toEqual({ p: null, asked: 'nope' });
    expect(applyTarget(programs, '%E3%81', null)).toEqual({ p: null, asked: '%E3%81' });
    expect(applyTarget(programs, 'jidou', null)).toEqual({ p: null, asked: 'jidou' });
  });

  it('IDがなければ、前に開いていた制度。それもなければ出さない', () => {
    expect(applyTarget(programs, '', 'gyomu').p?.id).toBe('gyomu');
    expect(applyTarget(programs, '', null)).toEqual({ p: null, asked: '' });
  });
});

describe('マイページ：数の入力', () => {
  it('全角の数字も受け取り、数字だけを6けたまで残す', () => {
    expect(digitsOnly('１２')).toBe('12');
    expect(digitsOnly('3人')).toBe('3');
    expect(digitsOnly('-1')).toBe('1');
    expect(digitsOnly('1e3')).toBe('13');
    expect(digitsOnly('1234567')).toBe('123456');
    expect(digitsOnly('')).toBe('');
  });
});
