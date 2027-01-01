/** 「政策の動き」の並べ方・絞り込み・ホームに出す分の取り出し。どれも純粋な関数。 */
import { billWords, isBillOf } from '../../../shared/billNo.ts';
import { plainStage } from '../../../shared/dietWords.ts';
import { holdsWord } from '../../../shared/spellings.ts';
import type { Briefing, Change, Matter, MatterEvent, Program, ThemeId, UpdateItem, UpdateType } from '../types.ts';
import { dayText, daysBetween, deadlineLabel, eventDateLabel, parseYmd } from './dates.ts';
import { CUT_PAST_NOTE, cutNextText, cutoffOf, cutPastText, deadlineTime, isTimeUp, statusWord, type Dated } from './find.ts';

/** 新しい日付が先。同じ日のなかでは、重要度の高い順（同じなら元の順） */
export function sortUpdates(items: readonly UpdateItem[]): UpdateItem[] {
  return items
    .map((u, i) => ({ u, i }))
    .sort((a, b) => (a.u.date < b.u.date ? 1 : a.u.date > b.u.date ? -1 : b.u.importance - a.u.importance || a.i - b.i))
    .map(x => x.u);
}

/** 既定の一覧に出す分（人事・入札・会見などを外したもの） */
export const withoutNoise = (items: readonly UpdateItem[]): UpdateItem[] => items.filter(u => !u.noise);

/** 全角・半角、大文字・小文字のちがいをそろえる */
export const normalizeText = (s: string): string => s.normalize('NFKC').toLowerCase();

const qaTexts = (qa: UpdateItem['qa'] | Change['qa']): string[] => [qa?.what, qa?.who, qa?.when].filter((x): x is string => !!x);
/** 変わること（changes）1つに書いてあること：説明（だれに・いくらから、いくらに・いつから・つづきの項目） */
export const changeDetails = (c: Change): string[] =>
  [c.who, c.from, c.to, c.note, ...qaTexts(c.qa), c.group, ...(c.more ?? []).map(f => `${f.k}：${f.v ?? (f.list ?? []).map(x => `${x.name} ${x.v}`).join('、')}`)].filter((x): x is string => !!x);
/**
 * 動きの「何が変わる・だれに関係・いつから」（人が書いたもの）。変わることが1つの動きの説明は、ここに書いてある（2つ以上なら、1つずつの qa にあるので、入れない）。
 * AIが書いた文も、入れない（どこに当たったかを、AIの札なしで出してしまうため）
 */
export const ownDetails = (u: UpdateItem): string[] => (aiWritten(u) || (u.changes?.length ?? 0) > 1 ? [] : qaTexts(u.qa));
/** 名前・ほかの呼び方と、説明。ことばでさがすときに見る字（動きの一覧の絞り込み・AIに聞く） */
export const changeTexts = (c: Change): string[] => [c.name, ...(c.aka ?? []), ...changeDetails(c)];

const termsOf = (query: string): string[] => normalizeText(query).split(/\s+/).filter(Boolean);
const rowText = (u: UpdateItem): string => normalizeText(`${u.title}\n${u.summary}\n${u.ministry}`);

/** 行に出ていない、開いた中の字：「何が変わる・だれに関係・いつから」と、変わること（法律や案の中身） */
const insideText = (u: UpdateItem): string => normalizeText([...ownDetails(u), ...(u.changes ?? []).flatMap(changeTexts)].join('\n'));
/** 開いた中に出す、正式な名前（法律案の名前など。題と同じなら無い） */
export const formalName = (u: Pick<UpdateItem, 'title' | 'originalTitle'>): string => (u.originalTitle && u.originalTitle !== u.title ? u.originalTitle : '');

/** キーワード（空白で区切ると、すべてを含むもの）。題・要約・発表元と、開いた中の正式な名前・説明を見る */
export function matchesQuery(u: UpdateItem, query: string): boolean {
  const terms = termsOf(query);
  if (!terms.length) return true;
  const own = rowText(u);
  const left = terms.filter(t => !holdsWord(own, t));
  if (!left.length) return true;
  const more = `${normalizeText(formalName(u))}\n${insideText(u)}`;
  return left.every(t => holdsWord(more, t));
}

/** キーワードのうち、行に出ている字（題・要約・発表元）に無いものが書いてある、変わること。行に、どこに当たったかを出すため。無ければ空 */
export function changesHit(u: UpdateItem, query: string): Change[] {
  if (!u.changes?.length) return [];
  const left = leftOver(u, query);
  return left.length ? u.changes.filter(c => left.some(t => holdsWord(normalizeText([...changeTexts(c), ...ownDetails(u)].join('\n')), t))) : [];
}

/** キーワードのうち、行に出ている字にも、変わることにも無いものが、正式な名前にあれば、その名前（「公職選挙法」でしぼったときの、ふだんのことばで題を書いた法律案）。無ければ空 */
export function formalHit(u: UpdateItem, query: string): string {
  const name = formalName(u);
  if (!name) return '';
  const own = normalizeText(name);
  const inside = insideText(u);
  return leftOver(u, query).some(t => holdsWord(own, t) && !holdsWord(inside, t)) ? name : '';
}

/** 変わることの無い動きで、キーワードが、開いた中の説明（「何が変わる・だれに関係・いつから」）にだけあるか */
export const insideHit = (u: UpdateItem, query: string): boolean => !u.changes?.length && leftOver(u, query).some(t => holdsWord(insideText(u), t));

/** キーワードのうち、行に出ている字に無いもの */
const leftOver = (u: UpdateItem, query: string): string[] => termsOf(query).filter(t => !holdsWord(rowText(u), t));

export interface UpdateFilter {
  type: UpdateType | 'all';
  theme: ThemeId | 'all';
  query: string;
  /** 人事・入札・会見なども出す */
  showAll: boolean;
  /** 動きのIDから、案件のIDを引く（data/model.ts の matterIdOf）。人が書いた動きも、議案の番号（「参議院9号」）でしぼれるように */
  matterIdOf?: (updateId: string) => string;
}

/** 「動きの一覧」の画面の状態から、しぼりの条件を */
export const listFilter = (
  st: { upType: UpdateFilter['type']; upTheme: UpdateFilter['theme']; upQuery: string; upAll: boolean },
  model: Required<Pick<UpdateFilter, 'matterIdOf'>>
): UpdateFilter => ({ type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll, matterIdOf: model.matterIdOf });

export function filterUpdates(items: readonly UpdateItem[], f: UpdateFilter): UpdateItem[] {
  // 議案の番号は、その番号の法案の動きにだけ当てる。ほかのことばは、いつもの決まりで
  const no = billWords(f.query);
  const asked = (u: UpdateItem): boolean => !!no?.numbers.some(n => isBillOf(n, u.id) || isBillOf(n, f.matterIdOf?.(u.id) ?? '')) && matchesQuery(u, no.rest);
  return items.filter(
    u =>
      (f.showAll || !u.noise) &&
      (f.type === 'all' || u.type === f.type) &&
      (f.theme === 'all' || u.theme === f.theme) &&
      (matchesQuery(u, f.query) || asked(u))
  );
}

/**
 * 種類ごとに、その種類をえらんだら一覧に何件出るか（ほかの条件はそのまま）。all は「すべて」。
 * 出てこない種類は 0（種類の切りかえは、0件でも並べる）
 */
