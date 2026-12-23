SET NAMES utf8mb4;
USE oticket;

CREATE TABLE _nums (n INT PRIMARY KEY);
INSERT INTO _nums
SELECT a.d + 10 * b.d + 100 * c.d + 1
FROM (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) a,
     (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) b,
     (SELECT 0 d UNION ALL SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
      UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8 UNION ALL SELECT 9) c;

-- ---------- Venues (3 different layout styles) ----------
INSERT INTO venues (id, name, venue_type, city, address_line, latitude, longitude, description, stage_config) VALUES
 (1, 'Nhà thi đấu Aurora', 'arena', 'TP. Hồ Chí Minh', '[Địa chỉ mẫu]', 10.7800000, 106.6900000,
  'Nhà thi đấu trong nhà, sàn đứng phía trước sân khấu và khán đài bao quanh.',
  '{"stage":{"width":24,"depth":10,"height":1.6},"screen":{"width":16,"height":6},"lighting":"arena"}'),
 (2, 'Nhà hát Lumière', 'theater', 'TP. Hồ Chí Minh', '[Địa chỉ mẫu]', 10.7700000, 106.7000000,
  'Nhà hát cổ điển với tầng ghế chính và ban công.',
  '{"stage":{"width":14,"depth":8,"height":1.2},"screen":null,"lighting":"theater"}'),
 (3, 'Công viên Skyline', 'outdoor', 'TP. Hồ Chí Minh', '[Địa chỉ mẫu]', 10.7300000, 106.7200000,
  'Sân khấu ngoài trời với cánh đồng đứng rộng và khu VIP có mái.',
  '{"stage":{"width":30,"depth":12,"height":2.2},"screen":{"width":20,"height":8},"lighting":"festival"}');

INSERT INTO venue_sections (id, venue_id, code, name, kind, sort_order) VALUES
 (11, 1, 'FLOOR-PIT', 'Sàn đứng sát sân khấu', 'standing', 1),
 (12, 1, 'FLOOR',     'Sàn đứng',              'standing', 2),
 (13, 1, 'LOW-L',     'Khán đài trái',         'seated',   3),
 (14, 1, 'LOW-R',     'Khán đài phải',         'seated',   4),
 (15, 1, 'LOW-C',     'Khán đài giữa phía sau','seated',   5),
 (21, 2, 'STALLS-F',  'Tầng chính phía trước', 'seated',   1),
 (22, 2, 'STALLS-R',  'Tầng chính phía sau',   'seated',   2),
 (23, 2, 'BALCONY',   'Ban công',              'seated',   3),
 (31, 3, 'FIELD-F',   'Cánh đồng phía trước',  'standing', 1),
 (32, 3, 'FIELD-B',   'Cánh đồng phía sau',    'standing', 2),
 (33, 3, 'VIP-DECK',  'Khu VIP có mái',        'seated',   3);

-- ---------- Generate seats in rectangular blocks ----------
-- x = x0 + (column - middle) * dx ; y = y0 + (row - 1) * dy ; z = z0 + (row - 1) * dz
-- "seated" sections: rows are labeled A, B, C... "standing" sections: P01, P02...

-- Aurora: standing area next to the stage (4 rows x 24)
SET @s = 11, @x0 = 0,   @y0 = 4,    @rows = 4,  @cols = 24, @dx = 0.6,  @dy = 0.7, @z0 = 0,   @dz = 0;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CONCAT('P', LPAD(r.n, 2, '0')), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

-- Aurora: standing floor (16 rows x 30)
SET @s = 12, @x0 = 0,   @y0 = 7.5,  @rows = 16, @cols = 30, @dx = 0.6,  @dy = 0.7, @z0 = 0,   @dz = 0;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CONCAT('P', LPAD(r.n, 2, '0')), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

