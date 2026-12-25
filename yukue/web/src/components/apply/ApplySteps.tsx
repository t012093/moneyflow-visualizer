/** 申請の準備の段階（形は styles/kit.css の .k-steps）：対象を確かめる・書類をそろえる・提出する。下書きは ApplyDraft.tsx */
import { useState, type ReactNode } from 'react';
import { condAskLabel } from '../../chat/texts.ts';
import { ASTEPS, LV } from '../../content.ts';
import { LAW_SECTION_ID } from '../../lib/about.ts';
import { doneNote, submitLink, type AppRecord } from '../../lib/apply.ts';
import { otherText, type Line, type Todo } from '../../lib/applyPage.ts';
import { dayText } from '../../lib/dates.ts';
import { cardChecks, CHECK_WORD, isCutPast, isTimeUp, tickLevel, type CardCheck } from '../../lib/find.ts';
import { levelText, type Match } from '../../lib/match.ts';
import { prepCount, tsu, type Prep, type PrepItem } from '../../lib/prep.ts';
import { useApp, useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import type { Program, ProgramApply } from '../../types.ts';
import { NewTab, OfficialLink } from '../Bits.tsx';
import { CutChip, CutPast } from '../CutLine.tsx';
import { Ext, Ic } from '../Icons.tsx';
import { Fold, Ja, P, Section } from '../Kit.tsx';
import { stepId } from './place.ts';
import type { ApplyActs } from './record.tsx';

/** どの段階にも渡すもの */
export interface StepProps {
  p: Program;
  ap: ProgramApply;
  a: AppRecord;
  prep: Prep;
  todo: Todo | null;
  line: Line;
  /** 何番めか（見出しの数） */
  no: number;
  /** いま開いている段階か（ASTEPS の番号） */
  now: number;
  over: boolean;
  acts: ApplyActs;
}

const cls = (...x: (string | false | null | undefined)[]): string => x.filter(Boolean).join(' ');

/** 段階の節。見出しは、その段階のアドレスへ移るボタン。thru は、印の無い段階（縦の線が、そのまま通りぬける） */
export function StepSection({ n, no, now, reached, thru, side, children, acts }: Pick<StepProps, 'no' | 'now' | 'acts'> & { n: number; reached: boolean; thru?: boolean; side: ReactNode; children: ReactNode }) {
  const title = (
    <button className="ap-h" id={`${stepId(n)}-b`} type="button" aria-current={now === n ? 'step' : undefined} onClick={() => acts.goStep(n)}>
      <span className="n">{no}</span>
      <span>
        <Ja text={ASTEPS[n] ?? ''} title />
      </span>
    </button>
  );
  return (
    <Section id={stepId(n)} title={title} className={cls('k-step', reached && 'is-passed', thru && 'ap-thru')} side={<>{side}{acts.staleHere(stepId(n))}</>}>
      {children}
    </Section>
  );
}

/** 印を付ける項目の id（「次の項目へ」の行き先にもなる） */
export const itemId = (prep: Prep, x: PrepItem): string => {
  const i = prep.checks.indexOf(x);
  return i < 0 ? `need-${x.key}` : `check-${i}`;
};

/** 印を付ける項目の並び。optional は、あてはまる人だけのもの（縦の線の印ではないので、小さな丸） */
function Ticks({ items, label, optional = false, ...s }: Pick<StepProps, 'p' | 'prep' | 'todo' | 'line' | 'acts' | 'a'> & { items: readonly PrepItem[]; label: string; optional?: boolean }) {
  const { store } = useApp();
  return (
    <ul className={optional ? 'k-ck ap-some' : 'k-ck'} aria-label={label}>
      {items.map(x => {
        const id = itemId(s.prep, x);
        const n = s.prep.checks.includes(x) ? 0 : 1;
        const tick = (on: boolean): void =>
          s.acts.act(() => {
            // 印を付けた段階を、最後に進めた段階として残す
            if (store.setCheck(s.p.id, x.key, on) && s.a.step !== n) store.setStep(s.p.id, n);
          }, id);
        return (
          <li key={x.key} className={cls(x.on && 'is-done', s.line.on.has(x.key) && 'is-line', s.todo?.item === x && 'is-next')}>
            <label htmlFor={id}>
              <span className="k-o">
                <input type="checkbox" id={id} checked={x.on} aria-describedby={x.note ? `${id}-n` : undefined} onChange={e => tick(e.target.checked)} />
                <Ic name="check" />
              </span>
              <span className="k-t">
                <b>
                  <Ja text={x.name} title />
                </b>
                {x.note && (
                  <span id={`${id}-n`}>
                    <Ja text={x.note} />
                  </span>
                )}
              </span>
            </label>
            {s.acts.staleHere(id)}
          </li>
        );
      })}
    </ul>
  );
}

/** 見出しの下の、いくつのうちいくつ（変わったら読み上げる）。数えるものが無ければ、出さない */
const Count = ({ done, all }: { done: number; all: number }) => (all ? <P className="k-cn" role="status">{prepCount(done, all)}</P> : null);

/* ---------- 1. 対象を確かめる ---------- */

/** 設定とくらべた理由の1つ：合うかどうかのことばと、条件。設定にまだ無いものは、その項目へのリンク */
function Reason({ c }: { c: CardCheck }) {
  const lv = tickLevel(c);
  return (
    <li>
      <b>{lv ? LV[lv].n : c.state === 'ask' ? '設定がまだ' : CHECK_WORD[c.state]}</b>
      <span>
        <Ja text={c.text} />
        {c.state === 'ask' && c.field && (
          <>
            <Gap />
            <a className="lnk" href={routeHref('me', c.field)}>
              設定で答える
            </a>
          </>
        )}
      </span>
    </li>
  );
}

/** くらべた結果のくわしい中身：理由、公式ページの条件、設定を直すこと、AIに聞くこと */
function Why({ p, m, today }: { p: Program; m: Match | null; today: string }) {
  const { chat } = useApp();
  const reasons = m ? cardChecks(m, p) : [];
  return (
    <Fold label={reasons.length ? '理由と、くわしい条件' : 'くわしい条件'} className="ap-why">
      {m && m.lv !== 'no' && p.whenNote && <P>{p.whenNote}</P>}
      {reasons.length > 0 && (
        <ul className="ap-reasons" aria-label="合うかどうかの理由">
          {reasons.map((c, i) => (
            <Reason key={`${i}:${c.text}`} c={c} />
          ))}
        </ul>
      )}
      {!!p.criteria?.length && (
        <>
          <h3 className="k-h3">公式ページに書かれている条件</h3>
          <ul className="ap-list">
            {p.criteria.map(c => (
              <li key={c}>
                <Ja text={c} />
              </li>
            ))}
          </ul>
        </>
      )}
      <Checked p={p} today={today} />
      <p className="ap-words">
        {m && (
          <a className="lnk" href={routeHref('me')}>
            設定を直す
          </a>
        )}
        <button className="lnk" type="button" onClick={() => void chat.ask(`「${p.name}」の対象になる条件を教えて`)}>
          {condAskLabel()}
        </button>
      </p>
    </Fold>
  );
}

/** 公式ページと、確かめた日 */
export function Checked({ p, today }: { p: Program; today: string }) {
  return (
    <p className="ap-words">
      <OfficialLink link={p.link} />
      {p.checkedAt && (
        <span className="ap-quiet">
          <Ja text={`公式ページで確かめた日：${dayText(p.checkedAt, today)}`} />
        </span>
      )}
    </p>
  );
}

export function CheckStep({ m, ...s }: StepProps & { m: Match | null }) {
  const { prep } = s;
  const { today } = useUi();
  const side = (
    <>
      <Count done={prep.checked} all={prep.checks.length} />
      {m && <P className="k-state">{levelText(s.p, m)}</P>}
      {!s.ap.needs.length && <CutChip p={s.p} today={today} />}
    </>
  );
  return (
    <StepSection n={0} no={s.no} now={s.now} reached={s.line.reached(0)} thru={!prep.checks.length} side={side} acts={s.acts}>
      {prep.checks.length > 0 && <Ticks {...s} items={prep.checks} label="設定では分からないので、自分で確かめること" />}
      <div className="ap-b">
        {!m && (
          <P className="ap-msg">
            設定がまだないので、判定できません。マイページで立場などを入れると、ここに結果が出ます。
            <Gap />
            <a className="lnk" href={routeHref('me')}>
              設定を入れる
            </a>
          </P>
        )}
        <P className="ap-quiet">公式の条件のうち、設定で分かることだけをくらべた、目安です。対象かどうかは、担当の窓口が決めます。</P>
        <Why p={s.p} m={m} today={today} />
      </div>
    </StepSection>
  );
}

/* ---------- 2. 書類をそろえる ---------- */

/** 設定の事業の形がちがうので、出していない書類。ことばのボタンで、同じ形で出す */
function OtherNeeds(s: StepProps) {
  const [open, setOpen] = useState(false);
  const text = otherText(s.prep, useUi().pf);
  if (!text) return null;
  return (
    <>
      <div className="ap-b">
        <P className="ap-quiet">
          {text}
          <Gap />
          <button className="lnk" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'とじる' : `その${tsu(s.prep.other.length)}を見る`}
          </button>
        </P>
      </div>
      {open && <Ticks {...s} items={s.prep.other} label="ほかの事業の形の人の書類" optional />}
    </>
  );
}

