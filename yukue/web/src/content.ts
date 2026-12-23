/** 画面にそのまま出す決まった文言と選択肢。データ（yukue/data）に入っていないものをここに置く。 */
import type { Audience, SourceLink, SourceStatus, ThemeId, UpdateType } from './types.ts';
import type { IconName } from './components/Icons.tsx';
import { SITE_NAME } from '../../shared/site.ts';

export type ViewId =
  | 'home'
  | 'flow'
  | 'updates'
  | 'find'
  | 'watch'
  | 'me'
  | 'apply'
  | 'connect'
  | 'about'
  | 'projects'
  | 'project'
  | 'payee'
  | 'search';

export const VIEWS: readonly ViewId[] = [
  'home',
  'flow',
  'updates',
  'find',
  'watch',
  'me',
  'apply',
  'connect',
  'about',
  'projects',
  'project',
  'payee',
  'search'
];

export const VIEW_NAMES: Record<ViewId, string> = {
  home: 'ホーム',
  flow: 'お金の流れ',
  updates: '政策の動き',
  find: '制度をさがす',
  watch: 'ウォッチ',
  me: 'マイページ',
  apply: '申請の準備',
  connect: 'AIとつなぐ',
  about: 'このサイトについて',
  projects: '事業と支出先',
  project: '事業',
  payee: '支出先',
  search: 'さがす'
};

/** サイトの名前と札（決める場所は yukue/shared/site.ts だけ。文の中で名のるときも、ここから取る） */
export { SITE_NAME, SITE_TAG, SITE_TITLE } from '../../shared/site.ts';

/** ナビの行き先。label は上のナビとヘッダーの名前、tab は下のタブ（スマホ）の短い名前、icon はアイコン */
export interface NavItem {
  view: ViewId;
  label: string;
  icon: IconName;
  tab?: string;
}

/** 上の文字のナビ（920px 以上）。この順に並べる。tab があるものは、下のタブにも出す（ウォッチと「AIとつなぐ」は、狭い幅ではヘッダーのアイコン） */
export const NAV_MAIN: readonly NavItem[] = [
  { view: 'home', label: 'ホーム', icon: 'home', tab: 'ホーム' },
  { view: 'flow', label: 'お金の流れ', icon: 'flow', tab: '流れ' },
  { view: 'updates', label: '政策の動き', icon: 'pulse', tab: '動き' },
  { view: 'find', label: '制度をさがす', icon: 'gift', tab: '制度' },
  { view: 'watch', label: 'ウォッチ', icon: 'eye' },
  { view: 'connect', label: 'AIとつなぐ', icon: 'plug' }
];

/** ヘッダーの右側。さがす（広い幅では入力欄）、事業と支出先、このサイトについて、マイページ */
export const NAV_SEARCH: NavItem = { view: 'search', label: 'さがす', icon: 'search' };
export const NAV_PROJECTS: NavItem = { view: 'projects', label: '事業と支出先', icon: 'layers' };
export const NAV_ABOUT: NavItem = { view: 'about', label: 'このサイトについて', icon: 'note' };
export const NAV_ME: NavItem = { view: 'me', label: 'マイページ', icon: 'user' };

/** 動きの種類。'news' は、どれにも当てはまらない発表 */
export const TYPES: Record<UpdateType, { n: string; i: IconName }> = {
  law: { n: '法律', i: 'law' },
  budget: { n: '予算', i: 'yen' },
  tax: { n: '税', i: 'pct' },
  system: { n: '制度', i: 'flag' },
  grant: { n: '補助金', i: 'gift' },
  news: { n: '発表', i: 'news' }
};
export const TYPE_IDS = Object.keys(TYPES) as UpdateType[];
export const isUpdateType = (v: string): v is UpdateType => Object.hasOwn(TYPES, v);
/** 知らない種類が来たら「発表」として扱う */
export const typeInfo = (t: string): { n: string; i: IconName } => (isUpdateType(t) ? TYPES[t] : TYPES.news);

/** 分野のID（型と同じ一覧を、実行時の確認にも使う） */
const THEME_KEYS: Record<ThemeId, true> = {
  social: true,
  debt: true,
  local: true,
  defense: true,
  infra: true,
  edu: true,
  industry: true,
  other: true,
  whole: true
};
export const isThemeId = (v: string): v is ThemeId => Object.hasOwn(THEME_KEYS, v);

export type AudId = Audience | 'all';
export const AUD: Record<AudId, string> = {
  all: 'すべて',
  family: '子育て世帯',
  person: '個人',
  biz: '事業者・中小企業',
  npo: 'NPO・団体',
  local: '自治体'
};
export const isAudId = (v: string): v is AudId => Object.hasOwn(AUD, v);

/* プロフィールの選択肢 */
export const KIND = { person: '個人', biz: '事業者', npo: 'NPO・団体', local: '自治体' } as const;
export const KIDS = { pre: '未就学', school: '小・中学生', high: '高校生年代', none: 'いない' } as const;
export const WORK = {
  emp: '会社員・公務員',
  part: 'パート・アルバイト',
  self: '自営・フリーランス',
  seek: '求職中',
  student: '学生',
  pension: '年金でくらしている'
} as const;
export const KOYO = { yes: '入っている・入っていた', no: '入ったことがない', unk: 'わからない' } as const;
export const INCOME = { a: '300万円未満', b: '300〜600万円', c: '600〜900万円', d: '900万円以上' } as const;
export const BFORM = { sole: '個人事業主', sme: '中小企業（法人）', large: '大企業' } as const;
export const INDUSTRY = {
  make: '製造',
  shop: '小売・飲食',
  service: 'サービス',
  build: '建設',
  it: 'IT・情報',
  agri: '農林水産',
  etc: 'その他'
} as const;
export const AIMS = {
  sales: '販路を広げる',
  invest: '設備投資・省エネ',
  gx: '脱炭素（GX）',
  wage: '賃上げ',
  hire: '人を雇う・正社員にする'
} as const;
export const OFORM = { npo: 'NPO法人', assoc: '一般社団・財団法人', vol: '任意団体' } as const;

