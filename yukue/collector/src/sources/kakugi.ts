import { parse } from 'node-html-parser';
import type { Stage, UpdateItem, UpdateType } from '../../../shared/types.ts';
import { cabinetOrder, classify, importanceOf, stageOf, STAGES, themeOf } from '../classify.ts';
import { extractAmount, shortId, toHalfWidth } from '../text.ts';
import type { Source } from './types.ts';
import { JA_DAY, jaDate } from './wording.ts';

const INDEX = 'https://www.kantei.go.jp/jp/kakugi/index.html';

export interface KakugiItem {
  /** 一般案件／国会提出案件／法律案／政令／公布（法律）／人事／配布 */
  section: string;
  title: string;
  /** ページに書かれているままの文字（全角の数字を含む）。その案件の位置へのリンクに使う */
  raw: string;
  ministry: string;
}

/** 閣議案件の一覧ページから、各回のページを新しい順に返す。key は「日付8桁＋回2桁」。 */
export function parseKakugiIndex(html: string, base: string): { key: string; url: string }[] {
  const found = new Map<string, string>();
  for (const m of html.matchAll(/href="(\/jp\/kakugi\/\d{4}\/kakugi-(\d{10})\.html)"/g)) found.set(m[2], new URL(m[1], base).toString());
  return [...found].sort((a, b) => b[0].localeCompare(a[0])).map(([key, url]) => ({ key, url }));
}

/**
 * 1回分の閣議案件。案件名の段落の次に、右寄せで担当府省が書かれている（「同上」は直前と同じ）。
 * ページの作りは2通りある：いまの作り（.article-content の中、右寄せは style）と、
 * 令和8年の初めごろまでの作り（article の .block-center の中、右寄せは class="aly_tx_right"）。
 * 案件のあとに続く「議事録」などの囲み（section）の中は、案件ではないので読まない。
 */
export function parseKakugiMeeting(html: string): KakugiItem[] {
  const root = parse(html);
  const body = root.querySelector('.article-content') ?? root.querySelector('article .block-center');
  if (!body) return [];
  /** 案件の並びの中に入れ子になった囲み（議事録へのリンクなど）の中か */
  const nested = (el: { parentNode: unknown }): boolean => {
    for (let p = el.parentNode as { tagName?: string; parentNode: unknown } | null; p && p !== body; p = p.parentNode as typeof p) {
      if (p.tagName === 'SECTION') return true;
    }
    return false;
  };
  const items: KakugiItem[] = [];
  let section = '';
  let lastMinistry = '';
  for (const el of body.querySelectorAll('h2, p')) {
    if (nested(el)) continue;
    const raw = el.text.replace(/\s+/g, ' ').trim();
    const txt = toHalfWidth(raw);
    if (!txt) continue;
    if (el.tagName === 'H2') { section = txt.replace(/\s/g, ''); lastMinistry = ''; continue; }
    if (!section || section === '用語解説') continue;
    const right = /text-align:\s*right/i.test(el.getAttribute('style') ?? '') || /(^|\s)aly_tx_right(\s|$)/.test(el.getAttribute('class') ?? '');
    if (right) {
      const name = txt.replace(/^[（(]\s*|\s*[）)]$/g, '');
      const ministry = name === '同上' ? lastMinistry : name;
      lastMinistry = ministry;
      const last = items[items.length - 1];
      if (last && last.section === section && !last.ministry) last.ministry = ministry;
      continue;
    }
    items.push({ section, title: txt, raw, ministry: '' });
  }
  return items;
}

/** 1ページに案件が並ぶので、その案件の場所を指すリンクにする（対応するブラウザでは、そこまで移動して強調される）。 */
export function itemUrl(pageUrl: string, raw: string): string {
  const head = raw.replace(/（(決定|了解|報告)）$/, '').slice(0, 80);
  return `${pageUrl}#:~:text=${encodeURIComponent(head).replace(/-/g, '%2D')}`;
}

const TAX = /税/;
const ROUTINE = /報告書及び同報告書に付する|答弁書|海外出張|叙位|叙勲|褒章|臨時代理|信任状|解任状|特命全権|の指定について$/;

