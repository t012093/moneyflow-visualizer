/** テスト用の小さなデータ。数字は令和8年度当初予算の画面用データと同じ並び。 */
import { buildModel, type Model } from '../data/model.ts';
import type { AppData } from '../data/load.ts';
import type { BudgetFile, JGrant, Matter, Program, UpdateItem } from '../types.ts';

export const budget: BudgetFile = {
  fy: {
    label: '令和8年度',
    west: '2026年度',
    kind: '一般会計・当初予算',
    total: 122.31,
    pop: 1.2243e8,
    popNote: '総人口 約1億2,243万人',
    years: [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
    trend: [97.5, 97.7, 101.5, 102.7, 106.6, 107.6, 114.4, 112.6, 115.2, 122.3],
    poolDesc: '国の基本的な財布です。',
    lifeNote: '',
    capRoot: '出典：財務省「令和8年度予算」',
    capDrill: '内訳は、財務省の説明資料の金額です。',
    srcShort: '出典：財務省「令和8年度予算」（当初）',
    srcDrill: '出典：財務省「令和8年度予算及び財政投融資計画の説明」',
    srcChip: '財務省「令和8年度予算」',
    sampleNote: 'お金の流れの数字は、すべて財務省が公表した資料からとっています。'
  },
  themes: {
    social: { name: '社会保障', c: '--t1' },
    debt: { name: '国債', c: '--t2' },
    local: { name: '地方', c: '--t3' },
    defense: { name: '防衛', c: '--t4' },
    infra: { name: '公共事業・防災', c: '--t5' },
    edu: { name: '教育・科学', c: '--t6' },
    industry: { name: '産業・エネルギー', c: '--t7' },
    other: { name: 'その他', c: '--t0' },
    whole: { name: '予算全体・税', c: '--flow-neutral' }
  },
  src: [
    { id: 'consumption', name: '消費税', v: 26.69, tax: true, desc: '買い物のときに払う税。' },
    { id: 'income', name: '所得税', v: 25.33, tax: true, desc: '給料や事業のもうけにかかる税。' },
    { id: 'corp', name: '法人税', v: 20.7, tax: true, desc: '会社のもうけにかかる税。' },
    { id: 'othertax', name: 'その他の税', v: 11.03, tax: true, desc: '相続税など。' },
    { id: 'bond', name: '国債（借金）', short: '国債', v: 29.58, alias: ['国債', '借金', '公債'], desc: '足りない分を借りる。' },
    { id: 'otherrev', name: 'その他収入', v: 8.99, desc: '税以外の収入。' }
  ],
  recips: {
    elder: '年金の受給者',
    insurer: '医療保険（病院への支払い）',
    family: '子育て世帯',
    person: '個人・世帯',
    muni: '自治体',
    sdf: '自衛隊員（給与など）',
    dind: '国内の防衛関連企業',
    fms: '海外からの調達',
    build: '建設事業者',
    biz: '事業者'
  },
  use: [
    {
      id: 'social',
      name: '社会保障',
      long: '社会保障関係費',
      v: 39.06,
      theme: 'social',
      desc: '年金・医療・介護・子育てなど。',
      trend: [32.5, 33.0, 34.1, 35.9, 35.8, 36.3, 36.9, 37.7, 38.3, 39.1],
      drill: {
        items: [
          { id: 's-pension', name: '年金', v: 13.9, desc: '', to: { elder: 13.9 } },
          { id: 's-medical', name: '医療', v: 12.7, desc: '', to: { insurer: 12.7 } },
          { id: 's-welfare', name: '生活保護・福祉', v: 4.4, desc: '', to: { muni: 3.1, person: 1.3 } },
          { id: 's-care', name: '介護', v: 3.8, desc: '', to: { muni: 3.8 } },
          { id: 's-child', name: '子ども・子育て', v: 3.5, desc: '', to: { family: 2.6, muni: 0.9 } },
          { id: 's-health', name: '保健・衛生', v: 0.5, desc: '', to: { muni: 0.3, biz: 0.2 } },
          { id: 's-work', name: '雇用・労災', v: 0.26, desc: '', to: { person: 0.26 } }
        ]
      }
    },
    { id: 'debt', name: '国債費', long: '国債費', v: 31.28, theme: 'debt', desc: '国債の返済と利子。' },
    { id: 'local', name: '地方交付税', long: '地方交付税交付金など', v: 20.88, theme: 'local', desc: '自治体へ配るお金。' },
    {
      id: 'defense',
      name: '防衛',
      long: '防衛関係費',
      v: 8.98,
      theme: 'defense',
      desc: '自衛隊の人件費、装備品など。',
      trend: [5.1, 5.2, 5.3, 5.3, 5.3, 5.4, 6.8, 7.9, 8.7, 9.0],
      drill: {
        items: [
          { id: 'f-equip', name: '装備品の購入・開発', v: 3.6, desc: '', to: { dind: 2.6, fms: 1.0 } },
          { id: 'f-staff', name: '人件・糧食費', v: 2.3, desc: '', to: { sdf: 2.3 } },
          { id: 'f-maint', name: '維持整備・弾薬・燃料', v: 2.2, desc: '', to: { dind: 1.9, fms: 0.3 } },
          { id: 'f-base', name: '施設・基地対策', v: 0.88, desc: '', to: { build: 0.48, muni: 0.4 } }
        ]
      }
    },
    { id: 'infra', name: '公共事業', long: '公共事業関係費', v: 6.11, theme: 'infra', desc: 'インフラの整備と維持。' },
    { id: 'edu', name: '教育・科学', long: '文教及び科学振興費', v: 6.04, theme: 'edu', desc: '教育と研究。' },
    { id: 'industry', name: '産業・エネルギー', short: '産業・エネ', long: '産業・エネルギー', v: 2.24, theme: 'industry', desc: '食料・エネルギー・中小企業。' },
    { id: 'other', name: 'その他', long: 'その他', v: 7.72, theme: 'other', desc: '行政の運営など。' }
  ],
  life: [{ k: '執行', d: 'いまここ', s: 'now' }],
  tiles: [{ label: '税収', value: '83.7', unit: '兆円', delta: '', series: [77.8, 83.7] }]
};

export function update(over: Partial<UpdateItem> & { id: string }): UpdateItem {
  return {
    date: '2026-11-24',
    type: 'news',
    theme: 'other',
    title: over.id,
    summary: '',
    ministry: '',
    links: [],
    sourceId: 'test',
    firstSeen: '2026-11-24T00:00:00.000Z',
    importance: 50,
    enriched: 'rules',
    ...over
  };
}

export function jgrant(over: Partial<JGrant> & { id: string }): JGrant {
  return {
    title: over.id,
    area: '全国',
    maxAmount: null,
    start: '2026-11-01',
    end: '2026-12-31',
    employees: '従業員数の制約なし',
    url: `https://www.jgrants-portal.go.jp/subsidy/${over.id}`,
    ...over
  };
}

export function matter(over: Partial<Matter> & { id: string }): Matter {
  return {
    title: over.id,
    type: 'budget',
    theme: 'whole',
    steps: ['編成を指示', '政府案を決定', '国会に提出', '成立', '執行', '決算'],
    cur: 0,
    events: [{ date: '2026-11-24', at: 0, text: '首相が編成を指示' }],
    links: [],
    updateIds: [],
    origin: 'curated',
    updatedAt: '2026-11-24',
    ...over
  };
}

/** この端末に保存する場所（localStorage）の代わり。テストの中だけで使う */
export function fakeStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: k => data.get(k) ?? null,
    key: i => [...data.keys()][i] ?? null,
    removeItem: k => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v))
  };
}

