/**
 * かんたん応答（chat/local.ts）の、府省の名前を言った質問の見分け（「厚労省の最近の動きは？」「国土交通省の予算は？」「デジタル庁は何をしている？」）。
 * ここは「どの府省の、何を聞いているか」だけを決める。答えは local.ts が、政策の動きと、行政事業レビューの一覧から作る。
 *
 * せまく読む：府省の名前のほかに、話題のことば（「年金」「半導体」）や法律のことがあれば、ここでは答えない（いつもの規則で答えるか、さがす）
 */
import { SHORT_NAMES } from '../../../shared/offices.ts';

/** データに出てくる府省・委員会の名前（行政事業レビューの府省と、政策の動きの発表元）。データとそろっているかは office.test.ts が見る */
export const OFFICE_NAMES: readonly string[] = [
  '内閣官房', '内閣府', '首相官邸', '宮内庁', '公正取引委員会', '警察庁', '個人情報保護委員会', 'カジノ管理委員会', '金融庁', '消費者庁', 'こども家庭庁', 'デジタル庁', '復興庁', '防災庁',
  '総務省', '公害等調整委員会', '消防庁', '法務省', '公安調査庁', '外務省', '財務省', '国税庁', '文部科学省', 'スポーツ庁', '文化庁', '厚生労働省', '中央労働委員会',
  '農林水産省', '林野庁', '水産庁', '経済産業省', '特許庁', '資源エネルギー庁', '中小企業庁', '国土交通省', '気象庁', '海上保安庁', '観光庁', '運輸安全委員会', '環境省', '原子力規制委員会', '原子力規制庁',
  '防衛省', '会計検査院'
];

/** 質問に書く名前（略した名前も）と、データの名前。長いものから */
const SAID: readonly (readonly [string, string])[] = [...OFFICE_NAMES.map(n => [n, n] as const), ...Object.entries(SHORT_NAMES)].sort((a, b) => b[0].length - a[0].length);

/** 何を聞いているか。programs：制度・補助金／projects：予算・事業・支出先／news：動き・発表／about：何をしている所か */
export type OfficeWant = 'programs' | 'projects' | 'news' | 'about';
export interface OfficeAsk {
  name: string;
  /** 打ったままの名前（「厚労省」） */
  said: string;
  want: OfficeWant;
  /** 府省・委員会ではない機関（「JICA」「日銀」）。事業や動きを機関ごとに数えていないので、その名前でさがす */
  body?: true;
}

const PROGRAMS_RE = /補助金|助成金?|給付金?|手当|制度|支援|もらえ/;
const PROJECTS_RE = /予算|事業|支出|お金|いくら|使っ|使い|規模/;
const NEWS_RE = /動き|うごき|ニュース|発表|お?知らせ|おしらせ|最近|最新|新し|決ま|決め|決定|トピック/;
/** 聞き方のことば。府省の名前とこれのほかに何か残れば、話題のある質問 */
const FILL_RE =
  /補助金|助成金?|給付金?|手当|制度|支援(?:策)?|もらえる|予算|事業|支出先?|お金|使っ(?:て)?|使いみち|使い道|使い方|規模|動き|うごき|ニュース|発表|お?知らせ|おしらせ|最近|最新|新し[いく]|決まった?|決めた?|決定|トピック|仕事|役割|役所|ところ|一番|いちばん|大き[いな]|多い|おおい|主な|おもな|一覧|内容|くわしく|詳しく|どんな|どう|なに|何|なん|いくら|今年度?|今週|今月|きょう|今日|いま|今|教えて|おしえて|見せて|みせて|見たい|みたい|知りたい|さがして|ください|下さい|お願い|ありますか|あります|ある|ですか|です|ますか|ます|した|して(?:い)?る?|してい|する|いる|って|という|について|こと|もの|たい|[のはがをにでともやからかねよ]|[\s?!。、・「」]/g;

const WORD = /[\p{Script=Han}\p{Script=Katakana}ーA-Za-z0-9]/u;

/** 質問が、1つの府省の、動き・予算や事業・制度・どんな所かを聞いているか。ほかのことばがあれば null */
export function officeAsk(q: string): OfficeAsk | null {
  const s = q.normalize('NFKC');
  let found: { said: string; name: string; at: number } | null = null;
  for (const [said, name] of SAID) {
    const at = s.indexOf(said);
    // 長い語の一部（「内閣府令」「総務省統計局」）は、その府省のことではない
    if (at < 0 || (at > 0 && WORD.test(s[at - 1]!)) || WORD.test(s[at + said.length] ?? '')) continue;
    found = { said, name, at };
    break;
  }
  if (!found) return null;
  const rest = s.slice(0, found.at) + ' ' + s.slice(found.at + found.said.length);
  if (/法律|法案|条例|規則|[省府]令|大臣|長官/.test(rest) || rest.replace(FILL_RE, '')) return null;
  const want: OfficeWant = PROGRAMS_RE.test(rest) ? 'programs' : PROJECTS_RE.test(rest) ? 'projects' : NEWS_RE.test(rest) ? 'news' : 'about';
  return { name: found.name, said: found.said, want, ...(OFFICE_NAMES.includes(found.name) ? {} : { body: true }) };
}

/** 発表元の欄（「財務・総務省」「内閣府本府」「法務省・警察庁・外務・財務…国土交通省」）に、その府省があるか */
export const isOf = (ministry: string, name: string): boolean =>
  ministry.split('・').some(x => x === name || x === `${name}本府` || (name.endsWith('省') && x === name.slice(0, -1)));

/** 制度の担当の欄でさがす名前。中小企業の補助金は、経済産業省の外局の中小企業庁の名前で書いてある */
export const underOf = (name: string): readonly string[] => (name === '経済産業省' ? [name, '中小企業庁'] : [name]);
