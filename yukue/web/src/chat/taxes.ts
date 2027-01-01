/**
 * かんたん応答の、税と国債の質問で、額のほかに言うこと（額の答えは local.ts の ansRevenue）。
 * 額だけを答えると、聞かれたことの答えに見えてしまうものを、額の前に言う：
 *   ・国の予算の税の名前が中に入っているだけの、別の税（「地方消費税は？」）と、地方税（besideTax）
 *   ・額のほかのこと（「所得税の減税は？」「国債の金利は？」）と、データに無い税率・税率の変わる時期（「所得税は何%？」「所得税はいつ下がる？」）（taxFirst）
 * 税率を変える、成立した法律が一覧にあれば、「消費税の改正は？」は、額ではなくその法律で答える（taxLawAsk）
 */
import type { FlowSource } from '../types.ts';

/** 税の中身が変わる話（「消費税の改正は？」「消費税法の改正は？」「消費税の法律は？」「消費税はどうなる？」）の、税の名前。法案を聞かれたとき・ほかのことは null */
export const taxLawAsk = (q: string): string | null =>
  /^(?:(?:飲食料?品|食料?品|食べ物|食品)の)?([^のはが、\s]{2,4}税)(?:(?:法?の?法?改正|の法律)(?!法?案)|(?:は|って)どうな(?:る|ります))/.exec(q.trim())?.[1] ?? null;

export interface BesideTax {
  /** 質問の中の、別の税の名前（「地方消費税」「地方税」） */
  said: string;
  /** かわりに額を答える、国の予算の税（「消費税」）。「地方税」は ''（国の税の全体）。null なら、額では答えない（「防衛特別法人税」） */
  base: string | null;
}

const BESIDE_RE = /(地方|復興特別|防衛特別)(消費税|所得税|法人税)/;
/** 「地方税」。「地方税法」は法律の名前 */
const LOCAL_TAX_RE = /地方税(?![\p{Script=Han}ー])/u;

/** 国の予算の税とは別の税を聞いているか。そうでなければ null */
export function besideTax(q: string): BesideTax | null {
  const m = BESIDE_RE.exec(q);
  if (m) return { said: m[0], base: m[1] === '防衛特別' ? null : m[2]! };
  return LOCAL_TAX_RE.test(q) ? { said: '地方税', base: '' } : null;
}

/** 国の予算に名前のない税（「住民税」「たばこ税」）。税の種類の名前ではないもの（「国税」「減税」「納税」）は除く */
const OTHER_TAX_RE = /(?:たばこ|[\p{Script=Han}\p{Script=Katakana}ー])+税(?![\p{Script=Han}ー])/gu;
const NOT_A_TAX_RE = /^(?:国|地方|新|納|課|免|非課|節|脱|租|間接|直接|.*[増減])税$/;

/** 「車の税金」「マンションにかかる税」：税のかかるもの（thing）と、聞かれた言い方（said） */
export interface TaxedThing {
  thing: string;
  said: string;
}
const THING = '(働く人|(?:空き|持ち)家|(?:買い?|食べ|飲み|乗り)物|子ども|こども|くるま|住まい|すまい|(?!(?<=お)金[のに])[\\p{Script=Han}\\p{Script=Katakana}ー々A-Za-z0-9]+)';
const TAXED_RE = new RegExp(`${THING}(?:の|に(?:かか|掛か|かけ)(?:る|っている|られる|られている))税金?(?![率制収務理額目源])`, 'u');
/** 「車にはどんな税金がかかる？」「家に税金はかかる？」 */
const TAXES_ON_RE = new RegExp(`${THING}に(?:は|も)?、?(?:どんな|どういう|どういった|何の|なんの|いくら(?:の|くらいの|ぐらいの)?|どれ(?:くらい|ぐらい)の)?税金?(?:が|は|って|も)?(?:いくら|どれ(?:くらい|ぐらい))?(?:かか|掛か)`, 'u');
/** 国の税の全体のことで、1つのものの税ではないことば（時のことば・「国」「人」などは、changeSaid.ts の askingOnly） */
const WHOLE_RE = /^(?:政府|国民|全[体部員]|総額|合計|皆|自分|[僕俺]|他|別|普通|一般|毎[年月日]|種類|以外|直接|間接|地方|市|県|市区?町村|都道府県|自治体)$/;
/** 税のかかるものを言って、その税のことを聞いているか。国の税の全体（「国の税金」「今年の税金」）なら null */
export function taxedThing(q: string): TaxedThing | null {
  const m = TAXED_RE.exec(q);
  const [, thing] = m ?? TAXES_ON_RE.exec(q) ?? [];
  return thing && !WHOLE_RE.test(thing) ? { thing, said: m?.[0] ?? `${thing}の税金` } : null;
}

