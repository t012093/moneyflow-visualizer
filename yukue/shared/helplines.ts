/**
 * 命・暴力・虐待・いじめ・ストーカー・脅し・詐欺のことで困っている人に、先に伝える相談先（番号は、どれも全国共通）。
 * 「AIに聞く」の2つの答え手が、同じものを使う：かんたん応答（web/src/chat/urgent.ts）と、サーバーのAIへの指示文（server/src/chat.ts）。
 *
 * 番号・受付の時間・料金は、pages の公式ページに書いてあることだけ。どれも 2026年12月25日に、そのページで確かめた（警察相談専用電話・脅しのこと・#8891 のひかり電話の番号・188 の年末年始の休みは 12月30日）。
 * 高齢者や障害のある人への虐待は、番号ではなく、知らせる先を決めている2つの法律で確かめた（12月30日。高齢者虐待防止法の7条・21条、障害者虐待防止法の7条・16条・22条）。
 * 直すときは、公式ページで確かめてから、この日付も直す
 */
export interface Helpline {
  name: string;
  /** 番号（公式ページの書き方のまま） */
  tel: string;
  /** 受付の時間・料金・かけられる人。名前と番号のあとの、かっこの中に出す */
  note?: string;
}

export interface HelpTopic {
  /** 何のことか */
  about: string;
  /** はじめの1文 */
  lead: string;
  lines: readonly Helpline[];
  /** 番号のあとの文（いま命があぶないとき、電話のほかの方法） */
  more: readonly string[];
  /** 確かめた公式ページ */
  pages: readonly { name: string; url: string }[];
}

/** どんなことで困っているか（about がその名前） */
export type HelpKind = 'life' | 'partner' | 'sexual' | 'child' | 'care' | 'school' | 'stalk' | 'threat' | 'fraud';

const KIDS_LINE = { name: '24時間子供SOSダイヤル', tel: '0120-0-78310' };
/** 急がないことの、警察の相談窓口。110番は、いますぐ来てほしいとき */
const POLICE_LINE = { name: '警察相談専用電話', tel: '#9110', note: 'かけた所の都道府県警察の窓口につながります。土日・祝日と夜は、当直や音声案内のことがあります' };
const POLICE_PAGE = { name: '警察庁 警察相談専用電話 #9110', url: 'https://www.npa.go.jp/bureau/soumu/soudan/soudanmadoguti.pdf' };

