/**
 * 追っている案件の、段階の線（styles/kit.css の .life）。日付とまだ決まっていないことは押せて、開いた中身のその所へ動く。
 * 形の決まり（済み・記録なし・いま・進めている・止まった先・まだ）は、政策の動きの段階の線と同じ：components/UpdateBits.tsx の stepForm
 */
import { Fragment } from 'react';
import { AI_ARRANGED_TEXT, AI_MARK_TEXT } from '../../lib/aiMark.ts';
import { eventDateLabel, trackDate } from '../../lib/dates.ts';
import { NEXT_PAST, NEXT_UNDATED_SHORT, nextPassed } from '../../lib/matters.ts';
import { eventAi, matterStage, stepLabel } from '../../lib/updates.ts';
import { BASIS } from '../../lib/watch.ts';
import { useApp } from '../../state/context.ts';
import type { Matter, MatterNext } from '../../types.ts';
import { AiTag, LINE_CLASS, lineClass, lineVars, Phrases, stepForm, stoppedStep, UNDATED_MARK, UNRECORDED_MARK } from '../UpdateBits.tsx';
import { NewMark } from './bits.tsx';

/**
 * 次の節目の段階に載せる、分かる時期の短い言い方。
 * 短い名前（s）が段階の名前と同じこと（「政府案」）しか言っていなければ、時期（「例年は12月下旬」）を、かっこの前まで出す。
 * その時期を過ぎていれば（late）、時期の記録が無いことを言う
 */
