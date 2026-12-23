// DEMO DATA for the homepage: many events (genres, cities, states), artists, organizers,
// venues in Hanoi / Da Nang, membership plans, blog posts, sold tickets (for "trending") and resale tickets.
// All people, bands and companies in this file are FICTIONAL.
//
// Run:  cd backend && npm run seed-demo
// Safe to run many times: dates are recomputed from the time of running, old demo data is deleted and recreated.
// Demo events that real users have bought tickets for are kept as is, never deleted.
import 'dotenv/config';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { withTx } from '../src/http.js';
import { migrate } from '../src/migrate.js';
import { encryptId } from '../src/idcrypt.js';

const DEMO_EMAIL = (i) => `demo.fan${i}@oticket.vn`;
const DEMO_EMAIL_LIKE = 'demo.fan%@oticket.vn';
const COLORS = ['#FA0980', '#F97316', '#8B5CF6', '#06B6D4', '#EAB308', '#22C55E'];

// ---------- Time (relative to when the script runs) ----------
const pad = (n) => String(n).padStart(2, '0');
const sqlDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
// The date `days` days from today, at hh:mm
function at(days, hhmm = '20:00') {
  const d = new Date();
  d.setDate(d.getDate() + Math.trunc(days));
  const [h, m] = hhmm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}
const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000);
const addH = (d, h) => new Date(d.getTime() + h * 3600 * 1000);

// ---------- Organizers, artists ----------
const ORGANIZERS = [
  ['song-xanh-entertainment', 'Sóng Xanh Entertainment', 'Công ty giải trí tổ chức concert pop và hip hop quy mô lớn tại TP.HCM và Hà Nội.', 1],
  ['nha-hat-ban-mai', 'Nhà hát Bản Mai', 'Đơn vị nghệ thuật chuyên hòa nhạc giao hưởng, jazz, kịch và các đêm diễn thính phòng.', 1],
  ['vietfest-live', 'VietFest Live', 'Đơn vị tổ chức lễ hội âm nhạc ngoài trời nhiều ngày, nhiều sân khấu.', 1],
  ['indie-house-collective', 'Indie House Collective', 'Cộng đồng nhạc indie, tổ chức các đêm diễn acoustic và session nhỏ.', 0],
  ['gala-art-workshop', 'Gala Art & Workshop', 'Workshop sáng tạo cuối tuần: vẽ, làm nến, làm nhạc cho người mới bắt đầu.', 1],
];
const ARTISTS = [
  ['ha-vy', 'Hạ Vy', 'Pop', 'Nữ ca sĩ pop với những bản ballad trong trẻo và sân khấu đầy màu sắc.'],
  ['the-midnight-kites', 'The Midnight Kites', 'Indie', 'Ban nhạc indie dream-pop với âm thanh mơ màng, ca từ về những thành phố về đêm.'],
  ['lam-phong', 'Lam Phong', 'Indie', 'Ca sĩ - nhạc sĩ guitar mộc, nổi tiếng với các đêm diễn acoustic gần gũi.'],
  ['sao-bang-band', 'Sao Băng Band', 'Rock', 'Ban nhạc rock thế hệ 2000 trở lại sau 10 năm.'],
  ['kieu-anh-quartet', 'Kiều Anh Quartet', 'Jazz', 'Bộ tứ jazz với tiếng saxophone ấm áp và những bản phối standard mới lạ.'],
  ['dj-nova', 'DJ Nova', 'EDM', 'DJ/producer nhạc điện tử, trình diễn kèm hiệu ứng ánh sáng laser.'],
  ['moc-mien', 'Mộc Miên', 'Folk', 'Nữ ca sĩ dân gian đương đại, kết hợp nhạc cụ dân tộc Tây Bắc.'],
  ['tay-bac-folk-ensemble', 'Tây Bắc Folk Ensemble', 'Folk', 'Nhóm nhạc cụ dân tộc với khèn, sáo, đàn tính.'],
  ['ktr', 'KTR', 'Hip hop', 'Rapper với những câu chuyện đường phố và flow nhanh.'],
  ['bao-ngoc', 'Bảo Ngọc', 'Pop', 'Ca sĩ pop trẻ, giọng hát ngọt ngào, vũ đạo cuốn hút.'],
  ['echo-lane', 'Echo Lane', 'Rock', 'Ban nhạc alternative rock với những bản hit sôi động.'],
  ['hop-xuong-ban-mai', 'Dàn hợp xướng Bản Mai', 'Cổ điển', 'Dàn hợp xướng 60 giọng hát cùng dàn nhạc thính phòng.'],
  ['linh-dan', 'Linh Đan', 'Pop', 'Nữ ca sĩ mới ra mắt với album đầu tay.'],
  ['minh-khue-piano', 'Minh Khuê', 'Cổ điển', 'Nghệ sĩ piano cổ điển, chuyên các tác phẩm thời kỳ lãng mạn.'],
];

// ---------- New venues: clone the layout of the 3 template venues ----------
const TEMPLATE = { arena: 'Nhà thi đấu Aurora', theater: 'Nhà hát Lumière', outdoor: 'Công viên Skyline' };
const NEW_VENUES = {
  'hn-arena': ['Cung thể thao Sông Hồng', 'arena', 'Hà Nội', 'Quận Ba Đình, Hà Nội (địa chỉ mẫu)'],
  'hn-theater': ['Nhà hát Ban Mai', 'theater', 'Hà Nội', 'Quận Hoàn Kiếm, Hà Nội (địa chỉ mẫu)'],
  'hn-park': ['Công viên Ánh Dương', 'outdoor', 'Hà Nội', 'Quận Tây Hồ, Hà Nội (địa chỉ mẫu)'],
  'dn-theater': ['Nhà hát Thành phố Biển', 'theater', 'Đà Nẵng', 'Quận Hải Châu, Đà Nẵng (địa chỉ mẫu)'],
  'dn-beach': ['Sân khấu biển Sơn Trà', 'outdoor', 'Đà Nẵng', 'Quận Sơn Trà, Đà Nẵng (địa chỉ mẫu)'],
  'hcm-club': ['The Vault Club', 'club', 'TP. Hồ Chí Minh', 'Quận 1, TP. Hồ Chí Minh (địa chỉ mẫu)'],
};

// Club: there is no template venue to clone, so it is built from scratch. Small DJ stage, standing dance floor, seated VIP mezzanine.
const CLUB = {
  description: 'Club nhạc điện tử trần thấp, sân khấu DJ, sàn nhảy và tầng lửng VIP.',
  stage_config: { stage: { width: 12, depth: 5, height: 1 }, screen: { width: 10, height: 3.6 }, lighting: 'club' },
  sections: [
    // [code, name, kind, rows, columns, first x, first y, column spacing, row spacing, first height, height added per row]
    ['DJ-PIT', 'Sát bàn DJ', 'standing', 5, 21, -6, 1.6, 0.6, 0.7, 0, 0],
    ['DANCE', 'Sàn nhảy', 'standing', 12, 25, -7.2, 5.3, 0.6, 0.7, 0, 0],
    ['MEZZ', 'Tầng lửng VIP', 'seated', 3, 22, -6.3, 17.5, 0.6, 0.9, 2.8, 0.45],
  ],
};
const EXISTING_VENUES = { 'hcm-arena': 'Nhà thi đấu Aurora', 'hcm-theater': 'Nhà hát Lumière', 'hcm-park': 'Công viên Skyline' };

