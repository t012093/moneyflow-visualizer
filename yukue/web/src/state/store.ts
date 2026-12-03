/**
 * 画面の状態と、それを動かす操作。React からは useSyncExternalStore で読む。
 * 画面の状態（st）、設定（pf）、申請の準備の記録（apps）、ウォッチ（watch）と、それを書きかえる関数をまとめたもの。
 * 設定・申請の準備の記録・ウォッチは、この端末に保存する（yukue.profile / yukue.apps / yukue.dock / yukue.watch）。
 * アカウントやログインはない。
 */
import { PAGE_SIZE, isAudId, isThemeId, isUpdateType, type AudId, type ViewId } from '../content.ts';
import type { Model } from '../data/model.ts';
import { cleanAppRecords, localDraft, newAppRecord, type AppRecord, type AppRecords } from '../lib/apply.ts';
import { monthDay, todayJst } from '../lib/dates.ts';
import { findNode, parentUseOf, POOL_ID, type FlowModel, type FlowNode } from '../lib/flowModel.ts';
import { breakdownPatch } from '../lib/flowNav.ts';
import type { Unit } from '../lib/format.ts';
import { filterJGrants } from '../lib/jgrants.ts';
import {
  applyPreset,
  cleanProfile,
  toggleAim,
  toggleKid,
  type AimId,
  type KidsId,
  type KindId,
  type PresetId,
  type Profile
} from '../lib/profile.ts';
import { storage } from '../lib/storage.ts';
import { filterUpdates } from '../lib/updates.ts';
import {
  canonicalKey,
  cleanCondition,
  cleanWatch,
  deadlineInfo,
  emptyWatch,
  nearCondition,
  resolveMatterIds,
  summarizeWatch,
  type Condition,
  type WatchState,
  type WatchSummary
} from '../lib/watch.ts';
import { argText, parseRoute, routePath, textArg } from './route.ts';
import type { Program, ThemeId, UpdateType } from '../types.ts';

export type FindMode = 'match' | 'all' | 'jgrants';
export type FlowMode = 'flow' | 'table';

export interface Reveal {
  /** up：政策の動き／prog：制度／jg：Jグランツの補助金／watch：ウォッチの画面の中の要素（id そのもの） */
  kind: 'up' | 'prog' | 'jg' | 'watch';
  id: string;
  /** 同じ相手をもう一度指したときにも動くように、毎回ふやす */
  n: number;
}

export interface UiState {
  view: ViewId;
  /** URL の「#画面/」よりあと（1件を指すIDや、さがす条件）。なければ空文字。読み方は state/route.ts */
  arg: string;
  /* お金の流れ */
  unit: Unit;
  mode: FlowMode;
  /** 内訳を開いている使いみち（0〜1件） */
  path: string[];
  /** えらんでいる項目 */
  sel: string;
  /* 政策の動き */
  upType: UpdateType | 'all';
  upTheme: ThemeId | 'all';
  upQuery: string;
  /** 人事・入札・会見なども出す */
  upAll: boolean;
  upLimit: number;
  openUp: string | null;
  /* 制度をさがす */
  aud: AudId;
  findMode: FindMode;
  jgQuery: string;
  jgArea: string;
  jgLimit: number;
  /* 申請の準備 */
  applyId: string | null;
  /* AIに聞く */
  dock: boolean;
  /** ふえたら、質問の入力欄にフォーカスを移す */
  focusAsk: number;
  /* この端末に保存するもの */
  pf: Profile;
  apps: AppRecords;
  /** ウォッチ（追っている案件・待ち受け・締切・追う分野・前回見た日時） */
  watch: WatchState;
  /** 画面を切り替えたあと、見える位置まで動かす相手 */
  reveal: Reveal | null;
}

