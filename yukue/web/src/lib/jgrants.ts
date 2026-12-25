/**
 * Jグランツの「受付中の補助金」の絞り込みと並べ方。1件の補助金が、きょうどうなっているか（jgrantPhase）は、ここだけで決める。
 * 一覧（filterJGrants）・受付の札（jgrantStatus）・「受付中の補助金 N件」の数（どれも isListedGrant。lib/home.ts の grantCounts、
 * このサイトについて・さがすの数は filterJGrants の件数）は、どれもこれを使う。
 * 同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram で引く。prog）を渡すと、受付の札（jgrantStatus）は、その制度の、
 * 締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）も、制度のカードと同じ決まり（lib/find.ts）で読む。
 * 並べて数えるもの（isListedGrant）は、制度を見ずに、Jグランツの受付の日付だけで決める（AIのサーバーと、どの画面の数もそろう）。
 */
import { PREFS } from '../content.ts';
import type { JGrant, Program } from '../types.ts';
import { dayText, farDeadline, untilLabel } from './dates.ts';
import { isCutPast, isOver, statusWord } from './find.ts';
import { normalizeText } from './updates.ts';

/** 補助金と同じ公募の、人が確かめた制度のうち、きょうの状態を読むところ（無ければ null） */
export type GrantProgram = Pick<Program, 'status' | 'deadline' | 'cutoffs'>;

/** 対象地域は「東京都 / 神奈川県」のように並ぶことがあるので、1つずつに分ける */
export function areaParts(area: string | null | undefined): string[] {
  return (area ?? '')
    .split(/[/／、,，]/)
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * 対象地域の記録に出てくる、地域の名前。収集システムは、いくつもの地域を「東京都・神奈川県」「北海道・宮城県・茨城県など15地域」と書く
 * （5つ以上は、はじめの3つの名前だけが残る）ので、都道府県が並んだものは1つずつに分ける。「関東・甲信越地方」のような1つの名前は、そのまま。
 * 地域で絞るとき（filterJGrants・jgrantAreas）と、地域で聞かれたときの答え（chat/grantTopic.ts）が使う
 */
export function areaNames(area: string | null | undefined): string[] {
  return areaParts(area).flatMap(part => {
    const names = part.replace(/など\d+地域$/, '').split('・');
    return names.every(n => PREFS.includes(n)) ? names : [part];
  });
}

/**
 * 対象地域を短く書く。地域がたくさん並ぶ補助金があるので（47都道府県を並べたものもある）、
 * 「全国」を含めば「全国」、多いときは max 件までを並べて「ほかN地域」とする。
 */
export function areaLabel(area: string | null | undefined, max = 2): string {
  const parts = areaParts(area);
  if (!parts.length) return '';
  if (parts.includes('全国')) return '全国';
  if (parts.length <= max) return parts.join('、');
  return `${parts.slice(0, max).join('、')}、ほか${parts.length - max}地域`;
}

/** データに出てくる地域の一覧。「全国」、都道府県（北から）、それ以外の順 */
export function jgrantAreas(items: readonly JGrant[]): string[] {
  const set = new Set<string>();
  for (const g of items) for (const a of areaNames(g.area)) set.add(a);
  const rank = (a: string): number => {
    if (a === '全国') return -1;
    const i = PREFS.indexOf(a);
    return i >= 0 ? i : PREFS.length;
  };
  return [...set].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'ja'));
}

/**
 * 補助金の、きょうの状態。
 *   procedure：新しい申請を受け付けていない窓口。採択のあとの手続き（交付申請・実績報告など）、公募が終わった補助金の窓口、
 *              練習用など（JGrant.procedure。収集システムが付ける）。Jグランツには受付中の日付で載っているが、
 *              補助金として数えない・並べない（AIのサーバーの jgrantIsCall と同じ決まり）
 *   closed：締切を過ぎた（締切の日の終わりまでは受付中）。同じ公募の、人が確かめた制度が受付を終えていれば、それも
 *   held：同じ公募の、人が確かめた制度（prog）の、締切より前に済ませる手順の期限を過ぎた。すでに済ませた人だけが申請できる
 *         （制度のカードの「依頼済みの人だけ」。lib/find.ts の isCutPast）。札は制度と同じことばにする（jgrantStatus）
 *   soon：受付の始まる前／open：受付中
 */
export type JGrantPhase = 'procedure' | 'closed' | 'held' | 'soon' | 'open';

export function jgrantPhase(g: Pick<JGrant, 'start' | 'end' | 'procedure'>, today: string, prog?: GrantProgram | null): JGrantPhase {
  if (g.procedure) return 'procedure';
  if (g.end && g.end < today) return 'closed';
  if (prog && isOver(prog, today)) return 'closed';
  if (prog && isCutPast(prog, today)) return 'held';
  if (g.start && g.start > today) return 'soon';
  return 'open';
}

