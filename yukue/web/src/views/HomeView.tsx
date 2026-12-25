/**
 * ホーム。はじめての人が、数秒で「国のお金と制度の行き先が分かるサイト」だとつかみ、使いみちを1つ押したくなるように、
 * いちばん上に国の予算の川を置く。その下は、受付中の補助金 → 締切と予定 → ウォッチ → 法案 → 使える制度 → 新しい動き、の順。
 * 中身は components/home/*、決まりごとは lib/home*.ts。出どころと情報源の波は、ページの終わり（components/home/FootSources.tsx）
 */
import { Agenda } from '../components/home/Agenda.tsx';
import { Bills } from '../components/home/Bills.tsx';
import { Grants } from '../components/home/Grants.tsx';
import { Money } from '../components/home/Money.tsx';
import { News } from '../components/home/News.tsx';
import { Programs } from '../components/home/Programs.tsx';
import { WatchPond } from '../components/home/WatchPond.tsx';
import '../styles/home.css';

export function HomeView() {
  return (
    <section className="view hm" id="v-home" data-view="home">
      <Money />
      <Grants />
      <Agenda />
      <WatchPond />
      <Bills />
      <Programs />
      <News />
    </section>
  );
}
