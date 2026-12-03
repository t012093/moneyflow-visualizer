import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { clientKey, costUsd, DailyCap, DayAllowance, parseIp, RateLimiter, secondsToJstMidnight } from '../src/limits.ts';

test('1人あたりの上限：10分に20回まで、使った分は30秒ごとに1回分戻る', () => {
  let t = 1_000_000;
  const lim = new RateLimiter({ capacity: 20, windowMs: 600_000, now: () => t });
  for (let i = 0; i < 20; i++) assert.equal(lim.take('1.2.3.4').ok, true, `${i + 1}回目`);
  const blocked = lim.take('1.2.3.4');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.ok ? 0 : blocked.retryAfterSec, 30);
  // ほかの人には関係ない
  assert.equal(lim.take('5.6.7.8').ok, true);
  t += 29_000;
  assert.equal(lim.take('1.2.3.4').ok, false, 'まだ戻っていない');
  t += 1_500;
  assert.equal(lim.take('1.2.3.4').ok, true, '30秒たつと1回分');
  assert.equal(lim.take('1.2.3.4').ok, false);
  t += 600_000;
  for (let i = 0; i < 20; i++) assert.equal(lim.take('1.2.3.4').ok, true, '10分たつと全部戻る');
});

test('1人あたりの上限：覚えておく人数があふれたら、いっぱいに戻った人から忘れる', () => {
  let t = 0;
  const lim = new RateLimiter({ capacity: 2, windowMs: 1000, now: () => t, maxKeys: 3 });
  lim.take('a');
  lim.take('b');
  t = 10_000;
  lim.take('c');
  lim.take('d');
  assert.ok(lim.size <= 3);
  // 忘れた人は、また最初から使える
  assert.equal(lim.take('a').ok, true);
});

test('全体の1日の上限：日本時間の0時に戻る', () => {
  // 2026-12-02 23:59:00（日本時間）
  let t = Date.parse('2026-12-02T23:59:00+09:00');
  const cap = new DailyCap({ limit: 2, now: () => t });
  assert.equal(cap.take().ok, true);
  assert.equal(cap.take().ok, true);
  const r = cap.take();
  assert.equal(r.ok, false);
  assert.equal(r.ok ? 0 : r.retryAfterSec, 60, '次の0時まで60秒');
  t = Date.parse('2026-12-03T00:00:01+09:00');
  assert.equal(cap.take().ok, true);
  assert.equal(cap.used, 1);
});

test('1人あたりの上限：見るだけ（peek）では減らない', () => {
  const lim = new RateLimiter({ capacity: 2, windowMs: 600_000, now: () => 0 });
  for (let i = 0; i < 10; i++) assert.equal(lim.peek('a').ok, true);
  assert.equal(lim.take('a').ok, true);
  assert.equal(lim.take('a').ok, true);
  assert.equal(lim.peek('a').ok, false);
  assert.equal(lim.take('a').ok, false);
});

test('呼んだ人の数え方：IPv4 はアドレス、IPv6 は /64 でまとめる', () => {
  assert.equal(clientKey('203.0.113.9'), '203.0.113.9');
  assert.equal(clientKey('203.0.113.9:4431'), '203.0.113.9');
  // 同じ /64 の中なら、アドレスを変えても同じ人
  const home = ['2001:db8:0:1::1', '2001:db8:0:1::ffff', '2001:0db8:0000:0001:1234:5678:9abc:def0', '[2001:db8:0:1::2]:443', '2001:db8:0:1::3%eth0'];
  assert.deepEqual([...new Set(home.map(clientKey))], ['2001:db8:0:1::/64']);
  // となりの /64 は別の人
  assert.equal(clientKey('2001:db8:0:2::1'), '2001:db8:0:2::/64');
  assert.equal(clientKey('::1'), '0:0:0:0::/64');
  // IPv4 を IPv6 の形で書いたもの（Node が二重のスタックで返す形）は、IPv4 として数える
  assert.equal(clientKey('::ffff:198.51.100.7'), '198.51.100.7');
  assert.equal(clientKey('::ffff:c633:6407'), '198.51.100.7');
  // IPアドレスとして読めないものは、そのまま
  assert.equal(clientKey('unknown'), 'unknown');
  assert.equal(parseIp('not-an-ip'), null);
  assert.equal(parseIp(' 192.0.2.1 '), '192.0.2.1');
});

