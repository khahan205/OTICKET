package vn.oticket.recommend;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * "Có thể bạn thích": ranks the events currently listed on the site for one visitor.
 *
 * <p>Signals about the visitor, each a set of root events with a weight:
 * bought (5), favorite (4), practiced in "Luyện săn vé" (2), recently viewed (1, newest counts most).
 *
 * <p>Score of a candidate event = 0.55 · content + 0.30 · together + 0.15 · popularity, each part scaled to 0..1:
 * <ul>
 *   <li>content: how close it is to the visitor's events (same artist, category, organizer, city, price range);</li>
 *   <li>together: item-to-item co-occurrence over all users' favorites and purchases (cosine), i.e.
 *       "people who liked X also liked this";</li>
 *   <li>popularity: tickets sold in the last 30 days plus favorites, on a log scale (also the cold-start ranking).</li>
 * </ul>
 * Each result carries the strongest reason, so the page can explain why it is shown.
 */
@Service
public class RecommendationService {

    static final double W_BOUGHT = 5, W_FAVORITE = 4, W_PRACTICE = 2, W_VIEW = 1;

    private final NamedParameterJdbcTemplate db;

    public RecommendationService(NamedParameterJdbcTemplate db) {
        this.db = db;
    }

    /** Everything known about one candidate event. */
    record Item(long id, String slug, String title, String category, Long organizerId, String city, long minPrice,
                Set<Long> artists, Map<Long, String> artistNames, double popularity, Map<String, Object> card) {}

    public record Reason(String type, String title, String artist, String category) {}

    public record Result(Map<String, Object> event, double score, Reason reason) {}

    public List<Result> recommend(Long userId, Collection<String> seen, Collection<String> practiced,
                                  Collection<String> exclude, int limit) {
        Map<Long, Item> listed = loadListed();
        if (listed.isEmpty()) return List.of();

        // --- visitor profile: root event id -> weight, plus where each weight came from ---
        Map<Long, Double> profile = new HashMap<>();
        Map<Long, String> why = new HashMap<>(); // strongest signal per profile event
        Set<Long> bought = new HashSet<>();
        if (userId != null) {
            for (long id : rootIds("""
                    SELECT DISTINCT COALESCE(e.parent_id, e.id) AS id FROM orders o JOIN events e ON e.id = o.event_id
                    WHERE o.user_id = :u AND o.status = 'paid'""", userId)) {
                bought.add(id);
                add(profile, why, id, W_BOUGHT, "bought");
            }
            for (long id : rootIds("""
                    SELECT DISTINCT COALESCE(e.parent_id, e.id) AS id FROM favorites f JOIN events e ON e.id = f.event_id
                    WHERE f.user_id = :u""", userId)) {
                add(profile, why, id, W_FAVORITE, "favorite");
            }
        }
        Map<String, Long> bySlug = slugsToRoots(union(seen, practiced, exclude));
        for (String s : practiced) {
            Long id = bySlug.get(s);
            if (id != null) add(profile, why, id, W_PRACTICE, "practice");
        }
        int i = 0;
        for (String s : seen) {
            Long id = bySlug.get(s);
            // newest first: 1, 0.85, 0.72, ...
            if (id != null) add(profile, why, id, W_VIEW * Math.pow(0.85, i++), "view");
        }
        Set<Long> excluded = new HashSet<>(bought); // never suggest what the visitor already has tickets for
        for (String s : exclude) if (bySlug.containsKey(s)) excluded.add(bySlug.get(s));

        // Profile events can be past or unlisted: load their features too
        Map<Long, Item> profileItems = new HashMap<>(listed);
        Set<Long> missing = new HashSet<>(profile.keySet());
        missing.removeAll(listed.keySet());
        if (!missing.isEmpty()) profileItems.putAll(loadFeatures(missing));

        Map<Long, Map<Long, Double>> together = profile.isEmpty() ? Map.of() : coOccurrence(profile.keySet());
        double maxPop = listed.values().stream().mapToDouble(Item::popularity).max().orElse(1);

        // --- score candidates ---
        List<Scored> scored = new ArrayList<>();
        for (Item c : listed.values()) {
            if (excluded.contains(c.id())) continue;
            double content = 0, best = 0;
            Reason reason = null;
            double collab = 0, bestCollab = 0;
            Long collabFrom = null;
            for (Map.Entry<Long, Double> p : profile.entrySet()) {
                Item pi = profileItems.get(p.getKey());
                if (pi == null) continue;
                if (pi.id() == c.id()) {
                    // Interest in this very event (viewed or practiced but not bought yet)
                    double s = p.getValue() * 0.8;
                    content += s;
                    if (s > best) {
                        best = s;
                        reason = new Reason("practice".equals(why.get(pi.id())) ? "practiced_self" : "viewed_self", c.title(), null, null);
                    }
                    continue;
                }
                Sim sim = similarity(pi, c);
                double s = p.getValue() * sim.value();
                content += s;
                if (s > best) {
                    best = s;
                    reason = sim.reason(pi, why.get(pi.id()), c);
                }
                double t = together.getOrDefault(pi.id(), Map.of()).getOrDefault(c.id(), 0.0) * p.getValue();
                collab += t;
                if (t > bestCollab) {
                    bestCollab = t;
                    collabFrom = pi.id();
                }
            }
            double pop = maxPop <= 0 ? 0 : c.popularity() / maxPop;
            scored.add(new Scored(c, content, collab, pop, reason, collabFrom == null ? null : profileItems.get(collabFrom)));
        }
        if (scored.isEmpty()) return List.of();

        double maxContent = scored.stream().mapToDouble(Scored::content).max().orElse(0);
        double maxCollab = scored.stream().mapToDouble(Scored::collab).max().orElse(0);
        List<Result> out = new ArrayList<>();
        for (Scored s : scored) {
            double content = maxContent > 0 ? s.content() / maxContent : 0;
            double collab = maxCollab > 0 ? s.collab() / maxCollab : 0;
            double score = profile.isEmpty() ? s.pop() : 0.55 * content + 0.30 * collab + 0.15 * s.pop();
            Reason reason = s.reason();
            // "People who liked X also like this" wins when it carries most of the score
            if (s.collabFrom() != null && 0.30 * collab > 0.55 * content) reason = new Reason("together", s.collabFrom().title(), null, null);
            if (reason == null || score < 0.12 && !profile.isEmpty()) {
                reason = s.pop() > 0.35 ? new Reason("popular", null, null, null) : new Reason("category", null, null, s.item().category());
            }
            out.add(new Result(s.item().card(), Math.round(score * 1000) / 1000.0, reason));
        }
        out.sort(Comparator.comparingDouble(Result::score).reversed()
                .thenComparing(r -> String.valueOf(r.event().get("starts_at"))));
        return out.subList(0, Math.min(limit, out.size()));
    }

