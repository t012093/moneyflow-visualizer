import { describe, expect, it } from 'vitest';
import { program } from '../test/fixtures.ts';
import { newAppRecord } from '../lib/apply.ts';
import { readCount } from '../lib/ime.ts';
import { applyStepOf, applyTarget } from './ApplyView.tsx';
import { countNote, unreadCount } from '../components/ProfileForm.tsx';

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

  it('受付が終わった回（over）では、下書きのひな形がある制度でも「下書き」を出さず、その前の「そろえるもの」（前の記録・アドレスが指していても）', () => {
    expect(applyStepOf(WITH, 'jizoku-p/draft', rec(3), true)).toBe(1);
    expect(applyStepOf(WITH, 'jizoku-p', rec(2), true)).toBe(1);
    expect(applyStepOf(WITH, 'jizoku-p/submit', rec(2), true)).toBe(3);
    // 受付中なら、いままでどおり
    expect(applyStepOf(WITH, 'jizoku-p', rec(2), false)).toBe(2);
  });
});

describe('マイページ：数の入力', () => {
  it('全角の数字も受け取り、はじめの数字のまとまりだけを6けたまで残す（マイナスの数は残さない）', () => {
    expect(readCount('１２').digits).toBe('12');
    expect(readCount('3人').digits).toBe('3');
    // 前は数字を全部つないで、-1 を 1、1e3 を 13、1.5 を 15 にしていた
    expect(readCount('-1').digits).toBe('');
    expect(readCount('1e3').digits).toBe('1');
    expect(readCount('1.5').digits).toBe('1');
    expect(readCount('1,200').digits).toBe('1200');
    expect(readCount('1234567').digits).toBe('123456');
    expect(readCount('').digits).toBe('');
  });

  it('読めなかった字は、黙って落とさず1行で言う（読めた字だけなら何も言わない）', () => {
    expect(countNote(readCount('１２'), '従業員の数')).toBe('');
    expect(countNote(readCount('12人'), '従業員の数')).toBe('「人」は数字ではないので、読みませんでした。12 を保存しました。');
    expect(countNote(readCount('十二'), '従業員の数')).toBe('「十二」は数字ではないので、読めませんでした。従業員の数は、いまは空です。数字（例：12）で入れてください。');
    expect(countNote(readCount('1234567'), '従業員の数')).toBe('6けたまでなので、123456 を保存しました。');
    expect(countNote(readCount('従業員はだいたい十二人くらいです'), '従業員の数')).toBe('「従業員はだいたい十二…」は数字ではないので、読めませんでした。従業員の数は、いまは空です。数字（例：12）で入れてください。');
  });

  it('数を1つも読めなかったかどうか：空けただけの欄・読めた数があるときは、ちがう', () => {
    for (const x of ['abc', '十二', '-3', '－３', '人']) expect(unreadCount(readCount(x)), x).toBe(true);
    for (const x of ['', '  ', '12', '12人', '約1.5', '1,200', '1234567']) expect(unreadCount(readCount(x)), x).toBe(false);
  });

  it('小数・マイナス・けた区切り：読まなかったところと保存した数を言う。けた区切りのカンマは言わない', () => {
    expect(countNote(readCount('1.5'), '従業員の数')).toBe('小数点から先は読みませんでした。1 を保存しました。');
    expect(countNote(readCount('１．５'), '従業員の数')).toBe('小数点から先は読みませんでした。1 を保存しました。');
    expect(countNote(readCount('1e3'), '従業員の数')).toBe('「e」から先は読みませんでした。1 を保存しました。');
    expect(countNote(readCount('約1.5'), '従業員の数')).toBe('「約」は数字ではないので、読みませんでした。小数点から先は読みませんでした。1 を保存しました。');
    expect(countNote(readCount('-3'), '従業員の数')).toBe('マイナスの数は入れられません。従業員の数は、いまは空です。数字（例：12）で入れてください。');
    expect(countNote(readCount('－３'), '従業員の数')).toBe('マイナスの数は入れられません。従業員の数は、いまは空です。数字（例：12）で入れてください。');
    expect(countNote(readCount('1,200'), '従業員の数')).toBe('');
    expect(countNote(readCount('１，２００'), '従業員の数')).toBe('');
  });
});
