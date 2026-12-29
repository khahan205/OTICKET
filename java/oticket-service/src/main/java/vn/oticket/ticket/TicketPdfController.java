package vn.oticket.ticket;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import vn.oticket.auth.ApiException;
import vn.oticket.auth.AuthService;
import vn.oticket.pdf.PdfFonts;

/**
 * POST /jx/tickets/pdf { order_code, pin } -> printable e-tickets.
 *
 * The PIN is not checked here: the request is passed, with the user's own login cookie, to the Node API
 * POST /api/tickets/unlock. That keeps one set of rules (paid order of this user, bcrypt PIN, 5 wrong tries
 * per 15 minutes, no QR for tickets listed for resale) instead of two copies that could drift apart.
 */
@RestController
public class TicketPdfController {

    private final AuthService auth;
    private final PdfFonts fonts;
    private final ObjectMapper json;
    private final String nodeUrl;
    private final String cookieName;
    private final Path publicDir;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public TicketPdfController(AuthService auth, PdfFonts fonts, ObjectMapper json,
                               @Value("${oticket.node-url}") String nodeUrl,
                               @Value("${oticket.cookie-name}") String cookieName,
                               @Value("${oticket.public-dir}") String publicDir) {
        this.auth = auth;
        this.fonts = fonts;
        this.json = json;
        this.nodeUrl = nodeUrl.replaceAll("/+$", "");
        this.cookieName = cookieName;
        this.publicDir = Path.of(publicDir);
    }

    @PostMapping(path = "/jx/tickets/pdf", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> pdf(@RequestBody Map<String, Object> body, HttpServletRequest req) throws IOException, InterruptedException {
        auth.requireUser(req); // fail fast without a round trip when logged out
        Object code = body.get("order_code"), pin = body.get("pin");
        if (!(code instanceof String) || !(pin instanceof String)) throw new ApiException(400, "Thiếu mã đơn hàng hoặc mã PIN");

        String cookie = cookieValue(req);
        HttpRequest call = HttpRequest.newBuilder(URI.create(nodeUrl + "/api/tickets/unlock"))
                .timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/json")
                .header("Cookie", cookieName + "=" + cookie)
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("order_code", code, "pin", pin))))
                .build();
        HttpResponse<String> res;
        try {
            res = http.send(call, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new ApiException(502, "Không kết nối được máy chủ vé, vui lòng thử lại");
        }
        JsonNode answer;
        try {
            answer = res.body().isBlank() ? json.createObjectNode() : json.readTree(res.body());
        } catch (IOException e) {
            throw new ApiException(502, "Máy chủ vé trả về dữ liệu không đọc được");
        }
        if (res.statusCode() != 200) {
            // Same message the website already shows for this case (wrong PIN, too many tries, unpaid order...)
            throw new ApiException(res.statusCode(), answer.path("error").asText("Không mở được vé"));
        }
        if (TicketPdf.printable(answer) == 0) {
            throw new ApiException(409, "Đơn này không còn vé hợp lệ để in (đã dùng, đã bán lại hoặc đang rao bán lại)");
        }

        byte[] pdf = TicketPdf.write(answer, fonts, publicDir);
        String name = "ve-" + answer.path("order").path("order_code").asText("oticket") + ".pdf";
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name.replaceAll("[^A-Za-z0-9._-]", "") + "\"")
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(pdf);
    }

    private String cookieValue(HttpServletRequest req) {
        if (req.getCookies() != null) {
            for (var c : req.getCookies()) if (cookieName.equals(c.getName())) return c.getValue();
        }
        throw new ApiException(401, "Vui lòng đăng nhập");
    }
}
