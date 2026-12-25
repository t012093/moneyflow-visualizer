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
import { PREFS } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { grantProgram } from '../lib/callProgram.ts';
import { dayText } from '../lib/dates.ts';
import { isOver, statusWord } from '../lib/find.ts';
import { fmtYen } from '../lib/format.ts';
import { areaLabel, areaNames, areaParts, filterJGrants, jgrantPhase, type JGrantPhase } from '../lib/jgrants.ts';
import { isHttps } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, jgrantKey } from '../lib/watch.ts';
import type { JGrant, Program, SourceLink } from '../types.ts';
import { retryAct, searchLabel } from './actions.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/* ---------- 質問を読む ---------- */

/** 読んだ話題 */
export interface GrantTopic {
  /** 別々に答える話題（「AIと半導体の補助金」なら2つ）。1つの話題の語は、どれも入っているものをさがす（「空き家の解体」） */
  topics: string[][];
  /** 地域（都道府県の名前）。言わなければ '' */
  pref: string;
  /** 話題と名詞をつなげて打った、名前のような言い方（「ものづくり補助金」）。「の」などが間にあれば '' */
  name: string;
  /** 話題も地域も言わずに、Jグランツの補助金を聞いている（「Jグランツの補助金は？」）。topics は空、pref は '' */
  all?: boolean;
  /** 話題といっしょに聞かれた、補助金・助成金ではないお金の制度（「創業の融資と補助金は？」の「融資」） */
  kinds?: string[];
}

/**
 * 補助金を聞く名詞。「給付金」「手当」「支援」「制度」は、人がもらうお金や、ほかの制度のことも言うので入れない
 * （「補助金制度」「補助金や助成金」は、ひとまとまりで読む）
 */
const NOUN = '(?:補助金|助成金|奨励金|支援金|補助|助成|公募)';
const NOUNS = new RegExp(`${NOUN}(?:(?:・|、|や|と|か)?${NOUN})*(?:制度)?`, 'g');
/** 補助金のあとに並べて聞かれた、ほかの種類のお金の制度（「補助金や融資は？」）。前に出して読む（「融資と補助金は？」） */
const AND_KIND = new RegExp(`(${NOUNS.source})(?:・|、|や|と|か)(融資|貸付金?|ローン|給付金|手当|減税|控除|減免)(?=は|が|を|も|って|[\\s、]|$)`);
/** 話題の区切りになる、前の名詞（「省エネの補助金と空き家の補助金は？」の「補助金と」） */
const NOUNS_AND = new RegExp(`${NOUNS.source}(?:とか|と|や|か|も)?`, 'g');

/** たずねることばの終わり（「ありますか」の「か」、「あるんですか」の「んですか」など） */
const ASKS = '(?:です|なの|の)?(?:か|かな|かしら|でしょうか|んですか|んでしょうか|っけ|よね|の)?';
/** できる・受けられる・募集している、の言い方 */
const CAN =
  '(?:ある|あります|ない|ありません|出る|出ます|出てる|出ている|出ています|使える|使えます|もらえる|もらえます|受けられる|受けられます|利用できる|利用できます|申請できる|申請できます|応募できる|応募できます|申し?込める|申し?込めます|募集中|受付中|募集している|募集しています|受け付けている|受け付けています)';
/** 名詞のあとが、このどれかなら、「その補助金はあるか・どれか・いつまでか・いくらか」を聞いている。ほか（「はどうなった？」「の予算は？」「との違いは？」）は読まない */
const TAIL = new RegExp(
  `^(?:って|とか|など)?(?:は|が|を|も|なら)?[、\\s]*(?:${[
    `(?:何か|なにか|いま|今|現在|まだ)?${CAN}${ASKS}`,
    `(?:何|なに|どれ|どんなもの|どんなの|どんな補助金|どんな助成金|どういうもの|いくつ|何件)(?:が|は)?${CAN}?${ASKS}`,
    '(?:について|に関して)?(?:教えて|おしえて|知りたい|見たい|見せて|探して|さがして|調べて|一覧)(?:ください|下さい|ほしい|欲しい|いる|います|です|のですが|んですが|んだけど)?',
    `の?(?:締め?切り?|しめきり|申請期限|期限|募集期間|受付期間)(?:は|って)?(?:いつ(?:まで)?)?${ASKS}`,
    `いつまで${CAN}?${ASKS}`,
    `の?(?:上限額?|金額|補助額)(?:は|って)?(?:いくら(?:まで)?)?${ASKS}`,
    `いくら(?:まで)?${CAN}?${ASKS}`,
    'の?(?:一覧|情報|募集|リスト)(?:は|を)?(?:教えて|見せて)?(?:ください|下さい)?'
  ].join('|')})?$`
);

