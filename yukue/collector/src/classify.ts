import type { Stage, ThemeId, UpdateType } from '../../shared/types.ts';
import { extractAmount } from './text.ts';

/**
 * 題と発表元から、種類・分野・段階・重要度を決める規則（段階と金額と重要度は、説明の文も読む）。
 * ここは「まず外さない」ための粗い判定で、AIによる整形（enrich.ts）が使えるときは、そちらが上書きする。
 */

export type StagedType = Exclude<UpdateType, 'news'>;

export const STAGES: Record<StagedType, string[]> = {
  law: ['検討', '閣議決定', '国会審議', '成立', '公布', '施行'],
  budget: ['概算要求', '政府案', '国会審議', '成立', '執行', '決算'],
  tax: ['要望', '与党大綱', '閣議決定', '国会審議', '成立', '施行'],
  system: ['検討', '意見募集', '決定', '開始'],
  grant: ['予告', '公募中', '審査', '採択']
};

export function stageOf(type: StagedType, index: number, label?: string): Stage {
  return { steps: STAGES[type], index, label: label ?? STAGES[type][index] };
}

const TYPE_RULES: [RegExp, UpdateType][] = [
  [/税制|税率|減税|増税|課税|控除|租税|消費税|所得税|法人税|関税|印紙税|酒税|たばこ税/, 'tax'],
  [/予算|補正|予備費|決算|概算要求|財政投融資/, 'budget'],
  [/法律案|法案|法律第\d+号|を改正する法律|法律の公布|法律が成立/, 'law'],
  [/政令|省令|告示|指針|ガイドライン|基本方針|基本計画|戦略|大綱|制度|意見募集|パブリック.?コメント|検討会|審議会|分科会|部会|取りまとめ|とりまとめ|報告書|中間整理|答申|建議|閣議決定|閣議了解|推進会議|諮問会議/, 'system']
];

/** 意見募集（パブリック・コメント）。「募集を開始」と書かれていても、補助金の公募ではない。 */
const CONSULT = /意見募集|意見公募|意見の募集|意見を募集|御意見の募集|ご意見の募集|パブリック.?コメント/;
/** 「公募」「募集」でも、人や作品を募るもの。補助金などの名前がいっしょに出てこないかぎり、公募（grant）にはしない。 */
const PEOPLE_CALL = /委員|職員|採用|非常勤|任期付|調査員|相談員|公証人|講師|専門家|アドバイザー|人材|会員|参加者|受講|出展|作品|愛称|標語|ロゴ|モニター|ボランティア|サポーター|大賞|表彰|コンテスト/;
/** お金を出す仕組みの名前。このあとに「公募・募集・受付・採択」が続けば、補助金などの公募とみなす。 */
const GRANT_CALL = /(?:補助金|助成金|交付金|給付金|支援金|奨励金|支援事業|実証事業|委託事業|補助事業|モデル事業|促進事業|推進事業).{0,30}(?:公募|募集|受付|採択)/;
/** 「〜事業の公募」。お金の名前がなくても、事業の担い手を募るものは公募とみなす（人や作品を募るものは除く）。 */
const PROJECT_CALL = /事業.{0,30}(?:公募|募集|採択)/;

/** 補助金などの公募・採択か。「公募」「募集」という言葉だけでは決めない（委員の公募、会員の募集、意見募集などがある）。 */
function isGrantCall(title: string): boolean {
  if (/交付税|譲与税/.test(title)) return false;
  if (GRANT_CALL.test(title) || /採択結果|交付決定/.test(title)) return true;
  return PROJECT_CALL.test(title) && !PEOPLE_CALL.test(title);
}

function typeOf(title: string): UpdateType {
  if (CONSULT.test(title)) return 'system';
  if (isGrantCall(title)) return 'grant';
  return TYPE_RULES.find(([re]) => re.test(title))?.[1] ?? 'news';
}

