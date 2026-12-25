import { parse } from 'node-html-parser';
import type { SourceLink, Stage, UpdateItem } from '../../../shared/types.ts';
import { importanceOf, MEMBER_STAGES, STAGES, themeOf } from '../classify.ts';
import { addDays, jstDate, lawName, parseJaDate, shortJaDate, toHalfWidth } from '../text.ts';
import { hostNames, isOfficialUrl, officialSites, offSiteNote } from './official.ts';
import type { BillEvent, BillState, CollectorState, Source } from './types.ts';
import { JA_DAY, jaDates } from './wording.ts';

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

/** 経過のページの「日付 ／ 結果」の欄（日付だけの欄は、note が空） */
interface Cell {
  date: string | null;
  note: string;
}

/** 「日付 ／ 結果」の欄から、日付と結果を取り出す。 */
function cell(keika: Record<string, string>, name: string): Cell {
  const [d, n] = (keika[name] ?? '').split('／');
  return { date: parseJaDate(d), note: (n ?? '').trim() };
}

/** いちばん新しい日付（1つも無ければ null） */
const latest = (dates: readonly (string | null | undefined)[]): string | null => dates.filter((d): d is string => !!d).sort().pop() ?? null;

/**
 * 院が議案を受理した日（recv）が、もう一方の院から送られてきた日か（送付。提出の日ではない）：もう一方の院の審議が終わった日（otherEnd）が、
 * その日か、それより前にある
 */
const sent = (recv: Cell, otherEnd: Cell): boolean => !!recv.date && !!otherEnd.date && otherEnd.date <= recv.date;

/**
 * 先に審議した院が参議院か。参法は参議院、衆法は衆議院。内閣が提出した法案（閣法）は、たいてい衆議院に先に出すが、参議院に先に出すこともある
 * （参議院先議）ので、閣法と、種類の分からない法案は、経過のページの各院の欄（議案受理年月日・審議終了年月日）から読む：
 * - 参議院の受理の日があり、それが衆議院から送られてきた日（sent）でなく、衆議院の受理の日が無いか、参議院から送られてきた日か、
 *   参議院の受理の日より後なら、参議院
 * - 参議院の受理の日が無く、衆議院の受理の日が、参議院から送られてきた日なら、参議院（前の国会から持ち越した法案を、参議院が先に可決した。
 *   参議院の受理の日は、前の国会のことなので空）
 * - どちらの院の受理の日も無い（前の国会から持ち越した）ときは、参議院の審議終了の日があり、衆議院の審議終了の日が無いか、それより後なら、参議院
 * - ほかは、衆議院
 */
export function upperHouseFirst(kind: string, c: { shuRecv: Cell; shuEnd: Cell; sanRecv: Cell; sanEnd: Cell }): boolean {
  if (kind === '参法') return true;
  if (kind === '衆法') return false;
  if (c.sanRecv.date && !sent(c.sanRecv, c.shuEnd)) return !c.shuRecv.date || sent(c.shuRecv, c.sanEnd) || c.sanRecv.date < c.shuRecv.date;
  if (!c.sanRecv.date && sent(c.shuRecv, c.sanEnd)) return true;
  if (!c.shuRecv.date && !c.sanRecv.date) return !!c.sanEnd.date && (!c.shuEnd.date || c.sanEnd.date < c.shuEnd.date);
  return false;
}

/** 経過の1つの出来事。text は要約の文の「◯月◯日に」に続く部分（「提出」「衆議院で可決」「公布（法律第87号）」） */
interface Step {
  date: string;
  kind: 'submit' | 'refer' | 'house' | 'promulgate';
  text: string;
}

/**
 * 出来事の文から、出来事の種類を読む（「公布…」は公布、「衆議院で…」「参議院で…」は院の議決、「…付託」は付託、ほかは提出）。
 * 要約の文から読み戻した出来事（billEventsFromSummary）と、記録した出来事（recordedParts）を読むのに使う
 */
const stepKind = (text: string): Step['kind'] => (/^公布/.test(text) ? 'promulgate' : /^(衆議院|参議院)で/.test(text) ? 'house' : /付託$/.test(text) ? 'refer' : 'submit');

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

/** 出来事の文から、成立の印（PASSED）を除いた文（印を付けるのは院の議決の文だけなので、ほかの文はそのまま） */
const withoutPassed = (text: string): string => (text.endsWith(PASSED) && VOTE.test(text) ? text.slice(0, -PASSED.length) : text);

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
  const plain = events.map(e => withoutPassed(e.text));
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

/** 説明の文に入れる出来事（日付は YYYY-MM-DD。古い順） */
type Told = Pick<Step, 'date' | 'text'>;

/**
 * 議案の説明の文（です・ます。wording.ts の plainSentence）：「内閣提出の法案です。2026年10月13日（火）に提出、11月24日（火）に衆議院で可決されました。いまは参議院で審議中です。」。
 * 日付は、年をはじめと変わったところに、曜日をどれにも書く（wording.ts の jaDates）
 */
function billSummary(by: string, steps: readonly Told[], status: string | null, undated = false): string {
  const days = jaDates(steps.map(s => s.date));
  return billText(by, steps.map((s, i) => `${days[i]}に${s.text}`), status, undated);
}