// Which section belongs to which ticket tier (by venue type). [venue section code, event zone code, zone name, tier index]
const ZONES = {
  arena: [['FLOOR-PIT', 'PIT', 'Pit', 0], ['FLOOR', 'FLR', 'Floor', 1], ['LOW-L', 'L', 'Khán đài trái', 2], ['LOW-R', 'R', 'Khán đài phải', 2], ['LOW-C', 'C', 'Khán đài giữa', 3]],
  theater: [['STALLS-F', 'A', 'Tầng trệt trước', 0], ['STALLS-R', 'B', 'Tầng trệt sau', 1], ['BALCONY', 'BC', 'Ban công', 2]],
  outdoor: [['VIP-DECK', 'VIP', 'VIP Deck', 0], ['FIELD-F', 'GA1', 'Sân trước', 1], ['FIELD-B', 'GA2', 'Sân sau', 2]],
  club: [['DJ-PIT', 'PIT', 'DJ Pit', 0], ['DANCE', 'FLR', 'Dance Floor', 1], ['MEZZ', 'VIP', 'VIP Mezzanine', 2]],
};

// ---------- Events ----------
// start: days from today; sale: hours (negative = already on sale) or days if saleDays is used; shows: multiple shows (days)
// tiers: [name, price, description]; assign: seat assignment by venue section code; soldOut: sold out; tickets: number of demo tickets sold
const EVENTS = [
  { slug: 'neon-pulse-club-night', title: 'Neon Pulse: Club Night', category: 'edm', venue: 'hcm-club', org: 'vietfest-live',
    artists: ['dj-nova'], start: 21, time: '22:00', saleDays: -3, resale: 100, tickets: 12,
    desc: 'Đêm club nhạc điện tử với DJ Nova: laser, quả cầu disco và sàn nhảy sát bàn DJ. Tầng lửng VIP có ghế và bàn riêng.',
    tiers: [['DJ Pit', 900000, 'Đứng sát bàn DJ.'], ['Dance Floor', 550000, 'Sàn nhảy.'], ['VIP Mezzanine', 1500000, 'Ghế tầng lửng, bàn riêng.']] },
  { slug: 'ha-vy-live-concert-mua-hoa-no', title: 'Hạ Vy Live Concert: Mùa Hoa Nở', category: 'pop', venue: 'hcm-arena', org: 'song-xanh-entertainment',
    artists: ['ha-vy', 'bao-ngoc'], start: 45, time: '20:00', saleHours: 30, featured: 1, resale: 100,
    desc: 'Đêm nhạc lớn nhất năm của Hạ Vy với dàn nhạc sống, vũ đoàn 40 người và sân khấu hoa khổng lồ. Thành viên Sóng Xanh Fan Club được mua vé sớm 48 giờ.',
    tiers: [['Pit Hoa', 2800000, 'Đứng sát sân khấu, quà tặng độc quyền.'], ['Floor', 1500000, 'Sàn đứng phía sau Pit.'], ['Khán đài A', 1900000, 'Ghế khán đài hai bên.'], ['Khán đài B', 900000, 'Ghế khán đài giữa phía sau.']] },
  { slug: 'the-midnight-kites-asia-tour-ha-noi', title: 'The Midnight Kites Asia Tour – Hà Nội', category: 'indie', venue: 'hn-arena', org: 'indie-house-collective',
    artists: ['the-midnight-kites'], start: 60, saleDays: -10, featured: 1, resale: 110, tickets: 26,
    desc: 'Chặng Hà Nội trong chuyến lưu diễn châu Á của The Midnight Kites, trình diễn trọn album "Đèn Đường".',
    tiers: [['Kite Pit', 2200000, 'Đứng sát sân khấu.'], ['Standing', 1200000, 'Sàn đứng.'], ['CAT 1', 1600000, 'Khán đài hai bên.'], ['CAT 2', 800000, 'Khán đài phía sau.']] },
  { slug: 'the-midnight-kites-dem-sai-gon', title: 'The Midnight Kites – Đêm Sài Gòn', category: 'indie', venue: 'hcm-theater', org: 'indie-house-collective',
    artists: ['the-midnight-kites', 'lam-phong'], shows: [62, 63], time: '20:00', saleDays: -6, resale: 100, tickets: 14,
    desc: 'Hai đêm diễn thân mật tại nhà hát với bản phối acoustic. Khách mời: Lam Phong.',
    tiers: [['Hạng Vàng', 1500000, 'Tầng trệt phía trước.'], ['Hạng Bạc', 1000000, 'Tầng trệt phía sau.'], ['Ban công', 600000, 'Ban công.']] },
  { slug: 'vietfest-2027-le-hoi-mua-xuan', title: 'VietFest 2027 – Lễ hội âm nhạc mùa xuân', category: 'festival', venue: 'hn-park', org: 'vietfest-live',
    artists: ['sao-bang-band', 'echo-lane', 'dj-nova', 'lam-phong', 'moc-mien'], shows: [70, 71], time: '15:00', saleDays: -20, featured: 1, resale: 120, tickets: 34,
    desc: 'Hai ngày lễ hội ngoài trời với hơn 15 nghệ sĩ, khu ẩm thực và khu trò chơi.',
    tiers: [['VIP Deck', 2500000, 'Khu có mái che, quầy đồ uống riêng.'], ['GA Sân trước', 990000, 'Đứng khu phía trước.'], ['GA Sân sau', 590000, 'Đứng khu phía sau.']] },
  { slug: 'dj-nova-neon-ocean', title: 'DJ Nova: Neon Ocean', category: 'edm', venue: 'dn-beach', org: 'vietfest-live',
    artists: ['dj-nova'], start: 40, time: '19:30', saleDays: -5, resale: 100, tickets: 18,
    desc: 'Đêm nhạc điện tử trên bãi biển với màn trình diễn laser và pháo hoa.',
    tiers: [['VIP Deck', 1800000, 'Khu VIP có mái.'], ['Wave Front', 800000, 'Đứng phía trước.'], ['Wave', 450000, 'Đứng phía sau.']] },
  { slug: 'lam-phong-acoustic-night', title: 'Lam Phong Acoustic Night', category: 'indie', venue: 'hn-theater', org: 'indie-house-collective',
    artists: ['lam-phong'], start: 25, saleDays: -12, resale: 100, tickets: 9,
    desc: 'Đêm nhạc guitar mộc, kể chuyện và hát cùng khán giả.',
    tiers: [['Hàng đầu', 900000, 'Tầng trệt phía trước.'], ['Tiêu chuẩn', 600000, 'Tầng trệt phía sau.'], ['Ban công', 350000, 'Ban công.']] },
  { slug: 'kieu-anh-quartet-jazz-mua-dong', title: 'Kiều Anh Quartet: Jazz Mùa Đông', category: 'jazz', venue: 'hcm-theater', org: 'nha-hat-ban-mai',
    artists: ['kieu-anh-quartet'], start: 12, time: '20:30', saleDays: -15, tickets: 11,
    desc: 'Những bản jazz standard và sáng tác mới trong không gian nhà hát ấm cúng.',
    tiers: [['Orchestra', 1100000, 'Tầng trệt trước.'], ['Parterre', 750000, 'Tầng trệt sau.'], ['Balcon', 450000, 'Ban công.']] },
  { slug: 'jazz-ben-song-da-nang', title: 'Jazz Bên Sông', category: 'jazz', venue: 'dn-theater', org: 'nha-hat-ban-mai',
    artists: ['kieu-anh-quartet'], start: 30, saleDays: -3,
    desc: 'Đêm jazz bên bờ sông Hàn cùng Kiều Anh Quartet.',
    tiers: [['Hạng A', 900000, 'Tầng trệt trước.'], ['Hạng B', 600000, 'Tầng trệt sau.'], ['Hạng C', 350000, 'Ban công.']] },
  { slug: 'hoa-nhac-giao-huong-chao-xuan-2027', title: 'Hòa nhạc Giao hưởng Chào Xuân 2027', category: 'classical', venue: 'hn-theater', org: 'nha-hat-ban-mai',
    artists: ['hop-xuong-ban-mai', 'minh-khue-piano'], start: 35, saleDays: -30, featured: 1, tickets: 15,
    assign: { 'STALLS-F': 'payment_order', 'STALLS-R': 'payment_order', BALCONY: 'random' },
    desc: 'Chương trình hòa nhạc mừng năm mới. Ghế được xếp tự động: tầng trệt theo thứ tự thanh toán, ban công ngẫu nhiên.',
    tiers: [['Hạng Nhất', 1500000, 'Tầng trệt trước, xếp ghế theo thứ tự thanh toán.'], ['Hạng Nhì', 1000000, 'Tầng trệt sau, xếp ghế theo thứ tự thanh toán.'], ['Hạng Ba', 500000, 'Ban công, ghế ngẫu nhiên.']] },
  { slug: 'kich-nguoi-gac-den-bien', title: 'Kịch: Người Gác Đèn Biển', category: 'other', venue: 'dn-theater', org: 'nha-hat-ban-mai',
    artists: [], start: 20, time: '19:30', saleDays: -8, tickets: 7,
    assign: { 'STALLS-F': 'random', 'STALLS-R': 'random', BALCONY: 'random' },
    desc: 'Vở kịch về người gác đèn trên đảo xa và lá thư không bao giờ gửi. Ghế được bốc ngẫu nhiên khi thanh toán.',
    tiers: [['Vé VIP', 450000, 'Tầng trệt trước.'], ['Vé thường', 300000, 'Tầng trệt sau.'], ['Vé ban công', 200000, 'Ban công.']] },
  { slug: 'ktr-duong-pho-khong-ngu', title: 'KTR – Đường Phố Không Ngủ', category: 'hiphop', venue: 'hcm-park', org: 'song-xanh-entertainment',
    artists: ['ktr'], start: 50, time: '19:00', saleDays: -7, resale: 100, tickets: 22,
    desc: 'Live show hip hop ngoài trời đầu tiên của KTR với sân khấu đường phố.',
    tiers: [['VIP Deck', 1600000, 'Khu VIP có mái.'], ['Cypher Zone', 800000, 'Đứng sát sân khấu.'], ['Street Zone', 450000, 'Đứng phía sau.']] },
  { slug: 'sao-bang-band-reunion', title: 'Sao Băng Band Reunion', category: 'rock', venue: 'hn-arena', org: 'vietfest-live',
    artists: ['sao-bang-band'], start: 18, saleDays: -25, soldOut: true,
    desc: 'Đêm tái hợp sau 10 năm của Sao Băng Band. Vé đã bán hết.',
    tiers: [['Rock Pit', 1800000, 'Đứng sát sân khấu.'], ['Floor', 1000000, 'Sàn đứng.'], ['CAT 1', 1200000, 'Khán đài hai bên.'], ['CAT 2', 700000, 'Khán đài phía sau.']] },
  { slug: 'moc-mien-gio-dai-ngan', title: 'Mộc Miên & Tây Bắc Folk: Gió Đại Ngàn', category: 'indie', venue: 'hn-theater', org: 'indie-house-collective',
    artists: ['moc-mien', 'tay-bac-folk-ensemble'], start: 80, saleDays: 10,
    desc: 'Đêm nhạc dân gian đương đại với khèn, sáo, đàn tính. Sắp mở bán.',
    tiers: [['Hạng Đặc biệt', 1200000, 'Tầng trệt trước.'], ['Hạng Phổ thông', 700000, 'Tầng trệt sau.'], ['Ban công', 400000, 'Ban công.']] },
  { slug: 'bao-ngoc-ngot-ngao-show', title: 'Bảo Ngọc – Ngọt Ngào Show', category: 'pop', venue: 'dn-theater', org: 'song-xanh-entertainment',
    artists: ['bao-ngoc'], start: 33, saleDays: -2, tickets: 6,
    desc: 'Mini concert đầu tiên của Bảo Ngọc tại Đà Nẵng.',
    tiers: [['Sweet VIP', 1300000, 'Tầng trệt trước, quà tặng.'], ['Sweet', 800000, 'Tầng trệt sau.'], ['Candy', 450000, 'Ban công.']] },
  { slug: 'linh-dan-first-showcase', title: 'Linh Đan First Showcase', category: 'pop', venue: 'hcm-theater', org: 'song-xanh-entertainment',
    artists: ['linh-dan'], start: 55, saleDays: 5, featured: 1,
    desc: 'Showcase ra mắt album đầu tay của Linh Đan. Thành viên Sóng Xanh Fan Club được mua vé sớm 48 giờ.',
    tiers: [['Hạng Vàng', 990000, 'Tầng trệt trước.'], ['Hạng Bạc', 690000, 'Tầng trệt sau.'], ['Ban công', 390000, 'Ban công.']] },
  { slug: 'echo-lane-unplugged', title: 'Echo Lane Unplugged', category: 'rock', venue: 'hcm-arena', org: 'vietfest-live',
    artists: ['echo-lane'], start: 27, saleDays: -9, resale: 100, tickets: 12,
    desc: 'Echo Lane chơi lại các bản hit theo phong cách unplugged.',
    tiers: [['Front Stage', 1500000, 'Đứng sát sân khấu.'], ['Standing', 850000, 'Sàn đứng.'], ['Seat A', 1100000, 'Khán đài hai bên.'], ['Seat B', 600000, 'Khán đài phía sau.']] },
  { slug: 'countdown-2027-dai-nhac-hoi', title: 'Countdown 2027 – Đại nhạc hội Đón Năm Mới', category: 'festival', venue: 'hcm-park', org: 'vietfest-live',
    artists: ['ha-vy', 'ktr', 'dj-nova', 'echo-lane', 'bao-ngoc'], start: 13, time: '19:00', saleDays: -40, featured: 1, resale: 100, tickets: 40,
    desc: 'Đếm ngược chào năm mới cùng 5 nghệ sĩ và màn pháo hoa lúc 0 giờ.',
    tiers: [['VIP Deck', 2000000, 'Khu VIP có mái, đồ uống miễn phí.'], ['GA Front', 700000, 'Đứng phía trước.'], ['GA', 350000, 'Đứng phía sau.']] },
  { slug: 'workshop-lam-nen-thom-mua-dong', title: 'Workshop: Làm nến thơm mùa đông', category: 'other', venue: 'hcm-theater', org: 'gala-art-workshop',
    artists: [], start: 6, time: '14:00', saleDays: -10, tickets: 5, max: 4,
    desc: 'Tự tay làm 2 hũ nến thơm tinh dầu quế và cam. Đã bao gồm nguyên liệu.',
    tiers: [['Combo 2 hũ', 390000, 'Làm 2 hũ nến 150g.'], ['1 hũ', 260000, 'Làm 1 hũ nến 150g.'], ['Dự thính', 120000, 'Xem và trải nghiệm, không làm nến.']] },
  { slug: 'workshop-ve-mau-nuoc-pho-co', title: 'Workshop vẽ màu nước: Phố Cổ Trong Tranh', category: 'other', venue: 'hn-theater', org: 'gala-art-workshop',
    artists: [], start: 9, time: '09:30', saleDays: -6, tickets: 4, max: 4,
    desc: 'Vẽ góc phố cổ Hà Nội bằng màu nước, dành cho người mới bắt đầu.',
    tiers: [['Trọn gói', 420000, 'Bao gồm giấy, màu, cọ.'], ['Tự mang dụng cụ', 300000, 'Chỉ phí hướng dẫn.'], ['Dự thính', 150000, 'Ngồi xem.']] },
  { slug: 'lop-hoc-beatmaking-co-ban', title: 'Lớp học Beatmaking cơ bản', category: 'other', venue: 'dn-theater', org: 'gala-art-workshop',
    artists: ['dj-nova'], start: 16, time: '14:00', saleDays: -4, max: 2,
    desc: 'Học làm beat trên máy tính trong 3 giờ cùng DJ Nova.',
    tiers: [['Có laptop', 500000, 'Mang laptop để thực hành.'], ['Không laptop', 650000, 'Được mượn laptop tại lớp.'], ['Dự thính', 200000, 'Ngồi nghe.']] },
  { slug: 'saigon-cypher-battle-2027', title: 'Saigon Cypher Battle 2027', category: 'hiphop', venue: 'hcm-arena', org: 'song-xanh-entertainment',
    artists: ['ktr'], start: 38, time: '18:00', saleDays: -1, tickets: 3,
    desc: 'Giải đấu rap freestyle với 16 rapper, giám khảo KTR.',
    tiers: [['Battle Pit', 900000, 'Đứng sát sân khấu.'], ['Floor', 500000, 'Sàn đứng.'], ['Khán đài 1', 600000, 'Khán đài hai bên.'], ['Khán đài 2', 300000, 'Khán đài phía sau.']] },
  { slug: 'doc-tau-piano-nhung-ban-nocturne', title: 'Độc tấu Piano: Những Bản Nocturne', category: 'classical', venue: 'dn-theater', org: 'nha-hat-ban-mai',
    artists: ['minh-khue-piano'], start: 22, saleDays: -14, tickets: 8,
    desc: 'Minh Khuê trình diễn các bản Nocturne trong không gian nhà hát.',
    tiers: [['Hạng A', 800000, 'Tầng trệt trước.'], ['Hạng B', 550000, 'Tầng trệt sau.'], ['Hạng C', 300000, 'Ban công.']] },
  { slug: 'spring-rave-2027', title: 'Spring Rave 2027', category: 'edm', venue: 'hcm-park', org: 'vietfest-live',
    artists: ['dj-nova'], start: 90, time: '16:00', saleDays: 3,
    desc: 'Lễ hội nhạc điện tử chào hè. Sắp mở bán.',
    tiers: [['VIP Deck', 1900000, 'Khu VIP có mái.'], ['Rave Front', 850000, 'Đứng phía trước.'], ['Rave', 500000, 'Đứng phía sau.']] },
  // Already happened (shown under "More from this organizer" with a "Past" label)
  { slug: 'ha-vy-fanmeeting-2026', title: 'Hạ Vy Fanmeeting 2026', category: 'pop', venue: 'hcm-theater', org: 'song-xanh-entertainment',
    artists: ['ha-vy'], start: -20, saleDays: -60, desc: 'Buổi gặp gỡ người hâm mộ của Hạ Vy.',
    tiers: [['Hạng Vàng', 800000, ''], ['Hạng Bạc', 500000, ''], ['Ban công', 300000, '']] },
  { slug: 'vietfest-mua-thu-2026', title: 'VietFest Mùa Thu 2026', category: 'festival', venue: 'hn-park', org: 'vietfest-live',
    artists: ['echo-lane', 'sao-bang-band'], start: -40, saleDays: -90, desc: 'Lễ hội âm nhạc mùa thu.',
    tiers: [['VIP Deck', 1500000, ''], ['GA Front', 700000, ''], ['GA', 400000, '']] },
  { slug: 'indie-house-session-10', title: 'Indie House Session #10', category: 'indie', venue: 'hn-theater', org: 'indie-house-collective',
    artists: ['lam-phong', 'the-midnight-kites'], start: -15, saleDays: -45, desc: 'Đêm session thứ 10 của Indie House.',
    tiers: [['Hàng đầu', 500000, ''], ['Tiêu chuẩn', 350000, ''], ['Ban công', 200000, '']] },
];

