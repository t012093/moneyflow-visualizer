/**
 * 変わること（動きの changes）の、言い方とID。画面（政策の動き・さがす・「AIに聞く」）と、AIのサーバー（search・list_updates・get_update・
 * show_on_screen）が、同じものを使う。日付の書き方（きょうと年がちがうときだけ年を書く、など）は、使う側の dayText を day で受け取る
 */
import type { Change } from './types.ts';

/** 1つの動きに変わることがいくつもあるとき、2つ目からの行のID（「curated:taiko~2」）。1つ目は、動きのIDのまま */
export const rowKey = (u: { id: string }, i: number): string => (i ? `${u.id}~${i + 1}` : u.id);
/** 行のIDから、動きのID */
export const idOfKey = (key: string): string => key.replace(/~\d+$/, '');

/** その日だけのこと（投票日など）か：札が「決まった日」のもの */
const ONCE = '決まった日';
export const isOnce = (c: Pick<Change, 'label' | 'start'>): boolean => c.label === ONCE || !!c.start?.and;

/**
 * 札の意味を、文でも言わないと読みちがえるもの：「年3,000円から9,400円」（上乗せする額）、「14.1兆円」（追加する額）、「無料」（これから）、
 * 「上乗せを、なくす」（法律案がなくすのではなく、なくすことを国に求める）
 */
const LABEL_SAY: Readonly<Record<string, string>> = { 上乗せ: 'を上乗せ', 追加: 'を追加', これから: 'に', 国に求める: 'ことを、国に求める' };
/** 文の形で終わるもの（「ほかの人も使える」「かからない」「まとめる」）。「…からほかの人も使えるに」と続けると、読めない */
const CLAUSE = /[うくぐすつぬぶむるいただ]$/;
/** 前か後が、文の形のものか（「8%」のような額ではなく、「薬代の1〜3割を払う」） */
export const isClause = (c: Pick<Change, 'from' | 'to'>): boolean => CLAUSE.test(c.from ?? '') || CLAUSE.test(c.to);
/** 1行の文で言う、いくらから、いくらに：「8%から1%に」「年3,000円から9,400円を上乗せ」「無料に」「国の許可が要る区域をつくる」 */
export function changeSay(c: Pick<Change, 'from' | 'to' | 'label'>): string {
  if (!c.from) return c.to + (LABEL_SAY[c.label ?? ''] ?? '');
  // 「18歳から」が「…最初の4月から」に、「年収160万円まで」が「年収178万円まで」に、「40日以内」が「26日以後、40日以内」に、
  // 「…打ち上げるときだけ」が「…のせない打ち上げも対象」に変わるもの（どこからどこまでが、前と後のことばか、分かるように）
  if (/(?:から|まで|だけ)$|、/.test(c.from) || c.to.includes('、') || isClause(c)) return `「${c.from}」を「${c.to}」に`;
  return `${c.from}から${/日$/.test(c.from) ? '、' : ''}${c.to}に`;
}

/** その日の年度（1月から3月は、前の年度） */
const fiscalYear = (ymd: string): number => Number(ymd.slice(0, 4)) - (Number(ymd.slice(5, 7)) < 4 ? 1 : 0);

/**
 * 文の中で言う、始まる日：「2027年4月1日（木）から2029年3月31日（土）まで」「2027年4月から1年間」「2027年度から」「2026年度。2027年3月31日（水）まで」
 * 「2028年6月までに始まります」（その日を過ぎたら「…始まっています」）。日が決まっていなければ ''（startSay は、そのことを言う）
 */
export function startWords(c: Pick<Change, 'label' | 'start'>, day: (ymd: string) => string, today: string): string {
  const s = c.start;
  if (!s) return '';
  const till = s.until ? `${day(s.until)}まで` : '';
  if (s.on) {
    if (s.and) return `${day(s.on)}と、${day(s.and)}`;
    return isOnce(c) ? day(s.on) : `${day(s.on)}から${till}`;
  }
  const ym = /^(\d{4})-(\d{2})/.exec(s.month ?? s.by ?? '');
  if (ym) return `${ym[1]}年${Number(ym[2])}月${s.month ? `から${s.note ?? till}` : `までに${s.by! < today ? '始まっています' : '始まります'}`}`;
  if (s.fy === undefined) return '';
  // その年度のうちに終わるもの（補正予算）は、「…年度から」と言わない
  const rest = s.note ?? (s.until && fiscalYear(s.until) === s.fy ? till : '');
  return rest ? `${s.fy}年度。${rest}` : `${s.fy}年度から${till}`;
}

/** 始まる日の無いもの */
const NO_DAY: Readonly<Record<string, string>> = { 未定: '始まる日は、まだ決まっていません', 記載なし: '始まる日は、書かれていません' };
/** 始まる日。決まっていない・書かれていないなら、そのこと */
export const startSay = (c: Pick<Change, 'label' | 'start'>, day: (ymd: string) => string, today: string): string => startWords(c, day, today) || (NO_DAY[c.start?.none ?? ''] ?? '');
