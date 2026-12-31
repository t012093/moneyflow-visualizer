/**
 * 「政策の動き」のアドレス（形は state/route.ts の「政策の動きのアドレス」）を、どちらのページで開くか。React に依らない決まり。
 *   changes … 何が、いつから、いくらから、いくらに変わるかのページ（components/updates/ChangesPage.tsx）。
 *             key は、アドレスが指している行の名前（lib/changes.ts の keyFor）。1件を指していないか、いまのデータに無い1件なら null
 *   list    … 全部の動きの一覧（components/updates/ListPage.tsx）。
 *             pointed は、アドレスが指している動きのID（一覧の上の「この動き」の節に出す）。条件の形なら null
 * 1件の動きのアドレスは、変わることのページに行があれば、そこで開いて見せる。行の無い動き（会見・公募・意見募集などと、始まったあとなどでページから外れた、
 * 変わることの書かれた動き）は、一覧の側で見せる。
 */
import type { Model } from '../data/model.ts';
import { changesPage, keyFor, moveOf, type ChangesPage } from '../lib/changes.ts';
import { argText, updatesCondsOf } from './route.ts';

export type UpdatesPage = { kind: 'changes'; key: string | null } | { kind: 'list'; pointed: string | null };

const made = new WeakMap<Model, { today: string; page: ChangesPage }>();

/** 変わることのページの中身。データも日付も同じなら、作り直さない（アドレス・画面・「戻る」で、同じものを見る） */
export function changesOf(model: Model, today: string): ChangesPage {
  const last = made.get(model);
  if (last?.today === today) return last.page;
  const page = changesPage(model, today);
  made.set(model, { today, page });
  return page;
}

/** arg は、アドレスの「#updates/」よりあと（% の形のまま） */
export function updatesPageOf(model: Model, arg: string, today: string): UpdatesPage {
  if (!arg) return { kind: 'changes', key: null };
  if (updatesCondsOf(arg)) return { kind: 'list', pointed: null };
  const id = argText(arg);
  const key = keyFor(changesOf(model, today), model, id);
  const move = key === null ? moveOf(model, id) : null;
  return move === null ? { kind: 'changes', key } : { kind: 'list', pointed: move };
}
