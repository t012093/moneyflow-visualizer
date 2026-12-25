/**
 * かんたん応答：いくつかの答え方（local.ts・money.ts）が使う、小さな部品。
 *   ・答えられない質問の1行と、サイトの中をさがすボタン（ansSearch）、さがすことばの切り出し（searchWords）
 *   ・政策の動き1件の答え（ansUpdate）と、段階・AIの印・一次情報のリンク
 */
import { AI_MARK_TEXT } from '../lib/aiMark.ts';
import { callProgram } from '../lib/callProgram.ts';
import { aiTitle, aiWritten, callKind, callState, safeLinks, updateStage } from '../lib/updates.ts';
import type { SourceLink, UpdateItem } from '../types.ts';
import { ACTION_LABEL_RULE, searchLabel } from './actions.ts';
import type { ChatContext, ChatReply, ReplyAction } from './types.ts';

export const NOT_IN_DATA = 'その条件に合う動きは、このサイトのデータにはありません。';

const UNKNOWN_LINE = 'この質問には、決まった規則では答えられません。';

/**
 * 決まった規則では答えられない質問：そう1行で言い、質問のことばでサイトの中をさがすボタンを出す（画面は動かさない。
 * ボタンは actions に置くので、かんたん応答では、押されたときだけ動く：chat/controller.ts）。
 * さがすことばが2字に満たなければ（「の」「は？」）、さがすボタンは出さない。also があれば、2つめのボタン（制度や動きの一覧を開く）
 */
export function ansSearch(words: string, also?: ReplyAction): ChatReply {
  const more = also ? [also] : [];
  if ([...words].length < 2) return more.length ? { text: UNKNOWN_LINE, actions: more } : { text: UNKNOWN_LINE };
  return { text: `${UNKNOWN_LINE}下のボタンで、サイトの中を「${words}」でさがせます。`, actions: [{ label: searchLabel(words), run: { kind: 'search', query: words } }, ...more] };
}

/** 問いの終わりの、たずねることば（「にいくら払った？」「はいまどの段階？」「について教えて」）。前に助詞があるものだけ */
const ASK_TAIL = /(?:に|へ|は|が|を|で|って|とは|では|には|について|の)(?:いま|今)?(?:いくら|いくつ|どれ|どの|どう|どこ|だれ|誰|何|なに|なん|いつ|教えて|おしえて|知りたい|説明|わかりやすく|見せて|みせて).*$/;

/** かなで終わる名詞（「手続きは？」の「は」を、助詞として外すため） */
const OKURI_END = '手続き|見直し|引き上げ|引き下げ|値上げ|値下げ|賃上げ|締め切り|受け付け|申し込み|取り組み|仕組み|しくみ|動き|違い|ちがい|支払い|働き|使いみち|暮らし|くらし|子育て|子ども|こども|まちづくり|ものづくり';

/**
 * 横断検索に渡す、質問のことば（打ったことばのまま。問いの終わりのたずねることばと記号を外す）。
 * 「三菱重工業にいくら払った？」→「三菱重工業」、「令和9年度予算はいまどの段階？」→「令和9年度予算」、「電通への支出は？」→「電通」。
 * かなでないことばのあいだの「の」は、空白にする（「半導体の事業は？」→「半導体 事業」。空白で区切ったことばは、どれも含むものが当たる）
 */
export function searchWords(q: string): string {
  const s = q
    .replace(/[?？!！。]+/g, ' ')
    // 締切の近さは、さがすことばではない（「締切が近い意見募集は？」→「意見募集」）
    .replace(/の?(?:締め?切り?|しめきり|〆切り?|期限)[がの]?(?:近い|近く|迫った|迫っている|間近な?の?)(?:もの|の)?(?=[はを]?\s*$|[^ぁ-ん])|(?:もうすぐ|まもなく|そろそろ)(?:締め?切られる|締め?切りの?|終わる|終了する)/g, ' ')
    .trim()
    .replace(ASK_TAIL, '')
    .replace(new RegExp(`(?<=[^ぁ-ゟ]|${OKURI_END})(?:は|って|とは|について)$`), '');
  // 支出先の名前のあとの「への支出」「の支出額」「への支払いは」（「電通への支出は？」→「電通」）。
  // 外すと2字に満たないとき（「国の支出は？」の「国」）は外さない（「国 支出」でさがす）
  const cut = s.replace(/(?<=[^ぁ-ゟ\s])(?:への|に対する|の)(?:支出|支払い?)額?(?:は|って|とは)?$/, '');
  const t = ([...cut.trim()].length >= 2 ? cut : s)
    .replace(/(?<=[^ぁ-ゟ\s])の(?=[^ぁ-ゟ\s])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...t].slice(0, ACTION_LABEL_RULE.searchQueryMax).join('').trim();
}

