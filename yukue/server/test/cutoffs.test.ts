import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { deadlineHour, TOOL_BY_NAME } from '../src/tools.ts';
import { ctx, quietLog, store, tempData } from './helpers.ts';

/**
 * 締切より前に済ませる手順の期限（Program.cutoffs）。持続化補助金は、事業支援計画書（様式4）の発行依頼が12月4日まで、申請の締切が12月15日。
 * AIが期限を過ぎた制度を「受付中」「あと12日」と言わないように、道具の結果に期限と状態を入れる
 */
const { dir, cleanup } = tempData();
after(cleanup);
const file = join(dir, 'programs/curated.json');
const progs = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>[];
const jizoku = progs.find(p => p.id === 'jizoku-p');
assert.ok(jizoku);
const CUT = { date: '2026-12-04', what: '事業支援計画書（様式4）の発行依頼' };
const withCut = { ...jizoku, deadline: '2026-12-15', statusText: '受付中 ・ 2026年12月15日 17時まで', cutoffs: [CUT] };
const write = (list: unknown[]) => writeFileSync(file, JSON.stringify(list));

function find(today: string, input: Record<string, unknown> = { source: 'curated' }) {
  write(progs.map(p => (p.id === 'jizoku-p' ? withCut : p)));
  const t = TOOL_BY_NAME.get('find_programs');
  assert.ok(t);
  const r = t.run(input, ctx(store(dir), today));
  assert.ok(r.ok);
  return r.result as unknown as { curated: { total: number; items: Record<string, unknown>[] } };
}
const item = (today: string) => find(today).curated.items.find(p => p.id === 'jizoku-p') as Record<string, unknown>;