export function program(over: Partial<Program> & { id: string }): Program {
  return {
    name: over.id,
    kind: '給付',
    aud: ['person'],
    theme: 'social',
    amt: '',
    amtNote: '',
    who: '',
    by: '',
    status: 'always',
    statusText: '通年',
    link: { name: '', url: '' },
    ...over
  };
}

/**
 * 実際のデータ（yukue/data/programs/curated.json）と同じ id・同じ条件（rules）をもつ制度の抜粋。
 * 設定との照合（lib/match.ts）は、この条件で決まる
 */
export const programs: Program[] = [
  program({
    id: 'jidou',
    name: '児童手当',
    aud: ['family'],
    apply: {
      where: '市区町村',
      whereNote: '',
      url: 'https://myna.go.jp/',
      needs: [{ id: 'id', name: '本人確認書類', note: '' }],
      draft: null
    },
    rules: [
      {
        field: 'kids',
        anyOf: ['pre', 'school', 'high'],
        yes: '高校生年代までの子どもがいる',
        no: '高校生年代までの子どもを育てている人が対象',
        ask: '子どもの年齢'
      }
    ],
    confirm: ['すでに児童手当を受け取っているか（受け取っていなければ、市区町村への申請が必要です）']
  }),
  program({
    id: 'shugaku',
    name: '高等学校等就学支援金',
    aud: ['family'],
    theme: 'edu',
    rules: [
      {
        field: 'kids',
        anyOf: ['pre', 'school', 'high'],
        yes: '高校生年代までの子どもがいる',
        no: '高校などに通う生徒のいる世帯が対象',
        ask: '子どもの年齢'
      },
      {
        field: 'kids',
        anyOf: ['high'],
        yes: '高校生年代の子どもがいる',
        no: '子どもが高校などに入るときに対象になる',
        ask: '子どもの年齢',
        otherwise: 'later'
      }
    ],
    confirm: ['通う学校が対象の学校の種類にあたるか']
  }),
  program({
    id: 'kunren',
    name: '教育訓練給付金',
    aud: ['person'],
    rules: [
      {
        field: 'koyo',
        anyOf: ['yes', 'unk'],
        yes: '雇用保険に入っている（入っていた）',
        no: '雇用保険に一定の期間入っていることが条件',
        ask: '雇用保険に入っているか'
      },
      {
        field: 'koyo',
        anyOf: ['yes'],
        yes: '雇用保険に入っている（入っていた）',
        no: '雇用保険に入っているか（入っていたか）を確かめてください',
        ask: '雇用保険に入っているか',
        otherwise: 'maybe'
      }
    ],
    confirm: [
      '雇用保険に入っていた期間が足りているか（3年以上。初めての人は1年以上、専門実践を初めて受ける人は2年以上）',
      '受けたい講座が厚生労働大臣の指定講座か'
    ]
  }),
  program({
    id: 'kougaku',
    name: '高額療養費制度',
    aud: ['person', 'family'],
    whenNote: '1か月の医療費の自己負担が上限額を超えたときに使えます。上限額は年齢と所得で決まります。',
    rules: [],
    confirm: ['加入している医療保険（保険者）がどこか']
  }),
  program({
    id: 'jizoku-p',
    name: '小規模事業者持続化補助金（創業型）第4回',
    kind: '補助金',
    aud: ['biz', 'npo'],
    theme: 'industry',
    rules: [
      {
        field: 'bform',
        anyOf: ['sole', 'sme'],
        yes: '小規模な事業者',
        no: '小規模事業者が対象（大企業は対象外）',
        ask: '事業の形'
      },
      {
        field: 'staff',
        max: 20,
        yes: '従業員が20人以下',
        no: '常時使用する従業員が20人以下（商業・サービス業は5人以下）の事業者が対象',
        ask: '従業員の数'
      },
      {
        field: 'staff',
        max: 5,
        yes: '従業員が5人以下',
        no: '商業・サービス業（宿泊業・娯楽業を除く）は、常時使用する従業員が5人以下であることが条件です（製造業その他と、要件を満たすNPO法人は20人以下）',
        ask: '従業員の数',
        otherwise: 'maybe'
      },
      {
        field: 'years',
        max: 1,
        yes: '創業から1年以内',
        no: '開業日が公募締切から過去1年以内の事業者が対象',
        ask: '創業からの年数'
      },
      {
        field: 'oform',
        anyOf: ['npo'],
        yes: 'NPO法人',
        no: '団体のうち対象になりうるのはNPO法人だけです（一般社団法人・財団法人、任意団体などは対象外）',
        ask: '団体の形'
      },
      {
        field: 'oform',
        anyOf: [],
        yes: 'NPO法人は、法人税法上の収益事業をしていて、認定NPO法人でない場合に限り対象です',
        no: 'NPO法人は、法人税法上の収益事業をしていて、認定NPO法人でない場合に限り対象です',
        ask: 'NPO法人なら、法人税法上の収益事業をしていて、認定NPO法人でないか',
        otherwise: 'maybe'
      }
    ],
    confirm: [
      '市区町村の「特定創業支援等事業」の支援を受け、証明書をもらっているか',
      '商業・サービス業（宿泊業・娯楽業を除く）なら、常時使用する従業員が5人以下か'
    ]
  }),
  program({
    id: 'gx-p',
    name: 'GX地域共創補助金2026（2次公募）',
    kind: '補助金',
    aud: ['biz'],
    theme: 'industry',
    rules: [
      {
        field: 'aims',
        anyOf: ['gx'],
        yes: '脱炭素（GX）の投資に取り組みたい',
        no: '脱炭素電源を使う大型の設備投資が対象',
        ask: '取り組みたいこと'
      },
      {
        field: 'industry',
        anyOf: ['make', 'it'],
        yes: '製造業・情報通信業',
        no: '製造業・情報通信業（工場・データセンター）が対象',
        ask: '業種',
        otherwise: 'maybe'
      },
      {
        field: 'aims',
        anyOf: [],
        yes: '投資額10億円以上（大企業は20億円以上）で、使う電力をすべて脱炭素電力でまかなう投資が対象です',
        no: '投資額10億円以上（大企業は20億円以上）で、使う電力をすべて脱炭素電力でまかなう投資が対象です',
        ask: '投資額10億円以上（大企業は20億円以上）で、使う電力をすべて脱炭素電力でまかなう投資か',
        otherwise: 'maybe'
      }
    ],
    confirm: ['投資額が10億円以上（大企業は20億円以上）か', '使う電力をすべて脱炭素電力でまかなえるか']
  }),
  program({
    id: 'gyomu',
    name: '業務改善助成金',
    kind: '助成金',
    aud: ['biz', 'npo'],
    theme: 'industry',
    rules: [
      {
        field: 'bform',
        anyOf: ['sole', 'sme'],
        yes: '中小企業・小規模事業者',
        no: '中小企業・小規模事業者が対象',
        ask: '事業の形'
      },
      {
        field: 'aims',
        anyOf: ['wage'],
        yes: '賃上げに取り組みたい',
        no: '事業場内最低賃金の引上げと設備投資をする事業者が対象',
        ask: '賃上げと設備投資の予定があるか',
        otherwise: 'maybe'
      },
      {
        field: 'oform',
        anyOf: [],
        yes: 'NPO法人などは、常時使用する労働者の数で中小企業にあたるかが決まります',
        no: 'NPO法人などは、常時使用する労働者の数で中小企業にあたるかが決まります',
        ask: '常時使用する労働者の数で中小企業にあたるか',
        otherwise: 'maybe'
      },
      {
        field: 'staff',
        min: 1,
        yes: '従業員がいる',
        no: '労働者（従業員）がいない場合は対象になりません',
        ask: '従業員の数'
      },
      {
        field: 'staff',
        anyOf: [],
        yes: '事業場内最低賃金（事業場で最も低い時給）が地域別最低賃金未満で、雇い入れから6か月を過ぎた雇用保険に入っている従業員の賃金を引き上げることが条件です',
        no: '事業場内最低賃金（事業場で最も低い時給）が地域別最低賃金未満で、雇い入れから6か月を過ぎた雇用保険に入っている従業員の賃金を引き上げることが条件です',
        ask: '事業場内最低賃金が地域別最低賃金未満で、雇い入れから6か月を過ぎた雇用保険に入っている従業員がいるか',
        otherwise: 'maybe'
      }
    ],
    confirm: ['事業場内最低賃金が地域別最低賃金未満か', '雇入れから6か月を過ぎた、雇用保険に入っている従業員がいるか']
  }),
  program({
    id: 'career',
    name: 'キャリアアップ助成金（正社員化コース）',
    kind: '助成金',
    aud: ['biz', 'npo'],
    rules: [
      {
        field: 'aims',
        anyOf: ['hire'],
        yes: '正社員化に取り組みたい',
        no: '有期雇用の人を正社員にする事業主が対象',
        ask: '有期雇用の人を正社員にする予定があるか',
        otherwise: 'maybe'
      },
      {
        field: 'staff',
        min: 1,
        yes: '従業員がいる',
        no: '雇っている有期雇用・パートなどの人を正社員にしたときの助成金です。従業員がいない事業者は、まだ対象になりません',
        ask: '従業員の数'
      },
      {
        field: 'staff',
        anyOf: [],
        yes: '雇っている有期雇用・パートなどの人を正社員にしたときの助成金です',
        no: '雇っている有期雇用・パートなどの人を正社員にしたときの助成金です',
        ask: '正社員にする有期雇用・パートなどの従業員がいるか',
        otherwise: 'maybe'
      }
    ],
    confirm: ['対象になる有期雇用・パートの人がいるか', 'キャリアアップ計画を転換の前日までに出せるか']
  }),
  program({
    id: 'kyumin',
    name: '休眠預金等活用事業',
    kind: '助成',
    aud: ['npo'],
    theme: 'other',
    rules: [
      {
        field: 'oform',
        anyOf: [],
        yes: '公募中の助成のテーマに活動が合うかで決まります',
        no: '公募中の助成のテーマに活動が合うかで決まります',
        ask: '公募中の助成のテーマに活動が合うか',
        otherwise: 'maybe'
      }
    ],
    confirm: ['公募中の助成のテーマに活動が合うか']
  }),
  program({
    id: 'juten',
    name: '重点支援地方交付金',
    kind: '交付金',
    aud: ['local'],
    theme: 'local',
    rules: [],
    confirm: ['追加分の実施計画の提出締切がいつか']
  })
];

export function appData(over: Partial<AppData> = {}): AppData {
  return {
    budget,
    updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: [] },
    programs,
    briefing: null,
    calendar: [],
    jgrants: { generatedAt: '', items: [] },
    run: null,
    matters: { generatedAt: '', items: [] },
    missing: [],
    ...over
  };
}

export const makeModel = (over: Partial<AppData> = {}): Model => buildModel(appData(over));
