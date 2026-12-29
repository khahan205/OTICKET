package vn.oticket.loadtest;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.TreeMap;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicInteger;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.ObjectMapper;

import vn.oticket.auth.AuthService;

/**
 * Seat rush load test: thousands of virtual buyers (one Java 21 virtual thread each) fire
 * POST /api/events/:key/hold at the same instant for the same few seats, then the database is checked
 * to prove that no seat ended up in two orders.
 *
 * <pre>
 * java -jar target/oticket-service.jar --loadtest --event=SLUG [--buyers=2000] [--seats=10] [--per-buyer=2]
 *      [--mode=seats|standing] [--zone=CODE] [--concurrency=150]
 * </pre>
 *
 * Bot accounts and their orders are temporary: they are removed at the end, even when the run fails,
 * and the tested seats are put back exactly as they were. Real customers' orders are never touched.
 */
@Component
@Profile("loadtest")
public class LoadTest implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(LoadTest.class);
    /** Bot e-mails: easy to recognise and on a domain that can never receive mail. */
    static final String BOT_EMAIL = "__loadtest+%s-%d@example.test";

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate db;
    private final AuthService auth;
    private final ObjectMapper json;
    private final String nodeUrl;

    public LoadTest(JdbcTemplate jdbc, NamedParameterJdbcTemplate db, AuthService auth, ObjectMapper json,
                    @Value("${oticket.node-url}") String nodeUrl) {
        this.jdbc = jdbc;
        this.db = db;
        this.auth = auth;
        this.json = json;
        this.nodeUrl = nodeUrl.replaceAll("/+$", "");
    }

    record Options(String event, int buyers, int seats, int perBuyer, String mode, String zone, int concurrency) {}

    record Target(long eventId, String slug, String title, int maxPerOrder) {}

    record Outcome(int status, long micros, String error) {}

    @Override
    public void run(ApplicationArguments args) throws Exception {
        Options o = options(args);
        String runId = UUID.randomUUID().toString().substring(0, 8);
        System.out.println();
        System.out.println("=== OTICKET seat rush load test (run " + runId + ") ===");

        Target t = target(o.event());
        int perBuyer = Math.min(o.perBuyer(), t.maxPerOrder());
        System.out.printf("Sự kiện: %s (%s, id %d)%n", t.title(), t.slug(), t.eventId());

        // Seats everybody will fight for
        List<Long> pool;
        String zoneCode = null;
        if ("standing".equals(o.mode())) {
            zoneCode = o.zone() != null ? o.zone() : jdbc.queryForObject("""
                    SELECT es.zone_code FROM event_sections es JOIN venue_sections vs ON vs.id = es.section_id
                    JOIN seats s ON s.section_id = es.section_id
                    JOIN event_seats evs ON evs.event_id = es.event_id AND evs.seat_id = s.id AND evs.status = 'available'
                    WHERE es.event_id = ? AND (vs.kind = 'standing' OR es.seat_assignment <> 'pick')
                    GROUP BY es.zone_code ORDER BY COUNT(*) LIMIT 1""", String.class, t.eventId());
            pool = jdbc.queryForList("""
                    SELECT evs.seat_id FROM event_sections es JOIN seats s ON s.section_id = es.section_id
                    JOIN event_seats evs ON evs.event_id = es.event_id AND evs.seat_id = s.id
                    WHERE es.event_id = ? AND es.zone_code = ? AND evs.status = 'available'""", Long.class, t.eventId(), zoneCode);
            System.out.printf("Chế độ: vé đứng / theo số lượng, khu %s còn %d chỗ, mỗi bot mua %d%n", zoneCode, pool.size(), perBuyer);
        } else {
            // The most expensive pick-your-seat zone: the seats a real rush would fight for
            pool = jdbc.queryForList("""
                    SELECT evs.seat_id FROM event_seats evs JOIN seats s ON s.id = evs.seat_id
                    JOIN venue_sections vs ON vs.id = s.section_id
                    JOIN event_sections es ON es.event_id = evs.event_id AND es.section_id = s.section_id
                    JOIN ticket_tiers tt ON tt.id = evs.tier_id
                    WHERE evs.event_id = ? AND evs.status = 'available' AND vs.kind = 'seated' AND es.seat_assignment = 'pick'
                    ORDER BY tt.price DESC, s.y, ABS(s.x), s.id LIMIT ?""", Long.class, t.eventId(), o.seats());
            System.out.printf("Chế độ: chọn ghế, %d ghế đẹp nhất còn trống, mỗi bot chọn %d ghế trong số đó%n", pool.size(), perBuyer);
        }
        if (pool.size() < perBuyer) throw new IllegalStateException("Không còn đủ chỗ trống để thử");
        Map<Long, String> before = seatStates(t.eventId(), pool);

        List<Long> bots = List.of();
        try {
            bots = createBots(runId, o.buyers());
            System.out.printf("Đã tạo %d tài khoản bot tạm thời%n", bots.size());
            List<Outcome> results = rush(t, o, bots, pool, perBuyer, zoneCode);
            report(results);
            boolean ok = verify(t, bots, results);
            System.out.println(ok ? "\nKẾT LUẬN: ĐẠT – không có ghế nào bị bán trùng." : "\nKẾT LUẬN: KHÔNG ĐẠT – xem chi tiết ở trên.");
        } finally {
            cleanup(runId);
            Map<Long, String> after = seatStates(t.eventId(), pool);
            long changed = before.entrySet().stream().filter(e -> !e.getValue().equals(after.get(e.getKey()))).count();
            System.out.printf("Dọn dẹp xong: đã xoá bot và đơn của bot; %s%n",
                    changed == 0 ? "các ghế thử đã trở về đúng trạng thái ban đầu" : changed + " ghế đổi trạng thái (có khách thật vừa mua?)");
        }
    }

    // --- 1. setup ---

    private Options options(ApplicationArguments a) {
        String event = one(a, "event", null);
        if (event == null) throw new IllegalArgumentException("Thiếu --event=<slug của sự kiện đang mở bán>");
        return new Options(event, intOpt(a, "buyers", 2000, 1, 20000), intOpt(a, "seats", 10, 1, 500), intOpt(a, "per-buyer", 2, 1, 10),
                one(a, "mode", "seats"), one(a, "zone", null), intOpt(a, "concurrency", 150, 1, 5000));
    }

    /** A show that is on sale right now (for a multi-show event: its first show on sale). */
    private Target target(String slug) {
        String open = "e.status = 'on_sale' AND e.sale_starts_at <= NOW() AND (e.sale_ends_at IS NULL OR e.sale_ends_at > NOW()) AND e.starts_at > NOW()";
        List<Target> t = jdbc.query("SELECT e.id, e.slug, e.title, e.max_tickets_per_order FROM events e WHERE " + open
                        + " AND (e.slug = ? OR e.parent_id = (SELECT id FROM events WHERE slug = ?)) ORDER BY e.starts_at LIMIT 1",
                (rs, i) -> new Target(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4)), slug, slug);
        if (t.isEmpty()) {
            List<String> openSlugs = jdbc.queryForList("SELECT e.slug FROM events e WHERE " + open + " ORDER BY e.starts_at LIMIT 10", String.class);
            throw new IllegalArgumentException("Sự kiện '" + slug + "' không có suất nào đang mở bán. Đang mở bán: " + openSlugs);
        }
        return t.get(0);
    }

    private List<Long> createBots(String runId, int n) {
        // password_hash "!" is not a bcrypt hash, so nobody can ever log in to these accounts with a password
        List<Object[]> rows = new ArrayList<>(n);
        for (int i = 0; i < n; i++) rows.add(new Object[] {BOT_EMAIL.formatted(runId, i), "!", "Load test bot " + (i + 1)});
        jdbc.batchUpdate("INSERT INTO users (email, password_hash, full_name, email_verified_at) VALUES (?, ?, ?, NOW())", rows);
        return jdbc.queryForList("SELECT id FROM users WHERE email LIKE ? ORDER BY id", Long.class, botPattern(runId));
    }

    // --- 2. the rush ---

    private List<Outcome> rush(Target t, Options o, List<Long> bots, List<Long> pool, int perBuyer, String zone) throws Exception {
        HttpClient http = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(10))
                .executor(Executors.newVirtualThreadPerTaskExecutor())
                .build();
        URI uri = URI.create(nodeUrl + "/api/events/" + t.slug() + "/hold");
        Random rnd = new Random(42);
        List<HttpRequest> requests = new ArrayList<>(bots.size());
        for (long bot : bots) {
            Map<String, Object> body;
            if (zone != null) {
                body = Map.of("seat_ids", List.of(), "standing", List.of(Map.of("zone_code", zone, "quantity", perBuyer)));
            } else {
                // Neighbouring seats, like a group of friends: start somewhere in the pool
                int start = rnd.nextInt(pool.size() - perBuyer + 1);
                body = Map.of("seat_ids", pool.subList(start, start + perBuyer));
            }
            requests.add(HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofSeconds(60))
                    .header("Content-Type", "application/json")
                    .header("Cookie", "token=" + auth.signToken(bot, 3600))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)))
                    .build());
        }

        // Warm up the connection so the first measurements are not about TCP setup
        try {
            http.send(HttpRequest.newBuilder(URI.create(nodeUrl + "/api/health")).GET().build(), HttpResponse.BodyHandlers.discarding());
        } catch (Exception e) {
            throw new IllegalStateException("Không gọi được Node API ở " + nodeUrl + " – hãy chạy backend trước", e);
        }

        Queue results = new Queue();
        CountDownLatch ready = new CountDownLatch(requests.size());
        CountDownLatch gun = new CountDownLatch(1);
        Semaphore inFlight = new Semaphore(o.concurrency());
        System.out.printf("%d người mua, tối đa %d request cùng lúc. Bắt đầu!%n", requests.size(), o.concurrency());
        long t0;
        try (ExecutorService pool2 = Executors.newVirtualThreadPerTaskExecutor()) {
            for (HttpRequest r : requests) {
                pool2.submit(() -> {
                    ready.countDown();
                    try {
                        gun.await(); // everybody starts at the same moment, like a sale opening at 10:00:00
                        inFlight.acquire();
                        long s = System.nanoTime();
                        try {
                            HttpResponse<String> res = http.send(r, HttpResponse.BodyHandlers.ofString());
                            String err = res.statusCode() >= 300 ? errorOf(res.body()) : null;
                            results.add(new Outcome(res.statusCode(), (System.nanoTime() - s) / 1000, err));
                        } finally {
                            inFlight.release();
                        }
                    } catch (Exception e) {
                        results.add(new Outcome(-1, 0, e.getClass().getSimpleName() + ": " + e.getMessage()));
                    }
                    return null;
                });
            }
            ready.await();
            t0 = System.nanoTime();
            gun.countDown();
        } // close() waits for every virtual thread
        double secs = (System.nanoTime() - t0) / 1e9;
        System.out.printf(Locale.ROOT, "Xong %d request trong %.2f giây (%.0f request/giây)%n", requests.size(), secs, requests.size() / secs);
        return results.list();
    }

    /** Thread-safe result collector. */
    private static final class Queue {
        private final ConcurrentLinkedQueue<Outcome> q = new ConcurrentLinkedQueue<>();

        void add(Outcome o) {
            q.add(o);
        }

        List<Outcome> list() {
            return new ArrayList<>(q);
        }
    }

    // --- 3. report + proof ---

    private void report(List<Outcome> results) {
        Map<String, AtomicInteger> byStatus = new TreeMap<>();
        Map<String, AtomicInteger> errors = new ConcurrentHashMap<>();
        List<Long> lat = new ArrayList<>();
        for (Outcome r : results) {
            String key = switch (r.status()) {
                case 201 -> "201 giữ chỗ thành công";
                case 409 -> "409 ghế vừa bị người khác giữ";
                case -1 -> "lỗi mạng";
                default -> r.status() + "";
            };
            byStatus.computeIfAbsent(key, k -> new AtomicInteger()).incrementAndGet();
            if (r.error() != null && r.status() != 409) errors.computeIfAbsent(r.status() + " " + r.error(), k -> new AtomicInteger()).incrementAndGet();
            if (r.status() > 0) lat.add(r.micros());
        }
        System.out.println("\nKết quả:");
        byStatus.forEach((k, v) -> System.out.printf("  %-34s %6d%n", k, v.get()));
        errors.forEach((k, v) -> System.out.printf("  ! %s (x%d)%n", k, v.get()));
        if (!lat.isEmpty()) {
            Collections.sort(lat);
            System.out.printf(Locale.ROOT, "Độ trễ: p50 %.0f ms · p95 %.0f ms · p99 %.0f ms · max %.0f ms%n",
                    pct(lat, 0.50), pct(lat, 0.95), pct(lat, 0.99), lat.get(lat.size() - 1) / 1000.0);
        }
    }

    private boolean verify(Target t, List<Long> bots, List<Outcome> results) {
        MapSqlParameterSource p = new MapSqlParameterSource("bots", bots).addValue("ev", t.eventId());
        long ok = results.stream().filter(r -> r.status() == 201).count();
        Integer orders = db.queryForObject(
                "SELECT COUNT(*) FROM orders WHERE user_id IN (:bots) AND event_id = :ev AND status = 'pending'", p, Integer.class);
        // A seat inside two live orders = sold twice
        List<Map<String, Object>> doubles = db.queryForList("""
                SELECT oi.seat_id, COUNT(*) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
                WHERE o.event_id = :ev AND o.status IN ('pending','paid')
                  AND oi.seat_id IN (SELECT oi2.seat_id FROM order_items oi2 JOIN orders o2 ON o2.id = oi2.order_id
                                     WHERE o2.user_id IN (:bots) AND o2.event_id = :ev)
                GROUP BY oi.seat_id HAVING COUNT(*) > 1""", p);
        // An order that believes it holds a seat that the seat row says belongs to someone else
        Integer mismatched = db.queryForObject("""
                SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id
                JOIN event_seats evs ON evs.event_id = o.event_id AND evs.seat_id = oi.seat_id
                WHERE o.user_id IN (:bots) AND o.event_id = :ev AND o.status = 'pending'
                  AND NOT (evs.status = 'held' AND evs.held_by_order_id = o.id)""", p, Integer.class);
        Integer heldSeats = db.queryForObject("""
                SELECT COUNT(*) FROM event_seats WHERE event_id = :ev
                  AND held_by_order_id IN (SELECT id FROM orders WHERE user_id IN (:bots))""", p, Integer.class);

        System.out.println("\nKiểm chứng trong cơ sở dữ liệu:");
        boolean a = orders != null && orders == ok;
        boolean b = doubles.isEmpty();
        boolean c = mismatched != null && mismatched == 0;
        System.out.printf("  [%s] Số đơn giữ chỗ trong DB (%d) = số request thành công (%d)%n", a ? "OK" : "LỖI", orders, ok);
        System.out.printf("  [%s] Không ghế nào nằm trong 2 đơn cùng lúc%s%n", b ? "OK" : "LỖI", b ? "" : ": " + doubles);
        System.out.printf("  [%s] Mọi ghế trong đơn của bot đúng là đang được giữ cho chính đơn đó%s%n", c ? "OK" : "LỖI",
                c ? "" : " (" + mismatched + " ghế sai)");
        System.out.printf("  Tổng số ghế bot đang giữ: %d%n", heldSeats);
        return a && b && c;
    }

    // --- 4. cleanup ---

    private void cleanup(String runId) {
        try {
            // Look the bots up again by e-mail: also catches accounts created before a crash
            List<Long> bots = jdbc.queryForList("SELECT id FROM users WHERE email LIKE ?", Long.class, botPattern(runId));
            if (bots.isEmpty()) return;
            MapSqlParameterSource p = new MapSqlParameterSource("bots", bots);
            db.update("""
                    UPDATE event_seats SET status = 'available', held_by_order_id = NULL, held_until = NULL
                    WHERE status = 'held' AND held_by_order_id IN (SELECT id FROM orders WHERE user_id IN (:bots))""", p);
            db.update("DELETE FROM orders WHERE user_id IN (:bots)", p); // order items go with them (ON DELETE CASCADE)
            db.update("DELETE FROM users WHERE id IN (:bots)", p);
        } catch (Exception e) {
            log.error("Cleanup failed: remove users with e-mail like {} by hand", botPattern(runId), e);
        }
    }

    // --- helpers ---

    private Map<Long, String> seatStates(long eventId, List<Long> seats) {
        Map<Long, String> m = new HashMap<>();
        db.query("SELECT seat_id, CONCAT(status, ':', COALESCE(held_by_order_id, '')) AS s FROM event_seats WHERE event_id = :ev AND seat_id IN (:ids)",
                new MapSqlParameterSource("ev", eventId).addValue("ids", seats), rs -> {
                    m.put(rs.getLong(1), rs.getString(2));
                });
        return m;
    }

    private String errorOf(String body) {
        try {
            return json.readTree(body).path("error").asText(body);
        } catch (Exception e) {
            return body.length() > 120 ? body.substring(0, 120) + "…" : body;
        }
    }

    private static String botPattern(String runId) {
        return "\\_\\_loadtest+" + runId + "-%@example.test";
    }

    private static double pct(List<Long> sorted, double q) {
        return sorted.get(Math.min(sorted.size() - 1, (int) Math.ceil(q * sorted.size()) - 1)) / 1000.0;
    }

    private static String one(ApplicationArguments a, String name, String def) {
        List<String> v = a.getOptionValues(name);
        return v == null || v.isEmpty() ? def : v.get(0);
    }

    private static int intOpt(ApplicationArguments a, String name, int def, int min, int max) {
        String v = one(a, name, null);
        int n = v == null ? def : Integer.parseInt(v);
        if (n < min || n > max) throw new IllegalArgumentException("--" + name + " phải trong khoảng " + min + ".." + max);
        return n;
    }
}
