/**
 * 政策の動きを出すところ（政策の動きの行、お金の流れの「関連する動き」、さがすの行、ウォッチの案件、ホーム）で使う小さな印。
 * 公募・意見募集の、きょうの状態（lib/updates.ts の callState）、段階の印（行の大きさの StageMark と、開いた中の段階の線 StageLine）と、
 * AIが書いた文の札（「このサイトについて」の「AI要約」などの札）。
 */
import { Fragment, type CSSProperties } from 'react';
import { AI_HELP_LINK, AI_SECTION_ID, AI_TITLE, AI_WORD, aiHelpLine, aiMarkName, type AiKind } from '../lib/aiMark.ts';
import { aiTitle, stepLabel, type CallState, type RowStage, type Twin } from '../lib/updates.ts';
import { routeHref, textArg } from '../state/route.ts';
import type { Program } from '../types.ts';
import { CutChip, CutPast } from './CutLine.tsx';
import { KeepDates } from './KeepDates.tsx';
import { Ja, P } from './Kit.tsx';

// 途中で折らないことば（日付・短いかっこ書き・年度・残りの日数）は、制度の手順の期限の1文（CutLine.tsx）でも使うので、
// 別の小さなファイル（KeepDates.tsx）に置き、ここからも、これまでどおり読み込めるようにする
export { KeepDates };

/**
 * 公募・意見募集の、きょうの状態のことば（受付中は太い字、終わったものは静かな色）。
 * 同じ公募の制度の、締切より前の手順の期限を過ぎたら（lib/updates.ts の CallState の cut）、公式の「公募中」の横に
 * 「制度をさがす」と同じひとこと（「依頼済みの人だけ」）を並べる
 */
export function CallChip({ s }: { s: CallState }) {
  const chip = <span className={`st ${s.phase === 'open' ? 'open' : 'closed'} up-st`}>{s.word}</span>;
  if (!s.cut?.word) return chip;
  return (
    <span className="up-sts">
      {chip}
      <span className="st up-st">{s.cut.word}</span>
    </span>
  );
}

/**
 * 審議が止まった案件（lib/updates.ts の matterStage・updateStage の stopped）の、止まった段階より先の段階の形。止まっていない案件と、止まった段階までは null。
 * ウォッチの案件の段階の線（components/watch/StageTrack.tsx）、政策の動きの段階の線（StageLine）、行の段階の点（StageDots）で、同じ形にする：
 * class は stp（これから進む道としては描かない。前の段階とつなぐ線を引かず、点は、着いていない段階よりうすい輪。styles/kit.css の .life の決まり）。
 * 段階の線では、そのすぐ下に、進んでいないことを1文で言う（StoppedLine）
 */
export function stoppedStep(st: Pick<RowStage, 'at' | 'stopped'>, i: number): 'stp' | null {
  return st.stopped && i > st.at ? 'stp' : null;
}

/** 審議が止まった案件の、段階の線の下の1文（StoppedLine） */
export const STOPPED_TEXT = '審議が止まり、この先の段階には進んでいません。';

/** 止まった段階より先の段階があるか（段階の線の下に、StoppedLine の1文が出るか） */
export const stoppedAhead = (st: Pick<RowStage, 'n' | 'at' | 'stopped'>): boolean => !!st.stopped && st.at < st.n - 1;

/**
 * 審議が止まった案件の、段階の線のすぐ下の1文。ウォッチの案件の段階の線と、政策の動きの段階の線で同じ。
 * うすい輪だけでは、これから進む段階に見える。読み上げでも、段階の並びのあとに、この1文を1回だけ読む。
 * 終わりの段階で止まった案件（先の段階が無い）と、動いている案件には出さない
 */
export function StoppedLine({ st }: { st: Pick<RowStage, 'n' | 'at' | 'stopped'> }) {
  return stoppedAhead(st) ? <P className="life-stop">{STOPPED_TEXT}</P> : null;
}

/**
 * 段階の形：済み（done。日付のある記録がある前の段階）、記録なし（nr。いま立っている段階より前なのに、記録の無い段階）、いまの段階（now）、
 * 進めている段階（go）、審議が止まった段階より先（stp）、まだ（''）
 */
