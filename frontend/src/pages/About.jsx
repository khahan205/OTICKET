import { useEffect, useState } from 'react';
import { api } from '../api.js';
import GlassHero from '../components/GlassHero.jsx';
import Icon from '../components/Icon.jsx';
import { ArrowPill, DisplayTitle, SectionHeader } from '../components/Display.jsx';
import { tx } from '../i18n.jsx';

// About page: glass-cube band, who we are, what makes us different (glow cards), how buying works, call to action
export default function AboutSection() {
  const [eventCount, setEventCount] = useState(null);
  useEffect(() => {
    api('/events/home').then((d) => {
      const ids = new Set(['hot', 'upcoming', 'newest', 'special', 'trending'].flatMap((k) => (d[k] || []).map((e) => e.id)));
      setEventCount(ids.size || null);
    }).catch(() => {});
  }, []);

  const features = [
    { icon: 'cube', title: tx('Seatmap 3D'), text: tx('Xem sân khấu từ đúng chỗ ngồi trước khi trả tiền, mỗi địa điểm một sơ đồ riêng.'), glow: 'glow-a' },
    { icon: 'shield', title: tx('Vé chính chủ'), text: tx('Vé mang tên người nhận, QR chỉ hiện khi nhập PIN và tự ẩn sau 60 giây.'), glow: 'glow-b' },
    { icon: 'target', title: tx('Luyện săn vé'), text: tx('Phòng chờ ảo và người mua giả lập để bạn quen tay trước ngày mở bán.'), glow: 'glow-c' },
  ];
  const steps = [
    { title: tx('Chọn sự kiện'), text: tx('Tìm theo nghệ sĩ, thể loại hoặc thành phố.') },
    { title: tx('Xếp hàng'), text: tx('Phòng chờ ảo chia lượt công bằng khi mở bán.') },
    { title: tx('Chọn ghế'), text: tx('Bấm ghế trên sơ đồ, xem thử góc nhìn 3D.') },
    { title: tx('Nhận vé'), text: tx('Vé điện tử mang tên bạn, mở bằng mã PIN.') },
  ];

  return (
    <div id="gioi-thieu" className="flex scroll-mt-0 flex-col gap-28">
      <GlassHero count={eventCount} />

      <section aria-labelledby="ve-chung-toi" className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
        <SectionHeader id="ve-chung-toi" kicker={tx('Giới thiệu')} title={tx('Về chúng tôi')} thin={tx('OTICKET là ai')} className="lg:col-span-2" />
        <p className="text-2xl font-light leading-snug md:text-3xl">
          {tx('OTICKET là nơi người hâm mộ tìm, chọn và giữ chỗ cho những đêm nhạc họ chờ đợi, với sơ đồ ghế 3D cho từng địa điểm.')}
        </p>
        <p className="text-base leading-relaxed text-muted dark:text-muted-night">
          {tx('Chúng tôi tin rằng mua vé concert nên minh bạch và công bằng: biết trước mình sẽ ngồi đâu, nhìn thấy gì, và chắc chắn tấm vé là của mình. Vì vậy mọi vé đều gắn tên người nhận, việc bán lại có mức giá trần, và ai cũng có thể luyện tập trước ngày mở bán.')}
        </p>
      </section>

      <section aria-labelledby="khac-biet">
        <SectionHeader id="khac-biet" kicker={tx('Điểm khác biệt')} title={tx('Vì sao')} thin={tx('Chọn OTICKET')} />
        <ul className="mx-auto grid max-w-[58.5rem] grid-cols-1 gap-10 md:grid-cols-3 md:gap-3">
          {features.map((f) => (
            <li key={f.title} className={`glow-wrap mx-auto w-full max-w-[260px] md:max-w-[300px] ${f.glow}`}>
              <div className="glow-halo" aria-hidden="true" />
              <div className="glow-card flex h-[260px] flex-col justify-between p-7 text-white md:h-[300px]">
                <Icon name={f.icon} className="h-8 w-8 text-white/90 [stroke-width:2.5]" />
                <div>
                  <h3 className="mb-3 text-xl font-medium leading-7 tracking-[-0.025em]">{f.title}</h3>
                  <p className="text-sm leading-relaxed text-[#9ca3af]">{f.text}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cach-mua">
        <SectionHeader id="cach-mua" kicker={tx('Bốn bước')} title={tx('Mua vé')} thin={tx('Như thế nào')} />
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((st, i) => (
            <li key={st.title} className="border-t-[1.5px] border-current/40 pt-5">
              <span className="outline-num block font-heading text-6xl font-normal leading-none" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="mt-5 text-xl font-medium">{st.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted dark:text-muted-night">{st.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="bat-dau" className="flex flex-col items-center gap-8 pb-8 text-center">
        <DisplayTitle id="bat-dau" kicker={tx('Sẵn sàng chưa?')} bold={tx('Đêm nhạc tiếp theo')} thin={tx('Đang chờ bạn')} size="md" align="center" />
        <div className="flex flex-wrap justify-center gap-3">
          <ArrowPill to="/#all-events" solid>{tx('Khám phá sự kiện')}</ArrowPill>
          <ArrowPill to="/luyen-san-ve">{tx('Thử luyện săn vé')}</ArrowPill>
        </div>
      </section>
    </div>
  );
}