/**
 * 閣議での扱い。案件名の後ろの（決定）（了解）（報告）の印のとおり。印がなければ欄から：
 * 「配布」の欄は資料を配っただけ（ページの用語解説：閣議席上に資料を配布するもの）、「報告」の欄は報告。
 * ほかの欄（一般案件・国会提出案件・法律案・政令・公布・人事）は、用語解説のとおり内閣が決めるもの
 */
export type CabinetDecision = '決定' | '了解' | '報告' | '配布';
/** 案件名の後ろの印 */
export type CabinetMark = NonNullable<UpdateItem['mark']>;

const MARK = /（(決定|了解|報告)）$/;

/** ページの案件名の後ろの印（なければ undefined） */
export const markOf = (title: string): CabinetMark | undefined => MARK.exec(title)?.[1] as CabinetMark | undefined;

function decisionOf(section: string, mark: CabinetMark | undefined): CabinetDecision {
  if (mark) return mark;
  if (/^配布/.test(section)) return '配布';
  if (/^報告/.test(section)) return '報告';
  return '決定';
}

/**
 * 説明の1文目の、閣議での扱いの言い方（「2026年12月4日（金）の閣議で決定されました。」「…閣議で、資料として配布されました。」）。
 * 説明は、です・ますで、日付は年と曜日も書く（sources/wording.ts の plainSentence と jaDate）
 */
const howOf = (day: string, decision: CabinetDecision): string => (decision === '配布' ? `${day}の閣議で、資料として配布されました。` : `${day}の閣議で${decision}されました。`);
/** 公布・法律案・政令の欄の、説明の1文目（「2026年12月4日（金）の閣議で、政令が決定されました。」） */
const sectionHow = (day: string, what: '公布' | '法律案' | '政令'): string =>
  what === '法律案' ? `${day}の閣議で、法律案が決定されました。国会に提出されます。` : `${day}の閣議で、${what}が決定されました。`;
/**
 * 集めたときに書く説明の1文目（howOf と sectionHow）。当て直すときは、ここを書き直し、続く文は残す。
 * 年と曜日を書く前の言い方（「12月4日の閣議で決定されました。」）と、です・ますにそろえる前の言い方（「12月4日の閣議で決定。」「…、公布を決定。」
 * 「…、法律案を決定。国会に提出される。」）も読む。1が決定・了解・報告、2が配布、3が公布・政令、4が法律案
 */
const HOW = new RegExp(`^${JA_DAY}の閣議で(?:(決定|了解|報告)(?:されました)?。|、資料として(配布)(?:されました)?。|、(公布|政令)(?:を決定|が決定されました)。|、(法律案)(?:を決定。国会に提出される|が決定されました。国会に提出されます)。)`);
/** 読んだ1文目（HOW）を、同じ扱いのまま、いまの言い方にする。閣議の日は、項目の日付（date。kakugiToItems） */
function howAgain(m: RegExpExecArray, date: string): string {
  const day = jaDate(date);
  if (m[1]) return howOf(day, m[1] as CabinetDecision);
  if (m[2]) return howOf(day, '配布');
  return sectionHow(day, (m[3] ?? m[4]) as '公布' | '法律案' | '政令');
}

/**
 * 公布・法律案・政令の欄でない案件（一般案件など）の種類と段階。集めたときも、当て直すとき（rederiveKakugiItem）も、この1つの決まりで決める。
 * 閣議で決めた・了解した案件は、その段階（「閣議決定」「閣議了解」）。段階の並びに閣議の段階がある制度・法律・税は、題のことばによらず
 * この段階にする（「〇〇を開始することについて（決定）」は、始めると決めたので「開始」ではない。「税制改正の大綱について（決定）」は
 * 与党の大綱でなく閣議決定）。予算の並び（政府案・執行・決算など）には閣議の段階がないので、題のことばが言う段階のまま。
 * 報告や、配っただけの資料は、閣議で何かを決めたのではないので、題のことばが段階を言っていても段階にしない
 */
export function cabinetFields(title: string, ministry: string, decision: CabinetDecision): { type: UpdateType; stage?: Stage } {
  const c = classify({ title, ministry, boost: 6 });
  const type: UpdateType = c.type === 'news' ? 'system' : c.type;
  if (decision === '報告' || decision === '配布') return { type };
  const label = decision === '了解' ? '閣議了解' : '閣議決定';
  if (type === 'system') return { type, stage: stageOf('system', 2, label) };
  if (type === 'law' || type === 'tax') return { type, stage: stageOf(type, STAGES[type].indexOf('閣議決定'), label) };
  return { type, ...(c.stage ? { stage: c.stage } : {}) };
}

