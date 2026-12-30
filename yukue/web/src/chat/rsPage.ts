/**
 * かんたん応答の、「事業と支出先」で1件を開いたまま（#project/予算事業ID・#payee/法人番号）、名前を言わずに聞かれたときの答え
 * （「予算はいくら？」「どこに支払っている？」「この会社は何の事業で受け取った？」）。質問の読み方は chat/opened.ts。
 *
 * 数字とことばは、その画面と同じ決まり（lib/keyFigures.ts・lib/project.ts）で作る。行政事業レビューのデータに無いこと（成果の目標・点検の結果）と、
 * このサイトに無いこと（会社の業種・所在地）は、先にそう言って、確かめられる公式のページを添える。画面は動かさず、ボタンだけ
 */
import { loadRsIndex, loadRsPayees, loadRsProject, loadRsProjects } from '../data/lazy.ts';
import { fyLabel, fyOf } from '../lib/dates.ts';
import { keyFigures, type KeyFigure } from '../lib/keyFigures.ts';
import {
  endsAtDirect,
  groupPayees,
  latestSpent,
  noSpentWord,
  notYetSpent,
  ntaUrl,
  paidShow,
  payeeLabel,
  payeeListKind,
  payeeProjects,
  payeeTotalYear,
  payeeYearOf,
  rateOver,
  yearRows,
  type YearRow
} from '../lib/project.ts';
import { corpIdOf, count, fmtChange, ministryNames, projectIdOf, yearsRun } from '../lib/projects.ts';
import { foldWidth, tidyText } from '../lib/text.ts';
import { isHttps } from '../lib/updates.ts';
import { fmtRate, fmtYen } from '../lib/yen.ts';
import type { UiState } from '../state/store.ts';
import type { RsCorp, RsIndexFile, RsProject, SourceLink } from '../types.ts';
import { yearsSaid } from './asks.ts';
import { bareQuestion } from './opened.ts';
import type { ChatReply, ReplyAction } from './types.ts';

/** 開いている事業か支出先。id は、予算事業ID（6桁）か法人番号（13桁） */
export interface OpenedRs {
  kind: 'project' | 'payee';
  id: string;
}

/** その画面のデータ。project・corp は、いまのデータに無ければ null */
export type RsPageData =
  | { kind: 'project'; index: RsIndexFile; project: RsProject | null }
  | { kind: 'payee'; index: RsIndexFile; corp: RsCorp | null; projects: RsProject[] };

export function openedRs({ view, arg }: Pick<UiState, 'view' | 'arg'>): OpenedRs | null {
  const id = view === 'project' ? projectIdOf(arg) : view === 'payee' ? corpIdOf(arg) : null;
  return id && (view === 'project' || view === 'payee') ? { kind: view, id } : null;
}

/** 画面（views/ProjectView.tsx・PayeeView.tsx）と同じ読み方。画面が読んだものは data/lazy.ts が覚えているので、もう一度は通信しない */
export async function loadRsPage({ kind, id }: OpenedRs): Promise<RsPageData> {
  if (kind === 'project') {
    const project = await loadRsProject(id);
    return { kind, index: await loadRsIndex(), project };
  }
  const [payees] = await Promise.all([loadRsPayees(), loadRsIndex()]);
  const corp = payees.items.find(c => c.id === id) ?? null;
  const projects = corp ? await loadRsProjects(corp.p) : [];
  return { kind, index: await loadRsIndex(), corp, projects };
}

const FIND: ReplyAction = { label: '「制度をさがす」を表示', run: { kind: 'programs', aud: 'all' } };
/** 並べる支出先・事業の数 */
const LIST = 5;
const quote = (name: string): string => `「${name}」`;
/** 長い文を、はじめの max 字まで（切ったら「…」） */
export const shortTo = (s: string, max: number): string => ([...s].length > max ? `${[...s].slice(0, max).join('')}…` : s);
/** ボタンの名前。事業の名前は200字のこともある */
const opens = (name: string, run: ReplyAction['run']): ReplyAction => ({ label: `${quote(shortTo(tidyText(name), 40))}を開く`, run });
const dot = (lines: readonly string[]): string[] => lines.map(l => `・${l}`);

/* ---------- 何を聞いているか ---------- */

/** 聞いていること。rest は「この事業」のように、開いているものを指してはいるが、何を聞いているか読み切れないもの */
export type RsAsk =
  | 'beyond' | 'result' | 'source' | 'apply' | 'double' | 'left' | 'company' | 'method' | 'used' | 'office' | 'year' | 'trend' | 'paid' | 'work' | 'term' | 'money' | 'about' | 'rest';

/** 開いているものを指すことば */
const THIS_RE = /^(?:これ(?!から|まで)|それ(?!から|まで|で)|ここ|この(?!先|あと|後)|その(?!うち|ほか|他|後|あと)|こちら|こんな)|この(?:事業|会社|法人|企業|団体|支出先|お金|予算|契約|ページ|シート)/;
/** 前の年度の額だけを聞いている（「去年はいくら？」）。「去年より増えた？」は、くらべている */
const LAST_YEAR = '去年|昨年|前年|前の年';
const WHO = 'だれ|誰|どこ|どの(?:会社|企業|法人|業者|団体)|どんな(?:会社|企業|法人|業者|団体)|(?:何|なん)の会社';

