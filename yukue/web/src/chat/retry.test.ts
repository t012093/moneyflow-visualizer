import { describe, expect, it } from 'vitest';
import { DATA_FILES, LOAD_TEXT, type AppData, type OptionalKey } from '../data/load.ts';
import { buildModel } from '../data/model.ts';
import { AppStore, type Env } from '../state/store.ts';
import { makeModel, update } from '../test/fixtures.ts';
import { ChatController, replyButtons, withFileState, type ChatMessage } from './controller.ts';
import { createLocalProvider } from './local.ts';

const updates = [
  update({ id: 'curated:hosei2', date: '2026-11-24', type: 'budget', theme: 'whole', importance: 95, title: '第2次補正予算、首相が編成を指示' }),
  update({ id: 'curated:bgata', date: '2026-11-20', type: 'law', theme: 'social', importance: 60, title: 'B型肝炎の給付金、請求できる期限を延ばす改正法が公布' })
];

/** 読み込みの今（file の state）だけを変えたデータ */
const withState = (data: AppData, file: OptionalKey, state: 'waiting' | 'failed' | 'absent' | 'ready'): AppData => ({
  ...data,
  waiting: state === 'waiting' ? [DATA_FILES[file]] : [],
  missing: state === 'failed' ? [{ path: DATA_FILES[file], kind: 'failed', reason: LOAD_TEXT.slow }] : state === 'absent' ? [{ path: DATA_FILES[file], kind: 'absent', reason: '' }] : []
});

/** まとめのファイルが読めなかった画面で、かんたん応答に聞く（狭い画面かどうかは overlay） */
function setup(overlay = false) {
  const env: Env = { readHash: () => 'home', writeHash: () => {}, isOverlay: () => overlay, now: () => new Date('2026-11-24T03:00:00Z') };
  const base = makeModel({ updates: { generatedAt: '2026-11-24T09:00:00.000Z', items: updates }, briefing: null });
  const retried: OptionalKey[] = [];
  const store = new AppStore(buildModel(withState(base.data, 'briefing', 'failed')), env, { retryFile: k => retried.push(k) });
  const chat = new ChatController(store, createLocalProvider(), () => true);
  /** 起動のあとに届いたファイルで、画面のデータが入れかわる（App.tsx の show と同じ） */
  const land = (state: 'waiting' | 'failed' | 'absent' | 'ready'): void => store.replaceModel(buildModel(withState(base.data, 'briefing', state)));
  const last = (): ChatMessage => chat.getState().messages.at(-1)!;
  return { store, chat, retried, land, last };
}

const RETRY = { label: '動きのまとめをもう一度読み込む', run: { kind: 'retry', file: 'briefing' } } as const;