/**
 * 閣議案件の種類・段階・説明の1文目・重要度の加点。欄（section）と印（mark）は、首相官邸の閣議案件のページに書かれているまま。
 * 集めたとき（kakugiToItems）も、保存した項目に当て直すとき（rederiveKakugiItem）も、この1つの決まりで決める。
 * 公布・法律案・政令の欄は、欄で段階が決まる。ほかの欄は、閣議での扱い（cabinetFields）
 */
export function cabinetItem(title: string, ministry: string, section: string, mark: CabinetMark | undefined, date: string): { type: UpdateType; stage?: Stage; how: string; boost: number } {
  const day = jaDate(date);
  if (/^公布/.test(section)) {
    const type: UpdateType = TAX.test(title) ? 'tax' : 'law';
    return { type, stage: type === 'tax' ? stageOf('tax', 4, '公布') : stageOf('law', 4), how: sectionHow(day, '公布'), boost: 6 };
  }
  if (section === '法律案') {
    const type: UpdateType = TAX.test(title) ? 'tax' : 'law';
    return { type, stage: type === 'tax' ? stageOf('tax', 2) : stageOf('law', 1), how: sectionHow(day, '法律案'), boost: 6 };
  }
  // 政令は、題が閣議で政令を決めたと言う府省の発表と同じ1つの決まり（classify.ts の cabinetOrder）。ほかの案件より下に置く
  if (section === '政令') return { ...cabinetOrder(), how: sectionHow(day, '政令') };
  const decision = decisionOf(section, mark);
  const { type, stage } = cabinetFields(title, ministry, decision);
  return { type, ...(stage ? { stage } : {}), how: howOf(day, decision), boost: 6 };
}

/** 案件を動きにする。同じ府省の似た案件が4件以上続くときは、先頭の1件にまとめる。 */
export function kakugiToItems(items: KakugiItem[], key: string, url: string, now: Date): UpdateItem[] {
  const date = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
  const built: { group: string; item: UpdateItem }[] = [];
  for (const it of items) {
    const mark = markOf(it.title);
    const title = it.title.replace(MARK, '');
    const c = classify({ title, ministry: it.ministry, boost: 6 });
    const { type, stage, how, boost } = cabinetItem(title, it.ministry, it.section, mark, date);
    const noise = it.section === '人事' || it.section === '配布' || c.noise || ROUTINE.test(title);
    const amount = extractAmount(title);
    const ministry = it.ministry.replace(/^（|）$/g, '') || '閣議案件';
    built.push({
      group: `${it.section}|${ministry}|${title.slice(0, 5)}`,
      item: {
        id: `kakugi:${key}:${shortId(title)}`,
        date,
        type,
        theme: themeOf(title, ministry),
        title,
        summary: how,
        ministry,
        ...(amount ? { amount } : {}),
        ...(stage ? { stage } : {}),
        links: [{ name: '首相官邸 閣議案件', url: itemUrl(url, it.raw) }],
        sourceId: 'kakugi',
        firstSeen: now.toISOString(),
        importance: importanceOf(type, stage, title, amount, noise, boost),
        ...(noise ? { noise: true } : {}),
        enriched: 'rules',
        // ページの欄と印。当て直し（rederiveKakugiItem）は、説明の文からでなく、これから閣議での扱いを読む
        section: it.section,
        ...(mark ? { mark } : {})
      }
    });
  }
  const counts = new Map<string, number>();
  for (const b of built) counts.set(b.group, (counts.get(b.group) ?? 0) + 1);
  const used = new Set<string>();
  const out: UpdateItem[] = [];
  for (const b of built) {
    const n = counts.get(b.group) ?? 1;
    if (n < 4) { out.push(b.item); continue; }
    if (used.has(b.group)) continue;
    used.add(b.group);
    out.push({ ...b.item, summary: `${b.item.summary}同じ種類の案件が、ほかに${n - 1}件あります。` });
  }
  return out;
}

