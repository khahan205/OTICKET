package vn.oticket.report;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.format.DateTimeFormatter;

import org.apache.poi.ss.usermodel.BorderStyle;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.FillPatternType;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.HorizontalAlignment;
import org.apache.poi.ss.usermodel.IndexedColors;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xddf.usermodel.chart.AxisCrosses;
import org.apache.poi.xddf.usermodel.chart.AxisPosition;
import org.apache.poi.xddf.usermodel.chart.BarDirection;
import org.apache.poi.xddf.usermodel.chart.ChartTypes;
import org.apache.poi.xddf.usermodel.chart.XDDFBarChartData;
import org.apache.poi.xddf.usermodel.chart.XDDFCategoryAxis;
import org.apache.poi.xddf.usermodel.chart.XDDFChartData;
import org.apache.poi.xddf.usermodel.chart.XDDFDataSource;
import org.apache.poi.xddf.usermodel.chart.XDDFDataSourcesFactory;
import org.apache.poi.xddf.usermodel.chart.XDDFNumericalDataSource;
import org.apache.poi.xddf.usermodel.chart.XDDFValueAxis;
import org.apache.poi.xssf.usermodel.XSSFChart;
import org.apache.poi.xssf.usermodel.XSSFClientAnchor;
import org.apache.poi.xssf.usermodel.XSSFDrawing;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import vn.oticket.report.ReportData.DayRow;
import vn.oticket.report.ReportData.TierRow;
import vn.oticket.report.ReportData.ZoneRow;

/** Excel workbook: overview, tiers (with a revenue chart), zones, daily sales (with a line chart). */
public final class ExcelReport {

    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private ExcelReport() {}