export function typeCounts(items: readonly UpdateItem[], f: UpdateFilter): Map<UpdateType | 'all', number> {
  const hits = filterUpdates(items, { ...f, type: 'all' });
  const n = new Map<UpdateType | 'all', number>([['all', hits.length]]);
  for (const u of hits) n.set(u.type, (n.get(u.type) ?? 0) + 1);
  return n;
}

/**
 * 税の法律と法案（成立の段階を持つ、種類が「税」の動き）の件数。1件の動きの種類は1つなので、種類「法律」の一覧には入っていない：
 * その一覧に、どこにあるかを書くため（ほかの条件はそのまま）
 */
export const taxLaws = (items: readonly UpdateItem[], f: UpdateFilter): number => filterUpdates(items, { ...f, type: 'tax' }).filter(u => u.stage?.steps.includes('成立')).length;

/**
 * 人事・入札・会見などのうち、「定例の発表も出す」にしていないので一覧に出していない件数（ほかの条件には合うものだけ）。
 * 表示にしていれば 0
 */
export const routineLeft = (items: readonly UpdateItem[], f: UpdateFilter): number =>
  f.showAll ? 0 : filterUpdates(items.filter(u => u.noise), { ...f, showAll: true }).length;

export interface DayGroup {
  date: string;
  items: UpdateItem[];
}

/** 日付ごとにまとめる（渡された順を保つ） */
export function groupByDay(items: readonly UpdateItem[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const u of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === u.date) last.items.push(u);
    else groups.push({ date: u.date, items: [u] });
  }
  return groups;
}

/** 一覧のはじめから limit 件を、日ごとに。of は、その日の件数（まだ出していない分も入れた、絞り込んだ一覧の全部から） */
export function pageByDay(list: readonly UpdateItem[], limit: number): (DayGroup & { of: number })[] {
  const of = new Map<string, number>();
  for (const u of list) of.set(u.date, (of.get(u.date) ?? 0) + 1);
  return groupByDay(list.slice(0, limit)).map(g => ({ ...g, of: of.get(g.date) ?? g.items.length }));
}

/** 収集したときの段階の呼び名（データのまま）。画面と答えに出すときは updateStage・callState（受付の段階は、きょうの日付で言い方を決める） */
export function stageName(u: Pick<UpdateItem, 'stage'>): string | null {
  if (!u.stage) return null;
  return u.stage.label || u.stage.steps[u.stage.index] || null;
}

/* ---------- 受付・意見募集の、きょうの状態 ---------- */

/** 締切まで受け付ける段階の種類。call：補助金などの公募／comment：意見募集（パブリック・コメント） */
export type CallKind = 'call' | 'comment';

/** 締切まで受け付ける段階の名前（収集システムの段階の名前：collector/src/classify.ts の STAGES） */
const CALL_STEP: Readonly<Record<string, CallKind>> = { 公募中: 'call', 公募: 'call', 意見募集: 'comment' };

/** 段階の名前としての呼び名（いまの状態は言わない） */
const CALL_NAME: Readonly<Record<CallKind, string>> = { call: '公募', comment: '意見募集' };

/**
 * 段階の呼び名を、状態を言わない名前に（「公募中」→「公募」。ほかの呼び名はそのまま）。段階を並べて見せるところ
 * （政策の動きの行の「段階：」、ウォッチの案件の段階の線）で使う。いまの状態は callState の印と文で言う
 */
export function stepLabel(step: string): string {
  const kind = CALL_STEP[step];
  return kind ? CALL_NAME[kind] : step;
}

/** 案件の、着いた段階の呼び名（状態を言わない名前。公募・意見募集の、きょうの状態は matterCall）。いまの段階のことばは matterStage の word */
export const matterStepName = (m: Pick<Matter, 'steps' | 'cur'>): string => stepLabel(m.steps[m.cur] ?? '');

/* ---------- 審議が止まった案件 ---------- */

/**
 * 審議が止まった（もう動かない）法案の審議状況のことば（撤回・審議未了・否決・廃案と、院での審議を終えた「本院議了」「参議院議了」、
 * 「議決不要」。国会が閉じているあいだの「閉会中審査」は、止まったことを表すことばではないので入れない）。収集システム（collector/src/derive/matters.ts の STOPPED）と
 * AIのサーバー（server/src/tools.ts の STOPPED）も同じ並び（そろっていることは lib/updates.test.ts で確かめる）。
 * 収集システムは、これに合う法案の案件に、一覧の審議状況のことばを止まった印（Matter.stop。「本院議了」）として付ける。
 * 印の無い前の matters.json では、国会の議案の案件にかぎり、いちばん新しい出来事の文を、同じことばで読む（「衆議院で否決」「参議院で議決不要」。matterStop）
 */
export const STOPPED = /撤回|未了|否決|廃案|本院議了|参議院議了|議決不要/;

export interface MatterStop {
  /** 止まった状態のことば：止まった印のことば（「本院議了」「撤回」）。印の無い国会の議案の案件なら、出来事の文の中の、そのことば（「否決」） */
  label: string;
  /** 止まったことを記録した出来事（文に止まったことばのある、いちばん新しい出来事。「衆議院で否決」）の番号。無ければ null */
  idx: number | null;
}

/**
 * 審議が止まった案件なら、その状態のことばと、止まったことを記録した出来事。動いている案件は null。
 * 止まった印（Matter.stop）は、どの案件でも読む。印が無いとき、いちばん新しい出来事の文から読むのは、国会の議案の案件（origin が bill）だけ。
 * 人が定義した案件（curated）の出来事の文には、集めた発表の題（「参院予算委、野党の組み替え動議を否決」は、案件の審議が止まったことではない）も入り、
 * 収集システムも止まった印を付けないので、文に「否決」「未了」などがあっても、止まったとは読まない
 * （読むと、ウォッチの案件の「次の節目」の欄が「審議の状況」に変わり、次の節目の印と予定の行が消える）。
 * 成立の段階に着いた法案（steps と cur から）の文も、止まったとは読まない：参議院で否決されたあと、衆議院の再可決で成立した法案は、
 * その議決の日が議案経過のページに載るまで、いちばん新しい出来事が「参議院で否決」のまま
 */
export function matterStop(m: Pick<Matter, 'stop' | 'events' | 'origin'> & Partial<Pick<Matter, 'steps' | 'cur'>>): MatterStop | null {
  const byNewest = m.events.map((e, idx) => ({ e, idx })).sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : b.idx - a.idx));
  const label = m.stop?.trim();
  if (label) return { label, idx: byNewest.find(({ e }) => STOPPED.test(e.text))?.idx ?? null };
  if (m.origin !== 'bill') return null;
  const enacted = m.steps?.indexOf('成立') ?? -1;
  if (enacted >= 0 && (m.cur ?? -1) >= enacted) return null;
  // 印の無い前のファイルの議案：いちばん新しい出来事だけを見る（前の院で否決されても、あとで成立した法案を、止まったとは読まない）
  const top = byNewest[0];
  const hit = top ? STOPPED.exec(top.e.text) : null;
  return top && hit ? { label: hit[0], idx: top.idx } : null;
}

