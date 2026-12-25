/**
 * かんたん応答（chat/local.ts）の、受付中の補助金（Jグランツ）を、ことばと都道府県でさがすところ（「太陽光の補助金は？」「東京都の補助金は？」）。
 * 数も並びも、「制度をさがす」の「受付中の補助金」で同じことばと地域をえらんだ一覧と同じ（lib/jgrants.ts の filterJGrants）。
 * 当てるのは、補助金の名前だけ（Jグランツから集めているのは、名前・受付の期間・地域・上限額で、説明の文は無い）。答えでも「名前に「…」とある」と言う
 */
import { PREFS } from '../content.ts';
import { fileUnsure } from '../data/fileState.ts';
import { dayText } from '../lib/dates.ts';
import { grantAmt } from '../lib/grantRow.ts';
import { areaLabel, filterJGrants, nearArea } from '../lib/jgrants.ts';
import { isHttps } from '../lib/updates.ts';
import { deadlinePhrase, deadlineTile, jgrantKey } from '../lib/watch.ts';
import type { JGrant, SourceLink } from '../types.ts';
import { grantsSay } from './asOf.ts';
import { clipChars } from './request.ts';
import type { ChatContext, ReplyAction } from './types.ts';

/** 「東京」「東京都」→「東京都」。都道府県の名前でなければ '' */
export const prefOf = (w: string): string => PREFS.find(p => p === w || (p !== '北海道' && p.slice(0, -1) === w)) ?? '';

/** 「大阪府堺市」のはじめの「大阪府」。なければ '' */
export const prefAt = (w: string): string => PREFS.find(p => p !== w && w.startsWith(p)) ?? '';
/** 「大阪府堺市」→「堺市」。都道府県の名前だけなら、そのまま */
export const withoutPref = (w: string): string => w.slice(prefAt(w).length);

/** ふだんのことばと、補助金の名前に書かれることば */
const SAME: Readonly<Record<string, string>> = {
  EV: '電気自動車',
  ソーラー: '太陽光',
  ソーラーパネル: '太陽光',
  太陽光パネル: '太陽光',
  太陽光発電: '太陽光',
  障がい者: '障害者',
  省エネルギー: '省エネ',
  漁業: '水産',
  漁師: '水産'
};
/** 話題のことばの終わりにつく、広いことば。そのままでは名前に無いとき、外してさがす（「省エネ設備」→「省エネ」、「観光業」→「観光」） */
const TAIL = /(?:設備|機器|装置|工事|導入|対策|事業者?|関連|関係|産業|業界|分野|業者|業|者|施設|向け|用)$/;

/** 話題のことばにつづけて書く、補助金のことば（「省エネ補助金」「東京都補助金」）。「給付金」「交付金」は、べつの制度の名前なので外さない */
const GRANT_NOUN = /(?:補助|助成|支援)金?$|奨励金$/;

/** 話題のことば（「大阪 観光」）を、1つずつに分ける。英字のことばどうしは、ひとつの名前（「Go To」） */
export const topicParts = (topic: string): string[] => topic.split(/ (?![A-Za-z])|(?<![A-Za-z]) /).filter(Boolean);

export interface GrantsFound {
  /** 質問のことば（都道府県を除く）。都道府県だけを言っていれば空 */
  said: readonly string[];
  /** さがしたことば（空白で区切る）。補助金の名前の書き方に直したり、終わりの広いことばを外したりしたもの */
  words: string;
  /** 言っていた都道府県（「東京都」）。なければ '' */
  pref: string;
  /** 「さがす」の画面でさがすことば（打ったままの都道府県と、said） */
  seek: string;
  /** 締切の近い順。都道府県を言っていれば、全国が対象のものも入る */
  list: JGrant[];
}

/** 3字までのカタカナのことばが、長いカタカナ語の一部にだけ当たっているか（「レジ」が「レジリエンス強化」だけに）。「シャトルバス」の「バス」のように、終わりにあれば、そのもの */
const partOnly = (w: string, list: readonly JGrant[]): boolean =>
  /^[\p{Script=Katakana}ー]{1,3}$/u.test(w) && !list.some(g => new RegExp(`${w}(?![\\p{Script=Katakana}ー])`, 'u').test(g.title));

/**
 * 話題のことば（「大阪 観光」）で、受付中の補助金をさがす。まだ届いていない・読めなかったとき、1字のことば（「車」「農」。ほかのことばの一部に当たる）は null。
 * そのことばで当たらなければ、終わりの広いことばを外して。words は、当たったことば
 */
