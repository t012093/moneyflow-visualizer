/**
 * 種類ごとに、データを「さがしやすい形」（Corpus）にする。
 * どの欄をどの重みでさがすか、同じ点数のときに何を先にするか、結果に何を出すか、をここに書く。
 * 大きなデータ（事業・支出先・国のデータ）は、同じファイルなら1回だけ作る（WeakMap で覚えておく）。
 */
import { billNo } from '../../../../shared/billNo.ts';
import { vatDescOn } from '../../../../shared/vatRate.ts';
import { AUD, typeInfo } from '../../content.ts';
import { fileUnsure } from '../../data/fileState.ts';
import type { Lazy } from '../../data/lazy.ts';
import type { Model } from '../../data/model.ts';
import { CATALOG_SOURCE_ID, heldCount, RS_SOURCE_ID, type HeldKey } from '../../data/runs.ts';
import { routeHref, textArg } from '../../state/route.ts';
import type { BudgetFile, CatalogFile, Change, JGrant, Matter, Program, RsIndexFile, RsPayeesFile, RunReport, UpdateItem } from '../../types.ts';
import { callProgram } from '../callProgram.ts';
import { changeSay, rowKey, toFace } from '../changes.ts';
import { grantDue, programDue, rowAmt } from '../due.ts';
import { cutNextText, cutoffOf, statusWord, withDeadline } from '../find.ts';
import { amountParts, choOf } from '../format.ts';
import { areaLabel, filterJGrants } from '../jgrants.ts';
import { asRecorded } from '../stale.ts';
import { aiTitle, aiWritten, callKind, changeDetails, isCallStep, isHttps, lastMarked, lastRecorded, matterAi, matterAiTitle, matterCallUpdate, matterStage, ownDetails, safeLinks, twinSeen, updateStage, type RowStage } from '../updates.ts';
import { canonicalKey, programKey } from '../watch.ts';
import { fmtYen } from '../yen.ts';
import { makeDoc, rawField, type Corpora } from './engine.ts';
import { W, type Corpus, type Doc, type FieldSpec, type HitBadge } from './types.ts';
import type { SourceState } from './view.ts';

type HitBase = ReturnType<Corpus['hit']>;
type FieldValue = string | readonly string[] | null | undefined;

/** 'YYYY-MM-DD' を 20261125 のような数にする（新しい順に並べるため）。読めなければ 0 */
export function ymdNumber(s: string | null | undefined): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? Number(`${m[1]}${m[2]}${m[3]}`) : 0;
}

/** 'YYYY-MM-DD' だけを日付として通す（ほかの形は、出さない） */
const ymdOrUndefined = (s: string | null | undefined): string | undefined => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