    private record Scored(Item item, double content, double collab, double pop, Reason reason, Item collabFrom) {}

    private record Sim(double value, String kind, String artist) {
        Reason reason(Item from, String signal, Item to) {
            return switch (kind) {
                case "artist" -> new Reason("artist", from.title(), artist, null);
                case "category" -> new Reason(signal == null ? "category" : "category_" + signal, from.title(), null, to.category());
                default -> new Reason("similar_" + (signal == null ? "view" : signal), from.title(), null, null);
            };
        }
    }

    /** Content similarity 0..1 with the feature that contributes most. */
    static Sim similarity(Item a, Item b) {
        double artist = 0;
        String sharedArtist = null;
        if (!a.artists().isEmpty() && !b.artists().isEmpty()) {
            Set<Long> both = new HashSet<>(a.artists());
            both.retainAll(b.artists());
            if (!both.isEmpty()) {
                artist = 1;
                sharedArtist = b.artistNames().get(both.iterator().next());
            }
        }
        double category = Objects.equals(a.category(), b.category()) ? 1 : 0;
        double organizer = a.organizerId() != null && a.organizerId().equals(b.organizerId()) ? 1 : 0;
        double city = Objects.equals(a.city(), b.city()) ? 1 : 0;
        double price = 0;
        if (a.minPrice() > 0 && b.minPrice() > 0) {
            // 1 when the cheapest tickets cost the same, 0 when one is 4x the other or more
            price = Math.max(0, 1 - Math.abs(Math.log((double) a.minPrice() / b.minPrice())) / Math.log(4));
        }
        double[] parts = {0.40 * artist, 0.30 * category, 0.12 * organizer, 0.08 * city, 0.10 * price};
        double total = parts[0] + parts[1] + parts[2] + parts[3] + parts[4];
        String kind = parts[0] > 0 ? "artist" : parts[1] > 0 ? "category" : "other";
        return new Sim(total, kind, sharedArtist);
    }

