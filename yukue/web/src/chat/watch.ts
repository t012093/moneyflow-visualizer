/**
 * 「AIに聞く」のうち、ウォッチに関わる聞き方。ほかの聞き方より先に、手元の規則で答える（プロトタイプの watchAnswer）。
 *   ・「〜は、その後どうなった？」……案件の進み具合と、まだ決まっていないこと（「この件」なら、政策の動きで開いている項目）
 *   ・「〜が決まったら教えて」……その案件をウォッチに足す（決まっていない点の名前が入っていれば、その点を答える）
 *   ・「〜が出たら教えて」「〜を待ち受けたい」……条件にして待ち受ける（近い条件がすでにあれば、それを使う）
 *   ・「締切が近いものは？」「いま何をウォッチしている？」「待ち受けって何？」
 * 「出たら」を含むだけの質問（「補助金が出たらどうなる？」）は、頼みごととしては受け取らない。
 */
import { eventDateLabel } from '../lib/dates.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import { isMoving, nextStepName, stepName } from '../lib/matters.ts';
import {
  BASIS,
  byDeadline,
  COND_FIELDS,
  COND_LABELS,
  deadlinePhrase,
  deadlineRank,
  deadlineTile,
  exampleConditions,
  hitsOf,
  isFreshEvent,
  jgrantKey,
  nearCondition,
  readCond,
  standPhrase,
  summarizeWatch,
  type Condition,
  type WatchState,
  type WatchSummary
} from '../lib/watch.ts';
import type { Matter, OpenPoint, SourceLink } from '../types.ts';
import { safeLinks } from '../lib/updates.ts';
import type { ChatContext, ChatReply } from './types.ts';

const WHEN_NEW = /出たら|でたら|始まったら/;
const WHEN_SET = /決まったら|きまったら|分かったら|わかったら|進んだら|動いたら|動きがあったら|成立したら|施行されたら/;

/** 「この件」「それ」など、名前のかわりの言い方 */
const vague = (s: string): boolean => !s || /^(これ|この|それ|その|あれ)/.test(s);
/** 決まっていない点の短い名前。段階の線の札と同じ名前（s）を使い、無ければ問いのかっこの前（「規模（総額）」→「規模」） */
export const ptName = (o: Pick<OpenPoint, 'q' | 's'>): string => o.s?.trim() || (o.q.split(/[（(]/)[0] ?? o.q);

/** 問いの中の、意味のある語（「介護報酬・障害福祉報酬の改定」→「介護報酬」「障害福祉報酬」）。3文字以上で、ありふれたことばは除く */
const pointWords = (q: string): string[] =>
  q
    .normalize('NFKC')
    .split(/[（）()「」、・のをはがにとやへでなど\s]+/)
    .filter(w => w.length >= 3 && !GENERIC.test(w));

/**
 * 質問が、その決まっていない点の名前を言っているか。
 * 札の短い名前（「燃料油」「日程」）、問いのかっこの前（「規模」）、問いの中の意味のある語（「介護報酬」）のどれかが入っていればよい
 */
export function mentionsPoint(question: string, o: Pick<OpenPoint, 'q' | 's'>): boolean {
  const q = question.normalize('NFKC');
  const names = [o.s?.trim() ?? '', o.q.split(/[（(]/)[0]?.trim() ?? '', ...pointWords(o.q)].map(x => x.normalize('NFKC'));
  return names.some(n => n.length >= 2 && q.includes(n));
}

/** いちばん長く続けて同じ文字の並び */
function lcs(a: string, b: string): number {
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      let k = 0;
      while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) k++;
      if (k > best) best = k;
    }
  }
  return best;
}

/** 名前の言い方を区切る助詞など（「商法の改正案」→「商法」「改正案」） */
const NAME_SEP = /及び|並びに|について|に関する|[のはがをにとやへで、・]/;
/** それだけでは、どの案件か決められないことば */
const GENERIC = /^(法律|法案|法律案|改正|改正案|改正法|一部|予算|予算案|補助金|助成金|制度|措置|案件|案|件|政府|国会)$/;