/** 動きが、止まった法案（成立しなかった案）のものか。案件の記録が無ければ、動きの段階のことばで読む */
export const isStopped = (u: Pick<UpdateItem, 'stage'>, m: Parameters<typeof matterStop>[0] | null): boolean => (m ? !!matterStop(m) : STOPPED.test(u.stage?.label ?? ''));

/**
 * 成立しなかった案が、どうなったか。国会の記録のことば（「未了」「本院議了」）を、ふだんのことばに。止まっていなければ空
 * （政策の動きの「成立しなかった案」と、ホームの法案の図）
 */
export function endWord(m: Pick<Matter, 'stop' | 'events' | 'origin'>): string {
  const stop = matterStop(m);
  if (!stop) return '';
  const text = stop.idx != null ? (m.events[stop.idx]?.text ?? '') : '';
  const house = /^(衆議院|参議院)/.exec(text)?.[1];
  if (/否決/.test(text)) return `${house ?? '国会'}で否決`;
  if (/議決不要/.test(stop.label)) return `${house ?? '国会'}で、採決しないことに`;
  if (/未了|廃案/.test(stop.label)) return '話し合いが終わらず';
  if (/撤回/.test(stop.label)) return '撤回';
  return stop.label;
}

/* ---------- 案件のいまの段階（どの画面・答えも、この読み方とことば） ---------- */

/**
 * 案件の段階の読み方。cur は「着いた段階のうち、いちばん先のもの」（その段階のことが起きた。lib/matters.ts の上の決まり）。
 * cur より先の段階に置かれた出来事は、その段階へ向けた動き（まだ着いていない。進めているところ）。
 * 段階の線（ウォッチの案件）、行の段階の印（政策の動き・さがす・ホーム）、ウォッチに足す候補の札、かんたん応答の文は、どれもこれで言う
 */
export interface MatterStage {
  /** 段階の数 */
  n: number;
  /** 着いた段階（cur） */
  reached: number;
  /** 進めている段階：着いた段階より先で、出来事の置かれた段階のうち、いちばん先のもの。無ければ null */
  toward: number | null;
  /** いま立っているところ（進めている段階があればそこ、無ければ着いた段階） */
  at: number;
  /**
   * いまの段階のことば。立っている段階の、案件の動きの段階の呼び名（「政府案を編成中」「参議院で審議中」。いちばん新しい動きのもの）。
   * 無ければ段階の呼び名（「成立」）。進めている段階なのに、その呼び名が段階の名前だけなら「…に向けて進行中」（着いたように読ませない）。
   * 公募・意見募集は状態を言わない呼び名（「公募」。きょうの状態は matterCall）
   */
  word: string;
  /** いま立っている段階の、段階そのものの名前（状態を言わない呼び名。「国会審議」「政府案」） */
  step: string;
  /**
   * 段階の線で、いまの段階のことばを、段階の名前と分けて出すか。立っている段階に着いた日があり、ことばが段階の名前とちがうとき
   * （「国会審議」に着いた日は、衆議院に提出した日。「参議院で審議中」は、その日のことではないので、着いた日の上には段階の名前を置き、
   * ことばは着いた日の下に分けて出す）
   */
  apart: boolean;
  /**
   * 段階ごとの、その段階に進んだ日（その段階に置いた出来事のうち、段階に進んだことの記録（marksStep）の、いちばん古いものの日と、その出来事の番号。
   * docs/derive.md の「段階の読み方」）。着いていない段階と、そうした出来事の無い段階は null
   */
  reachedOn: ({ date: string; idx: number } | null)[];
  /**
   * いま立っている段階の、いちばん新しい動きの日と、その出来事の番号。着いた日の出来事と同じなら null
   * （段階の線では「最新」と書き添える。着いた日とは分ける）
   */
  latest: { date: string; idx: number } | null;
  /**
   * 審議が止まった案件か（matterStop）。止まった案件は、先の段階へ進めているところとしては描かず（toward は null）、
   * 止まった段階のことばは、止まったことを記録した出来事の文（「衆議院で否決」。審議状況の「本院議了」ではなく）。ふだんのことばで（shared/dietWords.ts）
   */
  stopped: boolean;
  /**
   * 記録に出来事があるのに、いま立っている段階に進んだことの記録（marksStep）が1つも無いか（一覧では「成立」なのに、成立させた議決の日が記録に無い法案：
   * docs/derive.md。成立の段階に、閣議で公布を決めたことだけがある法案も）。このとき、記録のどの日付も、この段階の日ではない。行の日付は「最後の記録」の日（lastRecorded。lib/search/corpora.ts）、
   * 行の段階の印には、日付が記録に無いことを添える（components/UpdateBits.tsx の StageMark）。進めている段階（toward）には、いつも出来事がある
   */
  undated: boolean;
  /**
   * 段階ごとに、日付のある記録（その段階に置いた出来事）があるか。いま立っている段階より前の段階を「済み」の形に描くのは、記録のある段階だけ。
   * 記録の無い段階は「記録なし」の形（components/UpdateBits.tsx の stepForm。段階の線・行の点のどれも）。
   * 段階を飛ばしたように見えても、記録が無いことと、その段階が無かったことは分けられないので、「済み」とも「無かった」とも描かない
   */
  recorded: boolean[];
}

/**
 * 閣議で、成立した法律の公布を決めたことの出来事の文（収集システムが、議案に付いた首相官邸の閣議案件のリンクから作り、成立の段階に置く：
 * collector/src/sources/shugiin.ts の CABINET_PROMULGATION と同じ文）。成立のあとに起きたことで、成立した日でも、公布の日でもない
 * （公布の日は、衆議院の議案経過の「公布年月日」で記録する）
 */
export const CABINET_PROMULGATION = '閣議で公布を決定';

/**
 * 出来事が、置いた段階に進んだことの記録か。閣議で公布を決めたこと（CABINET_PROMULGATION）は、成立の段階に置くが、成立した日の記録ではない。
 * 段階に進んだ日（matterStage の reachedOn）と、いまの段階の日付が記録にあるか（matterStage・updateStage の undated）は、これで決める
 * （成立させた議決の日が記録に無い法案で、閣議の日を成立した日として出さない）。その段階に記録があるか（recorded）と、いちばん新しい動き（latest）には数える
 */
export const marksStep = (e: { text: string }): boolean => e.text !== CABINET_PROMULGATION;

/** 記録の出来事のうち、いちばん新しいものの日（「最後の記録」）。出来事が無ければ null */
export function lastRecorded(events: readonly { date: string }[]): string | null {
  return events.reduce<string | null>((top, e) => (top === null || e.date > top ? e.date : top), null);
}

/**
 * 記録の出来事のうち、段階に進んだことの記録（marksStep）の、いちばん新しいものの日。そうした出来事が無ければ null。
 * 一覧の行で、段階の印の横に置く日付（lib/search/corpora.ts の mattersCorpus）。閣議で公布を決めたこと（CABINET_PROMULGATION）は、
 * 成立の段階に置くが成立した日ではないので、印の「成立」の横には出さない（その日は、ウォッチの段階の線で「最新」として出す）
 */
export const lastMarked = (events: readonly { date: string; text: string }[]): string | null => lastRecorded(events.filter(marksStep));

/**
 * 案件のいまの段階（MatterStage）。段階の無い案件（段階の情報の無い発表1件から作った案件。lib/matters.ts の matterFromUpdate）は null。
 * upById は、案件の動き（案件と同じIDの動きと、ひも付いた動き）の段階の呼び名を引く
 */
