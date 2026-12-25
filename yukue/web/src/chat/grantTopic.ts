/**
 * 話題で補助金を聞かれたときの答え（「省エネの補助金は？」「空き家の補助金はある？」「大阪府の補助金は？」）。かんたん応答（local.ts）の一部。
 *
 * 題や対象にそのことばが入っている補助金・助成金を、件数と名前で答える。見るのは、受付中の補助金（Jグランツ）の題と、このサイトで確かめた
 * 補助金・助成金（programs/curated.json）の名前と対象だけ。1件も無ければ、無いと言い、いくつの中を見たかを言う。
 * 話題を外した一覧や、話題とちがう補助金は、答えにしない。
 *
 * 読むのは、「<話題>の補助金」の形の1文だけ（readGrantTopic）。読み方のはっきりしない語が1つでもあれば読まない（null。これまでの答えのまま）：
 * 「今月締切の」「100万円以上の」「新しい家の」などを外して答えると、聞かれたこととちがう答えになる。
 * 人の立場や暮らしのこと（子育て・高齢者・病気・家賃など）も読まない：Jグランツの補助金は、事業者や団体が申し込むもので、その人がもらうお金ではない。
 */
import { areaParts, coresInTitle, inArea, isPartialArea, NATION, prefCore, PREFS, prefsOf, regionOf } from '../../../shared/regions.ts';
import { foldChars, foldText, strayAt, waysOf } from '../../../shared/words.ts';
import { fileUnsure } from '../data/fileState.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { dayText, farDeadline } from '../lib/dates.ts';
import { isOver, statusWord } from '../lib/find.ts';
import { fmtYen } from '../lib/format.ts';
import { areaLabel, filterJGrants, isListedGrant, jgrantPhase, SHUT_TEXT, type JGrantPhase } from '../lib/jgrants.ts';
import { isHttps } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, jgrantKey } from '../lib/watch.ts';
import type { JGrant, Program, SourceLink } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import { dueText, readDue, type Due } from './due.ts';
import { capOf, fitsSize, readSize, sizeText, type Size } from './size.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/* ---------- 質問を読む ---------- */

/** 読んだ話題 */
export interface GrantTopic {
  /** 別々に答える話題（「AIと半導体の補助金」なら2つ）。1つの話題の語は、どれも入っているものをさがす（「空き家の解体」） */
  topics: string[][];
  /** 地域（都道府県の名前・地方の名前・「全国」）。2つ以上なら、別々に答える（「大阪と奈良の補助金」）。言わなければ空 */
  places: string[];
  /** 話題と名詞をつなげて打った、名前のような言い方（「ものづくり補助金」）。「の」などが間にあれば '' */
  name: string;
  /** 話題も地域も言わずに、Jグランツの補助金を聞いている（「Jグランツの補助金は？」）。topics も places も空 */
  all?: boolean;
  /** 話題も地域も言わない質問（「補助金は？」「中小企業の補助金は？」）。ReadTools.bare のときだけ */
  bare?: boolean;
  /** 話題といっしょに聞かれた、補助金・助成金ではないお金の制度（「創業の融資と補助金は？」の「融資」） */
  kinds?: string[];
  /** さがすことばから外した立場（「中小企業が使える省エネの補助金」の「中小企業」） */
  stances?: string[];
}

/**
 * 補助金を聞く名詞。「給付金」「手当」「支援」「制度」は、人がもらうお金や、ほかの制度のことも言うので入れない
 * （「補助金制度」「補助金や助成金」は、ひとまとまりで読む）
 */
const NOUN = '(?:補助金|助成金|奨励金|支援金|補助|助成|公募)';
const NOUNS = new RegExp(`${NOUN}(?:(?:・|、|や|と|か)?${NOUN})*(?:制度)?`, 'g');
/** 補助金のあとに並べて聞かれた、ほかの種類のお金の制度（「IT導入補助金や融資は？」）。外して読み、種類（GrantTopic.kinds）として覚えておく */
const AND_KIND = new RegExp(`(${NOUNS.source})(?:・|、|や|と|か)(融資|貸付金?|ローン|給付金|手当|減税|控除|減免)(?=は|が|を|も|って|[\\s、]|$)`);
/** 話題の区切りになる、前の名詞（「省エネの補助金と空き家の補助金は？」の「補助金と」） */
const NOUNS_AND = new RegExp(`${NOUNS.source}(?:とか|と|や|か|も)?`, 'g');

/** たずねることばの終わり（「ありますか」の「か」、「あるんですか」の「んですか」など） */
const ASKS = '(?:です|なの|の)?(?:か|かな|かしら|でしょうか|んですか|んでしょうか|っけ|よね|の)?';
/** できる・受けられる・募集している、の言い方 */
const CAN =
  '(?:ある|あります|ございます|ない|ありません|出る|出ます|出てる|出ている|出ています|使える|使えます|もらえる|もらえます|受けられる|受けられます|利用できる|利用できます|申請できる|申請できます|応募できる|応募できます|申し?込める|申し?込めます|募集中|受付中|募集している|募集しています|受け付けている|受け付けています)';
/** 締切の近いものを聞く言い方（「締切が近い」「いちばん締切が迫っている」）。どの答えも、締切の近い順に並べる */
const SOONEST =
  '(?:いちばん|一番|最も|もっとも)?(?:締め?切り?|しめきり|〆切り?|期限)(?:が|の|は)?(?:いちばん|一番|最も|もっとも)?(?:近い|近く|迫った|迫っている|迫ってる|せまった|せまっている)';
/** 名詞のあとが、このどれかなら、「その補助金はあるか・どれか・いつまでか・いくらか」を聞いている。ほか（「はどうなった？」「の予算は？」「との違いは？」）は読まない */
const TAIL = new RegExp(
  `^(?:って|とか|など)?(?:は|が|を|も|なら)?[、\\s]*(?:${[
    `(?:何か|なにか|いま|今|現在|まだ)?${CAN}${ASKS}`,
    `(?:何|なに|どれ|どんなもの|どんなの|どんな補助金|どんな助成金|どういうもの|いくつ|何件)(?:が|は)?${CAN}?${ASKS}`,
    '(?:について|に関して)?(?:教えて|おしえて|知りたい|見たい|見せて|探して|さがして|調べて|一覧)(?:ください|下さい|ほしい|欲しい|いる|います|くれる|くれますか|もらえる|もらえますか|いただけますか)?(?:です|のですが|んですが|んですけど|んだけど)?',
    '(?:あれば|あったら)(?:教えて|おしえて|知りたい|見せて)(?:ください|下さい|ほしい|欲しい|です)?',
    '(?:ほしい|欲しい|使いたい|受けたい|もらいたい|利用したい|活用したい|申請したい)(?:です|のですが|んですが|んですけど|んだけど)?',
    `の?(?:締め?切り?|しめきり|申請期限|期限|募集期間|受付期間)(?:は|って)?(?:いつ(?:まで)?)?${ASKS}`,
    // 「補助金で締切が近いのは？」「補助金のうち、締切が迫っているものは？」
    `(?:の(?:中|なか|うち)?)?(?:で|に|から)?[、\\s]*${SOONEST}(?:の|もの|やつ|順|順番)?(?:は|を|に|で)?[、\\s]*(?:どれ|何|なに)?(?:教えて|おしえて|見せて|並べて)?(?:ください|下さい)?${ASKS}`,
    `いつまで${CAN}?${ASKS}`,
    `の?(?:上限額?|金額|補助額)(?:は|って)?(?:いくら(?:まで)?)?${ASKS}`,
    `いくら(?:まで)?${CAN}?${ASKS}`,
    'の?(?:一覧|情報|募集|リスト)(?:は|を)?(?:教えて|見せて)?(?:ください|下さい)?'
  ].join('|')})?$`
);

/** 「省エネの補助金について」。公募の題（「…事業の公募について」）を打ったものは、話題と読まない */
const ABOUT = /^(?:について|に関して)$/;
/** 名詞を先に打ったもの（「補助金 省エネ」「愛知 補助金 創業」「補助金：空き家」「使える補助金 埼玉県」「募集中の補助金を教えて 新潟県」）。話題を前にして読む */
const NOUN_FIRST = /^(.*?)(補助金|助成金|奨励金|支援金)(?:(?:を|は|って)?(?:教えて|おしえて|探して|さがして|ある|ありますか))?(?:\s*[:?]\s*|\s+)(\S.*)$/;
/** 名詞のあとで話題を言うもの（「補助金で省エネのものは？」「補助金のうち、太陽光のものを教えて」） */
const OF_NOUN = new RegExp(`(補助金|助成金|奨励金|支援金)(?:で|の(?:中|なか|うち)(?:で|に|から)?)[、\\s]*(.+?)(?:の?(?:もの|やつ|制度)|の)(?=(?:は|が|を|って|も)?[、\\s]*(?:ある|あります|ない|ありません|教えて|おしえて|どれ|何|なに|です)?${ASKS}[?？。\\s]*$)`);
/** 話題を、名詞の前に出す（「省エネの補助金は？」）。そうでない質問は、そのまま */
const nounLast = (question: string): string => question.replace(OF_NOUN, '$2の$1');
/** 話しはじめのことば（「えっと…」「あのー」「すみません、」「質問：」） */
const OPENER = /^(?:(?:えーっ?と|えっとー?|ええっ?と|えー|あのー|あのう|あとは)[、,…‥\s]*|質問\s*:\s*|(?:あの|すみません|すいません|ところで|じゃあ|では|あと|ちなみに|それと|そういえば|ねえ|ねぇ)[、,…‥\s]+)/;
/** 漢字とカタカナ（語の続きになる字） */
const HARD = '[一-龥々ァ-ヶー]';
/** することの言い方のあと（「…するとき」の「とき」、「…したい人の」の「人の」）。語の一部（「活用する人材」「導入する人工呼吸器」）は入れない */
const WHEN = `(?:とき|ため|(?:時|場合|人|方|会社|企業)(?!${HARD}))?(?:の|に|が|は)?[、\\s]*`;
/** 「の」の入った、1つの語（「年収の壁」） */
const INCOME_WALL = '年収の壁';
/**
 * 話題を読む前に、上から順に当てる読みかえ：話題ではない前置きを外し、することの言い方（「店を継ぐときの」）を、題に書いてあることば（「事業承継」）に直す
 */