/**
 * 保存した閣議案件の項目に、いまの決まりを当て直す（reclassify。通信はしない）。AIや人が整えた項目には触らない。
 * - 欄と印（section・mark）を持つ項目は、それから種類・段階・説明の1文目・重要度を、集めたときと同じ決まり（cabinetItem）で作り直す
 *   （説明の2文目からは残す。「同じ種類の案件が、ほかに3件あります。」など）
 * - 持たない項目（欄を保存する前に集め、ページを読み直せなかったもの）は、集めたときに書いた説明の1文目（HOW）から
 *   閣議での扱いを読み戻す。公布・法律案・政令の欄の言い方（「公布が決定されました」など）なら、種類や段階には触らない。
 *   説明の1文目が言う扱いは書き換えない（欄が分からないので、保存したときの扱いのままにする）。言い方だけ、いまの言い方（です・ますと、年と曜日のある日付）にする
 * 分野は、欄の有る無しや説明の1文目によらず、どの項目も集めたとき（kakugiToItems）と同じ1つの呼び方（themeOf に題と担当府省）で決め直す
 * （前の決まりで発表元から付けた分野を、いまの決まりが付けないのに残さない）
 */
export function rederiveKakugiItem(given: UpdateItem): UpdateItem {
  if (given.enriched !== 'rules') return given;
  const theme = themeOf(given.title, given.ministry);
  const item = theme === given.theme ? given : { ...given, theme };
  if (item.section) {
    const r = cabinetItem(item.title, item.ministry, item.section, item.mark, item.date);
    const next: UpdateItem = { ...item, type: r.type, importance: importanceOf(r.type, r.stage, item.title, item.amount, !!item.noise, r.boost) };
    if (HOW.test(item.summary)) next.summary = item.summary.replace(HOW, r.how);
    if (r.stage) next.stage = r.stage; else delete next.stage;
    return next;
  }
  const m = HOW.exec(item.summary);
  if (!m) return item;
  const summary = item.summary.replace(HOW, howAgain(m, item.date));
  const decision = (m[1] ?? m[2]) as CabinetDecision | undefined;
  if (!decision) return summary === item.summary ? item : { ...item, summary };
  const { type, stage } = cabinetFields(item.title, item.ministry, decision);
  const next: UpdateItem = { ...item, summary, type, importance: importanceOf(type, stage, item.title, item.amount, !!item.noise, 6) };
  if (stage) next.stage = stage; else delete next.stage;
  return next;
}

/**
 * 保存した閣議案件の項目に、その回のページの欄と印を書き入れる（一度だけの作業。fill-kakugi コマンド）。
 * 項目とページの案件は、項目のリンクの位置（itemUrl）か、案件名（印を外したもの）がそのまま同じものどうしで合わせる。
 * 合わせられなかった項目は、そのまま返す（unmatched）。欄をもう持っている項目には触らない。
 * AIが整えた項目にも欄は書き入れる（当て直しは、AIが整えた項目の文や段階には触らない）
 */
export function fillSections(items: UpdateItem[], pageUrl: string, parsed: KakugiItem[]): { items: UpdateItem[]; filled: UpdateItem[]; unmatched: UpdateItem[] } {
  const byUrl = new Map(parsed.map(p => [itemUrl(pageUrl, p.raw), p] as const));
  const byTitle = new Map<string, KakugiItem | null>();
  // 同じ案件名がページに2つあれば、案件名では合わせない
  for (const p of parsed) { const t = p.title.replace(MARK, ''); byTitle.set(t, byTitle.has(t) ? null : p); }
  const filled: UpdateItem[] = [];
  const unmatched: UpdateItem[] = [];
  const out = items.map(item => {
    if (item.sourceId !== 'kakugi' || item.section || item.links[0]?.url.split('#')[0] !== pageUrl) return item;
    const p = byUrl.get(item.links[0].url) ?? byTitle.get(item.originalTitle ?? item.title) ?? undefined;
    if (!p) { unmatched.push(item); return item; }
    const mark = markOf(p.title);
    const next: UpdateItem = { ...item, section: p.section, ...(mark ? { mark } : {}) };
    filled.push(next);
    return next;
  });
  return { items: out, filled, unmatched };
}

/**
 * 保存した閣議案件が、ページの欄と印に合っているか（reclassify --check と、データのテストで確かめる）。合わない項目ごとに、合わないところを文で返す。
 * - 配布・報告の欄の案件と、（報告）の印の案件は、段階を持たず、説明に「決定」と書かない
 * - （決定）（了解）の印のある、一般案件・国会提出案件・人事などの欄の案件は、説明の1文目が「（項目の日付）の閣議で決定されました。」「…の閣議で了解されました。」。
 *   段階の並びに閣議の段階がある種類（制度・法律・税）なら、段階はちょうど「閣議決定」「閣議了解」（予算の並びには閣議の段階がない）
 * 公布・法律案・政令の欄は、欄で段階が決まる（cabinetItem）ので、ここでは見ない
 */
