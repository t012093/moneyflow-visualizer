/**
 * 「さがす」で使う型。どの種類のものも、同じ形の結果（SearchHit）にそろえて返す。
 * 画面は、この形だけを見ればよい（種類ごとの中身を知らなくてよい）。
 */
import type { DueView } from '../due.ts';
import type { Stage } from '../../types.ts';
import type { CallProgram, RowStage } from '../updates.ts';

/** さがす相手の種類。並びは、結果のまとまりを出す既定の順 */
export const SEARCH_KINDS = ['updates', 'matters', 'programs', 'budget', 'projects', 'payees', 'datasets'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const isSearchKind = (v: string | null | undefined): v is SearchKind => !!v && (SEARCH_KINDS as readonly string[]).includes(v);

/** 種類の呼び名（まとまりの見出し・絞り込みの丸いボタン） */
export const KIND_NAMES: Record<SearchKind, string> = {
  updates: '政策の動き',
  matters: '法案と予算の案件',
  programs: '制度・補助金',
  budget: '予算の項目',
  projects: '事業',
  payees: '支出先',
  datasets: '国のデータの目録'
};

/** 題の下の、はじめのことば（動きの種類、制度の受付の状態など） */
export interface HitBadge {
  text: string;
  /** 受付の状態（open：受付中／soon：これから／closed：終わった）。あれば太い字で出す */
  tone?: 'open' | 'soon' | 'closed';
}

/**
 * 1件の結果。kind・id・題・1行の説明・（あれば）金額か日付・行き先。
 * 行き先は、アプリの中なら「#画面/そのさき」、外のページなら https:// で始まる URL（新しいタブで開く）。
 */
export interface SearchHit {
  kind: SearchKind;
  id: string;
  title: string;
  /** 1行の説明（いつ・どこが・だれ向け など） */
  context: string;
  /** 比べるための金額（円）。0より大きいときだけ入る */
  yen?: number;
  /**
   * 画面に出す金額（数字と単位）。yen があるときだけ入りうる。無ければ画面は yen を yenParts で書く。
   * 予算の項目は、お金の流れと同じ決まり（lib/format.ts の amountParts：公表の金額を億円に四捨五入）で作り、どちらの画面でも同じ文字にする
   */
  amount?: { num: string; unit: string };
  /** 金額で比べる種類なのに金額が無いとき、金額の代わりに出す短い言い方（「当初予算なし」）。「0円」とは出さない */
  noYen?: string;
  /** 比べるための日付（YYYY-MM-DD） */
  date?: string;
  /**
   * date の意味。event：出来事の日／deadline：締切／updated：更新日／
   * last：記録のいちばん新しい出来事の日（いまの段階の日付が記録に無いとき。その段階の日として出さない：lib/updates.ts の undated）
   */
  dateRole?: 'event' | 'deadline' | 'updated' | 'last';
  /** 制度と補助金の、いつまで（lib/due.ts。締切の時刻・通年・受付終了も）。締切も受付のことばも無い補助金には無い */
  due?: DueView;
  /** 制度と補助金の、金額の言い方（「月1万〜3万円」「上限 100万円」。くらべる金額ではないので、線は付けない）。無いものは '' */
  amt?: string;
  /** 行の印（なければ出さない） */
  badge?: HitBadge;
  /**
   * 段階（法案と予算の案件と、段階のある政策の動き）：段階の数、着いた段階、いま立っているところ、いまの段階のことば
   * （lib/updates.ts の matterStage・updateStage。行の印は components/UpdateBits.tsx の StageMark）。段階の無いものには無い
   */
  stage?: RowStage;
  /**
   * 政策の動きのうち、公募・意見募集の段階にあるものの、段階と締切（法案と予算の案件は、いまの段階が公募・意見募集のとき、その段階の動きのもの）。
   * きょう受け付けているか・終わったかは、画面が描くときに、きょうの日付で決める
   * （lib/search/view.ts の hitContext。結果の形はデータを読んだときに1回だけ作るので）。
   * prog は、政策の動きの公募と同じ公募の、人が確かめた制度（lib/callProgram.ts。締切より前の手順の期限を、日付で言い足す）
   */
  call?: { stage: Stage; deadline?: string; prog?: CallProgram };
  /** 題をAIが書いた政策の動き、またはその動きから題を写した法案と予算の案件（題に「AI要約」の札を付ける） */
  ai?: boolean;
  /** 題は発表元のままで、要約と「何が変わる」などだけをAIが書いたもの（題には付けず、その文を抜き出したときに、文のあとに札：view.ts の aiExcerpt） */
  aiText?: boolean;
  /** 金額・日付・発表などのもとにした公式のページ（https のものだけ）。まとまりの下の「出典」に出す */
  source?: { name: string; url: string };
  href: string;
  /** 外のページ（新しいタブで開く） */
  external: boolean;
  /** 題にないことばが当たったときの、当たった所の前後（なければ undefined） */
  excerpt?: string;
  score: number;
  /** 名前がことばとぴったり同じ（法人番号・事業IDが同じときも） */
  exact: boolean;
}

/**
 * 検索の対象にする欄。並びの先頭は、かならず題。
 *   w：重み ／ name：「名前」として、ことば全体とぴったり同じか・ことばで始まるかを見る欄
 *   org：府省・機関の名前の欄。ことば全体とぴったり同じなら、その項目はみな同じ点数（BONUS.org）にし、種類を①の段階にする
 *   kana：カタカナだけのことば（「レジ」「パソコン」のような、物の名前）のときだけ見る欄。Doc.all には入れない
 *   ex：題や説明の行に出ない欄。ここに当たったら、当たった所を抜き出して見せる（label はその前に付ける呼び名）
 */
export interface FieldSpec {
  key: string;
  w: number;
  name?: boolean;
  org?: boolean;
  kana?: boolean;
  ex?: boolean;
  label?: string;
}

/** 重み。題に当たったものが、説明に当たったものより上に来るように */
export const W = {
  /** 題・名前 */
  title: 30,
  /** 別名・略称・正式な名前 */
  name: 20,
  /** 府省・機関・分類・地域・形式 */
  meta: 8,
  /** 説明・要約・対象 */
  text: 3
} as const;

/**
 * 名前がことばとぴったり同じときの加点、ことばで始まるときの加点。
 * org は、府省・機関の名前がことばとぴったり同じときの点数（加点ではなく、この点数にそろえる。名前の書き出しの加点より上、名前がぴったり同じものより下）
 */
export const BONUS = { exact: 1000, prefix: 300, org: 500 } as const;

/** さがしやすい形にそろえた1件 */
export interface Doc {
  /** 欄ごとの、そろえた文字列（FieldSpec と同じ並び。名前の欄は、複数の名前を改行でつないだもの） */
  f: readonly string[];
  /** 全部の欄（kana の欄は除く）をつないだもの（すべてのことばを含むかを、1回で見るため） */
  all: string;
  /** kana の欄をつないだもの（無ければ入れない） */
  kana?: string;
  /** 同じ点数のときの並び（大きいほど先。金額や日付） */
  rank: number;
  /** 直接当てる番号（法人番号・事業ID） */
  code?: string;
  /** 法案の議案のID（gian:shu-221-14）。ことばの中の議案の番号（「衆議院14号」）を、直接当てる */
  bill?: string;
  /** 人事・入札・会見などの定例の発表（ことわりがあるときだけ出す） */
  noise?: boolean;
}

/** 種類ごとの、さがしやすい形にそろえたもの（データを読んだときに1回だけ作る） */
export interface Corpus {
  kind: SearchKind;
  fields: readonly FieldSpec[];
  docs: readonly Doc[];
  /** i 番目の項目のもとの欄（抜き出しの表示に使う。FieldSpec と同じ並び） */
  raw: (i: number) => readonly string[];
  /** i 番目の項目を、結果の形にする（点数などはあとで入れる） */
  hit: (i: number) => Omit<SearchHit, 'score' | 'exact' | 'excerpt'>;
}

/**
 * 当たり方の強さ（種類を並べる順に使う）。
 *   2：名前、または府省・機関の名前が、ことばとぴったり同じものがある（法人番号・事業IDが当たったときも）
 *   1：題にすべてのことばを含むものがある
 *   0：説明や府省の名前などにだけ当たった（または、何も当たらない）
 */
export type Strength = 0 | 1 | 2;

/** 1つの種類の結果 */
export interface KindResult {
  kind: SearchKind;
  /** 当たった件数（定例の発表を出さないときは、それを除いた数） */
  total: number;
  /** 出さなかった定例の発表の件数 */
  hidden: number;
  /** 点数の高い順に、上から limit 件 */
  hits: SearchHit[];
  /** 当たったものの中に、名前がことばとぴったり同じものがある（それが点数でいちばん上に来る） */
  exact: boolean;
  /** 当たり方の強さ（Strength） */
  strength: Strength;
  /** 短いカタカナのことば（engine.ts の Query.short）でさがしたときだけ */
  short?: ShortFound;
}

/** 短いカタカナのことばが、どう当たったか */
export interface ShortFound {
  /** カタカナで、そのことばだけで書いてあるもの（「レジ」。「クレジット」の一部ではない）の件数。total のうちの数 */
  alone: number;
  /** alone ではなく、ひらがなの所に当たったものの件数。そのことば（「ごみ」）か、ほかのことばの中（「ひとり親」）かは、分からない */
  unsure: number;
  /** 長いことばの一部にだけ当たったものの件数（alone・unsure・inside を足すと total） */
  inside: number;
  /** 出さなかった定例の発表のうち、alone か unsure のものの件数 */
  hidden: number;
  /** ほかの行（hits の順）で、そのことばを一部に含む、長いことば（書いてあるまま。重ならないもの、SHORT_EXAMPLES 個まで） */
  longer: string[];
}

export interface SearchOptions {
  /** 種類ごとに返す件数（指定がなければ 5） */
  limits?: Partial<Record<SearchKind, number>>;
  /** 人事・入札・会見などの定例の発表も出す */
  noise?: boolean;
}
