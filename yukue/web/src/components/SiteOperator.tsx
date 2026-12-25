import { contactUrl, operatorName } from '../lib/site.ts';
import { SrcLink } from './Bits.tsx';
import { Ja } from './Kit.tsx';

/**
 * このサイトを運営する人の名前と、連絡先のページへのリンク（「このサイトについて」の帯の、支える文の下）。
 * 公開する人がビルドのときに入れたものだけを出し、どちらも無ければ何も出さない（lib/site.ts）
 */
export function SiteOperator({ operator = operatorName(), contact = contactUrl() }: { operator?: string | null; contact?: string | null }) {
  if (!operator && !contact) return null;
  return (
    <p className="k-sup ab-op">
      {operator && (
        <span>
          <Ja text={`運営：${operator}`} title />
        </span>
      )}
      <SrcLink link={{ name: '運営への連絡・まちがいの知らせ', url: contact }} />
    </p>
  );
}
