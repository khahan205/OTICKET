package vn.oticket.report;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import vn.oticket.auth.ApiException;
import vn.oticket.report.ReportData.DayRow;
import vn.oticket.report.ReportData.EventInfo;
import vn.oticket.report.ReportData.TierRow;
import vn.oticket.report.ReportData.Totals;
import vn.oticket.report.ReportData.ZoneRow;

/** Collects the sales figures of an event and its shows straight from MySQL. */
@Service
public class ReportService {

    private static final DateTimeFormatter SHOW_LABEL = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private final NamedParameterJdbcTemplate db;

    public ReportService(NamedParameterJdbcTemplate db) {
        this.db = db;
    }

    public ReportData build(long eventId) {
        // A show id also works: report on its whole event
        List<Long> roots = db.queryForList("SELECT COALESCE(parent_id, id) FROM events WHERE id = :id",
                Map.of("id", eventId), Long.class);
        if (roots.isEmpty()) throw new ApiException(404, "Không tìm thấy sự kiện");
        long root = roots.get(0);

        // Shows: the root itself when it has no child shows
        List<Map<String, Object>> showRows = db.queryForList(
                "SELECT id, starts_at FROM events WHERE parent_id = :root ORDER BY starts_at", Map.of("root", root));
        if (showRows.isEmpty()) showRows = db.queryForList("SELECT id, starts_at FROM events WHERE id = :root", Map.of("root", root));
        Map<Long, String> showLabel = new HashMap<>();
        for (Map<String, Object> r : showRows) {
            showLabel.put(((Number) r.get("id")).longValue(), toLdt(r.get("starts_at")).format(SHOW_LABEL));
        }
        List<Long> ids = showRows.stream().map(r -> ((Number) r.get("id")).longValue()).collect(Collectors.toList());
        if (!ids.contains(root)) ids.add(root);
        MapSqlParameterSource p = new MapSqlParameterSource("ids", ids).addValue("root", root);

        EventInfo info = db.queryForObject("""
                SELECT e.id, e.title, e.slug, e.starts_at, e.ends_at, v.name AS venue, v.city, o.name AS organizer
                FROM events e JOIN venues v ON v.id = e.venue_id LEFT JOIN organizers o ON o.id = e.organizer_id
                WHERE e.id = :root""", p, (rs, i) -> new EventInfo(
                rs.getLong("id"), rs.getString("title"), rs.getString("slug"), rs.getString("venue"), rs.getString("city"),
                Objects.toString(rs.getString("organizer"), "—"), ldt(rs, "starts_at"), ldt(rs, "ends_at"), showLabel.size()));

        // Revenue per tier from paid first-hand orders
        Map<Long, long[]> paidByTier = new HashMap<>();
        db.query("""
                SELECT oi.tier_id, COUNT(*) AS n, SUM(oi.unit_price) AS amount
                FROM order_items oi JOIN orders o ON o.id = oi.order_id
                WHERE o.event_id IN (:ids) AND o.status = 'paid' AND o.kind = 'primary'
                GROUP BY oi.tier_id""", p, rs -> {
            paidByTier.put(rs.getLong("tier_id"), new long[] {rs.getLong("n"), rs.getLong("amount")});
        });

        List<TierRow> tiers = db.query("""
                SELECT t.id, t.event_id, t.name, t.price, COUNT(evs.seat_id) AS capacity,
                       COALESCE(SUM(evs.status = 'sold'), 0) AS sold, COALESCE(SUM(evs.status = 'held'), 0) AS held
                FROM ticket_tiers t LEFT JOIN event_seats evs ON evs.tier_id = t.id
                WHERE t.event_id IN (:ids)
                GROUP BY t.id, t.event_id, t.name, t.price, t.sort_order
                ORDER BY t.event_id, t.sort_order, t.id""", p, (rs, i) -> new TierRow(
                showLabel.getOrDefault(rs.getLong("event_id"), ""), rs.getString("name"), rs.getLong("price"),
                rs.getLong("capacity"), rs.getLong("sold"), rs.getLong("held"),
                paidByTier.getOrDefault(rs.getLong("id"), new long[] {0, 0})[1]));

        List<ZoneRow> zones = db.query("""
                SELECT es.event_id, es.zone_name, t.name AS tier, COUNT(*) AS capacity, COALESCE(SUM(evs.status = 'sold'), 0) AS sold
                FROM event_sections es
                JOIN ticket_tiers t ON t.id = es.tier_id
                JOIN seats s ON s.section_id = es.section_id
                JOIN event_seats evs ON evs.event_id = es.event_id AND evs.seat_id = s.id
                WHERE es.event_id IN (:ids)
                GROUP BY es.event_id, es.section_id, es.zone_name, t.name, es.sort_order
                ORDER BY es.event_id, es.sort_order""", p, (rs, i) -> new ZoneRow(
                showLabel.getOrDefault(rs.getLong("event_id"), ""), rs.getString("zone_name"), rs.getString("tier"),
                rs.getLong("capacity"), rs.getLong("sold")));

        List<DayRow> days = db.query("""
                SELECT DATE(o.paid_at) AS day, COUNT(DISTINCT o.id) AS orders, COUNT(oi.id) AS tickets, SUM(oi.unit_price) AS revenue
                FROM orders o JOIN order_items oi ON oi.order_id = o.id
                WHERE o.event_id IN (:ids) AND o.status = 'paid' AND o.kind = 'primary' AND o.paid_at IS NOT NULL
                GROUP BY DATE(o.paid_at) ORDER BY day""", p, (rs, i) -> new DayRow(
                rs.getObject("day", LocalDate.class), rs.getLong("orders"), rs.getLong("tickets"), rs.getLong("revenue")));

        Map<String, Object> orders = db.queryForMap("""
                SELECT COALESCE(SUM(kind = 'primary'), 0) AS paid_orders,
                       COALESCE(SUM(CASE WHEN kind = 'resale' THEN total_amount END), 0) AS resale_value
                FROM orders WHERE event_id IN (:ids) AND status = 'paid'""", p);
        Map<String, Object> resale = db.queryForMap("""
                SELECT COUNT(*) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
                WHERE o.event_id IN (:ids) AND o.status = 'paid' AND o.kind = 'resale'""", p);
        Map<String, Object> tickets = db.queryForMap("""
                SELECT COALESCE(SUM(status IN ('valid','used')), 0) AS issued, COALESCE(SUM(status = 'used'), 0) AS used
                FROM tickets WHERE event_id IN (:ids)""", p);

        long capacity = tiers.stream().mapToLong(TierRow::capacity).sum();
        long sold = tiers.stream().mapToLong(TierRow::sold).sum();
        long held = tiers.stream().mapToLong(TierRow::held).sum();
        long revenue = tiers.stream().mapToLong(TierRow::revenue).sum();
        Totals totals = new Totals(capacity, sold, held, revenue, num(orders.get("paid_orders")),
                num(resale.get("n")), num(orders.get("resale_value")), num(tickets.get("used")), num(tickets.get("issued")));

        return new ReportData(info, totals, tiers, zones, days, LocalDateTime.now());
    }

    private static long num(Object o) {
        return o == null ? 0 : ((Number) o).longValue();
    }

    private static LocalDateTime ldt(ResultSet rs, String col) throws SQLException {
        return rs.getObject(col, LocalDateTime.class);
    }

    private static LocalDateTime toLdt(Object o) {
        if (o instanceof LocalDateTime l) return l;
        if (o instanceof java.sql.Timestamp t) return t.toLocalDateTime();
        return LocalDateTime.parse(String.valueOf(o).replace(' ', 'T'));
    }
}