const KEYWORD_THEME: [RegExp, ThemeId][] = [
  // 「公務員災害補償」などが防災に入らないよう、先に受ける
  [/公務員|職員の給与|俸給|裁判官の報酬|検察官|国会議員の秘書/, 'other'],
  [/国債|公債|利払/, 'debt'],
  [/予算|決算|補正|予備費|税制|消費税|所得税|法人税|租税|財政|概算要求/, 'whole'],
  [/年金|医療|介護|保育|子ども|こども|児童|子育て|福祉|障害|雇用保険|生活保護|保健|感染症|肝炎|労災|高齢者|母子|健康保険|医薬|診療報酬/, 'social'],
  [/防衛|自衛隊|自衛官|安全保障/, 'defense'],
  [/地方交付税|地方公共団体|自治体|地方財政|地方創生|地方選|選挙期日|重点支援地方/, 'local'],
  [/道路|河川|港湾|防災|災害|住宅|インフラ|鉄道|空港|下水道|治水|国土強靱|地震/, 'infra'],
  [/教育|学校|大学|高校|授業料|奨学|科学技術|研究開発|文化|スポーツ/, 'edu'],
  [/中小企業|小規模事業者|エネルギー|電気・ガス|電力|ガス料金|燃料|農業|農林|漁業|食料|半導体|GX|脱炭素|排出削減|二酸化炭素|省エネ|再エネ|太陽光|水素|蓄電池|電動化|原子力|革新炉|鉱山|産業|輸出|貿易|観光|スタートアップ/, 'industry']
];

/** 手続きとしては法律や税でも、多くの人の暮らしには直接かかわらないもの。重要度を下げる。 */
const MINOR = /不当廉売関税|関税割当|租税条約|条約|議定書|給与に関する法律|給与等に関する法律|俸給|報酬等に関する法律|公務員|施行期日を定める|発行条件|入札/;

const MINISTRY_THEME: [RegExp, ThemeId][] = [
  [/厚生労働|こども家庭|年金/, 'social'],
  [/防衛/, 'defense'],
  [/国土交通|防災|復興|気象/, 'infra'],
  [/文部科学|スポーツ庁|文化庁/, 'edu'],
  [/経済産業|農林水産|環境省|資源エネルギー|中小企業庁|観光庁/, 'industry'],
  [/総務省|消防庁/, 'local'],
  [/財務省|国税庁|会計検査院/, 'whole']
];

/** 日々の定型の発表。一覧の既定の表示からは外す。 */
const NOISE = /人事異動|幹部名簿|記者会見|会見の概要|会見要旨|入札|落札|調達|企画競争|意見招請|採用|職員の募集|職員募集|非常勤|講演|挨拶|あいさつ|表敬|会談|視察|出席しました|開催しました|開催します|開催案内|開催について|開催日程|開催のお知らせ|傍聴|議事録|議事要旨|議事次第|配布資料|資料$|資料）$|資料について|統計|月報|年報|速報|調査結果|金利情報|外国為替|国庫短期証券|訃報|叙勲|褒章|メールマガジン|広報誌|動画|ポスター|イベント|セミナー|シンポジウム|フォーラム|キャンペーン|更新しました|掲載しました|海外出張|答弁書|報告書及び同報告書に付する/;

/** これがあれば、定型の言い回しが混ざっていても残す。 */
const STRONG = /閣議決定|閣議了解|成立|公布|施行|補正予算|予備費|経済対策|概算要求|税制改正|大綱|基本方針|法律案|法案|公募|意見募集|パブリック|取りまとめ|とりまとめ|建議|答申|発足|創設|引き上げ|引上げ|引き下げ|引下げ|改定|見直し|延長|支給|給付|経済財政諮問会議|税制調査会|決算/;

/**
 * 集まりを開いたという報告と、説明会を開くという知らせ。話題が予算や決算でも、決まったことの発表ではないので、
 * 定型の発表として扱う（「…決算検査報告説明会の開催報告」を掲載しました）。
 * 公募や意見募集の説明会の案内だけは、応募する人に要る知らせなので、ここでは定型にしない。
 */
