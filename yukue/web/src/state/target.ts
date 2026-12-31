/**
 * アドレスが1件を指しているとき（#updates/動き、#find/制度か補助金、#watch/案件、#flow/項目、#apply/制度/段階）、
 * その1件が、いまのデータにあるか。画面は、これで「ここには無い」の1行（components/States.tsx の NotHere）を出すかを決める
 * （React に依らない決まり。テストは target.test.ts）。
 *   none   ：1件を指していない
 *   found  ：ある（画面が、その1件を見せる）
 *   waiting：入っているかもしれないファイルが、まだ届いていない（何も言わない。届けば決まる）
 *   failed ：入っているかもしれないファイルを、読み込めなかった（「見つからない」とは言わず、読み込めなかったと出す：LoadFailed）
 *   missing：無い。title・text・ways が、その1行
 * どの画面も、無い1件を指すアドレスを、読む人がこの1行を見る前に書きかえない。
 */
import { billSession } from '../../../shared/session.ts';
import { MOVES_LIST, VIEW_NAMES } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import type { Model } from '../data/model.ts';
import { dayText, jstDayOf } from '../lib/dates.ts';
import { parentUseOf, POOL_ID } from '../lib/flowModel.ts';
import { isListedGrant, jgrantPhase } from '../lib/jgrants.ts';
import { applyArg, applyArgOf, applyStepText, argText, routeHref, textArg, UPDATES_LIST } from './route.ts';
import { updatesPageOf } from './updatesPage.ts';

/** 行き先（アドレスと、そのことば） */
export interface Way {
  href: string;
  label: string;
}

export type AddressTarget =
  | { kind: 'none' }
  | { kind: 'found' }
  | { kind: 'waiting'; key: OptionalKey }
  | { kind: 'failed'; key: OptionalKey }
  | { kind: 'missing'; title: string; text: string; ways: Way[] };

const NONE: AddressTarget = { kind: 'none' };
const FOUND: AddressTarget = { kind: 'found' };

/** サイト内をさがす（どの「無い」にも出す行き先） */
const SEARCH_WAY: Way = { href: routeHref('search'), label: 'サイト内をさがす' };

/** その1件が入っているはずのファイルの、いま（届いていない・読めなかった）。読めていれば null */
function fileWait(model: Pick<Model, 'data'>, key: OptionalKey): AddressTarget | null {
  const s = fileStatus(model.data, key);
  if (s.state === 'waiting') return { kind: 'waiting', key };
  if (s.state === 'missing') return { kind: 'failed', key };
  return null;
}

/**
 * 政策の動きの一覧に残す日数（収集の決まり：yukue/collector/src/config.ts の KEEP_DAYS_NOISE〜KEEP_DAYS と、国会の法案の KEEP_DAYS_BILL）。
 * 定例の発表は7日、大事な動きほど長く、いちばん長くて60日。国会の法案は400日で、画面では「1年あまり」と言う。
 * 数は target.test.ts が、収集の決まりと同じかを確かめる
 */
export const UPDATES_KEEP_DAYS = { shortest: 7, longest: 60, bill: 400 } as const;

/** 動きの一覧へ（どの「無い」にも、同じことばで） */
const MOVES_WAY: Way = { href: routeHref('updates', UPDATES_LIST), label: `${MOVES_LIST}へ` };

/**
 * #updates/動き：一覧（updates/latest.json）に無い動き。古くなって一覧から外れたことを言う。
 * 一覧に出していない法案（人が中身を書いた動きに代えたもの）のIDは、変わることのページに、その法案の行がある（state/updatesPage.ts）
 */
export function updatesTarget(model: Model, arg: string, today: string): AddressTarget {
  const page = updatesPageOf(model, arg, today);
  if (page.kind === 'list') return page.pointed === null ? NONE : FOUND;
  if (page.key !== null) return FOUND;
  if (!arg) return NONE;
  // 法案の行は、案件のファイルが届いてから決まる
  const wait = billSession(argText(arg)) === null ? null : fileWait(model, 'matters');
  if (wait) return wait;
  // 残す日数は、きょうからではなく、集めた日から数える（集めるしくみが止まれば、一覧はその日のまま）
  const at = jstDayOf(model.data.updates.generatedAt);
  return {
    kind: 'missing',
    title: 'この動きは、いまの一覧にありません。',
    text: `政策の動きの一覧には、集めた日${at ? `の${dayText(at, today)}` : ''}までの、${UPDATES_KEEP_DAYS.shortest}〜${UPDATES_KEEP_DAYS.longest}日の動きを並べています（大事な動きほど長く、国会の法案は1年あまり残します）。それより前の動きは、一覧から外れます。`,
    ways: [MOVES_WAY, SEARCH_WAY]
  };
}

