/**
 * 画面（本文）を描くところで思わぬ問題が起きたときの受け皿。
 * 上のメニュー・下のメニュー・「AIに聞く」はそのまま残し、本文の場所に「表示できませんでした」と、読み込み直す・ホームへのボタンを出す。
 * アドレスが変わったら（メニューで別の画面へ行った、など）、もう一度描いてみる。
 * 原因は、React が開発者向けの表示（コンソール）に書く。
 */
import { Component, type ReactNode } from 'react';
import { routeHref } from '../state/route.ts';

interface Props {
  /** これが変わったら、もう一度描いてみる（アドレス） */
  resetKey: string;
  /** ホームにいるときは「ホームへ」を出さない */
  atHome: boolean;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

export class ViewBoundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="view" id="v-failed" data-view="failed">
        <div className="state view-failed" role="alert">
          <h1>この画面を表示できませんでした</h1>
          <p>画面を作るところで、思わぬ問題が起きました。読み込み直すか、メニューからほかの画面へ移って、もう一度開いてください。</p>
          <div className="state-act">
            <button className="btn btn-solid" type="button" onClick={() => window.location.reload()}>
              読み込み直す
            </button>
            {!this.props.atHome && (
              <a className="btn btn-ghost" href={routeHref('home')}>
                ホームへ
              </a>
            )}
          </div>
        </div>
      </section>
    );
  }
}