/**
 * 議案の説明の文を、出来事のことば（「…に提出」）といまの状態から組み立てる。
 * 出来事は、並べた最後に「されました」（DONE_BY のことば）か「となりました」（ほかのことば）を付ける
 * （法律の番号のかっこは、そのあと：「…に公布されました（法律第90号）。」）。
 * いまの状態は、審議中なら「いまは参議院で審議中です。」、ほかの状態なら「いまの状況は「撤回」です。」。
 * 成立・公布した法案には、いまの状態の文を付けない（status が null）。一覧の状態の欄が空のときも付けない。
 * 成立した法案で、成立させた議決の日が記録した出来事に無いもの（undated。passingVote）には、終わりにそのことを言う1文（UNDATED）
 */
function billText(by: string, steps: string[], status: string | null, undated: boolean): string {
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

/** 説明の文の出来事（「2026年10月13日（火）に提出」「12月2日（水）に公布されました（法律第90号）」と、年と曜日の無い前の書き方「10月13日に提出」） */
const STEP = new RegExp(`(${JA_DAY})に([^、。]+)`, 'g');
/** 出来事の名前（「されました」「となりました」を除く） */
const stepText = (raw: string): string => raw.trim().replace(/(?:されました|となりました)(?=（|$)/, '');
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 説明の文（body）の出来事を読み戻す。いまの書き方では、はじめの日付と、年が変わったところに年が書いてある。
 * 前の書き方には年が無いので、項目の日付（date。いちばん新しい出来事の日）から、さかのぼって年を決める
 */
function stepsIn(body: string, date: string): Told[] {
  const found = [...body.matchAll(STEP)].map(m => {
    const [, year, month, day] = /^(?:(\d+)年)?(\d+)月(\d+)日/.exec(m[1]!)!;
    return { year: year ? Number(year) : 0, md: `${pad2(Number(month))}-${pad2(Number(day))}`, text: stepText(m[2]!) };
  });
  if (found[0]?.year) {
    found.forEach((f, i) => { f.year ||= found[i - 1]!.year; });
  } else {
    let [year, later] = [Number(date.slice(0, 4)), date.slice(5)];
    for (const f of [...found].reverse()) {
      if (f.md > later) year--;
      f.year = year;
      later = f.md;
    }
  }
  return found.map(f => ({ date: `${f.year}-${f.md}`, text: f.text }));
}
/** 説明の終わりの、いまの状態の文（「いまは参議院で審議中です。」「いまの状況は「撤回」です。」と、前の書き方の「いまは参議院で審議中。」） */
const STATUS_TAIL = /(?:いまは([^。]*?)(?:です)?|いまの状況は「([^。]*)」です)。$/;

/**
 * 保存した議案の項目の説明を、いまの書き方（billSummary）にする（reclassify。通信はしない）。
 * 説明が、収集システムが書いた書き方（いまの書き方・年と曜日を書く前の書き方・です・ますにそろえた最初の書き方・その前の書き方）のときだけ、
 * 出来事といまの状態を文から読み戻して、そのまま書き直す（出来事を足したり除いたりしない）。ほかの形の説明は、そのまま返す。
 * date は、いちばん新しい出来事の日（年の無い書き方の、年を決めるのに使う：stepsIn）。
 * done（成立・公布した法案か）を渡すと、成立させた議決の日が文の出来事に無い（passingVote）成立した法案に、そのことを言う1文（UNDATED）を付け、
 * ほかの法案からは外す。渡さなければ、その1文は、あるなら残す（前の書き方の1文も、いまの書き方の UNDATED にする）
 */
export function billSummaryAgain(summary: string, date: string, done?: boolean): string {
  const first = /^([^。]*?)(?:です)?。/.exec(summary);
  // 最初の文は、収集システムが書く出し手の名前（KIND の by か「法案」）だけを読む
  if (!first || !BY_NAMES.has(first[1]!)) return summary;
  const { text, had } = withoutUndated(summary);
  const tail = STATUS_TAIL.exec(text.slice(first[0].length));
  const status = tail ? (tail[1] ?? tail[2])! : null;
  const body = text.slice(first[0].length, tail ? text.length - tail[0].length : text.length);
  const steps = stepsIn(body, date);
  const by = first[1]!;
  const undated = done === undefined ? had : done && status === null && passingVote(steps.map(s => s.text)) < 0;
  // 前の書き方の出来事（「10月13日に提出」）
  const short = steps.map(s => `${shortJaDate(s.date)}に${s.text}`);
  const written = [billSummary(by, steps, status), billText(by, short, status, false), firstPoliteBillSummary(by, short, status), oldBillSummary(by, short, status)];
  return written.includes(text) ? billSummary(by, steps, status, undated) : summary;
}

function billType(title: string): 'law' | 'tax' {
  return TAX.test(title) ? 'tax' : 'law';
}

/**
 * 法案の項目と、記録する経過の出来事を組み立てる材料。経過のページの欄から読む（billParts）か、記録した経過の出来事から読み戻す
 * （recordedParts）。どちらから読んでも、項目と出来事は同じ決まりで組み立てる（billOf）
 */
interface BillParts {
  /** 説明の文に入れる出来事（提出か、いちばん古い委員会への付託・各院の議決・公布） */
  steps: Step[];
  /** 記録する出来事（説明の文に入れる出来事に、各院の委員会への付託を加えたもの。古い順） */
  timeline: Step[];
  /** 提出の日（先に審議した院が受理した日） */
  submitted: string | null;
  /** いちばん新しい委員会への付託の日 */
  referred: string | null;
  /** 先に審議した院の議決の日 */
  firstVote: string | null;
  /** 各院の議決の日 */
  votes: (string | null)[];
  /** 公布の日 */
  promulgated: string | null;
}

/** 記録する出来事を、同じ日のなかで並べる順（提出・付託・院の議決・公布） */
const STEP_ORDER = { submit: 0, refer: 1, house: 2, promulgate: 3 } as const;

/**
 * 経過のページの欄から、項目と出来事を組み立てる材料を読む（kind は、一覧の行の種類：閣法／衆法／参法）。
 * - 議決は、先に審議した院のものから並べる（参法と、参議院に先に出した閣法は、参議院から：upperHouseFirst）
 * - 「提出」の出来事は、先に審議した院の受理の日があるときだけ（もう一方の院の受理の日は、送られてきた日なので使わない）。
 *   無ければ、いちばん古い委員会への付託から始める（前の国会から持ち越した法案）
 * - 記録する出来事には、説明の文に入れない、各院の委員会への付託も加える
 */
function billParts(kind: string, keika: Record<string, string>): BillParts {
  const shuRecv = cell(keika, '衆議院議案受理年月日');
  const shuRef = cell(keika, '衆議院付託年月日／衆議院付託委員会');
  const shuEnd = cell(keika, '衆議院審議終了年月日／衆議院審議結果');
  const sanRecv = cell(keika, '参議院議案受理年月日');
  const sanRef = cell(keika, '参議院付託年月日／参議院付託委員会');
  const sanEnd = cell(keika, '参議院審議終了年月日／参議院審議結果');
  const pub = cell(keika, '公布年月日／法律番号');
  // 先に審議した院（閣法でも、参議院のことがある：upperHouseFirst）
  const upper = upperHouseFirst(kind, { shuRecv, shuEnd, sanRecv, sanEnd });
  const [firstRecv, first, second] = upper ? [sanRecv, sanEnd, shuEnd] : [shuRecv, shuEnd, sanEnd];
  const [firstHouse, secondHouse] = upper ? ['参議院', '衆議院'] : ['衆議院', '参議院'];
  // 提出の日は、先に審議した院が受理した日だけ。もう一方の院の受理の日は、議決のあとに送られてきた日なので、提出の日にしない。
  // 前の国会から持ち越した法案は、先に審議した院の受理の日が空（もう一方の院から送られてきた日が入っていることもある：sent）。
  // そのときは「提出」の出来事を作らない
  const submitted = firstRecv.date && !sent(firstRecv, second) ? firstRecv.date : null;
  // 委員会への付託（古い順）。持ち越した法案は、受理の日が空で、付託の日だけが入っている
  const referrals = [shuRef, sanRef].filter(c => c.date).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));

  const steps: Step[] = [];
  // 提出の日が無い法案は、いちばん古い付託から始める（いちばん新しい付託は、先に審議した院の議決より後のことがあり、説明の出来事が日付の順にならない）
  const opening = referrals[0];
  if (submitted) steps.push({ date: submitted, kind: 'submit', text: '提出' });
  else if (opening?.date) steps.push({ date: opening.date, kind: 'refer', text: `${opening.note ? `${opening.note}委員会に` : '委員会に'}付託` });
  if (first.date) steps.push({ date: first.date, kind: 'house', text: `${firstHouse}で${first.note || '議決'}` });
  if (second.date) steps.push({ date: second.date, kind: 'house', text: `${secondHouse}で${second.note || '議決'}` });
  if (pub.date) steps.push({ date: pub.date, kind: 'promulgate', text: `公布${pub.note ? `（法律第${pub.note}号）` : ''}` });
  // 出来事には、要約の文に入れていない委員会への付託も加える（各院の審議がどこまで進んだかが分かるように）
  const timeline = [...steps];
  for (const [house, ref] of [['衆議院', shuRef], ['参議院', sanRef]] as const) {
    if (!ref.date || steps.some(s => s.kind === 'refer' && s.date === ref.date)) continue;
    timeline.push({ date: ref.date, kind: 'refer', text: `${house}の${ref.note ? `${ref.note}委員会` : '委員会'}に付託` });
  }
  timeline.sort((a, b) => a.date.localeCompare(b.date) || STEP_ORDER[a.kind] - STEP_ORDER[b.kind]);
  return {
    steps,
    timeline,
    submitted,
    // いちばん新しい付託（項目の日付に使う）
    referred: referrals[referrals.length - 1]?.date ?? null,
    firstVote: first.date,
    votes: [shuEnd.date, sanEnd.date],
    promulgated: pub.date
  };
}

