/**
 * かんたん応答の、消費税の率の文。率と日付は、予算データの説明から読んだもの（yukue/shared/vatRate.ts）だけ。
 * 画面の日の率を先に言い、前の率・あとの率は、いつのことかが分かる言い方にする（「1%だったのは、…」）
 */
import { vatPhase, type VatRates } from '../../../shared/vatRate.ts';
import type { SpanSaid, VatAsk } from './asks.ts';

/** となりの日（n が負なら前） */
const near = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 「2029年3月31日」 */
const long = (ymd: string): string => `${Number(ymd.slice(0, 4))}年${short(ymd)}`;
/** 年を言ったあとの日：「3月31日」 */
const short = (ymd: string): string => `${Number(ymd.slice(5, 7))}月${Number(ymd.slice(8, 10))}日`;

/** 飲食料品の、期間を決めて下げた率が、いつのことか（「1%なのは、2027年4月1日から2029年3月31日までの2年間です。」。終わったあとは「1%だったのは」） */
const onlyIn = (r: VatRates, today: string, whose = ''): string => `${whose}${r.cut}%${vatPhase(r, today) === 'after' ? 'だった' : 'な'}のは、${r.span}です。`;

/** いまの率：「消費税は10%です。…」。whose は、食べ物・飲み物だけを聞かれたとき（「飲食料品の消費税は1%です。…」） */
export function vatNow(r: VatRates, today: string, food = false): string {
  const phase = vatPhase(r, today);
  const head = food ? `${r.cutOf}の消費税は` : `消費税は${r.base}%です。`;
  if (phase === 'before') return food ? `${head}${r.low}%です。${r.span}は、${r.cut}%に下がります。` : `${head}${r.lowOf}は${r.low}%で、${r.span}は、${r.cutOf}が${r.cut}%に下がります。`;
  if (phase === 'during') return food ? `${head}${r.cut}%です。${onlyIn(r, today)}` : `${head}${r.cutOf}は${r.cut}%です。${onlyIn(r, today)}ほかに${r.low}%のものもあります。`;
  return food ? `${head}${r.low}%です。${onlyIn(r, today)}` : `${head}${r.lowOf}は${r.low}%です。${onlyIn(r, today, `${r.cutOf}が`)}`;
}

/** ある年・ある月の率：「2027年の消費税は10%です。飲食料品は、3月31日まで8%、4月1日から1%です。…」。先のことは、いまの法律での話だと言う（データが古ければ、いまの法律とは言えないので、答えの側で、いつまでの記録かを言う） */
export function vatIn(r: VatRates, when: SpanSaid, today: string, food = false, old = false): string {
  const is = when.to < today && !when.on ? 'でした' : 'です';
  const law = when.from > today && !old ? 'いまの法律では、' : '';
  const [a, b] = [vatPhase(r, when.from), vatPhase(r, when.to)];
  const head = `${law}${when.said}の${food ? `${r.cutOf}の` : ''}消費税は`;
  const all = `${head}${r.base}%${is}。`;
  if (a !== b) {
    // 期間のはじめか終わりをまたぐ年
    const [x, y, cut] = a === 'before' ? [r.low, r.cut, r.from] : [r.cut, r.low, near(r.to, 1)];
    const both = `${short(near(cut, -1))}まで${x}%、${short(cut)}から${y}%${is}。`;
    return `${food ? `${head}、${both}` : `${all}${r.cutOf}は、${both}`}${a === 'before' && vatPhase(r, today) !== 'after' ? `${r.cut}%なのは、${long(r.to)}までです。` : onlyIn(r, today)}`;
  }
  if (a === 'during') {
    const cut = `${r.cut}%${when.on && vatPhase(r, today) === 'after' ? 'でした' : is}。`;
    return `${food ? `${head}${cut}` : `${all}${r.cutOf}は${cut}`}${onlyIn(r, today)}`;
  }
  const low = food ? `${head}${r.low}%${is}。` : `${all}${r.lowOf}は${r.low}%${is}。`;
  return a === 'before' && vatPhase(r, today) === 'before' ? `${low}${r.span}は、${food ? '' : `${r.cutOf}が`}${r.cut}%に下がります。` : `${low}${onlyIn(r, today, food ? '' : `${r.cutOf}が`)}`;
}

/** 答えのはじめの文。known は、率が分かるいちばん前の日（予算データの年度のはじめ）、old は、データが古いか */
export function vatSays(r: VatRates, ask: VatAsk, today: string, known: string, old = false): string {
  if (ask.when && ask.when.to < known) return `${ask.when.said.replace(/から$/, '')}の税率は、このサイトのデータにはありません。\n${ask.food ? '' : 'いまの'}${vatNow(r, today, ask.food)}`;
  if (ask.when) return vatIn(r, ask.when, today, ask.food, old);
  const now = vatNow(r, today, ask.food);
  if (ask.pct === null || ask.pct === r.low || ask.pct === r.cut) return now;
  if (ask.pct !== r.base) return `${now}\n${ask.pct}%の税率のことは、このサイトのデータにはありません。`;
  return ask.change ? `${now}\nいつ${r.base}%になったかは、このサイトのデータにはありません。` : now;
}
