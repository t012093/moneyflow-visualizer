/**
 * 申請の準備の中身（対象を確かめる・書類をそろえる）と、制度の行のいちばん右のボタン。
 * 制度をさがす・マイページ・ウォッチ・申請の準備のどこでも、同じ数・同じことばになるように、ここで1度だけ決める。どれも純粋な関数。
 * 記録の形は apply.ts（AppRecord）。印（checks）の名前は、書類は制度のデータの needs の id、対象の確認は「c:」と文そのもの
 * （並びの番号にすると、データの文が増えたり変わったりしたとき、別の文に印が付いてしまう。文が変われば、確かめ直してもらう）。
 */
import type { MatchLevel } from '../content.ts';
import type { Program, ProgramApply } from '../types.ts';
import { hasDraft, type AppRecord } from './apply.ts';
import { countPlaceholders, type DraftSpec } from './draft.ts';
import { shortName } from './due.ts';
import { isCutPast, isOver, type Dated } from './find.ts';
import { pieces } from './format.ts';
import { confirmFor } from './match.ts';
import type { Profile } from './profile.ts';
import { readCond, type Condition } from './watch.ts';

type Need = ProgramApply['needs'][number];

/** 書類が、だれのためのものか：all だれでも／some あてはまる人だけ／corp 法人だけ／sole 個人事業主だけ */
export type NeedFor = 'all' | 'some' | 'corp' | 'sole';

/**
 * 書類の名前のかっこ書きから、だれのためのものか。データの言い方は決まっている：
 *   「…（法人）」「…（個人事業主）」          … その事業の形の人だけ。「…（個人）か、…（法人）」は、どちらの人にも要る
 *   「…（該当する人だけ）」「…（作っている場合）」「…（日本国籍以外の方）」など … あてはまる人だけ
 */
export function needFor(n: Pick<Need, 'name' | 'note'>): NeedFor {
  if (/（法人）$/.test(n.name) && !/（個人）か/.test(n.name)) return 'corp';
  if (/（個人事業主）$/.test(n.name)) return 'sole';
  if (/(?:だけ|場合|した人|以外の方|必要な事業)）$/.test(n.name) || /^[^。]*場合。$/.test(n.note)) return 'some';
  return 'all';
}

/**
 * その人に出す書類の名前。その形の人にだけ出す書類は、分かりきったかっこ書き（「（法人）」）を外す。
 * 「開業届の写し（個人）か、履歴事項全部証明書（法人）」は、事業の形が分かれば、その人のほうだけ
 */
export function needName(name: string, form: 'corp' | 'sole' | null): string {
  if (!form) return name;
  const two = /^(.+?)（個人）か、(.+)（法人）$/.exec(name);
  if (two) return form === 'sole' ? two[1]! : two[2]!;
  return name.replace(form === 'sole' ? /（個人事業主）$/ : /（法人）$/, '');
}

/** 事業の形（法人か個人事業主か）。設定から分からなければ null（書類を分けない） */
export function prepForm(pf: Pick<Profile, 'kind' | 'bform' | 'oform'>): 'corp' | 'sole' | null {
  if (pf.kind === 'biz') return pf.bform === '' ? null : pf.bform === 'sole' ? 'sole' : 'corp';
  // 任意団体は、法人ではない
  if (pf.kind === 'npo') return pf.oform === 'npo' || pf.oform === 'assoc' ? 'corp' : null;
  return null;
}

export interface PrepItem {
  /** 記録（AppRecord.checks）の名前 */
  key: string;
  name: string;
  note: string;
  on: boolean;
}

/**
 * 次にすること：対象の確認の1つ・書類の1つ・下書き・提出。提出した・受付が終わったときは null。
 * holes は、作った下書きに、まだ書き足すところの数（まだ作っていなければ 0）
 */
export type PrepNext = { at: 'check' | 'need'; item: PrepItem } | { at: 'draft'; holes: number } | { at: 'submit' } | null;

