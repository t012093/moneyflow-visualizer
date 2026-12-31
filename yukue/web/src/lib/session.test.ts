import { describe, expect, it } from 'vitest';
import { billSession, hasPassed, latestSession, sessionName } from '../../../shared/session.ts';

/** 国会の会期と、その国会の法案（shared/session.ts）。画面とAIのサーバーが同じものを使う */
const SESSIONS = [
  { no: 222, from: '2026-10-05', to: '2026-12-23' },
  { no: 221, from: '2026-02-18', to: '2026-07-25' }
];
const STEPS = ['国会審議', '成立', '公布', '施行'];
const bill = (id: string, cur: number) => ({ id: `gian:${id}`, steps: STEPS, cur });

describe('法案の国会', () => {
  it('回次は、案件のIDから。法案でなければ null', () => {
    expect(billSession('gian:kaku-222-1')).toBe(222);
    expect(billSession('gian:san-221-14')).toBe(221);
    expect(billSession('m:r9-budget')).toBeNull();
    expect(billSession('curated:vat')).toBeNull();
    expect(billSession('gian:kaku-222-1x')).toBeNull();
  });

  it('成立したかは、段階の並びの「成立」まで着いたか。「成立」の無い並びでは、成立したと言わない', () => {
    expect(hasPassed(bill('shu-222-3', 0))).toBe(false);
    expect(hasPassed(bill('shu-222-3', 1))).toBe(true);
    expect(hasPassed(bill('shu-222-3', 2))).toBe(true);
    expect(hasPassed({ steps: ['検討', '決定'], cur: 1 })).toBe(false);
  });
});

describe('国会の呼び名', () => {
  it('種類が書いてあれば、ふだんのことばで。無ければ、回次だけ', () => {
    expect(sessionName({ no: 222, kind: '臨時会' })).toBe('臨時国会（第222回）');
    expect(sessionName({ no: 220, kind: '常会' })).toBe('通常国会（第220回）');
    expect(sessionName({ no: 221, kind: '特別会' })).toBe('特別国会（第221回）');
    expect(sessionName({ no: 221 })).toBe('第221回国会');
  });
});

describe('いちばん新しい国会', () => {
  const bills = [bill('kaku-222-1', 2), bill('shu-222-8', 0), bill('kaku-221-5', 3)];

  it('法案の記録がある、いちばん新しい国会の、会期と、できた法律の数', () => {
    expect(latestSession(SESSIONS, bills, '2026-12-23')).toEqual({ session: SESSIONS[0], closed: false, laws: 1, bills: 2 });
    expect(latestSession(SESSIONS, bills, '2026-12-24')).toMatchObject({ closed: true });
  });

  it('会期の書かれていない国会の法案が集まったら null（前の国会を、いまの国会のように言わない）', () => {
    expect(latestSession(SESSIONS, [...bills, bill('kaku-223-1', 0)], '2027-02-01')).toBeNull();
    expect(latestSession(undefined, bills, '2026-12-24')).toBeNull();
    expect(latestSession(SESSIONS, [], '2026-12-24')).toBeNull();
    // まだ始まっていない国会のことも言わない
    expect(latestSession(SESSIONS, bills, '2026-10-04')).toBeNull();
  });
});