export type StepForm = 'done' | 'nr' | 'now' | 'go' | 'stp' | '';

/**
 * i 番めの段階の形。ウォッチの案件の段階の線（components/watch/StageTrack.tsx）、政策の動きの段階の線（StageLine）、行の段階の点（StageDots）は、
 * どれもこれで決める。いま立っている段階より前（着いた段階より前と、進めている段階があるときの着いた段階）は、日付のある記録
 * （lib/updates.ts の recorded：その段階に置いた出来事）がある段階だけを済みの形にし、記録の無い段階は記録なしの形（済みの形にしない。
 * 発表1件の動きのように、前の段階の記録を持たないものは、前の段階がどれも記録なし）。いまの段階の形は、記録があってもなくても同じ
 */
export function stepForm(st: Pick<RowStage, 'reached' | 'at' | 'stopped' | 'recorded'>, i: number): StepForm {
  const go = st.at > st.reached;
  if (i === st.at) return go ? 'go' : 'now';
  if (i < st.reached || (go && i === st.reached)) return st.recorded?.[i] ? 'done' : 'nr';
  return stoppedStep(st, i) ?? '';
}

/** 記録なしの段階の下に出すことば（段階の線。段階に進んだ日の代わりの所） */
export const UNRECORDED_MARK = '記録なし';

/**
 * 行の段階の点の読み上げに添える、前の段階の記録のこと（記録なしの段階があるときだけ）：
 * 前の段階がどれも記録なしなら「前の段階の記録はありません」、一部なら「前の段階のうちN段階は、記録がありません」。
 * 記録の有無がまだ分からないとき（unsure）は、何も言わない
 */
export function unrecordedNote(st: Pick<RowStage, 'reached' | 'at' | 'stopped' | 'recorded' | 'unsure'>): string {
  if (st.unsure) return '';
  const before = Array.from({ length: st.at }, (_, i) => stepForm(st, i));
  const nr = before.filter(f => f === 'nr').length;
  if (!nr) return '';
  return nr === before.filter(f => f === 'done' || f === 'nr').length ? '前の段階の記録はありません' : `前の段階のうち${nr}段階は、記録がありません`;
}

/**
 * 行の段階の点の class（段階の形 stepForm から。済みは塗りの点 on、記録なしは unrec、いまの段階は cur）。
 * 記録なしの class は、ほかの部品の class（「0件」の欄の .nr：styles.css）と重ならない名前にする（重なると、その欄の形が点に付く）
 */
const DOT_CLASS: Record<StepForm, string | undefined> = { done: 'on', nr: 'unrec', now: 'cur', go: 'go', stp: 'stp', '': undefined };

/**
 * 段階の位置を、段階の線と同じ形で小さく並べたもの（読み上げでは「6段階のうち2段階め」）。記録のある前の段階は塗りの点、記録の無い前の段階は
 * 点線の輪（記録なし。読み上げでは、前の段階の記録が無いことを添える：unrecordedNote）、いまの段階は輪の点、
 * 進めている段階（着いた段階より先で、動きのあるところ。lib/updates.ts の matterStage）は半分の塗りの点と点線でつなぐ。
 * 審議が止まった案件の、止まった段階より先の点は、段階の線と同じ止まった形（stoppedStep：前の点とつなぐ線が無い、うすい輪）。
 * 形は stepForm で決め、見た目は styles/kit.css の .sg-d（ウォッチの案件の段階の線 .life と同じ色と形）
 */
export function StageDots({ st }: { st: RowStage }) {
  const go = st.at > st.reached;
  const note = unrecordedNote(st);
  const pos = go ? `${st.n}段階のうち${st.at + 1}段階めへ進めているところ` : `${st.n}段階のうち${st.at + 1}段階め`;
  return (
    <span className="sg-d">
      <span className="sr">{`（${pos}${note ? `。${note}` : ''}）`}</span>
      {Array.from({ length: st.n }, (_, i) => (
        <i key={i} aria-hidden="true" className={DOT_CLASS[stepForm(st, i)]} />
      ))}
    </span>
  );
}