const REREAD: readonly (readonly [RegExp, string | ((all: string, ...parts: (string | undefined)[]) => string)])[] = [
  // 自分のことを言う前置き（「うちの会社で使える」「自分で」「私の店の」）。だれが使うかを言うだけ。「うちの工場の」の「工場」は、話題
  [/^(?:うち|わたし|私|自分|ぼく|僕|おれ|俺)(?:たち|達)?(?:の(?:会社|お?店|事業所|ところ|とこ))?(?:でも|で|が|の|は|も|に)/, ''],
  // どこと言わない「地域の」（「地域のお祭りの補助金」）。「地域の補助金」だけなら、そのまま（どこかを聞きかえす）
  [/^(?:この)?(?:地域|地元|まち)(?:の|で)(?=.)/, ''],
  // 載っている所（「このサイトにある」「Jグランツに載っている」）と、募集していること（答えるのは、いつも受付中のもの）
  [/このサイト(?:に(?:ある|載っている|載ってる)|の)|^サイトに(?:ある|載っている|載ってる)/g, ' '],
  [/(Jグランツ|jGrants)に(?:ある|載っている|載ってる|出ている|出てる)/gi, '$1 '],
  [/(?:国(?:が|で))?(?:いま|今|現在)?(?:(?:募集|公募|受付)してい?る|受け?付けてい?る|やってい?る)/g, ' '],
  // 「対象が東京都の」
  [/対象が(?=[^、。\s])/g, ''],
  // 締切の近いこと（「締切が近い大阪府の補助金」「もうすぐ締切の省エネの補助金」）。どの答えも、締切の近い順
  [
    new RegExp(`(?:もうすぐ|まもなく|そろそろ)?${SOONEST}(?:順に|順で|順の|ものから)?|(?:もうすぐ|まもなく|そろそろ)(?:締め?切り?|しめきり)(?:られる|になる|を迎える|の)|締め?切り?間近の?`, 'g'),
    ' '
  ],
  // はじめて事業を始めること（「これから起業する人の」「創業したばかりの会社が」）
  [/(?:これから|今から|初めて|はじめて|新しく|新たに)(?=(?:起業|創業|開業|独立))/g, ''],
  [new RegExp(`(起業|創業|開業|独立)した(?!い)(?:ばかり)?の?(?:(?:会社|人|企業|お?店|事業者)(?!${HARD}))?(?:が|で|の)?`, 'g'), ' $1 '],
  // 資格を取る（取らせる）こと。「資格」だけでは、申し込める条件のことも言うので、題にある「資格取得」でさがす
  [new RegExp(`資格を(?:取る|取りたい|取らせる|取らせたい|とる|とりたい|とらせる|とらせたい|取得する|取得したい|取得させる|取得させたい)${WHEN}`, 'g'), ' 資格取得 '],
  // 社員に何かをさせるとき（「社員に研修を受けさせる」）の「社員に」。話題は、させることのほう
  [/(?:社員|従業員|職員|スタッフ|部下)に(?=[^、。]*(?:させる|させたい|せる|せたい))/g, ''],
  // 事業を継ぐこと
  [
    new RegExp(
      `(?:(?:親|父|母|家族|先代|他人|第三者)(?:の|から))?(?:お?店|店舗|会社|事業|家業|商売|工場)を(?:継ぐ|継ぎたい|つぐ|引き?継ぐ|引き?継ぎたい|受け?継ぐ|受け?継ぎたい|継がせる|継がせたい|継いだ|引き?継いだ|譲る|譲りたい|ゆずる)${WHEN}`,
      'g'
    ),
    ' 事業承継 '
  ],
  // 人を雇うこと（「人を雇うとき」「社員を増やすための」）。だれを雇うかを言えば、「障がい者雇用」か、「デザイナー 雇用」
  [
    new RegExp(
      `(?:(人|人手|人材|社員|正社員|従業員|職員|スタッフ|パート|アルバイト)を(?:新しく|新たに)?(?:雇う|雇いたい|雇ったら|雇い入れる|採用する|採用したい|採用したら|増やす|増やしたい|増やしたら)|(障がい者|(?<!${HARD})[^\\s、。をがはにでのも]{2,20})を(?:新しく|新たに)?(?:雇う|雇いたい|雇ったら|雇い入れる|採用する|採用したい|採用したら))${WHEN}`,
      'g'
    ),
    (_, anyone, who = '') => (anyone ? ' 雇用 ' : isPerson(who) ? ` ${who}雇用 ` : ` ${who} 雇用 `)
  ],
  // 奨学金を返すこと（「奨学金の返済を会社で肩代わりする」）。学生がもらう奨学金とは別で、題には「奨学金返還支援」とある
  [
    new RegExp(`奨学金(?:の|を)?(?:返還|返済|返す)(?:の?(?:支援|補助|助成|肩代わり))?(?:を(?:会社(?:で|が))?(?:支援|補助|助成|援助|肩代わり)(?:する|したい|した|している|してくれる|してもらえる))?${WHEN}`, 'g'),
    ' 奨学金返還 '
  ],
  // 「奨学金を会社が返してあげると」「奨学金を肩代わりする会社の」
  [
    new RegExp(
      `奨学金(?:の(?:返還|返済))?を(?:(?:会社|企業|勤め先|職場)(?:が|で)(?:代わりに|かわりに)?(?:返|肩代わり|負担|払|支払)|(?:代わりに|かわりに)?(?:肩代わり|返)[ぁ-ん]*(?:会社|企業|事業者))[ぁ-ん]*`,
      'g'
    ),
    ' 奨学金返還 '
  ],
  // 海外に売ること・出ていくこと（「海外に売りたいとき」「外国へ進出する」）
  [/(?:海外|外国)(?:に|へ|で|にも)(?:売|販売|輸出|進出|展開|出店|広げ)[ぁ-ん]*(?:とき|ため|場合)?(?:の|に|は)?/g, ' 海外展開 '],
  // 建物を壊すこと
  [new RegExp(`を(?:取り?壊す|取り?壊したい|壊す|壊したい|壊したら|こわす|こわしたい|解体する|解体したい|解体したら)${WHEN}`, 'g'), ' 解体 '],
  // 「年収の壁」。額だけで言う「130万円の壁」も、同じこと
  [/(?:年収)?[\d.]+万円?の壁|年収の壁/g, ` ${INCOME_WALL} `]
];
/** 話題のあとの言い方（「に関する」「のための」「向けの」「に使える」「を買うときの」）。空白にして、語の切れ目にする */
const LINKS: readonly RegExp[] = [
  // 「起業したいんだけど補助金ない？」
  /(?:(?:ん|の)(?:だ|です))?(?:けれども|けれど|けど)[、\s]*$|(?:ん|の)ですが[、\s]*$/g,
  // 「蓄電池つけたいんだけど補助金ある？」「省エネだと補助金ある？」（助詞を言わない話しことば）
  /(?<=[\p{Script=Han}\p{Script=Katakana}ー])(?:つけたい|付けたい|買いたい|入れたい|建てたい|直したい|始めたい|作りたい|借りたい|替えたい|変えたい)\s*$/gu,
  /(?:だと|だったら)[、\s]*$/g,
  /における|においての/g,
  // 「東京都が対象の」「省エネを対象とした」「東京だけの」
  /(?:が|を|も)対象(?:の|に(?:した|する|している|なっている)|と(?:した|する|している|なる|なっている))|だけの/g,
  // 「事業を始めるとき」「会社を作りたい人」は、下で「創業」に読みかえてある
  /(?:に|と)(?:関する|関係する|関連する|関わる|対する|向けた|ついての|かかる)/g,
  /の(?:ため|為)(?:の|に)?/g,
  /(?:向け|むけ)の?/g,
  /(?:に|が|で|は|も)?(?:いま|今|すぐ)?(?:使える|使えそうな|利用できる|活用できる|申請できる|応募できる|申し?込める|受けられる|もらえる|対象になる)/g,
  new RegExp(
    `(?:を|が|に|へ)(?:${[
      '買う|買いたい|買ったら|買い?替える|買い?替えたい|買い?替えたら|入れる|入れたい|入れたら|入れ替える|入れ替えたい|取り?替える|取り?替えたい|取り?替えたら',
      '切り?替える|切り?替えたい|切り?替えたら|替える|替えたい|替えたら|変える|変えたい|変えたら|付ける|つける|つけたい|つけたら|建てる|建てたい|建てたら|建て替える|建て替えたい',
      '直す|直したい|直したら|開く|開きたい|始める|始めたい|始めたら|作る|作りたい|作ったら|出す|出したい|広げる|広げたい|増やす|増やしたい|減らす|減らしたい|減らしたら',
      '雇う|雇いたい|受け入れる|受け入れたい|借りる|借りたい|借りたら|取る|取りたい|取ったら|取らせる|取らせたい|受けさせる|受けさせたい'
    ].join('|')})${WHEN}`,
    'g'
  ),
  new RegExp(`を?(?:する|したい|したら|した|している)${WHEN}`, 'g')
];
/** 事業を始める、の言い方。題に書いてあることば（創業・起業・開業）でさがす */
const STARTING =
  /(?:新しく|新しい|新たに|新たな)?(?:事業|商売|ビジネス|会社|法人)を(?:始める|始めたい|はじめる|はじめたい|立ち上げる|立ち上げたい|起こす|起こしたい|興す|作る|作りたい|つくる|つくりたい|設立する|設立したい)(?:とき|時|ため|場合|人|方)?(?:の|に|が)?/g;
/** 店を開く、の言い方。開くものと「開業」を、1つの話題の2つの語にする（「お店を開くとき」→「お店 開業」） */
const OPENING =
  /((?:お店|店|カフェ|レストラン|サロン|ホテル|クリニック|教室|塾|旅館|民宿|農園|[\p{Script=Han}\p{Script=Katakana}ー]+(?:店|屋|室|院|診療所|塾|教室)))を(?:開く|開きたい|開ける|開けたい|始める|始めたい|はじめる|はじめたい|出す|出したい|開業する|開業したい|開店する|開店したい|オープンする|オープンしたい)(?:とき|時|ため|場合|人|方)?(?:の|に|が)?/gu;
