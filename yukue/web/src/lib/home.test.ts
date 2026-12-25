import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import files from '../data/files.json';
import { cleanCalendar, cleanJGrants, cleanPrograms, cleanUpdates } from '../data/load.ts';
import { jgrant, matter, program, update } from '../test/fixtures.ts';
import type { Briefing, CalendarEntry, Matter, MattersFile, SourceStatus } from '../types.ts';
import { briefHeading, briefQuestion, briefTitle, grantCounts, homeAgenda, projectsFigure, shareText, type AgendaInput } from './home.ts';
import { addDays } from '../test/days.ts';
import { buildWatchIndex, NEAR_DAYS } from './watch.ts';
import { homeNews } from './homeNews.ts';
import { filterJGrants } from './jgrants.ts';

const TODAY = '2026-12-03';

it('shareText：割合の書き方', () => {
  expect(shareText(0.3193)).toBe('32%');
  expect(shareText(0.0183)).toBe('2%');
  expect(shareText(0.004)).toBe('1%未満');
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
    const index = buildWatchIndex({ updates: [], jgrants: [], jgrantsAt: '', updatesAt: '', programs: over.programs ?? [] });
    return { calendar: [], matters: [], programs: [], updates: [], index, hasUpdate: () => false, ...over };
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

  it('日付が目安の予定は、その時期が終わるまで、先の日付の前に置く（並べ替えのための日を過ぎても、過ぎたことにしない）', () => {
    const calendar = [cal('2026-12-25', '政府案', { when: '12月下旬' }), cal('2026-12-25', '決まった日の会議', { when: '12.25 金' }), cal('2026-12-30', '年末の締切')];
    const on = (day: string): string[] => homeAgenda(base({ calendar }), day).rows.map(r => r.title);
    expect(on('2026-12-25')).toEqual(['政府案', '決まった日の会議', '年末の締切']);
    for (const day of ['2026-12-26', '2026-12-30']) expect(on(day), day).toEqual(['政府案', '年末の締切']);
    expect(homeAgenda(base({ calendar }), '2026-12-28').rows[0]).toMatchObject({ when: '12月下旬', days: null });
    expect(on('2026-12-31')).toEqual(['政府案']);
    expect(on('2027-01-01')).toEqual([]);
  });

  it('制度の締切（受付中だけ）を入れ、金額と対象を引くための制度の id と、「締切をウォッチ」のキーを渡す', () => {
    const programs = [
      program({ id: 'p-open', name: '開いている制度', status: 'open', deadline: '2026-12-25', by: '中小企業庁' }),
      program({ id: 'p-closed', name: '終わった制度', status: 'closed', deadline: '2026-12-20' }),
      program({ id: 'p-past', name: '締切の過ぎた制度', status: 'open', deadline: '2026-12-01' })
    ];
    const { rows } = homeAgenda(base({ programs }), TODAY);
    expect(rows.map(r => [r.kind, r.title, r.note])).toEqual([
      ['program', '開いている制度の締切', '中小企業庁']
    ]);
    // 締切の行の日付は、ほかの画面の締切と同じ形（「締切 12月25日（金）」。残りの日数は行の左の数）
    expect(rows[0]).toMatchObject({ when: '締切 12月25日（金）', href: '#find/p-open', program: 'p-open', dkey: 'prog:p-open' });
  });

  it('同じ補助金を指す予定・制度・Jグランツは1行にし、人が書いた予定の書き方を使う', () => {
    const g = jgrant({ id: 'a0WfQ000003dVevUAE', title: 'GX地域共創補助金2026', end: '2026-12-14' });
    const p = program({ id: 'gx-p', name: 'GX地域共創補助金2026（2次公募）', status: 'open', deadline: '2026-12-14', link: { name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003dVevUAE' } });
    const u = update({ id: 'curated:gx', type: 'grant', deadline: '2026-12-14', links: [{ name: 'Jグランツ', url: 'https://www.jgrants-portal.go.jp/subsidy/a0WfQ000003dVevUAE' }] });
    const index = buildWatchIndex({ updates: [u], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] });
    const { rows } = homeAgenda(
      { calendar: [cal('2026-12-14', 'GX地域共創補助金2026（2次公募）の締切', { note: 'Jグランツ ・ 正午まで', updateId: 'curated:gx' })], matters: [], programs: [p], updates: [u], index, hasUpdate: id => id === 'curated:gx' },
      TODAY
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'calendar', title: 'GX地域共創補助金2026（2次公募）の締切', href: '#updates/curated%3Agx', days: 11 });
  });

  it('予定の指す公募が、締切の時刻を過ぎたら、その日のうちから出さない（時刻は、公募の記録か、同じ公募の制度から）', () => {
    const u = update({ id: 'jgrants:x', type: 'grant', title: '「試しの補助金」の公募', deadline: TODAY, deadlineTime: '12:00', stage: { steps: ['公募中', '採択'], index: 0, label: '公募中' } });
    const rows = (item: typeof u, today = TODAY) =>
      homeAgenda({ calendar: [cal(TODAY, '試しの補助金の締切', { updateId: u.id })], matters: [], programs: [], updates: [item], index: buildWatchIndex({ updates: [item], jgrants: [], jgrantsAt: '', updatesAt: '', programs: [] }), hasUpdate: () => true }, today).rows.map(r => r.kind);
    expect(rows(u)).toEqual(['calendar']);
    expect(rows({ ...u, timeUp: true })).toEqual([]);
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

    it('予定の無いとき：人が書いた動きの行も同じ', () => {
      const noCal = { ...input(), calendar: [] };
      // 期限まえは、動きや補助金の行より先に、制度の行（同じ補助金として1行にまとめる。日付は、動くべき日＝発行依頼の期限の日）
      expect(homeAgenda(noCal, '2026-12-03').rows.map(r => [r.kind, r.date, r.title])).toEqual([['program', '2026-12-04', '小規模事業者持続化補助金（創業型）第4回：事業支援計画書（様式4）の発行依頼の期限']]);
      expect(homeAgenda(noCal, '2026-12-05').rows.map(r => [r.kind, r.when, r.note])).toEqual([['update', '締切 12月15日（火）', '依頼済みの人だけ']]);
      const onlyGrant = { ...noCal, updates: [], index: buildWatchIndex({ updates: [], jgrants: [g], jgrantsAt: '', updatesAt: '', programs: [p] }) };
      expect(homeAgenda(onlyGrant, '2026-12-03').rows.map(r => [r.kind, r.date])).toEqual([['program', '2026-12-04']]);
      expect(homeAgenda(onlyGrant, '2026-12-05').rows).toEqual([]);
    });

    it('すぐ上の帯に出ている補助金（skip）は出さない。ただし、締切より前の手順の期限は、帯に出ないので出す', () => {
      const band = { skip: (key: string) => key === `jg:${g.id}` };
      const noCal = { ...input(), calendar: [] };
      expect(homeAgenda(noCal, '2026-12-03', band).rows.map(r => [r.kind, r.date])).toEqual([['program', '2026-12-04']]);
      expect(homeAgenda(noCal, '2026-12-05', band)).toEqual({ rows: [], more: false });
      expect(homeAgenda(input(), '2026-12-05', band).rows).toEqual([]);
    });

    it('同じ公募でも、締切の日でない予定（説明会など）には添えない', () => {
      const other = { ...input(), calendar: [cal('2026-12-08', '持続化補助金の説明会', { updateId: 'curated:jizoku' })] };
      const row = homeAgenda(other, '2026-12-05').rows.find(r => r.title === '持続化補助金の説明会');
      expect(row?.note).toBe('');
    });

    it('ほかの回の公募（締切がちがう）は、制度のページにリンクしていても添えない（政策の動きの行と同じ決まり：lib/updates.ts の sameRound）', () => {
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

  it('目安の時期（「例年は12月下旬」）を過ぎた節目は、これからの予定として出さない', () => {
    const matters: Matter[] = [matter({ id: 'm:r9', title: '令和9年度予算', top: true, next: { at: 1, when: '例年は12月下旬', until: '2026-12-31', what: '政府案の閣議決定' } })];
    expect(homeAgenda(base({ matters }), '2026-12-31').rows.map(r => r.title)).toEqual(['政府案の閣議決定']);
    expect(homeAgenda(base({ matters }), '2027-01-01')).toEqual({ rows: [], more: false });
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
    const { rows } = homeAgenda({ calendar: [], matters, programs: [], updates: ups, index, hasUpdate: () => true }, TODAY, { maxAuto: 3 });
    // ai は、AIが書いた文の場所：first は題（1行目）、second は説明（2行目）の中の、その文そのもの（札はそのすぐあと）
    expect(rows.map(r => [r.title, r.note, r.ai ?? null])).toEqual([
      ['AIが書いた題', '', { first: 'AIが書いた題' }],
      ['発表元の題', '', null],
      ['人が書いた題', '', null],
      // 次の節目（人が書いた文）ではなく、2行目の案件の名前に
      ['国会に提出', '次の節目 ・ AIが書いた法案の題', { second: 'AIが書いた法案の題' }]
    ]);
  });

  it('行が多いときは、自動で集めた動きは maxAuto 行まで。残りは人が書いた予定と制度で埋め、出さなかった分があれば more', () => {
    const updates = ['05', '06', '07', '08'].map(d => update({ id: 'pc:' + d, sourceId: 'pubcomment', deadline: `2026-12-${d}` }));
    const calendar = ['10', '11', '12', '13', '14', '15'].map(d => cal(`2026-12-${d}`, 'C' + d));
    const { rows, more } = homeAgenda(base({ updates, calendar }), TODAY, { max: 5, maxAuto: 2 });
    expect(rows.map(r => r.kind)).toEqual(['update', 'update', 'calendar', 'calendar', 'calendar']);
    expect(rows.map(r => r.date)).toEqual(['2026-12-05', '2026-12-06', '2026-12-10', '2026-12-11', '2026-12-12']);
    expect(more).toBe(true);
    const few = homeAgenda(base({ calendar: calendar.slice(0, 2) }), TODAY);
    expect(few.more).toBe(false);
    expect(few.rows).toHaveLength(2);
    expect(homeAgenda(base({ calendar }), TODAY, { max: 3 }).more).toBe(true);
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

  it('締切のある動き：人が書いた動きは先に残し、自動で集めた動き（意見募集など）は maxAuto 行まで。ふだん外す発表・過ぎたもの・Jグランツの動きは出さない', () => {
    const updates = [
      update({ id: 'curated:boshi', sourceId: 'curated', enriched: 'curated', title: '母子健康手帳の様式改正、意見を募集中', ministry: 'こども家庭庁', deadline: '2026-12-18' }),
      update({ id: 'pubcomment:1', sourceId: 'pubcomment', title: '省令案への意見募集', ministry: '総務省', deadline: '2026-12-11' }),
      update({ id: 'pubcomment:2', sourceId: 'pubcomment', title: 'もう1つの意見募集', deadline: '2026-12-21' }),
      update({ id: 'pubcomment:old', sourceId: 'pubcomment', title: '過ぎた意見募集', deadline: '2026-12-01' }),
      update({ id: 'noise:1', sourceId: 'mof', title: '入札', noise: true, deadline: '2026-12-05' }),
      // Jグランツから集めた動きは、補助金の帯に出る
      update({ id: 'jgrants:local', sourceId: 'jgrants', title: '県の補助金、受付中', deadline: '2026-12-09' })
    ];
    const jgrants = [jgrant({ id: 'local', title: '県の補助金', area: '東京都', end: '2026-12-09' })];
    const index = buildWatchIndex({ updates, jgrants, jgrantsAt: '', updatesAt: '', programs: [] });
    const ids = new Set(updates.map(u => u.id));
    const { rows, more } = homeAgenda({ calendar: [], matters: [], programs: [], updates, index, hasUpdate: id => ids.has(id) }, TODAY, { max: 5, maxAuto: 2 });
    expect(rows.map(r => [r.kind, r.title])).toEqual([
      ['update', '省令案への意見募集'],
      ['update', '母子健康手帳の様式改正、意見を募集中'],
      ['update', 'もう1つの意見募集']
    ]);
    expect(rows[1]).toMatchObject({ note: 'こども家庭庁', href: '#updates/curated%3Aboshi', days: 15, when: '締切 12月18日（金）' });
    expect(more).toBe(false);
  });
});

describe('grantCounts', () => {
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
  });

  it('新しい申請を受け付けていない窓口（procedure）は、受付中として数えない', () => {
    const items = [
      jgrant({ id: 'a', end: '2026-12-10' }),
      jgrant({ id: 'p', title: '［第十回］事業再構築補助金（交付申請等）', end: '2026-12-08', procedure: true }),
      jgrant({ id: 'q', title: '申請練習用補助金【補助金の支払いはありません】', end: null, procedure: true })
    ];
    expect(grantCounts(items, TODAY)).toEqual({ open: 1, soon: 0, closing: 1 });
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
  it('並ぶ動きがみな同じ日なら、その日の言い方（まとめを作った日ではない）', () => {
    // まとめを作ったのは12月17日でも、並ぶ動きがみな12月15日なら「きのうの動き」とは言わない（2026年12月18日に見た、実際のまとめ）
    expect(briefTitle(['2026-12-15', '2026-12-15', '2026-12-15'], '2026-12-17', '2026-12-18')).toBe('12月15日（火）の動き');
    expect(briefTitle(['2026-12-15', '2026-12-15', '2026-12-15'], '2026-12-17', '2026-12-17')).toBe('12月15日（火）の動き');
    expect(briefTitle(['2026-12-16', '2026-12-16'], '2026-12-17', '2026-12-17')).toBe('きのうの動き');
    expect(briefTitle(['2026-12-17'], '2026-12-17', '2026-12-17')).toBe('きょうの動き');
    expect(briefTitle(['2026-12-15'], '2026-12-17', '2027-01-26')).toBe('2026年12月15日（火）の動き');
  });

  it('いくつかの日にまたがる・日の分からない動きがあるときは「最新の動き」（「きょう」「きのう」とは言わない）', () => {
    for (const today of ['2026-12-17', '2026-12-18']) expect(briefTitle(['2026-12-15', '2026-12-16', '2026-12-15'], '2026-12-17', today)).toBe('最新の動き');
    expect(briefTitle(['2026-12-15', ''], '2026-12-17', '2026-12-17')).toBe('最新の動き');
    expect(briefTitle([null, undefined], '2026-12-17', '2026-12-17')).toBe('最新の動き');
  });

  it('並ぶ動きが無いときは、まとめの日の言い方（briefHeading）', () => {
    expect(briefTitle([], '2026-12-17', '2026-12-17')).toBe('きょうの動き');
    expect(briefTitle([], null, '2026-12-17')).toBe('最新の動き');
  });

  it('実際のデータ（yukue/data）でホームに並ぶ動き：「きょう」「きのう」と呼ぶのは、並ぶ動きがみなその日のときだけ', () => {
    const read = (path: string): unknown => JSON.parse(readFileSync(fileURLToPath(new URL(`../../../data/${path}`, import.meta.url)), 'utf8')) as unknown;
    const briefing = read(files.briefing) as Briefing;
    const updates = cleanUpdates(read(files.updates))?.items ?? [];
    for (const today of [briefing.date, addDays(briefing.date, 1), addDays(briefing.date, 3)]) {
      const dates = homeNews(briefing, updates, today).rows.map(r => r.update.date);
      expect(dates.length).toBeGreaterThan(0);
      const t = briefTitle(dates, briefing.date, today);
      expect(t).toBe(new Set(dates).size === 1 ? briefHeading(dates[0], today) : '最新の動き');
      if (t === 'きょうの動き') expect(dates.every(d => d === today)).toBe(true);
      if (t === 'きのうの動き') expect(dates.every(d => d === addDays(today, -1))).toBe(true);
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
  const calendar = cleanCalendar(read(files.calendar)) ?? [];
  const programs = cleanPrograms(read(files.programs)) ?? [];
  const jg = cleanJGrants(read(files.jgrants));
  const updates = cleanUpdates(read(files.updates))?.items ?? [];
  const matters = (read(files.matters) as MattersFile).items;
  const index = buildWatchIndex({ updates, jgrants: jg?.items ?? [], jgrantsAt: '', updatesAt: '', programs });
  const ids = new Set(updates.map(u => u.id));
  const input: AgendaInput = { calendar, matters, programs, updates, index, hasUpdate: id => ids.has(id) };
  /** 自動で集めた動きの行か（人が書いた動きと、人が手を入れた動きは、先に残すほう） */
  const byHand = new Set(updates.filter(u => u.sourceId === 'curated' || u.enriched === 'curated').map(u => `up:${u.id}`));
  const isAuto = (key: string): boolean => key.startsWith('up:') && !byHand.has(key);

  it('受付中の補助金の数は、AIのサーバーの決まり（新しく申し込む公募で、締切を過ぎていないもの）と同じ。新しい申請を受け付けていない窓口は、読み込んでも印が残り、数えない', () => {
    const file = read(files.jgrants) as { items: { procedure?: unknown; end?: string | null }[] };
    // 手続きの窓口が1つも無い日のデータでも確かめられるように、1件足す（id は「syn」で、名前は「確かめ用：」で始める）
    const raw = { ...file, items: [...file.items, { id: 'syn-procedure', title: '確かめ用：交付申請', area: '全国', url: 'https://www.jgrants-portal.go.jp/subsidy/syn', start: null, end: null, procedure: true }] };
    const jg = cleanJGrants(raw);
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
      expect(rows.filter(r => r.kind === 'update' && isAuto(r.key)).length).toBeLessThanOrEqual(2);
      expect(rows.length).toBeLessThanOrEqual(7);
      expect(rows.every(r => r.href === null || r.href.startsWith('#'))).toBe(true);
      // 日付のない行は、日付のある行のあと
      const firstUndated = rows.findIndex(r => !r.date);
      expect(firstUndated === -1 || rows.slice(firstUndated).every(r => !r.date)).toBe(true);
    });
  }
});
