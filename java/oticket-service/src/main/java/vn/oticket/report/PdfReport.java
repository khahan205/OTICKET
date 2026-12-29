package vn.oticket.report;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.text.NumberFormat;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPCellEvent;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;

import vn.oticket.pdf.PdfFonts;
import vn.oticket.report.ReportData.DayRow;
import vn.oticket.report.ReportData.TierRow;
import vn.oticket.report.ReportData.ZoneRow;

/** One-file PDF summary for organizers: key figures, tiers with fill bars, zones, daily sales. */
public final class PdfReport {

    private static final Color BRAND = new Color(0x00, 0xA8, 0x44);
    private static final Color INK = new Color(0x12, 0x12, 0x12);
    private static final Color MUTED = new Color(0x6B, 0x6B, 0x6B);
    private static final Color LINE = new Color(0xE5, 0xE5, 0xE5);
    private static final Color SOFT = new Color(0xE8, 0xF8, 0xEE);
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private PdfReport() {}

    public static byte[] write(ReportData r, PdfFonts fonts) {
        Font h1 = new Font(fonts.bold(), 18, Font.NORMAL, INK);
        Font h2 = new Font(fonts.bold(), 12, Font.NORMAL, INK);
        Font body = new Font(fonts.regular(), 9.5f, Font.NORMAL, INK);
        Font small = new Font(fonts.regular(), 8.5f, Font.NORMAL, MUTED);
        Font head = new Font(fonts.bold(), 9, Font.NORMAL, Color.WHITE);
        Font bigNum = new Font(fonts.bold(), 15, Font.NORMAL, BRAND);

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document doc = new Document(PageSize.A4, 40, 40, 40, 40);
        PdfWriter.getInstance(doc, out);
        doc.addTitle("Báo cáo bán vé – " + r.event().title());
        doc.addCreator("OTICKET");
        doc.open();

        doc.add(new Paragraph("BÁO CÁO BÁN VÉ", new Font(fonts.bold(), 9, Font.NORMAL, BRAND)));
        doc.add(new Paragraph(r.event().title(), h1));
        Paragraph meta = new Paragraph(r.event().venue() + " · " + r.event().city() + " · " + r.event().startsAt().format(DT)
                + (r.event().shows() > 1 ? " · " + r.event().shows() + " suất diễn" : "") + "\nBan tổ chức: " + r.event().organizer()
                + " · Tạo lúc " + r.generatedAt().format(DT), small);
        meta.setSpacingAfter(14);
        doc.add(meta);

        // Key figures as tiles
        PdfPTable tiles = new PdfPTable(4);
        tiles.setWidthPercentage(100);
        tile(tiles, "Doanh thu", money(r.totals().revenue()), bigNum, small);
        tile(tiles, "Vé đã bán", count(r.totals().sold()) + " / " + count(r.totals().capacity()), bigNum, small);
        tile(tiles, "Lấp đầy", pct(r.totals().fillRate()), bigNum, small);
        tile(tiles, "Đã soát vé", pct(r.totals().checkInRate()), bigNum, small);
        tiles.setSpacingAfter(8);
        doc.add(tiles);
        doc.add(new Paragraph("Đơn đã thanh toán: " + count(r.totals().paidOrders()) + " · Đang giữ chỗ: " + count(r.totals().held())
                + " · Vé bán lại: " + count(r.totals().resaleTickets()) + " (" + money(r.totals().resaleValue()) + ")", small));

        section(doc, "Theo hạng vé", h2);
        PdfPTable t = table(new float[] {2.1f, 2.3f, 2f, 1.1f, 1.1f, 2.2f, 2.2f}, head,
                "Suất diễn", "Hạng vé", "Giá", "Số chỗ", "Đã bán", "Lấp đầy", "Doanh thu");
        for (TierRow x : r.tiers()) {
            t.addCell(text(x.show(), body));
            t.addCell(text(x.name(), body));
            t.addCell(right(money(x.price()), body));
            t.addCell(right(count(x.capacity()), body));
            t.addCell(right(count(x.sold()), body));
            t.addCell(bar(x.fillRate(), small));
            t.addCell(right(money(x.revenue()), body));
        }
        doc.add(t);

        section(doc, "Theo khu", h2);
        PdfPTable z = table(new float[] {2.2f, 3.4f, 2.4f, 1.2f, 1.2f, 2.4f}, head, "Suất diễn", "Khu", "Hạng vé", "Số chỗ", "Đã bán", "Lấp đầy");
        for (ZoneRow x : r.zones()) {
            z.addCell(text(x.show(), body));
            z.addCell(text(x.zone(), body));
            z.addCell(text(x.tier(), body));
            z.addCell(right(count(x.capacity()), body));
            z.addCell(right(count(x.sold()), body));
            z.addCell(bar(x.fillRate(), small));
        }
        doc.add(z);

        section(doc, "Doanh thu theo ngày", h2);
        List<DayRow> days = r.days();
        if (days.isEmpty()) {
            doc.add(new Paragraph("Chưa có đơn hàng nào được thanh toán.", small));
        } else {
            long max = days.stream().mapToLong(DayRow::revenue).max().orElse(1);
            PdfPTable d = table(new float[] {1.6f, 1f, 1f, 2f, 3.4f}, head, "Ngày", "Số đơn", "Số vé", "Doanh thu", "");
            for (DayRow x : days) {
                d.addCell(text(x.day().format(D), body));
                d.addCell(right(count(x.orders()), body));
                d.addCell(right(count(x.tickets()), body));
                d.addCell(right(money(x.revenue()), body));
                d.addCell(bar(max == 0 ? 0 : (double) x.revenue() / max, null));
            }
            doc.add(d);
        }

        Paragraph foot = new Paragraph("Doanh thu chỉ tính đơn mua lần đầu đã thanh toán. Giao dịch bán lại là tiền giữa người mua với nhau.", small);
        foot.setSpacingBefore(16);
        doc.add(foot);
        doc.close();
        return out.toByteArray();
    }