/** 語の切れ目の記号。中点と読点は、別の話題の区切り（「AI・半導体」） */
const EDGE = /[\s「」『』（）()【】［］[\]"“”…‥→⇒]/;
const OR_MARK = /[・、,，/／]/;
/** 語の字（漢字・カタカナ・英数字）。ほかの記号（「R&D」「e-Tax」）が入っていれば読まない */
const LETTERS = /^[\p{Script=Han}\p{Script=Katakana}ー々〆ヶa-zA-Z0-9]+$/u;
/** 語のあとの、ちょうど助詞のかな。「と」「や」「か」は、別の話題の区切り */
const PARTICLE = /^(?:の|は|が|を|に|へ|と|や|か|で|も|への|での|では|には|とか|とかの|とかで|とかに|などの|からの)$/;
const OR_WORD = /^(?:と|や|か|とか)$/;
/** 送りがな：語の中や終わりのかな（空き家・働き方改革・賃上げ・子ども食堂・障がい者・引っ越し）。言い切りの形（使う・困る・働く）は入れない */
const OKURI = /^(?:き|ぎ|し|じ|ち|み|び|り|い|け|げ|え|せ|て|ね|べ|め|れ|っ|がい|ども|づくり|きこもり|まもり)$/;
/** 「い」のつく、ようすのことば（古い家・若い人・高い機械）は、話題の語ではない */
const ADJECTIVE = /[古若高安良悪広狭寒暑長短重軽強弱多近遠早速深浅太細固甘辛]$/;
/** かなだけの話題 */
const KANA_WORD = /^(?:ものづくり|まちづくり|まちおこし|がん|ごみ|いじめ|くるま|すまい|きのこ|りんご|みかん|ぶどう|いちご|いのしし)$/;
/** かなで始まる語のはじめ（お米・ひとり親・ふるさと納税・さいたま市） */
const KANA_HEAD = /^(?:お|ご|あと|ひとり|ふるさと|がん|うつ|ごみ|いじめ|ものづくり|まちづくり|こども|さいたま|つくば|いわき|うるま|むつ|みやま|うきは|さくら|にかほ|つがる|たつの|ひたちなか|みどり)$/;
/** かなの入った市区町村の名前（「いわき市」「南あわじ市」）。かなのところで切らずに、1つの語として読む */
const KANA_TOWN =
  '(?:(?:いわき|さいたま|つくば|つくばみらい|ひたちなか|かすみがうら|むつ|つがる|にかほ|さくら|みどり|ふじみ野|いすみ|あきる野|かほく|あわら|いなべ|あま|みよし|南あわじ|たつの|さぬき|東かがわ|うきは|みやま|えびの|いちき串木野|南さつま|うるま)市|(?:せたな|むかわ|えりも|新ひだか|おいらせ|みなかみ|ときがわ|おおい|かつらぎ|みなべ|すさみ|つるぎ|東みよし|まんのう|いの|みやこ|みやき|あさぎり|さつま)町)';
const IS_KANA_TOWN = new RegExp(`^${KANA_TOWN}$`);
/** かなの続き、かなでない字の続き、かなの入った市区町村の名前と「年収の壁」 */
const RUNS = new RegExp(`${KANA_TOWN}|${INCOME_WALL}|[ぁ-ゖ]+|(?:(?!${KANA_TOWN}|${INCOME_WALL})[^ぁ-ゖ])+`, 'gu');
/** 話題の前に置くだけのことば */
const FILLER = /^(?:いま|まだ|どんな|なにか|とくに|もっと|ほかに)$/;

/** 立場：Jグランツの補助金は、どれも事業者や団体が申し込むものなので、話題のほかに言われても、さがすことばにしない。その会社で働く人（「社員の研修の」「従業員が使う」）も */
const STANCE = /^(?:社員|従業員|職員|スタッフ|部下|中小企業|中小企業者|小規模事業者|小規模企業|零細企業|事業者|企業|会社|法人|個人事業主|フリーランス|自営業|自営業者|NPO|NPO法人|団体|自社|当社|弊社)$/i;
/** そのうち、会社や事業者ではない立場（対象になる補助金が、限られることがある） */
const SOME_ONLY = /^(?:個人事業主|フリーランス|自営業者?|NPO(?:法人)?|団体)$/i;
/** Jグランツの名前。話題や地域といっしょに言われたら、外しても同じ（いつも見ている） */
const JGRANTS = /^(?:Jグランツ|jGrants)$/i;
/** 外しても、聞かれたことが変わらない語（受付中のものを答えるので、「いま」「今年度の」も同じ） */
const DROP = /^(?:今|現在|最新|最近|今年|今年度|(?:今|現在)?(?:受付中|募集中|公募中)|人気|主|補助金|助成金|支援金|奨励金|補助|助成|公募|支援|支援策|制度|情報|一覧)$/;
/** することや費用の言い方。ほかの語があれば、さがすことばにしない（「太陽光パネルの設置の補助金」）。これだけなら話題（「設備の補助金」） */
const DOING = /^(?:導入|購入|設置|整備|活用|利用|実施|取得|交換|更新|工事|費用|経費|対策|対応|促進|推進|事業|設備|機器|投資|設備投資)$/;
/** 人の立場と暮らしのこと。これだけで聞かれたら読まない（「高齢者受入れ」「障害者雇用」のように、ほかの語とつながれば話題） */
const PERSON =
  /^(?:子|子育て|子育て世帯|子育て家庭|子ども|こども|子供|子供たち|児童|家庭|世帯|家族|親|ひとり親|ひとり親家庭|ひとり親世帯|一人親|母子|父子|母子家庭|父子家庭|出産|妊娠|妊婦|育児|育休|産休|産後|結婚|離婚|新婚|高齢者|老人|お年寄り|シニア|年金|年金生活者|学生|大学生|高校生|中学生|小学生|留学生|若者|女性|男性|主婦|主夫|障害者|障がい者|障害|障がい|外国人|病気|難病|失業|失業者|無職|求職者|生活困窮者|低所得|低所得者|低所得世帯|非課税世帯|生活保護|引きこもり|不登校|不妊|不妊治療|医療費|家賃|学費|授業料|奨学金|保育料|給食費|食費|生活費|会社員|正社員|パート|アルバイト|派遣社員|労働者|個人|自分|被災者|移住|移住者|留学|就職|転職|副業|引っ越し|住民|市民|国民)$/;
/** 「子育て支援」「高齢者対策」「大阪府民」も、人の立場のこと */
const isPerson = (w: string): boolean => PERSON.test(w) || PERSON.test(w.replace(/(?:支援|対策|関係|関連)$/, '')) || /[都道府県市区町村]民$/.test(w);
/** どこか分からない地域（地方の名前は、placed が地域として読む） */
const SOMEWHERE = /^(?:地方|地元|国内|府内|県内|市内|町内|村内|区内)$/;
/**
 * 時・手続き・ようすを言う、かなまじりの語（「年明け」「年度初め」「受け付け」「狙い目」）と、読み取れなかった締切の日（「給料日締切」。
 * 読めるものは due.ts）。話題ではないので読まない（かなの無い語は topicWords.ts の NOT_TOPIC）
 */
const NOT_KANA_TOPIC = /(?:明け|始め|初め|終わり|過ぎ|締め?切り?)$|^(?:手続き|受け付け|受付け|申し込み|申込み|締め切り|締切り|問い合わせ|取り組み|狙い目|再開|再募集)$/;
/** 出し方や人数・年数の条件（「先着順」「後払い」「業種別」「従業員5人」「設立3年」）。題には書いていないので読まない */
const HOW =
  /^(?:先着順?|抽選|定額|定率|全額|満額|半額|審査なし|無審査)$|払い$|(?:業種|業界|業態|地域|都道府県|市町村|県|年代|年齢|目的|金額|規模|分野|種類|対象|対象者|省庁)別$|\d(?:人|名|年|歳|社)(?:以上|以下|以内|未満|超|程度|目)?$/;
/** 「大阪以外」「東京近郊」「駅周辺」：外したものや、決まりのないあたりを言うので読まない */
const AROUND = /.(?:以外|近郊|周辺|近辺|方面|限定|中心)$/;
/**
 * 補助金・助成金ではない、お金の制度の名前。題のことばとして数えると、聞かれたこととちがう答えになる（「融資の補助金」）。
 * 話題といっしょに言われたら（「創業の融資と補助金は？」）、その種類の制度があるかも答える。右は、確かめた制度の種類（Program.kind）
 */
const OTHER_KINDS: readonly (readonly [RegExp, RegExp])[] = [
  [/^(?:融資|貸付|貸付金|ローン)$/, /融資|貸付/],
  [/^(?:給付金|手当)$/, /給付|手当/],
  [/^(?:減税|控除|免除|減免)$/, /減税|控除|免除|減免/]
];
const kindOf = (w: string): RegExp | undefined => OTHER_KINDS.find(([asked]) => asked.test(w))?.[1];
/** 公募は公募でも、お金ではないもの（「意見の公募」「委員の公募」） */
const NOT_A_CALL = /(?:意見|委員|職員|教員|校長|管理者|モニター|作品|論文|名称|愛称|ロゴ)の?$/;
/** これだけでは、どの補助金のことも言う語（「事業の補助金」「補助事業の公募」） */
const ANY_WORK = /^(?:補助)?事業$/;
/** 府省や機関の名前。題や対象には書いていないので読まない（担当でさがすのは、さがすの画面） */
const OFFICE = /(?:[^\s]省|庁|内閣府|省庁|役所|役場|公庫|機構)$/;

/** かなの続きから、語の続き（送りがな）と、そのあとの助詞を分ける（賃上げ＋の、子ども＋と）。分けられなければ null */
function okuriAnd(kana: string, before: string): { stem: string; particle: string } | null {
  if (PARTICLE.test(kana)) return { stem: '', particle: kana };
  for (let i = kana.length; i > 0; i--) {
    const stem = kana.slice(0, i);
    const particle = kana.slice(i);
    if (OKURI.test(stem) && !(stem === 'い' && ADJECTIVE.test(before)) && (!particle || PARTICLE.test(particle))) return { stem, particle };
  }
  return null;
}

/** かなの続きが、語のはじめ（「お」米。more は、あとに漢字などが続くか）か、かなだけの語（「ごみ」「ごみの」）か。どちらでもなければ null */
function kanaWord(r: string, more: boolean): { w: string; particle: string } | null {
  if (more && KANA_HEAD.test(r)) return { w: r, particle: '' };
  const m = /^(.+?)(の|は|が|を|に|へ|と|や|で|も)?$/.exec(r);
  return m?.[1] && KANA_WORD.test(m[1]) ? { w: m[1], particle: m[2] ?? '' } : null;
}

/** or：前の語とは別の話題か */
interface Word {
  w: string;
  or: boolean;
}

/** 記号で切ったひとつながりを、語に分ける。読めないかながあれば null */
export function wordsIn(piece: string): Word[] | null {
  const out: Word[] = [];
  let cur = '';
  let or = false;
  const cut = (particle: string): void => {
    if (cur) out.push({ w: cur, or });
    cur = '';
    or = OR_WORD.test(particle);
  };
  const runs = piece.match(RUNS) ?? [];
  for (const [i, r] of runs.entries()) {
    if (r === INCOME_WALL) {
      cut('');
      cur = r;
      continue;
    }
    if (IS_KANA_TOWN.test(r)) {
      // 「福島県いわき市」は1つの語のまま（市区町村の名前だけにするのは placed）
      if (cur && !PREFS.includes(cur)) cut('');
      cur += r;
      continue;
    }
    if (!/^[ぁ-ゖ]/.test(r)) {
      if (!LETTERS.test(r)) return null;
      cur += r;
      continue;
    }
    const more = i < runs.length - 1;
    let rest = r;
    if (cur) {
      // 送りがなと助詞だけか、そのあとに、かなではじまる語が続くか（「大阪府のものづくり」「東京のお米」）
      const at = okuriAnd(r, cur);
      const k = at ? r.length : [...r].findIndex((_, j) => j > 0 && !!okuriAnd(r.slice(0, j), cur)?.particle && !!kanaWord(r.slice(j), more));
      const used = at ?? (k > 0 ? okuriAnd(r.slice(0, k), cur) : null);
      if (!used) return null;
      cur += used.stem;
      if (used.particle) cut(used.particle);
      rest = r.slice(k);
    }
    if (!rest || FILLER.test(rest)) continue;
    const kana = kanaWord(rest, more);
    if (!kana) return null;
    cur = kana.w;
    if (kana.particle) cut(kana.particle);
  }
  cut('');
  return out;
}

/** 都道府県の名前（「東京」「東京都」「東京都内」「都内」「東京23区」→「東京都」）と「全国」。どちらでもなければ '' */
function prefOf(w: string): string {
  if (w === NATION) return NATION;
  if (/^(?:都内|(?:東京都?)?23区内?)$/.test(w)) return '東京都';
  if (w === '道内') return '北海道';
  const t = w.replace(/内$/, '');
  return PREFS.find(p => p === t || prefCore(p) === t) ?? '';
}

/** 東京都の区と市のうち、ほかの道府県に同じ名前のものが無いもの（「港区」「中央区」「北区」「府中市」は、ほかにもある） */
const TOKYO_TOWN =
  /^(?:(?:千代田|新宿|文京|台東|墨田|江東|品川|目黒|大田|世田谷|渋谷|中野|杉並|豊島|荒川|板橋|練馬|足立|葛飾|江戸川)区|(?:八王子|立川|武蔵野|三鷹|青梅|昭島|調布|町田|小金井|小平|日野|東村山|国分寺|国立|福生|狛江|東大和|清瀬|東久留米|武蔵村山|多摩|稲城|羽村|あきる野|西東京)市)$/;
/** 政令指定都市と、道府県とちがう名前の県庁のある市（どれも、同じ名前の市はほかに無い）と、その道府県 */
const BIG_CITY: ReadonlyMap<string, string> = new Map(
  (
    '札幌市 北海道 仙台市 宮城県 さいたま市 埼玉県 千葉市 千葉県 横浜市 神奈川県 川崎市 神奈川県 相模原市 神奈川県 新潟市 新潟県 静岡市 静岡県 浜松市 静岡県 名古屋市 愛知県 京都市 京都府 大阪市 大阪府 堺市 大阪府 神戸市 兵庫県 岡山市 岡山県 広島市 広島県 北九州市 福岡県 福岡市 福岡県 熊本市 熊本県 ' +
    '盛岡市 岩手県 水戸市 茨城県 宇都宮市 栃木県 前橋市 群馬県 甲府市 山梨県 金沢市 石川県 大津市 滋賀県 松江市 島根県 高松市 香川県 松山市 愛媛県 那覇市 沖縄県'
    )
    .match(/\S+ \S+/g)!
    .map(p => p.split(' ') as [string, string])
);
/** 市区町村 town の都道府県：質問に「東京都八王子市」とあるか、名前だけで分かるとき。分からなければ '' */
const prefOfTown = (question: string, town: string): string => PREFS.find(p => question.includes(`${p}${town}`)) ?? (TOKYO_TOWN.test(town) ? '東京都' : (BIG_CITY.get(town) ?? ''));

/** 「市」を言わずに打った、大きな市の名前（「札幌」→「札幌市」。「千葉」「大阪」は、都道府県の名前として先に読む：placed）。ほかの語なら '' */
const cityOf = (w: string): string => (BIG_CITY.has(`${w}市`) ? `${w}市` : '');

/** 「市」「区」「町」「村」で終わるが、市区町村の名前ではない語（「地方都市」「開発地区」「特区」「漁村」） */
const NOT_TOWN = /(?<![京西])都市$|(?:地|特|学|街|管)区$|^(?:農|漁|山|農山|農山漁)村$|^(?:下|城下|港|門前|宿場)町$|^[朝夜]市$|見本市$|^(?:市区|市)?町村$/;
/** 市区町村の名前か（「岡崎市」「港区」） */
const isTown = (w: string): boolean => /.[市区町村]$/.test(w) && !NOT_TOWN.test(w);
/** 地方の名前（「関西」「東北地方」「九州全域」）。「中国」だけなら、国の名前とみて、話題のままにする */
const regionIn = (w: string): string => (w === '中国' ? '' : regionOf(w.replace(/(?<=..)(?:対象|限定|全域|全体|一円|内)$/, '')));
/** 都道府県の名前に付いても、その都道府県のことを言う語（「大阪府対象」「大阪限定」「大阪府下」） */
const PREF_TAIL = /^(?:対象|限定|全域|全体|下)$/;
/** 都道府県の名前の続きで、別の語を作るもの（「東京都立」「大阪府民」「京都府知事」）。地域と話題には分けない */
const PREF_JOINED = /^(?:.$|立|民|庁|産|議会|知事|営|職員|以外|近郊|周辺|近辺|方面|中心)/;

/**
 * 語から、はじめの都道府県の名前を分ける：「大阪府」「大阪府対象」→ 大阪府（ほかの語は ''）。「大阪府企業立地」→ 大阪府と「企業立地」。
 * 地方の名前は、それだけの語のとき（「関西」「東北地方」。「東北大学」は話題のまま）。
 * 市区町村の名前が続けば、そちらだけ（「大阪府堺市」「堺市内」→「堺市」。題に入っているのは、市区町村の名前）
 */
function placed(word: string): { at: string; w: string } {
  const at = prefOf(word) || regionIn(word);
  if (at) return { at, w: '' };
  const town = word.replace(/(?<=.[市区町村])内$/, '');
  const full = PREFS.find(p => word.startsWith(p));
  if (full) {
    const rest = word.slice(full.length);
    if (PREF_TAIL.test(rest)) return { at: full, w: '' };
    const place = town.slice(full.length);
    if (isTown(place)) return { at: '', w: place };
    if (!PREF_JOINED.test(rest)) return { at: full, w: rest.replace(/^内(?=..)/, '') };
  }
  const short = PREFS.find(p => word.startsWith(prefCore(p)) && /^(?:対象|限定|全域)$/.test(word.slice(prefCore(p).length)));
  if (short) return { at: short, w: '' };
  return { at: '', w: isTown(town) ? town : word };
}

/** きょうの年度・年を、数字で言ったもの（「令和8年度」「2026年度」「2026年」） */
function isThisYear(w: string, today: string): boolean {
  const year = Number(today.slice(0, 4));
  const fy = Number(today.slice(5, 7)) < 4 ? year - 1 : year;
  return [`令和${fy - 2018}年度`, `${fy}年度`, `令和${year - 2018}年`, `${year}年`].includes(w);
}

/** 質問を読むときに要るもの */
export interface ReadTools {
  /** 時・ようす・数の言い方だけでできた語（「来月」「高額」「65歳以上」）ではないか（topicWords.ts の topicRun） */
  isTopic: (word: string) => boolean;
  today: string;
  /** 話題も地域も言わない質問も読む（日のことばを外した残り：dueAnswer）。読めない語があれば、これでも null */
  bare?: boolean;
}

/** 質問が、話題か地域を言って補助金を聞く1文なら、その話題と地域。1字の語は、見ることばを決めてあるもの（SAME の「車」「家」など）だけ */
export function readGrantTopic(question: string, tools: ReadTools): GrantTopic | null {
  const turned = nounLast(question);
  return readTopic(question, tools) ?? (turned === question ? null : readTopic(turned, tools));
}
function readTopic(question: string, tools: ReadTools): GrantTopic | null {
  const asked = question
    .normalize('NFKC')
    // 「…」は、そろえると「...」になる（「えっと…省エネの補助金は？」）
    .replace(/\.{2,}/g, ' ')
    .trim()
    .replace(/[?!。.…\s]+$/u, '');
  const kind = AND_KIND.exec(asked)?.[2];
  const kinds = kind ? [kind] : [];
  const q = asked.replace(AND_KIND, '$1');
  if ([...q].length > 80 || /[?!。\n]/.test(q)) return null;
  const [, before = '', noun = '', after = ''] = NOUN_FIRST.exec(q) ?? [];
  if (noun && !TAIL.test(after) && !new RegExp(NOUN).test(after)) {
    const topic = topicOf(`${before.replace(OPENER, '')} ${after.replace(/(?:は|って|が|を)$/, '')}`, '', kinds, tools);
    // 前にことばが付いていて読めなければ（「省エネの補助金 について教えて」）、名詞の前だけを、下で読む
    if (topic || !before || /\s$/.test(before)) return topic;
  }
  for (const m of [...q.matchAll(NOUNS)].reverse()) {
    const tail = q.slice(m.index + m[0].length);
    const call = m[0].startsWith('公募');
    if (!TAIL.test(tail) && (call || !ABOUT.test(tail))) continue;
    if (call && NOT_A_CALL.test(q.slice(0, m.index).trimEnd())) return null;
    const topic = topicOf(q.slice(0, m.index).replace(OPENER, '').replace(NOUNS_AND, '、'), m[0].replace(/制度$/, ''), kinds, tools);
    if (topic) return topic;
  }
  return null;
}

/** 英字の略語（「IT」「AI」「BCP」）と、数字の入ったもの（「V2H」「5G」） */
const ACRONYM = /^[A-Z]{2,5}$/;
const CODE = /^(?=.*[A-Z])[A-Z\d]{2,5}$/;

/** 1度に答える話題（と地域）の数と、1つの話題の語の数 */
const MOST_TOPICS = 3;
const MOST_WORDS = 3;

/** 語の終わりの、同じことを言うだけの語（「省エネ分野」「半導体関連」「太陽光等」「創業時」「創業5年以内」） */
const plain = (w: string): string =>
  w
    .replace(/(?<=..)(?:分野|領域|関連|関係|(?<![平均高初中同対])等|(?<!生態)系)$/, '')
    .replace(/^(創業|起業|開業|独立)(?:時|前|後|期|予定|直後|\d+年(?:以内|未満|目)?)$/, '$1');

function topicOf(head: string, noun: string, also: readonly string[], { isTopic, today, bare }: ReadTools): GrantTopic | null {
  // 英字の語のあいだの空白は、1つの語の中（「Go To」）。略語が2つ並んだもの（「IT AI」）は、別の語。つなぎのことばを空白にする前に見る（「SDGsのためのDX」）
  const own = REREAD.reduce((s, [re, to]) => (typeof to === 'string' ? s.replace(re, to) : s.replace(re, to)), head.trimStart());
  const joined = own.replace(/([a-z\d]+) +(?=([a-z\d]+))/gi, (_, a: string, b: string) => (CODE.test(a) && CODE.test(b) ? `${a} ` : a));
  const h = LINKS.reduce((s, re) => s.replace(re, ' '), joined.replace(STARTING, ' 創業 ').replace(OPENING, ' $1 開業 '))
    // 1つの地方の名前（「九州・沖縄」）は、分けない
    .replace(/(九州|中国|東海|関東)・(沖縄|四国|北陸|甲信越)/g, '$1$2')
    // 「」で囲んだ語のあとの助詞（「「省エネ」と「空き家」の補助金」）
    .replace(/」(?:と|や|か|とか)(?=「)/g, '、')
    .replace(/」[のはがをにで]/g, ' ');
  const topics: string[][] = [];
  const kinds: string[] = [...also];
  const stances: string[] = [];
  const places: string[] = [];
  /** すぐ前に言った地域（「と」や「、」で並べて言う前のものは除く） */
  let lastPlace = '';
  let jgrants = false;
  let end = '';
  // 次の語が、別の話題のはじめか
  let or = true;
  for (const part of h.split(new RegExp(`(${OR_MARK.source})|${EDGE.source}`))) {
    if (!part) continue;
    // 記号と、空白のあとの助詞（「IT の補助金」と、英字のあとに空白を打つことがある）
    if (OR_MARK.test(part) || PARTICLE.test(part)) {
      if (OR_MARK.test(part) || OR_WORD.test(part)) {
        or = true;
        lastPlace = '';
      }
      continue;
    }
    const words = wordsIn(part);
    if (!words) return null;
    for (const x of words) {
      end = x.w;
      or ||= x.or;
      if (x.or) lastPlace = '';
      const { at, w: said } = placed(x.w);
      if (at) {
        // 「九州の福岡の補助金」は、福岡県のこと
        if (lastPlace !== at && prefsOf(lastPlace).length > 1 && prefsOf(lastPlace).includes(at)) places.splice(places.indexOf(lastPlace), 1);
        if (!places.includes(at)) places.push(at);
        lastPlace = at;
      }
      if (!said) continue;
      jgrants ||= JGRANTS.test(said);
      if (STANCE.test(said)) stances.push(said);
      if (JGRANTS.test(said) || STANCE.test(said) || DROP.test(said) || isThisYear(said, today)) continue;
      if (kindOf(said)) {
        kinds.push(said);
        continue;
      }
      // 「奨学金の補助金」は、題にもある（会社が社員の奨学金の返還を助けるもの）
      const known = said === '奨学金' && /補助|助成/.test(noun);
      if ((isPerson(said) && !known) || SOMEWHERE.test(said) || AROUND.test(said) || NOT_KANA_TOPIC.test(said) || OFFICE.test(said)) return null;
      // 都道府県の部局（「東京都環境局」）
      if (at && /局$/.test(said)) return null;
      const w = plain(said);
      if (HOW.test(w)) return null;
      if ([...w].length === 1 ? !hasForms(w) : !isTopic(w)) return null;
      const last = topics.at(-1);
      if (or || !last) topics.push([w]);
      else last.push(w);
      or = false;
    }
  }
  // することの語（「導入」「設置」）は、同じ話題にほかの語があれば外す。同じことばでさがす語と話題（「創業や起業」）は、1つにする
  const forms = (w: string): string => [...formsOf(w)].map(fold).sort().join(' ');
  const once = <T>(xs: readonly T[], key: (x: T) => string): T[] => xs.filter((x, i) => xs.findIndex(y => key(y) === key(x)) === i);
  const kept = once(
    topics.map(ws => once(ws.some(w => !DOING.test(w)) ? ws.filter(w => !DOING.test(w)) : ws, forms)).filter(ws => !ANY_WORK.test(ws.join(''))),
    ws => ws.map(forms).join('｜')
  );
  // ほかの種類の制度だけを言われたら（「融資の補助金は？」）、読まない
  if (kinds.length && !kept.length) return null;
  if (!topics.length && !places.length && jgrants) return { topics: [], places, name: '', all: true };
  if (bare && !topics.length && !places.length && !kinds.length) return { topics: [], places, name: '', bare: true, ...(stances.length ? { stances } : {}) };
  if (!kept.length && !places.length) return null;
  // 地域を言えば、全国が対象のものは、いつもいっしょに答える（「全国と大阪府の補助金」は「大阪府の補助金」）
  const named = places.length > 1 ? places.filter(p => p !== NATION) : places;
  // 「NPO向けの全国の助成金」：確かめた制度はどれも全国が対象なので、立場の一覧で答える
  if (!kept.length && named[0] === NATION && stances.length) return null;
  if (kept.length > MOST_TOPICS || named.length > MOST_TOPICS || (named.length && kept.length > 1) || kept.some(ws => ws.length > MOST_WORDS)) return null;
  return { topics: kept, places: named, name: noun && end && h.endsWith(end) ? end + noun : '', ...(kinds.length ? { kinds } : {}), ...(stances.length ? { stances } : {}) };
}

/* ---------- 題や対象の中を見る ---------- */

/**
 * 補助金の話題で、同じものとして見る言い方。どれで聞かれても、どれも見る。ほかの字とつながった語でも、書きかえて見る（「リフォーム工事」→「改修工事」）。
 * だれが読んでも同じことばの、書き方のちがい（「省エネ」と「省エネルギー」、「空き家」と「空家」）は、ここには書かない：
 * 「さがす」や一覧と同じ表（shared/words.ts）で見る
 */
const TWINS: readonly string[] = [
  'PHEV プラグインハイブリッド',
  '熊 クマ',
  'ごみ ゴミ 廃棄物',
  '起業 創業 開業',
  'リフォーム 改修',
  'テレワーク 在宅勤務 リモートワーク',
  '脱炭素 カーボンニュートラル ゼロカーボン 低炭素',
  '海外進出 海外展開'
];
/** 左で聞かれたら、右を見る（右のことばで聞かれても、左は見ない） */
const NEAR: readonly string[] = [
  '車 くるま クルマ マイカー > 車',
  '家 すまい 住まい 自宅 マイホーム 持ち家 > 住宅 家屋 住まい',
  '店 お店 店舗 > 店舗 商店',
  '米 お米 コメ 稲作 > 米 コメ 水田',
  '木 木材 > 木材 木造',
  '森 山林 > 森林',
  'お茶 茶 > 茶',
  'お酒 酒 > 酒',
  '太陽光発電 太陽光パネル ソーラーパネル ソーラー > 太陽光',
  '賃上げ 賃金 最低賃金 時給 > 賃上げ 賃金 時給',
  'DX IT ICT デジタル化 DX化 IT化 ICT化 > DX IT ICT デジタル',
  '防災 > 防災 災害',
  '特許 知財 > 特許 知的財産 外国出願 海外出願',
  '輸出 > 輸出 海外進出 海外展開',
  '海外 > 海外 外国出願',
  '飲食店 レストラン カフェ 居酒屋 > 飲食',
  '農家 農業 農業者 > 農家 農業 農産',
  '漁業 漁師 漁業者 > 漁業 漁船 水産',
  'ホテル 旅館 民宿 宿泊施設 > ホテル 旅館 宿泊',
  '独立 会社設立 法人設立 > 創業 起業 開業',
  '開業 > 開業 開設 創業 起業',
  '後継者 事業承継 跡継ぎ 後継ぎ あと継ぎ 跡取り > 承継',
  'クリニック 医院 診療所 > クリニック 医院 診療所 小児科',
  '喫煙所 喫煙室 > 喫煙',
  'EV 電気自動車 > EV 電気自動車 次世代自動車',
  '燃料電池車 > 燃料電池自動車',
  '放課後デイサービス 放課後デイ > 放課後等デイサービス',
  '女性活躍 > 女性活躍 女性の活躍',
  '育休 男性育休 育児休業 > 育児休業 育業 両立支援',
  '蓄電池 > 蓄電池 蓄エネ',
  '充電器 充電設備 充電スタンド EV充電器 EV充電設備 EVスタンド > 充電',
  'EVトラック EVバス 電気トラック 電気バス > 商用車'
];
const fold = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const PAIRS: readonly (readonly string[])[] = TWINS.map(line => line.split(' '));
const SAME: ReadonlyMap<string, readonly string[]> = new Map([
  ...PAIRS.flatMap(ws => ws.map(w => [fold(w), ws] as const)),
  ...NEAR.flatMap(line => {
    const [from = '', to = ''] = line.split(' > ');
    return from.split(' ').map(w => [fold(w), to.split(' ')] as const);
  })
]);

/** 語 word の中に、ほかの書き方のある語 w が入っているか。英字の略語は、英字の続きの途中では数えない（「EVENT」の「EV」） */
const partOf = (word: string, w: string): boolean => (ACRONYM.test(w) ? new RegExp(`(?<![A-Za-z])${w}(?![A-Za-z])`).test(word) : [...w].length > 1 && word.includes(w));
/** 市区町村の名前から「市」などを外したもの（「岡崎市」→「岡崎」）。1字になるもの（「堺市」）、数字の入ったもの（「東京23区」）、都道府県と同じ名前（「広島市」）は '' */
function townCore(word: string): string {
  const core = (isTown(word) && /^([^\d]{2,}).$/.exec(word)?.[1]) || '';
  return prefOf(core) ? '' : core;
}

/** 聞かれた語で、題や対象の中をさがすことば（聞かれた語があれば、それを先に） */
function formsOf(word: string): readonly string[] {
  const t = fold(word);
  const same = SAME.get(t);
  if (same) return [...same.filter(w => fold(w) === t), ...same.filter(w => fold(w) !== t)];
  for (const ws of PAIRS) {
    // 長いほうから見る（「省エネルギー診断」を「省エネ」＋「ルギー診断」と読まない）
    const at = [...ws].sort((a, b) => b.length - a.length).find(w => partOf(word, w));
    if (at) return [word, ...ws.filter(w => w !== at).map(w => word.replace(at, w))];
  }
  return [word, ...waysOf(word).map(w => w.text)];
}

/** 語 word そのものに、決まったほかの書き方や言い方があるか（「空き家」と「空家」。語の中を書きかえて作った「空き家対策」は、ちがう） */
const hasForms = (word: string): boolean => SAME.has(fold(word)) || waysOf(word).some(w => w.swaps.some(s => foldText(s.said) === foldText(word)));

/**
 * 補助金の話題で聞かれたときだけ、語の途中に同じ字が入っているだけのものと見る語（「職場環境」の「環境」、「駐車場」の「車」）。当たったと数えない。
 * だれが見ても関係のない語（「がんばる」の「がん」、「久留米」の「米」）は、「さがす」や一覧と同じ表（shared/words.ts の STRAY）で見る
 */
const INSIDE: Readonly<Record<string, RegExp>> = {
  車: /駐車場?/g,
  米: /米国|日米|欧米|南米|北米/g,
  環境: /(?:職場|勤務|労務|労働|就業|就労|受入れ?|受け入れ)環境/g,
  セキュリティ: /セキュリティトークン/g,
  水産: /農林水産/g,
  電気: /電気自動車/g,
  医師: /歯科医師/g,
  ガス: /温室効果ガス/g
};

/** 文に、ことばが入っているか。inside：語の途中に同じ字が入っているだけ（like は、その語） */
interface Held {
  is: 'yes' | 'inside' | 'no';
  like?: readonly string[];
}
const YES: Held = { is: 'yes' };
const NO: Held = { is: 'no' };

/** 文 text（fold したもの）に、ことば w が入っているか */
function holds(text: string, w: string): Held {
  const t = fold(w);
  if (!text.includes(t)) return NO;
  // 英字だけの語は、英字の続きの途中では当てない（「IT」が「SITE」に当たらないように。ちがう語なので、途中に入っているものとしても言わない）
  if (/^[a-z]+$/.test(t)) return new RegExp(`(?<![a-z])${t}(?![a-z])`).test(text) ? YES : NO;
  // 市区町村の名前は、ほかの名前の終わりには当てない（「東広島市」の「広島市」）。都道府県の名前・「令和8年度」「第2回」のすぐあとは、名前のはじめ
  if (isTown(t)) return new RegExp(`(?<![\\p{Script=Han}])${t}|(?<=[都道府県郡市]|年度|\\d[回次期])${t}`, 'u').test(text) ? YES : { is: 'inside' };
  const own = INSIDE[t] ? [...text.matchAll(INSIDE[t])].map(m => ({ from: m.index, to: m.index + m[0].length })) : [];
  // 表とくらべる形（ひらがなにそろえる）でも、字の場所は変わらない
  const seen = foldChars(text);
  const like: string[] = [];
  for (let at = text.indexOf(t); at >= 0; at = text.indexOf(t, at + 1)) {
    const part = own.find(s => s.from <= at && at < s.to) ?? strayAt(seen, at, foldChars(t));
    if (!part) return YES;
    like.push(text.slice(part.from, part.to));
  }
  return { is: 'inside', like };
}
const has = (text: string, w: string): boolean => holds(text, w).is === 'yes';

/** 題（fold したもの）が、「市」を外した市区町村の名前 core ではじまるか（「岡崎ものづくり支援補助金」） */
const headedBy = (text: string, core: string): boolean => new RegExp(`^(?:【[^】]*】|令和\\d+年度|第\\d+回)*${fold(core)}(?![市区町村])`).test(text);

/** 補助金・助成金として数える、確かめた制度の種類（手当・給付・減免・融資は、ほかの制度として名前を添える） */
const SUBSIDY: ReadonlySet<string> = new Set(['補助金', '助成金', '助成', '交付金']);
const isSubsidy = (p: Program): boolean => SUBSIDY.has(p.kind);

interface Found {
  grants: JGrant[];
  programs: Program[];
  /** 聞かれた語ごとに、題や対象に入っていた書き方 */
  used: string[][];
  /** 語の途中に同じ字が入っているだけだったものの数と、その語（「久留米」） */
  inside: number;
  insideWords: string[];
  /** ことばで絞った一覧に並びうるもの：当たったもの、語の途中だけのもの、確かめた制度として並べたもの */
  listed: ReadonlySet<JGrant>;
  /** 前の名前（Program.aka）で当たった制度と、その名前（「IT導入補助金」） */
  old: ReadonlyMap<Program, string>;
  /** 聞かれた市区町村の名前が「市」なしで題にあるだけの補助金（「成田市」と「成田空港の…」）。その市区町村のものか分からないので、数えない */
  maybe: JGrant[];
}

const NOTHING: Found = { grants: [], programs: [], used: [], inside: 0, insideWords: [], listed: new Set(), old: new Map(), maybe: [] };

/** 語をどれも含む補助金・助成金 */
function find(words: readonly string[], grants: readonly JGrant[], programs: readonly Program[], ctx: ChatContext): Found {
  const looks = words.map(formsOf);
  const used = words.map(() => new Set<string>());
  const insideWords = new Set<string>();
  const listed = new Set<JGrant>();
  const old = new Map<Program, string>();
  const maybe: JGrant[] = [];
  let inside = 0;
  // 市区町村を聞かれたとき：「市」を外した名前と、その市区町村の名前のある題の、対象の地域（「岡崎市」→「愛知県」）
  const towns = words.map(w => {
    const core = townCore(w);
    const at = core ? ctx.model.data.jgrants.items.filter(g => !isWide(g) && has(fold(g.title), w)).map(g => g.area) : [];
    return { core, at: new Set(at) };
  });
  const all = (raw: string, g?: JGrant): boolean => {
    const text = fold(raw);
    const got = looks.map((ws, i) => {
      const yes = ws.filter(w => has(text, w));
      const { core, at } = towns[i]!;
      // 「岡崎ものづくり支援補助金」も岡崎市のもの：題が「岡崎」ではじまり、「岡崎市…」という題のものと、対象の地域が同じ
      return yes.length || !g || !core || !at.has(g.area) || !headedBy(text, core) ? yes : [core];
    });
    if (got.every(ws => ws.length)) {
      got.forEach((ws, i) => ws.forEach(w => used[i]!.add(w)));
      return true;
    }
    if (g && got.every((ws, i) => ws.length || (towns[i]!.core && text.includes(fold(towns[i]!.core))))) {
      maybe.push(g);
      return false;
    }
    const near = looks.map(ws => ws.map(w => holds(text, w)).filter(h => h.is !== 'no'));
    if (near.every(hs => hs.length)) {
      inside++;
      for (const h of near.flat()) for (const w of h.like ?? []) insideWords.add(w);
    }
    return false;
  };
  const ps = programs.filter(p => {
    const n = inside;
    if (all(`${p.name}\n${p.who}`)) return true;
    // 前の名前（「IT導入補助金」）は、いまの名前と対象に当たらないときだけ見る（当たったことばとして言うのは、いまの名前にあるもの）
    if (inside > n) return false;
    const a = p.aka?.find(x => all(`${x.name}\n${p.name}\n${p.who}`));
    if (a) old.set(p, a.name);
    return !!a;
  });
  const gs = grants.filter(g => {
    const n = inside + maybe.length;
    const hit = all(g.title, g);
    if (hit || inside + maybe.length > n) listed.add(g);
    // 確かめた制度と同じ公募のJグランツの補助金は、制度のほうだけを並べる（lib/callProgram.ts）
    const twin = hit ? grantProgram(g, ctx.model) : null;
    return hit && !(twin && ps.includes(twin));
  });
  return { grants: gs, programs: ps, used: looks.map((ws, i) => [...ws, towns[i]!.core].filter(w => used[i]!.has(w))), inside, insideWords: [...insideWords], listed, old, maybe };
}

const isWide = (g: JGrant): boolean => areaParts(g.area).includes(NATION);
/**
 * 地域 place の補助金か：対象地域の記録に入っているか（一覧を地域で絞るときと同じ）、記録が「全国」でも題にその名前があるもの（「京都市…」は京都府）。
 * ほかの都道府県と記録されていれば、題は見ない（「大阪府河内長野市」は、長野県ではない）
 */
const inPlace = (g: JGrant, place: string): boolean => inArea(g.area, place) || (isWide(g) && coresInTitle(g.title, place).length > 0);
/** 題が、市区町村の名前ではじまるか（「【倉敷市】…」「いわき市診療所…」「京都市企業立地…」） */
const headTown = (g: JGrant): boolean => {
  const m = /^(?:【[^】]*度】|令和\d+年度|[\s_])*【?([\p{Script=Han}\p{Script=Hiragana}ヶケ]{1,6}?[市区町村])(?!場|民|長|営|立|内|街)/u.exec(g.title.normalize('NFKC'));
  return !!m && isTown(m[1]!);
};
/** 題に、聞かれた地域 places ではない地域の名前があるか（「京都市企業立地…」「…【北海道監督部】」） */
const elsewhere = (g: JGrant, places: readonly string[]): boolean => {
  const asked = places.flatMap(prefsOf);
  return headTown(g) || PREFS.some(p => !asked.includes(p) && has(fold(g.title), prefCore(p)));
};

/* ---------- 答える ---------- */

/** 1つの話題で並べる行の数（話題が2つ以上のときと、地域のほかに全国のものを並べるときは、1つにつき ROWS_EACH） */
const ROWS = 5;
const ROWS_EACH = 3;

export type TopicReply = ChatReply & {
  /** 聞かれたとおりのことばや地域で、見つかったものがある（言いかえて見つけたものは入れない） */
  found?: true;
  /** 補助金の題（か、その長い一部）を言って聞かれた */
  titled?: true;
};
export interface TopicTools {
  isTopic: (word: string) => boolean;
  /** 質問が名前で指している制度（programNames.ts の namedPrograms）。話題の語がどれもその名前にあれば、その制度のことを聞いている */
  named: readonly Program[];
  /** 名前 name で指している制度（同じ決まりで、名前だけを見る。前にほかの語があっても当たる：「2026年度のIT導入補助金」） */
  byName: (name: string) => readonly Program[];
  /** ことばでサイトの中をさがして、当たるか（local.ts の SiteHits）。見つからなかったときだけ使う（大きなファイルを待つことがある） */
  hits: (words: string) => boolean;
  /** 制度 ps のことの、いつもの答え（local.ts） */
  one: (ps: readonly Program[]) => ChatReply;
  /** 確かめた制度の、金額の目安ときょうの状態（local.ts の amtState） */
  amtState: (p: Program) => string;
  /** 話題を外したときの、立場 aud の一覧の答え（local.ts の ansPrograms） */
  list: (aud: 'biz' | 'npo' | 'all') => ChatReply;
}

/** 業種・店・会社の名前（「農家」「建設業」「飲食店」「パン屋」「タクシー会社」）。申し込むのは、事業者・中小企業。語の一部に「業」「屋」「店」があるだけのもの（残業・名古屋・開店）は入れない */
const TRADE = new RegExp(
  `(?:${[
    '会社|(?<!大)企業|事業所|事業者|個人経営|個人事業|農家|漁師|旅館|ホテル|民宿|病院|医院|診療所|クリニック|薬局|サロン|美容室|理容室|美容院|カフェ|レストラン|工務店|工場|生産者|組合|商店街',
    '(?:農|林|漁|水産|畜産|酪農|養殖|鉱|建設|建築|土木|製造|酒造|小売|卸売|卸|サービス|飲食|宿泊|旅館|観光|旅行|運輸|運送|物流|倉庫|不動産|賃貸|保険|印刷|出版|広告|繊維|縫製|食品|加工|販売|清掃|警備|理容|美容|造園|園芸|工事|通信|放送|造船)(?:業|業者|業界)',
    '(?:パン|花|本|酒|居酒|八百|魚|肉|床|靴|菓子|弁当|ラーメン|そば|うどん|寿司|電気|薬|畳|豆腐|米|時計|クリーニング|不動産|自転車|メガネ)屋',
    '(?:商|飲食|小売|販売|喫茶|理髪|専門|代理|料理|雑貨|書|直売|洋菓子|個人商|^お?)店'
  ].join('|')})$`
);
/** NPOや団体（「社会福祉法人」「スポーツ団体」） */
const NONPROFIT = /^NPO|(?:法人|団体)$/i;
/** 言った立場（さがすことばから外したものと、業種）。言っていなければ 'all' */
const audOf = (words: readonly string[]): 'biz' | 'npo' | 'all' =>
  words.some(w => TRADE.test(w) || (STANCE.test(w) && !NONPROFIT.test(w))) ? 'biz' : words.some(w => NONPROFIT.test(w)) ? 'npo' : 'all';

const PHASE: Readonly<Record<JGrantPhase, string>> = { open: '受付中', soon: '受付前', held: '依頼済みの人だけ', closed: '受付終了', procedure: '受付終了' };
/** 状態の並び（受け付けているものから） */
const ORDER = ['受付中', '受付前', 'これから', '通年', '依頼済みの人だけ', '締切を過ぎました', '受付終了'];
const ENDED: ReadonlySet<string> = new Set(ORDER.slice(-2));

interface Row {
  state: string;
  end: string;
  /** 記録された上限額（円）。無ければ null */
  cap: number | null;
  text: string;
  link: SourceLink;
}

/** 見つかったものの行。place は、聞かれた地域（対象の地域が多いとき、その名前を前に出す） */
function rowsOf(f: Found, ctx: ChatContext, amtState: TopicTools['amtState'], place = ''): Row[] {
  const { model, today } = ctx;
  const grants = f.grants.map((g): Row => {
    const state = PHASE[jgrantPhase(g, today, grantProgram(g, model))];
    const start = state === '受付前' && g.start ? `${dayText(g.start, today)}から` : '';
    const until = g.end ? deadlinePhrase(deadlineTile(model.watchIndex, { key: jgrantKey(g.id), title: g.title, date: g.end }, today), today) : '締切の記載なし';
    const now = [state, start, until].filter(Boolean).join('・');
    const cap = fmtYen(g.maxAmount);
    const area = areaLabel(g.area, 2, place);
    return { state, end: g.end ?? '9999', cap: g.maxAmount || null, text: `・${g.title}${area ? `（${area}）` : ''}：${cap ? `上限 ${cap}（${now}）` : now}`, link: { name: g.title, url: g.url } };
  });
  const programs = f.programs.map(
    (p): Row => ({
      state: statusWord(p, today),
      end: p.deadline ?? '9999',
      cap: capOf(p.amt),
      text: `・${p.name}${f.old.has(p) ? `（前の名前は「${f.old.get(p)}」）` : ''}：${amtState(p)}`,
      link: { name: p.name, url: p.link.url }
    })
  );
  const rank = (r: Row): number => ORDER.indexOf(r.state);
  return [...programs, ...grants]
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r) - rank(b.r) || (a.r.end < b.r.end ? -1 : a.r.end > b.r.end ? 1 : a.i - b.i))
    .map(x => x.r);
}