export function matterStage(m: Pick<Matter, 'id' | 'steps' | 'cur' | 'events' | 'updateIds' | 'stop' | 'origin'>, upById: ReadonlyMap<string, UpdateItem>): MatterStage | null {
  const n = m.steps.length;
  if (!n) return null;
  const reached = Math.min(n - 1, Math.max(0, Math.round(Number.isFinite(m.cur) ? m.cur : 0)));
  const stop = matterStop(m);
  // 止まった案件は、先の段階へ進めているところとしては描かない
  const ahead = stop ? [] : m.events.map((e, idx) => ({ e, idx })).filter(({ e }) => Number.isInteger(e.at) && e.at > reached && e.at < n);
  const toward = ahead.length ? Math.max(...ahead.map(({ e }) => e.at)) : null;
  const at = toward ?? reached;
  // 立っている段階の、案件の動きの段階の呼び名（同じ名前の段階にある動きのうち、いちばん新しいもの）。段階は名前で引く
  // （議員が提出した法案のように、案件の段階の並びを置き直したあとも、前の並びのままの動きの呼び名を引けるように）。
  // 動きの呼び名は、同じ件の知らせとそろえたもの（twinSeen。政策の動きの行と同じことば）
  const own = [m.id, ...m.updateIds]
    .map(id => upById.get(id))
    .map(u => (u ? twinSeen(u, upById).item : u))
    .filter((u): u is UpdateItem => !!u?.stage && u.stage.steps[u.stage.index] === m.steps[at])
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
  const step = stepLabel(m.steps[at] ?? '');
  // 止まった段階のことばは、止まったことを記録した出来事の文（「衆議院で否決」）。無ければ、止まった状態のことば（「未了」）。
  // どちらも、国会だけのことばは、ふだんのことばで（「参議院で採決せず」「成立せず」：shared/dietWords.ts）
  const stopEvent = stop?.idx != null ? m.events[stop.idx] : null;
  const said = own?.stage?.label.trim() ?? '';
  const label = stopEvent && stopEvent.at === at ? stopEvent.text : stop && !STOPPED.test(said) ? stop.label : said ? stepLabel(said) : step;
  const word = toward != null && label === step ? `${step}に向けて進行中` : plainStage(label);
  const reachedOn = m.steps.map((name, i) => {
    if (i > reached) return null;
    // 税の法案の段階には「公布」が無く、公布の記録は成立の段階に置く。公布の日は成立した日ではないので、成立した日が記録に無ければ、日付は出さない
    const other = (text: string): boolean => name === '成立' && text.startsWith('公布');
    const first = m.events.map((e, idx) => ({ e, idx })).filter(({ e }) => e.at === i && marksStep(e) && !other(e.text)).sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.idx - b.idx))[0];
    return first ? { date: first.e.date, idx: first.idx } : null;
  });
  const last = m.events
    .map((e, idx) => ({ e, idx }))
    .filter(({ e }) => e.at === at)
    .sort((a, b) => (a.e.date < b.e.date ? 1 : a.e.date > b.e.date ? -1 : b.idx - a.idx))[0];
  const latest = last && last.idx !== reachedOn[at]?.idx && last.e.date !== reachedOn[at]?.date ? { date: last.e.date, idx: last.idx } : null;
  // 着いた日の上に置く名前は、いつも段階そのものの名前（その日に着いたのは段階で、いまの段階のことばではない）
  const apart = !!reachedOn[at] && word !== step;
  // 記録に出来事があるのに、立っている段階に進んだことの記録（marksStep）が無い：記録のどの日付も、この段階の日ではない
  // （成立の段階に、閣議で公布を決めたことだけがある法案も。その日は成立した日ではない）
  const undated = m.events.length > 0 && !m.events.some(e => e.at === at && marksStep(e));
  const recorded = m.steps.map((_, i) => m.events.some(e => e.at === i));
  return { n, reached, toward, at, word, step, apart, reachedOn, latest, stopped: !!stop, undated, recorded };
}

/**
 * 行の大きさの段階の印（components/UpdateBits.tsx の StageMark）に渡すもの：段階の数、着いた段階、いま立っているところ、いまの段階のことば。
 * 審議が止まった案件の段階なら stopped（止まった段階より先の段階は、どの段階の線と点も同じ止まった形：components/UpdateBits.tsx の stoppedStep）。
 * いまの段階の日付が記録に無ければ undated（MatterStage の undated。行の日付を、この段階の日として出さない）。
 * 段階ごとの記録の有無（recorded）が無ければ、どの段階にも日付のある記録が無いものとして描く（前の段階は「記録なし」の形：components/UpdateBits.tsx の stepForm）。
 * unsure は、案件のファイルがまだ届いていないか、読めなかったとき（記録が無いのか、まだ分からないだけなのかを言えないので、
 * 「記録なし」とは言わない：components/UpdateBits.tsx の unrecordedNote・StageLine）。
 * 案件は matterStage のまま。政策の動きは updateStage
 */
export type RowStage = Pick<MatterStage, 'n' | 'reached' | 'at' | 'word'> & Partial<Pick<MatterStage, 'stopped' | 'undated'>> & { recorded?: readonly boolean[]; unsure?: boolean };

/**
 * 政策の動きの段階（行の印と、開いた中の段階の線）。いまの段階のことばは、データの呼び名（stageName。「閣議決定」「政府案を編成中」。
 * 公募・意見募集は状態を言わない呼び名「公募」：きょうの状態は callState の印）。段階の無い動きは null（印も線も出さない）。
 * owner は、その動きが属する案件（lib/matters.ts の matterOf）。同じ段階の並びの案件が、その段階にまだ着いていない（案件の cur が前）なら、
 * 案件の段階の線と同じく、進めているところとして描く（着いた段階は案件の cur。ことばが段階の名前だけなら「…に向けて進行中」）。
 * 国会の議案の案件（origin が bill）でも、進めているところとしては描かない：議案の出来事は、着いた段階より先には置かれないので、先の段階にいるのは、
 * 収集より先に進んだ、人が書いた動きだけ（書いたままの段階を出す。docs/derive.md の「先に進んでいる」。「…法律が施行」を「施行に向けて進行中」とは言わない）。
 * 案件が審議の止まった案件（matterStop）なら、進めているところとしては描かず、動きの呼び名が止まった審議状況のことば（「本院議了」）で、
 * 止まったことを記録した出来事が同じ名前の段階にあれば、ことばはその出来事の文（「衆議院で否決」。案件の段階の線の matterStage と同じ）。
 * 国会だけのことば（「本院議了」「未了」）は、ふだんのことばで出す（shared/dietWords.ts）。
 * 案件の種類（origin）の無い owner は、国会の議案の案件としては読まない（止まった印が無ければ、出来事の文からは止まったと読まない：matterStop）。
 * 動きの呼び名が止まった審議状況のことばなら stopped（その先の段階は、案件の段階の線と同じ止まった形）。止まっていなければ stopped は付けない。
 * 案件が、この動きそのものの記録（同じ id。国会の議案の動きと、その案件）で、記録に出来事があるのに、この動きの段階（名前で引く）に置いた出来事が
 * 無ければ undated（案件の matterStage と同じ。動きの日付は、この段階の日ではない）。ほかの案件にひも付いた発表の日付は、その発表の日なので付けない。
 * 段階ごとの記録の有無（recorded）は、属する案件の出来事から（段階は名前で引く）。発表そのものには出来事（日付のある段階の記録）が無いので、
 * 属する案件が無いか、案件のどの出来事もこの動きの段階の名前に無ければ、付けない（前の段階は、どれも「記録なし」の形）。
 * unsure は、案件のファイルがまだ届いていないか、読めなかったこと。そのあいだの owner は、この動き1件だけの案件なので、前の段階の記録の有無は分からない（RowStage の unsure）
 */
