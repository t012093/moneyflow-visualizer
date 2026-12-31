import { join } from 'node:path';
import type { Matter, MattersFile, UpdateItem } from '../../../shared/types.ts';
import { billEventsFromSummary } from '../sources/shugiin.ts';
import type { BillState } from '../sources/types.ts';
import { readJson } from '../store.ts';
import { buildMatters, hiddenBills, loadCuratedMatters } from './matters.ts';
import { addOpenPoints, type OpenPointWriter } from './openPoints.ts';
import type { PageGetter } from './pages.ts';

/**
 * collect と、単独のコマンド（matters など）から使う、まとめの手順。
 */

/** 人が書いた動き（updates/curated.json）が指している、議案の経過ページのURL */
export function billUrlsOf(curated: UpdateItem[]): Set<string> {
  return new Set(curated.flatMap(c => c.links.map(l => l.url)).filter(u => /shugiin\.go\.jp\/.*\/keika\//.test(u)));
}

/**
 * 議案の記録に、案件のための情報を足す（collect のときだけ。次の実行で使う）。
 * - 人が書いた動きの陰に隠れた法案は、法案そのものの項目を item に残す（もう隠れていなければ消す）
 * - 経過の出来事を記録する前に集めた法案は、要約の文から読み戻した出来事を、1回だけ記録する
 */
export function rememberBills(gian: Record<string, BillState>, items: UpdateItem[], shadowed: { bill: UpdateItem }[]): void {
  const hidden = new Map(shadowed.map(s => [s.bill.id, s.bill] as const));
  for (const [id, g] of Object.entries(gian)) {
    if (hidden.has(id)) g.item = hidden.get(id);
    else delete g.item;
  }
  for (const [id, bill] of hidden) if (!gian[id]) gian[id] = { status: bill.stage?.label ?? '', item: bill };
  for (const it of [...items, ...hidden.values()]) {
    if (it.sourceId !== 'shugiin') continue;
    const g = gian[it.id];
    if (!g || g.events) continue;
    const events = billEventsFromSummary(it);
    if (events.length) g.events = events;
  }
}

export interface MattersStep {
  file: MattersFile;
  /** 人が定義した案件の書きまちがい */
  errors: string[];
  /** AIに尋ねた案件の数と、加わった「まだ決まっていないこと」の数 */
  asked: number;
  added: number;
}

/**
 * 案件を組み立てる。ai を渡すと、新しい出来事が加わった案件について、まだ決まっていないことをAIに尋ねる。
 * gian は議案の記録（state/gian.json の中身）。読むだけで、書きかえない。
 */
export async function makeMatters(opts: {
  dataDir: string;
  items: UpdateItem[];
  gian: Record<string, BillState>;
  now: Date;
  ai?: { writer: OpenPointWriter; pages: PageGetter; log: (msg: string) => void; limit?: number };
}): Promise<MattersStep> {
  const { defs, sessions, errors } = loadCuratedMatters(join(opts.dataDir, 'matters/curated.json'));
  const prev = readJson<MattersFile | null>(join(opts.dataDir, 'matters.json'), null);
  const built = buildMatters({ items: opts.items, hidden: hiddenBills(opts.gian), defs, gian: opts.gian, prev: prev?.items ?? [] });
  let matters: Matter[] = built.matters;
  let asked = 0;
  let added = 0;
  if (opts.ai) {
    const r = await addOpenPoints(matters, built.fresh, opts.ai.writer, opts.ai.pages, { log: opts.ai.log, limit: opts.ai.limit });
    matters = r.matters;
    asked = r.asked;
    added = r.added;
  }
  return { file: { generatedAt: opts.now.toISOString(), ...(sessions.length ? { sessions } : {}), items: matters }, errors, asked, added };
}

/** 案件の数を、組み立て方ごとに数える（表示用） */
export function countMatters(items: Matter[]): string {
  const bill = items.filter(m => m.origin === 'bill').length;
  const curated = items.length - bill;
  const top = items.filter(m => m.top).length;
  return `${items.length}件（国会の議案 ${bill}件、人が定義した案件 ${curated}件、うち注目 ${top}件）`;
}