/**
 * 記録した経過の出来事（state/gian.json の events。古い順）から、項目と出来事を組み立てる材料を読み戻す（経過のページは読まない）。
 * - 出来事の種類は、文から読む（stepKind。要約の文から読み戻すとき：billEventsFromSummary と同じ）
 * - 院の議決の文の成立の印（PASSED）は除いて読む（組み立てるときに、いまの決まりで付け直す：markPassed）
 * - 説明の文に入れる出来事は、各院の委員会への付託（billParts が、記録する出来事にだけ加えるもの：REFER）を除いた出来事（記録の順のまま）
 * - 先に審議した院の議決は、いちばん古い議決とする（どちらの院が先に審議したかは、記録からは読まない）
 */
function recordedParts(events: readonly BillEvent[]): BillParts {
  const timeline = events.map((e): Step => {
    const text = withoutPassed(e.text);
    return { date: e.date, kind: stepKind(text), text };
  });
  const dates = (kind: Step['kind']) => timeline.filter(s => s.kind === kind).map(s => s.date);
  const votes = dates('house');
  return {
    steps: timeline.filter(s => !REFER.test(s.text)),
    timeline,
    submitted: dates('submit')[0] ?? null,
    referred: latest(dates('refer')),
    firstVote: [...votes].sort()[0] ?? null,
    votes,
    promulgated: dates('promulgate')[0] ?? null
  };
}

