/**
 * AIとつなぐ：Claude などのAIのアプリに、ゆくえを「コネクター」（MCP サーバー）としてつなぐ手順。
 * 帯で、何ができるかと、いまの状態（公開の場所があるか・道具の数・つなぎ方の数）を言う。
 * アプリごとの手順は、アプリの名前の行を押すと開く（開くと、コピーできるコマンドや設定が出る）。
 * 道具の一覧は、サーバーの道具の定義から書き出したもの（lib/connector.ts）をそのまま出す（説明は、道具ごとにたたむ）。
 * 公開しているコネクターの手順は、その場所（VITE_YUKUE_MCP_URL）を入れてビルドしたときだけ出す。
 * 使える方法を先に置く：公開の場所があれば、公開の場所 → 手元。無ければ、手元 → 公開の場所。
 * ほかの製品のメニューやコマンドの名前は、CONNECT_DOCS の公式の説明で確かめたものだけを書く。
 */
import { useEffect, useId, useRef, useState } from 'react';
import { SrcLink } from '../components/Bits.tsx';
import { FoldRow, Folds } from '../components/Folds.tsx';
import { Band, Fold, jumpTo, Local, Num, P, Section } from '../components/Kit.tsx';
import { SITE_NAME } from '../content.ts';
import {
  CONNECT_DOCS,
  CONNECTOR_NAME,
  CONNECTOR_TOOLS,
  codeHttpCommand,
  codeStdioCommand,
  desktopConfig,
  installCommand,
  mcpUrl,
  stdioScript
} from '../lib/connector.ts';
import { dayText, todayJst } from '../lib/dates.ts';
import '../styles/connect.css';

/** コピーできる文字（コマンドや設定）。コピーできないときは、選んだ状態にして手でコピーできるようにし、そう書く（「コピー済み」とは言わない） */
function Snippet({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const [done, setDone] = useState<'' | 'copied' | 'selected'>('');
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setDone('copied');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(''), 2400);
    } catch {
      window.clearTimeout(timer.current);
      const code = ref.current;
      const sel = window.getSelection();
      if (code && sel) {
        const range = document.createRange();
        range.selectNodeContents(code);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      setDone('selected');
    }
  };
  return (
    <div className="cn-snip">
      <pre tabIndex={0} aria-label={label}>
        <code ref={ref}>{text}</code>
      </pre>
      <button className="btn btn-ghost" type="button" onClick={() => void copy()} aria-label={`${label}をコピー`}>
        {done === 'copied' ? 'コピー済み' : 'コピー'}
      </button>
      <p className={done === 'selected' ? 'k-hint cn-by-hand' : 'sr'} role="status">
        {done === 'copied' ? 'コピーしました' : done === 'selected' ? 'コピーできませんでした。文字を選んであるので、手でコピーしてください。' : ''}
      </p>
    </div>
  );
}

/** いまの状態：公開の場所があるか、道具の数、つなぎ方の数 */
function Now({ hosted }: { hosted: boolean }) {
  const items: [string, string, string][] = [
    ['公開の場所', hosted ? 'あり' : 'なし', hosted ? 'URLで足す' : '手元でだけ'],
    ['道具', `${CONNECTOR_TOOLS.length}種類`, '読むだけ'],
    ['つなぎ方', `${hosted ? 2 : 1}通り`, hosted ? 'URL・手元' : '手元']
  ];
  return (
    <ul className="k-sup is-s cn-now" aria-label="コネクターのいま">
      {items.map(([l, v, d]) => (
        <li key={l}>
          {l}
          <b>{v}</b>
          <span>{d}</span>
        </li>
      ))}
    </ul>
  );
}

function Hosted({ url }: { url: string | null }) {
  return (
    <Section id="cn-hosted" title="公開の場所でつなぐ">
      {url ? (
        <>
          <P className="k-text ja">この場所を、AIのアプリに「カスタムコネクター」として足します。</P>
          <Snippet text={url} label="コネクターの場所" />
          <Folds>
            <FoldRow head="Claude（ウェブ・デスクトップ）の Pro・Max">
              <P>
                「Customize」→「Connectors」を開き、「+ Add」→「Add custom connector」を選びます。名前（例：{CONNECTOR_NAME}）と上の場所を入れて「Continue」を押し、次の画面も「Continue」で進みます。「Authentication」では「No sign in」を選び、「Add」を押します。
              </P>
            </FoldRow>
            <FoldRow head="Claude の Team・Enterprise">
              <P>
                組織の管理者が「Organization settings」→「Connectors」で「Add」を押し、「Custom」→「Web」を選んで同じように足します。メンバーは「Customize」→「Connectors」で、そのコネクターの「Connect」を押します。
              </P>
            </FoldRow>
            <FoldRow head="Claude Code">
              <Snippet text={codeHttpCommand(url)} label="Claude Code に足すコマンド" />
            </FoldRow>
            <FoldRow head="そのほかのアプリ">
              <P>MCP のサーバーを URL で足せるアプリなら、同じ場所でつなげます。手順は、それぞれのアプリの説明を見てください。</P>
            </FoldRow>
          </Folds>
        </>
      ) : (
        <P className="k-text ja">{`いまは公開していません。「手元のパソコンで動かす」方法なら、${SITE_NAME}のソースコードがあれば使えます。`}</P>
      )}
    </Section>
  );
}