describe('答えの下の「もう一度読み込む」（読めなかったファイルを読み直す）', () => {
  it('押すと、そのファイルだけを読み直し、狭い画面でも「AIに聞く」を閉じない', async () => {
    const s = setup(true);
    s.store.setDock(true);
    await s.chat.ask('きょうの動きをまとめて教えて');
    expect(replyButtons(s.last())).toContainEqual(RETRY);
    s.chat.runAction(RETRY.run);
    expect(s.retried).toEqual(['briefing']);
    expect(s.store.getState().dock).toBe(true);
    // ほかのボタン（画面を動かすもの）は、これまでどおり閉じて、動いた画面を見せる
    s.chat.runAction({ kind: 'view', view: 'about' });
    expect(s.store.getState().dock).toBe(false);
  });

  it('読み直しているあいだは「読み込んでいます…」（ボタンは同じ場所に置いたまま、押せなくする）。読めたら「読み込めました。もう一度聞いてください。」で、ボタンはもう出さない', async () => {
    const s = setup();
    await s.chat.ask('きょうの動きをまとめて教えて');
    const before = s.last();
    expect(before.text).toMatch(/^動きのまとめを読み込めませんでした/);
    // 読み直す前は、答えの文がそう言っているので、何も足さない
    expect(before.note).toBeUndefined();
    const labels = replyButtons(before).map(b => b.label);
    expect(labels).toEqual(['政策の動きを表示', RETRY.label]);
    s.land('waiting');
    expect(s.last().fileNote).toBe('動きのまとめを読み込んでいます…');
    // ボタンは消さない（キーボードで押した人のフォーカスを残す）。並びも同じ。押せないことは busy で伝える
    expect(replyButtons(s.last())).toEqual([replyButtons(before)[0], { ...RETRY, busy: true }]);
    s.land('ready');
    expect(s.last().fileNote).toBe('動きのまとめを読み込めました。もう一度聞いてください。');
    expect(replyButtons(s.last()).map(b => b.label)).toEqual(['政策の動きを表示']);
    // 答えの文は、聞いたときのまま（書きかえない）
    expect(s.last().text).toBe(before.text);
  });

  it('また読めなければ「読み込めませんでした。」と、ボタンをもう一度出す。そこからまた読み直せる', async () => {
    const s = setup();
    await s.chat.ask('きょうの動きをまとめて教えて');
    const first = replyButtons(s.last());
    s.land('waiting');
    s.land('failed');
    expect(s.last().fileNote).toBe('動きのまとめを読み込めませんでした。');
    // また押せる（busy を外す）。並びは、はじめと同じ
    expect(replyButtons(s.last())).toEqual(first);
    expect(replyButtons(s.last())).toContainEqual(RETRY);
    s.land('waiting');
    expect(replyButtons(s.last())).toContainEqual({ ...RETRY, busy: true });
    s.land('ready');
    expect(s.last().fileNote).toBe('動きのまとめを読み込めました。もう一度聞いてください。');
    expect(replyButtons(s.last())).not.toContainEqual(RETRY);
  });

  it('画面の「もう一度読み込む」で読み直しても、同じファイルの今を、答えの下に出す（前の答えも、みな）', async () => {
    const s = setup();
    await s.chat.ask('きょうの動きをまとめて教えて');
    await s.chat.ask('最近の大きな動きをまとめて教えて');
    const asked = s.chat.getState().messages.filter(m => m.files?.length);
    expect(asked).toHaveLength(2);
    s.land('waiting');
    s.land('ready');
    for (const m of s.chat.getState().messages.filter(x => x.files?.length)) {
      expect(m.fileNote).toBe('動きのまとめを読み込めました。もう一度聞いてください。');
      expect(replyButtons(m)).not.toContainEqual(RETRY);
    }
  });

  it('ほかのファイルが届いただけでは、何も足さない。読み直したら置かれていなかったときは「まだありません」', async () => {
    const s = setup();
    await s.chat.ask('きょうの動きをまとめて教えて');
    const before = s.last();
    // 画面のデータは入れかわったが、まとめのファイルは読めないまま
    s.land('failed');
    expect(s.last()).toBe(before);
    s.land('absent');
    expect(s.last().fileNote).toBe('動きのまとめは、まだありません。');
    expect(replyButtons(s.last())).not.toContainEqual(RETRY);
  });
});

