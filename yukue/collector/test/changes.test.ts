import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Change, ChangeStart, UpdateItem, UpdatesFile } from '../../shared/types.ts';
import type { BillState } from '../src/sources/types.ts';
import { jaDate, plainSentence } from '../src/sources/wording.ts';
import { billNoOf, billPageOf } from '../src/store.ts';
import { lawName } from '../src/text.ts';

/**
 * 人が書いた「変わること」（data/updates/curated.json の changes）の書き方。欄の意味は shared/types.ts の Change、書き方は docs/derive.md。
 * 画面（政策の動き・AIに聞く）は、この書き方を前提に、日付を数え、並べ、数を大きく出す
 */
const FILE = fileURLToPath(new URL('../../data/updates/curated.json', import.meta.url));
const items = (JSON.parse(readFileSync(FILE, 'utf8')) as UpdatesFile).items;
const all: { u: UpdateItem; c: Change; at: string }[] = items.flatMap(u => (u.changes ?? []).map(c => ({ u, c, at: `${u.id}「${c.name}」` })));

const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const isMonth = (s: string): boolean => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(s);
/** 始まる日の、いちばん早い日（未定・記載なしは null） */
const first = (s: ChangeStart): string | null => s.on ?? (s.month ? `${s.month}-01` : s.fy ? `${s.fy}-04-01` : null);
/** 変更1つの文（です・ますで書くもの） */
const sentencesOf = (c: Change): string[] => [...Object.values(c.qa ?? {}), ...(c.more ?? []).flatMap(m => (m.v ? [m.v] : [])), ...(c.lead ? [c.lead] : [])];

test('変わること（changes）を、読めている', () => {
  assert.ok(all.length >= 50, `${all.length}`);
  assert.deepEqual(items.filter(u => u.changes && !u.changes.length).map(u => u.id), []);
});

test('変わること：いつから（start）は、日・月・年度・この日まで・日付が無い理由の、どれか1つだけ。日付は正しく、終わりは始まりのあと', () => {
  const bad: string[] = [];
  for (const { c, at } of all) {
    const s = c.start;
    if (!s) continue;
    const keys = (['on', 'month', 'fy', 'by', 'none'] as const).filter(k => s[k] !== undefined);
    if (keys.length !== 1) bad.push(`${at}: ${keys.join('・') || '無い'}`);
    for (const d of [s.on, s.and, s.by, s.until]) if (d !== undefined && !isDay(d)) bad.push(`${at}: 日付 ${d}`);
    if (s.month !== undefined && !isMonth(s.month)) bad.push(`${at}: 月 ${s.month}`);
    if (s.fy !== undefined && !(Number.isInteger(s.fy) && s.fy > 2000 && s.fy < 2100)) bad.push(`${at}: 年度 ${s.fy}`);
    if (s.and !== undefined && !(s.on && s.and > s.on)) bad.push(`${at}: 2つ目の日 ${s.and}`);
    const from = first(s);
    if (s.until !== undefined && !(from && s.until >= from)) bad.push(`${at}: 終わりの日 ${s.until}`);
    if (s.note !== undefined && (!s.note || s.note.endsWith('。'))) bad.push(`${at}: 添えることば ${s.note}`);
  }
  assert.deepEqual(bad, []);
});

test('変わること：名前と、変わる前・あとは短い句（「。」で終えない）、関係する人は文（「。」で終える）。並べるものは、文か表のどちらか', () => {
  const bad: string[] = [];
  const phrase = (at: string, k: string, v: string | undefined): void => {
    if (v !== undefined && (!v.trim() || v.endsWith('。'))) bad.push(`${at} ${k}: ${v}`);
  };
  for (const { c, at } of all) {
    for (const k of ['name', 'from', 'to', 'label', 'note', 'group'] as const) phrase(at, k, c[k]);
    if (!c.to) bad.push(`${at}: to が無い`);
    // 短い行と答えでは、前と後を1つの文につなぐ（「25年から35年に」）。「25年。果物の木などは30年」のように文が2つあると、読めない
    if (/。/.test(`${c.from ?? ''}${c.to}`)) bad.push(`${at}: 前か後が、2つの文（${c.from} → ${c.to}）`);
    if (c.label !== undefined && [...c.label].length > 5) bad.push(`${at} label: ${c.label}`);
    if (c.from !== undefined && c.label !== undefined) bad.push(`${at}: from があるときは、札（label）を付けない`);
    if (c.who !== undefined && !c.who.endsWith('。')) bad.push(`${at} who: ${c.who}`);
    if (!isDay(c.checked)) bad.push(`${at} checked: ${c.checked}`);
    for (const m of c.more ?? []) {
      phrase(at, 'more.k', m.k);
      if ((m.v === undefined) === (m.list === undefined)) bad.push(`${at} ${m.k}: 文（v）か表（list）のどちらか`);
      if (m.list && !(m.list.length && m.list.every(x => x.name && x.v))) bad.push(`${at} ${m.k}: 表`);
    }
  }
  for (const u of items) {
    const names = (u.changes ?? []).map(c => c.name);
    if (new Set(names).size !== names.length) bad.push(`${u.id}: 同じ名前の変更`);
  }
  assert.deepEqual(bad, []);
});

