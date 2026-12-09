import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import { newAppRecord } from '../lib/apply.ts';
import { applyStepOf, applyTarget } from './ApplyView.tsx';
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

  it('段階つきのアドレス（#apply/制度/段階）でも、同じ制度', () => {
    expect(applyTarget(programs, 'jizoku-p/needs', 'gyomu').p?.id).toBe('jizoku-p');
    expect(applyTarget(programs, 'nope/needs', 'jizoku-p')).toEqual({ p: null, asked: 'nope' });
  });
});

describe('申請の準備：どの段階を出すか', () => {
  const draft = { q1: 'Q1', q1ph: '', q2: 'Q2', q2ph: '', parts: [{ id: 'gaiyo', name: '企業概要' }] };
  const WITH = { needs: [{ id: 'n', name: '書類', note: '' }], draft };
  const WITHOUT = { needs: [{ id: 'n', name: '書類', note: '' }], draft: null };
  const rec = (step: number) => ({ ...newAppRecord(), step });

  it('アドレスに段階があれば、それ（記録の段階より先）', () => {
    expect(applyStepOf(WITH, 'jizoku-p/draft', rec(3))).toBe(2);
    expect(applyStepOf(WITH, 'jizoku-p/check', rec(3))).toBe(0);
  });

  it('アドレスに段階がなければ、この端末の記録の段階。記録がなければ「対象の確認」（届いたアドレスは、そこから）', () => {
    expect(applyStepOf(WITH, 'jizoku-p', rec(1))).toBe(1);
    expect(applyStepOf(WITH, 'jizoku-p', undefined)).toBe(0);
    expect(applyStepOf(WITH, '', rec(3))).toBe(3);
  });

  it('下書きのひな形がない制度で「下書き」を指していたら（前の版の記録・アドレス）、その前の「そろえるもの」', () => {
    expect(applyStepOf(WITHOUT, 'shinmono/draft', undefined)).toBe(1);
    expect(applyStepOf(WITHOUT, 'shinmono', rec(2))).toBe(1);
    expect(applyStepOf(WITHOUT, 'shinmono/submit', rec(2))).toBe(3);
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
