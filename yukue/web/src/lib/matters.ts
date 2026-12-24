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
import type { Matter, UpdateItem } from '../types.ts';
import { dayText } from './dates.ts';
import { CABINET_PROMULGATION, matterStop, noStageText, safeLinks, stepLabel, STOPPED } from './updates.ts';

/** この重要度以上の、まだ動いている案件を「いま動いている案件」として候補に出す（収集システムと同じ決まり） */
export const TOP_IMPORTANCE = 70;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** 国会の議案（衆議院の議案情報から集めたもの）か */
export const isBill = (u: Pick<UpdateItem, 'id' | 'sourceId'>): boolean => u.sourceId === 'shugiin' || u.id.startsWith('gian:');

/**
 * 審議が止まった案件なら、その状態のことば（止まった印の「本院議了」「撤回」。印の無い前のファイルの国会の議案の案件では、いちばん新しい出来事の文の中の
 * 「否決」「撤回」など。人が定義した案件の出来事の文には、集めた発表の題も入るので、そこからは読まない：lib/updates.ts の matterStop）。動いている案件は null
 */
export const stoppedWord = (m: Pick<Matter, 'stop' | 'events' | 'origin'>): string | null => matterStop(m)?.label ?? null;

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

/** いまの段階の呼び名 */
export const stepName = (m: Pick<Matter, 'steps' | 'cur'>): string => m.steps[m.cur] ?? '';

/** 次の段階の呼び名。最後まで進んでいれば null */
export const nextStepName = (m: Pick<Matter, 'steps' | 'cur'>): string | null => m.steps[m.cur + 1] ?? null;

/**
 * 閣議で、成立した法律の公布を決めたことの出来事の文（lib/updates.ts の CABINET_PROMULGATION。段階に進んだ日を決めるところと同じものを使う）。
 * 公布そのものではない（公布の日は、衆議院の議案経過の「公布年月日」で記録する）
 */
export { CABINET_PROMULGATION };

/** 時期の記録が無い次の段階に添える一文（ウォッチの案件を開いた中。文の終わりの「。」は nextWord が付ける） */
export const NEXT_UNDATED = '時期の記録は、まだありません';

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

/**
 * 次の節目・次の段階の言い方。kind が next なら、人や収集システムが書いた次の節目（Matter.next：名前・時期の目安・添える一文）。
 * 目安の時期を過ぎていれば、過ぎたことと、記録が無いことを、添える一文に足す（past）。
 * step なら、段階の並びから言う次の段階（名前と、時期について記録から言えること）。note は、ウォッチの案件を開いた中に出す文
 * （どの文も「。」で終わる）。short は、行（ウォッチの「これからのこと」・ホームの「ウォッチ中の動き」）とかんたん応答のかっこの中に出す、
 * 文にしない短い言い方（「。」もかっこも入れない）
 */
export type NextWord = { kind: 'next'; what: string; when: string; note: string | null; past?: true } | { kind: 'step'; what: string; note: string; short: string };

/**
 * 案件の次の節目・次の段階の言い方。ウォッチの案件の「次の節目」の欄（components/watch/MatterMore.tsx。note）、かんたん応答の答え（chat/watch.ts。short）、
 * ウォッチの「これからのこと」の行とホームの「ウォッチ中の動き」の行（lib/watch.ts。short）は、どれもこれで言う。
 * 審議が止まった案件・最後の段階まで進んだ案件・段階の無い案件は null（それぞれの言い方は、呼ぶ側）。
 * 次の節目（Matter.next）が無く、次の段階の時期が記録に無いときは、記録に無いとだけ言う（「示されていない」とは言わない：
 * 公表されていても、集めた記録に無いだけのことがある）。成立して公布を待つ法律は、公布の日の記録が無いことと、記録にある閣議で公布を決めた日
 * （CABINET_PROMULGATION の出来事。公布の日ではない）を言う：開いた中では2つの文（「公布の日の記録は、まだありません。12月4日（金）の閣議で、公布が決定されました。」）、
 * 行とかっこでは1つの句（「日付は未記録・12月4日（金）に閣議で公布を決定」）
 */
export function nextWord(m: Matter, today: string): NextWord | null {
  if (!hasStages(m) || matterStop(m)) return null;
  if (m.next) {
    const past = nextPassed(m, today);
    const note = `${m.next.note?.trim() ?? ''}${past ? `${NEXT_PAST}。` : ''}`;
    return { kind: 'next', what: m.next.what, when: m.next.when, note: note || null, ...(past ? { past } : {}) };
  }
  const nx = nextStepName(m);
  if (!nx || !isMoving(m)) return null;
  const what = stepLabel(nx);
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
export function nextSentence(m: Matter, today: string): string {
  if (!hasStages(m)) return noStageText(m, today);
  if (matterStop(m)) return 'この先の段階の記録はありません。';
  const nw = nextWord(m, today);
  if (!nw) return '最後の段階まで進んでいます。';
  if (nw.kind === 'step') return `つぎの段階は「${nw.what}」です。${nw.note}`;
  return `つぎの節目は「${nw.what}」です。${nw.when.replace(/。$/, '')}。${nw.past ? `${NEXT_PAST}。` : ''}`;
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
  /** matters.json から読んだか */
  fromFile: boolean;
  /** 案件のID（または動きのID）から案件を引く。一覧に無い動きは、その動きだけの案件にする */
  matterOf: (id: string) => Matter | null;
  /** 動きのIDから、それが属する案件のIDを引く（無ければ動きのIDのまま） */
  matterIdOf: (updateId: string) => string;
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
  const fromFile = fileItems.length > 0;
  const matters = fromFile ? fileItems : opt.derive ? deriveMatters(updates) : [];
  const byId = new Map(matters.map(m => [m.id, m]));
  const byUpdate = new Map<string, string>();
  for (const m of matters) if (upById.has(m.id)) byUpdate.set(m.id, m.id);
  for (const m of matters) for (const uid of m.updateIds) if (!byUpdate.has(uid)) byUpdate.set(uid, m.id);
  // その場で作った小さな案件は、同じものを返す（画面の描き直しで、毎回ちがうものにならないように）
  const small = new Map<string, Matter>();
  return {
    matters,
    fromFile,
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
    matterIdOf: updateId => byUpdate.get(updateId) ?? updateId
  };
}