const HELD = /開催報告/;
const BRIEFING = /説明会(?:の開催|を開催)/;
const CALL = /公募|補助金|助成|交付金|給付|意見募集|パブリック/;

/*
 * 段階は、このサイトが「いまこの段階です」と言うこと。題か説明に、その段階を言うことばがあるときだけ付ける。
 * ことばがなければ、どの種類でも段階は付けない（「検討」や「予告」を、分からないときの代わりにしない）。
 */

/** 集まりの知らせや記録（開催の案内・議事録・配布資料）。会の名前や議題に「策定」「決定」とあっても、何かが決まったという発表ではない */
const MEETING = /開催|議事録|議事次第|議事要旨|議事概要|配布資料|会議資料/;
/** 「検討」ということば（検討会・検討を進める など）。「検討の結果」は、検討を終えたことなので含めない */
const STUDY = /検討(?!結果|の結果)/g;
/** 審議・議論を始めたという発表。「開始」でも、制度が始まったのではない（「検討を開始」は STUDY で受ける） */
const STUDY_START = /(?:審議|議論)を?(?:開始|始め)/g;
/** 案（決まる前の下書き）。「案内」「案件」は案ではない（「改正案内」「計画案件」）。「提案」は前のことばに当たらない */
const DRAFT = /(?:省令|政令|告示|訓令|規則|指針|方針|計画|基準|要領|要綱|改正|改定|改訂|答申|報告書|取りまとめ|とりまとめ|ガイドライン|骨子|素|原|試)案(?!内|件)|[（(]案[）)]/;

/*
 * 段階のことばは、どれも said を通して読む。ことばがあっても、そのすぐあとに次のどれかが続けば、そのことばは起きたことを言っていない：
 * これからのこと（「開始予定」「決定時期」「策定スケジュール」「施行準備」「開始の延期」「取りまとめに向けた」「年度内に策定へ」「施行するため」）、
 * 求め（「改正を求める要望」「改正したい」）、条件（「改正された場合」「成立すれば」）、
 * 打ち消し（「決定していません」「決定事項はありません」「決定せず」「開始できません」「決定に至らず」）、見通しの言い切り（「成立は困難」「施行は未定」）。
 * あいだに入る助詞や「する・される」と、続くもう1つの段階の名詞（「大綱の閣議決定予定」の「閣議決定」）は読み飛ばす。
 * 「は」「が」のあとに、時期などの短い句（「、」「。」をはさまない12字まで）をはさんで、これからのことの結びが来る形も同じ
 * （「閣議決定は12月下旬の見込み」「成立は3月末の見通し」「開始は来年4月を予定」）。「は」「が」のすぐあとの「来年」「来月」「年内」なども、これからのこと
 * （「決定は来月」「開始は来年4月」）。ことばのすぐあとが「は」「が」でなければ見ない（「成立し、施行は来年の予定」の成立は、起きたこと）。
 * ことばのすぐ前の「未」「不」（「未施行」「不成立」）も打ち消し。
 * 「政令指定都市」「施行令」「審議会」のように、ほかの名前の一部になっているものは、ことばの側（下の各ことば）で外す。
 * 題では、文の単位でなく、ことばの単位でこれを見る（説明の文は stageText で、これからのことや打ち消しの文を文ごと読まない）
 */