export interface Prep {
  form: 'corp' | 'sole' | null;
  /** 対象を確かめる：この設定の人が、自分で確かめること */
  checks: PrepItem[];
  /** 書類をそろえる：この人に要るもの */
  needs: PrepItem[];
  /** あてはまる人だけ、いるもの（数えない。事業の形が分からないときは、法人だけ・個人事業主だけのものも、名前のまま、ここ） */
  some: PrepItem[];
  /** 設定の事業の形がちがうので、出していないもの */
  other: PrepItem[];
  /** 印の数 */
  checked: number;
  ready: number;
  next: PrepNext;
}

/** 作った下書きの、まだ書き足していない所の数：【要記入】と、空の欄（1つの欄で1か所）。下書きがまだなら 0 */
export const holesOf = (spec: DraftSpec | null | undefined, rec: AppRecord | undefined): number =>
  spec && rec && hasDraft(spec, rec) ? spec.parts.reduce((n, x) => n + (rec.draft[x.id]?.trim() ? countPlaceholders([rec.draft[x.id] ?? '']) : 1), 0) : 0;

/** 対象の確認の印の名前 */
export const checkKey = (text: string): string => `c:${text}`;

export function prepOf(p: Pick<Program, 'apply' | 'confirm' | 'status' | 'deadline' | 'timeUp'>, pf: Profile, rec: AppRecord | undefined, today: string): Prep {
  const on = (key: string): boolean => rec?.checks[key] === true;
  const form = prepForm(pf);
  const checks = confirmFor(p, pf).map(name => ({ key: checkKey(name), name, note: '', on: on(checkKey(name)) }));
  const out: Pick<Prep, 'needs' | 'some' | 'other'> = { needs: [], some: [], other: [] };
  for (const n of p.apply?.needs ?? []) {
    const f = needFor(n);
    const mine = f === form;
    const item = { key: n.id, name: f === 'all' || mine ? needName(n.name, form) : n.name, note: n.note, on: on(n.id) };
    (f === 'all' || mine ? out.needs : f === 'some' || !form ? out.some : out.other).push(item);
  }
  const over = isOver(p, today);
  const c = checks.find(x => !x.on);
  const n = out.needs.find(x => !x.on);
  const draft = p.apply?.draft;
  const holes = holesOf(draft, rec);
  const toDraft = !!draft && (holes > 0 || !(rec && hasDraft(draft, rec)));
  const next: PrepNext = over || rec?.done ? null : c ? { at: 'check', item: c } : n ? { at: 'need', item: n } : toDraft ? { at: 'draft', holes } : { at: 'submit' };
  return { form, checks, ...out, checked: checks.filter(x => x.on).length, ready: out.needs.filter(x => x.on).length, next };
}

/** ものの数え方：9つまでは「つ」、10からは「個」 */
export const tsu = pieces;

/** 節の見出しの下の1行：「3つとも、すみました」「すみました」「4つのうち2つ」「4つあります」 */
export const prepCount = (done: number, all: number): string =>
  done >= all ? (all > 1 ? `${tsu(all)}とも、すみました` : 'すみました') : done ? `${tsu(all)}のうち${tsu(done)}` : `${tsu(all)}あります`;

/** 行の中の進みぐあい：書類があれば書類、無ければ、対象かどうか確かめること。どちらも無ければ null。end は、数のあとのことば（電話の幅では出さない） */
export function prepProgress(x: Pick<Prep, 'checks' | 'needs' | 'checked' | 'ready'>): { done: number; all: number; text: string; end: string } | null {
  const [what, done, all, end] = x.needs.length ? ['書類', x.ready, x.needs.length, 'そろいました'] : ['確かめること', x.checked, x.checks.length, 'すみました'];
  if (!all) return null;
  if (done && done < all) return { done, all, text: `${what}は、${tsu(all)}のうち${tsu(done)}`, end: `${end}。` };
  return { done, all, text: `${what}は、${done ? end : `${tsu(all)}あります`}。`, end: '' };
}

