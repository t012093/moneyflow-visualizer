/** 「いま見ている画面」の言い方と、画面に合わせた質問の例。 */
import { AUD, VIEW_NAMES } from '../content.ts';
import type { Model } from '../data/model.ts';
import { exampleConditions } from '../lib/watch.ts';
import { todayJst } from '../lib/dates.ts';
import { applyProgramOf, currentFlow, findModeOf, type UiState } from '../state/store.ts';
import { ptName } from './watch.ts';

/** 例：「お金の流れ › 防衛 › 装備品の購入・開発」 */
export function screenLabel(model: Model, st: UiState): string {
  let t = VIEW_NAMES[st.view];
  if (st.view === 'flow') {
    const open = st.path[0] ? model.useById.get(st.path[0]) : undefined;
    if (open) t += ' › ' + open.name;
    const name = currentFlow(model, st).node?.name;
    if (name && (!open || name !== open.name)) t += ' › ' + name;
  }
  if (st.view === 'updates' && st.openUp) {
    const u = model.upById.get(st.openUp);
    if (u) t += ' › ' + u.title;
  }
  if (st.view === 'find') {
    const mode = findModeOf(st);
    if (mode === 'jgrants') t += ' › 受付中の補助金（Jグランツ）';
    else if (mode === 'match') t += ' › あなたに合う制度';
    else if (st.aud !== 'all') t += ' › ' + AUD[st.aud];
  }
  if (st.view === 'apply') {
    const p = applyProgramOf(model, st);
    if (p) t += ' › ' + p.name;
  }
  return t;
}

/** ウォッチの画面の質問の例：追っている案件（なければ候補）の進み具合、データにある話題の待ち受け、締切 */
function watchSuggestions(model: Model, st: UiState, today: string): string[] {
  const watched = st.watch.matters
    .map(w => model.matterOf(w.id))
    .filter(m => m != null)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const m = watched[0] ?? model.matters.find(x => x.top);
  const ex = exampleConditions(model.watchIndex, today, model.themeName, st.pf, st.watch.conds, 1)[0];
  return [
    m ? `「${m.title}」は、その後どうなった？` : 'いま何をウォッチしている？',
    ex ? `${ex.phrase}が出たら教えて` : '待ち受けって何？',
    '締切が近いものは？'
  ];
}

/**
 * いちばん新しいまとめ（briefing.json）を聞く例。データがきょうのものとはかぎらないので「きょうの」とは言わない
 * （答え：chat/local.ts の ansBrief。いつ集めたまとめかを、データの日付で言う）
 */
export const BRIEF_QUESTION = '最近の大きな動きをまとめて教えて';

/** 入力欄の上に出す質問の例。today（日本時間）は、ウォッチの例を選ぶのに使う */
export function suggestions(model: Model, st: UiState, today: string = todayJst()): string[] {
  if (st.view === 'flow') {
    const nd = currentFlow(model, st).node;
    // 分野をえらんでいるとき、または分野の内訳を開いているとき（内訳の項目をえらんでいても）は、その分野について聞く
    const group = (nd ? model.useById.get(nd.id) : undefined) ?? (st.path[0] ? model.useById.get(st.path[0]) : undefined);
    if (group) {
      return [`${group.name}は何に使われているの？`, `${group.name}に関係する最近の動きは？`, 'いちばん大きい支出は？'];
    }
    if (nd && model.srcById.has(nd.id)) return [`${nd.name}は全体のどれくらい？`, '税収はどこから来ている？', 'いちばん大きい支出は？'];
    return ['いちばん大きい支出は？', '国の借金の返済にいくら使っている？', '税収はどこから来ている？'];
  }
  if (st.view === 'updates') {
    // 開いている項目の案件に、まだ決まっていないことがあれば、それを待つ聞き方を出す
    const open = st.openUp ? model.matterOf(model.matterIdOf(st.openUp))?.open : undefined;
    const first = open?.[0];
    if (first) return [`${ptName(first)}が決まったら教えて`, 'この件は、その後どうなった？', BRIEF_QUESTION];
    return [BRIEF_QUESTION, '最近、成立した法律は？', '社会保障に関係する動きは？'];
  }
  if (st.view === 'watch') return watchSuggestions(model, st, today);
  if (st.view === 'find') {
    return st.pf.kind
      ? ['私に合う制度は？', '中小企業が申請できる補助金は？', 'NPOが使える助成は？']
      : ['子育て世帯が使える制度は？', '中小企業が申請できる補助金は？', 'NPOが使える助成は？'];
  }
  if (st.view === 'me') return ['私に合う制度は？', '入れた情報は何に使われるの？'];
  if (st.view === 'apply') {
    const p = applyProgramOf(model, st);
    return p ? [`「${p.name}」の申請で気をつけることは？`, '私に合う制度は？'] : ['私に合う制度は？'];
  }
  if (st.view === 'connect') return ['防衛費は何に使われているの？', '社会保障の内訳を見せて'];
  return [BRIEF_QUESTION, '国の借金の返済にいくら使っている？', '子育て世帯が使える制度は？'];
}