-- Aurora: left and right stands (8 rows x 12), rear center stand (10 rows x 30)
SET @s = 13, @x0 = -22, @y0 = 8,    @rows = 8,  @cols = 12, @dx = 0.55, @dy = 0.9, @z0 = 1.0, @dz = 0.4;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 14, @x0 = 22,  @y0 = 8,    @rows = 8,  @cols = 12, @dx = 0.55, @dy = 0.9, @z0 = 1.0, @dz = 0.4;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 15, @x0 = 0,   @y0 = 32,   @rows = 10, @cols = 30, @dx = 0.55, @dy = 0.9, @z0 = 1.2, @dz = 0.45;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

-- Lumière: front stalls (6 x 20), rear stalls (8 x 22), balcony (6 x 24, 4 m high)
SET @s = 21, @x0 = 0,   @y0 = 5,    @rows = 6,  @cols = 20, @dx = 0.6,  @dy = 1.0, @z0 = 0,   @dz = 0.1;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 22, @x0 = 0,   @y0 = 12,   @rows = 8,  @cols = 22, @dx = 0.6,  @dy = 1.0, @z0 = 0.6, @dz = 0.15;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 23, @x0 = 0,   @y0 = 22,   @rows = 6,  @cols = 24, @dx = 0.6,  @dy = 1.0, @z0 = 4.0, @dz = 0.5;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

-- Skyline: front field (10 x 36), rear field (12 x 40), VIP area (4 x 24)
SET @s = 31, @x0 = 0,   @y0 = 5,    @rows = 10, @cols = 36, @dx = 0.6,  @dy = 0.7, @z0 = 0,   @dz = 0;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CONCAT('P', LPAD(r.n, 2, '0')), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 32, @x0 = 0,   @y0 = 14,   @rows = 12, @cols = 40, @dx = 0.6,  @dy = 0.7, @z0 = 0,   @dz = 0;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CONCAT('P', LPAD(r.n, 2, '0')), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

SET @s = 33, @x0 = 0,   @y0 = 28,   @rows = 4,  @cols = 24, @dx = 0.7,  @dy = 1.1, @z0 = 1.5, @dz = 0.3;
INSERT INTO seats (section_id, row_label, seat_number, x, y, z)
SELECT @s, CHAR(64 + r.n), c.n, @x0 + (c.n - (@cols + 1) / 2) * @dx, @y0 + (r.n - 1) * @dy, @z0 + (r.n - 1) * @dz
FROM _nums r JOIN _nums c ON r.n <= @rows AND c.n <= @cols;

DROP TABLE _nums;

-- ---------- Fictional artists ----------
INSERT INTO artists (id, name, slug, genre, bio) VALUES
 (1, 'Aurora Wave',        'aurora-wave',        'EDM',       'Bộ đôi nhạc điện tử với những màn trình diễn ánh sáng rực rỡ.'),
 (2, 'Mây Đêm',            'may-dem',            'Indie',     'Ca sĩ - nhạc sĩ indie với giọng hát mộc mạc và lời ca đậm chất thơ.'),
 (3, 'Phố Cũ Band',        'pho-cu-band',        'Rock',      'Ban nhạc rock năng lượng cao đến từ những con phố cũ.'),
 (4, 'Gió Thép',           'gio-thep',           'Rock',      'Nhóm nhạc rock nặng với những màn biểu diễn bùng nổ.'),
 (5, 'Luna Veil',          'luna-veil',          'Pop',       'Nữ ca sĩ pop với giai điệu bắt tai và vũ đạo cuốn hút.'),
 (6, 'Dàn nhạc Lumière',   'dan-nhac-lumiere',   'Cổ điển',   'Dàn nhạc giao hưởng chuyên biểu diễn tại nhà hát.');

