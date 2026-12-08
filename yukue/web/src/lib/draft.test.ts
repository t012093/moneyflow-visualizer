import { describe, expect, it } from 'vitest';
import type { ChatUsage, DraftRequest } from '../../../shared/chat.ts';
import { requestDraft, type DraftResult, type RequestOptions } from './api.ts';
import { localDraft } from './apply.ts';
import { aiProfileSummary as aiProfileText, MAX_PROFILE_CHARS } from './aiProfile.ts';
import { askDraft, countPlaceholders, draftProfile, draftRequest, draftStep, splitPlaceholders, waitWhy, type DraftSpec } from './draft.ts';
import { PF0, PRESETS, cleanProfile, type Profile } from './profile.ts';

const SPEC: DraftSpec = {
  q1: 'どんな事業をしていますか',
  q1ph: '',
  q2: '補助金でやりたいことは何ですか',
  q2ph: '',
  parts: [
    { id: 'gaiyo', name: '企業概要' },
    { id: 'torikumi', name: '販路開拓等（生産性向上）の取組内容' },
    { id: 'kouka', name: '補助事業の効果' }
  ]
};
const usage: ChatUsage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, turns: 1 };
/** 例の事業者の設定。「設定の要約をAIに送る」をオンにしたもの（はじめはオフなので、送るテストでは本人がオンにした形にする） */
const biz = (over: Partial<Profile> = {}): Profile => cleanProfile({ ...PRESETS.biz, sendToAi: true, ...over });
const Q1 = 'コーヒー豆を店頭とオンラインで売っています。';
const Q2 = 'オンラインショップを作り直したい。';

/** 送られたものを控える、作り物のサーバー */
function fake(result: DraftResult): { sent: DraftRequest[]; opts: RequestOptions[]; request: (req: DraftRequest, opt?: RequestOptions) => Promise<DraftResult> } {
  const sent: DraftRequest[] = [];
  const opts: RequestOptions[] = [];
  return {
    sent,
    opts,
    request: async (req, opt) => {
      sent.push(req);
      opts.push(opt ?? {});
      return result;
    }
  };
}

const ok = (sections: { id: string; name: string; text: string }[], programId = 'jizoku-p'): DraftResult => ({
  ok: true,
  response: { stop: 'end', programId, sections, note: 'これは、ご自身の申請書を書くための下書きです。', usage }
});
const ask = (request: ReturnType<typeof fake>['request'], pf: Profile = biz()) => askDraft({ programId: 'jizoku-p', spec: SPEC, q1: Q1, q2: Q2, pf, request });

describe('AIに渡す設定の要約', () => {
  it('マイページの項目の名前と、選択肢の言い方で。その立場の項目だけ', () => {
    expect(aiProfileText(biz())).toBe('立場：事業者／活動している都道府県：大阪府／事業の形：個人事業主／業種：小売・飲食／創業からの年数：2年／従業員の数：3人／取り組みたいこと：販路を広げる・賃上げ');
    const person = cleanProfile({ ...PRESETS.person, bform: 'large' });
    expect(aiProfileText(person)).toBe('立場：個人／住んでいる都道府県：東京都／子ども：小・中学生／働き方：会社員・公務員／雇用保険：入っている・入っていた／世帯の年収のめやす：300〜600万円');
    expect(aiProfileText(cleanProfile({ kind: 'npo', oform: 'npo', staff: '4' }))).toBe('立場：NPO・団体／団体の形：NPO法人／職員の数：4人');
  });

  it('立場がまだなら空。600字を超えない', () => {
    expect(aiProfileText(PF0)).toBe('');
    expect(aiProfileText(biz({ pref: '大阪府'.repeat(400) })).length).toBeLessThanOrEqual(MAX_PROFILE_CHARS);
  });

  it('「設定の要約をAIに送る」を切ると送らない。何も入れていないときも送らない', () => {
    expect(draftProfile(biz())).toBe(aiProfileText(biz()));
    expect(draftProfile(biz({ sendToAi: false }))).toBeUndefined();
    expect(draftProfile(PF0)).toBeUndefined();
    // はじめはオフ：設定を入れただけでは送らない
    expect(draftProfile(cleanProfile(PRESETS.biz))).toBeUndefined();
  });

  it('送る中身：答えは q1・q2。空の答えは送らない。切っているときは profile のキーそのものがない', () => {
    expect(draftRequest('jizoku-p', ` ${Q1} `, '', biz())).toEqual({ programId: 'jizoku-p', answers: { q1: Q1 }, profile: aiProfileText(biz()) });
    const withheld = draftRequest('jizoku-p', Q1, Q2, biz({ sendToAi: false }));
    expect(withheld).toEqual({ programId: 'jizoku-p', answers: { q1: Q1, q2: Q2 } });
    expect('profile' in withheld).toBe(false);
    expect(draftRequest('x', 'あ'.repeat(3000), '', PF0).answers.q1?.length).toBe(2000);
  });
});

