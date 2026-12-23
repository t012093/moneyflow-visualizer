/**
 * AIとつなぐ：Claude などのAIのアプリに、ゆくえを「コネクター」（MCP サーバー）としてつなぐ手順。
 * はじめに、公開の場所があるか・道具の数・つなぎ方の数を、数と短い言葉で見せる。説明の文は「くわしく」の中にたたむ。
 * アプリごとの手順も、アプリの名前のついた開閉の中にたたむ（開くと、コピーできるコマンドや設定が出る）。
 * 道具の一覧は、サーバーの道具の定義から書き出したもの（lib/connector.ts）をそのまま出す（説明は、道具ごとにたたむ）。
 * 公開しているコネクターの手順は、その場所（VITE_YUKUE_MCP_URL）を入れてビルドしたときだけ出す。
 * ほかの製品のメニューやコマンドの名前は、CONNECT_DOCS の公式の説明で確かめたものだけを書く。
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Ic } from '../components/Icons.tsx';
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

/** コピーできる文字（コマンドや設定）。コピーできないときは、選んだ状態にして手でコピーできるようにする */
function Snippet({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const [done, setDone] = useState('');
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setDone('コピーしました');
    } catch {
      const code = ref.current;
      const sel = window.getSelection();
      if (code && sel) {
        const range = document.createRange();
        range.selectNodeContents(code);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      setDone('選択しました。手でコピーしてください');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(''), 2400);
  };
  return (
    <div className="cn-snip">
      <pre tabIndex={0} aria-label={label}>
        <code ref={ref}>{text}</code>
      </pre>
      <button className="btn btn-ghost cn-copy" type="button" onClick={() => void copy()} aria-label={`${label}をコピー`}>
        <Ic name={done ? 'check' : 'copy'} />
        <span>{done ? 'コピー済み' : 'コピー'}</span>
      </button>
      <span className="sr" role="status">
        {done}
      </span>
    </div>
  );
}

/** 公式の説明へのリンク（新しいタブで開く） */
function DocLink({ doc }: { doc: { name: string; url: string } }) {
  return (
    <a className="srcl" href={doc.url} target="_blank" rel="noopener">
      {doc.name}
      <Ic name="ext" />
      <span className="sr">（新しいタブで開きます）</span>
    </a>
  );
}

/** アプリの名前のついた開閉。開くと、そのアプリでの手順が出る */
function AppSteps({ name, children }: { name: ReactNode; children: ReactNode }) {
  return (
    <details className="cn-app">
      <summary>
        <Ic name="chev" />
        <span>{name}</span>
      </summary>
      <div className="cn-step">{children}</div>
    </details>
  );
}

