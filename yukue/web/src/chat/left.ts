/**
 * かんたん応答：聞かれたのに、答えに入っていないことばを、答えのはじめに言う（「「住民税」のことは、この答えに入っていません。」）。
 * 暮らしの場面・制度の名前で答えるとき、質問のほかのことば（「会社を辞めたら住民税はいくら？」の「住民税」）は、規則が読んでいない。
 * だまって答えると、聞かれたことの答えに見えるので、そう言う。答えの文に出てくることば（ほかの書き方でも：shared/words.ts）は、言わない。
 */
import { foldText, holdsTerm } from '../../../shared/words.ts';
import { placedRuns, topicRun } from './topicWords.ts';
import type { ChatReply } from './types.ts';

/** 言い足すことばの数 */
const LEFT_MAX = 2;

/**
 * 制度のどこを聞かれたか。どの制度にも言えることばなので、話題にはならない（topicWords.ts の NOT_TOPIC）が、答え（対象・金額・状態・担当）に
 * 入っていないことがあるもの。答えの文に、そのことば（seen があれば、それに当たることば）が無ければ、入っていないと言う
 */
const ASPECT: readonly { re: RegExp; seen?: RegExp; say?: string }[] = [
  { re: /支給日|振込日|支払日|入金日|給付日/ },
  { re: /(?:所得|収入|年収)(?:制限|の上限|の条件)/, seen: /所得|年収|収入/ },
  { re: /必要(?:な)?書類|申請書類|申請書|添付書類/, seen: /書類|そろえるもの/ },
  { re: /申請方法|申込方法|申し込み方|申請の(?:仕方|しかた|やり方|方法|手順)|手続き?(?:方法)?/, seen: /申請|申し込|手続|提出先/ },
  { re: /窓口|申請先|提出先|相談先/, seen: /窓口|申請|提出先/ },
  { re: /計算方法|計算式/, seen: /計算|％|%|×/ },
  { re: /採択率|採択結果|採択件数|倍率|合格率/ },
  { re: /メリット|デメリット|注意点|落とし穴/ },
  { re: /(?:利用|受給)(?:者数|率|人数)|実績/ },
  // 文で聞かれたこと（say は、答えの頭での言い方）
  // 「両方教えて」は、合わせて使うことではない
  { re: /併用|かけもち|(?:両方|同時|一緒|いっしょ)(?:に|とも|を|で)*(?=もら|使|つか|申請|申し?込|応募|受|利用|活用|でき|可能|大丈夫|OK)/, say: '合わせて使えるか' },
  { re: /(?:どっち|どちら)(?:の(?:ほう|方))?が?[^?？、。]{0,6}(?:得|いい|良い|よい|有利)/, say: 'どちらがよいか' },
  { re: /(?:どっち|どちら)(?:の(?:ほう|方))?が?[^?？、。]{0,6}(?:多|高|大き)/, seen: /[0-9０-９]円|万円|億円/, say: 'どちらが高いか' },
  { re: /(?:いつ|何日|何週間|何か月|どの?(?:くらい|ぐらい))(?:ごろ|頃|後|くらい|ぐらい)?(?:に|で|から|の)?(?:もらえ|支給|振り?込|入金|入る|入り|届)/, seen: /支給(?:日|月)|振り?込|偶数月/, say: 'いつもらえるか' }
];

/** 質問に使われる、ありふれた語（「この制度は利用できる？」「まだ可能？」）。話題の表（NOT_TOPIC）に無くても、名指ししない */
const PLAIN = /^(?:利用|受給|活用|使用|可能|該当|確認|質問|相談|検索|加入|支払い?|請求|関連|具体的|正直|結局|結果的|大丈夫|大変|心配|不安|必要|本人|他人|相手|仕事|生活|人生|問題|場合|理解|手取|早め|貴方|当方|弊社|御社|当社)+$/;

/** 質問 q のことばのうち、答えに使ったことば read にも、答えの文 text にも入っていないもの（打ったままの、話題になる語と、文で聞かれたこと） */
export function leftWords(q: string, read: readonly string[], text: string): { words: string[]; asked: string[] } {
  const spans = read.filter(Boolean).flatMap(r => {
    const at = q.indexOf(r);
    return at < 0 ? [] : [{ from: at, to: at + r.length }];
  });
  const body = foldText(text);
  const words = placedRuns(q, true)
    // 使ったことばに少しでも重なる語（「定年退職したら」の「定年退職」）は、使ったことば
    .filter(r => topicRun(r.run) && !PLAIN.test(r.run) && !spans.some(s => r.at < s.to && s.from < r.at + r.run.length))
    // 「産後の育休中に」の「産後」は、その場面の言いかえ
    .filter(r => !/^産[前後]/.test(r.run) || !/出産|育児休業/.test(text))
    .filter(r => !holdsTerm(body, foldText(r.run)));
  const missing = ASPECT.flatMap(({ re, seen, say }) => {
    const m = re.exec(q);
    return m && !(seen ?? re).test(text) ? [{ run: m[0], at: m.index, say }] : [];
  });
  const named = missing.filter(m => !m.say);
  return {
    // 文で聞かれたことの中の語（「併用」「同時」）は、語としては言わない
    words: [...new Set([...words.filter(w => !missing.some(m => m.say && m.run.includes(w.run))), ...named].sort((a, b) => a.at - b.at).map(r => r.run))],
    asked: missing.flatMap(m => m.say ?? [])
  };
}

/** 答え a のはじめに、入っていないことばを言い足す。also は、読めたが、答えに入っていないことば（かなだけのことばも） */
export function withLeft(a: ChatReply, q: string, read: readonly string[], also: readonly string[] = []): ChatReply {
  const { words, asked } = leftWords(q, [...read, ...also], a.text);
  const left = [...new Set([...also, ...words])].slice(0, LEFT_MAX);
  const parts = [...(left.length ? [`${left.map(w => `「${w}」`).join('')}のこと`] : []), ...asked].slice(0, LEFT_MAX);
  return parts.length ? { ...a, text: `${parts.join('と、')}は、この答えに入っていません。\n${a.text}` } : a;
}
