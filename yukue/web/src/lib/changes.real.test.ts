import { describe, expect, it } from 'vitest';
import { hasPassed, sessionOf } from '../../../shared/session.ts';
import { addDays } from '../test/days.ts';
import { data, lastDay, model, today } from '../test/realData.ts';
import type { Matter } from '../types.ts';
import { billTrack, changesPage, currentBills, draftTrack, idOfKey, keyFor, talkView, toFace, type ChangesPage } from './changes.ts';
import { dayParts } from './dates.ts';
import { matterStop } from './updates.ts';

/**
 * 実際のデータ（yukue/data）で、「政策の動き」のページの中身が、どの日に開いても成り立つこと。
 * データは毎日変わるので、件数・題・日付そのものは書かない
 */
const DAYS = [today, lastDay, addDays(lastDay, 1), addDays(lastDay, 15), addDays(lastDay, 60), addDays(lastDay, 91), addDays(lastDay, 200), addDays(lastDay, 600)];
const pages: [string, ChangesPage][] = DAYS.map(d => [d, changesPage(model, d)]);
const bills = model.matters.filter(m => m.origin === 'bill');
const linesOf = (p: ChangesPage) => [...p.laws.groups.flatMap(g => g.lines), ...p.drafts.lines, ...p.undecided.lines, ...p.undecided.stopped, ...p.main];
const rowsOf = (p: ChangesPage) => [...p.laws.rows, ...p.drafts.rows, ...p.undecided.rows];

