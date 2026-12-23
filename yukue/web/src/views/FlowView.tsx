/**
 * お金の流れ。図は2つで、どちらも財務省が公表した数字だけで描く。
 *   全体：財源 → 一般会計 → 使いみち（分野）
 *   内訳：分野 → 内訳（主要経費の行や、機関ごとの金額）。内訳より先の、受け取り手ごとの公表値はないので描かない
 * えらんだ項目の説明の欄には、名前と正式な名前、金額と前年度からの増減、10年の推移、説明、出典、その区分の事業、関連する動きを、この順に出す。
 * 前年度からの増減は、データの正確な金額（exact）の差だけで出す（推移の丸めた値からは出さない。lib/flowDetail.ts）。
 * えらんだ項目はアドレス（#flow/項目）にも書く（決まりは lib/flowNav.ts）。
 */
import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Dot, Seg } from '../components/Bits.tsx';
import { TrendChart } from '../components/Charts.tsx';
import { FlowDiagram } from '../components/FlowDiagram.tsx';
import { Ic } from '../components/Icons.tsx';
import { ProjectsOfCats } from '../components/ProjectsOfCats.tsx';
import { NotHereLine } from '../components/States.tsx';
import { AiTag, KeepDates, StageMark } from '../components/UpdateBits.tsx';
import { placeRestored } from '../components/viewFocus.ts';
import { StandThemeButton } from '../components/WatchBits.tsx';
import { typeInfo } from '../content.ts';
import { callProgram } from '../lib/callProgram.ts';
import { dayText } from '../lib/dates.ts';
import {
  amountAndChangeSources,
  changeOf,
  changeText,
  citeParts,
  flowRows,
  groupRefs,
  lifeLine,
  lifeSources,
  officialTerm,
  popSource,
  sentences,
  shortSourceName,
  sourceNotes,
  splitLead,
  trendOf,
  type Change,
  type SourceRef
} from '../lib/flowDetail.ts';
import { sharePct } from '../lib/flowLayout.ts';
import { findNode, projectCatsOf, sharedCats, type FlowModel, type FlowNode } from '../lib/flowModel.ts';
import { breakdownPatch, pickAction, pickNote, revealDelta, selectionArg, wholePatch, type Band } from '../lib/flowNav.ts';
import { choOf, fmtCho, totalOf, type Unit } from '../lib/format.ts';
import { fmtShare } from '../lib/yen.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { aiWritten, callDetail, callState, pickByTheme, twinSeen, updateStage } from '../lib/updates.ts';
import { useApp, useUi } from '../state/context.ts';
import { argText } from '../state/route.ts';
import { flowTarget } from '../state/target.ts';
import { currentFlow, type FlowMode } from '../state/store.ts';
import type { BudgetSource, ThemeId, UpdateItem } from '../types.ts';
import { Bar } from '../components/RsBits.tsx';
import '../styles/flow.css';

const UNITS: readonly (readonly [Unit, string])[] = [
  ['cho', '兆円'],
  ['pc', '1人あたり'],
  ['man', '1万円のうち']
];
/** 全体（一般会計の総額）の中の割合。とても小さいときは「0.1%未満」 */
const pctOf = (v: number, total: number): string => fmtShare(v, total);

const MODES: readonly (readonly [FlowMode, string])[] = [
  ['flow', '流れ'],
  ['table', '表']
];

/** 項目をえらぶ・内訳を開く・全体に戻る・全体に戻って分野の事業を見る（どれもアドレスに書く） */
interface FlowNav {
  select: (id: string) => void;
  openBreakdown: (id: string) => void;
  toWhole: () => void;
  groupProjects: (id: string) => void;
}

/** 図を入れかえたあとに見せるところ（figure：図の上端とえらんだ項目 ／ projects：説明の欄の事業の一覧） */
interface After {
  what: 'figure' | 'projects';
  n: number;
}

/** 画面の中で、上のナビと下のタブ（電話の幅）を除いた、見えている帯 */
function visibleBand(): Band {
  const top = document.querySelector('.hdr')?.getBoundingClientRect().bottom ?? 0;
  const tabbar = document.querySelector('.tabbar');
  const bottom = tabbar && getComputedStyle(tabbar).display !== 'none' ? tabbar.getBoundingClientRect().top : window.innerHeight;
  return { top: Math.max(0, top), bottom };
}

const bandOf = (el: Element): Band => {
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom };
};

