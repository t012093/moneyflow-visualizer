import type { JGrant, UpdateItem } from '../../../shared/types.ts';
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
 * 新しく申し込めない窓口：採択のあとの手続き（交付申請・実績報告・各種の報告や届・請求。2年目からの申請も、1年目に採択された人だけのもの）と、
 * 練習用の窓口。Jグランツには受付中として載っているが、新しく申し込む公募ではないので、「動き」に公募として出さない。公開APIにこれを示す項目はないので、題の言葉で決める。
 * 「支給申請」「1年目申請用」「中間手続補助」は、申し込みそのものなので含めない。
 * 公募の終わった補助金の題も：ものづくり補助金の「（N次締切）」と事業再構築補助金（共同申請の届出など）は、採択のあとの手続きのために開いている
 * （どちらも公式サイトに「本補助金の公募は終了しております」。2026-12-25に確かめた）
 */
const PROCEDURE =
  /交付申請|実績報告|状況報告|税額報告|消費税報告|(?:撤回|変更|中止|廃止|辞退|取下げ?|事前着手)届|中止申請|変更承認申請|完了後|[2-9]年目申請|(?:奨励金|補助金|助成金|交付金|給付金)請求|練習用|事業再構築補助金|ものづくり・商業・サービス生産性向上促進補助金（\d+次締切）/;

/**
 * 新しい申し込みは終わったと、公式の説明文に書いてあるのに、あとの手続きのために窓口が開いたままの補助金（ID → 書いてあることば）。題と受付の日付からは分からず、
 * 一覧のAPIには説明文が無いので、説明文を読んで確かめたものだけを、ここに置く（2026-12-25 に、一覧にあった263件の説明文を読んだ）
 */
const ENDED: ReadonlyMap<string, string> = new Map([
  ['a0WJ2000000pSPQMA2', '本年度の支援申込受付は終了いたしました。'],
  ['a0WJ200000CDNiaMAH', '本年度の支援申込受付は、令和7年11月14日(金)をもちまして終了いたしました。'],
  ['a0WJ200000CDYkAMAX', '本年度の支援申込受付は、令和8年11月13日(金)をもちまして終了いたしました。'],
  ['a0WJ200000CDRArMAP', '本事業の今年度新規申請受付は終了いたしました。'],
  ['a0WJ20000087jeOMAQ', '昨年度（令和６年度） に補助金の交付を受けた医療機関・薬局様へ 消費税及び地方消費税の仕入控除税額報告を受け付けております。'],
  ['a0WJ200000CDdtHMAT', 'エントリー申請受付期間 令和8年8月17日（月）～9月7日（月） … 交付申請を行う前に、エントリー申請を行うものとします。']
]);

/** 新しく申し込めない窓口か（題の言葉か、説明文を読んで確かめた表） */
export const isProcedure = (title: string, id = ''): boolean => PROCEDURE.test(title) || ENDED.has(id);

/** 補助金に、新しく申し込めない窓口の印を、いまの決まりで付け直す（題とIDだけで決まるので、通信はしない） */
export function markProcedure(g: JGrant): JGrant {
  const { procedure: _, ...rest } = g;
  return isProcedure(g.title, g.id) ? { ...rest, procedure: true } : rest;
}

export function grantFromApi(row: ApiRow): JGrant | null {
  const id = str(row.id);
  const title = cleanTitle(str(row.title));
  if (!/^[A-Za-z0-9]+$/.test(id) || !title) return null;
  const max = typeof row.subsidy_max_limit === 'number' && row.subsidy_max_limit > 0 ? row.subsidy_max_limit : null;
  return markProcedure({
    id,
    title,
    area: areaLabel(str(row.target_area_search)),
    maxAmount: max,
    start: day(row.acceptance_start_datetime),
    end: day(row.acceptance_end_datetime),
    employees: str(row.target_number_of_employees) || null,
    url: `https://www.jgrants-portal.go.jp/subsidy/${id}`
  });
}

/** 円の金額を「2億5,000万円」「200万円」の形にする。 */
export function formatYen(yen: number): string {
  const oku = Math.floor(yen / 1e8);
  const man = Math.round((yen % 1e8) / 1e4);
  if (oku && man) return `${oku.toLocaleString('ja-JP')}億${man.toLocaleString('ja-JP')}万円`;
  if (oku) return `${oku.toLocaleString('ja-JP')}億円`;
  if (man) return `${man.toLocaleString('ja-JP')}万円`;
  return `${yen.toLocaleString('ja-JP')}円`;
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
  const amount = g.maxAmount ? `上限 ${formatYen(g.maxAmount)}` : undefined;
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

/**
 * 前に作った「動き」の項目を、いまの決まりで作り直す。通信はせず、項目に残っている値
 * （正式な題・締切・説明の中の対象地域・金額）だけを使う。対象地域は、です・ますにそろえる前の書き方（「対象地域：全国。」）からも読む。
 * 新しく申し込めない窓口なら null（一覧から外す）。人やAIが整えた項目は、外すかどうかだけを決め、文は変えない。
 */
export function rederiveGrantItem(item: UpdateItem): UpdateItem | null {
  // 以前の題には「、受付中」を付けていた。正式な題は originalTitle に残してある
  const title = item.originalTitle ?? item.title.replace(/、受付中$/, '');
  if (isProcedure(title, item.id.replace(/^jgrants:/, ''))) return null;
  if (item.enriched !== 'rules') return item;
  const area = /対象地域(?:：|は)(.+?)(?:です)?。/.exec(item.summary)?.[1] ?? '指定なし';
  const next: UpdateItem = { ...item, ...grantFields(title, item.deadline ?? null, area, item.amount) };
  delete next.originalTitle;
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
      .sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999') || a.title.localeCompare(b.title, 'ja'));
    // 全国向けで、まだ見ていない公募だけを「動き」に出す（新しく申し込めない窓口は出さない）。数が多いので、上限額の大きい順に絞る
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
