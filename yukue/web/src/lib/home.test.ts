import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanCalendar, cleanJGrants, cleanPrograms, cleanUpdates, isBudget } from '../data/load.ts';
import { budget as fixtureBudget, jgrant, matter, program, update } from '../test/fixtures.ts';
import type { BudgetFile, CalendarEntry, Matter, MattersFile, SourceStatus } from '../types.ts';
import { amountLabel, briefHeading, briefQuestion, briefTitle, grantCounts, homeAgenda, isOpenGrant, projectsFigure, shareText, spendingBar, type AgendaInput } from './home.ts';
import { addDays } from './dates.ts';
import { buildWatchIndex, NEAR_DAYS } from './watch.ts';
import { filterJGrants } from './jgrants.ts';

const TODAY = '2026-12-03';

describe('spendingBar', () => {
  const budget: BudgetFile = {
    ...fixtureBudget,
    fy: { ...fixtureBudget.fy, exact: { oku: 1223092.47035, okuPrev: 1151978.45248, src: 'mof-yosetsu', where: '11ページ' } }
  };

  it('8つの使いみちを大きい順に並べ、割合の合計は1。いちばん大きいものに名前を出す', () => {
    const bar = spendingBar(budget);
    // 総額は公表の正確な金額から（0.01兆円に丸めた fy.total の 122.31 ではない）。書き方はお金の流れの画面と同じ
    expect(bar.total).toBeCloseTo(122.309247035, 9);
    expect(amountLabel(bar.totalAmount)).toBe('122.3兆円');
    expect(bar.segments.map(s => s.id)).toEqual([...budget.use].sort((a, b) => b.v - a.v).map(u => u.id));
    expect(bar.segments.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 10);
    expect(bar.largest?.id).toBe(bar.segments[0]?.id);
    expect(bar.segments.every((s, i, a) => i === 0 || (a[i - 1]?.cho ?? 0) >= s.cho)).toBe(true);
  });

  it('前年度からの増減は、正確な金額から出す（推移の丸めた値は使わない）', () => {
    const bar = spendingBar(budget);
    // 1,223,092.47035億円 − 1,151,978.45248億円 = 71,114.01787億円 → +7兆1,114億円、+6.2%
    expect(bar.change).toEqual({ dir: 'up', amount: '+7兆1,114億円', rate: '+6.2%', word: '増' });
  });

  it('使いみちの金額・帯の長さ・並び順は、公表の正確な金額から（丸めた v からは出さない）', () => {
    // 丸めた v ではほぼ同じでも、正確な金額では順が入れかわる2つの使いみち
    const b: BudgetFile = {
      ...fixtureBudget,
      use: [
        { ...fixtureBudget.use[0]!, id: 'a', v: 0.05, exact: { oku: 456.46721, okuPrev: 400, src: 'x', where: '' } },
        { ...fixtureBudget.use[0]!, id: 'b', v: 0.05, exact: { oku: 498.2, okuPrev: 400, src: 'x', where: '' } },
        { ...fixtureBudget.use[0]!, id: 'c', v: 2.35, exact: { oku: 23456.95, okuPrev: 20000, src: 'x', where: '' } }
      ]
    };
    const bar = spendingBar(b);
    expect(bar.segments.map(x => x.id)).toEqual(['c', 'b', 'a']);
    expect(bar.segments.map(x => amountLabel(x.amount))).toEqual(['2.3兆円', '498億円', '456億円']);
    const sum = 456.46721 + 498.2 + 23456.95;
    [23456.95 / sum, 498.2 / sum, 456.46721 / sum].forEach((want, i) => expect(bar.segments[i]!.share).toBeCloseTo(want, 12));
  });

  it('正確な金額がなければ、v（兆円）で書く', () => {
    const bar = spendingBar(fixtureBudget);
    expect(amountLabel(bar.totalAmount)).toBe('122.3兆円');
    expect(bar.total).toBe(122.31);
    expect(amountLabel(bar.segments[0]!.amount)).toBe('39.1兆円');
  });

  it('正確な金額がなければ、増減は出さない（増減の出典もない）', () => {
    expect(spendingBar(fixtureBudget).change).toBeNull();
    expect(spendingBar(fixtureBudget).sources.change).toBeNull();
  });

  it('割合の書き方', () => {
    expect(shareText(0.3193)).toBe('32%');
    expect(shareText(0.0183)).toBe('2%');
    expect(shareText(0.004)).toBe('1%未満');
  });
});

