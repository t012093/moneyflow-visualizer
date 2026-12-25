/** 「このデータについて」（たたんである）：載せている範囲、年度、数え方、元のファイルの版と利用の条件 */
import { SITE_NAME } from '../../content.ts';
import { dayText, fyLabel, parseYmd } from '../../lib/dates.ts';
import { useUi } from '../../state/context.ts';
import type { RsIndexFile } from '../../types.ts';
import { Ja } from '../Kit.tsx';
import { NewTab, RsCredit } from '../RsBits.tsx';
import { isHttps } from './parts.tsx';

export function AboutData({ index }: { index: RsIndexFile }) {
  const { today } = useUi();
  const { source } = index;
  const date = index.asOf && parseYmd(index.asOf) ? dayText(index.asOf, today) : null;
  return (
    <div className="k-g pj-foot">
      <div className="pj-foot-b">
        <details className="k-det pj-about">
          <summary>このデータについて</summary>
          <ul>
            <li>
              <Ja text="国の事業ごとの予算と、前年度に使ったお金・支払った先を、府省が公表する「行政事業レビューシート」から並べます。" />
            </li>
            <li>
              <Ja text="行政事業レビューの対象になっている国の事業だけです。国の予算のすべてではありません。" />
            </li>
            <li>
              <Ja text={`予算は今年度（${fyLabel(index.sheetYear)}）の当初予算です。使ったお金（執行額）と支出先は、前年度（${fyLabel(index.sheetYear - 1)}）のものです。`} />
            </li>
            <li>
              <Ja text="事業が2つ以上の主要経費にまたがるときは、先頭の区分で数えています。" />
            </li>
            <li>
              <Ja text="支出先は、事業ごとに支出額の大きい10件までです。それより多い分は、公式のシートで見られます。" />
            </li>
            <li>
              <Ja text="支出先の合計は、同じお金が「府省 → 法人 → その先」と段階を経て数えられ、二重になっていることがあります。" />
            </li>
            <li>
              {'出典：'}
              {isHttps(source.url) ? (
                <a className="lnk" href={source.url} target="_blank" rel="noopener">
                  <Ja text={`${source.name}（`} />
                  {`${source.url}）`}
                  <NewTab />
                </a>
              ) : (
                source.name
              )}
              <Ja
                text={`${date ? `。元のファイルは${date}の版です。` : '。'}${source.license ? `利用の条件：${source.license}。` : ''}${SITE_NAME}で、事業ごと・府省ごと・主要経費ごと・法人ごとに集計し、文を切り詰めるなど、表示のために加工しています。`}
              />
            </li>
          </ul>
        </details>
        <RsCredit source={source} />
      </div>
    </div>
  );
}