export const HELPLINES: Readonly<Record<HelpKind, HelpTopic>> = {
  life: {
    about: '死にたい・消えたいというつらい気持ち',
    lead: 'とてもつらい気持ちのときに、話を聞いてもらえる電話があります。どれも24時間、無料です。',
    lines: [
      { name: '#いのちSOS', tel: '0120-061-338', note: '「死にたい」「消えたい」という気持ちを話せます' },
      { name: 'よりそいホットライン', tel: '0120-279-338', note: '福島県からは 0120-279-226' },
      { ...KIDS_LINE, note: '子どもと保護者の電話' }
    ],
    more: ['いま命があぶないときは、119番（救急）か110番（警察）に電話してください。', '電話がむずかしいときは、LINEやチャットで相談できる所もあります。下の「まもろうよ こころ」のページでえらべます。'],
    pages: [
      { name: '厚生労働省 まもろうよ こころ（電話相談）', url: 'https://www.mhlw.go.jp/mamorouyokokoro/soudan/tel/' },
      { name: '厚生労働省 まもろうよ こころ（SNS相談）', url: 'https://www.mhlw.go.jp/mamorouyokokoro/soudan/sns/' }
    ]
  },
  partner: {
    about: '配偶者やパートナーからの暴力（DV）',
    lead: '配偶者やパートナーからの暴力（DV）を、相談できる所があります。',
    lines: [
      { name: 'DV相談＋（プラス）', tel: '0120-279-889', note: '24時間。男性も相談できます。チャットは12時から22時まで' },
      { name: 'DV相談ナビ', tel: '#8008', note: '近くの配偶者暴力相談支援センターにつながります。通話料がかかります。受付の時間は、つながる所ごとにちがいます' }
    ],
    more: ['いますぐ警察官に来てほしいときは、110番に電話してください。'],
    pages: [
      { name: '内閣府 DV相談について', url: 'https://www.gender.go.jp/policy/no_violence/dv_navi/index.html' },
      { name: 'DV相談＋（プラス）', url: 'https://soudanplus.jp/' }
    ]
  },
  sexual: {
    about: '性犯罪・性暴力',
    lead: '性犯罪や性暴力のことを、相談できる所があります。',
    lines: [{ name: '性犯罪・性暴力被害者のためのワンストップ支援センター', tel: '#8891', note: '近くの支援センターに、無料でつながります。NTTのひかり電話からは 0120-8891-77。宮城県のひかり電話は 0120-556-460、埼玉県は 0120-31-8341、高知県は 0120-835-350' }],
    more: ['いますぐ助けがいるときは、110番に電話してください。'],
    pages: [{ name: '内閣府 ワンストップ支援センター', url: 'https://www.gender.go.jp/policy/no_violence/seibouryoku/consult.html' }]
  },
  child: {
    about: '子どもの虐待',
    lead: '子どもの虐待のことを、相談できる所があります。どれも無料です。',
    lines: [
      { name: '児童相談所虐待対応ダイヤル', tel: '189', note: '近くの児童相談所につながります。名前を言わなくても相談できます' },
      { ...KIDS_LINE, note: '24時間。子ども本人も電話できます' },
      { name: '児童相談所相談専用ダイヤル', tel: '0120-189-783', note: '虐待のほかの、子どものことの相談' }
    ],
    more: ['いま子どもの命があぶないときは、110番か119番に電話してください。'],
    pages: [{ name: 'こども家庭庁 児童相談所虐待対応ダイヤル「189」', url: 'https://www.cfa.go.jp/policies/jidougyakutai/gyakutai-taiou-dial' }]
  },
  care: {
    about: '高齢者や障害のある人への虐待',
    lead: '高齢者や障害のある人への虐待は、市区町村の窓口に知らせることができます。家族からの虐待も、施設の職員からの虐待も、同じです。本人が届け出ることもできます。',
    lines: [POLICE_LINE],
    more: ['窓口は、市区町村のページや、代表の電話で確かめてください。', 'いま命があぶないときは、110番か119番に電話してください。'],
    pages: [
      { name: '「高齢者虐待の防止、高齢者の養護者に対する支援等に関する法律」（e-Gov法令検索）', url: 'https://laws.e-gov.go.jp/law/417AC1000000124' },
      { name: '「障害者虐待の防止、障害者の養護者に対する支援等に関する法律」（e-Gov法令検索）', url: 'https://laws.e-gov.go.jp/law/423AC1000000079' }
    ]
  },
  school: {
    about: 'いじめ・学校に行けないこと',
    lead: 'いじめや、学校に行けないことを、相談できる所があります。どちらも無料です。',
    lines: [
      { ...KIDS_LINE, note: '24時間。子ども本人も、保護者も電話できます' },
      { name: 'チャイルドライン', tel: '0120-99-7777', note: '18歳までの子どもの電話。毎日16時から21時まで。12月29日から1月3日は休み' }
    ],
    more: ['死にたい、消えたいと思うほどつらいときは、#いのちSOS（0120-061-338。24時間、無料）にも電話できます。'],
    pages: [
      { name: '文部科学省 24時間子供SOSダイヤル', url: 'https://www.mext.go.jp/a_menu/shotou/seitoshidou/1306988.htm' },
      { name: '厚生労働省 まもろうよ こころ（電話相談）', url: 'https://www.mhlw.go.jp/mamorouyokokoro/soudan/tel/' }
    ]
  },
  stalk: {
    about: 'ストーカー・つきまとい',
    lead: 'ストーカーのことは、近くの警察署や、都道府県の警察本部の相談窓口で相談できます。',
    lines: [POLICE_LINE],
    more: ['いますぐ警察官に来てほしいときは、110番に電話してください。'],
    pages: [{ name: '警察庁 ストーカーの相談窓口・支援制度', url: 'https://www.npa.go.jp/cafe-mizen/consultation.html' }, POLICE_PAGE]
  },
  threat: {
    about: '闇バイトや、脅されていること',
    lead: '脅されているときや、闇バイトに応募してしまったときは、警察に相談できます。闇バイトのことを相談した人と、その家族を保護すると、警察庁のページに書いてあります。',
    lines: [POLICE_LINE],
    more: ['いますぐ警察官に来てほしいときは、110番に電話してください。'],
    pages: [{ name: '警察庁 いわゆる「闇バイト」の危険性について', url: 'https://www.npa.go.jp/bureau/safetylife/yamibaito/hanzaishaboshu.html' }, POLICE_PAGE]
  },
  fraud: {
    about: '詐欺や、買い物・契約のトラブル',
    lead: '詐欺かもしれないことや、買い物・契約のトラブルを、相談できる電話があります。',
    lines: [{ name: '消費者ホットライン', tel: '188', note: '近くの消費生活センターなどの相談窓口につながります。相談は無料で、通話料がかかります。12月29日から1月3日は、原則として休みです' }, POLICE_LINE],
    more: [],
    pages: [
      { name: '消費者庁 消費者ホットライン', url: 'https://www.caa.go.jp/policies/policy/local_cooperation/local_consumer_administration/hotline/' },
      { name: '国民生活センター 全国の消費生活センター等', url: 'https://www.kokusen.go.jp/map/' },
      { name: '警察庁 特殊詐欺対策ページ SOS47', url: 'https://www.npa.go.jp/bureau/safetylife/sos47/' }
    ]
  }
};

/** 1行：「#いのちSOS：0120-061-338（…）」 */
export const helplineText = (h: Helpline): string => `${h.name}：${h.tel}${h.note ? `（${h.note}）` : ''}`;