describe('projectsFigure（事業と支出先の数は、収集の記録から。大きなファイルは読まない）', () => {
  const rs = (over: Partial<SourceStatus>): SourceStatus => ({ id: 'rs', name: '行政事業レビュー', kind: 'api', url: 'https://rssystem.go.jp', ok: true, fetched: 0, added: 0, ms: 0, ...over });

  it('取り込んだ数（held）を出す。手で取り込むもの（refresh: manual）でも、取れなかった印があっても', () => {
    expect(projectsFigure('ready', [rs({ refresh: 'manual', ok: false, held: { projects: 5826, payees: 19632 } })])).toEqual({ kind: 'counts', projects: 5826, payees: 19632 });
  });

  it('held の無い古い記録は、取れた数を事業の数にする（支出先の数は出さない）', () => {
    expect(projectsFigure('ready', [rs({ fetched: 5000 })])).toEqual({ kind: 'counts', projects: 5000, payees: null });
    // 取れなかった古い記録の fetched は、数ではない
    expect(projectsFigure('ready', [rs({ ok: false, fetched: 0 })]).kind).toBe('none');
  });

  it('記録に行政事業レビューが無い・記録がまだ無い：数の代わりに、そう書く（0 と書かない）', () => {
    expect(projectsFigure('ready', [])).toEqual({ kind: 'none', text: '事業の数は、収集の記録にありません。' });
    expect(projectsFigure('absent', null)).toEqual({ kind: 'none', text: '事業の数は、まだ収集の記録にありません。' });
  });

  it('読み込み中・読めなかった', () => {
    expect(projectsFigure('loading', null)).toEqual({ kind: 'loading' });
    expect(projectsFigure('failed', null)).toEqual({ kind: 'failed' });
  });

  it('実際の収集の記録（yukue/data/runs/datasets.json）から', () => {
    const run = JSON.parse(readFileSync(fileURLToPath(new URL('../../../data/runs/datasets.json', import.meta.url)), 'utf8')) as { sources: SourceStatus[] };
    const real = run.sources.find(s => s.id === 'rs');
    const fig = projectsFigure('ready', run.sources);
    expect(fig.kind).toBe('counts');
    if (fig.kind !== 'counts') return;
    expect(fig.projects).toBe(real?.held?.projects);
    expect(fig.payees).toBe(real?.held?.payees);
    expect(fig.projects).toBeGreaterThan(1000);
  });
});

