/**
 * 案件（Matter）：時間をかけて進むもの。ウォッチで追う単位。
 * 収集システムが書く matters.json があればそれを使う。置かれていないときや空のときは、段階の付いた動きから組み立てる
 * （国会の議案と、人が書いた動き）。まだ届いていない・読めなかったときは、組み立てない（届いたファイルの案件と名前のちがう案件を、
 * 代わりに見せないように。data/model.ts）。どの動きも、デザインのファイル（design/yukue-sample/index.html）の matterOf と同じく、1件から最小の案件にできる。
 *
 * 段階の読み方：cur は、着いた段階のうち、いちばん先のもの（その段階のことが起きた。予算なら「概算要求」が公表された、
 * 法律なら「成立」した）。まだ着いていない段階へ向けた出来事は、その段階（cur より先）に置く。それを「進めている段階」として、
 * 着いた段階とは分けて描き、言う（lib/updates.ts の matterStage。収集システムの決まりは docs/derive.md の「段階の読み方」）。
 * 段階の情報の無い発表1件から作った案件は、段階を持たない（steps が空。段階の線も、段階のことばも出さない）
 */
import { billNo } from '../../../shared/billNo.ts';
import type { Matter, UpdateItem } from '../types.ts';
import { dayText, namesLaterDay } from './dates.ts';
import { CABINET_PROMULGATION, matterStop, noStageText, safeLinks, stepLabel, STOPPED } from './updates.ts';

/** この重要度以上の、まだ動いている案件を「いま動いている案件」として候補に出す（収集システムと同じ決まり） */
export const TOP_IMPORTANCE = 70;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 国会の議案（衆議院の議案情報から集めたもの）か */
export const isBill = (u: Pick<UpdateItem, 'id' | 'sourceId'>): boolean => u.sourceId === 'shugiin' || u.id.startsWith('gian:');

/** 段階を持つ案件か（段階の情報の無い発表1件から作った案件は、段階を持たない：matterFromUpdate） */
export const hasStages = (m: Pick<Matter, 'steps'>): boolean => m.steps.length > 0;

/** まだ動いている（最後の段階まで進んでおらず、審議が止まってもいない：撤回・否決・審議未了・廃案など。matterStop） */
export const isMoving = (m: Matter): boolean => m.cur < m.steps.length - 1 && !matterStop(m);

/**
 * まだ中身が決まっていく途中か。動いていて、法律なら公布の前（公布のあとは施行を待つだけなので、候補には出さない。
 * 収集システムの「公布の前の議案に top を付ける」決まりと同じ考え方）
 */
export function isDeciding(m: Matter): boolean {
  if (!isMoving(m)) return false;
  const promulgated = m.steps.indexOf('公布');
  return promulgated < 0 || m.cur < promulgated;
}

/** 次の段階の呼び名。最後まで進んでいれば null */
export const nextStepName = (m: Pick<Matter, 'steps' | 'cur'>): string | null => m.steps[m.cur + 1] ?? null;

/**
 * 閣議で、成立した法律の公布を決めたことの出来事の文（lib/updates.ts の CABINET_PROMULGATION。段階に進んだ日を決めるところと同じものを使う）。
 * 公布そのものではない（公布の日は、衆議院の議案経過の「公布年月日」で記録する）
 */
export { CABINET_PROMULGATION };

/** 時期の記録が無い次の段階に添える一文（ウォッチの案件を開いた中。文の終わりの「。」は nextWord が付ける） */
export const NEXT_UNDATED = '時期の記録は、まだありません';

/** 次の段階について、人が書いた動きの言う日がもう来ているのに、進んだ記録が無いときの一文（起きたとも、まだとも言わない）と、その短い言い方 */
export const NEXT_DUE = 'この段階の記録は、まだありません';
export const NEXT_DUE_SHORT = 'まだ記録がありません';

/** 公布の日の記録が無い法律に添える一文（ウォッチの案件を開いた中） */
export const PROMULGATION_UNDATED = '公布の日の記録は、まだありません';