export function ConnectView() {
  // この画面はデータも画面の状態も使わない（そのまま描ける）。きょうは、確かめた日に年を書くか（lib/dates.ts の dayText）を決めるのにだけ使う
  const today = todayJst();
  const hosted = mcpUrl();
  const [repo, setRepo] = useState('');
  const repoId = useId();
  const script = stdioScript(repo);

  return (
    <section className="view" id="v-connect" data-view="connect">
      <header className="vh">
        <p className="eyebrow">コネクター（MCP）</p>
        <h1 className="vt cn-h1">
          ほかのAIから、
          <wbr />
          {`${SITE_NAME}のデータを調べる`}
        </h1>
        <p className="lead">AIのアプリにつなぐと、会話の中でこのサイトのデータを調べてもらえます。</p>
      </header>

      {/* はじめに見せること：公開の場所があるか、道具の数、つなぎ方の数 */}
      <div className="cn-tiles" role="list" aria-label="コネクターのいま">
        <div className="tile" role="listitem" data-on={hosted ? 'true' : 'false'}>
          <span className="tile-l">公開の場所</span>
          <span className="tile-v">{hosted ? 'あり' : 'なし'}</span>
          <span className="tile-d">{hosted ? 'URLで足す' : '手元でだけ'}</span>
        </div>
        <div className="tile" role="listitem">
          <span className="tile-l">道具</span>
          <span className="tile-v">
            {CONNECTOR_TOOLS.length}
            <small>種類</small>
          </span>
          <span className="tile-d">読むだけ</span>
        </div>
        <div className="tile" role="listitem">
          <span className="tile-l">つなぎ方</span>
          <span className="tile-v">
            {hosted ? 2 : 1}
            <small>通り</small>
          </span>
          <span className="tile-d">{hosted ? 'URL・手元' : '手元'}</span>
        </div>
      </div>

      <div className="cn-can panel">
        <ul>
          <li>
            <Ic name="check" />
            <span>
              <b>できること</b>：公開データを読む
            </span>
          </li>
          <li>
            <Ic name="eye" />
            <span>
              <b>渡らないもの</b>：あなたのこと・設定
            </span>
          </li>
          <li>
            <Ic name="x" />
            <span>
              <b>できないこと</b>：申請・送信など
            </span>
          </li>
        </ul>
        <details className="cn-more">
          <summary>
            <Ic name="chev" />
            くわしく
          </summary>
          <p>
            読めるのは、このサイトが公開しているデータ（予算の流れ、政策の動き、制度、案件、事業と支出先、国のデータの目録、予定）だけです。このサイトを見ている人のことや、マイページの設定は、コネクターには渡りません。申請の提出や書類の送信など、どこかへ何かを送ることはできません。つなぐ決まりごとは MCP（Model Context Protocol）です。
          </p>
        </details>
      </div>

      <div className="cn-grid">
        <div className="cn-main">
          <section className="panel con-card" aria-labelledby="cn-hosted-h">
            <h2 id="cn-hosted-h">公開の場所でつなぐ</h2>
            {hosted ? (
              <>
                <p className="cn-one">この場所を、AIのアプリに「カスタムコネクター」として足します。</p>
                <Snippet text={hosted} label="コネクターの場所" />
                <div className="cn-apps">
                  <AppSteps name="Claude（ウェブ・デスクトップ）の Pro・Max">
                    <p>
                      「Customize」→「Connectors」を開き、「+ Add」→「Add custom connector」を選びます。名前（例：{CONNECTOR_NAME}）と上の場所を入れて「Continue」を押し、次の画面も「Continue」で進みます。「Authentication」では「No sign in」を選び、「Add」を押します。
                    </p>
                  </AppSteps>
                  <AppSteps name="Claude の Team・Enterprise">
                    <p>
                      組織の管理者が「Organization settings」→「Connectors」で「Add」を押し、「Custom」→「Web」を選んで同じように足します。メンバーは「Customize」→「Connectors」で、そのコネクターの「Connect」を押します。
                    </p>
                  </AppSteps>
                  <AppSteps name="Claude Code">
                    <Snippet text={codeHttpCommand(hosted)} label="Claude Code に足すコマンド" />
                  </AppSteps>
                  <AppSteps name="そのほかのアプリ">
                    <p>MCP のサーバーを URL で足せるアプリなら、同じ場所でつなげます。手順は、それぞれのアプリの説明を見てください。</p>
                  </AppSteps>
                </div>
              </>
            ) : (
              <p className="cn-none">{`いまは公開していません。下の「手元のパソコンで動かす」方法なら、${SITE_NAME}のソースコードがあれば使えます。`}</p>
            )}
          </section>

          <section className="panel con-card" aria-labelledby="cn-local-h">
            <h2 id="cn-local-h">手元のパソコンで動かす</h2>
            <p className="cn-one">
              {`${SITE_NAME}のソースコード（リポジトリ）を手元に置き、AIのアプリから起動します。Node.js 22.18 以上が要ります。AIの鍵は要りません。`}
            </p>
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
                value={repo}
                onChange={e => setRepo(e.target.value)}
              />
              <p className="cap">入れると、コマンドと設定に反映されます。どこにも送りません。</p>
            </div>
            <div className="cn-apps">
              <AppSteps name="はじめに：要るものを入れる">
                <p>リポジトリのフォルダーで、コネクターに要るものを入れます。</p>
                <Snippet text={installCommand(repo)} label="要るものを入れるコマンド" />
              </AppSteps>
              <AppSteps name="Claude Desktop">
                <p>
                  メニューバーの Claude のメニューから「Settings…」を開き、「Developer」の「Edit Config」を押します。開いた設定のファイル（claude_desktop_config.json）に、次のように書きます（ほかのサーバーがあるときは、mcpServers の中に足します）。
                </p>
                <Snippet text={desktopConfig(repo)} label="Claude Desktop の設定" />
                <p className="cap">
                  保存したら、Claude Desktop をいったん完全に終了して、立ち上げ直します。入力欄の左下の「Add files, connectors, and more」から「Connectors」→「Manage connectors」を開くと、
                  {CONNECTOR_NAME} と道具の一覧が見えます。
                </p>
              </AppSteps>
              <AppSteps name="Claude Code">
                <p>次のコマンドで足します。どのプロジェクトでも使うときは --scope user を付けます。つながったかは claude mcp list で確かめられます。</p>
                <Snippet text={codeStdioCommand(repo)} label="Claude Code に足すコマンド" />
              </AppSteps>
              <AppSteps name="そのほかのアプリ">
                <p>標準入出力（stdio）の MCP サーバーとして、コマンドに node、引数に次のパスを指定します。</p>
                <Snippet text={script} label="コネクターの入口のパス" />
              </AppSteps>
            </div>
          </section>

          <div className="cn-docs">
            <p className="cap">手順は{dayText(CONNECT_DOCS.checked, today)}に、次の公式の説明で確かめました（画面の言い方や場所は変わることがあります）。</p>
            <span className="cn-doc-links">
              <DocLink doc={CONNECT_DOCS.desktopLocal} />
              <DocLink doc={CONNECT_DOCS.customConnector} />
              <DocLink doc={CONNECT_DOCS.claudeCode} />
            </span>
          </div>
        </div>

        <section className="panel con-card cn-tools" aria-labelledby="cn-tools-h">
          <h2 id="cn-tools-h">
            コネクターの道具<small>{CONNECTOR_TOOLS.length}種類・どれも読むだけ</small>
          </h2>
          <ul>
            {CONNECTOR_TOOLS.map(t => (
              <li className="cn-tool" key={t.name}>
                <details>
                  <summary>
                    <Ic name="chev" />
                    <span className="cn-tool-t">{t.title}</span>
                    <code>{t.name}</code>
                  </summary>
                  <p>{t.summary}</p>
                </details>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}