    public static byte[] write(ReportData r) throws IOException {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            overview(wb, st, r);
            tiers(wb, st, r);
            zones(wb, st, r);
            days(wb, st, r);
            wb.write(out);
            return out.toByteArray();
        }
    }

    private static void overview(XSSFWorkbook wb, Styles st, ReportData r) {
        XSSFSheet s = wb.createSheet("Tổng quan");
        int y = 0;
        cell(s.createRow(y++), 0, "BÁO CÁO BÁN VÉ – " + r.event().title(), st.title);
        cell(s.createRow(y++), 0, "Tạo lúc " + r.generatedAt().format(DT) + " · Dữ liệu từ OTICKET", st.muted);
        y++;
        Object[][] rows = {
                {"Sự kiện", r.event().title(), null},
                {"Địa điểm", r.event().venue() + " · " + r.event().city(), null},
                {"Ban tổ chức", r.event().organizer(), null},
                {"Thời gian", r.event().startsAt().format(DT) + (r.event().shows() > 1 ? " (" + r.event().shows() + " suất diễn)" : ""), null},
                {"Tổng số chỗ", r.totals().capacity(), st.integer},
                {"Đã bán", r.totals().sold(), st.integer},
                {"Đang giữ chỗ (chờ thanh toán)", r.totals().held(), st.integer},
                {"Tỉ lệ lấp đầy", r.totals().fillRate(), st.percent},
                {"Doanh thu bán vé (đơn đã thanh toán)", r.totals().revenue(), st.money},
                {"Số đơn đã thanh toán", r.totals().paidOrders(), st.integer},
                {"Vé bán lại thành công", r.totals().resaleTickets(), st.integer},
                {"Giá trị giao dịch bán lại", r.totals().resaleValue(), st.money},
                {"Vé đã phát hành", r.totals().issuedTickets(), st.integer},
                {"Đã soát vé vào cổng", r.totals().checkedIn(), st.integer},
                {"Tỉ lệ soát vé", r.totals().checkInRate(), st.percent},
        };
        for (Object[] row : rows) {
            Row x = s.createRow(y++);
            cell(x, 0, (String) row[0], st.label);
            Object v = row[1];
            if (v instanceof Number n) num(x, 1, n.doubleValue(), (CellStyle) row[2]);
            else cell(x, 1, String.valueOf(v), st.text);
        }
        s.setColumnWidth(0, 40 * 256);
        s.setColumnWidth(1, 60 * 256);
    }

    private static void tiers(XSSFWorkbook wb, Styles st, ReportData r) {
        XSSFSheet s = wb.createSheet("Hạng vé");
        String[] head = {"Suất diễn", "Hạng vé", "Giá vé", "Tổng chỗ", "Đã bán", "Đang giữ", "Còn trống", "Lấp đầy", "Doanh thu"};
        header(s, st, head);
        int y = 1;
        for (TierRow t : r.tiers()) {
            Row x = s.createRow(y++);
            cell(x, 0, t.show(), st.text);
            cell(x, 1, t.name(), st.text);
            num(x, 2, t.price(), st.money);
            num(x, 3, t.capacity(), st.integer);
            num(x, 4, t.sold(), st.integer);
            num(x, 5, t.held(), st.integer);
            num(x, 6, t.available(), st.integer);
            num(x, 7, t.fillRate(), st.percent);
            num(x, 8, t.revenue(), st.money);
        }
        totalRow(s, st, y, new int[] {3, 4, 5, 6}, new int[] {8}, 3, 7);
        widths(s, 18, 22, 14, 11, 11, 11, 11, 10, 18);
        if (y > 1) chart(s, ChartTypes.BAR, "Doanh thu theo hạng vé", 1, y - 1, 1, 8, y + 2, 0, y + 20, 9);
    }

    private static void zones(XSSFWorkbook wb, Styles st, ReportData r) {
        XSSFSheet s = wb.createSheet("Khu");
        header(s, st, new String[] {"Suất diễn", "Khu", "Hạng vé", "Tổng chỗ", "Đã bán", "Lấp đầy"});
        int y = 1;
        for (ZoneRow z : r.zones()) {
            Row x = s.createRow(y++);
            cell(x, 0, z.show(), st.text);
            cell(x, 1, z.zone(), st.text);
            cell(x, 2, z.tier(), st.text);
            num(x, 3, z.capacity(), st.integer);
            num(x, 4, z.sold(), st.integer);
            num(x, 5, z.fillRate(), st.percent);
        }
        totalRow(s, st, y, new int[] {3, 4}, new int[] {}, 3, 5);
        widths(s, 18, 28, 20, 11, 11, 10);
    }

    private static void days(XSSFWorkbook wb, Styles st, ReportData r) {
        XSSFSheet s = wb.createSheet("Theo ngày");
        header(s, st, new String[] {"Ngày", "Số đơn", "Số vé", "Doanh thu"});
        int y = 1;
        for (DayRow d : r.days()) {
            Row x = s.createRow(y++);
            cell(x, 0, d.day().format(D), st.text);
            num(x, 1, d.orders(), st.integer);
            num(x, 2, d.tickets(), st.integer);
            num(x, 3, d.revenue(), st.money);
        }
        if (y == 1) cell(s.createRow(1), 0, "Chưa có đơn hàng nào được thanh toán", st.muted);
        else totalRow(s, st, y, new int[] {1, 2}, new int[] {3}, 0, -1);
        widths(s, 14, 10, 10, 18);
        if (y > 2) chart(s, ChartTypes.LINE, "Doanh thu theo ngày", 1, y - 1, 0, 3, 1, 5, 20, 14);
    }

    /** Chart from category column catCol and value column valCol, rows r0..r1, placed in the given cell box. */
    private static void chart(XSSFSheet s, ChartTypes type, String title, int r0, int r1, int catCol, int valCol,
                              int boxRow1, int boxCol1, int boxRow2, int boxCol2) {
        XSSFDrawing drawing = s.createDrawingPatriarch();
        XSSFClientAnchor anchor = drawing.createAnchor(0, 0, 0, 0, boxCol1, boxRow1, boxCol2, boxRow2);
        XSSFChart chart = drawing.createChart(anchor);
        chart.setTitleText(title);
        chart.setTitleOverlay(false);
        XDDFCategoryAxis bottom = chart.createCategoryAxis(AxisPosition.BOTTOM);
        XDDFValueAxis left = chart.createValueAxis(AxisPosition.LEFT);
        left.setCrosses(AxisCrosses.AUTO_ZERO);
        XDDFDataSource<String> cats = XDDFDataSourcesFactory.fromStringCellRange(s, new CellRangeAddress(r0, r1, catCol, catCol));
        XDDFNumericalDataSource<Double> vals = XDDFDataSourcesFactory.fromNumericCellRange(s, new CellRangeAddress(r0, r1, valCol, valCol));
        XDDFChartData data = chart.createData(type, bottom, left);
        XDDFChartData.Series series = data.addSeries(cats, vals);
        series.setTitle("Doanh thu", null);
        if (data instanceof XDDFBarChartData bar) {
            bar.setBarDirection(BarDirection.COL);
            bar.setVaryColors(false);
        }
        chart.plot(data);
    }

    private static void header(XSSFSheet s, Styles st, String[] names) {
        Row x = s.createRow(0);
        for (int i = 0; i < names.length; i++) cell(x, i, names[i], st.head);
        s.createFreezePane(0, 1);
    }

    /**
     * "Tổng cộng" row under data rows 2..y (Excel numbering): SUM of the count and money columns,
     * and when rateCol >= 0 the overall fill rate = sold / capacity (sold is the column right after capacity).
     */
    private static void totalRow(XSSFSheet s, Styles st, int y, int[] countCols, int[] moneyCols, int capCol, int rateCol) {
        if (y <= 1) return;
        Row x = s.createRow(y);
        cell(x, 0, "Tổng cộng", st.totalLabel);
        for (int c : countCols) sum(x, c, y, st.totalInt);
        for (int c : moneyCols) sum(x, c, y, st.totalMoney);
        if (rateCol >= 0) {
            String cap = colName(capCol) + (y + 1), sold = colName(capCol + 1) + (y + 1);
            Cell rate = x.createCell(rateCol);
            rate.setCellFormula("IF(" + cap + "=0,0," + sold + "/" + cap + ")");
            rate.setCellStyle(st.totalPercent);
        }
    }

    private static void sum(Row x, int c, int lastRow, CellStyle style) {
        Cell cell = x.createCell(c);
        cell.setCellFormula("SUM(" + colName(c) + "2:" + colName(c) + lastRow + ")");
        cell.setCellStyle(style);
    }

    private static String colName(int c) {
        return String.valueOf((char) ('A' + c));
    }

    private static void widths(XSSFSheet s, int... chars) {
        for (int i = 0; i < chars.length; i++) s.setColumnWidth(i, chars[i] * 256);
    }

    private static void cell(Row r, int c, String v, CellStyle style) {
        Cell cell = r.createCell(c);
        cell.setCellValue(v);
        cell.setCellStyle(style);
    }

    private static void num(Row r, int c, double v, CellStyle style) {
        Cell cell = r.createCell(c);
        cell.setCellValue(v);
        cell.setCellStyle(style);
    }

    /** Shared cell styles (a workbook can only hold a limited number of styles, so they are created once). */
    private static final class Styles {
        final CellStyle title, muted, label, text, head, integer, money, percent, totalLabel, totalInt, totalMoney, totalPercent;

        Styles(XSSFWorkbook wb) {
            short intFmt = wb.createDataFormat().getFormat("#,##0");
            short moneyFmt = wb.createDataFormat().getFormat("#,##0 \"đ\"");
            short pctFmt = wb.createDataFormat().getFormat("0.00%");

            Font big = wb.createFont();
            big.setBold(true);
            big.setFontHeightInPoints((short) 15);
            title = wb.createCellStyle();
            title.setFont(big);

            Font grey = wb.createFont();
            grey.setItalic(true);
            grey.setColor(IndexedColors.GREY_50_PERCENT.getIndex());
            muted = wb.createCellStyle();
            muted.setFont(grey);

            Font bold = wb.createFont();
            bold.setBold(true);
            label = wb.createCellStyle();
            label.setFont(bold);
            text = wb.createCellStyle();

            Font white = wb.createFont();
            white.setBold(true);
            white.setColor(IndexedColors.WHITE.getIndex());
            head = wb.createCellStyle();
            head.setFont(white);
            head.setFillForegroundColor(IndexedColors.GREEN.getIndex());
            head.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            head.setAlignment(HorizontalAlignment.CENTER);

            integer = wb.createCellStyle();
            integer.setDataFormat(intFmt);
            money = wb.createCellStyle();
            money.setDataFormat(moneyFmt);
            percent = wb.createCellStyle();
            percent.setDataFormat(pctFmt);

            totalLabel = totalStyle(wb, bold, (short) 0);
            totalInt = totalStyle(wb, bold, intFmt);
            totalMoney = totalStyle(wb, bold, moneyFmt);
            totalPercent = totalStyle(wb, bold, pctFmt);
        }

        private static CellStyle totalStyle(XSSFWorkbook wb, Font bold, short fmt) {
            CellStyle s = wb.createCellStyle();
            s.setFont(bold);
            s.setBorderTop(BorderStyle.THIN);
            if (fmt != 0) s.setDataFormat(fmt);
            return s;
        }
    }
}
