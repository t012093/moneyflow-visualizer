/**
 * かんたん応答の、ことばの意味（「政令って何？」「公布とは？」「概算要求ってどういう意味？」）。画面に出る、予算・国会・補助金のことばだけ。
 * 説明は、どれも法律の条文か公式のページにあることを、短く言い直したもの（どこにあるかは docs/datasets.md の「ことばの意味」）。
 * 国債・社会保障・予備費など、「お金の流れ」に説明のあるものは、ここに足さない（flowAsk.ts の whatAsk が、その説明と額で答える）
 */
import type { SourceLink } from '../types.ts';
import { only, plain } from './only.ts';

/** もとにした法律（e-Gov 法令検索のページ） */
const LAWS = {
  constitution: ['日本国憲法', '321CONSTITUTION'],
  finance: ['財政法', '322AC0000000034'],
  accounts: ['予算決算及び会計令', '322IO0000000165'],
  diet: ['国会法', '322AC1000000079'],
  cabinet: ['内閣法', '322AC0000000005'],
  ministries: ['国家行政組織法', '323AC0000000120'],
  force: ['法の適用に関する通則法', '418AC0000000078'],
  gazette: ['官報の発行に関する法律', '505AC0000000085'],
  procedure: ['行政手続法', '405AC0000000088'],
  grants: ['補助金等に係る予算の執行の適正化に関する法律', '330AC0000000179']
} as const;

/** デジタル庁の、Jグランツの説明のページ */
const JGRANTS: SourceLink = { name: 'デジタル庁「Jグランツ」', url: 'https://services.digital.go.jp/jgrants' };
/** 国会での発言を読める所（ヘルプのページで、2026年12月30日に確かめた）。法案を開いて、議論や会議録を聞かれたときの答え（local.ts）にも */
export const DIET_RECORD: SourceLink = { name: '国立国会図書館「国会会議録検索システム」', url: 'https://kokkai.ndl.go.jp/' };
export const DIET_RECORD_SAY = '国会での発言は、国立国会図書館の「国会会議録検索システム」で読めます。会議が開かれてから、文字で載るまでに、1〜2か月ほどかかることがあります。';

export interface Term {
  /** 質問に書かれることば（正規表現の部分。長いものから） */
  word: string;
  /** 説明 */
  say: string;
  /** もとにした法律と、公式のページ */
  laws?: readonly (keyof typeof LAWS)[];
  pages?: readonly SourceLink[];
  /** 説明のあとに続ける、このサイトの記録：国の予算の額（total）、補正予算（extra）、概算要求（request）、募集中の意見募集（comments） */
  more?: 'total' | 'extra' | 'request' | 'comments';
  /** 手に入れ方や調べ方を聞かれたとき（「GビズIDの取り方は？」「法人番号はどこで調べる？」）に、説明のあとに続ける文 */
  how?: string;
  /** how だけのもとにした公式のページ */
  howPages?: readonly SourceLink[];
}

/** 国会の3つの種類。会期や日程を聞かれたときの答え（local.ts）にも */
export const SESSIONS = '国会には、毎年ふつうは1月に始まる通常国会（会期は150日）と、要るときに開く臨時国会、衆議院の解散と総選挙のあとに開く特別国会があります。';
/** 法案が法律になるまでのきまり（憲法59条1項）。審議中の法案を開いて「衆議院にも行くの？」と聞かれたときの答え（local.ts）にも */
export const BOTH_HOUSES = '法律は、ふつう、衆議院と参議院の両方で可決されると成立します。';
const VOTED = `可決は、出された案に賛成と、会議で決めることです。${BOTH_HOUSES}`;
const LEFT = '国会の会期の終わりまでに議決されなかった法案は、ふつう、そこでなくなります（廃案）。閉会中も審査すると議院が決めたものだけが、次の国会に続きます（継続審議）。';
const ACCOUNTS = '国の会計は、一般会計と特別会計に分かれています。特定の事業や資金のお金を、分けて計算するのが特別会計で、そのほかが一般会計です。';

