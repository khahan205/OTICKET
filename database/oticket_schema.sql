-- =====================================================================
-- OTICKET - concert ticketing + 3D view-from-seat preview
-- MySQL 8.0.16+ (CHECK constraints required)
-- Run the whole file ONCE (the first lightning icon in Workbench).
-- This is a NEW database; it does not touch the old "timtro" database.
-- =====================================================================

CREATE DATABASE IF NOT EXISTS oticket
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE oticket;

-- =====================================================================
-- 1. ACCOUNTS (same structure as before so the login code can be reused)
-- =====================================================================
CREATE TABLE users (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email               VARCHAR(255) NOT NULL UNIQUE,
  phone               VARCHAR(20)  NULL UNIQUE,
  password_hash       VARCHAR(255) NOT NULL,              -- bcrypt, raw passwords are NEVER stored
  ticket_pin_hash     VARCHAR(255) NULL,                  -- 6-digit PIN to view ticket QR codes (bcrypt); NULL = not created yet
  full_name           VARCHAR(100) NOT NULL,
  avatar_url          VARCHAR(500) NULL,
  role                ENUM('customer','staff','admin') NOT NULL DEFAULT 'customer', -- staff = ticket check-in staff
  email_verified_at   DATETIME NULL,
  phone_verified_at   DATETIME NULL,
  is_active           TINYINT(1) NOT NULL DEFAULT 1,      -- 0 = disabled
  preferred_lang      ENUM('vi','en') NOT NULL DEFAULT 'vi',
  preferred_theme     ENUM('light','dark','system') NOT NULL DEFAULT 'dark',
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- OTP / password reset codes (reserved for a later phase)
CREATE TABLE verification_codes (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  channel     ENUM('email','phone') NOT NULL,
  purpose     ENUM('verify','reset_password') NOT NULL DEFAULT 'verify',
  code_hash   VARCHAR(255) NOT NULL,
  attempts    TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at  DATETIME NOT NULL,
  used_at     DATETIME NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_vc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_vc_user (user_id, channel, purpose)
) ENGINE=InnoDB;

-- =====================================================================
-- 2. VENUES + SEATMAPS
--    Seat coordinate convention (unit: meters), shared by the 2D map and the 3D camera:
--      origin (0,0,0) = middle of the stage front edge, at floor level
--      x = to the right (negative = left), y = away from the stage toward the audience,
--      z = height above the floor (stand and balcony seats have larger z)
-- =====================================================================
CREATE TABLE venues (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(150) NOT NULL,
  venue_type    ENUM('arena','theater','outdoor','club') NOT NULL,
  city          VARCHAR(100) NOT NULL,
  address_line  VARCHAR(255) NULL,
  latitude      DECIMAL(10,7) NULL,
  longitude     DECIMAL(10,7) NULL,
  description   TEXT NULL,
  -- 3D scene parameters: stage size, LED screen, lighting style...
  stage_config  JSON NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- Sections of a venue: left/right stands, standing floor, balcony...
-- The name here is only the DEFAULT name of the physical section; each event names it in event_sections.
CREATE TABLE venue_sections (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  venue_id    INT UNSIGNED NOT NULL,
  code        VARCHAR(20)  NOT NULL,                       -- vd: FLOOR, LOW-L, BALCONY
  name        VARCHAR(100) NOT NULL,
  kind        ENUM('seated','standing') NOT NULL,          -- numbered seats or a standing area
  -- Section shape (meters): {"outline": [[x,y],...], "facing": [fx,fy]}. facing = direction seats face (default [0,-1] = straight at the stage)
  layout      JSON NULL,
  sort_order  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_vs_venue FOREIGN KEY (venue_id) REFERENCES venues(id) ON DELETE CASCADE,
  UNIQUE KEY uq_section (venue_id, code)
) ENGINE=InnoDB;

-- Each seat / standing spot. Standing sections are also split into spots:
-- customers only choose a quantity, the system assigns free spots, and the spot is also used to place the 3D camera.
CREATE TABLE seats (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  section_id   INT UNSIGNED NOT NULL,
  row_label    VARCHAR(10) NOT NULL,                       -- A, B, C... (standing: P01, P02...)
  seat_number  SMALLINT UNSIGNED NOT NULL,
  x            DECIMAL(7,2) NOT NULL,
  y            DECIMAL(7,2) NOT NULL,
  z            DECIMAL(6,2) NOT NULL DEFAULT 0,
  CONSTRAINT fk_seat_section FOREIGN KEY (section_id) REFERENCES venue_sections(id) ON DELETE CASCADE,
  UNIQUE KEY uq_seat (section_id, row_label, seat_number)
) ENGINE=InnoDB;

-- =====================================================================
-- 3. ARTISTS + EVENTS
-- =====================================================================
CREATE TABLE artists (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(150) NOT NULL,
  slug       VARCHAR(150) NOT NULL UNIQUE,
  genre      VARCHAR(50)  NULL,
  bio        TEXT NULL,
  image_url  VARCHAR(500) NULL
) ENGINE=InnoDB;

CREATE TABLE organizers (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug         VARCHAR(100) NOT NULL UNIQUE,
  name         VARCHAR(150) NOT NULL,
  logo_url     VARCHAR(500) NULL,
  description  TEXT NULL,
  is_verified  TINYINT(1) NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- An event can have several SHOWS: a "parent" event (the page shown, no seats) + "child" events
-- (parent_id = parent id), each show with its own seats, tiers and time. A single-show event has no children.
CREATE TABLE events (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  parent_id              INT UNSIGNED NULL,                     -- which event this show belongs to (NULL = root event)
  title                  VARCHAR(200) NOT NULL,
  slug                   VARCHAR(200) NOT NULL UNIQUE,
  category               ENUM('pop','rock','edm','hiphop','indie','classical','jazz','festival','other') NOT NULL,
  description            TEXT NULL,
  intro_images           JSON NULL,                             -- images for the Introduction section: ["/images/...", ...]
  venue_id               INT UNSIGNED NOT NULL,
  organizer_id           INT UNSIGNED NULL,
  starts_at              DATETIME NOT NULL,
  ends_at                DATETIME NULL,
  doors_open_at          DATETIME NULL,
  sale_starts_at         DATETIME NOT NULL,
  sale_ends_at           DATETIME NULL,
  status                 ENUM('draft','on_sale','sold_out','ended','cancelled') NOT NULL DEFAULT 'draft',
  poster_url             VARCHAR(500) NULL,
  accent_color           CHAR(7) NULL,                      -- main color for the event's gradient effect
  stage_layout           JSON NULL,                         -- the event's own stage (overrides venues.stage_config): stage, catwalk, LED screens, FOH...
  is_featured            TINYINT(1) NOT NULL DEFAULT 0,
  max_tickets_per_order  TINYINT UNSIGNED NOT NULL DEFAULT 6,
  allow_resale           TINYINT(1) NOT NULL DEFAULT 0,          -- 1 = customers may resell tickets
  resale_max_price_pct   SMALLINT UNSIGNED NOT NULL DEFAULT 100, -- max resale price, % of the original price (100 = no higher than the original price)
  created_by            BIGINT UNSIGNED NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_event_venue   FOREIGN KEY (venue_id)   REFERENCES venues(id),
  CONSTRAINT fk_event_parent  FOREIGN KEY (parent_id)  REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT fk_event_organizer FOREIGN KEY (organizer_id) REFERENCES organizers(id) ON DELETE SET NULL,
  INDEX idx_event_parent (parent_id),
  CONSTRAINT fk_event_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT chk_event_max    CHECK (max_tickets_per_order BETWEEN 1 AND 10),
  CONSTRAINT chk_event_resale_pct CHECK (resale_max_price_pct BETWEEN 1 AND 300),
  INDEX idx_event_list (status, starts_at),
  INDEX idx_event_category (category, starts_at),
  INDEX idx_event_venue (venue_id),
  FULLTEXT INDEX ft_event_text (title, description)
) ENGINE=InnoDB;

-- An event has several artists (headliner, guests, opening act)
CREATE TABLE event_artists (
  event_id     INT UNSIGNED NOT NULL,
  artist_id    INT UNSIGNED NOT NULL,
  is_headliner TINYINT(1) NOT NULL DEFAULT 0,
  sort_order   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, artist_id),
  CONSTRAINT fk_ea_event  FOREIGN KEY (event_id)  REFERENCES events(id)  ON DELETE CASCADE,
  CONSTRAINT fk_ea_artist FOREIGN KEY (artist_id) REFERENCES artists(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================================
-- 4. TICKET TIERS: each event names its own tiers and prices
-- =====================================================================
CREATE TABLE ticket_tiers (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_id     INT UNSIGNED NOT NULL,
  name         VARCHAR(80) NOT NULL,                        -- e.g. VIP, CAT 1, Gold, Standing
  price        INT UNSIGNED NOT NULL,                       -- VND
  color        CHAR(7) NOT NULL DEFAULT '#FA0980',          -- color shown on the seatmap
  description  VARCHAR(300) NULL,                           -- benefits of the ticket tier
  sort_order   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_tier_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT chk_tier_price CHECK (price > 0),
  UNIQUE KEY uq_tier_name (event_id, name)
) ENGINE=InnoDB;

-- Which venue sections are sold in this event, which tier they belong to, and the event's OWN ZONE NAME.
-- The same physical section can be "Zone 1" in one event and "Gold Zone" in another.
-- A section missing from this table = not on sale (e.g. balcony closed).
-- Note: tier_id must belong to the same event_id (checked in the backend when an admin creates the event).
CREATE TABLE event_sections (
  event_id       INT UNSIGNED NOT NULL,
  section_id     INT UNSIGNED NOT NULL,
  tier_id        INT UNSIGNED NOT NULL,
  zone_code      VARCHAR(20)  NOT NULL,                     -- short zone code in this event: A, VIP, Z1...
  zone_name      VARCHAR(100) NOT NULL,                     -- zone name shown to customers: Gold Zone, Zone 1...
  label_pattern  VARCHAR(80)  NOT NULL DEFAULT '{zone}-{row}{seat}',  -- seat naming pattern; uses {zone} {row} {seat}. If zones share row/seat numbers, {zone} is REQUIRED
  -- Seat assignment (seated zones only):
  --   pick          = customers pick their seats on the map
  --   random        = customers only choose a quantity, seats are drawn at random once payment succeeds
  --   payment_order = customers only choose a quantity, whoever pays first gets better seats (near the stage, near the middle)
  seat_assignment ENUM('pick','random','payment_order') NOT NULL DEFAULT 'pick',
  sort_order     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, section_id),
  UNIQUE KEY uq_zone_code (event_id, zone_code),
  CONSTRAINT fk_es_event   FOREIGN KEY (event_id)   REFERENCES events(id)         ON DELETE CASCADE,
  CONSTRAINT fk_es_section FOREIGN KEY (section_id) REFERENCES venue_sections(id) ON DELETE CASCADE,
  CONSTRAINT fk_es_tier    FOREIGN KEY (tier_id)    REFERENCES ticket_tiers(id)   ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================================
-- 5. ORDERS, SIMULATED PAYMENTS, TICKETS
-- =====================================================================
CREATE TABLE orders (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_code    VARCHAR(20) NOT NULL UNIQUE,                -- code shown to customers, e.g. OT-7K3M9QXA
  user_id       BIGINT UNSIGNED NOT NULL,
  event_id      INT UNSIGNED NOT NULL,
  kind          ENUM('primary','resale') NOT NULL DEFAULT 'primary', -- first-hand purchase or resale purchase
  status        ENUM('pending','paid','cancelled','expired','refunded') NOT NULL DEFAULT 'pending',
  total_amount  INT UNSIGNED NOT NULL DEFAULT 0,
  -- Ticket holder info (named tickets), filled in before payment
  holder_name       VARCHAR(100) NULL,
  holder_dob        DATE NULL,
  holder_id_number  VARCHAR(120) NULL,                      -- national ID number, STORED ENCRYPTED (AES-256-GCM, see backend/src/idcrypt.js)
  holder_email      VARCHAR(255) NULL,
  holder_phone      VARCHAR(20) NULL,
  expires_at    DATETIME NOT NULL,                          -- seat hold expiry if not paid
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at       DATETIME NULL,
  CONSTRAINT fk_order_user  FOREIGN KEY (user_id)  REFERENCES users(id),
  CONSTRAINT fk_order_event FOREIGN KEY (event_id) REFERENCES events(id),
  INDEX idx_order_user (user_id, created_at),
  INDEX idx_order_pending (status, expires_at)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id    BIGINT UNSIGNED NOT NULL,
  seat_id     BIGINT UNSIGNED NOT NULL,
  tier_id     INT UNSIGNED NOT NULL,
  unit_price  INT UNSIGNED NOT NULL,                        -- price at the time of purchase
  -- Names stored at purchase time: if an admin later renames zones/seats, sold tickets do not change
  tier_name   VARCHAR(80)  NOT NULL,
  zone_name   VARCHAR(100) NOT NULL,
  seat_label  VARCHAR(60)  NOT NULL,
  resale_listing_id BIGINT UNSIGNED NULL,                   -- resale order: which listing (foreign key added at the end of the file)
  CONSTRAINT fk_oi_order FOREIGN KEY (order_id) REFERENCES orders(id)       ON DELETE CASCADE,
  CONSTRAINT fk_oi_seat  FOREIGN KEY (seat_id)  REFERENCES seats(id),
  CONSTRAINT fk_oi_tier  FOREIGN KEY (tier_id)  REFERENCES ticket_tiers(id),
  UNIQUE KEY uq_order_seat (order_id, seat_id)
) ENGINE=InnoDB;

-- SIMULATED PAYMENT: no real money, only records the result of the fake "payment gateway"
CREATE TABLE payments (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id      BIGINT UNSIGNED NOT NULL,
  method        ENUM('card','ewallet','bank_transfer','vnpay') NOT NULL,
  status        ENUM('pending','succeeded','failed') NOT NULL DEFAULT 'pending',
  amount        INT UNSIGNED NOT NULL,
  provider_ref  VARCHAR(50) NULL,                           -- fake transaction code
  failure_reason VARCHAR(200) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at  DATETIME NULL,
  CONSTRAINT fk_pay_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  INDEX idx_pay_order (order_id)
) ENGINE=InnoDB;

-- Status of every seat in every event. Created when an admin opens the event for sale.
-- This is the source of truth that prevents selling one seat to two people.
CREATE TABLE event_seats (
  event_id          INT UNSIGNED NOT NULL,
  seat_id           BIGINT UNSIGNED NOT NULL,
  tier_id           INT UNSIGNED NOT NULL,
  seat_label        VARCHAR(60) NOT NULL,                   -- seat label shown in this event, generated from label_pattern, editable per seat by admins
  status            ENUM('available','held','sold') NOT NULL DEFAULT 'available',
  held_by_order_id  BIGINT UNSIGNED NULL,
  held_until        DATETIME NULL,
  PRIMARY KEY (event_id, seat_id),
  UNIQUE KEY uq_evs_label (event_id, seat_label),            -- no two seats with the same label in one event
  CONSTRAINT fk_evs_event FOREIGN KEY (event_id) REFERENCES events(id)       ON DELETE CASCADE,
  CONSTRAINT fk_evs_seat  FOREIGN KEY (seat_id)  REFERENCES seats(id)        ON DELETE CASCADE,
  CONSTRAINT fk_evs_tier  FOREIGN KEY (tier_id)  REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  CONSTRAINT fk_evs_order FOREIGN KEY (held_by_order_id) REFERENCES orders(id) ON DELETE SET NULL,
  INDEX idx_evs_status (event_id, status),
  INDEX idx_evs_order (held_by_order_id)
) ENGINE=InnoDB;

-- Tickets issued after a successful payment. "code" is what the QR code contains.
CREATE TABLE tickets (
  id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id        BIGINT UNSIGNED NOT NULL,
  order_item_id   BIGINT UNSIGNED NOT NULL UNIQUE,
  user_id         BIGINT UNSIGNED NOT NULL,
  event_id        INT UNSIGNED NOT NULL,
  seat_id         BIGINT UNSIGNED NOT NULL,
  code            CHAR(32) NOT NULL UNIQUE,                 -- random, unguessable string
  holder_name     VARCHAR(100) NULL,                        -- holder name printed on the ticket
  holder_id_number VARCHAR(120) NULL,                       -- holder's national ID, STORED ENCRYPTED (checked at the gate)
  status          ENUM('valid','used','cancelled','resold') NOT NULL DEFAULT 'valid', -- resold = resold, the old code is void
  issued_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  checked_in_at   DATETIME NULL,
  checked_in_by   BIGINT UNSIGNED NULL,                     -- staff member who checked the ticket in (users.id)
  CONSTRAINT fk_tk_order FOREIGN KEY (order_id)      REFERENCES orders(id)      ON DELETE CASCADE,
  CONSTRAINT fk_tk_item  FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE CASCADE,
  CONSTRAINT fk_tk_user  FOREIGN KEY (user_id)       REFERENCES users(id),
  CONSTRAINT fk_tk_event FOREIGN KEY (event_id)      REFERENCES events(id),
  CONSTRAINT fk_tk_seat  FOREIGN KEY (seat_id)       REFERENCES seats(id),
  INDEX idx_tk_user (user_id, event_id)
) ENGINE=InnoDB;

-- Tickets listed for resale (only when the event allows it). Once sold: old ticket -> 'resold', the buyer gets a new ticket.
CREATE TABLE resale_listings (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ticket_id         BIGINT UNSIGNED NOT NULL,
  seller_id         BIGINT UNSIGNED NOT NULL,
  event_id          INT UNSIGNED NOT NULL,
  price             INT UNSIGNED NOT NULL,                  -- resale price (VND)
  status            ENUM('active','held','sold','cancelled') NOT NULL DEFAULT 'active', -- held = a buyer is paying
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
) ENGINE=InnoDB;

ALTER TABLE order_items
  ADD CONSTRAINT fk_oi_listing FOREIGN KEY (resale_listing_id) REFERENCES resale_listings(id);

-- =====================================================================
-- 6. FAVORITE EVENTS
-- =====================================================================
CREATE TABLE favorites (
  user_id     BIGINT UNSIGNED NOT NULL,
  event_id    INT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, event_id),
  CONSTRAINT fk_fav_user  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE CASCADE,
  CONSTRAINT fk_fav_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================================
-- 7. MEMBERSHIPS (fan club / membership)
-- =====================================================================
-- Membership plan of an artist or organizer. presale_hours: members can buy tickets this many hours
-- before the official sale opens, for that artist's / organizer's events.
CREATE TABLE membership_plans (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug            VARCHAR(120) NOT NULL UNIQUE,
  name            VARCHAR(120) NOT NULL,
  owner_name      VARCHAR(120) NOT NULL,                    -- display name of the card owner (artist / organizer / community)
  organizer_id    INT UNSIGNED NULL,
  artist_id       INT UNSIGNED NULL,
  description     TEXT NULL,
  benefits        JSON NULL,                                -- ["48-hour presale", "Souvenir gift"...]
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
) ENGINE=InnoDB;

-- Each person's card: buying again / renewing extends expires_at
CREATE TABLE memberships (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  plan_id     INT UNSIGNED NOT NULL,
  member_code CHAR(10) NOT NULL UNIQUE,                     -- member code printed on the card
  started_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at  DATETIME NOT NULL,
  UNIQUE KEY uq_member (user_id, plan_id),
  CONSTRAINT fk_ms_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ms_plan FOREIGN KEY (plan_id) REFERENCES membership_plans(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE membership_payments (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  membership_id BIGINT UNSIGNED NOT NULL,
  amount        INT UNSIGNED NOT NULL,
  months        TINYINT UNSIGNED NOT NULL,
  method        ENUM('card','ewallet','bank_transfer') NOT NULL,
  provider_ref  VARCHAR(40) NOT NULL,
  paid_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_mpay_membership FOREIGN KEY (membership_id) REFERENCES memberships(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- =====================================================================
-- 8. BLOG
-- =====================================================================
-- body: plain text; blank lines separate paragraphs, lines starting with "## " are subheadings, "- " are bullets
CREATE TABLE blog_posts (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug         VARCHAR(160) NOT NULL UNIQUE,
  title        VARCHAR(200) NOT NULL,
  category     ENUM('news','tips','deals','recap') NOT NULL DEFAULT 'news',
  excerpt      VARCHAR(400) NULL,
  body         MEDIUMTEXT NOT NULL,
  cover_url    VARCHAR(500) NULL,
  event_id     INT UNSIGNED NULL,                           -- related event (shown as an event card at the end of the post)
  author       VARCHAR(100) NOT NULL DEFAULT 'OTICKET',
  status       ENUM('draft','published') NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_blog_event FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE SET NULL,
  INDEX idx_blog_pub (status, published_at)
) ENGINE=InnoDB;

-- =====================================================================
-- 9. SITE SETTINGS (chosen by the site admin, e.g. season = auto | spring | summer | autumn | winter | off)
-- =====================================================================
CREATE TABLE site_settings (
  name        VARCHAR(50) PRIMARY KEY,
  value       VARCHAR(255) NOT NULL,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- =====================================================================
-- SAMPLE QUERIES (used by the backend)
-- =====================================================================
-- Hold seats for 10 minutes, safe when many people click at once: a seat can only be held
-- if it is free or the previous hold has expired. If fewer rows are affected than the number
-- of seats requested, ROLLBACK and report "seat was just taken".
--   UPDATE event_seats
--   SET status = 'held', held_by_order_id = :order_id, held_until = NOW() + INTERVAL 10 MINUTE
--   WHERE event_id = :event_id AND seat_id IN (:seat_ids)
--     AND (status = 'available' OR (status = 'held' AND held_until < NOW()));
