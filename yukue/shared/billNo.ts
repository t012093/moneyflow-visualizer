/**
 * 議案の番号（「第221回国会・衆議院14号」）の、呼び名と、文の中の番号の読み方。番号は、国会ごとに、出した人（内閣・衆議院議員・参議院議員）ごとに付く。
 * 同じ題の法案がほかにもあるとき、画面と答えが、見分けられるように添える。画面（さがす・政策の動きの一覧）・かんたん応答・AIのサーバーが、同じものを使う
 */

/** 議案のID（gian:shu-221-14）の、出した人の字と、番号の呼び名 */
const HOUSE_WORD = { kaku: '内閣', shu: '衆議院', san: '参議院' } as const;
export type BillHouse = keyof typeof HOUSE_WORD;
const isHouse = (s: string | undefined): s is BillHouse => !!s && Object.hasOwn(HOUSE_WORD, s);

/** 番号の呼び名（「第221回国会・衆議院14号」「第222回国会・内閣8号」）。議案のIDでなければ '' */
export const billNo = (id: string): string => {
  const [, house, session, no] = /^gian:([a-z]+)-(\d+)-(\d+)$/.exec(id) ?? [];
  return isHouse(house) ? `第${session}回国会・${HOUSE_WORD[house]}${no}号` : '';
};

/** 文の中の番号1つ */
export interface BillNumber {
  /** 国会の回次。言っていなければ null（「衆議院14号」） */
  session: number | null;
  house: BillHouse;
  no: number;
  /** 文の中の場所 */
  from: number;
  to: number;
}

const HOUSE_ID: Readonly<Record<string, BillHouse>> = { 衆: 'shu', 参: 'san', 内: 'kaku', 閣: 'kaku' };
const BILL = '(?:法律?案|議案)';
/** 番号のあとに来たら、議案の番号ではない（「衆議院3号室」） */
const NOT_NO = '(?![館室棟車線機会])';
/** 「第221回国会・衆議院14号」「衆議院議員提出の法案第14号」「衆法14号」「閣法 第8号」。「内閣府令第3号」「衆議院予算委員会第3号」は、番号ではない */
const NUMBER = `(?:第?(\\d{1,3})回(?:国会|(?:通常|臨時|特別)国会|[常臨特][時別]?会)?の?[・、\\s]*)?(?:(衆|参)(?:議院|院|法)|(内)閣|(閣)法)(?:議員)?の?(?:提出)?の?${BILL}?[・、\\s]*の?第?(\\d{1,3})号${NOT_NO}`;
/** 続けて言った番号（「衆議院1号と14号」） */
const MORE = new RegExp(`^(?:と|や|、|・)\\s*第?(\\d{1,3})号${NOT_NO}`);

/** 文（数字とかっこを半角にそろえたもの：NFKC）の中の、議案の番号。書いてある順に */
export function billNumbersIn(text: string): BillNumber[] {
  const out: BillNumber[] = [];
  for (const m of text.matchAll(new RegExp(NUMBER, 'g'))) {
    let to = m.index + m[0].length;
    const said = { session: m[1] ? Number(m[1]) : null, house: HOUSE_ID[m[2] ?? m[3] ?? m[4]!]! };
    out.push({ ...said, no: Number(m[5]), from: m.index, to });
    for (let more = MORE.exec(text.slice(to)); more; more = MORE.exec(text.slice(to))) {
      out.push({ ...said, no: Number(more[1]), from: to, to: to + more[0].length });
      to += more[0].length;
    }
  }
  return out;
}

/** その番号の議案か（国会を言っていなければ、どの国会のものでも） */
export const isBillOf = (n: Pick<BillNumber, 'session' | 'house' | 'no'>, id: string): boolean => {
  const [, house, session, no] = /^gian:([a-z]+)-(\d+)-(\d+)$/.exec(id) ?? [];
  return house === n.house && Number(no) === n.no && (n.session === null || Number(session) === n.session);
};

/** 言われた番号の呼び名（国会を言っていなければ「衆議院14号」） */
export const numberWord = (n: Pick<BillNumber, 'session' | 'house' | 'no'>): string => `${n.session === null ? '' : `第${n.session}回国会・`}${HOUSE_WORD[n.house]}${n.no}号`;

/** さがすことばの中の番号と、それを除いた残りのことば（「政治資金規正法（衆議院14号）」→ 残りは「政治資金規正法」）。番号が無ければ null */
export function billWords(text: string): { numbers: BillNumber[]; rest: string } | null {
  const q = text.normalize('NFKC');
  const numbers = billNumbersIn(q);
  if (!numbers.length) return null;
  const rest = numbers.reduceRight((s, n) => `${s.slice(0, n.from)} | ${s.slice(n.to)}`, q);
  return {
    numbers,
    rest: rest
      .replace(new RegExp(`\\|\\s*(?:の?${BILL})?の?`, 'g'), ' ')
      .replace(/[「」『』()・、\s]+/g, ' ')
      .trim()
  };
}
