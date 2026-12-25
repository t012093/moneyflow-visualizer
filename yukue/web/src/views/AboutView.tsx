/**
 * このサイトについて：何のサイトか、数字と情報の出どころ（情報源ごとの記録）、出典と利用の条件、
 * 規則で作るものとAIが作るもの、できないこと、設定とプライバシー、申請を本人が行う理由。
 * 節には決まった id があり、#about/<節の id> で、その節へ移る（lib/about.ts の ABOUT_SECTIONS。移すのは App.tsx）。
 * 長い文は、一行の見出しの下にたたむ（components/Folds.tsx）。節へのリンクで来たときは、その節のたたんだ本文を開く
 * （data-deep。components/aboutSection.ts）。
 */
import type { MouseEvent, ReactNode } from 'react';
import { Credits, FONTS_SERVED } from '../components/about/Credits.tsx';
import { LOG_ID } from '../components/about/SourceLog.tsx';
import { Sources } from '../components/about/Sources.tsx';
import { showAboutSection } from '../components/aboutSection.ts';
import { SrcLinks } from '../components/Bits.tsx';
import { FileNote, fileUnsure } from '../components/FileNote.tsx';
import { FoldRow, Folds } from '../components/Folds.tsx';
import { Band, Ja, jumpTo, Local, Num, P, Section } from '../components/Kit.tsx';
import { AiTag } from '../components/UpdateBits.tsx';
import { focusQuietly } from '../components/viewFocus.ts';
import { AI_PROFILE_LOCAL, AI_PROFILE_NONE, AI_PROFILE_RULE, LAW_LINKS, LAW_NOTE, PRIVACY_LINKS } from '../content.ts';
import { useRunRecords } from '../data/runs.ts';
import { ABOUT_SECTIONS, ASK_CITY, COLLECT_RULE, collectionStatus, type AboutSectionId } from '../lib/about.ts';
import { AI_MARK, AI_MARKS_HEAD } from '../lib/aiMark.ts';
import { APPLY_HELPS } from '../lib/apply.ts';
import { prefersReducedMotion } from '../lib/hooks.ts';
import { useApp, useUi } from '../state/context.ts';
import { routeHref } from '../state/route.ts';
import type { SourceLink } from '../types.ts';
import '../styles/about.css';

const titleOf = (id: AboutSectionId): string => ABOUT_SECTIONS.find(s => s.id === id)?.title ?? '';
/** 電話の幅で、帯のメニューに出す短い名前 */
const SHORT: Record<AboutSectionId, string> = {
  'about-sources': '出どころ',
  'about-credits': '出典',
  'about-rules': '規則とAI',
  'about-limits': 'できないこと',
  'about-privacy': 'プライバシー',
  'about-apply': '申請'
};

/** だれが作るか（規則で作るもの、AIが作るものの、行のはじめのことば） */
type Maker = 'rule' | 'ai' | 'human';
const MAKER_LABEL: Record<Maker, string> = { rule: '規則', ai: 'AI', human: '人' };

interface FoldItem {
  head: string;
  body: ReactNode;
  by?: readonly Maker[] | undefined;
}

function FoldList({ items, marked = false }: { items: readonly FoldItem[]; marked?: boolean }) {
  return (
    <Folds marked={marked}>
      {items.map(it => (
        <FoldRow key={it.head} head={it.head} deep mark={marked ? (it.by ?? []).map(b => MAKER_LABEL[b]).join('と') : undefined}>
          {typeof it.body === 'string' ? <Ja text={it.body} /> : it.body}
        </FoldRow>
      ))}
    </Folds>
  );
}

/** 参照した資料のリンク */
function Refs({ links }: { links: readonly SourceLink[] }) {
  return (
    <span className="srcs ab-refs">
      <span>参照した資料</span>
      <SrcLinks links={links} />
    </span>
  );
}

