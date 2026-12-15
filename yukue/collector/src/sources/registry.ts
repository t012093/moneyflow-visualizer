import { jgrantsSource } from './jgrants.ts';
import { kakugiSource } from './kakugi.ts';
import { listSource, type ListDef } from './list.ts';
import { officialSites } from './official.ts';
import { pubcommentSource } from './pubcomment.ts';
import { rssSource, type ClassifyDef, type KnownFailure, type RssDef } from './rss.ts';
import { shugiinSource } from './shugiin.ts';
import type { Source } from './types.ts';

/**
 * 各府省の新着情報のフィード。
 * 増やすときは `npm run discover -- https://www.example.go.jp/` で候補を探し、
 * 実際に読めることを確かめてから、ここに足す。
 * 項目のリンクは、情報源のサイト（www.cao.go.jp なら cao.go.jp とその下）を指すものだけを一次情報として取り込む。
 * ほかの公式のホストを指す項目があるフィードでは、そのホストを hosts に書く（sources/official.ts）。
 */
export const RSS_FEEDS: RssDef[] = [
  { id: 'kantei', name: '首相官邸 新着情報', url: 'https://www.kantei.go.jp/index-jnews.rdf', ministry: '首相官邸', boost: 4 },
  { id: 'mof', name: '財務省 新着情報', url: 'https://www.mof.go.jp/news.rss', ministry: '財務省', boost: 5 },
  { id: 'mhlw', name: '厚生労働省 新着情報', url: 'https://www.mhlw.go.jp/stf/news.rdf', ministry: '厚生労働省' },
  { id: 'soumu', name: '総務省 新着情報', url: 'https://www.soumu.go.jp/news.rdf', ministry: '総務省' },
  // 内閣府のフィードは、食品安全委員会のサイトと、世論調査のサイトの発表も載せている（2026年11〜12月に集めた項目のリンクで確かめた）
  { id: 'cao', name: '内閣府 報道発表', url: 'https://www.cao.go.jp/rss/news.rdf', ministry: '内閣府', hosts: ['www.fsc.go.jp', 'survey.gov-online.go.jp'] },
  { id: 'mext', name: '文部科学省 新着情報', url: 'https://www.mext.go.jp/b_menu/news/index.rdf', ministry: '文部科学省' },
  // 「新着情報」という名前のフィードだが、届くのは大臣会見の要旨だけ（2026年10〜12月に集めた項目と、12月に読んだフィードの15件で確かめた）。
  // 国土交通省の報道発表は、トップページの欄から読む（LIST_PAGES の mlitpress）
  { id: 'mlit', name: '国土交通省 大臣会見', url: 'https://www.mlit.go.jp/index.rdf', ministry: '国土交通省', routine: true },
  { id: 'maff', name: '農林水産省 新着情報', url: 'https://www.maff.go.jp/rss.xml', ministry: '農林水産省' },
  { id: 'fsa', name: '金融庁 新着情報', url: 'https://www.fsa.go.jp/fsaNewsListAll_rss2.xml', ministry: '金融庁' },
  { id: 'caa', name: '消費者庁 新着情報', url: 'https://www.caa.go.jp/news.rss', ministry: '消費者庁' },
  { id: 'digital', name: 'デジタル庁 新着・更新', url: 'https://www.digital.go.jp/rss/news.xml', ministry: 'デジタル庁' },
  { id: 'mod', name: '防衛省 お知らせ', url: 'https://www.mod.go.jp/j/rss/news.xml', ministry: '防衛省' }
];

/**
 * フィードのない府省の、新着ページ。ページに並ぶ「日付とリンク」を読む（sources/list.ts）。
 * 増やすときは `npm run discover -- <新着ページのURL>` で、何件読み取れるかを先に確かめる。
 * メニューなどを拾うページでは、scope（読む範囲）や link（対象のリンク）をCSSセレクターで指定する。
 */