export function cabinetMismatches(items: UpdateItem[]): string[] {
  const out: string[] = [];
  for (const i of items) {
    if (i.sourceId !== 'kakugi' || !i.section || i.enriched !== 'rules') continue;
    const wrong: string[] = [];
    if (/^(?:配布|報告)/.test(i.section) || i.mark === '報告') {
      if (i.stage) wrong.push(`配った資料や報告に、段階「${i.stage.label}」が付いています`);
      if (/決定/.test(i.summary)) wrong.push('配った資料や報告の説明に「決定」と書いてあります');
    } else if (i.mark && !/^(?:公布|法律案|政令)/.test(i.section)) {
      if (!i.summary.startsWith(`${jaDate(i.date)}の閣議で${i.mark}されました。`)) wrong.push(`説明の1文目が「…の閣議で${i.mark}されました。」ではありません`);
      if ((i.type === 'system' || i.type === 'law' || i.type === 'tax') && i.stage?.label !== `閣議${i.mark}`) wrong.push(`段階が「閣議${i.mark}」ではありません（${i.stage?.label ?? '段階なし'}）`);
    }
    if (wrong.length) out.push(`${i.id}（${i.section}${i.mark ? `／${i.mark}` : ''}）${i.title.slice(0, 30)}：${wrong.join('。')}`);
  }
  return out;
}

export function kakugiSource(maxMeetings = 4): Source {
  return {
    id: 'kakugi',
    name: '首相官邸 閣議案件',
    kind: 'html',
    url: INDEX,
    async run(ctx) {
      const index = await ctx.http.get(INDEX, { accept: 'text/html' });
      if (index.notModified || !index.changed) return { items: [], fetched: 0, unchanged: true };
      const listed = parseKakugiIndex(index.text, INDEX);
      // 読み残しがあるうちは、一覧が変わっていなくても次の実行でもう一度見る
      const revisit = () => { delete ctx.state.http[INDEX]; };
      if (!listed.length) {
        revisit();
        throw new Error('閣議案件の一覧から、各回のページを見つけられませんでした（ページの作りが変わった可能性があります）');
      }
      const unseen = listed.filter(m => !ctx.state.seen[`kakugi:${m.key}`]);
      const out: UpdateItem[] = [];
      let fetched = 0;
      let done = 0;
      /** 案件を1件も読み取れなかった回（ページの作りが変わったときに起きる）。見たことにはせず、次の実行でもう一度試す */
      const unreadable: string[] = [];
      for (const m of unseen.slice(0, maxMeetings)) {
        try {
          const page = await ctx.http.get(m.url, { accept: 'text/html', conditional: false });
          const parsed = parseKakugiMeeting(page.text);
          if (!parsed.length) {
            unreadable.push(m.key);
            ctx.log(`閣議 ${m.key}: 案件を読み取れませんでした（ページの作りが変わった可能性があります。次の実行でもう一度試します）`);
            continue;
          }
          fetched += parsed.length;
          out.push(...kakugiToItems(parsed, m.key, m.url, ctx.now));
          ctx.state.seen[`kakugi:${m.key}`] = ctx.now.toISOString();
          done++;
          ctx.log(`閣議 ${m.key}: ${parsed.length}件`);
        } catch (e) {
          // 1回分が取れなくても、そこまでに読めた回は生かす。取れなかった回は、次の実行でもう一度試す
          if (!done) { revisit(); throw e; }
          ctx.log(`閣議 ${m.key} を取得できませんでした（次の実行でもう一度試します）: ${e instanceof Error ? e.message : String(e)}`);
          break;
        }
      }
      if (done < unseen.length) revisit();
      // 読めた回が1つもなく、読み取れない回だけだったときは、この情報源の失敗として知らせる
      if (!done && unreadable.length) {
        throw new Error(`閣議案件のページから案件を読み取れませんでした（ページの作りが変わった可能性があります）: ${unreadable.join('、')}`);
      }
      return { items: out, fetched };
    }
  };
}
