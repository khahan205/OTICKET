package vn.oticket.auth;

import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Minimal HS256 JSON Web Token, compatible with the Node "jsonwebtoken" package the backend uses:
 * the key is the UTF-8 bytes of JWT_SECRET, "sub" holds the user id (a number), "exp" is in seconds.
 */
public final class Jwt {

    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder B64D = Base64.getUrlDecoder();
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String HEADER = B64.encodeToString("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));

    private final byte[] key;

    public Jwt(String secret) {
        this.key = secret.getBytes(StandardCharsets.UTF_8);
    }

    /** User id from a valid, unexpired token. */
    public Optional<Long> verify(String token) {
        if (token == null) return Optional.empty();
        String[] parts = token.split("\\.");
        if (parts.length != 3) return Optional.empty();
        try {
            JsonNode header = JSON.readTree(B64D.decode(parts[0]));
            if (!"HS256".equals(header.path("alg").asText())) return Optional.empty();
            byte[] expected = hmac(parts[0] + "." + parts[1]);
            if (!MessageDigest.isEqual(expected, B64D.decode(parts[2]))) return Optional.empty();
            JsonNode payload = JSON.readTree(B64D.decode(parts[1]));
            JsonNode exp = payload.get("exp");
            if (exp != null && exp.asLong() <= Instant.now().getEpochSecond()) return Optional.empty();
            JsonNode sub = payload.get("sub");
            if (sub == null) return Optional.empty();
            return Optional.of(sub.isNumber() ? sub.asLong() : Long.parseLong(sub.asText()));
        } catch (Exception e) {
            return Optional.empty(); // malformed or tampered with
        }
    }

    public String sign(long userId, long ttlSeconds) {
        long now = Instant.now().getEpochSecond();
        try {
            String payload = B64.encodeToString(JSON.writeValueAsBytes(Map.of("sub", userId, "iat", now, "exp", now + ttlSeconds)));
            String body = HEADER + "." + payload;
            return body + "." + B64.encodeToString(hmac(body));
        } catch (Exception e) {
            throw new IllegalStateException("Cannot sign token", e);
        }
    }

    private byte[] hmac(String data) throws NoSuchAlgorithmException, InvalidKeyException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data.getBytes(StandardCharsets.US_ASCII));
    }
}
