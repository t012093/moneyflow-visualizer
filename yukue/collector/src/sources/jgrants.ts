import { clockText } from '../../../shared/clock.ts';
import type { JGrant, UpdateItem } from '../../../shared/types.ts';
import { capText } from '../../../shared/yen.ts';
import { importanceOf, stageOf, themeOf } from '../classify.ts';
import { GRANT_READ_LIMIT } from '../config.ts';
import { HttpError, RobotsDisallowed } from '../http.ts';
import { cleanTitle, jstDate, parseDate } from '../text.ts';
import { detailOf, factsOf, HEAD_BYTES } from './jgrantsDetail.ts';
import type { Ctx, GrantsRead, GrantWindow, Source } from './types.ts';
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
 * 受付の終わりの日時を、申請できる最後の日（締切）と、その時刻にする（日本時間）。
 * 0時ちょうどに閉じる窓口は、前の日の終わりまでしか申請できないので、締切は前の日（「1月30日0時」に閉じるなら、1月29日まで）。
 * その日の終わり（23:59）まで受け付けるものは、日付だけ
 */
function closing(v: unknown): Pick<JGrant, 'end' | 'endTime'> {
  const d = parseDate(str(v));
  if (!d) return { end: null };
  const time = new Date(d.getTime() + 9 * 3600_000).toISOString().slice(11, 16);
  if (time === '00:00') return { end: jstDate(new Date(d.getTime() - 60_000)) };
  return { end: jstDate(d), ...(time === '23:59' ? {} : { endTime: time }) };
}

/**
 * 対象地域。APIは「全国 / 北海道 / 青森県 / …」のように、すべての都道府県を並べて返すことがある。全国が含まれていれば「全国」。
 * ほかは、名前をどれも残す（「茨城県、栃木県、…」。短く書くのは出すとき。ここで縮めると、地域でさがしたときに、縮めた分が見つからない）
 */
export function areaOf(raw: string): string {
  const parts = raw.split('/').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return '指定なし';
  return parts.includes('全国') ? '全国' : parts.join('、');
}

