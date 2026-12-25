/**
 * 「AIに聞く」の答えの文にある、相談先の電話番号。押すと電話をかけられるリンクにする（components/AnswerText.tsx）。
 * リンクにするのは、公式ページで確かめた番号（yukue/shared/helplines.ts）と、110番・119番だけ。
 * ほかの番号（AIが書いたものなど）は、正しいか分からないので、字のまま
 */
import { HELPLINES } from '../../../shared/helplines.ts';

const all = Object.values(HELPLINES).flatMap(t => t.lines);
/** 0120 と # の番号は、どこにあっても番号と分かる */
const LONG = [...new Set(all.flatMap(h => [h.tel, ...((h.note ?? '').match(/0120-[\d-]+\d/g) ?? [])]))].filter(n => n.length > 3).join('|');
/** 3けたの番号（「189」）は、件数や順番と見まちがえるので、相談先の名前のすぐあとか、「189番に電話」のように書いてあるときだけ */
const short = all.filter(h => h.tel.length === 3);
const NAMED = short.map(h => `(?<=${h.name}(?:：|「|（|は、?「?))${h.tel}(?!\\d)`).join('|');
const BAN = `(?<![\\d第])(?:110|119|${short.map(h => h.tel).join('|')})番(?=（|か|に電話|へ電話)`;

/** 答えの文の中の、相談先の番号（「0120-061-338」「#8008」「児童相談所虐待対応ダイヤル：189」「110番に電話」） */
export const PHONES = new RegExp(`(?<![\\d-])(?:${LONG})(?![\\d-])|${NAMED}|${BAN}`, 'g');

/** その番号へ電話をかけるアドレス（「#8008」は tel:%238008、「110番」は tel:110） */
export const telHref = (n: string): string => `tel:${n.replace(/[^\d#]/g, '').replace('#', '%23')}`;