/** 合うかどうかの段階。o は並び順 */
export const LV = {
  high: { n: '対象の可能性が高い', o: 0 },
  when: { n: '必要なときに使える', o: 1 },
  later: { n: 'これから対象になる', o: 2 },
  maybe: { n: '条件しだい', o: 3 },
  no: { n: '対象外の見込み', o: 4 }
} as const;
export type MatchLevel = keyof typeof LV;

export const ASTEPS = ['対象の確認', 'そろえるもの', '下書き', '提出'] as const;

export const PREFS: readonly string[] =
  '北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(
    ' '
  );

/** 一覧を少しずつ出すときの1回ぶんの件数 */
export const PAGE_SIZE = 60;

/** 収集の取り方の呼び名（ふつうのことばで。rss は新着の配信、api は府省などが用意した、機械が読むための窓口） */
export const FETCH_KIND: Record<SourceStatus['kind'], string> = { rss: '新着の配信', api: 'データの窓口', html: 'ページの巡回', file: 'ファイルの取り込み' };

/** 「このサイトについて」：提出は本人が行う理由 */
export const LAW_NOTE =
  `他人の依頼を受け、報酬を得て官公署に出す書類を作ることは、行政書士法で行政書士に限られています。2026年1月施行の改正で「いかなる名目によるかを問わず」と明記されました。雇用関係の助成金（キャリアアップ助成金など）は、社会保険労務士法で社会保険労務士の業務です。総務省の回答例では、利用者が自分の判断で書類を作るための道具なら、作成者は利用者本人とされています。一方、AIが文章の中身まで書くことについての公式の見解は、まだ見当たりません。そのため、${SITE_NAME}は本人が自分で書いて自分で出すのを助ける道具にとどめ、送信の代行はしません。`;

export const LAW_LINKS: readonly SourceLink[] = [
  { name: '行政書士法（e-Gov）', url: 'https://laws.e-gov.go.jp/law/326AC1000000004' },
  { name: '社会保険労務士法（e-Gov）', url: 'https://laws.e-gov.go.jp/law/343AC1000000089' },
  { name: '行政書士制度（総務省）', url: 'https://www.soumu.go.jp/main_sosiki/jichi_gyousei/gyouseishoshi/index.html' }
];

/**
 * 「AIに聞く」の質問などを、AIの提供元（Anthropic 社）に送ることについて参照した資料。
 * 「このサイトについて」の「設定とプライバシー」の、AIに送ることの項目の下に出す（申請を本人が行う理由の資料とは分ける）
 */
export const PRIVACY_LINKS: readonly SourceLink[] = [
  { name: '外国にある第三者への提供（個人情報保護委員会）', url: 'https://www.ppc.go.jp/personalinfo/legal/guidelines_offshore/' }
];

/**
 * 「AIに聞く」を、決まった規則で答える「かんたん応答」が受け持つときの呼び名と、入力欄の下の1行（chat/local.ts）。
 * 「くわしく」で開く説明と、サーバーのAIが答えるときの呼び名と説明は chat/texts.ts。
 */
export const CHAT_MODE_LABEL = 'かんたん応答';
export const CHAT_FOOTNOTE = 'AIではなく、決まった規則で答えます。何も送りません。';

/**
 * 設定の要約をAIに送るかどうかの切りかえ（components/AiSwitch.tsx。マイページ・申請の準備・「AIに聞く」の3か所に出す）と、その約束。
 * 「このサイトについて」の「設定とプライバシー」も、この文をそのまま出す。yukue/docs/server.md と web/README.md も同じ文で書く（aiSwitch.test.ts で確かめる）。
 */
export const AI_PROFILE_SWITCH = '設定の要約をAIに送る';
/** 約束：はじめはオフ。オンにしたときだけ、AIが答えるときに送る */
export const AI_PROFILE_RULE =
  '設定の要約は、「設定の要約をAIに送る」をオンにしたときだけ送ります。はじめはオフです。設定のファイルから読み込んだときも、オフになります。送るのは、AIに聞くとき（AIにつながると分かっているときだけ）と、AIに下書きを頼むときです。';
/** オフでも、手元の規則（かんたん応答・合う制度の判定）は設定を使う。そのちがい */
export const AI_PROFILE_LOCAL = 'オフでも、かんたん応答と、合う制度の判定には、このブラウザーの中で設定を使います。そのときは、どこにも送りません。';
/**
 * AIのサーバーにつないでいない作り（ビルドのときに VITE_YUKUE_API がない）で言うこと。送る先がないので、切りかえは出さない。
 * マイページ・「このサイトについて」・かんたん応答の「入れた情報は何に使われるの？」が、この文を使う（出していない切りかえの名前は言わない）
 */
export const AI_PROFILE_NONE = 'このサイトはAIのサーバーにつないでいないので、設定がこのブラウザーの外に出ることはありません。';
export const CHAT_GREETING = '国のお金の流れや、最近の政策の動きについて聞いてください。答えに合わせて、サイトの画面も切り替えます。';
