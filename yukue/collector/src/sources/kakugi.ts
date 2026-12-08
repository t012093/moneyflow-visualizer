import { parse } from 'node-html-parser';
import type { Stage, UpdateItem, UpdateType } from '../../../shared/types.ts';
import { classify, importanceOf, stageOf, themeOf } from '../classify.ts';
import { extractAmount, shortId, shortJaDate, toHalfWidth } from '../text.ts';
import type { Source } from './types.ts';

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

function decisionOf(it: KakugiItem): CabinetDecision {
  const mark = /（(決定|了解|報告)）$/.exec(it.title)?.[1] as CabinetDecision | undefined;
  if (mark) return mark;
  if (/^配布/.test(it.section)) return '配布';
  if (/^報告/.test(it.section)) return '報告';
  return '決定';
}

/** 説明の1文目の、閣議での扱いの言い方（「12月4日の閣議で決定。」「…閣議で、資料として配布。」） */
const howOf = (day: string, decision: CabinetDecision): string => (decision === '配布' ? `${day}の閣議で、資料として配布。` : `${day}の閣議で${decision}。`);

/**
 * 公布・法律案・政令の欄でない案件（一般案件など）の種類と段階。集めたときも、当て直すとき（rederiveKakugiItem）も、この1つの決まりで決める。
 * 制度の案件は、閣議で決めた・了解したものなら、その段階（「閣議決定」「閣議了解」。題が「開始」を言うときは「開始」）。
 * 報告や、配っただけの資料は、決めたことではないので、題のことばが言う段階だけ（なければ段階なし）
 */
export function cabinetFields(title: string, ministry: string, decision: CabinetDecision): { type: UpdateType; stage?: Stage } {
  const c = classify({ title, ministry, boost: 6 });
  const type: UpdateType = c.type === 'news' ? 'system' : c.type;
  if (type !== 'system' || decision === '報告' || decision === '配布') return { type, ...(c.stage ? { stage: c.stage } : {}) };
  if (c.stage && c.stage.index > 2) return { type, stage: c.stage };
  return { type, stage: stageOf('system', 2, decision === '了解' ? '閣議了解' : '閣議決定') };
}

/** 案件を動きにする。同じ府省の似た案件が4件以上続くときは、先頭の1件にまとめる。 */
export function kakugiToItems(items: KakugiItem[], key: string, url: string, now: Date): UpdateItem[] {
  const date = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
  const day = shortJaDate(date);
  const built: { group: string; item: UpdateItem }[] = [];
  for (const it of items) {
    const decision = decisionOf(it);
    const title = it.title.replace(/（(決定|了解|報告)）$/, '');
    const c = classify({ title, ministry: it.ministry, boost: 6 });
    let type: UpdateType;
    let stage: Stage | undefined;
    let how: string;
    if (/^公布/.test(it.section)) {
      type = TAX.test(title) ? 'tax' : 'law';
      stage = type === 'tax' ? stageOf('tax', 4, '公布') : stageOf('law', 4);
      how = `${day}の閣議で、公布を決定。`;
    } else if (it.section === '法律案') {
      type = TAX.test(title) ? 'tax' : 'law';
      stage = type === 'tax' ? stageOf('tax', 2) : stageOf('law', 1);
      how = `${day}の閣議で、法律案を決定。国会に提出される。`;
    } else if (it.section === '政令') {
      type = 'system';
      stage = stageOf('system', 2, '政令を決定');
      how = `${day}の閣議で、政令を決定。`;
    } else {
      ({ type, stage } = cabinetFields(title, it.ministry, decision));
      how = howOf(day, decision);
    }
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
        // 政令は数が多く、法律の施行日や細目を決めるものが大半なので、ほかの案件より下に置く
        importance: importanceOf(type, stage, title, amount, noise, it.section === '政令' ? -10 : 6),
        ...(noise ? { noise: true } : {}),
        enriched: 'rules'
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
 * 前の決まり（印のない案件を、欄を見ずにすべて「決定」と書いていた）で集めた、配布の欄の資料か。
 * 欄は項目に残っていないので、題の書き方で見分ける。これまでに読んだ閣議案件のページ（テストの2つのページと、
 * 令和8年11月17日・12月1日の回のページ）では、一般案件・国会提出案件・人事の欄の案件の名前は、どれも「…について」で終わり、
 * 配布の欄の資料（「労働力調査報告」「〇〇選挙結果調」）はそうでなかった。これはページで見てきた書き方で、決まりとして書かれたものではない。
 * 配布の資料は、定型の扱い（noise）にしていたので、それも条件にする。
 * いまの決まりで集めた配布の資料は、説明に「資料として配布」と書くので（howOf）、この見分けが要るのは前の項目だけ。
 * 題の書き方は決まりではないので、この見分けは、官邸のページを読んで確かめた回（HANDED_MEETINGS）の項目にだけ使う。
 * ほかの回の項目は、決めた案件の名前が「…について」で終わらなくても、集めたときに書いた扱いのままにする
 * （いまの決まりで集めた「決定」を、題の形だけで「配布」と書き換えないため）
 */
const handedOld = (item: UpdateItem): boolean =>
  !!item.noise && !/について$/.test(item.title) && HANDED_MEETINGS.has(item.id.split(':')[1] ?? '');

/**
 * 前の決まりで集めた回のうち、官邸の閣議案件のページを読んで、配布の欄の資料が「決定」と保存されていると確かめた回
 * （令和8年11月17日・11月20日・12月1日。どの回も、決めた案件の名前は「…について」で終わり、配布の欄の資料はそうでなかった）
 */
const HANDED_MEETINGS = new Set(['2026111701', '2026112001', '2026120101']);

/**
 * 保存した閣議案件の項目に、いまの決まりを当て直す（reclassify。通信はしない）。
 * 欄は項目に残っていないので、集めたときに書いた説明の1文目（howOf）から読み戻す。
 * 公布・法律案・政令の欄（「公布を決定」「法律案を決定」「政令を決定」）は、段階を欄で決めているので触らない。
 * 前の決まりが「決定」と書いた配布の欄の資料（handedOld）は、説明の1文目も「…の閣議で、資料として配布。」に書き直す。
 * AIや人が整えた項目には触らない。
 */
export function rederiveKakugiItem(item: UpdateItem): UpdateItem {
  if (item.enriched !== 'rules') return item;
  const m = /の閣議で(?:(決定|了解|報告)|、(資料として配布))。/.exec(item.summary);
  if (!m) return item;
  const handed = m[1] === '決定' && handedOld(item);
  const decision = (handed ? '配布' : m[1] ?? '配布') as CabinetDecision;
  const { type, stage } = cabinetFields(item.title, item.ministry, decision);
  const next: UpdateItem = { ...item, type, importance: importanceOf(type, stage, item.title, item.amount, !!item.noise, 6) };
  if (handed) next.summary = item.summary.replace('の閣議で決定。', 'の閣議で、資料として配布。');
  if (stage) next.stage = stage; else delete next.stage;
  return next;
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