/** 話しはじめのことば（「えっと…」「すみません、」） */
const OPENER = /^(?:えっと|ええと|あの|すみません|すいません|ところで|じゃあ|では|あと|ちなみに|それと)[、,…‥\s]+/;
/** 話題のあとの言い方（「に関する」「のための」「向けの」「に使える」「を買うときの」）。空白にして、語の切れ目にする */
const LINKS: readonly RegExp[] = [
  // 「事業を始めるとき」「会社を作りたい人」は、下で「創業」に読みかえてある
  /(?:に|と)(?:関する|関係する|関連する|関わる|対する|向けた|ついての|かかる)/g,
  /の(?:ため|為)(?:の|に)?/g,
  /(?:向け|むけ)の?/g,
  /(?:に|が|で|は|も)?(?:いま|今|すぐ)?(?:使える|使えそうな|利用できる|活用できる|申請できる|応募できる|申し?込める|受けられる|もらえる|対象になる)/g,
  /(?:を|が|に)(?:買う|買いたい|買い替える|入れる|入れたい|付ける|つける|つけたい|建てる|建てたい|直す|直したい|開く|開きたい|始める|始めたい|作る|作りたい|雇う|雇いたい|借りる|借りたい|受け入れる|増やす|減らす|広げる|出す)(?:とき|時|ため|場合|人|会社|企業)?(?:の|に|が)?/g,
  /を?(?:する|したい|した|している)(?:とき|時|ため|場合|人|会社|企業)?(?:の|に|が)?/g
];
/** 事業を始める、の言い方。題に書いてあることば（創業・起業・開業）でさがす */
const STARTING =
  /(?:新しく|新しい|新たに|新たな)?(?:事業|商売|ビジネス|会社|法人)を(?:始める|始めたい|はじめる|はじめたい|立ち上げる|立ち上げたい|起こす|起こしたい|興す|作る|作りたい|つくる|つくりたい|設立する|設立したい)(?:とき|時|ため|場合|人|方)?(?:の|に|が)?/g;
