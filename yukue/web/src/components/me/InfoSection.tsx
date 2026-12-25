/**
 * マイページの「情報の扱い」：設定をどこに置き、どこへ送るか。AIのサーバーにつないだ作りでは、設定の要約を送るかの切りかえと、
 * 送るものの全部（送るのと同じ関数 lib/aiProfile.ts で作り、そのまま見せる）
 */
import { AI_PROFILE_LOCAL, AI_PROFILE_NONE, SITE_NAME } from '../../content.ts';
import { AI_SEND_AFTER, aiSendNotes, profileForAi } from '../../lib/aiProfile.ts';
import { apiBase } from '../../lib/api.ts';
import { useUi } from '../../state/context.ts';
import { routeHref } from '../../state/route.ts';
import { AiSwitch } from '../AiSwitch.tsx';
import { Fold, Ja, P, Section } from '../Kit.tsx';
import { StaleLine, useStale } from '../Unsaved.tsx';

/** AIに設定を渡すかどうかの1文（サーバーにつないだ作り） */
export const aiNow = (sends: boolean, on: boolean): string =>
  sends ? 'AIに聞くときと、AIに下書きを頼むときに、設定の要約を送ります。' : on ? '立場をえらぶまでは、AIに設定を渡しません。' : 'AIには設定を渡しません。';

export function InfoSection() {
  const { pf } = useUi();
  /** ほかのタブで設定が変わっていて、切りかえをしなかったとき：切りかえのすぐ下に1行 */
  const stale = useStale();
  // AIのサーバーにつないでいないときは、送る先がないので、切りかえは出さない
  const server = apiBase();
  const summary = profileForAi(pf);
  const sends = aiSendNotes(summary !== undefined);
  return (
    <Section id="me-info" title="情報の扱い" headId="fd-ai-h">
      {server && (
        <div className="me-sw" {...stale.area}>
          <AiSwitch id="pf-ai" />
          <StaleLine on={stale.line} n={stale.n} className="keep-at" />
        </div>
      )}
      <ul className="me-info ja">
        {['設定は、このブラウザーの中にだけ保存します。サーバーには保存しません。', '合う制度の判定は、このブラウザーの中で行います。', server ? aiNow(summary !== undefined, pf.sendToAi) : AI_PROFILE_NONE].map((t, i) => (
          <li key={i}>
            <Ja text={t} />
          </li>
        ))}
      </ul>
      {server && (
        // スイッチを切りかえても開いたままで、中身だけが変わる
        <Fold label="AIに送るものと、送ったあと">
          {summary && <P>{`送る設定の要約：「${summary}」`}</P>}
          <P>{sends.chat}</P>
          <P>{sends.draft}</P>
          <P>{AI_SEND_AFTER}</P>
          <P>{`この切りかえは、はじめはオフです。設定のファイルから読み込んだときも、オフになります。${AI_PROFILE_LOCAL}`}</P>
        </Fold>
      )}
      <p className="k-text me-to">
        {`ほかのAIのアプリから、${SITE_NAME}のデータを調べることもできます。`}
        <a className="lnk me-in" href={routeHref('connect')}>
          AIとつなぐ
        </a>
      </p>
    </Section>
  );
}