/**
 * 「「空き家」か「空家」」。ほかの語を含む語は、短いほうだけを言う（「省エネ」と「省エネルギー」）。
 * 終わりの「ー」があるかないかだけのちがい（「センサー」と「センサ」）は、打ったほう（typed）で言う
 */
const unbar = (w: string): string => fold(w).replace(/ー$/u, '');
const quote = (forms: readonly string[], typed = ''): string => {
  const ws = [...new Set(forms.map(w => (typed && unbar(w) === unbar(typed) ? typed : w)))];
  return ws
    .filter(w => !ws.some(x => x !== w && fold(w).includes(fold(x))))
    .map(w => `「${w}」`)
    .join('か');
};
/** 題や対象の中を見たことば。聞かれたことばが入っていなければ、何に近いことばかも（「「家」に近い「住宅」」） */
const said = (word: string, forms: readonly string[]): string => (forms.some(w => unbar(w) === unbar(word)) ? quote(forms, word) : `「${word}」に近い${quote(forms)}`);
const together = (parts: readonly string[]): string => (parts.length > 1 ? `${parts.join('と、')}の両方` : (parts[0] ?? ''));
/** 「どれも受付中」「受付中 2件・これから 1件」。1件なら「受付中」 */
function statesOf(rows: readonly Row[]): string {
  const states = ORDER.filter(s => rows.some(r => r.state === s));
  if (rows.length === 1) return states[0] ?? '';
  return states.length === 1 ? `どれも${states[0]}` : states.map(s => `${s} ${rows.filter(r => r.state === s).length}件`).join('・');
}
/** 「4件です（どれも受付中。締切の近い順）」「3件です（受付中 2件・これから 1件。締切の近い順）」「1件です（受付中）」「2件です（どれも受付終了）」 */
const countOf = (rows: readonly Row[]): string =>
  `${rows.length}件です（${statesOf(rows)}${rows.length > 1 && rows.some(r => r.state === '受付中' && r.end !== '9999') ? '。締切の近い順' : ''}）`;