/**
 * 質問の中の名前が、案件の題にどれだけ似ているか（文字の数）。
 * 続けて同じ文字の並びの長さと、名前を区切った語ごとの重なりの合計の、大きいほう。
 * 語ごとの合計は、ありふれたことば（「改正案」など）だけが重なるときは数えない
 * （「商法の改正案」は「商法及び国際海上物品運送法の一部を改正する法律案」に、「商法」2文字＋「改正」2文字で似ている）。
 */
export function nameScore(body: string, title: string): number {
  const t = title.normalize('NFKC').replace(/\s/g, '');
  const b = body.normalize('NFKC').replace(/\s/g, '');
  let parts = 0;
  let distinct = false;
  for (const seg of b.split(NAME_SEP)) {
    if (seg.length < 2) continue;
    const n = lcs(seg, t);
    if (n < 2) continue;
    parts += n;
    if (!GENERIC.test(seg)) distinct = true;
  }
  return Math.max(lcs(b, t), distinct ? parts : 0);
}

function summaryOf(ctx: ChatContext): WatchSummary {
  const { model, state, today } = ctx;
  return summarizeWatch(state.watch, model.watchIndex, { matterOf: model.matterOf, themeName: model.themeName }, today);
}

const isWatched = (ctx: ChatContext, id: string): boolean => ctx.state.watch.matters.some(m => m.id === id);

/**
 * このタブの中だけにあるか（ウォッチがこのブラウザーに保存できていなくて、保存されているウォッチにはない。ChatContext の storedWatch）。
 * has は、そのウォッチにあるかを見る。保存できていれば false（components/WatchBits.tsx の useWatchKept と同じ見方）
 */
const onlyHere = (ctx: ChatContext, has: (w: WatchState) => boolean): boolean => !!ctx.storedWatch && has(ctx.state.watch) && !has(ctx.storedWatch);

/** 「政策の動き」で開いている項目の案件。「この件」と聞かれたときの相手 */
function ctxMatter(ctx: ChatContext): Matter | null {
  const { state, model } = ctx;
  return state.view === 'updates' && state.openUp ? model.matterOf(model.matterIdOf(state.openUp)) : null;
}

/**
 * 名前（またはかぎかっこの題）から案件をさがす。似ている度合いが min 文字に届かなければ null。
 * さがす先は、ウォッチ中の案件、案件の一覧、まだどの案件にも入っていない段階の付いた動き（1件だけの案件として）の順で、
 * 同じ度合いなら先にあるほう。
 */
function pickMatter(body: string, quoted: string | undefined, min: number, ctx: ChatContext): Matter | null {
  const { model, state } = ctx;
  const watched = state.watch.matters.map(w => model.matterOf(w.id)).filter((m): m is Matter => !!m);
  const listed = new Set([...watched, ...model.matters].map(m => m.id));
  const staged = model.updates
    .filter(u => u.stage && !u.noise && !listed.has(model.matterIdOf(u.id)))
    .map(u => model.matterOf(u.id))
    .filter((m): m is Matter => !!m);
  const all = [...watched, ...model.matters.filter(m => !watched.some(w => w.id === m.id)), ...staged];
  const titlesOf = (m: Matter): string[] => [m.title, ...m.updateIds.map(id => model.upById.get(id)?.title ?? '')].filter(Boolean);
  if (quoted) {
    const exact = all.find(m => titlesOf(m).includes(quoted));
    if (exact) return exact;
    const u = model.updates.find(x => x.title === quoted);
    if (u) return model.matterOf(model.matterIdOf(u.id));
  }
  if (!body) return null;
  let best: Matter | null = null;
  let score = min - 1;
  for (const m of all) {
    const n = Math.max(...titlesOf(m).map(t => nameScore(body, t)));
    if (n > score) {
      score = n;
      best = m;
    }
  }
  return best;
}

/**
 * ウォッチに足したのに、このブラウザーに保存できなかったとき（答えの unstored）に、知らせる約束のかわりに言う文。
 * 答えの下には「ファイルに保存」が出る（components/Dock.tsx）
 */
export const NOT_STORED = 'ただし、このブラウザーに保存できませんでした。このタブを閉じると消えます。';