/**
 * 段階の印（行の大きさ）：いまの段階のことば（太い字）と、段階の位置（StageDots）。政策の動きの行、さがすの行、ホームの行、
 * ウォッチに足す候補の行で、どれもこれを使う。ことばは、どの画面も同じ（lib/updates.ts の matterStage・updateStage の word）。
 * 公募・意見募集で、きょうの状態が分かるもの（call）は、段階のことばの代わりに状態のことば（CallChip。どちらも .st）。
 * 段階の無いものには出さない（呼ぶ側で st が無ければ出さない）。
 * いまの段階の日付が記録に無いとき（lib/updates.ts の undated。一覧では「成立」なのに、成立させた議決の日が記録に無い法案）は、点のあとに
 * UNDATED_MARK を添える（行の日付や一覧の日の見出しを、この段階の日と読ませない。さがすの行の日付は「最後の記録」の日）
 */
export function StageMark({ st, call }: { st: RowStage; call?: CallState | null }) {
  return (
    <span className="sg">
      {call ? <CallChip s={call} /> : <span className="st sg-w">{st.word}</span>}
      <StageDots st={st} />
      {st.undated && <span className="sg-u">{UNDATED_MARK}</span>}
    </span>
  );
}

/** いまの段階の日付が記録に無いことを、段階の印に添えることば（StageMark） */
export const UNDATED_MARK = '日付は未記録';

/** 段階の線の列の数：--n は段階の数、--n1 はそれより1つ少ない数（終わりの列は、ことばの幅だけ。styles/kit.css の .life） */
export const lineVars = (n: number): CSSProperties => ({ '--n': n, '--n1': Math.max(1, n - 1) }) as CSSProperties;
/** 段階の線の class：5段階からは、電話の幅で縦にならべる（styles/kit.css の .life.is-many） */
export const lineClass = (n: number, more: string): string => `life ${n > 4 ? 'is-many ' : ''}${more}`;

/** 段階の線の li の class（段階の形 stepForm から。記録なしは unrec。進めている段階は、いまの段階の形に半分の塗り：now go） */
export const LINE_CLASS: Record<StepForm, string | undefined> = { done: 'done', nr: 'unrec', now: 'now', go: 'now go', stp: 'stp', '': undefined };

/**
 * 段階の線（政策の動きの開いた中）。ウォッチの案件の段階の線と同じ形（styles/kit.css の .life）で、段階の名前を並べ、
 * いまの段階には、行の印と同じことば（「閣議決定」「政府案を編成中」。段階の名前の「決定」「政府案」の代わりに）。
 * 段階の名前は、状態を言わない呼び名（「公募中」→「公募」）。折れるのは句の切れ目だけ（Phrases）。
 * いまの段階より前で、日付のある記録の無い段階は、済みの形にせず、記録なしの形と「記録なし」のことば（stepForm。発表1件の動きは、前の段階がどれも記録なし）。
 * 審議が止まった案件の動きは、止まった段階より先の段階を、ウォッチの案件の段階の線と同じ止まった形で描き（stoppedStep）、
 * 線の下に、この先へ進んでいないことを言う（StoppedLine）
 */
export function StageLine({ steps, st }: { steps: readonly string[]; st: RowStage }) {
  return (
    <>
      <ol className={lineClass(st.n, 'wn up-life')} style={lineVars(st.n)} aria-label="この動きの段階">
        {steps.map((x, i) => {
          const form = stepForm(st, i);
          return (
            <li key={i} className={LINE_CLASS[form]} aria-current={i === st.at ? 'step' : undefined}>
              <span className="tk-l">
                <Phrases text={i === st.at ? st.word : stepLabel(x)} />
              </span>
              {/* 進めている段階（属する案件が、まだ着いていない段階）は、ウォッチの段階の線と同じく、半分の塗りの点と点線（.go） */}
              {form === 'go' && <span className="sr">（まだ着いていません。進めているところです）</span>}
              {form === 'nr' && !st.unsure && <span className="tk-d tk-unrec">{UNRECORDED_MARK}</span>}
            </li>
          );
        })}
      </ol>
      <StoppedLine st={st} />
    </>
  );
}