const LINK = '(?:を|の|が|は|も|に|と|する|される|され|させ|して|し|いたし|に関する|に係る|についての|に対する)';
const STEP_NOUN = '(?:閣議決定|閣議了解|決定|策定|公布|施行|成立|提出|改正|改定|改訂|公表|取りまとめ|とりまとめ|開始|実施|運用|告示|制定|可決|審議)';
const NOT_HAPPENED = new RegExp(
  `^${LINK}*(?:${STEP_NOUN}${LINK}*)?(?:予定|見込|見通|時期|スケジュール|日程|作業(?!班|部会|グループ|チーム)|準備(?!室|会)|延期|見送|向け|へ(?:$|[\\s。、）)」』】]|向)|目指|目標|ため|` +
    `求め|要望|要請|たい|べき|ほしい|た?場合|前提|次第|すれば|れば|たら|(?:い|おり)?ません|(?:い)?ない|なかった|ず(?!み)|事項は(?:ありません|ない)|` +
    `せず|でき(?:ず|ない|ません|なかった)|至(?:ら|りませ|って(?:い|おり)(?:ない|ませ))|困難|未定)`
);
const LATER = new RegExp(`^(?:の?${STEP_NOUN})?[はが](?:[^、。\\s（(「『【]{0,12}?(?:見込|見通|予定|困難|未定)|来(?:年度|年|月|週|春|夏|秋|冬)|再来|今後|年内|年度内)`);
const NOT_BEFORE = /[未不]$/;

/** word（g を付けた正規表現）が、t のどこかで、起きたことを言う形で出てくるか */
function said(word: RegExp, t: string): boolean {
  for (const m of t.matchAll(word)) {
    const rest = t.slice(m.index + m[0].length);
    if (NOT_BEFORE.test(t.slice(0, m.index)) || NOT_HAPPENED.test(rest) || LATER.test(rest)) continue;
    return true;
  }
  return false;
}

/**
 * 施行したということば。「施行規則」「施行令」「施行期日」「施行日」「施行に伴う」は法令や日付の名前で、施行したことではない。
 * 「施行状況」（「…法施行状況調査」「省令の施行状況について」）も、どう施行されているかの調べで、施行したという知らせではない。
 * 制度の「開始」と、法律の「施行」の段階は、どちらもこれで読む
 */
const ENFORCED = '施行(?!期日|日|令|規則|に伴|状況)';
/**
 * 制度が始まったということば。「開始時期」「開始日」も日付の話。委員や参加者の「募集を開始」も、制度が始まったのではない。
 * 「令和3年度開始の研究開発プロジェクト一覧」の「年度開始」も、事業がいつ始まったかの区分で、制度が始まったという知らせではない
 */
const STARTED = new RegExp(`発足|(?<!(?:募集|公募)を?)(?<!年度)開始(?!時期|日|時刻)|${ENFORCED}`, 'g');
/** 決めたということば（動詞）。「公表」だけでは、何かを決めたとは言えない（議事録や調査の結果の公表がある） */
const DECIDED_VERB = /決定|策定|取りまとめ|とりまとめ|公布|答申|建議/g;
/**
 * 決まった法令や改正。法令の名前（政令・省令・告示。案は DRAFT で先に受ける）は、決まったものを指す形のときだけ
 * （「…を改正する政令」「…に関する政令について」「…省令等の概要」「文部科学省告示第174号」「告示しました」）。
 * 「政令指定都市」「政令市」や「省令の改正を求める」「告示予定」のように、名前が話題の一部のときは、決まったとは言えない。
 * 改正は、改正したと言う形のときだけ（「改訂しました」「改正された」「改正に伴う」「一部改正について公表しました」「改訂版を公表」）。
 * 「改正」「改定」「改訂」だけでは、話題の名前で、改正したとは言えない（「改正を求める要望」「改正の方向性」「改正について（諮問）」）。
 * 改正の形は、先読みで確かめる（said が、続く「したい」「された場合」を見られるように）
 */