const sourceOf = (m: Matter): string | undefined => (m.links.length ? `出典：${m.links.map(l => l.name).join('、')}` : undefined);
/** 案件の一次情報のリンク（https だけ。4件まで） */
const linksOf = (m: Matter): SourceLink[] | undefined => {
  const ls = safeLinks(m.links).slice(0, 4).map(l => ({ name: l.name, url: l.url }));
  return ls.length ? ls : undefined;
};

/** 「〜が決まったら教えて」：案件をウォッチに足す。名前がなければ、いま開いている項目のこととして読む */
function matterAnswer(q: string, ctx: ChatContext): ChatReply | null {
  const x = standPhrase(q).replace(/[\s、「」]/g, '');
  const quoted = /「(.+?)」/.exec(q)?.[1];
  const cm = ctxMatter(ctx);
  const pts = (m: Matter): OpenPoint[] => (m.open ?? []).filter(o => mentionsPoint(q, o));
  /** 名前も開いている項目もないとき：ウォッチ中の案件と一覧の案件のうち、言われた未定の点を持つものが1つだけなら、それ */
  const byPoint = (): Matter | null => {
    const { model, state } = ctx;
    const ids = [...new Set([...state.watch.matters.map(w => w.id), ...model.matters.map(x => x.id)])];
    const found = ids.map(id => model.matterOf(id)).filter((x): x is Matter => !!x && pts(x).length > 0);
    return found.length === 1 ? (found[0] ?? null) : null;
  };
  const m = vague(x) && cm ? cm : (x && pickMatter(x, quoted, 3, ctx)) || (cm && pts(cm).length ? cm : null) || byPoint();
  if (!m) return null;
  const was = isWatched(ctx, m.id);
  // すでにウォッチしていても、このタブの中だけなら（保存できていない）、知らせる約束は言わない
  const kept = was && onlyHere(ctx, w => w.matters.some(x => x.id === m.id));
  const hit = pts(m);
  const open = m.open ?? [];
  const lines = [was ? `「${m.title}」は、すでにウォッチしています。` : `ウォッチに足しました：「${m.title}」`, `いまは「${stepName(m)}」の段階です。`];
  if (hit.length) lines.push(...hit.map(o => `・${o.q}：${BASIS[o.basis]}（分かる時期の目安：${o.due || 'まだ示されていません'}）`));
  else if (open.length) lines.push(`まだ決まっていないこと：${open.map(ptName).join('、')}`);
  return {
    text: [...lines, kept ? NOT_STORED : '段階が進んだときと、新しい出来事があったときに、ウォッチとホームに出します。'].join('\n'),
    // 足したのに保存できなかったら、知らせる約束は言わない（タブを閉じたら守れない）
    unstored: was ? undefined : [...lines, NOT_STORED].join('\n'),
    unsaved: kept || undefined,
    effects: was ? undefined : [{ kind: 'watch-matter', id: m.id }],
    action: { label: 'ウォッチでこの案件を見る', run: { kind: 'watch', id: m.id } },
    source: sourceOf(m),
    sources: linksOf(m)
  };
}

const condLines = (c: Condition, themeName: (t: Condition['theme'][number]) => string): string[] =>
  COND_FIELDS.filter(k => c[k].length).map(k => `・${COND_LABELS[k]}：${(k === 'theme' ? c.theme.map(themeName) : c[k]).join('・')}`);

function standHelp(ctx: ChatContext): string {
  const ex = exampleConditions(ctx.model.watchIndex, ctx.today, ctx.model.themeName, undefined, [], 1)[0]?.phrase ?? '省エネの補助金';
  return `待ち受けは、まだ出ていない補助金や制度を、条件で待つしくみです。「${ex}が出たら教えて」のように頼むと、条件にして待ち受けます。合うものが出たら、ウォッチとホームに出します。`;
}

