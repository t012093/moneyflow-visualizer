/** 「いま見ている画面」の言い方と、画面に合わせた質問の例。 */
import { AUD, VIEW_NAMES } from '../content.ts';
import type { Model } from '../data/model.ts';
import { rsNameNow } from '../data/lazy.ts';
import { aiMarked } from '../lib/aiMark.ts';
import { changeOfKey } from '../lib/changes.ts';
import { todayJst } from '../lib/dates.ts';
import { tidyText } from '../lib/text.ts';
import { aiTitle, matterAiTitle } from '../lib/updates.ts';
import { exampleConditions } from '../lib/watch.ts';
import { argText } from '../state/route.ts';
import { applyProgramOf, currentFlow, findModeOf, type UiState } from '../state/store.ts';
import type { Matter } from '../types.ts';
import { openedRs, shortTo } from './rsPage.ts';
import { ptName } from './watch.ts';

/** 事業の名前は200字のこともあるので、画面の1行と、AIに送る情報では、ここまで */
const NAME_MAX = 60;

/** 例：「お金の流れ › 防衛 › 装備品の購入・開発」 */
export function screenLabel(model: Model, st: UiState): string {
  let t = VIEW_NAMES[st.view];
  if (st.view === 'flow') {
    const page = currentFlow(model, st);
    if (page.kind === 'use' || page.kind === 'item') t += ' › ' + page.use.name;
    if (page.kind === 'item') t += ' › ' + page.item.name;
    if (page.kind === 'src') t += ' › ' + page.source.name;
  }
  if (st.view === 'updates' && st.openUp) {
    const u = model.upById.get(st.openUp);
    // 予算案や税制改正の大綱のように、中身がいくつもある動きは、いま読んでいる行の名前を先に言う（電話の幅では、長い1行の終わりが切れる）。
    // どの動きの行かは、そのあとのかっこの中で
    const row = u && changeOfKey(u, st.openRow);
    if (u) t += row ? ` › ${row.name}（${aiMarked(u.title, aiTitle(u))}）` : ' › ' + model.nameOf(u);
  }
  // ウォッチの画面でアドレスが指している案件（#watch/案件。案件の「その後は？」が「この件」で聞く相手）
  const m = watchMatterOf(model, st);
  if (m) t += ' › ' + model.nameOf(m);
  // 事業・支出先：名前は、あとから読む一覧の中なので、読み終わっていれば言う。番号は、AIがその1件を調べるのに使う（サーバーの get_project・search_payees）
  const rs = openedRs(st);
  if (rs) {
    const no = `${rs.kind === 'project' ? '予算事業ID' : '法人番号'} ${rs.id}`;
    const name = rsNameNow(rs.kind, rs.id);
    t += name ? ` › ${shortTo(tidyText(name), NAME_MAX)}（${no}）` : ` › ${no}`;
  }
  if (st.view === 'find') {
    const mode = findModeOf(st);
    if (mode === 'jgrants') t += ' › 受付中の補助金';
    else if (mode === 'match') t += ' › あなたに合う制度';
    else if (st.aud !== 'all') t += ' › ' + AUD[st.aud];
  }
  if (st.view === 'apply') {
    const p = applyProgramOf(model, st);
    if (p) t += ' › ' + p.name;
  }
  return t;
}

/** ウォッチの画面で、アドレスが指している案件（#watch/案件。無ければ null） */
function watchMatterOf(model: Model, st: UiState): Matter | null {
  return st.view === 'watch' && st.arg ? model.matterOf(argText(st.arg)) : null;
}

/**
 * いま見ている画面の言い方（screenLabel）の終わりが、AIが書いた題か（政策の動きで開いている項目の題、
 * ウォッチの画面でアドレスが指している案件の題）。
 * そうなら、画面の1行（components/Dock.tsx）で、その題のすぐあとに「AI要約」の札を付ける
 */
export function screenAi(model: Model, st: UiState): boolean {
  if (st.view === 'updates') {
    const u = st.openUp ? model.upById.get(st.openUp) : undefined;
    return !!u && aiTitle(u) && !changeOfKey(u, st.openRow);
  }
  const m = watchMatterOf(model, st);
  return !!m && matterAiTitle(m, model.upById);
}

/** ウォッチの画面の質問の例：追っている案件（なければ候補）の進み具合、データにある話題の待ち受け、締切 */
function watchSuggestions(model: Model, st: UiState, today: string): string[] {
  const watched = st.watch.matters
    .map(w => model.matterOf(w.id))
    .filter(m => m != null)
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  const m = watched[0] ?? model.matters.find(x => x.top);
  // 同じ題の法案がほかにもあれば、議案の番号で聞く（chat/billNumber.ts が読む）。長い題は電話の幅では終わりを縮めるので（exampleParts）、番号を先に
  const no = m ? model.twinNo(m.id) : '';
  const ex = exampleConditions(model.watchIndex, today, model.themeName, st.pf, st.watch.conds, 1)[0];
  // 質問の例には札を付けられない（押すと、そのまま聞いた文になる）ので、AIが書いた題（AIが書いた動きから写した案件の名前）は引かない。
  // そのときは、ウォッチの一覧を聞く（答えでは、その題に［AI要約］が付く）
  return [
    m && !matterAiTitle(m, model.upById) ? `${no && `${no}の`}「${m.title}」は、その後どうなった？` : 'いま何をウォッチしている？',
    ex ? `${ex.phrase}が出たら教えて` : '待ち受けって何？',
    '締切が近いものは？'
  ];
}