/**
 * 一覧の1行と経過のページから、いまの段階と、直近の出来事の日付、経過の出来事を決める。
 * ページの欄の読み方は billParts、段階・項目の日付・説明の決まりは billOf（記録した経過の出来事から作るときも同じ決まり：billProgressFromEvents）
 */
export function billProgress(row: BillRow, keika: Record<string, string>, now: Date): { item: UpdateItem; events: BillEvent[] } {
  return billOf(row, billParts(row.kind, keika), now);
}

/**
 * 一覧の1行と、記録した経過の出来事（state/gian.json の events）から、billProgress と同じ決まり（billOf）で、項目と、記録する出来事を作る
 * （経過のページは読まない。材料の読み方は recordedParts）。出来事の文は記録のまま（成立の印だけ、いまの決まりで付け直す：markPassed）。
 * 経過のページに日付が1つも無いまま DATELESS_RETRY_DAYS 日たった法案の項目を、一覧のいまの審議状況で出し直すのに使う（shugiinSource）
 */
export function billProgressFromEvents(row: BillRow, events: readonly BillEvent[], now: Date): { item: UpdateItem; events: BillEvent[] } {
  return billOf(row, recordedParts(events), now);
}

/**
 * 一覧の1行と、項目と出来事を組み立てる材料（BillParts）から、いまの段階と、直近の出来事の日付、記録する経過の出来事を決める。
 * - 段階は、公布の日があれば「公布」、一覧の審議状況が「成立」なら「成立」、ほかは「国会審議」（呼び名は、一覧の審議状況）
 * - 項目の日付は、公布した法律は公布の日、成立した法案はいちばん新しい議決の日（議決の日がまだ無ければ、提出・付託の
 *   いちばん新しい日）、審議中の法案は、提出・付託と、先に審議した院の議決のいちばん新しい日、ほかは、提出・付託・議決のいちばん新しい日。
 *   使える日付が1つも無いときだけ、きょう
 * - 説明の文は、材料の説明の文に入れる出来事と、一覧の審議状況から（billSummary。成立・公布した法案には、いまの状態の文を付けない）。
 *   成立した法案は、題を法律の名前にする（lawName）
 */