describe('締切より前の手順の期限（cutoffs）', () => {
  test('期限の前：受付中で、期限と残りの日数を締切より先に渡す', () => {
    const p = item('2026-12-03');
    assert.equal(p.openNow, true);
    assert.equal(p.status, '受付中 ・ 2026年12月15日 17時まで');
    assert.deepEqual(p.cutoffs, [{ ...CUT, passed: false, daysLeft: 1 }]);
    assert.equal(p.daysLeft, 12);
    // 期限の当日も、まだ間に合う
    assert.deepEqual(item('2026-12-04').cutoffs, [{ ...CUT, passed: false, daysLeft: 0 }]);
    assert.equal(item('2026-12-04').openNow, true);
  });

  test('期限を過ぎて締切の前：「受付中」と言わず、済ませた人だけが申請できると伝える', () => {
    const p = item('2026-12-05');
    assert.equal(p.openNow, false);
    assert.doesNotMatch(String(p.status), /受付中/);
    // 文の中の日付は「12月4日（金）」の形（docs/dates.md）
    assert.equal(p.status, '事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時までに申請できます。');
    assert.deepEqual(p.cutoffs, [{ ...CUT, passed: true }]);
    // 「いま受付中」の絞り込みには入れない
    assert.ok(!find('2026-12-05', { source: 'curated', openNow: true }).curated.items.some(x => x.id === 'jizoku-p'));
    assert.ok(find('2026-12-03', { source: 'curated', openNow: true }).curated.items.some(x => x.id === 'jizoku-p'));
  });

  test('締切を過ぎたら：データの「受付中…」の文は使わない', () => {
    for (const today of ['2026-12-16', '2027-01-10']) {
      const p = item(today);
      assert.equal(p.openNow, false);
      assert.doesNotMatch(String(p.status), /受付中/);
      // 年が変われば、年から書く
      assert.equal(p.status, `締切の${today.startsWith('2026') ? '' : '2026年'}12月15日（火）17時を過ぎました。次の受付は公式ページで確かめてください。`);
      assert.equal(p.daysLeft, undefined);
    }
    // 締切の当日：締切はまだでも、期限を過ぎているので「いま受付中」とはしない
    assert.equal(item('2026-12-15').openNow, false);
    assert.equal(item('2026-12-15').daysLeft, 0);
  });

  test('下書きのひな形があること（draftHelp）は、受付が終わった回には渡さない（画面も「下書き」の段階を出さない。無い下書きを約束しない）', () => {
    // 締切の前は、先の手順の期限を過ぎていても（すでに依頼した人は申請できる）渡す。締切の当日も
    for (const today of ['2026-12-03', '2026-12-05', '2026-12-15']) assert.equal(item(today).draftHelp, true, today);
    // 締切を過ぎたら渡さない
    for (const today of ['2026-12-16', '2027-01-10']) assert.equal(item(today).draftHelp, undefined, today);
    // データの状態が「受付終了」の回（締切の日の無い形）も渡さない
    const ended = { ...jizoku, status: 'closed', statusText: '第4回の受付は2026年12月15日 17時に終わりました（次の回は未発表）' };
    assert.ok(!('deadline' in ended) && !('cutoffs' in ended));
    write(progs.map(p => (p.id === 'jizoku-p' ? ended : p)));
    const t = TOOL_BY_NAME.get('find_programs');
    assert.ok(t);
    const r = t.run({ source: 'curated' }, ctx(store(dir), '2026-12-17'));
    assert.ok(r.ok);
    const p = (r.result as unknown as { curated: { items: Record<string, unknown>[] } }).curated.items.find(x => x.id === 'jizoku-p');
    assert.ok(p);
    assert.equal(p.openNow, false);
    assert.equal(p.draftHelp, undefined);
  });

  test('受付が終わった回には、申請の準備の画面を開かない（show_on_screen。画面の制度のカードも、かんたん応答も、その回には申請の準備をすすめない）', () => {
    const t = TOOL_BY_NAME.get('show_on_screen');
    assert.ok(t);
    const open = (list: unknown[], today: string) => {
      write(list);
      const r = t.run({ kind: 'apply', id: 'jizoku-p' }, ctx(store(dir), today));
      assert.ok(r.ok, today);
      return r.result;
    };
    const cut = progs.map(p => (p.id === 'jizoku-p' ? withCut : p));
    // 締切の前は開く（先の手順の期限を過ぎても、すでに依頼した人は申請できる）。締切の当日も
    for (const today of ['2026-12-03', '2026-12-05', '2026-12-15']) {
      const r = open(cut, today);
      assert.notEqual(r.ok, false, today);
      assert.deepEqual(r.screen, { label: '申請の準備を開く', action: { kind: 'apply', id: 'jizoku-p' } }, today);
    }
    // 締切を過ぎた・データの状態が「受付終了」：開かず、そのわけを道具の結果で伝える
    const ended = { ...jizoku, status: 'closed', statusText: '第4回の受付は2026年12月15日 17時に終わりました（次の回は未発表）' };
    const cases: [unknown[], string][] = [
      [cut, '2026-12-16'],
      [progs.map(p => (p.id === 'jizoku-p' ? ended : p)), '2026-12-17']
    ];
    for (const [list, today] of cases) {
      const r = open(list, today);
      assert.equal(r.ok, false, today);
      assert.equal(r.screen, undefined, today);
      assert.match(String(r.note), /受付が終わった回/, today);
    }
  });

  test('締切が近いものの絞り込みは、先に来る期限で数える', () => {
    // 12月3日から2日以内：期限（12月4日）が入るので出す。締切（12月15日）だけなら出ない
    assert.ok(find('2026-12-03', { source: 'curated', deadlineWithinDays: 2 }).curated.items.some(x => x.id === 'jizoku-p'));
    // 期限を過ぎたあとは、締切で数える
    assert.ok(!find('2026-12-05', { source: 'curated', deadlineWithinDays: 2 }).curated.items.some(x => x.id === 'jizoku-p'));
    assert.ok(find('2026-12-05', { source: 'curated', deadlineWithinDays: 10 }).curated.items.some(x => x.id === 'jizoku-p'));
  });

  test('読めない期限がある制度は出さない（ほかの制度は出す）', () => {
    const bad: unknown[] = [
      'x',
      [{ date: '2026-02-30', what: '依頼' }],
      [{ date: '2026-12-04', what: ' ' }],
      [{ date: '2026-12-16', what: '依頼' }],
      [CUT, { date: '2026/12/04', what: '依頼' }]
    ];
    for (const cutoffs of bad) {
      write(progs.map(p => (p.id === 'jizoku-p' ? { ...withCut, cutoffs } : p)));
      const log = quietLog();
      const curated = store(dir, log).curated() ?? [];
      const ids = curated.map(x => x.item.id);
      assert.ok(!ids.includes('jizoku-p'), JSON.stringify(cutoffs));
      assert.ok(ids.includes('jidou'));
      assert.ok(log.lines.some(l => l.includes('とばしました')));
    }
  });
});