/**
 * 公募と同じ回の制度の、締切より前に済ませる手順の期限（題の下の1行。たたんだままでも出す。政策の動きの行と、ウォッチの案件の行）。
 * ことばと形は「制度をさがす」のもの（まだなら期限とあと何日、過ぎたら締め切られたことと、依頼した人だけが申請できること）。
 * その制度を「制度をさがす」で開くリンクを添える（見出しのボタンの外に置く）
 */
export function CallCut({ p, today }: { p: Program; today: string }) {
  return (
    <div className="up-cut">
      <CutChip p={p} today={today} />
      <CutPast p={p} today={today} />
      <a className="lnk" href={routeHref('find', textArg(p.id))}>
        「制度をさがす」で見る
      </a>
    </div>
  );
}

/** 札の説明の行き先（「このサイトについて」の、AIが書いた文の節） */
const AI_HELP_HREF = routeHref('about', AI_SECTION_ID);

/**
 * AIが書いた題・要約・説明に付ける札。kind は、AIが書いた文（summary）、AIが整理した「まだ決まっていないこと」の点（arranged。
 * arranged だけでもよい）、AIが資料から作ったポイント（made）。ことばと押す前に出る文は lib/aiMark.ts のもの（チャットの答えの
 * ［AI要約］・（AIが整理）と同じことば）。置く所は、どの画面も、AIが書いた題・文のすぐあとか、AIが整理した点のまとまりの頭。
 * 形は、ほかのどのことばともちがう、細いふちの小さな丸い札（styles.css の .up-ai。札はこれだけ）。
 * link なら、札そのものが「このサイトについて」の札の説明（#about/about-rules）へのリンク（読み上げの名前は、何の札かと、説明を開くこと）。
 * 札がリンクやボタンの中にあるとき（行全体が押せるもの）は link にしない（入れ子にしない）。そのときは、開いた先に説明の1行（AiHelp）を置く。
 * onClick は、リンクの札を押したとき、移る前にすること（「AIに聞く」の中の札：本文にかぶせて開いていれば閉じる。閉じないと、開いた説明に
 * フォーカスを移せない）
 */
export function AiTag({ kind, arranged = false, link = false, onClick }: { kind?: AiKind; arranged?: boolean; link?: boolean; onClick?: () => void }) {
  const k: AiKind = kind ?? (arranged ? 'arranged' : 'summary');
  return link ? (
    <a className="up-ai up-ai-l" href={AI_HELP_HREF} title={AI_TITLE[k]} aria-label={aiMarkName(k)} onClick={onClick}>
      {AI_WORD[k]}
    </a>
  ) : (
    <span className="up-ai" title={AI_TITLE[k]}>
      {AI_WORD[k]}
    </span>
  );
}

/**
 * 札がリンクやボタンの中にある行（政策の動きの行の題、さがす・ホームの行）を開いた先に置く、札の説明の1行
 * （「「AI要約」の札：AIが、発表のページと資料から作った文です。札の説明」。終わりの「札の説明」が、札のリンクと同じ行き先へのリンク）
 */
export function AiHelp({ kind = 'summary' }: { kind?: AiKind }) {
  return (
    <p className="ai-help">
      {aiHelpLine(kind)}
      <a className="lnk" href={AI_HELP_HREF}>
        {AI_HELP_LINK}
      </a>
    </p>
  );
}

/**
 * 1行の文（text）を出し、その中の、AIが書いた題（ai。lib/updates.ts の AiSpot の first・second）のすぐあとに札を付ける
 * （「題の締切」なら題のあと、2行目の「追っている案件 ・ 題 ・ 未定」なら題のあと。サイトや人が書いた「の締切」「・ 未定」の横には付けない）。
 * 題をかぎかっこで囲んだ文（「「題」が出ました」）では、札は閉じかっこのあと（「題」［AI要約］が出ました）。かっこの中に札を入れない。
 * ai が無ければ文だけ。文の中に見つからないときは、札を落とさないように、文の終わりに付ける。
 * 文は、題のように文節の切れ目で折る（Kit.tsx の Ja。日付と短いかっこ書きは、途中で折らない）
 */
