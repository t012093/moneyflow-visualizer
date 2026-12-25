/**
 * さがす画面のデータ：すぐにさがせる4種類（起動のときに読んだもの）と、さがす気になったときに読む3種類（事業・支出先・国のデータの目録）。
 * 大きなデータ（あわせて数MB）は、アドレスにことばがある・欄に1字でも打った・「ためしに」の例を押した（例は、ことばをアドレスに書くリンク）
 * ときに読みはじめる。画面を開いただけや、欄にフォーカスがあるだけ（開くと欄にフォーカスを置く）では読まない。一度読みはじめたら、
 * 欄を空にしても続ける。それまでの件数は、収集の記録の手元の件数（ホームの数と同じ）で出す
 */
import { useEffect, useMemo, useState } from 'react';
import { fileUnsure } from '../../data/fileState.ts';
import { loadCatalog, loadRsIndex, loadRsPayees, useLazy, type Lazy } from '../../data/lazy.ts';
import type { OptionalKey } from '../../data/load.ts';
import { loadDatasetsRun } from '../../data/runs.ts';
import { datasetsCorpus, heldTiles, modelCorpora, payeesCorpus, projectsCorpus, type HeldTiles } from '../../lib/search/corpora.ts';
import type { Corpora } from '../../lib/search/engine.ts';
import type { SearchKind } from '../../lib/search/types.ts';
import { ALL_READY, latePart, lateState, stateOf, type KindStates, type PartState } from '../../lib/search/view.ts';
import { useApp, useUi } from '../../state/context.ts';
import type { CatalogFile, RsIndexFile, RsPayeesFile } from '../../types.ts';
import { focusQuietly } from '../viewFocus.ts';

export interface SearchData {
  corpora: Corpora;
  states: KindStates;
  /** 受付中の補助金（制度と補助金の一部）の状態 */
  grants: PartState;
  files: { index: RsIndexFile | null; payees: RsPayeesFile | null; catalog: CatalogFile | null };
  /** 大きなデータを読みはじめる前の件数（読みはじめたら null） */
  held: HeldTiles | null;
  /** 「もう一度読み込む」（そのファイルだけを読み直す）。読み直すものが無い種類は null */
  retry: (kind: SearchKind) => (() => void) | null;
}

/** 起動のあとに届くファイルの種類：読み込めなかったときは、そのファイルだけを読み直す（store.retryFile） */
const LATE: Partial<Record<SearchKind, OptionalKey>> = { matters: 'matters', programs: 'jgrants' };

const valueOf = <T,>(lazy: Lazy<T>): T | null => (lazy.status === 'ready' ? lazy.value : null);

export function useSearchData(hasWords: boolean): SearchData {
  const { store, model } = useApp();
  const { today } = useUi();
  const [asked, setAsked] = useState(false);
  const wants = asked || hasWords;
  if (wants && !asked) setAsked(true);
  const index = useLazy(loadRsIndex, '', wants);
  const payees = useLazy(loadRsPayees, '', wants);
  const catalog = useLazy(loadCatalog, '', wants);
  // 読みはじめる前の、最初の画面の件数：収集の記録（runs/datasets.json。小さなファイル）の手元の件数
  const run = useLazy(loadDatasetsRun, 'runs/datasets', !wants);
  const held = wants ? null : heldTiles(run);

  const small = useMemo(() => modelCorpora(model, today), [model, today]);
  const files = { index: valueOf(index), payees: valueOf(payees), catalog: valueOf(catalog) };
  // 大きなデータは、ファイルごとに1回だけそろえる（corpora.ts が覚えておく）
  const corpora = useMemo<Corpora>(
    () => ({
      ...small,
      ...(files.index ? { projects: projectsCorpus(files.index) } : {}),
      ...(files.payees ? { payees: payeesCorpus(files.payees) } : {}),
      ...(files.catalog ? { datasets: datasetsCorpus(files.catalog) } : {})
    }),
    [small, files.index, files.payees, files.catalog]
  );
  // 法案と予算の案件と、制度と補助金のうちの受付中の補助金は、起動のあとに届くファイル（data/load.ts）。届くまで・読めなかったときは、
  // 0件とも「見つからない」とも言わず、読み込み中・読み込めなかったと言う（届けば、model が変わって中身が入る）
  const states: KindStates = {
    ...ALL_READY,
    matters: lateState(fileUnsure(model.data, 'matters')),
    projects: held ? held.projects.state : stateOf(index),
    payees: held ? held.payees.state : stateOf(payees),
    datasets: held ? held.datasets.state : stateOf(catalog)
  };
  const lazies: Partial<Record<SearchKind, Lazy<unknown>>> = { projects: index, payees, datasets: catalog };

  /** 読み直し方。置かれていないファイルも、見に来た人には同じ「読み込めませんでした」なので、同じように読み直せる（data/load.ts） */
  const againOf = (kind: SearchKind): (() => void) | null => {
    const key = LATE[kind];
    if (key) return fileUnsure(model.data, key) === 'failed' ? () => store.retryFile(key) : null;
    const lazy = lazies[kind];
    return lazy?.status === 'error' ? lazy.retry : null;
  };
  const focusOn = useRefocus(states);
  const retry = (kind: SearchKind): (() => void) | null => {
    const again = againOf(kind);
    return again
      ? () => {
          focusOn(kind);
          again();
        }
      : null;
  };
  return { corpora, states, grants: latePart(fileUnsure(model.data, 'jgrants')), files, held, retry };
}

/** もう一度読み込む：押したボタンは消えるので、フォーカスをその種類の見出しへ移す（読み終わって見出しがかわったら、また移す） */
function useRefocus(states: KindStates): (kind: SearchKind) => void {
  const [kind, setKind] = useState<SearchKind | null>(null);
  const state = kind ? states[kind] : null;
  useEffect(() => {
    if (!kind || !state) return;
    const frame = requestAnimationFrame(() => {
      // 結果の見出し → 最初の画面の行 → 状態ごとのまとまりの見出し → 見つからなかったときの見出し の順にさがす
      const ids = [`sx-g-${kind}`, `sx-t-${kind}`, `sx-w-${state}`, 'sx-nh'];
      const el = ids.map(id => document.getElementById(id)).find((x): x is HTMLElement => !!x);
      if (el) {
        focusQuietly(el);
        el.scrollIntoView({ block: 'nearest' });
      }
      if (state !== 'loading') setKind(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [kind, state]);
  return setKind;
}
