/** 答えに付いてきた操作（ViewAction）で画面を動かし、ウォッチの書きかえ（ChatEffect）を行う。 */
import type { AppStore } from '../state/store.ts';
import type { ChatEffect, ViewAction } from './types.ts';

export function runViewAction(store: AppStore, action: ViewAction): void {
  switch (action.kind) {
    case 'flow':
      store.selectFlow(action.id, { drill: action.drill });
      break;
    case 'updates':
      store.showUpdates(action.type, action.theme);
      break;
    case 'update':
      store.openUpdate(action.id);
      break;
    case 'programs':
      store.showPrograms(action.aud, !!action.matched);
      break;
    case 'view':
      store.go(action.view);
      break;
    case 'apply':
      store.startApply(action.id);
      break;
    case 'watch':
      store.showWatch(action.target ?? (action.id ? 'wm-' + action.id : undefined));
      break;
  }
}

export function applyChatEffects(store: AppStore, effects: readonly ChatEffect[]): void {
  for (const e of effects) {
    if (e.kind === 'watch-matter') store.watchMatter(e.id);
    else store.addCondition(e.cond);
  }
}
