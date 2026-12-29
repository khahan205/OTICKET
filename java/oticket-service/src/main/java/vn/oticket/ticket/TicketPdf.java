package vn.oticket.ticket;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.NumberFormat;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.EnumMap;
import java.util.Locale;
import java.util.Map;

import com.fasterxml.jackson.databind.JsonNode;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;
import com.lowagie.text.Document;
import com.lowagie.text.Image;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfWriter;

import vn.oticket.pdf.PdfFonts;

/**
 * Printable e-tickets: one ticket per page, drawn like a paper ticket with a tear-off stub.
 * The QR code holds the ticket code, exactly like the QR shown in "Vé của tôi", and is drawn as vector squares.
 */
public final class TicketPdf {

    // Page: 180 x 80 mm
    private static final float W = mm(180), H = mm(80), STUB = mm(58);
    private static final Color BRAND = new Color(0x00, 0xC8, 0x53);
    private static final Color INK = new Color(0x12, 0x12, 0x12);
    private static final Color MUTED = new Color(0x70, 0x70, 0x70);
    private static final Color PAPER = new Color(0xFA, 0xFA, 0xF7);
    private static final DateTimeFormatter IN = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("EEEE, dd/MM/yyyy", Locale.forLanguageTag("vi-VN"));
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm");

    private TicketPdf() {}

    /** @param unlock the JSON answer of the Node API POST /api/tickets/unlock */
    public static byte[] write(JsonNode unlock, PdfFonts fonts, Path publicDir) {
        JsonNode order = unlock.path("order");
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(new Rectangle(W, H), 0, 0, 0, 0);
        PdfWriter writer = PdfWriter.getInstance(doc, out);
        doc.addTitle("Vé điện tử " + order.path("order_code").asText());
        doc.addCreator("OTICKET");
        doc.open();
        int n = 0;
        for (JsonNode t : unlock.path("tickets")) {
            if (t.path("code").isNull() || t.path("code").asText().isEmpty()) continue; // used, resold or listed for resale
            if (n++ > 0) doc.newPage();
            drawTicket(writer.getDirectContent(), t, order, fonts, publicDir);
        }
        if (n == 0) throw new IllegalArgumentException("no printable tickets");
        doc.close();
        return out.toByteArray();
    }

    /** Number of tickets that would be printed (valid, not listed for resale). */
    public static int printable(JsonNode unlock) {
        int n = 0;
        for (JsonNode t : unlock.path("tickets")) if (!t.path("code").isNull() && !t.path("code").asText().isEmpty()) n++;
        return n;
    }