    /**
     * Cosine co-occurrence between each profile event and every other event, over all users' favorites
     * and paid purchases: |users(a) ∩ users(b)| / sqrt(|users(a)| · |users(b)|).
     */
    private Map<Long, Map<Long, Double>> coOccurrence(Set<Long> profileIds) {
        Map<Long, Set<Long>> usersOf = new HashMap<>();
        db.query("""
                SELECT DISTINCT COALESCE(e.parent_id, e.id) AS ev, x.user_id FROM (
                  SELECT user_id, event_id FROM favorites
                  UNION ALL SELECT user_id, event_id FROM orders WHERE status = 'paid'
                ) x JOIN events e ON e.id = x.event_id""", rs -> {
            usersOf.computeIfAbsent(rs.getLong("ev"), k -> new HashSet<>()).add(rs.getLong("user_id"));
        });
        Map<Long, Map<Long, Double>> out = new HashMap<>();
        for (long a : profileIds) {
            Set<Long> ua = usersOf.get(a);
            if (ua == null || ua.isEmpty()) continue;
            Map<Long, Double> row = new HashMap<>();
            for (Map.Entry<Long, Set<Long>> e : usersOf.entrySet()) {
                if (e.getKey() == a) continue;
                int common = 0;
                for (long u : e.getValue()) if (ua.contains(u)) common++;
                if (common > 0) row.put(e.getKey(), common / Math.sqrt((double) ua.size() * e.getValue().size()));
            }
            out.put(a, row);
        }
        return out;
    }

    // --- data loading ---

    private static final String ACTIVE = """
            %1$s.status = 'on_sale' AND %1$s.sale_starts_at <= NOW()
            AND (%1$s.sale_ends_at IS NULL OR %1$s.sale_ends_at > NOW()) AND %1$s.starts_at > NOW()""";
    private static final String HAS_SHOWS = "EXISTS (SELECT 1 FROM events k WHERE k.parent_id = e.id)";
    /** Same rule as the Node backend: root events on sale, or with a show on sale, or announced with a sale date ahead. */
    private static final String LISTED = """
            e.parent_id IS NULL AND e.status <> 'draft' AND (
              (NOT %2$s AND (%1$s))
              OR EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id AND %3$s)
              OR (e.status = 'on_sale' AND e.sale_starts_at > NOW() AND e.starts_at > NOW()))"""
            .formatted(ACTIVE.formatted("e"), HAS_SHOWS, ACTIVE.formatted("c"));
    /** Card fields, the same ones the Node API returns for event cards. */
    private static final String CARD = """
            e.id, e.title, e.slug, e.category, e.starts_at, e.sale_starts_at, e.poster_url, e.accent_color, e.is_featured,
            e.organizer_id, CASE WHEN %1$s THEN
              IF(EXISTS (SELECT 1 FROM events c WHERE c.parent_id = e.id AND c.status = 'on_sale'), 'on_sale', 'sold_out')
            ELSE e.status END AS status,
            COALESCE(e.ends_at, e.starts_at) < NOW() AS ended,
            v.name AS venue_name, v.city AS venue_city,
            (SELECT MIN(t.price) FROM ticket_tiers t JOIN events te ON te.id = t.event_id WHERE te.id = e.id OR te.parent_id = e.id) AS min_price,
            (SELECT a.name FROM event_artists ea JOIN artists a ON a.id = ea.artist_id
              WHERE ea.event_id = e.id ORDER BY ea.is_headliner DESC, ea.sort_order LIMIT 1) AS headliner,
            (SELECT COUNT(*) FROM tickets t JOIN events te ON te.id = t.event_id
              WHERE COALESCE(te.parent_id, te.id) = e.id AND t.status <> 'cancelled' AND t.issued_at > NOW() - INTERVAL 30 DAY) AS sold_30d,
            (SELECT COUNT(*) FROM favorites f WHERE f.event_id = e.id) AS fav_count""".formatted(HAS_SHOWS);

    private Map<Long, Item> loadListed() {
        return load("SELECT " + CARD + " FROM events e JOIN venues v ON v.id = e.venue_id WHERE " + LISTED, new MapSqlParameterSource());
    }