/** 成果や良し悪し：シートの点検の結果や目標は、このサイトのデータに無い */
const RESULT_RE = /成果|目標|達成|妥当|適切|無駄|むだ|効果|評価|不正|役に立|(?<![何に]が)必要(?:な(?:の|事業)|です|だ|か|$)|計画(?:どおり|通り)|意味が?ある|うまくい/;
const SOURCE_RE = /出典|ソース|根拠|情報源|(?:公式|元)の?(?:シート|資料|ページ|データ|情報)|公式は|(?:シート|資料)(?:は|を|が|$)|(?:データ|数字|情報)(?:は|って)?(?:どこ|何|なに)/;
const METHOD_RE = /入札|随意|契約の?(?:方式|方法|仕方|種類)|どう(?:やって)?(?:選|えら)|(?:選|えら)(?:ばれ|んだ)/;
const TREND_RE = /推移|グラフ|増え|増減|減[っら]|ふえ|(?:比|くら)べ|年度ごと|毎年|これまで|より(?:多|少|高|安)/;
const TERM_RE = /いつ(?:から|まで|始|はじ|でき|終|おわ)|何年(?:から|まで|続|目|間|前)|期間|始ま|はじま|終わ|おわ|(?<!手)続[くき]|(?<!て)つづ[くき]|なくな[るっり]|廃止|打ち?切/;
const ABOUT = '目的|概要|内容|中身|説明|くわしく|詳し|要約|簡単に|かんたんに|わかりやすく|分かりやすく|一言|ひとこと|つまり|要するに|もっと|理由|背景|趣旨|なぜ|どうして|(?:どういう|どんな)(?:こと|もの|意味)|何(?:ですか|なの|だろう)?$';

/** 上から見て、はじめに当たったもの */
const ASKS: Record<OpenedRs['kind'], readonly (readonly [RsAsk, RegExp])[]> = {
  project: [
    ['result', RESULT_RE],
    ['source', SOURCE_RE],
    // 申し込めるか（事業の画面は、申し込みの受付ではない）。「もらえるお金は？」「今月の締切は？」は、制度の一覧のほう
    ['apply', /(?:応募|申請|申し?込み?|利用)(?:は|を|が)?(?:でき|する|したい|方法|の?(?:仕方|やり方))|受注(?:する(?:に|方|た)|したい|でき)|申し?込め|(?:だれ|誰|わたし|私|自分|うち|個人|法人|会社|NPO|家族)(?:が|は|も|でも|にも)?(?:もらえ|使え|対象|受けられ)|対象(?:は|です|になり|になる|者は)|(?:いくら|いつ|どこで)(?:まで)?もらえ|もらえる(?:金額|額)/],
    ['left', /余[っり]|あまっ|残[っり]|使(?:わ|われ)なかった|使い(?:切|残)/],
    ['method', METHOD_RE],
    ['used', /(?:何|なに)に(?:お金を?)?(?:使|つか)|使い(?:道|みち)|内訳/],
    ['office', /担当|(?:どこ|どの|何|なに)の?(?:省|役所|府省|省庁|部署|局|課)|(?:だれ|誰|どこ)が(?:やっ|して(?:い)?る|行|担|始め)/],
    ['trend', TREND_RE],
    ['year', new RegExp(`(?:${LAST_YEAR})度?(?:は|の(?:予算|額|金額|支出|執行))|\\d+年前|(?:令和|平成)(?:元|\\d+)年|20\\d\\d年`)],
    ['paid', new RegExp(`支出先|支払い?先|契約(?:先|相手)|委託|下請|その先|ここから先|受け取(?:っ|り手)|お金をもらっ|(?:もらっ|払っ|受注し)て(?:い)?る(?:会社|法人|企業|団体|所|ところ|相手|の)|何[件社]|(?:${WHO})(?:に|へ|が|は|から)?.{0,6}(?:支払|払|はら|渡|もら|受け取|発注|頼|契約|流れ)`)],
    ['term', TERM_RE],
    ['money', /予算|要求|執行|いくら(?!安|もらえ|振り|戻)|金額|費用|規模|総額|合計|当初|会計|財源|どこから|使ったお金|使った額|お金は?(?:どれ|どの)|^(?:来年|翌年|次の年|今年)度?は?$/],
    ['about', new RegExp(`(?:何|なに|なん|どんな|どういう)の?(?:事業|ため|仕事)|(?:何|なに)を?(?:し|やっ)|${ABOUT}`)]
  ],
  payee: [
    ['double', /二重|重複|だぶ|ダブ|2回/],
    ['source', SOURCE_RE],
    ['company', /(?:何|なに|どんなこと)を(?:して|やって)(?:い)?る|どんな(?:会社|法人|所|ところ|企業|団体)|(?:何|なん)の(?:会社|法人|団体)|業種|住所|所在地|本社|本店|支店|どこ(?:に(?:ある|あり)|の(?:会社|国))|^この(?:会社|法人|企業|団体)はどこ|代表|社長|役員|社員|従業員|売上|資本金|設立|創業|評判|法人番号/],
    ['result', RESULT_RE],
    ['method', METHOD_RE],
    ['trend', TREND_RE],
    ['year', new RegExp(`(?:${LAST_YEAR})度?(?:は|の(?:額|金額|支出))`)],
    // 何の事業・何のための支払いか
    ['work', /受注|請け負|(?:何|なん|なに|どんな|どの|どういう|大きい|多い)の?(?:事業|仕事|契約|お金|ため)|(?:事業|仕事)(?:は|の?(?:一覧|名前|内容|中身))|内訳|(?:何|なん)で(?:受け取|もら|お金)|(?:どこ|だれ|誰)から|(?:どこ|どの|何)の?(?:省|役所|府省|省庁)|契約/],
    // 「なぜこんなに多いの？」：理由は載せていないので、何の事業で受け取ったか
    ['work', /なぜ|どうして|理由/],
    ['paid', /いくら(?!安|もらえ|振り|戻)|受け取|もらっ|支払|払(?:っ|われ)|合計|総額|金額|(?:^|の)額は|何[回件]|いくつ/],
    ['about', new RegExp(ABOUT)]
  ]
};

