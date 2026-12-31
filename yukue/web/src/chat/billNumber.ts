/**
 * かんたん応答：議案の番号で言われた法案（「第221回国会・衆議院14号は？」「衆議院14号の「…」をウォッチして」「閣法8号の内容は？」）。
 * 同じ題の法案がほかにもあると、画面と答えは、題にこの番号を添える（data/model.ts の nameOf）。見たとおりに聞き返されたら、その1本のことだけを答える。
 * 番号と題のところを「この法案」に読みかえ、その法案を開いて聞いたときと同じ答えにする（chat/local.ts の localAnswer）。
 * 番号は、国会ごとに、出した人（内閣・衆議院議員・参議院議員）ごとに付くので、国会を言わなければ、2本以上に当たることがある
 */
import { billNo, billNumbersIn, isBillOf, numberWord, type BillNumber } from '../../../shared/billNo.ts';
import { textArg } from '../state/route.ts';
import type { Matter } from '../types.ts';
import { lateBills } from './bills.ts';
import type { ChatContext, ChatReply } from './types.ts';
import { asideIn, urgentIn } from './urgent.ts';
import { asksToWatch, namedStep, saysWatch } from './watch.ts';

const key = (s: string): string => s.normalize('NFKC').replace(/\s/g, '');
/** 題の、終わりの「法律案」「法案」「法律」を除いた形（「…の一部を改正する」）。成立する前と後で、終わりだけが変わる */
const stem = (title: string): string => key(title).replace(/(?:法律案|法案|法律)$/, '');
/** 改正する法律の名前（「政治資金規正法の一部を改正する法律案」→「政治資金規正法」） */
const lawOf = (title: string): string => /^(.+?法律?)の一部を改正/.exec(key(title))?.[1] ?? '';

/** 質問の、番号を除いた所が、その法案の題か、改正する法律の名前を言っているか */
const named = (rest: string, m: Matter): boolean => rest.includes(stem(m.title)) || (!!lawOf(m.title) && rest.includes(lawOf(m.title)));

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 番号の前後に付けて言う、その法案の名前：題・改正する法律の名前（「政治資金規正法の改正（第221回国会・…）」）・出した人（「衆議院議員提出の法案（第221回国会・…）」） */
const nameOf = (m: Matter): string => {
  const names = [`${escape(stem(m.title))}(?:法律案|法案|法律)?`, ...(lawOf(m.title) ? [`${escape(lawOf(m.title))}の?(?:一部)?の?(?:改正)?(?:法律案|法案|案)?`] : [])];
  return `「?(?:${names.join('|')}|(?:内閣|[衆参]議?院議員)(?:が|の)?(?:国会に)?(?:提出|出)(?:した|の)?(?:法律?案|議案))」?`;
};

/** 質問の、番号とその法案の名前のところを、「この法案」に */
function asThis(q: string, n: BillNumber, m: Matter): string {
  const number = escape(q.slice(n.from, n.to));
  const whole = new RegExp(`(?:「?${nameOf(m)}[の、\\s]*)?[(「\\s]*${number}[)」\\s]*(?:(?:の|という)?[、\\s]*${nameOf(m)})?(?:の?(?:法律案|法案|議案|法律|案件|件))?`);
  const [before = '', after = ''] = q.replace(whole, '|この法案|').split('|この法案|').map(s => s.trim());
  // 番号だけなら、いまどうなっているか（番号で答えの中の1本をえらんだ聞き返しも）
  const alone = !after.replace(/^[はのをって、?。!]+$/, '');
  if (!before) return alone ? 'この法案は、その後どうなった？' : `この法案${after}`;
  // 前の文は、ウォッチの頼み（「ウォッチに…を入れて」）か、聞いていること（「いつ成立する？ 参議院9号」）だけ。「昨日ニュースで見た」「防衛費と」は、要らない
  const asks = /ウォッチ|待ち受け/.test(before) || (alone && /[?]$|いつ|どう|どこ|どんな|何|なに|誰|だれ|教え|か[、。]*$/.test(before));
  return asks ? `${before}この法案${after}` : alone ? 'この法案は、その後どうなった？' : `この法案${after}`;
}

