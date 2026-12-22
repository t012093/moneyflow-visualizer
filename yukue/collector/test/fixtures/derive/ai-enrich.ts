// collect の AI の段（AIによる整形）まで、ネットワークにつながずに通して動かすための差し替え（node --import で読み込む）。
// 府省と衆議院のページは offline.ts のまま返す。AI の API への問い合わせのうち、整形の問い合わせ（指示の文が編集者の役のもの）には、
// 重要度を10にする答えを返す（AIの答えで、項目の重要度が集めたときより下がる形）。ほかの問い合わせ（案件のまだ決まっていないこと）には、
// 答えを控えたという応答を返す
import './offline.ts';

const offline = globalThis.fetch;

/** AI の API の応答（Messages API の形） */
const message = (stop: 'end_turn' | 'refusal', content: unknown[]) => Response.json({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'test', stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  content
});

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.hostname !== 'api.anthropic.com') return offline(input, init);
  const body = input instanceof Request ? await input.clone().text() : String(init?.body ?? '');
  if (!body.includes('整理する編集者')) return message('refusal', []);
  const answer = {
    title: '補正予算の概要', summary: '補正予算の概要を公表しました。', what: '発表からは分かりません。', who: '国の予算に関係します。', when: '発表からは分かりません。',
    type: 'budget', theme: 'whole', importance: 10, noise: false
  };
  return message('end_turn', [{ type: 'text', text: JSON.stringify(answer) }]);
}) as typeof fetch;
