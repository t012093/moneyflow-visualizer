/**
 * かんたん応答のうち、国の意見募集（パブリック・コメント）を聞かれたときの答え
 * （「いま意見を出せるものは？」「厚労省の意見募集は？」「今週締切のパブコメは？」）。
 *
 * 政策の動きのうち、段階が意見募集で、締切をまだ過ぎていないものを、締切の近い順に、数と名前で答える。締切の日付が分からないものは、
 * まだ出せるかどうかが分からないので数えない（e-Gov の一覧から集めたものには、いつも締切がある）。同じ件の府省の知らせは、数えるほうの
 * リンクに入っている（docs/derive.md）。話題は、題・説明・出したところに、そのことばが入っているもの（「政策の動き」の、ことばでの
 * 絞り込みと同じ：lib/updates.ts の matchesQuery）。結果を聞く質問（「意見募集の結果は？」）は、ここでは答えない（さがすボタンへ）
 */
import { dayText, daysBetween, leftText } from '../lib/dates.ts';
import { aiTitle, callKind, callState, matchesQuery, safeLinks } from '../lib/updates.ts';
import { AI_MARK_TEXT } from '../lib/aiMark.ts';
import type { UpdateItem } from '../types.ts';
import { dueText, readDue } from './due.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

/** 意見募集を言うことば。「意見を出したい」「意見はどこに出せる？」「意見の出し方」も（「反対意見を言う」は、ちがうこと） */
const ASKED = new RegExp(
  [
    '(?:御|ご)?意見(?:の?(?:募集|公募)(?:中|手続)?|を(?:募集|公募)し)',
    '(?<![\\p{Script=Han}ァ-ヶー])(?:御|ご)?意見(?:を?|は(?:どこ|どう)[^、。?？]{0,6}?)(?:出|送|言|伝|届け|提出)(?:せる|したい|す|し方|せます|りたい|る|れる|いたい|える|う|えたい|たい|する|せば)',
    '(?:御|ご)?意見の出し方|(?:募集|受付|受け付け)中の意見',
    'パブリック[・\\s]?コメント|パブコメ'
  ].join('|'),
  'u'
);
/** 話題ではない前置きと、つなぎのことば */
const TALK = new RegExp(
  `(?:${[
    'いま|今|現在|最近|新しい|どんな|どうやって|どうすれば|どこで|どこに|だれでも|誰でも|私が|私も|自分の',
    '(?:国|政府|役所)[がにのへ]',
    // 締切の近いこと（答えは、いつも締切の近い順）
    '(?:締め?切り?|しめきり|期限)(?:が|の)?(?:近い|近く|迫っている|間近の?)|(?:もうすぐ|まもなく|そろそろ)(?:締め?切られる|締め?切る|締め?切りの?|終わる)|締め?切りの?',
    '受付中の?|募集中の?|が?(?:出してい?る|募集してい?る|行ってい?る|やってい?る|行う)|出てい?る',
    'に?(?:ついての|対する|関する|関係する|関連する)|について|に関して'
  ].join('|')})`,
  'g'
);
/** 1つの話題を分ける字。「と」「や」「か」は、どちらかのもの */
const OR = /[とやか、,/／]|または|もしくは/;
const ROWS = 5;
/** 題を出す長さ。意見募集の題には、200字をこえるものがある（法令の名前をいくつも並べたもの）。続きは、開いた先で読める */
const TITLE_MAX = 60;
const cut = (s: string): string => ([...s].length > TITLE_MAX ? `${[...s].slice(0, TITLE_MAX - 1).join('')}…` : s);

export interface OpinionAsk {
  /** 話題。外側は「どれか」（「食品と薬の」）、内側は「どれも」（「食品の表示の」） */
  topics: string[][];
  /** 読み取れなかったことばが残っているか */
  loose: boolean;
}