// ---------- Membership plans ----------
const PLANS = [
  { slug: 'song-xanh-fan-club', name: 'Sóng Xanh Fan Club', owner: 'Sóng Xanh Entertainment', org: 'song-xanh-entertainment', price: 499000, months: 12, presale: 48, color: '#06B6D4',
    desc: 'Thẻ thành viên chính thức của Sóng Xanh Entertainment.',
    benefits: ['Mua vé sớm 48 giờ cho mọi concert của Sóng Xanh', 'Quà tặng thành viên khi check-in', 'Thông báo sớm lịch diễn mới'] },
  { slug: 'ha-vy-official-membership', name: 'Hạ Vy Official Membership', owner: 'Hạ Vy', artist: 'ha-vy', price: 299000, months: 6, presale: 24, color: '#F472B6',
    desc: 'Fan club chính thức của Hạ Vy.',
    benefits: ['Mua vé sớm 24 giờ cho các đêm diễn của Hạ Vy', 'Thẻ thành viên điện tử', 'Tham gia minigame dành riêng cho thành viên'] },
  { slug: 'kite-crew', name: 'Kite Crew', owner: 'The Midnight Kites', artist: 'the-midnight-kites', price: 249000, months: 6, presale: 24, color: '#8B5CF6',
    desc: 'Cộng đồng người hâm mộ The Midnight Kites.',
    benefits: ['Mua vé sớm 24 giờ cho tour của ban nhạc', 'Huy hiệu Kite Crew trên tài khoản'] },
  { slug: 'vietfest-pass', name: 'VietFest Pass', owner: 'VietFest Live', org: 'vietfest-live', price: 699000, months: 12, presale: 72, color: '#F97316',
    desc: 'Thẻ năm cho người yêu lễ hội âm nhạc.',
    benefits: ['Mua vé sớm 72 giờ cho mọi lễ hội của VietFest Live', 'Lối vào riêng tại lễ hội', 'Ưu đãi khu ẩm thực'] },
  { slug: 'ban-mai-theatre-club', name: 'Bản Mai Theatre Club', owner: 'Nhà hát Bản Mai', org: 'nha-hat-ban-mai', price: 399000, months: 12, presale: 48, color: '#EAB308',
    desc: 'Câu lạc bộ khán giả của Nhà hát Bản Mai.',
    benefits: ['Mua vé sớm 48 giờ cho hòa nhạc, jazz, kịch', 'Tham dự buổi tổng duyệt mở'] },
  { slug: 'moc-mien-fan-club', name: 'Mộc Miên Fan Club', owner: 'Mộc Miên', artist: 'moc-mien', price: 199000, months: 6, presale: 24, color: '#22C55E',
    desc: 'Fan club của Mộc Miên.',
    benefits: ['Mua vé sớm 24 giờ cho đêm nhạc của Mộc Miên'] },
];