function Home() {
  // きょうは、確かめた日に年を書くか（lib/dates.ts の dayText）を決めるのにだけ使う
  const today = todayJst();
  const [repo, setRepo] = useState('');
  const repoId = useId();
  return (
    <Section id="cn-local" title="手元のパソコンで動かす">
      <P className="k-text ja">{`${SITE_NAME}のソースコード（リポジトリ）を手元に置き、AIのアプリから起動します。Node.js 22.18 以上が要ります。AIの鍵は要りません。`}</P>
      <div className="cn-repo">
        <label htmlFor={repoId}>リポジトリを置いた場所（省略しない形のパス）</label>
        <input
          id={repoId}
          className="inp"
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="例：/Users/あなたの名前/moneyflow-visualizer"
          aria-describedby={`${repoId}-h`}
          value={repo}
          onChange={e => setRepo(e.target.value)}
        />
        <P className="k-hint" id={`${repoId}-h`}>
          入れると、コマンドと設定に反映されます。どこにも送りません。
        </P>
      </div>
      <Folds>
        <FoldRow head="はじめに：要るものを入れる">
          <P>リポジトリのフォルダーで、コネクターに要るものを入れます。</P>
          <Snippet text={installCommand(repo)} label="要るものを入れるコマンド" />
        </FoldRow>
        <FoldRow head="Claude Desktop">
          <P>
            メニューバーの Claude のメニューから「Settings…」を開き、「Developer」の「Edit Config」を押します。開いた設定のファイル（claude_desktop_config.json）に、次のように書きます（ほかのサーバーがあるときは、mcpServers の中に足します）。
          </P>
          <Snippet text={desktopConfig(repo)} label="Claude Desktop の設定" />
          <P>
            保存したら、Claude Desktop をいったん完全に終了して、立ち上げ直します。入力欄の左下の「Add files, connectors, and more」から「Connectors」→「Manage connectors」を開くと、
            {CONNECTOR_NAME} と道具の一覧が見えます。
          </P>
        </FoldRow>
        <FoldRow head="Claude Code">
          <P>次のコマンドで足します。どのプロジェクトでも使うときは --scope user を付けます。つながったかは claude mcp list で確かめられます。</P>
          <Snippet text={codeStdioCommand(repo)} label="Claude Code に足すコマンド" />
        </FoldRow>
        <FoldRow head="そのほかのアプリ">
          <P>標準入出力（stdio）の MCP サーバーとして、コマンドに node、引数に次のパスを指定します。</P>
          <Snippet text={stdioScript(repo)} label="コネクターの入口のパス" />
        </FoldRow>
      </Folds>
      <P className="k-hint cn-docs">手順は{dayText(CONNECT_DOCS.checked, today)}に、次の公式の説明で確かめました（画面の言い方や場所は変わることがあります）。</P>
      <p className="srcs">
        <SrcLink link={CONNECT_DOCS.desktopLocal} />
        <SrcLink link={CONNECT_DOCS.customConnector} />
        <SrcLink link={CONNECT_DOCS.claudeCode} />
      </p>
    </Section>
  );
}

/** この画面はデータも画面の状態も使わない（そのまま描ける） */
export function ConnectView() {
  const hosted = mcpUrl();
  const tools = CONNECTOR_TOOLS.length;
  const ways = [
    { label: '公開の場所でつなぐ', short: '公開', to: 'cn-hosted' },
    { label: '手元のパソコンで動かす', short: '手元', to: 'cn-local' }
  ];
  if (!hosted) ways.reverse();
  const parts = [<Hosted key="hosted" url={hosted} />, <Home key="local" />];
  if (!hosted) parts.reverse();
  return (
    <section className="view" id="v-connect" data-view="connect">
      <Band
        title="AIとつなぐ"
        local={<Local label="このページの中" items={[{ label: 'できること', to: 'cn-can' }, ...ways, { label: 'コネクターの道具', short: '道具', n: tools, unit: '種類', to: 'cn-tools' }]} />}
        answer={
          <>
            <Num n={tools} />
            {`の道具で、ほかのAIから${SITE_NAME}のデータを調べられます。`}
          </>
        }
        support={
          <>
            <P className="k-sup">AIのアプリにつなぐと、会話の中でこのサイトのデータを調べてもらえます。</P>
            <Now hosted={!!hosted} />
          </>
        }
        action={
          <button className="btn" type="button" onClick={() => jumpTo(ways[0]!.to)}>
            つなぎ方を見る
          </button>
        }
      />
      <Section id="cn-can" title="できること・できないこと">
        <dl className="k-dl cn-can">
          <div>
            <dt>できること</dt>
            <dd>公開データを読む</dd>
          </div>
          <div>
            <dt>渡らないもの</dt>
            <dd>あなたのこと・設定</dd>
          </div>
          <div>
            <dt>できないこと</dt>
            <dd>申請・送信など</dd>
          </div>
        </dl>
        <Fold label="くわしく">
          <P>
            読めるのは、このサイトが公開しているデータ（予算の流れ、政策の動き、制度、案件、事業と支出先、国のデータの目録、予定）だけです。このサイトを見ている人のことや、マイページの設定は、コネクターには渡りません。申請の提出や書類の送信など、どこかへ何かを送ることはできません。つなぐ決まりごとは MCP（Model Context Protocol）です。
          </P>
        </Fold>
      </Section>
      {parts}
      <Section id="cn-tools" title="コネクターの道具" n={tools} unit="種類" note="どれも読むだけです。">
        <Folds>
          {CONNECTOR_TOOLS.map(t => (
            <FoldRow key={t.name} head={t.title} end={<code className="cn-code">{t.name}</code>}>
              <P>{t.summary}</P>
            </FoldRow>
          ))}
        </Folds>
      </Section>
    </section>
  );
}