describe('締切の時刻（「15時まで」）', () => {
  const DAY = '2026-12-25';
  const timed = { ...jizoku, deadline: DAY, statusText: '受付中 ・ 2026年12月25日 15時まで' };
  const at = (hm: string): number => Date.parse(`${DAY}T${hm}:00+09:00`);
  const ask = (name: string, input: unknown, prog: unknown, now?: number) => {
    write(progs.map(p => (p.id === 'jizoku-p' ? prog : p)));
    const t = TOOL_BY_NAME.get(name);
    assert.ok(t);
    return t.run(input, { ...ctx(store(dir), DAY), ...(now == null ? {} : { now }) });
  };
  const one = (prog: unknown, now?: number) => {
    const r = ask('find_programs', { source: 'curated' }, prog, now);
    assert.ok(r.ok);
    return (r.result as unknown as { curated: { items: Record<string, unknown>[] } }).curated.items.find(p => p.id === 'jizoku-p') as Record<string, unknown>;
  };

  test('時刻の前は受付中で、過ぎたら、その日のうちから、受付中とも、あと何日とも言わない', () => {
    const before = one(timed, at('14:59'));
    assert.deepEqual([before.openNow, before.daysLeft, before.status, before.draftHelp], [true, 0, timed.statusText, true]);
    const after = one(timed, at('15:00'));
    assert.deepEqual([after.openNow, after.daysLeft, after.draftHelp], [false, undefined, undefined]);
    assert.equal(after.status, '締切の12月25日（金）15時を過ぎました。次の受付は公式ページで確かめてください。');
    assert.equal(after.deadline, DAY);
  });

  test('過ぎたら「いま受付中」「締切が何日以内」の絞り込みに入れず、申請の準備も開かない', () => {
    for (const q of [{ source: 'curated', openNow: true }, { source: 'curated', deadlineWithinDays: 3 }]) {
      const has = (now: number) => {
        const r = ask('find_programs', q, timed, now);
        assert.ok(r.ok);
        return (r.result as unknown as { curated: { items: Record<string, unknown>[] } }).curated.items.some(p => p.id === 'jizoku-p');
      };
      assert.deepEqual([has(at('14:59')), has(at('15:00'))], [true, false], JSON.stringify(q));
    }
    const screen = (now: number) => {
      const r = ask('show_on_screen', { kind: 'apply', id: 'jizoku-p' }, timed, now);
      return r.ok && r.result.ok;
    };
    assert.deepEqual([screen(at('14:59')), screen(at('15:00'))], [true, false]);
  });

  test('時刻の書かれていない締切・時刻を渡さないときは、その日の終わりまで', () => {
    assert.equal(one({ ...timed, statusText: '受付中 ・ 2026年12月25日まで' }, at('23:59')).openNow, true);
    assert.equal(one(timed).openNow, true);
    // 30分・24時
    assert.equal(one({ ...timed, statusText: '受付中 ・ 2026年12月25日 15時30分まで' }, at('15:29')).openNow, true);
    assert.equal(one({ ...timed, statusText: '受付中 ・ 2026年12月25日 15時30分まで' }, at('15:30')).openNow, false);
    assert.equal(one({ ...timed, statusText: '受付中 ・ 2026年12月25日 24時まで' }, at('23:59')).openNow, true);
  });
});