/** 番号と、題・いまの段階の1行 */
const row = (m: Matter, ctx: ChatContext): string => `・${billNo(m.id)}：${namedStep(m, ctx)}`;

export type NumberAsk =
  /** 1本に決まらなかったときの答え */
  | { reply: ChatReply }
  /** 決まった1本を開いて聞くときの、質問と画面。その答えに、番号の法案がどれかを添えるのが tell */
  | { q: string; ctx: ChatContext; tell: (a: ChatReply) => ChatReply };

/** 議案の番号を言っていれば、その法案のことを聞く形に。言っていなければ null */
export function billByNumber(typed: string, ctx: ChatContext): NumberAsk | null {
  const q = typed.normalize('NFKC');
  const said = billNumbersIn(q);
  // 困っている・つらいという文なら、先にそのこと（chat/urgent.ts。番号のところだけを読まない）
  if (!said.length || urgentIn(q) || asideIn(q)) return null;
  const { matters } = ctx.model;
  const late = lateBills(ctx);
  if (late) return { reply: late };
  const rest = key(said.reduceRight((s, n) => `${s.slice(0, n.from)}|${s.slice(n.to)}`, q));
  const at = (n: BillNumber): Matter[] => {
    const all = matters.filter(m => isBillOf(n, m.id));
    const own = all.filter(m => named(rest, m));
    return own.length ? own : all;
  };
  const found = said.map(at);
  const bills = [...new Set(found.flat())];
  const watch = saysWatch(q) || asksToWatch(q) ? ['ウォッチには、まだ足していません。'] : [];
  const none = said.filter((_, i) => !found[i]!.length);
  const lack = none.length ? [`${none.map(n => `「${numberWord(n)}」`).join('と')}の法案は、このサイトの記録にはありません。番号は、国会ごとに、出した人（内閣・衆議院議員・参議院議員）ごとに付いています。`] : [];
  const [m] = bills;
  if (!m) return { reply: { text: [...lack, ...watch].join('\n'), actions: [{ label: '政策の動きを表示', run: { kind: 'updates', type: 'law', theme: 'all' } }] } };
  if (bills.length > 1 || lack.length) {
    const one = new Set(said.map(numberWord)).size === 1;
    return {
      reply: {
        text: [
          ...lack,
          one ? `番号が「${numberWord(said[0]!)}」の法案は、記録に${bills.length}件あります（番号は、国会ごとに付くためです）。` : `言われた番号の法案は、${bills.length}件です。`,
          ...bills.map(x => row(x, ctx)),
          ...watch,
          `${one ? `どれのことか、「${billNo(m.id)}」のように、どの国会のものかも入れて` : `1件のことをくわしく聞くときは、「${billNo(m.id)}」のように番号を1つだけ入れて`}、もう一度聞いてください。`
        ].join('\n')
      }
    };
  }
  // 番号と題が、別々の法案を指していれば、どちらとも決めない（ちがう法案をウォッチに足さない）
  const others = named(rest, m) ? [] : matters.filter(x => billNo(x.id) && rest.includes(stem(x.title)));
  if (others.length || (!named(rest, m) && /「[^」]+(?:法|法律|法案|法律案)」/.test(rest))) {
    return { reply: { text: ['言われた番号の法案は、言われた題のものとは、ちがいます。', ...[m, ...others].map(x => row(x, ctx)), ...watch, '番号か題の、どちらかだけを入れて、もう一度聞いてください。'].join('\n') } };
  }
  const no = billNo(m.id);
  /** どの法案のことか。番号も言っている答え（同じ題の法案）と、題を言った質問には、要らない */
  const lead = (text: string): string[] =>
    text.includes(no) || named(rest, m) ? [] : !text.includes(m.title) ? [`${no}は、「${m.title}」です。`] : said[0]!.session ? [] : [`${no}の法案のことです。`];
  return {
    q: asThis(q, said[0]!, m),
    ctx: { ...ctx, state: { ...ctx.state, view: 'watch', arg: textArg(m.id), openUp: null, openRow: null } },
    // 画面では開いていないので、「いま開いている…」とは言わない
    tell: a => ({ ...a, text: [...lead(a.text), a.text.replace(/いま開いている(?=「)/, `${no}の`).replace(/いま開いている(?:1件|の(?=は))/, no)].join('\n') })
  };
}
