import { Link, useParams } from 'react-router-dom';
import { tmap, tx } from '../i18n.jsx';
import { INFO_GROUPS, SITE } from '../site.js';

// Content of the info pages. Pages without content show an "updating" notice.
// Each page: an array of sections { h: heading, p: [paragraphs] }.
const CONTENT = tmap({
  'huong-dan-mua-ve': [
    { h: '1. Chọn sự kiện và suất diễn', p: ['Mở trang sự kiện, xem mục "Lịch diễn" và bấm "Mua vé ngay" ở suất bạn muốn.'] },
    { h: '2. Chọn chỗ', p: [
      'Bấm vào một khu trên sơ đồ để phóng to. Khu ghế ngồi: bấm chọn từng ghế. Khu đứng và khu xếp ghế tự động: chọn số lượng vé.',
      'Bạn có thể bấm "Xem thử Seatmap 3D" để xem góc nhìn tới sân khấu từ đúng chỗ ngồi trước khi mua.',
      'Bấm "Tiến hành bước tiếp theo": chỗ của bạn được giữ trong 10 phút.',
    ] },
    { h: '3. Điền thông tin người nhận vé', p: ['Họ tên, ngày sinh, số CCCD, email và số điện thoại. Vé mang tên người này (vé chính chủ) và có thể được đối chiếu khi vào cổng.'] },
    { h: '4. Thanh toán', p: ['Chọn phương thức thanh toán và hoàn tất trước khi hết thời gian giữ chỗ. Vé xuất hiện ngay trong mục "Vé của tôi".'] },
    { h: '5. Vào cổng', p: ['Trong "Vé của tôi", bấm "Xem vé" và nhập mã PIN 6 số để hiện mã QR. Mã QR tự ẩn sau 60 giây để tránh bị chụp lén.'] },
  ],
  'cau-hoi-thuong-gap': [
    { h: 'Mỗi đơn hàng mua được bao nhiêu vé?', p: ['Tùy sự kiện, ban tổ chức đặt giới hạn số vé mỗi đơn. Giới hạn hiện ở trang chọn ghế và trong mục "Lịch diễn".'] },
    { h: 'Tôi chọn ghế rồi nhưng chưa thanh toán thì sao?', p: ['Chỗ được giữ 10 phút. Hết thời gian, chỗ được trả lại cho người khác và đơn hàng tự hủy.'] },
    { h: 'Vì sao có khu không cho chọn ghế cụ thể?', p: [
      'Một số sự kiện xếp ghế tự động: bạn chỉ chọn số lượng vé. Khu "ghế ngẫu nhiên" bốc số ghế khi thanh toán thành công; khu "xếp ghế theo thứ tự thanh toán" ưu tiên ghế gần sân khấu cho người thanh toán trước. Các vé trong cùng một đơn được ưu tiên ngồi cạnh nhau.',
    ] },
    { h: 'Tôi quên mã PIN xem vé?', p: ['Trong "Vé của tôi", chọn đặt lại mã PIN và xác nhận bằng mật khẩu tài khoản.'] },
    { h: 'Tôi không đi được, có bán lại vé được không?', p: ['Được, nếu sự kiện cho phép bán lại. Xem "Chính sách bán lại vé".'] },
  ],
  'chinh-sach-ban-lai-ve': [
    { h: 'Sự kiện nào được bán lại?', p: ['Chỉ sự kiện được ban tổ chức cho phép. Trang sự kiện đó sẽ có mục "Vé bán lại".'] },
    { h: 'Giá bán lại', p: ['Giá không được vượt mức trần do ban tổ chức đặt (ví dụ 100% hoặc 120% giá gốc), để tránh đầu cơ, "phe vé".'] },
    { h: 'Trong lúc rao bán', p: ['Mã QR của vé bị khóa. Bạn có thể ngừng rao bán bất cứ lúc nào khi chưa có người đang thanh toán vé đó.'] },
    { h: 'Khi bán thành công', p: ['Vé cũ bị vô hiệu (mã QR cũ không dùng được nữa). Người mua nhận một vé MỚI với mã mới, mang tên người mua.'] },
  ],
  'phuong-thuc-thanh-toan': [
    { h: 'Các phương thức', p: ['Thẻ ngân hàng, ví điện tử, chuyển khoản qua mã QR.'] },
    { h: 'Lưu ý', p: ['Phiên bản hiện tại của OTICKET dùng thanh toán mô phỏng: không trừ tiền thật và không lưu số thẻ.'] },
  ],
  'to-chuc-su-kien': [
    { h: 'Sơ đồ chỗ ngồi', p: ['Ban tổ chức gửi ảnh sơ đồ chỗ ngồi đã công bố, bảng giá từng hạng vé, ngày giờ và địa điểm. OTICKET dựng sơ đồ 2D, 3D và góc nhìn từ từng ghế.'] },
    { h: 'Tùy chọn bán vé', p: ['Giới hạn số vé mỗi đơn; cho phép hoặc không cho phép bán lại (kèm giá trần); cách xếp ghế từng khu: khách tự chọn, ngẫu nhiên, hoặc theo thứ tự thanh toán.'] },
    { h: 'Liên hệ', p: [`Email ${SITE.email} hoặc hotline ${SITE.hotline}.`] },
  ],
});

const ALL = INFO_GROUPS.flatMap((g) => g.pages);

export default function InfoPage() {
  const { slug } = useParams();
  const page = ALL.find((p) => p.slug === slug);
  const content = CONTENT[slug];

  if (!page) {
    return (
      <div>
        <h1 className="text-2xl font-bold">{tx('Không tìm thấy trang')}</h1>
        <Link to="/" className="mt-4 inline-block underline">{tx('Về trang chủ')}</Link>
      </div>
    );
  }
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-3xl font-extrabold">{page.title}</h1>
      {content ? content.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h2 className="text-lg font-bold">{s.h}</h2>
          {s.p.map((t) => <p key={t} className="text-base leading-7 text-muted dark:text-muted-night">{t}</p>)}
        </section>
      )) : (
        <p className="text-base text-muted dark:text-muted-night">
          {tx('Nội dung trang này đang được cập nhật. Cần hỗ trợ, vui lòng liên hệ {email} hoặc hotline {hotline}.', { email: SITE.email, hotline: SITE.hotline })}
        </p>
      )}
    </article>
  );
}