/** 情報源ごとの記録（たたんだ表）を開いて、そこへ */
function showLog(): void {
  const log = document.getElementById(LOG_ID);
  if (!(log instanceof HTMLDetailsElement)) {
    jumpTo('about-sources');
    return;
  }
  log.open = true;
  const sum = log.querySelector('summary');
  if (sum) focusQuietly(sum);
  log.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

/** ホームの「新しい動き」の、まとめの3件のほかに並べるもの（lib/homeNews.ts の順） */
const NEWS_REST = 'ほかに、人が書いた最近の動きと、要約のある重要度の高い動きを並べます。';

export function AboutView() {
  const { store, model, chat } = useApp();
  const { data } = model;
  const records = useRunRecords(data, () => store.retryFile('run'));
  const status = collectionStatus(records.updates, records.datasets);
  const { today } = useUi();
  const ai = chat.provider.kind === 'ai';
  const method = data.briefing?.method;
  // まとめのファイルが、まだ届いていない・読めなかったあいだは、どう作ったかが分からない（規則で選んだ、とは言わない）
  const briefLate = fileUnsure(data, 'briefing');

  // いまの # と同じ節を、メニューでもう一度押したとき（# が変わらないので、ブラウザーも App.tsx も動かない）
  const onMenu = (e: MouseEvent<HTMLElement>): void => {
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (window.location.hash !== a.getAttribute('href')) return;
    e.preventDefault();
    showAboutSection(a.hash.slice('#about/'.length), !prefersReducedMotion());
  };

  // 数は、2つの収集の記録がどちらも読めてから（読めなかった記録があるときに、読めた分だけの数を全体の数のように言わない。その数は、節の中で断って言う）
  const known = !status.loading && !status.unread.length && status.sources > 0;
  return (
    <section className="view" id="v-about" data-view="about">
      <Band
        title="このサイトについて"
        local={
          <div onClick={onMenu}>
            <Local label="このページの中" items={ABOUT_SECTIONS.map(s => ({ label: s.title, short: SHORT[s.id], href: routeHref('about', s.id) }))} />
          </div>
        }
        answer={
          known ? (
            <>
              <Num n={status.sources} />
              の情報源から、国のお金と政策の動きを集めています。
            </>
          ) : (
            '国のお金と政策の動きを、府省などの資料から集めています。'
          )
        }
        support={
          <>
            <P className="k-sup">予算や政策の動きを知りたい人と、使える制度や補助金をさがす人のためのサイトです。</P>
            <P className="k-sup">国や府省の公式サイトではありません。公表された資料を集めて、整理しています。</P>
            <P className="k-sup">登録もログインもいりません。「ゆくえ」は仮の名前です。</P>
          </>
        }
        action={
          <>
            <button className="btn" type="button" onClick={showLog}>
              情報源の記録を見る
            </button>
            <a className="lnk" href={routeHref('home')}>
              ホームへ
            </a>
          </>
        }
      />
      <Sources records={records} status={status} today={today} />
      <Credits />
      <Section id="about-rules" title={titleOf('about-rules')} note="行のはじめに、だれが作っているか（規則・AI・人）を書いています。">
        <FoldList
          marked
          items={[
            { head: '種類・分野・段階・重要度', by: ['rule'], body: '発表の題と発表元から、決まった規則で付けています。段階・金額・重要度は、集めたときの説明の文も読んで付けます。段階は、題か説明に段階を表すことばがあるときと、閣議の案件・国会の議案・意見募集・補助金のように、元のページから段階が分かるときに付けます。分からないときは付けません。規則で付けるので、もれや誤りがあります。' },
            {
              head: '新しい動き',
              // 待っている・読めなかったあいだは、印を付けず、本文は「読み込んでいます…」か「読み込めませんでした」と読み直し
              by: briefLate ? undefined : method === 'ai' ? ['rule', 'ai'] : method === 'curated' ? ['human'] : ['rule'],
              body: briefLate ? (
                <FileNote keys={['briefing']} />
              ) : method === 'ai' ? (
                `ホームに並べる動きです。直近の動きから規則で3件まで選び、AIが短い文にまとめています（「${AI_MARK}」の札）。${NEWS_REST}`
              ) : method === 'curated' ? (
                `ホームに並べる動きです。3件までは、人が選んで、短い文にしています。${NEWS_REST}`
              ) : (
                `ホームに並べる動きです。直近3日の動きから、重要度の高いものを3件まで、規則で選んでいます。${NEWS_REST}`
              )
            },
            {
              head: AI_MARKS_HEAD,
              by: ['ai'],
              // 札そのものを見せる（画面の札と同じ形。ここでは説明の中なのでリンクにしない）。札のリンクは、どの画面からもこの節へ来る
              body: (
                <>
                  <span className="ab-ai">
                    <AiTag />
                    <AiTag kind="arranged" />
                    <AiTag kind="made" />
                  </span>
                  札の付いた題・要約と、資料のポイントは、AIが発表のページと資料から作りました。札は、AIが書いた題や文と、AIがまとめた「まだ決まっていないこと」の点の、すぐあとに付けています。札のないものは、発表元の文か、人が書いた文か、決まった規則で作った文です。
                </>
              )
            },
            {
              head: '「AIに聞く」の答え',
              by: ai ? ['ai'] : ['rule'],
              body: ai
                ? 'AIが、このサイトのデータを調べて、出典を付けて答えます。'
                : 'いまは、AIではなく、決まった規則で答える「かんたん応答」です。AIのサーバーにつないだときは、AIが出典を付けて答えます。'
            },
            { head: '制度の条件', by: ['human'], body: '条件は、人が公式ページで確かめて書き、確かめた日を制度ごとに出しています。' },
            { head: '設定に合うかどうか', by: ['rule'], body: 'マイページの設定と制度の条件を、規則で見くらべています。結果は目安です。' },
            { head: 'お金の流れの数字', by: ['human'], body: '人が財務省などの資料から写し、資料の表と照らし合わせています。' }
          ]}
        />
      </Section>
      <Section id="about-limits" title={titleOf('about-limits')}>
        <FoldList
          items={[
            { head: '集めていない府省があります', body: '経済産業省・外務省・公正取引委員会のサイトは、自動での取得を断っているため、集めていません。閣議の案件や意見募集、補助金など、ほかの公式サイトに出たものは、一部が入ります。' },
            { head: '動きが載るまで、半日ほどかかることがあります', body: `${COLLECT_RULE}発表から載るまで、半日ほどかかることもあります。` },
            { head: '事業と支出先は、国の予算の一部です', body: '事業と支出先は、行政事業レビューの対象の事業だけで、国の予算全体ではありません。使ったお金（執行額）は、前の年度の分です。年に数回、手で取り込みます。' },
            { head: '予算の資料と事業のシートは、足しても合いません', body: '予算の資料（財務省）と事業のシート（行政事業レビュー）は、数え方がちがうため、足しても合いません。支出先の金額は、段階が重なると二重に数えることがあります。' },
            { head: '市区町村の制度は、ほとんど載せていません', body: `入っているのは、市区町村が補助金の電子申請のサイト（Jグランツ）に出している補助金だけです。子どもの医療費の助成や独自の手当などは、入っていません。${ASK_CITY}` },
            { head: '設定に合うかどうかは、目安です', body: '公式の条件のうち、設定で分かることだけをくらべています。申請の前に、公式ページで確かめてください。' }
          ]}
        />
      </Section>
      <Section id="about-privacy" title={titleOf('about-privacy')}>
        <FoldList
          items={[
            {
              head: 'アカウントはありません',
              body: 'マイページの設定、ウォッチ、追っている分野、申請の準備の記録は、このブラウザーの中にだけ保存します。ほかの端末へは、マイページの「ファイルに保存」で作ったファイルを、移した先の「ファイルから読み込む」で読み込んで移します。'
            },
            // AIの会社に送ることについて参照した資料（個人情報保護委員会）は、この項目の下に
            ai
              ? {
                  head: '「AIに聞く」の質問は、このサイトのサーバーに送ります',
                  body: (
                    <>
                      質問すると、それまでの会話と、いま見ている画面の情報を、このサイトのサーバーに送ります。サーバーは、それをAIの会社（Anthropic）に送って、答えを作ります。
                      <Refs links={PRIVACY_LINKS} />
                    </>
                  )
                }
              : {
                  head: '「AIに聞く」は、いまはどこにも送りません',
                  body: (
                    <>
                      いまは「かんたん応答」で、このブラウザーの中で答えます。AIのサーバーにつないだときは、それまでの会話と、いま見ている画面の情報をサーバーに送り、サーバーがAIの会社（Anthropic）に送って、答えを作ります。
                      <Refs links={PRIVACY_LINKS} />
                    </>
                  )
                },
            // AIのサーバーにつないでいない作りでは、出していない切りかえの名前を言わない
            ai
              ? { head: '設定の要約は、オンにしたときだけ送ります', body: `${AI_PROFILE_RULE}${AI_PROFILE_LOCAL}AIに下書きを頼むときは、下書きの問いへの答えも送ります。` }
              : { head: '設定は、このブラウザーの外に出ません', body: `${AI_PROFILE_NONE}合う制度の判定と、かんたん応答は、このブラウザーの中で設定を使います。` },
            { head: 'サーバーは、会話も設定も保存しません', body: 'サーバーは、会話・設定の要約・下書きの答えを保存しません。記録（ログ）にも、その中身と、接続元のアドレスは書きません。' },
            FONTS_SERVED
              ? { head: '書体も、このサイトから配っています', body: '見に来た人のアドレスを、書体のためにほかの会社へ送ることはありません。' }
              : { head: '書体のファイルは配っていません', body: 'お使いの端末にある書体で表示します。書体のために、ほかの会社へつなぐことはありません。' }
          ]}
        />
      </Section>
      <Section id="about-apply" title={titleOf('about-apply')}>
        {/* どの制度にも言えることだけ（申請の準備の画面と同じことば：lib/apply.ts の APPLY_HELPS） */}
        <P className="k-text ja">{`「申請の準備」は、${APPLY_HELPS}マイページの設定と、準備で入れた答えは、このブラウザーの中にだけ保存します。`}</P>
        <P className="k-text ja">このサイトから申請を送ることはしません。提出は、本人が公式の窓口で行います。</P>
        <div className="ab-law">
          <FoldList items={[{ head: '提出は本人が行う：そのわけ', body: LAW_NOTE }]} />
          <Refs links={LAW_LINKS} />
        </div>
      </Section>
    </section>
  );
}