const insideLine = (f: Found): string[] => {
  if (!f.inside) return [];
  const like = f.insideWords.slice(0, 2).map(w => `「${w}」`);
  return [`${like.length ? `${like.join('や')}のように、` : ''}語の途中に同じ字が入っているだけのもの${f.inside}件は、数えていません。`];
};
/** 「市」なしの名前が題にあるだけのもの（「成田市」と「成田空港の…」）は、数えずに、題を言う */
const maybeLine = (f: Found, words: readonly string[]): string[] => {
  const town = words.find(townCore);
  const [first] = f.maybe;
  if (!town || !first) return [];
  return [`「${town}」ではなく「${townCore(town)}」とある題のものは、${f.grants.length ? 'ほかに' : ''}${f.maybe.length}件あります（「${first.title}」${f.maybe.length > 1 ? 'など' : ''}）。`];
};

/** 受付中の補助金のファイルが、まだ・読めなかったときの断り */
const LATE = {
  waiting: '受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので、見ていません（読み込めたら、もう一度聞いてください）。',
  failed: '受付中の補助金（Jグランツ）は、読み込めなかったので、見ていません。下のボタンで、もう一度読み込めます。'
} as const;
const CHECK_LINE = '対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。';

const openAct = (query: string, area: string): ReplyAction => {
  const by = [area, query && `「${query}」`].filter(Boolean).join('・');
  return { label: by ? `受付中の補助金を、${by}で絞って表示` : '受付中の補助金を表示', run: { kind: 'programs', aud: 'jgrants', ...(query ? { query } : {}), ...(area ? { area } : {}) } };
};