/** 意見募集を聞く質問か。聞いていれば、話題。ほかの質問と、結果や1件のゆくえを聞く質問、題を引いた質問は null */
export function readOpinion(question: string): OpinionAsk | null {
  if (!ASKED.test(question) || /結果|どうな|その後|続報|[「：]/.test(question)) return null;
  const [before = '', after = ''] = question.replace(ASKED, '\n').split('\n');
  const head = before.replace(TALK, ' ').replace(/(?:の|で|を|は|が)?[\s、。]*$/, '').trim();
  const topics = head
    .split(OR)
    .map(t => t.split(/[の\s]+/).filter(w => [...w].length >= 2))
    .filter(ws => ws.length);
  // 前にあるのが、長い文や、動きを言う文なら、話題としては読まない
  const readable = [...head].length <= 24 && !/[はがを。]/.test(head);
  return { topics: readable ? topics : [], loose: (!!head && (!readable || !topics.length)) || /で[、\s]*[^\s、？?]{2,}(?:の|に関する)(?:もの|の)?/.test(after) };
}

const HOW_LINE = '意見の出し方は、それぞれの公式のページに書いてあります。';

export function opinionAnswer(question: string, ctx: ChatContext): ChatReply | null {
  // 締切の日の読み方（due.ts）は、補助金の質問と同じ。意見募集と言っていない質問（「今月締切の補助金は？」）は、ここでは読まない
  if (!ASKED.test(question)) return null;
  const { model, today } = ctx;
  const due = readDue(question.replace(ASKED, '補助金'), today);
  const asked = readOpinion(due ? due.rest.replace('補助金', '意見募集') : question);
  if (!asked) return null;
  const open = model.updates
    .filter(u => callKind(u) === 'comment' && callState(u, today)?.phase === 'open')
    .sort((a, b) => (a.deadline! < b.deadline! ? -1 : a.deadline! > b.deadline! ? 1 : 0));
  const said = asked.topics.map(ws => `「${ws.join(' ')}」`).join('か');
  // 「厚労省の意見募集」は、題ではなく、出したところ
  const having = asked.topics.every(ws => ws.length === 1 && /(?:省|庁|府|委員会)$/.test(ws[0]!)) ? `${said}のもの` : `${said}が題や説明に入っているもの`;
  const hits = open.filter(u => (!asked.topics.length || asked.topics.some(ws => matchesQuery(u, ws.join(' ')))) && (!due || (due.from <= u.deadline! && u.deadline! <= due.to)));
  const when = due ? `${dueText(due, today)}締め切る` : 'いま意見を出せる';
  const name = '意見募集（パブリック・コメント）';
  // 題が長いので、締切を先に
  const row = (u: UpdateItem): string =>
    `・${dayText(u.deadline!, today)}まで（${leftText(daysBetween(today, u.deadline!) ?? 0)}）：${aiTitle(u) ? AI_MARK_TEXT : ''}${cut(u.title)}（${u.ministry}）`;
  // 開く一覧は、話題でも絞る（話題が1つで、当たるものがあるとき。空の一覧へは連れて行かない）
  const one = hits.length && asked.topics.length === 1 ? asked.topics[0]! : [];
  const show: ReplyAction = {
    label: `政策の動きを、「${['意見募集', ...one].join(' ')}」で絞って表示`,
    run: { kind: 'updates', type: 'all', theme: 'all', query: ['意見募集', ...one].join(' ') }
  };
  const head = said
    ? hits.length
      ? `${when}${name}のうち、${having}は${hits.length}件です（締切の近い順）。`
      : `${when}${name}の中に、${having}はありません。`
    : hits.length
      ? `${when}${name}は${hits.length}件です（締切の近い順${asked.loose ? '。聞かれた話題や条件では、絞っていません' : ''}）。`
      : `${when}${name}は、このサイトのデータにありません。`;
  const next = hits.length || !open.length ? [] : open.slice(0, 3);
  const shown = hits.length ? hits.slice(0, ROWS) : next;
  return {
    text: [
      head,
      ...(next.length ? [`いま意見を出せるものは、ぜんぶで${open.length}件あります。締切が近いのは、次のものです。`] : []),
      ...shown.map(row),
      ...(hits.length > shown.length ? [`ほかに${hits.length - shown.length}件あります。`] : []),
      ...(shown.length ? [HOW_LINE] : [])
    ].join('\n'),
    actions: [show],
    sources: linksOf(shown)
  };
}

/** 答えに並べた意見募集の、公式のページ（1件に1つ。題を名前にする） */
function linksOf(us: readonly UpdateItem[]): { name: string; url: string }[] | undefined {
  const out = us.flatMap(u => safeLinks(u.links).slice(0, 1).map(l => ({ name: cut(u.title), url: l.url })));
  return out.length ? out : undefined;
}
