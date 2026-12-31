/**
 * 画面の状態と、それを動かす操作。React からは useSyncExternalStore で読む。
 * 画面の状態（st）、設定（pf）、申請の準備の記録（apps）、ウォッチ（watch）と、それを書きかえる関数をまとめたもの。
 * 設定・申請の準備の記録・ウォッチは、この端末に保存する（yukue.profile / yukue.apps / yukue.dock / yukue.watch）。
 * アカウントやログインはない。
 *
 * 保存の約束：
 * ・書いたら、保存に届いたかを確かめる。届かなかったもの（保存を止める設定・空きがない）は unsaved に入れ、画面がそう言う。
 * ・同じブラウザーの、ほかのタブとそろえる。ほかのタブが書きかえた・消したら（storage の知らせ）、このタブの中身もそれにする。
 *   書く前に、いま保存されている中身を読む。このタブが前に見た中身とちがっていたら（知らせを取りこぼしたタブ）、
 *   保存されている中身を画面に出して、その操作はしない（古い画面に向けた操作なので。押し直せば、いまの中身に対して行う）。
 *   しなかったことは stale に残し、画面は、操作したところで1行そう言う（だまって落とさない）。
 *   ただし、足すだけの操作（案件・待ち受けをウォッチに足す、申請の準備を始める。すでにあれば何もしない）は、いまの中身に足して行う
 *   （「AIに聞く」で頼んだときも、答えのとおりになるように）。
 *   打った文字（答え・下書き・数の欄）も、打っていた記録がまだあれば、いまの中身に、その欄の文字だけを重ねて行う（1字も落とさない）。
 *   こうすると、ほかのタブが足したものを消さず、「すべて消す」のあとで、ほかのタブが前の中身を書き戻すこともない。
 * ・保存されていた値がこわれていても止まらない。扱えない日付は直すか捨てる（画面が出なくなるので）。
 */
import { PAGE_SIZE, isAudId, isThemeId, isUpdateType, type AudId, type ViewId } from '../content.ts';
import { fileStatus, type OptionalKey } from '../data/load.ts';
import type { Model } from '../data/model.ts';
import { cleanAppRecords, doneMark, localDraft, newAppRecord, type AppRecord, type AppRecords } from '../lib/apply.ts';
import { repairWatchDates } from '../lib/backup.ts';
import { idOfKey } from '../lib/changes.ts';
import { todayJst } from '../lib/dates.ts';
import { flowPageOf, type FlowPage } from '../lib/flowPage.ts';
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
import { currentEntry } from '../lib/entryState.ts';
import { arrivalLimit } from '../lib/projects.ts';
import { storage } from '../lib/storage.ts';
import { filterUpdates } from '../lib/updates.ts';
import { putInto, type Removed } from '../lib/removed.ts';
import {
  canonicalKey,
  cleanCondition,
  cleanWatch,
  emptyWatch,
  nearCondition,
  resolveMatterIds,
  shownHits,
  STANDS_MAX,
  summarizeWatch,
  swapOf,
  watchedDeadline,
  watchedMatter,
  type Condition,
  type WatchedMatter,
  type WatchState,
  type WatchSummary
} from '../lib/watch.ts';
import { watchDayInBrowser } from './day.ts';
import { applyArgOf, argText, parseRoute, routePath, textArg, updatesArg, updatesCondsOf, UPDATES_LIST } from './route.ts';
import { updatesTarget } from './target.ts';
import { updatesPageOf } from './updatesPage.ts';
import type { Matter, Program, ThemeId, UpdateType } from '../types.ts';

export type FindMode = 'match' | 'all' | 'jgrants';

/** この端末に保存するもの（localStorage のキーの「yukue.」より後） */
export type SaveKey = 'profile' | 'apps' | 'watch';
export const SAVE_KEYS: readonly SaveKey[] = ['profile', 'apps', 'watch'];

export interface Reveal {
  /** up：政策の動き／prog：制度／jg：Jグランツの補助金／watch：ウォッチの画面の中の要素（id そのもの） */
  kind: 'up' | 'prog' | 'jg' | 'watch';
  id: string;
  /** 何回めに指したか。同じ相手をもう一度指したときにも動くように、毎回ふやす（あいだに null になっても、もどさない） */
  n: number;
  /**
   * アドレスで来た（リンク・「戻る」「進む」・読み直し・起動）ときの1件か。離れたときの位置へ戻したときは、これには動かさない（App.tsx）。
   * 画面の中で押したもの（「前回からの動き」の行など）には付かない：位置を戻したあとに押しても、動く
   */
  arrived?: true;
}

/** 「制度をさがす」の、どの一覧を、どう絞って出しているか */
export type FindList = Pick<UiState, 'aud' | 'findMode' | 'jgQuery' | 'jgArea' | 'jgSize' | 'jgLimit'>;

export interface UiState {
  view: ViewId;
  /**
   * きょう（日本時間、YYYY-MM-DD）。画面の日付の言い方（「きょうまで」「あと3日」、締切を過ぎたか）は、どれもこれから決める
   * （1つの画面に、2つの「きょう」が出ないように）。開いたままのタブで日付が変わったら、入れかわる（checkDay・state/day.ts）
   */
  today: string;
  /** URL の「#画面/」よりあと（1件を指すIDや、さがす条件）。なければ空文字。読み方は state/route.ts */
  arg: string;
  /**
   * 1件や条件を指すアドレスから、メニュー・リンク・「戻る」で、同じ画面の、画面だけのアドレス（#updates・#watch など）に来た回数。
   * 中身が替わるので、App.tsx は別のページとして扱う（新しく来たら見出しから、「戻る」なら離れたときの位置から）。
   * 画面の中で条件をえらび直したとき・1件を外したときは、ふやさない（ページもフォーカスも動かさない）
   */
  bareN: number;
  /* お金の流れ */
  /** 金額の見かた（兆円・億円／1人あたり／1万円のうち）。どの項目のページかは、アドレス（arg）だけが持つ */
  unit: Unit;
  /* 政策の動き */
  upType: UpdateType | 'all';
  upTheme: ThemeId | 'all';
  upQuery: string;
  /** 人事・入札・会見なども出す */
  upAll: boolean;
  upLimit: number;
  openUp: string | null;
  /**
   * 変わることのページで、いま読んでいる行（lib/changes.ts の行の名前）。openUp の動きに、いくつもの中身がある（予算案・税制改正の大綱）とき、
   * 「AIに聞く」が、どの中身のことかを決めるのに使う。動きの一覧の行（動き1件ぶん）を開いているときと、動きの名前だけのアドレスで来たとき
   * （ホームの「税制改正の大綱を閣議決定」。その動きの全体を見に来ている）は null
   */
  openRow: string | null;
  /* 制度をさがす（いま見せている一覧） */
  aud: AudId;
  findMode: FindMode;
  jgQuery: string;
  jgArea: string;
  /** 設定の従業員（職員）の数で申し込めるものだけにする */
  jgSize: boolean;
  jgLimit: number;
  /**
   * 1件を指すアドレス（#find/制度か補助金）が一覧を替えているあいだ、読む人が自分でえらんでいた一覧。#find に戻ったら、これを出す。
   * null は、いま見せている一覧が、読む人のもの
   */
  findOwn: FindList | null;
  /* 申請の準備 */
  applyId: string | null;
  /* AIに聞く */
  dock: boolean;
  /** ふえたら、質問の入力欄にフォーカスを移す */
  focusAsk: number;
  /** 本文にかぶさっていた「AIに聞く」を、その中のボタンやリンクで画面を開いて閉じた回数。ふえたら、フォーカスを開いた所へ移す（App.tsx の useViewArrival） */
  dockLeft: number;
  /* この端末に保存するもの */
  pf: Profile;
  apps: AppRecords;
  /** ウォッチ（追っている案件・待ち受け・締切・追う分野・前回見た日時） */
  watch: WatchState;
  /**
   * このブラウザーに保存できていないもの（最後に書いたとき、保存に届かなかったもの）。中身は、このタブの中にだけある。
   * ふだんは空。もう一度書いて届けば、外れる
   */
  unsaved: readonly SaveKey[];
  /**
   * ほかのタブで中身が変わっていたので、しなかった操作の番号（state/store.ts の refuse）。0 はなし。
   * 画面は、この番号の操作をしたところで1行そう言う（components/Unsaved.tsx の useStale）。次に何かを書いたら 0 にもどる
   */
  stale: number;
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
  /**
   * ほかのタブが保存を書きかえた・消したことを知らせてもらう。key は「yukue.」より後のキー、null は「どれか分からない（全部見る）」。
   * 戻る・進むでページがそのまま戻ってきたとき・タブがまた見えるようになったとき（その間の知らせを取りこぼしたかもしれない）も null で呼ぶ。
   * 知らせをやめる関数を返す。無ければ知らせは受けない（テスト）
   */
  onStorage?(fn: (key: string | null) => void): () => void;
  /**
   * 日付が変わったかもしれない時（日本時間の0時、タブがまた見えるようになったとき、窓にフォーカスが来たとき）に呼んでもらう。
   * やめる関数を返す。無ければ見張らない（テスト。checkDay を直接呼ぶ）
   */
  onDayCheck?(fn: () => void): () => void;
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
  now: () => new Date(),
  onStorage: fn => {
    const onEvent = (e: StorageEvent): void => {
      let area: Storage | null = null;
      try {
        area = localStorage;
      } catch {
        return;
      }
      // sessionStorage の知らせは見ない。clear()（key が null）は全部
      if (e.storageArea && e.storageArea !== area) return;
      if (e.key === null) fn(null);
      else {
        const key = storage.keyOf(e.key);
        if (key) fn(key);
      }
    };
    const onShow = (e: PageTransitionEvent): void => {
      if (e.persisted) fn(null);
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') fn(null);
    };
    window.addEventListener('storage', onEvent);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onEvent);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  },
  onDayCheck: watchDayInBrowser
};