// ---------- Blog ----------
const POSTS = [
  { slug: 'cach-chon-cho-ngoi-bang-xem-thu-3d', title: 'Cách chọn chỗ ngồi đẹp bằng tính năng Xem thử 3D', category: 'tips', days: 2,
    excerpt: 'Trước khi bấm mua, hãy "ngồi thử" ở vài ghế để biết mình sẽ nhìn thấy gì trên sân khấu.',
    body: `Mua vé concert, câu hỏi khó nhất thường là: ngồi chỗ này có thấy sân khấu không? OTICKET có tính năng Xem thử 3D để bạn trả lời câu hỏi đó trước khi trả tiền.

## Bước 1: Mở sơ đồ chỗ ngồi
Vào trang sự kiện, bấm "Mua vé ngay", rồi bấm vào một khu trên sơ đồ để phóng to.

## Bước 2: Xem thử từ ghế
Sau khi chọn ghế, bấm "Xem thử 3D từ ghế này". Bạn có thể kéo để nhìn quanh, dùng phím mũi tên để đổi sang ghế bên cạnh, hàng trước, hàng sau.

## Mẹo nhỏ
- Ghế ở giữa khán đài thường nhìn trọn màn hình LED hơn ghế sát cạnh.
- Khu đứng sát sân khấu rất "cháy", nhưng người thấp có thể bị che tầm nhìn.
- Với sân khấu có catwalk, các khu hai bên catwalk lại gần nghệ sĩ hơn bạn nghĩ.`,
    event: 'ha-vy-live-concert-mua-hoa-no' },
  { slug: 've-chinh-chu-va-ma-pin', title: 'Vé chính chủ và mã PIN: vì sao vé của bạn an toàn hơn', category: 'tips', days: 5,
    excerpt: 'Vé mang tên người nhận, mã QR chỉ hiện khi nhập mã PIN và tự ẩn sau 60 giây.',
    body: `Vé điện tử dễ bị chụp màn hình và bán lại nhiều lần. OTICKET giảm rủi ro này bằng ba lớp bảo vệ.

## 1. Vé mang tên người nhận
Trước khi thanh toán, bạn điền họ tên, ngày sinh và số CCCD của người sẽ đi xem. Ban tổ chức có thể đối chiếu khi vào cổng.

## 2. Mã QR được khóa bằng mã PIN
Mã QR không hiện sẵn. Bạn bấm "Xem vé" và nhập mã PIN 6 số, mã QR tự ẩn sau 60 giây.

## 3. Bán lại minh bạch
Nếu không đi được, bạn bán lại ngay trên OTICKET (khi sự kiện cho phép). Khi bán xong, vé cũ bị vô hiệu và người mua nhận vé mới mang tên họ.`,
    event: null },
  { slug: 'lich-concert-thang-toi', title: 'Lịch concert, lễ hội nổi bật trong những tuần tới', category: 'news', days: 1,
    excerpt: 'Đại nhạc hội Countdown, VietFest mùa xuân, The Midnight Kites trở lại Hà Nội và Sài Gòn.',
    body: `Mùa lễ hội cuối năm và đầu xuân đang tới với rất nhiều sự kiện trên OTICKET.

## Không thể bỏ lỡ
- Countdown 2027 – Đại nhạc hội Đón Năm Mới tại Công viên Skyline.
- VietFest 2027 – hai ngày lễ hội ngoài trời tại Hà Nội.
- The Midnight Kites: chặng Hà Nội và hai đêm diễn tại Sài Gòn.

## Sắp mở bán
- Hạ Vy Live Concert: Mùa Hoa Nở – thành viên Sóng Xanh Fan Club được mua sớm 48 giờ.
- Mộc Miên & Tây Bắc Folk: Gió Đại Ngàn.

Bấm "Quan tâm" trên trang sự kiện để lưu lại và không bỏ lỡ giờ mở bán.`,
    event: 'countdown-2027-dai-nhac-hoi' },
  { slug: 'the-thanh-vien-mua-ve-som', title: 'Thẻ thành viên: mua vé sớm trước giờ mở bán', category: 'deals', days: 3,
    excerpt: 'Có thẻ thành viên của nghệ sĩ hoặc ban tổ chức, bạn được mua vé trước mọi người.',
    body: `Concert lớn thường hết vé chỉ sau vài phút. Thẻ thành viên giúp bạn có "suất" mua sớm.

## Thẻ thành viên là gì?
Mỗi thẻ gắn với một nghệ sĩ hoặc một ban tổ chức, có thời hạn 6 hoặc 12 tháng.

## Mua sớm bao lâu?
Tùy thẻ: 24, 48 hoặc 72 giờ trước giờ mở bán chính thức. Khi tới giờ mua sớm, nút "Mua vé" trên trang sự kiện sẽ mở cho bạn.

## Cách tham gia
- Vào mục "Thẻ thành viên".
- Chọn thẻ, bấm "Tham gia ngay" và thanh toán.
- Thẻ có hiệu lực ngay, xem trong trang "Thẻ thành viên" của bạn.`,
    event: null },
  { slug: 'nhin-lai-vietfest-mua-thu-2026', title: 'Nhìn lại VietFest Mùa Thu 2026', category: 'recap', days: 30,
    excerpt: 'Hai ngày lễ hội, hàng nghìn khán giả và những khoảnh khắc đáng nhớ.',
    body: `VietFest Mùa Thu 2026 đã khép lại với rất nhiều kỷ niệm.

## Những điểm nhấn
- Echo Lane mở màn với bản hit quen thuộc, cả sân hát theo.
- Sao Băng Band hé lộ kế hoạch tái hợp.
- Khu ẩm thực và khu trò chơi luôn đông kín.

Hẹn gặp lại tại VietFest 2027 – Lễ hội âm nhạc mùa xuân.`,
    event: 'vietfest-2027-le-hoi-mua-xuan' },
  { slug: 'ban-lai-ve-tren-oticket', title: 'Không đi được concert? Bán lại vé ngay trên OTICKET', category: 'news', days: 8,
    excerpt: 'Bán lại an toàn, giá không vượt mức trần của ban tổ chức.',
    body: `Kế hoạch thay đổi là chuyện bình thường. Với các sự kiện cho phép, bạn có thể bán lại vé ngay trên OTICKET.

## Cách bán
- Vào "Vé của tôi", chọn vé, bấm "Bán lại" và nhập giá.
- Giá không vượt mức trần (ví dụ 100% hoặc 120% giá gốc).

## Khi có người mua
Vé cũ của bạn bị vô hiệu, người mua nhận vé mới mang tên họ. Không còn cảnh một vé bán cho nhiều người.`,
    event: 'the-midnight-kites-asia-tour-ha-noi' },
];