function nextMark(next: MatterNext, step: string, late: boolean): string {
  if (late) return NEXT_UNDATED_SHORT;
  const s = next.s?.trim();
  if (s && !step.includes(s) && !s.includes(step)) return s;
  return next.when.replace(/[（(].*$/, '').trim() || next.when;
}

/**
 * 段階の線の、段階に進んだ日のボタンの、見えている日付（6.03）のうしろの読み上げ（「、「国会に提出」の段階に進んだ日（6月3日（水））の内容を見る」）。
 * 見えている字も名前に残す（声で操作する人は、見えている字で呼ぶ）。
 * 段階の名前は、かぎかっこに入れて「…の段階」と言う（名前が「国会に提出」のような句でも、「概算要求」のような名詞でも、同じ形で読める）
 */
const reachLabel = (step: string, day: string): string => `「${step}」の段階に進んだ日（${day}）の内容を見る`;

/**
 * 段階の線。着いた段階（lib/updates.ts の matterStage の reached まで）のうち、日付のある記録（その段階に置いた出来事）のある段階は塗りの点で、
 * その段階に進んだ日（その段階に置いた出来事のうち、いちばん古いものの日。押すと、その出来事を開く）。記録の無い段階は、済みの形にせず、
 * 点線の輪と「記録なし」（components/UpdateBits.tsx の stepForm）。進んだ日のほかの日付は、段階の下に出さない。進んだ日の上の名前は、いつも段階そのものの名前。
 * いま立っている段階には、どの画面とも同じ、いまの段階のことば（「政府案を編成中」「参議院で審議中」）。ことばが段階の名前とちがい、
 * その段階に進んだ日があるとき（matterStage の apart：「国会審議」に進んだのは衆議院に提出した日で、「参議院で審議中」になった日ではない）は、
 * 段階の名前と進んだ日の下に、区切りの線を置いて、ことばを分けて出す。着いた段階の先で動きのある段階
 * （進めている段階）は、半分の塗りの点と点線でつなぎ、着いた段階とは分けて描く。いま立っている段階のいちばん新しい動きは「最新」と書き添える。
 * 次の節目の段階には分かる時期、まだ決まっていないことは、それが決まる段階の下に小さな札で出す
 * （下線が実線＝発表で「未定」とされている、点線＝発表に書かれていない）。
 * 審議が止まった案件（matterStage の stopped）は、止まった段階より先の段階を、これから進む道としては描かない
 * （前の段階とつなぐ線を引かず、点は着いていない段階と同じ、ふつうの輪。読み上げでは、その段階に進んでいないことを言う。
 * 政策の動きの段階の線・行の段階の点と同じ形：components/UpdateBits.tsx の stoppedStep）。
 */
export function StageTrack(props: { m: Matter; fresh: ReadonlySet<number>; today: string; onEvent: (i: number) => void; onOpen: () => void }) {
  const { m, fresh, today } = props;
  const { model } = useApp();
  const st = matterStage(m, model.upById);
  if (!st) return null;
  // 審議が止まった案件には、次の節目の印を付けない（次の節目の欄の代わりの「審議の状況」の欄も、止まった記録だけを言う）
  const nextAt = m.next && !st.stopped ? m.next.at : -1;
  const late = nextPassed(m, today);
  const open = m.open ?? [];
  /** 出来事の日付のボタン（押す前に出る文は出来事の文。AIが書いた動きから作った文なら、これまでの経過の行の札と同じく、前に［AI要約］） */
  const dateButton = (idx: number, name: string, latest: boolean) => {
    const e = m.events[idx];
    if (!e) return null;
    return (
      <button
        className={latest ? 'tk-d tk-b tk-new' : 'tk-d tk-b'}
        type="button"
        title={`${eventAi(e, model.upById) ? AI_MARK_TEXT : ''}${e.text}`}
        onClick={() => props.onEvent(idx)}
      >
        {latest && <span className="tk-lt">最新 </span>}
        <time dateTime={e.date}>{trackDate(e.date, today)}</time>
        {fresh.has(idx) && <NewMark />}
        <span className="sr">、{latest ? `いちばん新しい動き（${eventDateLabel(e.date, today)}）の内容を見る` : reachLabel(name, eventDateLabel(e.date, today))}</span>
      </button>
    );
  };
  // まだ決まっていないことが付く線は、段階が少なくても、せまい画面では縦に（横の列には、名前と札が入らない）
  const cls = lineClass(open.length ? Math.max(st.n, 5) : st.n, 'wn');
  return (
    <ol className={cls} style={lineVars(st.n)} aria-label="この案件の段階">
      {m.steps.map((x, i) => {
        const qs = open.filter(o => o.at === i);
        const here = i === st.at;
        const going = here && st.toward != null;
        // いま立っている段階の名前は、いまの段階のことば（ことばを分けて出すときは、段階の名前）。ほかは、状態を言わない呼び名（「公募中」→「公募」）
        const step = stepLabel(x);
        const name = here && !st.apart ? st.word : step;
        const reached = st.reachedOn[i];
        // 審議が止まった案件の、止まった段階より先の段階：これから進む道としては描かない（前の段階とつなぐ線を引かず、点は着いていない段階と同じ、ふつうの輪。
        // 政策の動きの段階の線・行の段階の点と同じ形：components/UpdateBits.tsx の stoppedStep。styles.css の .life）
        const past = stoppedStep(st, i);
        // 段階の形（済み・記録なし・いまの段階・進めている段階・止まった先）は、政策の動きの段階の線・行の段階の点と同じ決まり（components/UpdateBits.tsx の stepForm）。
        // いまの段階より前でも、日付のある記録（その段階に置いた出来事）の無い段階は、済みの形にせず、記録なしの形と「記録なし」のことば
        const form = stepForm(st, i);
        return (
          <li key={i} className={LINE_CLASS[form]} aria-current={here ? 'step' : undefined}>
            {/* 受付の、きょうの状態は、案件の上の印。折れるのは句の切れ目だけ（Phrases）。読み上げの一言は、名前の外に置く（名前の折れ方に入れない） */}
            <span className="tk-l">
              <Phrases text={name} />
            </span>
            {going && <span className="sr">（まだ着いていません。進めているところです）</span>}
            {past && <span className="sr">{past.sr}</span>}
            {/* 進んだ日は、段階そのものの名前で言う（いまの段階のことばの日ではない） */}
            {reached && dateButton(reached.idx, step, false)}
            {form === 'nr' && <span className="tk-d tk-unrec">{UNRECORDED_MARK}</span>}
            {here && st.apart && (
              <>
                {/* 審議が止まった案件のことばは、止まったことを記録した出来事（「衆議院で否決」）。この段階で起きたこととして読む */}
                <span className="sr">{st.stopped ? 'この段階で' : 'いまは'}</span>
                <span className="tk-w">
                  <Phrases text={st.word} />
                </span>
              </>
            )}
            {/* いまの段階に進んだ日が記録に無いとき（成立させた議決の日が記録に無い法案。lib/updates.ts の undated）は、行の段階の印と同じことば。
                そのあとの「最新」の日付は、いちばん新しい記録の日で、この段階の日ではない */}
            {here && st.undated && <span className="tk-d tk-unrec">{UNDATED_MARK}</span>}
            {here && st.latest && dateButton(st.latest.idx, step, true)}
            {here && !reached && !st.latest && <span className="tk-d">いまここ</span>}
            {i === nextAt && m.next && (
              <span className="tk-x" title={late ? `${m.next.when}。${NEXT_PAST}。` : m.next.when}>
                <Phrases text={nextMark(m.next, x, late)} />
              </span>
            )}
            {qs.length > 0 && (
              <span className="tk-q">
                <small>未定</small>
                {/*
                 * AIが整理した点（by が 'ai'）は、札のすぐあとに、一覧と同じ「AIが整理」の札。押す前に出る文と読み上げの名前にも、チャットの行と同じく添える。
                 * 札と「AIが整理」の札は1つに包む（並びが折り返しても、「AIが整理」だけが次の行に離れない）
                 */}
                {qs.map((o, k) => {
                  const ai = o.by === 'ai';
                  const chip = (
                    <button
                      className={`qchip ${o.basis}`}
                      type="button"
                      title={`${o.q}：${BASIS[o.basis]}${ai ? AI_ARRANGED_TEXT : ''}`}
                      aria-label={`まだ決まっていないこと：${o.q}（${BASIS[o.basis]}）${ai ? AI_ARRANGED_TEXT : ''}`}
                      onClick={props.onOpen}
                    >
                      {o.s || o.q}
                    </button>
                  );
                  return ai ? (
                    <span key={k} className="tk-qa">
                      {chip}
                      <AiTag arranged link />
                    </span>
                  ) : (
                    <Fragment key={k}>{chip}</Fragment>
                  );
                })}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
