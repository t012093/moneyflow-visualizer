import type { GrantTold, JGrant, UpdateItem } from '../../../shared/types.ts';
import { capText } from '../../../shared/yen.ts';
import { importanceOf, stageOf, themeOf } from '../classify.ts';
import { cleanTitle, jstDate, parseDate } from '../text.ts';
import type { Source } from './types.ts';
import { jaDate } from './wording.ts';

const API = 'https://api.jgrants-portal.go.jp/exp/v1/public/subsidies';
/** 公開APIはキーワードが必須なので、広い言葉をいくつか投げて、IDでまとめる。 */
const KEYWORDS = ['補助金', '助成', '支援', '事業'];
/** 1回の実行で「動き」に加える、新しい全国向け補助金の上限。 */
const NEW_ITEM_LIMIT = 8;

interface ApiRow {
  id?: unknown;
  title?: unknown;
  target_area_search?: unknown;
  subsidy_max_limit?: unknown;
  acceptance_start_datetime?: unknown;
  acceptance_end_datetime?: unknown;
  target_number_of_employees?: unknown;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const day = (v: unknown) => { const d = parseDate(str(v)); return d ? jstDate(d) : null; };
/**
 * 受付の最後の日（日本時間）。終わりがちょうど0時の窓口は、その日になった瞬間に閉まるので、申し込めるのは前の日いっぱいまで。
 * 0時の日付をそのまま締切にすると、もう申し込めない日を締切として出してしまう
 */
const lastDay = (v: unknown) => { const d = parseDate(str(v)); return d ? jstDate(new Date(d.getTime() - 1)) : null; };

/**
 * 対象地域の表示。APIは「全国 / 北海道 / 青森県 / …」のように、すべての都道府県を並べて返すことがある。
 * 全国が含まれていれば「全国」、数が多いときは先頭の3つと全体の数にまとめる。
 */
export function areaLabel(raw: string): string {
  const parts = raw.split('/').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return '指定なし';
  if (parts.includes('全国')) return '全国';
  return parts.length > 4 ? `${parts.slice(0, 3).join('・')}など${parts.length}地域` : parts.join('・');
}

/**
 * 新しい申請を受け付けていない窓口：採択のあとの手続き（交付申請・実績報告・各種の報告や届・請求、2年目からの申請）、
 * 採択の前に着手する届出、練習用の窓口。新しく申し込む公募ではないので、「動き」に公募として出さず、受付中の補助金として数えない。
 * 公開APIの一覧にこれを示す項目はないので、題の言葉で決める。
 * 「支給申請」「1年目申請用」「中間手続補助」は、申し込みそのものなので含めない。
 */
const PROCEDURE = /交付申請|実績報告|状況報告|税額報告|消費税報告|撤回届|変更届|中止届|着手届|中止申請|変更承認申請|完了後|(?:奨励金|補助金|助成金|交付金|給付金)請求|(?:[2-9]|[1-9]\d)年目申請|練習用/;

/**
 * 公募は終わったと、公式のページが書いている補助金。採択された人の手続きの窓口だけが、何年も先までの「受付中」の日付で、Jグランツに残る。
 * 題にも公開APIの説明にも書いていないので、公式のページで確かめたものを、ここに名前で置く。
 *   ・事業再構築補助金：第13回で終わり。「共同申請者」「共同申請_リース会社」の窓口が残る
 *   ・ものづくり・商業・サービス生産性向上促進補助金：1〜23次締切で終わり。新しい回（24次〜）が出たら、公式の案内が変わったということなので、公募として扱う
 */
const ENDED = /事業再構築補助金|ものづくり・商業・サービス生産性向上促進補助金\((?:1?\d|2[0-3])次締切\)/;

/**
 * 題では分からないが、Jグランツの説明（公開APIの1件ずつの記録の detail）に、新しい申請の受付は終わった、または、もう過ぎた受付期間が書いてある窓口。
 * 1件ずつ読んで確かめたものを、IDで置く（次の年度の窓口はIDが変わるので、そのときは公募として出る）。
 *
 * ENDED とここの引用・確かめた日は、docs/programs-sources.md の「公募が終わっているのに、受付中の日付で残る窓口」。
 * そこに無いIDを足すと test/docs.test.ts が落ちる
 */
export const CLOSED_WINDOWS: ReadonlySet<string> = new Set([
  'a0WJ2000000pSPQMA2', // 令和6年度 ES（社員満足度）向上による若手人材確保・定着事業助成金（1年目申請用）
  'a0WJ200000CDNiaMAH', // 令和7年度の同じ助成金
  'a0WJ200000CDYkAMAX', // 令和8年度の同じ助成金
  'a0WJ20000087jeOMAQ', // 令和6年度 こどもDX推進に向けた医療機関等におけるマイナンバーカード利活用推進事業補助金
  'a0WJ200000CDRArMAP', // 令和7年度の同じ補助金
  'a0WJ200000CDL8JMAX', // 令和6年度補正予算 商用車等の電動化促進事業（トラック。2年度にわたる事業の、2年目の手続きに残る窓口）
  'a0WJ200000CDdtHMAT' // がんばろう赤磐中小企業省エネ設備更新支援補助金（先にエントリーした人の、交付申請と報告に残る窓口）
]);

/**
 * Jグランツの説明（公開APIの1件ずつの記録の detail）に、Jグランツに載っている受付の終わりより早い、申請の締切が書いてある窓口。
 * 締切は、説明の日（end）にする：遅いほうを出すと、もう申し込めない日まで「受付中」と見せてしまう。もとの文と、Jグランツに載っている日は、
 * 補助金の told に残して画面で見せる。listed は、説明を読んだときにJグランツに載っていた日。いまの一覧の日がこれと変わっていたら（延ばした・
 * 書き直した）、説明も変わったかもしれないので、読み直すまで当てない。
 *
 * 引用と確かめ方は、docs/programs-sources.md の「公式の説明のほうが、早く締め切る補助金」。そことちがえば test/docs.test.ts が落ちる
 */
export const EARLIER_ENDS: ReadonlyMap<string, GrantTold & { end: string }> = new Map([
  // 令和8年度居宅介護支援事業所経営改善等支援補助金
  ['a0WfQ0000040nWHUAY', { end: '2026-12-28', quote: '交付申請は令和８年12月28日（月）締め切りです。', read: '2026-12-24', listed: '2027-03-19' }],
  // 【令和8年度】医療機関等におけるマイナンバーカード利活用推進事業補助金
  ['a0WJ200000CDbHxMAL', { end: '2027-02-26', quote: '申請期限 令和９年２月26日', read: '2026-12-24', listed: '2027-03-31' }],
  // 令和8年度「年収の壁突破」総合対策促進奨励金
  ['a0WJ200000CDYk5MAH', { end: '2027-02-28', quote: '【交付申請受付期間】 令和8年5月18日（月）～令和9年2月28日（日）17：00', read: '2026-12-24', listed: '2027-04-30' }]
]);

/** Jグランツに載っている日（listed）より、公式の説明のほうが早く締め切る窓口なら、その締切ともとの文。ちがえば null */
const earlierEnd = (id: string, listed: string | null | undefined): (GrantTold & { end: string }) | null => {
  const e = EARLIER_ENDS.get(id);
  return e && e.listed === listed ? e : null;
};

/** 新しい申請を受け付けていない窓口か（題と、JグランツのIDで決める） */
export const isProcedure = (title: string, id = ''): boolean => {
  const t = title.normalize('NFKC');
  return PROCEDURE.test(t) || ENDED.test(t) || CLOSED_WINDOWS.has(id);
};

/**
 * 補助金の締切と、新しい申請を受け付けていない窓口の印を、いまの決まりで付け直す（題とIDと、Jグランツに載っている日だけで決まるので、通信はしない）。
 * 何度当てても同じ：早めた締切は、told.listed に残した、Jグランツに載っている日から決め直す
 */
export function markGrant(g: JGrant): JGrant {
  const { procedure: _, told, ...rest } = g;
  const listed = told?.listed ?? g.end;
  const early = earlierEnd(g.id, listed);
  return {
    ...rest,
    end: early ? early.end : listed,
    ...(early ? { told: { quote: early.quote, read: early.read, listed: early.listed } } : {}),
    ...(isProcedure(g.title, g.id) ? { procedure: true } : {})
  };
}

/** 一覧の並べ方：締切の近い順（締切の無いものは最後）、同じ日なら題の順 */
export const bySoonestEnd = (a: JGrant, b: JGrant): number => (a.end ?? '9999').localeCompare(b.end ?? '9999') || a.title.localeCompare(b.title, 'ja');

export function grantFromApi(row: ApiRow): JGrant | null {
  const id = str(row.id);
  const title = cleanTitle(str(row.title));
  if (!/^[A-Za-z0-9]+$/.test(id) || !title) return null;
  const max = typeof row.subsidy_max_limit === 'number' && row.subsidy_max_limit > 0 ? row.subsidy_max_limit : null;
  return markGrant({
    id,
    title,
    area: areaLabel(str(row.target_area_search)),
    maxAmount: max,
    start: day(row.acceptance_start_datetime),
    end: lastDay(row.acceptance_end_datetime),
    employees: str(row.target_number_of_employees) || null,
    url: `https://www.jgrants-portal.go.jp/subsidy/${id}`
  });
}

/**
 * 題・締切・対象地域・金額から、規則で決まる欄（種類・分野・段階・重要度・題・説明）を作る。
 * 題は Jグランツに載っている名前のまま。受け付けているかどうかは日がたつと変わるので、題にも説明にも書かず、
 * 締切は年つきの日付で書く（締切の日付そのものは deadline に入れる）。説明は、です・ますで書く（wording.ts の plainSentence）。
 */
function grantFields(title: string, end: string | null, area: string, amount: string | undefined) {
  const stage = stageOf('grant', 1);
  // 題の頭に付く「令和7年度補正予算」は財源の説明なので、分野や重要度の判定からは外す
  const subject = title.replace(/令和\s*\d+\s*年度\s*(第\d次)?\s*(補正|当初)?(予算)?/g, '');
  return {
    type: 'grant' as const,
    theme: themeOf(subject, '', true),
    title,
    summary: `Jグランツに掲載された補助金です。${end ? `締切は${jaDate(end)}です。` : ''}対象地域は${area}です。`,
    stage,
    importance: importanceOf('grant', stage, subject, amount, false)
  };
}

export function grantToItem(g: JGrant, now: Date): UpdateItem {
  // 上限額は、画面と同じく、丸めずに書く（shared/yen.ts）
  const cap = capText(g.maxAmount);
  const amount = cap ? `上限 ${cap}` : undefined;
  const f = grantFields(g.title, g.end, g.area, amount);
  return {
    id: `jgrants:${g.id}`,
    date: jstDate(now),
    type: f.type,
    theme: f.theme,
    title: f.title,
    summary: f.summary,
    ministry: 'Jグランツ掲載',
    ...(amount ? { amount } : {}),
    stage: f.stage,
    ...(g.end ? { deadline: g.end } : {}),
    links: [{ name: 'Jグランツ', url: g.url }],
    sourceId: 'jgrants',
    firstSeen: now.toISOString(),
    importance: f.importance,
    enriched: 'rules'
  };
}

/** 前に作った項目の正式な題。以前の題には「、受付中」を付けていて、そのころの正式な題は originalTitle に残してある */
const titleOf = (item: UpdateItem): string => item.originalTitle ?? item.title.replace(/、受付中$/, '');
/** 前に作った項目の対象地域。です・ますにそろえる前の書き方（「対象地域：全国。」）からも読む */
const areaOf = (item: UpdateItem): string => /対象地域(?:：|は)(.+?)(?:です)?。/.exec(item.summary)?.[1] ?? '指定なし';

/**
 * 前に作った「動き」の項目を、いまの決まりで作り直す。通信はせず、項目に残っている値
 * （正式な題・締切・説明の中の対象地域・金額）だけを使う。
 * 新しい申請を受け付けていない窓口なら null（一覧から外す）。公式の説明のほうが早く締め切ると、あとから分かったものは、締切をその日に直す。
 * 人やAIが整えた項目は、外すかどうかと締切だけを直し、文は変えない。
 */
export function rederiveGrantItem(item: UpdateItem): UpdateItem | null {
  const title = titleOf(item);
  const id = item.id.replace(/^jgrants:/, '');
  if (isProcedure(title, id)) return null;
  const deadline = earlierEnd(id, item.deadline)?.end ?? item.deadline;
  if (item.enriched !== 'rules') return deadline === item.deadline ? item : { ...item, deadline };
  const next: UpdateItem = { ...item, ...grantFields(title, deadline ?? null, areaOf(item), item.amount), ...(deadline ? { deadline } : {}) };
  delete next.originalTitle;
  return next;
}

/**
 * 新しい申請を受け付けていないと分かった窓口の項目を、月ごとの保管用ファイルに残す姿（store.ts の reclassifyArchive）。
 * 一覧からは外すが（rederiveGrantItem が null）、前に知らせた項目の番地は開けるように残す。申し込めるように読める「公募中」の段階と
 * 締切を外し、受け付けていないことを説明で言う。集めたときの文は受付中のころのものなので、人やAIが整えた文も、この文にかえる。何度当てても同じ
 */
export function shutGrantItem(item: UpdateItem): UpdateItem {
  const title = titleOf(item);
  const area = areaOf(item);
  const next: UpdateItem = {
    ...item,
    ...grantFields(title, null, area, item.amount),
    summary: `Jグランツに掲載された、新しい申請を受け付けていない窓口です。対象地域は${area}です。`,
    enriched: 'rules'
  };
  delete next.originalTitle;
  delete next.stage;
  delete next.deadline;
  return next;
}

export const jgrantsSource: Source = {
  id: 'jgrants',
  name: 'Jグランツ（補助金の公開API）',
  kind: 'api',
  url: API,
  async run(ctx) {
    const byId = new Map<string, JGrant>();
    let fetched = 0;
    for (const kw of KEYWORDS) {
      const url = `${API}?keyword=${encodeURIComponent(kw)}&sort=created_date&order=DESC&acceptance=1`;
      const page = await ctx.http.get(url, { accept: 'application/json', conditional: false });
      const body = JSON.parse(page.text) as { result?: ApiRow[] };
      const rows = Array.isArray(body.result) ? body.result : [];
      fetched += rows.length;
      for (const r of rows) { const g = grantFromApi(r); if (g) byId.set(g.id, g); }
    }
    // 1件も返らないのは、APIの形が変わったときくらい。受付中の補助金の一覧を空で上書きしないよう、失敗にする
    if (!byId.size) throw new Error('Jグランツから、補助金が1件も返ってきませんでした（APIの形が変わった可能性があります）');
    const today = jstDate(ctx.now);
    const grants = [...byId.values()]
      .filter(g => !g.end || g.end >= today)
      .sort(bySoonestEnd);
    // 全国向けで、まだ見ていない公募だけを「動き」に出す（新しい申請を受け付けていない窓口は出さない）。数が多いので、上限額の大きい順に絞る
    const fresh = grants.filter(g => /全国/.test(g.area) && !g.procedure && !ctx.state.seen[`jgrants:${g.id}`]);
    for (const g of grants) ctx.state.seen[`jgrants:${g.id}`] ??= ctx.now.toISOString();
    // 地域や年度だけがちがう同じ補助金（【近畿支部】【四国支部】…）は、1件だけ出す
    const family = (title: string) => title.replace(/【[^】]*】|（[^）]*）|\([^)]*\)|令和\s*\d+\s*年度|第?\d+次?公募|\s/g, '').slice(0, 14);
    const families = new Set<string>();
    const items: UpdateItem[] = [];
    for (const g of fresh.sort((a, b) => (b.maxAmount ?? 0) - (a.maxAmount ?? 0))) {
      const key = family(g.title);
      if (families.has(key) || items.length >= NEW_ITEM_LIMIT) continue;
      families.add(key);
      items.push(grantToItem(g, ctx.now));
    }
    return { items, fetched, grants };
  }
};
