package vn.oticket.report;

import java.io.IOException;
import java.text.Normalizer;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import vn.oticket.auth.AuthService;
import vn.oticket.pdf.PdfFonts;

/** Sales reports for admins: GET /jx/reports/events/{id}.xlsx and .pdf */
@RestController
public class ReportController {

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final AuthService auth;
    private final ReportService reports;
    private final PdfFonts fonts;

    public ReportController(AuthService auth, ReportService reports, PdfFonts fonts) {
        this.auth = auth;
        this.reports = reports;
        this.fonts = fonts;
    }

    @GetMapping("/jx/reports/events/{id}.xlsx")
    public ResponseEntity<byte[]> excel(@PathVariable long id, HttpServletRequest req) throws IOException {
        auth.requireAdmin(req);
        ReportData r = reports.build(id);
        return file(ExcelReport.write(r), XLSX, fileName(r) + ".xlsx");
    }

    @GetMapping("/jx/reports/events/{id}.pdf")
    public ResponseEntity<byte[]> pdf(@PathVariable long id, HttpServletRequest req) {
        auth.requireAdmin(req);
        ReportData r = reports.build(id);
        return file(PdfReport.write(r, fonts), MediaType.APPLICATION_PDF, fileName(r) + ".pdf");
    }

    static ResponseEntity<byte[]> file(byte[] body, MediaType type, String name) {
        return ResponseEntity.ok()
                .contentType(type)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(body);
    }

    private static String fileName(ReportData r) {
        return "bao-cao-" + ascii(r.event().slug()) + "-" + r.generatedAt().toLocalDate();
    }

    /** ASCII-only file name part (accents removed). */
    static String ascii(String s) {
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").replace('đ', 'd').replace('Đ', 'D');
        return n.replaceAll("[^A-Za-z0-9-]+", "-").replaceAll("-+", "-").replaceAll("^-|-$", "").toLowerCase();
    }
}