/** 税率を聞くことば */
const RATE_RE = /税率|何[%％パ]/;

/** 別の税の、額の答えの前の1文 */
export function besideLine({ said, base }: BesideTax, q: string): string {
  if (!base) return `${said}の額は、載せていません。国の予算に入る税の額を答えます。`;
  // 消費税の税率（10%）は、買い物のときに払う、国と地方を合わせたもの
  if (said === '地方消費税' && RATE_RE.test(q)) return `${said}だけの税率は、載せていません。買い物のときに払う消費税の、全体の税率を答えます。`;
  return `${said}だけの額は、載せていません。国の予算に入る${base}の額を答えます。`;
}

/** 額の答えで分かること（額・割合・増減・残高）を聞くことば。話題のことばに数えない */
const MONEY_RE = /^(?:税収|税率|割合|比率|構成比?|内訳|合計|総計|累計|平均|増減|増加|減少|増収|減収|推移|変化|比較|順位|全体|残高|累積|新規|発行|新規発行|依存度|借金|赤字)額?$/;
/** 額の答えでは分からないことを聞くことばのうち、話題のことば（local.ts の topicWords）に入らないもの */
const DEED_RE = /[減増]税|廃止|改正|延長|見直し|引き?[上下]げ|値上げ/;
/** 税率がこれから変わるかを聞くことば（「上がった」は、額の増減かもしれないので入れない） */
const CHANGE_RE = /[上下]が[るりっ](?!た)|[上下]げ|変わ[るり]|変え/;
/** 前とくらべて聞いていることば */
const PAST_RE = /去年|昨年|前年|年度|より/;

/**
 * 税・国債の額の前に言うこと。name は質問の中の名前（「所得税」「国債」「復興特別所得税」）、rest は q から予算の名前を除いた残り、topic はその残りの話題のことば、
 * law は、その税の率を変える、成立した法律が一覧にあるか。
 *   ・line ：額の前の1文（額を載せていない、ほかの税・載せていない税率・変える法律が無いこと）。turns は、税率がこれから変わるかを聞かれているとき
 *   ・words：額のほかの話題があるとき、さがすことば（「所得税 減税」。つながっていれば「所得税減税」「建設国債」）
 * どちらも無ければ null（額だけを答える）
 */
export function taxFirst(q: string, rest: string, name: string, src: Pick<FlowSource, 'name' | 'desc' | 'tax'>, topic: string, law: boolean): { words: string } | { line: string; turns?: true } | null {
  const other = src.tax ? rest.match(OTHER_TAX_RE)?.find(t => !NOT_A_TAX_RE.test(t)) : undefined;
  if (other) return { line: `${other}だけの額は、載せていません。国の予算に入る${src.name}の額を答えます。` };
  const said = [...new Set(topic.split(' '))];
  const deed = DEED_RE.exec(rest)?.[0] ?? '';
  // 額の答えの説明にあることば（「飲食料品」）は、額の答えで分かる
  const more = [...said, said.some(w => w.includes(deed)) ? '' : deed].filter(w => w && !MONEY_RE.test(w) && !src.desc.includes(w));
  if (more.length) {
    const words = more.map(w => (q.includes(w + name) ? w + name : q.includes(name + w) ? name + w : w));
    return { words: (words.some(w => w.includes(name)) ? words : [name, ...words]).join(' ') };
  }
  // 税率が説明にある税（消費税）と、変える法律のある税は、額の答えと法律の答えで分かる
  if (!src.tax || law || src.desc.includes('税率')) return null;
  if (RATE_RE.test(rest)) return { line: `${name}の税率は、載せていません。国の予算に入る${src.name}の額を答えます。` };
  if (CHANGE_RE.test(rest) && !PAST_RE.test(rest)) return { line: `${name}の税率を変える法律は、このサイトのデータには見つかりませんでした。国の予算に入る${src.name}の額を答えます。`, turns: true };
  return null;
}
