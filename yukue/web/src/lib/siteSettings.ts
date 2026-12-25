/**
 * ビルドのときに入れる設定（運営の名前・連絡先・AIのサーバーとコネクターの場所）の決まり。
 * 使えない値は、画面では「入れていない」のと同じ扱いになる（だれのものか分からない名前や、開けないリンクを出さない）ので、
 * 入れたつもりの人が気づけるように、ビルドのとき（vite.config.ts）に知らせる（settingProblems）。
 * まちがえて入れたメールアドレスや、合言葉の入った URL が、配る JavaScript の中にも残らないよう、ビルドには空にして渡す（unusableSettings）。
 * node（vite.config.ts）からも読むファイルなので、import.meta.env は使わない（画面の側の読み手は lib/site.ts と lib/connector.ts）。
 */
import { apiOrigin } from './csp.ts';

/** 運営する人・団体の名前の長さの上限（1行に収める。長いものは設定のまちがいとみなす） */
export const OPERATOR_MAX = 60;

/** 運営する人・団体の名前。空・改行のあるもの・長すぎるものは null */
export function operatorOf(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  return text && text.length <= OPERATOR_MAX && !/[\r\n\t]/.test(text) ? text : null;
}

/** 連絡先のページ。https の URL だけを受け付ける。読めないもの、名前や合言葉の入ったものは null */
export function contactOf(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
}

/** 公開しているコネクターの場所。https の URL だけを受け付ける（手元で試すときの localhost だけは http でもよい）。読めないものは null */
export function connectorOf(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.hash) return null;
  return url.href;
}

/** 設定の名前（GitHub の Variables の名前と、手元のビルドの環境変数の名前）と、読み方と、使えないときに言うこと */
const SETTINGS: { github: string; env: string; read: (raw: string) => string | null; say: string }[] = [
  { github: 'YUKUE_OPERATOR', env: 'VITE_YUKUE_OPERATOR', read: operatorOf, say: `運営の名前を、画面に出せません。1行で、${OPERATOR_MAX}字までにしてください` },
  { github: 'YUKUE_CONTACT_URL', env: 'VITE_YUKUE_CONTACT_URL', read: contactOf, say: '連絡先を、画面に出せません。https:// で始まるページの URL にしてください' },
  { github: 'YUKUE_API_URL', env: 'VITE_YUKUE_API', read: apiOrigin, say: 'AIのサーバーの場所として使えないので、「AIに聞く」はかんたん応答のままです。https:// で始まる URL にしてください（? や # は付けません）' },
  { github: 'YUKUE_MCP_URL', env: 'VITE_YUKUE_MCP_URL', read: connectorOf, say: 'コネクターの場所として使えないので、「AIとつなぐ」に出しません。https:// で始まる URL にしてください（# は付けません）' }
];

type Env = Record<string, string | undefined>;
/** 入れてあるのに使えない設定。空のものは、入れていないだけなので数えない */
const unusable = (env: Env) => SETTINGS.filter(s => (env[s.env] ?? '').trim() && s.read(env[s.env] ?? '') === null);

/** 入れてあるのに使えない設定の知らせ（1つにつき1行。入れた値は出さない） */
export const settingProblems = (env: Env): string[] => unusable(env).map(s => `${s.github}（手元のビルドでは ${s.env}）：${s.say}`);

/** 入れてあるのに使えない設定の、ビルドのときの名前（VITE_…）。この値は、配るファイルに入れない */
export const unusableSettings = (env: Env): string[] => unusable(env).map(s => s.env);