// ======================================================================
const NAMES = ['Nguyễn Minh Anh', 'Trần Gia Huy', 'Lê Thu Trang', 'Phạm Quốc Bảo', 'Võ Khánh Linh', 'Đặng Hoàng Nam'];
const rand = (n) => crypto.randomInt(n);
const code = (prefix) => `${prefix}-${crypto.randomBytes(6).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 8).padEnd(8, 'X')}`;

async function cleanup(conn, eventSlugs) {
  const [users] = await conn.query('SELECT id FROM users WHERE email LIKE ?', [DEMO_EMAIL_LIKE]);
  const uids = users.map((u) => u.id);
  const [evs] = await conn.query(
    'SELECT id, slug, parent_id FROM events WHERE slug IN (?) OR parent_id IN (SELECT id FROM (SELECT id FROM events WHERE slug IN (?)) t)', [eventSlugs, eventSlugs]);
  const eids = evs.map((e) => e.id);

  // Demo event that real users bought tickets for: keep it
  const keep = new Set();
  if (eids.length) {
    const [real] = await conn.query(
      `SELECT DISTINCT COALESCE(e.parent_id, e.id) AS root FROM orders o JOIN events e ON e.id = o.event_id
       WHERE o.event_id IN (?) ${uids.length ? 'AND o.user_id NOT IN (?)' : ''}`, uids.length ? [eids, uids] : [eids]);
    for (const r of real) keep.add(r.root);
  }

  if (uids.length) {
    await conn.query(
      `UPDATE order_items SET resale_listing_id = NULL WHERE resale_listing_id IN (SELECT id FROM resale_listings WHERE seller_id IN (?))`, [uids]);
    await conn.query('DELETE FROM resale_listings WHERE seller_id IN (?)', [uids]);
    await conn.query(
      `UPDATE event_seats evs JOIN tickets t ON t.event_id = evs.event_id AND t.seat_id = evs.seat_id
       SET evs.status = 'available', evs.held_by_order_id = NULL, evs.held_until = NULL WHERE t.user_id IN (?)`, [uids]);
    await conn.query('DELETE FROM tickets WHERE user_id IN (?)', [uids]);
    await conn.query('DELETE FROM orders WHERE user_id IN (?)', [uids]);
    await conn.query('DELETE FROM users WHERE id IN (?)', [uids]);
  }
  // Delete shows first, then root events; skip events being kept (and their shows)
  const childIds = evs.filter((e) => e.parent_id && !keep.has(e.parent_id)).map((e) => e.id);
  const rootIds = evs.filter((e) => !e.parent_id && !keep.has(e.id)).map((e) => e.id);
  if (childIds.length) await conn.query('DELETE FROM events WHERE id IN (?)', [childIds]);
  if (rootIds.length) await conn.query('DELETE FROM events WHERE id IN (?)', [rootIds]);
  const names = Object.values(NEW_VENUES).map((v) => v[0]);
  await conn.query('DELETE FROM venues WHERE name IN (?) AND id NOT IN (SELECT venue_id FROM events)', [names]);
  return { keptSlugs: new Set(evs.filter((e) => keep.has(e.id)).map((e) => e.slug)) };
}

