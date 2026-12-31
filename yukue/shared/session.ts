/**
 * 国会の会期と、その国会の法案。会期は、人が衆議院の「国会会期一覧」から写したもの（data/matters/curated.json の sessions。matters.json に入る）。
 * 画面（「政策の動き」とかんたん応答）と、AIのサーバーが、同じものを使う
 */
import type { DietSession, Matter } from './types.ts';

/** 法案の案件のID（gian:kaku-222-1）が言う、国会の回次。法案でなければ null */
export const billSession = (id: string): number | null => Number(/^gian:[a-z]+-(\d+)-\d+$/.exec(id)?.[1]) || null;

const KIND_NAMES = { 常会: '通常国会', 臨時会: '臨時国会', 特別会: '特別国会' } as const;
/** ふだんの呼び名：「臨時国会（第222回）」。種類が書かれていなければ「第222回国会」 */
export const sessionName = (s: Pick<DietSession, 'no' | 'kind'>): string => (s.kind ? `${KIND_NAMES[s.kind]}（第${s.no}回）` : `第${s.no}回国会`);
/** 国会の種類の、ふだんの呼び名（「常会」→「通常国会」） */
export const sessionKindName = (k: NonNullable<DietSession['kind']>): string => KIND_NAMES[k];

/** 成立した案件か（段階の並びに「成立」があり、そこまで着いている） */
export const hasPassed = (m: Pick<Matter, 'steps' | 'cur'>): boolean => {
  const at = m.steps.indexOf('成立');
  return at >= 0 && m.cur >= at;
};

/** 1つの国会と、そこでできた法律の数 */
export interface SessionLaws {
  session: DietSession;
  /** その国会の会期が、もう終わったか */
  closed: boolean;
  /** 記録にある法案のうち、成立したものの数 */
  laws: number;
  /** 記録にある法案の数 */
  bills: number;
}

/**
 * いちばん新しい国会のうち、もう始まっていて、記録に法案のあるもの。無ければ null（会期をまだ書いていない国会の法案だけが集まっているあいだも：
 * 前の国会のことを、いまの国会のように言わない）
 */
export function latestSession(sessions: readonly DietSession[] | undefined, matters: readonly Pick<Matter, 'id' | 'steps' | 'cur'>[], today: string): SessionLaws | null {
  const bills = matters.flatMap(m => {
    const no = billSession(m.id);
    return no ? [{ m, no }] : [];
  });
  const last = Math.max(0, ...bills.map(b => b.no));
  const session = (sessions ?? []).find(s => s.no === last);
  if (!session || session.from > today) return null;
  const own = bills.filter(b => b.no === last);
  return { session, closed: today > session.to, laws: own.filter(b => hasPassed(b.m)).length, bills: own.length };
}