    private static void drawTicket(PdfContentByte cb, JsonNode t, JsonNode order, PdfFonts fonts, Path publicDir) {
        BaseFont reg = fonts.regular(), bold = fonts.bold();
        float body = W - STUB;

        // Paper with the dark stub on the right
        cb.setColorFill(PAPER);
        cb.rectangle(0, 0, W, H);
        cb.fill();
        cb.setColorFill(INK);
        cb.rectangle(body, 0, STUB, H);
        cb.fill();

        // Poster strip on the left
        float px = mm(6), pw = mm(30), ph = H - mm(12);
        Image poster = poster(t.path("poster_url").asText(null), publicDir);
        if (poster != null) {
            poster.scaleToFit(pw, ph);
            // Center-crop look: fill the strip height, clip to the strip
            float scale = Math.max(pw / poster.getWidth(), ph / poster.getHeight());
            poster.scaleAbsolute(poster.getWidth() * scale, poster.getHeight() * scale);
            cb.saveState();
            cb.roundRectangle(px, mm(6), pw, ph, mm(2.5f));
            cb.clip();
            cb.newPath();
            poster.setAbsolutePosition(px + (pw - poster.getScaledWidth()) / 2, mm(6) + (ph - poster.getScaledHeight()) / 2);
            try {
                cb.addImage(poster);
            } catch (Exception ignored) {
                // a broken image just leaves the strip empty
            }
            cb.restoreState();
        } else {
            cb.setColorFill(BRAND);
            cb.roundRectangle(px, mm(6), pw, ph, mm(2.5f));
            cb.fill();
        }

        // Main text
        float x = px + pw + mm(6), maxW = body - x - mm(6);
        float y = H - mm(11);
        text(cb, bold, 7, BRAND, x, y, "OTICKET · VÉ ĐIỆN TỬ");
        y -= mm(6.5f);
        for (String line : wrap(t.path("event_title").asText(), bold, 12.5f, maxW, 2)) {
            text(cb, bold, 12.5f, INK, x, y, line);
            y -= mm(5.2f);
        }
        LocalDateTime starts = parse(t.path("starts_at").asText(null));
        LocalDateTime doors = parse(t.path("doors_open_at").asText(null));
        y -= mm(0.8f);
        if (starts != null) {
            String when = cap(starts.format(DAY)) + " · " + starts.format(TIME) + (doors != null ? " (mở cửa " + doors.format(TIME) + ")" : "");
            text(cb, reg, 8, INK, x, y, fit(when, reg, 8, maxW));
            y -= mm(4.2f);
        }
        String venue = t.path("venue_name").asText("") + (order.hasNonNull("venue_address") ? " – " + order.path("venue_address").asText() : "")
                + ", " + t.path("venue_city").asText("");
        text(cb, reg, 8, MUTED, x, y, fit(venue, reg, 8, maxW));

        // Seat boxes
        float by = mm(22);
        float colW = maxW / 3;
        field(cb, reg, bold, x, by, colW, "KHU", t.path("zone_name").asText());
        field(cb, reg, bold, x + colW, by, colW, "HẠNG VÉ", t.path("tier_name").asText());
        field(cb, reg, bold, x + 2 * colW, by, colW, "GHẾ", seatOnly(t.path("seat_label").asText(), t.path("zone_name").asText()));
        String holder = t.path("holder_name").asText(order.path("holder_name").asText(""));
        String idMasked = order.path("holder_id_masked").asText("");
        text(cb, reg, 6.5f, MUTED, x, mm(10.5f), "NGƯỜI SỞ HỮU");
        String price = NumberFormat.getIntegerInstance(Locale.forLanguageTag("vi-VN")).format(t.path("unit_price").asLong()) + " đ";
        float holderW = maxW - bold.getWidthPoint(price, 8.5f) - mm(4);
        text(cb, bold, 8.5f, INK, x, mm(6.5f), fit(holder + (idMasked.isEmpty() ? "" : " · CCCD " + idMasked), bold, 8.5f, holderW));
        textRight(cb, bold, 8.5f, INK, body - mm(6), mm(6.5f), price);
        textRight(cb, reg, 6.5f, MUTED, body - mm(6), mm(10.5f), "ĐƠN " + order.path("order_code").asText());

        // Perforation between body and stub: half-circle notches and a dashed line
        cb.setColorFill(Color.WHITE);
        cb.circle(body, H, mm(3));
        cb.fill();
        cb.circle(body, 0, mm(3));
        cb.fill();
        cb.setColorStroke(new Color(0xBB, 0xBB, 0xBB));
        cb.setLineWidth(0.8f);
        cb.setLineDash(3, 3, 0);
        cb.moveTo(body, mm(4));
        cb.lineTo(body, H - mm(4));
        cb.stroke();
        cb.setLineDash(0);

        // Stub: QR on a white card + code
        String code = t.path("code").asText();
        float q = STUB - mm(16);
        float qx = body + (STUB - q) / 2, qy = H - mm(9) - q;
        cb.setColorFill(Color.WHITE);
        cb.roundRectangle(qx - mm(2.5f), qy - mm(2.5f), q + mm(5), q + mm(5), mm(2));
        cb.fill();
        qr(cb, code, qx, qy, q);
        textCenter(cb, bold, 6.5f, Color.WHITE, body + STUB / 2, mm(11), spaced(code));
        textCenter(cb, reg, 6, new Color(0xAA, 0xAA, 0xAA), body + STUB / 2, mm(6.5f), "Đưa mã này cho nhân viên soát vé");
    }

    private static void field(PdfContentByte cb, BaseFont reg, BaseFont bold, float x, float y, float w, String label, String value) {
        text(cb, reg, 6.5f, MUTED, x, y + mm(5.5f), label);
        float size = 11;
        while (size > 7 && bold.getWidthPoint(value, size) > w - mm(3)) size -= 0.5f;
        text(cb, bold, size, INK, x, y, fit(value, bold, size, w - mm(3)));
    }

    /** QR code as vector squares, quiet zone included in the box. */
    private static void qr(PdfContentByte cb, String value, float x, float y, float size) {
        BitMatrix m;
        try {
            Map<EncodeHintType, Object> hints = new EnumMap<>(EncodeHintType.class);
            hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
            hints.put(EncodeHintType.MARGIN, 0);
            m = new QRCodeWriter().encode(value, BarcodeFormat.QR_CODE, 0, 0, hints);
        } catch (WriterException e) {
            throw new IllegalStateException(e);
        }
        float cell = size / m.getWidth();
        cb.setColorFill(INK);
        for (int r = 0; r < m.getHeight(); r++) {
            for (int c = 0; c < m.getWidth(); c++) {
                // a hair of overlap avoids white seams between neighbouring squares in some viewers
                if (m.get(c, r)) cb.rectangle(x + c * cell, y + size - (r + 1) * cell, cell + 0.05f, cell + 0.05f);
            }
        }
        cb.fill();
    }