/** URL の # 以下から画面をえらぶ。知らない名前はホーム。昔の #notes は「このサイトについて」へ */
export function viewFromHash(hash: string): ViewId {
  return parseRoute(hash).view;
}

/** お金の流れの、いまのページ。ほかの画面と、予算に無い項目のアドレスでは、全体 */
export function currentFlow(model: Pick<Model, 'budget'>, st: Pick<UiState, 'view' | 'arg'>): FlowPage {
  return (st.view === 'flow' ? flowPageOf(model.budget, argText(st.arg)) : null) ?? { kind: 'whole' };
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

/**
 * 動きの一覧で、アドレスが1件を指す形（#updates/動き）のとき、その動きのID。条件の形（#updates/list・#updates/type=…）・知らない動きと、
 * 変わることのページで見せる動き（state/updatesPage.ts）なら null。
 * そのときは、一覧の上の「この動き」の節に、その動きだけを開いて出す（components/updates/ListPage.tsx）
 */
export function pointedUpdateId(model: Model, st: Pick<UiState, 'view' | 'arg' | 'today'>): string | null {
  const page = st.view === 'updates' ? updatesPageOf(model, st.arg, st.today) : null;
  return page?.kind === 'list' ? page.pointed : null;
}

/**
 * 政策の動きの一覧を決める条件（種類・分野・ことば・定例の発表）を、アドレスの形にしたもの。開いている動きは入れない。
 * 履歴の項目が覚える一覧の深さ（lib/projects.ts の ListMark）の、どの一覧かの名前に使う
 */
export function updatesListKey(st: Pick<UiState, 'upType' | 'upTheme' | 'upQuery' | 'upAll'>): string {
  return updatesArg({ type: st.upType === 'all' ? '' : st.upType, theme: st.upTheme === 'all' ? '' : st.upTheme, q: st.upQuery, all: st.upAll });
}

/** 政策の動きの、絞り込みも開いた動きもない状態（アドレス #updates と #updates/list） */
const UPDATES_PLAIN: Partial<UiState> = { upType: 'all', upTheme: 'all', upQuery: '', upAll: false, openUp: null, openRow: null, upLimit: PAGE_SIZE };

/** ストアの外から入れるもの */
export interface StoreDeps {
  /** 必須でないファイルを1つ読み直す（App.tsx が入れる。読み直している間と結果は、作り直した model で届く：replaceModel） */
  retryFile?: (key: OptionalKey) => void;
}

export class AppStore {
  /** 画面のデータ。起動のあとに届いたファイルがあれば、それを入れたものに置きかわる（replaceModel） */
  model: Model;
  private readonly env: Env;
  private readonly deps: StoreDeps;
  /**
   * アドレスが指していた相手（#watch/案件、#updates/法案、#find/補助金）が、起動のときには、まだ届いていないファイルの中にあったときの、そのアドレス。
   * 届いたときに、読む人がまだ何もしていなければ、その相手を見せる（replaceModel）
   */
  private pendingArg: { view: ViewId; arg: string } | null = null;
  /** replaceModel の中で状態を変えているところ（読む人の操作ではない） */
  private landing = false;
  private state: UiState;
  private readonly listeners = new Set<() => void>();
  /**
   * 保存の中身（文字のまま）を、このタブが最後に読んだか書いたときのもの。null は「無かった」。
   * いま保存されている文字とくらべて、ほかのタブが書きかえた・消したかを見分ける
   */
  private readonly lastRaw: Record<SaveKey, string | null> = { profile: null, apps: null, watch: null };
  private readonly stopSync: () => void;
  private readonly stopDay: () => void;
  /** 1件を指した数（reveal の n） */
  private revealN = 0;
  /** しなかった操作の数（stale の番号。0 にもどしても、番号はふやしつづける） */
  private staleN = 0;
  /** ほかのタブが書きかえた・消したのを読んだ回数（保存ごと）。頼んでから答えが届くまでに変わったかを見る（setDraftSince） */
  private readonly outsideN: Record<SaveKey, number> = { profile: 0, apps: 0, watch: 0 };

  constructor(model: Model, env: Env = browserEnv, deps: StoreDeps = {}) {
    this.model = model;
    this.env = env;
    this.deps = deps;
    const saved = (key: SaveKey): Partial<UiState> => {
      const r = storage.read(key);
      if (r.ok) this.lastRaw[key] = r.raw;
      return this.patchOf(key, r.ok ? r.raw : null);
    };
    const route = parseRoute(env.readHash());
    this.state = {
      view: route.view,
      arg: route.arg,
      bareN: 0,
      today: todayJst(env.now()),
      unit: 'cho',
      upType: 'all',
      upTheme: 'all',
      upQuery: '',
      upAll: false,
      upLimit: PAGE_SIZE,
      openUp: null,
      openRow: null,
      aud: 'all',
      findMode: 'match',
      jgQuery: '',
      jgArea: '',
      jgSize: false,
      jgLimit: PAGE_SIZE,
      findOwn: null,
      applyId: null,
      // 「AIに聞く」は、はじめは閉じておく（本文を広く使う）。前に開いたままにした人には、広い画面なら開いて出す
      dock: !env.isOverlay() && storage.getRaw('dock') === '1',
      focusAsk: 0,
      dockLeft: 0,
      pf: cleanProfile(null),
      apps: {},
      watch: emptyWatch(env.now()),
      ...saved('profile'),
      ...saved('apps'),
      ...saved('watch'),
      unsaved: [],
      stale: 0,
      reveal: null
    };
    // 直した日時は、保存にも書く（そのままだと、開くたびに「いま」が動き、近づいた締切などを、いつまでも知らせられない）
    if (this.watchFixed) {
      const raw = JSON.stringify(this.state.watch);
      if (storage.setRaw('watch', raw)) this.lastRaw.watch = raw;
    }
    // 1件を指すアドレスで開いたとき（#updates/…　など）は、その1件が見える状態から始める
    this.state = { ...this.state, ...this.arrivalPatch(route.view, route.arg) };
    this.pendingArg = this.waitsForArg(route.view, route.arg) ? { view: route.view, arg: route.arg } : null;
    // 前の版が残した「ログインの再現」の記録は、もう使わないので消す
    storage.del('login');
    this.stopSync = env.onStorage?.(this.syncStorage) ?? (() => undefined);
    this.stopDay = env.onDayCheck?.(this.checkDay) ?? (() => undefined);
  }

  /** ほかのタブの知らせと、日付の見張りをやめる（テスト） */
  dispose = (): void => {
    this.stopSync();
    this.stopDay();
  };

  getState = (): UiState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private set(patch: Partial<UiState>): void {
    // 読む人が何かした（画面を変えた・押した・打った）ら、届いたファイルの相手まで動かすことはしない
    if (!this.landing) this.pendingArg = null;
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.listeners]) fn();
  }

  /**
   * 日付が変わっていれば、きょう（state.today）を入れかえる。どの画面も、同じ描き直しで新しい日付になる。
   * 画面の状態（開いているもの・打った文字・絞り込み）は変えない。読む人の操作ではないので、届くのを待っているアドレスの相手（pendingArg）も残す
   */
  checkDay = (): void => {
    const today = todayJst(this.env.now());
    if (today === this.state.today) return;
    this.landing = true;
    try {
      this.set({ today });
    } finally {
      this.landing = false;
    }
  };

  /* ---------- 起動のあとに届くファイル ---------- */

  /** 必須でないファイルを1つ読み直す（「もう一度読み込む」）。読み直している間は、そのファイルを待っているものとして描く */
  retryFile = (key: OptionalKey): void => this.deps.retryFile?.(key);

  /**
   * アドレスの相手（#watch/案件、#updates/法案、#find/補助金でも制度でもないもの）が見つからず、それが入っているかもしれないファイルを、まだ待っているか
   */
  private waitsForArg(view: ViewId, arg: string): boolean {
    if (!arg) return false;
    const id = argText(arg);
    if (view === 'updates') return updatesTarget(this.model, arg, this.state.today).kind === 'waiting';
    if (view === 'watch') return !this.model.matterOf(id) && fileStatus(this.model.data, 'matters').state === 'waiting';
    if (view === 'find')
      return !this.model.programs.some(p => p.id === id) && !this.model.data.jgrants.items.some(g => g.id === id) && fileStatus(this.model.data, 'jgrants').state === 'waiting';
    return false;
  }

  /**
   * 起動のあとに届いたファイル（App.tsx）を入れて作り直した model にかえる。画面の状態（開いているもの・打った文字・絞り込み・
   * スクロール）は変えない。追っている案件のIDは、届いた案件の一覧にそろえ直す（保存はしない。起動のときと同じ）。
   * アドレスが、まだ届いていなかったものを指していたら（#watch/案件、#updates/法案、#find/補助金）、reveal が true（読む人がまだ何もしていない）のときだけ、
   * それが見える状態にする
   */
  replaceModel = (model: Model, opt: { reveal?: boolean } = {}): void => {
    this.model = model;
    this.summaryCache = null;
    const patch: Partial<UiState> = {};
    const watch = resolveMatterIds(this.state.watch, model.matterIdOf);
    if (watch !== this.state.watch) patch.watch = watch;
    const pending = this.pendingArg;
    if (pending && (pending.view !== this.state.view || pending.arg !== this.state.arg || !opt.reveal)) this.pendingArg = null;
    else if (pending && !this.waitsForArg(pending.view, pending.arg)) {
      this.pendingArg = null;
      Object.assign(patch, this.arrivalPatch(pending.view, pending.arg));
    }
    this.landing = true;
    try {
      this.set(patch);
    } finally {
      this.landing = false;
    }
  };

  private nextReveal(kind: Reveal['kind'], id: string): Reveal {
    return { kind, id, n: ++this.revealN };
  }

  /* ---------- 画面の切り替え ---------- */

  /** URL の # が変わったとき。1件を指すアドレスなら、その1件が見える状態にする。指していなければ、前に指した1件（reveal）は残さない */
  show = (hash: string): void => {
    const { view, arg } = parseRoute(hash);
    if (view === this.state.view && arg === this.state.arg) return;
    // 同じ画面の、1件や条件を指すアドレス（#updates/動き、#find/制度、#watch/案件、#me/項目 など）から、画面だけのアドレスへ
    const bareN = this.state.bareN + (view === this.state.view && !arg ? 1 : 0);
    this.set({ view, arg, bareN, ...this.arrivalPatch(view, arg) });
  };

  /** アドレスで来たときの書きかえ。見せる1件（reveal）には、アドレスで来た印を付ける。1件を指していなければ、前の1件は残さない */
  private arrivalPatch(view: ViewId, arg: string): Partial<UiState> {
    const patch = this.patchForArg(view, arg);
    return { ...patch, reveal: patch.reveal ? { ...patch.reveal, arrived: true } : null };
  }

  /**
   * 1件を指すアドレス（#updates/動き、#find/制度か補助金、#watch/案件、#apply/制度）で来たときに、
   * その1件が見える状態にするための書きかえ。知らない相手なら何もしない（その画面の、いつもの状態を出す）。
   * 条件つきの一覧や、1件だけを出す画面（#flow/項目、#projects/…、#search/…、#project/…、#payee/…）は、画面が arg をそのまま読む。
   */
  private patchForArg(view: ViewId, arg: string): Partial<UiState> {
    // 政策の動きは、アドレスが絞り込みと開いている動きを持つ（#updates・#updates/条件）。1件を指す形（#updates/動き）は、その1件
    if (view === 'updates') return this.updatesArrival(arg);
    const id = argText(arg);
    if (view === 'find') {
      if (this.model.programs.some(p => p.id === id)) return this.programPatch(id);
      if (this.model.data.jgrants.items.some(g => g.id === id)) return this.jgrantPatch(id);
      return this.ownList();
    }
    // 申請の準備は、制度を指していないアドレスなら、準備の記録の一覧（「戻る」で、一覧から開いた制度がまた出ないように）
    if (!arg) return view === 'apply' ? { applyId: null } : {};
    if (view === 'watch') return this.model.matterOf(id) ? { reveal: this.nextReveal('watch', this.watchTarget(id)) } : {};
    if (view === 'apply') {
      // 段階つきのアドレス（#apply/制度/段階）も、制度のIDだけで見る（applyArgOf）。知らない制度なら何もしない（画面が「見つからない」を出す）
      const pid = applyArgOf(arg).id;
      return this.model.programs.some(p => p.id === pid && p.apply) ? { applyId: pid } : {};
    }
    return {};
  }

  /**
   * 画面を変える。そのさき（arg）は、patch に入れたときだけ付く。入れなければ、画面だけの URL になる。
   * 見せる1件（reveal）も、patch に入れたときだけ。前の画面で指した1件を残すと、フォーカスがそこへ行く（App.tsx の useViewArrival）
   */
  go = (view: ViewId, patch: Partial<UiState> = {}): void => {
    const arg = patch.arg ?? '';
    // 政策の動きは、アドレスが絞り込みを持つ。画面だけのアドレス（#updates）で開くときは、前の絞り込みを残さない（読み直しても同じ一覧）
    // 制度をさがすも、1件を指していなければ、読む人がえらんだ一覧（patch がえらぶ所だけを変える）
    const plain = arg ? {} : view === 'updates' ? UPDATES_PLAIN : view === 'find' ? this.ownList() : {};
    this.set({ reveal: null, ...plain, ...patch, view, arg });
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

  /**
   * どの画面からでも、その項目のページ（#flow/項目）を開く。予算に無い項目なら、全体（#flow）。
   * jump は、開いたあとで見せる所（ページの中の要素の id。「防衛の事業を見る」）
   */
  selectFlow = (id: string, jump?: string): void => {
    const known = flowPageOf(this.model.budget, id) !== null;
    this.go('flow', { arg: known ? textArg(id) : '', ...(known && jump ? { reveal: this.nextReveal('watch', jump) } : {}) });
  };

  setUnit = (unit: Unit): void => this.set({ unit });

  /* ---------- 政策の動き ---------- */
  /*
   * アドレスの形（state/route.ts の updatesArg・updatesCondsOf。どのページで開くかは state/updatesPage.ts）：
   *   #updates                        変わることのページ。行の開け閉めは、アドレスに書かない
   *   #updates/list                   動きの一覧（絞り込みなし）
   *   #updates/type=law&q=…&open=…    一覧の絞り込み（種類・分野・ことば・定例の発表）と、一覧の中で開いている動き
   *   #updates/動き                   1件を指す形。変わることのページに行があれば、その行を開いて見せる。
   *                                   無ければ、一覧の上の「この動き」の節に、その動きを開いて出す（一覧は上から、絞り込みなし）
   * 一覧で押してえらぶ条件（種類・分野・定例の発表・条件を外す）は履歴に積み（「戻る」で前の条件へ）、打ったことばと、行を開く・たたむのは
   * 積まずに書きかえる。1件を指す形から条件を変えたり、一覧の行を開いたりすると、条件の形になる（「この動き」の節は消える）。
   * 「もっと見る」の深さは、履歴の項目が覚える（components/updates/ListPage.tsx が書く。来たときに読む：updatesArrival）
   */

  setUpType = (upType: UpdateType | 'all'): void => this.chooseUp({ upType, openUp: null });
  setUpTheme = (upTheme: ThemeId | 'all'): void => this.chooseUp({ upTheme, openUp: null });
  /** 打ったことば（日本語の変換中の文字は来ない：components/updates/ListPage.tsx の useTypedWords）。履歴は積まない */
  setUpQuery = (upQuery: string): void => this.replaceUp({ upQuery, upLimit: PAGE_SIZE });
  setUpAll = (upAll: boolean): void => this.chooseUp({ upAll });
  /** 条件の札の「×」：ことばの条件を外す（打ち直しではなく、えらんで外すので、履歴に積む） */
  clearUpQuery = (): void => this.chooseUp({ upQuery: '' });
  /** 0件の知らせの「条件を外す」：種類・分野・ことばをまとめて外す（履歴に1つだけ積む） */
  clearUpConds = (): void => this.chooseUp({ upType: 'all', upTheme: 'all', upQuery: '' });
  /**
   * 一覧の行を開く・たたむ（履歴は積まない）。1件を指す形（#updates/動き）では、一覧の行は開いていないので、押した行を開き、
   * 条件の形（#updates/open=…）になる。「この動き」の節の行を開く・たたむのは toggleHere
   */
  toggleUp = (id: string): void => {
    const openUp = this.pointedUp() ? id : this.state.openUp === id ? null : id;
    this.replaceUp({ openUp, openRow: null });
  };
  /** 「この動き」の節の行を開く・たたむ。アドレス（#updates/動き）は変えない */
  toggleHere = (id: string): void => this.set({ openUp: this.state.openUp === id ? null : id, openRow: null });
  moreUpdates = (): void => this.set({ upLimit: this.state.upLimit + PAGE_SIZE });

  /** 変わることのページの行（key）を開いた・閉じた：いま読んでいる動きとして覚える（「AIに聞く」の「この件」が、これを指す）。アドレスは変えない */
  readChange = (key: string, open: boolean): void => {
    if (open) return this.set(this.readRow(key));
    // 動きの名前だけで来たとき（openRow が null）に開いているのは、その動きの1つめの行
    const { openUp, openRow } = this.state;
    if (key === (openRow ?? openUp)) this.set({ openUp: null, openRow: null });
  };
  /** いま読んでいる行と、その動き。動きの記録が無い行（一覧の上限で落ちた法案）なら、どちらも無し */
  private readRow(key: string): Pick<UiState, 'openUp' | 'openRow'> {
    const id = idOfKey(key);
    return this.model.upById.has(id) ? { openUp: id, openRow: key } : { openUp: null, openRow: null };
  }
  /** 変わることのページの行（key は lib/changes.ts の行の名前）を、開いて見せる（帯の「くわしく見る」）。アドレスは変えない */
  showChange = (key: string): void => this.set({ ...this.readRow(key), reveal: this.nextReveal('up', key) });

  /** 種類と分野を決めて、動きの一覧を開く（チャットや、ホームのテーマから）。アドレスは #updates/条件。どちらも無ければ、変わることのページ（#updates） */
  showUpdates = (type: string, theme: string): void => {
    if (!isUpdateType(type) && !isThemeId(theme)) return this.go('updates');
    const patch: Partial<UiState> = {
      upType: isUpdateType(type) ? type : 'all',
      upTheme: isThemeId(theme) ? theme : 'all',
      upQuery: '',
      upAll: false,
      openUp: null,
      openRow: null,
      upLimit: PAGE_SIZE
    };
    this.go('updates', { ...patch, arg: this.updatesArgOf({ ...this.state, ...patch }) });
  };

  /** いま、一覧の上の「この動き」に出している動きのID（アドレスが1件を指す形のとき） */
  private pointedUp(): string | null {
    return pointedUpdateId(this.model, this.state);
  }

  /** 絞り込みと開いている動きを、アドレスの条件の形にする（何も無ければ #updates/list） */
  private updatesArgOf(st: Pick<UiState, 'upType' | 'upTheme' | 'upQuery' | 'upAll' | 'openUp'>): string {
    return updatesArg({ type: st.upType === 'all' ? '' : st.upType, theme: st.upTheme === 'all' ? '' : st.upTheme, q: st.upQuery, all: st.upAll, open: st.openUp ?? '' });
  }

  /**
   * 1件を指す形（#updates/動き）から条件の形へ移るとき、「この動き」の節で開いていた動きは持ち越さない（一覧の行は開いていない。
   * 持ち越すと、アドレスに open= が付いて、一覧のうしろのほうの行が、押していないのに開く）
   */
  private leavePointed(patch: Partial<UiState>): Partial<UiState> {
    return this.pointedUp() && !('openUp' in patch) ? { ...patch, openUp: null } : patch;
  }

  /** 押してえらんだ条件：一覧は最初の60件から。アドレスは条件の形で、履歴に積む */
  private chooseUp(given: Partial<UiState>): void {
    const patch = this.leavePointed(given);
    const next = { ...this.state, upLimit: PAGE_SIZE, ...patch };
    this.go('updates', { ...patch, upLimit: PAGE_SIZE, arg: this.updatesArgOf(next) });
  }

  /** 打ったことば・行の開け閉め：アドレスは条件の形で、履歴は積まずに書きかえる（setArg と同じ） */
  private replaceUp(given: Partial<UiState>): void {
    const patch = this.leavePointed(given);
    const arg = this.updatesArgOf({ ...this.state, ...patch });
    this.set({ ...patch, arg });
    const path = routePath('updates', arg);
    if (this.env.readHash() === path) return;
    if (this.env.replaceHash) this.env.replaceHash(path);
    else this.env.writeHash(path);
  }

  /**
   * アドレスで政策の動きに来たとき（リンク・「戻る」「進む」・読み直し・起動）の状態。
   * 一覧の深さは、その履歴の項目が覚えていれば、それ（lib/projects.ts の arrivalLimit。位置も覚えている項目だけ）。
   * 開いている動き（open=）が一覧のうしろのほうなら、そこまで出して、そこまで動かす。知らない1件のIDなら、何も変えない（画面が「見つからない」の1行）
   */
  private updatesArrival(arg: string): Partial<UiState> {
    if (!arg) return UPDATES_PLAIN;
    const conds = updatesCondsOf(arg);
    if (!conds) return this.pointPatch(argText(arg), arrivalLimit(currentEntry(), UPDATES_LIST) ?? PAGE_SIZE) ?? {};
    const st: Pick<UiState, 'upType' | 'upTheme' | 'upQuery' | 'upAll'> = {
      upType: isUpdateType(conds.type) ? conds.type : 'all',
      upTheme: isThemeId(conds.theme) ? conds.theme : 'all',
      upQuery: conds.q,
      upAll: conds.all
    };
    const open = conds.open || null;
    let upLimit = arrivalLimit(currentEntry(), updatesListKey(st)) ?? PAGE_SIZE;
    if (open) {
      const at = filterUpdates(this.model.updates, { type: st.upType, theme: st.upTheme, query: st.upQuery, showAll: st.upAll }).findIndex(u => u.id === open);
      if (at >= 0) upLimit = Math.max(upLimit, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE);
    }
    return { ...st, openUp: open, openRow: null, upLimit, ...(open && this.model.upById.has(open) ? { reveal: this.nextReveal('up', open) } : {}) };
  }

  /**
   * 1件を指す形（#updates/動き）の状態。いまのデータに無い1件なら null。
   *   変わることのページに行がある：その行まで動かす（行は、指されたら開く：components/updates/openRows.ts）
   *   無い：その動きを、一覧の上の「この動き」の節に開いて出し、そこまで動かす。
   *         一覧は上から、絞り込みなし（ふだん外している発表でも、節には出す。一覧はふだんのまま）。limit は一覧の深さ
   */
  private pointPatch(id: string, limit: number): Partial<UiState> | null {
    const page = updatesPageOf(this.model, textArg(id), this.state.today);
    const row = page.kind === 'changes' ? page.key : page.pointed;
    if (row === null) return null;
    const read = page.kind === 'changes' ? this.readRow(row) : { openUp: this.model.upById.has(row) ? row : null };
    // 動きの名前だけのアドレス（1つめの行が開く）なら、読んでいるのは、その動きの全体
    return { ...UPDATES_PLAIN, upLimit: limit, ...read, ...(read.openUp === row && { openRow: null }), reveal: this.nextReveal('up', row) };
  }

  /** 1件の動きを開く。アドレスは #updates/動き になる（新しい履歴の項目なので、一覧は最初の60件から） */
  openUpdate = (id: string): void => {
    this.go('updates', { ...(this.pointPatch(id, PAGE_SIZE) ?? UPDATES_PLAIN), arg: textArg(id) });
  };

  /* ---------- 制度をさがす ---------- */

  /*
   * どのアドレスが、どの一覧を見せるか：
   *   #find                   読む人が最後にえらんだ一覧（どの一覧か・立場・補助金のことばと地域・どこまで出したか）
   *   #find/制度か補助金       その1件がある一覧。読む人がえらんだ一覧は findOwn に取っておき、#find に戻ったら出す
   * 1件を指すアドレスで、ほかの一覧や立場をえらんだら、アドレスから1件を外す（履歴に積むので、「戻る」で1件へもどる）
   */

  /** 読む人がえらんだ一覧を、見せている一覧にもどす */
  private ownList(): Partial<UiState> {
    return this.state.findOwn ? { ...this.state.findOwn, findOwn: null } : {};
  }

  /** 1件を指すアドレスが一覧を替える前に、読む人がえらんだ一覧を取っておく（1件から別の1件へ移ったときは、はじめのもの） */
  private keepList(): FindList {
    const { aud, findMode, jgQuery, jgArea, jgSize, jgLimit, findOwn } = this.state;
    return findOwn ?? { aud, findMode, jgQuery, jgArea, jgSize, jgLimit };
  }

  // 立場は、すべての制度の一覧を絞る
  setAud = (aud: AudId): void => this.chooseList(this.state.arg ? { aud, findMode: 'all' } : { aud });
  setFindMode = (findMode: FindMode): void => this.chooseList({ findMode });

  /** 読む人が一覧をえらんだ。ほかの画面からなら「制度をさがす」を開く */
  private chooseList(patch: Partial<FindList>): void {
    if (this.state.view === 'find' && !this.state.arg) this.set(patch);
    else this.go('find', patch);
  }

  /** 立場で絞って「制度をさがす」を開く（チャットの答えのボタン）。matched なら「あなたに合う制度」を開く */
  showPrograms = (aud: string, matched = false): void => {
    this.go('find', { aud: isAudId(aud) ? aud : 'all', findMode: matched ? 'match' : 'all' });
  };

  private programPatch(id: string): Partial<UiState> {
    return { aud: 'all', findMode: 'all', findOwn: this.keepList(), reveal: this.nextReveal('prog', id) };
  }

  /** 1つの制度を、すべての制度の一覧の中で見せる。アドレスは #find/制度 になる */
  showProgram = (id: string): void => {
    this.go('find', { ...this.programPatch(id), arg: textArg(id) });
  };

  private jgrantPatch(id: string): Partial<UiState> {
    const list = filterJGrants(this.model.data.jgrants.items, { query: '', area: '' }, this.state.today);
    const at = list.findIndex(g => g.id === id);
    const jgLimit = Math.max(PAGE_SIZE, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE);
    return { findMode: 'jgrants', jgQuery: '', jgArea: '', jgSize: false, jgLimit, findOwn: this.keepList(), reveal: this.nextReveal('jg', id) };
  }

  /** Jグランツの補助金を1件、受付中の一覧の中で見せる（絞り込みは外し、その件まで表示をふやす）。アドレスは #find/補助金 になる */
  showJGrant = (id: string): void => {
    this.go('find', { ...this.jgrantPatch(id), arg: textArg(id) });
  };

  /**
   * 受付中の補助金（Jグランツ）の一覧を、答えで絞ったことば・地域で開く（チャットの答えのボタン。答えの「…はN件です」と同じ数が並ぶように、
   * 答えで絞っていなければ、何も絞らない。読む人が一覧の上で打ったことば・えらんだ地域は、ほかの道（画面の切りかえ・ホームのリンク）では残る）
   */
  showJGrantList = (jgQuery = '', jgArea = ''): void => {
    this.go('find', { findMode: 'jgrants', jgQuery, jgArea, jgSize: false, jgLimit: PAGE_SIZE });
  };

  // 補助金を指すアドレス（#find/補助金）の画面で絞ったら、その一覧が、読む人のえらんだ一覧になる（その1件は、上に出たまま）
  setJgQuery = (jgQuery: string): void => this.set({ jgQuery, jgLimit: PAGE_SIZE, findOwn: null });
  setJgArea = (jgArea: string): void => this.set({ jgArea, jgLimit: PAGE_SIZE, findOwn: null });
  setJgSize = (jgSize: boolean): void => this.set({ jgSize, jgLimit: PAGE_SIZE, findOwn: null });
  moreJGrants = (): void => this.set({ jgLimit: this.state.jgLimit + PAGE_SIZE });

  /* ---------- 設定 ---------- */

  /* ---------- この端末への保存 ---------- */

  /**
   * 保存の中身（文字）を、画面の状態に読み直す。形のちがう部分は捨てる（cleanProfile・cleanAppRecords・cleanWatch）。
   * こわれていても止まらない（読めなければ、何も保存されていないのと同じにする）
   */
  private patchOf(key: SaveKey, raw: string | null): Partial<UiState> {
    let v: unknown = null;
    try {
      v = raw == null ? null : (JSON.parse(raw) as unknown);
    } catch {
      // JSON でない値は、無いのと同じ
    }
    try {
      if (key === 'profile') return { pf: cleanProfile(v) };
      if (key === 'apps') return { apps: cleanAppRecords(v) };
      return { watch: this.readWatch(v) };
    } catch {
      return key === 'profile' ? { pf: cleanProfile(null) } : key === 'apps' ? { apps: {} } : { watch: emptyWatch(this.env.now()) };
    }
  }

  /** readWatch が、いちばんあとに読んだ中身の日時を直したか */
  private watchFixed = false;

  /**
   * 保存されていたウォッチを読む。画面の日付の関数が扱えない「確認した日時」（とても遠い年など）はいまにし、
   * 読めない日付の締切は捨てる（そのままだと、画面が出なくなることがある）。いまより先の日時の控えも、いまにする（直したら watchFixed）。
   * 追っている案件のIDは、いまの案件のIDにそろえる
   */
  private readWatch(v: unknown): WatchState {
    const now = this.env.now();
    const saved = cleanWatch(v, now);
    const watch = repairWatchDates(saved, now);
    this.watchFixed = watch !== saved;
    return resolveMatterIds(watch, this.model.matterIdOf);
  }

  /**
   * 書く前に、いま保存されている中身を読む。ほかのタブが書きかえた・消したなら、画面の状態をそれにして true を返す
   * （このタブが前に読んだ中身をもとにすると、ほかのタブが足したものを消したり、消したものを書き戻したりする）。
   * true のとき、呼ぶ側は、古い画面に向けた操作（切りかえ・外す・書きかえ）をしないで、refuse で終える。画面が変わり、操作したところに1行出るので、
   * 利用者は、いまの中身を見て押し直せる。
   * 知らせを取りこぼしたタブなので、ほかの保存（設定・ウォッチ・申請の記録）も読み直して、画面全体をいまの中身にそろえる。
   * このタブで保存できていないもの（unsaved）は、このタブの中身がいちばん新しいので、そのまま使う（false）
   */
  private fresh(key: SaveKey): boolean {
    if (this.state.unsaved.includes(key)) return false;
    const r = storage.read(key);
    if (!r.ok || r.raw === this.lastRaw[key]) return false;
    this.syncStorage(null);
    return true;
  }

  /** ほかのタブで中身が変わっていたので、操作をしなかったと残す（画面が、操作したところで1行そう言う）。false を返す */
  private refuse(): false {
    this.staleN++;
    this.set({ stale: this.staleN });
    return false;
  }

  /**
   * 書いて、保存に届いたかを unsaved にのこす（状態の書きかえは返すだけ。呼ぶ側が中身といっしょに set する）。
   * 操作をしたので、「しなかった」の1行（stale）は消す
   */
  private write(key: SaveKey, value: unknown): Partial<UiState> {
    const raw = JSON.stringify(value);
    const ok = storage.setRaw(key, raw);
    if (ok) this.lastRaw[key] = raw;
    return { ...this.markSaved(key, ok), ...(this.state.stale ? { stale: 0 } : {}) };
  }

  private markSaved(key: SaveKey, ok: boolean): Partial<UiState> {
    const has = this.state.unsaved.includes(key);
    if (ok === !has) return {};
    return { unsaved: ok ? this.state.unsaved.filter(k => k !== key) : [...this.state.unsaved, key] };
  }

  /** 消して、保存に残っていないことを覚える。消したものは、保存できていないものからも外す（このタブの中身も消すので） */
  private removeKeys(keys: readonly SaveKey[]): Partial<UiState> {
    for (const k of keys) {
      storage.del(k);
      const r = storage.read(k);
      this.lastRaw[k] = r.ok ? r.raw : null;
    }
    const unsaved = this.state.unsaved.filter(k => !keys.includes(k));
    return { ...(unsaved.length === this.state.unsaved.length ? {} : { unsaved }), ...(this.state.stale ? { stale: 0 } : {}) };
  }

  /**
   * ほかのタブが保存を書きかえた・消したとき（key が null なら、どれか分からないので全部見る）。いま保存されている中身を、画面に出す。
   * このタブで保存できていない中身は、ほかのタブが書いても残す（このタブを閉じると消えることは、画面が言っている）。
   * ほかのタブが消したとき（「すべて消す」など）は、このタブの中身も消す
   */
  syncStorage = (key: string | null): void => {
    let patch: Partial<UiState> = {};
    let unsaved = this.state.unsaved;
    /** 保存できていないものの、保存されている中身だけが変わった（画面の中身はそのまま。「このタブだけ」の見分けが変わるので描き直す） */
    let kept = false;
    for (const k of SAVE_KEYS) {
      if (key !== null && key !== k) continue;
      const r = storage.read(k);
      if (!r.ok || r.raw === this.lastRaw[k]) continue;
      this.lastRaw[k] = r.raw;
      this.outsideN[k]++;
      if (unsaved.includes(k) && r.raw !== null) {
        kept = true;
        continue;
      }
      unsaved = unsaved.filter(x => x !== k);
      patch = { ...patch, ...this.patchOf(k, r.raw) };
    }
    if (unsaved !== this.state.unsaved) patch.unsaved = unsaved;
    if (Object.keys(patch).length || kept) this.set(patch);
  };

  /**
   * 保存できていないもの（unsaved）を、もう一度書く（空きができた・保存を止める設定を外した など）。ぜんぶ届いたら true。
   * このタブの中身がいちばん新しいので、そのまま書く（次の操作で書くときと同じ）。届かなかったものは、unsaved のまま
   */
  saveAgain = (): boolean => {
    const { pf, apps, watch, unsaved } = this.state;
    const value: Record<SaveKey, unknown> = { profile: pf, apps, watch };
    for (const k of unsaved) this.set(this.write(k, value[k]));
    return this.state.unsaved.length === 0;
  };

  /* ---------- 設定 ---------- */

  /**
   * 設定を変えて、保存する。変えたら true。
   * ほかのタブが設定を変えていた（知らせを取りこぼした）ときは、保存されている設定を画面に出すだけで、変えない（false）
   */
  private savePf(change: (pf: Profile) => Profile, patch: Partial<UiState> = {}): boolean {
    if (this.fresh('profile')) return this.refuse();
    const pf = change(this.state.pf);
    this.set({ ...patch, pf, ...this.write('profile', pf) });
    return true;
  }

  /** 1つの項目をえらび直す（選ぶ欄）。値が変わったときだけ保存して、true を返す */
  setProfileField = <K extends keyof Profile>(key: K, value: Profile[K]): boolean => {
    if (this.fresh('profile')) return this.refuse();
    if (this.state.pf[key] === value) return false;
    return this.savePf(pf => ({ ...pf, [key]: value }));
  };

  /**
   * 打って入れる項目（従業員の数・年数）。値が変わったときだけ保存して、true を返す。
   * ほかのタブが設定を変えていても、同じ立場の設定がまだあれば、いま保存されている設定に、この欄だけを重ねる（打った1字・貼りつけた文を落とさない）。
   * 設定が消えていた・立場が変わっていた（打っていた欄が、もう画面にない）ときは、書かない
   */
  typeProfileField = <K extends keyof Profile>(key: K, value: Profile[K]): boolean => {
    const kind = this.state.pf.kind;
    if (this.fresh('profile') && (!kind || this.state.pf.kind !== kind)) return this.refuse();
    if (this.state.pf[key] === value) return false;
    const pf = { ...this.state.pf, [key]: value };
    this.set({ pf, ...this.write('profile', pf) });
    return true;
  };

  toggleKind = (kind: KindId): boolean => this.savePf(pf => ({ ...pf, kind: pf.kind === kind ? '' : kind }));
  toggleKid = (v: KidsId): boolean => this.savePf(pf => ({ ...pf, kids: toggleKid(pf.kids, v) }));
  toggleAim = (v: AimId): boolean => this.savePf(pf => ({ ...pf, aims: toggleAim(pf.aims, v) }));

  /** 「例でためす」。制度をさがすでは、合う制度の一覧をえらんだことになる */
  usePreset = (id: PresetId): boolean => {
    if (!this.savePf(pf => applyPreset(id, pf), { ...this.ownList(), findMode: 'match' })) return false;
    if (this.state.view === 'find') this.setFindMode('match');
    return true;
  };

  setSendToAi = (sendToAi: boolean): boolean => this.savePf(pf => ({ ...pf, sendToAi }));

  /** この端末の設定と申請の記録を消す */
  wipe = (): void => {
    this.set({ pf: cleanProfile(null), apps: {}, ...this.removeKeys(['profile', 'apps']) });
  };

  /**
   * ファイルから読み込んだ中身（読み直しずみの設定・申請の記録・ウォッチ）で置きかえる。保存して、画面にすぐ出す（読み込み直さない）。
   * 追っている案件のIDは、起動のときと同じく、いまの案件のIDにそろえる。
   * 保存に届かなければ、書いた分を前の中身にもどし、画面も変えずに false（「何も変えていません」と言えるように）
   */
  restore = (d: { pf: Profile; apps: AppRecords; watch: WatchState }): boolean => {
    const watch = resolveMatterIds(d.watch, this.model.matterIdOf);
    const before = SAVE_KEYS.map(k => [k, storage.read(k)] as const);
    const raw: Record<SaveKey, string> = { profile: JSON.stringify(d.pf), apps: JSON.stringify(d.apps), watch: JSON.stringify(watch) };
    if (!SAVE_KEYS.every(k => storage.setRaw(k, raw[k]))) {
      for (const [k, r] of before) {
        if (!r.ok) continue;
        if (r.raw === null) storage.del(k);
        else storage.setRaw(k, r.raw);
      }
      return false;
    }
    for (const k of SAVE_KEYS) this.lastRaw[k] = raw[k];
    this.set({ pf: d.pf, apps: d.apps, watch, unsaved: [], stale: 0 });
    return true;
  };

  /* ---------- ウォッチ ---------- */

  private summaryCache: { watch: WatchState; today: string; sum: WatchSummary } | null = null;

  /** いまのウォッチの中身と、前回見たときからの変化。ナビの数字・ホーム・ウォッチの画面は、どれもこれを使う（きょうは state.today） */
  watchSummary = (): WatchSummary => {
    const today = this.state.today;
    const watch = this.state.watch;
    const c = this.summaryCache;
    if (c && c.watch === watch && c.today === today) return c.sum;
    const sum = summarizeWatch(watch, this.model.watchIndex, { matterOf: this.model.matterOf, themeName: this.model.themeName }, today);
    this.summaryCache = { watch, today, sum };
    return sum;
  };

  /** 保存する。変える前に this.fresh('watch') で、いま保存されている中身にそろえておく（古い画面に向けた操作なら、そこで終える） */
  private saveWatch(watch: WatchState, patch: Partial<UiState> = {}): void {
    this.set({ ...patch, watch, ...this.write('watch', watch) });
  }

  /** いまの日時（ISO）。ウォッチの控えに書く */
  private nowIso = (): string => this.env.now().toISOString();

  private storedCache: { raw: string | null; watch: WatchState } | null = null;

  /**
   * このブラウザーにいま保存されているウォッチ（このタブが最後に読んだか書いたときの中身。読めない環境では、何も無い）。
   * ウォッチが保存できていないあいだ（unsaved）、どれがこのタブの中だけのものかを見分けるのに使う（components/WatchBits.tsx・chat/watch.ts）
   */
  storedWatch = (): WatchState => {
    const raw = this.lastRaw.watch;
    if (this.storedCache && this.storedCache.raw === raw) return this.storedCache.watch;
    const watch = this.patchOf('watch', raw).watch ?? emptyWatch(this.env.now());
    this.storedCache = { raw, watch };
    return watch;
  };

  /** ウォッチの画面を開く。target があれば、その要素（wm-…／ws-…／wd-… など）まで動かす */
  showWatch = (target?: string): void => {
    this.go('watch', target ? { reveal: this.nextReveal('watch', target) } : {});
  };

  /** 案件を指す要素の id。ウォッチ中ならその行（wm-…）、まだなら、上に出す中身（wa-…。「足す」ボタンと同じ id） */
  private watchTarget(matterId: string): string {
    return (this.isWatching(matterId) ? 'wm-' : 'wa-') + matterId;
  }

  /** 1つの案件を指してウォッチの画面を開く。アドレスは #watch/案件 になる */
  showMatter = (matterId: string): void => {
    this.go('watch', { arg: textArg(matterId), reveal: this.nextReveal('watch', this.watchTarget(matterId)) });
  };

  isWatching = (matterId: string): boolean => this.state.watch.matters.some(m => m.id === matterId);

  /**
   * 案件をウォッチに足す。足したときは true（すでにあれば何もしない）。
   * 足すだけなので、ほかのタブが変えていても、いまの中身に足す（「AIに聞く」で頼んだときも、答えのとおりになる）
   */
  watchMatter = (id: string): boolean => {
    this.fresh('watch');
    if (this.isWatching(id)) return false;
    const m = this.model.matterOf(id);
    if (!m) return false;
    const w = this.state.watch;
    this.saveWatch({ ...w, matters: [...w.matters, this.noteMatter(id, m, this.nowIso())] });
    return true;
  };

  unwatchMatter = (id: string): void => {
    if (this.fresh('watch')) {
      this.refuse();
      return;
    }
    const w = this.state.watch;
    if (!w.matters.some(m => m.id === id)) return;
    this.saveWatch({ ...w, matters: w.matters.filter(m => m.id !== id) });
  };

  /** 「ウォッチする／ウォッチ中」。足したときは true（ほかのタブが変えていたときは、画面をそれにするだけで false） */
  toggleMatter = (id: string): boolean => {
    if (this.fresh('watch')) return this.refuse();
    if (this.isWatching(id)) {
      this.unwatchMatter(id);
      return false;
    }
    return this.watchMatter(id);
  };

  /**
   * 案件の、いまの段階と出来事を控える（lib/watch.ts の watchedMatter）。案件のファイルがそろっていなければ、見せたものは日時だけ
   * （動きだけから組み立てた代わりの案件には、前からの出来事が無い。届いたあとで、それを新しいと言わないように）
   */
  private noteMatter = (id: string, m: Matter, at: string): WatchedMatter => {
    const noted = watchedMatter(id, m, this.model.watchIndex, at);
    return fileStatus(this.model.data, 'matters').state === 'ready' ? noted : { ...noted, shown: { at } };
  };

  /** いま合っているものを、見せたものとして控える（lib/watch.ts の Shown）。補助金のファイルは、起動のあとに届く */
  private standNow = (c: Condition, at: string): Condition => ({
    ...c,
    shown: shownHits(c, this.model.watchIndex, this.state.today, this.model.themeName, at, fileStatus(this.model.data, 'jgrants').state === 'ready')
  });

  /**
   * 待ち受けを足す。同じもの（lib/watch.ts の nearCondition）がすでにあれば、足さずにそれを返す。
   * 都道府県などを変えたあとで、同じことばを入れたときは、前のものと、その場所で入れかえる（swapOf）。
   * 足せる数まで来ていれば、足さずに null（ウォッチの「待ち受け」の節へ動く。そこに、そう書いてある：components/watch/Stands.tsx）。
   * 足すだけなので、ほかのタブが変えていても、いまの中身に足す
   */
  addCondition = (c: Condition): Condition | null => {
    this.fresh('watch');
    const w = this.state.watch;
    const near = nearCondition(w.conds, c);
    if (near) return near;
    const clean = cleanCondition(c);
    if (!clean) return null;
    const old = swapOf(w.conds, clean);
    if (!old && w.conds.length >= STANDS_MAX) {
      this.showWatch('w-sh');
      return null;
    }
    // 前のものの控えは、条件がちがうので使わない
    const saved = this.standNow({ ...clean, shown: undefined }, this.nowIso());
    this.saveWatch({ ...w, conds: old ? w.conds.map(x => (x === old ? saved : x)) : [saved, ...w.conds] });
    return saved;
  };

  removeCondition = (id: string): void => {
    if (this.fresh('watch')) {
      this.refuse();
      return;
    }
    const w = this.state.watch;
    this.saveWatch({ ...w, conds: w.conds.filter(c => c.id !== id) });
  };

  /** 締切をウォッチしているか。同じ補助金なら、ちがう入口（Jグランツ・制度・動き）のキーでも同じものとみなす */
  isDeadlineWatched = (key: string): boolean => {
    const k = canonicalKey(this.model.watchIndex, key);
    return this.state.watch.deadlines.some(d => canonicalKey(this.model.watchIndex, d.key) === k);
  };

  /**
   * 「締切をウォッチ」。データに締切のないものは足さない。足したときは true。控えるキーは、同じものに共通のキー。
   * ほかのタブが変えていたときは、画面をそれにするだけで false
   */
  toggleDeadline = (key: string): boolean => {
    if (this.fresh('watch')) return this.refuse();
    const w = this.state.watch;
    const index = this.model.watchIndex;
    const k = canonicalKey(index, key);
    if (this.isDeadlineWatched(key)) {
      this.saveWatch({ ...w, deadlines: w.deadlines.filter(d => canonicalKey(index, d.key) !== k) });
      return false;
    }
    const entry = watchedDeadline(index, k, this.nowIso());
    if (!entry) return false;
    this.saveWatch({ ...w, deadlines: [...w.deadlines, entry] });
    return true;
  };

  toggleFollow = (theme: ThemeId): void => {
    if (this.fresh('watch')) {
      this.refuse();
      return;
    }
    const w = this.state.watch;
    const follow = w.follow.includes(theme) ? w.follow.filter(t => t !== theme) : [...w.follow, theme];
    this.saveWatch({ ...w, follow });
  };

  /**
   * 1つを外して、もどすための控え（lib/removed.ts。putBack に渡す）を返す。id は、案件・待ち受けの ID、締切のキー（同じ補助金の、ほかの入口のキーでもよい）、制度の ID。
   * 無いもの・ほかのタブが変えていたとき（画面をそれにするだけ）は null
   */
  takeOut = (kind: Removed['kind'], id: string): Removed | null => {
    if (kind === 'app') {
      if (this.fresh('apps')) return this.refuse() || null;
      const item = this.state.apps[id];
      if (!item) return null;
      const { [id]: _, ...apps } = this.state.apps;
      this.set({ apps, ...this.write('apps', apps) });
      return { kind, id, item };
    }
    if (this.fresh('watch')) return this.refuse() || null;
    const w = this.state.watch;
    if (kind === 'matter') {
      const at = w.matters.findIndex(m => m.id === id);
      if (at < 0) return null;
      this.saveWatch({ ...w, matters: w.matters.filter((_, i) => i !== at) });
      return { kind, item: w.matters[at]!, at };
    }
    if (kind === 'cond') {
      const at = w.conds.findIndex(c => c.id === id);
      if (at < 0) return null;
      this.saveWatch({ ...w, conds: w.conds.filter((_, i) => i !== at) });
      return { kind, item: w.conds[at]!, at };
    }
    const index = this.model.watchIndex;
    const k = canonicalKey(index, id);
    const [one, ...twins] = w.deadlines.flatMap((item, at) => (canonicalKey(index, item.key) === k ? [{ item, at }] : []));
    if (!one) return null;
    this.saveWatch({ ...w, deadlines: w.deadlines.filter(d => canonicalKey(index, d.key) !== k) });
    return { kind, ...one, ...(twins.length ? { twins } : {}) };
  };

  /** 外したものと同じものが、いま入っているか（外したあとで、また足した・もどした） */
  isIn = (r: Removed): boolean => {
    if (r.kind === 'app') return !!this.state.apps[r.id];
    if (r.kind === 'matter') return this.isWatching(r.item.id);
    if (r.kind === 'cond') return this.state.watch.conds.some(c => c.id === r.item.id);
    return this.isDeadlineWatched(r.item.key);
  };

  /**
   * 外したものを、外す前の中身のまま、同じ場所へもどす。もどしたら true。
   * 足すだけなので、ほかのタブが変えていても、いまの中身に足す。外したあとに同じものがまた足されていたら、それを残して、もどさない
   * （false。新しく始めた申請の記録や、新しい控えを、前のもので上書きしない）
   */
  putBack = (r: Removed): boolean => {
    if (r.kind === 'app') {
      this.fresh('apps');
      if (this.isIn(r)) return false;
      const apps = { ...this.state.apps, [r.id]: r.item };
      this.set({ apps, ...this.write('apps', apps) });
      return true;
    }
    this.fresh('watch');
    if (this.isIn(r)) return false;
    this.saveWatch(putInto(this.state.watch, r));
    return true;
  };

  /** 「確認ずみにする」：前回見た日時をいまにし、案件（段階と出来事）と待ち受け（合っているもの）の、見せたものの控えも、いまにそろえる */
  markSeen = (): void => {
    if (this.fresh('watch')) {
      this.refuse();
      return;
    }
    const w = this.state.watch;
    const at = this.nowIso();
    const matters = w.matters.map(x => {
      const m = this.model.matterOf(x.id);
      return m ? this.noteMatter(x.id, m, at) : x;
    });
    this.saveWatch({ ...w, matters, conds: w.conds.map(c => this.standNow(c, at)), seen: at });
  };

  /** 「ウォッチをすべて消す」 */
  clearWatch = (): void => {
    this.set({ watch: emptyWatch(this.env.now()), ...this.removeKeys(['watch']) });
  };

  /* ---------- 申請の準備 ---------- */

  /**
   * 1つの制度の記録を変えて保存する。変えたら true。
   * ほかのタブが記録を変えていた（知らせを取りこぼした）ときは、保存されている記録を画面に出すだけで、変えない（false。
   * 古い画面の答えに1字足して書くと、ほかのタブで消した答えが戻ってしまう）
   */
  private updateApp(id: string, change: (rec: AppRecord) => AppRecord, patch: Partial<UiState> = {}): boolean {
    if (this.fresh('apps')) return this.refuse();
    return this.putApp(id, change, patch);
  }

  /** はじめの記録。段階を先へ進めてから（記録はまだ無い）書きはじめたら、その段階から（次に開いたとき、書いていた所を開く） */
  private firstApp(id: string): AppRecord {
    const { view, applyId, arg } = this.state;
    return { ...newAppRecord(), step: (view === 'apply' && applyId === id && applyArgOf(arg).step) || 0 };
  }

  private putApp(id: string, change: (rec: AppRecord) => AppRecord, patch: Partial<UiState> = {}): boolean {
    const apps = { ...this.state.apps, [id]: change(this.state.apps[id] ?? this.firstApp(id)) };
    this.set({ ...patch, apps, ...this.write('apps', apps) });
    return true;
  }

  /**
   * 打った文字（答え・下書きの欄）。ほかのタブが記録を変えていても、その制度の記録がまだあれば、いま保存されている記録に、この欄の文字だけを重ねる
   * （打った1字・貼りつけた文を落とさない。ほかの欄は、保存されている中身になる）。
   * 段階は、このタブのまま（利用者がいま打っている所。ほかのタブが段階を進めていても、打っていた欄が画面から消えて、続きの字が行き場をなくさないように）。
   * 打っていた記録が消えていた（すべて消す・ほかのタブで消した）ときは、書かない（消した答えを書き戻さない）
   */
  private typeApp(id: string, change: (rec: AppRecord) => AppRecord): boolean {
    const was = this.state.apps[id];
    if (!this.fresh('apps') || !was) return this.putApp(id, change);
    if (!this.state.apps[id]) return this.refuse();
    return this.putApp(id, rec => ({ ...change(rec), step: was.step }));
  }

  /** 書く前に、いま保存されている中身と同じかを確かめる（AIに下書きを頼む前など）。ほかのタブが変えていたら、保存されている中身を画面に出して false */
  isCurrent = (key: SaveKey): boolean => (this.fresh(key) ? this.refuse() : true);

  /**
   * いま保存されている中身を読み直してから、画面の状態を返す（知らせを取りこぼしたタブでも、保存されている設定にそろえる。
   * 「AIに聞く」で質問を送る前に使う：ほかのタブで「設定の要約をAIに送る」を切っていたら、送らない）。
   * 操作をしたのではないので、しなかったとは残さない
   */
  latest = (): UiState => {
    this.syncStorage(null);
    return this.state;
  };

  /** 申請の準備を始める。記録が無いときだけ、新しく作る（ほかのタブが変えていても、いまの中身に足すだけ） */
  startApply = (id: string): void => {
    this.fresh('apps');
    const apps = this.state.apps[id] ? this.state.apps : { ...this.state.apps, [id]: newAppRecord() };
    const saved = this.write('apps', apps);
    this.go('apply', { applyId: id, apps, arg: textArg(id), ...saved });
  };

  /** 申請の準備を開くだけ（「条件を確かめる」・「AIに聞く」の答え）。見ただけで、準備している申請に数えないように、記録は作らない */
  openApply = (id: string): void => this.go('apply', { applyId: id, arg: textArg(id) });

  /** 最後にえらんだ段階を残す。記録がまだなら、段階を見ただけでは作らない（いまの段階は、アドレスが持つ） */
  setStep = (id: string, step: number): boolean => {
    if (this.fresh('apps')) return this.refuse();
    return !this.state.apps[id] || this.putApp(id, rec => ({ ...rec, step: Math.min(3, Math.max(0, step)) }));
  };

  setCheck = (id: string, needId: string, on: boolean): boolean =>
    this.updateApp(id, rec => ({ ...rec, checks: { ...rec.checks, [needId]: on } }));

  setAnswer = (id: string, key: 'q1' | 'q2', text: string): boolean => this.typeApp(id, rec => ({ ...rec, [key]: text }));

  setDraftPart = (id: string, partId: string, text: string): boolean =>
    this.typeApp(id, rec => ({ ...rec, draft: { ...rec.draft, [partId]: text } }));

  /**
   * 下書きを、まとめて1回で書く（AIの下書き・ひな形）。全部を書くか、何も書かないか。下書きの段階を開く。
   * ほかのタブが記録を変えていたら、保存されている記録を画面に出すだけで書かない（false）
   */
  setDraft = (id: string, draft: Record<string, string>): boolean =>
    this.updateApp(id, rec => ({ ...rec, draft: { ...draft }, step: Math.max(rec.step, 2) }));

  /** いまの記録と、ほかのタブが書きかえたのを読んだ回数（AIに下書きを頼むときに覚えておき、届いたら setDraftSince に渡す） */
  draftBase = (id: string): { rec: string; outside: number } => ({ rec: JSON.stringify(this.state.apps[id] ?? null), outside: this.outsideN.apps });

  /**
   * 頼んでから届いた下書き（AI）を、全部の欄そろえて1回で書く。
   * 頼んだとき（base）からあとに、ほかのタブがこの記録を変えていたら（知らせを読んで画面に出したときも）書かない
   * （前の答えから作った下書きで、ほかのタブの書きかえを上書きしない）。しなかったと残す（false）。画面は、届いた下書きを捨てずに見せる
   */
  setDraftSince = (id: string, draft: Record<string, string>, base: { rec: string; outside: number }): boolean => {
    if (this.fresh('apps')) return this.refuse();
    if (this.outsideN.apps !== base.outside && JSON.stringify(this.state.apps[id] ?? null) !== base.rec) return this.refuse();
    return this.putApp(id, rec => ({ ...rec, draft: { ...draft }, step: Math.max(rec.step, 2) }));
  };

  /**
   * 下書きのひな形を作る（全部の欄を1回で書く）。2つの質問に答えていなければ作らない。
   * ほかのタブが記録を変えていたときは、保存されている記録を画面に出すだけで作らない（'stale'。答えが変わっていることもあるので）
   */
  makeDraft = (id: string): 'need-answers' | 'made' | 'none' | 'stale' => {
    const spec = this.model.programs.find(p => p.id === id)?.apply?.draft;
    if (!spec) return 'none';
    if (this.fresh('apps')) {
      this.refuse();
      return 'stale';
    }
    const rec = this.state.apps[id] ?? newAppRecord();
    if (!rec.q1.trim() || !rec.q2.trim()) return 'need-answers';
    this.putApp(id, r => ({ ...r, draft: localDraft(spec, r.q1, r.q2) }));
    return 'made';
  };

  /** 「提出した」の印。日付（日本時間の YYYY-MM-DD）か、締切の日のあとなら、日を記録していないこと（lib/apply.ts の doneMark）を残す。画面には doneText で、日付の決まりの形で書く */
  setDone = (id: string, done: boolean): boolean => {
    const p = this.model.programs.find(x => x.id === id);
    return this.updateApp(id, rec => ({ ...rec, done: done ? doneMark(p, todayJst(this.env.now())) : '' }));
  };

  /* ---------- AIに聞く ---------- */

  setDock = (open: boolean, focus = false): void => {
    storage.setRaw('dock', open ? '1' : '0');
    this.set({ dock: open, focusAsk: open && focus ? this.state.focusAsk + 1 : this.state.focusAsk });
  };

  /** 「AIに聞く」の中のボタンやリンクで、画面を開いた：本文にかぶさっていれば、閉じて見せる（となりに並んでいれば、開いたまま） */
  leaveDock = (): void => {
    if (!this.env.isOverlay()) return;
    storage.setRaw('dock', '0');
    this.set({ dock: false, dockLeft: this.state.dockLeft + 1 });
  };

  isOverlay = (): boolean => this.env.isOverlay();
  now = (): Date => this.env.now();
}
