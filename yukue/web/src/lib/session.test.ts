import { describe, expect, it } from 'vitest';
import { billSession, hasPassed, latestSession, sessionName, sessionOf } from '../../../shared/session.ts';

/** 国会の会期と、その国会の法案（shared/session.ts）。画面とAIのサーバーが同じものを使う */
const SESSIONS = [
  { no: 222, from: '2026-10-05', to: '2026-12-23' },
  { no: 221, from: '2026-02-18', to: '2026-07-25' }
];
const STEPS = ['国会審議', '成立', '公布', '施行'];
/** events は「日 段階 文」を | で並べたもの */
const bill = (id: string, cur: number, events = '') => ({
  id: `gian:${id}`,
  steps: STEPS,
  cur,
  events: events ? events.split('|').map(x => ({ date: x.split(' ')[0]!, at: Number(x.split(' ')[1]), text: x.split(' ').slice(2).join(' ') })) : []
});

describe('法案の国会', () => {
  it('回次は、案件のIDから。法案でなければ null', () => {
    expect(billSession('gian:kaku-222-1')).toBe(222);
    expect(billSession('gian:san-221-14')).toBe(221);
    expect(billSession('m:r9-budget')).toBeNull();
    expect(billSession('curated:vat')).toBeNull();
    expect(billSession('gian:kaku-222-1x')).toBeNull();
  });

  it('どの国会の法案か：前の国会から引き継いだ法案は、いちばんあとに話し合った国会のもの。成立したものは、成立した国会', () => {
    const at = (m: ReturnType<typeof bill>): number | null => sessionOf(m, SESSIONS);
    // 出したのは第221回。第222回で委員会に付託された・成立した・否決された
    expect(at(bill('shu-221-1', 0, '2026-04-02 0 提出|2026-10-05 0 衆議院の議院運営委員会に付託'))).toBe(222);
    expect(at(bill('shu-221-1', 1, '2026-04-02 0 提出|2026-11-06 0 衆議院で可決|2026-12-14 1 参議院で可決し、成立'))).toBe(222);
    expect(at(bill('shu-221-1', 0, '2026-04-02 0 提出|2026-12-14 0 参議院で否決'))).toBe(222);
    // 引き継いだが、まだ何も起きていない・出来事が1つも無い・前の国会のうちに終わった
    expect(at(bill('shu-221-1', 0, '2026-04-02 0 提出|2026-07-20 0 衆議院の議院運営委員会に付託'))).toBe(221);
    expect(at(bill('shu-221-28', 0))).toBe(221);
    // 成立は第221回。公布が、第222回の始まったあと（公布の日では数えない）
    expect(at(bill('kaku-221-5', 2, '2026-04-02 0 提出|2026-07-24 1 参議院で可決し、成立|2026-10-07 2 公布（法律第80号）'))).toBe(221);
    // 成立させた議決の日が記録に無い法律でも、公布の日では数えない
    expect(at(bill('kaku-221-6', 2, '2026-04-02 0 提出|2026-10-07 2 公布（法律第81号）'))).toBe(221);
    // 成立したあとの、ほかの出来事の日でも数えない
    expect(at(bill('kaku-221-7', 3, '2026-04-02 0 提出|2026-07-24 1 参議院で可決し、成立|2026-10-10 3 施行'))).toBe(221);
    // 国会が閉じているあいだの出来事は、その前の国会のもの。会期の並びの順には、よらない
    expect(at(bill('shu-221-1', 0, '2026-08-20 0 衆議院の議院運営委員会に付託'))).toBe(221);
    expect(at(bill('shu-221-1', 0, '2026-12-28 0 衆議院の議院運営委員会に付託'))).toBe(222);
    expect(sessionOf(bill('shu-220-1', 0, '2026-10-05 0 衆議院の議院運営委員会に付託'), [...SESSIONS].reverse())).toBe(222);
    // 会期が書かれていないとき
    expect(sessionOf(bill('shu-221-1', 0, '2026-10-05 0 衆議院の議院運営委員会に付託'), undefined)).toBe(221);
    // 出した国会より前の会期には、数えない。法案でなければ null
    expect(at(bill('kaku-222-1', 0, '2026-04-02 0 提出'))).toBe(222);
    expect(sessionOf({ ...bill('x', 0), id: 'm:r9-budget' }, SESSIONS)).toBeNull();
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

  it('前の国会から引き継いで、その国会で成立した法律と、話し合った法案も数える', () => {
    const over = [bill('shu-221-7', 1, '2026-04-02 0 提出|2026-12-14 1 参議院で可決し、成立'), bill('shu-221-1', 0, '2026-10-05 0 衆議院の議院運営委員会に付託')];
    expect(latestSession(SESSIONS, [...bills, ...over], '2026-12-24')).toMatchObject({ laws: 2, bills: 4 });
    // 引き継いだ法案の記録だけでも、その国会のこと
    expect(latestSession(SESSIONS, over, '2026-12-24')).toMatchObject({ session: { no: 222 }, laws: 1, bills: 2 });
  });

  it('会期の書かれていない国会の法案が集まったら null（前の国会を、いまの国会のように言わない）', () => {
    expect(latestSession(SESSIONS, [...bills, bill('kaku-223-1', 0)], '2027-02-01')).toBeNull();
    expect(latestSession(undefined, bills, '2026-12-24')).toBeNull();
    expect(latestSession(SESSIONS, [], '2026-12-24')).toBeNull();
    // まだ始まっていない国会のことも言わない
    expect(latestSession(SESSIONS, bills, '2026-10-04')).toBeNull();
  });
});
