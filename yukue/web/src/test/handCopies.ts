import type { UpdateItem } from '../types.ts';

/**
 * 一覧（updates/latest.json）の、人が書いた動き（updates/curated.json）の写しが、人が書いたものから変わってよいところ
 * （collector の src/store.ts の liveHand）。実データのテスト（lib/updates.real.test.ts）と、その決まりのテスト（handCopies.test.ts）で使う。
 * - どの写しも、段階（stage）は、指している国会の議案の実際の経過に合わせてよい
 * - 人が書いた段階が議案の実際の経過より前のままの写しは、議案の文を出す。そうした写しの書き手の印（enriched）は議案のもの（rules か ai）で、
 *   人が書いた動きの印（どれも curated）とちがうので、印で見分ける。題・日付・説明・もとの題（originalTitle）は、議案のものでよい。
 *   人が前の状態を前提に書いた欄（何が変わる／だれに／いつから・変わること・金額・締切・資料とポイント）は、持たない
 * - ほかの欄（id・リンク・種類・分野・重要度・発表元・収集元・最初に見つけた日時など）は、人が書いたまま
 */

/** 議案の文を出す写しで、議案のものでよい欄（段階のほか） */
const BILL_TEXT = ['title', 'date', 'summary', 'enriched', 'originalTitle'] as const;
/** 議案の文を出す写しが持たない欄：人が、前の状態を前提に書いた・付けたもの */
const EARLIER_STATE = ['qa', 'changes', 'amount', 'deadline', 'points', 'pointsChecked', 'docs', 'docsChecked'] as const;

/** 写しが、議案の文を出しているか（書き手の印が、人が書いたものでない） */
export function showsBillText(copy: UpdateItem): boolean {
  return copy.enriched !== 'curated';
}

/**
 * 写し（copy）と人が書いた動き（hand）の、変わってはいけない欄だけを残した姿。got と want が同じなら、写しは決まりのとおり。
 * 議案の文を出す写しでは、前の状態を前提に書いた欄を、写しの側（got）にだけ残す（持っていれば、ちがいとして出る）
 */
export function handCopyView(hand: UpdateItem, copy: UpdateItem): { got: Record<string, unknown>; want: Record<string, unknown> } {
  const bill = showsBillText(copy);
  const drop = (item: UpdateItem, keys: readonly string[]): Record<string, unknown> =>
    Object.fromEntries(Object.entries(item).filter(([k]) => !keys.includes(k)));
  return {
    got: drop(copy, bill ? ['stage', ...BILL_TEXT] : ['stage']),
    want: drop(hand, bill ? ['stage', ...BILL_TEXT, ...EARLIER_STATE] : ['stage'])
  };
}
