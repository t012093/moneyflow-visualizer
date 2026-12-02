import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DailyCap, RateLimiter } from '../src/limits.ts';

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