export function updateStage(
  u: Pick<UpdateItem, 'stage'> & Partial<Pick<UpdateItem, 'id'>>,
  owner?: (Pick<Matter, 'steps' | 'cur'> & Partial<Pick<Matter, 'id' | 'events' | 'stop' | 'origin'>>) | null,
  unsure = false
): RowStage | null {
  const s = u.stage;
  if (!s?.steps.length) return null;
  const n = s.steps.length;
  const at = Math.min(n - 1, Math.max(0, Math.round(Number.isFinite(s.index) ? s.index : 0)));
  const step = stepLabel(s.steps[at] ?? '');
  const word = plainStage(stepLabel(stageName(u) ?? s.steps[at] ?? ''));
  // 種類の分からない案件は、国会の議案の案件としては読まない（人が定義した案件と同じく、止まった印だけを見る）
  const stop = owner?.events ? matterStop({ stop: owner.stop, events: owner.events, origin: owner.origin ?? 'curated', steps: owner.steps, cur: owner.cur }) : null;
  const stopEvent = stop?.idx != null ? owner?.events?.[stop.idx] : null;
  // 審議が止まった案件の、止まった審議状況の動き：その先の段階は、案件の段階の線と同じ止まった形にする
  const stopped = !!stop && STOPPED.test(s.label);
  // 段階ごとの記録の有無（属する案件の出来事。段階は名前で引く）
  const recorded = owner?.events?.length ? s.steps.map(name => owner.events!.some(e => owner.steps[e.at] === name)) : [];
  const rec = { ...(recorded.some(Boolean) ? { recorded } : {}), ...(unsure ? { unsure } : {}) };
  if (stopped && stopEvent && owner?.steps[stopEvent.at] === s.steps[at]) return { n, reached: at, at, word: plainStage(stopEvent.text), stopped, ...rec };
  const same = !stop && !!owner && owner.origin !== 'bill' && owner.steps.length === n && owner.steps.every((x, i) => x === s.steps[i]);
  const reached = same ? Math.min(at, Math.max(0, Math.round(Number.isFinite(owner.cur) ? owner.cur : 0))) : at;
  // その段階へ進めているときの呼び名（「政府案を編成中」）は、案件がその段階に着いたら、段階の名前で言う
  const row = { n, reached, at, word: reached < at && word === step ? `${step}に向けて進行中` : same && reached >= at && /編成中$/.test(word) ? step : word };
  // 動きそのものの記録に出来事があるのに、この段階に進んだことの記録（marksStep）が無い（一覧では「成立」なのに、成立させた議決の日が記録に無い法案。
  // 閣議で公布を決めたことだけがあっても、成立した日ではない）
  const undated = !!u.id && owner?.id === u.id && !!owner.events?.length && !owner.events.some(e => owner.steps[e.at] === s.steps[at] && marksStep(e));
  return { ...row, ...(stopped ? { stopped } : {}), ...(undated ? { undated } : {}), ...rec };
}

/**
 * 公募・意見募集の印（CallChip）の横に添える日付の1行（「締切 12月15日（火）・あと11日」「12月15日（火）で締め切られました」）。
 * 同じ公募の制度の、締切より前の手順の期限がまだなら、それも（「…の発行依頼は12月4日（金）まで（あと1日）」。過ぎたら、印の「依頼済みの人だけ」で言う）
 */
export const callDetail = (s: CallState, today: string): string => (s.cut?.next ? `${s.line} ・ ${cutNextText(s.cut.next, today)}` : s.line);

/**
 * 段階の無い案件（段階の情報の無い発表1件から作った案件）について言う1文：発表であることと、その日（「12月4日（金）の発表です。…」）。
 * 段階の線や「次の節目」の代わりに、ウォッチの案件を開いた中とかんたん応答で、同じ文を出す
 */
export const noStageText = (m: Pick<Matter, 'updatedAt'>, today: string): string => `${eventDateLabel(m.updatedAt, today)}の発表です。段階の情報はありません。`;

/** 案件のいまの段階のことば（matterStage の word）。段階の無い案件は null */
export const matterStageWord = (m: Pick<Matter, 'id' | 'steps' | 'cur' | 'events' | 'updateIds' | 'stop' | 'origin'>, upById: ReadonlyMap<string, UpdateItem>): string | null =>
  matterStage(m, upById)?.word ?? null;

/** いまの段階が、締切まで受け付ける段階（公募・意見募集）なら、その種類。ほかは null */
export function callKind(u: Pick<UpdateItem, 'stage'>): CallKind | null {
  const s = u.stage;
  if (!s) return null;
  return CALL_STEP[s.steps[s.index] ?? ''] ?? CALL_STEP[s.label] ?? null;
}

export interface CallState {
  kind: CallKind;
  /** open：締切の日まで（締切の日も含む）／closed：締切を過ぎた */
  phase: 'open' | 'closed';
  /** 締切（YYYY-MM-DD） */
  deadline: string;
  /** 締切の時刻（「17時」）。動きのデータには日付しか無いので、同じ公募の、人が確かめた制度に書いてあるときだけ。無ければ '' */
  time: string;
  /** 締切まで、あと何日か（きょうが締切なら 0。過ぎていれば負） */
  left: number;
  /** 丸い印のことば（「公募中」「意見募集中」「公募は終了」「意見募集は終了」） */
  word: string;
  /** 印の横の、日付の1行（「締切 12月15日（火）・あと11日」「締切 12月15日（火）17時・あと11日」「12月15日（火）で締め切られました」） */
  line: string;
  /** 短い1行の中で言うとき（「意見募集中・12月18日（金）まで」「意見募集は12月18日（金）で終了」） */
  short: string;
  /** かっこの中で言うとき（「意見募集中・12月18日（金）まで」「意見募集は12月18日（金）で終了」。かんたん応答の答え） */
  note: string;
  /** 文で言うとき（「意見募集は12月18日（金）まで（あと14日）です。」「意見募集は12月18日（金）で締め切られました。」） */
  sentence: string;
  /**
   * 同じ公募の、人が確かめた制度に、締切より前に済ませる手順の期限があるとき（公募中のあいだだけ）。
   * word・line は公式の状態のまま（「公募中」）で、short・note・sentence には、この期限のことを足してある
   */
  cut?: CallCut;
}

/** 公募と同じ公募の、人が確かめた制度のうち、締切の時刻と、締切より前の手順の期限を読むところ（結び方は lib/callProgram.ts の callProgram） */
export type CallProgram = Dated & Pick<Program, 'id'> & Partial<Pick<Program, 'statusText'>>;