/**
 * 「受付中の補助金」として並べ、数えるもの：新しく申し込む公募で、締切を過ぎていないもの（受付の始まる前のものも入れる。一覧では「受付前」の札）。
 * 一覧（filterJGrants）と、ホーム・このサイトについて・さがすの数は、どれもこれで数える。AIのサーバーの決まり
 * （yukue/server/src/tools.ts の jgrantIsCall と jgrantNotClosed）と同じなので、画面とAIの答えの数がそろう。
 * 同じ公募の制度の手順の期限を過ぎたもの（held）も、Jグランツでは受付中なので、ここでは数える（札は jgrantStatus で制度と同じことば）
 */
export const isListedGrant = (g: Pick<JGrant, 'start' | 'end' | 'procedure'>, today: string): boolean => {
  const phase = jgrantPhase(g, today);
  return phase === 'open' || phase === 'soon';
};

/** 締切を過ぎていない、新しい申請を受け付けていない窓口の数（一覧の下で、このほかに載っていて、除いたことを言う） */
export function jgrantProcedureCount(items: readonly Pick<JGrant, 'end' | 'procedure'>[], today: string): number {
  return items.filter(g => g.procedure && !(g.end && g.end < today)).length;
}

export interface JGrantFilter {
  query: string;
  /** '' はすべての地域 */
  area: string;
}

/** 受付中と受付前の公募だけを残し（締切を過ぎたもの、新しい申請を受け付けていない窓口は外す）、キーワード（題・地域）と地域で絞る。締切の近い順 */
export function filterJGrants(items: readonly JGrant[], f: JGrantFilter, today: string): JGrant[] {
  const terms = normalizeText(f.query).split(/\s+/).filter(Boolean);
  return items
    .filter(g => {
      if (!isListedGrant(g, today)) return false;
      if (f.area && !areaNames(g.area).includes(f.area)) return false;
      if (!terms.length) return true;
      const hay = normalizeText(`${g.title}\n${g.area}`);
      return terms.every(t => hay.includes(t));
    })
    .map((g, i) => ({ g, i }))
    .sort((a, b) => {
      const ea = a.g.end ?? '9999-12-31';
      const eb = b.g.end ?? '9999-12-31';
      return ea < eb ? -1 : ea > eb ? 1 : a.i - b.i;
    })
    .map(x => x.g);
}

/**
 * 受付の状態（右上の丸い印に出す。一覧に並ぶ、受付中と受付前のもの。prog は同じ公募の、人が確かめた制度）。
 * 状態だけを言い、締切は書かない（締切は、同じカードの「締切」の欄だけが言う：grantUntil。1枚のカードに、締切を2つの形で書かない）。
 * 受付前だけは、いつ始まるかを添える（「受付前 ・ 12月1日（火）から」。始まる日は、カードのほかの所に無い）。
 * 制度の手順の期限を過ぎたもの（held）は、制度のカードと同じことば（lib/find.ts の statusWord：「依頼済みの人だけ」）。
 * 制度のデータが受付を終えたと言うもの（Jグランツの締切はまだ先で、一覧には並ぶ）も、制度のカードと同じことば（「受付終了」）
 */
export function jgrantStatus(g: JGrant, today: string, prog?: GrantProgram | null): { cls: 'open' | 'soon' | 'held'; text: string } {
  const phase = jgrantPhase(g, today, prog);
  if ((phase === 'held' || phase === 'closed') && prog) return { cls: 'held', text: statusWord(prog, today) };
  if (phase === 'soon' && g.start) return { cls: 'soon', text: `受付前 ・ ${dayText(g.start, today)}から` };
  return { cls: 'open', text: '受付中' };
}

/**
 * Jグランツの記載の締切を、呼び名「締切」のあとに書く形（制度をさがすのカードの「締切」の欄、さがすの行、ウォッチの行。どれもこれだけを使う）：
 * 「12月21日（月）・あと16日」（lib/dates.ts の untilLabel）。
 * 遠い仮の締切（lib/dates.ts の farDeadline）は、締切の定めがないものとして扱う：「定めなし（Jグランツの記載は2124年3月31日（金））」。
 * あと何日かは数えず、記載の日付は、記載のもとを名指して添える。過ぎた締切と、日付として読めないものは null
 */
export function grantUntil(end: string | null | undefined, today: string): string | null {
  return end && farDeadline(end, today) ? `定めなし（Jグランツの記載は${dayText(end, today)}）` : untilLabel(end, today);
}

/**
 * 締切を、Jグランツに載っている日ではなく、公式の説明に書いてある、もっと早い日にした補助金（JGrant.told）の、そのわけ：
 * もとの文と読んだ日、Jグランツに載っている日。ほかの補助金は null。カードの「締切」の欄の下に、たたんで出す
 */
export function toldText(g: Pick<JGrant, 'told'>, today: string): string | null {
  const t = g.told;
  return t ? `Jグランツの説明の文に「${t.quote}」とあります（${dayText(t.read, today)}に確認）。受付の終わりとして載っている日は、${dayText(t.listed, today)}です。` : null;
}