/** 次にすることの1文。書類は、名前のかっこ書きを外して短く */
export function prepNextText(next: PrepNext): string {
  if (!next) return '';
  if (next.at === 'check') return '次は、対象になるかを確かめます。';
  if (next.at === 'need') return `次の書類は、${next.item.name.replace(/（[^（）]*）$/, '')}です。`;
  if (next.at === 'draft') return next.holes ? `下書きに、書き足すところが${next.holes}か所あります。` : '次は、下書きを作ります。';
  return 'ぜんぶ終わりました。あとは、提出するだけです。';
}

/* ---------- 行のボタン ---------- */

export interface ProgAct {
  /**
   * open：申請の準備を始める・続ける（記録ができる）／look：申請の準備を開くだけ（確かめるために見る人に、準備しているとは言わない。記録は、
   * はじめの印か答えでできる）／site：公式ページを開く（準備の中身がデータに無い制度）／
   * wait：次の回を待つ（受付が終わった制度。ウォッチの待ち受けに入れる）
   */
  do: 'open' | 'look' | 'site' | 'wait';
  label: string;
  /** 塗りのボタンか。塗りは、申請へ進むときだけ（どの行も塗りだと、どれを押すとよいか分からない） */
  fill: boolean;
}

/**
 * 制度の行の、いちばん右のボタン（1つの行に1つ）。rec は申請の準備の記録。lv は設定とくらべた段階（設定がまだなら無し）。
 * chosen は、読む人がもう選んだもの（締切をウォッチしている・準備している）の一覧で、段階を見ずに申請へ進めるとき
 */
export function progAct(p: Dated & Pick<Program, 'apply'>, rec: AppRecord | undefined, today: string, opt: { lv?: MatchLevel | null; chosen?: boolean } = {}): ProgAct {
  const over = isOver(p, today);
  if (rec && (rec.done || over)) return { do: 'open', label: '記録を見る', fill: false };
  if (over) return { do: 'wait', label: '次の回を待つ', fill: false };
  if (!p.apply) return { do: 'site', label: '公式ページを開く', fill: false };
  if (rec) return { do: 'open', label: '準備を続ける', fill: true };
  // 先に済ませる手順の期限を過ぎた（依頼を済ませた人だけが申請できる）
  if (isCutPast(p, today)) return { do: 'open', label: '申請の準備をする（依頼済みの人）', fill: false };
  if (!opt.chosen && opt.lv && opt.lv !== 'high') return { do: 'look', label: '条件を確かめる', fill: false };
  return { do: 'open', label: '申請の準備をする', fill: !!opt.chosen || opt.lv === 'high' };
}

/** 回・コース・年度を外した名前（「小規模事業者持続化補助金（創業型）第4回」→「小規模事業者持続化補助金」） */
export const bareName = (s: string): string =>
  s
    .replace(/第\d+回$/, '')
    .replace(/（[^（）]*）$/, '')
    .replace(/\d{4}$/, '')
    .trim() || s;

/**
 * 「次の回を待つ」で、待ち受けに入れることば：短い名前から、回・コースのかっこ書きを外したもの
 * （「持続化補助金（創業型）」も「持続化補助金（一般型）」も「持続化補助金」。次の回の名前は、まだ分からないので）。
 * 待ち受けは題のことばで合わせるので、正式な名前に無い言いかえ（「高校の就学支援金」）なら、正式な名前のほう
 */
export function waitWords(p: Pick<Program, 'name' | 'short'>): string {
  const s = bareName(shortName(p));
  return p.name.normalize('NFKC').includes(s.normalize('NFKC')) ? s : bareName(p.name);
}

/**
 * 「次の回を待つ」で足す待ち受け。地域は、マイページの都道府県。マイページの立場は入れない：制度の名前で待つので、
 * 「事業者の設定」で見ていても、だれ向けかの書かれていない公募を、後ろに回さない
 */
export const waitCond = (p: Pick<Program, 'name' | 'short'>, pref: string): Condition => readCond(waitWords(p), { kind: '', pref });