/** 「その後どうなった？」：名前から、なければ開いている項目・新しい動きのある案件から */
function namedMatter(q: string, ctx: ChatContext, sum: WatchSummary): Matter | null {
  const quoted = /「(.+?)」/.exec(q)?.[1];
  const body = q.replace(/は?、?(その後|どうなった|続報).*$/, '').replace(/[\s、。？?！!「」]/g, '');
  const found = pickMatter(body, quoted, 4, ctx);
  if (found) return found;
  if (body.length >= 2 && !vague(body)) return null;
  const cm = ctxMatter(ctx);
  if (cm) return cm;
  if (body.length >= 2) return null;
  const watched = sum.matters.map(v => v.m).filter((m): m is Matter => !!m);
  return watched.find(m => m.events.some(e => isFreshEvent(e, ctx.model.watchIndex, ctx.state.watch.seen))) ?? watched[0] ?? null;
}

export function watchAnswer(q: string, ctx: ChatContext): ChatReply | null {
  const { model, state, today } = ctx;
  const tell = /教えて|知らせて|しらせて|通知/.test(q);
  const add = /(足し|追加し|入れ)(て|たい)/.test(q);
  const set = WHEN_SET.test(q) && tell;
  const follow = /ウォッチ(して(?![いる])|したい)/.test(q) || (/ウォッチ(に|へ)/.test(q) && add);
  const stand = (WHEN_NEW.test(q) && tell) || /待ち受け(て(?![いる])|たい)/.test(q) || (/待ち受け(に|へ)/.test(q) && add);

  if (set || follow) {
    const a = matterAnswer(q, ctx);
    if (a) return a;
  }
  if (set || follow || stand) {
    const p = standPhrase(q);
    const c = p ? readCond(p, state.pf) : null;
    if ((set || follow) && (!c || (c.words[0] === p && !c.kind.length))) {
      return { text: 'どの案件のことか、分かりませんでした。案件の名前を入れるか、「政策の動き」で項目を開いてから、もう一度聞いてください。' };
    }
    if (!c) return { text: standHelp(ctx), action: { label: 'ウォッチを開く', run: { kind: 'watch', target: 'w-stand' } } };
    const near = nearCondition(state.watch.conds, c);
    // 近い条件で待ち受けていても、このタブの中だけなら（保存できていない）、出たら知らせる約束は言わない
    const kept = !!near && onlyHere(ctx, w => !!nearCondition(w.conds, c));
    const s = near ?? c;
    const hits = hitsOf(s, model.watchIndex, today, model.themeName);
    const names = hits.slice(0, 3).map(h => h.c.title);
    const head = [`${near ? 'すでに、近い条件で待ち受けています' : '待ち受けに足しました'}：「${s.q}」`, ...condLines(s, model.themeName)];
    const now = hits.length ? [`条件に合うものが、いま${hits.length}件あります：${names.join('、')}${hits.length > names.length ? ' ほか' : ''}`] : [];
    return {
      text: kept
        ? [...head, ...now, NOT_STORED].join('\n')
        : [...head, ...(now.length ? now : ['条件に合う補助金や制度が出たら、ウォッチとホームに出します。'])].join('\n'),
      // 足したのに保存できなかったら、出たら知らせる約束は言わない
      unstored: near ? undefined : [...head, ...now, NOT_STORED].join('\n'),
      unsaved: kept || undefined,
      effects: near ? undefined : [{ kind: 'add-condition', cond: c }],
      action: { label: 'ウォッチで待ち受けを見る', run: { kind: 'watch', target: 'ws-' + s.id } }
    };
  }
  if (/待ち受け(って|とは)/.test(q)) {
    return { text: standHelp(ctx), action: { label: 'ウォッチを開く', run: { kind: 'watch', target: 'w-stand' } } };
  }
  const sum = summaryOf(ctx);
  if (/ウォッチ|待ち受け/.test(q) && /何を|なにを|どれ|一覧|ている|てる|中の|いくつ|何件/.test(q)) {
    const ms = sum.matters.map(v => v.m).filter((m): m is Matter => !!m);
    const part = (h: string, rows: string[]): string[] => (rows.length ? [h, ...rows] : []);
    const n = sum.changes.length;
    return {
      text: [
        `いまウォッチしているのは、案件${ms.length}件、待ち受け${sum.conds.length}件、締切${sum.deadlines.length}件です。`,
        ...part('追っている案件', ms.map(m => `・${m.title}（${stepName(m)}）`)),
        ...part('待ち受け', sum.conds.map(v => `・「${v.cond.q}」`)),
        ...part('締切', sum.deadlines.map(d => `・${d.title}：${deadlinePhrase(d, today)}`)),
        n ? `前回見たときから、${n}件の変化があります。` : '前回見たときから、変化はありません。'
      ].join('\n'),
      action: { label: 'ウォッチを開く', run: { kind: 'watch' } }
    };
  }
  if (/締切|しめきり/.test(q) && /近|迫|せま/.test(q)) {
    // 並びは締切の札と同じ（締切より前に済ませる手順の期限がまだなら、その期限の近い順。期限を過ぎたものは、受付中のもののあと）
    const list = sum.deadlines;
    if (list.length) {
      return {
        text: `ウォッチしている締切は${list.length}件です。近い順に並べます。\n${list.map(d => `・${d.title}：${deadlinePhrase(d, today)}`).join('\n')}`,
        action: { label: 'ウォッチで締切を見る', run: { kind: 'watch', target: 'w-dl' } }
      };
    }
    // 受付中の補助金を、締切の札と同じ読み方で（同じ補助金の制度に、締切より前に済ませる手順の期限があれば、その期限で並べ、先に言う）。
    // その期限を過ぎたもの（依頼した人だけが申請できるもの）は、受付中としては数えないので出さない
    const soon = filterJGrants(model.data.jgrants.items, { query: '', area: '' }, today)
      .flatMap(g => (g.end ? [deadlineTile(model.watchIndex, { key: jgrantKey(g.id), title: g.title, date: g.end }, today)] : []))
      .filter(d => deadlineRank(d) === 0)
      .sort(byDeadline)
      .slice(0, 3);
    return {
      text: [
        'いま、締切をウォッチしているものはありません。「制度をさがす」で「締切をウォッチ」を押すと、ウォッチに並びます。',
        ...(soon.length ? ['受付中の補助金（Jグランツ）で、締切の近いものは次のとおりです。', ...soon.map(d => `・${d.title}：${deadlinePhrase(d, today)}`)] : [])
      ].join('\n'),
      action: soon.length
        ? { label: '受付中の補助金を表示', run: { kind: 'programs', aud: 'all' } }
        : { label: 'ウォッチを開く', run: { kind: 'watch', target: 'w-dl' } }
    };
  }
  const m = /どうなった|その後|続報/.test(q) ? namedMatter(q, ctx, sum) : null;
  if (!m) return null;
  const nx = nextStepName(m);
  const lines = [
    `「${m.title}」は、いま「${stepName(m)}」の段階です。`,
    'これまでの動き',
    ...[...m.events]
      .reverse()
      .slice(0, 3)
      .map(e => `・${eventDateLabel(e.date, today)} ${e.text}`)
  ];
  if (!m.open) lines.push('この案件の未定の点は、まだ整理されていません。');
  else if (!m.open.length) lines.push('この案件で、未定とされている点はありません。');
  else lines.push('まだ決まっていないこと', ...m.open.map(o => `・${o.q}：${BASIS[o.basis]}${o.due ? `（目安：${o.due}）` : ''}`));
  if (m.next) lines.push(`次の節目：${m.next.what}`, `時期の目安：${m.next.when}`);
  else lines.push(nx && isMoving(m) ? `次の段階：${nx}（時期は、まだ示されていません）` : nx ? 'この先の段階には進まない見込みです。' : '最後の段階まで進んでいます。');
  const watched = isWatched(ctx, m.id);
  if (!watched) lines.push('この案件は、まだウォッチしていません。ウォッチすると、動きがあったときに知らせます。');
  const up = m.updateIds.find(id => model.upById.has(id));
  return {
    text: lines.join('\n'),
    action: watched
      ? { label: 'ウォッチでこの案件を見る', run: { kind: 'watch', id: m.id } }
      : up
        ? { label: 'この動きを開く', run: { kind: 'update', id: up } }
        : { label: 'ウォッチを開く', run: { kind: 'watch' } },
    source: sourceOf(m),
    sources: linksOf(m)
  };
}