/** 説明の文に書く対象地域：多いときは、先頭の3つと全体の数（「茨城県・栃木県・群馬県など8地域」） */
export function areaLabel(area: string): string {
  const parts = area.split('、');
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
 * 題では分からず、公式の説明を自動で読んでも分からない（はっきり「終わった」とは書いていない）が、読んで確かめると、新しい申請を受け付けていない窓口。
 * IDと、その説明の文と、読んだ日を置く（次の年度の窓口はIDが変わるので、そのときは公募として出る）。
 * 説明に「受付は終了いたしました」などとはっきり書いてあるものは、ここに置かない（jgrantsDetail.ts が読む。書きかわれば、公募に戻る）。
 *
 * ENDED とここの確かめ方は、docs/programs-sources.md の「公募が終わっているのに、受付中の日付で残る窓口」。
 * そこに無いIDを足すと test/docs.test.ts が落ちる
 */
export const CLOSED_WINDOWS: ReadonlyMap<string, { quote: string; read: string }> = new Map([
  // 令和6年度 こどもDX推進に向けた医療機関等におけるマイナンバーカード利活用推進事業補助金。新しく希望する人は、次の年度の窓口へ案内している
  ['a0WJ20000087jeOMAQ', { quote: '昨年度（令和６年度）に補助金の交付を受けた医療機関・薬局様へ　消費税及び地方消費税の仕入控除税額報告を受け付けております。', read: '2026-12-24' }]
]);

/** 新しい申請を受け付けていない窓口だと、題で分かるか */
export const isProcedure = (title: string): boolean => {
  const t = title.normalize('NFKC');
  return PROCEDURE.test(t) || ENDED.test(t);
};

/**
 * 補助金の、締切・新しい申請を受け付けていない窓口の印・公式の説明の文を、いまの決まりと、説明から読んだこと（state/grants.json）で付け直す。
 * 通信はしない。何度当てても同じ（説明に合わせて早めた締切は、told.listed の、Jグランツに載っている日付から決め直す）。
 * きょうの日付では変わらない（説明の締切が過ぎたかどうかは、読む側が、きょうの日付で決める）。
 * 読んだあとで、一覧の締切が変わった窓口（延ばした・次の回になった）には、読んだことを当てない（読み直すまで、一覧の日付のまま。
 * 前の回の「受付は終了しました」で、また始まった受付を隠さないように）
 */
export function markGrant(g: JGrant, window?: GrantWindow): JGrant {
  const listed = g.told?.listed ? { end: g.told.listed, time: g.told.listedTime } : { end: g.end, time: g.endTime };
  const read = window && (window.end ?? null) === listed.end ? window : undefined;
  const over = CLOSED_WINDOWS.get(g.id) ?? (read?.over && read.read ? { quote: read.over, read: read.read } : null);
  const due = !over && read?.due && read.read && listed.end && read.due.date < listed.end ? { ...read.due, read: read.read } : null;
  const time = due ? due.time : listed.time;
  const told = over ?? (due && { quote: due.quote, read: due.read, listed: listed.end!, ...(listed.time ? { listedTime: listed.time } : {}) });
  return {
    id: g.id,
    title: g.title,
    area: g.area,
    maxAmount: g.maxAmount,
    start: g.start,
    end: due ? due.date : listed.end,
    ...(time ? { endTime: time } : {}),
    employees: g.employees,
    url: g.url,
    ...(told ? { told: { ...told } } : {}),
    ...(over || isProcedure(g.title) ? { procedure: true as const } : {})
  };
}

/** 一覧の並べ方：締切の近い順（締切の無いものは最後）、同じ日なら題の順 */
export const bySoonestEnd = (a: JGrant, b: JGrant): number => (a.end ?? '9999').localeCompare(b.end ?? '9999') || a.title.localeCompare(b.title, 'ja');

/** 一覧の1行を補助金に（説明は、まだ読んでいない姿） */
export function grantFromApi(row: ApiRow): JGrant | null {
  const id = str(row.id);
  const title = cleanTitle(str(row.title));
  if (!/^[A-Za-z0-9]+$/.test(id) || !title) return null;
  const max = typeof row.subsidy_max_limit === 'number' && row.subsidy_max_limit > 0 ? row.subsidy_max_limit : null;
  return markGrant({
    id,
    title,
    area: areaOf(str(row.target_area_search)),
    maxAmount: max,
    start: day(row.acceptance_start_datetime),
    ...closing(row.acceptance_end_datetime),
    employees: str(row.target_number_of_employees) || null,
    url: `https://www.jgrants-portal.go.jp/subsidy/${id}`
  });
}

/**
 * 題・締切・対象地域・金額から、規則で決まる欄（種類・分野・段階・重要度・題・説明）を作る。
 * 題は Jグランツに載っている名前のまま。受け付けているかどうかは日がたつと変わるので、題にも説明にも書かず、
 * 締切は年つきの日付（と、時刻）で書く（締切そのものは deadline・deadlineTime に入れる）。説明は、です・ますで書く（wording.ts の plainSentence）。
 */
function grantFields(title: string, end: string | null, time: string | undefined, area: string, amount: string | undefined) {
  const stage = stageOf('grant', 1);
  // 題の頭に付く「令和7年度補正予算」は財源の説明なので、分野や重要度の判定からは外す
  const subject = title.replace(/令和\s*\d+\s*年度\s*(第\d次)?\s*(補正|当初)?(予算)?/g, '');
  return {
    type: 'grant' as const,
    theme: themeOf(subject, '', true),
    title,
    summary: `Jグランツに掲載された補助金です。${end ? `締切は${jaDate(end)}${clockText(time)}です。` : ''}対象地域は${areaLabel(area)}です。`,
    stage,
    importance: importanceOf('grant', stage, subject, amount, false)
  };
}

/** 上限額は、画面と同じく、丸めずに書く（shared/yen.ts） */
const amountOf = (g: JGrant): string | undefined => {
  const cap = capText(g.maxAmount);
  return cap ? `上限 ${cap}` : undefined;
};

export function grantToItem(g: JGrant, now: Date): UpdateItem {
  const amount = amountOf(g);
  const f = grantFields(g.title, g.end, g.endTime, g.area, amount);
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
    ...(g.end ? { deadline: g.end, ...(g.endTime ? { deadlineTime: g.endTime } : {}) } : {}),
    links: [{ name: 'Jグランツ', url: g.url }],
    sourceId: 'jgrants',
    firstSeen: now.toISOString(),
    importance: f.importance,
    enriched: 'rules'
  };
}