/** 公募の、締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）。決めるのは lib/find.ts の cutoffOf */
export interface CallCut {
  /** その制度のID（「制度をさがす」で開く：#find/ID） */
  prog: string;
  /** 過ぎた期限（cutoffOf の passed）。まだなら null */
  passed: { what: string; date: string } | null;
  /** まだの期限（cutoffOf の next。きょうが期限なら left は 0）。過ぎたあとは null */
  next: { what: string; date: string; left: number } | null;
  /** 期限を過ぎたあとの、「制度をさがす」と同じひとこと（「依頼済みの人だけ」。lib/find.ts の statusWord）。まだなら null */
  word: string | null;
}

/**
 * 制度が、締切 deadline の公募と同じ回か（制度の締切が、公募の締切と同じ日）。同じページにリンクしていても、
 * ちがう回・ちがう枠の公募は締切がちがう。その公募には、この制度の手順の期限を言わない。
 * 結ぶとき（lib/callProgram.ts の callProgram）も、期限を言うとき（callCut）も、この決まりだけで決める
 */
export const sameRound = (prog: Pick<Program, 'deadline'>, deadline: string | null | undefined): boolean => !!deadline && prog.deadline === deadline;

/**
 * 締切 deadline の公募と同じ回の制度の、締切より前の手順の期限（同じ回でない・期限が無ければ null）。
 * 期限を過ぎたかどうか・そのことばは、制度をさがすと同じ決まり（lib/find.ts）。callState と、ホームの締切の行（lib/home.ts）が使う
 */
export function callCut(prog: CallProgram | null | undefined, deadline: string, today: string): CallCut | null {
  if (!prog || !sameRound(prog, deadline)) return null;
  const { passed, next } = cutoffOf(prog, today);
  if (!passed && !next) return null;
  return { prog: prog.id, passed, next, word: passed ? statusWord(prog, today) : null };
}

/** 締切 deadline の公募と同じ回の制度で、締切の時刻をもう過ぎたか（動きの締切は日付だけなので、その日のうちは、これだけが分かる） */
const roundTimeUp = (prog: CallProgram | null | undefined, deadline: string, today: string): boolean => !!prog && sameRound(prog, deadline) && isTimeUp(prog, today);

/** 締切 deadline の公募と同じ回の制度に書いてある、締切の時刻（「17時」。無ければ ''） */
export const roundTime = (prog: CallProgram | null | undefined, deadline: string): string => (prog && sameRound(prog, deadline) ? deadlineTime(prog) : '');

/** この動きの締切が、まだ来ていないか（締切をウォッチするボタンを出すか）。prog は同じ公募の制度（callState と同じ） */
export const deadlineAhead = (u: Pick<UpdateItem, 'deadline'>, today: string, prog?: CallProgram | null): boolean =>
  !!u.deadline && !!deadlineLabel(u.deadline, today) && !roundTimeUp(prog, u.deadline, today);

/** 締切の1行に足すことば：期限まではその期限（「…の発行依頼は12月4日（金）まで（あと1日）」）、過ぎたら「依頼済みの人だけ」 */
export const cutText = (cut: CallCut, today: string): string | null => (cut.passed ? cut.word : cut.next ? cutNextText(cut.next, today) : null);

/**
 * 公募・意見募集が、きょう（日本時間）どうなっているか。締切（deadline）をきょうとくらべて決める。どの画面・答えも、これを使う
 * （収集したときの段階の名前「公募中」「意見募集」を、締切を過ぎてからも、いまの状態として出さないように）。
 * 受付の段階でないもの、締切の日付がない・読めないものは null（分からない状態は言わない）。
 * prog は、同じ公募の、人が確かめた制度（lib/callProgram.ts の callProgram）。その制度が同じ回（sameRound）で、締切の時刻が書いてあれば、日付のすぐあとに
 * 時刻も言う（「12月15日（火）17時まで」。その時刻を過ぎれば、終わり）。公募中で、締切より前の手順の期限があれば、
 * 印のことば（word）と日付の1行（line）は公式の状態のまま、短い1行・かっこ・文に、その期限のこと（まで／過ぎて、依頼済みの人だけ）を足す。
 * 動きの題や要約には書き足さない
 */