/** 国の予算・法律・制度の一覧・きょうの動きのことは、何かを開いていても、ほかの規則が答える */
const ELSE_RE = new RegExp(
  [
    '動き|発表|公表|ニュース|閣議|国会|法律|法案|締め?切|受付|募集|もらえる(?:お金|もの|の)|配る',
    '補助金|助成|給付|手当|制度|控除|増税|減税|税金(?!の?(?:無駄|むだ)|から)',
    '申請書|申請は?(?:いつ|どこ)|手続|行けば|戻[るっ]|使える(?:予算|お金|もの)|だけ見せ',
    'きょう|今日|きのう|昨日|あした|明日|[今来先][週月]|\\d+[月日]|元日|年内',
    // 国の予算の決まり方と、増えた・減ったものの一覧
    '予算案|予算.{0,4}(?:いつ|もう)?.{0,3}決ま|決ま.{0,3}予算|(?:増え|減っ|ふえ|へっ)た(?:予算|事業|もの|の)(?:は(?!なぜ|どうして|何で|なんで)|を|が)',
    '日本|国民|国の(?:予算|お金|借金|支出|財政|事業)|国に(?:は|も)|国への'
  ].join('|')
);
/** 開いている1つではなく、ほかの事業・支出先のこと */
const OTHERS: Record<OpenedRs['kind'], RegExp> = {
  // 「いちばん大きい支出先は？」は、開いている事業のこと
  project:
    /(?:ほか|他|別|似た|同じ|無駄な|むだな|低い|高い|大きい|大きな|多い|少ない|新しい|(?:府|各)省の|全部の|すべての)の?事業|(?:多い|少ない|大きい|高い|低い)(?:府?省|省庁|役所)|事業(?:は|って|が|の|を)?(?:全部で)?(?:何件|いくつ|一覧|ある|あり|並べ|さが|探)|国から|(?:一番|いちばん|最も)(?!.*(?:支出先|支払|払っ|受け取|もらっ|会社|法人|相手|契約))/,
  payee: /予算|もらえ|使[いうっわ]|(?:ほか|他|別|似た|同じ|大きい|大きな|多い)の?(?:会社|法人|企業|支出先|団体)|(?:会社|法人|企業|支出先)(?:は|って|が|の|を)?(?:全部で)?(?:何件|いくつ|一覧|並べ|さが|探)|(?:一番|いちばん|最も)(?!.*(?:事業|仕事|契約))/
};
/** 開いている事業の支出先が、ほかの事業でも受け取っているか（「同じ会社がほかの事業でも受注してないか見たい」「この会社はほかにも受注してる？」） */
const PAID_WORDS = '(?:受注|受け取|もら|契約|請け|払|仕事)';
const CORP_WORDS = '(?:会社|企業|法人|業者|団体|支出先|支払い?先|相手|受注者|ここ)';
const BEYOND_RE = new RegExp(`${CORP_WORDS}[^。]{0,4}(?:ほか|他|別)(?:の(?:事業|契約|仕事|案件|府?省|役所))?(?:に|で|から)?も?[^。]{0,8}${PAID_WORDS}|(?:ほか|他|別)の(?:事業|府?省|役所)(?:で|に|から)も?[^。]{0,8}${CORP_WORDS}[^。]{0,6}${PAID_WORDS}`);
/** 「…の予算は？」「…にいくら使っている？」の「…」が、開いているもの（この事業・年度・合計）を指しているか */
const OWN_SUBJECT_RE = /^(?:この.*|その.*|これ|それ|ここ|こちら|事業|当初|概算|会社|法人|(?:令和|平成)?\d*年度|(?:今|来|去|昨|前|翌|次の|前の)年度?|いま|今|今回|次|前|全部|全体|合計|最新|これまで|毎年|過去|年度ごと)+$/;