async function cloneVenue(conn, key) {
  const [name, type, city, address] = NEW_VENUES[key];
  const [[existing]] = await conn.query('SELECT id FROM venues WHERE name = ?', [name]);
  if (existing) return existing.id; // still used by a kept event
  if (type === 'club') return buildClub(conn, name, city, address);
  const [[src]] = await conn.query('SELECT * FROM venues WHERE name = ?', [TEMPLATE[type]]);
  if (!src) throw new Error(`Không thấy địa điểm mẫu "${TEMPLATE[type]}" (chạy database/oticket_seed.sql trước)`);
  const [vr] = await conn.query(
    `INSERT INTO venues (name, venue_type, city, address_line, latitude, longitude, description, stage_config)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [name, type, city, address, src.latitude, src.longitude, `${src.description} (dữ liệu mẫu)`,
      typeof src.stage_config === 'string' ? src.stage_config : JSON.stringify(src.stage_config)]);
  const [sections] = await conn.query('SELECT * FROM venue_sections WHERE venue_id = ? ORDER BY sort_order', [src.id]);
  for (const s of sections) {
    const [sr] = await conn.query(
      'INSERT INTO venue_sections (venue_id, code, name, kind, layout, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      [vr.insertId, s.code, s.name, s.kind, s.layout == null ? null : JSON.stringify(s.layout), s.sort_order]);
    await conn.query(
      'INSERT INTO seats (section_id, row_label, seat_number, x, y, z) SELECT ?, row_label, seat_number, x, y, z FROM seats WHERE section_id = ?',
      [sr.insertId, s.id]);
  }
  return vr.insertId;
}

async function buildClub(conn, name, city, address) {
  const [vr] = await conn.query(
    `INSERT INTO venues (name, venue_type, city, address_line, latitude, longitude, description, stage_config)
     VALUES (?, 'club', ?, ?, 10.7760000, 106.7030000, ?, ?)`,
    [name, city, address, CLUB.description, JSON.stringify(CLUB.stage_config)]);
  for (const [i, [code, secName, kind, rows, cols, x0, y0, dx, dy, z0, dz]] of CLUB.sections.entries()) {
    const [sr] = await conn.query(
      'INSERT INTO venue_sections (venue_id, code, name, kind, sort_order) VALUES (?, ?, ?, ?, ?)', [vr.insertId, code, secName, kind, i + 1]);
    const values = [];
    for (let r = 0; r < rows; r += 1) {
      const row = kind === 'standing' ? `P${String(r + 1).padStart(2, '0')}` : String.fromCharCode(65 + r);
      for (let c = 0; c < cols; c += 1) values.push([sr.insertId, row, c + 1, +(x0 + c * dx).toFixed(2), +(y0 + r * dy).toFixed(2), +(z0 + r * dz).toFixed(2)]);
    }
    await conn.query('INSERT INTO seats (section_id, row_label, seat_number, x, y, z) VALUES ?', [values]);
  }
  return vr.insertId;
}

async function venueIds(conn) {
  const ids = {};
  for (const [k, name] of Object.entries(EXISTING_VENUES)) {
    const [[v]] = await conn.query('SELECT id, venue_type FROM venues WHERE name = ?', [name]);
    if (!v) throw new Error(`Không thấy địa điểm "${name}" (chạy database/oticket_seed.sql trước)`);
    ids[k] = { id: v.id, type: v.venue_type };
  }
  for (const k of Object.keys(NEW_VENUES)) ids[k] = { id: await cloneVenue(conn, k), type: NEW_VENUES[k][1] };
  return ids;
}

async function upsertPeople(conn) {
  for (const [slug, name, desc, verified] of ORGANIZERS) {
    await conn.query(
      `INSERT INTO organizers (slug, name, description, is_verified) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), is_verified = VALUES(is_verified)`,
      [slug, name, desc, verified]);
  }
  for (const [slug, name, genre, bio] of ARTISTS) {
    await conn.query(
      `INSERT INTO artists (slug, name, genre, bio) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), genre = VALUES(genre), bio = VALUES(bio)`, [slug, name, genre, bio]);
  }
  const [orgs] = await conn.query('SELECT id, slug FROM organizers');
  const [arts] = await conn.query('SELECT id, slug FROM artists');
  return { org: Object.fromEntries(orgs.map((o) => [o.slug, o.id])), art: Object.fromEntries(arts.map((a) => [a.slug, a.id])) };
}

// One show (or a single-show event): ticket tiers, zones, seats
async function fillShow(conn, eventId, ev, venueType) {
  const tierIds = [];
  for (const [i, [name, price, desc]] of ev.tiers.entries()) {
    const [r] = await conn.query(
      'INSERT INTO ticket_tiers (event_id, name, price, color, description, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
      [eventId, name, price, COLORS[i % COLORS.length], desc || null, i + 1]);
    tierIds.push(r.insertId);
  }
  const [sections] = await conn.query(
    'SELECT vs.id, vs.code, vs.kind FROM venue_sections vs JOIN events e ON e.venue_id = vs.venue_id WHERE e.id = ?', [eventId]);
  for (const [i, [secCode, zoneCode, zoneName, tierIdx]] of ZONES[venueType].entries()) {
    const sec = sections.find((s) => s.code === secCode);
    if (!sec) continue;
    const pattern = sec.kind === 'standing' ? '{zone} · {row}-{seat}' : '{zone} · Hàng {row} · Ghế {seat}';
    const assignment = sec.kind === 'seated' ? ev.assign?.[secCode] || 'pick' : 'pick';
    const tierId = tierIds[Math.min(tierIdx, tierIds.length - 1)];
    await conn.query(
      `INSERT INTO event_sections (event_id, section_id, tier_id, zone_code, zone_name, label_pattern, seat_assignment, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [eventId, sec.id, tierId, zoneCode, zoneName, pattern, assignment, i + 1]);
    await conn.query(
      `INSERT INTO event_seats (event_id, seat_id, tier_id, seat_label)
       SELECT ?, s.id, ?, REPLACE(REPLACE(REPLACE(?, '{zone}', ?), '{row}', s.row_label), '{seat}', s.seat_number)
       FROM seats s WHERE s.section_id = ?`, [eventId, tierId, pattern, zoneCode, sec.id]);
  }
  // Demo "sold out" event: mark every seat as sold (without orders)
  if (ev.soldOut) await conn.query(`UPDATE event_seats SET status = 'sold' WHERE event_id = ?`, [eventId]);
}

