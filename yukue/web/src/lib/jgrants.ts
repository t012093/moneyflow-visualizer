/**
 * Jグランツの「受付中の補助金」の絞り込みと並べ方。1件の補助金が、きょうどうなっているか（jgrantPhase）は、ここだけで決める。
 * 一覧（filterJGrants）・行の「いつまで」（lib/grantRow.ts の grantWhen）・「受付中の補助金 N件」の数（どれも isListedGrant。lib/home.ts の grantCounts、
 * このサイトについて・さがすの数は filterJGrants の件数）は、どれもこれを使う。
 * 同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram で引く。prog）を渡すと、きょうの状態は、その制度の、
 * 締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）も、制度の行と同じ決まり（lib/find.ts）で読む。
 * 並べて数えるもの（isListedGrant）は、制度を見ずに、Jグランツの受付の日付だけで決める（AIのサーバーと、どの画面の数もそろう）。
 */
import { holdsWord } from '../../../shared/spellings.ts';
import { PREFS } from '../content.ts';
import type { JGrant, Program } from '../types.ts';
import { isCutPast, isOver, type Dated } from './find.ts';
import { normalizeText } from './updates.ts';

/** 補助金と同じ公募の、人が確かめた制度のうち、きょうの状態と、締切の時刻を読むところ（無ければ null） */
export type GrantProgram = Dated & Partial<Pick<Program, 'statusText'>>;

/** 対象地域は「東京都 / 神奈川県」のように並ぶことがあるので、1つずつに分ける */
export function areaParts(area: string | null | undefined): string[] {
  return (area ?? '')
    .split(/[/／、,，]/)
    .map(s => s.trim())
    .filter(Boolean);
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

/**
 * 補助金の、きょうの状態。
 *   procedure：新しく申し込む公募ではない。採択のあとの手続き（交付申請・実績報告など）・公募の終わった補助金・練習用の窓口（JGrant.procedure。
 *              収集システムが付ける）。Jグランツには受付中として載っているが、新しい申請の受付ではないので、
 *              補助金として数えない・並べない（AIのサーバーの jgrantIsCall と同じ決まり）
 *   closed：締切を過ぎた（締切の日の終わりまでは受付中）。同じ公募の、人が確かめた制度が受付を終えていれば、それも
 *   held：同じ公募の、人が確かめた制度（prog）の、締切より前に済ませる手順の期限を過ぎた。すでに済ませた人だけが申請できる
 *         （制度の行の「依頼済みの人だけ」。lib/find.ts の isCutPast）。そのことは行の中の1文で、制度と同じことばで言う（components/CutLine.tsx の CutPast）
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
 * 「受付中の補助金」として並べ、数えるもの：新しく申し込む公募で、締切を過ぎていないもの（受付の始まる前のものも入れる。一覧の行には「受付前」と始まる日）。
 * 一覧（filterJGrants）と、ホーム・このサイトについて・さがすの数は、どれもこれで数える。AIのサーバーの決まり
 * （yukue/server/src/tools.ts の jgrantIsCall と jgrantNotClosed）と同じなので、画面とAIの答えの数がそろう。
 * 同じ公募の制度の手順の期限を過ぎたもの（held）も、Jグランツでは受付中なので、ここでは数える
 */
export const isListedGrant = (g: Pick<JGrant, 'start' | 'end' | 'procedure'>, today: string): boolean => {
  const phase = jgrantPhase(g, today);
  return phase === 'open' || phase === 'soon';
};

/** 締切を過ぎていない、新しく申し込めない窓口の数（一覧の下で、このほかに載っていて、除いたことを言う） */
export function jgrantProcedureCount(items: readonly Pick<JGrant, 'end' | 'procedure'>[], today: string): number {
  return items.filter(g => g.procedure && !(g.end && g.end < today)).length;
}

export interface JGrantFilter {
  query: string;
  /** '' はすべての地域。都道府県か「全国」なら、そこを対象に書いているもの。nearArea の値なら、全国のものと、その都道府県のもの */
  area: string;
  /** 従業員（職員）の数。規模の合わないものを外す。無ければ、規模では絞らない */
  staff?: number | null;
}

const NEAR = 'near:';
/** 「全国と大阪府」：その都道府県の人が使える補助金を、ひとまとめに絞るときの値 */
export const nearArea = (pref: string): string => NEAR + pref;

/** 「全国と、設定の都道府県」：設定が変われば、いっしょに変わる（areaNow） */
export const OWN_AREA = NEAR;

/**
 * いま効かせる地域の値。OWN_AREA は、いまの設定の都道府県に読みかえ、都道府県が空なら、すべての地域にもどす（画面に無い札で絞ったままにしない）。
 * 読む人が自分でえらんだ都道府県は、設定が変わっても、そのまま
 */
export const areaNow = (area: string, pref: string): string => (area === OWN_AREA ? (pref ? nearArea(pref) : '') : area);

/** 絞りこんだ地域の都道府県（「全国と〈県〉」「〈県〉だけ」。どちらでもなければ ''） */
export const areaPref = (area: string): string => (area.startsWith(NEAR) ? area.slice(NEAR.length) : PREFS.includes(area) ? area : '');

/** 絞りこんだ地域の、画面に出す名前（すべての地域なら ''） */
export const areaName = (area: string): string => (area.startsWith(NEAR) ? `全国と${areaPref(area)}` : area && `${area}だけ`);

/** 地域で絞る：都道府県は、「北海道・宮城県など15地域」のように「・」で並べた中の県も見る */
function inArea(g: Pick<JGrant, 'area'>, area: string): boolean {
  const parts = areaParts(g.area);
  const pref = areaPref(area);
  if (!pref) return parts.includes(area);
  return (area.startsWith(NEAR) && parts.includes('全国')) || parts.some(p => p.split('・').some(x => x === pref || x.startsWith(`${pref}など`)));
}

/**
 * 従業員が n 人の事業者・団体に、規模が合うか。Jグランツの書き方は「300名以下」「901名以上」「従業員数の制約なし」（その数も入る）。
 * 書いていない・読めない規模は、合わないとは言えないので、合うものとして残す
 */
export function fitsStaff(employees: string | null | undefined, n: number): boolean {
  const limits = [...(employees ?? '').normalize('NFKC').replace(/,/g, '').matchAll(/(\d+)\s*[名人]\s*(以下|以上)/g)];
  return limits.every(([, k, way]) => (way === '以下' ? n <= Number(k) : n >= Number(k)));
}

/** 受付中と受付前の公募だけを残し（締切を過ぎたもの、新しく申し込めない窓口は外す）、キーワード（題・地域）・地域・規模で絞る。締切の近い順 */
export function filterJGrants(items: readonly JGrant[], f: JGrantFilter, today: string): JGrant[] {
  const terms = normalizeText(f.query).split(/\s+/).filter(Boolean);
  return items
    .filter(g => {
      if (!isListedGrant(g, today)) return false;
      if (f.area && !inArea(g, f.area)) return false;
      if (f.staff != null && !fitsStaff(g.employees, f.staff)) return false;
      if (!terms.length) return true;
      const hay = normalizeText(`${g.title}\n${g.area}`);
      return terms.every(t => holdsWord(hay, t));
    })
    .map((g, i) => ({ g, i }))
    .sort((a, b) => {
      const ea = a.g.end ?? '9999-12-31';
      const eb = b.g.end ?? '9999-12-31';
      return ea < eb ? -1 : ea > eb ? 1 : a.i - b.i;
    })
    .map(x => x.g);
}