/** ブラウザーとのやりとり（テストでは差し替える） */
export interface Env {
  readHash(): string;
  /** # を除いた形（「画面」か「画面/そのさき」）を書く */
  writeHash(path: string): void;
  /** 履歴を積まずに書きかえる（打つたびに「戻る」がふえないように）。なければ writeHash を使う */
  replaceHash?(path: string): void;
  /** 「AIに聞く」が本文にかぶさる幅か（1180px 未満） */
  isOverlay(): boolean;
  now(): Date;
}

export const OVERLAY_QUERY = '(max-width:1179.98px)';

export const browserEnv: Env = {
  readHash: () => location.hash.slice(1),
  writeHash: path => {
    location.hash = path;
  },
  // replaceState では hashchange が起きないので、画面の状態は呼ぶ側（setArg）が先に変えておく
  replaceHash: path => {
    history.replaceState(history.state, '', '#' + path);
  },
  isOverlay: () => matchMedia(OVERLAY_QUERY).matches,
  now: () => new Date()
};

/** URL の # 以下から画面をえらぶ。知らない名前はホーム。昔の #notes は「このサイトについて」へ */
export function viewFromHash(hash: string): ViewId {
  return parseRoute(hash).view;
}

export interface CurrentFlow {
  model: FlowModel;
  isRoot: boolean;
  /** えらんでいる項目（図にないIDなら、最初の項目に読みかえる） */
  node: FlowNode | null;
}

export function currentFlow(model: Model, st: Pick<UiState, 'path' | 'sel'>): CurrentFlow {
  const open = st.path[0];
  const fm = (open ? model.drill(open) : null) ?? model.root;
  const isRoot = fm.key === 'root';
  const node = findNode(fm, st.sel) ?? findNode(fm, isRoot ? model.firstUseId : fm.key);
  return { model: fm, isRoot, node };
}

/**
 * いま準備している制度。指定がない・一覧にない・申請の準備ができない制度なら null
 * （ほかの制度を代わりに出さない。「申請の準備」の画面も、そのときは制度をえらぶ案内を出す：views/ApplyView.tsx の applyTarget）
 */
export function applyProgramOf(model: Model, st: Pick<UiState, 'applyId'>): Program | null {
  return model.programs.find(p => p.id === st.applyId && p.apply) ?? null;
}

/** 「制度をさがす」で実際に出す一覧。設定がまだなら「あなたに合う制度」は出せないので「すべて」にする */
export function findModeOf(st: Pick<UiState, 'findMode' | 'pf'>): FindMode {
  if (st.findMode === 'jgrants') return 'jgrants';
  return st.pf.kind ? st.findMode : 'all';
}

export class AppStore {
  readonly model: Model;
  private readonly env: Env;
  private state: UiState;
  private readonly listeners = new Set<() => void>();

  constructor(model: Model, env: Env = browserEnv) {
    this.model = model;
    this.env = env;
    const route = parseRoute(env.readHash());
    this.state = {
      view: route.view,
      arg: route.arg,
      unit: 'cho',
      mode: 'flow',
      path: [],
      sel: model.firstUseId,
      upType: 'all',
      upTheme: 'all',
      upQuery: '',
      upAll: false,
      upLimit: PAGE_SIZE,
      openUp: null,
      aud: 'all',
      findMode: 'match',
      jgQuery: '',
      jgArea: '',
      jgLimit: PAGE_SIZE,
      applyId: null,
      dock: !env.isOverlay() && storage.getRaw('dock') !== '0',
      focusAsk: 0,
      pf: cleanProfile(storage.get('profile')),
      apps: cleanAppRecords(storage.get('apps')),
      watch: resolveMatterIds(cleanWatch(storage.get('watch'), env.now()), model.matterIdOf),
      reveal: null
    };
    // 1件を指すアドレスで開いたとき（#updates/…　など）は、その1件が見える状態から始める
    this.state = { ...this.state, ...this.patchForArg(route.view, route.arg) };
    // 前の版が残した「ログインの再現」の記録は、もう使わないので消す
    storage.del('login');
  }