const DECIDED_DOC = /(?:政令|省令|告示|訓令)(?=等?[」』]?(?:について|の概要|[（(]|\s|$)|第[0-9０-９一二三四五六七八九十百千]+号)|告示(?=(?:を行い|し|いたし|され)(?:まし)?た)|(?:改正|改定|改訂)(?=(?:を行い|し|いたし|され)(?:まし)?た|に伴)|(?:一部(?:改正|改定|改訂)|(?:改正|改定|改訂)版)(?:について|を)?公表/g;

/**
 * 意見募集の結果の発表か（意見募集は終わっている）。意見募集のことばのあとに、かっこの別名（「（パブリック・コメント）」）、
 * 「手続」「の」「実施」「について」「における」「を行いましたので、その」をはさんで「結果」「（結果）」が続く形と、
 * 寄せられた意見を言う形（「意見募集で寄せられた御意見について」「意見募集に寄せられた意見の概要と考え方」）。
 * 「調査結果を踏まえた…案」の意見募集のように、意見募集より前の「結果」は、募集の結果ではない
 */
const CONSULT_RESULT = /(?:意見募集|意見公募|意見の募集|御意見の?募集|ご意見の?募集|パブリック.?コメント)(?:[（(][^（()）\s]{1,20}[）)])?(?:手続き?|の|実施|について|における|を(?:行|実施)(?:い|し)ました(?:ので|が)?、?(?:その)?)*(?:[（(]?結果|[にで]寄せられた(?:御|ご)?意見|(?:御|ご)?意見等?の概要)/;
/** 意見募集の結果のことばのすぐあとが、結果を知らせる言い方か（「結果を公表します」「結果について」「（結果公示）」「寄せられた御意見の概要」）。「結果を踏まえ」は、知らせる言い方ではない */
const RESULT_TOLD = /^[）)]?等?(?:について|(?:を|の|及び|に対する)?(?:公表|公示|公開|掲載|お知らせ|取りまとめ|とりまとめ|概要|考え方))|^[）)]?[。．]?$/;

/** 法律や予算が公布された・成立した・施行されたということば（「成立に向けて」「施行予定」は、まだ起きていない） */
const PROMULGATED = /公布/g;
const ENACTED = /成立/g;
const IN_FORCE = new RegExp(ENFORCED, 'g');
/**
 * 国会での審議のことば。「審議」は、国会・衆議院・参議院のことばのすぐあとにあるときだけ（「衆議院で審議入り」「参議院で審議中」）。
 * 「審議会」「審議官」や「税制調査会における審議」の審議は、国会の審議ではない。「提出予定」のように、これからのことも含めない
 */
const DIET = /可決|付託|(?:国会|衆議院|参議院|衆院|参院|本会議)[^。、\s]{0,4}審議(?!会|官)|国会に提出|国会提出/g;
/**
 * 閣議で政令を決めたということば（「「…法律」の施行に伴う関係政令を閣議決定」「「…の施行期日を定める政令」等を閣議決定」）。
 * 題に「…を改正する法律」や税の名前があっても、閣議で決めたのは政令で、法律や税の改正の法律案ではない。
 * 法律・税の段階の「閣議決定」（国会に出す前の法律案）は、この「閣議決定」では付けない（CABINET_NOT_ORDER）
 */
const ORDER_OBJECT = '政令等?[」』]?等?(?:を|が|の)?';
const ORDER_DECIDED = new RegExp(`${ORDER_OBJECT}閣議決定`, 'g');
const CABINET_NOT_ORDER = new RegExp(`(?<!${ORDER_OBJECT})閣議決定`, 'g');
/**
 * 「閣議決定」の段階にする法律案（府省が発表する法律案は、前からの決まりで閣議決定とみなす）。
 * 「法律案要綱」の諮問や答申、提出の予定は、閣議で決めたことを言っていないので含めない
 * （「労働政策審議会に対する「…法律案要綱」の諮問について」）。閣議で決めた政令の「閣議決定」も含めない。
 * 題が、そのあとの段階（成立・可決）を言っていて、それが起きていない（「成立せず」「成立は困難」）か、廃案・否決・撤回を言うときも、
 * いまがどの段階かは題から分からないので含めない（「〇〇法の一部を改正する法律案、成立せず廃案に」）
 */
