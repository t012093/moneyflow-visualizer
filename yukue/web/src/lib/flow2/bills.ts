/**
 * 国会の法案1件を、四つの節目（提出・一方の院で可決・成立・公布）の絵と一覧に出すための読み方。
 * 段階の並び（Matter.steps）は法案ごとにちがい、「衆議院で可決」は段階ではなく出来事なので、出来事の文からも読む。
 */
import { plainRecord } from '../../../../shared/dietWords.ts';
import type { Matter, MatterEvent } from '../../types.ts';
import { eventDateLabel } from '../dates.ts';
import { PROMULGATION_UNDATED_SHORT, isBill } from '../matters.ts';
import { phrases } from '../phrase.ts';
import { endWord, matterStop } from '../updates.ts';

/** 0 提出 ／ 1 一方の院で可決 ／ 2 成立 ／ 3 公布 */
export type Gate = 0 | 1 | 2 | 3;
export type BillMatter = Pick<Matter, 'id' | 'title' | 'steps' | 'cur' | 'events' | 'links' | 'stop' | 'origin' | 'updatedAt'>;

export interface BillLine {
  id: string;
  /** 公式の名前。同じ題の法案がほかにもあるときは、終わりに番号（no）を添える */
  title: string;
  /** 決まりで短くした名前（billShort）。番号は title と同じ */
  name: string;
  /** 同じ題の法案を見分ける番号「（第221回国会・衆議院14号）」（かっこも入れて。同じ題のものが無ければ空） */
  no: string;
  gate: Gate;
  /** 審議が止まった法案の、その状態のことば（「否決」）。動いていれば null */
  stop: string | null;
  /** 先に出た院。内閣が出した法案は null */
  house: '衆議院' | '参議院' | null;
  /** 先に可決した院（記録が無ければ null） */
  first: '衆議院' | '参議院' | null;
  /** いまの節目に着いた日と、そのこと（「12月11日（金）成立」「参議院に提出、12月4日（金）」「参議院に提出、12月4日（金）。話し合いが終わらず」） */
  when: string;
  /** 節目の名前の横に出す、短い形（着いた日だけ。提出は when と同じ。止まったものは、止まった日とそのこと。日の記録が無ければ、そのことだけ） */
  brief: string;
  /** 着いた日（分からなければ空）。並べるときに使う */
  at: string;
  /** いちばん新しい出来事の日 */
  movedAt: string;
  /** 経過（古い順） */
  events: { when: string; text: string }[];
  /** 公式の議案経過のページ */
  link: { name: string; url: string } | null;
}

const PASSED = /^(衆議院|参議院)で(再)?可決$/;
const ENACTED = /し、成立$/;
const PROMULGATED = /^公布/;

/** どの節目まで着いたかと、その出来事（日の記録が無いときは null） */
export function billGate(m: Pick<Matter, 'steps' | 'cur' | 'events'>): { gate: Gate; event: MatterEvent | null } {
  const last = (re: RegExp): MatterEvent | null => m.events.findLast(e => re.test(e.text)) ?? null;
  /** その段階か、それより先に着いているか（法案の段階の並びに無ければ false） */
  const reached = (step: string): boolean => {
    const i = m.steps.indexOf(step);
    return i >= 0 && m.cur >= i;
  };
  const law = last(PROMULGATED);
  if (law || reached('公布')) return { gate: 3, event: law };
  const enacted = last(ENACTED) ?? last(/^成立/);
  if (enacted || reached('成立')) return { gate: 2, event: enacted };
  const passed = m.events.find(e => PASSED.test(e.text)) ?? null;
  if (passed) return { gate: 1, event: passed };
  return { gate: 0, event: m.events.find(e => e.text === '提出') ?? null };
}

/**
 * 法案の名前を、決まりで短くする。もとの名前の語だけを使い、意味を変えない。
 * 「…の一部を改正する法律」→「…の改正」、「…のために講ずべき措置に関する法律案」→「…のための措置」、
 * 「…に関する法律」→「…」。「特別措置法」のように、名前そのものが法律の種類を言うものは、そのまま
 */
export function billShort(title: string): string {
  const s = title.trim().replace(/法律案$/, '法律').replace(/^独立行政法人(?=\S{4})/, '');
  const law = s
    .replace(/の一部を改正する(等の)?法律$/, 'の改正')
    .replace(/の整備等?に関する法律$/, 'の整備')
    .replace(/のために講ずべき措置に関する法律$/, 'のための措置')
    .replace(/に関する法律$/, '')
    .replace(/の施行に伴う関係法律の整備$/, 'の施行に伴う法律の整備');
  return law || s;
}

const houseOf = (m: BillMatter): BillLine['house'] => (/(^|:)san-/.test(m.id) ? '参議院' : /(^|:)shu-/.test(m.id) ? '衆議院' : null);
const GATE_WORD = ['提出', '可決', '成立', '公布'] as const;