async function createEvents(conn, venues, people, keptSlugs) {
  const created = {};
  for (const ev of EVENTS) {
    if (keptSlugs.has(ev.slug)) { console.log(`  Giữ nguyên (đã có người mua thật): ${ev.slug}`); continue; }
    const v = venues[ev.venue];
    const days = ev.shows || [ev.start];
    const starts = days.map((d) => at(d, ev.time || '20:00'));
    const sale = ev.saleHours != null ? hoursFromNow(ev.saleHours) : at(ev.saleDays, '10:00');
    const status = ev.soldOut ? 'sold_out' : 'on_sale';
    const insert = (parentId, title, slug, start, end, extra) => conn.query(
      `INSERT INTO events (parent_id, title, slug, category, description, venue_id, organizer_id, starts_at, ends_at, doors_open_at,
         sale_starts_at, status, accent_color, is_featured, max_tickets_per_order, allow_resale, resale_max_price_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parentId, title, slug, ev.category, extra.desc, v.id, people.org[ev.org] ?? null, sqlDate(start), sqlDate(end),
        extra.doors ? sqlDate(addH(start, -1.5)) : null, sqlDate(sale), status, COLORS[rand(COLORS.length)],
        extra.featured, ev.max ?? 6, ev.resale ? 1 : 0, ev.resale || 100]);

    const single = starts.length === 1;
    const [pr] = await insert(null, ev.title, ev.slug, starts[0], addH(starts.at(-1), 4),
      { desc: ev.desc, doors: single, featured: ev.featured ? 1 : 0 });
    const rootId = pr.insertId;
    for (const [i, slug] of ev.artists.entries()) {
      if (people.art[slug]) await conn.query('INSERT INTO event_artists (event_id, artist_id, is_headliner, sort_order) VALUES (?, ?, ?, ?)', [rootId, people.art[slug], i === 0 ? 1 : 0, i + 1]);
    }
    const showIds = [];
    if (single) {
      await fillShow(conn, rootId, ev, v.type);
      showIds.push(rootId);
    } else {
      for (const [i, start] of starts.entries()) {
        const [cr] = await insert(rootId, `${ev.title} – Ngày ${i + 1}`, `${ev.slug}-ngay-${i + 1}`, start, addH(start, 5), { desc: null, doors: true, featured: 0 });
        await fillShow(conn, cr.insertId, ev, v.type);
        showIds.push(cr.insertId);
      }
    }
    created[ev.slug] = { rootId, showIds, ev };
  }
  return created;
}

// Demo sold tickets (for "Trending events") and resale tickets (for "Resale tickets")
async function demoSales(conn, created) {
  const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10); // random password: nobody can log in
  const uids = [];
  for (let i = 1; i <= NAMES.length; i += 1) {
    const [r] = await conn.query('INSERT INTO users (email, password_hash, full_name) VALUES (?, ?, ?)', [DEMO_EMAIL(i), hash, NAMES[i - 1]]);
    uids.push(r.insertId);
  }
  let tickets = 0;
  let listings = 0;
  for (const { showIds, ev } of Object.values(created)) {
    if (!ev.tickets) continue;
    let left = ev.tickets;
    while (left > 0) {
      const n = Math.min(left, 1 + rand(3));
      left -= n;
      const user = rand(uids.length);
      const eventId = showIds[rand(showIds.length)];
      const daysAgo = rand(25);
      const [seats] = await conn.query(
        `SELECT evs.seat_id, evs.seat_label, evs.tier_id, t.name AS tier_name, t.price, es.zone_name
         FROM event_seats evs JOIN seats s ON s.id = evs.seat_id JOIN ticket_tiers t ON t.id = evs.tier_id
         JOIN event_sections es ON es.event_id = evs.event_id AND es.section_id = s.section_id
         WHERE evs.event_id = ? AND evs.status = 'available' ORDER BY RAND() LIMIT ?`, [eventId, n]);
      if (!seats.length) break;
      const total = seats.reduce((a, s) => a + s.price, 0);
      const [o] = await conn.query(
        `INSERT INTO orders (order_code, user_id, event_id, kind, status, total_amount, holder_name, holder_dob, holder_id_number,
           holder_email, holder_phone, expires_at, created_at, paid_at)
         VALUES (?, ?, ?, 'primary', 'paid', ?, ?, '2000-01-01', ?, ?, NULL,
           NOW() - INTERVAL ? DAY, NOW() - INTERVAL ? DAY, NOW() - INTERVAL ? DAY)`,
        [code('OT'), uids[user], eventId, total, NAMES[user], encryptId(String(100000000000 + rand(899999999999))), DEMO_EMAIL(user + 1), daysAgo, daysAgo, daysAgo]);
      await conn.query(
        `INSERT INTO payments (order_id, method, status, amount, provider_ref, completed_at) VALUES (?, 'bank_transfer', 'succeeded', ?, ?, NOW() - INTERVAL ? DAY)`,
        [o.insertId, total, `SIM-DEMO${o.insertId}`, daysAgo]);
      for (const s of seats) {
        const [oi] = await conn.query(
          'INSERT INTO order_items (order_id, seat_id, tier_id, unit_price, tier_name, zone_name, seat_label) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [o.insertId, s.seat_id, s.tier_id, s.price, s.tier_name, s.zone_name, s.seat_label]);
        await conn.query(`UPDATE event_seats SET status = 'sold' WHERE event_id = ? AND seat_id = ?`, [eventId, s.seat_id]);
        const [t] = await conn.query(
          `INSERT INTO tickets (order_id, order_item_id, user_id, event_id, seat_id, code, holder_name, issued_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NOW() - INTERVAL ? DAY)`,
          [o.insertId, oi.insertId, uids[user], eventId, s.seat_id, crypto.randomBytes(16).toString('hex'), NAMES[user], daysAgo]);
        tickets += 1;
        // About 1/4 of the tickets of resale-enabled events are listed for resale
        if (ev.resale && rand(4) === 0) {
          const max = Math.floor((s.price * ev.resale) / 100 / 1000) * 1000;
          const price = Math.max(10000, Math.floor((s.price * (85 + rand(20))) / 100 / 1000) * 1000);
          await conn.query(
            "INSERT INTO resale_listings (ticket_id, seller_id, event_id, price, status) VALUES (?, ?, ?, ?, 'active')",
            [t.insertId, uids[user], eventId, Math.min(price, max)]);
          listings += 1;
        }
      }
    }
  }
  return { tickets, listings };
}

async function upsertPlans(conn, people) {
  for (const [i, p] of PLANS.entries()) {
    await conn.query(
      `INSERT INTO membership_plans (slug, name, owner_name, organizer_id, artist_id, description, benefits, price, duration_months,
         presale_hours, color, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), owner_name = VALUES(owner_name), organizer_id = VALUES(organizer_id),
         artist_id = VALUES(artist_id), description = VALUES(description), benefits = VALUES(benefits), price = VALUES(price),
         duration_months = VALUES(duration_months), presale_hours = VALUES(presale_hours), color = VALUES(color), sort_order = VALUES(sort_order)`,
      [p.slug, p.name, p.owner, p.org ? people.org[p.org] : null, p.artist ? people.art[p.artist] : null, p.desc,
        JSON.stringify(p.benefits), p.price, p.months, p.presale, p.color, i + 1]);
  }
}

async function upsertPosts(conn) {
  for (const p of POSTS) {
    const [[e]] = p.event ? await conn.query('SELECT id FROM events WHERE slug = ?', [p.event]) : [[null]];
    await conn.query(
      `INSERT INTO blog_posts (slug, title, category, excerpt, body, event_id, status, published_at)
       VALUES (?, ?, ?, ?, ?, ?, 'published', NOW() - INTERVAL ? DAY)
       ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), excerpt = VALUES(excerpt), body = VALUES(body),
         event_id = VALUES(event_id), status = 'published', published_at = VALUES(published_at)`,
      [p.slug, p.title, p.category, p.excerpt, p.body, e?.id ?? null, p.days]);
  }
}

async function main() {
  await migrate();
  const slugs = EVENTS.map((e) => e.slug);
  const result = await withTx(async (conn) => {
    const { keptSlugs } = await cleanup(conn, slugs);
    const people = await upsertPeople(conn);
    const venues = await venueIds(conn);
    const created = await createEvents(conn, venues, people, keptSlugs);
    const sales = await demoSales(conn, created);
    await upsertPlans(conn, people);
    await upsertPosts(conn);
    return { events: Object.keys(created).length, ...sales };
  });
  console.log(`Đã tạo ${result.events} sự kiện mẫu, ${result.tickets} vé đã bán, ${result.listings} vé đang bán lại,`);
  console.log(`${PLANS.length} gói thẻ thành viên, ${POSTS.length} bài blog.`);
  await pool.end();
}

main().catch(async (err) => {
  console.error('Lỗi:', err.message);
  await pool.end();
  process.exit(1);
});