const join = (parts: readonly (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' ・ ');

/** データのファイルごとに1回だけ作る */
function cached<T extends object>(build: (src: T) => Corpus): (src: T) => Corpus {
  const memo = new WeakMap<T, Corpus>();
  return src => {
    const hit = memo.get(src);
    if (hit) return hit;
    const made = build(src);
    memo.set(src, made);
    return made;
  };
}

/** 項目の並びと、欄の並びから Corpus を作る */
function corpus<T>(
  kind: Corpus['kind'],
  fields: readonly FieldSpec[],
  items: readonly T[],
  values: (item: T) => readonly FieldValue[],
  doc: (item: T, values: readonly FieldValue[]) => Doc,
  hit: (item: T) => HitBase
): Corpus {
  const docs = items.map(item => doc(item, values(item)));
  return {
    kind,
    fields,
    docs,
    raw: i => {
      const item = items[i];
      return item === undefined ? [] : values(item).map(rawField);
    },
    hit: i => hit(items[i] as T)
  };
}

/** 公式のページ（https のものだけ）を、結果の出典にする */
function withSource(out: HitBase, link: { name: string; url: string } | null | undefined): HitBase {
  if (link && isHttps(link.url) && link.name) out.source = { name: link.name, url: link.url };
  return out;
}

/** 金額を結果に入れる。0や数でないときは「0円」と出さず、代わりの言い方（none）を入れる */
function withYen(out: HitBase, yen: number | null | undefined, none: string): HitBase {
  if (typeof yen === 'number' && Number.isFinite(yen) && yen > 0) out.yen = yen;
  else out.noYen = none;
  return out;
}

/** 日付を結果に入れる（形がちがうものは入れない） */
function withDate(out: HitBase, date: string | null | undefined, role: NonNullable<HitBase['dateRole']>): HitBase {
  const d = ymdOrUndefined(date);
  if (d) {
    out.date = d;
    out.dateRole = role;
  }
  return out;
}

/** 議案のIDなら、そのまま（番号で、直接当てる：Doc.bill） */
const billId = (id: string): string | undefined => (billNo(id) ? id : undefined);

/** 文を、そのまま使う */
const same = (text: string): string => text;

/* ---------- 政策の動き ---------- */

const UPDATE_FIELDS: readonly FieldSpec[] = [
  { key: 'title', w: W.title, name: true },
  { key: 'originalTitle', w: W.name, name: true, ex: true, label: '正式な名前' },
  { key: 'ministry', w: W.meta, org: true },
  { key: 'type', w: W.meta },
  { key: 'summary', w: W.text, ex: true, label: '要約' },
  { key: 'amount', w: W.text, ex: true, label: '金額' },
  // 人が書いた、法律や案の中身（changes と、「何が変わる・だれに関係・いつから」）。どこに当たったかは、呼び方より、説明のことばで見せる。変わることの名前は、名前がぴったり同じとは数えない
  // （「ひとり親手当」は、制度の呼び方。「ひとり親の手当」を変える案より、制度を先に出す）
  { key: 'change', w: W.name, ex: true, label: '変わること' },
  { key: 'details', w: W.text, ex: true, label: '説明' },
  { key: 'aka', w: W.name, name: true, ex: true, label: 'ほかの呼び方' },
  // 2つめからの変わることの行（下）：どの動きの中身か。行の説明に出すので、抜き出さない
  { key: 'of', w: W.meta }
];

/** 1つの動きの、2つめからの変わること（予算案の中の「2人目からの、2歳児の保育料」）。1つめと、変わることが1つの動きは、動きの行に入れる */
interface ChangeOf {
  u: UpdateItem;
  c: Change;
  i: number;
}
const changeRows = (u: UpdateItem): ChangeOf[] => (u.changes ?? []).map((c, i) => ({ u, c, i })).slice(1);
/** その行の題：名前と、いくらから、いくらに（「新築マンションを、早く売ったときの税金：39%から52%に」）。長い句は付けない */
const changeTitle = (c: Change): string => (toFace(c.to).kind === 'text' ? c.name : `${c.name}：${changeSay(c)}`);
const changeValues = (c: Change | undefined, own: readonly string[] = []): FieldValue[] => [c?.name, [...(c ? changeDetails(c) : []), ...own].join(' '), c?.aka];

/**
 * 政策の動き。1つの動きに変わることが2つ以上あれば、2つめからは、それぞれ1行（行き先は「政策の動き」のページの、その行：lib/changes.ts の rowKey）。
 * 府省や種類の名前では、動きの行だけに当てる（「財務省」とさがして、予算案の中身が何行も並ばないように）。同じ点数なら新しい順（同じ日なら重要度の高い順）。人事・入札・会見などは noise の印を付ける。
 * 段階は、説明の文には書かず stage に入れる（行の印。ことばは政策の動きの行と同じ updateStage の word）。
 * 公募・意見募集の段階にあるものは、段階と締切を call に入れる（きょうの状態は、画面が日付で決める）。
 * 公募と同じ公募の、人が確かめた制度（progOf。lib/callProgram.ts の callProgram）も call に入れる（締切より前の手順の期限を言うため）。
 * AIが書いた題には ai、要約だけをAIが書いたものには aiText の印。ownerOf は、動きが属する案件（段階の印を、案件の段階の線と同じ形にする：lib/updates.ts の updateStage）。
 * いまの段階の日付が記録に無い動き（stage の undated。一覧では「成立」なのに、成立させた議決の日が記録に無い法案）の日付は、その段階の日ではないので、
 * 記録のいちばん新しい出来事の日を「最後の記録」（dateRole の last）として出す。
 * 段階と締切は、同じ件の知らせと読み合わせたもの（lib/updates.ts の twinSeen。upById は動きの一覧：政策の動きの行と同じ状態・締切・ことば）。
 * unsure は、案件のファイルがまだ届いていないか、読めなかったこと（そのあいだは、前の段階を「記録なし」と言わない：updateStage）。
 * say は、要約の言い方（載せている情報が古いとき、「いまは…審議中です」を、集めた日のことに：lib/stale.ts の asRecorded）。
 * twinNo は、同じ題の法案がほかにもあるときの、議案の番号（行に添えて、見分けられるように：lib/matters.ts）
 */
export function updatesCorpus(
  items: readonly UpdateItem[],
  progOf: (u: UpdateItem) => Program | null = () => null,
  ownerOf: (u: UpdateItem) => Matter | null = () => null,
  upById: ReadonlyMap<string, UpdateItem> = new Map(),
  unsure = false,
  say: (text: string, of: UpdateItem | Matter) => string = same,
  twinNo: (id: string) => string = () => ''
): Corpus {
  return corpus<UpdateItem | ChangeOf>(
    'updates',
    UPDATE_FIELDS,
    items.flatMap(u => [u, ...changeRows(u)]),
    x => ('c' in x ? [changeTitle(x.c), null, null, null, null, null, ...changeValues(x.c), x.u.title] : [x.title, x.originalTitle, x.ministry, typeInfo(x.type).n, say(x.summary, x), x.amount, ...changeValues(x.changes?.[0], ownDetails(x))]),
    (x, v) => {
      const u = 'c' in x ? x.u : x;
      return makeDoc(v, ymdNumber(u.date) * 1000 + Math.max(0, Math.min(999, Math.round(u.importance))), { noise: u.noise, bill: 'c' in x ? undefined : billId(u.id) ?? billId(ownerOf(u)?.id ?? '') });
    },
    x => {
      const [u, one] = 'c' in x ? [x.u, x] : [x, null];
      const t = typeInfo(u.type);
      const seen = twinSeen(u, upById).item;
      const prog = seen.stage && callKind(seen) ? progOf(seen) : null;
      const call = seen.stage && callKind(seen) ? { stage: seen.stage, ...(seen.deadline ? { deadline: seen.deadline } : {}), ...(prog ? { prog } : {}) } : null;
      const owner = ownerOf(u);
      const stage = updateStage(seen, owner, unsure);
      const out: HitBase = {
        kind: 'updates',
        id: one ? rowKey(u, one.i) : u.id,
        title: one ? changeTitle(one.c) : u.title,
        context: join([u.ministry, twinNo(u.id), one && u.title]),
        badge: { text: t.n },
        href: routeHref('updates', textArg(one ? rowKey(u, one.i) : u.id)),
        external: false,
        ...(stage ? { stage } : {}),
        ...(call ? { call } : {}),
        ...(aiTitle(u) ? { ai: true } : aiWritten(u) ? { aiText: true } : {})
      };
      const last = stage?.undated && owner ? lastRecorded(owner.events) : null;
      return withSource(last ? withDate(out, last, 'last') : withDate(out, u.date, 'event'), safeLinks(u.links)[0]);
    }
  );
}

/* ---------- 法案と予算の案件 ---------- */

const MATTER_FIELDS: readonly FieldSpec[] = [
  { key: 'title', w: W.title, name: true },
  { key: 'type', w: W.meta },
  { key: 'step', w: W.meta },
  { key: 'summary', w: W.text, ex: true, label: '要約' },
  { key: 'qa', w: W.text, ex: true, label: '説明' },
  { key: 'amount', w: W.text }
];

/**
 * 案件のいまの段階（画面と同じ決まり：lib/updates.ts の matterStage。データの cur が段階の数をはみ出していても、段階の中に収める）。
 * 審議が止まった案件は stopped も（止まった段階より先の点は、政策の動きの行・ウォッチの段階の線と同じ止まった形：components/UpdateBits.tsx の stoppedStep）。
 * いまの段階の日付が記録に無い案件は undated も（行の日付は「最後の記録」の日：mattersCorpus）。
 * 段階ごとの記録の有無（recorded。前の段階を「済み」と描くのは記録のある段階だけ：components/UpdateBits.tsx の stepForm）も、記録のある段階があれば
 */
function matterRowStage(m: Matter, upById: ReadonlyMap<string, UpdateItem>): RowStage | undefined {
  const st = matterStage(m, upById);
  return st
    ? { n: st.n, reached: st.reached, at: st.at, word: st.word, ...(st.stopped ? { stopped: true } : {}), ...(st.undated ? { undated: true } : {}), ...(st.recorded.some(Boolean) ? { recorded: st.recorded } : {}) }
    : undefined;
}

/**
 * 法案と予算の案件の行の日付と、その意味。いまの段階の日付が記録に無い案件（stage の undated）は、いちばん新しい出来事の日を「最後の記録」（last）。
 * ほかは、段階に進んだことの記録（lib/updates.ts の lastMarked）のうち、いちばん新しい出来事の日（出来事の日：event）。
 * 閣議で公布を決めた日は、印の「成立」の横に置くと成立した日に読めるので、使わない（政策の動きの行の、同じ法律の成立の日と同じ日になる）。
 * 出来事が無ければ updatedAt
 */
function matterDate(m: Matter, stage: RowStage | undefined): { date: string; role: 'event' | 'last' } {
  if (stage?.undated) return { date: lastRecorded(m.events) ?? m.updatedAt, role: 'last' };
  return { date: lastMarked(m.events) ?? m.updatedAt, role: 'event' };
}

/**
 * 案件の行き先は、ウォッチの画面（#watch/<ID>）。ウォッチしていない案件も、そこの「この案件」に開き、
 * 段階・いちばん新しい出来事・公式のページ・「ウォッチする」が見える（views/WatchView.tsx）。
 */
export function matterHref(m: Matter): { href: string; external: boolean } {
  return { href: routeHref('watch', textArg(m.id)), external: false };
}

/**
 * 法案と予算の案件。同じ点数なら、行の日付（matterDate）が新しい順。行き先は matterHref。
 * いまの段階は、説明の文には書かず stage に入れる（行の印。ことばは画面のどこでも同じ matterStage の word）。
 * いまの段階が公募・意見募集なら、その段階の動きの段階と締切を call に入れる
 * （ウォッチの案件の行と同じ lib/updates.ts の matterCall の決まり。きょうの状態は、画面が日付で決める）。
 * その動きと同じ公募の、人が確かめた制度（progOf。lib/callProgram.ts の callProgram）も call に入れる
 * （政策の動きの行と同じく、締切より前の手順の期限を言うため）。
 * 締切の日付が分からなければ、段階の名前だけ（「意見募集」。いまの状態は言わない）。
 * 題が、AIが書いた動きの題なら ai の印（lib/updates.ts の matterAiTitle）。
 * いまの段階の日付が記録に無い案件（stage の undated）の日付は、いちばん新しい出来事の日を「最後の記録」（dateRole の last）として出す。
 * ほかの案件の日付は、段階に進んだことの記録のうち、いちばん新しい出来事の日（閣議で公布を決めた日ではない：matterDate）
 */
export function mattersCorpus(
  items: readonly Matter[],
  upById: ReadonlyMap<string, UpdateItem> = new Map(),
  progOf: (u: UpdateItem) => Program | null = () => null,
  say: (text: string, of: UpdateItem | Matter) => string = same,
  twinNo: (id: string) => string = () => ''
): Corpus {
  return corpus(
    'matters',
    MATTER_FIELDS,
    items,
    m => [m.title, typeInfo(m.type).n, matterRowStage(m, upById)?.word, m.summary && say(m.summary, m), m.qa ? [m.qa.what, m.qa.who, m.qa.when] : null, m.amount],
    (m, v) => makeDoc(v, ymdNumber(matterDate(m, matterRowStage(m, upById)).date), { bill: billId(m.id) }),
    m => {
      const t = typeInfo(m.type);
      const stage = matterRowStage(m, upById);
      const callStep = !!stage && isCallStep(m.steps[stage.reached]);
      const u = callStep ? matterCallUpdate({ ...m, cur: stage?.reached ?? 0 }, upById) : null;
      const prog = u ? progOf(u) : null;
      const out: HitBase = {
        kind: 'matters',
        id: m.id,
        title: m.title,
        context: join([twinNo(m.id), m.amount]),
        badge: { text: t.n },
        ...matterHref(m),
        ...(u?.stage ? { call: { stage: u.stage, ...(u.deadline ? { deadline: u.deadline } : {}), ...(prog ? { prog } : {}) } } : {}),
        ...(matterAiTitle(m, upById) ? { ai: true } : matterAi(m, upById) ? { aiText: true } : {})
      };
      if (stage) out.stage = stage;
      const day = matterDate(m, stage);
      return withSource(withDate(out, day.date, day.role), safeLinks(m.links)[0]);
    }
  );
}

/* ---------- 制度・補助金 ---------- */

const PROGRAM_FIELDS: readonly FieldSpec[] = [
  { key: 'name', w: W.title, name: true },
  { key: 'alias', w: W.name, name: true, ex: true, label: 'Jグランツでの名前' },
  { key: 'nameNote', w: W.text, ex: true, label: '名前について' },
  { key: 'kind', w: W.meta, ex: true, label: '種類' },
  { key: 'by', w: W.meta, org: true, ex: true, label: '担当' },
  { key: 'area', w: W.meta },
  { key: 'who', w: W.text, ex: true, label: '対象' },
  { key: 'scene', w: W.text, ex: true, label: 'こんなとき' },
  { key: 'amount', w: W.text, ex: true, label: '金額' },
  { key: 'note', w: W.text, ex: true, label: '金額の説明' },
  // 「ひとり親」とさがした人には、呼び方（「ひとり親手当」）より、だれが対象かを先に抜き出す
  { key: 'aka', w: W.name, name: true, ex: true, label: 'ほかの呼び方' },
  { key: 'confirm', w: W.text, ex: true, kana: true, label: '確かめること' },
  // 「制度をさがす」の、だれ向けの一覧に出るか（「子育て世帯」「事業者・中小企業」）。「子育て」で、子育て世帯の制度が、名前に無くても見つかるように
  { key: 'aud', w: W.meta, ex: true, label: 'だれ向け' }
];
/** 制度の「確かめること」の欄の番号（カタカナのことばのときだけ見る：FieldSpec.kana） */
const PROGRAM_CONFIRM = PROGRAM_FIELDS.findIndex(f => f.key === 'confirm');

/** 人が整えた制度の受付の状態（yukue/shared/types.ts の Program.status の説明のとおり） */
const PROGRAM_STATUS: Record<Program['status'], HitBadge> = {
  open: { text: '受付中', tone: 'open' },
  soon: { text: 'これから', tone: 'soon' },
  always: { text: '通年', tone: 'open' },
  closed: { text: '受付終了', tone: 'closed' }
};

/**
 * 制度の受付の札。きょうの日付が分かるときは、締切や、先に済ませる手順の期限を過ぎた制度を「受付中」と書かない
 * （lib/find.ts の statusWord。「制度をさがす」の行と同じことば）
 */
export function programBadge(p: Program, today: string): HitBadge {
  const base = PROGRAM_STATUS[p.status] ?? { text: p.statusText };
  if (!today) return base;
  const text = statusWord(p, today);
  return text === base.text ? base : { text, tone: 'closed' };
}

type ProgramLike = { p: Program; g: JGrant | null } | { g: JGrant };

/** 対象の言い方を、1行の説明に入る長さにする（終わりの「（…）」の補足は、行き先の画面で読める） */
export const shortWho = (who: string): string => who.replace(/\s*[（(][^（）()]*[）)]\s*$/, '').trim() || who.trim();

/** 人が整えた制度は、同じ点数なら Jグランツの補助金より先。補助金どうしは締切の近い順 */
const PROGRAM_RANK = 1e9;

export interface ProgramsOptions {
  /** きょう（日本時間、YYYY-MM-DD）。受付の前の補助金に「受付前」の印を付けるのに使う */
  today?: string;
  /**
   * 人が整えた制度が、どのJグランツの補助金と同じか（同じでなければ null）。
   * 同じものは1行にまとめ、人が整えた制度の行だけを出す（Jグランツでの名前でも当たる）
   */
  grantOf?: (p: Program) => string | null;
}

/**
 * 制度（人が整えたもの）と、受付中の補助金（Jグランツ）。
 * grants は、受付の終わったものを外しておく（lib/jgrants.ts の filterJGrants）。
 * 行き先はどちらも「制度をさがす」の、その1件（#find/<制度のID か Jグランツの補助金のID>）。
 */
export function programsCorpus(programs: readonly Program[], grants: readonly JGrant[], opts: ProgramsOptions = {}): Corpus {
  const byId = new Map(grants.map(g => [g.id, g]));
  const merged = new Set<string>();
  const items: ProgramLike[] = [];
  for (const p of programs) {
    const gid = opts.grantOf?.(p) ?? null;
    const g = gid ? (byId.get(gid) ?? null) : null;
    if (g) merged.add(g.id);
    items.push({ p, g });
  }
  for (const g of grants) if (!merged.has(g.id)) items.push({ g });
  const today = opts.today ?? '';
  return corpus(
    'programs',
    PROGRAM_FIELDS,
    items,
    x =>
      'p' in x
        ? [x.p.name, x.g && x.g.title !== x.p.name ? x.g.title : null, x.p.nameNote, x.p.kind, x.p.by, '', x.p.who, x.p.scene, x.p.amt, x.p.amtNote, x.p.aka, x.p.confirm, x.p.aud.map(a => AUD[a]).join('、')]
        : [x.g.title, null, null, '補助金', '', x.g.area, x.g.employees, null, x.g.maxAmount != null ? `上限 ${fmtYen(x.g.maxAmount)}` : '', '', null, null, null],
    (x, v) => makeDoc(v, 'p' in x ? PROGRAM_RANK : x.g.end ? PROGRAM_RANK / 2 - ymdNumber(x.g.end) : 0, { kana: PROGRAM_CONFIRM }),
    x => {
      if ('p' in x) {
        // 締切より前に済ませる手順の期限がまだなら、何がいつまでかを説明の先頭に（行の左の日付は締切のまま）。
        // 「制度をさがす」の行と同じことば（lib/find.ts の cutNextText）
        const next = today ? cutoffOf(x.p, today).next : null;
        const out: HitBase = {
          kind: 'programs',
          id: x.p.id,
          title: x.p.name,
          context: join([next ? cutNextText(next, today) : '', x.p.short?.who ?? shortWho(x.p.who)]),
          amt: rowAmt(x.p),
          badge: programBadge(x.p, today),
          href: routeHref('find', textArg(x.p.id)),
          external: false
        };
        const end = x.p.deadline ?? x.g?.end;
        if (today) out.due = programDue(end ? withDeadline(x.p, end) : x.p, today);
        return withSource(withDate(out, end, 'deadline'), x.p.link);
      }
      const g = x.g;
      const out: HitBase = {
        kind: 'programs',
        id: `jgrants:${g.id}`,
        title: g.title,
        context: join(['Jグランツ', areaLabel(g.area)]),
        amt: g.maxAmount != null ? `上限 ${fmtYen(g.maxAmount)}` : '',
        badge: today && g.start && g.start > today ? { text: '受付前', tone: 'soon' } : { text: '受付中', tone: 'open' },
        href: routeHref('find', textArg(g.id)),
        external: false
      };
      const due = today ? grantDue(g, today) : null;
      if (due) out.due = due;
      return withSource(withDate(out, g.end, 'deadline'), { name: 'Jグランツ', url: g.url });
    }
  );
}

/* ---------- 予算の項目 ---------- */

const BUDGET_FIELDS: readonly FieldSpec[] = [
  { key: 'name', w: W.title, name: true },
  { key: 'names', w: W.name, name: true, ex: true, label: '正式な名前・別名' },
  { key: 'group', w: W.meta },
  { key: 'desc', w: W.text, ex: true, label: '説明' }
];

interface BudgetRow {
  id: string;
  name: string;
  names: readonly string[];
  group: string;
  context: string;
  desc: string;
  /** 兆円（0.01兆円に丸めた値） */
  v: number;
  /** 公表の正確な金額（億円）。画面に出す金額・並べ方・棒は、これから（lib/format.ts の choOf・amountParts） */
  exact?: { oku: number } | null;
  /** 金額の出典（BudgetFile.sources の id） */
  src?: string;
}

/** 予算の項目の行（財源、使いみち、使いみちの内訳の順）。消費税の説明の税率は、画面の日の率で */
function budgetRows(budget: BudgetFile, today: string): BudgetRow[] {
  const rows: BudgetRow[] = [];
  for (const s of budget.src) {
    const names = [s.short ?? '', ...(s.alias ?? [])].filter(n => n && n !== s.name);
    rows.push({ id: s.id, name: s.name, names, group: s.tax ? '財源 税' : '財源', context: s.tax ? '財源（税）' : '財源', desc: vatDescOn(s.desc, today) + (s.rule?.text ?? ''), v: s.v, exact: s.exact });
  }
  for (const u of budget.use) {
    const names = [u.short ?? '', u.long].filter(n => n && n !== u.name);
    rows.push({ id: u.id, name: u.name, names, group: '使いみち', context: join(['使いみち', u.long !== u.name ? u.long : '']), desc: u.desc, v: u.v, exact: u.exact, src: u.src });
  }
  for (const u of budget.use) {
    for (const d of u.drill?.items ?? []) {
      const cats = (d.cats ?? []).filter(c => c && c !== d.name);
      rows.push({ id: d.id, name: d.name, names: cats, group: u.name, context: join([`${u.name}の内訳`, cats.join('、')]), desc: d.desc, v: d.v, exact: d.exact, src: d.src ?? u.src });
    }
  }
  return rows;
}

/**
 * 予算の項目（財源、使いみち、使いみちの内訳）。同じ点数なら金額の大きい順。行き先は、お金の流れのその項目（#flow/<ID>）。
 * 金額は公表の正確な金額から：並べ方と棒は choOf、画面の文字は amountParts（お金の流れと同じ決まり。0.01兆円に丸めた v から億円を出すと、公表とずれる）
 */
export function budgetCorpus(budget: BudgetFile, today = ''): Corpus {
  // 出典は https のものだけ。財源（src）には出典の印がないので付けない。名前の終わりの「（閣議決定の日など）」は、出典の行では外す
  const sources = new Map((budget.sources ?? []).filter(s => isHttps(s.url)).map(s => [s.id, { name: s.name.replace(/\s*（[^（）]*）$/, '') || s.name, url: s.url }]));
  return corpus(
    'budget',
    BUDGET_FIELDS,
    budgetRows(budget, today),
    r => [r.name, r.names, r.group, r.desc],
    (r, v) => makeDoc(v, choOf(r) * 1e12),
    r => {
      const out: HitBase = {
        kind: 'budget',
        id: r.id,
        title: r.name,
        context: r.context,
        href: routeHref('flow', textArg(r.id)),
        external: false
      };
      withYen(out, choOf(r) * 1e12, '金額なし');
      if (out.yen !== undefined) out.amount = amountParts(r);
      return withSource(out, r.src ? sources.get(r.src) : undefined);
    }
  );
}

/* ---------- 事業（行政事業レビュー） ---------- */

const PROJECT_FIELDS: readonly FieldSpec[] = [
  { key: 'name', w: W.title, name: true },
  { key: 'ministry', w: W.meta, org: true },
  { key: 'category', w: W.meta }
];

/**
 * 事業。同じ点数なら当初予算の大きい順。6桁の事業IDでも直接当たる。
 * 今年度の当初予算が0の事業（補正予算などで手当てされるもの、終わった事業など）は、「0円」ではなく「当初予算なし」と出す
 */
export const projectsCorpus = cached((index: RsIndexFile): Corpus => {
  const ministry = new Map(index.ministries.map(m => [m.id, m.name]));
  // 形のおかしい項目は、場所を空けるために ID が空になっている。それは外す
  const items = index.projects.filter(p => p.id && p.n);
  return corpus(
    'projects',
    PROJECT_FIELDS,
    items,
    p => [p.n, ministry.get(p.m) ?? '', p.c],
    (p, v) => makeDoc(v, p.b, { code: p.id }),
    p =>
      withYen(
        {
          kind: 'projects',
          id: p.id,
          title: p.n,
          context: join([ministry.get(p.m), p.c]),
          href: routeHref('project', textArg(p.id)),
          external: false
        },
        p.b,
        '当初予算なし'
      )
  );
});

/* ---------- 支出先 ---------- */

const PAYEE_FIELDS: readonly FieldSpec[] = [{ key: 'name', w: W.title, name: true }];

/** 支出先（法人）。同じ点数なら支出額の合計の大きい順。13桁の法人番号でも直接当たる。支出額が書かれていない支出先は「金額の記載なし」 */
export const payeesCorpus = cached((file: RsPayeesFile): Corpus =>
  corpus(
    'payees',
    PAYEE_FIELDS,
    file.items,
    c => [c.n],
    (c, v) => makeDoc(v, c.a, { code: c.id }),
    c =>
      withYen(
        {
          kind: 'payees',
          id: c.id,
          title: c.n,
          // k は、レビューシートの支出先の表に出てくる回数（同じ事業の中で何度も出ることがある）
          context: join([`法人番号 ${c.id}`, c.k > 0 ? `シートに ${c.k.toLocaleString('ja-JP')}回` : '']),
          href: routeHref('payee', textArg(c.id)),
          external: false
        },
        c.a,
        '金額の記載なし'
      )
  )
);

/* ---------- 国のデータの目録（e-Govデータポータル） ---------- */

const DATASET_FIELDS: readonly FieldSpec[] = [
  { key: 'title', w: W.title, name: true },
  { key: 'org', w: W.meta, org: true },
  { key: 'formats', w: W.meta }
];

/** データセットのページ（yukue/shared/types.ts の CatalogItem.id の説明にある形） */
export const datasetUrl = (id: string): string => `https://data.e-gov.go.jp/data/dataset/${encodeURIComponent(id)}`;

/** 国のデータの目録。同じ点数なら更新日の新しい順。行き先は、e-Govデータポータルのそのデータセットのページ（新しいタブ） */
export const datasetsCorpus = cached((file: CatalogFile): Corpus => {
  const org = new Map(file.orgs.map(o => [o.id, o.name]));
  return corpus(
    'datasets',
    DATASET_FIELDS,
    file.items,
    d => [d.t, org.get(d.o) ?? '', d.f],
    (d, v) => makeDoc(v, ymdNumber(d.m)),
    d =>
      withDate(
        {
          kind: 'datasets',
          id: d.id,
          title: d.t,
          context: join([org.get(d.o), d.f.join('・')]),
          href: datasetUrl(d.id),
          external: true
        },
        d.m,
        'updated'
      )
  );
});

/* ---------- 画面のデータから、すぐにさがせる4種類を作る ---------- */

/**
 * 画面を開いたときに手元にある4種類（政策の動き・法案と予算の案件・制度と補助金・予算の項目）。
 * 補助金は、受付の終わったものを外す。人が整えた制度と同じ補助金は、ウォッチと同じ決まり（lib/watch.ts の索引）で1行にまとめる。
 */
export function modelCorpora(
  model: Pick<Model, 'updates' | 'upById' | 'matters' | 'programs' | 'budget' | 'data' | 'watchIndex' | 'recordedAt'> & Partial<Pick<Model, 'matterOf' | 'twinNo'>>,
  today: string
): Corpora {
  const grants = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today);
  const grantOf = (p: Program): string | null => {
    const key = canonicalKey(model.watchIndex, programKey(p.id));
    return key.startsWith('jg:') ? key.slice(3) : null;
  };
  const say = (text: string, of: UpdateItem | Matter): string => asRecorded(text, model.recordedAt(of), today);
  return {
    updates: updatesCorpus(model.updates, u => callProgram(u, model), u => model.matterOf?.(u.id) ?? null, model.upById, fileUnsure(model.data, 'matters') !== null, say, model.twinNo),
    matters: mattersCorpus(model.matters, model.upById, u => callProgram(u, model), say, model.twinNo),
    programs: programsCorpus(model.programs, grants, { today, grantOf }),
    budget: budgetCorpus(model.budget, today)
  };
}