/** 時期の記録が無い次の段階の、短い言い方（行とかっこの中。行の段階の印の「日付は未記録」と同じ言い方） */
export const NEXT_UNDATED_SHORT = '時期は未記録';

/** 公布の日の記録が無い法律の、短い言い方（行とかっこの中。次の段階の名前「公布」のあとに置くので、何の日かは言わない） */
export const PROMULGATION_UNDATED_SHORT = '日付は未記録';

/** 目安の時期（「例年は12月下旬」）を過ぎた次の節目に添える一文。起きたとも、まだとも言わない（集めた記録が古いだけのことがある） */
export const NEXT_PAST = 'この時期は過ぎましたが、その後の記録は、まだありません';

/** 上の、短い言い方（行の中） */
export const NEXT_PAST_SHORT = 'この時期は過ぎました';

/** 次の節目の、目安の時期の終わり（until）を過ぎたか。過ぎたら、これからの予定としては出さない（ホームの「締切と予定」） */
export const nextPassed = (m: Pick<Matter, 'next'>, today: string): boolean => !!m.next?.until && today > m.next.until;

type UpById = ReadonlyMap<string, UpdateItem>;

/**
 * 案件の動きのうち、人が書いた、いちばん新しいもの（keep に合うもの）。人が書いた印（enriched が curated）で見る：
 * 法案の経過より前の状態のことを書いたままの動きは、収集システムが、この印を外した写しにしている（docs/derive.md の「前のまま」）
 */
function handWritten(m: Pick<Matter, 'id' | 'updateIds'>, upById: UpById | undefined, keep: (u: UpdateItem) => boolean): UpdateItem | null {
  const own = [...new Set([m.id, ...m.updateIds])].flatMap(id => upById?.get(id) ?? []).filter(u => u.enriched === 'curated' && keep(u));
  return own.reduce<UpdateItem | null>((a, u) => (a && a.date >= u.date ? a : u), null);
}

/**
 * 案件の「何が変わる・だれに関係・いつから」。案件に無ければ、人が書いたいちばん新しい動きのもの（国会の議案の案件は、集めた経過だけでできていて、
 * この3つを持たない）。from は、そのもとの動き（案件が自分で持っていれば null）。サーバーの get_matter も同じ（server/src/tools.ts の matterQa）
 */
export function matterQa(m: Matter, upById?: UpById): { qa: NonNullable<Matter['qa']>; from: UpdateItem | null } | null {
  if (m.qa) return { qa: m.qa, from: null };
  const from = handWritten(m, upById, u => !!u.qa);
  return from?.qa ? { qa: from.qa, from } : null;
}

/**
 * 法律の正式な名前が題の案件（国会の議案）に添える、人が書いたいちばん新しい動きの題（「飲食料品の消費税率を1%に下げる法律が成立」）。
 * 同じ題なら無し。案件の名前（題）は、正式な名前のまま
 */
export function plainTitle(m: Matter, upById: UpById): string | null {
  if (m.origin !== 'bill') return null;
  const t = handWritten(m, upById, () => true)?.title;
  return t && t !== m.title ? t : null;
}

/**
 * 時期の記録の無い次の段階に、代わりに言えること：人が書いたいちばん新しい動きの「いつから」の文が、きょうより先の日か月を言っていれば、その文のまま
 * （「税率の引き下げは、2027年4月1日から2029年3月31日までの2年間です。」）。段階の日だとは言わない。過ぎた日だけの文は使わない。
 * 書いた日には先だった日が、もう来ていれば due（「時期の記録は、まだありません」とは言わない：記録に、その日がある）
 */
function datedLine(m: Matter, upById: UpById | undefined, today: string): { line: string } | 'due' | null {
  const by = handWritten(m, upById, u => !!u.qa);
  const when = by?.qa?.when.trim();
  if (!by || !when) return null;
  return namesLaterDay(when, today) ? { line: when } : namesLaterDay(when, by.date) ? 'due' : null;
}