export function callState(u: Pick<UpdateItem, 'stage' | 'deadline'>, today: string, prog?: CallProgram | null): CallState | null {
  const kind = callKind(u);
  const deadline = u.deadline;
  if (!kind || !deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const days = daysBetween(today, deadline);
  if (days == null) return null;
  const left = kind === 'call' && roundTimeUp(prog, deadline, today) ? -1 : days;
  const name = CALL_NAME[kind];
  const day = dayText(deadline, today);
  const time = kind === 'call' ? roundTime(prog, deadline) : '';
  if (left < 0) {
    const short = `${name}は${day}${time}で終了`;
    return { kind, phase: 'closed', deadline, time, left, word: `${name}は終了`, line: `${day}${time}で締め切られました`, short, note: short, sentence: `${name}は${day}${time}で締め切られました。` };
  }
  // 日付は「12月18日（金）」の形（lib/dates.ts の dayText）。かっこを重ねないよう、短い1行も「・」でつなぐ（かっこの中で言うときと同じ形）
  const note = `${name}中・${left === 0 ? 'きょう' : day}${time}まで`;
  const short = note;
  const sentence = left === 0 ? `${name}は、きょう${day}${time}までです。` : `${name}は${day}${time}まで（あと${left}日）です。`;
  const cut = kind === 'call' ? callCut(prog, deadline, today) : null;
  // 期限を過ぎたら「依頼済みの人だけ」と、過ぎたこと。まだなら、その期限まで（「…の発行依頼は12月4日（金）まで（あと1日）」）
  const add = cut ? cutText(cut, today) : null;
  return {
    kind,
    phase: 'open',
    deadline,
    time,
    left,
    word: `${name}中`,
    line: deadlineLabel(deadline, today, time) ?? '',
    short: add ? `${short}・${add}` : short,
    note: add ? `${note}・${add}` : note,
    sentence: cut?.passed ? `${sentence}${cutPastText(cut.passed, today)}。${CUT_PAST_NOTE}` : cut?.next ? `${sentence}${cutNextText(cut.next, today)}です。` : sentence,
    ...(cut ? { cut } : {})
  };
}

/**
 * 1つの句で言う段階（いまの画面と答えは、updateStage・callState で読む。前の答えとくらべるテスト：chat/local.round1.ts が使う）。公募・意見募集は、きょうの状態と日付
 * （callState の short：「意見募集中（12月18日まで）」「意見募集は12月18日で終了」。prog は callState と同じ）。
 * 締切の日付がなくて状態が分からないときは、段階の名前だけ（「公募」「意見募集」）。ほかの段階は、データの呼び名のまま
 */
export function stageText(u: Pick<UpdateItem, 'stage' | 'deadline'>, today: string, prog?: CallProgram | null): string | null {
  const kind = callKind(u);
  if (!kind) return stageName(u);
  return callState(u, today, prog)?.short ?? CALL_NAME[kind];
}

/** いまの段階が公募・意見募集の段階か（「公募中」「公募」「意見募集」） */
export const isCallStep = (step: string | undefined): boolean => !!CALL_STEP[step ?? ''];

/**
 * 案件のいまの段階が公募・意見募集なら、その状態をあらわす動き（案件と同じIDの動き、なければひも付いた動きのうち、
 * 受付の段階にあって締切の日付が読めるもの）。きょうの日付によらないので、データを読んだときに1回だけ引ける（さがすの行）。
 * 動きは、同じ件の知らせと読み合わせたもの（twinSeen：締切を記録していない府省のページの動きの案件も、相手の e-Gov・Jグランツが記録している締切で言う）
 */
export function matterCallUpdate(m: Pick<Matter, 'id' | 'steps' | 'cur' | 'updateIds'>, upById: ReadonlyMap<string, UpdateItem>): UpdateItem | null {
  if (!isCallStep(m.steps[m.cur])) return null;
  for (const id of [m.id, ...m.updateIds]) {
    const own = upById.get(id);
    const u = own ? twinSeen(own, upById).item : null;
    if (u && callKind(u) && /^\d{4}-\d{2}-\d{2}$/.test(u.deadline ?? '') && parseYmd(u.deadline)) return u;
  }
  return null;
}

/**
 * 案件のいまの段階が公募・意見募集で、その段階の動きに締切があれば、その状態（ウォッチの案件の札、さがすの行、チャットの答え）。
 * progOf は、その動きと同じ公募の、人が確かめた制度（lib/callProgram.ts の callProgram）。政策の動きの行と同じく、
 * その制度の締切より前の手順の期限も言う（callState の prog）
 */
export function matterCall(
  m: Pick<Matter, 'id' | 'steps' | 'cur' | 'updateIds'>,
  upById: ReadonlyMap<string, UpdateItem>,
  today: string,
  progOf: (u: UpdateItem) => CallProgram | null = () => null
): CallState | null {
  const u = matterCallUpdate(m, upById);
  return u ? callState(u, today, progOf(u)) : null;
}

/* ---------- AIが書いた文の印 ---------- */

// 印のことば（「AI要約」「［AI要約］」）は lib/aiMark.ts にだけ書く。ここからも、これまでどおり読み込めるようにする
export { AI_MARK, AI_MARK_TEXT } from './aiMark.ts';

/**
 * 2行でできた行（1行目の題と、2行目の説明）の中で、AIが書いた文（動きの題・案件の題）がどこにあるか。
 *   first：1行目の中の、AIが書いた題そのもの（札は、1行目のその題のすぐあと）
 *   second：2行目の中の、AIが書いた題そのもの（札は、2行目のその題のすぐあと）
 * 札が、サイトや人が書いた文（「の締切」「・ 未定」など）の横に来て、その文までAIの文に見えることがないように、
 * 題そのものを持つ（components/UpdateBits.tsx の AiAfter）
 */
export interface AiSpot {
  first?: string;
  second?: string;
}

/** 題・要約・「何が変わる」などを、AIが書いた動きか */
export const aiWritten = (u: Pick<UpdateItem, 'enriched'> | null | undefined): boolean => u?.enriched === 'ai';

/**
 * 題も、AIが書いたものか。AIが整えた動きでも、題が発表元の題（originalTitle）と同じなら、題は発表元のもの（AIが書いたのは要約と答えだけ）なので、
 * 札は題ではなく、要約のあとに付ける。もとの題の記録が無ければ、AIが書いた題として扱う
 */
export const aiTitle = (u: Pick<UpdateItem, 'enriched' | 'title' | 'originalTitle'>): boolean => aiWritten(u) && u.title !== u.originalTitle;

/** 案件の要約・「何が変わる」などが、AIが書いた動きから写したものか（案件の題と文は、同じIDの動きから写す）。題は matterAiTitle */
export const matterAi = (m: Pick<Matter, 'id'>, upById: ReadonlyMap<string, UpdateItem>): boolean => aiWritten(upById.get(m.id));

/** 案件の題が、AIが書いた題か（同じIDの動きの題。題が発表元のままの動きなら、発表元の題：aiTitle） */
export const matterAiTitle = (m: Pick<Matter, 'id'>, upById: ReadonlyMap<string, UpdateItem>): boolean => {
  const u = upById.get(m.id);
  return !!u && aiTitle(u);
};

/** 案件の出来事の文が、AIが書いた文か。文は、もとになった動きの題（collector の derive/matters.ts）で、題でないときは、その動きの中の文 */
export const eventAi = (e: Pick<MatterEvent, 'text' | 'updateId'>, upById: ReadonlyMap<string, UpdateItem>): boolean => {
  const u = e.updateId ? upById.get(e.updateId) : undefined;
  return !!u && (e.text === u.title ? aiTitle(u) : aiWritten(u));
};

/**
 * 成立・公布・施行まで進んだ法律か。税の動き（type が tax）も、段階に「成立」があり、そこまで進んでいれば、法律
 * （「飲食料品の消費税率を1%に下げる法律が成立」）
 */
export function isPassedLaw(u: UpdateItem): boolean {
  if ((u.type !== 'law' && u.type !== 'tax') || !u.stage) return false;
  const passed = u.stage.steps.indexOf('成立');
  return passed >= 0 ? u.stage.index >= passed : u.type === 'law' && u.stage.index >= 3;
}

/**
 * 同じ件の知らせのリンクの名前の終わりの印。収集システムが、別々の情報源が出した同じ件の項目（e-Gov の意見募集と、府省の報道資料など）に、
 * たがいの一次情報のリンクを、この印を名前の終わりに付けて加える（collector/src/store.ts の TWIN_MARK と linkTwins。どちらの項目も一覧に残す）
 */
export const TWIN_MARK = '（同じ件の知らせ）';

/** 同じ件の知らせ：相手の動きと、相手の発表元の名前（印のリンクの名前から、印を除いたもの） */
export interface Twin {
  item: UpdateItem;
  source: string;
}

/** 動きの一覧ごとの、最初のリンク → 動き（同じ件の知らせを引く） */
const byFirstLink = new WeakMap<ReadonlyMap<string, UpdateItem>, Map<string, UpdateItem>>();

/**
 * 動きの、同じ件の知らせ。名前の終わりに TWIN_MARK のあるリンクの行き先が、一覧のほかの動きの最初のリンクなら、その動き。
 * 印のリンクが無い・相手が一覧に無ければ null（相手の一次情報のリンクは、そのまま一次情報として出す）
 */
export function twinOf(u: Pick<UpdateItem, 'id' | 'links'>, upById: ReadonlyMap<string, UpdateItem>): Twin | null {
  const marked = (u.links ?? []).filter(l => l.name.endsWith(TWIN_MARK));
  if (!marked.length) return null;
  let index = byFirstLink.get(upById);
  if (!index) {
    index = new Map();
    for (const i of upById.values()) {
      const url = i.links?.[0]?.url;
      if (url && !index.has(url)) index.set(url, i);
    }
    byFirstLink.set(upById, index);
  }
  for (const l of marked) {
    const item = index.get(l.url);
    if (item && item.id !== u.id) return { item, source: l.name.slice(0, -TWIN_MARK.length) };
  }
  return null;
}

/**
 * 締切を記録していない動きに、同じ件の知らせが記録している締切を借りる（同じ段階の名前のときだけ。収集システムも、同じ段階の項目だけを組にする）。
 * 借りなければ null。行の印と日付はこの締切で言い、どの知らせの記録かを、開いた中で言う（components/UpdateBits.tsx の TwinLine）
 */
export function twinDeadline(u: Pick<UpdateItem, 'deadline' | 'stage'>, twin: Twin | null): string | null {
  const t = twin?.item;
  if (u.deadline || !t?.deadline || !u.stage || !t.stage) return null;
  return u.stage.steps[u.stage.index] === t.stage.steps[t.stage.index] ? t.deadline : null;
}

/**
 * 同じ件の知らせの、いまの段階のことばをそろえる。同じ段階の名前で、この動きのことばが段階の名前だけ（「決定」）、相手のことばが
 * それをくわしく言ったもの（「政令を決定」：段階の名前で終わる、より長いことば）なら、相手のことばにする（どちらの行も同じことば）。
 * そろえなければ、動きのまま
 */
export function twinStaged<T extends Pick<UpdateItem, 'stage'>>(u: T, twin: Twin | null): T {
  const s = u.stage;
  const t = twin?.item.stage;
  const step = s?.steps[s.index];
  if (!s || !t || !step || step !== t.steps[t.index]) return u;
  const own = (s.label ?? '').trim();
  const other = (t.label ?? '').trim();
  if ((own && own !== step) || other.length <= step.length || !other.endsWith(step)) return u;
  return { ...u, stage: { ...s, label: other } };
}

/** 同じ件の知らせと読み合わせた動き（twinSeen） */
export interface TwinSeen {
  /** 画面で状態を言うときの動き（相手の締切を借りたら、その締切。段階のことばも、相手にそろえたもの）。相手が無ければ、動きのまま */
  item: UpdateItem;
  /** 同じ件の知らせ（twinOf） */
  twin: Twin | null;
  /** 相手から借りた締切（twinDeadline）。借りなければ null */
  borrowed: string | null;
}

/** 動きの一覧ごとの、読み合わせた動き（同じ動きには、同じものを返す：画面の描き直しで、毎回ちがうものにならないように） */
const seenOf = new WeakMap<ReadonlyMap<string, UpdateItem>, Map<string, TwinSeen & { src: UpdateItem }>>();

/**
 * 動きを、同じ件の知らせと読み合わせる（twinOf の相手から、締切を借り：twinDeadline、段階のことばをそろえる：twinStaged）。
 * 動きのきょうの状態（公募・意見募集の札と締切）と段階のことばは、どの画面もこれで読む：政策の動きの行（components/updates/UpdateRow.tsx）、
 * さがすの行（lib/search/corpora.ts の updatesCorpus）、ウォッチの案件の札と、さがす・かんたん応答の案件の状態（matterCallUpdate・matterStage）、
 * ホームの行（views/HomeView.tsx）、お金の流れの関連する動き（views/FlowView.tsx）。同じ件の2つの知らせは、どの画面でも同じ状態と締切になる
 */
export function twinSeen(u: UpdateItem, upById: ReadonlyMap<string, UpdateItem>): TwinSeen {
  let memo = seenOf.get(upById);
  if (!memo) {
    memo = new Map();
    seenOf.set(upById, memo);
  }
  const hit = memo.get(u.id);
  if (hit && hit.src === u) return hit;
  const twin = twinOf(u, upById);
  const borrowed = twinDeadline(u, twin);
  const made = { item: twin ? twinStaged(borrowed ? { ...u, deadline: borrowed } : u, twin) : u, twin, borrowed, src: u };
  memo.set(u.id, made);
  return made;
}

/** https:// で始まるリンクだけを通す */
export const isHttps = (url: string | null | undefined): url is string => typeof url === 'string' && /^https:\/\//.test(url);
export const safeLinks = <T extends { url: string }>(links: readonly T[] | null | undefined): T[] =>
  (links ?? []).filter(l => isHttps(l.url));

/**
 * 公募の動きと同じ公募のページ（動きのリンクのどれかが、制度の公式のページか申請のページ）の、同じ回の制度。無ければ null。
 * 公募（callKind が call）の動きだけ（意見募集は、制度の受付ではない）。結ぶ決まりのぜんぶは lib/callProgram.ts の callProgram
 */
export function pageProgram(u: Pick<UpdateItem, 'links' | 'stage' | 'deadline'>, programs: readonly Program[]): Program | null {
  if (callKind(u) !== 'call' || !u.deadline) return null;
  const pages = new Set(u.links.map(l => l.url).filter(isHttps));
  if (!pages.size) return null;
  return programs.find(p => sameRound(p, u.deadline) && [p.link.url, p.apply?.url].some(url => isHttps(url) && pages.has(url))) ?? null;
}

export interface BriefItem {
  update: UpdateItem;
  text: string;
  /**
   * text をAIが書いたか。動きの題・要約をそのまま使った行は、その動きをAIが整えたか（briefing.json の method は、
   * 3件のうち1件でもAIなら 'ai' なので、人が書いた要約の行にまで印を付けないように）。まとめが自分で書いた文は、method が 'ai' か
   */
  ai: boolean;
}

/**
 * 「きょうの国の動き」。briefing.json の id を動きの一覧と突き合わせ、見つからない id は飛ばす。
 * 1件も残らないときは、直近1週間で重要度の高い動きを3件、題のまま出す。
 */
export function resolveBriefing(briefing: Briefing | null, updates: readonly UpdateItem[], max = 5): BriefItem[] {
  const byId = new Map(updates.map(u => [u.id, u]));
  const out: BriefItem[] = [];
  for (const it of briefing?.items ?? []) {
    const update = byId.get(it.id);
    if (!update || out.some(x => x.update.id === update.id)) continue;
    const text = it.text || update.title;
    out.push({ update, text, ai: text === update.title ? aiTitle(update) : text === update.summary ? aiWritten(update) : briefing?.method === 'ai' });
  }
  if (out.length) return out.slice(0, max);
  const visible = sortUpdates(withoutNoise(updates));
  const latest = visible[0]?.date;
  if (!latest) return [];
  return visible
    .filter(u => {
      const age = daysBetween(u.date, latest);
      return age != null && age <= 7;
    })
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 3)
    .map(update => ({ update, text: update.title, ai: aiTitle(update) }));
}