/**
 * 開いている事業・支出先（name はその名前、known は画面に出ている説明）の、何を聞いているか。ほかの話題なら null。
 * データをまだ読めていないとき（name が ''）も、「この事業」や額・支出先のことを聞いていれば、読む
 */
export function rsAsk(typed: string, kind: OpenedRs['kind'], name: string, known: string): RsAsk | null {
  const q = bareQuestion(typed, `${name}　${known}`, 'rs');
  if (!q || ELSE_RE.test(q)) return null;
  if (kind === 'project' && BEYOND_RE.test(q)) return 'beyond';
  if (OTHERS[kind].test(q)) return null;
  const subject = /^(.{1,20}?)(?:(?<![こそあど])の(?:当初|概算)?(?:予算|お金|費用|金?額|支出|要求|執行)|(?:に|へ)(?:は|も)?(?:いくら|どれ(?:くらい|ぐらい|だけ)))/.exec(q)?.[1];
  if (subject && !OWN_SUBJECT_RE.test(subject) && !(kind === 'project' && name.includes(subject))) return null;
  // 「法人って何？」「特別会計とは？」は、ことばの意味
  const word = /^(.+?)(?:って|とは)(?:何|なに|なん|どう|$)/.exec(q)?.[1];
  if (word && !/^(?:[こそ]の.*|これ|それ|ここ|こちら)$/.test(word) && word !== name) return null;
  // 「どんな研修？」：名前の中のことば
  const what = /^(?:どんな|どういう|(?:何|なん|なに)の)(.{2,}?)(?:なの|ですか|です)?$/.exec(q)?.[1];
  if (what && name.includes(what)) return kind === 'project' ? 'about' : 'work';
  const ask = ASKS[kind].find(([, re]) => re.test(q))?.[0];
  return ask ?? (THIS_RE.test(q) || /関係|影響/.test(q) ? 'rest' : null);
}

/* ---------- 1つの事業 ---------- */

const rateNote = (r: YearRow): string => (rateOver(r.rate) ? '（シートの数字が合いません）' : r.rate != null && r.spent != null ? `（執行率${fmtRate(r.rate)}）` : '');
/** 並べるとき：「令和7年度：当初予算 3,448万円、使ったお金 1,681万円（執行率48.7%）」 */
const yearLine = (r: YearRow, sheetYear: number): string =>
  `${fyLabel(r.year)}：当初予算 ${fmtYen(r.initial)}、使ったお金 ${r.spent != null ? fmtYen(r.spent) : noSpentWord(r.year, sheetYear)}${rateNote(r)}`;
/** 1つの年度だけを言うとき：「令和7年度は、当初予算が3,448万円、使ったお金が1,681万円（執行率48.7%）です。」 */
const yearSentence = (r: YearRow, sheetYear: number): string =>
  `${fyLabel(r.year)}は、当初予算が${fmtYen(r.initial)}${r.spent != null ? `、使ったお金が${fmtYen(r.spent)}${rateNote(r)}です。` : `で、使ったお金の記録は${r.year >= sheetYear ? '、まだ' : ''}ありません。`}`;

/** 当初予算の、前の年度からの増減（「令和8年度の当初予算は3,493万円で、令和7年度（3,448万円）とくらべると+1.3%です。」）。どちらかが無ければ '' */
function trendLine(rows: readonly YearRow[], sheetYear: number): string {
  const [now, before] = [sheetYear, sheetYear - 1].map(y => rows.find(r => r.year === y));
  if (!now?.initial || !before?.initial) return '';
  return `${fyLabel(sheetYear)}の当初予算は${fmtYen(now.initial)}で、${fyLabel(before.year)}（${fmtYen(before.initial)}）とくらべると${fmtChange(((now.initial - before.initial) / before.initial) * 100)}です。`;
}

function payeeLines(p: RsProject, rows: readonly YearRow[], sheetYear: number): string[] {
  const { direct, further } = groupPayees(p.payees);
  const first = direct.length ? direct : further;
  if (!first.length) return ['このシートには、支出先の記載がありません。'];
  const year = payeeYearOf(sheetYear);
  const kind = payeeListKind(p.payees, rows, year);
  const said = first.slice(0, LIST);
  const more = Math.max(0, p.payeeCount - p.payees.length) + direct.length + further.length - said.length;
  const named = kind === 'names-only';
  const head = named
    ? 'このシートには、支出先の名前だけが載っています（金額の記載なし）。'
    : `${direct.length ? '府省から直接の支出先' : '支出先（府省から受け取った先が、さらに支払った相手）'}は、${first.length > 1 ? '支出額の大きい順に、' : ''}次のとおりです${kind === 'year' ? `（${fyLabel(year)}）` : ''}。`;
  return [
    head,
    ...dot(said.map(g => `${payeeLabel(g.name)}${named ? '' : `：${g.amount > 0 ? fmtYen(g.amount) : '金額の記載なし'}`}${g.method ? `${named ? '：' : '、'}${g.method}` : ''}`)),
    more > 0 ? 'ほかの支出先は、この画面の「支出先」と、公式のシートで見られます。' : endsAtDirect(p) ? 'この先に支払い（再委託など）があっても、だれにいくら支払われたかは、シートに書かれていません。' : ''
  ];
}

