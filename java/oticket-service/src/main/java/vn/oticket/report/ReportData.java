package vn.oticket.report;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Sales figures of one event (all its shows), ready to be written to Excel or PDF. */
public record ReportData(
        EventInfo event,
        Totals totals,
        List<TierRow> tiers,
        List<ZoneRow> zones,
        List<DayRow> days,
        LocalDateTime generatedAt) {

    public record EventInfo(long id, String title, String slug, String venue, String city, String organizer,
                            LocalDateTime startsAt, LocalDateTime endsAt, int shows) {}

    /** revenue = paid first-hand orders only (resale money goes between fans, not to the organizer). */
    public record Totals(long capacity, long sold, long held, long revenue, long paidOrders,
                         long resaleTickets, long resaleValue, long checkedIn, long issuedTickets) {

        public double fillRate() {
            return capacity == 0 ? 0 : (double) sold / capacity;
        }

        public double checkInRate() {
            return issuedTickets == 0 ? 0 : (double) checkedIn / issuedTickets;
        }
    }

    public record TierRow(String show, String name, long price, long capacity, long sold, long held, long revenue) {

        public long available() {
            return Math.max(0, capacity - sold - held);
        }

        public double fillRate() {
            return capacity == 0 ? 0 : (double) sold / capacity;
        }
    }

    public record ZoneRow(String show, String zone, String tier, long capacity, long sold) {

        public double fillRate() {
            return capacity == 0 ? 0 : (double) sold / capacity;
        }
    }

    public record DayRow(LocalDate day, long orders, long tickets, long revenue) {}
}