-- ---------- Events (6 events, event 6 is a draft and not shown yet) ----------
-- allow_resale: events 1, 3, 5 allow ticket resale (event 3 allows up to 120% of the original price)
INSERT INTO events (id, title, slug, category, description, venue_id, starts_at, doors_open_at, sale_starts_at, status, accent_color, is_featured, allow_resale, resale_max_price_pct) VALUES
 (1, 'Neon Nights 2027',      'neon-nights-2027',      'edm',       'Đêm nhạc điện tử với sân khấu ánh sáng và màn hình LED khổng lồ.',  1, '2027-03-20 19:30:00', '2027-03-20 18:00:00', '2026-12-01 10:00:00', 'on_sale', '#FA0980', 1, 1, 100),
 (2, 'Đêm Nhạc Mây',          'dem-nhac-may',          'indie',     'Đêm acoustic ấm áp trong không gian nhà hát cổ điển.',               2, '2027-02-14 20:00:00', '2027-02-14 19:00:00', '2026-12-01 10:00:00', 'on_sale', '#8B5CF6', 0, 0, 100),
 (3, 'Phố Cũ Rock Fest',      'pho-cu-rock-fest',      'festival',  'Lễ hội rock ngoài trời với hai ban nhạc đình đám.',                  3, '2027-04-10 16:00:00', '2027-04-10 14:30:00', '2026-12-05 10:00:00', 'on_sale', '#F97316', 1, 1, 120),
 (4, 'Dạ Khúc Giao Hưởng',    'da-khuc-giao-huong',    'classical', 'Buổi hòa nhạc giao hưởng với những tác phẩm kinh điển.',             2, '2027-03-05 19:30:00', '2027-03-05 18:45:00', '2026-12-10 10:00:00', 'on_sale', '#EAB308', 0, 0, 100),
 (5, 'Aurora Pop Night',      'aurora-pop-night',      'pop',       'Đêm nhạc pop với vũ đạo và hiệu ứng sân khấu hiện đại.',             1, '2027-05-01 20:00:00', '2027-05-01 18:30:00', '2026-12-15 10:00:00', 'on_sale', '#EC4899', 0, 1, 100),
 (6, 'Skyline Summer Beats',  'skyline-summer-beats',  'edm',       'Sự kiện đang được chuẩn bị, chưa mở bán.',                            3, '2027-07-18 17:00:00', NULL,                  '2027-03-01 10:00:00', 'draft',   '#06B6D4', 0, 0, 100);

INSERT INTO organizers (id, slug, name, description, is_verified) VALUES
 (1, 'aurora-live', 'Aurora Live', 'Đơn vị tổ chức hư cấu dùng cho dữ liệu mẫu của OTICKET.', 1);
UPDATE events SET organizer_id = 1 WHERE id > 0; -- "WHERE id" so Workbench (safe update mode) does not block it

INSERT INTO event_artists (event_id, artist_id, is_headliner, sort_order) VALUES
 (1, 1, 1, 1), (2, 2, 1, 1), (3, 3, 1, 1), (3, 4, 0, 2), (4, 6, 1, 1), (5, 5, 1, 1), (5, 1, 0, 2), (6, 1, 1, 1);

-- ---------- Ticket tiers: each event sets its own names and prices ----------
INSERT INTO ticket_tiers (id, event_id, name, price, color, description, sort_order) VALUES
 (11, 1, 'Pit VIP',          2500000, '#FA0980', 'Đứng sát sân khấu, lối vào riêng.',          1),
 (12, 1, 'Floor',            1200000, '#F97316', 'Khu sàn đứng phía sau Pit.',                  2),
 (13, 1, 'CAT 1',            1800000, '#8B5CF6', 'Khán đài hai bên, tầm nhìn rộng.',            3),
 (14, 1, 'CAT 2',             900000, '#06B6D4', 'Khán đài phía sau.',                          4),
 (21, 2, 'Hạng Vàng',         850000, '#EAB308', 'Tầng chính phía trước.',                      1),
 (22, 2, 'Hạng Bạc',          550000, '#9CA3AF', 'Tầng chính phía sau.',                        2),
 (23, 2, 'Ban công',          350000, '#8B5CF6', 'Nhìn toàn cảnh sân khấu từ trên cao.',        3),
 (31, 3, 'VIP Deck',         2000000, '#FA0980', 'Ghế ngồi có mái che, quầy phục vụ riêng.',    1),
 (32, 3, 'Standing Front',    900000, '#F97316', 'Đứng khu phía trước.',                        2),
 (33, 3, 'Standing General',  450000, '#06B6D4', 'Đứng khu phía sau.',                          3),
 (41, 4, 'Hạng Nhất',        1200000, '#EAB308', 'Hàng ghế đẹp nhất tầng chính.',               1),
 (42, 4, 'Hạng Nhì',          800000, '#9CA3AF', 'Tầng chính phía sau.',                        2),
 (43, 4, 'Hạng Ba',           400000, '#8B5CF6', 'Ban công.',                                   3),
 (51, 5, 'Standing',         1000000, '#FA0980', 'Toàn bộ khu sàn đứng.',                       1),
 (52, 5, 'Khán đài A',       1500000, '#EC4899', 'Khán đài hai bên.',                           2),
 (53, 5, 'Khán đài B',        700000, '#06B6D4', 'Khán đài phía sau.',                          3);