/**
 * 次の節目・次の段階の言い方。kind が next なら、人や収集システムが書いた次の節目（Matter.next：名前・時期の目安・添える一文）。
 * 目安の時期を過ぎていれば、過ぎたことと、記録が無いことを、添える一文に足す（past）。
 * step なら、段階の並びから言う次の段階（名前と、時期について記録から言えること）。note は、ウォッチの案件を開いた中に出す文
 * （どの文も「。」で終わる）。short は、行（ウォッチの「これからのこと」・ホームの「ウォッチ中の動き」）とかんたん応答のかっこの中に出す、
 * 文にしない短い言い方（「。」を入れない）。dated は、note と short が、人が書いた動きの、先の日を言う文のとき（datedLine。文が2つ以上あれば、short ははじめの1つ）。
 * start なら、公布された法律の、人が書いた「いつから」（when は文、short は、はじめの1つ。ahead は、きょうより先の日か月を言っているか）：始まったこと（施行）は記録に
 * 入らないので、次の段階としては言わない
 */
export type NextWord =
  | { kind: 'next'; what: string; when: string; note: string | null; past?: true }
  | { kind: 'step'; what: string; note: string; short: string; dated?: true }
  | { kind: 'start'; when: string; short: string; ahead: boolean };

/** 公布されて、始まるのを待っている（か、もう始まっている）法律か。税の法案の段階には「公布」が無く、公布の記録は、成立の段階に置く（lib/updates.ts の matterStage） */
const promulgated = (m: Matter): boolean => nextStepName(m) === '施行' && (m.steps[m.cur] === '公布' || (m.steps[m.cur] === '成立' && m.events.some(e => e.text.startsWith('公布'))));

/** 公布された法律の「いつから」（NextWord の start）。公布の前・人が書いた動きが無ければ null */
function startOf(m: Matter, upById: UpById | undefined, today: string): NextWord | null {
  if (!promulgated(m)) return null;
  const when = handWritten(m, upById, u => !!u.qa)?.qa?.when.trim();
  return when ? { kind: 'start', when: /。$/.test(when) ? when : `${when}。`, short: when.split('。')[0]!, ahead: namesLaterDay(when, today) } : null;
}

/**
 * 案件の次の節目・次の段階の言い方。ウォッチの案件の「次の節目」の欄（components/watch/MatterMore.tsx。note）、かんたん応答の答え（chat/watch.ts。short）、
 * ウォッチの「これからのこと」の行とホームの「ウォッチ中の動き」の行（lib/watch.ts。short）は、どれもこれで言う。
 * 審議が止まった案件・最後の段階まで進んだ案件・段階の無い案件は null（それぞれの言い方は、呼ぶ側）。
 * 次の節目（Matter.next）が無く、次の段階の時期が記録に無いときは、人が書いた動きに先の日があればその文、その日がもう来ていれば段階の記録が無いこと（datedLine）、無ければ、記録に無いとだけ言う
 * （「示されていない」とは言わない：公表されていても、集めた記録に無いだけのことがある）。upById は、案件の動きを引く索引。成立して公布を待つ法律は、公布の日の記録が無いことと、記録にある閣議で公布を決めた日
 * （CABINET_PROMULGATION の出来事。公布の日ではない）を言う：開いた中では2つの文（「公布の日の記録は、まだありません。12月4日（金）の閣議で、公布が決定されました。」）、
 * 行とかっこでは1つの句（「日付は未記録・12月4日（金）に閣議で公布を決定」）
 */
