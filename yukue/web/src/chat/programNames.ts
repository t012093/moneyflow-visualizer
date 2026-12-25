/**
 * かんたん応答：質問の中の、制度の名前の読み方（「持続化補助金」「3人目の児童手当」「旧IT導入補助金」）。名前は、人が確かめた制度の一覧
 * （data/programs/curated.json）のもの。使うのは local.ts と money.ts。
 */
import type { Program } from '../types.ts';
import { LAW_RE } from './bills.ts';
import { HARD_CHAR, RUN_RE, topicRun } from './topicWords.ts';
import { nameScorer } from './watch.ts';

/** 制度の名前の、かっこの前と、かっこの中のことば（「小規模事業者持続化補助金」と「一般型」「通常枠」） */
export function nameParts(p: Program): { head: string; inside: string[] } {
  const [, head = p.name, inside = ''] = /^([^（(]+)(?:[（(]([^）)]*))?/.exec(p.name) ?? [];
  return { head, inside: inside.split(/[・、と\s]/).map(s => s.replace(/(?:など|ほか)$/, '')) };
}
/**
 * 制度の、名前として言われることば：かっこの前（年は外す）と、その短い言い方（「持続化補助金」「高額療養費」）、
 * かっこの中の給付や手当の名前（「育児休業給付金」「失業給付」）、前の名前
 */
function namesOf(p: Program): string[] {
  const { head, inside } = nameParts(p);
  const name = head.replace(/\d+$/, '');
  const short = name.replace(/^小規模事業者|制度$/g, '');
  return [head, name, ...(short.length > 3 ? [short] : []), ...inside.filter(s => /(?:給付金?|手当|奨学金)$/.test(s)), ...(p.aka ?? []).map(a => a.name)];
}
/** 質問の、制度の名前 name がそのまま入っている所（「3人目の児童手当はいくら？」）。ほかの語の一部（「児童手当法」「特別児童扶養手当」）は、その制度のことではない。無ければ Infinity */
function saysName(q: string, name: string): number {
  for (let at = q.indexOf(name); at >= 0; at = q.indexOf(name, at + 1)) {
    if (!HARD_CHAR.test(q[at - 1] ?? '') && !HARD_CHAR.test(q[at + name.length] ?? '')) return at;
  }
  return Infinity;
}
/** 制度の名前の終わりに続く、たずねることば（「はまだ申し込める」「の締切はいつ」「について教えて」） */
const NAME_TAIL = /(?:は|って|とは|の|に|を|が)?(?:まだ|いま|今|いつ|どう|何|なに|申し?込|応募|受付|受け付け|締切|しめきり|について|教えて|おしえて|説明|知りたい).*$/;
/** 制度の名前のあとの、お金を聞くことば（さがすことばからは外す。「児童手当の予算は」→「児童手当」） */
export const SPEND_TAIL = /(?:の|に|へ|への|に対する)(?:予算|支出|いくら|どれくらい|どのくらい|どれだけ|使われ).*$/;

/** 名前が似ているもの：ウォッチの案件の名前と同じ見方（nameScorer：種類・対象のことばだけの重なりは数えない）で、3字以上。いちばん似ているものを、同じ度合いのものはすべて */
function closest(q: string, body: string, from: readonly Program[]): Program[] {
  // 「事業を広げるときの補助金」「社員に英語を習わせるための助成金」は、することの言い方で、名前ではない。終わりの「の補助金」を外して見る
  // （「事業」「社員」と「補助金」だけの重なりで、ほかの制度に当てない）
  const doing = /[をにがで].*(?:とき|時|ため|場合|人)の(?:補助金|助成金)$/.test(body);
  const scoreOf = nameScorer(doing ? body.replace(/の(?:補助金|助成金)$/, '') : body, true);
  const rated = from.map(p => ({ p, n: Math.max(...[p.name, ...(p.aka ?? []).map(a => a.name)].map(scoreOf)) }));
  const best = Math.max(3, ...rated.map(r => r.n));
  const near = rated.filter(r => r.n === best).map(r => r.p);
  // 「創業型の持続化補助金」のように、かっこの中のことばも言われていれば、それのあるもの
  const typed = near.filter(p => nameParts(p).inside.some(s => s.length > 2 && q.includes(s)));
  return typed.length ? typed : near;
}

/** 質問から、名前ではないところを外したもの */
const bodyOf = (q: string): string =>
  q
    .replace(/[?？!！。\s]+$/, '')
    .replace(NAME_TAIL, '')
    // 「教育の予算」の「教育の」（「高等教育の修学支援新制度」に当たる）。お金の使いみちを聞く終わりは、名前ではない
    .replace(SPEND_TAIL, '')
    // 「2026年度のIT導入補助金」の年度は、名前ではない
    .replace(/^(?:(?:今|本|昨|来)年度?|(?:令和|20|２０)[0-9０-９]+年度?)の/, '')
    // 「児童手当法」は、法律の名前
    .replace(LAW_RE, ' ')
    // 「旧IT導入補助金」も「IT導入補助金」（前の名前：Program.aka）
    .replace(/^旧(?=.+(?:補助金|助成金))/, '');

/**
 * 質問に、名前がそのまま入っている制度を、言った順に（「3人目の児童手当はいくら？」「児童手当と児童扶養手当の違いは？」）。
 * 同じ名前がいくつかあれば（持続化補助金の一般型と創業型）、かっこの中まで言われたほう
 */
export function saidPrograms(q: string, programs: readonly Program[]): Program[] {
  const at = new Map(programs.map(p => [p, Math.min(...namesOf(p).map(n => saysName(q, n)))]));
  const said = programs.filter(p => at.get(p)! < Infinity).sort((a, b) => at.get(a)! - at.get(b)!);
  return said.filter(p => {
    const twins = said.filter(x => nameParts(x).head === nameParts(p).head);
    const near = twins.length > 1 ? closest(q, bodyOf(q), twins) : [];
    return !near.length || near.includes(p);
  });
}

/** 名前の終わりの語まで、ひと続きのことば（「ものづくり補助金」）。続けて並べた名前（「…とIT導入補助金」）を、ひとつずつに分けて読むため */
const EACH_NAME = /[^\s、。,，?？!！「」『』]+?(?:補助金|助成金|給付金|支援金|奨励金|手当金?|奨学金)(?![\p{Script=Han}ァ-ヶー])/gu;
/** 質問に並べて言われた、制度の名前の形をしたことば（「ものづくり補助金とIT導入補助金はどちらが締切早い？」）。1つだけなら、空 */
export function listedNames(q: string): string[] {
  const all = [...q.matchAll(EACH_NAME)].map(m => m[0].replace(/^(?:と|や|か|も(?!の)|は|が|の|・|および|及び|または|又は|それとも)+/, ''));
  return all.length > 1 ? all : [];
}

/**
 * 質問が名前で指している制度。名前がそのまま入っていれば、その制度をすべて（saidPrograms）。そうでなければ、名前が似ているもの
 * （「業務改善の助成金はまだ申し込める？」→ 業務改善助成金）。名前を並べて言われたら、ひとつずつ読む
 */
export function namedPrograms(q: string, programs: readonly Program[]): Program[] {
  const said = saidPrograms(q, programs);
  const each = [...new Set(listedNames(q).flatMap(n => namedPrograms(n, programs)))];
  if (each.length > said.length) return each;
  if (said.length) return said;
  const body = bodyOf(q);
  // 保険料は、どの制度でもない（「健康保険料」が「傷病手当金（健康保険）」に当たる）。奨学金を返すことも、もらう奨学金の制度のことではない
  return body.length < 2 || /^[^の]+別の|保険料|奨学金(?:の|を)?返/.test(body) ? [] : closest(q, body, programs);
}

/** 制度の名前の終わりの語（「〜給付金」「〜手当」）。これで終わる長い語は、ひとつの制度の名前として打たれている */
const KIND_END = /(?:給付金?|手当金?|補助金|助成金|支援金|奨励金|交付金|一時金|奨学金|見舞金|協力金|慰労金|祝い?金|応援金|調整金|貸付金?)$/;

/** 名前の頭に付けて打つ年度（「令和8年度業務改善助成金」）は、名前ではない */
const YEAR_HEAD = /^(?:(?:令和|平成)[0-9０-９元]+年度?|[RＲ][0-9０-９]+年度?|[今本来昨]年度?|[0-9０-９]{4}年度?)/;
/** 質問の中の、制度の名前の形をした語（「特別児童扶養手当」「事業再構築補助金」）。頭がありふれたことばだけのもの（「国の給付金」「新規補助金」）は、名前ではない */
export function nameLike(q: string): { name: string; at: number }[] {
  return [...q.matchAll(RUN_RE)].flatMap(m => {
    const name = m[0].replace(YEAR_HEAD, '');
    const head = name.replace(KIND_END, '');
    return head !== name && topicRun(head) ? [{ name, at: m.index + m[0].length - name.length }] : [];
  });
}
/**
 * 質問 q のことばのうち、制度 p を言っているもの：名前（かっこの前・短い言い方・前の名前）と、名前に似ている語（「新事業進出補助金」）。
 * 答えに入っていないことばを言い足すとき（left.ts）は、これを除く
 */
export const nameSaid = (q: string, p: Program): string[] => [
  ...namesOf(p).filter(n => q.includes(n)),
  ...(q.match(RUN_RE) ?? []).filter(run => run.length > 2 && Math.max(...[p.name, ...(p.aka ?? []).map(a => a.name)].map(nameScorer(run, true))) > 2)
];

/** 名前の形をした語 name が、制度 ps のどれかの名前（か、その一部・それに語が足されたもの）か、制度の説明に出てくるか */
export const knownName = (name: string, ps: readonly Program[]): boolean => {
  const head = name.replace(KIND_END, '');
  return ps.some(p => namesOf(p).some(n => n.includes(name)) || [p.who, p.amtNote ?? '', ...(p.criteria ?? [])].some(t => t.includes(head)));
};