const CABINET_BILL = (t: string): boolean => said(CABINET_NOT_ORDER, t) || (said(/法律案(?!要綱)/g, t) && !/諮問|答申|検討|予定|成立|可決|否決|廃案|撤回/.test(t));

/**
 * 閣議で決めた政令の段階と、重要度の加点。首相官邸の閣議案件のページの「政令」の欄（sources/kakugi.ts の cabinetItem）も、
 * 府省の発表の「…関係政令を閣議決定」（cabinetOrder）も、これで読む（同じ閣議の同じ政令を、情報源によって別の段階や重さで出さない）。
 * 政令は数が多く、法律の施行日や細目を決めるものが大半なので、ほかの案件より下に置く
 */
const ORDER_LABEL = '政令を決定';
export const cabinetOrderStage = (): Stage => stageOf('system', 2, ORDER_LABEL);
export const CABINET_ORDER_BOOST = -10;

/** 公募や受付が終わったということば（「公募は11月30日で終了しました」も）。「受付終了日」「終了予定」は、まだ終わっていない */
const CALL_CLOSED = /(?:受付|募集|公募)(?:期間)?(?:を|は)?(?:\d+月\d+日(?:[（(].[）)])?(?:で|に|をもって))?終了(?!日|予定)|締め?切りました|受付を締め?切/;
/** これから公募するという予告 */
const CALL_NOTICE = /予告|(?:公募|募集)(?:を|の)?予定/;
/** 公募の結果（採った事業の発表）。「公募」の文字があっても、受け付けているのではない */
const CALL_RESULT = /(?:公募|募集)(?:の)?結果/g;

/**
 * 説明の文のうち、これからのことや条件を言う文（「12月に決定する予定です」「予算の成立を前提に公募します」「閣議決定に向けて」）。
 * 起きたことではないので、段階のことばとしては読まない（docs/derive.md の「段階を進める決まり」と同じ考え方）
 */
const NOT_YET = /予定|前提|場合|見込み|見通し|目指|向け/;
/** 打ち消しの文（「決定していません」「行わない」）。起きたことを言っていない。「少ない」なども当たるが、読まない側に倒れるだけ */
const NEGATED = /ません|ない|(?<!ま)ず(?:[、。]|$)/;
/** 文の終わりが、これからのことを言う形（「開始します」「施行されます」「公布する」） */
const FUTURE_END = /(?:ます|する|される)$/;
/** 「ます」で終わっても、いまのこと（「行っています」「受け付けております」「あります」） */
const NOW_END = /(?:[てで](?:い|おり)|あり)ます$/;
const CONSULT_ALL = new RegExp(CONSULT.source, 'g');
/**
 * 発表の決まった結びの句（「…しましたので、お知らせします」「…ので、公表いたします」）。
 * 結びの句は、これからのことを言う形でも、知らせることを言うだけなので、その前の句を、その句の終わりの形で読む
 */
const CLOSING = /ので、?(?:ここに)?(?:お知らせ|公表|報告|ご報告|御報告|ご案内|御案内|発表)(?:いた)?します$/;

/**
 * 段階を読む文：題と、説明のうち起きたこと・いまのことを言う文。
 * これからのことを言う形の文（「4月1日から運用を開始します」）からは、意見募集のことばだけを読む。
 * 「〜について、意見を募集します」は、募集を始めたという知らせの決まった言い方なので（題の「意見募集について」と同じ）。
 * 意見募集の結果のことば（「意見募集の結果」）は、文の形によらず結果として読み（「意見募集の結果を公表します。」は、募集しているのではない）、
 * 文の残りは、ほかの文と同じに読む（「意見募集の結果を踏まえ、省令を公布しました。」の公布も読む）。
 * ただし、結果を知らせる文でなく、残りがまた意見を募る文（「前回の意見募集の結果を踏まえ、改めて意見を募集します。」）は、
 * いま開いている意見募集の知らせなので、結果のことばは読まない
 */