function billOf(row: BillRow, parts: BillParts, now: Date): { item: UpdateItem; events: BillEvent[] } {
  const today = jstDate(now);
  const kind = KIND[row.kind as keyof typeof KIND] ?? { code: 'etc', by: '法案', boost: 0 };
  const { steps, timeline, submitted, referred, firstVote, votes, promulgated } = parts;
  const type = billType(row.title);
  // 段階の並びは、提出した者の種類で決まる（議員が提出した法案は、提出から始まる並び：billSteps）
  const list = billSteps(kind.code, type);
  const at = (step: BillStep, label: string): Stage => ({ steps: list, index: billAt(list, step), label });

  let stage: Stage;
  let date: string | null;
  if (promulgated) {
    stage = at('公布', '公布');
    date = promulgated;
  } else if (row.status === '成立') {
    stage = at('成立', '成立');
    // いちばん新しい議決の日。議決の日がまだ無い（経過のページにまだ載っていない）ときは、提出・付託のいちばん新しい日（経過を読み直すたびに、
    // 日付が「きょう」へ動かないように）
    date = latest(votes) ?? latest([submitted, referred]);
  } else if (/審議中/.test(row.status)) {
    stage = at('国会審議', row.status);
    date = latest([submitted, referred, firstVote]);
  } else {
    stage = at('国会審議', row.status || '国会審議');
    date = latest([submitted, referred, ...votes]);
  }
  const eventDate = date ?? today;
  const done = !!promulgated || row.status === '成立';
  // 成立した法案でも、成立させた議決の日が経過の出来事に無ければ（経過のページから読めないか、記録に無ければ）、説明でそう言う
  // （どの出来事にも成立の印を付けない：placeSteps）
  const undated = done && passingVote(timeline.map(s => s.text)) < 0;
  const summary = billSummary(kind.by, steps, done ? null : row.status, undated);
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

/**
 * 経過の出来事を記録する前に集めた法案のために、収集システム自身が書いた要約の文（billSummary。「…衆議院で閉会中審査となりました。」
 * 「いまの状況は「撤回」です。」の形も、です・ますにそろえた最初の書き方も、その前の
 * 「内閣提出の法案。10月13日に提出、11月6日に衆議院で可決、…、11月20日に公布（法律第87号）。」も）から、出来事を読み戻す。
 * 前の書き方の文には年がないので、項目の日付（いちばん新しい出来事の日）から、さかのぼって年を決める（stepsIn）。
 * AIや人が書き直した要約は読まない（形がちがうため）。
 */
export function billEventsFromSummary(item: UpdateItem): BillEvent[] {
  if (item.sourceId !== 'shugiin' || item.enriched !== 'rules' || !item.stage) return [];
  const { text } = withoutUndated(item.summary);
  const body = text.replace(/^[^。]*。/, '').replace(STATUS_TAIL, '');
  const steps = stepsIn(body, item.date).map((s): Step => ({ ...s, kind: stepKind(s.text) }));
  if (!steps.length) return [];
  // 出来事は、項目の段階の並びの上に置く（前の並びのまま保存した議員の法案の項目でも、項目と同じ並び。案件は、そのあと billEventsOn で置き直す）
  const done = item.stage.index >= billAt(item.stage.steps, '成立');
  return placeSteps(steps, item.stage.steps, done);
}

/**
 * 成立した法案の経過を、読み直しつづける日数。一覧の審議状況が「成立」になったのを初めて見た日（記録の passedSeen）から数える。
 * その日を持たない記録（passedSeen を持つ前に「成立」と記録した法案）は、記録したいちばん新しい出来事の日から数える。
 * 国会法は「法律は、奏上の日から三十日以内にこれを公布しなければならない。」と定める（e-Gov 法令API の国会法の本文で確かめた）。
 * 奏上は最後の議決のあとなので、成立の日から30日では足りないことがある。奏上までと、経過のページが書き足されるまでの日を見込んで、15日を足す
 */
export const FOLLOW_UP_DAYS = 45;

/**
 * 公布だけを待つ法案の経過を、読み直す間隔（時間）。前に読んだ時刻（state/http.json の fetchedAt）から、これだけたっていれば読む（dueBills）。
 * 収集は1日2回（日本時間の6時と18時ごろ）なので、1本の法案の経過は1日に1回だけ読む
 */
export const PROMULGATION_RECHECK_HOURS = 20;

/**
 * 経過のページに日付が1つも無いので、記録した経過を残して読み直している法案の印（ctx.state.seen の名前。値は、初めて見た日時）。
 * 議案と、そのときの一覧の審議状況ごと（審議状況が変われば、読み直す日数を新しく数える。前に日付の無いページを長く見た法案でも、
 * あとで審議状況が変わったときの、一時の保守のページで、すぐにあきらめないように）。日付のあるページを読んだら、その議案の印をすべて消す
 */
const datelessMark = (key: string, status: string) => `gian-dateless:${key}:${status}`;
const clearDateless = (seen: Record<string, string>, key: string) => {
  for (const name of Object.keys(seen)) if (name.startsWith(`gian-dateless:${key}:`)) delete seen[name];
};

/** 経過を記録した法案のページに日付が1つも無いとき、記録した経過を残して読み直しつづける日数（日付の無いページを初めて見た日時から） */
export const DATELESS_RETRY_DAYS = 7;

/**
 * 議案の記録（state/gian.json の1件）。審議状況・経過のページのURL・経過の出来事と、一覧が「成立」になったのを初めて見た日（passedSeen：
 * すでに「成立」と記録していた法案には付けない。ほかの審議状況になったら外す）。記録のほかの欄（陰の法案の項目 item）は、前のまま。
 * seenDay は、一覧がいまの審議状況になったのを初めて見た日（ふつうは、きょう。経過のページに日付が無いので記録せずに読み直していたときは、
 * その審議状況で日付の無いページを初めて見た日）
 */
function recordOf(known: BillState | undefined, row: BillRow, events: BillEvent[], seenDay: string): BillState {
  const { passedSeen: seenBefore, ...rest } = known ?? {};
  const passedSeen = row.status !== '成立' ? undefined : seenBefore ?? (known?.status === '成立' ? undefined : seenDay);
  return { ...rest, status: row.status, url: row.keikaUrl, events, ...(passedSeen ? { passedSeen } : {}) };
}

/**
 * 一覧から外れたので、経過を読み直すのをやめた法案の印（ctx.state.seen の名前。外れたときに記録していた経過のページのURLごと）。
 * 一覧に見当たらないまま GONE_AFTER_DAYS 日たった法案に付け、一覧に戻ったら消す（shugiinSource）
 */
const goneMark = (url: string) => `gian-gone:${url}`;

/**
 * 読み直しつづけている法案が、読んだ一覧に見当たらなかった印（ctx.state.seen の名前。値は、初めて見当たらなかった日時。記録した経過の
 * ページのURLごと：goneMark と同じ）。一覧のページは、一時的に欠けて届くことがあるので、1回見当たらなかっただけでは、読み直すのをやめない。
 * 一覧にあれば消す（shugiinSource）
 */
const missingMark = (url: string) => `gian-missing:${url}`;

/**
 * 読み直しつづけている法案が一覧に見当たらなくなってから、一覧から外れたとして読み直すのをやめるまでの日数（missingMark の日時から）。
 * それまでは読み直す法案のままにするので、実行のたびに一覧を条件なしで受け取り、もう一度探す。collect は1日に2回（世界時の21時17分と
 * 9時17分）動くので、初めて見当たらなかった回のあと、続けて2回か3回読んだ一覧のどれにも無かった法案を、外れたとする
 */
export const GONE_AFTER_DAYS = 1;

/**
 * 成立したあとも経過を読み直しつづける法案（議案の記録の名前：billKey）。一覧の審議状況が「成立」で、記録した経過の出来事に、公布が無いか、
 * 成立させた議決（passingVote）が無い法案。経過のページは、一覧より遅れて書かれる（一覧が「成立」になった日に読んだページには、参議院の議決が
 * まだ無いことがあり、公布の日と法律の番号は、さらにあとから載る）。審議状況が変わったときだけ経過を読む決まりのままだと、成立の日も公布も
 * 記録できないので、こうした法案は、一覧が変わっていなくても、公布と成立させた議決の両方を記録するまで、経過を読み直す。どの回に読むかは
 * dueBills（成立させた議決が記録に無いあいだは実行のたび、公布だけを待つあいだは1日に1回）。
 * 公布を記録しても、成立させた議決が記録に無ければ、下の日数が終わるまで読み直す（参議院が回付した法案は、読む行のページに衆議院の同意が無いので、そうなる）。
 * 読み直すのは FOLLOW_UP_DAYS 日のあいだ（一覧が「成立」になったのを初めて見た日 passedSeen から。無ければ、記録したいちばん新しい出来事の日から）。
 * 出来事を1つも記録していない法案と、一覧から外れた法案（記録した経過のページのURLに、seen の goneMark の印がある）は、読み直さない。
 * 一覧に見当たらなかっただけの法案（missingMark の印がある）は、読み直す法案のままにする（一覧のページは、一時的に欠けて届くことがあるので、
 * 次の回にもう一度探す。GONE_AFTER_DAYS 日たっても見当たらなければ goneMark の印を付け、goneMark の印も、一覧に戻ったら消す：shugiinSource）。
 * 読み直すページは、一覧のいまの行のもの（同じ議案の行の、経過のページのURLが変わっていても、議案の名前で見つける）
 */
export function followUpBills(gian: Record<string, BillState>, today: string, seen: Record<string, string> = {}): Set<string> {
  const from = addDays(today, -FOLLOW_UP_DAYS);
  const followed = (g: BillState): boolean => {
    if (!g.url || g.status !== '成立' || !g.events?.length || seen[goneMark(g.url)]) return false;
    const texts = g.events.map(e => e.text);
    if (texts.some(t => /^公布/.test(t)) && passingVote(texts) >= 0) return false;
    return (g.passedSeen ?? latest(g.events.map(e => e.date)) ?? '') >= from;
  };
  return new Set(Object.entries(gian).filter(([, g]) => followed(g)).map(([key]) => key));
}

/**
 * 読み直しつづける法案（follow：followUpBills）のうち、この回に経過を読むもの。
 * - 成立させた議決を記録していない法案は、実行のたびに読む（成立の日を、なるべく早く記録する）
 * - 前に読んだページに日付が1つも無かった法案（seen に datelessMark の印がある。保守のお知らせのページなど）と、前の回の一覧に見当たらなかった
 *   法案（missingMark の印がある）も、次の回にすぐ、もう一度読む・探す
 * - ほかは公布だけを待つ法案：前に読んでから PROMULGATION_RECHECK_HOURS 時間たっていれば読む（1日に1回。前に読んだ時刻の記録が無ければ読む）
 */
export function dueBills(follow: ReadonlySet<string>, state: Pick<CollectorState, 'gian' | 'http' | 'seen'>, now: Date): Set<string> {
  const marks = Object.keys(state.seen);
  const due = (key: string): boolean => {
    const g = state.gian[key];
    if (!g?.url) return false;
    if (passingVote((g.events ?? []).map(e => e.text)) < 0) return true;
    if (state.seen[missingMark(g.url)] || marks.some(n => n.startsWith(`gian-dateless:${key}:`))) return true;
    const at = Date.parse(state.http[g.url]?.fetchedAt ?? '');
    return !Number.isFinite(at) || now.getTime() - at >= PROMULGATION_RECHECK_HOURS * 3_600_000;
  };
  return new Set([...follow].filter(due));
}

/**
 * 一覧の行を、議案ごとに1行にする（一覧の順のまま）。参議院が修正して衆議院に回付した法案や、衆議院が再可決した法案は、同じ種類・回次・番号の
 * 行が2つ載る。どちらも同じ議案の記録（billKey）になるので、審議状況が「成立」の行を残し、それが無ければ最初の行を残す
 * （残さなかった行の経過のページは読まない）
 */
export function oneRowPerBill(rows: readonly BillRow[]): BillRow[] {
  const kept = new Map<string, BillRow>();
  for (const row of rows) {
    const key = billKey(row);
    const before = kept.get(key);
    if (!before || (before.status !== '成立' && row.status === '成立')) kept.set(key, row);
  }
  return [...kept.values()];
}

/**
 * 衆議院の議案情報。議案の一覧を読み、審議状況が前回と変わった法案の経過のページだけを取りに行く。変わっていなくても読むのは、
 * 人が書いた動きが指す法案で、まだ経過を記録していないもの（1回だけ）と、成立したあと、成立させた議決と公布を記録するまでの法案（45日まで。followUpBills）。
 * 読み直しつづけている法案が一覧に見当たらなくても、すぐにはやめず（一覧のページが、一時的に欠けて届いただけのことがある）、
 * 見当たらないまま GONE_AFTER_DAYS 日たったら、一覧から外れたとして読み直すのをやめる。外れたとした法案も、一覧に戻ったら、また読み直す。
 * 議案の記録（ctx.state.gian）には、審議状況・経過のページのURL・経過の出来事と、一覧が「成立」になったのを初めて見た日（passedSeen）を残す。
 * 経過を記録した法案のページに、日付が1つも無かったとき（保守のお知らせのページ、作りの変わったページなど）は、記録をそのまま残し
 * （審議状況も前のまま）、項目も出さずに、次の回にもう一度読む。記録した経過を、空で上書きしない。日付の無いページを DATELESS_RETRY_DAYS 日
 * 見つづけたら、記録した経過を残したまま審議状況を記録し、項目は、記録した経過と一覧のいまの行から出し直す（billProgressFromEvents）
 */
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
      // 成立したあと、成立させた議決と公布を記録するまで（45日まで）経過を読み直しつづける法案（followUpBills）と、そのうちこの回に読むもの
      // （dueBills：公布だけを待つ法案は1日に1回）。読むものがあれば、一覧が変わっていなくても読み直す
      const today = jstDate(ctx.now);
      let follow = followUpBills(ctx.state.gian, today, ctx.state.seen);
      let due = dueBills(follow, ctx.state, ctx.now);
      const list = await ctx.http.get(LIST, { accept: 'text/html', ...(pending.length || due.size ? { conditional: false } : {}) });
      if (!pending.length && !due.size && (list.notModified || !list.changed)) return { items: [], fetched: 0, unchanged: true };
      const off = { keika: [] as string[], honbun: [] as string[] };
      const all = parseBillList(list.text, LIST, off);
      // 衆議院のサイトの外を指すリンクがあったら、黙って落とさずに記録へ書く
      for (const note of billListNotes(off)) ctx.log(note);
      // 読み残しがあるうちは、一覧が変わっていなくても次の実行でもう一度見る
      const revisit = () => { delete ctx.state.http[LIST]; };
      if (!all.length) {
        revisit();
        throw new Error('議案の一覧から、法案を1件も読み取れませんでした（ページの作りが変わった可能性があります）');
      }
      // 同じ議案の行が2つ載っていても、読むのは1行だけ（oneRowPerBill）
      const rows = oneRowPerBill(all);
      // 一覧に載っていない法案は、探しつづけない（毎回、一覧を丸ごと受け取ることになるため）
      const listed = new Set(rows.map(r => r.keikaUrl));
      for (const u of pending) if (!listed.has(u)) ctx.state.seen[`gian-want:${u}`] = ctx.now.toISOString();
      // 読み直しつづけている法案が一覧に見当たらないまま GONE_AFTER_DAYS 日たったら、一覧から外れたとして、そう記録に書き、読み直すのをやめる（同じ理由。次の国会の一覧に替わったあとなど。1回見当たらなかっただけでは、やめない：下の missingMark・goneMark）。
      // 外れたかは、議案の名前（billKey）で見る。同じ議案の行が、別の経過のページのURLで載っているだけなら、外れていない（その行のページを読み、URLも記録し直す）
      const keys = new Set(rows.map(billKey));
      // 日付の無いページを読み直している（いた）議案（datelessMark の印がある議案）
      const datelessKeys = new Set(Object.keys(ctx.state.seen).filter(n => n.startsWith('gian-dateless:')).map(n => n.slice('gian-dateless:'.length, n.lastIndexOf(':'))));
      // 一覧にある法案は、見当たらなかった印（missingMark）を消す。一覧から外れたとした印（goneMark）のある法案が、一覧に戻っていたら、
      // その印も消して、読み直す法案を数え直す（読み直す日数のうちなら、この回から、また読み直す。前の決まりで、一覧に1回見当たらなかった
      // だけで付けた印も、これで消える）
      const back: string[] = [];
      for (const [key, g] of Object.entries(ctx.state.gian)) {
        if (!g.url || !keys.has(key)) continue;
        delete ctx.state.seen[missingMark(g.url)];
        if (!ctx.state.seen[goneMark(g.url)]) continue;
        delete ctx.state.seen[goneMark(g.url)];
        back.push(key);
      }
      if (back.length) {
        follow = followUpBills(ctx.state.gian, today, ctx.state.seen);
        due = dueBills(follow, ctx.state, ctx.now);
        const again = back.filter(key => follow.has(key));
        if (again.length) ctx.log(`議案: 一覧に無いので経過を読み直すのをやめていた法案のうち${again.length}件（${again.join('、')}）が、一覧に戻っていました。この法案の経過を、また読み直します`);
      }
      // 一覧に無い法案も、1回見当たらなかっただけでは、外れたとしない（一覧のページが、一時的に欠けて届いただけのことがある）。初めて見当たら
      // なかったときは印（missingMark）を付けて、読み直す法案のままにし（次の回も、一覧を条件なしで受け取り、もう一度探す）、印を付けてから
      // GONE_AFTER_DAYS 日たっても見当たらなければ、外れたとする
      const graceFrom = new Date(ctx.now.getTime() - GONE_AFTER_DAYS * 86_400_000).toISOString();
      const missing: string[] = [];
      const gone: string[] = [];
      for (const key of follow) {
        if (keys.has(key)) continue;
        const url = ctx.state.gian[key]!.url!;
        const since = ctx.state.seen[missingMark(url)];
        if (!since) {
          ctx.state.seen[missingMark(url)] = ctx.now.toISOString();
          missing.push(key);
        } else if (since <= graceFrom) {
          delete ctx.state.seen[missingMark(url)];
          ctx.state.seen[goneMark(url)] = ctx.now.toISOString();
          gone.push(key);
        }
      }
      if (missing.length) {
        ctx.log(`議案: 成立したあとの経過を読み直している法案のうち${missing.length}件（${missing.join('、')}）が、一覧にありませんでした。一覧のページが欠けて届いただけかもしれないので、次の回にもう一度探します（${GONE_AFTER_DAYS}日たっても無ければ、この法案の経過は、もう読み直しません）`);
      }
      if (gone.length) {
        ctx.log(`議案: 成立したあとの経過を読み直していた法案のうち${gone.length}件（${gone.join('、')}）が、一覧にありません。この法案の経過は、もう読み直しません`);
      }
      const out: UpdateItem[] = [];
      let pages = 0;
      let leftover = false;
      for (const row of rows) {
        const key = billKey(row);
        const known = ctx.state.gian[key];
        if (known?.status === row.status && !(want.has(row.keikaUrl) && !known.events) && !due.has(key)) {
          // 一覧が記録と同じ審議状況に戻った：日付の無いページを読み直していた審議状況の印は、もういらない（あとで、またその審議状況に
          // なったとき、前に見た日から数えて、すぐにあきらめないように）
          if (datelessKeys.has(key)) clearDateless(ctx.state.seen, key);
          continue;
        }
        if (pages >= maxPages) { ctx.log(`議案: 1回の上限（${maxPages}ページ）に達したので、残りは次回に回します`); leftover = true; break; }
        try {
          const page = await ctx.http.get(row.keikaUrl, { accept: 'text/html', conditional: false });
          pages++;
          const keika = parseKeika(page.text);
          // 日付がひとつも入っていないページからは、いつの動きか分からないので、項目を作らない（経過を記録した法案は、DATELESS_RETRY_DAYS 日たったら、記録した経過から作る：下）
          const dated = Object.values(keika).some(v => parseJaDate(v));
          // 経過を記録した法案のページに、日付が1つも無い（保守のお知らせのページ、作りの変わったページなど）：記録した経過を空で上書きせず、
          // 記録はそのまま残す（審議状況も前のまま。変わっていれば、次の回にまた読む。読み直しつづけている法案は、そのまま読み直す）。
          // 一覧も、変わっていなくても次の回にもう一度見る。経過を記録していない法案（前の国会から持ち越した法案の、日付の無いページ）は、
          // 毎回読みに行かないよう、いままでどおり、審議状況を記録する
          // 読み直すのは、日付の無いページを初めて見てから DATELESS_RETRY_DAYS 日まで。そのあとは、記録した経過を残したまま、審議状況を記録する
          // （ページの作りが変わったままなら、毎回、そのページと一覧を読みつづけることになるので。成立したあと読み直しつづけている法案（followUpBills）
          // だけは、そのあとも、45日が終わるまで毎回読む）。そのとき項目も、記録した経過と一覧のいまの行から
          // 出し直す（billProgressFromEvents。段階の呼び名は、経過のページから作るときと同じ決まり：公布を記録していれば「公布」、ほかは記録する審議状況）。審議状況だけを記録すると、一覧・案件・人が書いた動きの写しは
          // 前の段階のまま止まり、案件の止まった印も、collect（項目の段階から）と reclassify（記録の審議状況から）で食いちがう
          // 人が書いた動きが指す法案（陰にある法案と、人が書いた動きのどれかのリンクが経過のページを指す法案：ctx.wantBills）の経過のページが、
          // 別のURLに移った：人が書いた動きのリンクは前のURLのままなので、法案そのものを書いた動き（最初のリンク）なら、法案はもう陰にならず、
          // 一覧に並ぶ。2つ目以降のリンクで触れているだけの動きも、前のページを指したままになる。curated.json のリンクを書き直す合図に、
          // 記録へ書く（新しいURLを記録するとき。記録したあとは、もう書かない）。同じ議案の行が一覧に2つあって、残す行（oneRowPerBill）が
          // 入れかわっただけのときも書く（人が書いた動きは、リンクのURLそのもので法案を探すので）
          const noteMove = () => {
            if ((known?.item || (known?.url && want.has(known.url))) && known.url && known.url !== row.keikaUrl) {
              ctx.log(`議案 ${key} の経過のページが ${known.url} から ${row.keikaUrl} に移りました。この法案を指す人が書いた動き（updates/curated.json）のリンクを書き直してください`);
            }
          };
          if (!dated && known?.events?.length) {
            const mark = datelessMark(key, row.status);
            const since = (ctx.state.seen[mark] ??= ctx.now.toISOString());
            if (since > new Date(ctx.now.getTime() - DATELESS_RETRY_DAYS * 86_400_000).toISOString()) {
              leftover = true;
              ctx.log(`議案 ${key} の経過のページに、日付が1つもありませんでした。記録した経過はそのまま残し、次の回にもう一度読みます`);
              continue;
            }
            ctx.log(`議案 ${key} の経過のページに、${DATELESS_RETRY_DAYS}日のあいだ日付が1つもありませんでした。記録した経過は残して審議状況（${row.status}）を記録し、項目は記録した経過から出し直します`);
            // 記録する出来事は、項目と同じ置き方のもの（文は記録のまま。成立の印は、いまの審議状況で付け直す：markPassed）
            const again = billProgressFromEvents(row, known.events, ctx.now);
            out.push(again.item);
            noteMove();
            ctx.state.gian[key] = recordOf(known, row, again.events, jstDate(new Date(since)));
            continue;
          }
          // 日付の無いページを読み直していた審議状況なら、一覧がその審議状況になったのを初めて見たのは、そのページを初めて見た日
          const since = ctx.state.seen[datelessMark(key, row.status)];
          if (dated) clearDateless(ctx.state.seen, key);
          const progress = dated ? billProgress(row, keika, ctx.now) : null;
          if (progress) out.push(progress.item);
          noteMove();
          ctx.state.gian[key] = recordOf(known, row, progress?.events ?? [], since ? jstDate(new Date(since)) : today);
        } catch (e) {
          leftover = true;
          ctx.log(`議案 ${key} の経過を取得できませんでした: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (leftover) revisit();
      return { items: out, fetched: all.length };
    }
  };
}
