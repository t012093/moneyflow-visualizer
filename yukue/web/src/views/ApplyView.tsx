/**
 * 申請の準備：対象の確認 → そろえるもの → 下書き → 提出。
 * 手伝うのは、ご本人が自分の申請書を書くところまで。提出は、ご本人が公式の窓口で行う（ゆくえは送信を代行しない。理由は content.ts の LAW_NOTE）。
 * 下書きは、端末の中のひな形（いつでも）と、AIのサーバーが設定されているときだけの「AIに下書きを頼む」。
 * AIがうまくいかなければ、理由を1行で伝える。いまの下書きがあれば、そのまま残す（ないときだけ、ひな形で作る。lib/draft.ts）。
 * 開いただけでは記録を作らない。記録は、段階を進めたり、答えを書いたりしたときにできる。
 */
import { useEffect, useId, useRef, useState } from 'react';
import { AiSwitch } from '../components/AiSwitch.tsx';
import { CheckLegend, CutChip, CutPast, DueChip, Fold, LevelMark, Tick } from '../components/FindBits.tsx';
import { Ic } from '../components/Icons.tsx';
import { SrcLink } from '../components/Bits.tsx';
import { SaveNote } from '../components/Unsaved.tsx';
import { AI_PROFILE_LOCAL, AI_PROFILE_RULE, ASTEPS, LV } from '../content.ts';
import { LAW_SECTION_ID } from '../lib/about.ts';
import { apiBase, requestDraft } from '../lib/api.ts';
import { draftText, hasDraft, newAppRecord } from '../lib/apply.ts';
import { todayJst } from '../lib/dates.ts';
import { askDraft, countPlaceholders, draftProfile, draftStep, splitPlaceholders } from '../lib/draft.ts';
import { cardChecks, cutoffOf, fullDate, isOver, statusLine } from '../lib/find.ts';
import { matchProgram } from '../lib/match.ts';
import { isHttps } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText, routeHref, textArg } from '../state/route.ts';
import type { Model } from '../data/model.ts';
import type { Program } from '../types.ts';
import '../styles/find.css';

const COPY_LABEL = '下書きをコピー';

/**
 * いま準備する制度。アドレスに制度のIDがあれば、それだけを見る（申請の準備ができない・見つからないIDなら null）。
 * IDがなければ、前に開いていた制度。どちらもなければ null（ほかの制度を勝手に出さない）
 */
export function applyTarget(programs: Model['programs'], arg: string, applyId: string | null): { p: Program | null; asked: string } {
  const asked = arg ? argText(arg) : '';
  const id = asked || applyId || '';
  return { p: id ? (programs.find(x => x.id === id && x.apply) ?? null) : null, asked };
}

/** 下書きの1つの欄。【要記入：…】に色をつける（うしろに同じ文を置いて印をつけ、入力欄は透明にする） */
function DraftField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const pieces = splitPlaceholders(value);
  const n = pieces.filter(x => x.fill).length;
  return (
    <div className="field">
      <div className="fd-part-h">
        <label className="f-l" htmlFor={id}>
          {label}
        </label>
        <span className="fd-fill" id={`${id}-n`}>
          {n > 0 ? (
            <>
              <i aria-hidden="true" />
              書き足すところ <b>{n}</b>
            </>
          ) : (
            '書き足すところはありません'
          )}
        </span>
      </div>
      <div className="fd-hl">
        <div className="ta fd-hl-back" aria-hidden="true">
          {pieces.map((x, i) => (x.fill ? <mark key={i}>{x.text}</mark> : <span key={i}>{x.text}</span>))}
          {'\n​'}
        </div>
        <textarea className="ta" id={id} rows={5} value={value} aria-describedby={`${id}-n`} onChange={e => onChange(e.target.value)} />
      </div>
    </div>
  );
}

type Note = { pid: string; text: string; kind: 'info' | 'ai' | 'fallback' };