export function nextWord(m: Matter, today: string, upById?: UpById): NextWord | null {
  if (!hasStages(m) || matterStop(m)) return null;
  if (m.next) {
    const past = nextPassed(m, today);
    const note = `${m.next.note?.trim() ?? ''}${past ? `${NEXT_PAST}。` : ''}`;
    return { kind: 'next', what: m.next.what, when: m.next.when, note: note || null, ...(past ? { past } : {}) };
  }
  const nx = nextStepName(m);
  if (!nx || !isMoving(m)) return null;
  const start = startOf(m, upById, today);
  if (start) return start;
  const what = stepLabel(nx);
  const dated = nx === '公布' ? null : datedLine(m, upById, today);
  if (dated === 'due') return { kind: 'step', what, note: `${NEXT_DUE}。`, short: NEXT_DUE_SHORT };
  if (dated) return { kind: 'step', dated: true, what, note: /。$/.test(dated.line) ? dated.line : `${dated.line}。`, short: dated.line.split('。')[0]! };
  if (nx !== '公布') return { kind: 'step', what, note: `${NEXT_UNDATED}。`, short: NEXT_UNDATED_SHORT };
  const decided = m.events
    .filter(e => e.text === CABINET_PROMULGATION && /^\d{4}-\d{2}-\d{2}$/.test(e.date))
    .reduce<string | null>((d, e) => (d === null || e.date > d ? e.date : d), null);
  if (!decided) return { kind: 'step', what, note: `${PROMULGATION_UNDATED}。`, short: PROMULGATION_UNDATED_SHORT };
  const day = dayText(decided, today);
  return { kind: 'step', what, note: `${PROMULGATION_UNDATED}。${day}の閣議で、公布が決定されました。`, short: `${PROMULGATION_UNDATED_SHORT}・${day}に閣議で公布を決定` };
}

/**
 * ウォッチの案件の行の、題の下の1文：この先のこと（nextWord を文にしたもの）。段階の無い発表は、発表の日と、段階の情報が無いこと、
 * 審議が止まった案件は、先の段階の記録が無いことだけを言う（この先を約束しない。成立するとも、しないとも言わない）
 */
export function nextSentence(m: Matter, today: string, upById?: UpById): string {
  if (!hasStages(m)) return noStageText(m, today);
  if (matterStop(m)) return 'この先の段階の記録はありません。';
  const nw = nextWord(m, today, upById);
  if (!nw) return '最後の段階まで進んでいます。';
  if (nw.kind === 'start') return `いつから：${nw.when}`;
  if (nw.kind === 'step') return `次の段階は「${nw.what}」です。${nw.note}`;
  return `次の節目は「${nw.what}」です。${nw.when.replace(/。$/, '')}。${nw.past ? `${NEXT_PAST}。` : ''}`;
}

/**
 * 動き1件から、いちばん小さい案件を作る。
 * 段階があればその段階を持ち、なければ段階を持たない（steps が空。「発表」のような1段の段階を作らない：
 * 段階の情報の無いものを、段階の線の上の1段のように見せないため）。出来事は動きの日付の1件だけ。
 * 案件の種類に「発表」は無いので、段階のない発表は「制度」として持つ（画面では、もとの動きの種類を出す）。
 */
export function matterFromUpdate(u: UpdateItem): Matter {
  const steps = u.stage?.steps.length ? [...u.stage.steps] : [];
  const cur = steps.length && u.stage ? clamp(Math.round(u.stage.index), 0, steps.length - 1) : 0;
  const label = u.stage?.label.trim() ?? '';
  const bill = isBill(u);
  const links = safeLinks(u.links);
  // 出来事の言い方：議案は題が案件の名前と同じなので段階の言い方（「公布」「参議院で審議中」）、
  // ほかは要約の1文目（無ければ題）
  const first = /^.+?。/.exec(u.summary)?.[0] ?? u.summary;
  const text = bill && label ? label : first.trim() || u.title;
  // 審議が止まった議案には、収集システムと同じく、審議状況のことばを止まった印に（collector/src/derive/matters.ts の billMatter）
  const stop = bill && STOPPED.test(label) ? label : null;
  return {
    id: u.id,
    title: u.title,
    type: u.type === 'news' ? 'system' : u.type,
    theme: u.theme,
    steps,
    cur,
    amount: u.amount,
    summary: u.summary || undefined,
    qa: u.qa,
    events: [{ date: u.date, at: cur, text, updateId: u.id, links: links.slice(0, 1) }],
    links,
    updateIds: [u.id],
    origin: bill ? 'bill' : 'curated',
    updatedAt: u.date,
    ...(stop ? { stop } : {})
  };
}

