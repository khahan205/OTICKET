package vn.oticket.editor;

import java.util.ArrayList;
import java.util.List;

/**
 * Java port of backend/src/layout.js (pxToM, rowLabel, fillPolygon, gridSeats), so the preview shows
 * exactly the seats "npm run import-layout" will create. Keep both in sync.
 *
 * Meters: origin at the middle of the stage front edge, x to the right (seen from the audience),
 * y away from the stage, z is height.
 */
public final class SeatFill {

    private SeatFill() {}

    public record Seat(String row, int number, double x, double y, double z) {}

    public static double round2(double n) {
        // Math.round in JS rounds .5 up (towards +infinity), same as Java's Math.round
        return Math.round(n * 100) / 100.0;
    }

    /** Pixel -> meters. */
    public static double[] pxToM(double px, double py, double scale, double ox, double oy) {
        return new double[] {round2((px - ox) * scale), round2((py - oy) * scale)};
    }

    /** Rows A, B, ..., Z, AA, AB... ; standing sections P01, P02... */
    public static String rowLabel(int i, String kind) {
        if ("standing".equals(kind)) return "P" + String.format("%02d", i + 1);
        StringBuilder s = new StringBuilder();
        int n = i;
        do {
            s.insert(0, (char) ('A' + n % 26));
            n = n / 26 - 1;
        } while (n >= 0);
        return s.toString();
    }

    public static double[] normalize(double x, double y) {
        double len = Math.hypot(x, y);
        if (len == 0) len = 1;
        return new double[] {x / len, y / len};
    }

    /**
     * Fills a polygon (meters) with parallel rows along the facing direction.
     * Row A is closest to the stage; seat 1 is on the left as seen from the seat.
     */
    public static List<Seat> fillPolygon(List<double[]> poly, String kind, double[] facing, double seatPitch, double rowPitch,
                                         double base, double rise) {
        double[] f = normalize(facing[0], facing[1]);
        double[] right = {-f[1], f[0]};
        List<double[]> local = new ArrayList<>(poly.size());
        double vMin = Double.POSITIVE_INFINITY, vMax = Double.NEGATIVE_INFINITY;
        for (double[] p : poly) {
            double u = p[0] * right[0] + p[1] * right[1];
            double v = -(p[0] * f[0] + p[1] * f[1]);
            local.add(new double[] {u, v});
            vMin = Math.min(vMin, v);
            vMax = Math.max(vMax, v);
        }
        List<Seat> seats = new ArrayList<>();
        if (seatPitch <= 0 || rowPitch <= 0 || poly.size() < 3) return seats;
        int row = 0;
        for (double v = vMin + rowPitch / 2; v <= vMax - rowPitch / 2 + 1e-6; v += rowPitch) {
            List<Double> xs = crossings(local, v);
            List<Double> us = new ArrayList<>();
            for (int i = 0; i + 1 < xs.size(); i += 2) {
                int n = (int) Math.floor((xs.get(i + 1) - xs.get(i)) / seatPitch + 1e-6);
                double start = (xs.get(i) + xs.get(i + 1)) / 2 - ((n - 1) * seatPitch) / 2;
                for (int k = 0; k < n; k++) us.add(start + k * seatPitch);
            }
            if (us.isEmpty()) continue;
            us.sort(Double::compare);
            double z = "standing".equals(kind) ? base : base + row * rise;
            for (int k = 0; k < us.size(); k++) {
                double u = us.get(k);
                seats.add(new Seat(rowLabel(row, kind), k + 1,
                        round2(u * right[0] - v * f[0]), round2(u * right[1] - v * f[1]), round2(z)));
            }
            row++;
        }
        return seats;
    }

    /** Intersections of the line v = const with the polygon, sorted by u. */
    private static List<Double> crossings(List<double[]> poly, double v) {
        List<Double> out = new ArrayList<>();
        for (int i = 0; i < poly.size(); i++) {
            double[] a = poly.get(i), b = poly.get((i + 1) % poly.size());
            if ((a[1] <= v && b[1] > v) || (b[1] <= v && a[1] > v)) out.add(a[0] + ((v - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
        out.sort(Double::compare);
        return out;
    }

    /** Fixed grid (meters): seat c of row r at (x0 + c*dx, y0 + r*dy), z = base + r*rise. */
    public static List<Seat> gridSeats(int rows, int cols, double x0, double dx, double y0, double dy, double base, double rise, String kind) {
        List<Seat> seats = new ArrayList<>();
        for (int r = 0; r < rows; r++) {
            for (int c = 0; c < cols; c++) {
                seats.add(new Seat(rowLabel(r, kind), c + 1, round2(x0 + c * dx), round2(y0 + r * dy), round2(base + r * rise)));
            }
        }
        return seats;
    }
}
