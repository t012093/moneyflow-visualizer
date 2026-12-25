/**
 * かんたん応答：国の予算の額（お金の流れの数字）が、聞かれたことの答えになっているか。
 * 額の答え（money.ts）は、質問の中の予算の名前や分野のことばで当てる。名前のほかに何かを聞いていれば（「医療費控除はいくらから？」
 * 「年金の支給日は？」「所得税の確定申告はいつまで？」）、その分野の額は、聞かれたことの答えではない。
 * お金を聞くことば（SAID）と年度だけでできた質問か、残ったことばがあるかを見分ける。知らないことばは、読めなかったことばとして残す
 * （読めないのに額だけを答えると、聞かれたことの答えに見える）。
 */
import { foldText, holdsTerm } from '../../../shared/words.ts';
import { arabicYears, YEAR_WORDS } from './fiscal.ts';
import { HARD_CHAR, isKana, topicRun } from './topicWords.ts';

/** 質問の中の場所（予算の名前・分野のことば） */
interface Place {
  at: number;
  len: number;
}

/** 額・割合・内訳・増減・順位・年度を聞くことばと、たずねることば。どれも、額の答え（額・割合・前の年度からの増減・推移・内訳・説明）が答えている */
const SAID = new RegExp(
  [
    // お金の名前
    '予算[額案]?|歳[出入]|支出額?|金額|総額|合計|費用|経費|関係費|給付費|負担額?|税収額?|税金|財源|一般会計|当初|費|額|(?<![増減])税',
    '補正(?:予算)?(?:後|前|込み|分|を?(?:入れ|含め|含む|足し)[ぁ-ん]*)?',
    // いくら・どれくらい・割合・内訳
    'いくら(?:(?:に|で)(?:成立|決定|編成|決ま(?=[っり]))[ぁ-ん]*|ぐらい|くらい|ほど)?|どれ?(?:くらい|ぐらい|ほど)|どの(?:くらい|ぐらい|程度)|ど(?:れ|ん)だけ|(?:何|なん)(?:[兆億万]円?|円|倍|割|番目|位|年度?)|何[%％]|(?:何|なん)?パーセント',
    '規模|割合|比率|比重|内訳|内容|中身|詳細|概要|使いみち|使い道|使い方|使途|用途|項目|分野|種類|区分|関連|関係',
    // 使う・かける
    '(?:何に|なにに)?(?:使[わいうえおっ]|つか[わいうえおっ]|かけ(?=[るてたらま])|かかっ|充て|あて[るてら]|回(?:し|って)|出し|出てい|まかな|来[てる])[ぁ-ん]*',
    // 増えた・減った・くらべる・順位
    '(?:増え|増やし|増(?!税)[額加減]?|減[らっりる]|減(?!税)[額少]?|伸び|変化|推移|比べ|くらべ|比較|上が|下が|変わ|差|違い|ちがい)[ぁ-ん]*|過去(?:最[大高多小少低])?|最[大高多小少低]|前年度?比?|[0-9]+(?:倍|位)',
    '(?:一番|いちばん|最も|もっとも|とくに|特に)(?:に|で)?|(?:大き|多|少な|小さ|高|低|すご)[ぁ-ん]*|順(?:番|位)?|ランキング|トップ|上位|ベスト[0-9]*|どっち|どちら|ほう|方',
    // だれの・いつの
    '全体|全部|ぜんぶ|すべて|全て|国[民家]?|日本|政府|うち|中|なか|人口|[1一]人(?:当|あ)たり|家計',
    'いま|今|現在|現状|最近|最新|近年|昔|むかし|毎年|年間|年々|年ごと|年度?別|(?:ここ|この)?[0-9]+年間?|(?:年|の)は(?:いつ|何年)|年度?|これ(?:まで|から)|今後|まだ|もう|新し[いく]|新規|新たに|発行[ぁ-ん]*',
    // たずねることば
    '(?:教え|おしえ|知りた|見た|見せ|説明|調べ|解説|わかりやす|くわし|詳し|お願い)[ぁ-ん]*|ください|下さい|について|に関して|ところ|もの|こと|(?:どう|どこ|どれ|どの|どんな|何|なに|なん|だれ|誰)[ぁ-ん]*',
    '(?:とは|って|です|でし|だっ|だと|だけ|ある|あり|あっ|いる|いま|なる|なり|なっ|する|し[てたま]|され|られ|くれ|ほしい|欲しい|ちゃんと|本当|実際|ざっくり|だいたい|およそ)[ぁ-ん]*',
    '[のはがをにでとへもかやねよだ]|な(?!く[なす])|[^\\p{L}\\p{N}]'
  ].join('|'),
  'gu'
);
/** 理由を聞くことば。増減のわけは、データに無い */
const WHY = /なぜ|なんで|どうして|理由|原因|わけ(?=は|を|[?？]|$)/;