/**
 * いちばん新しいまとめ（briefing.json）を聞く例。データがきょうのものとはかぎらないので「きょうの」とは言わない
 * （答え：chat/local.ts の ansBrief。いつ集めたまとめかを、データの日付で言う）
 */
export const BRIEF_QUESTION = '最近の大きな動きをまとめて教えて';

/**
 * 暮らしの状況で聞く例。制度の名前を知らない人にも、あったことをそのまま書けばよいと分かるように、はじめに出す
 * （答え：chat/needs.ts の状況ごとの制度。いくつかを続けて答え、それぞれを開くボタンを付ける。画面は動かさない）
 */
export const LIFE_QUESTION = '仕事を辞めたら、もらえるお金は？';

/** 質問の例の、名前のあとに続く聞き方（下の suggestions と、上の watchSuggestions の文の終わり） */
const AFTER_NAME = /(?:その後どうなった？|申請で気をつけることは？|関係する最近の動きは？|何に使われているの？|全体のどれくらい？|決まったら教えて|出たら教えて)$/;

/**
 * 質問の例を、名前（「は、」「の」などまで）と、聞き方に分ける。名前が無ければ、名前は空。
 * 法案の題のような長い名前は、電話の幅では縮めて出す（components/Dock.tsx）。何を聞くのかは、いつも全部見せる
 */
export function exampleParts(q: string): [name: string, rest: string] {
  const at = q.search(AFTER_NAME);
  return at > 0 ? [q.slice(0, at), q.slice(at)] : ['', q];
}

/** 入力欄の上に出す質問の例。today（日本時間）は、ウォッチの例を選ぶのに使う */
export function suggestions(model: Model, st: UiState, today: string = todayJst()): string[] {
  if (st.view === 'flow') {
    const page = currentFlow(model, st);
    // 使いみちと、その内訳のページでは、その使いみち（分野）について聞く
    if (page.kind === 'use' || page.kind === 'item') {
      return [`${page.use.name}は何に使われているの？`, `${page.use.name}に関係する最近の動きは？`, 'いちばん大きい支出は？'];
    }
    if (page.kind === 'src') return [`${page.source.name}は全体のどれくらい？`, '税収はどこから来ている？', 'いちばん大きい支出は？'];
    return ['いちばん大きい支出は？', '国の借金の返済にいくら使っている？', '税収はどこから来ている？'];
  }
  if (st.view === 'updates') {
    // 開いている項目の案件に、まだ決まっていないことがあれば、それを待つ聞き方を出す。
    // AIが整理した点（by: 'ai'）のことばは、札を付けられない質問の例には引かず、人が確かめた点だけを引く
    const open = st.openUp ? model.matterOf(model.matterIdOf(st.openUp))?.open : undefined;
    const first = open?.find(o => o.by !== 'ai');
    if (first) return [`${ptName(first)}が決まったら教えて`, 'この件は、その後どうなった？', BRIEF_QUESTION];
    if (open?.length) return ['この件は、その後どうなった？', BRIEF_QUESTION, '最近、成立した法律は？'];
    return [BRIEF_QUESTION, '最近、成立した法律は？', '社会保障に関係する動きは？'];
  }
  if (st.view === 'watch') return watchSuggestions(model, st, today);
  if (st.view === 'find') {
    return st.pf.kind
      ? ['私に合う制度は？', '中小企業が申請できる補助金は？', 'NPOが使える助成は？']
      : [LIFE_QUESTION, '子育て世帯が使える制度は？', '中小企業が申請できる補助金は？'];
  }
  if (st.view === 'me') return ['私に合う制度は？', '入れた情報は何に使われるの？'];
  if (st.view === 'apply') {
    const p = applyProgramOf(model, st);
    return p ? [`「${p.name}」の申請で気をつけることは？`, '私に合う制度は？'] : ['私に合う制度は？'];
  }
  if (st.view === 'connect') return ['防衛費は何に使われているの？', '社会保障の内訳を見せて'];
  // このサイトについて：入れた情報の扱い（答え：chat/local.ts の ansPrivacy。この画面の「情報の扱い」と同じこと）
  if (st.view === 'about') return ['入れた情報は何に使われるの？'];
  const rs = openedRs(st);
  if (rs) return rs.kind === 'project' ? ['この事業は何をしているの？', '予算はいくら？', 'どこに支払っている？'] : ['いくら受け取った？', '何の事業で受け取った？'];
  // 事業の一覧・さがす：かんたん応答は、その画面のデータ（事業の一覧・さがした結果）からは答えないので、質問の例を出さない
  if (st.view === 'project' || st.view === 'payee' || st.view === 'projects' || st.view === 'search') return [];
  return [LIFE_QUESTION, BRIEF_QUESTION, '国の借金の返済にいくら使っている？'];
}