/** 語の切れ目の記号。中点と読点は、別の話題の区切り（「AI・半導体」） */
const EDGE = /[\s「」『』（）()【】［］[\]"“”…‥→⇒]/;
const OR_MARK = /[・、,，/／]/;
/** 語の字（漢字・カタカナ・英数字）。ほかの記号（「R&D」「e-Tax」）が入っていれば読まない */
const LETTERS = /^[\p{Script=Han}\p{Script=Katakana}ー々〆ヶa-zA-Z0-9]+$/u;
/** 語のあとの、ちょうど助詞のかな。「と」「や」「か」は、別の話題の区切り */
const PARTICLE = /^(?:の|は|が|を|に|へ|と|や|か|で|も|への|での|では|には|とか|などの|からの)$/;
const OR_WORD = /^(?:と|や|か|とか)$/;
/** 送りがな：語の中や終わりのかな（空き家・働き方改革・賃上げ・子ども食堂・障がい者・引っ越し）。言い切りの形（使う・困る・働く）は入れない */
const OKURI = /^(?:き|ぎ|し|じ|ち|み|び|り|い|け|げ|え|せ|て|ね|べ|め|れ|っ|がい|ども|づくり|きこもり|まもり)$/;
/** 「い」のつく、ようすのことば（古い家・若い人・高い機械）は、話題の語ではない */
const ADJECTIVE = /[古若高安良悪広狭寒暑長短重軽強弱多近遠早速深浅太細固甘辛]$/;
/** かなだけの話題 */
const KANA_WORD = /^(?:ものづくり|まちづくり|まちおこし|がん|ごみ|いじめ|くるま|すまい|きのこ|りんご|みかん|ぶどう|いちご|いのしし)$/;
/** かなで始まる語のはじめ（お米・ひとり親・ふるさと納税・さいたま市） */
const KANA_HEAD = /^(?:お|ご|ひとり|ふるさと|がん|うつ|ごみ|いじめ|ものづくり|まちづくり|こども|さいたま|つくば|いわき|うるま|むつ|みやま|うきは|さくら|にかほ|つがる|たつの|ひたちなか|みどり)$/;
/** 話題の前に置くだけのことば */
const FILLER = /^(?:いま|まだ|どんな|なにか|とくに|もっと|ほかに)$/;

/** 立場：Jグランツの補助金は、どれも事業者や団体が申し込むものなので、話題のほかに言われても、さがすことばにしない */
const STANCE = /^(?:中小企業|中小企業者|小規模事業者|小規模企業|零細企業|事業者|企業|会社|法人|個人事業主|フリーランス|自営業|自営業者|NPO|NPO法人|団体)$/i;
/** Jグランツの名前。話題や地域といっしょに言われたら、外しても同じ（いつも見ている） */
const JGRANTS = /^(?:Jグランツ|jGrants)$/i;
/** 外しても、聞かれたことが変わらない語（受付中のものを答えるので、「いま」「今年度の」も同じ） */
const DROP = /^(?:今|現在|最新|最近|今年|今年度|受付中|募集中|公募中|人気|主|全国|補助金|助成金|支援金|奨励金|補助|助成|公募|支援|支援策|制度|情報|一覧)$/;
/** することや費用の言い方。ほかの語があれば、さがすことばにしない（「太陽光パネルの設置の補助金」）。これだけなら話題（「設備の補助金」） */
const DOING = /^(?:導入|購入|設置|整備|活用|利用|実施|取得|交換|更新|工事|費用|経費|対策|対応|促進|推進|事業|設備|機器|投資|設備投資)$/;
/** 人の立場と暮らしのこと。これだけで聞かれたら読まない（「高齢者受入れ」「障害者雇用」のように、ほかの語とつながれば話題） */
const PERSON =
  /^(?:子|子育て|子育て世帯|子育て家庭|子ども|こども|子供|子供たち|児童|家庭|世帯|家族|親|ひとり親|ひとり親家庭|ひとり親世帯|一人親|母子|父子|母子家庭|父子家庭|出産|妊娠|妊婦|育児|育休|産休|産後|結婚|離婚|新婚|高齢者|老人|お年寄り|シニア|年金|年金生活者|学生|大学生|高校生|中学生|小学生|留学生|若者|女性|男性|主婦|主夫|障害者|障がい者|障害|障がい|外国人|病気|難病|失業|失業者|無職|求職者|生活困窮者|低所得|低所得者|低所得世帯|非課税世帯|生活保護|引きこもり|不登校|不妊|不妊治療|医療費|家賃|学費|授業料|奨学金|保育料|給食費|食費|生活費|会社員|正社員|パート|アルバイト|派遣社員|労働者|個人|自分|被災者|移住|移住者|留学|就職|転職|副業|引っ越し|住民|市民|国民)$/;
/** 「子育て支援」「高齢者対策」も、人の立場のこと */
const isPerson = (w: string): boolean => PERSON.test(w) || PERSON.test(w.replace(/(?:支援|対策|関係|関連)$/, ''));
/** いくつもの都道府県を言う地域と、どこか分からない地域。題のことばとしてさがすと、その中の県の補助金を落とすので、読まない */
const WIDE = /^(?:東北|関東|北関東|南関東|首都圏|甲信越|北陸|東海|中部|関西|近畿|中国地方|山陰|山陽|四国|九州|地方|地元|国内|府内|県内|市内|町内|村内|区内)$/;
/** 時・手続き・ようすを言う、かなまじりの語（「年明け」「年度初め」「受け付け」「狙い目」）。話題ではないので読まない（かなの無い語は local.ts の NOT_TOPIC） */
const NOT_KANA_TOPIC = /(?:明け|始め|初め|終わり|過ぎ)$|^(?:手続き|受け付け|受付け|申し込み|申込み|締め切り|締切り|問い合わせ|取り組み|狙い目|再開|再募集)$/;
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
function wordsIn(piece: string): Word[] | null {
  const out: Word[] = [];
  let cur = '';
  let or = false;
  const cut = (particle: string): void => {
    if (cur) out.push({ w: cur, or });
    cur = '';
    or = OR_WORD.test(particle);
  };
  const runs = piece.match(/[ぁ-ゖ]+|[^ぁ-ゖ]+/gu) ?? [];
  for (const [i, r] of runs.entries()) {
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

const PREF_CORE = /[都府県]$/;
/** 都道府県の名前（「東京」「東京都」「東京都内」「都内」→「東京都」）。都道府県でなければ '' */
function prefOf(w: string): string {
  if (w === '都内') return '東京都';
  if (w === '道内') return '北海道';
  const t = w.replace(/内$/, '');
  return PREFS.find(p => p === t || p.replace(PREF_CORE, '') === t) ?? '';
}

/** きょうの年度・年を、数字で言ったもの（「令和8年度」「2026年度」「2026年」） */
function isThisYear(w: string, today: string): boolean {
  const year = Number(today.slice(0, 4));
  const fy = Number(today.slice(5, 7)) < 4 ? year - 1 : year;
  return [`令和${fy - 2018}年度`, `${fy}年度`, `令和${year - 2018}年`, `${year}年`].includes(w);
}

/** 質問を読むときに要るもの */
export interface ReadTools {
  /** 時・ようす・数の言い方だけでできた語（「来月」「高額」「65歳以上」）ではないか（local.ts の topicRun） */
  isTopic: (word: string) => boolean;
  today: string;
}

/** 質問が、話題か地域を言って補助金を聞く1文なら、その話題と地域。1字の語は、見ることばを決めてあるもの（SAME の「車」「家」など）だけ */
export function readGrantTopic(question: string, tools: ReadTools): GrantTopic | null {
  const q = question
    .normalize('NFKC')
    // 「…」は、そろえると「...」になる（「えっと…省エネの補助金は？」）
    .replace(/\.{2,}/g, ' ')
    .trim()
    .replace(/[?!。.…\s]+$/u, '')
    .replace(AND_KIND, '$2と$1');
  if ([...q].length > 80 || /[?!。\n]/.test(q)) return null;
  for (const m of [...q.matchAll(NOUNS)].reverse()) {
    if (!TAIL.test(q.slice(m.index + m[0].length))) continue;
    if (m[0].startsWith('公募') && NOT_A_CALL.test(q.slice(0, m.index).trimEnd())) return null;
    const topic = topicOf(q.slice(0, m.index).replace(OPENER, '').replace(NOUNS_AND, '、'), m[0].replace(/制度$/, ''), tools);
    if (topic) return topic;
  }
  return null;
}

/** 英字の略語（「IT」「AI」「BCP」）と、数字の入ったもの（「V2H」「5G」） */
const ACRONYM = /^[A-Z]{2,5}$/;
const CODE = /^(?=.*[A-Z])[A-Z\d]{2,5}$/;

/** 1度に答える話題の数と、1つの話題の語の数 */
const MOST_TOPICS = 3;
const MOST_WORDS = 3;

function topicOf(head: string, noun: string, { isTopic, today }: ReadTools): GrantTopic | null {
  const h = LINKS.reduce((s, re) => s.replace(re, ' '), head.replace(STARTING, ' 創業 '))
    // 英字の語のあいだの空白は、1つの語の中（「Go To」）。略語が2つ並んだもの（「IT AI」）は、別の語
    .replace(/([a-z\d]+) +(?=([a-z\d]+))/gi, (_, a: string, b: string) => (CODE.test(a) && CODE.test(b) ? `${a} ` : a))
    // 「」で囲んだ語のあとの助詞（「「省エネ」と「空き家」の補助金」）
    .replace(/」(?:と|や|か|とか)(?=「)/g, '、')
    .replace(/」[のはがをにで]/g, ' ');
  const topics: string[][] = [];
  const kinds: string[] = [];
  let pref = '';
  let jgrants = false;
  let end = '';
  // 次の語が、別の話題のはじめか
  let or = true;
  for (const part of h.split(new RegExp(`(${OR_MARK.source})|${EDGE.source}`))) {
    if (!part) continue;
    // 記号と、空白のあとの助詞（「IT の補助金」と、英字のあとに空白を打つことがある）
    if (OR_MARK.test(part) || PARTICLE.test(part)) {
      or ||= OR_MARK.test(part) || OR_WORD.test(part);
      continue;
    }
    const words = wordsIn(part);
    if (!words) return null;
    for (const x of words) {
      end = x.w;
      or ||= x.or;
      // 「大阪府堺市」「堺市内」は「堺市」で見る（題に入っているのは、市区町村の名前）
      const w = PREFS.reduce((s, p) => (s.startsWith(p) && /.[市区町村]$/.test(s.slice(p.length)) ? s.slice(p.length) : s), x.w.replace(/(?<=.[市区町村])内$/, ''));
      jgrants ||= JGRANTS.test(w);
      if (JGRANTS.test(w) || STANCE.test(w) || DROP.test(w) || isThisYear(w, today)) continue;
      if (kindOf(w)) {
        kinds.push(w);
        continue;
      }
      if (isPerson(w) || WIDE.test(w) || AROUND.test(w) || NOT_KANA_TOPIC.test(w) || OFFICE.test(w)) return null;
      const p = prefOf(w);
      if (p) {
        if (pref) return null;
        pref = p;
        continue;
      }
      if ([...w].length === 1 ? !SAME.has(w) : !isTopic(w)) return null;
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
  if (!topics.length && !pref && jgrants) return { topics: [], pref, name: '', all: true };
  if (!kept.length && !pref) return null;
  if (kept.length > MOST_TOPICS || (pref && kept.length > 1) || kept.some(ws => ws.length > MOST_WORDS)) return null;
  return { topics: kept, pref, name: end && h.endsWith(end) ? end + noun : '', ...(kinds.length ? { kinds } : {}) };
}

/* ---------- 題や対象の中を見る ---------- */

/** 同じものの、ほかの書き方と言い方。どれで聞かれても、どれも見る。ほかの字とつながった語でも、書きかえて見る（「省エネ診断」→「省エネルギー診断」） */
const TWINS: readonly string[] = [
  '省エネ 省エネルギー',
  '再エネ 再生可能エネルギー',
  'EV 電気自動車',
  'AI 人工知能',
  '空き家 空家',
  '障がい 障害',
  '子ども こども 子供',
  '熊 クマ',
  'ごみ ゴミ 廃棄物',
  '起業 創業 開業',
  'リフォーム 改修',
  'テレワーク 在宅勤務 リモートワーク',
  '脱炭素 カーボンニュートラル ゼロカーボン 低炭素',
  '知財 知的財産',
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
  'DX IT ICT デジタル化 > DX IT ICT デジタル',
  '防災 > 防災 災害',
  '特許 > 特許 知的財産',
  '輸出 > 輸出 海外進出 海外展開',
  '飲食店 レストラン カフェ 居酒屋 > 飲食',
  '農家 農業 農業者 > 農家 農業 農産',
  '漁業 漁師 漁業者 > 漁業 漁船 水産',
  'ホテル 旅館 民宿 宿泊施設 > ホテル 旅館 宿泊'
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
  const core = /^([^\d]{2,})[市区町村]$/.exec(word)?.[1] ?? '';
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
  return [word];
}

/** 語の途中に同じ字が入っているだけの語（「がんばる」の「がん」、「久留米」の「米」、「職場環境」の「環境」）。当たったと数えない */
const INSIDE: Readonly<Record<string, RegExp>> = {
  がん: /がんば[るろれ]?/g,
  車: /駐車場?|電車|列車|歯車|風車|水車|車いす|車椅子/g,
  米: /久留米|米国|日米|欧米|南米|北米|米沢|米子|米原/g,
  熊: /熊本|熊谷|熊野|熊取/g,
  保育: /確保育成?/g,
  京都: /東京都/g,
  環境: /(?:職場|勤務|労務|労働|就業|就労|受入れ?|受け入れ)環境/g,
  セキュリティ: /セキュリティトークン/g,
  水産: /農林水産/g,
  電気: /電気自動車/g,
  医師: /歯科医師/g,
  ガス: /温室効果ガス/g
};

/** 文 text（fold したもの）に、ことば w が入っているか。'inside'：語の途中に同じ字が入っているだけ */
function holds(text: string, w: string): 'yes' | 'inside' | 'no' {
  const t = fold(w);
  if (!text.includes(t)) return 'no';
  // 英字だけの語は、英字の続きの途中では当てない（「IT」が「SITE」に当たらないように。ちがう語なので、途中に入っているものとしても言わない）
  if (/^[a-z]+$/.test(t)) return new RegExp(`(?<![a-z])${t}(?![a-z])`).test(text) ? 'yes' : 'no';
  // 市区町村の名前は、ほかの名前の終わりには当てない（「東広島市」の「広島市」）
  if (/.[市区町村]$/.test(t)) return new RegExp(`(?<![\\p{Script=Han}])${t}|(?<=[都道府県郡市])${t}`, 'u').test(text) ? 'yes' : 'inside';
  const inside = INSIDE[t];
  return !inside || text.replace(inside, '｜').includes(t) ? 'yes' : 'inside';
}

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
    const at = core ? ctx.model.data.jgrants.items.filter(g => !isWide(g) && holds(fold(g.title), w) === 'yes').map(g => g.area) : [];
    return { core, at: new Set(at) };
  });
  const all = (raw: string, g?: JGrant): boolean => {
    const text = fold(raw);
    const got = looks.map((ws, i) => {
      const yes = ws.filter(w => holds(text, w) === 'yes');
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
    const near = looks.map(ws => ws.filter(w => holds(text, w) !== 'no'));
    if (near.every(ws => ws.length)) {
      inside++;
      for (const w of near.flat()) for (const m of text.match(INSIDE[fold(w)] ?? /$^/g) ?? []) insideWords.add(m);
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

/** 対象地域の記録に、都道府県 pref の名前があるか（一覧を地域で絞るときと同じ） */
const recordedIn = (g: JGrant, pref: string): boolean => areaNames(g.area).includes(pref);
/** 都道府県 pref の補助金か：対象地域に入っているか、題にその名前があるもの（「京都市…」は、対象地域が「全国」と記録されていても、京都府） */
const inPref = (g: JGrant, pref: string): boolean => recordedIn(g, pref) || holds(fold(g.title), pref.replace(PREF_CORE, '')) === 'yes';
const isWide = (g: JGrant): boolean => areaParts(g.area).includes('全国');
/** 対象地域の名前が、一部しか記録に無いもの（「北海道・宮城県・茨城県など15地域」） */
const isPartial = (g: JGrant): boolean => /など\d+地域/.test(g.area);

/* ---------- 答える ---------- */

/** 1つの話題で並べる行の数（話題が2つ以上のときと、地域のほかに全国のものを並べるときは、1つにつき ROWS_EACH） */
const ROWS = 5;
const ROWS_EACH = 3;

export interface TopicTools {
  isTopic: (word: string) => boolean;
  /** 質問が名前で指している制度（local.ts の namedPrograms）。話題の語がどれもその名前にあれば、その制度のことを聞いている */
  named: readonly Program[];
  /** ことばでサイトの中をさがして、当たるか（local.ts の SiteHits）。見つからなかったときだけ使う（大きなファイルを待つことがある） */
  hits: (words: string) => boolean;
  /** named のことの、いつもの答え（local.ts） */
  one: () => ChatReply;
  /** 確かめた制度の、金額の目安ときょうの状態（local.ts の amtState） */
  amtState: (p: Program) => string;
  /** 話題を外したときの、これまでの一覧の答え。stance は、立場や業種を言って聞かれたときか */
  list: () => { reply: ChatReply; stance: boolean };
}

const PHASE: Readonly<Record<JGrantPhase, string>> = { open: '受付中', soon: '受付前', held: '依頼済みの人だけ', closed: '受付終了', procedure: '受付終了' };
/** 状態の並び（受け付けているものから） */
const ORDER = ['受付中', '受付前', 'これから', '通年', '依頼済みの人だけ', '締切を過ぎました', '受付終了'];

interface Row {
  state: string;
  end: string;
  text: string;
  link: SourceLink;
}

function rowsOf(f: Found, ctx: ChatContext, amtState: TopicTools['amtState']): Row[] {
  const { model, today } = ctx;
  const grants = f.grants.map((g): Row => {
    const state = PHASE[jgrantPhase(g, today, grantProgram(g, model))];
    const start = state === '受付前' && g.start ? `${dayText(g.start, today)}から` : '';
    const until = g.end ? deadlinePhrase(deadlineTile(model.watchIndex, { key: jgrantKey(g.id), title: g.title, date: g.end }, today), today) : '締切の記載なし';
    const now = [state, start, until].filter(Boolean).join('・');
    const cap = fmtYen(g.maxAmount);
    const area = areaLabel(g.area);
    return { state, end: g.end ?? '9999', text: `・${g.title}${area ? `（${area}）` : ''}：${cap ? `上限 ${cap}（${now}）` : now}`, link: { name: g.title, url: g.url } };
  });
  const programs = f.programs.map(
    (p): Row => ({
      state: statusWord(p, today),
      end: p.deadline ?? '9999',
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

/** 「「空き家」か「空家」」。ほかの語を含む語は、短いほうだけを言う（「省エネ」と「省エネルギー」） */
const quote = (ws: readonly string[]): string =>
  ws
    .filter(w => !ws.some(x => x !== w && fold(w).includes(fold(x))))
    .map(w => `「${w}」`)
    .join('か');
/** 題や対象の中を見たことば。聞かれたことばが入っていなければ、何に近いことばかも（「「家」に近い「住宅」」） */
const said = (word: string, forms: readonly string[]): string => (forms.some(w => fold(w) === fold(word)) ? quote(forms) : `「${word}」に近い${quote(forms)}`);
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
  const at = area && f.grants.every(g => areaNames(g.area).includes(area)) ? area : '';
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
  /(?:導入|購入|設置|整備|活用|利用|実施|取得|対策|対応|支援|促進|推進|関係|関連|設備|機器|施設|向上|強化|改善|普及|削減|投資|建設|雇用|引き?上げ|費用|費|工事|事業者|業者|業|事業|用|化|等|系|時|前|後|期)$/;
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
function looser(words: readonly string[], isTopic: ReadTools['isTopic']): string[][] {
  if (words.length > 1) {
    const isTown = (w: string): boolean => /.[市区町村]$/.test(w);
    return [...words.filter(isTown), ...words.filter(w => !isTown(w)).reverse()].map(w => [w]);
  }
  const [word = ''] = words;
  const pieces = piecesOf(word).filter(w => !DOING.test(w));
  return [pieces, [word.replace(LOOSE_END, '')]].filter(ws => ws.length && ws.join('') !== word && ws.every(w => [...w].length > 1 && isTopic(w)));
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
}
const saying = (line: string, also: ReplyAction[] = []): Part => ({ lines: [line], links: [], also, found: false });

/** 話題の区切りの記号を外した名前（「ものづくり・商業・サービス」と「ものづくり商業サービス」は同じ） */
const unmarked = (s: string): string => fold(s).replace(/[・、,，/／]/g, '');

/**
 * 話題ではなく、名前で指している制度（named）のことを聞いているか。制度の名前や前の名前を、そのまま打った（「旧IT導入補助金」）か、
 * 地域を言わず、話題の語がどれもその名前にあり、次のどれかのとき：打った名前がそのまま入っている（「持続化補助金」）、名前のような言い方で、語が制度の名前の、かっこの外にある（「ものづくり補助金」。
 * 受付が終わった日からあとも、同じ制度のことを答える）か、その制度がまだ受け付けている、ほかに当たるものが無い（「AIの補助金」）。
 * 中点の入った長い名前（「ものづくり・商業・サービス生産性向上促進補助金」）は、はじめの2つの語がつづけて名前にあれば、その制度
 */
function isNamed(topic: GrantTopic, named: readonly Program[], found: readonly Found[], today: string): boolean {
  const names = named.flatMap(p => [p.name, ...(p.aka ?? []).map(a => a.name)]).map(fold);
  if (!names.length || topic.pref) return false;
  if (names.some(n => fold(topic.name).includes(n))) return true;
  if (topic.name && topic.topics.length > 1 && names.some(n => unmarked(n).includes(unmarked(topic.topics.slice(0, 2).flat().join(''))))) return true;
  const inNames = (ns: readonly string[]): boolean => topic.topics.flat().every(w => ns.some(n => formsOf(w).some(x => holds(n, x) === 'yes')));
  if (!inNames(names)) return false;
  if (topic.name && (names.some(n => n.includes(fold(topic.name))) || inNames(names.map(n => n.replace(/\(.*?\)/g, ''))) || named.some(p => !isOver(p, today)))) return true;
  return found.every(f => !f.grants.length && f.programs.every(p => named.includes(p)));
}

/** 話題か地域で聞かれた補助金の答え。読めない質問と、名前で聞かれた制度のことは null（これまでの答えのまま） */
export function grantTopicAnswer(question: string, ctx: ChatContext, tools: TopicTools): ChatReply | null {
  const { model, today } = ctx;
  const topic = readGrantTopic(question, { isTopic: tools.isTopic, today });
  if (!topic) return null;
  const { topics, pref } = topic;

  const late = fileUnsure(model.data, 'jgrants');
  const open = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today);
  const kept = model.programs.filter(isSubsidy);
  const scope = late ? `このサイトで確かめた補助金・助成金${kept.length}件の中` : `受付中の補助金（Jグランツ）${open.length}件と、このサイトで確かめた補助金・助成金${kept.length}件の中`;
  const size = (f: Found): number => f.grants.length + f.programs.length;
  /** 「題や対象に「省エネ」が入っている」 */
  const holding = (words: readonly string[], forms: readonly (readonly string[])[]): string => `題や対象に${together(words.map((w, i) => said(w, forms[i]!)))}が入っている`;
  if (!topic.all) {
    const found = topics.map(ws => find(ws, open, kept, ctx));
    if (isNamed(topic, tools.named, found, today)) {
      // 名前で聞かれた制度のことを、いつもの答えで。打った名前がそのまま制度の名前にあるのでなければ（「ものづくり補助金」）、
      // 同じことばの入ったものがほかにもあるとき、その数とボタンを添える
      const [words = []] = topics;
      const whole = tools.named.some(p => fold(p.name).includes(fold(topic.name)));
      const rest = topic.name && !whole && topics.length === 1 && found[0] ? { ...found[0], programs: found[0].programs.filter(p => !tools.named.includes(p)) } : null;
      if (!rest || !size(rest)) return null;
      const one = tools.one();
      const { run, also } = listActs(rest, '', ctx);
      return {
        ...one,
        text: `${one.text}\n${holding(words, rest.used)}補助金・助成金は、ほかに${size(rest)}件あります（${statesOf(rowsOf(rest, ctx, tools.amtState))}）。`,
        actions: [...(one.actions ?? []), ...(run ? [run] : []), ...also]
      };
    }
  }
  /** 見つかったものの行。head は「…は」まで。words は、市区町村の名前を聞かれたときに、書き方のちがう題のことを言うため */
  const told = (f: Found, head: string, max: number, area = '', words: readonly string[] = []): Part => {
    const rows = rowsOf(f, ctx, tools.amtState);
    const top = rows.slice(0, max);
    const more = rows.length > max ? [`ほかに${rows.length - max}件あります。`] : [];
    // 一覧（受付中の補助金）には、確かめた制度は並ばない。件数のちがいが分かるように、内わけを言う
    const both = f.grants.length && f.programs.length ? [`このうち${f.grants.length}件は受付中の補助金（Jグランツ）、${f.programs.length}件はこのサイトで確かめた制度です。`] : [];
    return {
      lines: [`${head}${countOf(rows)}。`, ...top.map(r => r.text), ...more, ...both, ...insideLine(f), ...maybeLine(f, words)],
      links: top.map(r => r.link),
      ...listActs(f, area, ctx),
      found: true
    };
  };

  /** 話題の答え（地域を言わないとき） */
  const byTopic = (words: readonly string[], max: number): Part => {
    const f = find(words, open, kept, ctx);
    if (size(f)) return told(f, `${holding(words, f.used)}補助金・助成金は`, max, '', words);
    const none = [`${holding(words, words.map(formsOf))}補助金・助成金は、このサイトのデータにありません（${scope}）。`, ...maybeLine(f, words)];
    const maybe = f.maybe.length ? [openAct(townCore(words.find(townCore) ?? ''), '')] : [];
    const near = looser(words, tools.isTopic)
      .map(ws => find(ws, open, kept, ctx))
      .filter(size);
    const [g, ...others] = near;
    if (!g) return { lines: [...none, ...insideLine(f)], links: [], also: maybe, found: false };
    const only = words.length > 1 ? 'だけ' : '';
    const p = told(g, `${together(g.used.map(quote))}${only}なら、`, max);
    // 語が2つ以上なら、終わりの語のものを並べて、ほかの語は件数だけ。聞かれたことばを言いかえた一覧は、押したときだけ開く
    const counts = (only ? others : []).map(x => ({ line: `${together(x.used.map(quote))}だけなら、${size(x)}件です（${statesOf(rowsOf(x, ctx, tools.amtState))}）。`, ...listActs(x, '', ctx) }));
    return { ...p, lines: [...none, ...p.lines, ...counts.map(c => c.line)], run: undefined, also: [...maybe, ...[p, ...counts].flatMap(c => [...(c.run ? [c.run] : []), ...c.also])] };
  };

  /** 地域を言って聞かれたときの答え：その地域のものと、全国が対象のもの（その地域からも申し込める）を分けて言う */
  const byPref = (words: readonly string[]): Part[] => {
    const local = open.filter(g => inPref(g, pref));
    const rest = open.filter(g => !local.includes(g));
    const here = find(words, local, [], ctx);
    const wide = find(words, rest.filter(isWide), words.length ? kept : [], ctx);
    const partial = find(words, rest.filter(isPartial), [], ctx).grants;
    const [some] = partial;
    const unsure = some ? [saying(`対象の地域が「${some.area}」のように一部しか記録に無いもの${partial.length}件は、${pref}が対象か分からないので、数えていません。`)] : [];
    if (!words.length) {
      // 数は、いっしょに開く一覧（対象の地域の記録で絞る）と同じにする。題に名前があるだけのもの（記録は「全国」）は、分けて言う
      const core = `「${pref.replace(PREF_CORE, '')}」`;
      const recorded = here.grants.filter(g => recordedIn(g, pref));
      const titled = here.grants.filter(g => !recordedIn(g, pref));
      const first = !size(here)
        ? [saying(`受付中の補助金（Jグランツ）${open.length}件の中に、${pref}が対象のものはありません。`)]
        : !recorded.length
          ? [told(here, `受付中の補助金（Jグランツ）に、対象の地域の記録が${pref}のものはありませんが、題に${core}が入っているものは`, ROWS, pref)]
          : [
              told({ ...here, grants: recorded }, `受付中の補助金（Jグランツ）のうち、${pref}が対象のものは`, ROWS, pref),
              ...(titled[0] ? [saying(`題に${core}が入っていて、対象の地域の記録が「${areaLabel(titled[0].area)}」のものも、${titled.length}件あります（「${titled[0].title}」${titled.length > 1 ? 'など' : ''}）。`)] : [])
            ];
      return [...first, ...(size(wide) ? [saying(`このほか、全国が対象のものが${size(wide)}件あります。`, [openAct('', '全国')])] : []), ...unsure];
    }
    const subsidy = `${holding(words, size(here) ? here.used : words.map(formsOf))}補助金・助成金で、${pref}が対象のもの`;
    if (!size(here) && !size(wide)) {
      const none = saying(`${subsidy}も、全国が対象のものも、このサイトのデータにありません（${scope}）。`);
      for (const ws of looser(words, tools.isTopic)) {
        const near = [find(ws, local, [], ctx), find(ws, rest.filter(isWide), kept, ctx)];
        if (!near.some(size)) continue;
        // 言いかえた一覧は、押したときだけ開く
        const parts = near.flatMap((f, i): Part[] => {
          if (!size(f)) return [];
          const p = told(f, `${together(f.used.map(quote))}${words.length > 1 ? 'だけ' : ''}なら、${i ? '全国' : pref}が対象のものは、`, ROWS_EACH, i ? '全国' : pref);
          return [{ ...p, run: undefined, also: [...(p.run ? [p.run] : []), ...p.also] }];
        });
        return [none, ...parts, ...unsure];
      }
      return [none, ...unsure];
    }
    return [
      size(here) ? told(here, `${subsidy}は`, size(wide) ? ROWS_EACH : ROWS, pref, words) : saying(`${subsidy}は、このサイトのデータにありません（${scope}）。`),
      ...(size(wide) ? [told(wide, '全国が対象のものは、', size(here) ? ROWS_EACH : ROWS, '全国')] : []),
      ...unsure
    ];
  };

  const everything = (): Part =>
    late ? saying('受付中の補助金（Jグランツ）は、いまは見られません。') : open.length ? told(find([], open, [], ctx), '受付中の補助金（Jグランツ）は', ROWS) : saying('受付中の補助金（Jグランツ）は、このサイトのデータにありません。');
  const parts = topic.all ? [everything()] : pref ? byPref(topics[0] ?? []) : topics.map(ws => byTopic(ws, topics.length > 1 ? ROWS_EACH : ROWS));
  const lines = parts.flatMap(p => p.lines);

  // 補助金・助成金ではない制度（給付・手当・減免・融資）に当たるものがあれば、名前だけ
  const others = model.programs.filter(p => !isSubsidy(p) && topics.some(ws => ws.every(w => formsOf(w).some(x => holds(fold(`${p.name}\n${p.who}`), x) === 'yes'))));
  const noKind = (topic.kinds ?? []).filter(k => !others.some(p => kindOf(k)?.test(p.kind)));
  if (others.length) {
    const names = others.slice(0, 3).map(p => `「${p.name}」（${p.kind}・${statusWord(p, today)}）`);
    lines.push(`補助金・助成金のほかでは、${names.join('、')}${others.length > names.length ? `など${others.length}件` : ''}があります。`);
  }
  if (noKind.length) lines.push(`いっしょに聞かれた${quote(noKind)}で、${together(topics.flat().map(w => said(w, formsOf(w))))}が名前や対象に入っているものは、このサイトで確かめた制度の中にありません。`);
  if (late === 'waiting') lines.push('受付中の補助金（Jグランツ）は、まだ読み込んでいるところなので、見ていません（読み込めたら、もう一度聞いてください）。');
  if (late === 'failed') lines.push('受付中の補助金（Jグランツ）は、読み込めなかったので、見ていません。下のボタンで、もう一度読み込めます。');
  const retry = late === 'failed' ? [retryAct('jgrants')] : [];
  // 届いたときに開くのは、はじめの答えと同じものが並ぶ一覧だけ。話題が2つ以上なら、どれも押したときだけ
  const action = topics.length > 1 ? undefined : parts[0]?.run;
  const lists = parts.flatMap(p => [...(p.run && p.run !== action ? [p.run] : []), ...p.also]);

  if (parts.some(p => p.found)) {
    lines.push('対象や条件・申請のしかたは、それぞれの公式のページで確かめてください。');
    const sources = parts.flatMap(p => p.links).filter((l, i, ls) => isHttps(l.url) && ls.findIndex(x => x.url === l.url) === i);
    const all: ReplyAction[] = action || lists.length ? [] : [{ label: '制度をさがす を表示', run: { kind: 'programs', aud: 'all' } }];
    return { text: lines.join('\n'), ...(action ? { action } : {}), actions: [...lists, ...all, ...retry], ...(sources.length ? { sources } : {}) };
  }
  // 見つからなければ、画面は動かさない。サイトのほかの所に当たるものがあれば、さがすボタンを先に
  const words = topics.flat().join(' ');
  const { reply, stance } = tools.list();
  const search: ReplyAction[] = [...words].length > 1 && tools.hits(words) ? [{ label: searchLabel(words), run: { kind: 'search', query: words } }] : [];
  if (search.length) lines.push(`「${words}」の出てくるものは、下のボタンで、サイトの中をさがせます。`);
  lines.push('このサイトに無い制度もあるので、担当省庁や市区町村のページで確かめてください。');
  // 立場や業種を言って聞かれたら（「飲食店が使える補助金は？」）、その立場の制度の一覧を続ける（業種を限らない制度は、題に業種が入っていない）
  return {
    text: [...lines, ...(stance ? [`話題を限らなければ、${reply.text}`] : [])].join('\n'),
    actions: [...search, ...lists, ...(reply.action ? [reply.action] : []), ...(stance ? (reply.actions ?? []) : []), ...retry],
    ...(stance && reply.sources ? { sources: reply.sources } : {})
  };
}