/** 質問 s の at から len 字を、同じ長さの空白にする（あとの語の場所は、そのまま） */
export const blank = (s: string, at: number, len: number): string => s.slice(0, at) + '　'.repeat(len) + s.slice(at + len);

/** AIが書いた文の前に付ける印（政策の動きの行の「AI要約」の札と同じ） */
export const aiMark = (ai: boolean): string => (ai ? AI_MARK_TEXT : '');

/**
 * かっこの中で言う段階。公募・意見募集は、きょうの状態と日付（「意見募集中・12月18日まで」「公募は12月11日で終了」。
 * 締切の日付がなければ、状態は言わず「公募」「意見募集」）。同じ公募の、人が確かめた制度に締切より前の手順の期限があれば、
 * そのことも（「公募中・12月15日まで・依頼済みの人だけ」。lib/callProgram.ts）。ほかの段階は、政策の動きの行と同じことば。
 * どれも lib/updates.ts の callState・updateStage の決まり
 */
export const stageWord = (u: UpdateItem, ctx: ChatContext): string | null => callState(u, ctx.today, callProgram(u, ctx.model))?.note ?? updateStage(u, ctx.model.matterOf(u.id))?.word ?? null;

/** 「（国会審議）」「（意見募集中・12月18日まで）」のように段階を添える。段階のない発表には何も付けない */
export const stageNote = (u: UpdateItem, ctx: ChatContext): string => {
  const s = stageWord(u, ctx);
  return s ? `（${s}）` : '';
};

/**
 * 動きの一次情報のリンク（https だけ。4件まで）。ちがう動きのリンクが同じ名前（「厚生労働省」が3つ など）のときは、どれのものかが
 * 分かるように、答えに並べた順を添える（「厚生労働省（2件目）」）
 */
export const updateLinks = (us: readonly UpdateItem[]): SourceLink[] | undefined => {
  const out: (SourceLink & { at: number })[] = [];
  us.forEach((u, at) => {
    for (const l of safeLinks(u.links)) if (!out.some(o => o.url === l.url)) out.push({ name: l.name, url: l.url, at });
  });
  const shown = out.slice(0, 4);
  return shown.length
    ? shown.map(l => ({ name: shown.some(o => o.name === l.name && o.at !== l.at) ? `${l.name}（${l.at + 1}件目）` : l.name, url: l.url }))
    : undefined;
};

export const openUpdate = (u: UpdateItem): ReplyAction => ({ label: 'この動きを開く', run: { kind: 'update', id: u.id } });

/**
 * 「題」で聞かれた動きの説明。公募・意見募集は、きょうの状態を先に言う（締切を過ぎたら、終わったことと、その日。
 * 締切の日付がなければ、状態は言わない。同じ公募の制度に締切より前の手順の期限があれば、その期限まで／過ぎて依頼した人だけ）。
 * AIが書いた要約と要点（qa）は、［AI要約］の印から始める（印のあとの要点までが、AIの文）
 */
export function ansUpdate(u: UpdateItem, ctx: ChatContext): ChatReply {
  const call = callState(u, ctx.today, callProgram(u, ctx.model));
  const lines: string[] = call ? [call.sentence] : [];
  lines.push(u.summary ? `${aiMark(aiWritten(u))}${u.summary}` : `${aiMark(aiTitle(u))}${u.title}`);
  if (u.qa) lines.push(`・何が変わる：${u.qa.what}`, `・だれに関係：${u.qa.who}`, `・いつから：${u.qa.when}`);
  // 段階のことばは、政策の動きの行と開いた中の段階の線と同じ（lib/updates.ts の updateStage）
  const s = callKind(u) ? null : (updateStage(u, ctx.model.matterOf(u.id))?.word ?? null);
  if (s) lines.push(`いまの段階は「${s}」です。`);
  return {
    text: lines.join('\n'),
    action: openUpdate(u),
    source: u.links.length ? `出典：${u.links.map(l => l.name).join('、')}` : undefined,
    sources: updateLinks([u])
  };
}