    private static void section(Document doc, String title, Font font) {
        Paragraph p = new Paragraph(title, font);
        p.setSpacingBefore(16);
        p.setSpacingAfter(6);
        doc.add(p);
    }

    private static void tile(PdfPTable t, String label, String value, Font valueFont, Font labelFont) {
        PdfPCell c = new PdfPCell();
        c.setBackgroundColor(SOFT);
        c.setBorderColor(Color.WHITE);
        c.setBorderWidth(3);
        c.setPadding(8);
        c.addElement(new Paragraph(label, labelFont));
        c.addElement(new Paragraph(value, valueFont));
        t.addCell(c);
    }

    private static PdfPTable table(float[] widths, Font head, String... names) {
        PdfPTable t = new PdfPTable(widths);
        t.setWidthPercentage(100);
        t.setHeaderRows(1);
        for (String n : names) {
            PdfPCell c = new PdfPCell(new Phrase(n, head));
            c.setBackgroundColor(BRAND);
            c.setBorderColor(BRAND);
            c.setPadding(5);
            t.addCell(c);
        }
        return t;
    }

    private static PdfPCell text(String s, Font f) {
        PdfPCell c = new PdfPCell(new Phrase(s == null ? "" : s, f));
        c.setBorder(Rectangle.BOTTOM);
        c.setBorderColor(LINE);
        c.setPadding(5);
        return c;
    }

    private static PdfPCell right(String s, Font f) {
        PdfPCell c = text(s, f);
        c.setHorizontalAlignment(Element.ALIGN_RIGHT);
        return c;
    }

    /** Cell with a horizontal bar filled to `ratio` (0..1) and the percentage written next to it when a font is given. */
    private static PdfPCell bar(double ratio, Font label) {
        PdfPCell c = text(label == null ? "" : pct(ratio), label == null ? new Font() : label);
        c.setHorizontalAlignment(Element.ALIGN_RIGHT);
        double k = Math.max(0, Math.min(1, ratio));
        c.setCellEvent(new PdfPCellEvent() {
            @Override
            public void cellLayout(PdfPCell cell, Rectangle pos, PdfContentByte[] canvases) {
                PdfContentByte cb = canvases[PdfPTable.BACKGROUNDCANVAS];
                float x = pos.getLeft() + 4, y = pos.getBottom() + pos.getHeight() / 2 - 3;
                float w = (pos.getWidth() - 8) * (label == null ? 1f : 0.62f);
                cb.setColorFill(LINE);
                cb.roundRectangle(x, y, w, 6, 3);
                cb.fill();
                if (k > 0) {
                    cb.setColorFill(BRAND);
                    cb.roundRectangle(x, y, (float) Math.max(6, w * k), 6, 3);
                    cb.fill();
                }
            }
        });
        return c;
    }

    private static String money(long v) {
        return NumberFormat.getIntegerInstance(Locale.forLanguageTag("vi-VN")).format(v) + " đ";
    }

    private static String count(long v) {
        return NumberFormat.getIntegerInstance(Locale.forLanguageTag("vi-VN")).format(v);
    }

    private static String pct(double v) {
        if (v > 0 && v < 0.001) return "<0,1%"; // a few tickets sold should not read as 0%
        return String.format(Locale.forLanguageTag("vi-VN"), "%.1f%%", v * 100);
    }
}