/** 欄を入れかえる。無い（undefined の）欄は消す。締切の時刻は、締切のすぐあとに置く（grantToItem と同じ並び） */
function withFields(item: UpdateItem, fields: Partial<UpdateItem>): UpdateItem {
  const { deadlineTime, ...next } = { ...item, ...fields };
  return Object.fromEntries(Object.entries(next).flatMap(([k, v]) => (v === undefined ? [] : k === 'deadline' && deadlineTime ? [[k, v], ['deadlineTime', deadlineTime]] : [[k, v]]))) as unknown as UpdateItem;
}

/** 前に作った項目の正式な題。以前の題には「、受付中」を付けていて、そのころの正式な題は originalTitle に残してある */
const titleOf = (item: UpdateItem): string => item.originalTitle ?? item.title.replace(/、受付中$/, '');
/** 前に作った項目の、説明の中の対象地域。です・ますにそろえる前の書き方（「対象地域：全国。」）からも読む */
const areaIn = (item: UpdateItem): string => /対象地域(?:：|は)(.+?)(?:です)?。/.exec(item.summary)?.[1] ?? '指定なし';
/** 新しい申請を受け付けていないと分かった窓口の項目の、説明の1文目（保管用に残す姿：shutGrantItem） */
const SHUT = 'Jグランツに掲載された、新しい申請を受け付けていない窓口です。';

/**
 * 前に作った「動き」の項目を、いまの決まりで作り直す。通信はしない。
 * grant は、補助金の一覧（programs/jgrants.json）にある、同じ窓口のいまの姿。あれば、題・締切・金額・対象地域をそれにそろえる
 * （延びた締切・公式の説明から読んだ締切が、動きの一覧にも届くように）。無ければ（一覧から消えた窓口）、項目に残っている値
 * （正式な題・締切・説明の中の対象地域・金額）だけを使う。
 * 新しい申請を受け付けていない窓口なら null（一覧から外す）。人やAIが整えた項目は、外すかどうかと締切の欄だけを決め、文は変えない。
 */
export function rederiveGrantItem(item: UpdateItem, grant?: JGrant): UpdateItem | null {
  const title = titleOf(item);
  // 公式の説明で受け付けていないと分かった窓口は、一覧から消えたあとは、残した項目の説明（SHUT）で見分ける
  if (grant ? grant.procedure : isProcedure(title) || CLOSED_WINDOWS.has(item.id.replace(/^jgrants:/, '')) || item.summary.startsWith(SHUT)) return null;
  const due = grant ? { deadline: grant.end ?? undefined, deadlineTime: grant.end ? grant.endTime : undefined } : {};
  if (item.enriched !== 'rules') {
    if (!grant) return item;
    // AIが整えた文は、締切を年つきで言っていることがある。締切が変わったら、その文は捨てて、規則の文に戻す（次の回に、AIが整え直す）
    const moved = item.deadline !== due.deadline || (!!item.deadlineTime && item.deadlineTime !== due.deadlineTime);
    if (!moved || item.enriched !== 'ai') return withFields(item, due);
  }
  const amount = grant ? amountOf(grant) : item.amount;
  const area = grant?.area ?? areaIn(item);
  const f = grant ? grantFields(grant.title, grant.end, grant.endTime, area, amount) : grantFields(title, item.deadline ?? null, item.deadlineTime, area, amount);
  return withFields(item, {
    ...f,
    ...(grant ? { amount, ...due } : {}),
    originalTitle: undefined,
    ...(item.enriched === 'rules' ? {} : { enriched: 'rules' as const, qa: undefined, noise: undefined, enrichChecked: undefined })
  });
}

