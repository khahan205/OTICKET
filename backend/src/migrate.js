import { pool } from './db.js';
import { encryptId, isEncrypted } from './idcrypt.js';

// Automatically upgrades an old database to the new structure every time the backend starts.
// Each step checks whether it is already done, so running it any number of times is safe.
// A database freshly created from oticket_schema.sql already has everything, so the steps below are skipped.

async function columnType(table, column) {
  const [rows] = await pool.query(
    `SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, column]);
  return rows[0]?.type ?? null;
}

async function tableExists(table) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [table]);
  return rows.length > 0;
}

// New tables (identical to database/oticket_schema.sql)
const MEMBERSHIP_PLANS_SQL = `CREATE TABLE membership_plans (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug            VARCHAR(120) NOT NULL UNIQUE,
  name            VARCHAR(120) NOT NULL,
  owner_name      VARCHAR(120) NOT NULL,
  organizer_id    INT UNSIGNED NULL,
  artist_id       INT UNSIGNED NULL,
  description     TEXT NULL,
  benefits        JSON NULL,
  price           INT UNSIGNED NOT NULL,
  duration_months TINYINT UNSIGNED NOT NULL DEFAULT 12,
  presale_hours   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  cover_url       VARCHAR(500) NULL,
  color           VARCHAR(9) NOT NULL DEFAULT '#FA0980',
  is_active       TINYINT(1) NOT NULL DEFAULT 1,
  sort_order      SMALLINT NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mp_organizer FOREIGN KEY (organizer_id) REFERENCES organizers(id) ON DELETE SET NULL,
  CONSTRAINT fk_mp_artist    FOREIGN KEY (artist_id)    REFERENCES artists(id)    ON DELETE SET NULL
) ENGINE=InnoDB`;
const MEMBERSHIPS_SQL = `CREATE TABLE memberships (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  plan_id     INT UNSIGNED NOT NULL,
  member_code CHAR(10) NOT NULL UNIQUE,
  started_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at  DATETIME NOT NULL,
  UNIQUE KEY uq_member (user_id, plan_id),
  CONSTRAINT fk_ms_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ms_plan FOREIGN KEY (plan_id) REFERENCES membership_plans(id) ON DELETE CASCADE
) ENGINE=InnoDB`;
const MEMBERSHIP_PAYMENTS_SQL = `CREATE TABLE membership_payments (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  membership_id BIGINT UNSIGNED NOT NULL,
  amount        INT UNSIGNED NOT NULL,
  months        TINYINT UNSIGNED NOT NULL,
  method        ENUM('card','ewallet','bank_transfer') NOT NULL,
  provider_ref  VARCHAR(40) NOT NULL,
  paid_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mpay_membership FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE CASCADE
) ENGINE=InnoDB`;
const BLOG_POSTS_SQL = `CREATE TABLE blog_posts (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug         VARCHAR(160) NOT NULL UNIQUE,
  title        VARCHAR(200) NOT NULL,
  category     ENUM('news','tips','deals','recap') NOT NULL DEFAULT 'news',
  excerpt      VARCHAR(400) NULL,
  body         MEDIUMTEXT NOT NULL,
  cover_url    VARCHAR(500) NULL,
  event_id     INT UNSIGNED NULL,
  author       VARCHAR(100) NOT NULL DEFAULT 'OTICKET',
  status       ENUM('draft','published') NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_blog_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
  INDEX idx_blog_pub (status, published_at)
) ENGINE=InnoDB`;

const STEPS = [
  {
    name: 'mã PIN xem vé (users.ticket_pin_hash)',
    needed: async () => !(await columnType('users', 'ticket_pin_hash')),
    sql: ['ALTER TABLE users ADD COLUMN ticket_pin_hash VARCHAR(255) NULL AFTER password_hash'],
  },
  {
    name: 'cho phép bán lại vé theo sự kiện (events.allow_resale)',
    needed: async () => !(await columnType('events', 'allow_resale')),
    sql: [
      `ALTER TABLE events
         ADD COLUMN allow_resale TINYINT(1) NOT NULL DEFAULT 0 AFTER max_tickets_per_order,
         ADD COLUMN resale_max_price_pct SMALLINT UNSIGNED NOT NULL DEFAULT 100 AFTER allow_resale,
         ADD CONSTRAINT chk_event_resale_pct CHECK (resale_max_price_pct BETWEEN 1 AND 300)`,
      // Demo data: enable resale for 3 events to try it out
      `UPDATE events SET allow_resale = 1 WHERE slug IN ('neon-nights-2027', 'pho-cu-rock-fest', 'aurora-pop-night')`,
      `UPDATE events SET resale_max_price_pct = 120 WHERE slug = 'pho-cu-rock-fest'`,
    ],
  },
  {
    name: 'loại đơn hàng và thông tin người nhận vé (orders)',
    needed: async () => !(await columnType('orders', 'holder_name')),
    sql: [
      `ALTER TABLE orders
         ADD COLUMN kind ENUM('primary','resale') NOT NULL DEFAULT 'primary' AFTER event_id,
         ADD COLUMN holder_name VARCHAR(100) NULL AFTER total_amount,
         ADD COLUMN holder_dob DATE NULL AFTER holder_name,
         ADD COLUMN holder_id_number CHAR(12) NULL AFTER holder_dob,
         ADD COLUMN holder_email VARCHAR(255) NULL AFTER holder_id_number,
         ADD COLUMN holder_phone VARCHAR(20) NULL AFTER holder_email`,
    ],
  },
  {
    name: 'chủ sở hữu vé (tickets.holder_name)',
    needed: async () => !(await columnType('tickets', 'holder_name')),
    sql: [
      `ALTER TABLE tickets
         ADD COLUMN holder_name VARCHAR(100) NULL AFTER code,
         ADD COLUMN holder_id_number CHAR(12) NULL AFTER holder_name`,
    ],
  },
  {
    name: "trạng thái vé 'resold' (đã bán lại)",
    needed: async () => !(await columnType('tickets', 'status'))?.includes("'resold'"),
    sql: [`ALTER TABLE tickets MODIFY status ENUM('valid','used','cancelled','resold') NOT NULL DEFAULT 'valid'`],
  },
  {
    name: 'bảng rao bán lại vé (resale_listings)',
    needed: async () => !(await tableExists('resale_listings')),
    sql: [
      `CREATE TABLE resale_listings (
         id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
         ticket_id         BIGINT UNSIGNED NOT NULL,
         seller_id         BIGINT UNSIGNED NOT NULL,
         event_id          INT UNSIGNED NOT NULL,
         price             INT UNSIGNED NOT NULL,
         status            ENUM('active','held','sold','cancelled') NOT NULL DEFAULT 'active',
         held_by_order_id  BIGINT UNSIGNED NULL,
         held_until        DATETIME NULL,
         created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
         sold_at           DATETIME NULL,
         CONSTRAINT fk_rl_ticket FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
         CONSTRAINT fk_rl_seller FOREIGN KEY (seller_id) REFERENCES users(id),
         CONSTRAINT fk_rl_event  FOREIGN KEY (event_id)  REFERENCES events(id) ON DELETE CASCADE,
         CONSTRAINT fk_rl_order  FOREIGN KEY (held_by_order_id) REFERENCES orders(id) ON DELETE SET NULL,
         CONSTRAINT chk_rl_price CHECK (price > 0),
         INDEX idx_rl_event (event_id, status),
         INDEX idx_rl_ticket (ticket_id, status)
       ) ENGINE=InnoDB`,
    ],
  },
  {
    name: 'liên kết đơn hàng với vé bán lại (order_items.resale_listing_id)',
    needed: async () => !(await columnType('order_items', 'resale_listing_id')),
    sql: [
      `ALTER TABLE order_items
         ADD COLUMN resale_listing_id BIGINT UNSIGNED NULL AFTER seat_label,
         ADD CONSTRAINT fk_oi_listing FOREIGN KEY (resale_listing_id) REFERENCES resale_listings(id)`,
    ],
  },
  {
    name: 'ban tổ chức (organizers)',
    needed: async () => !(await tableExists('organizers')),
    sql: [
      `CREATE TABLE organizers (
         id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
         slug         VARCHAR(100) NOT NULL UNIQUE,
         name         VARCHAR(150) NOT NULL,
         logo_url     VARCHAR(500) NULL,
         description  TEXT NULL,
         is_verified  TINYINT(1) NOT NULL DEFAULT 0,
         created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
       ) ENGINE=InnoDB`,
      // Fictional organizers for the existing demo events
      `INSERT INTO organizers (slug, name, description, is_verified) VALUES
         ('aurora-live', 'Aurora Live', 'Đơn vị tổ chức hư cấu dùng cho dữ liệu mẫu của OTICKET.', 1)`,
    ],
  },
  {
    name: 'suất diễn, ban tổ chức, sân khấu riêng của sự kiện (events.parent_id, organizer_id, stage_layout...)',
    needed: async () => !(await columnType('events', 'parent_id')),
    sql: [
      `ALTER TABLE events
         ADD COLUMN parent_id INT UNSIGNED NULL AFTER id,
         ADD COLUMN organizer_id INT UNSIGNED NULL AFTER venue_id,
         ADD COLUMN ends_at DATETIME NULL AFTER starts_at,
         ADD COLUMN stage_layout JSON NULL AFTER accent_color,
         ADD COLUMN intro_images JSON NULL AFTER description,
         ADD CONSTRAINT fk_event_parent FOREIGN KEY (parent_id) REFERENCES events(id) ON DELETE CASCADE,
         ADD CONSTRAINT fk_event_organizer FOREIGN KEY (organizer_id) REFERENCES organizers(id) ON DELETE SET NULL,
         ADD INDEX idx_event_parent (parent_id)`,
      `UPDATE events SET organizer_id = (SELECT id FROM organizers WHERE slug = 'aurora-live') WHERE organizer_id IS NULL`,
    ],
  },
  {
    name: 'hình dạng thật của từng khu (venue_sections.layout)',
    needed: async () => !(await columnType('venue_sections', 'layout')),
    sql: ['ALTER TABLE venue_sections ADD COLUMN layout JSON NULL AFTER kind'],
  },
  {
    name: 'cách xếp ghế của từng khu (event_sections.seat_assignment)',
    needed: async () => !(await columnType('event_sections', 'seat_assignment')),
    sql: [`ALTER TABLE event_sections ADD COLUMN seat_assignment ENUM('pick','random','payment_order') NOT NULL DEFAULT 'pick' AFTER label_pattern`],
  },
  {
    name: 'thẻ thành viên (membership_plans, memberships, membership_payments)',
    needed: async () => !(await tableExists('membership_plans')),
    sql: [MEMBERSHIP_PLANS_SQL, MEMBERSHIPS_SQL, MEMBERSHIP_PAYMENTS_SQL],
  },
  {
    name: 'blog (blog_posts)',
    needed: async () => !(await tableExists('blog_posts')),
    sql: [BLOG_POSTS_SQL],
  },
  {
    name: 'mở rộng cột CCCD để lưu dạng mã hóa (orders/tickets.holder_id_number)',
    needed: async () => (await columnType('orders', 'holder_id_number')) === 'char(12)',
    sql: [
      'ALTER TABLE orders MODIFY holder_id_number VARCHAR(120) NULL',
      'ALTER TABLE tickets MODIFY holder_id_number VARCHAR(120) NULL',
    ],
  },
  {
    name: 'mã hóa các số CCCD cũ đang lưu dạng chữ thường',
    needed: async () => {
      const [[a]] = await pool.query("SELECT COUNT(*) AS n FROM orders WHERE holder_id_number IS NOT NULL AND holder_id_number NOT LIKE 'v1:%'");
      const [[b]] = await pool.query("SELECT COUNT(*) AS n FROM tickets WHERE holder_id_number IS NOT NULL AND holder_id_number NOT LIKE 'v1:%'");
      return a.n + b.n > 0;
    },
    sql: [],
    run: async () => {
      for (const table of ['orders', 'tickets']) {
        const [rows] = await pool.query(
          `SELECT id, holder_id_number AS v FROM ${table} WHERE holder_id_number IS NOT NULL AND holder_id_number NOT LIKE 'v1:%'`);
        for (const r of rows) {
          if (!isEncrypted(r.v)) await pool.query(`UPDATE ${table} SET holder_id_number = ? WHERE id = ?`, [encryptId(r.v), r.id]);
        }
      }
    },
  },
  {
    name: "vai trò nhân viên soát vé (users.role 'staff')",
    needed: async () => !(await columnType('users', 'role')).includes("'staff'"),
    sql: [`ALTER TABLE users MODIFY role ENUM('customer','staff','admin') NOT NULL DEFAULT 'customer'`],
  },
  {
    name: 'người soát vé (tickets.checked_in_by)',
    needed: async () => !(await columnType('tickets', 'checked_in_by')),
    sql: ['ALTER TABLE tickets ADD COLUMN checked_in_by BIGINT UNSIGNED NULL AFTER checked_in_at'],
  },
  {
    name: "cổng thanh toán VNPay (payments.method 'vnpay')",
    needed: async () => !(await columnType('payments', 'method')).includes("'vnpay'"),
    sql: [`ALTER TABLE payments MODIFY method ENUM('card','ewallet','bank_transfer','vnpay') NOT NULL`],
  },
  {
    name: 'cài đặt chung của trang (site_settings)',
    needed: async () => !(await tableExists('site_settings')),
    sql: [
      `CREATE TABLE site_settings (
         name        VARCHAR(50) PRIMARY KEY,
         value       VARCHAR(255) NOT NULL,
         updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
       ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ],
  },
  {
    name: 'vé khu đứng không đánh số chỗ (order_items.seat_label)',
    needed: async () => {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM order_items oi JOIN seats s ON s.id = oi.seat_id JOIN venue_sections vs ON vs.id = s.section_id
         WHERE vs.kind = 'standing' AND oi.seat_label <> CONCAT(oi.zone_name, ' · Vé đứng')`);
      return r.n > 0;
    },
    sql: [
      `UPDATE order_items oi JOIN seats s ON s.id = oi.seat_id JOIN venue_sections vs ON vs.id = s.section_id
       SET oi.seat_label = CONCAT(oi.zone_name, ' · Vé đứng') WHERE vs.kind = 'standing'`,
    ],
  },
  // One-time data changes (marked in site_settings so an admin can still switch zones back to "pick" later):
  // seated zones of these concerts sell by quantity, seats assigned by payment order
  quantityOnlyStep('atvncg-seating', 'anh-trai-vuot-ngan-chong-gai-2026-day-%', 'Anh Trai Vượt Ngàn Chông Gai'),
  quantityOnlyStep('giua-mot-van-seating', 'giua-mot-van-tour-mo-rong%', 'Giữa Một Vạn Tour'),
  {
    // 3D stage rebuilt from the organizer's renders (frontend/src/lib/volcanoStage.js); seats and tickets are untouched
    name: 'Anh Trai Vượt Ngàn Chông Gai: sân khấu 3D theo bản dựng của ban tổ chức',
    needed: async () => {
      const [[r]] = await pool.query("SELECT COUNT(*) AS n FROM site_settings WHERE name = 'once:atvncg-stage'");
      return r.n === 0;
    },
    sql: [
      `UPDATE events SET stage_layout = JSON_SET(stage_layout, '$.set', 'volcano')
       WHERE slug LIKE 'anh-trai-vuot-ngan-chong-gai-2026-day-%' AND stage_layout IS NOT NULL`,
      "INSERT INTO site_settings (name, value) VALUES ('once:atvncg-stage', 'done')",
    ],
  },
  {
    // Zone names fixed everywhere they are stored, bought tickets included. venue_sections goes last: it is what
    // `needed` checks, so an interrupted run starts over.
    name: 'Anh Trai Vượt Ngàn Chông Gai: sửa tên khu Làm Mạnh, Vinh Quy',
    needed: async () => {
      const [[r]] = await pool.query(
        "SELECT COUNT(*) AS n FROM venue_sections WHERE BINARY name LIKE BINARY 'Lâm Mạnh%' OR BINARY name LIKE BINARY 'Vĩnh Quy%'");
      return r.n > 0;
    },
    sql: [
      ['event_seats', 'seat_label'], ['event_sections', 'label_pattern'], ['event_sections', 'zone_name'],
      ['order_items', 'seat_label'], ['order_items', 'tier_name'], ['order_items', 'zone_name'],
      ['ticket_tiers', 'name'], ['venue_sections', 'name'],
    ].map(([table, col]) => `UPDATE ${table} SET ${col} = REPLACE(REPLACE(${col}, 'Lâm Mạnh', 'Làm Mạnh'), 'Vĩnh Quy', 'Vinh Quy')
      WHERE BINARY ${col} LIKE BINARY 'Lâm Mạnh%' OR BINARY ${col} LIKE BINARY 'Vĩnh Quy%'`),
  },
];

function quantityOnlyStep(key, slugLike, title) {
  const marker = `once:${key}`;
  return {
    name: `${title}: khu ngồi chỉ chọn số lượng vé, xếp ghế theo thứ tự thanh toán`,
    needed: async () => {
      const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM site_settings WHERE name = ?', [marker]);
      return r.n === 0;
    },
    sql: [],
    run: async () => {
      await pool.query(
        `UPDATE event_sections es
           JOIN venue_sections vs ON vs.id = es.section_id
           JOIN events e ON e.id = es.event_id
         SET es.seat_assignment = 'payment_order'
         WHERE e.slug LIKE ? AND vs.kind = 'seated' AND es.seat_assignment = 'pick'`, [slugLike]);
      await pool.query("INSERT INTO site_settings (name, value) VALUES (?, 'done')", [marker]);
    },
  };
}

export async function migrate() {
  for (const step of STEPS) {
    if (!(await step.needed())) continue;
    for (const sql of step.sql) await pool.query(sql);
    if (step.run) await step.run();
    console.log(`Đã cập nhật database: ${step.name}`);
  }
}