/** 一覧の条件の中の、開いている動き（#updates/open=動き）が、いまのデータに無いとき。無ければ、1件を指すアドレスと同じ1行 */
export const openTarget = (model: Model, id: string, today: string): AddressTarget => (!id ? NONE : model.upById.has(id) ? FOUND : updatesTarget(model, textArg(id), today));

/**
 * #find/制度か補助金：確かめた制度にも、受付中として並べる補助金にも無いもの。受付中の補助金のファイルが届いていない・読めなかったときは、
 * まだ言い切らない。集めた記録に、その補助金の締切が過ぎたことが書いてあるときだけ、受付を終えた日を言う
 */
export function findTarget(model: Pick<Model, 'programs' | 'data'>, arg: string, today: string): AddressTarget {
  const id = arg ? argText(arg) : '';
  if (!id) return NONE;
  if (model.programs.some(p => p.id === id)) return FOUND;
  const wait = fileWait(model, 'jgrants');
  if (wait) return wait;
  const g = model.data.jgrants.items.find(x => x.id === id);
  if (g && isListedGrant(g, today)) return FOUND;
  const ways = [{ href: routeHref('find'), label: '「制度をさがす」へ' }, SEARCH_WAY];
  if (g && jgrantPhase(g, today) === 'closed' && g.end) {
    return { kind: 'missing', title: 'この補助金は、もう一覧に並べていません。', text: `受付は${dayText(g.end, today)}で終わりました。`, ways };
  }
  return { kind: 'missing', title: 'この制度・補助金は、いまの一覧にありません。', text: '受付中の補助金の一覧は、集めるたびに入れかわります。', ways };
}

/** #watch/案件：案件のファイル（matters.json）が届いていない・読めなかったときは言い切らない */
export function watchTarget(model: Pick<Model, 'data' | 'matterOf'>, arg: string): AddressTarget {
  const id = arg ? argText(arg) : '';
  if (!id) return NONE;
  if (model.matterOf(id)) return FOUND;
  const wait = fileWait(model, 'matters');
  if (wait) return wait;
  return {
    kind: 'missing',
    title: 'この案件は、いまのデータにありません。',
    text: 'ウォッチの一覧か、政策の動きから、いま動いている案件をさがせます。',
    ways: [{ href: routeHref('watch'), label: 'ウォッチの一覧へ' }, MOVES_WAY]
  };
}

/** お金の流れの図に、その項目があるか（store の flowPatch と同じ決まり：使いみち・財源・まとめの柱・使いみちの内訳） */
export function isFlowItem(model: Pick<Model, 'useById' | 'srcById' | 'budget'>, id: string): boolean {
  return model.useById.has(id) || model.srcById.has(id) || id === POOL_ID || !!parentUseOf(model.budget, id);
}

/** #flow/項目：図に無い項目。予算のファイルは必須なので、待つことはない */
export function flowTarget(model: Pick<Model, 'useById' | 'srcById' | 'budget'>, arg: string): AddressTarget {
  const id = arg ? argText(arg) : '';
  if (!id) return NONE;
  if (isFlowItem(model, id)) return FOUND;
  return {
    kind: 'missing',
    title: 'この項目は、お金の流れの図にありません。',
    text: '下の図から、えらびなおせます。',
    ways: [{ href: routeHref('flow'), label: 'お金の流れの全体へ' }, SEARCH_WAY]
  };
}

/** #apply/制度/段階：知らない段階の名前（制度は準備できるもの）。ふだんの段階を出し、その上に1行 */
export function applyStepTarget(model: Pick<Model, 'programs'>, arg: string): AddressTarget {
  const bad = arg ? applyStepText(arg) : null;
  if (bad == null) return NONE;
  const { id } = applyArgOf(arg);
  if (!model.programs.some(p => p.id === id && p.apply)) return NONE;
  return {
    kind: 'missing',
    title: `「${bad}」という段階は、申請の準備にありません。`,
    text: '前に進めた段階（はじめてなら「対象を確かめる」）を出しています。',
    ways: [{ href: routeHref('apply', applyArg(id, 0)), label: '「対象を確かめる」から始める' }]
  };
}

/** 知らない画面の名前（#なにか）。ホームを出し、その上に1行。長い名前は、はじめの30文字だけを引く */
export function unknownViewTarget(name: string | null): AddressTarget {
  if (name == null) return NONE;
  const shown = [...name].length > 30 ? `${[...name].slice(0, 30).join('')}…` : name;
  return {
    kind: 'missing',
    title: `「${shown}」という画面は、このサイトにありません。`,
    text: `${VIEW_NAMES.home}を出しています。`,
    ways: [SEARCH_WAY]
  };
}
