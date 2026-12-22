import { parse } from 'node-html-parser';
import type { SourceLink, Stage, UpdateItem } from '../../../shared/types.ts';
import { importanceOf, MEMBER_STAGES, STAGES, themeOf } from '../classify.ts';
import { addDays, jstDate, lawName, parseJaDate, shortJaDate, toHalfWidth } from '../text.ts';
import { hostNames, isOfficialUrl, officialSites, offSiteNote } from './official.ts';
import type { HttpState } from '../http.ts';
import type { BillEvent, BillState, Source } from './types.ts';

const LIST = 'https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm';
/** 経過と本文のリンクとして認めるサイト（衆議院の下だけ） */
const SITES = officialSites(LIST);

export interface BillRow {
  /** 閣法／衆法／参法 */
  kind: string;
  /** 提出回次（第何回国会か） */
  kaiji: string;
  no: string;
  title: string;
  /** 審議状況（「衆議院で審議中」「成立」など） */
  status: string;
  keikaUrl: string;
  honbunUrl: string;
}

const clean = (s: string) => toHalfWidth(s.replace(/\s+/g, ' ').trim());

/** 議案の一覧で、衆議院のサイトの外を指していたリンクについて、実行の記録に書く行（なければ空）。リンクの文字列は書かず、ホストの名前だけ */
export function billListNotes(off: { keika: readonly string[]; honbun: readonly string[] }): string[] {
  const out: string[] = [];
  const rows = offSiteNote('衆議院 議案情報', off.keika, 'src/sources/shugiin.ts の SITES');
  if (rows) out.push(rows);
  if (off.honbun.length) out.push(`衆議院 議案情報: 本文のリンクが衆議院のサイトの外を指す議案が${off.honbun.length}件ありました（${hostNames(off.honbun).join('、')}）。その議案には、本文のリンクを付けていません`);
  return out;
}

/**
 * 議案の一覧ページ。表ごとに「衆法の一覧」「閣法の一覧」などの見出しが付いている。
 * 経過のページが衆議院のサイトの外を指す行は読まない（取りにも行かない）。本文のリンクが外を指すときは、本文のリンクだけ付けない。
 * off を渡すと、外を指していたリンクを入れて返す（実行の記録に書くため。keika：読まなかった行、honbun：付けなかった本文のリンク）。
 */
