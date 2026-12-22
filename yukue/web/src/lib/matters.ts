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
import { matterStop, safeLinks, STOPPED } from './updates.ts';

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
