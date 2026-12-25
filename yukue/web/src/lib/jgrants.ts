/**
 * Jグランツの「受付中の補助金」の絞り込みと並べ方。1件の補助金が、きょうどうなっているか（jgrantPhase）は、ここだけで決める。
 * 一覧（filterJGrants）・行の「いつまで」（lib/grantRow.ts の grantWhen）・「受付中の補助金 N件」の数（どれも isListedGrant。lib/home.ts の grantCounts、
 * このサイトについて・さがすの数は filterJGrants の件数）は、どれもこれを使う。
 * 同じ公募の、人が確かめた制度（lib/callProgram.ts の grantProgram で引く。prog）を渡すと、きょうの状態は、その制度の、
 * 締切より前に済ませる手順の期限（持続化補助金の「事業支援計画書（様式4）の発行依頼」など）も、制度の行と同じ決まり（lib/find.ts）で読む。
 * 並べて数えるもの（isListedGrant）は、制度を見ずに、Jグランツの受付の日付だけで決める（AIのサーバーと、どの画面の数もそろう）。
 */
import { PREFS } from '../content.ts';
import type { JGrant, Program } from '../types.ts';
import { dayText, farDeadline, untilLabel } from './dates.ts';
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

/** 一覧の「ほかの地域」に出す地域：一覧に並ぶ補助金のものだけ（除いた窓口や、締切を過ぎた補助金だけの地域を出すと、えらんでも0件になる） */
export const listedAreas = (items: readonly JGrant[], today: string): string[] => jgrantAreas(items.filter(g => isListedGrant(g, today)));

/** 締切を過ぎていない、新しい申請を受け付けていない窓口の数（一覧の下で、このほかに載っていて、除いたことを言う） */
export function jgrantProcedureCount(items: readonly Pick<JGrant, 'end' | 'procedure'>[], today: string): number {
  return items.filter(g => g.procedure && !(g.end && g.end < today)).length;
}

/** 遠い仮の締切（lib/dates.ts の farDeadline）に添える、Jグランツに書いてある日付：「Jグランツの記載は2124年3月31日（金）」 */
export const farNote = (end: string, today: string): string => `Jグランツの記載は${dayText(end, today)}`;

/**
 * Jグランツの締切を、「締切」のことばのあとに書くとき（待ち受けに合った補助金・かんたん応答）：「3月31日（水）・あと12日」。
 * 遠い仮の締切は、締切の定めがないものとして扱う：「定めなし（Jグランツの記載は2124年3月31日（金））」（あと何日かは数えない）。
 * 締切が載っていない・過ぎている・読めないときは null。行のいちばん左は lib/due.ts の grantDue（docs/dates.md）
 */
export function grantUntil(end: string | null | undefined, today: string): string | null {
  return end && farDeadline(end, today) ? `定めなし（${farNote(end, today)}）` : untilLabel(end, today);
}

/** 新しい申請を受け付けていない窓口（JGrant.procedure）を、前に締切をウォッチした人に言うときのことば（行のいちばん左の大きなことばと、文） */
export const SHUT_WORD = '新規の受付なし';
export const SHUT_TEXT = '新しい申請を受け付けていない窓口です';
/** その窓口の、Jグランツに載っている受付の終わり。新しく申し込む人の締切ではないので、もとを名指して言う：「Jグランツの記載は12月28日（月）まで」 */
export const listedUntil = (end: string, today: string): string => `${farNote(end, today)}まで`;

export interface JGrantFilter {
  query: string;
  /** '' はすべての地域。地域の名前なら、そこを対象に書いているもの。nearArea の値なら、全国のものと、その都道府県のもの */
  area: string;
}

const NEAR = 'near:';
/** 「全国と大阪府」：その都道府県の人が使える補助金を、ひとまとめに絞るときの値 */
export const nearArea = (pref: string): string => NEAR + pref;

/**
 * いま効かせる地域の値。「全国と〈県〉」は設定の都道府県のことなので、えらんだあとで設定が変われば、いまの都道府県に読みかえ、
 * 都道府県が空になれば、すべての地域にもどす（画面に無い札で絞ったままにしない）
 */
export const areaNow = (area: string, pref: string): string => (area.startsWith(NEAR) ? (pref ? nearArea(pref) : '') : area);

/** 絞りこんだ地域の、画面に出す名前（すべての地域なら ''） */
export const areaName = (area: string): string => (area.startsWith(NEAR) ? `全国と${area.slice(NEAR.length)}` : area);

/** 地域で絞る：記録に出てくる地域の名前（areaNames。「北海道・宮城県など15地域」の中の県も）で見る */
function inArea(g: Pick<JGrant, 'area'>, area: string): boolean {
  const names = areaNames(g.area);
  return area.startsWith(NEAR) ? names.includes('全国') || names.includes(area.slice(NEAR.length)) : names.includes(area);
}

/** 受付中と受付前の公募だけを残し（締切を過ぎたもの、新しい申請を受け付けていない窓口は外す）、キーワード（題・地域）と地域で絞る。締切の近い順 */
export function filterJGrants(items: readonly JGrant[], f: JGrantFilter, today: string): JGrant[] {
  const terms = normalizeText(f.query).split(/\s+/).filter(Boolean);
  return items
    .filter(g => {
      if (!isListedGrant(g, today)) return false;
      if (f.area && !inArea(g, f.area)) return false;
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
 * 締切を、Jグランツに載っている日ではなく、公式の説明に書いてある、もっと早い日にした補助金（JGrant.told）の、そのわけ：
 * もとの文と読んだ日、Jグランツに載っている日。ほかの補助金は null。行の中にたたんで出す（components/GrantList.tsx）
 */
export function toldText(g: Pick<JGrant, 'told'>, today: string): string | null {
  const t = g.told;
  return t ? `Jグランツの説明の文に「${t.quote}」とあります（${dayText(t.read, today)}に確認）。受付の終わりとして載っている日は、${dayText(t.listed, today)}です。` : null;
}