/**
 * 見つかったJグランツの補助金を、一覧で開くボタン。答えが数えたものだけが並ぶ絞り方（ことばと地域）があれば、それ（run：届いたときに開く）。
 * 無ければ、ことばごとのボタン（also：押したときだけ開く）
 */
function listActs(f: Found, area: string, ctx: ChatContext): { run?: ReplyAction; also: ReplyAction[] } {
  if (!f.grants.length) return { also: [] };
  if (!f.used.length && !area) return { run: openAct('', ''), also: [] };
  const at = area && f.grants.every(g => inArea(g.area, area)) ? area : '';
  const queries = f.used.reduce<string[]>((qs, ws) => qs.flatMap(q => ws.map(w => (q ? `${q} ${w}` : w))), ['']).filter(q => q || at);
  const shown = (query: string): JGrant[] => filterJGrants(ctx.model.data.jgrants.items, { query, area: at }, ctx.today);
  const exact = queries.find(q => {
    const list = shown(q);
    return f.grants.every(g => list.includes(g)) && list.every(g => f.listed.has(g));
  });
  return exact === undefined ? { also: queries.filter(q => shown(q).length).map(q => openAct(q, at)) } : { run: openAct(exact, at), also: [] };
}

/** 語の終わりの、することや組の名前（「EV購入」「物価高対策」「半導体関連」）。そのままでは無いとき、これを外したことばでも見る */
const LOOSE_END =
  /(?:導入|購入|設置|整備|活用|利用|実施|取得|対策|対応|支援|促進|推進|関係|関連|設備|機器|施設|買い?替え|移転|開発|引き?継ぎ?|会社|向上|強化|改善|普及|削減|投資|建設|雇用|引き?上げ|費用|費|工事|事業者|業者|業|事業|用|化|等|系|時|前|後|期|目的|予定)$/;
/** 語のはじめの、立場のことば（「中小企業新事業進出」） */
const LOOSE_HEAD = /^(?:中小企業者?等?|小規模事業者|事業者|個人事業主)(?=..)/;
/** 市区町村の名前からつづけて打った語を、名前とあとに分ける（「久留米市デジタル化支援」） */
function townAnd(word: string): string[] {
  const [, town = '', rest = ''] = /^([\p{Script=Han}ぁ-ゖヶケ]{1,6}?[市区町村])(..+)$/u.exec(word) ?? [];
  return isTown(town) ? [town, rest] : [];
}
/** 題や名前に、1つの語として出てくるカタカナの続き（「プラスチック」「リサイクル」） */
const kanaRuns = (texts: readonly string[]): ReadonlySet<string> => new Set(texts.flatMap(t => t.normalize('NFKC').match(/[\p{Script=Katakana}ー]{3,}/gu) ?? []));
/** つづけて打ったカタカナを、2つの語に分ける組（「プラスチックリサイクル」）。どちらも、題などに1つの語として出てくるときだけ（「セキュ」と「リティ」に切らない） */
function kanaPairs(word: string, runs: ReadonlySet<string>): string[][] {
  const cs = [...word];
  return /^[\p{Script=Katakana}ー]{6,}$/u.test(word) ? cs.map((_, i) => [cs.slice(0, i).join(''), cs.slice(i).join('')]).filter(ws => ws.every(w => runs.has(w))) : [];
}
/** 続けて打った語を、語ごとに分ける（「介護ロボット」→「介護」「ロボット」）。1字の語ができるなら分けない */
function piecesOf(word: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return [];
  const ws = [...new Intl.Segmenter('ja', { granularity: 'word' }).segment(word)].map(s => s.segment);
  return ws.length > 1 && ws.every(w => [...w].length > 1) ? ws : [];
}
/**
 * そのままでは1件も無い話題を、言いかえて見る組（はじめに当たったものを答える）。語が2つ以上なら、終わりの語から（「商店街の空き店舗」の
 * 「空き店舗」）。市区町村の名前があれば、それを先に（ほかの市の補助金は、使えないことが多い）
 */
function looser(words: readonly string[], isTopic: ReadTools['isTopic'], runs: ReadonlySet<string>): string[][] {
  if (words.length > 1) return [...words.filter(isTown), ...words.filter(w => !isTown(w)).reverse()].map(w => [w]);
  const [word = ''] = words;
  const pieces = piecesOf(word).filter(w => !DOING.test(w));
  return [townAnd(word), pieces, ...kanaPairs(word, runs), [word.replace(LOOSE_HEAD, '')], [word.replace(LOOSE_END, '')]].filter(
    ws => ws.length && (ws.length > 1 || ws[0] !== word) && ws.every(w => [...w].length > 1 && isTopic(w))
  );
}

/** 話題1つぶんの答え */
interface Part {
  lines: string[];
  links: SourceLink[];
  /** 答えと同じものが並ぶ一覧（届いたときに開く） */
  run?: ReplyAction;
  /** 押したときだけ開く一覧 */
  also: ReplyAction[];
  found: boolean;
  /** そのままでは1件も無く、言いかえて見つかったものか */
  loose?: true;
  /** このサイトで確かめた制度も並べたか（「制度をさがす」へのボタンを足す） */
  own?: boolean;
}
const saying = (line: string, also: ReplyAction[] = []): Part => ({ lines: [line], links: [], also, found: false });
/** 押したときだけ開くようにしたもの */
const pressed = (p: Part): Part => ({ ...p, run: undefined, also: [...(p.run ? [p.run] : []), ...p.also] });

/** くらべるときの名前：空白と、語を区切る記号を外す（「デジタル化・AI導入補助金」と「デジタル化AI導入補助金」は同じ） */
const unmarked = (s: string): string => fold(s).replace(/[・、,，/／]/g, '');

/** 打った名前 asked が、制度の名前 name の途中の語を省いたものか（「小規模持続化補助金」と「小規模事業者持続化補助金」）：名前のはじめから、2字以上ずつ、順に入っている */
function skips(name: string, asked: string): boolean {
  let at = 0;
  for (let i = 0; i < asked.length; ) {
    let n = asked.length - i;
    while (n > 1 && name.indexOf(asked.slice(i, i + n), at) < 0) n--;
    if (n < 2) return false;
    const k = name.indexOf(asked.slice(i, i + n), at);
    if (!i && k) return false;
    at = k + n;
    i += n;
  }
  return asked.length > 0;
}

/** 名詞の前が、することや立場だけの語ではない、名前のような言い方か（「導入補助金」「中小企業補助金」は名前ではない） */
function hasName(topic: GrantTopic): boolean {
  const stem = topic.name.replace(new RegExp(`${NOUN}$`), '');
  return [...stem].length > 1 && ![DOING, STANCE, DROP, ANY_WORK].some(re => re.test(stem));
}

/**
 * 話題ではなく、名前で指している制度（named）のことを聞いているか。
 *   - 制度の名前や前の名前を、そのまま打った（「持続化補助金」「旧IT導入補助金」「高校の就学支援金」）。地域を言って聞かれた補助金は、
 *     その地域のものと全国が対象のものに分けて並べる（byPref）ので、ちがう
 *   - 途中の語を省いた名前で、ほかに当たるものが無い（「小規模持続化補助金」）
 *   - 地域を言わず、話題の語がどれもその名前にあり、次のどれか：名前のような言い方で、語が制度の名前の、かっこの外にある（「ものづくり補助金」。
 *     受付が終わった日からあとも、同じ制度のことを答える）か、その制度がまだ受け付けている、ほかに当たるものが無い（「AIの補助金」）
 *   - 中点の入った長い名前（「ものづくり・商業・サービス生産性向上促進補助金」）で、はじめの2つの語がつづけて名前にある
 */
function isNamed(topic: GrantTopic, named: readonly Program[], found: readonly Found[], today: string): boolean {
  const names = named.flatMap(p => [p.name, ...(p.aka ?? []).map(a => a.name)]).map(unmarked);
  // 「導入補助金」「設備補助金」は、名前ではない
  if (!names.length || (topic.name && topic.topics.length === 1 && !hasName(topic))) return false;
  const asked = unmarked(topic.name);
  const one = topic.name !== '' && topic.topics.length === 1;
  if (one && (!topic.places.length || named.every(p => !isSubsidy(p))) && names.some(n => n.includes(asked) || asked.includes(n))) return true;
  if (topic.places.length) return false;
  if (one && !found.some(f => f.grants.length || f.programs.length) && names.some(n => skips(n, asked))) return true;
  if (topic.name && topic.topics.length > 1 && names.some(n => n.includes(unmarked(topic.topics.slice(0, 2).flat().join(''))))) return true;
  const inNames = (ns: readonly string[]): boolean => topic.topics.flat().every(w => ns.some(n => formsOf(w).some(x => has(n, x))));
  if (!inNames(names)) return false;
  if (topic.name && (inNames(names.map(n => n.replace(/\(.*?\)/g, ''))) || named.some(p => !isOver(p, today)))) return true;
  return found.every(f => !f.grants.length && f.programs.every(p => named.includes(p)));
}

/** 題のくらべ方：空白と記号を外す（「食のまち宗像推進補助金」「育児・介護との両立のための…」） */
export const bareTitle = (s: string): string => fold(s).replace(/[^\p{L}\p{N}ー々]/gu, '');
/** 題の名前とみる、いちばん短い字数（名詞も入れて）。これより短い名前は、話題として読む */
const TITLE_LEAST = 8;
/** この字数より長い名前が、そのまま題にあれば、話題としては読まない（「介護・障害福祉サービス等事業所における…両立支援事業費補助金」を、「介護」と読まない） */
const TITLE_SURE = 16;
/**
 * 受付中の補助金の題の一部を、そのまま打って聞かれたもの（「岡崎ものづくり支援補助金は？」）。長い名前（TITLE_SURE）は先に、
 * ほかは、話題として読めなかったか、当たらなかったときに見る
 */
function byTitle(question: string, open: readonly JGrant[]): { name: string; grants: JGrant[] } | null {
  const q = question.normalize('NFKC').trim().replace(/[?!。.…\s]+$/u, '');
  const noun = [...q.matchAll(new RegExp(NOUN, 'g'))].reverse().find(m => TAIL.test(q.slice(m.index + m[0].length)));
  // 「補助金」などで終わらない題（「救急医療体制強化事業の締切は？」）は、たずねる言い方の前まで
  const said = noun ? q.slice(0, noun.index + noun[0].length) : TITLE_TAIL.exec(q)?.[1];
  const name = (said ?? '').replace(OPENER, '').trim();
  const key = bareTitle(name);
  // 「補助事業者の公募」だけなら、どの公募の題にもあることば
  if ([...key].length < TITLE_LEAST || /^(?:間接)?補助事業者?の?公募$/.test(key)) return null;
  const grants = open.filter(g => bareTitle(g.title).includes(key));
  return grants.length ? { name, grants } : null;
}
/** 題の一部とみる所（1）と、そのあとのたずねる言い方 */
const TITLE_TAIL = new RegExp(`^(.{${TITLE_LEAST},}?)${TAIL.source.slice(1)}`, 'u');

/**
 * 補助金の題を、そのまま打って（貼って）聞かれたとき（「<題>」「<題>の締切は？」）。話題や予算のことばとして読む前に見る
 * （「…先端医療機器…」の「医療」で、医療の予算を答えない）。題の中に別の題が入っていれば、長いほう。
 * 受付の終わった公募と、新しい申請を受け付けていない窓口も、そう答える。どの題も入っていなければ null
 */
