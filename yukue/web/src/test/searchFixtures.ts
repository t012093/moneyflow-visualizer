/** 「さがす」のテスト用の小さなデータ（事業・支出先・国のデータの目録・案件）。形は yukue/shared/types.ts のとおり。 */
import type { CatalogFile, JGrant, Matter, Program, RsIndexFile, RsPayeesFile, RsProjectLite } from '../types.ts';

const lite = (id: string, n: string, m: string, c: string, b: number): RsProjectLite => ({ id, n, m, c, b, g: b, e: null, r: null, q: null });

export const rsIndex: RsIndexFile = {
  generatedAt: '2026-11-30T00:00:00.000Z',
  sheetYear: 2026,
  asOf: '2026-10-24',
  source: { name: '行政事業レビュー見える化サイト', url: 'https://rssystem.go.jp', license: '公共データ利用規約（第1.0版）' },
  shardSize: 100,
  totals: { projects: 5, general: 0, special: 0, exec: 0 },
  ministries: [
    { id: 'm24', name: '厚生労働省', projects: 3, general: 0, special: 0, exec: 0 },
    { id: 'm37', name: '防衛省', projects: 1, general: 0, special: 0, exec: 0 }
  ],
  categories: [],
  projects: [
    lite('002304', '医療保険給付費国庫負担金', 'm24', '医療給付費', 9_000_000_000_000),
    lite('002305', '地域医療介護総合確保基金', 'm24', '医療給付費', 100_000_000_000),
    // 形のおかしい項目は、cleanRsIndex が場所だけ空けておく（ID が空）
    { id: '', n: '', m: '', c: '', b: 0, g: 0, e: null, r: null, q: null },
    lite('002306', '医療提供体制推進事業費補助金', 'm24', '保健衛生対策費', 50_000_000_000),
    lite('009001', '防衛力整備計画対象経費', 'm37', '防衛関係費', 6_000_000_000_000)
  ]
};

export const rsPayees: RsPayeesFile = {
  generatedAt: '2026-11-30T00:00:00.000Z',
  items: [
    { id: '7010005013337', n: '全国健康保険協会', a: 13_503_774_906_169, k: 13, p: ['002304'] },
    { id: '2000012020001', n: '総務省', a: 2_726_497_413_416, k: 24, p: [] },
    { id: '1010001000001', n: '株式会社医療システム', a: 120_000_000, k: 2, p: ['002306'] },
    { id: '1010001000002', n: '株式会社さくら医療', a: 120_000_000, k: 1, p: ['002306'] },
    { id: '1010001000003', n: '一般社団法人 医療', a: 5_000_000, k: 1, p: ['002305'] }
  ]
};

export const catalog: CatalogFile = {
  generatedAt: '2026-11-30T00:00:00.000Z',
  source: { name: 'e-Govデータポータル', url: 'https://data.e-gov.go.jp/', license: '（テスト用）' },
  total: 4,
  orgs: [
    { id: 'mhlw', name: '厚生労働省', count: 2 },
    { id: 'mof', name: '財務省', count: 2 }
  ],
  items: [
    { id: 'ds-old', t: '医療施設調査', o: 'mhlw', f: ['XLSX'], m: '2021-03-05', n: 3 },
    { id: 'ds-new', t: '医療施設調査（令和7年）', o: 'mhlw', f: ['CSV', 'PDF'], m: '2026-09-30', n: 12 },
    { id: 'ds-bond', t: '国債の発行額', o: 'mof', f: ['CSV'], m: '2026-11-01', n: 1 },
    { id: 'ds/slash id', t: '財政統計', o: 'mof', f: [], m: '', n: 0 }
  ]
};

export const programs: Program[] = [
  {
    id: 'jidou',
    name: '児童手当',
    kind: '給付',
    aud: ['family'],
    theme: 'social',
    amt: '月1万〜3万円',
    amtNote: '子ども1人あたり。年齢と人数で変わる',
    who: '高校生年代までの子どもを育てている世帯',
    by: 'こども家庭庁',
    status: 'always',
    statusText: '通年',
    link: { name: 'こども家庭庁', url: 'https://www.cfa.go.jp/' }
  },
  {
    id: 'kougaku',
    name: '高額療養費制度',
    kind: '給付',
    aud: ['person'],
    theme: 'social',
    amt: '自己負担に月の上限',
    amtNote: '上限は年齢と所得で変わる',
    who: '医療費の自己負担が大きくなった人',
    by: '厚生労働省',
    status: 'always',
    statusText: '通年',
    link: { name: '厚生労働省', url: 'https://www.mhlw.go.jp/' }
  }
];

export const grants: JGrant[] = [
  { id: 'g-late', title: '医療機器導入補助金', area: '東京都', maxAmount: 140_000, start: '2026-11-01', end: '2027-01-31', employees: null, url: 'https://www.jgrants-portal.go.jp/subsidy/g-late' },
  { id: 'g-soon', title: '医療DX推進補助金', area: '全国', maxAmount: null, start: '2026-11-01', end: '2026-12-10', employees: '従業員数の制約なし', url: 'https://www.jgrants-portal.go.jp/subsidy/g-soon' },
  { id: 'g-none', title: '医療的ケア支援補助金', area: '大阪府 / 京都府 / 兵庫県', maxAmount: 1_000_000, start: null, end: null, employees: null, url: 'http://example.invalid/not-https' }
];

export function matter(over: Partial<Matter> & { id: string }): Matter {
  return {
    title: over.id,
    type: 'law',
    theme: 'social',
    steps: ['閣議決定', '国会提出', '審議', '成立', '施行'],
    cur: 2,
    events: [],
    links: [],
    updateIds: [],
    origin: 'bill',
    updatedAt: '2026-11-20',
    ...over
  };
}

export const matters: Matter[] = [
  matter({ id: 'gian:217:1', title: '医療法等の一部を改正する法律案', updatedAt: '2026-11-28', summary: '地域の医療提供体制を見直す。' }),
  matter({ id: 'm:budget-2027', title: '令和9年度予算', type: 'budget', steps: ['概算要求', '政府案', '国会審議', '成立'], cur: 0, amount: '122.3兆円', updatedAt: '2026-08-29' })
];
