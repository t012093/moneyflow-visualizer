import assert from 'node:assert/strict';
import { utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DataStore } from '../src/data.ts';
import { quietLog, store, tempData } from './helpers.ts';

test('主なファイルを読み、形の合わない項目は1件ずつ捨てる', () => {
  const log = quietLog();
  const data = store(undefined, log);
  const up = data.updates();
  assert.ok(up);
  assert.equal(up.byId.has('test:broken'), false, '日付のない項目は捨てる');
  assert.ok(up.byId.has('curated:vat'));
  // 新しい順（同じ日は重要度の高い順）
  const dates = up.list.map(x => x.item.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  // https でないリンクと資料は外す
  const t = up.byId.get('test:docs');
  assert.deepEqual(t?.links.map(l => l.url), ['https://example.com/test/page.html']);
  assert.deepEqual(t?.docs?.map(d => d.url), ['https://example.com/test/doc.pdf']);
  assert.ok(log.lines.some(l => l.includes('updates/latest.json') && l.includes('1件')));

  const m = data.matters();
  assert.ok(m);
  assert.equal(m.byId.has('m:bad'), false, '段階のない案件は捨てる');
  assert.equal(m.list.length, 2);

  const b = data.budget();
  assert.equal(b?.fy.label, '令和8年度');
  assert.ok(b?.entries.some(e => e.item.kind === 'drill' && e.item.id === 'o-admin'));
  assert.equal(data.curated()?.length, 3);
  assert.equal(data.jgrants()?.list.length, 5);
  // 採択のあとの手続きの印は、そのまま読む（道具は、これを補助金として数えない）
  assert.deepEqual(data.jgrants()?.list.filter(x => x.item.procedure).map(x => x.item.id), ['a0WJ200000CDprocMAD']);
  assert.equal(data.calendar()?.length, 5);
  assert.equal(data.briefing()?.items.length, 3);
  assert.ok(data.runs()?.sources.length);
});

test('任意のファイルがないときは null（例外にしない）', () => {
  const { dir, cleanup } = tempData(['matters.json', 'rs', 'catalog', 'runs/datasets.json']);
  try {
    const data = store(dir);
    assert.equal(data.matters(), null);
    assert.equal(data.rsIndex(), null);
    assert.equal(data.payees(), null);
    assert.equal(data.catalog(), null);
    assert.equal(data.datasetsRun(), null);
    assert.equal(data.rsProject('000001'), null);
    assert.equal(data.has('catalog'), false);
    assert.ok(data.updates(), '主なファイルは読める');
  } finally {
    cleanup();
  }
});

test('ファイルが書きかわったら読み直し、壊れていたら前の内容を使い続ける', () => {
  const { dir, cleanup } = tempData(['matters.json']);
  try {
    const log = quietLog();
    const data = store(dir, log);
    assert.equal(data.matters(), null, 'はじめはない');
    // 途中でファイルが現れる
    const file = join(dir, 'matters.json');
    writeFileSync(file, JSON.stringify({ generatedAt: '2026-12-01T00:00:00Z', items: [{ id: 'm:x', title: '新しい案件', type: 'law', theme: 'other', steps: ['検討', '成立'], cur: 0, events: [], links: [], updateIds: [], origin: 'curated', updatedAt: '2026-12-01' }] }));
    assert.equal(data.matters()?.list[0]?.item.title, '新しい案件');
    // 書きかわる（mtime を進める）
    writeFileSync(file, JSON.stringify({ generatedAt: '2026-12-02T00:00:00Z', items: [] }));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    assert.equal(data.matters()?.list.length, 0);
    // 壊れた内容になったら、前に読めた内容のまま
    writeFileSync(file, '{"generatedAt": "2026-12-03", "items": [');
    utimesSync(file, new Date(), new Date(Date.now() + 10000));
    assert.equal(data.matters()?.generatedAt, '2026-12-02T00:00:00Z');
    assert.ok(log.lines.some(l => l.includes('読めませんでした')));
  } finally {
    cleanup();
  }
});

test('確かめる間隔のあいだは、ファイルを見に行かない', () => {
  const { dir, cleanup } = tempData();
  try {
    let t = 0;
    const data = new DataStore({ dir, checkIntervalMs: 2000, now: () => t, log: quietLog() });
    assert.equal(data.matters()?.list.length, 2);
    const file = join(dir, 'matters.json');
    writeFileSync(file, JSON.stringify({ generatedAt: 'x', items: [] }));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    t = 1000;
    assert.equal(data.matters()?.list.length, 2, '間隔の内側では前の内容');
    t = 2500;
    assert.equal(data.matters()?.list.length, 0, '間隔をすぎたら読み直す');
  } finally {
    cleanup();
  }
});

test('事業のくわしいデータは、使うときにそのファイルだけ読む', () => {
  const data = store();
  assert.equal(data.loadedShards, 0);
  const p = data.rsProject('000031');
  assert.equal(p?.detail?.name, '国土強靱化政策推進経費');
  assert.equal(data.loadedShards, 1);
  assert.equal(data.rsProject('999999'), null, '索引にない事業');
  // 詳しいデータのファイルがないときは、索引の分だけ
  const { dir, cleanup } = tempData(['rs/detail']);
  try {
    const d2 = store(dir);
    const q = d2.rsProject('000001');
    assert.equal(q?.lite.n, '内閣人事局経費（研修事業）');
    assert.equal(q?.detail, null);
  } finally {
    cleanup();
  }
});