describe('AIに下書きを頼む', () => {
  it('うまくいけば、AIの節をそのまま使う（【要記入】も残す）', async () => {
    const f = fake(ok(SPEC.parts.map(p => ({ ...p, text: `${p.name}の文。【要記入：数字】` }))));
    const out = await ask(f.request);
    expect(out).toEqual({
      mode: 'ai',
      parts: { gaiyo: '企業概要の文。【要記入：数字】', torikumi: '販路開拓等（生産性向上）の取組内容の文。【要記入：数字】', kouka: '補助事業の効果の文。【要記入：数字】' },
      note: 'これは、ご自身の申請書を書くための下書きです。'
    });
    expect(f.sent).toEqual([{ programId: 'jizoku-p', answers: { q1: Q1, q2: Q2 }, profile: aiProfileText(biz()) }]);
  });

  it('設定を渡さない設定なら、設定の要約は何も送らない', async () => {
    const f = fake(ok([{ id: 'gaiyo', name: '企業概要', text: '文' }]));
    await ask(f.request, biz({ sendToAi: false }));
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).not.toHaveProperty('profile');
    expect(JSON.stringify(f.sent[0])).not.toContain('大阪府');
  });

  it('抜けた節は【要記入】にする。1つも合わなければ、ひな形に切りかえる', async () => {
    const some = await ask(fake(ok([{ id: 'gaiyo', name: '企業概要', text: '文' }])).request);
    expect(some).toMatchObject({ mode: 'ai', parts: { gaiyo: '文', torikumi: '【要記入：販路開拓等（生産性向上）の取組内容】', kouka: '【要記入：補助事業の効果】' } });
    const none = await ask(fake(ok([{ id: 'other', name: '別', text: '文' }])).request);
    expect(none).toMatchObject({ mode: 'local', code: 'bad_response', parts: localDraft(SPEC, Q1, Q2) });
    const wrong = await ask(fake(ok([{ id: 'gaiyo', name: '企業概要', text: '文' }], 'gx-p')).request);
    expect(wrong).toMatchObject({ mode: 'local', code: 'bad_response' });
  });

  it('AIが書くのを控えた・書き終えられなかった：ひな形と、サーバーの文', async () => {
    for (const stop of ['refusal', 'limit'] as const) {
      const out = await ask(fake({ ok: true, response: { stop, programId: 'jizoku-p', message: `${stop}の文`, usage } }).request);
      expect(out).toEqual({ mode: 'local', parts: localDraft(SPEC, Q1, Q2), code: stop, why: `${stop}の文` });
    }
  });

  it('失敗のどの理由でも、ひな形に切りかえて、理由を1行そえる', async () => {
    const codes = ['no_server', 'not_configured', 'rate_limited', 'daily_limit', 'forbidden_origin', 'network', 'timeout', 'upstream', 'bad_response', 'too_large', 'internal'] as const;
    for (const code of codes) {
      const out = await ask(fake({ ok: false, code, message: `${code}の文` }).request);
      expect(out).toEqual({ mode: 'local', parts: localDraft(SPEC, Q1, Q2), code, why: `${code}の文` });
      if (out.mode === 'local') expect(out.why).not.toContain('\n');
    }
  });

  it('取り消したときは、下書きを変えない', async () => {
    expect(await ask(fake({ ok: false, code: 'aborted', message: '取り消しました。' }).request)).toEqual({ mode: 'cancel' });
  });

  it('本物の requestDraft と組み合わせる：サーバーがない・混んでいる・つながらない', async () => {
    const run = (fetchImpl: typeof fetch | null) =>
      askDraft({ programId: 'jizoku-p', spec: SPEC, q1: Q1, q2: Q2, pf: biz(), base: fetchImpl ? 'https://api.example.jp' : null, request: (req, opt) => requestDraft(req, { ...opt, ...(fetchImpl ? { fetchImpl } : {}) }) });
    expect(await run(null)).toMatchObject({ mode: 'local', code: 'no_server', why: 'AIのサーバーが設定されていません。' });
    const busy = (async () => new Response(JSON.stringify({ error: { code: 'rate_limited', message: '混んでいます。' } }), { status: 429, headers: { 'retry-after': '30' } })) as typeof fetch;
    // 待ち時間（Retry-After）があれば、理由の1行に添える
    expect(await run(busy)).toMatchObject({ mode: 'local', code: 'rate_limited', why: '混んでいます。（約1分待ってから、もう一度お試しください）', retryAfterSec: 30 });
    const off = (async () => new Response(JSON.stringify({ error: { code: 'not_configured', message: '' } }), { status: 503 })) as typeof fetch;
    expect(await run(off)).toMatchObject({ mode: 'local', code: 'not_configured', why: 'AIのサーバーに、AIを使うための設定がありません。' });
    const down = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    expect(await run(down)).toMatchObject({ mode: 'local', code: 'network' });
    let body = '';
    const good = (async (_u: unknown, init?: RequestInit) => {
      body = String(init?.body);
      return new Response(JSON.stringify({ stop: 'end', programId: 'jizoku-p', sections: [{ id: 'gaiyo', name: '企業概要', text: 'AIの文' }], note: '注意', usage }), { status: 200 });
    }) as typeof fetch;
    expect(await run(good)).toMatchObject({ mode: 'ai', parts: { gaiyo: 'AIの文' }, note: '注意' });
    expect(JSON.parse(body)).toEqual({ programId: 'jizoku-p', answers: { q1: Q1, q2: Q2 }, profile: aiProfileText(biz()) });
  });
});