/**
 * その分野の動きから、目立たせる分をえらぶ（ホームの「追っている分野の動き」、お金の流れの「関連する動き」、かんたん応答）。
 * 直近 days 日のものを、重要度の高い順（同じなら新しい順）に並べる。
 * それで足りないときだけ、もっと前のものを同じ並びで足す。人事・入札・会見などは選ばない。
 */
export function pickByTheme(
  updates: readonly UpdateItem[],
  theme: ThemeId,
  count: number,
  today: string,
  days = 14
): UpdateItem[] {
  const pool = updates.filter(u => !u.noise && u.theme === theme);
  const byWeight = (a: UpdateItem, b: UpdateItem): number =>
    b.importance - a.importance || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const isRecent = (u: UpdateItem): boolean => {
    const age = daysBetween(u.date, today);
    return age != null && age <= days;
  };
  // 会期の終わりに、成立しなかった法案がまとめて「未了」になる。新しいというだけで、その分野の動きとして先に出さない
  const fresh = (u: UpdateItem): boolean => isRecent(u) && !STOPPED.test(u.stage?.label ?? '');
  const recent = pool.filter(fresh).sort(byWeight);
  if (recent.length >= count) return recent.slice(0, count);
  const older = pool.filter(u => !fresh(u)).sort(byWeight);
  return [...recent, ...older].slice(0, count);
}