export function pastedGrant(question: string, ctx: ChatContext, tools: Pick<TopicTools, 'one' | 'amtState'>): ChatReply | null {
  const { model, today } = ctx;
  const asked = bareTitle(question);
  if ([...asked].length < TITLE_LEAST) return null;
  const hits = model.data.jgrants.items.map(g => ({ g, t: bareTitle(g.title) })).filter(({ t }) => [...t].length >= TITLE_LEAST && asked.includes(t));
  const grants = hits.filter(({ t }) => !hits.some(o => o.t.length > t.length && o.t.includes(t))).map(({ g }) => g);
  if (!grants.length) return null;
  // 同じ公募の、人が確かめた制度があれば、その制度のいつもの答え
  const twins = [...new Set(grants.flatMap(g => grantProgram(g, model) ?? []))];
  if (twins.length) return tools.one(twins);
  const shut = grants.filter(g => g.procedure);
  const rows = rowsOf({ ...NOTHING, grants: grants.filter(g => !g.procedure) }, ctx, tools.amtState);
  const links = grants.map((g): SourceLink => ({ name: g.title, url: g.url })).filter((l, i, ls) => isHttps(l.url) && ls.findIndex(x => x.url === l.url) === i);
  const listed = grants.find(g => isListedGrant(g, today));
  return {
    text: [
      ...(rows.length ? [`この題の補助金は${countOf(rows)}。`, ...rows.slice(0, ROWS).map(r => r.text)] : []),
      ...(shut.length ? [`${rows.length ? 'ほかに、' : ''}「${shut[0]!.title}」は、${SHUT_TEXT}（採択されたあとの手続きなど）。`] : []),
      CHECK_LINE
    ].join('\n'),
    ...(listed ? { action: { label: '一覧で、この補助金を表示', run: { kind: 'programs', aud: 'jgrants', query: listed.title } } } : {}),
    ...(links.length ? { sources: links.slice(0, ROWS) } : {})
  };
}

/** その日のあいだに締め切るか。遠すぎる仮の締切（farDeadline）は、締切の定めがないものなので、「1月以降に締め切る」にも入れない */
const endsIn = (end: string | null | undefined, { from, to }: Pick<Due, 'from' | 'to'>, today: string): boolean => !!end && from <= end && end <= to && !farDeadline(end, today);

/** 上限額の欄に、事業全体の予算額が書いてあることのある大きさ（1億円から。たとえば、説明の文に「予算額は、約175億円」とある補助金の記録は、175億円） */
const WHOLE_BUDGET = 1e8;
/**
 * 行のうち、聞かれた大きさに合うもの（額の大きい順）と、それを言う文。上限額の記録が無いものは、くらべられないので、数だけ言う。
 * all：「このうち」と言う、もとの行の数
 */
function bySize(rows: readonly Row[], size: Size, all: number): { fit: Row[]; line: string; blank: string[] } {
  const open = rows.filter(r => !ENDED.has(r.state));
  const fit = open.filter(r => fitsSize(size, r.cap)).sort((a, b) => (b.cap ?? 0) - (a.cap ?? 0));
  const blank = open.filter(r => r.cap === null).length;
  return {
    fit,
    line: fit.length ? `${all > 1 ? 'このうち、' : ''}${sizeText(size)}のは${fit.length}件です${fit.length > 1 ? '（額の大きい順）' : ''}。` : `${sizeText(size)}ものは、この中にありません。`,
    blank: [
      ...(fit.slice(0, ROWS).some(r => (r.cap ?? 0) >= WHOLE_BUDGET) ? ['上限額はJグランツの記録のままです。1件の申請の上限ではなく、事業全体の予算額が書かれていることもあります。'] : []),
      ...(blank ? [`上限額の記録が無い${blank}件は、くらべていません。`] : [])
    ]
  };
}

/**
 * 締切の日や、上限額の大きさを言って聞かれた補助金の答え（「明日締切の補助金は？」「今月締切のものは？」。日の読み方は due.ts。
 * 「一番大きい補助金は？」「1億円以上の補助金は？」。大きさの読み方は size.ts）。
 *   ・話題も地域も言わなければ、受付中の補助金・助成金のうち、その日のあいだに締め切るもの（近い順）や、その大きさのもの（額の大きい順）の
 *     数と、はじめの5件。その日のあいだに締め切るものが1件も無ければ、そのあとで早いものを
 *   ・話題か地域も言えば（「今月締切の東京都の補助金は？」）、その答えに、そのうち何件がそうかを足す
 * 日や大きさのことばを外した残りが読めなければ null（これまでの答えのまま）
 */
export function dueAnswer(question: string, ctx: ChatContext, tools: TopicTools): TopicReply | null {
  const { model, today } = ctx;
  const asked = question.replace(OPENER, '');
  const due = readDue(asked, today) ?? undefined;
  const size = readSize(due?.rest ?? asked) ?? undefined;
  const rest = size?.rest ?? due?.rest;
  const topic = rest === undefined ? null : readGrantTopic(rest, { isTopic: tools.isTopic, today, bare: true });
  // 補助金と言っていなければ、話題（「確定申告の締切は3月15日？」）は、補助金のことか分からない
  if (rest === undefined || !topic || (due?.guessed && topic.topics.length)) return null;
  if (!topic.bare) return grantTopicAnswer(rest, ctx, { ...tools, named: tools.byName(rest), due, size });
  const late = fileUnsure(model.data, 'jgrants');
  const programs = model.programs.filter(p => isSubsidy(p) && !isOver(p, today) && !!p.deadline);
  // 同じ公募がJグランツにもあれば、確かめた制度のほうだけを1件に数える（話題の答えと同じ）
  const grants = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today).filter(g => {
    const twin = grantProgram(g, model);
    return !(twin && programs.includes(twin));
  });
  const rows = (within: (end: string | null | undefined) => boolean): Row[] =>
    rowsOf({ ...NOTHING, grants: grants.filter(g => within(g.end)), programs: programs.filter(p => within(p.deadline)) }, ctx, tools.amtState);
  const here = rows(end => !due || endsIn(end, due, today));
  const next = here.length || !due ? [] : rows(end => !!end && end > due.to).slice(0, ROWS_EACH);
  const sized = size && here.length ? bySize(here, size, here.length) : undefined;
  const list = sized?.fit ?? here;
  const top = here.length ? list.slice(0, ROWS) : next;
  const head = due ? `${dueText(due, today)}締め切る補助金・助成金は` : '受付中の補助金・助成金は';
  const some = (topic.stances ?? []).filter(s => SOME_ONLY.test(s));
  const sources = top.map(r => r.link).filter((l, i, ls) => isHttps(l.url) && ls.findIndex(x => x.url === l.url) === i);
  return {
    text: [
      !here.length ? `${head}、このサイトのデータにありません。` : sized ? `${head}${here.length}件です。` : `${head}${countOf(here)}。`,
      ...(sized ? [sized.line] : []),
      ...(next.length ? ['そのあとで、早く締め切るのは次のものです。'] : []),
      ...top.map(r => r.text),
      ...(here.length && list.length > top.length ? [`ほかに${list.length - top.length}件あります。`] : []),
      ...(sized?.blank ?? []),
      ...(some.length ? [`${quote(some)}が申し込めるかどうかでは、絞っていません。`] : []),
      ...(late ? [LATE[late]] : []),
      CHECK_LINE
    ].join('\n'),
    // 一覧は日や額では絞れない（締切の近い順に並ぶ）ので、押したときだけ開く
    actions: late === 'failed' ? [retryAct('jgrants')] : [openAct('', '')],
    ...(sources.length ? { sources } : {})
  };
}

