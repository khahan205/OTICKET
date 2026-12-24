import { tmap } from './i18n.jsx';

// General OTICKET info shown in the footer and the info pages.
// REPLACE with real information before putting the site online.
export const SITE = tmap({
  name: 'OTICKET',
  tagline: 'Nền tảng bán vé concert kèm xem thử góc nhìn 3D từ chỗ ngồi',
  hotline: '1900 0000',
  hotlineHours: 'Thứ 2 - Chủ nhật (8:00 - 22:00)',
  email: 'hotro@oticket.vn',
  address: 'Cập nhật địa chỉ văn phòng trong file frontend/src/site.js',
  company: 'OTICKET',
  since: 2026,
  // Leave empty ('') to hide that social media icon
  social: {
    facebook: '',
    instagram: '',
    tiktok: '',
    youtube: '',
  },
});

// Info pages (path /trang/<slug>), grouped into footer columns
export const INFO_GROUPS = tmap([
  {
    title: 'Dành cho khách hàng',
    pages: [
      { slug: 'huong-dan-mua-ve', title: 'Hướng dẫn mua vé' },
      { slug: 'cau-hoi-thuong-gap', title: 'Câu hỏi thường gặp' },
      { slug: 'chinh-sach-ban-lai-ve', title: 'Chính sách bán lại vé' },
      { slug: 'dieu-khoan-khach-hang', title: 'Điều khoản sử dụng cho khách hàng' },
    ],
  },
  {
    title: 'Dành cho ban tổ chức',
    pages: [
      { slug: 'to-chuc-su-kien', title: 'Đăng sự kiện trên OTICKET' },
      { slug: 'dieu-khoan-ban-to-chuc', title: 'Điều khoản sử dụng cho ban tổ chức' },
    ],
  },
  {
    title: 'Về OTICKET',
    pages: [
      { slug: 'quy-che-hoat-dong', title: 'Quy chế hoạt động' },
      { slug: 'chinh-sach-bao-mat', title: 'Chính sách bảo mật thông tin' },
      { slug: 'chinh-sach-doi-tra', title: 'Chính sách đổi trả và hoàn vé' },
      { slug: 'phuong-thuc-thanh-toan', title: 'Phương thức thanh toán' },
    ],
  },
]);