describe('homeAgenda', () => {
  const cal = (date: string, title: string, over: Partial<CalendarEntry> = {}): CalendarEntry => ({ date, when: '', title, note: '', ...over });
  const base = (over: Partial<AgendaInput> = {}): AgendaInput => {
    const index = buildWatchIndex({ updates: [], jgrants: over.jgrants ?? [], jgrantsAt: '', updatesAt: '', programs: over.programs ?? [] });
    return { calendar: [], matters: [], programs: [], updates: [], jgrants: [], index, hasUpdate: () => false, ...over };
  };

  it('きょうより前は外し、近い順に並べる。きょうは「あと0日」', () => {
    const { rows } = homeAgenda(
      base({ calendar: [cal('2026-12-18', 'C'), cal('2026-11-25', '過ぎた'), cal('2026-12-03', 'きょう'), cal('2026-12-14', 'B')] }),
      TODAY
    );
    expect(rows.map(r => r.title)).toEqual(['きょう', 'B', 'C']);
    expect(rows.map(r => r.days)).toEqual([0, 11, 15]);
    // 予定の日付は、文と一覧の形（「12月14日（月）」。lib/dates.ts の calendarWhen・dayText）
    expect(rows[1]?.when).toBe('12月14日（月）');
  });

  it('日付が目安（「12月下旬」）の予定は、残りの日数を出さない', () => {
    const { rows } = homeAgenda(base({ calendar: [cal('2026-12-25', '政府案', { when: '12月下旬' })] }), TODAY);
    expect(rows[0]?.days).toBeNull();
    expect(rows[0]?.when).toBe('12月下旬');
  });

  it('制度の締切（受付中だけ）と、全国が対象の受付中の補助金を入れる', () => {
    const programs = [
      program({ id: 'p-open', name: '開いている制度', status: 'open', deadline: '2026-12-25', by: '中小企業庁' }),
      program({ id: 'p-closed', name: '終わった制度', status: 'closed', deadline: '2026-12-20' }),
      program({ id: 'p-past', name: '締切の過ぎた制度', status: 'open', deadline: '2026-12-01' })
    ];
    const jgrants = [
      jgrant({ id: 'g1', title: '全国の補助金', end: '2026-12-10' }),
      jgrant({ id: 'g2', title: '県の補助金', area: '東京都', end: '2026-12-09' }),
      jgrant({ id: 'g3', title: 'まだ受付前', start: '2026-12-10', end: '2026-12-20' })
    ];
    const { rows } = homeAgenda(base({ programs, jgrants }), TODAY);
    expect(rows.map(r => [r.kind, r.title, r.note])).toEqual([
      ['grant', '全国の補助金の締切', '受付中の補助金（Jグランツ）'],
      ['program', '開いている制度の締切', '中小企業庁']
    ]);
    // 締切の行の日付は、ほかの画面の締切と同じ形（「締切 12月10日（木）」。残りの日数は行の左の数）
    expect(rows.map(r => r.when)).toEqual(['締切 12月10日（木）', '締切 12月25日（金）']);
    expect(rows[0]?.href).toBe('#find/g1');
    expect(rows[1]?.href).toBe('#find/p-open');
  });

  it('遠い仮の締切（きょうから10年より先。lib/dates.ts の farDeadline）の補助金は、締切の行にしない', () => {
    const jgrants = [
      jgrant({ id: 'near', title: '全国の補助金', end: '2026-12-10' }),
      jgrant({ id: 'far', title: '受付を続ける補助金', end: '2124-03-31' }),
      jgrant({ id: 'ten', title: 'ちょうど10年の補助金', end: '2036-12-03' })
    ];
    // 行の数の上限で落ちたのではないことを見るため、自動で集めた締切の行を3つまで出せるようにする
    const { rows, more } = homeAgenda(base({ jgrants }), TODAY, { maxAuto: 3 });
    expect(rows.map(r => r.title)).toEqual(['全国の補助金の締切', 'ちょうど10年の補助金の締切']);
    expect(more).toBe(false);
  });

  it('同じ補助金を指す予定・制度・Jグランツは1行にし、人が書いた予定の書き方を使う', () => {
    const g = jgrant({ id: 'a0WfQ000003dVevUAE', title: 'GX地域共創補助金2026', end: '2026-12-14' });
    const p = program({ id: 'gx-p', name: 'GX地域共創補助金2026（2次公募）', status: 'open', deadline: '2026-12-14', link: { name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003dVevUAE' } });
    const u = update({ id: 'curated:gx', type: 'grant', deadline: '2026-12-14', links: [{ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003dVevUAE' }] });
    const index = buildWatchIndex({ updates: [u], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] });
    const { rows } = homeAgenda(
      { calendar: [cal('2026-12-14', 'GX地域共創補助金2026（2次公募）の締切', { note: 'Jグランツ ・ 正午まで', updateId: 'curated:gx' })], matters: [], programs: [p], updates: [u], jgrants: [g], index, hasUpdate: id => id === 'curated:gx' },
      TODAY
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'calendar', title: 'GX地域共創補助金2026（2次公募）の締切', href: '#updates/curated%3Agx', days: 11 });
  });

  describe('締切より前の手順の期限がある公募（持続化補助金：様式4の発行依頼は12月4日まで、締切は12月15日。実データと同じつながり）', () => {
    const JG = 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003kEuHUAU';
    const g = jgrant({ id: 'a0WfQ000003kEuHUAU', title: '小規模事業者持続化補助金（創業型）', end: '2026-12-15' });
    // 制度は、公式のページが別のサイトで、もとにしたページにJグランツのページがある
    const p = program({ id: 'jizoku-p', name: '小規模事業者持続化補助金（創業型）第4回', status: 'open', deadline: '2026-12-15', by: '中小企業庁', link: { name: '公式', url: 'https://r6.jizokukahojokin.info/sogyo/' }, sources: [{ name: 'Jグランツ', url: JG }], cutoffs: [{ date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' }] });
    const u = update({ id: 'curated:jizoku', type: 'grant', sourceId: 'curated', title: '小規模事業者持続化補助金（創業型）第4回、公募中', deadline: '2026-12-15', stage: { steps: ['予告', '公募中', '審査', '採択'], index: 1, label: '公募中' }, links: [{ name: 'Jグランツ', url: JG }] });
    const input = (): AgendaInput => ({
      calendar: [cal('2026-12-15', '小規模事業者持続化補助金（創業型）第4回の締切', { note: 'Jグランツ ・ 17時まで', updateId: 'curated:jizoku' })],
      matters: [],
      programs: [p],
      updates: [u],
      jgrants: [g],
      index: buildWatchIndex({ updates: [u], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] }),
      hasUpdate: () => true
    });

    it('前の日・その日：締切の予定の行はそのまま（日付は締切の日）。説明の前に、発行依頼の期限（制度をさがすと同じことば）', () => {
      for (const [day, days, cut] of [
        ['2026-12-03', 12, '事業支援計画書（様式4）の発行依頼は12月4日（金）まで（あと1日）'],
        ['2026-12-04', 11, '事業支援計画書（様式4）の発行依頼は、きょう12月4日（金）まで']
      ] as const) {
        const { rows } = homeAgenda(input(), day);
        expect(rows.map(r => [r.kind, r.date, r.days, r.title, r.note]), day).toEqual([['calendar', '2026-12-15', days, '小規模事業者持続化補助金（創業型）第4回の締切', `${cut} ・ Jグランツ ・ 17時まで`]]);
        expect(rows[0]?.href).toBe('#updates/curated%3Ajizoku');
      }
    });

    it('次の日：締切の予定の行に「依頼済みの人だけ」（制度をさがすと同じことば）。「受付中」とだけは言わない', () => {
      const { rows } = homeAgenda(input(), '2026-12-05');
      expect(rows.map(r => [r.kind, r.date, r.title, r.note])).toEqual([['calendar', '2026-12-15', '小規模事業者持続化補助金（創業型）第4回の締切', '依頼済みの人だけ ・ Jグランツ ・ 17時まで']]);
    });

    it('予定の無いとき：人が書いた動きの行、Jグランツの補助金の行も同じ', () => {
      const noCal = { ...input(), calendar: [] };
      // 期限まえは、動きや補助金の行より先に、制度の行（同じ補助金として1行にまとめる。日付は、動くべき日＝発行依頼の期限の日）
      expect(homeAgenda(noCal, '2026-12-03').rows.map(r => [r.kind, r.date, r.title])).toEqual([['program', '2026-12-04', '小規模事業者持続化補助金（創業型）第4回：事業支援計画書（様式4）の発行依頼の期限']]);
      expect(homeAgenda(noCal, '2026-12-05').rows.map(r => [r.kind, r.when, r.note])).toEqual([['update', '締切 12月15日（火）', '依頼済みの人だけ']]);
      const onlyGrant = { ...noCal, updates: [], index: buildWatchIndex({ updates: [], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] }) };
      expect(homeAgenda(onlyGrant, '2026-12-03').rows.map(r => [r.kind, r.date])).toEqual([['program', '2026-12-04']]);
      expect(homeAgenda(onlyGrant, '2026-12-05').rows.map(r => [r.kind, r.when, r.note])).toEqual([['grant', '締切 12月15日（火）', '依頼済みの人だけ ・ 受付中の補助金（Jグランツ）']]);
    });

    it('同じ公募でも、締切の日でない予定（説明会など）には添えない', () => {
      const other = { ...input(), calendar: [cal('2026-12-08', '持続化補助金の説明会', { updateId: 'curated:jizoku' })] };
      const row = homeAgenda(other, '2026-12-05').rows.find(r => r.title === '持続化補助金の説明会');
      expect(row?.note).toBe('');
    });

    it('ほかの回の公募（締切がちがう）は、制度のページにリンクしていても添えない（政策の動きのカードと同じ決まり：lib/updates.ts の sameRound）', () => {
      // 次の回の公募の動き（締切は2027年2月27日）。制度の公式のページ（創業型のページ）にリンクしている
      const next = update({ id: 'curated:jizoku5', type: 'grant', sourceId: 'curated', title: '小規模事業者持続化補助金（創業型）第5回、公募中', deadline: '2027-02-27', stage: u.stage, links: [{ name: '公式', url: 'https://r6.jizokukahojokin.info/sogyo/' }] });
      const two = {
        ...input(),
        calendar: [cal('2027-02-27', '小規模事業者持続化補助金（創業型）第5回の締切', { note: '17時まで', updateId: 'curated:jizoku5' })],
        updates: [u, next],
        index: buildWatchIndex({ updates: [u, next], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] })
      };
      for (const day of ['2026-12-03', '2026-12-05']) {
        const { rows } = homeAgenda(two, day);
        expect(rows.find(r => r.title === '小規模事業者持続化補助金（創業型）第5回の締切')?.note, day).toBe('17時まで');
        // 予定の無いときの、動きの行も
        const noCal = homeAgenda({ ...two, calendar: [] }, day).rows.find(r => r.title === next.title);
        expect([noCal?.when, noCal?.note], day).toEqual(['締切 2027年2月27日（土）', '']);
      }
      // 同じ回（第4回）の締切の行には、これまでどおり添える
      expect(homeAgenda(two, '2026-12-05').rows.find(r => r.title === u.title)?.note).toBe('依頼済みの人だけ');
    });
  });

  it('案件の次の節目は日付のある行のあとに。予定に案件の名前があれば、その予定が節目のこと（行を重ねず、予定から案件へ）', () => {
    const matters: Matter[] = [
      matter({ id: 'm:hosei2', title: '令和8年度 第2次補正予算', top: true, next: { at: 1, when: '日程は未公表', what: '政府案の閣議決定' } }),
      matter({ id: 'm:r9', title: '令和9年度予算', top: true, next: { at: 1, when: '例年は12月下旬', what: '政府案の閣議決定' } }),
      matter({ id: 'm:quiet', title: '動いていない案件', next: { at: 1, when: '未定', what: '何か' } })
    ];
    const { rows } = homeAgenda(base({ matters, calendar: [cal('2026-12-25', '令和9年度予算の政府案、税制改正大綱', { when: '12月下旬' })] }), TODAY, { maxUndated: 2 });
    expect(rows.map(r => [r.kind, r.title])).toEqual([
      ['calendar', '令和9年度予算の政府案、税制改正大綱'],
      ['matter', '政府案の閣議決定']
    ]);
    expect(rows[0]?.href).toBe('#watch/m%3Ar9');
    expect(rows[1]).toMatchObject({ date: null, days: null, when: '日程は未公表', note: '次の節目 ・ 令和8年度 第2次補正予算', href: '#watch/m%3Ahosei2' });
  });

  it('AIが書いた動きの題（と、その動きから名前を写した案件）の行には、AIの札の印（ai）。人が書いた行・発表元の文の行には付けない', () => {
    const ups = [
      update({ id: 'mhlw:ai', type: 'system', title: 'AIが書いた題', deadline: '2026-12-10', enriched: 'ai' }),
      update({ id: 'mhlw:plain', type: 'system', title: '発表元の題', deadline: '2026-12-11' }),
      update({ id: 'curated:hand', type: 'grant', title: '人が書いた題', deadline: '2026-12-12', enriched: 'curated' }),
      update({ id: 'm:ai', type: 'law', title: 'AIが書いた法案の題', enriched: 'ai' })
    ];
    const matters: Matter[] = [matter({ id: 'm:ai', title: 'AIが書いた法案の題', top: true, next: { at: 1, when: '日程は未公表', what: '国会に提出' } })];
    const index = buildWatchIndex({ updates: ups, jgrants: [], jgrantsAt: '', updatesAt: '', programs: [] });
    const { rows } = homeAgenda({ calendar: [], matters, programs: [], updates: ups, jgrants: [], index, hasUpdate: () => true }, TODAY, { maxAuto: 3 });
    // ai は、AIが書いた文の場所：first は題（1行目）、second は説明（2行目）の中の、その文そのもの（札はそのすぐあと）
    expect(rows.map(r => [r.title, r.note, r.ai ?? null])).toEqual([
      ['AIが書いた題', '', { first: 'AIが書いた題' }],
      ['発表元の題', '', null],
      ['人が書いた題', '', null],
      // 次の節目（人が書いた文）ではなく、2行目の案件の名前に
      ['国会に提出', '次の節目 ・ AIが書いた法案の題', { second: 'AIが書いた法案の題' }]
    ]);
  });

  it('行が多いときは、補助金は maxAuto 行まで。残りは人が書いた予定と制度で埋め、出さなかった分があれば more', () => {
    const jgrants = ['01', '02', '03', '04'].map(d => jgrant({ id: 'g' + d, end: `2026-12-${d === '01' ? '05' : d === '02' ? '06' : d === '03' ? '07' : '08'}` }));
    const calendar = ['10', '11', '12', '13', '14', '15'].map(d => cal(`2026-12-${d}`, 'C' + d));
    const { rows, more, moreGrants } = homeAgenda(base({ jgrants, calendar }), TODAY, { max: 5, maxAuto: 2 });
    expect(rows.map(r => r.kind)).toEqual(['grant', 'grant', 'calendar', 'calendar', 'calendar']);
    expect(rows.map(r => r.date)).toEqual(['2026-12-05', '2026-12-06', '2026-12-10', '2026-12-11', '2026-12-12']);
    expect(more).toBe(true);
    expect(moreGrants).toBe(true);
    const few = homeAgenda(base({ calendar: calendar.slice(0, 2) }), TODAY);
    expect(few.more).toBe(false);
    expect(few.moreGrants).toBe(false);
    expect(few.rows).toHaveLength(2);
    // 出さなかったのが予定だけなら、補助金の「もっと見る」ではない
    const cals = homeAgenda(base({ calendar }), TODAY, { max: 3 });
    expect([cals.more, cals.moreGrants]).toEqual([true, false]);
  });

  it('制度は、いま受付中のものだけ。先に済ませる手順の期限があれば、その日（動くべき日）を出し、過ぎたら出さない', () => {
    const cut = program({
      id: 'jizoku',
      name: '持続化補助金',
      status: 'open',
      deadline: '2026-12-15',
      by: '事務局',
      cutoffs: [{ date: '2026-12-04', what: '様式4の発行依頼' }]
    });
    const plain = program({ id: 'plain', name: 'ふつうの制度', status: 'open', deadline: '2026-12-20' });
    const over = program({ id: 'over', name: '締切を過ぎた制度', status: 'open', deadline: '2026-12-01' });
    const soon = program({ id: 'soon', name: 'これからの制度', status: 'soon', deadline: '2026-12-25' });
    const programs = [cut, plain, over, soon];
    const { rows } = homeAgenda(base({ programs }), TODAY);
    expect(rows.map(r => [r.title, r.date, r.days])).toEqual([
      ['持続化補助金：様式4の発行依頼の期限', '2026-12-04', 1],
      ['ふつうの制度の締切', '2026-12-20', 17]
    ]);
    // 手順の期限の行は、その日（「12月4日（金）」）と、申請の締切の日（曜日つき）
    expect(rows[0]).toMatchObject({ note: '申請の締切は12月15日（火） ・ 事務局', href: '#find/jizoku', when: '12月4日（金）' });
    // 期限の日までは出す（きょうまで）
    expect(homeAgenda(base({ programs }), '2026-12-04').rows[0]).toMatchObject({ date: '2026-12-04', days: 0 });
    // 期限を過ぎたら、締切の前でも「受付中」としては出さない
    const after = homeAgenda(base({ programs }), '2026-12-05').rows;
    expect(after.map(r => r.title)).toEqual(['ふつうの制度の締切']);
  });

  it('締切のある動き：人が書いた動きは先に残し、自動で集めた動き（意見募集など）は補助金と同じ枠に。ふだん外す発表・過ぎたものは出さない', () => {
    const updates = [
      update({ id: 'curated:boshi', sourceId: 'curated', enriched: 'curated', title: '母子健康手帳の様式改正、意見を募集中', ministry: 'こども家庭庁', deadline: '2026-12-18' }),
      update({ id: 'pubcomment:1', sourceId: 'pubcomment', title: '省令案への意見募集', ministry: '総務省', deadline: '2026-12-11' }),
      update({ id: 'pubcomment:2', sourceId: 'pubcomment', title: 'もう1つの意見募集', deadline: '2026-12-21' }),
      update({ id: 'pubcomment:old', sourceId: 'pubcomment', title: '過ぎた意見募集', deadline: '2026-12-01' }),
      update({ id: 'noise:1', sourceId: 'mof', title: '入札', noise: true, deadline: '2026-12-05' }),
      // Jグランツから集めた動きは、補助金の一覧の側から出す（ここで地域の補助金を足さない）
      update({ id: 'jgrants:local', sourceId: 'jgrants', title: '県の補助金、受付中', deadline: '2026-12-09' })
    ];
    const jgrants = [jgrant({ id: 'local', title: '県の補助金', area: '東京都', end: '2026-12-09' }), jgrant({ id: 'g1', title: '全国の補助金', end: '2026-12-30' })];
    const index = buildWatchIndex({ updates, jgrants, jgrantsAt: '', updatesAt: '', programs: [] });
    const ids = new Set(updates.map(u => u.id));
    const { rows, more, moreGrants } = homeAgenda({ calendar: [], matters: [], programs: [], updates, jgrants, index, hasUpdate: id => ids.has(id) }, TODAY, { max: 5, maxAuto: 2 });
    expect(rows.map(r => [r.kind, r.title])).toEqual([
      ['update', '省令案への意見募集'],
      ['update', '母子健康手帳の様式改正、意見を募集中'],
      ['update', 'もう1つの意見募集']
    ]);
    expect(rows[1]).toMatchObject({ note: 'こども家庭庁', href: '#updates/curated%3Aboshi', days: 15, when: '締切 12月18日（金）' });
    // 全国の補助金（12月30日）は、自動の枠（2行）からあふれた
    expect([more, moreGrants]).toEqual([true, true]);
  });
});

describe('grantCounts・isOpenGrant', () => {
  it('受付中の数（一覧と同じ：受付前のものも入れ、締切を過ぎたものは入れない）と、締切まで14日以内（きょうと、ちょうど14日後を含む。ウォッチの「締切まで14日以内」と同じ）のものの数', () => {
    const items = [
      jgrant({ id: 'a', end: '2026-12-03' }), // きょうまで
      jgrant({ id: 'b', end: '2026-12-16' }), // 13日後
      jgrant({ id: 'c', end: '2026-12-17' }), // 14日後（入れる）
      jgrant({ id: 'c2', end: '2026-12-18' }), // 15日後（入れない）
      jgrant({ id: 'd', end: null }),
      jgrant({ id: 'e', end: '2026-12-02' }), // 過ぎた
      jgrant({ id: 'f', start: '2026-12-04', end: '2026-12-10' }) // 受付前（一覧に「受付前」の札で並ぶので、数にも入れ、受付前の数として分けて言う）
    ];
    expect(grantCounts(items, TODAY)).toEqual({ open: 6, soon: 1, closing: 4 });
    // ホームの数は、「制度をさがす」の一覧・このサイトについて・さがすの数（filterJGrants の件数）と同じ
    expect(grantCounts(items, TODAY).open).toBe(filterJGrants(items, { query: '', area: '' }, TODAY).length);
    expect(NEAR_DAYS).toBe(14);
    expect(isOpenGrant({ start: null, end: null }, TODAY)).toBe(true);
    expect(isOpenGrant({ start: '2026-12-03', end: '2026-12-03' }, TODAY)).toBe(true);
  });

  it('採択のあとの手続き・練習用の窓口（procedure）は、受付中として数えず、締切と予定にも出さない', () => {
    const items = [
      jgrant({ id: 'a', end: '2026-12-10' }),
      jgrant({ id: 'p', title: '［第十回］事業再構築補助金（交付申請等）', end: '2026-12-08', procedure: true }),
      jgrant({ id: 'q', title: '申請練習用補助金【補助金の支払いはありません】', end: null, procedure: true })
    ];
    expect(grantCounts(items, TODAY)).toEqual({ open: 1, soon: 0, closing: 1 });
    expect(isOpenGrant({ start: null, end: null, procedure: true }, TODAY)).toBe(false);
    const index = buildWatchIndex({ updates: [], jgrants: items, jgrantsAt: '', updatesAt: '', programs: [] });
    const agenda = homeAgenda({ calendar: [], matters: [], programs: [], updates: [], jgrants: items, index, hasUpdate: () => false }, TODAY);
    expect(agenda.rows.map(r => r.title)).toEqual(['aの締切']);
  });
});

describe('briefHeading', () => {
  it('まとめの日がきょうなら「きょうの動き」、きのうなら「きのうの動き」、それより前はその日の名前', () => {
    expect(briefHeading('2026-12-03', TODAY)).toBe('きょうの動き');
    expect(briefHeading('2026-12-02', TODAY)).toBe('きのうの動き');
    // その日の名前は、ほかの画面の日付と同じ形（曜日つき。きょうと年がちがえば年も：lib/dates.ts の dayText）
    expect(briefHeading('2026-11-25', TODAY)).toBe('11月25日（水）の動き');
    expect(briefHeading('2025-12-31', TODAY)).toBe('2025年12月31日（水）の動き');
  });

  it('日が分からないときは「最新の動き」。先の日付は、きょうのものとして扱う', () => {
    expect(briefHeading(null, TODAY)).toBe('最新の動き');
    expect(briefHeading('', TODAY)).toBe('最新の動き');
    expect(briefHeading('11月25日', TODAY)).toBe('最新の動き');
    expect(briefHeading('2026-12-04', TODAY)).toBe('きょうの動き');
  });
});

describe('briefTitle', () => {
  it('見出しは、まとめに並ぶ動きの日で決める。みな同じ日なら、その日の言い方で、行に日は出さない', () => {
    // まとめを作ったのは12月17日でも、並ぶ動きがみな12月15日なら「きのうの動き」とは言わない（2026年12月18日に見た、実際のまとめ）
    expect(briefTitle(['2026-12-15', '2026-12-15', '2026-12-15'], '2026-12-17', '2026-12-18')).toEqual({ heading: '12月15日（火）の動き', rowDates: false });
    expect(briefTitle(['2026-12-15', '2026-12-15', '2026-12-15'], '2026-12-17', '2026-12-17')).toEqual({ heading: '12月15日（火）の動き', rowDates: false });
    expect(briefTitle(['2026-12-16', '2026-12-16'], '2026-12-17', '2026-12-17')).toEqual({ heading: 'きのうの動き', rowDates: false });
    expect(briefTitle(['2026-12-17'], '2026-12-17', '2026-12-17')).toEqual({ heading: 'きょうの動き', rowDates: false });
    expect(briefTitle(['2026-12-15'], '2026-12-17', '2027-01-26')).toEqual({ heading: '2026年12月15日（火）の動き', rowDates: false });
  });

  it('いくつかの日にまたがるときは「最新の動き」で、行ごとに動きの日を出す（「きょう」「きのう」とは言わない）', () => {
    for (const today of ['2026-12-17', '2026-12-18']) {
      const t = briefTitle(['2026-12-15', '2026-12-16', '2026-12-15'], '2026-12-17', today);
      expect(t).toEqual({ heading: '最新の動き', rowDates: true });
      expect(t.heading).not.toMatch(/きょう|きのう/);
    }
    // 日の分からない動きがあるときも、行ごとに出せる日を出す
    expect(briefTitle(['2026-12-15', ''], '2026-12-17', '2026-12-17')).toEqual({ heading: '最新の動き', rowDates: true });
    expect(briefTitle([null, undefined], '2026-12-17', '2026-12-17')).toEqual({ heading: '最新の動き', rowDates: true });
  });

  it('並ぶ動きが無いときは、まとめの日の言い方（briefHeading）', () => {
    expect(briefTitle([], '2026-12-17', '2026-12-17')).toEqual({ heading: 'きょうの動き', rowDates: false });
    expect(briefTitle([], null, '2026-12-17')).toEqual({ heading: '最新の動き', rowDates: false });
  });

  it('実際のまとめ（yukue/data/briefing.json）：見出しの日は、並ぶ動きの日のどれか。並ぶ動きの日でない日を「きょう」「きのう」と呼ばない', () => {
    const read = (path: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${path}`, import.meta.url)), 'utf8')) as unknown;
    const briefing = read(files.briefing) as { date: string; items: { id: string }[] };
    const byId = new Map((cleanUpdates(read(files.updates))?.items ?? []).map(u => [u.id, u]));
    const dates = briefing.items.map(i => byId.get(i.id)?.date ?? null);
    expect(dates.length).toBeGreaterThan(0);
    for (const today of [briefing.date, addDays(briefing.date, 1), addDays(briefing.date, 3)]) {
      const t = briefTitle(dates, briefing.date, today);
      const days = new Set(dates);
      if (days.size === 1) expect(t.heading).toBe(briefHeading(dates[0], today));
      else expect(t).toEqual({ heading: '最新の動き', rowDates: true });
      if (t.heading === 'きょうの動き') expect(dates.every(d => d === today)).toBe(true);
      if (t.heading === 'きのうの動き') expect(dates.every(d => d === addDays(today, -1))).toBe(true);
    }
  });
});

describe('briefQuestion', () => {
  it('「このまとめについて聞く」は、見出しと同じ日の言い方で聞く（古いまとめを「きょう」と呼ばない）', () => {
    expect(briefQuestion(briefHeading('2026-12-03', TODAY))).toBe('きょうの動きをまとめて教えて');
    expect(briefQuestion(briefHeading('2026-11-25', TODAY))).toBe('11月25日（水）の動きをまとめて教えて');
    expect(briefQuestion(briefHeading(null, TODAY))).toBe('最新の動きをまとめて教えて');
    expect(briefQuestion(briefHeading('2026-11-25', TODAY))).not.toContain('きょう');
  });
});

describe('実際のデータ（yukue/data）で、締切と予定', () => {
  const read = (path: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${path}`, import.meta.url)), 'utf8')) as unknown;
  const budget = read(files.budget);
  const calendar = cleanCalendar(read(files.calendar)) ?? [];
  const programs = cleanPrograms(read(files.programs)) ?? [];
  const jg = cleanJGrants(read(files.jgrants));
  const updates = cleanUpdates(read(files.updates))?.items ?? [];
  const matters = (read(files.matters) as MattersFile).items;
  const index = buildWatchIndex({ updates, jgrants: jg?.items ?? [], jgrantsAt: '', updatesAt: '', programs });
  const ids = new Set(updates.map(u => u.id));
  const input: AgendaInput = { calendar, matters, programs, updates, jgrants: jg?.items ?? [], index, hasUpdate: id => ids.has(id) };

  it('予算のデータは、帯を作れる形', () => {
    expect(isBudget(budget)).toBe(true);
    if (!isBudget(budget)) return;
    const bar = spendingBar(budget);
    expect(bar.segments).toHaveLength(budget.use.length);
    expect(bar.change?.dir).toBe(budget.fy.exact && budget.fy.exact.oku > budget.fy.exact.okuPrev ? 'up' : bar.change?.dir);
    // 出典：総額と使いみちは流れ図の「出典：」と同じ資料、増減は2つの金額をとった資料（どちらも https）
    expect(bar.sources.total?.id).toBe('mof-budget-page');
    expect(bar.sources.change?.id).toBe(budget.fy.exact?.src);
    expect(bar.sources.change?.id).toBe('mof-yosetsu');
    for (const src of [bar.sources.total, bar.sources.change]) expect(src?.url).toMatch(/^https:\/\//);
  });

  it('受付中の補助金の数は、AIのサーバーの決まり（新しく申し込む公募で、締切を過ぎていないもの）と同じ。採択のあとの手続き・練習用の窓口は、読み込んでも印が残り、数えない', () => {
    const raw = read(files.jgrants) as { items: { procedure?: unknown; end?: string | null }[] };
    const procs = raw.items.filter(g => g.procedure === true).length;
    expect(procs).toBeGreaterThan(0);
    expect(jg?.items.filter(g => g.procedure).length).toBe(procs);
    for (const today of [TODAY, '2026-12-16', '2027-01-05']) {
      // yukue/server/src/tools.ts：jgrantIsCall（!procedure）かつ jgrantNotClosed（締切が無いか、きょう以後）
      const server = raw.items.filter(g => g.procedure !== true && (!g.end || g.end >= today)).length;
      expect(grantCounts(jg?.items ?? [], today).open).toBe(server);
      expect(filterJGrants(jg?.items ?? [], { query: '', area: '' }, today)).toHaveLength(server);
    }
  });

  for (const today of [TODAY, '2026-12-16', '2027-01-05']) {
    it(`${today}：過ぎたものはなく、近い順、同じものは1行、自動で集めた締切は2行まで`, () => {
      const { rows } = homeAgenda(input, today);
      const dated = rows.filter(r => r.date);
      expect(dated.every(r => (r.date ?? '') >= today)).toBe(true);
      expect(dated.map(r => r.date)).toEqual([...dated.map(r => r.date)].sort());
      expect(new Set(rows.map(r => r.key)).size).toBe(rows.length);
      expect(rows.filter(r => r.kind === 'grant' || (r.kind === 'update' && !r.key.startsWith('up:curated:'))).length).toBeLessThanOrEqual(2);
      expect(rows.length).toBeLessThanOrEqual(7);
      expect(rows.every(r => r.href === null || r.href.startsWith('#'))).toBe(true);
      // 日付のない行は、日付のある行のあと
      const firstUndated = rows.findIndex(r => !r.date);
      expect(firstUndated === -1 || rows.slice(firstUndated).every(r => !r.date)).toBe(true);
    });
  }
});