/**
 * matters.json が無いときの案件の一覧。
 * 国会の議案（段階と、日付の出来事1件）と、人が書いた動きのうち段階のあるもの。
 * 府省の発表や閣議案件の段階は、題からの推測なので、ここでは案件にしない（1件ずつならウォッチできる）。
 * 中身が決まっていく途中で（isDeciding）、重要度が TOP_IMPORTANCE 以上のものに top を付ける。並びは新しい順。
 */
export function deriveMatters(updates: readonly UpdateItem[]): Matter[] {
  const out: Matter[] = [];
  for (const u of updates) {
    if (u.noise || !u.stage || !u.stage.steps.length) continue;
    const curated = u.sourceId === 'curated' || u.enriched === 'curated';
    if (!isBill(u) && !(curated && u.type !== 'news')) continue;
    const m = matterFromUpdate(u);
    if (isDeciding(m) && u.importance >= TOP_IMPORTANCE && !STOPPED.test(u.stage.label)) m.top = true;
    out.push(m);
  }
  return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : 1));
}

export interface MatterIndex {
  /** 一覧に出す案件（matters.json か、動きから組み立てたもの。ファイルを待っている・読めなかったときは空） */
  matters: readonly Matter[];
  /** 案件のID（または動きのID）から案件を引く。一覧に無い動きは、その動きだけの案件にする */
  matterOf: (id: string) => Matter | null;
  /** 動きのIDから、それが属する案件のIDを引く（無ければ動きのIDのまま） */
  matterIdOf: (updateId: string) => string;
  /** 同じ題の法案がほかにもある法案の、議案の番号（shared/billNo.ts）。ほかに無ければ '' */
  twinNo: (id: string) => string;
}

/** 同じ題の法案がほかにもある法案のID（「政治資金規正法の一部を改正する法律案」は、1つの国会に何本も出る） */
function twinBills(all: readonly Pick<Matter, 'id' | 'title'>[]): ReadonlySet<string> {
  const byTitle = new Map<string, Set<string>>();
  for (const { id, title } of all) if (billNo(id)) byTitle.set(title, (byTitle.get(title) ?? new Set()).add(id));
  return new Set([...byTitle.values()].filter(ids => ids.size > 1).flatMap(ids => [...ids]));
}

/**
 * 案件の索引。derive は、ファイルに案件が無いとき、動きから一覧を組み立てるか（ファイルが置かれていない・読めて空のときだけ true。
 * まだ届いていない・読めなかったときは false：一覧は空のまま、ファイルを待つ）。
 * 1件の動きを、その動きだけの案件として引くこと（matterOf）は、どのときもできる（政策の動きの「ウォッチする」）
 */
export function buildMatterIndex(
  fileItems: readonly Matter[],
  updates: readonly UpdateItem[],
  upById: ReadonlyMap<string, UpdateItem>,
  opt: { derive: boolean } = { derive: true }
): MatterIndex {
  const matters = fileItems.length > 0 ? fileItems : opt.derive ? deriveMatters(updates) : [];
  const byId = new Map(matters.map(m => [m.id, m]));
  const byUpdate = new Map<string, string>();
  for (const m of matters) if (upById.has(m.id)) byUpdate.set(m.id, m.id);
  for (const m of matters) for (const uid of m.updateIds) if (!byUpdate.has(uid)) byUpdate.set(uid, m.id);
  // その場で作った小さな案件は、同じものを返す（画面の描き直しで、毎回ちがうものにならないように）
  const small = new Map<string, Matter>();
  const twins = twinBills([...matters, ...updates]);
  return {
    matters,
    matterOf(id) {
      // 案件の一覧ができる前に動きのIDでウォッチしたものも、いまその動きを含む案件として引く
      const owner = byUpdate.get(id);
      const m = byId.get(id) ?? (owner ? byId.get(owner) : undefined) ?? small.get(id);
      if (m) return m;
      const u = upById.get(id);
      if (!u) return null;
      const made = matterFromUpdate(u);
      small.set(id, made);
      return made;
    },
    matterIdOf: updateId => byUpdate.get(updateId) ?? updateId,
    twinNo: id => (twins.has(id) ? billNo(id) : '')
  };
}