test('変わること：ほかの呼び方（aka）は、短い名前。名前と同じもの・2度書いたものは無く、中身のちがう変更に、同じ呼び方を書かない', () => {
  const bad: string[] = [];
  const said = new Map<string, { name: string; at: string }>();
  for (const { c, at } of all) {
    const aka = c.aka ?? [];
    if (new Set(aka).size !== aka.length) bad.push(`${at}: 同じ呼び方が2つ`);
    for (const w of aka) {
      if (!w.trim() || w !== w.trim() || /[。、？?！!「」\s]/.test(w) || [...w].length < 2 || [...w].length > 20) bad.push(`${at}: ${w}`);
      if (w === c.name) bad.push(`${at}: 名前と同じ ${w}`);
      // 同じ中身の法案が、衆議院と参議院に出ることはある（そのときは、名前も同じ）
      const other = said.get(w);
      if (other && other.name !== c.name) bad.push(`${at}: ${other.at} と同じ呼び方 ${w}`);
      said.set(w, { name: c.name, at });
    }
  }
  assert.ok(said.size >= 100, `${said.size}`);
  assert.deepEqual(bad, []);
});

test('変わること：何が変わる・いつから、が読める。変更が2つ以上の動きでは、変更ごとに書く（1つだけなら、動きの qa でよい）', () => {
  const bad = items.flatMap(u => {
    const cs = u.changes ?? [];
    return cs.filter(c => (cs.length > 1 ? !c.qa?.what || !c.qa.when : !(c.qa ?? u.qa))).map(c => `${u.id}「${c.name}」`);
  });
  assert.deepEqual(bad, []);
});

test('変わること：文は、です・ます。決まっていない・公表されていないと言う文には、いつの時点のことかを書く。上に出す文（lead）には、年を書く', () => {
  const texts = all.flatMap(({ c, at }) => sentencesOf(c).map(t => [at, t] as const));
  assert.ok(texts.length >= 40, `${texts.length}`);
  assert.deepEqual(texts.map(([at, t]) => [at, plainSentence(t)] as const).filter(([, s]) => s !== null), []);
  const unknown = texts.flatMap(([at, t]) => t.split(/(?<=。)/).filter(s => /未公表|未定|(?:公表されて|決まって|分かり)(?:いません|おらず|いない|ません)|まだ/.test(s)).map(s => `${at}：${s}`));
  assert.deepEqual(unknown.filter(s => !s.includes('時点')), []);
  assert.deepEqual(all.filter(({ c }) => c.lead && !(/\d{4}年/.test(c.lead) && c.lead.endsWith('。'))).map(x => `${x.at}：${x.c.lead}`), []);
});

test('変わること：いつから（start）と、文の日付がそろう。「公布の日から数えて、6か月以内」は、いちばん遅い日（by）と合う', () => {
  const bad: string[] = [];
  let within = 0;
  for (const { u, c, at } of all) {
    const when = c.qa?.when ?? u.qa?.when ?? '';
    // 「公布（2026年12月9日）の日から数えて、6か月以内です。」
    const m = /（(\d{4})年(\d{1,2})月(\d{1,2})日）の日から数えて、(?:(\d+)年)?(?:(\d+)か月)?以内/.exec(when);
    if (m) {
      within++;
      const [y, mo, d, years, months] = m.slice(1).map(x => Number(x ?? 0)) as [number, number, number, number, number];
      const last = new Date(Date.UTC(y + years, mo - 1 + months, d - 1)).toISOString().slice(0, 10);
      if (c.start?.by !== last) bad.push(`${at}: by は ${last}（いまは ${c.start?.by}）`);
    }
    if (c.start?.on) {
      const [y, mo, d] = c.start.on.split('-').map(Number);
      if (!when.includes(`${y}年${mo}月${d}日`)) bad.push(`${at}: 文に、始まる日（${c.start.on}）が無い：${when}`);
    }
  }
  assert.ok(within >= 7, `${within}`);
  assert.deepEqual(bad, []);
});

test('国会の法案・法律の「変わること」は、最初のリンクが審議の経過のページ、2つ目が法案の本文で、正式な題がある', () => {
  const laws = items.filter(u => u.changes && u.links[0]?.url.includes('shugiin.go.jp'));
  assert.ok(laws.length >= 40, `${laws.length}`);
  assert.deepEqual(laws.filter(u => !billPageOf(u) || !u.links[1]?.url.includes('/honbun/') || !u.originalTitle).map(u => u.id), []);
});

test('国会の法案・法律の本文のリンクからは、議案の番号が読めて、記録にあるその番号の法案と、正式な題が同じ', () => {
  // 国会が替わって経過のページのアドレスが変わると、人が書いた中身は、この番号で法案の記録と結びつく（src/store.ts の billOfHand）。番号がちがうと、ほかの法案に結ばれる
  const gian = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/state/gian.json', import.meta.url)), 'utf8')) as Record<string, BillState>;
  const laws = items.filter(billPageOf);
  assert.deepEqual(laws.filter(u => !billNoOf(u)).map(u => u.id), []);
  const nameOf = (u: UpdateItem): string => lawName(u.originalTitle ?? u.title).normalize('NFKC');
  const known = laws.flatMap(u => {
    const bill = gian[billNoOf(u)!]?.item;
    return bill ? [{ id: u.id, own: nameOf(u), recorded: nameOf(bill) }] : [];
  });
  assert.ok(known.length >= 40, `${known.length}`);
  assert.deepEqual(known.filter(k => k.own !== k.recorded), []);
});

test('人が書いた動き：曜日のある日付（2027年4月1日（木））の曜日が、合っている', () => {
  const found: string[] = [];
  let n = 0;
  for (const u of items) {
    const { links: _, ...rest } = u;
    for (const m of JSON.stringify(rest).matchAll(/(\d{4})年(\d{1,2})月(\d{1,2})日（([日月火水木金土])）/g)) {
      n++;
      const iso = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`;
      if (jaDate(iso) !== m[0]) found.push(`${u.id}: ${m[0]}（正しくは ${jaDate(iso)}）`);
    }
  }
  assert.ok(n >= 30, `${n}`);
  assert.deepEqual(found, []);
});