/** ページを縦に動かす（動きを減らす設定なら、一度に） */
function scrollPage(d: number): void {
  if (d) window.scrollBy({ top: d, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** 図の枠と、その中のえらんだ項目（図の柱か、表の行）が見えるように動かす */
function revealFigure(card: HTMLElement): void {
  const item = card.querySelector('g.nd.sel, tr.fv-on');
  scrollPage(revealDelta(bandOf(card), item ? bandOf(item) : null, visibleBand()));
}

export function FlowView() {
  const { store, model } = useApp();
  const st = useUi();
  const { fy, fmt, budget } = model;
  const flow = currentFlow(model, st);
  const { model: fm, isRoot, node } = flow;
  const openUse = isRoot ? null : (model.useById.get(fm.key) ?? null);
  const isTable = st.mode === 'table';
  const unitFmt = fmt.by(st.unit);
  const [wide, setWide] = useState(false);
  const onScrolled = useCallback((scrolled: boolean) => setWide(scrolled), []);
  const cardRef = useRef<HTMLElement>(null);

  // この画面で書いたアドレス。これと違うアドレスになったら、外から来た（リンク・戻る・チャット）とみなす
  const ownArg = useRef<string | null>(null);
  // 図を入れかえたあと（内訳を開く・全体に戻る）に、図の上端を見せてフォーカスを移す
  const [after, setAfter] = useState<After | null>(null);
  const afterN = useRef(0);
  const go = (patch: { path: string[]; sel: string; arg: string }, what: After['what']): void => {
    ownArg.current = patch.arg;
    store.go('flow', { ...patch, mode: st.mode });
    setAfter({ what, n: ++afterN.current });
  };
  // 同じ図の中でえらび直したときは、アドレスを書きかえるだけ。内訳を開く・全体に戻るときは、履歴を積む（「戻る」で前の図へ）
  const nav: FlowNav = {
    select: id => {
      store.selectNode(id);
      ownArg.current = selectionArg(id);
      store.setArg(ownArg.current);
    },
    openBreakdown: id => {
      const patch = breakdownPatch(budget, id);
      if (patch) go(patch, 'figure');
    },
    toWhole: () => {
      if (openUse) go(wholePatch(openUse.id), 'figure');
    },
    // 防衛のように、事業の一覧を分野にまとめて出すときは、全体の図に戻って分野をえらび、その一覧を見せる（アドレスは #flow/分野）
    groupProjects: id => go(wholePatch(id), 'projects')
  };
  // 図の柱・表の行・分野の色のボタンは、どれもこれで動く（押したときにすることと、読み上げの説明は lib/flowNav.ts の1か所で決める）
  const pick = (nd: FlowNode): void => {
    const act = pickAction(isRoot, nd, node?.id ?? null);
    if (act === 'open') nav.openBreakdown(nd.id);
    else if (act === 'whole') nav.toWhole();
    else nav.select(nd.id);
  };
  const note = (nd: FlowNode): string | null => pickNote(isRoot, nd);

  // アドレスが、図に無い項目を指しているとき：図の上に「この項目は、図にありません」と1行（図は、いつもどおり下に）。
  // そのアドレスは、読む人がえらび直すまで書きかえない（黙って別の項目のアドレスにしない）
  const target = flowTarget(model, st.view === 'flow' ? st.arg : '');
  const unknownArg = target.kind === 'missing';

  // アドレスを、いまえらんでいる項目にそろえる（#flow だけで来たとき）。図に無い項目を指していたときは、そろえない（上の1行）。
  // チャットなどから内訳を開いたとき（store.selectFlow(分野, { drill: true })）も、この画面と同じ決まり（breakdownPatch）で開くので、
  // 内訳の図で分野をえらんだ状態になることはない
  const selId = node?.id ?? null;
  useEffect(() => {
    if (st.view !== 'flow' || !selId || unknownArg) return;
    if (argText(st.arg) === selId) return;
    ownArg.current = selectionArg(selId);
    store.setArg(ownArg.current);
  }, [store, st.view, st.arg, selId, unknownArg]);

  // 項目を指すアドレスで来たとき（直接のアドレス・リンク・チャット）は、えらんだ項目のある図が見えるところまで動かす
  // （スマホでは、図が画面の下にあるため。広い画面でも、下のほうの細い内訳は画面の下に切れることがある）。この画面の中でえらんだときは動かさない。
  // 図に無い項目を指しているときは動かさない（いちばん上の「図にありません」の1行を見せる）。
  // 「戻る」「進む」・読み込み直しで、覚えた位置へ戻したとき（App.tsx）も動かさない（事業の一覧から事業を開いて戻ったときは、一覧の、開いた行の所）。
  // 来たアドレスを覚えるのは、動かすコマで（開発用の StrictMode は effect を2回動かし、あいだで片づけて1回目のコマを止める。
  // 先に覚えると、2回目はもう来たものとして何もしない）
  const arg = st.arg;
  useEffect(() => {
    if (!arg || arg === ownArg.current || unknownArg) return;
    const frame = requestAnimationFrame(() => {
      ownArg.current = arg;
      if (cardRef.current && !placeRestored()) revealFigure(cardRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [arg, unknownArg]);

  // 内訳を開いた・全体に戻ったあと：図の上端（階層と分野の大きさ）とえらんだ項目を見せ、フォーカスを図に移す。
  // 分野の事業を見るときは、説明の欄の事業の一覧を見せ、その見出しにフォーカスを移す
  useEffect(() => {
    if (!after) return;
    const frame = requestAnimationFrame(() => {
      const card = cardRef.current;
      if (!card) return;
      if (after.what === 'projects') {
        const block = document.querySelector<HTMLElement>('#v-flow .detail .fv-pj');
        if (block) {
          scrollPage(revealDelta(bandOf(block), null, visibleBand()));
          block.querySelector<HTMLElement>('.fv-pj-h')?.focus({ preventScroll: true });
          return;
        }
      }
      revealFigure(card);
      card.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [after]);

  // 割合の分母は、一般会計の総額の正確な金額（図の項目の金額も正確な金額。lib/flowModel.ts）
  const total = totalOf(fy);
  const figName = isRoot || !openUse ? `${fy.label}一般会計の財源と使いみち` : `${openUse.name}の内訳`;

  return (
    <section className="view" id="v-flow" data-view="flow">
      <header className="vh">
        <p className="eyebrow">{`${fy.label}（${fy.west}）${fy.kind}`}</p>
        <h1 className="vt">お金の流れ</h1>
        {/* 図より上の文は短く（スマホの最初の画面に図を出すため。390px で2行） */}
        <p className="lead">左がお金の出どころ、右が行き先です。行き先を押すと説明と出典が、もう一度押すと内訳が出ます。</p>
      </header>
      <NotHereLine target={target} />

      <BudgetNow />

      <div className="ctrl">
        <div className="ctrl-g">
          <span className="ctrl-l" id="unitL">
            単位
          </span>
          <Seg value={st.unit} options={UNITS} onChange={store.setUnit} labelledBy="unitL" />
        </div>
      </div>

      <div className="flow-grid">
        {/* 名前は短く（説明の文で名前を付けると、図の名前が出典の文になる）。内訳を開いたあとは、ここにフォーカスを移す */}
        <figure className="panel flow-card" ref={cardRef} tabIndex={-1} aria-label={`${figName}の${isTable ? '表' : '図'}`}>
          {/* 図の見出しの行：階層と、図と表の切りかえ。表は、図と同じ項目を1行ずつ、押しやすい高さで並べる（細い柱の代わりに、ここから1回で） */}
          <div className="fv-cardh">
            <nav className="crumb" aria-label="階層">
              {isRoot || !openUse ? (
                <span className="cur">全体</span>
              ) : (
                <>
                  <button type="button" onClick={nav.toWhole}>
                    全体
                  </button>
                  <Ic name="chev" />
                  <span className="cur">{openUse.name}</span>
                </>
              )}
              {wide && !isTable && <span className="crumb-hint">横にスクロールできます</span>}
            </nav>
            <div className="ctrl-g fv-mode">
              <span className="ctrl-l" id="modeL">
                表示
              </span>
              <Seg value={st.mode} options={MODES} onChange={store.setMode} labelledBy="modeL" />
            </div>
          </div>

          {openUse && (
            // 開いた分野が、全体の中でどれくらいか
            <div className="fv-scale">
              <p>
                <b>{openUse.name}</b>
                <span className="fv-scale-v">{unitFmt(choOf(openUse))}</span>
                <span className="fv-scale-s">{`一般会計 ${unitFmt(total)} の ${pctOf(choOf(openUse), total)}`}</span>
              </p>
              <span className="fv-bar" aria-hidden="true">
                <i style={{ width: `${Math.min(100, (choOf(openUse) / total) * 100).toFixed(2)}%`, background: model.themeVar(openUse.theme) }} />
              </span>
            </div>
          )}

          {isTable ? (
            <FlowTable fm={fm} sel={node?.id ?? null} onPick={pick} note={note} />
          ) : (
            <div className="flow-scroll">
              <FlowDiagram
                model={fm}
                fmt={unitFmt}
                pct={v => pctOf(v, total)}
                themeVar={model.themeVar}
                sel={node?.id ?? null}
                label={figName}
                onSelect={pick}
                onScrolledChange={onScrolled}
                actionNote={note}
              />
            </div>
          )}

          <div className="sel-bar">
            {node && (
              <>
                <Dot color={model.nodeColor(node)} />
                <b>{node.name}</b>
                <span>{unitFmt(node.v)}</span>
                <span className="sel-sub">
                  {`全体の${pctOf(node.v, total)}`}
                  {node.share != null && openUse ? ` ・ ${openUse.name}の${sharePct(node.share)}` : ''}
                </span>
                {isRoot && node.drill && (
                  <button className="btn btn-solid" type="button" onClick={() => nav.openBreakdown(node.id)}>
                    内訳を見る
                    <Ic name="chev" />
                  </button>
                )}
              </>
            )}
          </div>

          <div className="legend" role="group" aria-label="分野の色">
            {isRoot || !openUse ? (
              budget.use.map(u => {
                const nd = findNode(fm, u.id);
                return (
                  <button className="lg" type="button" key={u.id} aria-pressed={node?.id === u.id} onClick={() => nd && pick(nd)}>
                    <i style={{ background: model.themeVar(u.theme) }} />
                    {u.name}
                  </button>
                );
              })
            ) : (
              <span className="lg">
                <i style={{ background: model.themeVar(openUse.theme) }} />
                {`${openUse.name}のお金`}
              </span>
            )}
          </div>
          <FlowCaption isRoot={isRoot || !openUse} unit={st.unit} />
        </figure>

        <aside className="panel detail" aria-live="polite" aria-label="えらんだ項目の説明">
          {/* 項目ごとに作り直す（「続きを読む」などの開いた状態を、次の項目に持ちこさない） */}
          {node ? <Detail key={`${fm.key}/${node.id}`} flow={fm} node={node} nav={nav} /> : <p className="d-empty">項目をえらぶと、説明がここに出ます。</p>}
        </aside>
      </div>
    </section>
  );
}

/**
 * 予算のいま：段階の線（形）を先に、その下に1文だけを出す。のこりの文と出典のリンクは、1つのボタン（続きと出典）でたたむ
 * （図より上を短くして、スマホの最初の画面に図を出すため。開けば、文も出典も1回で届く）
 */
function BudgetNow() {
  const { model } = useApp();
  const { fy, budget } = model;
  const [open, setOpen] = useState(false);
  const id = useId();
  const life = lifeSources(budget);
  const { lead, rest } = lifeLine(fy.lifeNote);
  const head = `${fy.label}予算のいま`;
  return (
    <div className="life-wrap fv-life">
      <div className="fv-life-h">
        <p className="life-t" id={`${id}-h`}>
          <b>{head}</b>
        </p>
        <button className="mini fv-life-more" type="button" aria-expanded={open} aria-controls={`${id}-more`} aria-describedby={`${id}-h`} onClick={() => setOpen(!open)}>
          {rest ? '続きと出典' : '出典'}
          <Ic name="chev" />
        </button>
      </div>
      <ol className="life" aria-label={`${head}の段階`}>
        {budget.life.map(s => (
          <li key={s.k} className={s.s || undefined} aria-current={s.s === 'now' ? 'step' : undefined}>
            {s.k}
            <time>{s.d}</time>
          </li>
        ))}
      </ol>
      {lead && <p className="life-t fv-life-lead">{lead}</p>}
      <div className="fv-life-body" id={`${id}-more`} hidden={!open}>
        {rest && <p className="life-t">{rest}</p>}
        <p className="life-t">
          {life.length ? (
            // 当初予算の成立と補正（財務省）と、第2次補正予算の編成の指示（首相官邸）。どれも1回で開ける
            <span className="fv-chip">
              出典：
              {life.map((x, i) => (
                <Fragment key={x.id}>
                  {i > 0 && '・'}
                  <a className="lnk" href={x.url} target="_blank" rel="noopener">
                    {shortSourceName(x.name)}
                    <span className="sr">（新しいタブで開きます）</span>
                  </a>
                </Fragment>
              ))}
            </span>
          ) : (
            <Cite className="fv-chip" text={`出典：${fy.srcChip}`} sources={budget.sources ?? []} />
          )}
        </p>
      </div>
    </div>
  );
}

/** 文の中の資料の名前（「…」）を、その資料へのリンクにする（新しいタブで開く） */
function Cite({ text, sources, className }: { text: string; sources: readonly BudgetSource[]; className?: string }) {
  return (
    <span className={className}>
      {citeParts(text, sources).map((p, i) =>
        p.source ? (
          <a key={i} className="lnk" href={p.source.url} target="_blank" rel="noopener">
            {p.text}
            <span className="sr">（新しいタブで開きます）</span>
          </a>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        )
      )}
    </span>
  );
}

/** 1人あたりの金額の説明。人口の数字は、統計局の資料へのリンクにする */
function PopNote({ prefix }: { prefix: string }) {
  const { model } = useApp();
  const pop = popSource(model.budget);
  return (
    <>
      {prefix}
      {pop ? (
        <a className="lnk" href={pop.url} target="_blank" rel="noopener">
          {model.fy.popNote}
          <span className="sr">{`（出典：${shortSourceName(pop.name)}。新しいタブで開きます）`}</span>
        </a>
      ) : (
        model.fy.popNote
      )}
      で割った値です。
    </>
  );
}

/** 図の下の説明。出典の1行だけを見せ、数字の扱いの説明はたたむ */
function FlowCaption({ isRoot, unit }: { isRoot: boolean; unit: Unit }) {
  const { model } = useApp();
  const { fy } = model;
  const sources = model.budget.sources ?? [];
  // 全体：capRoot のはじめの文（出典）を見せる。内訳：出典の1行（srcDrill）を見せ、capDrill はたたむ
  const root = sentences(fy.capRoot);
  const lead = isRoot ? (root[0] ?? '') : fy.srcDrill;
  const folded = [...(isRoot ? root.slice(1) : sentences(fy.capDrill)), ...sentences(fy.dataNote)];
  return (
    <figcaption className="cap fv-cap">
      <p>
        <Cite text={lead} sources={sources} />
        {unit === 'pc' && (
          <span className="fv-unit">
            {' '}
            <PopNote prefix="1人あたり＝" />
          </span>
        )}
        {unit === 'man' && <span className="fv-unit"> 1万円のうち＝一般会計の総額を1万円としたときの金額です。</span>}
      </p>
      {folded.length > 0 && (
        <details className="fv-fold">
          <summary>
            数字について
            <Ic name="chev" />
          </summary>
          <p>{folded.join('')}</p>
        </details>
      )}
    </figcaption>
  );
}

/**
 * 図と同じ内容の表（1つの項目に1行）。出典は、項目の名前の横の番号から1回で開ける。狭い枠では、行ごとに2段に組む（flow.css）。
 * 行の名前を押すと、図の柱を押したときと同じことをする（onPick。えらぶ・もう一度で内訳を開く・内訳の表の分野は全体に戻る）
 */
function FlowTable({ fm, sel, onPick, note }: { fm: FlowModel; sel: string | null; onPick: (node: FlowNode) => void; note: (node: FlowNode) => string | null }) {
  const { model } = useApp();
  const { fmt, budget } = model;
  const rows = flowRows(budget, fm);
  const pop = popSource(budget);
  // 行の出典のあとに、1人あたりの金額に使った人口の資料を足す（「1人あたり」の見出しの番号から開ける）
  const { notes, numberOf } = sourceNotes(rows, pop ? [pop] : []);
  const group = fm.key === 'root' ? null : (model.useById.get(fm.key) ?? null);
  const groups = [...new Set(rows.map(r => r.group))];
  // 前年度からの増減の列は、どれかの行に正確な金額があるときだけ
  const hasChange = rows.some(r => r.change);
  const cols = (group ? 5 : 4) + (hasChange ? 1 : 0);
  const inGroupLabel = group ? `${group.name}の中` : '';
  return (
    <div className="fv-tbl-box">
      <div className="tbl-wrap">
        <table className="tbl fv-tbl" role="table">
          <caption className="sr">{group ? `${group.name}の内訳の表` : `${model.fy.label}一般会計の財源と使いみちの表`}</caption>
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                項目<span className="fv-th-s">（番号は出典）</span>
              </th>
              <th scope="col" role="columnheader">
                金額
              </th>
              {hasChange && (
                <th scope="col" role="columnheader">
                  前年度から<span className="fv-th-s">（当初予算どうし）</span>
                </th>
              )}
              <th scope="col" role="columnheader">
                全体の中
              </th>
              {group && (
                <th scope="col" role="columnheader">
                  {inGroupLabel}
                </th>
              )}
              <th scope="col" role="columnheader">
                1人あたり
                {pop && (
                  <span className="fv-fn">
                    <a href={pop.url} target="_blank" rel="noopener" aria-label={`出典${numberOf(pop.id)}：${pop.name}（新しいタブで開きます）`}>
                      {numberOf(pop.id)}
                    </a>
                  </span>
                )}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {groups.map(g => (
              <Fragment key={g}>
                <tr className="grp" role="row">
                  <td colSpan={cols} role="cell">
                    {g}
                  </td>
                </tr>
                {rows
                  .filter(r => r.group === g)
                  .map(r => (
                    <tr key={r.node.id} className={sel === r.node.id ? 'fv-on' : undefined} role="row">
                      <th scope="row" role="rowheader">
                        <span className="fv-name">
                          <button type="button" className="fv-row" aria-pressed={note(r.node) ? undefined : sel === r.node.id} onClick={() => onPick(r.node)}>
                            <Dot color={model.nodeColor(r.node)} />
                            {r.node.name}
                            {note(r.node) && <span className="sr">{`（${note(r.node)}）`}</span>}
                          </button>
                          <span className="fv-fn">
                            {/* 金額と増減が同じ資料なら、番号は1つ */}
                            {groupRefs(r.sources).map(({ source: s }) => (
                              <a key={s.id} href={s.url} target="_blank" rel="noopener" aria-label={`出典${numberOf(s.id)}：${s.name}（新しいタブで開きます）`}>
                                {numberOf(s.id)}
                              </a>
                            ))}
                          </span>
                        </span>
                        {/* 表の中でいちばん大きい項目に対する長さ（0から）。数字の飾りなので読み上げない */}
                        <Bar className="fv-tbar" parts={[{ pct: r.bar * 100, color: model.nodeColor(r.node) }]} />
                      </th>
                      <td role="cell" className="fv-v">
                        {fmtCho(r.node.v)}
                      </td>
                      {/* 狭い枠では見出しを隠すので、行のラベルにも比べる相手（前年度の当初予算）を書く（説明の欄と同じことば） */}
                      {hasChange && (
                        <td role="cell" className="fv-dc" data-l="前年度の当初予算から">
                          {r.change ? <ChangeMark c={r.change} /> : '—'}
                        </td>
                      )}
                      <td role="cell" data-l="全体の中">
                        {pctOf(r.node.v, totalOf(budget.fy))}
                      </td>
                      {group && (
                        <td role="cell" data-l={inGroupLabel}>
                          {r.inGroup != null ? sharePct(r.inGroup) : '—'}
                        </td>
                      )}
                      <td role="cell" data-l="1人あたり">
                        {fmt.pc(r.node.v)}
                      </td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="fv-notes" aria-label="表の出典">
        {notes.map((n, i) => (
          <li key={n.id}>
            <span className="fv-no">{i + 1}</span>
            <a className="lnk" href={n.url} target="_blank" rel="noopener">
              {n.name}
              <span className="sr">（新しいタブで開きます）</span>
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 金額を、数と単位に分けて大きく出す。v は図の項目の金額（正確な金額。億円は公表の金額を億円に四捨五入したもの） */
function BigAmount({ v }: { v: number }) {
  const text = fmtCho(v);
  const m = /^(.*?)(兆円|億円)$/.exec(text);
  return (
    <p className="fv-amt">
      <b>{m ? m[1] : text}</b>
      {m && <small>{m[2]}</small>}
    </p>
  );
}

/** 出典のリスト（資料の名前と、資料の中の場所）。同じ資料は1つにまとめ、場所を並べる */
function SourceList({ refs }: { refs: readonly SourceRef[] }) {
  if (!refs.length) return null;
  return (
    <div className="fv-src">
      <p className="d-sub">出典</p>
      <ul>
        {groupRefs(refs).map(r => (
          <li key={r.source.id}>
            <a className="lnk" href={r.source.url} target="_blank" rel="noopener">
              {r.source.name}
              <Ic name="ext" />
              <span className="sr">（新しいタブで開きます）</span>
            </a>
            {r.wheres.map(w => (
              <span className="fv-where" key={w}>
                {w}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 前年度の当初予算からの増減（金額と率）。増えたか減ったかは、色だけでなく、矢印の向き・符号・読み上げのことばで分かるようにする。
 * 色は付けない（増えるのが良いとも悪いとも言えないため）
 */
function ChangeMark({ c }: { c: Change }) {
  const t = changeText(c);
  return (
    <span className={`fv-chg-v fv-${t.dir}`}>
      {t.dir !== 'flat' && <Ic name="send" />}
      <b>{t.amount}</b>
      {t.rate && <span className="fv-chg-r">{`（${t.rate}）`}</span>}
      {t.dir !== 'flat' && <span className="sr">{t.word}</span>}
    </span>
  );
}

/** 3行をこえる説明は、はじめの部分だけを見せて、のこりをたたむ */
function Lead({ text }: { text: string }) {
  const { lead, rest } = splitLead(text);
  if (!lead) return null;
  return (
    <div className="fv-desc">
      <p className="d-desc">{lead}</p>
      {rest && (
        <details className="fv-fold">
          <summary>
            続きを読む
            <Ic name="chev" />
          </summary>
          <p className="d-desc">{rest}</p>
        </details>
      )}
    </div>
  );
}

/**
 * 関連する動きの行の段階の印。政策の動きの行・ホームの行と同じ印（StageMark）とことば（lib/updates.ts の updateStage。動きが属する案件を渡すので、
 * 進めている段階・審議が止まった案件のことばも同じ）。公募・意見募集は、きょうの状態の札（CallChip）と、締切の日付の1行
 * （同じ公募の制度の、締切より前の手順の期限がまだなら、それも。期限を過ぎたら「依頼済みの人だけ」：lib/callProgram.ts）。
 * 形はホームの行の印と同じ（styles/updates.css の .home-sg）。段階の無い動きには出さない
 */
function RelatedStage({ u, today }: { u: UpdateItem; today: string }) {
  const { model } = useApp();
  // 同じ件の知らせと読み合わせた状態と締切（政策の動きのカード・さがすの行と同じ：lib/updates.ts の twinSeen）
  const seen = twinSeen(u, model.upById).item;
  const st = updateStage(seen, model.matterOf(u.id));
  if (!st) return null;
  const call = callState(seen, today, callProgram(u, model));
  return (
    <span className="home-sg">
      <StageMark st={st} call={call} />
      {call && <KeepDates text={callDetail(call, today)} />}
    </span>
  );
}

/** えらんだ項目の説明。名前 → 金額 → 推移 → 説明 → 出典 → 事業 → 関連する動きと待ち受け の順 */
function Detail({ flow, node: nd, nav }: { flow: FlowModel; node: FlowNode; nav: FlowNav }) {
  const { store, chat, model } = useApp();
  const { fy, fmt, budget } = model;
  const isRoot = flow.key === 'root';
  const parent = isRoot ? null : (model.useById.get(flow.key) ?? null);
  const u = nd.kind === 'use' ? (model.useById.get(nd.id) ?? null) : null;
  const s = nd.kind === 'src' ? (model.srcById.get(nd.id) ?? null) : null;
  const isPool = nd.kind === 'pool';
  const item = nd.kind === 'item' ? (parent?.drill?.items.find(i => i.id === nd.id) ?? null) : null;

  const theme: ThemeId | null = nd.theme ?? (s || isPool ? 'whole' : null);
  const desc = u ? u.desc : s ? s.desc : isPool ? fy.poolDesc : item ? item.desc : '';
  const trend = trendOf(budget, nd);
  const color = model.nodeColor(nd);
  // 「産業・エネルギー（食料・エネルギー・中小企業）」のように、名前に説明を足しただけのときは、それを名前にする
  const title = u && u.long.startsWith(u.name + '（') ? u.long : nd.name;
  const term = officialTerm(budget, nd);
  const { today } = useUi();
  const related = theme ? pickByTheme(model.updates, theme, 2, today) : [];
  const programs = u ? model.programs.filter(p => p.theme === u.theme).slice(0, 2) : [];
  const cats = projectCatsOf(budget, nd);
  const pop = popSource(budget);
  const change = changeOf(budget, nd);
  // 金額の資料、前年度からの増減の資料、1人あたりの金額に使った人口の資料
  const refs: SourceRef[] = [
    ...amountAndChangeSources(budget, nd, change),
    ...(pop ? [{ source: pop, where: `1人あたりの金額に使った人口。${pop.where ?? fy.popNote}` }] : [])
  ];
  // 防衛の内訳（機関ごと）は、どれも同じ主要経費（防衛関係費）なので、事業の一覧は防衛全体に1回だけ出す
  const groupCats = item && parent ? sharedCats(parent) : null;
  const watchTheme: ThemeId | null = (u ?? parent)?.theme ?? null;
  const question = u ? `${u.name}は何に使われているの？` : s ? `${s.name}は全体のどれくらい？` : `${(item ?? nd).name}について教えて`;

  let block: ReactNode = null;
  if (cats)
    block = (
      <div className="fv-pj">
        <p className="d-sub fv-pj-h" tabIndex={-1}>
          この区分の事業
        </p>
        <ProjectsOfCats cats={cats} amount={nd.v} />
      </div>
    );
  else if (groupCats && parent)
    block = (
      <div className="fv-pj">
        <p className="d-sub fv-pj-h" tabIndex={-1}>
          この区分の事業
        </p>
        <p className="d-desc">{`${parent.name}の内訳は、どれも同じ主要経費（${groupCats.join('・')}）に入るので、事業の一覧は${parent.name}全体でまとめて出しています。`}</p>
        {/* 全体の図に戻って分野をえらぶ（アドレスは #flow/分野。「戻る」でこの内訳に戻る） */}
        <button className="btn btn-ghost" type="button" onClick={() => nav.groupProjects(parent.id)}>
          {`全体の図で、${parent.name}の事業を見る`}
          <Ic name="chev" />
        </button>
      </div>
    );

  return (
    <>
      <div className="fv-head">
        {parent && <p className="fv-eyebrow">{`${parent.name}の内訳`}</p>}
        <h2 className="d-h1">
          <Dot color={color} />
          <span>
            {title}
            {term && <small className="fv-term">{`（${term}）`}</small>}
          </span>
        </h2>
      </div>

      <div className="fv-figs">
        <BigAmount v={nd.v} />
        <p className="fv-amt-sub">
          {isPool ? (
            <span>財源と使いみちの合計</span>
          ) : (
            <span>
              全体の<b>{pctOf(nd.v, totalOf(fy))}</b>
            </span>
          )}
          {nd.share != null && parent && (
            <span>
              {`${parent.name}の中の`}
              <b>{sharePct(nd.share)}</b>
            </span>
          )}
          <span>
            1人あたり<b>{fmt.pc(nd.v)}</b>
          </span>
        </p>
        {/* 前年度の当初予算からの増減（資料に前年度の金額がある項目だけ） */}
        {change && (
          <p className="fv-chg">
            <span className="fv-chg-l">前年度の当初予算から</span>
            <ChangeMark c={change} />
          </p>
        )}
      </div>

      {trend && (
        <div>
          <p className="d-sub">
            {`${trend.length}年の推移`}
            <small>当初予算 ・ 縦軸は0から</small>
          </p>
          <TrendChart key={nd.id} values={trend} years={fy.years} color={color} unit="兆円" name={`${title}の${trend.length}年の推移`} />
          <p className="src">
            <Cite text={fy.srcShort} sources={budget.sources ?? []} />
          </p>
        </div>
      )}

      {desc && <Lead text={desc} />}

      <SourceList refs={refs} />

      {block}

      {related.length > 0 && (
        <div>
          <p className="d-sub">関連する動き</p>
          {related.map(x => (
            <button className="d-link" type="button" key={x.id} onClick={() => store.openUpdate(x.id)}>
              <span className="d-link-t">
                {x.title}
                {aiWritten(x) && <AiTag />}
              </span>
              {/* 段階は、政策の動き・ホームの行と同じ印（RelatedStage）。日付は途中で折らない */}
              <span className="d-link-m">
                <RelatedStage u={x} today={today} />
                <KeepDates text={`${dayText(x.date, today)} ・ ${typeInfo(x.type).n}`} />
              </span>
              <Ic name="chev" />
            </button>
          ))}
        </div>
      )}

      {programs.length > 0 && (
        <div>
          <p className="d-sub">関連する制度</p>
          {programs.map(p => (
            <button className="d-link" type="button" key={p.id} onClick={() => store.showProgram(p.id)}>
              <span className="d-link-t">{p.name}</span>
              <span className="d-link-m">{`${p.kind} ・ ${p.amt}`}</span>
              <Ic name="chev" />
            </button>
          ))}
        </div>
      )}

      {/* 国債費には補助金がないので、待ち受けは出さない */}
      {watchTheme && watchTheme !== 'debt' && <StandThemeButton theme={watchTheme} />}

      <div className="d-act">
        {u && isRoot && nd.drill && (
          <button className="btn btn-solid" type="button" onClick={() => nav.openBreakdown(u.id)}>
            内訳を見る
            <Ic name="chev" />
          </button>
        )}
        <button className="btn btn-ghost" type="button" onClick={() => void chat.ask(question)}>
          <Ic name="spark" />
          AIに聞く
        </button>
      </div>
    </>
  );
}