export function NeedsStep(s: StepProps) {
  const { prep } = s;
  const { today } = useUi();
  const side = (
    <>
      <Count done={prep.ready} all={prep.needs.length} />
      <CutChip p={s.p} today={today} />
    </>
  );
  return (
    <StepSection n={1} no={s.no} now={s.now} reached={s.line.reached(1)} thru={!prep.needs.length} side={side} acts={s.acts}>
      {prep.needs.length > 0 && <Ticks {...s} items={prep.needs} label="いるもの" />}
      {prep.some.length > 0 && (
        <>
          <h3 className="ap-b ap-some-h">あてはまる人だけ、いるもの</h3>
          <Ticks {...s} items={prep.some} label="あてはまる人だけ、いるもの" optional />
        </>
      )}
      <OtherNeeds {...s} />
      <div className="ap-b">
        <P className="ap-quiet">公式の案内をもとにした一覧です。人によって変わるので、正式に必要なものは、公式ページか窓口で確かめてください。</P>
      </div>
    </StepSection>
  );
}

/* ---------- 提出する ---------- */

/** 文のあとに続けるリンクの前のすき間（行の終わりでは、無くなる） */
const Gap = () => <span className="ap-gap"> </span>;

/** だれが書いて、だれが出すか */
export function Law({ children }: { children?: string }) {
  return (
    <P className="ap-quiet">
      {children}
      これは、ご自身の申請書を書くための手助けです。提出は、ご本人が行います。
      <Gap />
      <a className="lnk" href={routeHref('about', LAW_SECTION_ID)}>
        代わりに出さない理由
        {/* 電話の幅では、1行に収める */}
        <span className="k-long">（「このサイトについて」へ）</span>
      </a>
    </P>
  );
}