describe('【要記入：…】の見分け', () => {
  it('ふつうの部分と【要記入】に分ける。つなげると、もとの文', () => {
    const t = 'はじめ【要記入：時期】なか【要記入：費用の内訳】';
    const pieces = splitPlaceholders(t);
    expect(pieces).toEqual([
      { text: 'はじめ', fill: false },
      { text: '【要記入：時期】', fill: true },
      { text: 'なか', fill: false },
      { text: '【要記入：費用の内訳】', fill: true }
    ]);
    expect(pieces.map(x => x.text).join('')).toBe(t);
    expect(splitPlaceholders('')).toEqual([]);
    expect(splitPlaceholders('ふつうの文')).toEqual([{ text: 'ふつうの文', fill: false }]);
    // 閉じていないものは、印にしない
    expect(splitPlaceholders('【要記入：閉じない')).toEqual([{ text: '【要記入：閉じない', fill: false }]);
  });

  it('残りの数を数える。ひな形には、本人が書き足すところが4つある（効果は、めざすことと目標の2つ）', () => {
    expect(countPlaceholders(Object.values(localDraft(SPEC, Q1, Q2)))).toBe(4);
    expect(countPlaceholders(['【要記入：a】と【要記入：b】', '', 'なし'])).toBe(2);
    expect(countPlaceholders([])).toBe(0);
  });
});

describe('待ち時間と、下書きへの反映', () => {
  it('待ち時間は分か時間で言う。サーバーの文がすでに数を言っていれば、くり返さない', () => {
    expect(waitWhy('混んでいます。', 42)).toBe('混んでいます。（約1分待ってから、もう一度お試しください）');
    expect(waitWhy('混んでいます。', 600)).toBe('混んでいます。（約10分待ってから、もう一度お試しください）');
    expect(waitWhy('混んでいます。', 7200)).toBe('混んでいます。（約2時間待ってから、もう一度お試しください）');
    expect(waitWhy('約10分待ってから、もう一度お試しください。', 600)).toBe('約10分待ってから、もう一度お試しください。');
    expect(waitWhy('混んでいます。', undefined)).toBe('混んでいます。');
    expect(waitWhy('混んでいます。', 0)).toBe('混んでいます。');
  });

  it('AIが使えなかったとき、いまの下書きがあれば、ひな形で上書きしない', async () => {
    for (const code of ['rate_limited', 'network', 'not_configured', 'forbidden_origin'] as const) {
      const out = await ask(fake({ ok: false, code, message: '使えません。', retryAfterSec: 42 }).request);
      const kept = draftStep(out, true);
      expect(kept.parts, code).toBeNull();
      expect(kept.kind).toBe('fallback');
      expect(kept.text).toBe('AIの下書きを使えませんでした。いまの下書きはそのままです。使えません。（約1分待ってから、もう一度お試しください）');
    }
    const refused = await ask(fake({ ok: true, response: { stop: 'refusal', programId: 'jizoku-p', message: '控えました。', usage } }).request);
    expect(draftStep(refused, true).parts).toBeNull();
  });

  it('下書きがまだ無いときだけ、ひな形を書く。AIの下書きは書く。取り消しは何も書かない', async () => {
    const failed = await ask(fake({ ok: false, code: 'network', message: 'つながりません。' }).request);
    expect(draftStep(failed, false)).toEqual({ parts: localDraft(SPEC, Q1, Q2), text: 'AIの下書きを使えなかったので、ひな形で作りました。つながりません。', kind: 'fallback' });
    const good = await ask(fake(ok([{ id: 'gaiyo', name: '企業概要', text: 'AIの文' }])).request);
    expect(draftStep(good, true)).toMatchObject({ kind: 'ai', parts: { gaiyo: 'AIの文' } });
    expect(draftStep({ mode: 'cancel' }, true)).toEqual({ parts: null, text: '取り消しました。下書きは変えていません。', kind: 'info' });
  });

  it('ひな形は、本人が書いていない目標を書かない（めざすことも【要記入】）', () => {
    const t = localDraft(SPEC, Q1, Q2);
    expect((t.kouka ?? '').startsWith('【要記入：')).toBe(true);
    expect(t.kouka).not.toMatch(/めざします|伸ばす/);
    // 本人の答えは、そのまま入る
    expect(t.gaiyo).toContain(Q1);
    expect(t.torikumi).toContain(Q2);
  });
});