function stageText(title: string, summary = ''): string {
  const kept: string[] = [];
  for (const s of summary.split(/(?<=。)/)) {
    if (NOT_YET.test(s) || NEGATED.test(s)) continue;
    const result = CONSULT_RESULT.exec(s);
    let rest = s;
    if (result) {
      const after = s.slice(result.index + result[0].length);
      rest = s.slice(0, result.index) + after;
      if (RESULT_TOLD.test(after) || !CONSULT.test(rest)) kept.push(result[0]);
    }
    const end = rest.replace(/[。．\s）)」』】]+$/u, '').replace(CLOSING, '');
    if (FUTURE_END.test(end) && !NOW_END.test(end)) kept.push(...(end.match(CONSULT_ALL) ?? []));
    else kept.push(end);
  }
  return kept.length ? `${title} ${kept.join(' ')}` : title;
}

function detectStage(type: UpdateType, t: string): Stage | undefined {
  switch (type) {
    case 'law':
      if (said(PROMULGATED, t)) return stageOf('law', 4);
      if (said(ENACTED, t)) return stageOf('law', 3);
      if (said(IN_FORCE, t)) return stageOf('law', 5);
      if (said(DIET, t)) return stageOf('law', 2);
      if (CABINET_BILL(t)) return stageOf('law', 1);
      return undefined;
    case 'tax':
      if (said(ENACTED, t)) return stageOf('tax', 4);
      if (said(DIET, t)) return stageOf('tax', 3);
      if (said(CABINET_NOT_ORDER, t)) return stageOf('tax', 2);
      if (said(/大綱/g, t)) return stageOf('tax', 1);
      return undefined;
    case 'budget':
      if (said(/決算/g, t)) return stageOf('budget', 5);
      if (said(/予備費|交付決定|執行|配分/g, t)) return stageOf('budget', 4);
      if (said(ENACTED, t)) return stageOf('budget', 3);
      if (said(DIET, t)) return stageOf('budget', 2);
      if (said(/概算要求/g, t)) return stageOf('budget', 0);
      if (said(/建議|答申/g, t)) return stageOf('budget', 1, '審議会の提言');
      if (said(/政府案|予算案|閣議決定/g, t)) return stageOf('budget', 1);
      if (said(/編成/g, t)) return stageOf('budget', 1, '編成中');
      return undefined;
    case 'system':
      if (CONSULT.test(t)) {
        // 意見募集の結果の発表は、もう募集していない。決めたと書いてあるときだけ「決定」（「政令（案）」の名前だけでは決めたとは言えない）
        if (CONSULT_RESULT.test(t)) return said(DECIDED_VERB, t) ? stageOf('system', 2) : undefined;
        // 「意見募集の予定」「意見募集を求める」のように、募集を始めたと言っていなければ、段階は付けない
        return said(CONSULT_ALL, t) ? stageOf('system', 1) : undefined;
      }
      // 集まりの知らせや記録は、検討の会なら「検討」。ほかの会（審議会・会議など）は、題からは段階が分からない
      if (MEETING.test(t)) return said(STUDY, t) ? stageOf('system', 0) : undefined;
      // 「検討」と書いてあれば検討（「検討会が発足」「改正に向けた検討」も、制度が始まった・決まったのではない）。案も、決まる前
      if (said(STUDY, t) || said(STUDY_START, t) || DRAFT.test(t)) return stageOf('system', 0);
      if (said(STARTED, t)) return stageOf('system', 3);
      if (said(DECIDED_VERB, t) || said(DECIDED_DOC, t)) return stageOf('system', 2);
      return undefined;
    case 'grant': {
      if (/採択(?!予定)|交付決定/.test(t)) return stageOf('grant', 3);
      if (CALL_CLOSED.test(t)) return undefined;
      if (CALL_NOTICE.test(t)) return stageOf('grant', 0);
      // 「〇〇の公募結果」は、受け付けているのではない。ほかに「三次公募」などがあれば、そちらで受け付けている
      if (/公募|募集|受付/.test(t.replace(CALL_RESULT, ''))) return stageOf('grant', 1);
      return undefined;
    }
    default:
      return undefined;
  }
}