    private Map<Long, Item> loadFeatures(Set<Long> ids) {
        return load("SELECT " + CARD + " FROM events e JOIN venues v ON v.id = e.venue_id WHERE e.id IN (:ids)",
                new MapSqlParameterSource("ids", ids));
    }

    private Map<Long, Item> load(String sql, MapSqlParameterSource p) {
        Map<Long, Map<String, Object>> rows = new LinkedHashMap<>();
        db.query(sql, p, rs -> {
            Map<String, Object> card = new LinkedHashMap<>();
            card.put("id", rs.getLong("id"));
            card.put("title", rs.getString("title"));
            card.put("slug", rs.getString("slug"));
            card.put("category", rs.getString("category"));
            card.put("starts_at", rs.getString("starts_at"));
            card.put("sale_starts_at", rs.getString("sale_starts_at"));
            card.put("poster_url", rs.getString("poster_url"));
            card.put("accent_color", rs.getString("accent_color"));
            card.put("is_featured", rs.getBoolean("is_featured"));
            card.put("status", rs.getString("status"));
            card.put("ended", rs.getBoolean("ended"));
            card.put("venue_name", rs.getString("venue_name"));
            card.put("venue_city", rs.getString("venue_city"));
            long minPrice = rs.getLong("min_price");
            card.put("min_price", rs.wasNull() ? null : minPrice);
            card.put("headliner", rs.getString("headliner"));
            // internal fields, removed before the card is returned
            card.put("_organizer_id", rs.getObject("organizer_id") == null ? null : rs.getLong("organizer_id"));
            card.put("_pop", Math.log1p(rs.getLong("sold_30d") + 2.0 * rs.getLong("fav_count")));
            rows.put(rs.getLong("id"), card);
        });
        if (rows.isEmpty()) return Map.of();

        Map<Long, Map<Long, String>> artists = new HashMap<>();
        db.query("""
                SELECT COALESCE(e.parent_id, e.id) AS ev, a.id, a.name FROM event_artists ea
                JOIN artists a ON a.id = ea.artist_id JOIN events e ON e.id = ea.event_id
                WHERE COALESCE(e.parent_id, e.id) IN (:ids)""", new MapSqlParameterSource("ids", rows.keySet()), rs -> {
            artists.computeIfAbsent(rs.getLong("ev"), k -> new HashMap<>()).put(rs.getLong("id"), rs.getString("name"));
        });

        Map<Long, Item> out = new LinkedHashMap<>();
        rows.forEach((id, card) -> {
            Long org = (Long) card.remove("_organizer_id");
            double pop = (Double) card.remove("_pop");
            Map<Long, String> names = artists.getOrDefault(id, Map.of());
            Object price = card.get("min_price");
            out.put(id, new Item(id, (String) card.get("slug"), (String) card.get("title"), (String) card.get("category"), org,
                    (String) card.get("venue_city"), price == null ? 0 : (Long) price, names.keySet(), names, pop, card));
        });
        return out;
    }

    private List<Long> rootIds(String sql, long userId) {
        return db.queryForList(sql, Map.of("u", userId), Long.class);
    }

    private Map<String, Long> slugsToRoots(Set<String> slugs) {
        if (slugs.isEmpty()) return Map.of();
        Map<String, Long> out = new HashMap<>();
        db.query("SELECT slug, COALESCE(parent_id, id) AS root FROM events WHERE slug IN (:s)",
                new MapSqlParameterSource("s", slugs), rs -> {
                    out.put(rs.getString("slug"), rs.getLong("root"));
                });
        return out;
    }

    private static void add(Map<Long, Double> profile, Map<Long, String> why, long id, double w, String signal) {
        double before = profile.getOrDefault(id, 0.0);
        profile.put(id, before + w);
        // Keep the strongest signal as the explanation (bought > favorite > practice > view)
        String cur = why.get(id);
        if (cur == null || rank(signal) > rank(cur)) why.put(id, signal);
    }

    private static int rank(String s) {
        return switch (s) {
            case "bought" -> 4;
            case "favorite" -> 3;
            case "practice" -> 2;
            default -> 1;
        };
    }

    @SafeVarargs
    private static Set<String> union(Collection<String>... parts) {
        Set<String> s = new HashSet<>();
        for (Collection<String> c : parts) s.addAll(c);
        return s;
    }
}
