/**
 * 国会の会期と、その国会の法案。会期は、人が衆議院の「国会会期一覧」から写したもの（data/matters/curated.json の sessions。matters.json に入る）。
 * 画面（「政策の動き」とかんたん応答）と、AIのサーバーが、同じものを使う
 */
import type { DietSession, Matter } from './types.ts';

/** 法案の案件のID（gian:kaku-222-1）が言う、国会に出たときの回次。法案でなければ null。どの国会の法案として数えるかは、sessionOf */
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

/**
 * その法案を、いちばんあとに話し合った国会（成立したものは、成立した国会）の回次。前の国会から引き継いで話し合った法案は、IDの回次（国会に出たとき）より
 * あとの国会のもの：いちばんあとの出来事の日までに始まっていた、いちばん新しい国会。会期が書かれていない・あとの国会の出来事が無いなら、IDの回次。
 * 法案でなければ null
 */
export function sessionOf(m: Pick<Matter, 'id' | 'steps' | 'cur' | 'events'>, sessions: readonly DietSession[] | undefined): number | null {
  const own = billSession(m.id);
  if (!own) return null;
  const last = (list: readonly { date: string }[]): string => list.reduce((d, e) => (e.date > d ? e.date : d), '');
  // 公布は、国会が閉じたあとや、次の国会が始まったあとのこともある
  const enacted = hasPassed(m) ? m.events.filter(e => /成立$/.test(e.text)) : [];
  const at = last(enacted.length ? enacted : m.events.filter(e => !/公布/.test(e.text)));
  return Math.max(own, ...(sessions ?? []).filter(s => s.from <= at).map(s => s.no));
}

/** 1つの国会と、そこでできた法律の数 */
export interface SessionLaws {
  session: DietSession;
  /** その国会の会期が、もう終わったか */
  closed: boolean;
  /** 記録にある法案のうち、その国会で成立したものの数 */
  laws: number;
  /** その国会で話し合った法案の、記録にある数（前の国会から引き継いだものも） */
  bills: number;
}

/**
 * いちばん新しい国会のうち、もう始まっていて、記録に法案のあるもの。無ければ null（会期をまだ書いていない国会の法案だけが集まっているあいだも：
 * 前の国会のことを、いまの国会のように言わない）
 */
export function latestSession(sessions: readonly DietSession[] | undefined, matters: readonly Pick<Matter, 'id' | 'steps' | 'cur' | 'events'>[], today: string): SessionLaws | null {
  const bills = matters.flatMap(m => {
    const no = sessionOf(m, sessions);
    return no ? [{ m, no }] : [];
  });
  const last = Math.max(0, ...bills.map(b => b.no));
  const session = (sessions ?? []).find(s => s.no === last);
  if (!session || session.from > today) return null;
  const own = bills.filter(b => b.no === last);
  return { session, closed: today > session.to, laws: own.filter(b => hasPassed(b.m)).length, bills: own.length };
}
