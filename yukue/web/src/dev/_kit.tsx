/** 共通の部品を、実データで1枚に並べて見るための、一時のページ（コミットしない） */
import '../styles.css';
import '../styles/kit.css';
import '../styles/updates.css';
import '../styles/keep.css';
import '../fonts.ts';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Band, dueRow, Fold, Go, Ja, Local, MoreArea, MoreButton, Num, Prog, Row, Rows, Section, When } from '../components/Kit.tsx';
import { IconSprite } from '../components/Icons.tsx';
import { ProfileForm, ProfileList } from '../components/ProfileForm.tsx';
import { ProgramAct } from '../components/ProgramAct.tsx';
import { UndoLine, useUndo } from '../components/Undo.tsx';
import { DeadlineButton } from '../components/WatchBits.tsx';
import { StageLine } from '../components/UpdateBits.tsx';
import { GROUPS } from '../content.ts';
import { loadData } from '../data/load.ts';
import { buildModel, type Model } from '../data/model.ts';
import { programDue, rowAmt, rowWho, shortName } from '../lib/due.ts';
import { groupPrograms, statusWord } from '../lib/find.ts';
import { matchPrograms } from '../lib/match.ts';
import { prepOf, prepProgress } from '../lib/prep.ts';
import { programKey } from '../lib/watch.ts';
import { applyPreset, cleanProfile } from '../lib/profile.ts';
import { AppContext, useApp, useUi } from '../state/context.ts';
import { AppStore, browserEnv } from '../state/store.ts';
import type { Program } from '../types.ts';