  getState = (): UiState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private set(patch: Partial<UiState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  private nextReveal(kind: Reveal['kind'], id: string): Reveal {
    return { kind, id, n: (this.state.reveal?.n ?? 0) + 1 };
  }

  /* ---------- 画面の切り替え ---------- */

  /** URL の # が変わったとき。1件を指すアドレスなら、その1件が見える状態にする */
  show = (hash: string): void => {
    const { view, arg } = parseRoute(hash);
    if (view === this.state.view && arg === this.state.arg) return;
    this.set({ view, arg, ...this.patchForArg(view, arg) });
  };

  /**
   * 1件を指すアドレス（#flow/項目、#updates/動き、#find/制度か補助金、#watch/案件、#apply/制度）で来たときに、
   * その1件が見える状態にするための書きかえ。知らない相手なら何もしない（その画面の、いつもの状態を出す）。
   * 条件つきの一覧や、1件だけを出す画面（#projects/…、#search/…、#project/…、#payee/…）は、画面が arg をそのまま読む。
   */
  private patchForArg(view: ViewId, arg: string): Partial<UiState> {
    if (!arg) return {};
    const id = argText(arg);
    if (view === 'flow') return this.flowPatch(id) ?? {};
    if (view === 'updates') return this.model.upById.has(id) ? this.updatePatch(id) : {};
    if (view === 'find') {
      if (this.model.programs.some(p => p.id === id)) return this.programPatch(id);
      if (this.model.data.jgrants.items.some(g => g.id === id)) return this.jgrantPatch(id);
      return {};
    }
    if (view === 'watch') return this.model.matterOf(id) ? { reveal: this.nextReveal('watch', this.watchTarget(id)) } : {};
    if (view === 'apply') return this.model.programs.some(p => p.id === id && p.apply) ? { applyId: id } : {};
    return {};
  }

  /** 画面を変える。そのさき（arg）は、patch に入れたときだけ付く。入れなければ、画面だけの URL になる */
  go = (view: ViewId, patch: Partial<UiState> = {}): void => {
    const arg = patch.arg ?? '';
    this.set({ ...patch, view, arg });
    const path = routePath(view, arg);
    if (this.env.readHash() !== path) this.env.writeHash(path);
  };

  /**
   * いまの画面のまま、そのさき（arg）だけを書きかえる。さがす条件を打っている間などに使う。
   * 履歴は積まない。「戻る」で1つ前の条件に戻したい区切り（条件をえらび直した、など）では go を使う。
   */
  setArg = (arg: string): void => {
    if (arg === this.state.arg) return;
    this.set({ arg });
    const path = routePath(this.state.view, arg);
    if (this.env.replaceHash) this.env.replaceHash(path);
    else this.env.writeHash(path);
  };

  /* ---------- お金の流れ ---------- */

  /** 流れ図の項目をえらんだ状態（アドレス #flow/項目 と同じ図）。図にない相手なら null */
  private flowPatch(id: string): Partial<UiState> | null {
    const { model } = this;
    if (model.useById.has(id)) return { path: [], sel: id, mode: 'flow' };
    if (model.srcById.has(id) || id === POOL_ID) return { path: [], sel: id, mode: 'flow' };
    const parent = parentUseOf(model.budget, id);
    return parent ? { path: [parent.id], sel: id, mode: 'flow' } : null;
  }

  /**
   * どの画面からでも、流れ図の項目をえらんで「お金の流れ」を開く。アドレスは #flow/項目 になる。
   * drill で分野の内訳を開くときは、図の上で開いたときと同じ決まり（lib/flowNav.ts の breakdownPatch）：
   * いちばん大きい内訳をえらび、アドレスは #flow/内訳。こうすると、アドレスで開き直しても同じ内訳の図になる。
   * 内訳のない分野は、全体の図でその分野をえらぶ
   */
  selectFlow = (id: string, opt: { drill?: boolean } = {}): void => {
    const open = opt.drill ? breakdownPatch(this.model.budget, id) : null;
    if (open) {
      this.go('flow', { ...open, mode: 'flow' });
      return;
    }
    const patch = this.flowPatch(id);
    this.go('flow', patch ? { ...patch, arg: textArg(id) } : { mode: 'flow' });
  };

  /** 使いみちの内訳に進む */
  drill = (id: string): void => {
    if (!this.model.drill(id)) return;
    this.set({ path: [id], sel: id, mode: 'flow' });
  };

  /** 図の項目を押したとき。えらんである使いみちをもう一度押すと、内訳に進む */
  pickNode = (node: FlowNode): void => {
    const cur = currentFlow(this.model, this.state).node;
    if (cur && cur.id === node.id && node.drill) this.drill(node.id);
    else this.set({ sel: node.id });
  };

  selectNode = (id: string): void => this.set({ sel: id });

  /** 「全体」に戻る。内訳の中の項目をえらんでいたら、開いていた使いみちをえらび直す */
  toRoot = (): void => {
    const open = this.state.path[0];
    const keep = findNode(this.model.root, this.state.sel) != null;
    this.set({ path: [], sel: keep ? this.state.sel : (open ?? this.model.firstUseId) });
  };

  setUnit = (unit: Unit): void => this.set({ unit });
  setMode = (mode: FlowMode): void => this.set({ mode });

  /* ---------- 政策の動き ---------- */

  setUpType = (upType: UpdateType | 'all'): void => this.set({ upType, openUp: null, upLimit: PAGE_SIZE });
  setUpTheme = (upTheme: ThemeId | 'all'): void => this.set({ upTheme, openUp: null, upLimit: PAGE_SIZE });
  setUpQuery = (upQuery: string): void => this.set({ upQuery, upLimit: PAGE_SIZE });
  setUpAll = (upAll: boolean): void => this.set({ upAll, upLimit: PAGE_SIZE });
  toggleUp = (id: string): void => this.set({ openUp: this.state.openUp === id ? null : id });
  moreUpdates = (): void => this.set({ upLimit: this.state.upLimit + PAGE_SIZE });

  /** 絞り込みを決めて「政策の動き」を開く（チャットや、ホームのテーマから） */
  showUpdates = (type: string, theme: string): void => {
    this.go('updates', {
      upType: isUpdateType(type) ? type : 'all',
      upTheme: isThemeId(theme) ? theme : 'all',
      upQuery: '',
      openUp: null,
      upLimit: PAGE_SIZE
    });
  };

  /** 1件の動きを開いて、見える位置まで動かす状態。絞り込みは外す */
  private updatePatch(id: string): Partial<UiState> {
    const item = this.model.upById.get(id);
    const upAll = this.state.upAll || !!item?.noise;
    const list = filterUpdates(this.model.updates, { type: 'all', theme: 'all', query: '', showAll: upAll });
    const at = list.findIndex(u => u.id === id);
    const upLimit = Math.max(PAGE_SIZE, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE);
    return { upType: 'all', upTheme: 'all', upQuery: '', upAll, upLimit, openUp: id, reveal: this.nextReveal('up', id) };
  }

  /** 1件の動きを開く。アドレスは #updates/動き になる */
  openUpdate = (id: string): void => {
    this.go('updates', { ...this.updatePatch(id), arg: textArg(id) });
  };

  /* ---------- 制度をさがす ---------- */

  setAud = (aud: AudId): void => this.set({ aud });

  setFindMode = (findMode: FindMode): void => {
    if (this.state.view === 'find') this.set({ findMode });
    else this.go('find', { findMode });
  };

  /** 立場で絞って「制度をさがす」を開く。matched なら「あなたに合う制度」 */
  showPrograms = (aud: string, matched = false): void => {
    this.go('find', { aud: isAudId(aud) ? aud : 'all', findMode: matched ? 'match' : 'all' });
  };

  private programPatch(id: string): Partial<UiState> {
    return { aud: 'all', findMode: 'all', reveal: this.nextReveal('prog', id) };
  }

  /** 1つの制度を、すべての制度の一覧の中で見せる。アドレスは #find/制度 になる */
  showProgram = (id: string): void => {
    this.go('find', { ...this.programPatch(id), arg: textArg(id) });
  };

  private jgrantPatch(id: string): Partial<UiState> {
    const list = filterJGrants(this.model.data.jgrants.items, { query: '', area: '' }, todayJst(this.env.now()));
    const at = list.findIndex(g => g.id === id);
    const jgLimit = Math.max(PAGE_SIZE, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE);
    return { findMode: 'jgrants', jgQuery: '', jgArea: '', jgLimit, reveal: this.nextReveal('jg', id) };
  }

  /** Jグランツの補助金を1件、受付中の一覧の中で見せる（絞り込みは外し、その件まで表示をふやす）。アドレスは #find/補助金 になる */
  showJGrant = (id: string): void => {
    this.go('find', { ...this.jgrantPatch(id), arg: textArg(id) });
  };

  setJgQuery = (jgQuery: string): void => this.set({ jgQuery, jgLimit: PAGE_SIZE });
  setJgArea = (jgArea: string): void => this.set({ jgArea, jgLimit: PAGE_SIZE });
  moreJGrants = (): void => this.set({ jgLimit: this.state.jgLimit + PAGE_SIZE });

  /* ---------- 設定 ---------- */

  private savePf(pf: Profile, patch: Partial<UiState> = {}): void {
    storage.set('profile', pf);
    this.set({ ...patch, pf });
  }

  /** 1つの項目を書きかえる。値が変わったときだけ保存して、true を返す */
  setProfileField = <K extends keyof Profile>(key: K, value: Profile[K]): boolean => {
    if (this.state.pf[key] === value) return false;
    this.savePf({ ...this.state.pf, [key]: value });
    return true;
  };

  toggleKind = (kind: KindId): void => this.savePf({ ...this.state.pf, kind: this.state.pf.kind === kind ? '' : kind });
  toggleKid = (v: KidsId): void => this.savePf({ ...this.state.pf, kids: toggleKid(this.state.pf.kids, v) });
  toggleAim = (v: AimId): void => this.savePf({ ...this.state.pf, aims: toggleAim(this.state.pf.aims, v) });

  /** 「例でためす」 */
  usePreset = (id: PresetId): void => this.savePf(applyPreset(id, this.state.pf), { findMode: 'match' });

  setUseInAi = (useInAi: boolean): void => this.savePf({ ...this.state.pf, useInAi });

  /** この端末の設定と申請の記録を消す */
  wipe = (): void => {
    storage.del('profile');
    storage.del('apps');
    this.set({ pf: cleanProfile(null), apps: {} });
  };

  /**
   * ファイルから読み込んだ中身（読み直しずみの設定・申請の記録・ウォッチ）で置きかえる。保存して、画面にすぐ出す（読み込み直さない）。
   * 追っている案件のIDは、起動のときと同じく、いまの案件のIDにそろえる
   */
  restore = (d: { pf: Profile; apps: AppRecords; watch: WatchState }): void => {
    const watch = resolveMatterIds(d.watch, this.model.matterIdOf);
    storage.set('profile', d.pf);
    storage.set('apps', d.apps);
    storage.set('watch', watch);
    this.set({ pf: d.pf, apps: d.apps, watch });
  };

  /* ---------- ウォッチ ---------- */

  private summaryCache: { watch: WatchState; today: string; sum: WatchSummary } | null = null;

  /** いまのウォッチの中身と、前回見たときからの変化。ナビの数字・ホーム・ウォッチの画面は、どれもこれを使う */
  watchSummary = (): WatchSummary => {
    const today = todayJst(this.env.now());
    const watch = this.state.watch;
    const c = this.summaryCache;
    if (c && c.watch === watch && c.today === today) return c.sum;
    const sum = summarizeWatch(watch, this.model.watchIndex, { matterOf: this.model.matterOf, themeName: this.model.themeName }, today);
    this.summaryCache = { watch, today, sum };
    return sum;
  };

  private saveWatch(watch: WatchState, patch: Partial<UiState> = {}): void {
    storage.set('watch', watch);
    this.set({ ...patch, watch });
  }

  /** ウォッチの画面を開く。target があれば、その要素（wm-…／ws-…／wd-… など）まで動かす */
  showWatch = (target?: string): void => {
    this.go('watch', target ? { reveal: this.nextReveal('watch', target) } : {});
  };

  /** 案件を指す要素の id。ウォッチ中ならそのカード（wm-…）、まだなら、上に出す中身のカード（wa-…。「足す」ボタンと同じ id） */
  private watchTarget(matterId: string): string {
    return (this.isWatching(matterId) ? 'wm-' : 'wa-') + matterId;
  }

  /** 1つの案件を指してウォッチの画面を開く。アドレスは #watch/案件 になる */
  showMatter = (matterId: string): void => {
    this.go('watch', { arg: textArg(matterId), reveal: this.nextReveal('watch', this.watchTarget(matterId)) });
  };

  isWatching = (matterId: string): boolean => this.state.watch.matters.some(m => m.id === matterId);

  /** 案件をウォッチに足す。足したときは true（すでにあれば何もしない） */
  watchMatter = (id: string): boolean => {
    if (this.isWatching(id)) return false;
    const m = this.model.matterOf(id);
    if (!m) return false;
    const w = this.state.watch;
    this.saveWatch({ ...w, matters: [...w.matters, { id, cur: m.cur, title: m.title }] });
    return true;
  };

  unwatchMatter = (id: string): void => {
    const w = this.state.watch;
    if (!w.matters.some(m => m.id === id)) return;
    this.saveWatch({ ...w, matters: w.matters.filter(m => m.id !== id) });
  };

  /** 「ウォッチする／ウォッチ中」。足したときは true */
  toggleMatter = (id: string): boolean => {
    if (this.isWatching(id)) {
      this.unwatchMatter(id);
      return false;
    }
    return this.watchMatter(id);
  };

  /** 待ち受けを足す。同じ条件や、ことばの重なる条件がすでにあれば、足さずにそれを返す */
  addCondition = (c: Condition): Condition => {
    const w = this.state.watch;
    const near = nearCondition(w.conds, c);
    if (near) return near;
    const clean = cleanCondition(c);
    if (!clean) return c;
    this.saveWatch({ ...w, conds: [clean, ...w.conds] });
    return clean;
  };

  removeCondition = (id: string): void => {
    const w = this.state.watch;
    this.saveWatch({ ...w, conds: w.conds.filter(c => c.id !== id) });
  };

  /** 締切をウォッチしているか。同じ補助金なら、ちがう入口（Jグランツ・制度・動き）のキーでも同じものとみなす */
  isDeadlineWatched = (key: string): boolean => {
    const k = canonicalKey(this.model.watchIndex, key);
    return this.state.watch.deadlines.some(d => canonicalKey(this.model.watchIndex, d.key) === k);
  };

  /** 「締切をウォッチ」。データに締切のないものは足さない。足したときは true。控えるキーは、同じものに共通のキー */
  toggleDeadline = (key: string): boolean => {
    const w = this.state.watch;
    const index = this.model.watchIndex;
    const k = canonicalKey(index, key);
    if (this.isDeadlineWatched(key)) {
      this.saveWatch({ ...w, deadlines: w.deadlines.filter(d => canonicalKey(index, d.key) !== k) });
      return false;
    }
    const info = deadlineInfo(index, k);
    if (!info) return false;
    this.saveWatch({ ...w, deadlines: [...w.deadlines, { key: k, title: info.title, date: info.date }] });
    return true;
  };

  toggleFollow = (theme: ThemeId): void => {
    const w = this.state.watch;
    const follow = w.follow.includes(theme) ? w.follow.filter(t => t !== theme) : [...w.follow, theme];
    this.saveWatch({ ...w, follow });
  };

  /** 「確認しました」：前回見た日時をいまにし、案件の段階の控えも、いまの段階にそろえる */
  markSeen = (): void => {
    const w = this.state.watch;
    const matters = w.matters.map(x => {
      const m = this.model.matterOf(x.id);
      return m ? { id: x.id, cur: m.cur, title: m.title } : x;
    });
    this.saveWatch({ ...w, matters, seen: this.env.now().toISOString() });
  };

  /** 「ウォッチをすべて消す」 */
  clearWatch = (): void => {
    storage.del('watch');
    this.set({ watch: emptyWatch(this.env.now()) });
  };

  /* ---------- 申請の準備 ---------- */

  private updateApp(id: string, change: (rec: AppRecord) => AppRecord, patch: Partial<UiState> = {}): void {
    const apps = { ...this.state.apps, [id]: change(this.state.apps[id] ?? newAppRecord()) };
    storage.set('apps', apps);
    this.set({ ...patch, apps });
  }

  startApply = (id: string): void => {
    const apps = this.state.apps[id] ? this.state.apps : { ...this.state.apps, [id]: newAppRecord() };
    storage.set('apps', apps);
    this.go('apply', { applyId: id, apps, arg: textArg(id) });
  };

  /** 「申請の準備」を直接開いたときも、記録を作っておく */
  ensureApp = (id: string): void => {
    if (this.state.applyId === id && this.state.apps[id]) return;
    if (this.state.apps[id]) this.set({ applyId: id });
    else this.updateApp(id, rec => rec, { applyId: id });
  };

  setStep = (id: string, step: number): void => this.updateApp(id, rec => ({ ...rec, step: Math.min(3, Math.max(0, step)) }));

  setCheck = (id: string, needId: string, on: boolean): void =>
    this.updateApp(id, rec => ({ ...rec, checks: { ...rec.checks, [needId]: on } }));

  setAnswer = (id: string, key: 'q1' | 'q2', text: string): void => this.updateApp(id, rec => ({ ...rec, [key]: text }));

  setDraftPart = (id: string, partId: string, text: string): void =>
    this.updateApp(id, rec => ({ ...rec, draft: { ...rec.draft, [partId]: text } }));

  /** 下書きのひな形を作る。2つの質問に答えていなければ作らない */
  makeDraft = (id: string): 'need-answers' | 'made' | 'none' => {
    const spec = this.model.programs.find(p => p.id === id)?.apply?.draft;
    if (!spec) return 'none';
    const rec = this.state.apps[id] ?? newAppRecord();
    if (!rec.q1.trim() || !rec.q2.trim()) return 'need-answers';
    this.updateApp(id, r => ({ ...r, draft: localDraft(spec, r.q1, r.q2) }));
    return 'made';
  };

  /** 「提出した」の印。日付（日本時間）を記録する */
  setDone = (id: string, done: boolean): void =>
    this.updateApp(id, rec => ({ ...rec, done: done ? monthDay(todayJst(this.env.now())) : '' }));

  /* ---------- AIに聞く ---------- */

  setDock = (open: boolean, focus = false): void => {
    storage.setRaw('dock', open ? '1' : '0');
    this.set({ dock: open, focusAsk: open && focus ? this.state.focusAsk + 1 : this.state.focusAsk });
  };

  isOverlay = (): boolean => this.env.isOverlay();
  now = (): Date => this.env.now();
}