test('料金の表で額にする（docs/server.md の式と同じ）', () => {
  const p = { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 };
  // (1200×4 + 1800×5 + 9000×0.2 + 640×20) ÷ 1,000,000
  assert.equal(costUsd({ input: 1200, cacheWrite: 1800, cacheRead: 9000, output: 640 }, p).toFixed(4), '0.0284');
  assert.equal(costUsd({ input: 0, cacheWrite: 0, cacheRead: 0, output: 8000 }, p), 0.16);
});

test('日本時間の0時までの秒数', () => {
  assert.equal(secondsToJstMidnight(Date.parse('2026-12-02T23:59:00+09:00')), 60);
  assert.equal(secondsToJstMidnight(Date.parse('2026-12-03T00:00:00+09:00')), 86400);
});

describe('1日の分（全体と1人ごと）', () => {
  const at = (iso: string) => Date.parse(iso);

  test('見るだけでは数えない。受け付けたときだけ、全体とその人の回数を1つ数える', () => {
    const day = new DayAllowance({ requests: 100, budgetUsd: 10, clientShare: 0.05, now: () => at('2026-12-02T12:00:00+09:00') });
    for (let i = 0; i < 20; i++) assert.equal(day.check('a').ok, true);
    assert.equal(day.used, 0);
    assert.equal(day.admit('a').ok, true);
    assert.equal(day.used, 1);
  });

  test('1人が使えるのは、全体の一部（既定5%）まで。ほかの人には関係ない', () => {
    const day = new DayAllowance({ requests: 100, budgetUsd: 10, clientShare: 0.05, now: () => at('2026-12-02T12:00:00+09:00') });
    assert.equal(day.clientRequests, 5);
    assert.equal(day.clientBudgetUsd, 0.5);
    for (let i = 0; i < 5; i++) assert.equal(day.admit('a').ok, true, `${i + 1}回目`);
    const r = day.admit('a');
    assert.deepEqual(r, { ok: false, scope: 'client', retryAfterSec: 12 * 3600 });
    assert.equal(day.used, 5, '断ったものは数えない');
    assert.equal(day.admit('b').ok, true);
  });

  test('額：使った額がその人の分に達したら、その人は止まる。全体の額に達したら、だれも受け付けない', () => {
    const day = new DayAllowance({ requests: 1000, budgetUsd: 1, clientShare: 0.25, now: () => at('2026-12-02T12:00:00+09:00') });
    assert.equal(day.admit('a').ok, true);
    day.spend('a', 0.2);
    assert.equal(day.allows('a'), true);
    day.spend('a', 0.05);
    assert.equal(day.allows('a'), false, 'その人の分（0.25ドル）に達した');
    assert.deepEqual(day.check('a'), { ok: false, scope: 'client', retryAfterSec: 12 * 3600 });
    for (const k of ['b', 'c', 'd']) {
      assert.equal(day.admit(k).ok, true);
      day.spend(k, 0.25);
    }
    assert.equal(day.spentUsd, 1);
    assert.equal(day.allows('e'), false);
    assert.deepEqual(day.check('e'), { ok: false, scope: 'all', retryAfterSec: 12 * 3600 });
  });

  test('全体の回数に達したら、だれも受け付けない', () => {
    const day = new DayAllowance({ requests: 2, budgetUsd: 10, clientShare: 1, now: () => at('2026-12-02T12:00:00+09:00') });
    assert.equal(day.admit('a').ok, true);
    assert.equal(day.admit('b').ok, true);
    assert.equal(day.admit('c').ok ? '' : (day.check('c') as { scope: string }).scope, 'all');
  });

  test('日本時間の0時に、全体も1人ごとも0に戻る', () => {
    let t = at('2026-12-02T23:59:00+09:00');
    const day = new DayAllowance({ requests: 20, budgetUsd: 1, clientShare: 0.05, now: () => t });
    assert.equal(day.admit('a').ok, true);
    day.spend('a', 1);
    assert.deepEqual(day.check('b'), { ok: false, scope: 'all', retryAfterSec: 60 });
    t = at('2026-12-03T00:00:01+09:00');
    assert.equal(day.used, 0);
    assert.equal(day.spentUsd, 0);
    assert.equal(day.admit('a').ok, true);
  });

  test('額を取っておく：使った額と取っておいた額の合計が分に入るときだけ。置きかえると、取っておいた分は戻る', () => {
    const day = new DayAllowance({ requests: 1000, budgetUsd: 1, clientShare: 0.5, busyRetrySec: 90, now: () => at('2026-12-02T12:00:00+09:00') });
    const a1 = day.admit('a', 0.2);
    const a2 = day.admit('a', 0.2);
    assert.ok(a1.ok && a2.ok);
    assert.equal(day.heldUsd.toFixed(2), '0.40');
    // その人の分（0.5ドル）は、取っておいた 0.4ドルと合わせると入らない：使い切ってはいないので、少し待ってもらう
    assert.deepEqual(day.admit('a', 0.2), { ok: false, scope: 'client', retryAfterSec: 90, busy: true });
    assert.equal(day.used, 2, '断ったものは数えない');
    // 実際は 0.05ドルだった → 取っておいた分が戻り、また入る
    if (a1.ok) day.settle(a1.hold, 0.05);
    assert.equal(day.spentUsd, 0.05);
    assert.equal(day.heldUsd.toFixed(2), '0.20');
    const a3 = day.admit('a', 0.2);
    assert.equal(a3.ok, true);
    // 同じものを2度置きかえても、2度は数えない
    if (a1.ok) day.settle(a1.hold, 0.05);
    assert.equal(day.spentUsd, 0.05);
    // 使った量が返ってこなかった（null）ときは、取っておいた額を使ったことにする。0 は取り消し
    if (a2.ok) day.settle(a2.hold, null);
    if (a3.ok) day.settle(a3.hold, 0);
    assert.equal(day.spentUsd.toFixed(2), '0.25');
    assert.equal(day.heldUsd, 0);
    // 使った額だけで入らない → その日は使い切った（0時まで）
    const h = day.hold('a', 0.3);
    assert.deepEqual(h, { ok: false, scope: 'client', retryAfterSec: 12 * 3600 });
    // 全体：ほかの人が取っておいた額と合わせて入らないときは、全体が混んでいる
    const b = day.admit('b', 0.45);
    assert.equal(b.ok, true);
    assert.deepEqual(day.admit('c', 0.35), { ok: false, scope: 'all', retryAfterSec: 90, busy: true });
    assert.equal(day.allows('c', 0.3), true);
    assert.equal(day.allows('c', 0.35), false);
  });

  test('日付が変わる前に取っておいた額は、0時のあとで置きかえても、その日の取っておいた分から引かない', () => {
    let t = at('2026-12-02T23:59:50+09:00');
    const day = new DayAllowance({ requests: 100, budgetUsd: 1, clientShare: 1, now: () => t });
    const a = day.admit('a', 0.5);
    t = at('2026-12-03T00:00:10+09:00');
    const b = day.admit('b', 0.5);
    assert.equal(day.heldUsd, 0.5);
    if (a.ok) day.settle(a.hold, 0.1);
    assert.equal(day.heldUsd, 0.5, '新しい日の b の分は残る');
    assert.equal(day.spentUsd, 0.1);
    if (b.ok) day.settle(b.hold, 0.1);
    assert.equal(day.heldUsd, 0);
  });

  test('覚えておく人数があふれたら、長く使っていない人から忘れる', () => {
    const day = new DayAllowance({ requests: 1000, budgetUsd: 10, clientShare: 0.5, now: () => at('2026-12-02T12:00:00+09:00'), maxKeys: 3 });
    for (const k of ['a', 'b', 'c', 'd']) day.admit(k);
    assert.equal(day.size, 3);
    // 呼び出しが動いている（額を取っておいた）人は忘れない
    const day2 = new DayAllowance({ requests: 1000, budgetUsd: 10, clientShare: 0.5, now: () => at('2026-12-02T12:00:00+09:00'), maxKeys: 2 });
    const a = day2.admit('a', 1);
    for (const k of ['b', 'c', 'd']) day2.admit(k);
    assert.equal(day2.size, 2);
    if (a.ok) day2.settle(a.hold, 0.5);
    assert.equal(day2.heldUsd, 0);
    assert.equal(day2.spentUsd, 0.5);
  });
});