export function AiAfter({ text, ai }: { text: string; ai?: string | null }) {
  if (!ai) return <Ja text={text} title />;
  const at = text.indexOf(ai);
  // かぎかっこで囲んだ題なら、閉じかっこまでを題の側に
  const quoted = at > 0 && text[at - 1] === '「' && text[at + ai.length] === '」';
  const end = at < 0 ? text.length : at + ai.length + (quoted ? 1 : 0);
  return (
    <>
      <Ja text={text.slice(0, end)} title />
      <AiTag />
      <Ja text={text.slice(end)} title />
    </>
  );
}

/* ---------- 段階の線の上の短い言い方（句の切れ目でだけ折る） ---------- */

/** 行のはじめに来てはいけない字（閉じかっこ・句読点・のばす音・小さい字）。前の字と離さない */
const NO_START = '、。，．）」』】〕ー・…ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ';
/**
 * 句の切れ目（折れ目を置くところ）。ここ以外では折らない：
 *   ・句を終える助詞（を・に・は・が・の・で・へ・と・も）のあとに、ひらがなでない字か「お」「ご」＋漢字（「結果の｜お知らせ」）が続くところ
 *     （「政府案を｜決定」「国会に｜提出」「例年は｜12月下旬」）。行のはじめに来てはいけない字の前は除く
 *   ・「、」のあと（「早ければ、｜年内にも」）
 *   ・日付の「〇月」と「上旬・中旬・下旬」のあいだ（「例年は｜12月｜下旬」）。どちらも短い語なので、6つの段階の狭い列で
 *     字の幅が少し広い機械でも、「12月下｜旬」のようには折れない（「12月末」の「末」の前では折らない）
 *   ・送りがなの付いた語のあとに、漢字2字以上の語が続くところ（「受け付け｜開始」「申し込み｜締切」「支払い｜開始」）。
 *     語の頭は、文のはじめか、助詞・「、」・漢字でもひらがなでもない字のあと（WORD_HEAD）。折るのは、その語が
 *     送りがなを2つ持つ（「受け付け」「申し込み」「取り組み」「引き上げ」）か、漢字2字に送りがなが付く（「支払い」）ときだけ。
 *     漢字1字に送りがなが付いた語（「持ち」「受け」「買い」「盛り」「売り」）のあとは、あとの漢字と1つの語のことが多い
 *     （「持ち株会社」「受け皿整備」「買い物弱者」「盛り土規制」「売り場面積」）ので折らない。送りがなの中（「受け｜付け」）と、
 *     送りがなのあとの漢字1字（「見直し案」）でも折らない
 *   ・院の名前（「衆議院」「参議院」）のあとに、漢字2字以上の語が続くところ（「参議院｜議了」）。国会の議案の経過のことばが、そのまま
 *     段階の名前になる（collector の sources/shugiin.ts）。漢字5字の「参議院議了」は、幅320pxの6つの段階の列（約44px）に入らず、
 *     句の切れ目が無いと「参議院議｜了」と折れる
 *   ・「閉会中」のあとに、漢字2字以上の語が続くところ（国会が閉じているあいだの審議状況「衆議院で｜閉会中｜審査」）。漢字5字の「閉会中審査」も、
 *     同じ列に入らず、句の切れ目が無いと「閉会中審｜査」と折れる
 */