/**
 * 新しい申請を受け付けていないと分かった窓口の項目を、月ごとの保管用ファイルに残す姿（store.ts の reclassifyArchive）。
 * 一覧からは外すが（rederiveGrantItem が null）、前に知らせた項目の番地は開けるように残す。申し込めるように読める「公募中」の段階と
 * 締切を外し、受け付けていないことを説明で言う。集めたときの文は受付中のころのものなので、人やAIが整えた文も、この文にかえる。何度当てても同じ
 */
export function shutGrantItem(item: UpdateItem): UpdateItem {
  const area = areaIn(item);
  return withFields(item, {
    ...grantFields(titleOf(item), null, undefined, area, item.amount),
    summary: `${SHUT}対象地域は${area}です。`,
    enriched: 'rules',
    originalTitle: undefined,
    stage: undefined,
    deadline: undefined,
    deadlineTime: undefined
  });
}

/* ---------- 公式の説明を読む ---------- */

/** 1件の記録（説明が入っている）。一覧には、説明は入っていない */
const detailUrl = (id: string): string => `${API}/id/${id}`;
/** 断られたら、1日は取りに行かない */
const REST_MS = 24 * 3600_000;
/** 読み直すまでの日数：受付は終わったと書いてあるもの（また始まれば、早く一覧に戻す）と、ほか */
const AGAIN_OVER = 3;
const AGAIN = 7;
/** 1回の実行で、取れなかったものがこれだけ続いたら、そこでやめる */
const FAILURES = 2;

const daysAfter = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * 説明を読む順。grants は一覧の姿（grantFromApi）で、題か手で置いたもので外すと決まっているものは読まない。
 *   0. 一覧の締切が、読んだときと変わったもの（読んだことを当てられない：markGrant）・説明の締切が過ぎたもの（延びたかもしれない）
 *   1・2. まだ読んでいないもの：これから「動き」に出る全国向けのものが先、次に、締切の近い順
 *   3. 前に取れなかったもの（次の日から）
 *   4・5. 読んでから日のたったもの：受付は終わったと書いてあったものが先、次に、読んだ日の古い順
 */
export function readQueue(grants: readonly JGrant[], read: GrantsRead, seen: Readonly<Record<string, string>>, today: string): JGrant[] {
  const rank = (g: JGrant): [number, string] | null => {
    const w = read.windows[g.id];
    const end = g.end ?? '9999-12-31';
    if (w?.tried) return w.tried < today ? [3, w.tried] : null;
    if (!w?.read) return [/全国/.test(g.area) && !seen[`jgrants:${g.id}`] ? 1 : 2, end];
    if ((w.end ?? null) !== g.end || (w.due && w.read <= w.due.date && w.due.date < today)) return [0, end];
    return daysAfter(w.read, today) >= (w.over ? AGAIN_OVER : AGAIN) ? [w.over ? 4 : 5, w.read] : null;
  };
  return grants
    .filter(g => !g.procedure)
    .map(g => ({ g, r: rank(g) }))
    .filter((x): x is { g: JGrant; r: [number, string] } => !!x.r)
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1].localeCompare(b.r[1]) || a.g.id.localeCompare(b.g.id))
    .map(x => x.g);
}

