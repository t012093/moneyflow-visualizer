import { contactUrl, operatorName } from '../lib/site.ts';
import { SrcLink } from './Bits.tsx';

/**
 * このサイトを運営する人の名前と、連絡先のページへのリンク（「このサイトについて」のはじめの文の下）。
 * 公開する人がビルドのときに入れたものだけを出し、どちらも無ければ何も出さない（lib/site.ts）
 */
export function SiteOperator({ operator = operatorName(), contact = contactUrl() }: { operator?: string | null; contact?: string | null }) {
  if (!operator && !contact) return null;
  return (
    <p className="about-op">
      {operator && <span>{`運営：${operator}`}</span>}
      <SrcLink link={{ name: '運営への連絡・まちがいの知らせ', url: contact }} />
    </p>
  );
}