function moneyLines(p: RsProject, rows: readonly YearRow[], index: RsIndexFile): string[] {
  const lite = index.projects.find(x => x.id === p.id) ?? null;
  const figures = keyFigures(rows, index.sheetYear, lite, p.accounts);
  if (!figures.length) return [`このシートには、${fyLabel(index.sheetYear)}の予算と、使ったお金の記載がありません。`];
  const budget = figures.some(f => f.key === 'budget' || f.key === 'request');
  // 画面の「使えたお金の48.7%（執行率）」は、かっこの中では「執行率48.7%」
  const notes = (f: KeyFigure): string => f.notes.map(n => n.replace(/^使えたお金の(.+)（執行率）$/, '執行率$1')).join('、');
  return [
    ...dot(figures.map(f => `${f.label}：${fmtYen(f.yen)}${f.notes.length ? `（${notes(f)}）` : ''}`)),
    budget ? '' : `${fyLabel(index.sheetYear)}の予算は、シートに記載がありません。`
  ];
}

/** 「会計は、一般会計と、特別会計（労働保険）です。」。記載が無ければ '' */
function accountLine(accounts: readonly string[]): string {
  const special = accounts.filter(a => a !== '一般会計');
  const said = [accounts.length > special.length ? '一般会計' : '', special.length ? `特別会計（${special.join('、')}）` : ''].filter(Boolean);
  return said.length ? `会計は、${said.join('と、')}です。` : '';
}

/** 使い残し：「令和7年度は、使えたお金3,448万円のうち、1,681万円を使いました。使わなかったのは、約1,770万円です。」。シートの数字が合わない年度は、額を言わない */
function leftLine(rows: readonly YearRow[]): string {
  const r = latestSpent(rows);
  if (!r || r.spent == null || r.available == null) return '使わなかったお金の額は、シートの記載からは出せません。';
  if (rateOver(r.rate)) return `${fyLabel(r.year)}は、シートの数字が合わない（使ったお金が、使えたお金より多く書かれている）ため、使わなかったお金の額は出せません。`;
  const left = Math.max(0, r.available - r.spent);
  // 差は、丸めて書いた2つの額の引き算と、終わりの1けたが合わないことがあるので、上から3けたの「約」で言う
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, left))) - 2);
  return `${fyLabel(r.year)}は、使えたお金${fmtYen(r.available)}のうち、${fmtYen(r.spent)}を使いました。${left > 0 ? `使わなかったのは、約${fmtYen(Math.round(left / unit) * unit)}です。` : '使わなかったお金はありません。'}`;
}