export const LIST_PAGES: ListDef[] = [
  { id: 'env', name: '環境省 報道発表', url: 'https://www.env.go.jp/press/index.html', ministry: '環境省', scope: '.p-press-release-list' },
  { id: 'cfa', name: 'こども家庭庁 新着・更新', url: 'https://www.cfa.go.jp/news', ministry: 'こども家庭庁', scope: 'main', more: ['https://www.cfa.go.jp/news?page=1'] },
  // 国税庁の新着は手続きの案内が中心。題に税の名前が入るので、そのままだと重要度が高く出すぎる。
  // 財務省のサイトのページを指す項目もある（2026年12月3日の収集の記録で確かめた）
  // 国税庁のサイトは、2026年12月9日の夜から止まり、12日の19時ごろに再開した。再開のあとも、接続元によっては、どのURLにも
  // 「ホームページ一時停止のお知らせ」のページを 403 で返す。GitHub のサーバーからの収集は、再開のあとも、ずっとこの 403
  // （12月15日に、同じ名乗り・同じリクエストを2つの経路から送って確かめた：片方は 403 とお知らせ、もう片方は 200 とふつうのページ。
  // 200 の経路では、新着情報を125件読めた）。名乗りやページの作りのせいではなく、こちらでは直せないので、情報源は残したまま、
  // 理由の分かっている失敗の印（knownFailure）を付ける。取れるようになったら、印を外す
  {
    id: 'nta', name: '国税庁 新着情報', url: 'https://www.nta.go.jp/', ministry: '国税庁', scope: 'table.index_news', boost: -12, hosts: ['www.mof.go.jp'],
    knownFailure: {
      since: '2026-12-12',
      error: 'HTTP 403',
      until: '2027-01-15',
      reason: '国税庁のサイトが、接続元によって「ホームページ一時停止のお知らせ」のページを返しています（サイトは2026年12月12日に再開。GitHub のサーバーからは読めません）'
    }
  },
  { id: 'moj', name: '法務省 新着情報', url: 'https://www.moj.go.jp/', ministry: '法務省', scope: 'ul.info_list' },
  { id: 'jbaudit', name: '会計検査院 新着情報', url: 'https://www.jbaudit.go.jp/', ministry: '会計検査院', scope: '.shinchaku', boost: 4 },
  // 国土交通省の報道発表。フィードがないので、トップページの「報道発表・新着情報」の欄の「報道発表」のタブ（#tab-panel01）を読む。
  // タブの中は、日付の見出しの下に、分野の名前のリンクと発表のリンクが並ぶので、発表のリンクだけを読む
  // （2026年12月6日に読んだトップページで確かめた。ほかのタブには大臣会見なども並ぶ）
  { id: 'mlitpress', name: '国土交通省 報道発表', url: 'https://www.mlit.go.jp/', ministry: '国土交通省', scope: '#tab-panel01', link: '.list-item__title a' }
];

/* まだ入れていないもの（2026年11月時点）：
   経済産業省・外務省・公正取引委員会は、この収集の名乗りでは 403 が返る（自動の取得を受け付けていない）。 */

export function allSources(): Source[] {
  return [...RSS_FEEDS.map(rssSource), ...LIST_PAGES.map(listSource), pubcommentSource, kakugiSource(), shugiinSource(), jgrantsSource];
}

/** 取れない理由が分かっている情報源の印（id ごと。cli.ts の health が、知らせから外すのに使う） */
export function knownFailures(): Map<string, KnownFailure> {
  return new Map([...RSS_FEEDS, ...LIST_PAGES].flatMap(d => (d.knownFailure ? [[d.id, d.knownFailure] as const] : [])));
}

/** フィードと新着ページの情報源ごとの、一次情報として認めるサイト（発表に付いた資料のリンクを確かめるのに使う） */
export function officialSitesOf(): Map<string, string[]> {
  return new Map([...RSS_FEEDS, ...LIST_PAGES].map(d => [d.id, officialSites(d.url, d.hosts)] as const));
}

/** 規則による分類をやり直すときに使う、情報源ごとの発表元と加点と、定例の発表だけを届ける情報源か（routine）。 */
export function classifyDefs(): Map<string, ClassifyDef> {
  return new Map([...RSS_FEEDS, ...LIST_PAGES].map(d => [d.id, { ministry: d.ministry, boost: d.boost, routine: d.routine }] as const));
}