/** 経過の文。同じ日の「閣議で法律案を決定」と「提出」は1つにする */
export function billEvents(m: BillMatter, today: string): BillLine['events'] {
  const house = houseOf(m);
  return m.events.flatMap((e, i, all) => {
    const cabinet = (x: MatterEvent | undefined): boolean => x?.text === '閣議で法律案を決定';
    if (cabinet(e) && all[i + 1]?.text === '提出' && all[i + 1]?.date === e.date) return [];
    const text = e.text !== '提出' ? plainRecord(e.text) : cabinet(all[i - 1]) && all[i - 1]?.date === e.date ? '閣議で決め、国会に提出' : `${house ?? '国会'}に提出`;
    return [{ when: eventDateLabel(e.date, today), text }];
  });
}

/** 案件（matters.json）から、国会の議案だけを、線1本ずつの形にする。twinNo は、同じ題の法案がほかにもあるときの、議案の番号（lib/matters.ts） */
export function billLines(items: readonly BillMatter[], today: string, twinNo: (id: string) => string = () => ''): BillLine[] {
  return items
    .filter(m => m.origin === 'bill' && isBill({ id: m.id, sourceId: '' }))
    .map(m => {
      const { gate, event } = billGate(m);
      const stopped = matterStop(m);
      const stopEvent = stopped?.idx != null ? m.events[stopped.idx] : undefined;
      // 止まった法案は、何で止まったかを、出来事のことばで言う（「本院議了」だけでは、可決か否決か分からない）
      const word = stopEvent ? (/(否決|議決不要|撤回|審議未了|廃案)/.exec(stopEvent.text)?.[1] ?? stopped?.label ?? '') : (stopped?.label ?? '');
      const house = houseOf(m);
      const day = event ? eventDateLabel(event.date, today) : '';
      const what = gate === 1 && event ? event.text : GATE_WORD[gate];
      let when = event ? `${day}${what}` : `${what}（${PROMULGATION_UNDATED_SHORT}）`;
      let brief = event ? day : when;
      if (gate === 0) when = brief = `${house ?? '国会'}に提出${day && `、${day}`}`;
      // 国会の記録のことば（「未了」）は、ふだんのことばに（lib/updates.ts の endWord）
      const end = endWord(m);
      if (stopEvent) when = brief = `${eventDateLabel(stopEvent.date, today)}${end}`;
      else if (stopped) {
        when = `${when}。${end}`;
        brief = end;
      }
      const l = m.links[0];
      const passed = m.events.find(e => PASSED.test(e.text))?.text;
      const first = !passed ? null : passed.startsWith('参議院') ? '参議院' : '衆議院';
      const no = twinNo(m.id) && `（${twinNo(m.id)}）`;
      return { id: m.id, title: m.title + no, name: billShort(m.title) + no, no, gate, stop: stopped ? word : null, house, first, when, brief, at: (stopEvent ?? event)?.date ?? '', movedAt: m.updatedAt, events: billEvents(m, today), link: l ? { name: l.name, url: l.url } : null };
    });
}

/* ---------- 縦書き ---------- */

/** 縦書きの1まとまり：tcy は1字ぶんに横に並べる数（2けたまで）、up は立てる英字1字 */
export interface Upright {
  t: string;
  kind: 'tcy' | 'up' | null;
}
/** 縦書きにする文字を、立てて並べる所で分ける */
export function upright(s: string): Upright[] {
  const out: Upright[] = [];
  let i = 0;
  for (const m of s.matchAll(/(?<![\dA-Za-z.])(?:\d{2}|[\dA-Za-z])(?![\dA-Za-z.])/g)) {
    if (m.index > i) out.push({ t: s.slice(i, m.index), kind: null });
    out.push({ t: m[0], kind: m[0].length === 2 ? 'tcy' : 'up' });
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push({ t: s.slice(i), kind: null });
  return out;
}
/** 縦書きにしたときの長さ（1字ぶんを1とする。横に寝る英字と数は0.6） */
export const uprightLength = (s: string): number => upright(s).reduce((n, p) => n + (p.kind ? 1 : [...p.t].reduce((a, c) => a + (/[ -~]/.test(c) ? 0.6 : 1), 0)), 0);

/** 名前を、1行 cap 字まで・lines 行までに、ことばの切れ目で分ける。入らなければ、おわりを「…」にする */
export function foldName(name: string, caps: readonly number[]): string[] {
  const out: string[] = [];
  let rest = name;
  caps.forEach((cap, i) => {
    if (!rest) return;
    if (uprightLength(rest) <= cap) {
      out.push(rest);
      rest = '';
      return;
    }
    const last = i === caps.length - 1;
    const room = last ? cap - 1 : cap;
    let line = '';
    for (const p of phrases(rest)) {
      if (uprightLength(line + p) > room) break;
      line += p;
    }
    // ことばの切れ目では短くなりすぎるとき（長い漢字の並び）と、「…」で終わる行は、字の数で切る
    if (last || uprightLength(line) < cap * 0.5) {
      const chars = [...rest];
      let n = chars.length;
      while (n > 1 && uprightLength(chars.slice(0, n).join('')) > room) n--;
      line = chars.slice(0, n).join('');
    }
    rest = rest.slice(line.length);
    out.push(last ? `${line.replace(/[、・（「\s]+$/, '')}…` : line);
  });
  return out;
}