/** 契約の方式ごとの、支出先の数（多い順）。方式の記載が無ければ '' */
function methodCounts(methods: readonly (string | null)[]): string {
  const n = new Map<string, number>();
  for (const m of methods) if (m) n.set(m, (n.get(m) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([m, k]) => `${m}が${count(k)}件`).join('、');
}

/** 目的と概要（only なら、その1つ）。データの長い文は途中まで（「…」で終わる）なので、そう断る */
function aboutLines(p: RsProject, only?: 'purpose' | 'overview'): string[] {
  const [purpose, overview] = [tidyText(p.purpose), tidyText(p.overview)];
  const said = [
    purpose && (only !== 'overview' || !overview) ? `目的：${purpose}` : '',
    overview && (only !== 'purpose' || !purpose) && !(purpose === overview && only !== 'overview') ? `概要：${overview}` : ''
  ].filter(Boolean);
  return said.some(x => x.endsWith('…')) ? [...said, '長い文は、途中までです。全文は公式のシートにあります。'] : said;
}

function projectReply(ask: RsAsk, typed: string, p: RsProject, index: RsIndexFile, today: string): ChatReply {
  const q = typed.normalize('NFKC');
  const name = quote(tidyText(p.name));
  const rows = yearRows(p);
  const lite = index.projects.find(x => x.id === p.id);
  const ministry = (lite && ministryNames(index).get(lite.m)) || tidyText(p.ministry);
  const office = `${name}は、${ministry}${p.bureau ? `（${tidyText(p.bureau)}）` : ''}の事業です。`;
  const payees = (): ReplyAction[] =>
    groupPayees(p.payees)
      .direct.filter(g => g.corp)
      .slice(0, 3)
      .map(g => opens(g.name, { kind: 'payee', id: g.corp! }));
  const reply = (lines: readonly string[], actions: readonly ReplyAction[] = [], page = false): ChatReply => {
    const sources: SourceLink[] = [
      ...(isHttps(p.sheet) ? [{ name: '行政事業レビューシート（公式）', url: p.sheet }] : []),
      ...(page && isHttps(p.url) ? [{ name: '府省の事業紹介ページ', url: p.url }] : [])
    ];
    return { text: lines.filter(Boolean).join('\n'), ...(actions.length ? { actions: [...actions] } : {}), ...(sources.length ? { sources } : {}) };
  };
  const year = index.sheetYear;
  let none = '';
  switch (ask) {
    case 'beyond': {
      const to = payees();
      return reply([to.length ? '支出先が、ほかの事業からも受け取っているかは、支出先ごとのページで見られます。' : 'この事業の支出先には、ほかの事業での受け取りをまとめたページがありません。', ...payeeLines(p, rows, year)], to);
    }
    case 'result':
      return reply(['成果の目標や、点検の結果は、載せていません。公式のシートで確かめてください。', office, ...moneyLines(p, rows, index)]);
    case 'source':
      return reply(['このページの数字と文は、国の「行政事業レビュー」のシートのものです。公式のシートは、下の「出典」から開けます。', office], [], true);
    case 'apply':
      return reply(['このページは、国の事業の予算と支出先の記録で、申し込みの受付ではありません。申請できる制度や補助金は、「制度をさがす」で見られます。', office, ...aboutLines(p, 'overview')], [FIND], true);
    case 'left':
      return reply([leftLine(rows), /なぜ|どうして|理由/.test(q) ? '使わなかった理由は、載せていません。公式のシートに書かれていることがあります。' : '', ...moneyLines(p, rows, index)]);
    case 'method': {
      const said = methodCounts(p.payees.map(x => x.method));
      return reply([said ? `載せている支出先の契約の方式は、${said}です。` : 'このシートには、契約の方式の記載がありません。', ...payeeLines(p, rows, year)], payees());
    }
    case 'used':
      return reply([office, ...aboutLines(p, 'overview'), ...payeeLines(p, rows, year)], payees());
    case 'office':
      return reply([office, /問い?合|連絡|電話|窓口/.test(q) ? '問い合わせ先は、載せていません。公式のページで確かめてください。' : ''], [], true);
    case 'year': {
      // 「令和5年度はいくら？」「5年前は？」。「去年」は、画面の日の年度から数える
      const now = fyOf(today) ?? year;
      const ago = /(\d+)年前/.exec(q)?.[1];
      const asked = ago ? now - Number(ago) : (yearsSaid(q, today)[0]?.fy ?? now - 1);
      // シートの次の年度は、まだ要求だけ
      if (asked > year) return projectReply('money', '', p, index, today);
      const at = rows.find(r => r.year === asked);
      if (at) return reply([`${name}の${yearSentence(at, year)}`]);
      none = `${fyLabel(asked)}の額は、このシートに記載がありません。`;
      break;
    }
    case 'paid': {
      const { direct, further } = groupPayees(p.payees);
      const onward = /再委託|その先|ここから先|下請/.test(q);
      if (onward && further.length) {
        const said = further.slice(0, LIST).map(g => `${payeeLabel(g.name)}${g.amount > 0 ? `：${fmtYen(g.amount)}` : ''}`);
        return reply(['府省から受け取った先が、さらに支払った相手（再委託など）は、次のとおりです。金額は、府省から直接の金額と重なります。', ...dot(said)], payees());
      }
      const lead =
        onward && direct.length
          ? p.payeeCount > p.payees.length
            ? '載せている支出先は、府省から直接のものだけです。そのほかは、公式のシートで見られます。'
            : 'シートに載っている支出先は、府省から直接のものだけです。'
          : /何[件社]|いくつ/.test(q) && p.payeeCount
            ? `シートにある支出先の記載は、${count(p.payeeCount)}件です。`
            : '';
      return reply([lead, ...payeeLines(p, rows, year)], payees());
    }
    case 'term': {
      const run = yearsRun(p.start, p.end);
      return reply([run ? `${name}は、${run}の事業です。` : 'このシートには、事業の期間の記載がありません。', run && p.end == null ? '終わりの年度は、シートに記載がありません。' : '']);
    }
    case 'money': {
      const spent = latestSpent(rows) ? '' : notYetSpent(rows, p.start, year) ? '使ったお金（執行額）の記録は、まだありません。' : '使ったお金（執行額）の記録は、シートにありません。';
      const lines = moneyLines(p, rows, index);
      const listed = lines[0]!.startsWith('・');
      return reply([/なぜ|なんで|何で|どうして|理由/.test(q) ? '理由は、載せていません。公式のシートに書かれていることがあります。' : '', /財源|会計|どこから/.test(q) ? accountLine(p.accounts) : '', listed ? `${name}の予算と、使ったお金は、次のとおりです。` : office, ...lines, listed ? spent : '']);
    }
    case 'about': {
      // 「一言で言うと？」：目的（無ければ概要）の、はじめの1文
      const first = /一言|ひとこと|つまり|要するに|簡単に|かんたんに|[わ分]かりやすく/.test(q) ? /^.{10,}?。/u.exec(tidyText(p.purpose) || tidyText(p.overview))?.[0] : undefined;
      if (first) return reply([office, first], [], true);
      const only = /目的|趣旨|なぜ|どうして|理由|背景/.test(q) ? 'purpose' : /概要|中身|内容/.test(q) ? 'overview' : undefined;
      return reply([office, ...aboutLines(p, only)], [], true);
    }
    case 'rest':
      return reply([`いま開いている${name}のことで、載せているのは次のとおりです。ここにないことは、公式のシートで確かめてください。`, ...aboutLines(p, 'purpose'), ...moneyLines(p, rows, index)], payees());
  }
  // 年度ごとの額（trend と、去年の行が無いとき）
  const past = rows.filter(r => r.initial > 0 || r.spent != null || (r.available ?? 0) > 0);
  return reply([
    none,
    /なぜ|どうして|理由/.test(q) ? '増えた・減った理由は、載せていません。公式のシートに書かれていることがあります。' : '',
    trendLine(rows, year),
    ...(past.length ? ['年度ごとの予算と、使ったお金は、次のとおりです。', ...dot(past.map(r => yearLine(r, year)))] : ['このシートには、年度ごとの金額の記載がありません。'])
  ]);
}

/** 会社や法人の種類（「株式会社」「独立行政法人」）を除いた名前。質問では、ふつう書かれない */
const bareCorp = (name: string): string =>
  foldWidth(name)
    .replace(/[\s・]/g, '')
    .replace(/^(?:(?:特例)?(?:株式|有限|合同|合資|合名)会社|(?:一般|公益)(?:社団|財団)法人|(?:地方)?独立行政法人|国立(?:研究開発|大学)法人|(?:社会福祉|学校|特定非営利活動|宗教|事業協同組合)法人|医療法人(?:社団|財団)?)|(?:株式|有限|合同|合資|合名)会社$/g, '');

/** 開いている事業の支出先のうち、質問に名前の出てくるもの（「トーガシにはいくら払った？」）。3字までの短い名前は、ほかのことばと取りちがえるので見ない */
function payeesIn(typed: string, p: RsProject): ReturnType<typeof groupPayees>['direct'] {
  const q = foldWidth(typed).replace(/[\s・]/g, '');
  const { direct, further } = groupPayees(p.payees);
  return [...direct, ...further].filter(g => [...bareCorp(g.name)].length > 3 && q.includes(bareCorp(g.name)));
}

function namedPayeeReply(named: ReturnType<typeof payeesIn>, p: RsProject, sheetYear: number): ChatReply {
  const year = payeeListKind(p.payees, yearRows(p), payeeYearOf(sheetYear)) === 'year' ? `${fyLabel(payeeYearOf(sheetYear))}、` : '';
  const lines = named.map(g => {
    const what = tidyText(g.rows[0]?.what ?? g.rows[0]?.role ?? '');
    const money = g.amount > 0 ? `この事業から${quote(g.name)}への支出額は、${fmtYen(g.amount)}です` : `この事業のシートには、${quote(g.name)}の名前があります（金額の記載なし）`;
    return `${money}（${year}${g.direct ? '府省から直接' : '府省から受け取った先からの支払い'}${g.method ? `、${g.method}` : ''}）。${what ? `内容：${shortTo(what, 80)}` : ''}`;
  });
  return {
    text: lines.join('\n'),
    actions: named.filter(g => g.corp).slice(0, 3).map(g => opens(g.name, { kind: 'payee', id: g.corp! })),
    ...(isHttps(p.sheet) ? { sources: [{ name: '行政事業レビューシート（公式）', url: p.sheet }] } : {})
  };
}

/* ---------- 1つの支出先 ---------- */

/** 支払った事業と、その額（画面と同じ並び。何のための支払いかの記載があれば、そのはじめも） */
function paidLines(corp: RsCorp, projects: readonly RsProject[]): string[] {
  const items = payeeProjects(corp.id, corp.p, projects).filter(it => it.project);
  if (!items.length) return ['この支出先に支払った事業の記載がありません。'];
  const said = items.map(it => {
    const show = paidShow(it, corp.a);
    const what = tidyText(it.rows[0]?.what ?? it.rows[0]?.role ?? '');
    const money = show === 'amount' ? fmtYen(it.amount) : show === 'unlisted' ? '支出額の大きい支出先に入っていないため、金額はここには出せません' : '金額の記載なし';
    return `${tidyText(it.project!.name)}（${tidyText(it.project!.ministry)}）：${money}${what ? `。${shortTo(what, 60)}` : ''}`;
  });
  const order = corp.a > 0 && items.length > 1 ? '支出額の大きい順に、' : '';
  return [`支払った事業は、${order}次のとおりです${items.length < corp.k ? `（${items.length}件まで）` : ''}。`, ...dot(said)];
}

function payeeReply(ask: RsAsk, corp: RsCorp, projects: readonly RsProject[], index: RsIndexFile): ChatReply {
  const name = quote(tidyText(corp.n));
  const year = payeeTotalYear(corp.a, projects, payeeYearOf(index.sheetYear));
  const nta = ntaUrl(corp.id);
  const paid = paidLines(corp, projects);
  const total =
    corp.a > 0
      ? [
          `${name}への支出額として、国の事業のシートに書かれた額の合計は、${fmtYen(corp.a)}です${year != null ? `（${fyLabel(year)}）` : ''}。シートには${count(corp.k)}回載っています。`,
          '合計には、同じお金を「府省 → 法人 → その先」と段階ごとに数え、二重になっている分が含まれることがあります。'
        ]
      : [`${name}は、国の事業のシートに${count(corp.k)}回載っています。金額の記載はありません。`];
  const open = projects.slice(0, 3).map(p => opens(p.name, { kind: 'project', id: p.id }));
  const company = ask === 'company';
  const sources: SourceLink[] = [...(company && nta ? [{ name: '国税庁の法人番号公表サイト', url: nta }] : []), ...(isHttps(index.source.url) ? [{ name: index.source.name, url: index.source.url }] : [])];
  const reply = (lines: readonly string[]): ChatReply => ({ text: lines.filter(Boolean).join('\n'), ...(open.length ? { actions: open } : {}), ...(sources.length ? { sources } : {}) });
  switch (ask) {
    case 'double':
      return reply([...[...total].reverse(), ...paid]);
    case 'source':
      return reply(['このページの額と回数は、国の「行政事業レビュー」のシートに書かれたものを、法人番号ごとにまとめたものです。', ...total]);
    case 'company':
      return reply([`業種や所在地など、この支出先そのもののことは、載せていません。${nta ? '名前と所在地は、国税庁の法人番号公表サイトで確かめられます。' : ''}`, `法人番号は、${corp.id}です。`, ...paid]);
    case 'result':
      return reply(['支払いが適切だったかや、事業の点検の結果は、載せていません。事業ごとの公式のシートで確かめてください。', ...paid]);
    case 'method': {
      const said = methodCounts(projects.flatMap(p => p.payees.filter(x => x.corp === corp.id).map(x => x.method)));
      return reply([said ? `載せている事業での、この支出先との契約の方式は、${said}です。` : '載せている事業のシートには、契約の方式の記載がありません。', ...paid]);
    }
    case 'trend':
    case 'year':
      return reply([`${year != null ? `${fyLabel(year)}の` : ''}1年度分だけを載せているので、ほかの年度とはくらべられません。`, ...total]);
    case 'work':
      return reply([...paid, ...total]);
    case 'rest':
      return reply([`いま開いている${name}のことで、載せているのは次のとおりです。ここにないことは、公式のシートで確かめてください。`, ...total, ...paid]);
    default:
      return reply([...total, ...paid]);
  }
}

/** 開いているものの名前と、画面に出ている説明（その中のことばは、ほかの話題と数えない） */
function wordsOf(page: RsPageData | null | undefined): [name: string, known: string] {
  if (page?.kind === 'payee') return [page.corp?.n ?? '', page.projects.map(p => p.name).join('　')];
  const p = page?.project;
  return p ? [p.name, [p.ministry, p.bureau, ...p.cats, p.purpose, p.overview, ...p.payees.map(x => x.name)].join('　')] : ['', ''];
}

/**
 * 開いている事業・支出先のことを聞いていれば、その答え。ほかの話題なら null。
 * page は、その画面のデータ（まだ読めていなければ undefined、読めなければ null。どちらも、そう言う）。today は「去年」を数える日
 */
export function ansRsPage(typed: string, at: OpenedRs, page: RsPageData | null | undefined, today: string): ChatReply | null {
  const words = wordsOf(page);
  if (page?.kind === 'project' && page.project && bareQuestion(typed, words.join('　'), 'rs')) {
    const named = payeesIn(typed, page.project);
    if (named.length) return namedPayeeReply(named, page.project, page.index.sheetYear);
  }
  const ask = rsAsk(typed, at.kind, ...words);
  if (!ask) return null;
  const what = at.kind === 'project' ? '事業' : '支出先';
  if (!page) return { text: `いま開いている${what}のデータを、読み込めていません。少し待ってから、もう一度聞いてください。` };
  if (page.kind === 'project' && page.project) return projectReply(ask, typed, page.project, page.index, today);
  if (page.kind === 'payee' && page.corp) return payeeReply(ask, page.corp, page.projects, page.index);
  return { text: `開いているアドレスの${what}は、いまのデータにはありません。`, actions: [{ label: '「事業と支出先」を表示', run: { kind: 'view', view: 'projects' } }] };
}