export function parseBillList(html: string, base: string, off?: { keika: string[]; honbun: string[] }): BillRow[] {
  const out: BillRow[] = [];
  for (const table of parse(html).querySelectorAll('table')) {
    const kind = clean(table.querySelector('caption')?.text ?? '').replace('の一覧', '');
    if (!['閣法', '衆法', '参法'].includes(kind)) continue;
    for (const tr of table.querySelectorAll('tr')) {
      const td = tr.querySelectorAll('td');
      if (td.length < 5) continue;
      const href = (re: RegExp) => tr.querySelectorAll('a').map(a => a.getAttribute('href') ?? '').find(h => re.test(h));
      const keika = href(/keika\//);
      if (!keika) continue;
      const keikaUrl = new URL(keika, base).toString();
      if (!isOfficialUrl(keikaUrl, SITES)) { off?.keika.push(keikaUrl); continue; }
      const honbun = href(/honbun\//);
      const honbunUrl = honbun ? new URL(honbun, base).toString() : '';
      if (honbunUrl && !isOfficialUrl(honbunUrl, SITES)) off?.honbun.push(honbunUrl);
      out.push({
        kind,
        kaiji: clean(td[0].text),
        no: clean(td[1].text),
        title: clean(td[2].text),
        status: clean(td[3].text),
        keikaUrl,
        honbunUrl: isOfficialUrl(honbunUrl, SITES) ? honbunUrl : ''
      });
    }
  }
  return out;
}

/** 経過のページ（項目と内容の2列の表）を、項目名 → 内容 にする。 */
export function parseKeika(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tr of parse(html).querySelectorAll('tr')) {
    const td = tr.querySelectorAll('td');
    if (td.length >= 2) out[clean(td[0].text)] = clean(td[1].text);
  }
  return out;
}

const KIND = {
  閣法: { code: 'kaku', by: '内閣提出の法案', boost: 8 },
  衆法: { code: 'shu', by: '衆議院議員提出の法案', boost: 0 },
  参法: { code: 'san', by: '参議院議員提出の法案', boost: 0 }
} as const;
const BY_NAMES = new Set<string>([...Object.values(KIND).map(k => k.by), '法案']);

export const billKey = (row: BillRow) => `gian:${KIND[row.kind as keyof typeof KIND]?.code ?? 'etc'}-${row.kaiji}-${row.no}`;

const TAX = /租税|消費税|所得税|法人税|税率|関税|税制/;

/** 「日付 ／ 結果」の欄から、日付と結果を取り出す。 */
function cell(keika: Record<string, string>, name: string): { date: string | null; note: string } {
  const [d, n] = (keika[name] ?? '').split('／');
  return { date: parseJaDate(d), note: (n ?? '').trim() };
}

/** 経過の1つの出来事。text は要約の文の「◯月◯日に」に続く部分（「提出」「衆議院で可決」「公布（法律第87号）」） */
interface Step {
  date: string;
  kind: 'submit' | 'refer' | 'house' | 'promulgate';
  text: string;
}

/** 議案の項目のIDから、提出した者の種類のコード（KIND の code：kaku・shu・san。billKey）を読む */
const kindCodeOf = (id: string): string => /^gian:([a-z]+)-/.exec(id)?.[1] ?? 'etc';

/**
 * 議案の段階の並び。議員が提出した法案（衆法・参法）は、閣議を通らないので、提出から始まる並び（classify.ts の MEMBER_STAGES）。
 * 内閣が提出した法案（閣法）と、種類の分からない法案は、種類ごとの並び（STAGES）
 */
export function billSteps(code: string, type: 'law' | 'tax'): string[] {
  return code === 'shu' || code === 'san' ? MEMBER_STAGES[type] : STAGES[type];
}

/** 議案の段階の並び（billSteps）を、項目のIDと種類から引く。法律と税のほかは null */
export function billStepsOf(id: string, type: string): string[] | null {
  return type === 'law' || type === 'tax' ? billSteps(kindCodeOf(id), type) : null;
}

/** 議案の出来事を置く段階 */
type BillStep = '閣議決定' | '国会審議' | '成立' | '公布';

/**
 * 段階の並びの中で、閣議決定・国会審議・成立・公布にあたる位置（税の並びのように公布の無い並びでは、公布は「成立」に置く。
 * 閣議決定の無い並び（議員が提出した法案）では、閣議決定は「国会審議」に置く）
 */
function billAt(list: readonly string[], step: BillStep): number {
  const i = list.indexOf(step);
  if (i >= 0) return i;
  return step === '閣議決定' ? list.indexOf('国会審議') : list.indexOf('成立');
}

/** 成立させた議決の出来事の文の終わり（「参議院で可決し、成立」） */
const PASSED = 'し、成立';
/** 院の議決の出来事の文（「衆議院で可決」「参議院で否決」）：院と、結果の欄のことば。成立の印（PASSED）は除いて読む */
const VOTE = /^(衆議院|参議院)で(.+?)(?:し、成立)?$/;
/** 院の委員会への付託の出来事の文（「参議院の災害対策…委員会に付託」） */
const REFER = /^(衆議院|参議院)の.*付託$/;
/** 成立させる議決の結果のことば（「可決」と、衆議院の「再可決」）。「修正」「否決」などの議決では、成立しない */
const PASSING = /^(?:再)?可決$/;

/**
 * 成立した法案の出来事（古い順の文）のうち、成立させた議決の番号。経過のページにその議決の日が載っていなければ -1。
 * 成立させた議決は、院の議決のうちいちばん新しいもので、結果が「可決」（「再可決」）であり、それより前にもう一方の院の議決があり、
 * それより後にもう一方の院への付託も議決も無いもの。もう一方の院へ送られる前の議決（衆議院で可決し、そのあと参議院の委員会に付託）は、
 * 成立させた議決ではない（参議院の議決の日がまだ経過のページに載っていないときに、衆議院の議決の日を成立の日としない）
 */
export function passingVote(texts: readonly string[]): number {
  const votes = texts.map((t, i) => ({ i, m: VOTE.exec(t) })).filter((v): v is { i: number; m: RegExpExecArray } => !!v.m);
  const last = votes[votes.length - 1];
  if (!last || !PASSING.test(last.m[2]!)) return -1;
  const house = last.m[1];
  const other = (t: string) => (VOTE.exec(t)?.[1] ?? REFER.exec(t)?.[1] ?? house) !== house;
  if (!texts.slice(0, last.i).some(t => VOTE.exec(t) && other(t))) return -1;
  return texts.slice(last.i + 1).some(other) ? -1 : last.i;
}

/**
 * 経過の出来事に、成立の印を付け直す（done は、成立か公布の記録がある法案か）。成立させた議決（passingVote）にだけ「…し、成立」を付け、
 * ほかの出来事からは外す。成立させた議決の日がまだ経過のページに載っていなければ、どの出来事にも付けない（段階は一覧の「成立」のまま）
 */
export function markPassed<T extends { text: string }>(events: readonly T[], done: boolean): T[] {
  const plain = events.map(e => (e.text.endsWith(PASSED) && VOTE.test(e.text) ? e.text.slice(0, -PASSED.length) : e.text));
  const at = done ? passingVote(plain) : -1;
  return events.map((e, i) => {
    const text = i === at ? `${plain[i]}${PASSED}` : plain[i]!;
    return text === e.text ? e : { ...e, text };
  });
}

/**
 * 経過の出来事を、段階の並び list の上に置く。提出・付託・審議中の議決は「国会審議」、成立させた議決は「成立」
 * （文は「…で可決し、成立」。markPassed）、公布は「公布」（税の段階の並びには公布がないので「成立」）に置く。置く段階は、出来事の文から決める（billEventsOn）
 */
function placeSteps(steps: Step[], list: readonly string[], done: boolean): BillEvent[] {
  return billEventsOn(markPassed(steps.map(s => ({ date: s.date, at: 0, text: s.text })), done), list);
}

/**
 * 記録した経過の出来事（state/gian.json の events）の成立の印を、いまの決まり（markPassed）に付け直す（reclassify。通信はしない）。
 * done は、一覧の審議状況が「成立」か、公布の出来事があるか。
 * list（法案のいまの段階の並び：billStepsOf）を渡すと、出来事をその並びの上に、文から置き直す（billEventsOn。案件を組み立てるときと同じ置き方。
 * 前の並びのまま記録した議員の法案の出来事も、案件 matters.json と同じ段階の番号になる）。
 * 渡さなければ、印を外した出来事は、同じ記録の、国会審議に置いた出来事と同じ段階に置く（記録の段階の番号は、集めたときの並びのまま）。
 * 変わらなければ、もとの配列
 */
export function billEventsAgain(events: readonly BillEvent[], status: string, list?: readonly string[]): BillEvent[] {
  const done = status === '成立' || events.some(e => /^公布/.test(e.text));
  const marked = markPassed(events, done);
  if (list) {
    const placed = billEventsOn(marked, list);
    return placed.every((e, i) => e.at === events[i]!.at && e.text === events[i]!.text) ? (events as BillEvent[]) : placed;
  }
  if (marked.every((e, i) => e === events[i])) return events as BillEvent[];
  const deliberation = events.find(e => !e.text.endsWith(PASSED) && !/^公布/.test(e.text))?.at;
  return marked.map((e, i) => (e === events[i] || e.text.endsWith(PASSED) || deliberation === undefined ? e : { ...e, at: deliberation }));
}

/**
 * 法案についての閣議の出来事の文（cabinetEvents）。首相官邸の閣議案件のページの「法律案」の欄（国会に出す法律案を決めた）と、
 * 「公布（法律）」の欄（成立した法律の公布を決めた）から。公布を決めたのは閣議で、公布そのものではない（公布の日は、衆議院の議案経過の
 * 「公布年月日」で記録する）
 */
export const CABINET_BILL = '閣議で法律案を決定';
export const CABINET_PROMULGATION = '閣議で公布を決定';

/**
 * 経過の出来事を、段階の並び list の上に置き直す（placeSteps と同じ置き方を、出来事の文から：「公布…」は公布、「…し、成立」は成立、
 * 閣議で公布を決めたこと（CABINET_PROMULGATION）は成立（成立のあと、公布の前）、閣議で法律案を決めたこと（CABINET_BILL）は閣議決定、
 * ほかは国会審議）。記録した出来事（state/gian.json）を、段階の並びを変えたあとも、そのまま使えるように
 */
export function billEventsOn<T extends BillEvent>(events: readonly T[], list: readonly string[]): T[] {
  const stepOf = (text: string): BillStep =>
    /^公布/.test(text) ? '公布' : /し、成立$/.test(text) || text === CABINET_PROMULGATION ? '成立' : text === CABINET_BILL ? '閣議決定' : '国会審議';
  return events.map(e => ({ ...e, at: billAt(list, stepOf(e.text)) }));
}

/** 閣議案件の1回分のページのアドレス（kakugi-<日付8桁><回2桁>.html。sources/kakugi.ts の parseKakugiIndex と同じ形）と、案件の場所を指す部分（itemUrl） */
const CABINET_PAGE = /^https:\/\/www\.kantei\.go\.jp\/jp\/kakugi\/\d{4}\/kakugi-(\d{4})(\d{2})(\d{2})\d{2}\.html#:~:text=(.+)$/;
/** 閣議案件のリンクの、案件の場所を指す文字の長さの上限（sources/kakugi.ts の itemUrl が、案件名の頭から切り出す長さ） */
const CABINET_HEAD = 80;

/**
 * 議案の項目に付いた、首相官邸の閣議案件へのリンク（収集のとき、同じ法律の閣議案件の項目をまとめた：store.ts の mergeUpdates）から読む、
 * 閣議の出来事。日付は、リンクの指す回のページのアドレスの日付（閣議案件の項目の日付と同じ決まり：sources/kakugi.ts の kakugiToItems）。
 * 何を決めたかは、リンクが指す案件の名前で分ける：法律案の名前（「…に関する法律案」）なら、国会に出す法律案を決めた（CABINET_BILL。
 * 閣議決定の段階の無い議員の法案には付けない）、法律の名前（「…に関する法律」）なら、成立した法律の公布を決めた（CABINET_PROMULGATION）。
 * 案件の名前が長くて切れている（どちらの名前か分からない）リンクや、この法案の名前でないリンクからは、出来事を作らない。
 * 出来事は段階の並び list の上に置き（billEventsOn）、そのリンクを添える。古い順
 */
export function cabinetEvents(bill: Pick<UpdateItem, 'title' | 'links'> & { originalTitle?: string }, list: readonly string[]): (BillEvent & { links: SourceLink[] })[] {
  const norm = (s: string) => s.normalize('NFKC').replace(/\s/g, '');
  // 法律の名前（成立する前の題の「…法律案」も、成立したあとの題の「…法律」も、法律の名前にしてくらべる）
  const law = norm(lawName(bill.originalTitle ?? bill.title));
  const out: (BillEvent & { links: SourceLink[] })[] = [];
  for (const l of bill.links) {
    const m = CABINET_PAGE.exec(l.url);
    if (!m) continue;
    let head: string;
    try {
      head = decodeURIComponent(m[4]!);
    } catch {
      continue;
    }
    if (head.length >= CABINET_HEAD) continue;
    const name = norm(head);
    // この法案の名前でないリンクからは作らない。法律案の名前なら法律案を決めた、法律の名前なら公布を決めた
    if (lawName(name) !== law) continue;
    const text = name === law ? CABINET_PROMULGATION : CABINET_BILL;
    if (text === CABINET_BILL && !list.includes('閣議決定')) continue;
    out.push({ date: `${m[1]}-${m[2]}-${m[3]}`, at: 0, text, links: [{ name: l.name, url: l.url }] });
  }
  return billEventsOn(out, list).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
}

/**
 * 保存した議案の段階（並びと、その何番目か）を、いまの並び（billSteps）に置き直す。いまの段階の名前（国会審議・成立・公布）の位置へ移す
 * （公布の無い税の並びへ移すときは、公布は「成立」に置く：billAt）。並びが同じとき・名前が新しい並びに無いときは null（そのままにする）
 */
export function billStepsAgain(id: string, type: string, steps: readonly string[], index: number): { steps: string[]; index: number } | null {
  if (type !== 'law' && type !== 'tax') return null;
  const list = billSteps(kindCodeOf(id), type);
  const name = steps[index] ?? '';
  const at = name === '公布' ? billAt(list, '公布') : list.indexOf(name);
  if (at < 0 || (at === index && steps.length === list.length && steps.every((x, i) => x === list[i]))) return null;
  return { steps: list, index: at };
}

/** 保存した議案の項目の段階を、いまの並びに置き直したもの（billStepsAgain。呼び名はそのまま）。変わらなければ、もとの段階 */
export function billStageAgain(item: Pick<UpdateItem, 'id' | 'type' | 'stage'>): Stage | undefined {
  const s = item.stage;
  const again = s ? billStepsAgain(item.id, item.type, s.steps, s.index) : null;
  return again && s ? { steps: again.steps, index: again.index, label: s.label } : s;
}

/**
 * 出来事のことばのうち、「されました」を付けて言えるもの。収集システムが書く「提出」「…委員会に付託」「公布」と、各院の結果の欄の
 * 「可決」「否決」「修正」、欄が空のときの「議決」。結果の欄には、ほかのことば（「閉会中審査」「撤回」など）が入ることもあるので、
 * ここにないことばには、どのことばにも合う「となりました」を付ける（「11月6日に衆議院で閉会中審査となりました。」）
 */
const DONE_BY = /(?:提出|付託|可決|否決|修正|議決|公布)$/;
/** いまの状態のうち、「いまは…です。」と言えるもの（「参議院で審議中」）。ほかの状態は、一覧のことばをかぎかっこに入れて言う（「いまの状況は「撤回」です。」） */
const STATUS_IS = /審議中$/;

/**
 * 議案の説明の文（です・ます。wording.ts の plainSentence）：「内閣提出の法案です。10月13日に提出、11月24日に衆議院で可決されました。いまは参議院で審議中です。」。
 * 出来事（「10月13日に提出」）は、並べた最後に「されました」（DONE_BY のことば）か「となりました」（ほかのことば）を付ける
 * （法律の番号のかっこは、そのあと：「12月2日に公布されました（法律第90号）。」）。
 * いまの状態は、審議中なら「いまは参議院で審議中です。」、ほかの状態なら「いまの状況は「撤回」です。」。
 * 成立・公布した法案には、いまの状態の文を付けない（status が null）。一覧の状態の欄が空のときも付けない。
 * 成立した法案で、成立させた議決の日が記録した出来事に無いもの（undated。passingVote）には、終わりにそのことを言う1文（UNDATED）
 */
function billSummary(by: string, steps: string[], status: string | null, undated = false): string {
  const [, last, note] = /^(.*?)(（[^（）]*）)?$/.exec(steps.join('、'))!;
  const told = steps.length ? `${last}${DONE_BY.test(last!) ? 'されました' : 'となりました'}${note ?? ''}。` : '';
  const now = !status ? '' : STATUS_IS.test(status) ? `いまは${status}です。` : `いまの状況は「${status}」です。`;
  return `${by}です。${told}${now}${undated ? UNDATED : ''}`;
}

/**
 * 成立した法案で、成立させた議決の日が、記録した経過の出来事に無いときに、説明の終わりに付ける1文。
 * 一覧の審議状況は「成立」でも、経過のページの各院の欄が、まだそこまで書かれていないことがある（衆議院で可決し、参議院の委員会に付託した
 * ところまで）。成立の日は、ほかのページ（閣議案件など）から推し量らない。
 * 文が言うのは、この記録に無いことだけ（経過のページは、あとから書き足される。いまのページに載っていないとは言わない）と、確かめられる所
 */
export const UNDATED = '成立した日は、この記録にはまだありません（衆議院の議案経過で確かめられます）。';

/** UNDATED の前の書き方（経過のページに、いまも載っていないように読めた）。読み戻しと書き直し（reclassify）では、どちらも UNDATED として読む */
const UNDATED_BEFORE = ['成立した日は、衆議院の議案経過にまだ載っていません。'] as const;

/** 説明の終わりの、成立の日が無いことを言う1文（UNDATED か、前の書き方）を除いた文と、その1文があったか */
function withoutUndated(summary: string): { text: string; had: boolean } {
  const end = [UNDATED, ...UNDATED_BEFORE].find(x => summary.endsWith(x));
  return end ? { text: summary.slice(0, -end.length), had: true } : { text: summary, had: false };
}

/** です・ますにそろえた最初の書き方（どの出来事のことばにも「されました」、どの状態にも「いまは…です。」を付けていた。「…衆議院で閉会中審査されました。いまは撤回です。」） */
function firstPoliteBillSummary(by: string, steps: string[], status: string | null): string {
  const told = steps.length ? `${steps.join('、').replace(/(（[^（）]*）)?$/, 'されました$1')}。` : '';
  return `${by}です。${told}${status === null ? '' : `いまは${status}です。`}`;
}

/** です・ますにそろえる前の、議案の説明の文（「内閣提出の法案。10月13日に提出、11月24日に衆議院で可決。いまは参議院で審議中。」） */
function oldBillSummary(by: string, steps: string[], status: string | null): string {
  return `${by}。${steps.length ? `${steps.join('、')}。` : ''}${status === null ? '' : `いまは${status}。`}`;
}

/**
 * 説明の文の出来事（「10月13日に提出」「12月2日に公布されました（法律第90号）」「11月6日に衆議院で閉会中審査となりました」）。
 * 3つ目は「されました」「となりました」を除いた出来事の名前
 */
const STEP = /(\d{1,2})月(\d{1,2})日に([^、。]+)/g;
const stepText = (raw: string): string => raw.trim().replace(/(?:されました|となりました)(?=（|$)/, '');
/** 説明の終わりの、いまの状態の文（「いまは参議院で審議中です。」「いまの状況は「撤回」です。」と、前の書き方の「いまは参議院で審議中。」） */
const STATUS_TAIL = /(?:いまは([^。]*?)(?:です)?|いまの状況は「([^。]*)」です)。$/;

/**
 * 保存した議案の項目の説明を、いまの書き方（billSummary）にする（reclassify。通信はしない）。
 * 説明が、収集システムが書いた書き方（いまの書き方・です・ますにそろえた最初の書き方・その前の書き方）のときだけ、
 * 出来事といまの状態を文から読み戻して、そのまま書き直す（出来事を足したり除いたりしない）。ほかの形の説明は、そのまま返す。
 * done（成立・公布した法案か）を渡すと、成立させた議決の日が文の出来事に無い（passingVote）成立した法案に、そのことを言う1文（UNDATED）を付け、
 * ほかの法案からは外す。渡さなければ、その1文は、あるなら残す（前の書き方の1文も、いまの書き方の UNDATED にする）
 */
export function billSummaryAgain(summary: string, done?: boolean): string {
  const first = /^([^。]*?)(?:です)?。/.exec(summary);
  // 最初の文は、収集システムが書く出し手の名前（KIND の by か「法案」）だけを読む
  if (!first || !BY_NAMES.has(first[1]!)) return summary;
  const { text, had } = withoutUndated(summary);
  const tail = STATUS_TAIL.exec(text.slice(first[0].length));
  const status = tail ? (tail[1] ?? tail[2])! : null;
  const body = text.slice(first[0].length, tail ? text.length - tail[0].length : text.length);
  const found = [...body.matchAll(STEP)];
  const steps = found.map(m => `${m[1]}月${m[2]}日に${stepText(m[3]!)}`);
  const by = first[1]!;
  const undated = done === undefined ? had : done && status === null && passingVote(found.map(m => stepText(m[3]!))) < 0;
  const now = billSummary(by, steps, status, undated);
  return [billSummary(by, steps, status), firstPoliteBillSummary(by, steps, status), oldBillSummary(by, steps, status)].includes(text) ? now : summary;
}

function billType(title: string): 'law' | 'tax' {
  return TAX.test(title) ? 'tax' : 'law';
}

/** 一覧の1行と経過から、いまの段階と、直近の出来事の日付、経過の出来事を決める。 */
export function billProgress(row: BillRow, keika: Record<string, string>, now: Date): { item: UpdateItem; events: BillEvent[] } {
  const today = jstDate(now);
  const kind = KIND[row.kind as keyof typeof KIND] ?? { code: 'etc', by: '法案', boost: 0 };
  const shuRecv = cell(keika, '衆議院議案受理年月日');
  const shuRef = cell(keika, '衆議院付託年月日／衆議院付託委員会');
  const shuEnd = cell(keika, '衆議院審議終了年月日／衆議院審議結果');
  const sanRecv = cell(keika, '参議院議案受理年月日');
  const sanRef = cell(keika, '参議院付託年月日／参議院付託委員会');
  const sanEnd = cell(keika, '参議院審議終了年月日／参議院審議結果');
  const pub = cell(keika, '公布年月日／法律番号');
  const submitted = [shuRecv.date, sanRecv.date].filter((d): d is string => !!d).sort()[0] ?? null;
  // 前の国会から持ち越した法案は受理日が空で、委員会への付託日だけが入っている
  const referred = [shuRef, sanRef].filter(c => c.date).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')).pop() ?? null;
  const type = billType(row.title);
  // 段階の並びは、提出した者の種類で決まる（議員が提出した法案は、提出から始まる並び：billSteps）
  const list = billSteps(kind.code, type);
  const at = (step: BillStep, label: string): Stage => ({ steps: list, index: billAt(list, step), label });

  const steps: Step[] = [];
  if (submitted) steps.push({ date: submitted, kind: 'submit', text: '提出' });
  else if (referred?.date) steps.push({ date: referred.date, kind: 'refer', text: `${referred.note ? `${referred.note}委員会に` : '委員会に'}付託` });
  const first = row.kind === '参法' ? sanEnd : shuEnd;
  const second = row.kind === '参法' ? shuEnd : sanEnd;
  const firstHouse = row.kind === '参法' ? '参議院' : '衆議院';
  const secondHouse = row.kind === '参法' ? '衆議院' : '参議院';
  if (first.date) steps.push({ date: first.date, kind: 'house', text: `${firstHouse}で${first.note || '議決'}` });
  if (second.date) steps.push({ date: second.date, kind: 'house', text: `${secondHouse}で${second.note || '議決'}` });

  let stage: Stage;
  let date: string | null;
  if (pub.date) {
    stage = at('公布', '公布');
    date = pub.date;
    steps.push({ date: pub.date, kind: 'promulgate', text: `公布${pub.note ? `（法律第${pub.note}号）` : ''}` });
  } else if (row.status === '成立') {
    stage = at('成立', '成立');
    date = [shuEnd.date, sanEnd.date].filter((d): d is string => !!d).sort().pop() ?? null;
  } else if (/審議中/.test(row.status)) {
    stage = at('国会審議', row.status);
    date = [submitted, referred?.date, first.date].filter((d): d is string => !!d).sort().pop() ?? null;
  } else {
    stage = at('国会審議', row.status || '国会審議');
    date = [submitted, referred?.date, shuEnd.date, sanEnd.date].filter((d): d is string => !!d).sort().pop() ?? null;
  }
  const eventDate = date ?? today;
  const done = !!pub.date || row.status === '成立';
  // 出来事には、要約の文に入れていない委員会への付託も加える（各院の審議がどこまで進んだかが分かるように）
  const order = { submit: 0, refer: 1, house: 2, promulgate: 3 } as const;
  const timeline = [...steps];
  for (const [house, ref] of [['衆議院', shuRef], ['参議院', sanRef]] as const) {
    if (!ref.date || steps.some(s => s.kind === 'refer' && s.date === ref.date)) continue;
    timeline.push({ date: ref.date, kind: 'refer', text: `${house}の${ref.note ? `${ref.note}委員会` : '委員会'}に付託` });
  }
  timeline.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
  // 成立した法案でも、成立させた議決の日が経過のページから読めなければ、説明でそう言う（どの出来事にも成立の印を付けない：placeSteps）
  const undated = done && passingVote(timeline.map(s => s.text)) < 0;
  const summary = billSummary(kind.by, steps.map(s => `${shortJaDate(s.date)}に${s.text}`), done ? null : row.status, undated);
  // 成立したあとは「法律案」ではなく「法律」と呼ぶ（「…特別措置法案」は「…特別措置法」）
  const title = done ? lawName(row.title) : row.title;
  // 長く動きのない継続審議の法案は、重要度を下げる
  const stale = /審議中/.test(row.status) && eventDate < addDays(today, -45);
  const links = [{ name: '衆議院 議案経過', url: row.keikaUrl }];
  if (row.honbunUrl) links.push({ name: '法案の本文', url: row.honbunUrl });
  const item: UpdateItem = {
    id: billKey(row),
    date: eventDate,
    type,
    theme: themeOf(row.title, ''),
    title,
    ...(title !== row.title ? { originalTitle: row.title } : {}),
    summary,
    ministry: kind.by,
    stage,
    links,
    sourceId: 'shugiin',
    firstSeen: now.toISOString(),
    importance: Math.max(0, importanceOf(type, stage, row.title, undefined, false, kind.boost) - (stale ? 20 : 0)),
    enriched: 'rules'
  };
  return { item, events: placeSteps(timeline, list, done) };
}

/** 一覧の1行と経過から、画面に出す動きを作る。 */
export function billToItem(row: BillRow, keika: Record<string, string>, now: Date): UpdateItem {
  return billProgress(row, keika, now).item;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 経過の出来事を記録する前に集めた法案のために、収集システム自身が書いた要約の文（billSummary。「…衆議院で閉会中審査となりました。」
 * 「いまの状況は「撤回」です。」の形も、です・ますにそろえた最初の書き方も、その前の
 * 「内閣提出の法案。10月13日に提出、11月6日に衆議院で可決、…、11月20日に公布（法律第87号）。」も）から、出来事を読み戻す。
 * 文には年がないので、項目の日付（いちばん新しい出来事の日）から、さかのぼって年を決める。
 * AIや人が書き直した要約は読まない（形がちがうため）。
 */
export function billEventsFromSummary(item: UpdateItem): BillEvent[] {
  if (item.sourceId !== 'shugiin' || item.enriched !== 'rules' || !item.stage) return [];
  const { text } = withoutUndated(item.summary);
  const body = text.replace(/^[^。]*。/, '').replace(STATUS_TAIL, '');
  const found = [...body.matchAll(STEP)];
  if (!found.length) return [];
  const steps: Step[] = [];
  let year = Number(item.date.slice(0, 4));
  let later = item.date.slice(5);
  const dates: string[] = [];
  for (let i = found.length - 1; i >= 0; i--) {
    const md = `${pad2(Number(found[i][1]))}-${pad2(Number(found[i][2]))}`;
    if (md > later) year--;
    dates[i] = `${year}-${md}`;
    later = md;
  }
  found.forEach((m, i) => {
    const text = stepText(m[3]!);
    const kind: Step['kind'] = /^公布/.test(text) ? 'promulgate' : /^(衆議院|参議院)で/.test(text) ? 'house' : /付託$/.test(text) ? 'refer' : 'submit';
    steps.push({ date: dates[i], kind, text });
  });
  // 出来事は、項目の段階の並びの上に置く（前の並びのまま保存した議員の法案の項目でも、項目と同じ並び。案件は、そのあと billEventsOn で置き直す）
  const done = item.stage.index >= billAt(item.stage.steps, '成立');
  return placeSteps(steps, item.stage.steps, done);
}

/** 成立させた議決の日を読めていない法案の経過を、読み直しつづける日数（記録したいちばん新しい出来事の日から） */
export const UNDATED_RECHECK_DAYS = 30;

/**
 * 一覧の審議状況が「成立」なのに、記録した経過の出来事に、成立させた議決が無い法案の経過のページ（passingVote）。経過のページは、一覧より
 * 遅れて書かれることがある（一覧が「成立」になった日に読んだ経過のページには、参議院の議決がまだ無かった）。審議状況が変わらないかぎり
 * 経過を読み直さない決まりのままだと、成立の日をいつまでも記録できないので、こうした法案は、記録したいちばん新しい出来事の日から
 * UNDATED_RECHECK_DAYS 日のあいだ、実行のたびに経過を読み直す
 */
export function undatedBills(gian: Record<string, BillState>, today: string): Set<string> {
  const from = addDays(today, -UNDATED_RECHECK_DAYS);
  return new Set(
    Object.values(gian)
      .filter(g => g.url && g.status === '成立' && g.events?.length && passingVote(g.events.map(e => e.text)) < 0 && g.events.some(e => e.date >= from))
      .map(g => g.url!)
  );
}

/**
 * 成立した法案の経過を、公布を記録できるまで読み直す日数（成立させた議決の日から）。
 * 国会法は「法律は、奏上の日から三十日以内にこれを公布しなければならない。」と定める（e-Gov 法令API の国会法の本文で確かめた）。
 * 奏上は最後の議決のあとなので、成立の日から30日では足りないことがある。奏上までと、経過のページが書き足されるまでの日を見込んで、15日を足す
 */
export const PROMULGATION_RECHECK_DAYS = 45;

/**
 * 公布を待つ法案の経過を、読み直す間隔（時間）。前に読んだ時刻（state/http.json の fetchedAt）から、これだけたっていれば読む。
 * 収集は1日2回（日本時間の6時と18時ごろ）なので、1本の法案の経過は1日に1回だけ読む
 */
export const PROMULGATION_RECHECK_HOURS = 20;

/**
 * 一覧の審議状況が「成立」で、成立させた議決の日は記録したが、公布をまだ記録していない法案の経過のページ。
 * 一覧の審議状況は、公布のあとも「成立」のままなので、審議状況が変わらないかぎり経過を読み直さない決まりのままだと、
 * あとで経過のページに書き足される「公布年月日／法律番号」をいつまでも記録できない。こうした法案は、成立させた議決の日から
 * PROMULGATION_RECHECK_DAYS 日のあいだ、前に読んでから PROMULGATION_RECHECK_HOURS 時間たっていれば読み直す
 * （1回に読むページ数の上限と、同じサイトへの間隔は、ほかの経過と同じ。成立させた議決の日を読めていない法案は undatedBills）
 */
export function unpromulgatedBills(gian: Record<string, BillState>, http: HttpState, now: Date): Set<string> {
  const from = addDays(jstDate(now), -PROMULGATION_RECHECK_DAYS);
  const due = (url: string): boolean => {
    const at = Date.parse(http[url]?.fetchedAt ?? '');
    return !Number.isFinite(at) || now.getTime() - at >= PROMULGATION_RECHECK_HOURS * 3_600_000;
  };
  return new Set(
    Object.values(gian)
      .filter(g => {
        if (!g.url || g.status !== '成立' || !g.events?.length || g.events.some(e => /^公布/.test(e.text))) return false;
        const passed = g.events[passingVote(g.events.map(e => e.text))];
        return !!passed && passed.date >= from && due(g.url);
      })
      .map(g => g.url!)
  );
}

export function shugiinSource(maxPages = 90): Source {
  return {
    id: 'shugiin',
    name: '衆議院 議案情報',
    kind: 'html',
    url: LIST,
    async run(ctx) {
      // 人が書いた動きが指す法案で、まだ経過の出来事を記録していないもの（一覧が変わっていなくても、1回だけ読みに行く）
      const want = ctx.wantBills ?? new Set<string>();
      const recorded = new Set(Object.values(ctx.state.gian).filter(g => g.url && g.events).map(g => g.url!));
      const pending = [...want].filter(u => !recorded.has(u) && !ctx.state.seen[`gian-want:${u}`]);
      // 一覧では成立なのに、成立させた議決の日を経過のページから読めていない法案（undatedBills）と、公布をまだ記録していない法案
      // （unpromulgatedBills）。一覧が変わっていなくても、読み直す
      const undated = new Set([...undatedBills(ctx.state.gian, jstDate(ctx.now)), ...unpromulgatedBills(ctx.state.gian, ctx.state.http, ctx.now)]);
      const list = await ctx.http.get(LIST, { accept: 'text/html', ...(pending.length || undated.size ? { conditional: false } : {}) });
      if (!pending.length && !undated.size && (list.notModified || !list.changed)) return { items: [], fetched: 0, unchanged: true };
      const off = { keika: [] as string[], honbun: [] as string[] };
      const rows = parseBillList(list.text, LIST, off);
      // 衆議院のサイトの外を指すリンクがあったら、黙って落とさずに記録へ書く
      for (const note of billListNotes(off)) ctx.log(note);
      // 読み残しがあるうちは、一覧が変わっていなくても次の実行でもう一度見る
      const revisit = () => { delete ctx.state.http[LIST]; };
      if (!rows.length) {
        revisit();
        throw new Error('議案の一覧から、法案を1件も読み取れませんでした（ページの作りが変わった可能性があります）');
      }
      // 一覧に載っていない法案は、探しつづけない（毎回、一覧を丸ごと受け取ることになるため）
      const listed = new Set(rows.map(r => r.keikaUrl));
      for (const u of pending) if (!listed.has(u)) ctx.state.seen[`gian-want:${u}`] = ctx.now.toISOString();
      const out: UpdateItem[] = [];
      let pages = 0;
      let leftover = false;
      for (const row of rows) {
        const key = billKey(row);
        const known = ctx.state.gian[key];
        if (known?.status === row.status && !(want.has(row.keikaUrl) && !known.events) && !undated.has(row.keikaUrl)) continue;
        if (pages >= maxPages) { ctx.log(`議案: 1回の上限（${maxPages}ページ）に達したので、残りは次回に回します`); leftover = true; break; }
        try {
          const page = await ctx.http.get(row.keikaUrl, { accept: 'text/html', conditional: false });
          pages++;
          const keika = parseKeika(page.text);
          // 日付がひとつも入っていない法案は、いつの動きか分からないので一覧には出さない
          const dated = Object.values(keika).some(v => parseJaDate(v));
          const progress = dated ? billProgress(row, keika, ctx.now) : null;
          if (progress) out.push(progress.item);
          ctx.state.gian[key] = { ...known, status: row.status, url: row.keikaUrl, events: progress?.events ?? [] };
        } catch (e) {
          leftover = true;
          ctx.log(`議案 ${key} の経過を取得できませんでした: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (leftover) revisit();
      return { items: out, fetched: rows.length };
    }
  };
}