    private static Image poster(String url, Path publicDir) {
        if (url == null || url.isBlank() || !url.startsWith("/")) url = "/images/default-event.gif";
        try {
            Path root = publicDir.toAbsolutePath().normalize();
            Path file = root.resolve(url.substring(1)).normalize();
            if (!file.startsWith(root) || !Files.isReadable(file)) return null; // stay inside the public folder
            return Image.getInstance(Files.readAllBytes(file));
        } catch (Exception e) {
            return null;
        }
    }

    // --- text helpers ---

    private static void text(PdfContentByte cb, BaseFont f, float size, Color c, float x, float y, String s) {
        cb.beginText();
        cb.setFontAndSize(f, size);
        cb.setColorFill(c);
        cb.showTextAligned(PdfContentByte.ALIGN_LEFT, s, x, y, 0);
        cb.endText();
    }

    private static void textRight(PdfContentByte cb, BaseFont f, float size, Color c, float x, float y, String s) {
        cb.beginText();
        cb.setFontAndSize(f, size);
        cb.setColorFill(c);
        cb.showTextAligned(PdfContentByte.ALIGN_RIGHT, s, x, y, 0);
        cb.endText();
    }

    private static void textCenter(PdfContentByte cb, BaseFont f, float size, Color c, float x, float y, String s) {
        cb.beginText();
        cb.setFontAndSize(f, size);
        cb.setColorFill(c);
        cb.showTextAligned(PdfContentByte.ALIGN_CENTER, s, x, y, 0);
        cb.endText();
    }

    /** Shortens with an ellipsis until it fits. */
    static String fit(String s, BaseFont f, float size, float w) {
        if (f.getWidthPoint(s, size) <= w) return s;
        String cut = s;
        while (cut.length() > 1 && f.getWidthPoint(cut + "…", size) > w) cut = cut.substring(0, cut.length() - 1);
        return cut.strip() + "…";
    }

    /** Word wrap into at most maxLines lines; the last one gets an ellipsis if text remains. */
    static java.util.List<String> wrap(String s, BaseFont f, float size, float w, int maxLines) {
        java.util.List<String> lines = new java.util.ArrayList<>();
        StringBuilder line = new StringBuilder();
        String[] words = s.split("\\s+");
        for (int i = 0; i < words.length; i++) {
            String next = line.isEmpty() ? words[i] : line + " " + words[i];
            if (f.getWidthPoint(next, size) <= w || line.isEmpty()) {
                line = new StringBuilder(next);
                continue;
            }
            lines.add(line.toString());
            line = new StringBuilder(words[i]);
            if (lines.size() == maxLines - 1) {
                StringBuilder rest = new StringBuilder(line);
                for (int j = i + 1; j < words.length; j++) rest.append(' ').append(words[j]);
                lines.add(fit(rest.toString(), f, size, w));
                return lines;
            }
        }
        if (!line.isEmpty()) lines.add(fit(line.toString(), f, size, w));
        return lines;
    }

    /**
     * The seat part of a seat label, since the zone has its own box:
     * "BLACK SWAN · Hàng B · Ghế 12" -> "Hàng B · Ghế 12", "VIP-A12" -> "A12". Unchanged when nothing matches.
     */
    static String seatOnly(String label, String zone) {
        String s = label;
        if (zone != null && !zone.isBlank() && s.startsWith(zone)) s = s.substring(zone.length()).replaceFirst("^[\\s·\\-:]+", "");
        else if (s.matches("[A-Za-z0-9]+-[A-Za-z]*\\d+")) s = s.substring(s.indexOf('-') + 1);
        return s.isBlank() ? label : s;
    }

    private static String spaced(String code) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < code.length(); i++) {
            if (i > 0 && i % 4 == 0) b.append(' ');
            b.append(code.charAt(i));
        }
        return b.toString().toUpperCase(Locale.ROOT);
    }

    private static String cap(String s) {
        return s.isEmpty() ? s : Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    private static LocalDateTime parse(String s) {
        if (s == null || s.isBlank() || "null".equals(s)) return null;
        try {
            return LocalDateTime.parse(s.length() > 19 ? s.substring(0, 19) : s, IN);
        } catch (Exception e) {
            return null;
        }
    }

    private static float mm(float v) {
        return v * 72f / 25.4f;
    }
}