function PRow({ p, lv }: { p: Program; lv?: never }) {
  const st = useUi();
  const [open, setOpen] = useState(false);
  const prog = prepProgress(prepOf(p, st.pf, st.apps[p.id], st.today));
  return (
    <Row
      {...dueRow(programDue(p, st.today))}
      id={`r-${p.id}`}
      nameId={`n-${p.id}`}
      name={<Ja text={shortName(p)} title />}
      sub={<Ja text={rowWho(p)} />}
      amount={<Ja text={rowAmt(p)} title />}
      mid={<><MoreButton open={open} controls={`m-${p.id}`} of={shortName(p)} onClick={() => setOpen(!open)} />{prog && st.apps[p.id] ? <Prog done={prog.done} all={prog.all}>{prog.text}</Prog> : null}</>}
      act={<><ProgramAct p={p} lv={lv ?? null} />{p.deadline ? <DeadlineButton dkey={programKey(p.id)} name={`n-${p.id}`} word="ウォッチする" /> : null}</>}
      more={<MoreArea id={`m-${p.id}`} open={open} label={`${shortName(p)}のくわしい中身`}><dl className="k-dl"><div><dt>対象</dt><dd>{p.who}</dd></div><div><dt>金額</dt><dd>{p.amt}。{p.amtNote}</dd></div><div><dt>受付</dt><dd>{p.statusText}</dd></div></dl></MoreArea>}
    />
  );
}
function Sheet({ model }: { model: Model }) {
  const st = useUi();
  const { store } = useApp();
  const undo = useUndo();
  const g = groupPrograms(matchPrograms(model.programs, st.pf), st.today);
  const rs = [
    ['一般会計', 5826, '厚生労働省', '高額療養費等負担金のうち、とても長い名前をもつ事業の例（その一）', '3兆1,234億円'],
    ['特別会計', 12, '国土交通省', '道路の更新', '1億円']
  ] as const;
  return (
    <main className="main" id="main">
      <Band
        title="制度をさがす"
        local={<Local label="表示する制度" items={[{ label: 'あなたに合う制度', short: '合う制度', on: true, go: () => undefined }, { label: 'すべての制度', on: false, n: 27, go: () => undefined }, { label: '受付中の補助金', on: false, n: 231, go: () => undefined }]} />}
        answer={<>いま申請できそうな制度は、<Num n={3} after="件。" /></>}
        support={<p className="k-sup"><b>大阪府　個人事業主　小売・飲食　創業2年　従業員3人</b></p>}
        action={<button className="btn" type="button">設定を変える</button>}
      />
      <Section id="now" title={GROUPS.now.n} n={g.now.length} note={GROUPS.now.d}>
        <Rows ordered>{g.now.map(x => <PRow key={x.p.id} p={x.p} />)}</Rows>
      </Section>
      <Section id="over" title={GROUPS.over.n} n={5826} note="数の大きさ（is-l）">
        <Rows>{g.over.map(x => <PRow key={x.p.id} p={x.p} />)}</Rows>
      </Section>
      <Section id="undo" title="外す・もどす" n={19632} unit="法人" note="数の大きさ（is-xl）">
        <Rows>
          {['it-dx', 'shinmono'].map(id => {
            const p = model.programs.find(q => q.id === id)!;
            const gone = undo.gone.find(r => r.kind === 'deadline' && r.item.key === programKey(id));
            if (gone) return <li className="k-row" key={id}><UndoLine name={shortName(p)} onBack={() => undo.back(gone)} /></li>;
            return st.watch.deadlines.some(d => d.key === programKey(id)) ? <Row key={id} {...dueRow(programDue(p, st.today))} name={shortName(p)} sub={rowWho(p)} amount={rowAmt(p)} act={<><ProgramAct p={p} chosen /><button className="lnk" type="button" data-drop={`deadline:${programKey(id)}`} onClick={() => undo.take('deadline', programKey(id))}>外す</button></>} /> : <li key={id}><button type="button" onClick={() => store.toggleDeadline(programKey(id))}>足す {id}</button></li>;
          })}
        </Rows>
      </Section>
      <Section id="go" title="行を押す形" n={1234} className="is-stick" note="ボタンの列が無い行。見出しは、読んでいるあいだ左に残る。">
        <Rows>
          {rs.map(r => <Row key={r[3]} go when={<When word={r[0]} rest={r[2]} />} name={<Go href="#x"><Ja text={r[3]} title /></Go>} sub="主管：健康局" amount={r[4]} line={0.4} />)}
          {rs.map(r => <Row key={r[3]} go name={<Go href="#x"><Ja text={r[3]} title /></Go>} sub="主管：健康局" amount={r[4]} />)}
          <Row when={<When word="意見募集中" n={undefined} date="2027年1月12日（火）" rest="まで" />} name="行がひらく形" go sub="総務省" wide />
        </Rows>
      </Section>
      <Section id="stage" title="段階の線">
        <StageLine steps={['検討', '閣議決定', '国会審議', '成立', '公布', '施行']} st={{ n: 6, reached: 3, at: 3, word: '成立', recorded: [false, true, true, true, false, false] }} />
        <div style={{ height: 40 }} />
        <StageLine steps={['提出', '衆議院', '参議院', '成立']} st={{ n: 4, reached: 1, at: 1, word: '衆議院で審議中', recorded: [true, true, false, false] }} />
      </Section>
      <Section id="set" title="あなたの設定" note="制度をさがすときに使います。">
        <ProfileList pf={st.pf} />
        <Fold label="設定を変える"><ProfileForm onChange={() => undefined} /></Fold>
        <ProfileForm onChange={() => undefined} />
      </Section>
      <Section id="nums" title="この設定でくらべた、27の制度">
        <ul className="k-nums">{Object.entries(GROUPS).map(([k, x]) => <li key={k}>{x.n}<Num n={g[k as keyof typeof g].length} after="件" /></li>)}</ul>
        <p>{statusWord(model.programs[0]!, st.today)}</p>
      </Section>
    </main>
  );
}
function Root() {
  const [x, setX] = useState<{ model: Model; store: AppStore } | null>(null);
  useEffect(() => { void loadData().then(d => { const model = buildModel(d); const store = new AppStore(model, browserEnv); store.restore({ pf: applyPreset('biz', cleanProfile(null)), apps: {}, watch: store.getState().watch }); for (const k of ['prog:it-dx','prog:shinmono']) if (!store.isDeadlineWatched(k)) store.toggleDeadline(k); setX({ model, store }); }); }, []);
  if (!x) return <p>読み込み中</p>;
  return <AppContext.Provider value={{ store: x.store, model: x.model, chat: null as never }}><IconSprite /><div className="shell"><div className="col"><Sheet model={x.model} /></div></div></AppContext.Provider>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