/** 提出した記録：付けた日（記録していなければ、そのこと）と、消すボタン */
function Done({ s, onDone }: { s: StepProps; onDone: (on: boolean, at: string) => void }) {
  const st = useUi();
  return (
    <div className="ap-done">
      <P id="ap-done-t" role="status" className="ap-msg">
        {s.a.done && doneNote(s.a.done, st.today, !st.unsaved.includes('apps'))}
      </P>
      {s.a.done && (
        <button className="lnk" type="button" onClick={() => onDone(false, 'done')}>
          提出の記録を消す
        </button>
      )}
      {s.acts.staleHere('done')}
    </div>
  );
}

export function SubmitStep({ copy, holes, onDone, ...s }: StepProps & { copy: ReactNode; holes: number; onDone: (on: boolean, at: string) => void }) {
  const { chat } = useApp();
  const { p, ap, a } = s;
  const { today, apps } = useUi();
  const past = isCutPast(p, today);
  const link = submitLink(ap, s.over);
  // 受付が終わったあとも、出したことを記録できる（締切のまぎわに出して、戻ってきた人のために）。締切の日のうちは、だれでも。
  // 次の日からは、準備の記録がある人だけ（出した日は分からないので、日は記録しない：lib/apply.ts の doneMark）
  const late = s.over && (isTimeUp(p, today) || !!apps[p.id]);
  return (
    <StepSection n={3} no={s.no} now={s.now} reached={s.line.reached(3)} side={<p className="k-cn">ご本人が行います</p>} acts={s.acts}>
      <div className={cls('k-end', a.done ? 'is-done' : s.todo?.at === 'submit' && 'is-next')} id="ap-end">
        <span className="k-o" aria-hidden="true">
          <Ic name="check" />
        </span>
        <div className="ap-end">
          <h3>
            <span className="sr">提出先：</span>
            <Ja text={ap.where} title />
          </h3>
          {/* 出し方の案内（「余裕をもって申請してください」など）は、受付中の回だけに */}
          {ap.whereNote && !s.over && <P>{ap.whereNote}</P>}
          <CutPast p={p} today={today} />
          {holes > 0 && !s.over && !a.done && (
            <P className="ap-msg">
              {`下書きに、まだ書き足すところが${holes}か所あります。`}
              <Gap />
              <button className="lnk" type="button" onClick={() => s.acts.goStep(2)}>
                下書きにもどる
              </button>
            </P>
          )}
          <div className="k-acts">
            {link && (
              <a className={past || a.done ? 'btn btn-ghost' : 'btn'} href={ap.url} target="_blank" rel="noopener" aria-describedby={ap.urlName ? 'ap-url' : undefined}>
                申請の窓口を開く
                <Ext />
                <NewTab />
              </a>
            )}
            {(!s.over || late) && !a.done && (
              <button className="btn btn-ghost" id="ap-done-b" type="button" onClick={() => onDone(true, 'done')}>
                {late ? '提出していたら、記録する' : '提出したら、記録する'}
              </button>
            )}
          </div>
          {link && ap.urlName && <P className="ap-quiet" id="ap-url">{`開くページ：${ap.urlName}`}</P>}
          <Done s={s} onDone={onDone} />
          <Law>ゆくえは、申請を代わりに出しません。</Law>
          <p className="ap-words">
            {copy}
            {!ap.draft && (
              <button className="lnk" type="button" onClick={() => void chat.ask(`「${p.name}」の申請で気をつけることは？`)}>
                気をつけることをAIに聞く
              </button>
            )}
          </p>
        </div>
      </div>
    </StepSection>
  );
}