export function ApplyView() {
  const { store, chat, model } = useApp();
  const st = useUi();
  const uid = useId();
  const { p, asked } = applyTarget(model.programs, st.view === 'apply' ? st.arg : '', st.applyId);
  const pid = p?.id ?? null;
  /** 下書きのボタンを押したあとの知らせ（その制度のあいだだけ出す） */
  const [note, setNote] = useState<Note | null>(null);
  const [aiNote, setAiNote] = useState<{ pid: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** 下書きを置きかえる前に、もう一度押してもらう（'local' か 'ai'） */
  const [arm, setArm] = useState<'' | 'local' | 'ai'>('');
  const [showCrit, setShowCrit] = useState(false);
  const [copyLabel, setCopyLabel] = useState(COPY_LABEL);
  const currentStep = useRef<HTMLButtonElement>(null);
  const focusStep = useRef(false);
  const copyTimer = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const server = apiBase();

  const step = (pid ? st.apps[pid]?.step : undefined) ?? 0;
  // 段階を切り替えたら、いまの段階の見出しにフォーカスを移す
  useEffect(() => {
    if (focusStep.current) {
      focusStep.current = false;
      currentStep.current?.focus();
    }
  }, [step]);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
      abort.current?.abort();
    },
    []
  );

  const ap = p?.apply;
  if (!p || !ap) {
    const ready = model.programs.filter(x => x.apply);
    const unknown = asked && model.programs.find(x => x.id === asked);
    return (
      <section className="view fd fd-apply" id="v-apply" data-view="apply">
        <header className="vh">
          <p className="eyebrow">
            <a className="lnk" href="#find">
              制度をさがす
            </a>{' '}
            ・ 申請の準備
          </p>
          <h1 className="vt">申請の準備</h1>
        </header>
        <div className="state fd-apply-none" role="status">
          <h2>
            {asked
              ? unknown
                ? `「${unknown.name}」は、ここでは申請の準備ができません`
                : '指定された制度が見つかりませんでした'
              : '準備する制度を、えらんでください'}
          </h2>
          <p>
            {asked && unknown
              ? '申請のしかたは、制度をさがすのカードにある公式ページで確かめてください。'
              : ready.length
                ? '「制度をさがす」で制度をえらび、「申請の準備をする」を押すと、ここで準備できます。'
                : '申請の準備ができる制度は、いまのところありません。'}
          </p>
          <a className="btn btn-solid" href={routeHref('find', unknown ? textArg(unknown.id) : '')}>
            制度をさがす
          </a>
        </div>
      </section>
    );
  }

  const today = todayJst(store.now());
  const a = st.apps[p.id] ?? newAppRecord();
  const m = matchProgram(p, st.pf);
  const d = ap.draft;
  const drafted = hasDraft(d, a);
  const over = isOver(p, today);
  // 先に済ませる手順の期限を過ぎた（すでに済ませた人だけが申請できる）
  const cutPast = !over && !!cutoffOf(p, today).passed;
  const status = statusLine(p, today);
  const msg = note && note.pid === p.id ? note : null;
  const left = d && drafted ? countPlaceholders(d.parts.map(x => a.draft[x.id] ?? '')) : 0;
  const needDone = ap.needs.filter(n => a.checks[n.id]).length;
  // 判定があれば、判定の結果の「たしかめること」（対象外の見込みのときは出さない）。設定がまだなら、データのもの
  const confirm = m ? m.confirm : [...new Set(p.confirm ?? [])];

  const goStep = (n: number): void => {
    focusStep.current = true;
    setArm('');
    store.setStep(p.id, n);
  };
  const nav = (prev: number | null, next: number | null) => (
    <div className="d-act">
      {prev != null && (
        <button className="btn btn-ghost" type="button" onClick={() => goStep(prev)}>
          戻る
        </button>
      )}
      {next != null && (
        <button className="btn btn-solid" type="button" onClick={() => goStep(next)}>
          {`次へ：${ASTEPS[next]}`}
          <Ic name="chev" />
        </button>
      )}
    </div>
  );
  const say = (text: string, kind: Note['kind'] = 'info'): void => setNote({ pid: p.id, text, kind });
  const needAnswers = (): boolean => {
    if (a.q1.trim() && a.q2.trim()) return false;
    say('2つの質問に答えてから押してください。');
    return true;
  };
  /** 下書きがあるときは、置きかえる前にもう一度押してもらう */
  const confirmReplace = (mode: 'local' | 'ai'): boolean => {
    if (!drafted || arm === mode) return true;
    setArm(mode);
    say('もう一度押すと、いまの下書きを置きかえます。');
    return false;
  };
  const makeLocal = (): void => {
    if (needAnswers() || !confirmReplace('local')) return;
    setArm('');
    setAiNote(null);
    if (store.makeDraft(p.id) === 'made') say('ひな形で下書きを作りました。色のついた【要記入】を書き足し、事実を確かめてください。');
  };
  const makeAi = async (): Promise<void> => {
    if (!d || busy || needAnswers() || !confirmReplace('ai')) return;
    setArm('');
    setAiNote(null);
    setBusy(true);
    say('AIが下書きを書いています…');
    const ctl = new AbortController();
    abort.current = ctl;
    const out = await askDraft({ programId: p.id, spec: d, q1: a.q1, q2: a.q2, pf: st.pf, request: requestDraft, signal: ctl.signal });
    abort.current = null;
    setBusy(false);
    // AIの下書きを使えなかったとき、いまの下書きは消さない（ないときだけ、ひな形で作る）
    const next = draftStep(out, drafted);
    if (next.parts) for (const part of d.parts) store.setDraftPart(p.id, part.id, next.parts[part.id] ?? '');
    say(next.text, next.kind);
    if (out.mode === 'ai') setAiNote(out.note ? { pid: p.id, text: out.note } : null);
  };
  const copyDraft = async (): Promise<void> => {
    if (!d) return;
    try {
      await navigator.clipboard.writeText(draftText(d, a));
      setCopyLabel('コピーしました');
    } catch {
      setCopyLabel('コピーできませんでした');
    }
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyLabel(COPY_LABEL), 1800);
  };
  const lawLine = (
    <p className="fd-law">
      <Ic name="law" />
      <span>
        {'これは、ご自身の申請書を書くための手助けです。提出は、ご本人が行います。'}
        <a className="lnk" href={routeHref('about', LAW_SECTION_ID)}>
          わけ（このサイトについて）
        </a>
      </span>
    </p>
  );

  // 受付が終わったこと・先の手順の期限を過ぎたことは、判定の段階のとなりと、提出のところにも出す（「受付中」のように見せない）
  const overNote = over ? (
    <p className="fd-why fd-over">
      <Ic name="x" />
      <span>{`受付は終わっています。${status}`}</span>
    </p>
  ) : cutPast ? (
    <CutPast p={p} today={today} />
  ) : null;

  let body;
  if (step === 0) {
    const checks = m ? cardChecks(m, p) : [];
    body = (
      <>
        <h2>対象になりそうか</h2>
        {m ? (
          <>
            <p className={`fd-lv ${m.lv}`}>
              <LevelMark lv={m.lv} />
              {LV[m.lv].n}
            </p>
            {overNote}
            {m.lv === 'when' && p.whenNote && (
              <p className="fd-when">
                <Ic name="clock" />
                <span>{p.whenNote}</span>
              </p>
            )}
            {checks.length > 0 && (
              <>
                <ul className="fd-ticks" aria-label="判定の理由">
                  {checks.map((c, i) => (
                    <Tick key={`${i}:${c.text}`} c={c} />
                  ))}
                </ul>
                <CheckLegend />
              </>
            )}
          </>
        ) : (
          <>
            <p>設定がまだないので、判定できません。マイページで立場などを入れると、ここに結果が出ます。</p>
            {overNote}
          </>
        )}
        {confirm.length > 0 && (
          <>
            <h3 className="f-l">設定では分からないので、自分で確かめること</h3>
            <ul className="fd-crit">
              {confirm.map(c => (
                <li key={c}>
                  <Ic name="search" />
                  {c}
                </li>
              ))}
            </ul>
          </>
        )}
        {p.criteria && p.criteria.length > 0 && (
          <div className="fd-acts">
            <button className="mini" type="button" aria-expanded={showCrit} aria-controls={`${uid}-crit`} onClick={() => setShowCrit(!showCrit)}>
              {`くわしい条件（${p.criteria.length}）`}
              <Ic name="chev" />
            </button>
          </div>
        )}
        {showCrit && p.criteria && (
          <div className="fd-pane" id={`${uid}-crit`}>
            <h3>公式ページに書かれている条件</h3>
            <ul>
              {p.criteria.map(c => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            {p.checkedAt && (
              <p className="fd-checked">
                公式ページで確かめた日：<b>{fullDate(p.checkedAt)}</b>
              </p>
            )}
            <div className="fd-srcs">
              <SrcLink link={p.link} />
            </div>
          </div>
        )}
        <p className="cap">くらべた結果は、公式の条件を設定で分かる範囲に簡単にした、めやすです。対象になるかどうかは、担当の窓口が決めます。</p>
        <div className="d-act">
          <button className="btn btn-solid" type="button" onClick={() => goStep(1)}>
            {`次へ：${ASTEPS[1]}`}
            <Ic name="chev" />
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(`「${p.name}」の対象になる条件を教えて`)}>
            <Ic name="spark" />
            条件をAIに確認
          </button>
          <a className="btn btn-ghost" href="#me">
            {m ? '設定を直す' : '設定を入れる'}
          </a>
        </div>
      </>
    );
  } else if (step === 1) {
    body = (
      <>
        <h2>そろえるもの</h2>
        <div className="fd-cnt" aria-live="polite">
          <p className="big-n">
            {needDone}
            <small>{`/ ${ap.needs.length} そろった`}</small>
          </p>
        </div>
        <div className="fd-meter" aria-hidden="true">
          <i style={{ width: `${ap.needs.length ? (needDone / ap.needs.length) * 100 : 0}%` }} />
        </div>
        <ul className="needs">
          {ap.needs.map(n => (
            <li key={n.id}>
              <label htmlFor={`need-${n.id}`}>
                <input type="checkbox" id={`need-${n.id}`} checked={!!a.checks[n.id]} onChange={e => store.setCheck(p.id, n.id, e.target.checked)} />
                <span>
                  <b>{n.name}</b>
                  {n.note && <small>{n.note}</small>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="cap">公式の案内をもとにした一覧です。人によって変わるので、正式に必要なものは、公募要領や窓口で確かめてください。</p>
        {nav(0, 2)}
      </>
    );
  } else if (step === 2 && d) {
    const profile = draftProfile(st.pf);
    body = (
      <>
        <h2>下書きをつくる</h2>
        {lawLine}
        <div className="field">
          <label className="f-l" htmlFor="aq1">
            {d.q1}
          </label>
          <textarea className="ta" id="aq1" rows={2} placeholder={d.q1ph} value={a.q1} onChange={e => store.setAnswer(p.id, 'q1', e.target.value)} />
        </div>
        <div className="field">
          <label className="f-l" htmlFor="aq2">
            {d.q2}
          </label>
          <textarea className="ta" id="aq2" rows={2} placeholder={d.q2ph} value={a.q2} onChange={e => store.setAnswer(p.id, 'q2', e.target.value)} />
        </div>
        <div className="fd-acts">
          <button className="btn btn-solid" type="button" onClick={makeLocal} disabled={busy}>
            <Ic name="note" />
            {arm === 'local' ? 'もう一度押すと置きかえます' : drafted ? 'ひな形で作り直す' : 'ひな形で下書きを作る'}
          </button>
          {server && (
            <button className="btn btn-ghost" type="button" onClick={() => void makeAi()} disabled={busy}>
              <Ic name="spark" />
              {arm === 'ai' ? 'もう一度押すと置きかえます' : 'AIに下書きを頼む'}
            </button>
          )}
          {busy && (
            <button className="btn btn-ghost" type="button" onClick={() => abort.current?.abort()}>
              <Ic name="stop" />
              やめる
            </button>
          )}
        </div>
        {server && (
          <div className="fd-send">
            <p>
              <b>AIに頼むときに送るもの：</b>
              {profile ? '2つの答えと、設定の要約' : '2つの答え（設定は送りません）'}
            </p>
            <AiSwitch id="ad-ai" />
            <Fold label="送るものと送り先を見る">
              {profile && (
                <p>
                  {'設定の要約：'}
                  <code>{profile}</code>
                </p>
              )}
              <p>{'送り先は、このサイトのサーバーと、AIの会社（Anthropic）です。サーバーは答えたあとに捨て、保存しません。記録（ログ）にも中身は残しません。'}</p>
              <p>{AI_PROFILE_RULE}</p>
              <p>{AI_PROFILE_LOCAL}</p>
            </Fold>
          </div>
        )}
        <p className={msg?.kind === 'fallback' ? 'fd-why' : msg?.kind === 'ai' ? 'fd-why ai' : 'f-save'} role="status">
          {msg && msg.kind !== 'info' && <Ic name={msg.kind === 'ai' ? 'check' : 'x'} />}
          <span>{msg?.text ?? ''}</span>
        </p>
        {aiNote && aiNote.pid === p.id && <p className="f-h">{aiNote.text}</p>}
        {drafted && (
          <>
            <p className="fd-fill" aria-live="polite">
              <i aria-hidden="true" />
              {left > 0 ? (
                <>
                  書き足すところ あと<b>{left}</b>か所
                </>
              ) : (
                '書き足すところは、もうありません'
              )}
            </p>
            {d.parts.map(x => (
              <DraftField key={x.id} id={`ad-${x.id}`} label={x.name} value={a.draft[x.id] ?? ''} onChange={v => store.setDraftPart(p.id, x.id, v)} />
            ))}
          </>
        )}
        {nav(1, 3)}
      </>
    );
  } else if (step === 2) {
    body = (
      <>
        <h2>下書き</h2>
        {/* 窓口で相談して申し込む制度・求職の申込みから始まる制度もあるので、様式に記入するとは言わない。どの制度にも言えることだけを書く */}
        <p>
          この制度の下書きのひな形は、このサイトにはありません。申請のしかたと書類は、
          {isHttps(ap.url) ? (
            <a className="lnk fd-ext" href={ap.url} target="_blank" rel="noopener">
              提出先の案内（公式ページ）
              <Ic name="ext" />
            </a>
          ) : (
            '提出先の案内（公式ページ）'
          )}
          で確かめてください。分からないところは、AIに聞けます。
        </p>
        <p>
          <b>{`提出先：${ap.where}`}</b>
        </p>
        {ap.whereNote && <Fold label="申請のしかた（提出先の説明）">{<p>{ap.whereNote}</p>}</Fold>}
        <div className="d-act">
          <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(`「${p.name}」の申請で気をつけることは？`)}>
            <Ic name="spark" />
            AIに聞く
          </button>
        </div>
        {nav(1, 3)}
      </>
    );
  } else {
    body = (
      <>
        <h2>提出する</h2>
        <p>
          <b>{`提出先：${ap.where}`}</b>
        </p>
        {ap.whereNote && <Fold label="提出先のくわしい説明">{<p>{ap.whereNote}</p>}</Fold>}
        <p className="f-h">{`受付：${status}`}</p>
        {overNote}
        {lawLine}
        {d && drafted && left > 0 && (
          <p className="fd-why">
            <Ic name="x" />
            <span>
              {`下書きに、まだ書き足すところ（【要記入】）が${left}か所あります。`}
              <button className="lnk" type="button" onClick={() => goStep(2)}>
                下書きにもどる
              </button>
            </span>
          </p>
        )}
        <div className="d-act">
          {!over && isHttps(ap.url) && (
            <a className={`btn ${cutPast ? 'btn-ghost' : 'btn-solid'}`} href={ap.url} target="_blank" rel="noopener">
              {`${ap.urlName || ap.where}を開く`}
              <Ic name="ext" />
            </a>
          )}
          {drafted && (
            <button className="btn btn-ghost" type="button" onClick={() => void copyDraft()}>
              <Ic name="copy" />
              <span>{copyLabel}</span>
            </button>
          )}
        </div>
        {/* 受付が終わった制度は、提出の記録をつけさせない（前につけた記録は、外せるように出す） */}
        {(!over || !!a.done) && (
          <label className="sw" htmlFor="adone">
            <input type="checkbox" id="adone" checked={!!a.done} onChange={e => store.setDone(p.id, e.target.checked)} />
            <span>
              提出した
              <small>
                {a.done
                  ? st.unsaved.includes('apps')
                    ? `${a.done}に提出ずみとしました（このブラウザーには保存できていません）。`
                    : `${a.done}に提出ずみとして記録しました。`
                  : 'チェックすると、マイページに記録します。'}
              </small>
            </span>
          </label>
        )}
        {nav(2, null)}
      </>
    );
  }

  return (
    <section className="view fd fd-apply" id="v-apply" data-view="apply">
      <header className="vh">
        <p className="eyebrow">
          <a className="lnk" href="#find">
            制度をさがす
          </a>{' '}
          ・ 申請の準備
        </p>
        <h1 className="vt">{p.name}</h1>
        <p className="lead">対象の確認から下書きまでを手伝います。提出は、ご本人が行います。</p>
        {!over && (p.deadline || p.cutoffs?.length) ? (
          <p className="fd-apply-due">
            <CutChip p={p} today={today} />
            <DueChip p={p} today={today} />
          </p>
        ) : null}
      </header>
      {over ? (
        <p className="fd-why fd-over">
          <Ic name="x" />
          <span>{`この制度の受付は終わっています。${status}`}</span>
        </p>
      ) : (
        <CutPast p={p} today={today} />
      )}
      <ol className="life s4" aria-label="申請の準備の段階">
        {ASTEPS.map((s, i) => (
          <li key={s} className={i < step ? 'done' : i === step ? 'now' : undefined}>
            <button type="button" ref={i === step ? currentStep : undefined} aria-current={i === step ? 'step' : undefined} onClick={() => goStep(i)}>
              {s}
            </button>
          </li>
        ))}
      </ol>
      {/* 答え・下書き・そろえたものの印が、このブラウザーに保存できていないときだけ出る */}
      <SaveNote keys={['apps']} what="この準備の記録" />
      <section className="panel apply-card">{body}</section>
    </section>
  );
}