/* ---------- 大きなデータを読みはじめる前の件数 ---------- */

/** 大きなデータ（事業・支出先・国のデータの目録）を読みはじめる前の、3種類のタイルの状態と件数 */
export type HeldTiles = Record<'projects' | 'payees' | 'datasets', { state: SourceState; n: number | null }>;

/**
 * 大きなデータを読みはじめる前の件数は、収集の記録（runs/datasets.json）の手元の件数（data/runs.ts の heldCount。ホームの「事業と支出先」と同じ数）。
 * 記録を読んでいる間は「読み込み中」、記録が読めない・件数が書かれていないときは、件数の所を「—」にする
 * （大きなデータを読めないとは、まだ分からないので言わない）
 */
export function heldTiles(run: Lazy<RunReport>): HeldTiles {
  const one = (id: string, key: HeldKey): { state: SourceState; n: number | null } => {
    if (run.status === 'loading') return { state: 'loading', n: null };
    if (run.status === 'error') return { state: 'ready', n: null };
    return { state: 'ready', n: heldCount(run.value.sources.find(s => s.id === id), key) };
  };
  return { projects: one(RS_SOURCE_ID, 'projects'), payees: one(RS_SOURCE_ID, 'payees'), datasets: one(CATALOG_SOURCE_ID, 'datasets') };
}