describe('同じ公募の制度の締切の時刻と手順の期限を、動き・補助金・案件・さがす・予定も読む（画面と同じ決まり。web/src/lib/callProgram.ts）', () => {
  // 2026-12-15 の収集データの形（持続化補助金 創業型 第4回）：制度の公式のページは事務局で、Jグランツのページは、もとにしたページに1つだけ出てくる
  const DAY = '2026-12-15';
  const GRANT = 'a0WfQ000003kEuHUAU';
  const GRANT_URL = `https://www.jgrants-portal.go.jp/subsidy/${GRANT}`;
  const round = {
    ...jizoku,
    deadline: DAY,
    statusText: '受付中 ・ 2026年12月15日 17時まで（商工会・商工会議所の書類の依頼は2026年12月4日まで）',
    link: { name: '商工会議所地区 事務局', url: 'https://r6.jizokukahojokin.info/sogyo/' },
    sources: [{ name: '公募要領', url: 'https://r6.jizokukahojokin.info/sogyo/doc/r6_koubover9_sogyo4.pdf' }, { name: 'Jグランツ', url: GRANT_URL }]
  };
  const grant = { id: GRANT, title: '小規模事業者持続化補助金＜創業型＞ 第4回受付締切', area: '全国', maxAmount: 2000000, start: '2026-11-05', end: DAY, employees: '20名以下', url: GRANT_URL };
  const ms = (day: string, hms: string): number => Date.parse(`${day}T${hms}+09:00`);
  type Item = Record<string, unknown> & { id: string };

  /** その時刻の、どの道具の答えにもある同じ公募の状態 */
  function all(prog: unknown, now: number | undefined, today = DAY) {
    const { dir: d, cleanup: done } = tempData();
    try {
      const edit = (rel: string, f: (o: any) => void) => {
        const o = JSON.parse(readFileSync(join(d, rel), 'utf8'));
        f(o);
        writeFileSync(join(d, rel), JSON.stringify(o));
      };
      writeFileSync(join(d, 'programs/curated.json'), JSON.stringify(progs.map(p => (p.id === 'jizoku-p' ? prog : p))));
      edit('programs/jgrants.json', o => o.items.push(grant));
      edit('matters.json', o => o.items.push({ ...o.items[0], id: 'm:jizoku', title: '小規模事業者持続化補助金の案件', type: 'grant', steps: ['予告', '公募中', '審査', '採択'], cur: 1, events: [], updateIds: ['curated:jizoku'] }));
      // 締切を記録していない府省のページの知らせ（同じ件の知らせのリンクが、締切のある項目を指す）
      edit('updates/latest.json', o => {
        const { deadline: _, ...own } = o.items.find((u: Item) => u.id === 'curated:jizoku');
        o.items.push({ ...own, id: 'chusho:jizoku', links: [{ name: '中小企業庁', url: 'https://www.chusho.meti.go.jp/x.html' }, { name: `Jグランツ（同じ件の知らせ）`, url: own.links[0].url }] });
      });
      const c = { ...ctx(store(d), today), ...(now == null ? {} : { now }) };
      const call = (name: string, input: unknown): any => {
        const r = TOOL_BY_NAME.get(name)?.run(input, c);
        assert.ok(r?.ok, name);
        return r.result;
      };
      const pick = (x: any) => ({ status: x.status, openNow: x.openNow, daysLeft: x.daysLeft, ...(x.deadlineTime ? { deadlineTime: x.deadlineTime } : {}) });
      const at = (list: Item[], id: string) => list.find(x => x.id === id);
      const s = call('search', { query: '持続化', limit: 10 }).groups;
      const lent = call('get_update', { id: 'chusho:jizoku' });
      assert.deepEqual([lent.deadline, lent.deadlineNote], [DAY, '締切の日は、同じ件を知らせているJグランツの記録です。']);
      const ups = [lent, call('get_update', { id: 'curated:jizoku' }), at(call('list_updates', { query: '持続化' }).items, 'curated:jizoku'), at(s.updates.items, 'curated:jizoku')].map(pick);
      const ms2 = [call('get_matter', { id: 'm:jizoku' }), at(call('list_matters', {}).items, 'm:jizoku'), at(s.matters.items, 'm:jizoku')].map(pick);
      for (const x of [...ups, ...ms2]) assert.deepEqual(x, ups[0]);
      const grants = [at(call('find_programs', { source: 'jgrants' }).jgrants.items, GRANT), at(s.programs.items, GRANT)] as any[];
      assert.deepEqual([grants[0].status, grants[0].openNow], [grants[1].status, grants[1].openNow]);
      return {
        update: ups[0]!,
        grant: { status: grants[0].status, openNow: grants[0].openNow, endTime: grants[0].endTime },
        program: (at(s.programs.items, 'jizoku-p') as any).openNow,
        openList: call('find_programs', { source: 'jgrants', openNow: true }).jgrants.items.some((x: Item) => x.id === GRANT),
        soonList: call('find_programs', { source: 'jgrants', deadlineWithinDays: 3 }).jgrants.items.some((x: Item) => x.id === GRANT),
        calendar: call('get_calendar', { days: 5 }).items.some((x: any) => x.update?.id === 'curated:jizoku')
      };
    } finally {
      done();
    }
  }

  test('時刻の1秒前は受付中、時刻からは終了（残りの日数は言わない）', () => {
    const before = all(round, ms(DAY, '16:59:59'));
    assert.deepEqual(before.update, { status: '公募中', openNow: true, daysLeft: 0, deadlineTime: '17時' });
    assert.deepEqual(before.grant, { status: '受付中', openNow: true, endTime: '17時' });
    assert.deepEqual([before.program, before.openList, before.soonList, before.calendar], [true, true, true, true]);
    for (const hms of ['17:00:00', '23:59:59']) {
      const after = all(round, ms(DAY, hms));
      assert.deepEqual(after.update, { status: '公募は終了', openNow: false, daysLeft: undefined, deadlineTime: '17時' }, hms);
      assert.deepEqual(after.grant, { status: '締切済み', openNow: false, endTime: '17時' }, hms);
      assert.deepEqual([after.program, after.openList, after.soonList, after.calendar], [false, false, false, false], hms);
    }
  });

  test('前の日は、同じ時刻を過ぎていても受付中', () => {
    const r = all(round, ms('2026-12-14', '23:59:59'), '2026-12-14');
    assert.deepEqual(r.update, { status: '公募中', openNow: true, daysLeft: 1, deadlineTime: '17時' });
    assert.deepEqual([r.grant.openNow, r.program, r.openList, r.soonList, r.calendar], [true, true, true, true, true]);
  });

  test('先に済ませる手順の期限を過ぎたら、どの答えも、制度と同じことばで、すでに依頼した人だけと言う', () => {
    const held = '事業支援計画書（様式4）の発行依頼は12月4日（金）で締め切られました。すでに依頼した人だけが、12月15日（火）17時までに申請できます。';
    const r = all({ ...round, cutoffs: [CUT] }, ms(DAY, '14:00:00'));
    assert.deepEqual(r.update, { status: held, openNow: false, daysLeft: 0, deadlineTime: '17時' });
    assert.deepEqual([r.grant.status, r.grant.openNow, r.program, r.openList, r.soonList, r.calendar], [held, false, false, false, true, true]);
    // 期限の当日は、まだ間に合う
    assert.equal(all({ ...round, cutoffs: [CUT] }, ms('2026-12-04', '20:00:00'), '2026-12-04').update.openNow, true);
  });

  test('締切の日がちがう回の制度・時刻を渡さないとき・時刻の無い制度は、日付だけで決める', () => {
    for (const [prog, now] of [[{ ...round, deadline: '2026-12-16' }, ms(DAY, '18:00:00')], [round, undefined], [{ ...round, statusText: '受付中 ・ 2026年12月15日まで' }, ms(DAY, '18:00:00')]] as const) {
      const r = all(prog, now);
      assert.deepEqual([r.update.status, r.update.openNow, r.grant.openNow, r.openList, r.calendar], ['公募中', true, true, true, true]);
    }
  });
});