export interface ClassifyInput {
  title: string;
  summary?: string;
  ministry: string;
  /** 収集元ごとの加点（官邸や財務省など） */
  boost?: number;
}

export interface Classified {
  type: UpdateType;
  theme: ThemeId;
  stage?: Stage;
  amount?: string;
  importance: number;
  noise: boolean;
}

/** 題のことば → 発表元 の順で分野を決める。補助金のように「◯年度補正予算」が題に付くものは skipWhole で「予算全体」を外す。 */
export function themeOf(title: string, ministry: string, skipWhole = false): ThemeId {
  const hit = KEYWORD_THEME.find(([re, theme]) => !(skipWhole && theme === 'whole') && re.test(title))?.[1];
  return hit ?? MINISTRY_THEME.find(([re]) => re.test(ministry))?.[1] ?? 'other';
}

export function importanceOf(type: UpdateType, stage: Stage | undefined, text: string, amount: string | undefined, noise: boolean, boost = 0): number {
  let s = { law: 55, tax: 55, budget: 55, system: 40, grant: 40, news: 25 }[type] + boost;
  const label = stage?.label ?? '';
  if (/成立/.test(label)) s += 20;
  else if (/公布/.test(label)) s += 15;
  else if (/閣議決定|政府案|決定/.test(label)) s += 12;
  else if (/施行|開始|執行|決算/.test(label)) s += 8;
  else if (/意見募集|公募中/.test(label)) s += 4;
  // 閣議で決めた政令は、題の「…を閣議決定」で点を足さない（その決定は、段階の点で数えている。閣議案件のページの政令の欄と同じ重さにする）
  if (/閣議決定|閣議了解/.test(text) && label !== ORDER_LABEL) s += 10;
  if (/補正予算|経済対策|予備費|税制改正|概算要求/.test(text)) s += 12;
  if (/基本方針|大綱|戦略/.test(text)) s += 5;
  if (amount) s += /兆/.test(amount) ? 12 : 6;
  if (MINOR.test(text)) s -= 22;
  if (noise) s = Math.min(s, 15);
  return Math.max(0, Math.min(100, Math.round(s)));
}

export function classify(input: ClassifyInput): Classified {
  const t = input.title;
  const all = `${t} ${input.summary ?? ''}`;
  const type = typeOf(t);
  const noise = HELD.test(t) || (BRIEFING.test(t) && !CALL.test(t)) || (NOISE.test(t) && !STRONG.test(t));
  // 段階は、題と説明の両方から読む（説明にだけ「意見募集」と書いてある発表がある）。説明の、これからのことや条件を言う文は読まない
  const stage = detectStage(type, stageText(t, input.summary));
  const amount = extractAmount(all);
  // 法律や税の名前がある題でも、閣議で決めたのが政令なら（「「…法律」の施行に伴う関係政令を閣議決定」）、閣議案件のページの政令の欄と同じに読む：
  // 種類は制度、段階は「政令を決定」、重さも閣議案件と同じ（情報源の加点は足さない）。公布・成立など、法律や税の段階のことばがあれば、そちらが先
  if ((type === 'law' || type === 'tax') && !stage && said(ORDER_DECIDED, t)) {
    const order = cabinetOrderStage();
    return { type: 'system', theme: themeOf(t, input.ministry), stage: order, amount, noise, importance: importanceOf('system', order, all, amount, noise, CABINET_ORDER_BOOST) };
  }
  return { type, theme: themeOf(t, input.ministry), stage, amount, noise, importance: importanceOf(type, stage, all, amount, noise, input.boost) };
}