-- ---------- Which zone belongs to which tier, and each event's own ZONE NAMES / SEAT NAMING ----------
-- Same Aurora arena, but event 1 calls them "Stand A/B/C" and event 5 calls them "Zone 1/2/3".
-- label_pattern: {zone} = zone code, {row} = row, {seat} = seat number
INSERT INTO event_sections (event_id, section_id, tier_id, zone_code, zone_name, label_pattern, sort_order) VALUES
 (1, 11, 11, 'PIT', 'Pit VIP',        '{zone} · {row}-{seat}',            1),
 (1, 12, 12, 'FLR', 'Floor',          '{zone} · {row}-{seat}',            2),
 (1, 13, 13, 'A',   'Khán đài A',     '{zone}-{row}{seat}',               3),
 (1, 14, 13, 'B',   'Khán đài B',     '{zone}-{row}{seat}',               4),
 (1, 15, 14, 'C',   'Khán đài C',     '{zone}-{row}{seat}',               5),
 (2, 21, 21, 'V',   'Khu Vàng',       '{zone}-{row}{seat}',               1),
 (2, 22, 22, 'B',   'Khu Bạc',        '{zone}-{row}{seat}',               2),
 (2, 23, 23, 'BC',  'Ban công',       '{zone}-{row}{seat}',               3),
 (3, 33, 31, 'VIP', 'VIP Deck',       '{zone}-{row}{seat}',               1),
 (3, 31, 32, 'F1',  'Field 1',        '{zone} · {row}-{seat}',            2),
 (3, 32, 33, 'F2',  'Field 2',        '{zone} · {row}-{seat}',            3),
 (4, 21, 41, 'ORC', 'Orchestra',      '{zone} · Hàng {row} - Ghế {seat}',          1),
 (4, 22, 42, 'PAR', 'Parterre',       '{zone} · Hàng {row} - Ghế {seat}',          2),
 (4, 23, 43, 'BAL', 'Balcon',         '{zone} · Hàng {row} - Ghế {seat}',          3),
 (5, 11, 51, 'PLT', 'Platinum Zone',  '{zone} · {row}-{seat}',            1),
 (5, 12, 51, 'STD', 'Standing Zone',  '{zone} · {row}-{seat}',            2),
 (5, 13, 52, 'Z1',  'Zone 1',         '{zone} · Hàng {row} · Ghế {seat}', 3),
 (5, 14, 52, 'Z2',  'Zone 2',         '{zone} · Hàng {row} · Ghế {seat}', 4),
 (5, 15, 53, 'Z3',  'Zone 3',         '{zone} · Hàng {row} · Ghế {seat}', 5);

-- ---------- Create statuses and SEAT LABELS for events on sale ----------
INSERT INTO event_seats (event_id, seat_id, tier_id, seat_label)
SELECT es.event_id, s.id, es.tier_id,
       REPLACE(REPLACE(REPLACE(es.label_pattern, '{zone}', es.zone_code), '{row}', s.row_label), '{seat}', s.seat_number)
FROM event_sections es
JOIN seats s ON s.section_id = es.section_id;