describe('締切の時刻の読み方', () => {
  const CASES: readonly (readonly [string, string])[] = [
    ['17時まで', '17時'], ['17時00分まで', '17時'], ['17時30分まで', '17時30分'], ['24時まで', '24時'], ['0時まで', '0時'], ['１７時まで', '17時'],
    ['17:00まで', '17時'], ['17：30まで', '17時30分'], ['17時必着', '17時'], ['17時（必着）', '17時'], ['17時半まで', '17時30分'],
    ['正午まで', '12時'], ['午後5時まで', '17時'], ['午後 5時30分まで', '17時30分'], ['午前10時まで', '10時'], ['午後17時まで', '17時'],
    // 昼の12時か夜の12時か決められない書き方は、遅いほうに読む（早く閉じない）
    ['午後12時まで', '24時'],
    ['10時から17時まで', '17時'], ['12時までに登録、17時まで', '17時'],
    // 読めない・決められない書き方は、時刻なし（その日の終わりまで受付中）
    ['夕方5時まで', ''], ['PM5:00まで', ''], ['25時まで', ''], ['17時から', ''], ['午前15時まで', ''], ['まで', '']
  ];
  test('ことばより早く閉じない。画面（web/src/lib/find.ts の deadlineTime）と同じに読む', async () => {
    const { deadlineTime } = (await import(['../../web/src/lib', 'find.ts'].join('/'))) as { deadlineTime: (p: { statusText: string }) => string };
    for (const [words, want] of CASES) {
      const statusText = `受付中 ・ 2026年12月25日 ${words}`;
      const got = deadlineHour({ deadline: '2026-12-25', statusText });
      assert.equal(got?.text ?? '', want, words);
      assert.equal(deadlineTime({ statusText }), want, `画面：${words}`);
    }
    assert.equal(deadlineHour({ deadline: '2026-12-25', statusText: '2026年12月25日 午後5時まで' })?.at, Date.parse('2026-12-25T17:00:00+09:00'));
  });
});
