/**
 * 政策の動き。ふだんは、何が・いつから・いくらに変わるかのページ（ChangesPage）。
 * #updates/list と条件つきのアドレス、ふだんのページに行の無い1件を指すアドレスは、動きの一覧（ListPage）。どちらを出すかは state/updatesPage.ts
 */
import { ChangesPage } from '../components/updates/ChangesPage.tsx';
import { ListPage } from '../components/updates/ListPage.tsx';
import { useApp, useUi } from '../state/context.ts';
import { updatesPageOf } from '../state/updatesPage.ts';
import '../styles/updates.css';
import '../styles/changes.css';

export function UpdatesView() {
  const { model } = useApp();
  const { view, arg, today } = useUi();
  return updatesPageOf(model, view === 'updates' ? arg : '', today).kind === 'list' ? <ListPage /> : <ChangesPage />;
}
