/**
 * かんたん応答：回を言って聞かれた補助金（「新事業進出補助金の第3回はいつ？」「ものづくり補助金の23次はいつまで？」）。
 * 人が確かめた制度の一覧（data/programs/curated.json）は、ひとつの回のことだけを書いている。ちがう回の締切を、聞かれた回の答えに見せない。
 */
import { dayText } from '../lib/dates.ts';
import { grantClock, grantUntil, jgrantPhase, SHUT_TEXT } from '../lib/jgrants.ts';
import type { JGrant } from '../types.ts';
import type { ChatContext } from './types.ts';
import { nameScorer } from './watch.ts';

/** 回の言い方（「第3回」「23次」「第2期」）。「年2回」「2回目」「3次補正」は、公募の回ではない */
const ROUND = /(?<![年月週日0-9])第?([0-9]{1,3})(回|次|期)(?!目|生|補正|会|元|産業|救急|下請|試験)/;

/** 質問が言っている回。打ったままのことば（typed）と、題や答えの文にあるかを見る形（re）。言っていなければ null */
export function saidRound(question: string): { typed: string; re: RegExp; before: string } | null {
  const q = question.normalize('NFKC');
  const m = ROUND.exec(q);
  return m ? { typed: m[0], re: new RegExp(`(?<![0-9])${m[1]}${m[2]}(?!目)`), before: q.slice(0, m.index) } : null;
}

/** Jグランツの1件の、いまのこと（「…は、受付中です（1月7日（木）17時まで）。」） */
function aboutGrant(g: JGrant, today: string): string {
  const until = grantUntil(g.end, today, grantClock(g));
  switch (jgrantPhase(g, today)) {
    case 'procedure':
      return `「${g.title}」は、${SHUT_TEXT}（採択されたあとの手続きなど）。`;
    case 'closed':
      return `「${g.title}」の受付は、${g.end ? `${dayText(g.end, today)}に` : ''}終わりました。`;
    case 'soon':
      return `「${g.title}」の受付は、${g.start ? dayText(g.start, today) : 'これ'}からです${until ? `（${until}）` : ''}。`;
    default:
      return `「${g.title}」は、Jグランツで受付中です${until ? `（${until}）` : ''}。`;
  }
}

/**
 * 制度の答え text に、質問の言う回が入っていなければ、そのことを言う文。その回の題がJグランツにあれば、その1件のこと。
 * 回を言っていない・答えに入っているなら ''
 */
export function roundLine(question: string, text: string, { model, today }: ChatContext): string {
  const round = saidRound(question);
  if (!round || round.re.test(text.normalize('NFKC'))) return '';
  const name = round.before.replace(/[のはが\s・、]+$/, '');
  const like = nameScorer(name, true);
  const near = model.data.jgrants.items
    .filter(g => round.re.test(g.title.normalize('NFKC')))
    .map(g => ({ g, n: like(g.title) }))
    .filter(x => x.n > 3)
    .sort((a, b) => b.n - a.n)[0];
  return near ? `${aboutGrant(near.g, today)}下は、名前の近い制度の、いまの回のことです。` : `「${round.typed}」のことは、この答えに入っていません。`;
}
