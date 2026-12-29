package vn.oticket.auth;

import java.util.List;
import java.util.Optional;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Reads the same httpOnly login cookie the Node backend sets, then loads the user from MySQL.
 * Disabled accounts count as logged out, exactly like the Node side.
 */
@Service
public class AuthService {

    private final JdbcTemplate db;
    private final String cookieName;
    private final Jwt jwt;

    public AuthService(JdbcTemplate db,
                       @Value("${oticket.jwt-secret}") String secret,
                       @Value("${oticket.cookie-name}") String cookieName) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("JWT_SECRET is missing: put it in backend/.env (shared with the Node backend)");
        }
        this.db = db;
        this.cookieName = cookieName;
        this.jwt = new Jwt(secret);
    }

    public Optional<CurrentUser> currentUser(HttpServletRequest req) {
        Cookie[] cookies = req.getCookies();
        if (cookies == null) return Optional.empty();
        for (Cookie c : cookies) {
            if (cookieName.equals(c.getName())) return jwt.verify(c.getValue()).flatMap(this::loadUser);
        }
        return Optional.empty();
    }

    public CurrentUser requireUser(HttpServletRequest req) {
        return currentUser(req).orElseThrow(() -> new ApiException(401, "Vui lòng đăng nhập"));
    }

    public CurrentUser requireAdmin(HttpServletRequest req) {
        CurrentUser u = requireUser(req);
        if (!u.isAdmin()) throw new ApiException(403, "Chỉ quản trị viên mới xem được báo cáo");
        return u;
    }

    /** Signs a token the Node backend accepts (used by the load test for its temporary bot accounts). */
    public String signToken(long userId, long ttlSeconds) {
        return jwt.sign(userId, ttlSeconds);
    }

    private Optional<CurrentUser> loadUser(long id) {
        List<CurrentUser> rows = db.query(
                "SELECT id, email, full_name, role FROM users WHERE id = ? AND is_active = 1",
                (rs, i) -> new CurrentUser(rs.getLong("id"), rs.getString("email"), rs.getString("full_name"), rs.getString("role")),
                id);
        return rows.stream().findFirst();
    }
}