const PARTICLE = 'をにはがのでへとも';
/** 語の頭（文のはじめか、助詞・「、」・漢字でもひらがなでもない字のあと） */
const WORD_HEAD = `(?:^|[${PARTICLE}、]|[^\\p{sc=Han}\\p{sc=Hiragana}])`;
/** 語の終わりの送りがな（「お」「ご」で終わるものは、次の語の頭の「お」「ご」なので除く） */
const OKURI_END = `\\p{sc=Hiragana}*[^\\P{sc=Hiragana}おご]`;
/** 送りがなが2つある語（「受け付け」）か、漢字2字に送りがなが付いた語（「支払い」）。1つめの送りがなに助詞は入れない（「体の受け」） */
const OKURI_WORD = `${WORD_HEAD}(?:\\p{sc=Han}[^\\P{sc=Hiragana}${PARTICLE}]{1,2}\\p{sc=Han}|\\p{sc=Han}{2})${OKURI_END}`;
const PHRASE_BREAK = new RegExp(
  `(?<=[${PARTICLE}])(?=[^\\p{sc=Hiragana}${NO_START}]|[おご]\\p{sc=Han})|(?<=、)(?=.)|(?<=[0-9０-９]月)(?=[上中下]旬)|(?<=${OKURI_WORD})(?=\\p{sc=Han}{2})|(?<=[衆参]議院)(?=\\p{sc=Han}{2})|(?<=閉会中)(?=\\p{sc=Han}{2})`,
  'u'
);
/** 行のはじめに来てはいけない字と、その前の1字（いっしょに折らない：.tk-nb） */
const GLUED = new RegExp(`(.[${NO_START}]+)`, 'u');

/**
 * 段階の線の上の短い言い方を、句の切れ目（PHRASE_BREAK）で分けたもの。句ごとに、[文字, 前の字と離さないか] の並び
 * （行のはじめに来てはいけない字は、前の字と1つ：「早ければ、」→「早けれ」「ば、」）
 */
export function phraseParts(text: string): [string, boolean][][] {
  // かっこでくくった区切りで分けると、奇数番目が、くくったところ（離さない字）
  return text.split(PHRASE_BREAK).map(p => p.split(GLUED).map((x, k): [string, boolean] => [x, k % 2 === 1]).filter(([x]) => x !== ''));
}

/**
 * 段階の線の上の短い言い方（段階の名前「政府案を決定」、次の節目の時期「日程は未公表」）を、句の切れ目でだけ折れるようにする。
 * 句の切れ目（phraseParts）に折れ目（wbr）を置き、字のあいだでは折らない（styles/kit.css の .life li の word-break:keep-all）。
 * ウォッチの案件の段階の線と、政策の動きの段階の線（StageLine）で使う。
 * 狭い画面の6つの段階でも、「国会に提｜出」「受け｜付け開始」のようには折れない。
 * 1つの句が列より長いときだけ、隣の列にはみ出さないように句の中で折る（overflow-wrap:anywhere）。そのときも、「、」などの
 * 行のはじめに来てはいけない字は、前の字と離さない（.tk-nb。「早けれ｜ば、」）
 */
export function Phrases({ text }: { text: string }) {
  return (
    <>
      {phraseParts(text).map((p, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {p.map(([x, glued], k) =>
            glued ? (
              <span key={k} className="tk-nb">
                {x}
              </span>
            ) : (
              <Fragment key={k}>{x}</Fragment>
            )
          )}
        </Fragment>
      ))}
    </>
  );
}

/**
 * 同じ件の知らせ（別の情報源が、同じ件を別の動きとして出したもの：lib/updates.ts の twinOf）への1行。動きの行の開いた中に出す。
 * 相手が記録している締切を借りたとき（lib/updates.ts の twinDeadline）は、その締切が相手の記録であることを言う。
 * 相手の題は、相手の動きの番地（#updates/動き）へのリンク。相手の題をAIが書いていれば、題のあとに札（発表元の題のままなら付けない）
 */
export function TwinLine({ twin, borrowed }: { twin: Twin; borrowed: boolean }) {
  return (
    <p className="src up-twin">
      {borrowed ? `締切の日は、同じ件を知らせている${twin.source}の記録です。` : `同じ件を、${twin.source}でも知らせています。`}
      <a className="lnk" href={routeHref('updates', textArg(twin.item.id))}>
        {twin.item.title}
      </a>
      {aiTitle(twin.item) && <AiTag link />}
    </p>
  );
}