/** 話題か地域で聞かれた補助金の答え。読めない質問は null（これまでの答えのまま） */
export function grantTopicAnswer(question: string, ctx: ChatContext, tools: TopicTools & { due?: Due; size?: Size }): TopicReply | null {
  const { model, today } = ctx;
  const late = fileUnsure(model.data, 'jgrants');
  const open = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today);
  const kept = model.programs.filter(isSubsidy);
  const topic = readGrantTopic(question, { isTopic: tools.isTopic, today });
  const topics = topic?.topics ?? [];
  const places = topic?.places ?? [];

  const size = (f: Found): number => f.grants.length + f.programs.length;
  const grantsOnly = (grants: JGrant[], used: string[][] = []): Found => ({ ...NOTHING, grants, used, listed: new Set(grants) });
  /** 1件も無いときの、どこを見たか */
  const nowhere = late
    ? `このサイトで確かめた補助金・助成金${kept.length}件の中にありません。`
    : `このサイトのデータにありません（受付中の補助金（Jグランツ）${open.length}件と、このサイトで確かめた補助金・助成金${kept.length}件の中）。`;
  /** 「題や対象に「省エネ」が入っている」 */
  const holding = (words: readonly string[], forms: readonly (readonly string[])[]): string => `題や対象に${together(words.map((w, i) => said(w, forms[i]!)))}が入っている`;
  /** 見つからなかったときに言う書き方：決まった組（「空き家」か「空家」）だけ。語の中を書きかえて作った語（「空家対策」）は言わない */
  const asked = (words: readonly string[]): (readonly string[])[] => words.map(w => (hasForms(w) ? formsOf(w) : [w]));
  /** そのままでは1件も無いときに、言いかえて見る組 */
  const looserThan = (words: readonly string[]): string[][] => looser(words, tools.isTopic, kanaRuns([...open.map(g => g.title), ...kept.map(p => `${p.name} ${p.who}`)]));

  /** 見つかったものの行。head は「…は」まで。words は、市区町村の名前を聞かれたときに、書き方のちがう題のことを言うため */
  const told = (f: Found, head: string, max: number, area = '', words: readonly string[] = []): Part => {
    const rows = rowsOf(f, ctx, tools.amtState, area);
    // 締切の日も言って聞かれたら（dueAnswer）、そのうち何件がその日のあいだに締め切るか。あれば、並べるのもそれだけ
    const { due, size: asksSize } = tools;
    const inTime = due ? rows.filter(r => !ENDED.has(r.state) && endsIn(r.end, due, today)) : [];
    const near = inTime.length ? inTime : rows;
    // 上限額の大きさも言って聞かれたら、合うものを額の大きい順に。1件も無ければ、もとの行を
    const sized = asksSize ? bySize(near, asksSize, near.length) : undefined;
    const list = sized?.fit.length ? sized.fit : near;
    const top = list.slice(0, max);
    const more = list.length > max ? [`ほかに${list.length - max}件あります。`] : [];
    const when = !due ? [] : [inTime.length ? `${rows.length > 1 ? 'このうち、' : ''}${dueText(due, today)}締め切るのは${inTime.length}件です。` : `${dueText(due, today)}締め切るものは、この中にありません。`];
    // 一覧（受付中の補助金）には、確かめた制度は並ばない。件数のちがいが分かるように、内わけを言う
    const both = f.grants.length && f.programs.length ? [`このうち${f.grants.length}件は受付中の補助金（Jグランツ）、${f.programs.length}件はこのサイトで確かめた制度です。`] : [];
    return {
      lines: due || sized
        ? [`${head}${countOf(rows)}。`, ...both, ...when, ...(sized ? [sized.line] : []), ...top.map(r => r.text), ...more, ...(sized?.blank ?? []), ...insideLine(f), ...maybeLine(f, words)]
        : [`${head}${countOf(rows)}。`, ...top.map(r => r.text), ...more, ...both, ...insideLine(f), ...maybeLine(f, words)],
      links: top.map(r => r.link),
      ...listActs(f, area, ctx),
      found: true,
      own: f.programs.length > 0
    };
  };

  /** 話題の答え（地域を言わないとき） */
  const byTopic = (words: readonly string[], max: number): Part => {
    const f = find(words, open, kept, ctx);
    // 市区町村の名前だけで聞かれたら、都道府県のときと同じに、全国が対象のものの数も言う
    const [word = ''] = words;
    const town = topics.length > 1 || words.length > 1 ? '' : isTown(word) ? word : cityOf(word);
    const nation = town ? open.filter(isWide).length : 0;
    // その市区町村のある都道府県が対象のものも（「八王子市」と、東京都のもの）。どれも、題がほかの市区町村の名前ではじまるなら、言わない
    const pref = town ? prefOfTown(question, town) : '';
    const inPref = pref ? open.filter(g => inArea(g.area, pref)) : [];
    const ofTowns = inPref.filter(headTown).length;
    const around =
      inPref.length > ofTowns
        ? saying(`${pref}が対象のものが${inPref.length}件あります${ofTowns ? `（題が市区町村の名前ではじまるもの${ofTowns}件も入れて）` : ''}。`, [openAct('', pref)])
        : null;
    const wide0 = nation ? saying(`${!size(f) ? '' : f.grants.some(isWide) ? 'これも入れて、' : 'このほか、'}全国が対象のものが${nation}件あります。`, [openAct('', NATION)]) : null;
    const wide = around && wide0 ? { ...wide0, lines: [...around.lines, ...wide0.lines], also: [...around.also, ...wide0.also] } : (around ?? wide0);
    if (size(f)) {
      const p = told(f, `${holding(words, f.used)}補助金・助成金は`, max, '', words);
      return wide ? { ...p, lines: [...p.lines, ...wide.lines], also: [...p.also, ...wide.also] } : p;
    }
    const none = [`${holding(words, asked(words))}補助金・助成金は、${nowhere}`, ...maybeLine(f, words), ...(wide?.lines ?? [])];
    const maybe = [...(f.maybe.length ? [openAct(townCore(words.find(townCore) ?? ''), '')] : []), ...(wide?.also ?? [])];
    const near = looserThan(words)
      .map(ws => find(ws, open, kept, ctx))
      .filter(size);
    const [g, ...others] = near;
    if (!g) return { lines: [...none, ...insideLine(f)], links: [], also: maybe, found: false };
    const only = words.length > 1 ? 'だけ' : '';
    const p = told(g, `${together(g.used.map(ws => quote(ws)))}${only}なら、`, max);
    // 語が2つ以上なら、終わりの語のものを並べて、ほかの語は件数だけ。聞かれたことばを言いかえた一覧は、押したときだけ開く
    const counts = (only ? others : []).map(x => ({ line: `${together(x.used.map(ws => quote(ws)))}だけなら、${size(x)}件です（${statesOf(rowsOf(x, ctx, tools.amtState))}）。`, ...listActs(x, '', ctx) }));
    return { ...p, loose: true, lines: [...none, ...p.lines, ...counts.map(c => c.line)], run: undefined, also: [...maybe, ...[p, ...counts].flatMap(c => [...(c.run ? [c.run] : []), ...c.also])] };
  };

  /** 「全国の」と言って聞かれたとき：どこからでも申し込めるものと、地域を限ったものを分けて言う */
  const byNation = (words: readonly string[]): Part[] => {
    const here = find(words, open.filter(isWide), words.length ? kept : [], ctx);
    if (!words.length) return [size(here) ? told(here, '受付中の補助金（Jグランツ）のうち、全国が対象のものは', ROWS, NATION) : saying(`受付中の補助金（Jグランツ）${open.length}件の中に、全国が対象のものはありません。`)];
    const other = find(
      words,
      open.filter(g => !isWide(g)),
      [],
      ctx
    );
    if (!size(here) && !size(other)) return [byTopic(words, ROWS)];
    const subsidy = `${holding(words, size(here) ? here.used : asked(words))}補助金・助成金で、全国が対象のものは`;
    return [
      size(here) ? told(here, subsidy, size(other) ? ROWS_EACH : ROWS, NATION, words) : saying(`${subsidy}、${nowhere}`),
      ...(size(other) ? [told(other, '地域を限ったものは、', size(here) ? ROWS_EACH : ROWS)] : [])
    ];
  };

  /** 聞かれた地域の言い方。地方は、どの都道府県として見たかを添える（「関西（滋賀県・京都府・大阪府・…）」） */
  const spelled = (place: string): string => (prefsOf(place).length > 1 ? `${place}（${prefsOf(place).join('・')}）` : place);
  const everyPlace = places.join('と');

  /** 地域だけを言って聞かれたとき（「大阪府の補助金は？」）。数は、いっしょに開く一覧（対象の地域の記録で絞る）と同じ */
  const byArea = (): Part[] => {
    const wide = open.filter(isWide);
    const nation = `全国が対象のものが${wide.length}件あ`;
    const found = places.map(place => {
      const recorded = open.filter(g => inArea(g.area, place));
      // 記録は「全国」で、題に名前があるもの
      return { place, recorded, titled: open.filter(g => !recorded.includes(g) && inPlace(g, place)) };
    });
    const titled = open.filter(g => found.some(f => f.titled.includes(g)));
    const cores = [...new Set(titled.flatMap(g => places.flatMap(place => coresInTitle(g.title, place))))];
    const of = titled[0] ? `（「${titled[0].title}」${titled.length > 1 ? 'など' : ''}）` : '';
    const also = titled.length ? `このほか、${nation}り、そのうち${titled.length}件は題に${quote(cores)}が入っています${of}。` : `このほか、${nation}ります。`;
    /** 全国が対象のものの行と、その一覧のボタン */
    const nationwide = (line: string): Part[] => (wide.length ? [saying(line, [openAct('', NATION)])] : []);
    const from = '受付中の補助金（Jグランツ）';
    const [only, more] = found;
    if (!only) return [];
    if (more) {
      const each = found.map(({ place, recorded }) =>
        recorded.length ? told(grantsOnly(recorded), `${spelled(place)}が対象のものは、`, ROWS_EACH, place) : saying(`${spelled(place)}が対象と記録されたものは、ありません。`)
      );
      return [saying(`${from}${open.length}件を、対象の地域の記録で見ました。`), ...each, ...nationwide(also)];
    }
    const at = spelled(only.place);
    if (only.recorded.length) return [told(grantsOnly(only.recorded), `${from}のうち、${at}が対象のものは`, ROWS, only.place), ...nationwide(also)];
    if (titled.length) return [told(grantsOnly(titled, [cores]), `${from}に、対象の地域の記録が${at}のものはありませんが、題に${quote(cores)}が入っているものは`, ROWS), ...nationwide(`これも入れて、${nation}ります。`)];
    const towns = wide.filter(headTown).length;
    return [
      saying(`${from}${open.length}件の中に、対象の地域が${at}と記録されたものはありません。`),
      ...nationwide(`${nation}ります${towns ? `（題に市区町村の名前があるもの${towns}件も、「全国」と記録されています）` : ''}。`)
    ];
  };

  /** 地域を言って聞かれたときの答え：その地域のものと、全国が対象のもの（その地域からも申し込める）を分けて言う。地域が2つ以上なら、地域ごとに */
  const byPlace = (words: readonly string[]): Part[] => {
    // 読み込めていないあいだに見られるのは、確かめた制度（どれも全国が対象）だけ
    if (late) return words.length ? [byTopic(words, ROWS)] : [];
    const local = open.filter(g => places.some(place => inPlace(g, place)));
    const rest = open.filter(g => !local.includes(g));
    const partial = find(words, rest.filter(g => isPartialArea(g.area)), [], ctx).grants;
    const [some] = partial;
    const unsure = some ? [saying(`対象の地域が「${some.area}」のように一部しか記録に無いもの${partial.length}件は、${everyPlace}が対象か分からないので、数えていません。`)] : [];
    if (!words.length) return [...byArea(), ...unsure];
    const national = rest.filter(isWide);
    const heres = places.map(place => ({
      place,
      f: find(
        words,
        local.filter(g => inPlace(g, place)),
        [],
        ctx
      )
    }));
    const here = heres.find(h => size(h.f))?.f;
    const wide = find(words, national, kept, ctx);
    const subsidy = `${holding(words, here ? here.used : asked(words))}補助金・助成金で、`;
    /** 言いかえて見つかったもの（言いかえた一覧は、押したときだけ開く） */
    const loosely = (from: readonly JGrant[], programs: readonly Program[]): Part[] => {
      for (const ws of looserThan(words)) {
        const near = [find(ws, from, [], ctx), find(ws, programs.length ? national : [], programs, ctx)];
        if (!near.some(size)) continue;
        const area = places.length > 1 ? '' : everyPlace;
        return near.flatMap((f, i) =>
          size(f) ? [pressed(told(f, `${together(f.used.map(ws => quote(ws)))}${words.length > 1 ? 'だけ' : ''}なら、${i ? NATION : everyPlace}が対象のものは、`, ROWS_EACH, i ? NATION : area))] : []
        );
      }
      return [];
    };
    if (!here && !size(wide)) return [saying(`${subsidy}${places.map(spelled).join('と')}が対象のものも、全国が対象のものも、${nowhere}`), ...loosely(local, kept), ...unsure];
    // 名前で聞かれた制度（「東京都のIT導入補助金は？」）が全国のものにあれば、言いかえない
    const byItsName = hasName(topic!) && wide.programs.some(p => [p.name, ...(p.aka ?? []).map(a => a.name)].some(n => unmarked(n).includes(unmarked(topic!.name))));
    const far = wide.grants.filter(g => elsewhere(g, places));
    const rows = size(wide) || places.length > 1 ? ROWS_EACH : ROWS;
    return [
      ...heres.map(({ place, f }, i) => {
        const head = `${i ? '' : subsidy}${spelled(place)}が対象のものは`;
        return size(f) ? told(f, i ? `${head}、` : head, rows, place, words) : saying(i ? `${head}、ありません。` : `${head}、${nowhere}`);
      }),
      ...(here || byItsName ? [] : loosely(local, [])),
      ...(size(wide) ? [told(wide, '全国が対象のものは、', here ? ROWS_EACH : ROWS, NATION)] : []),
      ...(far[0] ? [saying(`題に市や県の名前があるもの（「${far[0].title}」${far.length > 1 ? `など${far.length}件` : ''}）は、全国から申し込めても、その地域での事業が対象のことがあります。`)] : []),
      ...unsure
    ];
  };

  const everything = (): Part[] =>
    late ? [] : [open.length ? told(grantsOnly(open), '受付中の補助金（Jグランツ）は', ROWS) : saying('受付中の補助金（Jグランツ）は、このサイトのデータにありません。')];

  const programsAct: ReplyAction = { label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all' } };
  const retry = late === 'failed' ? [retryAct('jgrants')] : [];
  /** 見つかったものを、1つの答えにまとめる。届いたときに開くのは、はじめの答えと同じものが並ぶ一覧だけ（話題や地域が2つ以上なら、どれも押したときだけ） */
  const answer = (parts: readonly Part[], also: readonly string[] = []): TopicReply => {
    const action = topics.length > 1 || places.length > 1 ? undefined : parts[0]?.run;
    const lists = parts.flatMap(p => [...(p.run && p.run !== action ? [p.run] : []), ...p.also]);
    const sources = parts.flatMap(p => p.links).filter((l, i, ls) => isHttps(l.url) && ls.findIndex(x => x.url === l.url) === i);
    const acts = [...lists, ...((action || lists.length) && !parts.some(p => p.own) ? [] : [programsAct]), ...retry];
    return {
      text: [...parts.flatMap(p => p.lines), ...also, ...(late ? [LATE[late]] : []), CHECK_LINE].join('\n'),
      ...(parts.some(p => p.found && !p.loose) ? { found: true } : {}),
      ...(action ? { action } : {}),
      actions: acts.filter((a, i) => a.label !== action?.label && acts.findIndex(x => x.label === a.label) === i),
      ...(sources.length ? { sources } : {})
    };
  };

  /** 受付中の補助金の題を、そのまま打って聞かれたとき（話題として読めないか、当たらないとき） */
  const titled = (): TopicReply | null => {
    const t = byTitle(question, open);
    if (!t || tools.named.some(p => bareTitle(p.name).includes(bareTitle(t.name)))) return null;
    return { ...answer([told(grantsOnly(t.grants, [[t.name]]), `題に「${t.name}」が入っている補助金は`, ROWS)]), titled: true };
  };
  if (!topic || [...bareTitle(byTitle(question, open)?.name ?? '')].length >= TITLE_SURE) {
    const t = titled();
    if (t || !topic) return t;
  }

  if (!topic.all) {
    const found = topics.map(ws => find(ws, open, kept, ctx));
    const own = topic.name ? tools.byName(topic.name) : [];
    // 「創業型の持続化補助金」は、名前だけ（「持続化補助金」）より、質問の全体で選んだほうが細かい
    const finer = tools.named.length > 0 && tools.named.every(p => own.includes(p));
    const named = own.length && !finer ? own : tools.named;
    if (isNamed(topic, named, found, today)) {
      // 名前で聞かれた制度のことを、いつもの答えで。打った名前がそのまま制度の名前にあるのでなければ（「ものづくり補助金」）、
      // 同じことばの入ったものがほかにもあるとき、その数とボタンを添える
      const one = tools.one(named);
      const [words = []] = topics;
      const whole = named.some(p => [p.name, ...(p.aka ?? []).map(a => a.name)].some(n => unmarked(n).includes(unmarked(topic.name))));
      const rest = topic.name && !whole && topics.length === 1 && found[0] ? { ...found[0], programs: found[0].programs.filter(p => !named.includes(p)) } : null;
      if (!rest || !size(rest)) return one;
      const { run, also } = listActs(rest, '', ctx);
      return {
        ...one,
        text: `${one.text}\n${holding(words, rest.used)}補助金・助成金は、ほかに${size(rest)}件あります（${statesOf(rowsOf(rest, ctx, tools.amtState))}）。`,
        actions: [...(one.actions ?? []), ...(run ? [run] : []), ...also]
      };
    }
  }
  const [only = []] = topics;
  const parts = topic.all ? everything() : places[0] === NATION && !late ? byNation(only) : places.length ? byPlace(only) : topics.map(ws => byTopic(ws, topics.length > 1 ? ROWS_EACH : ROWS));

  // 補助金・助成金ではない制度（給付・手当・減免・融資）に当たるものがあれば、名前だけ
  const notes: string[] = [];
  const others = model.programs.filter(p => !isSubsidy(p) && topics.some(ws => ws.every(w => formsOf(w).some(x => has(fold(`${p.name}\n${p.who}`), x)))));
  const noKind = (topic.kinds ?? []).filter(k => !others.some(p => kindOf(k)?.test(p.kind)));
  if (others.length) {
    const names = others.slice(0, 3).map(p => `「${p.name}」（${p.kind}・${statusWord(p, today)}）`);
    notes.push(`補助金・助成金のほかでは、${names.join('、')}${others.length > names.length ? `など${others.length}件` : ''}があります。`);
  }
  if (noKind.length) notes.push(`いっしょに聞かれた${quote(noKind)}で、${together(only.map((w, i) => said(w, asked(only)[i]!)))}が名前や対象に入っているものは、このサイトで確かめた制度の中にありません。`);
  if (parts.some(p => p.found)) return answer(parts, notes);

  const byItsTitle = titled();
  if (byItsTitle) return byItsTitle;
  // 見つからなければ、画面は動かさない。サイトのほかの所に当たるものがあれば、さがすボタンを先に
  const words = topics.flat().join(' ');
  const search: ReplyAction[] = [...words].length > 1 && tools.hits(words) ? [{ label: searchLabel(words), run: { kind: 'search', query: words } }] : [];
  // 立場や業種を言って聞かれたら（「飲食店が使える補助金は？」）、その立場の制度の一覧を続ける（業種を限らない制度は、題に業種が入っていない）。
  // 受付中の補助金を読み込めなかったことは、その一覧も言う（待っているあいだは言わないので、ここで言う）
  const aud = audOf([...(topic.stances ?? []), ...topics.flat()]);
  const reply = tools.list(aud);
  const stance = aud !== 'all';
  const lines = [
    ...parts.flatMap(p => p.lines),
    ...notes,
    ...(late && !(stance && late === 'failed') ? [LATE[late]] : []),
    ...(search.length ? [`「${words}」の出てくるものは、下のボタンで、サイトの中をさがせます。`] : []),
    'このサイトに無い制度もあるので、担当省庁や市区町村のページで確かめてください。',
    ...(stance ? [`話題を限らなければ、${reply.text}`] : [])
  ];
  return {
    text: lines.join('\n'),
    actions: [...search, ...parts.flatMap(p => p.also), ...(reply.action ? [reply.action] : []), ...(stance ? (reply.actions ?? []) : retry)],
    ...(stance && reply.sources ? { sources: reply.sources } : {})
  };
}