/** 気持ちや、よしあしを聞くことば。話題の名前ではないので、答えの頭で名指ししない */
const OPINION = /^(?:大丈夫|大変|心配|不安|必要|不要|妥当|適切|適正|十分|無駄|無理|反対|賛成)$/;

/** 国のお金を聞いていると分かることば（「予算」「国の」「防衛費」）。「医療費控除」「費用」の「費」は入れない */
const NATIONAL = /予算|支出|歳[出入]|財源|税収|(?:国|政府)[のがは]|兆|費(?![用税者]|控除)/;

/** 額の答えが読んでいないこと */
export interface MoneyLeft {
  /** 残ったことばのうち、話題になる語（「支給日」「確定申告」）。かなの入ったもの（「払う」「繰り下げる」）は入れない */
  words: string[];
  /** 予算の名前を一部に含む、別のもの（「医療費控除」「国民年金」「文部科学省」） */
  joined?: string;
  /** ほかに残ったことばがあるか（「払う」「いつから」） */
  other: boolean;
  /** わけを聞いているか */
  why: boolean;
  /** 国のお金を聞いていると分かるか */
  national: boolean;
}

/** 場所 p をふくむ、打ったままの語（漢字・カタカナ・英数字の続き） */
function runAt(q: string, { at, len }: Place): Place {
  let from = at;
  let to = at + len;
  while (from > 0 && HARD_CHAR.test(q[from - 1]!)) from--;
  while (to < q.length && HARD_CHAR.test(q[to]!)) to++;
  return { at: from, len: to - from };
}

/**
 * 質問 q のうち、使ったことば（places）とお金を聞くことばを除いて、残ったもの。何も残らなければ null。
 * 答えの文 text に出てくることば（「介護保険」「無利子奨学金」）は、答えている
 */
export function moneyLeft(q: string, places: readonly Place[], text: string): MoneyLeft | null {
  const body = foldText(text);
  const held = (w: string): boolean => holdsTerm(body, foldText(w));
  const blank = (s: string, p: Place): string => s.slice(0, p.at) + ' '.repeat(p.len) + s.slice(p.at + p.len);
  // 「使われているお金」の「お」を、動詞の終わりのかなに入れない
  const bare = (s: string): string => arabicYears(s.replace(/お金|おかね/g, ' ')).replace(YEAR_WORDS, ' ').replace(SAID, ' ').trim();
  const joined = places.map(p => ({ p, run: runAt(q, p) })).find(({ p, run }) => {
    const own = q.slice(run.at, run.at + run.len);
    // 名前のほかの部分も答えの文にあれば（「中小企業支援」の「支援」）、同じもののこと
    const more = bare(blank(q, p).slice(run.at, run.at + run.len));
    return more && own !== '防衛省' && !held(own) && !more.split(/\s+/).every(held);
  })?.run;
  const why = WHY.test(q);
  const rest = bare(places.reduce(blank, q.replace(WHY, s => ' '.repeat(s.length))));
  // 1字だけのかなは、ことばの切れはし
  const pieces = rest.split(/\s+/).filter(w => w && !(w.length === 1 && isKana(w.charCodeAt(0))) && !held(w));
  if (!pieces.length && !why) return null;
  const words = pieces.filter(w => topicRun(w) && [...w].every(c => HARD_CHAR.test(c)) && !OPINION.test(w));
  return {
    words,
    other: pieces.length > words.length,
    ...(joined ? { joined: q.slice(joined.at, joined.at + joined.len) } : {}),
    why,
    national: NATIONAL.test(q)
  };
}