/**
 * 公式の説明を、1回の実行で少しずつ読み、受付の終わりを state/grants.json に残す。
 * 1件ずつの記録は、続けて取りに行くと断られる（429）ので、読むのは GRANT_READ_LIMIT 件まで、やり直しはせず、断られたら、そこでやめて1日休む。
 * 記録には添付のファイルが文字にして入っていて大きいので、頭の部分だけを受け取る。
 * ここでの失敗は、収集の失敗にしない（読めなかったものは、一覧の日付のまま出し、次の回に読む）
 */
async function readDetails(ctx: Ctx, grants: readonly JGrant[], read: GrantsRead, today: string): Promise<void> {
  const left = read.refusedAt ? REST_MS - (ctx.now.getTime() - Date.parse(read.refusedAt)) : 0;
  if (GRANT_READ_LIMIT <= 0 || left > 0) {
    ctx.log(`公式の説明：今回は読みません（${left > 0 ? '前に断られてから、1日たっていません' : 'YUKUE_GRANT_READ_LIMIT=0'}）`);
    return;
  }
  delete read.refusedAt;
  let done = 0;
  let found = 0;
  let missed = 0;
  let failures = 0;
  for (const g of readQueue(grants, read, ctx.state.seen, today).slice(0, GRANT_READ_LIMIT)) {
    let detail: string | null = null;
    /** ここでやめるわけ（断られた・続けて取れなかった） */
    let stop = '';
    try {
      const page = await ctx.http.get(detailUrl(g.id), { accept: 'application/json', conditional: false, cut: true, maxBytes: HEAD_BYTES, retries: 0 });
      detail = detailOf(page.text);
      failures = 0;
    } catch (e) {
      if (e instanceof RobotsDisallowed || (e instanceof HttpError && (e.status === 403 || e.status === 429 || e.status >= 500))) {
        read.refusedAt = ctx.now.toISOString();
        stop = `断られたので、ここでやめて1日休みます（${e.message}）`;
      // その窓口の記録だけが無い（404 など）のは、続けて取れないのとはちがう
      } else if (!(e instanceof HttpError) && ++failures >= FAILURES) stop = '続けて取れなかったので、ここでやめます';
    }
    if (detail === null) {
      // 前に読んだことは残し、次からは、ほかのものを先に読む（いつも取れない1件のために、ほかが読めなくならないように）
      read.windows[g.id] = { ...read.windows[g.id], tried: today };
      missed++;
      if (!stop) continue;
      ctx.log(`公式の説明：${stop}`);
      break;
    }
    const facts = factsOf(detail, g, today);
    read.windows[g.id] = { read: today, ...(g.end ? { end: g.end } : {}), ...facts };
    done++;
    if (facts.over || facts.due) found++;
  }
  const unread = grants.filter(g => !g.procedure && !read.windows[g.id]?.read).length;
  ctx.log(`公式の説明：${done}件を読み、${found}件に受付の終わりが書いてありました${missed ? `（取れなかったもの ${missed}件）` : ''}。まだ読んでいないもの ${unread}件`);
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
    const listed = [...byId.values()].filter(g => !g.end || g.end >= today);
    // 公式の説明を少し読んでから、読んだこと（受付の終わり）を、締切と印に当てる。一覧から消えた窓口の分は忘れる
    const read: GrantsRead = (ctx.state.grants ??= { windows: {} });
    const ids = new Set(listed.map(g => g.id));
    read.windows = Object.fromEntries(Object.entries(read.windows).filter(([id]) => ids.has(id)));
    await readDetails(ctx, listed, read, today);
    const grants = listed
      .map(g => markGrant(g, read.windows[g.id]))
      .sort(bySoonestEnd);
    // 全国向けで、まだ見ていない公募だけを「動き」に出す（新しい申請を受け付けていない窓口と、説明の締切が過ぎたものは出さない）。
    // 数が多いので、上限額の大きい順に絞る
    const fresh = grants.filter(g => /全国/.test(g.area) && !g.procedure && !(g.end && g.end < today) && !ctx.state.seen[`jgrants:${g.id}`]);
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