export function findGrants(topic: string, ctx: ChatContext): GrantsFound | null {
  if (fileUnsure(ctx.model.data, 'jgrants')) return null;
  // 「大阪府堺市」は、「大阪府」と「堺市」
  const parts = topicParts(topic).map(w => ({ w: withoutPref(w), pref: prefOf(w) || prefAt(w) }));
  const pref = parts.map(x => x.pref).find(Boolean) ?? '';
  // 「省エネ補助金」は、その名前のもの（一覧の制度も。「持続化補助金」）が無ければ「省エネ」。「東京都補助金」は、都道府県だけを言っている
  const named = (w: string): boolean => listOf(w, '', ctx).length > 0 || ctx.model.programs.some(p => [p.name, ...(p.aka ?? [])].some(n => n.includes(w)));
  const bare = (w: string): string => {
    const cut = w.replace(GRANT_NOUN, '');
    return [...cut].length > 1 && !named(w) ? cut : w;
  };
  const said = parts.map(x => x.w).filter(w => !prefOf(w) && w.replace(GRANT_NOUN, '')).map(bare);
  const seek = [...parts.map(x => x.w).filter(prefOf), ...said].join(' ');
  let terms = said.map(w => SAME[w.normalize('NFKC')] ?? w);
  if (terms.some(w => [...w].length < 2)) return null;
  const search = (): GrantsFound => {
    const list = listOf(terms.join(' '), pref && nearArea(pref), ctx);
    return { said, words: terms.join(' '), pref, seek, list: terms.some(w => partOnly(w, list)) ? [] : list };
  };
  const own = search();
  for (let f = own; ; f = search()) {
    if (f.list.length) return f;
    const next = terms.map(w => {
      const cut = w.replace(TAIL, '');
      return [...cut].length > 1 ? (SAME[cut] ?? cut) : w;
    });
    if (next.join(' ') === terms.join(' ')) return own;
    terms = next;
  }
}

/** 「京都府」→「京都」。補助金の名前では「京都市…」のように書かれる */
export const prefShort = (pref: string): string => (pref === '北海道' ? pref : pref.slice(0, -1));

/** 対象の地域か名前に、その都道府県が書いてあるもの（対象の地域が全国でも、「京都市企業立地促進制度補助金」のように、名前で分かるものがある）。締切の近い順 */
export function ownGrants(pref: string, ctx: ChatContext): JGrant[] {
  const own = new Set(listOf('', pref, ctx).map(g => g.id));
  // 「東京都」の中の「京都」は、京都ではない
  const name = new RegExp(`(?<!東)${prefShort(pref)}`);
  return listOf('', nearArea(pref), ctx).filter(g => own.has(g.id) || name.test(g.title));
}

const listOf = (query: string, area: string, { model, today }: ChatContext): JGrant[] => filterJGrants(model.data.jgrants.items, { query, area }, today);

/** 同じことばと地域で絞った一覧を開くボタン */
export const grantsAct = (words: string, pref = ''): ReplyAction => ({
  label: words ? `受付中の補助金を「${clipChars(words, 24)}」${pref ? `（${pref}）` : ''}でしぼって表示` : `${pref}の受付中の補助金を表示`,
  run: { kind: 'programs', aud: 'jgrants', ...(words ? { query: words } : {}), ...(pref ? { area: nearArea(pref) } : {}) }
});

/** 名前に words のどれかがある受付中の補助金の数と、その一覧のボタン。はじめに当たったことばで。pref を言っていれば、その都道府県か全国が対象のもの。無ければ null */
export function grantNote(words: readonly string[], ctx: ChatContext, pref = ''): { word: string; n: number; act: ReplyAction } | null {
  for (const w of words) {
    const f = findGrants(pref ? `${pref} ${w}` : w, ctx);
    if (f?.words && f.list.length) return { word: f.words, n: f.list.length, act: grantsAct(f.words, pref) };
  }
  return null;
}

/** 都道府県か全国が対象の受付中の補助金の数と、その一覧のボタン。まだ届いていない・読めなかったときは null */
export function prefNote(pref: string, ctx: ChatContext): { line: string; act: ReplyAction } | null {
  const n = pref ? findGrants(pref, ctx)?.list.length : 0;
  return n ? { line: grantsSay(ctx, `${pref}か全国が対象のものは${n}件です。`), act: grantsAct('', pref) } : null;
}

/** 並べる数。残りは、ボタンで開く一覧で */
const MAX = 5;

/** 「・名前（東京都・上限500万円）：1月31日（土）まで（あと37日）」 */
function grantLine(g: JGrant, { model, today }: ChatContext): string {
  const facts = [areaLabel(g.area), grantAmt(g)].filter(Boolean).join('・');
  const due = g.end ? deadlinePhrase(deadlineTile(model.watchIndex, { key: jgrantKey(g.id), title: g.title, date: g.end }, today), today) : '締切の記載なし';
  const from = g.start && g.start > today ? `。受付は${dayText(g.start, today)}から` : '';
  return `・${clipChars(g.title, 80)}${facts ? `（${facts}）` : ''}：${due}${from}`;
}

export const grantLines = (list: readonly JGrant[], ctx: ChatContext): string[] => [
  ...list.slice(0, MAX).map(g => grantLine(g, ctx)),
  ...(list.length > MAX ? [`ほかに${list.length - MAX}件あります。`] : [])
];

/** 並べた補助金の公式ページ */
export const grantLinks = (list: readonly JGrant[]): SourceLink[] => list.slice(0, MAX).flatMap(g => (isHttps(g.url) ? [{ name: clipChars(g.title, 60), url: g.url }] : []));

/** だれ向けかの1文（名前だけでは、対象が分からない） */
export const GRANT_WHO = 'Jグランツの補助金は、おもに事業者や団体向けです。だれが対象かは、それぞれの公式ページで確かめてください。';