describe('withFileState（答えの下の1行とボタンを、ファイルの今にあわせる）', () => {
  const data = (state: 'waiting' | 'failed' | 'ready', file: OptionalKey = 'matters') => withState(makeModel().data, file, state);
  const answer: ChatMessage = {
    id: 3,
    role: 'ai',
    text: '「令和8年度 第2次補正予算」の中身（法案と予算の案件）を読み込めませんでした。下のボタンで、もう一度読み込めます。',
    action: { label: 'ウォッチを開く', run: { kind: 'watch', id: 'm:hosei2' } },
    actions: [{ label: '法案と予算の案件をもう一度読み込む', run: { kind: 'retry', file: 'matters' } }],
    note: { kind: 'fallback', text: 'AIにつながらないため、代わりに答えました。' },
    files: [{ key: 'matters', tried: false }]
  };

  it('読めないままなら、同じものを返す（描き直さない）。読み直すファイルの付いていない答えも、そのまま', () => {
    expect(withFileState(answer, data('failed'))).toBe(answer);
    const plain: ChatMessage = { id: 1, role: 'ai', text: 'こんにちは' };
    expect(withFileState(plain, data('waiting'))).toBe(plain);
  });

  it('読めたら、ほかのボタン（届いたときに動いたもの）は残し、読み直しのボタンだけを外す', () => {
    const m = withFileState(answer, data('ready'));
    expect(m.action).toEqual(answer.action);
    expect(m.actions).toBeUndefined();
    expect(m.files).toEqual([{ key: 'matters', tried: true }]);
    expect(m.fileNote).toBe('法案と予算の案件を読み込めました。もう一度聞いてください。');
    // AIにつながらずに代わりに答えた、という知らせは、読み直しても消さない（別の1行として足す）
    expect(m.note).toEqual(answer.note);
    expect(withFileState(answer, data('waiting')).note).toEqual(answer.note);
  });

  it('2つのファイルが読めなかった答えは、ファイルごとに1文とボタン', () => {
    const two: ChatMessage = {
      ...answer,
      actions: [answer.actions![0]!, { label: '受付中の補助金をもう一度読み込む', run: { kind: 'retry', file: 'jgrants' } }],
      files: [{ key: 'matters', tried: false }, { key: 'jgrants', tried: false }]
    };
    const both: AppData = { ...makeModel().data, waiting: [DATA_FILES.matters], missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: LOAD_TEXT.slow }] };
    const m = withFileState(two, both);
    expect(m.fileNote).toBe('法案と予算の案件を読み込んでいます…');
    // 読み直しているファイルのボタンは、同じ場所に置いたまま押せなくする。もう1つのボタンは、そのまま（入れかわらない）
    expect(m.actions).toEqual([{ ...two.actions![0]!, busy: true }, two.actions![1]]);
    const later = withFileState(m, { ...both, waiting: [], missing: [{ path: DATA_FILES.jgrants, kind: 'failed', reason: LOAD_TEXT.slow }] });
    expect(later.fileNote).toBe('法案と予算の案件を読み込めました。もう一度聞いてください。');
    expect(later.actions).toEqual([two.actions![1]]);
  });

  it('読み直して、また読めなかったボタンは、同じ場所で、また押せるようになる（終わりへ動かさない）', () => {
    const two: ChatMessage = {
      ...answer,
      actions: [answer.actions![0]!, { label: '受付中の補助金をもう一度読み込む', run: { kind: 'retry', file: 'jgrants' } }],
      files: [{ key: 'matters', tried: false }, { key: 'jgrants', tried: false }]
    };
    const failedBoth: AppData = {
      ...makeModel().data,
      waiting: [],
      missing: [
        { path: DATA_FILES.matters, kind: 'failed', reason: LOAD_TEXT.slow },
        { path: DATA_FILES.jgrants, kind: 'failed', reason: LOAD_TEXT.slow }
      ]
    };
    const during = withFileState(two, { ...failedBoth, waiting: [DATA_FILES.matters], missing: [failedBoth.missing[1]!] });
    expect(during.actions?.map(a => [a.label, !!a.busy])).toEqual([['法案と予算の案件をもう一度読み込む', true], ['受付中の補助金をもう一度読み込む', false]]);
    const again = withFileState(during, failedBoth);
    expect(again.actions).toEqual(two.actions);
    expect(again.fileNote).toBe('法案と予算の案件を読み込めませんでした。');
    // 読めないのに、ボタンが無くなっていたら（置かれていないと分かったあと など）、終わりに足す
    const lost = withFileState({ ...two, actions: [two.actions![1]!] }, failedBoth);
    expect(lost.actions?.map(a => a.label)).toEqual(['受付中の補助金をもう一度読み込む', '法案と予算の案件をもう一度読み込む']);
  });
});