describe('「政策の動き」のページ（実際のデータ）', () => {
  it('1つの行は、1回だけ出る。行の名前から、その動きに戻れる', () => {
    for (const [day, p] of pages) {
      const keys = [...rowsOf(p), ...linesOf(p)].map(x => x.key);
      expect(new Set(keys).size, day).toBe(keys.length);
      for (const key of keys) expect(model.upById.has(idOfKey(key)) || model.matters.some(m => m.id === key), key).toBe(true);
    }
  });

  it('いちばん新しい国会の法律は、1本も抜かない。できなかった案も、同じ国会のものを全部', () => {
    const [, p] = pages.at(1)!;
    const inPage = new Set([...rowsOf(p), ...linesOf(p)].map(x => x.m?.id));
    const noOf = (m: Matter): number => sessionOf(m, data.matters.sessions) ?? 0;
    const newest = Math.max(0, ...bills.filter(hasPassed).map(noOf));
    for (const m of bills) if (hasPassed(m) && noOf(m) === newest) expect(inPage.has(m.id), m.title).toBe(true);
    // できなかった案（いちばん新しい国会）と、まだ話し合っている案（どの国会に出たものでも）も
    const last = Math.max(0, ...bills.map(noOf));
    for (const m of bills) if (!hasPassed(m) && (noOf(m) === last || !matterStop(m))) expect(inPage.has(m.id), m.title).toBe(true);
    expect(p.laws.n).toBeGreaterThanOrEqual(new Set(p.laws.rows.map(r => r.m?.id)).size);
  });

  it('ホームの「法案のゆくえ」が数える法案（currentBills）は、どれもこのページにある。ページにあってホームが数えないのは、前の国会の法律だけ', () => {
    const [, p] = pages.at(1)!;
    const inPage = new Set([...rowsOf(p), ...linesOf(p)].flatMap(x => (x.m?.origin === 'bill' ? [x.m.id] : [])));
    const home = new Set(currentBills(model.matters, data.matters.sessions).map(m => m.id));
    expect([...home].filter(id => !inPage.has(id))).toEqual([]);
    const newest = Math.max(0, ...bills.filter(hasPassed).map(m => sessionOf(m, data.matters.sessions) ?? 0));
    for (const m of bills) if (inPage.has(m.id) && !home.has(m.id)) expect(hasPassed(m) && (sessionOf(m, data.matters.sessions) ?? 0) < newest, m.title).toBe(true);
  });

  it('同じ名前の行は無い（1行だけのものは、国会に出た日か議案の番号で見分けられる）', () => {
    for (const [day, p] of pages) {
      const names = [...rowsOf(p).map(r => r.c.name), ...linesOf(p).map(l => l.name)];
      expect(names.filter((n, i) => names.indexOf(n) !== i), day).toEqual([]);
    }
  });

  it('決まっていない案に、「始まっています」「あと何日」を言わない', () => {
    for (const [day, p] of pages) {
      for (const r of [...p.drafts.rows, ...p.undecided.rows]) expect(r.start?.state ?? null, `${day} ${r.key}`).toBeNull();
      for (const r of p.drafts.rows) expect(r.start?.phase ?? '', `${day} ${r.key}`).not.toMatch(/begun|ended/);
    }
  });

  it('始まる日が近い順：日の分かっている、これからのものの日付は、上から下へ、後の日になる', () => {
    for (const [day, p] of pages) {
      for (const list of [p.laws.rows.filter(r => r.start?.phase === 'ahead'), p.drafts.rows]) {
        const at = list.map(r => r.start?.sort ?? '9999');
        expect([...at].sort(), day).toEqual(at);
      }
      // 始まっているものは、これからのものより下
      const phases = p.laws.rows.map(r => r.start?.phase ?? 'unknown');
      const last = phases.lastIndexOf('ahead');
      const first = phases.findIndex(x => x === 'begun' || x === 'ended');
      if (first >= 0) expect(last, day).toBeLessThan(first);
    }
  });

  it('いつからの列には、どの行にも、いつか（日・月・年度・未定）が書いてある', () => {
    for (const [day, p] of pages) {
      for (const r of [...p.laws.rows, ...p.drafts.rows]) {
        expect(r.start?.main, `${day} ${r.key}`).toBeTruthy();
        // 月と日で書いたものは、年も
        if (/月/.test(r.start!.main)) expect(r.start!.top, r.key).toMatch(/^\d{4}年$/);
      }
      for (const r of p.undecided.rows) expect(talkView(r.u, r.m, model.recordedAt(r.m ?? r.u), day).main, r.key).toBeTruthy();
    }
  });

  it('変わったあとの額は、字を落とさずに、分けて見せる', () => {
    for (const x of [...rowsOf(pages[0]![1]), ...linesOf(pages[0]![1])]) {
      const to = x.c?.to ?? '';
      expect(toFace(to).parts.map(p => p.t).join('')).toBe(to);
    }
  });

  it('いちばん上の答えは、まだ始まっていない、行に出ているもの。文の中の額は、行の額と同じ', () => {
    for (const [day, p] of pages) {
      if (!p.lead) continue;
      expect(p.laws.rows, day).toContain(p.lead.row);
      expect(p.lead.row.start?.phase, day).toBe('ahead');
      const big = p.lead.parts.find(x => x.big);
      if (big) expect(big.t, day).toBe(p.lead.row.c.to);
      expect(p.lead.support.length, day).toBeGreaterThan(0);
    }
  });

  it('意見募集は、受付中のものだけ、締切の近い順。募集のページへ行ける', () => {
    for (const [day, p] of pages) {
      for (const list of [p.calls.picked, p.calls.rest]) {
        expect(list.every(c => c.state.deadline >= day && !!c.url), day).toBe(true);
        expect(list.map(c => c.state.deadline), day).toEqual(list.map(c => c.state.deadline).sort());
      }
    }
  });

  it('そのほかの発表には、上に出したものを、もう一度出さない。定例の発表も出さない', () => {
    for (const [day, p] of pages) {
      const above = new Set([...rowsOf(p).map(r => r.u.id), ...linesOf(p).flatMap(l => l.u?.id ?? []), ...p.calls.picked.map(c => c.u.id), ...p.calls.rest.map(c => c.u.id)]);
      for (const d of p.days) {
        expect(dayParts(d.date), day).not.toBeNull();
        for (const u of d.items) expect(above.has(u.id) || !!u.noise, `${day} ${u.id}`).toBe(false);
      }
    }
  });

  it('段階の線：いまの所は1つだけ。日付のある止まりは、左から右へ、後の日になる', () => {
    for (const [day, p] of pages) {
      for (const x of [...rowsOf(p), ...linesOf(p)]) {
        if (!x.m) continue;
        const track = x.m.origin === 'bill' ? billTrack(x.m, x.c, x.start, day) : x.c && x.u ? draftTrack(x.m, x.u, x.c, x.start, day) : null;
        if (!track) continue;
        expect(track.filter(t => t.state === 'now' || t.state === 'stopped').length, `${day} ${x.key}`).toBe(1);
        // いまの所より左は済み、右はこれから
        const at = track.findIndex(t => t.state === 'now' || t.state === 'stopped');
        expect(track.slice(0, at).every(t => t.state === 'done' || t.state === 'unrec'), `${day} ${x.key}`).toBe(true);
        expect(track.slice(at + 1).every(t => t.state === 'next'), `${day} ${x.key}`).toBe(true);
      }
    }
  });

  it('アドレスの1件から、行へ行ける：変わることの書かれた動きと、いちばん新しい国会の法案', () => {
    const [, p] = pages.at(1)!;
    for (const x of [...rowsOf(p), ...linesOf(p)]) {
      if (x.u) expect(keyFor(p, model, x.u.id), x.key).not.toBeNull();
      if (x.m?.origin === 'bill') expect(keyFor(p, model, x.m.id), x.key).not.toBeNull();
    }
  });

  it('変わることを書いた動きは、記録した日には、どれもページに出ている（書いたのに、出ていないものは無い）', () => {
    const [day, p] = pages.at(1)!;
    const shown = new Set([...rowsOf(p), ...linesOf(p)].map(x => x.u?.id));
    const lost = data.updates.items.filter(u => u.changes?.length && !shown.has(u.id));
    // 期間の終わったもの・前の国会の、もう始まったものは、出なくてよい
    for (const u of lost) expect(u.changes!.every(c => (c.start?.until && day > c.start.until) || (c.start?.on && c.start.on <= day)), u.title).toBe(true);
  });
});