export const TERMS: readonly Term[] = [
  { word: '補正予算', say: '補正予算は、予算ができたあとに起きたことのために、急いで要るお金を足したり、内容を変えたりする予算です。はじめの予算と同じように、国会で議決されて決まります。', laws: ['finance'], more: 'extra' },
  { word: '当初予算|本予算', say: '当初予算は、4月に始まる年度のはじめから使う、1年分の予算です。年度の途中で足したり変えたりするのは、補正予算です。', laws: ['finance'], more: 'total' },
  { word: '一般会計', say: `${ACCOUNTS}このサイトの「お金の流れ」は、一般会計の予算です。`, laws: ['finance'], more: 'total' },
  { word: '特別会計', say: `${ACCOUNTS}このサイトでは、「事業と支出先」の金額に、特別会計の分も入っています。`, laws: ['finance'] },
  { word: '国家予算|予算案?', say: '国の予算は、国に入るお金と、その使いみちを、1年分（4月から翌年の3月まで）まとめた計画です。内閣が案を作り、国会で議決されて決まります。', laws: ['constitution', 'finance'], more: 'total' },
  { word: '概算要求', say: '概算要求は、各府省が、次の年度に要るお金の見積もりを、8月末までに財務省へ出すことです。政府は、これをもとに予算案を作ります。', laws: ['finance', 'accounts'], more: 'request' },
  { word: '(?:会計)?年度', say: '国の会計年度は、4月1日に始まり、翌年の3月31日に終わります。', laws: ['finance'] },
  { word: '閣議(?:決定)?', say: '閣議は、首相と大臣でつくる内閣の会議です。政府として決めることを、そこで決めるのが閣議決定です。', laws: ['cabinet'] },
  { word: '(?<!この|その)法律', say: '法律は、国会が作る、国の決まりです。法律の案は、ふつう、衆議院と参議院の両方で可決されると、法律になります。', laws: ['constitution'] },
  { word: '(?<!この|その)法(?:律)?案', say: '法案は、法律の案です。内閣か国会議員が、国会に出します。ふつう、衆議院と参議院の両方で可決されると、法律になります。', laws: ['constitution', 'cabinet', 'diet'] },
  { word: '政令', say: '政令は、憲法や法律に書いてあることを行うために、内閣が決める決まりです。', laws: ['constitution'] },
  { word: '省令', say: '省令は、法律や政令に書いてあることを行うために、各省の大臣が決める決まりです。', laws: ['ministries'] },
  { word: '公布', say: '公布は、成立した法律や、政令などを、国の「官報」に載せて、広く知らせることです。', laws: ['constitution', 'gazette'] },
  { word: '施行', say: '施行は、法律や政令の決まりが、実際に使われ始めることです。始まる日を法律で決めていなければ、公布から20日たった日に施行されます。', laws: ['force'] },
  { word: '可決|(?:法律の)?成立', say: VOTED, laws: ['constitution'] },
  { word: '継続審[議査]|閉会中審査|廃案|(?:審議)?未了', say: LEFT, laws: ['diet'] },
  { word: '意見募集|意見公募(?:手続き?)?|パブリック・?コメント|パブコメ', say: '意見募集（パブリックコメント）は、国の機関が、政令や省令などを決める前に案を公表して、だれからでも意見を受け付けることです。', laws: ['procedure'], more: 'comments' },
  { word: '通常国会|臨時国会|特別国会|常会|臨時会|特別会', say: SESSIONS, laws: ['constitution', 'diet'] },
  { word: '採択', say: '採択は、補助金に応募したものが審査を通り、補助金を出す相手に選ばれることです。そのあとに、交付申請などの手続きが続きます。', pages: [JGRANTS] },
  { word: '交付決定', say: '交付決定は、補助金の申請を受けた国の機関などが、内容を審査して、補助金を出すと正式に決めることです。', laws: ['grants'] },
  { word: 'Jグランツ|jGrants', say: 'Jグランツは、国や自治体の補助金に、オンラインで申請するためのウェブサービスです。申請には、GビズIDが要ります。このサイトの「制度をさがす」の補助金の一覧は、Jグランツから集めています。', pages: [JGRANTS] },
  {
    word: 'Gビズ(?:ID)?(?:プライム|エントリー|メンバー)?|gBizID',
    say: 'GビズIDは、会社や個人事業主が、1つのアカウントで、いくつもの行政のサービスにログインできるしくみです。補助金の電子申請にも使います。',
    // 2026年12月30日に、GビズIDのページと、デジタル化・AI導入補助金の事務局のページで確かめた
    how: 'GビズIDのページから、オンラインか書類で申し込んで作ります。どちらを選べるかは、法人か個人事業主か、マイナンバーカードがあるかなどで変わります。補助金の申請で求められることの多い「GビズIDプライム」は、審査のあとに発行されるので、時間がかかることがあります。デジタル化・AI導入補助金の事務局は、発行までの期間を、おおむね2週間としています。',
    pages: [{ name: 'GビズID', url: 'https://gbiz-id.go.jp/top/' }],
    howPages: [{ name: 'デジタル化・AI導入補助金 事務局「新規申請・手続きフロー」', url: 'https://it-shien.smrj.go.jp/applicant/flow/' }]
  },
  {
    word: '法人番号',
    say: '法人番号は、会社などの法人が持つ、13桁の番号です。だれでも見て使えます。',
    how: '国税庁の「法人番号公表サイト」で、法人の名前や所在地から調べられます。',
    pages: [{ name: '国税庁「法人番号とは」', url: 'https://www.houjin-bangou.nta.go.jp/setsumei/' }]
  },
  {
    word: '(?:国会の?|委員会の?|本会議の?)?(?:会議録|議事録)(?:検索システム)?',
    say: '国会の会議録は、本会議や委員会での発言などの記録です。',
    how: DIET_RECORD_SAY,
    pages: [DIET_RECORD]
  },
  {
    word: '行政事業レビュー(?:シート)?|レビューシート',
    say: '行政事業レビューは、各府省が、国の事業ごとに、お金の使いみちや支出先を調べて点検し、結果を公表して、次の予算などに生かす取り組みです。事業ごとの予算と支出先は、「レビューシート」にまとまっています。このサイトの「事業と支出先」は、そのデータから作っています。',
    pages: [
      { name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp' },
      { name: '行政改革推進会議「行政事業レビュー実施要領」（PDF）', url: 'https://www.cao.go.jp/yosan/pdf/27jishiyoryo.pdf' }
    ]
  }
];

const ASKS = '(?:何|なに|なん|どういう(?:もの|こと|意味)|どんな(?:もの|こと|意味))';
const TAIL = '(?:のこと|こと|なの|なん|です|だ|の|ん|か|かな|を|が|教えて|おしえて|知りたい|しりたい|わからない|分からない|わかりません|分かりません|ください|下さい|ほしい|欲しい)*';
const TERM_RE = TERMS.map(t => new RegExp(`^(?:そもそも|ところで|この|その)?(?:国の|日本の|政府の)?(?:${t.word})(?:(?:って|というのは|っていうのは|とは|は|の|て)?(?:一体|いったい|そもそも)?${ASKS}|って?の?意味(?:は|って)?${ASKS}?|の意味(?:は|って|が)?${ASKS}?|とは)${TAIL}$`, 'i'));

/** ことばの意味を聞いているか（「政令って何？」「公布の意味は？」「予算とは」）。質問の全体が、この形のときだけ */
export function termAsk(q: string): Term | null {
  const s = plain(q);
  if (s.length > 40) return null;
  const i = TERM_RE.findIndex(re => re.test(s));
  return TERMS[i] ?? null;
}

/** 手に入れ方・調べ方・かかる日数を聞くことば（だけでできているときに読む） */
const HOW_WORDS = [
  '(?:取|と|作|つく|調べ|しらべ|探し|さがし|読み|よみ|見)(?:り方|りかた|方|かた)|(?:取|と|作|つく)(?:るには|ればいい|りたい|れる|れます|れない|る|った|って)|(?:調べ|しらべ|見)(?:られる|られます|れる|たい|るには|る)|(?:探|さが)(?:せる|せます|したい|す)|(?:読|よ)(?:める|めます|みたい|む)',
  '取得|作成|発行|申請|登録|手続き?|届く|とどく|もらえる|もらう|確認|検索',
  '方法|仕方|しかた|やり方|手順|場所|時間|日数|期間|お金|料金|費用|無料|タダ|いくら',
  'どう(?:やって|すれば|したら|する)?|どこ|いつ|すぐ(?:に)?|何(?:日間?|週間?|か月|ヶ月|時間)|(?:どの|どれ)?(?:くらい|ぐらい)|かか(?:る|ります|り)|必要|いい|(?:分か|わか)(?:る|らない)|できる|できます|のに|には|ん'
] as const;
const HOW_CORE = /取|と[るっれり]|作|つく[るりれ]|発行|申請|登録|手続|調べ|しらべ|探|さが|読|よ[むめみ]|見|検索|確認|届|とど|もら|かか|どこ|何[日週か]|すぐ/;
const NAMED_START = TERMS.map(t => new RegExp(`^(?:そもそも|この|その)?(?:国の|日本の)?(?:${t.word})`, 'i'));

/** 手に入れ方や調べ方を聞いているか（「GビズIDの取り方は？」「gBizIDって取るのに何日くらいかかります？」「法人番号はどこで調べる？」「国会の議事録はどこで読める？」）。その説明（how）のあることばだけ */
export function termHowAsk(q: string): Term | null {
  const s = plain(q);
  if (s.length > 40) return null;
  const i = TERMS.findIndex((t, n) => !!t.how && NAMED_START[n]!.test(s));
  const rest = i < 0 ? '' : s.replace(NAMED_START[i]!, '');
  return HOW_CORE.test(rest) && only(rest, ...HOW_WORDS) ? TERMS[i]! : null;
}

/** まだ手に入れていない・間に合うかと言っているか（「GビズIDまだ取ってないです。1/15締切のやつ、もう間に合わないですよね」）。手に入れ方の説明があることばだけ */
export const termLate = (q: string): Term | null =>
  /(?:取って|とって|作って|つくって|持って|申請して|登録して)(?:い)?(?:な|ま[せへ])|間に(?:合|会[わうい]|あ[わう])/.test(q) ? (TERMS.find((t, i) => !!t.how && NAMED_START[i]!.test(plain(q))) ?? null) : null;

/** そのことばだけを言っているか（「GビズIDは？」「国会の議事録は？」「法人番号について」）。手に入れ方や調べ方の説明があることばだけ */
export const termBare = (q: string): Term | null => TERMS.find((t, i) => !!t.how && NAMED_START[i]!.test(plain(q)) && /^(?:は|って|とか|について|のこと|を|の?(?:説明|こと))*(?:教えて|知りたい|見せて|見たい|ください|です)*$/.test(plain(q).replace(NAMED_START[i]!, ''))) ?? null;

/** 2つのことばのちがいを聞いているか（「法律と政令の違いは？」「閣議決定と法律って何が違うんですか」）。どちらも説明のあることばのときだけ */
const DIFFER_RE = new RegExp(`^(?:そもそも|ところで)?(.{2,14}?)と(.{2,14}?)(?:の|って|は|とは|では)*(?:違い|ちがい|差|区別|(?:何|なに|どこ|どう)(?:が|か)?(?:違|ちが)[いう])(?:は|って)?(?:何|なに|なん|どこ)?${TAIL}$`);
const NAMED_RE = TERMS.map(t => new RegExp(`^(?:国の|日本の)?(?:${t.word})$`, 'i'));
export function differAsk(q: string): [Term, Term] | null {
  // 「閣議決定ってよく聞くけど法律とどっちが強いの？」
  if (/(?:どっち|どちら)(?:の(?:ほう|方))?が(?:強|つよ|上|えら|偉|優先)/.test(q)) {
    const both = TERMS.filter(t => new RegExp(`(?:${t.word})`, 'i').test(plain(q)));
    return both.length === 2 ? [both[0]!, both[1]!] : null;
  }
  const m = DIFFER_RE.exec(plain(q));
  const [a, b] = [m?.[1], m?.[2]].map(w => (w ? TERMS[NAMED_RE.findIndex(re => re.test(w))] : undefined));
  return a && b && a !== b ? [a, b] : null;
}

/** 説明のもとにした法律と、公式のページ */
export const termSources = (t: Term): SourceLink[] => [...(t.laws ?? []).map(id => ({ name: `「${LAWS[id][0]}」（e-Gov法令検索）`, url: `https://laws.e-gov.go.jp/law/${LAWS[id][1]}` })), ...(t.pages ?? [])];
